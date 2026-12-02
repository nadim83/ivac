import { Calendar, ChevronLeft, ChevronRight, CopyPlus, Eye, EyeOff, FileUp, Plus, Trash2, X } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import type { ApplicantProfile, Language, WebfileEntry } from '../types';
import { getText } from '../i18n';
import {
  CENTRES,
  MAX_PDF_BYTES,
  MAX_PREF_DATES,
  MAX_WEB_FILES,
  MISSIONS,
  resolveCanonicalName,
} from '../utils/ivacConstants';

interface ApplicantEditorViewProps {
  lang: Language;
  profiles: ApplicantProfile[];
  selectedId: string | null;
  onSelectId: (id: string) => void;
  onUpdateProfile: (id: string, patch: Partial<ApplicantProfile>) => void;
  onAddProfile: () => void;
  onCloneProfile: (id: string) => void;
  onRemoveProfile: (id: string) => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(new Error('Failed to read PDF'));
    reader.readAsDataURL(file);
  });
}

export function ApplicantEditorView({
  lang,
  profiles,
  selectedId,
  onSelectId,
  onUpdateProfile,
  onAddProfile,
  onCloneProfile,
  onRemoveProfile,
}: ApplicantEditorViewProps) {
  const txt = getText(lang);
  const active = profiles.find((p) => p.id === selectedId) ?? profiles[0] ?? null;

  const [showPassword, setShowPassword] = useState(false);
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [uploadError, setUploadError] = useState<string | null>(null);

  if (!active) {
    return (
      <div className="mx-auto max-w-[1440px] px-6 py-12 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">{txt.emptyQueueTitle}</p>
        <button
          type="button"
          onClick={onAddProfile}
          className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
        >
          {txt.addApplicant}
        </button>
      </div>
    );
  }

  const handleToggleDate = (isoDate: string) => {
    const current = active.preferredDates;
    if (current.includes(isoDate)) {
      onUpdateProfile(active.id, { preferredDates: current.filter((d) => d !== isoDate) });
    } else if (current.length < MAX_PREF_DATES) {
      onUpdateProfile(active.id, { preferredDates: [...current, isoDate] });
    }
  };

  const handlePickPdf = async (e: ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (!picked.length) return;

    const nextFiles: WebfileEntry[] = [...active.files];
    for (const file of picked) {
      if (nextFiles.length >= MAX_WEB_FILES) {
        setUploadError(
          lang === 'bn'
            ? `সর্বোচ্চ ${MAX_WEB_FILES}টি PDF যোগ করা যাবে (১টি প্রধান + ৩টি অতিরিক্ত)।`
            : `Maximum ${MAX_WEB_FILES} PDFs allowed per applicant group (1 primary + 3 additional).`
        );
        break;
      }
      if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
        setUploadError(`${file.name} is not a PDF file.`);
        continue;
      }
      if (nextFiles.some((x) => x.name === file.name)) continue;

      const b64 = await readFileAsBase64(file);
      nextFiles.push({
        id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mime: file.type || 'application/pdf',
        sizeBytes: file.size,
        b64,
        primary: nextFiles.length === 0,
        uploadStatus: 'pending',
        tries: 0,
      });
    }

    onUpdateProfile(active.id, {
      files: nextFiles.map((f, idx) => ({ ...f, primary: idx === 0 })),
    });
  };

  const handleRemovePdf = (pdfId: string) => {
    const remaining = active.files
      .filter((f) => f.id !== pdfId)
      .map((f, idx) => ({ ...f, primary: idx === 0 }));
    onUpdateProfile(active.id, { files: remaining });
  };

  // Calendar math (Saturday-first grid, matching popup.js)
  const year = calMonth.getFullYear();
  const month = calMonth.getMonth();
  const startOffset = (new Date(year, month, 1).getDay() + 1) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dowLabels = lang === 'bn' ? ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র'] : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Applicant List */}
        <aside className="lg:col-span-3 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {lang === 'bn' ? 'আবেদনকারী তালিকা' : 'Applicant Profiles'} ({profiles.length})
            </span>
            <button
              type="button"
              onClick={onAddProfile}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{lang === 'bn' ? 'যোগ' : 'Add'}</span>
            </button>
          </div>
          <ul className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto dark:divide-slate-800">
            {profiles.map((p) => {
              const isSelected = p.id === active.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onSelectId(p.id)}
                    className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-sm font-medium ${
                          isSelected
                            ? 'text-emerald-800 dark:text-emerald-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {p.name}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-slate-500">
                        {p.files.length} PDF
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                      {p.phone || '—'} · {p.mission}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Main Editor Form */}
        <div className="lg:col-span-9 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-8">
          {/* Header Actions */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{active.name}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{txt.saveProfile}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onCloneProfile(active.id);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                <CopyPlus className="h-3.5 w-3.5" />
                <span>{txt.clone}</span>
              </button>
              <button
                type="button"
                onClick={() => onRemoveProfile(active.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{txt.remove}</span>
              </button>
            </div>
          </div>

          {/* Credentials & Profile Name */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {txt.profileName}
              </span>
              <input
                type="text"
                value={active.name}
                onChange={(e) => onUpdateProfile(active.id, { name: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">{txt.phone}</span>
              <input
                type="tel"
                value={active.phone}
                placeholder="01XXXXXXXXX"
                onChange={(e) => onUpdateProfile(active.id, { phone: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-tabular text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {txt.password}
              </span>
              <div className="relative mt-1.5">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={active.password}
                  placeholder="••••••••"
                  onChange={(e) => onUpdateProfile(active.id, { password: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-3 pr-10 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>
          </div>

          {/* Mission & IVAC Center */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">{txt.mission}</span>
              <input
                list="ivac-missions"
                value={active.mission}
                onChange={(e) => onUpdateProfile(active.id, { mission: e.target.value })}
                onBlur={(e) => {
                  const canonical = resolveCanonicalName(e.target.value, MISSIONS);
                  if (canonical && canonical !== e.target.value) {
                    onUpdateProfile(active.id, { mission: canonical });
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <datalist id="ivac-missions">
                {MISSIONS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">{txt.center}</span>
              <input
                list="ivac-centres"
                value={active.ivacCenter}
                onChange={(e) => onUpdateProfile(active.id, { ivacCenter: e.target.value })}
                onBlur={(e) => {
                  const canonical = resolveCanonicalName(e.target.value, CENTRES);
                  if (canonical && canonical !== e.target.value) {
                    onUpdateProfile(active.id, { ivacCenter: canonical });
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <datalist id="ivac-centres">
                {CENTRES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
          </div>

          {/* Preferred Dates & Webfiles split */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-100 dark:border-slate-800">
            {/* Priority Date Picker */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{txt.prefDates}</span>
                </span>
                <span className="font-mono-tabular text-xs text-slate-500">
                  {active.preferredDates.length}/{MAX_PREF_DATES}
                </span>
              </div>

              <div className="mb-3 flex flex-wrap gap-2 min-h-[28px]">
                {active.preferredDates.length === 0 ? (
                  <span className="text-xs text-slate-400">
                    {lang === 'bn' ? 'কোনো নির্দিষ্ট তারিখ বাছাই করা হয়নি (সব খালি তারিখ ঘুরবে)' : 'No fixed dates — rotates through all open calendar dates'}
                  </span>
                ) : (
                  active.preferredDates.map((d, i) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleToggleDate(d)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-mono-tabular text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 cursor-pointer"
                    >
                      <span>#{i + 1}</span>
                      <span>{d}</span>
                      <X className="h-3 w-3" />
                    </button>
                  ))
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="mb-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setCalMonth(new Date(year, month - 1, 1))}
                    className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {calMonth.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCalMonth(new Date(year, month + 1, 1))}
                    className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-500 mb-1">
                  {dowLabels.map((lbl) => (
                    <span key={lbl}>{lbl}</span>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: startOffset }).map((_, i) => (
                    <span key={`blank-${i}`} />
                  ))}
                  {Array.from({ length: daysInMonth }).map((_, idx) => {
                    const day = idx + 1;
                    const dt = new Date(year, month, day);
                    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const pickedIdx = active.preferredDates.indexOf(iso);
                    const isPicked = pickedIdx >= 0;
                    const disabled = dt < today || (active.preferredDates.length >= MAX_PREF_DATES && !isPicked);

                    return (
                      <button
                        key={iso}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleToggleDate(iso)}
                        className={`relative h-8 rounded-md font-mono-tabular text-xs transition-colors cursor-pointer ${
                          isPicked
                            ? 'bg-emerald-600 font-semibold text-white'
                            : disabled
                              ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                              : 'text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        {day}
                        {isPicked && (
                          <span className="absolute right-1 top-0.5 text-[9px] opacity-90">{pickedIdx + 1}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Webfile PDF Queue */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {txt.webfilesLabel} (Max 4 · ≤500 KB)
                </span>
                <label className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 cursor-pointer">
                  <FileUp className="h-3.5 w-3.5" />
                  <span>{txt.addPdf}</span>
                  <input type="file" accept="application/pdf" multiple onChange={handlePickPdf} className="hidden" />
                </label>
              </div>

              {uploadError && (
                <div className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                  {uploadError}
                </div>
              )}

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {Array.from({ length: MAX_WEB_FILES }).map((_, idx) => {
                  const file = active.files[idx];
                  const roleLabel = idx === 0 ? txt.primarySlot : `${txt.otherSlot} #${idx + 1}`;
                  const isOver = file && file.sizeBytes > MAX_PDF_BYTES;

                  return (
                    <div key={idx} className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          {idx + 1}. {roleLabel}
                        </div>
                        {file ? (
                          <div className="mt-0.5 flex items-center gap-2 text-xs">
                            <span className="truncate font-mono-tabular text-slate-900 dark:text-slate-100">
                              {file.name}
                            </span>
                            <span
                              className={`font-mono-tabular shrink-0 ${
                                isOver ? 'text-rose-600 font-semibold' : 'text-slate-500'
                              }`}
                            >
                              {Math.round(file.sizeBytes / 1024)} KB {isOver ? `· ${txt.overLimitPdf}` : ''}
                            </span>
                          </div>
                        ) : (
                          <div className="mt-0.5 text-xs text-slate-400">
                            {lang === 'bn' ? 'খালি স্লট' : 'Empty slot'}
                          </div>
                        )}
                      </div>

                      {file && (
                        <button
                          type="button"
                          onClick={() => handleRemovePdf(file.id)}
                          className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Pacing & Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-3">
                {txt.pacingHeader}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-[11px] text-slate-500">{txt.rrGap}</span>
                  <input
                    type="number"
                    min={5}
                    value={Math.round(active.pacing.roundRobinDelayMs / 1000)}
                    onChange={(e) =>
                      onUpdateProfile(active.id, {
                        pacing: { ...active.pacing, roundRobinDelayMs: Math.max(5, Number(e.target.value)) * 1000 },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-500">{txt.rlGap}</span>
                  <input
                    type="number"
                    min={5}
                    value={Math.round(active.pacing.rateLimitDelayMs / 1000)}
                    onChange={(e) =>
                      onUpdateProfile(active.id, {
                        pacing: { ...active.pacing, rateLimitDelayMs: Math.max(5, Number(e.target.value)) * 1000 },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-500">{txt.scanMonths}</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={active.pacing.scanMonths}
                    onChange={(e) =>
                      onUpdateProfile(active.id, {
                        pacing: { ...active.pacing, scanMonths: Math.max(1, Math.min(6, Number(e.target.value))) },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-3">
                {txt.autoHeader}
              </h3>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {(
                  [
                    ['signin', 'Auto Sign-in'],
                    ['otp', 'Auto OTP Fill'],
                    ['dismiss', 'Auto Close Notices'],
                    ['nav', 'Auto Navigate'],
                    ['upload', 'Auto Upload PDF'],
                    ['mission', 'Auto Mission / Center'],
                    ['slot', 'Auto Slot Rotation'],
                    ['apiMode', 'API Mode (No UI clicks)'],
                  ] as [keyof ApplicantProfile['toggles'], string][]
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={active.toggles[key]}
                      onChange={(e) =>
                        onUpdateProfile(active.id, {
                          toggles: { ...active.toggles, [key]: e.target.checked },
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
