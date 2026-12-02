import type { ApiRequest, ApiResponse } from './_shared.ts';

export default function handler(_req: ApiRequest, res: ApiResponse): void {
  res.status(200).json({ ok: true, service: 'ivac-multidesk', platform: 'vercel', time: Date.now() });
}
