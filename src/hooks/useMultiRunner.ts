import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ApplicantProfile,
  BookingStage,
  BridgeState,
  BridgeTabInfo,
  ExecutionMode,
  LogEntry,
  PaymentRecord,
  RunnerStatus,
} from '../types';
import {
  CENTRES,
  MISSIONS,
  STAGE_ORDER,
  createBlankProfile,
  createInitialRuntime,
  mintPairCode,
  resolveCanonicalName,
} from '../utils/ivacConstants';
import { playAlertSound } from '../utils/sound';

const STORAGE_PROFILES_KEY = 'ivac_multidesk_profiles_v1';
const STORAGE_PAYMENTS_KEY = 'ivac_multidesk_payments_v1';
const STORAGE_SETTINGS_KEY = 'ivac_multidesk_settings_v1';

interface ChromeRuntimeApi {
  sendMessage: (
    extensionId: string,
    message: unknown,
    callback: (response: unknown) => void
  ) => void;
  connect: (extensionId: string, connectInfo?: { name?: string }) => {
    onMessage: { addListener: (cb: (msg: unknown) => void) => void };
    onDisconnect: { addListener: (cb: () => void) => void };
    postMessage: (msg: unknown) => void;
    disconnect: () => void;
  };
  lastError?: { message?: string };
}

function getChromeRuntime(): ChromeRuntimeApi | null {
  const w = window as unknown as { chrome?: { runtime?: ChromeRuntimeApi } };
  if (w.chrome?.runtime?.sendMessage) return w.chrome.runtime;
  return null;
}

function makeLog(kind: LogEntry['kind'], message: string): LogEntry {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ts: Date.now(),
    kind,
    message,
  };
}

