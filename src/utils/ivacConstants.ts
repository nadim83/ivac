import type { ApplicantProfile, ApplicantRuntime, BookingStage } from '../types';

export const STAGE_ORDER: BookingStage[] = [
  'signin',
  'otp',
  'notice',
  'appointment',
  'nextstep',
  'proceed',
  'upload',
  'confirm',
  'mission',
  'slot',
  'payment',
];

export const MISSIONS = ['Dhaka', 'Chittagong', 'Rajshahi', 'Sylhet', 'Khulna'];

export const CENTRES = [
  'IVAC, Dhaka (JFP)',
  'IVAC, Chittagong',
  'IVAC, Rajshahi',
  'IVAC, Sylhet',
  'IVAC, Khulna',
  'IVAC, Cumilla',
  'IVAC, Noakhali',
  'IVAC, Brahmanbaria',
  'IVAC, Barishal',
  'IVAC, Mymensingh',
  'IVAC, Rangpur',
  'IVAC, Bogura',
  'IVAC, Jessore',
  'IVAC, Satkhira',
  'IVAC, Kushtia',
  'IVAC, Thakurgaon',
];

export const MAX_WEB_FILES = 4;
export const MAX_PREF_DATES = 4;
export const MAX_PDF_BYTES = 500 * 1024;

export function normalizeName(str: string): string {
  let s = String(str ?? '').toLowerCase();
  s = s.replace(/chattogram|chottogram|chattagram/g, 'chittagong');
  return s.replace(/[^a-z0-9]+/g, '');
}

export function matchName(a: string, b: string): boolean {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

export function resolveCanonicalName(typed: string, list: string[]): string | null {
  if (!typed.trim()) return null;
  const exact = list.find((n) => normalizeName(n) === normalizeName(typed));
  if (exact) return exact;
  return list.find((n) => matchName(n, typed)) ?? null;
}

export function createInitialRuntime(): ApplicantRuntime {
  return {
    status: 'idle',
    stage: 'unknown',
    stageMessage: 'Ready in queue',
    attempts: 0,
    cycle: 0,
    currentDate: '',
    availableDates: [],
    nextAttemptAt: null,
    paceLabel: 'Normal · 20s gap',
    turnstileToken: null,
    boundTabId: null,
    boundTabTitle: null,
    paymentUrl: '',
    reservedDate: '',
    reservationId: '',
    reserveTtlSeconds: null,
    pauseReason: '',
    pauseUntil: null,
    lastError: '',
    logs: [],
  };
}

export function createBlankProfile(index: number, overrides?: Partial<ApplicantProfile>): ApplicantProfile {
  const id = `app_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: `Applicant ${index}`,
    selected: true,
    phone: '',
    password: '',
    mission: 'Dhaka',
    ivacCenter: 'IVAC, Dhaka (JFP)',
    preferredDates: [],
    files: [],
    toggles: {
      signin: true,
      otp: true,
      dismiss: true,
      nav: true,
      upload: true,
      mission: true,
      slot: true,
      apiMode: false,
    },
    pacing: {
      roundRobinDelayMs: 20000,
      rateLimitDelayMs: 25000,
      scanMonths: 2,
      minGapMs: 8000,
      cooldownAfter429: 4,
      cooldownMinutes: 3,
    },
    runtime: createInitialRuntime(),
    ...overrides,
  };
}

export function mintPairCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[arr[i] % alphabet.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}
