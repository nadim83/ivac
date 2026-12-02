import { cleanPair, cleanPhone, otpStore, parseBody, purgeExpiredOtps } from '../_shared.ts';
import type { ApiRequest, ApiResponse } from '../_shared.ts';

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  purgeExpiredOtps();
  const body = parseBody(req);
  const phone = cleanPhone(body.phone);
  const pairCode = cleanPair(body.pairCode);
  const since = Number(body.since || 0);

  if (!phone || !pairCode) {
    res.status(400).json({ ok: false, error: 'phone and pairCode are required.' });
    return;
  }

  const key = `${pairCode}::${phone}`;
  const entry = otpStore.get(key);
  if (!entry || entry.receivedAt < since) {
    res.status(200).json({ ok: false, waiting: true });
    return;
  }

  res.status(200).json({ ok: true, otp: entry.otp, receivedAt: entry.receivedAt });
}
