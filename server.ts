import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GEMINI_PRIMARY_MODEL,
  GEMINI_SECONDARY_MODEL,
  handleAiIssues,
  handleAiRules,
  handleConfig,
} from './api/_lib/ai-handlers.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/config', (req, res) => {
    void handleConfig(req, res);
  });

  app.post('/api/ai-rules', (req, res) => {
    void handleAiRules(req, res);
  });

  app.post('/api/ai-issues', (req, res) => {
    void handleAiIssues(req, res);
  });

  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const { createServer: createViteServer } = await import('vite');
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
      console.log(
        `[Escala de Funcionários v1.0.0] Server running on http://localhost:${PORT} | AI Models: ${GEMINI_PRIMARY_MODEL}, ${GEMINI_SECONDARY_MODEL} | SDK: @google/genai v2.4.0`,
      );
    });
  });
}
