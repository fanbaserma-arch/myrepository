import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AvoidIdeaSummary } from './src/scene/untoldReignGenerator.ts';
import { generateUntoldStoryWithGemini } from './server/untoldGeminiService.ts';
import { generateUnspokenVideoWithGemini } from './server/unspokenGeminiService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function sanitizeAvoidIdeas(raw: unknown): AvoidIdeaSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-300)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      title: String(item.title ?? '').slice(0, 140),
      lesson: String(item.lesson ?? '').slice(0, 220),
      conflict: typeof item.conflict === 'string' ? item.conflict.slice(0, 220) : undefined,
      weapon_or_trick:
        typeof item.weapon_or_trick === 'string' ? item.weapon_or_trick.slice(0, 220) : undefined,
      twist: typeof item.twist === 'string' ? item.twist.slice(0, 220) : undefined,
      plot_summary:
        typeof item.plot_summary === 'string' ? item.plot_summary.slice(0, 320) : undefined,
      plot_signature:
        typeof item.plot_signature === 'string' ? item.plot_signature.slice(0, 240) : undefined,
      lesson_signature:
        typeof item.lesson_signature === 'string' ? item.lesson_signature.slice(0, 240) : undefined,
    }))
    .filter((item) => Boolean(item.title || item.lesson || item.plot_signature));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/untold/generate-story', async (req, res) => {
    try {
      const avoidIdeas = sanitizeAvoidIdeas(req.body?.avoidIdeas);
      const pkg = await generateUntoldStoryWithGemini(avoidIdeas);
      res.json(pkg);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Verhaal genereren met Gemini is mislukt.';
      const status =
        message.includes('GEMINI_API_KEY ontbreekt') || message.includes('ongeldig')
          ? 503
          : message.includes('429')
            ? 429
            : 500;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/unspoken/generate-video', async (req, res) => {
    try {
      const result = await generateUnspokenVideoWithGemini({
        topic: String(req.body?.topic ?? ''),
        styleProfile: req.body?.styleProfile,
        targetSeconds: req.body?.targetSeconds,
      });
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Video genereren met Gemini is mislukt.';
      const status =
        message.includes('GEMINI_API_KEY ontbreekt') || message.includes('ongeldig')
          ? 503
          : message.includes('429')
            ? 429
            : message.includes('Typ eerst')
              ? 400
              : 500;
      res.status(status).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
