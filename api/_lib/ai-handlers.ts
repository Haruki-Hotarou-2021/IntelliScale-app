import { GoogleGenAI } from '@google/genai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const GEMINI_SECONDARY_MODEL = 'gemini-3.5-flash-lite';

export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  on?: (event: string, listener: (chunk: unknown) => void) => void;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => unknown;
  setHeader?: (name: string, value: string) => void;
}

function getHeader(req: ApiRequest, name: string): string {
  const lower = name.toLowerCase();
  const val = req.headers[lower] ?? req.headers[name];
  if (Array.isArray(val)) return val[0] || '';
  return typeof val === 'string' ? val : '';
}

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

function getOpenRouterApiKey(): string {
  return (process.env.OPENROUTER_API_KEY || '').trim();
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: 60000 },
  });
}

function getFirebaseApiKey(): string {
  const envKey = (process.env.FIREBASE_WEB_API_KEY || '').trim();
  if (envKey) return envKey;

  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', '..', 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', 'firebase-applet-config.json'),
  ];

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, 'utf-8');
      const cfg = JSON.parse(raw) as { apiKey?: string };
      if (cfg.apiKey && cfg.apiKey.trim()) {
        return cfg.apiKey.trim();
      }
    } catch {
      // try next path
    }
  }
  return '';
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (Buffer.isBuffer(req.body)) {
    try {
      const parsed = JSON.parse(req.body.toString('utf-8'));
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof req.on === 'function') {
    const raw = await new Promise<string>((resolve) => {
      let data = '';
      req.on!('data', (chunk) => {
        data += String(chunk);
      });
      req.on!('end', () => resolve(data));
      req.on!('error', () => resolve(''));
    });
    if (!raw.trim()) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return {};
}

async function verifyFirebaseIdToken(
  idToken: string,
): Promise<{ user?: { uid: string; email?: string }; error?: string; status?: number }> {
  const apiKey = getFirebaseApiKey();
  if (!apiKey) {
    console.error('[ai-api] firebase-applet-config.json apiKey not found');
    return {
      status: 500,
      error: 'Configuração de autenticação do servidor ausente.',
    };
  }
  if (!idToken) {
    return {
      status: 401,
      error: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      return {
        status: 401,
        error: 'Sessão inválida ou expirada. Faça login novamente.',
      };
    }
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const u = data.users?.[0];
    if (!u?.localId || !u.emailVerified) {
      return {
        status: 401,
        error: 'Sessão inválida ou e-mail não verificado. Faça login novamente.',
      };
    }
    return { user: { uid: u.localId, email: u.email } };
  } catch (err) {
    console.error('[ai-api] verifyFirebaseIdToken failed:', err instanceof Error ? err.message : err);
    return {
      status: 502,
      error: 'Não foi possível validar sua sessão agora. Tente novamente.',
    };
  }
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Invalid JSON response from model');
  }
}

function parseImageDataUrl(dataUrl: string): { mime_type: string; data: string } | null {
  const m = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i);
  if (!m) return null;
  const rawMime = m[1].toLowerCase();
  const mime_type = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  return { mime_type, data: m[2] };
}

function parsePdfDataUrl(dataUrl: string): { mime_type: string; data: string } | null {
  const m = dataUrl.match(/^data:(application\/pdf);base64,(.+)$/i);
  if (!m) return null;
  return { mime_type: 'application/pdf', data: m[2] };
}

function extractInteractionText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  if (interaction.output_text && interaction.output_text.trim()) {
    return interaction.output_text;
  }
  let full = '';
  for (const step of interaction.steps || []) {
    if (step?.type === 'model_output') {
      for (const part of step.content || []) {
        if (part?.type === 'text' && part.text) {
          full += part.text;
        }
      }
    }
  }
  return full;
}

function getReferer(): string {
  const explicit = (process.env.APP_URL || '').trim();
  if (explicit) return explicit;
  const vercelUrl = (process.env.VERCEL_URL || '').trim();
  if (vercelUrl) return vercelUrl.startsWith('http') ? vercelUrl : `https://${vercelUrl}`;
  return 'http://localhost:3000';
}

