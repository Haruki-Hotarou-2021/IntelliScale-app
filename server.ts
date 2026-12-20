import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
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
  prompt: string,
  images: string[],
  documents: string[],
): Promise<{ data?: Record<string, unknown>; error?: string }> {
  const apiKey = (process.env.GOOGLE_GEMINI_API_KEY || '').trim();
  if (!apiKey) return { error: 'GOOGLE_GEMINI_API_KEY não está configurada.' };

  const parts: any[] = [{ text: prompt }];
  for (const url of [...images, ...documents]) {
    const match = url.match(/^data:([^;]+);base64,(.+)$/i);
    if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
  }

  const ai = new GoogleGenAI({ apiKey });
  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: 'Você é um assistente especialista em escalas de trabalho. Responda EXCLUSIVAMENTE com um objeto JSON válido, sem markdown ou texto extra. Seja conciso e completo.',
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Tempo limite do Gemini (20s); acionando OpenRouter.')), 20000),
      ),
    ]);
    const raw = response.text || '';
    if (!raw.trim()) return { error: 'Resposta vazia do Gemini.' };
    const parsed = extractJsonObject(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'Formato JSON inválido retornado pelo Gemini.' };
    }
    return { data: parsed as Record<string, unknown> };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Gemini indisponível.' };
  }
}

async function callPrimaryThenFallback(
  prompt: string,
  images: string[] = [],
  documents: string[] = [],
  maxTokens = 8000,
): Promise<{ data?: Record<string, unknown>; model?: string; provider?: string; fallbackReason?: string; error?: string }> {
  const primary = await tryGeminiModel(prompt, images, documents);
  if (primary.data) return { data: primary.data, model: 'gemini-2.5-flash', provider: 'gemini' };

  const fallback = await callOpenRouter(prompt, images, documents, maxTokens);
  if (fallback.data) {
    return {
      data: fallback.data,
      model: fallback.model,
      provider: 'openrouter',
      fallbackReason: primary.error || 'Gemini indisponível.',
    };
  }
  return { error: `Gemini falhou: ${primary.error || 'erro desconhecido'}. OpenRouter também falhou: ${fallback.error || 'erro desconhecido'}.` };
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
  const deadline = Date.now() + (hasMedia ? 30000 : 30000);
  for (const model of models) {
    const remaining = deadline - Date.now();
    if (remaining < 1500) break;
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
        signal: AbortSignal.timeout(Math.min(12000, remaining)),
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
    res.json({ aiConfigured: Boolean((process.env.GOOGLE_GEMINI_API_KEY || '').trim() || (process.env.OPENROUTER_API_KEY || '').trim()), primaryProvider: 'gemini', fallbackProvider: 'openrouter' });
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
    const result = await callPrimaryThenFallback(
      'Responda EXCLUSIVAMENTE com um objeto JSON válido, sem markdown ou texto extra. Você é especialista em escalas de trabalho.\\n\\n' + prompt,
      images,
      documents,
      8000,
    );
    if (!result.data) {
      console.error('[ai-rules] interpretação falhou', { error: result.error || 'erro desconhecido', imageCount: images.length, documentCount: documents.length, promptLength: prompt.length });
      res.status(502).json({ error: result.error || 'Não foi possível interpretar os dados.' });
      return;
    }
    res.json({ data: result.data, model: result.model, provider: result.provider, fallbackReason: result.fallbackReason });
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
    const result = await callPrimaryThenFallback(prompt, [], [], 3500);
    if (!result.data) {
      res.status(502).json({ error: result.error || 'Não foi possível detalhar as faltas agora.' });
      return;
    }
    res.json({ data: result.data, model: result.model, provider: result.provider, fallbackReason: result.fallbackReason });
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
      console.log(`[Escala de Funcionários v1.0.0] Server running on http://localhost:${PORT} | AI Models: Gemini 2.5 Flash -> OpenRouter fallback | SDK: @google/genai`);
    });
  });
}
