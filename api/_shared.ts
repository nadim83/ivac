export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (data: unknown) => void;
  send: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

export interface OtpEntry {
  otp: string;
  phone: string;
  pairCode: string;
  receivedAt: number;
}

const globalForOtp = globalThis as unknown as {
  __ivacOtpStore?: Map<string, OtpEntry>;
};

export const otpStore: Map<string, OtpEntry> =
  globalForOtp.__ivacOtpStore ?? (globalForOtp.__ivacOtpStore = new Map<string, OtpEntry>());

const OTP_TTL_MS = 5 * 60 * 1000;

export function cleanPhone(raw: unknown): string {
  return String(raw ?? '').replace(/[^\d]/g, '');
}

export function cleanPair(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase();
}

export function purgeExpiredOtps(): void {
  const now = Date.now();
  for (const [key, entry] of otpStore.entries()) {
    if (now - entry.receivedAt > OTP_TTL_MS) {
      otpStore.delete(key);
    }
  }
}

export function parseBody(req: ApiRequest): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  return {};
}
