import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

function getFirebaseApiKey(): string {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf-8');
    const cfg = JSON.parse(raw) as { apiKey?: string };
    return (cfg.apiKey || '').trim();
  } catch {
    return '';
  }
}

async function verifyFirebaseIdToken(
  idToken: string,
): Promise<{ uid: string; email?: string } | null> {
  const apiKey = getFirebaseApiKey();
  if (!apiKey || !idToken) return null;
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
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const u = data.users?.[0];
    if (!u?.localId || !u.emailVerified) return null;
    return { uid: u.localId, email: u.email };
  } catch {
    return null;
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

async function tryGeminiModel(
  model: string,
  thinkingLevel: 'minimal' | 'low' | 'medium',
  prompt: string,
  images: string[],
  documents: string[],
): Promise<{ data?: Record<string, unknown>; error?: string; rateLimited?: boolean }> {
  const ai = getGeminiClient();
  if (!ai) {
    return { error: 'Chave Gemini não configurada.' };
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

  const isSecondary = model === GEMINI_SECONDARY_MODEL;
  const timeoutMs = hasMedia ? (isSecondary ? 25000 : 56000) : isSecondary ? 15000 : 28000;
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

    const rawText = interaction.output_text || '';
    if (!rawText.trim()) {
      return { error: 'Resposta vazia do modelo principal.' };
    }

    const parsed = extractJsonObject(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'Formato JSON inválido retornado pelo modelo principal.' };
    }

    return { data: parsed as Record<string, unknown> };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Modelo principal indisponível.';
    const rateLimited = /429|rate limit|resource_exhausted|quota/i.test(msg);
    return {
      error: rateLimited
        ? 'Limite temporário de leituras atingido. Aguarde alguns instantes e tente novamente.'
        : msg,
      rateLimited,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}


async function callOpenRouter(
  prompt: string,
  images: string[] = [],
  documents: string[] = [],
  maxTokens = 8000,
): Promise<{ data?: Record<string, unknown>; model?: string; error?: string }> {
  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (!apiKey) return { error: 'OPENROUTER_API_KEY não está configurada.' };
  const hasMedia = images.length > 0 || documents.length > 0;
  const models = hasMedia
    ? ['google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free', 'openrouter/free']
    : ['openrouter/free', 'nvidia/nemotron-3.5-lightning:free', 'google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free'];
  const parts: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
  images.forEach((url) => parts.push({ type: 'image_url', image_url: { url } }));
  documents.forEach((url, i) => parts.push({ type: 'file', file: { filename: `documento-${i + 1}.pdf`, file_data: url } }));
  const referer = (process.env.APP_URL || 'https://intelliscale-chi.vercel.app').trim();
  let lastError = 'Nenhum modelo gratuito do OpenRouter respondeu.';
  const deadline = Date.now() + (hasMedia ? 55000 : 45000);
  for (const model of models) {
    const remaining = deadline - Date.now();
    if (remaining < 2500) break;
    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': referer,
          'X-Title': 'IntelliScale - Escala de Funcionários',
        },
        body: JSON.stringify({
          model, temperature: 0.1, max_tokens: maxTokens,
          messages: [{ role: 'user', content: hasMedia ? parts : prompt }],
        }),
        signal: AbortSignal.timeout(Math.min(25000, remaining)),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        lastError = `OpenRouter (${response.status}): ${detail.slice(0, 220)}`;
        continue;
      }
      const payload = await response.json() as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      };
      const value = payload.choices?.[0]?.message?.content;
      const raw = typeof value === 'string' ? value : Array.isArray(value)
        ? value.map((part) => part.text || '').join('\\n') : '';
      if (!raw.trim()) { lastError = `Resposta vazia do modelo ${model}.`; continue; }
      const parsed = extractJsonObject(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        lastError = `O modelo ${model} não retornou JSON válido.`; continue;
      }
      return { data: parsed as Record<string, unknown>, model };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Falha de comunicação com o OpenRouter.';
    }
  }
  return { error: lastError };
}

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/config', (_req, res) => {
    res.json({ aiConfigured: Boolean((process.env.OPENROUTER_API_KEY || '').trim()) });
  });

  app.post('/api/ai-rules', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = await verifyFirebaseIdToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
      return;
    }
    const body = req.body as { prompt?: unknown; images?: unknown; documents?: unknown };
    const prompt = typeof body?.prompt === 'string' ? body.prompt.slice(0, 45000) : '';
    const images = Array.isArray(body?.images)
      ? body.images.filter((x): x is string => typeof x === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(x)).slice(0, 3)
      : [];
    const documents = Array.isArray(body?.documents)
      ? body.documents.filter((x): x is string => typeof x === 'string' && /^data:application\/pdf;base64,/i.test(x)).slice(0, 2)
      : [];
    if (!prompt.trim() && images.length === 0 && documents.length === 0) {
      res.status(400).json({ error: 'Envie texto, PDF ou imagens para interpretar.' });
      return;
    }
    const result = await callOpenRouter(
      'Responda EXCLUSIVAMENTE com um objeto JSON válido, sem markdown ou texto extra. Você é especialista em escalas de trabalho.\\n\\n' + prompt,
      images,
      documents,
      8000,
    );
    if (!result.data) {
      res.status(502).json({ error: result.error || 'Não foi possível interpretar os dados.' });
      return;
    }
    res.json({ data: result.data, model: result.model, provider: 'openrouter' });
  });

  app.post('/api/ai-issues', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = await verifyFirebaseIdToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
      return;
    }
    const body = req.body as { scaleName?: unknown; ym?: unknown; rulesText?: unknown; issues?: unknown };
    const scaleName = typeof body?.scaleName === 'string' ? body.scaleName.slice(0, 80) : 'Escala';
    const ym = typeof body?.ym === 'string' ? body.ym.slice(0, 12) : '';
    const rulesText = typeof body?.rulesText === 'string' ? body.rulesText.slice(0, 1500) : '';
    const issues = Array.isArray(body?.issues) ? body.issues.slice(0, 60) : [];
    if (issues.length === 0) {
      res.json({ data: { summary: 'Nenhuma falta ou conflito encontrado.', items: [] } });
      return;
    }
    const prompt = `Você é um analista de escalas de trabalho. Analise as faltas, desvios de cobertura e conflitos na escala "${scaleName}" (${ym}) e explique cada ponto em português do Brasil.

Regras escritas pelo usuário:
${rulesText || '(nenhuma regra escrita informada)'}

Faltas e conflitos detectados:
${JSON.stringify(issues)}

Responda EXCLUSIVAMENTE com JSON válido:
{
  "summary": "Resumo claro em 1 ou 2 frases.",
  "items": [
    { "title": "Título curto com dia e problema", "detail": "Explicação citando nomes e quantidades exatas.", "suggestion": "Sugestão prática de ajuste." }
  ]
}
Não invente dias, números ou nomes. Não omita conflitos importantes.`;
    const result = await callOpenRouter(prompt, [], [], 3500);
    if (!result.data) {
      res.status(502).json({ error: result.error || 'Não foi possível detalhar as faltas agora.' });
      return;
    }
    res.json({ data: result.data, model: result.model, provider: 'openrouter' });
  });

  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}

if (!process.env.VERCEL) {
  createApp().then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[Escala de Funcionários v1.0.0] Server running on http://localhost:${PORT} | AI Models: ${GEMINI_PRIMARY_MODEL}, ${GEMINI_SECONDARY_MODEL} | SDK: @google/genai v2.4.0`);
    });
  });
}
