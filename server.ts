import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
const GEMINI_SECONDARY_MODEL = 'gemini-3.5-flash-lite';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: 65000 },
  });
}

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

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/config', (_req, res) => {
    const hasGemini = Boolean((process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim());
    const hasOpenRouter = Boolean((process.env.OPENROUTER_API_KEY || '').trim());
    res.json({
      aiConfigured: hasGemini || hasOpenRouter,
    });
  });

  app.post('/api/ai-rules', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = await verifyFirebaseIdToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
      return;
    }

    const geminiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
    const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
    if (!geminiKey && !openRouterKey) {
      res.status(503).json({
        error: 'Nenhum provedor de interpretação configurado no servidor.',
      });
      return;
    }

    const body = req.body as { prompt?: unknown; images?: unknown; documents?: unknown };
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

    // 1. Primary: gemini-4-hydrogen (low thinking) for accurate reading of any schedule format, with gemini-3.5-flash-lite secondary
    let geminiError = '';
    if (geminiKey) {
      const hasAttachmentMedia = images.length > 0 || documents.length > 0;
      const primary = await tryGeminiModel(
        GEMINI_PRIMARY_MODEL,
        hasAttachmentMedia ? 'medium' : 'low',
        prompt,
        images,
        documents,
      );
      if (primary.data) {
        res.json({ data: primary.data, model: GEMINI_PRIMARY_MODEL });
        return;
      }
      geminiError = primary.error || 'Modelo principal indisponível.';

      const secondary = await tryGeminiModel(
        GEMINI_SECONDARY_MODEL,
        'minimal',
        prompt,
        images,
        documents,
      );
      if (secondary.data) {
        res.json({ data: secondary.data, model: GEMINI_SECONDARY_MODEL });
        return;
      }
      geminiError = secondary.error || geminiError;
    }

    // 2. Fallback only if Gemini is unavailable/failed: OpenRouter free
    if (!openRouterKey) {
      res.status(502).json({
        error: geminiError || 'Não foi possível interpretar agora, tente novamente.',
      });
      return;
    }

    const contentParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    > = [{ type: 'text', text: prompt }];

    for (const imgUrl of images) {
      contentParts.push({ type: 'image_url', image_url: { url: imgUrl } });
    }

    const modelsToTry =
      images.length > 0
        ? [
            'google/gemma-4-26b-a4b-it:free',
            'google/gemma-4-31b-it:free',
            'nvidia/nemotron-3.5-super-vl:free',
            'meta/muse-ember-1.1:free',
            'openrouter/free',
          ]
        : [
            'openrouter/free',
            'nvidia/nemotron-3.5-lightning:free',
            'google/gemma-4-26b-a4b-it:free',
            'google/gemma-4-31b-it:free',
          ];

    const instructionPrefix =
      'Instrução obrigatória: responda EXCLUSIVAMENTE com um objeto JSON válido, sem markdown ou texto extra.\n\n';
    const userContent =
      images.length > 0
        ? [
            { type: 'text' as const, text: instructionPrefix + prompt },
            ...contentParts.slice(1),
          ]
        : instructionPrefix + prompt;

    const referer = (process.env.APP_URL || 'http://localhost:3000').trim();
    let lastError = geminiError || 'Não foi possível interpretar agora, tente novamente.';
    const deadline = Date.now() + (images.length > 0 ? 25000 : 20000);

    for (const model of modelsToTry) {
      const remaining = deadline - Date.now();
      if (remaining < 2000) break;

      try {
        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openRouterKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': referer,
            'X-Title': 'Escala de Funcionários',
          },
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: 8000,
            messages: [
              {
                role: 'user',
                content: userContent,
              },
            ],
          }),
          signal: AbortSignal.timeout(Math.min(images.length > 0 ? 25000 : 18000, remaining)),
        });

        if (!response.ok) {
          const errText = await response.text().catch(() => '');
          lastError = `Erro ao interpretar (${response.status}): ${errText.slice(0, 120)}`;
          continue;
        }

        const payload = (await response.json()) as {
          choices?: Array<{
            message?: {
              content?: string | Array<{ type?: string; text?: string }>;
            };
          }>;
        };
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
          lastError = 'Resposta vazia ao interpretar os dados.';
          continue;
        }

        const parsed = extractJsonObject(rawContent);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          lastError = 'Não foi possível estruturar os dados enviados.';
          continue;
        }

        res.json({ data: parsed, model });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'TimeoutError') {
          lastError = 'Tempo limite excedido ao interpretar os dados.';
        } else {
          lastError = err instanceof Error ? err.message : 'Erro ao interpretar os dados.';
        }
      }
    }

    res.status(502).json({ error: lastError });
  });

  app.post('/api/ai-issues', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = await verifyFirebaseIdToken(token);
    if (!user) {
      res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
      return;
    }

    const body = req.body as {
      scaleName?: unknown;
      ym?: unknown;
      rulesText?: unknown;
      issues?: unknown;
    };
    const scaleName = typeof body?.scaleName === 'string' ? body.scaleName.slice(0, 80) : 'Escala';
    const ym = typeof body?.ym === 'string' ? body.ym.slice(0, 12) : '';
    const rulesText = typeof body?.rulesText === 'string' ? body.rulesText.slice(0, 1500) : '';
    const issues = Array.isArray(body?.issues) ? body.issues.slice(0, 60) : [];

    if (issues.length === 0) {
      res.json({ data: { summary: 'Nenhuma falta ou conflito encontrado.', items: [] } });
      return;
    }

    const geminiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
    const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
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
      const primary = await tryGeminiModel(GEMINI_PRIMARY_MODEL, 'low', prompt, [], []);
      if (primary.data) {
        res.json({ data: primary.data, model: GEMINI_PRIMARY_MODEL });
        return;
      }
      const secondary = await tryGeminiModel(GEMINI_SECONDARY_MODEL, 'minimal', prompt, [], []);
      if (secondary.data) {
        res.json({ data: secondary.data, model: GEMINI_SECONDARY_MODEL });
        return;
      }
    }

    if (openRouterKey) {
      const referer = (process.env.APP_URL || 'http://localhost:3000').trim();
      for (const model of ['openrouter/free', 'google/gemma-4-26b-a4b-it:free']) {
        try {
          const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${openRouterKey}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': referer,
              'X-Title': 'Escala de Funcionários',
            },
            body: JSON.stringify({
              model,
              temperature: 0.1,
              max_tokens: 3000,
              messages: [{ role: 'user', content: prompt }],
            }),
            signal: AbortSignal.timeout(18000),
          });
          if (!response.ok) continue;
          const payload = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const raw = payload?.choices?.[0]?.message?.content || '';
          if (!raw.trim()) continue;
          const parsed = extractJsonObject(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            res.json({ data: parsed, model });
            return;
          }
        } catch {
          // try next
        }
      }
    }

    res.status(502).json({ error: 'Não foi possível detalhar as faltas agora.' });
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
