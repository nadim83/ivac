export type Language = 'en' | 'bn';
export type ThemeMode = 'light' | 'dark';
export type AppView = 'queue' | 'editor' | 'vault' | 'bridge';
export type ExecutionMode = 'bridge' | 'simulation';

export type BookingStage =
  | 'signin'
  | 'otp'
  | 'notice'
  | 'appointment'
  | 'nextstep'
  | 'proceed'
  | 'upload'
  | 'confirm'
  | 'mission'
  | 'slot'
  | 'payment'
  | 'reserved'
  | 'unknown';

export type RunnerStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'paused'
  | 'awaiting_otp'
  | 'cooldown'
  | 'reserved'
  | 'payment_ready'
  | 'error';

export interface WebfileEntry {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  b64: string;
  primary: boolean;
  uploadStatus: 'pending' | 'uploading' | 'done' | 'failed';
  tries: number;
}

export interface AutomationToggles {
  signin: boolean;
  otp: boolean;
  dismiss: boolean;
  nav: boolean;
  upload: boolean;
  mission: boolean;
  slot: boolean;
  apiMode: boolean;
}

export interface PacingSettings {
  roundRobinDelayMs: number;
  rateLimitDelayMs: number;
  scanMonths: number;
  minGapMs: number;
  cooldownAfter429: number;
  cooldownMinutes: number;
}

export interface LogEntry {
  id: string;
  ts: number;
  kind: 'OK' | 'INFO' | 'WARN' | 'ERR';
  message: string;
}

export interface ApplicantRuntime {
  status: RunnerStatus;
  stage: BookingStage;
  stageMessage: string;
  attempts: number;
  cycle: number;
  currentDate: string;
  availableDates: string[];
  nextAttemptAt: number | null;
  paceLabel: string;
  turnstileToken: string | null;
  boundTabId: number | null;
  boundTabTitle: string | null;
  paymentUrl: string;
  reservedDate: string;
  reservationId: string;
  reserveTtlSeconds: number | null;
  pauseReason: string;
  pauseUntil: number | null;
  lastError: string;
  logs: LogEntry[];
}

export interface ApplicantProfile {
  id: string;
  name: string;
  selected: boolean;
  phone: string;
  password: string;
  mission: string;
  ivacCenter: string;
  preferredDates: string[];
  files: WebfileEntry[];
  toggles: AutomationToggles;
  pacing: PacingSettings;
  runtime: ApplicantRuntime;
}

export interface PaymentRecord {
  id: string;
  profileId: string;
  profileName: string;
  phone: string;
  mission: string;
  ivacCenter: string;
  appointmentDate: string;
  reservationId: string;
  webviewUrl: string;
  capturedAt: number;
  copied: boolean;
}

export interface BridgeTabInfo {
  tabId: number;
  windowId: number;
  incognito: boolean;
  url: string;
  title: string;
  stage: BookingStage;
  running: boolean;
  hasTurnstile: boolean;
  boundProfileId: string | null;
}

export interface BridgeState {
  extensionId: string;
  connected: boolean;
  version: string | null;
  lastError: string | null;
  tabs: BridgeTabInfo[];
}