export function useMultiRunner() {
  const [profiles, setProfiles] = useState<ApplicantProfile[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PROFILES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ApplicantProfile[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage parse failure
    }
    return [];
  });

  const [payments, setPayments] = useState<PaymentRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PAYMENTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PaymentRecord[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore
    }
    return [];
  });

  const [maxConcurrency, setMaxConcurrency] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.maxConcurrency === 'number') return parsed.maxConcurrency;
      }
    } catch {
      // Ignore
    }
    return 0; // 0 = Unlimited simultaneous runners
  });

  const [executionMode, setExecutionMode] = useState<ExecutionMode>('simulation');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [soundVolume, setSoundVolume] = useState<number>(0.85);
  const [pairCode, setPairCode] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.pairCode) return parsed.pairCode;
      }
    } catch {
      // Ignore
    }
    return mintPairCode();
  });
  const [otpRelayEnabled, setOtpRelayEnabled] = useState<boolean>(true);

  const [bridge, setBridge] = useState<BridgeState>(() => {
    let savedExtId = '';
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.extensionId === 'string') savedExtId = parsed.extensionId;
      }
    } catch {
      // Ignore
    }
    return {
      extensionId: savedExtId,
      connected: false,
      version: null,
      lastError: null,
      tabs: [],
    };
  });

  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;

  const simTimersRef = useRef<Map<string, number>>(new Map());
  const otpPollTimersRef = useRef<Map<string, number>>(new Map());
  const bridgePortRef = useRef<ReturnType<ChromeRuntimeApi['connect']> | null>(null);
  const bridgeKeepAliveRef = useRef<number | null>(null);
  const bridgeReconnectRef = useRef<number | null>(null);
  const bridgeConnectedRef = useRef(false);
  bridgeConnectedRef.current = bridge.connected;
  const openBridgePortRef = useRef<(extId: string) => void>(() => {});

  // Persist profiles (strip heavy runtime logs > 60 lines to keep localStorage fast)
  useEffect(() => {
    try {
      const compact = profiles.map((p) => ({
        ...p,
        runtime: {
          ...p.runtime,
          logs: p.runtime.logs.slice(-60),
        },
      }));
      localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(compact));
    } catch {
      // Handle quota gracefully
    }
  }, [profiles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PAYMENTS_KEY, JSON.stringify(payments));
    } catch {
      // Ignore
    }
  }, [payments]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_SETTINGS_KEY,
        JSON.stringify({
          maxConcurrency,
          pairCode,
          soundEnabled,
          soundVolume,
          otpRelayEnabled,
          extensionId: bridge.extensionId,
        })
      );
    } catch {
      // Ignore
    }
  }, [maxConcurrency, pairCode, soundEnabled, soundVolume, otpRelayEnabled, bridge.extensionId]);

  const updateProfileRuntime = useCallback(
    (profileId: string, updater: (prev: ApplicantProfile['runtime']) => ApplicantProfile['runtime']) => {
      setProfiles((prev) =>
        prev.map((p) => (p.id === profileId ? { ...p, runtime: updater(p.runtime) } : p))
      );
    },
    []
  );

  const appendLog = useCallback(
    (profileId: string, kind: LogEntry['kind'], message: string) => {
      updateProfileRuntime(profileId, (rt) => ({
        ...rt,
        logs: [...rt.logs.slice(-79), makeLog(kind, message)],
      }));
    },
    [updateProfileRuntime]
  );

  const recordPaymentCapture = useCallback(
    (profile: ApplicantProfile, webviewUrl: string, appointmentDate: string, reservationId: string) => {
      playAlertSound('siren', 3, soundVolume, soundEnabled);
      setPayments((prev) => {
        if (prev.some((x) => x.webviewUrl === webviewUrl && x.profileId === profile.id)) return prev;
        const entry: PaymentRecord = {
          id: `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          profileId: profile.id,
          profileName: profile.name,
          phone: profile.phone || '—',
          mission: profile.mission,
          ivacCenter: profile.ivacCenter,
          appointmentDate,
          reservationId,
          webviewUrl,
          capturedAt: Date.now(),
          copied: false,
        };
        return [entry, ...prev];
      });
    },
    [soundEnabled, soundVolume]
  );

  const clearRunnerTimers = useCallback((profileId: string) => {
    const t = simTimersRef.current.get(profileId);
    if (t) {
      window.clearTimeout(t);
      simTimersRef.current.delete(profileId);
    }
    const o = otpPollTimersRef.current.get(profileId);
    if (o) {
      window.clearInterval(o);
      otpPollTimersRef.current.delete(profileId);
    }
  }, []);

  // Poll our Express server's /api/otp/poll for a specific applicant's phone
  const startServerOtpPoll = useCallback(
    (profileId: string, phone: string, onCode: (code: string) => void) => {
      if (!otpRelayEnabled || !phone) return;
      const existing = otpPollTimersRef.current.get(profileId);
      if (existing) window.clearInterval(existing);
      const startedAt = Date.now() - 10000;

      const intervalId = window.setInterval(async () => {
        try {
          const res = await fetch('/api/otp/poll', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone, pairCode, since: startedAt }),
          });
          if (!res.ok) return;
          const data = (await res.json()) as { ok?: boolean; otp?: string };
          if (data.ok && data.otp) {
            window.clearInterval(intervalId);
            otpPollTimersRef.current.delete(profileId);
            await fetch('/api/otp/consume', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ phone, pairCode }),
            }).catch(() => {});
            onCode(data.otp);
          }
        } catch {
          // Ignore transient network errors while polling
        }
      }, 2000);

      otpPollTimersRef.current.set(profileId, intervalId);
    },
    [otpRelayEnabled, pairCode]
  );

  // Send OTP code to a specific concurrent applicant
  const submitApplicantOtp = useCallback(
    async (profileId: string, code: string) => {
      const clean = code.replace(/\D/g, '').slice(0, 6);
      if (clean.length !== 6) return;

      const profile = profilesRef.current.find((p) => p.id === profileId);
      if (!profile) return;

      const o = otpPollTimersRef.current.get(profileId);
      if (o) {
        window.clearInterval(o);
        otpPollTimersRef.current.delete(profileId);
      }

      if (executionMode === 'bridge' && bridge.connected && profile.runtime.boundTabId != null) {
        const chromeRt = getChromeRuntime();
        if (chromeRt) {
          chromeRt.sendMessage(
            bridge.extensionId,
            {
              action: 'bridge_tabCommand',
              data: {
                tabId: profile.runtime.boundTabId,
                command: 'submitOtp',
                data: { code: clean },
                timeout: 120000,
              },
            },
            () => {}
          );
        }
        appendLog(profileId, 'OK', 'Dispatched 6-digit OTP to Chrome tab #' + profile.runtime.boundTabId);
        updateProfileRuntime(profileId, (rt) => ({
          ...rt,
          status: 'running',
          stage: 'notice',
          stageMessage: 'Verifying OTP in tab...',
        }));
        return;
      }

      // Sandbox concurrent transition
      appendLog(profileId, 'OK', 'OTP verified for ' + (profile.phone || profile.name));
      playAlertSound('success', 1, soundVolume, soundEnabled);
      updateProfileRuntime(profileId, (rt) => ({
        ...rt,
        status: 'running',
        stage: 'notice',
        stageMessage: 'OTP verified — dismissing notices...',
      }));
    },
    [appendLog, bridge.connected, bridge.extensionId, executionMode, soundEnabled, soundVolume, updateProfileRuntime]
  );

  // Sandbox concurrent runner step machine (isolated per applicant!)
  const scheduleSimStep = useCallback(
    (profileId: string, delayMs = 900) => {
      const existing = simTimersRef.current.get(profileId);
      if (existing) window.clearTimeout(existing);

      const tid = window.setTimeout(() => {
        simTimersRef.current.delete(profileId);
        const current = profilesRef.current.find((p) => p.id === profileId);
        if (!current) return;
        const rt = current.runtime;
        if (rt.status !== 'running') return;

        const nextStageMap: Record<BookingStage, BookingStage> = {
          unknown: 'signin',
          signin: 'otp',
          otp: 'notice',
          notice: 'appointment',
          appointment: 'nextstep',
          nextstep: 'proceed',
          proceed: 'upload',
          upload: 'confirm',
          confirm: 'mission',
          mission: 'slot',
          slot: 'slot',
          payment: 'payment',
          reserved: 'reserved',
        };

        if (rt.stage === 'unknown' || rt.stage === 'signin') {
          updateProfileRuntime(profileId, (prev) => ({
            ...prev,
            stage: 'otp',
            status: 'awaiting_otp',
            stageMessage: `Waiting for 6-digit OTP (${current.phone || 'no phone set'})`,
            turnstileToken: `cf_${Math.random().toString(36).slice(2, 12)}`,
          }));
          appendLog(profileId, 'INFO', 'Turnstile minted · Sign-in submitted · Waiting for OTP');
          playAlertSound('otp', 1, soundVolume, soundEnabled);

          startServerOtpPoll(profileId, current.phone, (code) => {
            appendLog(profileId, 'OK', 'Auto-received OTP from phone relay');
            submitApplicantOtp(profileId, code);
          });
          return;
        }

        if (rt.stage === 'slot') {
          const datesPool =
            current.preferredDates.length > 0
              ? current.preferredDates
              : ['2026-12-14', '2026-12-15', '2026-12-17'];
          const nextAttempt = rt.attempts + 1;
          const dateIndex = (nextAttempt - 1) % datesPool.length;
          const targetDate = datesPool[dateIndex];
          const cycle = Math.floor((nextAttempt - 1) / datesPool.length) + 1;

          // After a few round-robin passes in sandbox mode, demonstrate a slot catch
          const caughtSlot = nextAttempt >= 4 && Math.random() < 0.45;
          if (caughtSlot) {
            const resId = `RSV-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
            const payUrl = `https://checkout.dgpay.net/payment/payment-methods?data=${encodeURIComponent(
              btoa(`${profileId}:${targetDate}:${resId}`)
            )}`;
            updateProfileRuntime(profileId, (prev) => ({
              ...prev,
              status: 'payment_ready',
              stage: 'payment',
              attempts: nextAttempt,
              cycle,
              currentDate: targetDate,
              availableDates: datesPool,
              reservedDate: targetDate,
              reservationId: resId,
              reserveTtlSeconds: 600,
              paymentUrl: payUrl,
              stageMessage: `Slot reserved (${targetDate}) · Payment link ready`,
            }));
            appendLog(profileId, 'OK', `RESERVED ${targetDate} (${resId}) — Payment link captured`);
            recordPaymentCapture(current, payUrl, targetDate, resId);
            return;
          }

          const gap = Math.max(2500, Math.min(current.pacing.roundRobinDelayMs, 6000));
          updateProfileRuntime(profileId, (prev) => ({
            ...prev,
            attempts: nextAttempt,
            cycle,
            currentDate: targetDate,
            availableDates: datesPool,
            nextAttemptAt: Date.now() + gap,
            paceLabel: `Round-robin · ${Math.round(current.pacing.roundRobinDelayMs / 1000)}s cfg`,
            stageMessage: `Checking ${targetDate} (cycle ${cycle}, try #${nextAttempt})`,
          }));
          appendLog(profileId, 'INFO', `Round-robin ${targetDate} → FULL (next in ${Math.round(gap / 1000)}s)`);
          scheduleSimStep(profileId, gap);
          return;
        }

        const nextStage = nextStageMap[rt.stage] || 'slot';
        if (nextStage === 'slot') {
          playAlertSound('siren', 1, soundVolume, soundEnabled);
        }

        const stageMessages: Partial<Record<BookingStage, string>> = {
          notice: 'Dismissing notice popups...',
          appointment: 'Opening Take Your Appointment...',
          nextstep: 'Clicking Next Step...',
          proceed: 'Confirming proceed modal...',
          upload: `Uploading ${current.files.length || 1} webfile PDF(s)...`,
          confirm: 'Confirming applicant details...',
          mission: `Selecting ${current.mission} · ${current.ivacCenter}`,
          slot: 'Starting round-robin date scanner...',
        };

        updateProfileRuntime(profileId, (prev) => ({
          ...prev,
          stage: nextStage,
          stageMessage: stageMessages[nextStage] || `Stage: ${nextStage}`,
        }));
        appendLog(profileId, 'INFO', stageMessages[nextStage] || `Entered ${nextStage}`);
        scheduleSimStep(profileId, 1100);
      }, delayMs);

      simTimersRef.current.set(profileId, tid);
    },
    [
      appendLog,
      recordPaymentCapture,
      soundEnabled,
      soundVolume,
      startServerOtpPoll,
      submitApplicantOtp,
      updateProfileRuntime,
    ]
  );

  // Watch for status transitions back to 'running' after OTP verification in Sandbox Mode
  useEffect(() => {
    if (executionMode !== 'simulation') return;
    for (const p of profiles) {
      if (
        p.runtime.status === 'running' &&
        p.runtime.stage !== 'unknown' &&
        p.runtime.stage !== 'otp' &&
        p.runtime.stage !== 'payment' &&
        !simTimersRef.current.has(p.id)
      ) {
        scheduleSimStep(p.id, 900);
      }
    }
  }, [executionMode, profiles, scheduleSimStep]);

  const startApplicant = useCallback(
    (profileId: string) => {
      const profile = profilesRef.current.find((p) => p.id === profileId);
      if (!profile) return;

      // Enforce concurrency cap if > 0
      if (maxConcurrency > 0) {
        const currentlyActive = profilesRef.current.filter(
          (p) =>
            p.id !== profileId &&
            (p.runtime.status === 'running' || p.runtime.status === 'awaiting_otp')
        ).length;
        if (currentlyActive >= maxConcurrency) {
          updateProfileRuntime(profileId, (rt) => ({
            ...rt,
            status: 'queued',
            stageMessage: `Queued (concurrency cap: ${maxConcurrency})`,
          }));
          appendLog(profileId, 'WARN', `Queued — ${currentlyActive}/${maxConcurrency} concurrent runners active`);
          return;
        }
      }

      // Canonicalize mission & center before starting
      const fixedMission = resolveCanonicalName(profile.mission, MISSIONS) || profile.mission;
      const fixedCenter = resolveCanonicalName(profile.ivacCenter, CENTRES) || profile.ivacCenter;

      if (executionMode === 'bridge') {
        const chromeRt = getChromeRuntime();
        if (!bridge.connected || !chromeRt) {
          updateProfileRuntime(profileId, (rt) => ({
            ...rt,
            status: 'error',
            lastError: 'Connect Chrome Multi-Tab Bridge first to drive live appointment.ivacbd.com tabs.',
            stageMessage: 'Chrome Bridge not connected',
          }));
          appendLog(profileId, 'WARN', 'Connect the Chrome Bridge first (Chrome Bridge tab).');
          return false;
        }
        const tabId = profile.runtime.boundTabId;
        if (tabId == null && (!profile.phone.trim() || !profile.password.trim())) {
          updateProfileRuntime(profileId, (rt) => ({
            ...rt,
            status: 'error',
            lastError: 'Enter Phone & IVAC Password (Edit) before running live.',
            stageMessage: 'Phone & IVAC password required — click Edit',
          }));
          appendLog(profileId, 'WARN', 'Skipped live launch: phone & password are empty (click Edit).');
          return false;
        }

        updateProfileRuntime(profileId, (rt) => ({
          ...rt,
          status: 'running',
          stage: 'signin',
          lastError: '',
          stageMessage:
            tabId != null
              ? `Starting live run on Chrome tab #${tabId}...`
              : 'Auto-opening isolated Chrome tab...',
        }));
        appendLog(
          profileId,
          'OK',
          tabId != null
            ? `Launching concurrent bridge runner on tab #${tabId}`
            : 'Auto-opening a dedicated IVAC tab and starting flow...'
        );

        const payloadCfg = {
          phone: profile.phone,
          password: profile.password,
          mission: fixedMission,
          ivacCenter: fixedCenter,
          preferredDates: profile.preferredDates,
          scanMonths: profile.pacing.scanMonths,
          files: profile.files.map((f) => ({
            name: f.name,
            mime: f.mime,
            b64: f.b64,
            primary: f.primary,
          })),
          settings: {
            roundRobinDelay: profile.pacing.roundRobinDelayMs,
            rateLimitDelay: profile.pacing.rateLimitDelayMs,
            minGap: profile.pacing.minGapMs,
            cooldownAfter429: profile.pacing.cooldownAfter429,
            cooldownMs: profile.pacing.cooldownMinutes * 60000,
          },
          toggles: profile.toggles,
        };

        if (!bridgePortRef.current) {
          openBridgePortRef.current(bridge.extensionId);
        }

        chromeRt.sendMessage(
          bridge.extensionId,
          {
            action: 'bridge_launchBatch',
            data: {
              items: [{ profileId, cfg: payloadCfg, existingTabId: tabId }],
            },
          },
          (res: unknown) => {
            const r = res as {
              ok?: boolean;
              results?: { profileId: string; tabId?: number; ok: boolean; error?: string | null }[];
              tabs?: BridgeTabInfo[];
              error?: string;
            } | undefined;
            const item = r?.results?.[0];
            if (r?.tabs) {
              setBridge((prev) => ({ ...prev, tabs: r.tabs || prev.tabs }));
            }
            if (!r?.ok || !item?.ok) {
              const errMsg = item?.error || r?.error || 'Bridge launch failed';
              appendLog(profileId, 'ERR', errMsg);
              updateProfileRuntime(profileId, (rt) => ({
                ...rt,
                status: 'error',
                lastError: errMsg,
              }));
            } else if (item.tabId) {
              updateProfileRuntime(profileId, (rt) => ({
                ...rt,
                boundTabId: item.tabId ?? null,
                boundTabTitle: `IVAC Tab #${item.tabId}`,
                stageMessage: `Live runner active on Tab #${item.tabId}`,
              }));
            }
          }
        );
        return true;
      }

      // Sandbox Mode: start independent concurrent runner immediately
      updateProfileRuntime(profileId, (rt) => ({
        ...rt,
        status: 'running',
        stage: 'signin',
        lastError: '',
        attempts: 0,
        cycle: 0,
        paymentUrl: '',
        reservedDate: '',
        reservationId: '',
        stageMessage: `Starting (${fixedMission} · ${fixedCenter})...`,
      }));
      appendLog(profileId, 'OK', `Concurrent runner started (${fixedMission})`);
      scheduleSimStep(profileId, 800);
    },
    [
      appendLog,
      bridge.connected,
      bridge.extensionId,
      executionMode,
      maxConcurrency,
      scheduleSimStep,
      updateProfileRuntime,
    ]
  );

  const pauseApplicant = useCallback(
    (profileId: string) => {
      const profile = profilesRef.current.find((p) => p.id === profileId);
      if (!profile) return;
      clearRunnerTimers(profileId);

      if (executionMode === 'bridge' && bridge.connected && profile.runtime.boundTabId != null) {
        getChromeRuntime()?.sendMessage(
          bridge.extensionId,
          {
            action: 'bridge_tabCommand',
            data: { tabId: profile.runtime.boundTabId, command: 'pauseFlow', data: { reason: 'manual' } },
          },
          () => {}
        );
      }

      updateProfileRuntime(profileId, (rt) => ({
        ...rt,
        status: 'paused',
        pauseReason: 'manual',
        stageMessage: 'Paused by operator',
      }));
      appendLog(profileId, 'WARN', 'Runner paused');
    },
    [appendLog, bridge.connected, bridge.extensionId, clearRunnerTimers, executionMode, updateProfileRuntime]
  );

  const resumeApplicant = useCallback(
    (profileId: string) => {
      const profile = profilesRef.current.find((p) => p.id === profileId);
      if (!profile) return;

      if (executionMode === 'bridge' && bridge.connected && profile.runtime.boundTabId != null) {
        getChromeRuntime()?.sendMessage(
          bridge.extensionId,
          {
            action: 'bridge_tabCommand',
            data: { tabId: profile.runtime.boundTabId, command: 'resumeFlow', data: {} },
          },
          () => {}
        );
      }

      updateProfileRuntime(profileId, (rt) => ({
        ...rt,
        status: rt.stage === 'otp' ? 'awaiting_otp' : 'running',
        pauseReason: '',
        stageMessage: 'Resumed',
      }));
      appendLog(profileId, 'OK', 'Runner resumed');
      if (executionMode === 'simulation' && profile.runtime.stage !== 'otp') {
        scheduleSimStep(profileId, 600);
      }
    },
    [appendLog, bridge.connected, bridge.extensionId, executionMode, scheduleSimStep, updateProfileRuntime]
  );

  const stopApplicant = useCallback(
    (profileId: string) => {
      const profile = profilesRef.current.find((p) => p.id === profileId);
      clearRunnerTimers(profileId);

      if (profile && executionMode === 'bridge' && bridge.connected && profile.runtime.boundTabId != null) {
        getChromeRuntime()?.sendMessage(
          bridge.extensionId,
          {
            action: 'bridge_tabCommand',
            data: { tabId: profile.runtime.boundTabId, command: 'stopFlow', data: {} },
          },
          () => {}
        );
      }

      updateProfileRuntime(profileId, (rt) => ({
        ...rt,
        status: 'idle',
        pauseReason: '',
        nextAttemptAt: null,
        stageMessage: 'Stopped',
      }));
      appendLog(profileId, 'INFO', 'Runner stopped');
    },
    [appendLog, bridge.connected, bridge.extensionId, clearRunnerTimers, executionMode, updateProfileRuntime]
  );

  // Batch controls — launch or halt N applicants in parallel
  const launchBatch = useCallback(
    (targets: ApplicantProfile[]): { ok: boolean; needsBridge?: boolean } => {
      if (targets.length === 0) return { ok: true };
      if (executionMode === 'bridge') {
        const chromeRt = getChromeRuntime();
        if (!bridge.connected || !chromeRt) {
          return { ok: false, needsBridge: true };
        }

        const validTargets = targets.filter((profile) => {
          if (profile.runtime.boundTabId != null) return true;
          if (profile.phone.trim() && profile.password.trim()) return true;
          updateProfileRuntime(profile.id, (rt) => ({
            ...rt,
            status: 'error',
            lastError: 'Enter Phone & IVAC Password (Edit) before running live.',
            stageMessage: 'Phone & IVAC password required — click Edit',
          }));
          appendLog(profile.id, 'WARN', 'Skipped live launch: add phone & password first (click Edit).');
          return false;
        });

        if (validTargets.length === 0) {
          return { ok: false };
        }

        const items = validTargets.map((profile) => {
          const fixedMission = resolveCanonicalName(profile.mission, MISSIONS) || profile.mission;
          const fixedCenter = resolveCanonicalName(profile.ivacCenter, CENTRES) || profile.ivacCenter;
          updateProfileRuntime(profile.id, (rt) => ({
            ...rt,
            status: 'running',
            stage: 'signin',
            lastError: '',
            stageMessage:
              rt.boundTabId != null
                ? `Starting live run on tab #${rt.boundTabId}...`
                : 'Auto-opening isolated IVAC tab...',
          }));
          appendLog(profile.id, 'OK', 'Queued in live multi-tab batch launch');
          return {
            profileId: profile.id,
            existingTabId: profile.runtime.boundTabId,
            cfg: {
              phone: profile.phone,
              password: profile.password,
              mission: fixedMission,
              ivacCenter: fixedCenter,
              preferredDates: profile.preferredDates,
              scanMonths: profile.pacing.scanMonths,
              files: profile.files.map((f) => ({
                name: f.name,
                mime: f.mime,
                b64: f.b64,
                primary: f.primary,
              })),
              settings: {
                roundRobinDelay: profile.pacing.roundRobinDelayMs,
                rateLimitDelay: profile.pacing.rateLimitDelayMs,
                minGap: profile.pacing.minGapMs,
                cooldownAfter429: profile.pacing.cooldownAfter429,
                cooldownMs: profile.pacing.cooldownMinutes * 60000,
              },
              toggles: profile.toggles,
            },
          };
        });

        if (!bridgePortRef.current) {
          openBridgePortRef.current(bridge.extensionId);
        }

        chromeRt.sendMessage(
          bridge.extensionId,
          { action: 'bridge_launchBatch', data: { items } },
          (res: unknown) => {
            const r = res as {
              ok?: boolean;
              results?: { profileId: string; tabId?: number; ok: boolean; error?: string | null }[];
              tabs?: BridgeTabInfo[];
            } | undefined;
            if (r?.tabs) {
              setBridge((prev) => ({ ...prev, tabs: r.tabs || prev.tabs }));
            }
            (r?.results || []).forEach((item) => {
              if (!item.ok) {
                appendLog(item.profileId, 'ERR', item.error || 'Batch launch failed');
                updateProfileRuntime(item.profileId, (rt) => ({
                  ...rt,
                  status: 'error',
                  lastError: item.error || 'Batch launch failed',
                }));
              } else if (item.tabId) {
                updateProfileRuntime(item.profileId, (rt) => ({
                  ...rt,
                  boundTabId: item.tabId ?? null,
                  boundTabTitle: `IVAC Tab #${item.tabId}`,
                  stageMessage: `Live runner active on Tab #${item.tabId}`,
                }));
              }
            });
          }
        );
        return { ok: true };
      }

      targets.forEach((p, idx) => {
        window.setTimeout(() => startApplicant(p.id), idx * 140);
      });
      return { ok: true };
    },
    [
      appendLog,
      bridge.connected,
      bridge.extensionId,
      executionMode,
      startApplicant,
      updateProfileRuntime,
    ]
  );

  const startSelectedApplicants = useCallback(() => {
    const selected = profilesRef.current.filter(
      (p) => p.selected && p.runtime.status !== 'running' && p.runtime.status !== 'payment_ready'
    );
    return launchBatch(selected);
  }, [launchBatch]);

  const runAllApplicants = useCallback(() => {
    const runnable = profilesRef.current.filter(
      (p) => p.runtime.status !== 'running' && p.runtime.status !== 'awaiting_otp' && p.runtime.status !== 'payment_ready'
    );
    return launchBatch(runnable);
  }, [launchBatch]);

  const pauseAllApplicants = useCallback(() => {
    profilesRef.current.forEach((p) => {
      if (p.runtime.status === 'running' || p.runtime.status === 'awaiting_otp') {
        pauseApplicant(p.id);
      }
    });
  }, [pauseApplicant]);

  const stopAllApplicants = useCallback(() => {
    profilesRef.current.forEach((p) => {
      if (p.runtime.status !== 'idle' && p.runtime.status !== 'payment_ready' && p.runtime.status !== 'reserved') {
        stopApplicant(p.id);
      }
    });
  }, [stopApplicant]);

  const openBridgePort = useCallback(
    (extId: string) => {
      const chromeRt = getChromeRuntime();
      if (!chromeRt || !extId) return;

      if (bridgeReconnectRef.current) {
        window.clearTimeout(bridgeReconnectRef.current);
        bridgeReconnectRef.current = null;
      }
      if (bridgeKeepAliveRef.current) {
        window.clearInterval(bridgeKeepAliveRef.current);
        bridgeKeepAliveRef.current = null;
      }
      if (bridgePortRef.current) {
        try {
          bridgePortRef.current.disconnect();
        } catch {
          // Ignore
        }
        bridgePortRef.current = null;
      }

      const port = chromeRt.connect(extId, { name: 'ivac-multidesk' });
      port.onMessage.addListener((rawMsg: unknown) => {
        const msg = rawMsg as {
          action?: string;
          tabId?: number;
          profileId?: string;
          type?: string;
          payload?: Record<string, unknown>;
        };
        if (msg.action !== 'tabEvent' || !msg.profileId) return;
        const pid = msg.profileId;
        const p = msg.payload || {};

        if (msg.type === 'stage') {
          const rawStep = String(p.step || 'unknown');
          const step = (rawStep === 'reserve' ? 'slot' : rawStep) as BookingStage;
          if (step === 'slot') {
            playAlertSound('siren', 1, soundVolume, soundEnabled);
          }
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            stage: step,
            stageMessage: String(p.msg || step),
            status: step === 'payment' ? 'payment_ready' : rt.status === 'idle' ? 'running' : rt.status,
          }));
        } else if (msg.type === 'awaitingOtp') {
          playAlertSound('otp', 1, soundVolume, soundEnabled);
          const prof = profilesRef.current.find((x) => x.id === pid);
          const phone = String(p.phone || prof?.phone || '');
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            status: 'awaiting_otp',
            stage: 'otp',
            stageMessage: `Waiting for OTP (${phone})`,
          }));
          if (phone) {
            startServerOtpPoll(pid, phone, (code) => {
              appendLog(pid, 'OK', 'Auto-received OTP from phone relay — filling Chrome tab');
              submitApplicantOtp(pid, code);
            });
          }
        } else if (msg.type === 'otpVerified') {
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            status: 'running',
            stage: 'notice',
            stageMessage: 'OTP verified — continuing booking flow...',
          }));
        } else if (msg.type === 'attempt') {
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            attempts: Number(p.attempt || rt.attempts + 1),
            cycle: Number(p.cycle || rt.cycle),
            currentDate: String(p.date || ''),
          }));
        } else if (msg.type === 'tick') {
          const waitMs = Number(p.waitMs || 0);
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            nextAttemptAt: waitMs > 0 ? Date.now() + waitMs : null,
            paceLabel: p.reason ? `${String(p.reason)} · ${Math.round(waitMs / 1000)}s` : rt.paceLabel,
          }));
        } else if (msg.type === 'dates' && Array.isArray(p.dates)) {
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            availableDates: (p.dates as unknown[]).map((d) => String(d)),
          }));
        } else if (msg.type === 'paused') {
          const reason = String(p.reason || 'manual');
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            status: reason === 'cooldown' ? 'cooldown' : 'paused',
            pauseReason: reason,
            stageMessage: String(p.detail || `Paused (${reason})`),
          }));
        } else if (msg.type === 'resumed') {
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            status: 'running',
            pauseReason: '',
            stageMessage: 'Resumed live booking flow',
          }));
        } else if (msg.type === 'reserved') {
          playAlertSound('siren', 2, soundVolume, soundEnabled);
          const dt = String(p.appointmentDate || '');
          const rId = String(p.reservationId || '');
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            status: 'reserved',
            stage: 'reserved',
            reservedDate: dt || rt.reservedDate,
            reservationId: rId || rt.reservationId,
            stageMessage: `Slot reserved (${dt}) — waiting for payment link...`,
          }));
        } else if (msg.type === 'payment') {
          const url = String(p.webview_url || '');
          const prof = profilesRef.current.find((x) => x.id === pid);
          if (prof && url) {
            recordPaymentCapture(
              prof,
              url,
              prof.runtime.reservedDate || prof.runtime.currentDate || '—',
              prof.runtime.reservationId || ''
            );
          }
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            status: 'payment_ready',
            stage: 'payment',
            paymentUrl: url,
            stageMessage: 'Payment gateway captured — open Payment Vault!',
          }));
        } else if (msg.type === 'error') {
          const errMsg = String(p.message || 'Unknown error');
          appendLog(pid, 'ERR', errMsg);
          updateProfileRuntime(pid, (rt) => ({
            ...rt,
            lastError: errMsg,
          }));
        } else if (msg.type === 'log') {
          appendLog(pid, (String(p.kind || 'INFO').toUpperCase() as LogEntry['kind']) || 'INFO', String(p.message || ''));
        }
      });

      port.onDisconnect.addListener(() => {
        if (bridgePortRef.current === port) {
          bridgePortRef.current = null;
        }
        if (bridgeKeepAliveRef.current) {
          window.clearInterval(bridgeKeepAliveRef.current);
          bridgeKeepAliveRef.current = null;
        }
        if (bridgeConnectedRef.current && extId) {
          bridgeReconnectRef.current = window.setTimeout(() => openBridgePort(extId), 1500);
        }
      });

      bridgePortRef.current = port;
      bridgeKeepAliveRef.current = window.setInterval(() => {
        try {
          port.postMessage({ type: 'keepalive' });
        } catch {
          // Will trigger onDisconnect
        }
      }, 20000);
    },
    [
      appendLog,
      recordPaymentCapture,
      soundEnabled,
      soundVolume,
      startServerOtpPoll,
      submitApplicantOtp,
      updateProfileRuntime,
    ]
  );
  openBridgePortRef.current = openBridgePort;

  // Connect to Chrome Multi-Tab Extension Bridge
  const connectBridge = useCallback(
    (extensionIdInput: string) => {
      const extId = extensionIdInput.trim();
      const chromeRt = getChromeRuntime();
      if (!chromeRt || !extId) {
        setBridge((prev) => ({
          ...prev,
          extensionId: extId,
          connected: false,
          lastError: chromeRt
            ? 'Enter your Chrome Extension ID first.'
            : 'Open this website in Google Chrome / Edge to message an installed extension.',
        }));
        return;
      }

      chromeRt.sendMessage(extId, { action: 'bridge_ping' }, (res: unknown) => {
        if (chromeRt.lastError || !res) {
          setBridge((prev) => ({
            ...prev,
            extensionId: extId,
            connected: false,
            lastError: chromeRt.lastError?.message || 'Extension not found or externally_connectable origin mismatch.',
          }));
          return;
        }

        const r = res as { ok?: boolean; version?: string; tabs?: BridgeTabInfo[] };
        openBridgePort(extId);

        setBridge({
          extensionId: extId,
          connected: true,
          version: r.version || '20.2.0',
          lastError: null,
          tabs: r.tabs || [],
        });
        setExecutionMode('bridge');
      });
    },
    [openBridgePort]
  );

  // Auto-reconnect on initial load if extensionId was previously saved
  const autoConnectRanRef = useRef(false);
  useEffect(() => {
    if (autoConnectRanRef.current) return;
    autoConnectRanRef.current = true;
    if (bridge.extensionId && !bridge.connected && getChromeRuntime()) {
      connectBridge(bridge.extensionId);
    }
  }, [bridge.connected, bridge.extensionId, connectBridge]);

  const refreshBridgeTabs = useCallback(() => {
    const chromeRt = getChromeRuntime();
    if (!chromeRt || !bridge.connected || !bridge.extensionId) return;
    chromeRt.sendMessage(bridge.extensionId, { action: 'bridge_listTabs' }, (res: unknown) => {
      const r = res as { ok?: boolean; tabs?: BridgeTabInfo[] } | undefined;
      if (r?.ok && r.tabs) {
        setBridge((prev) => ({ ...prev, tabs: r.tabs || [] }));
      }
    });
  }, [bridge.connected, bridge.extensionId]);

  const bindTabToProfile = useCallback(
    (profileId: string, tabId: number | null) => {
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id === profileId) {
            const tab = bridge.tabs.find((t) => t.tabId === tabId);
            return {
              ...p,
              runtime: {
                ...p.runtime,
                boundTabId: tabId,
                boundTabTitle: tab ? tab.title : null,
              },
            };
          }
          if (tabId != null && p.runtime.boundTabId === tabId) {
            return {
              ...p,
              runtime: { ...p.runtime, boundTabId: null, boundTabTitle: null },
            };
          }
          return p;
        })
      );

      if (tabId != null && bridge.connected && bridge.extensionId) {
        getChromeRuntime()?.sendMessage(
          bridge.extensionId,
          { action: 'bridge_bindTab', data: { tabId, profileId } },
          () => refreshBridgeTabs()
        );
      }
    },
    [bridge.connected, bridge.extensionId, bridge.tabs, refreshBridgeTabs]
  );

  // Profile CRUD
  const addApplicant = useCallback((overrides?: Partial<ApplicantProfile>) => {
    const nextIdx = profilesRef.current.length + 1;
    const p = createBlankProfile(nextIdx, overrides);
    setProfiles((prev) => [...prev, p]);
    return p.id;
  }, []);

  const updateApplicant = useCallback((profileId: string, patch: Partial<ApplicantProfile>) => {
    setProfiles((prev) => prev.map((p) => (p.id === profileId ? { ...p, ...patch } : p)));
  }, []);

  const cloneApplicant = useCallback((profileId: string) => {
    const src = profilesRef.current.find((p) => p.id === profileId);
    if (!src) return null;
    const clone = createBlankProfile(profilesRef.current.length + 1, {
      name: `${src.name} (Copy)`,
      mission: src.mission,
      ivacCenter: src.ivacCenter,
      preferredDates: [...src.preferredDates],
      toggles: { ...src.toggles },
      pacing: { ...src.pacing },
      runtime: createInitialRuntime(),
    });
    setProfiles((prev) => [...prev, clone]);
    return clone.id;
  }, []);

  const removeApplicant = useCallback(
    (profileId: string) => {
      clearRunnerTimers(profileId);
      setProfiles((prev) => prev.filter((p) => p.id !== profileId));
    },
    [clearRunnerTimers]
  );

  const quickAddProfiles = useCallback((count = 5) => {
    setProfiles((prev) => {
      const created: ApplicantProfile[] = [];
      for (let i = 0; i < count; i++) {
        created.push(createBlankProfile(prev.length + i + 1));
      }
      return [...prev, ...created];
    });
  }, []);

  const loadSampleBatch = useCallback(() => {
    const samples: ApplicantProfile[] = [
      createBlankProfile(1, {
        name: 'Rahim Uddin',
        phone: '01711000001',
        mission: 'Dhaka',
        ivacCenter: 'IVAC, Dhaka (JFP)',
        preferredDates: ['2026-12-14', '2026-12-15'],
      }),
      createBlankProfile(2, {
        name: 'Nusrat Jahan',
        phone: '01819000002',
        mission: 'Chittagong',
        ivacCenter: 'IVAC, Chittagong',
        preferredDates: ['2026-12-16', '2026-12-18'],
      }),
      createBlankProfile(3, {
        name: 'Tanvir Ahmed',
        phone: '01912000003',
        mission: 'Sylhet',
        ivacCenter: 'IVAC, Sylhet',
        preferredDates: ['2026-12-15', '2026-12-20'],
      }),
      createBlankProfile(4, {
        name: 'Farhana Yasmin',
        phone: '01614000004',
        mission: 'Rajshahi',
        ivacCenter: 'IVAC, Rajshahi',
        preferredDates: ['2026-12-17', '2026-12-19'],
      }),
      createBlankProfile(5, {
        name: 'Mahmudul Hasan',
        phone: '01515000005',
        mission: 'Khulna',
        ivacCenter: 'IVAC, Khulna',
        preferredDates: ['2026-12-14', '2026-12-21'],
      }),
    ];
    setProfiles((prev) => [...prev, ...samples]);
  }, []);

  const markPaymentCopied = useCallback((paymentId: string) => {
    setPayments((prev) => prev.map((p) => (p.id === paymentId ? { ...p, copied: true } : p)));
  }, []);

  const clearPayments = useCallback(() => {
    setPayments([]);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      simTimersRef.current.forEach((t) => window.clearTimeout(t));
      otpPollTimersRef.current.forEach((t) => window.clearInterval(t));
      if (bridgeKeepAliveRef.current) window.clearInterval(bridgeKeepAliveRef.current);
      if (bridgeReconnectRef.current) window.clearTimeout(bridgeReconnectRef.current);
      if (bridgePortRef.current) {
        try {
          bridgePortRef.current.disconnect();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  // Compute global stats
  const activeCount = profiles.filter(
    (p) => p.runtime.status === 'running' || p.runtime.status === 'awaiting_otp'
  ).length;
  const awaitingOtpCount = profiles.filter((p) => p.runtime.status === 'awaiting_otp').length;
  const totalAttempts = profiles.reduce((acc, p) => acc + p.runtime.attempts, 0);
  const bookedCount = profiles.filter(
    (p) => p.runtime.status === 'reserved' || p.runtime.status === 'payment_ready'
  ).length;

  return {
    profiles,
    payments,
    maxConcurrency,
    setMaxConcurrency,
    executionMode,
    setExecutionMode,
    soundEnabled,
    setSoundEnabled,
    soundVolume,
    setSoundVolume,
    pairCode,
    setPairCode,
    otpRelayEnabled,
    setOtpRelayEnabled,
    bridge,
    stats: {
      activeCount,
      awaitingOtpCount,
      totalAttempts,
      bookedCount,
      stageCount: STAGE_ORDER.length,
    },
    addApplicant,
    quickAddProfiles,
    updateApplicant,
    cloneApplicant,
    removeApplicant,
    loadSampleBatch,
    startApplicant,
    pauseApplicant,
    resumeApplicant,
    stopApplicant,
    submitApplicantOtp,
    startSelectedApplicants,
    runAllApplicants,
    pauseAllApplicants,
    stopAllApplicants,
    connectBridge,
    refreshBridgeTabs,
    bindTabToProfile,
    markPaymentCopied,
    clearPayments,
  };
}
