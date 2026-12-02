import { cleanPair, cleanPhone, otpStore, parseBody } from '../_shared.ts';
import type { ApiRequest, ApiResponse } from '../_shared.ts';

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  const body = parseBody(req);
  const phone = cleanPhone(body.phone);
  const pairCode = cleanPair(body.pairCode);
  if (phone && pairCode) {
    otpStore.delete(`${pairCode}::${phone}`);
  }
  res.status(200).json({ ok: true });
}