async function tryGeminiModel(
  model: string,
  thinkingLevel: 'minimal' | 'low' | 'medium',
  prompt: string,
  images: string[],
  documents: string[],
  timeoutMs: number,
): Promise<{ data?: Record<string, unknown>; error?: string; rateLimited?: boolean }> {
  const ai = getGeminiClient();
  if (!ai) {
    return { error: 'Chave Gemini não configurada no servidor.' };
  }

  const parsedImages = images
    .map(parseImageDataUrl)
    .filter((x): x is { mime_type: string; data: string } => Boolean(x));
  const parsedDocs = documents
    .map(parsePdfDataUrl)
    .filter((x): x is { mime_type: string; data: string } => Boolean(x));

  const hasMedia = parsedImages.length > 0 || parsedDocs.length > 0;
  const input = hasMedia
    ? [
        ...parsedDocs.map((doc) => ({
          type: 'document' as const,
          mime_type: doc.mime_type,
          data: doc.data,
        })),
        ...parsedImages.map((img) => ({
          type: 'image' as const,
          mime_type: img.mime_type,
          data: img.data,
        })),
        { type: 'text' as const, text: prompt },
      ]
    : prompt;

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model,
        input,
        system_instruction:
          'Você é um assistente especialista em escalas de trabalho. Responda EXCLUSIVAMENTE com um objeto JSON válido, sem markdown ou texto extra. Seja conciso e completo.',
        generation_config: {
          thinking_level: thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
        store: false,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Tempo limite ao interpretar os dados.')), timeoutMs);
      }),
    ]);

    const rawText = extractInteractionText(
      interaction as {
        output_text?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      },
    );
    if (!rawText.trim()) {
      return { error: `Resposta vazia do modelo ${model}.` };
    }

    const parsed = extractJsonObject(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: `Formato JSON inválido retornado pelo modelo ${model}.` };
    }

    return { data: parsed as Record<string, unknown> };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Modelo principal indisponível.';
    console.error(`[ai-api] Gemini model ${model} failed:`, msg);
    const rateLimited = /429|rate limit|resource_exhausted|quota/i.test(msg);
    const authError = /401|403|api[_\s-]?key[_\s-]?invalid|permission_denied|unauthenticated/i.test(msg);
    const formatted = authError
      ? 'Chave GEMINI_API_KEY inválida ou sem permissão. Verifique a variável na Vercel.'
      : rateLimited
        ? 'Limite temporário da API do Gemini atingido (429). Aguarde alguns instantes e tente novamente.'
        : /tempo limite|timeout|deadline/i.test(msg)
          ? 'Tempo limite excedido ao interpretar o arquivo com o Gemini.'
          : msg;
    return {
      error: formatted,
      rateLimited,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function getOpenRouterCustomModel(): string {
  return (process.env.OPENROUTER_MODEL || '').trim();
}

export async function handleConfig(req: ApiRequest, res: ApiResponse) {
  if (req.method && req.method !== 'GET') {
    res.status(405).json({ error: 'Método não permitido.' });
    return;
  }
  const hasGemini = Boolean(getGeminiApiKey());
  const hasOpenRouter = Boolean(getOpenRouterApiKey());
  const customOrModel = getOpenRouterCustomModel();
  res.status(200).json({
    aiConfigured: hasGemini || hasOpenRouter,
    fileAiConfigured: hasGemini,
    textAiConfigured: hasGemini || hasOpenRouter,
    provider: hasGemini ? 'gemini' : hasOpenRouter ? 'openrouter' : 'none',
    models: hasGemini
      ? [GEMINI_PRIMARY_MODEL, GEMINI_SECONDARY_MODEL]
      : hasOpenRouter
        ? customOrModel
          ? [customOrModel]
          : [
              'google/gemma-4-31b-it:free',
              'recursive/flint-v1.1:free',
              'prime-intellect/intellect-4:free',
            ]
        : [],
  });
}

function formatOpenRouterError(
  status: number,
  rawErr: string,
): { message: string; stopRetrying: boolean } {
  const lower = rawErr.toLowerCase();
  if (lower.includes('free-models-per-day') || lower.includes('per-day')) {
    return {
      message:
        'Limite diário gratuito do OpenRouter atingido (50 req/dia). Aguarde a renovação diária ou configure GEMINI_API_KEY na Vercel.',
      stopRetrying: true,
    };
  }
  if (lower.includes('free-models-per-min') || lower.includes('per-min')) {
    return {
      message:
        'Limite por minuto do plano gratuito do OpenRouter atingido (429). Aguarde 1 minuto e tente novamente.',
      stopRetrying: true,
    };
  }
  if (lower.includes('content safety') || lower.includes('safety screen')) {
    return {
      message: `O filtro de segurança do provedor gratuito falhou temporariamente (${status}). Tente novamente em alguns segundos.`,
      stopRetrying: false,
    };
  }
  if (status === 402) {
    return {
      message:
        'Saldo insuficiente ou negativo no OpenRouter (402). Verifique sua conta ou configure GEMINI_API_KEY na Vercel.',
      stopRetrying: true,
    };
  }
  if (status === 429) {
    return {
      message:
        'Provedores gratuitos do OpenRouter congestionados ou no limite temporário (429). Aguarde 1 minuto e tente novamente.',
      stopRetrying: true,
    };
  }
  if (status === 401 || status === 403) {
    return {
      message: `Chave OPENROUTER_API_KEY inválida ou sem permissão (${status}).`,
      stopRetrying: true,
    };
  }
  if (status === 502 || status === 503 || status === 504) {
    return {
      message: `Provedor gratuito temporariamente indisponível (${status}). Tente novamente em alguns segundos.`,
      stopRetrying: false,
    };
  }
  return {
    message: `Erro temporário ao interpretar com OpenRouter (${status}). Tente novamente.`,
    stopRetrying: false,
  };
}

async function callOpenRouter(params: {
  apiKey: string;
  models: string[];
  userContent:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
  maxTokens: number;
  timeoutMs: number;
}): Promise<{ data?: Record<string, unknown>; model?: string; error?: string; stopRetrying?: boolean }> {
  const { apiKey, models, userContent, maxTokens, timeoutMs } = params;
  const uniqueModels = Array.from(new Set(models.filter(Boolean))).slice(0, 3);
  if (uniqueModels.length === 0) {
    return { error: 'Nenhum modelo OpenRouter configurado.', stopRetrying: true };
  }

  const referer = getReferer();
  const primaryModel = uniqueModels[0];

  try {
    // Pass OpenRouter's native `models` fallback array so failover happens server-side in a single API request
    // instead of burning multiple free-tier requests per click.
    const bodyPayload: Record<string, unknown> = {
      model: primaryModel,
      temperature: 0.1,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: userContent }],
    };
    if (uniqueModels.length > 1) {
      bodyPayload.models = uniqueModels;
    }

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': referer,
        'X-Title': 'Escala de Funcionários',
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(Math.max(4000, timeoutMs)),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.error(`[ai-api] OpenRouter (${uniqueModels.join(',')}) HTTP ${response.status}:`, errText.slice(0, 400));
      const formatted = formatOpenRouterError(response.status, errText);
      return { error: formatted.message, stopRetrying: formatted.stopRetrying };
    }

    const payload = (await response.json()) as {
      model?: string;
      error?: { code?: number; message?: string };
      choices?: Array<{
        message?: {
          content?: string | Array<{ type?: string; text?: string }>;
        };
      }>;
    };

    if (payload?.error) {
      const code = Number(payload.error.code) || 502;
      const errText = JSON.stringify(payload.error);
      console.error(`[ai-api] OpenRouter body error HTTP ${code}:`, errText.slice(0, 400));
      const formatted = formatOpenRouterError(code, errText);
      return { error: formatted.message, stopRetrying: formatted.stopRetrying };
    }

    const msgContent = payload?.choices?.[0]?.message?.content;
    const rawContent =
      typeof msgContent === 'string'
        ? msgContent
        : Array.isArray(msgContent)
          ? msgContent
              .map((part) => (typeof part?.text === 'string' ? part.text : ''))
              .join('\n')
          : '';
    if (!rawContent.trim()) {
      console.warn(`[ai-api] OpenRouter (${payload.model || primaryModel}) returned empty content`);
      return { error: 'Resposta vazia ao interpretar os dados.' };
    }

    const parsed = extractJsonObject(rawContent);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'Não foi possível estruturar os dados enviados.' };
    }

    return {
      data: parsed as Record<string, unknown>,
      model: payload.model || primaryModel,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    console.error(`[ai-api] OpenRouter (${uniqueModels.join(',')}) error:`, err instanceof Error ? err.message : err);
    return {
      error: isTimeout
        ? 'Tempo limite excedido ao interpretar os dados.'
        : 'Falha de conexão com o provedor gratuito. Tente novamente.',
    };
  }
}

