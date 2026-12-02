import { cleanPair, cleanPhone, otpStore, parseBody, purgeExpiredOtps } from '../_shared.ts';
import type { ApiRequest, ApiResponse, OtpEntry } from '../_shared.ts';

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  purgeExpiredOtps();
  const body = parseBody(req);
  const phone = cleanPhone(body.phone);
  const pairCode = cleanPair(body.pairCode);
  const digits = String(body.otp ?? '').replace(/\D/g, '');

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
  res.status(200).json({ ok: true, receivedAt: entry.receivedAt });
}
