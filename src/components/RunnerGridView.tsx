import {
  CheckCircle2,
  Copy,
  Edit3,
  KeyRound,
  Pause,
  Play,
  RotateCcw,
  Search,
  Square,
  Terminal,
  Trash2,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ApplicantProfile, ExecutionMode, Language, RunnerStatus } from '../types';
import { getText } from '../i18n';
import { STAGE_ORDER } from '../utils/ivacConstants';

interface RunnerGridViewProps {
  lang: Language;
  profiles: ApplicantProfile[];
  executionMode: ExecutionMode;
  bridgeConnected: boolean;
  stats: {
    activeCount: number;
    awaitingOtpCount: number;
    totalAttempts: number;
    bookedCount: number;
  };
  onToggleSelect: (id: string, selected: boolean) => void;
  onSelectAll: (selected: boolean) => void;
  onStart: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onStop: (id: string) => void;
  onSubmitOtp: (id: string, code: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onLoadSamples: () => void;
  onQuickAdd5: () => void;
  onAddApplicant: () => void;
  onOpenBridge: () => void;
}

type FilterTab = 'all' | 'running' | 'otp' | 'booked';

export function RunnerGridView({
  lang,
  profiles,
  executionMode,
  bridgeConnected,
  stats,
  onToggleSelect,
  onSelectAll,
  onStart,
  onPause,
  onResume,
  onStop,
  onSubmitOtp,
  onEdit,
  onRemove,
  onLoadSamples,
  onQuickAdd5,
  onAddApplicant,
  onOpenBridge,
}: RunnerGridViewProps) {
  const txt = getText(lang);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [otpDrafts, setOtpDrafts] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (filter === 'running') {
        if (p.runtime.status !== 'running' && p.runtime.status !== 'queued' && p.runtime.status !== 'paused') {
          return false;
        }
      } else if (filter === 'otp') {
        if (p.runtime.status !== 'awaiting_otp') return false;
      } else if (filter === 'booked') {
        if (p.runtime.status !== 'reserved' && p.runtime.status !== 'payment_ready') return false;
      }

      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.ivacCenter.toLowerCase().includes(q) ||
        p.mission.toLowerCase().includes(q)
      );
    });
  }, [profiles, filter, search]);

  const inspectedProfile = useMemo(
    () => profiles.find((p) => p.id === inspectedId) ?? profiles[0] ?? null,
    [profiles, inspectedId]
  );

  const allSelected = profiles.length > 0 && profiles.every((p) => p.selected);

  const renderStatusText = (status: RunnerStatus) => {
    const label = txt.statuses[status] || status;
    switch (status) {
      case 'running':
        return <span className="font-medium text-emerald-700 dark:text-emerald-400">{label}</span>;
      case 'awaiting_otp':
        return <span className="font-medium text-amber-700 dark:text-amber-400">{label}</span>;
      case 'paused':
      case 'cooldown':
        return <span className="font-medium text-amber-600 dark:text-amber-300">{label}</span>;
      case 'reserved':
      case 'payment_ready':
        return <span className="font-semibold text-emerald-700 dark:text-emerald-300">{label}</span>;
      case 'error':
        return <span className="font-medium text-rose-700 dark:text-rose-400">{label}</span>;
      default:
        return <span className="text-slate-500 dark:text-slate-400">{label}</span>;
    }
  };

  const handleCopyPay = async (p: ApplicantProfile) => {
    if (!p.runtime.paymentUrl) return;
    try {
      await navigator.clipboard.writeText(p.runtime.paymentUrl);
      setCopiedId(p.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6 space-y-6">
      {/* 4-column unboxed KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{txt.kpiActive}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {stats.activeCount} <span className="text-sm font-normal text-slate-400">/ {profiles.length}</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{txt.kpiAttempts}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {stats.totalAttempts}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{txt.kpiOtp}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-amber-600 dark:text-amber-400">
            {stats.awaitingOtpCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{txt.kpiBooked}</div>
          <div className="mt-1 font-mono-tabular text-2xl font-semibold text-emerald-600 dark:text-emerald-400">
            {stats.bookedCount}
          </div>
        </div>
      </div>

      {/* Mode notice banner when in Sandbox vs disconnected Live Chrome Bridge */}
      {executionMode === 'simulation' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-100/70 px-4 py-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
          <span>
            {lang === 'bn'
              ? 'স্যান্ডবক্স মোড চালু আছে — এখানে একসাথে যতজন ইচ্ছা ততজনের স্লট রোটেশন ও OTP প্রবাহ পরীক্ষা করতে পারবেন। রিয়েল appointment.ivacbd.com-এ ৫টি একাউন্ট একসাথে চালাতে লাইভ ক্রোম ব্রিজ যুক্ত করুন।'
              : 'Sandbox Mode active — test unlimited concurrent runners, OTP prompts, and round-robin slot pacing here. Switch to Live Chrome Bridge to run 5+ real appointment.ivacbd.com accounts simultaneously.'}
          </span>
          <button
            type="button"
            onClick={onOpenBridge}
            className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {txt.navBridge} →
          </button>
        </div>
      ) : !bridgeConnected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            {lang === 'bn'
              ? 'লাইভ ক্রোম ব্রিজ মোড নির্বাচিত, কিন্তু এক্সটেনশন সংযুক্ত নেই। ক্রোম ব্রিজ ট্যাব থেকে এক্সটেনশন (.zip) ডাউনলোড করে Extension ID কানেক্ট করুন।'
              : 'Live Chrome Bridge mode selected, but the extension is not connected yet. Download the extension (.zip) and connect its Extension ID in Chrome Bridge.'}
          </span>
          <button
            type="button"
            onClick={onOpenBridge}
            className="font-semibold text-amber-800 hover:underline dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {txt.navBridge} →
          </button>
        </div>
      ) : null}

      {/* Search & Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          {(
            [
              { id: 'all', label: `${txt.filterAll} (${profiles.length})` },
              { id: 'running', label: txt.filterRunning },
              { id: 'otp', label: `${txt.filterOtp} (${stats.awaitingOtpCount})` },
              { id: 'booked', label: `${txt.filterBooked} (${stats.bookedCount})` },
            ] as { id: FilterTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {profiles.length > 0 && (
            <button
              type="button"
              onClick={onQuickAdd5}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {txt.quickAdd5}
            </button>
          )}
          <div className="relative flex-1 sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={txt.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Empty State */}
      {profiles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
          <Users className="mx-auto h-8 w-8 text-slate-400" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            {txt.emptyQueueTitle}
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600 dark:text-slate-400">
            {txt.emptyQueueDesc}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onQuickAdd5}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              {txt.quickAdd5}
            </button>
            <button
              type="button"
              onClick={onAddApplicant}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              {txt.addApplicant}
            </button>
            <button
              type="button"
              onClick={onLoadSamples}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              {lang === 'bn' ? '৫ জন নমুনা যোগ করুন' : 'Load 5 Sample Applicants'}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Concurrent Table */}
          <div className="xl:col-span-8 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={(e) => onSelectAll(e.target.checked)}
                        aria-label="Select all applicants"
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                    </th>
                    <th className="px-3 py-3">{txt.colApplicant}</th>
                    <th className="px-3 py-3">{txt.colTarget}</th>
                    <th className="px-3 py-3">{txt.colProgress}</th>
                    <th className="px-4 py-3 text-right">{txt.colAction}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((p) => {
                    const st = p.runtime;
                    const stageIdx = STAGE_ORDER.indexOf(st.stage);
                    const isRunning = st.status === 'running';
                    const isPaused = st.status === 'paused' || st.status === 'cooldown';
                    const isOtp = st.status === 'awaiting_otp';
                    const isWon = st.status === 'payment_ready' || st.status === 'reserved';
                    const isInspected = inspectedProfile?.id === p.id;
                    const draft = otpDrafts[p.id] || '';

                    return (
                      <tr
                        key={p.id}
                        onClick={() => setInspectedId(p.id)}
                        className={`transition-colors cursor-pointer ${
                          isInspected
                            ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-4 py-3.5 align-top" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={p.selected}
                            onChange={(e) => onToggleSelect(p.id, e.target.checked)}
                            aria-label={`Select ${p.name}`}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                        </td>

                        <td className="px-3 py-3.5 align-top">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono-tabular">{p.phone || 'No phone'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{p.files.length} PDF</span>
                            {st.boundTabId != null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-tabular text-emerald-700 dark:text-emerald-400">
                                  Tab #{st.boundTabId}
                                </span>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-3.5 align-top text-xs">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{p.ivacCenter}</div>
                          <div className="mt-0.5 font-mono-tabular text-slate-500 dark:text-slate-400">
                            {p.preferredDates.length > 0
                              ? p.preferredDates.slice(0, 2).join(' · ') +
                                (p.preferredDates.length > 2 ? ` (+${p.preferredDates.length - 2})` : '')
                              : lang === 'bn'
                                ? 'সব খালি তারিখ'
                                : 'All open dates'}
                          </div>
                        </td>

                        <td className="px-3 py-3.5 align-top min-w-[230px]">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span>{renderStatusText(st.status)}</span>
                            <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                              {txt.stages[st.stage]} · #{st.attempts}
                            </span>
                          </div>

                          {/* 11-step progress rail */}
                          <div className="mt-1.5 grid grid-cols-11 gap-0.5" aria-label="Stage progress">
                            {STAGE_ORDER.map((step, i) => {
                              const done = stageIdx > i || isWon;
                              const active = stageIdx === i && !isWon;
                              return (
                                <span
                                  key={step}
                                  title={`${i + 1}. ${txt.stages[step]}`}
                                  className={`h-1.5 rounded-xs ${
                                    done
                                      ? 'bg-emerald-500'
                                      : active
                                        ? isOtp
                                          ? 'bg-amber-500'
                                          : 'bg-slate-900 dark:bg-emerald-300'
                                        : 'bg-slate-200 dark:bg-slate-800'
                                  }`}
                                />
                              );
                            })}
                          </div>

                          <div className="mt-1.5 truncate max-w-[260px] text-xs text-slate-500 dark:text-slate-400">
                            {st.stageMessage}
                          </div>

                          {/* Inline OTP Box when this runner reaches OTP stage */}
                          {isOtp && (
                            <div
                              className="mt-2 flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <KeyRound className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={draft}
                                onChange={(e) => {
                                  const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                                  setOtpDrafts((prev) => ({ ...prev, [p.id]: val }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && draft.length === 6) {
                                    onSubmitOtp(p.id, draft);
                                  }
                                }}
                                placeholder={txt.otpPlaceholder}
                                className="w-28 rounded border border-amber-400 bg-amber-50/50 px-2 py-1 font-mono-tabular text-xs font-semibold text-slate-900 focus:outline-none dark:border-amber-600 dark:bg-amber-950/30 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                disabled={draft.length !== 6}
                                onClick={() => onSubmitOtp(p.id, draft)}
                                className="rounded bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40 cursor-pointer"
                              >
                                {txt.submitOtp}
                              </button>
                            </div>
                          )}
                        </td>

                        <td
                          className="px-4 py-3.5 align-top text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            {isWon && st.paymentUrl ? (
                              <button
                                type="button"
                                onClick={() => handleCopyPay(p)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                {copiedId === p.id ? (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                <span>{copiedId === p.id ? txt.copied : txt.copyLink}</span>
                              </button>
                            ) : isRunning || isOtp ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onPause(p.id)}
                                  title={txt.pause}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-amber-600 hover:bg-amber-50 dark:border-slate-700 dark:text-amber-400 dark:hover:bg-amber-950/40 cursor-pointer"
                                >
                                  <Pause className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onStop(p.id)}
                                  title={txt.stop}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                                >
                                  <Square className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : isPaused ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onResume(p.id)}
                                  title={txt.resume}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-amber-500 text-white hover:bg-amber-600 cursor-pointer"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onStop(p.id)}
                                  title={txt.stop}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                                >
                                  <Square className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onStart(p.id)}
                                title={txt.start}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 cursor-pointer"
                              >
                                <Play className="h-3 w-3" />
                                <span>{txt.start}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onEdit(p.id)}
                              title={txt.edit}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => onRemove(p.id)}
                              title={txt.remove}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:border-rose-200 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right-hand Inspector Drawer */}
          <aside className="xl:col-span-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            {inspectedProfile ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {txt.inspectorTitle}
                    </div>
                    <h3 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
                      {inspectedProfile.name}
                    </h3>
                    <div className="mt-0.5 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                      {inspectedProfile.phone || '—'} · {inspectedProfile.mission}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEdit(inspectedProfile.id)}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {txt.edit}
                  </button>
                </div>

                {/* Metrics Row */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                    <div className="font-mono-tabular text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {inspectedProfile.runtime.attempts}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Attempts</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                    <div className="font-mono-tabular text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {inspectedProfile.runtime.cycle}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Cycle</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950/60">
                    <div className="font-mono-tabular text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                      {inspectedProfile.files.length}/4
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">PDFs</div>
                  </div>
                </div>

                {/* Payment link capture card if won */}
                {inspectedProfile.runtime.paymentUrl && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                    <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                      <span>Reserved · {inspectedProfile.runtime.reservedDate}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyPay(inspectedProfile)}
                        className="underline cursor-pointer"
                      >
                        {copiedId === inspectedProfile.id ? txt.copied : txt.copyLink}
                      </button>
                    </div>
                    <input
                      type="text"
                      readOnly
                      value={inspectedProfile.runtime.paymentUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="mt-2 w-full rounded border border-emerald-200 bg-white px-2 py-1 font-mono-tabular text-[11px] text-slate-800 dark:border-emerald-900 dark:bg-slate-950 dark:text-slate-200"
                    />
                  </div>
                )}

                {/* Webfiles summary */}
                <div>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {txt.webfilesLabel}
                  </div>
                  {inspectedProfile.files.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'bn' ? 'কোনো PDF যুক্ত করা হয়নি' : 'No PDF webfiles queued'}
                    </p>
                  ) : (
                    <ul className="mt-1.5 divide-y divide-slate-100 rounded-lg border border-slate-100 text-xs dark:divide-slate-800 dark:border-slate-800">
                      {inspectedProfile.files.map((f, idx) => (
                        <li key={f.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                          <span className="truncate text-slate-800 dark:text-slate-200">
                            {idx + 1}. {f.name}
                          </span>
                          <span className="font-mono-tabular text-[11px] text-slate-500 shrink-0">
                            {Math.round(f.sizeBytes / 1024)} KB
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Live Execution Log */}
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <Terminal className="h-3.5 w-3.5" />
                    <span>{txt.liveLogs}</span>
                  </div>
                  <div className="mt-1.5 h-60 overflow-y-auto rounded-lg border border-slate-200 bg-slate-950 p-2.5 font-mono-tabular text-[11px] leading-relaxed text-slate-300 dark:border-slate-800">
                    {inspectedProfile.runtime.logs.length === 0 ? (
                      <div className="py-12 text-center text-slate-500">
                        {lang === 'bn' ? 'এখনো কোনো লগ নেই' : 'No log events yet'}
                      </div>
                    ) : (
                      inspectedProfile.runtime.logs.map((entry) => (
                        <div key={entry.id} className="flex gap-2 border-b border-slate-900 py-1">
                          <span className="text-slate-500 shrink-0">
                            {new Date(entry.ts).toLocaleTimeString('en-GB', { hour12: false })}
                          </span>
                          <span
                            className={`w-9 shrink-0 font-semibold ${
                              entry.kind === 'OK'
                                ? 'text-emerald-400'
                                : entry.kind === 'ERR'
                                  ? 'text-rose-400'
                                  : entry.kind === 'WARN'
                                    ? 'text-amber-400'
                                    : 'text-sky-400'
                            }`}
                          >
                            {entry.kind}
                          </span>
                          <span className="break-words text-slate-200">{entry.message}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}
