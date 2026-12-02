import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { buildMultiTabExtensionBundle } from './src/utils/extensionGenerator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface OtpEntry {
  otp: string;
  phone: string;
  pairCode: string;
  receivedAt: number;
}

const otpStore = new Map<string, OtpEntry>();
const OTP_TTL_MS = 5 * 60 * 1000;

function cleanPhone(raw: unknown): string {
  return String(raw ?? '').replace(/[^\d]/g, '');
}

function cleanPair(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase();
}

function purgeExpiredOtps(): void {
  const now = Date.now();
  for (const [key, entry] of otpStore.entries()) {
    if (now - entry.receivedAt > OTP_TTL_MS) {
      otpStore.delete(key);
    }
  }
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ivac-multidesk', time: Date.now() });
  });

  // Companion Android SMS forwarder or manual relay pushes a 6-digit OTP here.
  app.post('/api/otp/push', (req, res) => {
    purgeExpiredOtps();
    const phone = cleanPhone(req.body?.phone);
    const pairCode = cleanPair(req.body?.pairCode);
    const digits = String(req.body?.otp ?? '').replace(/\D/g, '');

    if (!phone || !pairCode || digits.length < 4 || digits.length > 8) {
      res.status(400).json({ ok: false, error: 'Valid phone, pairCode, and 4-8 digit otp are required.' });
      return;
    }

    const key = `${pairCode}::${phone}`;
    const entry: OtpEntry = {
      otp: digits,
      phone,
      pairCode,
      receivedAt: Date.now(),
    };
    otpStore.set(key, entry);
    res.json({ ok: true, receivedAt: entry.receivedAt });
  });

  // Concurrent runners poll for their specific (phone, pairCode) pair.
  app.post('/api/otp/poll', (req, res) => {
    purgeExpiredOtps();
    const phone = cleanPhone(req.body?.phone);
    const pairCode = cleanPair(req.body?.pairCode);
    const since = Number(req.body?.since || 0);

    if (!phone || !pairCode) {
      res.status(400).json({ ok: false, error: 'phone and pairCode are required.' });
      return;
    }

    const key = `${pairCode}::${phone}`;
    const entry = otpStore.get(key);
    if (!entry || entry.receivedAt < since) {
      res.json({ ok: false, waiting: true });
      return;
    }

    res.json({ ok: true, otp: entry.otp, receivedAt: entry.receivedAt });
  });

  app.post('/api/otp/consume', (req, res) => {
    const phone = cleanPhone(req.body?.phone);
    const pairCode = cleanPair(req.body?.pairCode);
    if (phone && pairCode) {
      otpStore.delete(`${pairCode}::${phone}`);
    }
    res.json({ ok: true });
  });

  // One-click complete Chrome Extension ZIP download (ready for Load unpacked)
  app.get('/api/extension/ivac-multidesk-extension.zip', async (req, res) => {
    try {
      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const host = req.get('x-forwarded-host') || req.get('host') || 'localhost:3000';
      const origin = `${proto}://${host}`;

      const zip = new JSZip();
      const folder = zip.folder('ivac-multidesk-extension');
      if (!folder) throw new Error('Could not initialize zip folder');

      const generated = buildMultiTabExtensionBundle(origin);
      for (const file of generated) {
        folder.file(file.filename, file.content);
      }

      const assetsDir = path.resolve(__dirname, 'public/assets/aistudio');
      const staticFiles: [string, string][] = [
        ['page_8e8cb62a.js', 'page.js'],
        ['dom_47c97520.js', 'dom.js'],
        ['content_497b53a8.js', 'content.js'],
        ['panel_f72c9ce3.js', 'panel.js'],
        ['config_95e2efc9.js', 'config.js'],
        ['offscreen_1e59c959.html', 'offscreen.html'],
        ['offscreen_53bee64a.js', 'offscreen.js'],
        ['popup_0294a1df.html', 'popup.html'],
        ['popup_c417c29a.css', 'popup.css'],
        ['popup_9e39fcd2.js', 'popup.js'],
      ];

      for (const [srcName, destName] of staticFiles) {
        const srcPath = path.join(assetsDir, srcName);
        if (fs.existsSync(srcPath)) {
          folder.file(destName, fs.readFileSync(srcPath));
        }
      }

      const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="ivac-multidesk-extension.zip"');
      res.send(buf);
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message || 'Failed to build extension archive' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`IVAC MultiDesk running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