export async function handleAiRules(req: ApiRequest, res: ApiResponse) {
  const startedAt = Date.now();
  if (req.method && req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido.' });
    return;
  }

  const authHeader = getHeader(req, 'authorization');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const authCheck = await verifyFirebaseIdToken(token);
  if (!authCheck.user) {
    res.status(authCheck.status || 401).json({
      error: authCheck.error || 'Sessão inválida ou expirada. Faça login novamente.',
    });
    return;
  }

  const geminiKey = getGeminiApiKey();
  const openRouterKey = getOpenRouterApiKey();
  if (!geminiKey && !openRouterKey) {
    res.status(503).json({
      error: 'Nenhum provedor de interpretação configurado no servidor (configure GEMINI_API_KEY ou OPENROUTER_API_KEY).',
    });
    return;
  }

  const body = await readJsonBody(req);
  const prompt = typeof body?.prompt === 'string' ? body.prompt.slice(0, 45000) : '';
  const rawImages = Array.isArray(body?.images) ? body.images : [];
  const images = rawImages
    .filter(
      (x): x is string =>
        typeof x === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(x),
    )
    .slice(0, 3);
  const rawDocs = Array.isArray(body?.documents) ? body.documents : [];
  const documents = rawDocs
    .filter(
      (x): x is string =>
        typeof x === 'string' && /^data:application\/pdf;base64,/i.test(x),
    )
    .slice(0, 2);

  if (!prompt.trim() && images.length === 0 && documents.length === 0) {
    res.status(400).json({ error: 'Envie texto, PDF ou imagens para interpretar.' });
    return;
  }

  const hasAttachmentMedia = images.length > 0 || documents.length > 0;
  const hasFileInPrompt = /\[(?:PDF|Arquivo) /.test(prompt);
  const hasFileUpload = Boolean(body?.hasFiles) || hasAttachmentMedia || hasFileInPrompt;
  const totalDeadline = startedAt + 54000;
  let geminiError = '';

  // File uploads (PDFs, images, spreadsheets) must always use the Gemini API (never OpenRouter free tier).
  if (hasFileUpload && !geminiKey) {
    res.status(503).json({
      error:
        'Para interpretar arquivos (PDF, imagem ou planilha) na Vercel, configure a variável GEMINI_API_KEY nas variáveis de ambiente da Vercel e faça um novo deploy.',
    });
    return;
  }

  if (geminiKey) {
    const primaryTimeout = Math.max(
      10000,
      Math.min(hasAttachmentMedia ? 34000 : 25000, totalDeadline - Date.now() - 12000),
    );
    const primary = await tryGeminiModel(
      GEMINI_PRIMARY_MODEL,
      hasAttachmentMedia ? 'medium' : 'low',
      prompt,
      images,
      documents,
      primaryTimeout,
    );
    if (primary.data) {
      res.status(200).json({ data: primary.data, model: GEMINI_PRIMARY_MODEL });
      return;
    }
    geminiError = primary.error || 'Modelo principal do Gemini indisponível.';

    const remainingForSecondary = totalDeadline - Date.now();
    if (remainingForSecondary > 6000) {
      const secondary = await tryGeminiModel(
        GEMINI_SECONDARY_MODEL,
        'minimal',
        prompt,
        images,
        documents,
        Math.min(hasAttachmentMedia ? 18000 : 15000, remainingForSecondary),
      );
      if (secondary.data) {
        res.status(200).json({ data: secondary.data, model: GEMINI_SECONDARY_MODEL });
        return;
      }
      geminiError = secondary.error || geminiError;
    }
  }

  if (hasFileUpload) {
    res.status(502).json({
      error: geminiError || 'Não foi possível interpretar o arquivo com a API do Gemini agora. Tente novamente.',
    });
    return;
  }

  if (!openRouterKey) {
    res.status(502).json({
      error: geminiError || 'Não foi possível interpretar agora, tente novamente.',
    });
    return;
  }

  const instructionPrefix =
    'Instrução obrigatória: responda EXCLUSIVAMENTE com um objeto JSON válido, sem markdown ou texto extra.\n\n';
  const textOnlyContent = instructionPrefix + prompt;
  const customOrModel = getOpenRouterCustomModel();

  const textModels = [
    customOrModel,
    'google/gemma-4-31b-it:free',
    'recursive/flint-v1.1:free',
    'prime-intellect/intellect-4:free',
  ].filter(Boolean);

  const secondaryTextModels = ['z-ai/glm-5.3:free'];

  let lastError = geminiError || 'Não foi possível interpretar agora, tente novamente.';
  let stopRetrying = false;

  // Text-only rules can use any configured provider (Gemini tried above, OpenRouter fallback here).
  const textResult = await callOpenRouter({
    apiKey: openRouterKey,
    models: textModels,
    userContent: textOnlyContent,
    maxTokens: 8000,
    timeoutMs: Math.max(8000, Math.min(35000, totalDeadline - Date.now())),
  });
  if (textResult.data) {
    res.status(200).json({ data: textResult.data, model: textResult.model });
    return;
  }
  if (textResult.error) lastError = textResult.error;
  stopRetrying = Boolean(textResult.stopRetrying);

  if (!stopRetrying && totalDeadline - Date.now() > 6000) {
    const backupTextResult = await callOpenRouter({
      apiKey: openRouterKey,
      models: secondaryTextModels,
      userContent: textOnlyContent,
      maxTokens: 8000,
      timeoutMs: Math.min(20000, totalDeadline - Date.now()),
    });
    if (backupTextResult.data) {
      res.status(200).json({ data: backupTextResult.data, model: backupTextResult.model });
      return;
    }
    if (backupTextResult.error) lastError = backupTextResult.error;
  }

  res.status(502).json({ error: lastError });
}

export async function handleAiIssues(req: ApiRequest, res: ApiResponse) {
  if (req.method && req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido.' });
    return;
  }

  const authHeader = getHeader(req, 'authorization');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const authCheck = await verifyFirebaseIdToken(token);
  if (!authCheck.user) {
    res.status(authCheck.status || 401).json({
      error: authCheck.error || 'Sessão inválida ou expirada. Faça login novamente.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const scaleName = typeof body?.scaleName === 'string' ? body.scaleName.slice(0, 80) : 'Escala';
  const ym = typeof body?.ym === 'string' ? body.ym.slice(0, 12) : '';
  const rulesText = typeof body?.rulesText === 'string' ? body.rulesText.slice(0, 1500) : '';
  const issues = Array.isArray(body?.issues) ? body.issues.slice(0, 60) : [];

  if (issues.length === 0) {
    res.status(200).json({ data: { summary: 'Nenhuma falta ou conflito encontrado.', items: [] } });
    return;
  }

  const geminiKey = getGeminiApiKey();
  const openRouterKey = getOpenRouterApiKey();
  if (!geminiKey && !openRouterKey) {
    res.status(503).json({ error: 'Serviço de análise não configurado.' });
    return;
  }

  const prompt = `Você é um analista de escalas de trabalho. Analise a lista objetiva de faltas, desvios de cobertura e conflitos detectados na escala "${scaleName}" (${ym}) e explique cada ponto de forma clara, direta e prática em português do Brasil para o gestor.

Regras escritas pelo usuário (contexto):
${rulesText || '(nenhuma regra escrita informada)'}

Faltas e conflitos detectados (dados exatos):
${JSON.stringify(issues)}

Responda EXCLUSIVAMENTE com um objeto JSON válido neste formato:
{
  "summary": "Resumo claro em 1 ou 2 frases sobre o total e os principais pontos da escala.",
  "items": [
    {
      "title": "Título curto com o(s) dia(s) e o problema (ex.: Dia 14 (Dom) · Mesma seção folgando juntos)",
      "detail": "Explicação clara citando nomes exatos, horários/turnos ou quantidades encontradas vs mínimo esperado.",
      "suggestion": "Sugestão prática curta de ajuste manual (ex.: trocar a folga de Fulano para o dia 15)."
    }
  ]
}
Regras da resposta:
- Agrupe ocorrências repetidas do mesmo tipo quando fizer sentido (ex.: dias seguidos ou lista de dias no mesmo horário), sem omitir nenhum funcionário ou conflito importante.
- Nunca invente dias, números ou nomes que não estejam nos dados.
- Nunca use termos técnicos de programação ou nomes de campos internos.`;

  if (geminiKey) {
    const primary = await tryGeminiModel(GEMINI_PRIMARY_MODEL, 'low', prompt, [], [], 25000);
    if (primary.data) {
      res.status(200).json({ data: primary.data, model: GEMINI_PRIMARY_MODEL });
      return;
    }
    const secondary = await tryGeminiModel(GEMINI_SECONDARY_MODEL, 'minimal', prompt, [], [], 15000);
    if (secondary.data) {
      res.status(200).json({ data: secondary.data, model: GEMINI_SECONDARY_MODEL });
      return;
    }
  }

  if (openRouterKey) {
    const customOrModel = getOpenRouterCustomModel();
    const result = await callOpenRouter({
      apiKey: openRouterKey,
      models: [
        customOrModel,
        'google/gemma-4-26b-a4b-it:free',
        'recursive/flint-v1.1:free',
        'prime-intellect/intellect-4:free',
      ],
      userContent: prompt,
      maxTokens: 3000,
      timeoutMs: 28000,
    });
    if (result.data) {
      res.status(200).json({ data: result.data, model: result.model });
      return;
    }
  }

  res.status(502).json({ error: 'Não foi possível detalhar as faltas agora.' });
}
