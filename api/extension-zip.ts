import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { buildMultiTabExtensionBundle } from '../src/utils/extensionGenerator.ts';
import type { ApiRequest, ApiResponse } from './_shared.ts';

const STATIC_FILES: [string, string][] = [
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

function getHeader(req: ApiRequest, name: string): string {
  const v = req.headers[name.toLowerCase()];
  if (Array.isArray(v)) return v[0] || '';
  return v || '';
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    const proto = getHeader(req, 'x-forwarded-proto') || 'https';
    const host = getHeader(req, 'x-forwarded-host') || getHeader(req, 'host') || 'localhost:3000';
    const origin = `${proto}://${host}`;

    const zip = new JSZip();
    const folder = zip.folder('ivac-multidesk-extension');
    if (!folder) throw new Error('Could not initialize zip folder');

    const generated = buildMultiTabExtensionBundle(origin);
    for (const file of generated) {
      folder.file(file.filename, file.content);
    }

    const assetsDir = path.resolve(process.cwd(), 'public/assets/aistudio');

    for (const [srcName, destName] of STATIC_FILES) {
      const localPath = path.join(assetsDir, srcName);
      if (fs.existsSync(localPath)) {
        folder.file(destName, fs.readFileSync(localPath));
      } else {
        const assetRes = await fetch(`${origin}/assets/aistudio/${srcName}`);
        if (assetRes.ok) {
          const buf = Buffer.from(await assetRes.arrayBuffer());
          folder.file(destName, buf);
        }
      }
    }

    const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="ivac-multidesk-extension.zip"');
    res.status(200).send(buf);
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message || 'Failed to build extension archive' });
  }
}
