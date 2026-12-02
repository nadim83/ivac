import { BellRing, Check, Copy, ExternalLink, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Language, PaymentRecord } from '../types';
import { getText } from '../i18n';
import { playAlertSound } from '../utils/sound';

interface PaymentVaultViewProps {
  lang: Language;
  payments: PaymentRecord[];
  soundEnabled: boolean;
  soundVolume: number;
  onMarkCopied: (id: string) => void;
  onClearPayments: () => void;
}

export function PaymentVaultView({
  lang,
  payments,
  soundEnabled,
  soundVolume,
  onMarkCopied,
  onClearPayments,
}: PaymentVaultViewProps) {
  const txt = getText(lang);
  const [recentCopyId, setRecentCopyId] = useState<string | null>(null);

  const handleCopy = async (rec: PaymentRecord) => {
    try {
      await navigator.clipboard.writeText(rec.webviewUrl);
      onMarkCopied(rec.id);
      setRecentCopyId(rec.id);
      window.setTimeout(() => setRecentCopyId(null), 2000);
    } catch {
      // Fallback if clipboard blocked
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{txt.vaultTitle}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {payments.length} {lang === 'bn' ? 'টি পেমেন্ট লিংক সংরক্ষিত আছে' : 'captured checkout sessions'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => playAlertSound('siren', 1, soundVolume, soundEnabled)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <BellRing className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            <span>{lang === 'bn' ? 'অ্যালার্ম টেস্ট' : 'Test Alarm Bell'}</span>
          </button>

          {payments.length > 0 && (
            <button
              type="button"
              onClick={onClearPayments}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{lang === 'bn' ? 'সব মুছুন' : 'Clear Vault'}</span>
            </button>
          )}
        </div>
      </div>

      {payments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900/40">
          <p className="mx-auto max-w-lg text-sm text-slate-600 dark:text-slate-400">{txt.vaultEmpty}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">{txt.colApplicant}</th>
                  <th className="px-4 py-3">{txt.colTarget}</th>
                  <th className="px-4 py-3">{lang === 'bn' ? 'তারিখ ও রিজার্ভেশন' : 'Reserved Date'}</th>
                  <th className="px-4 py-3">dgpay URL</th>
                  <th className="px-4 py-3 text-right">{txt.colAction}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payments.map((rec) => {
                  const isCopied = recentCopyId === rec.id;
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{rec.profileName}</div>
                        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">{rec.phone}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {rec.mission} · {rec.ivacCenter}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-xs">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {rec.appointmentDate}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {rec.reservationId || new Date(rec.capturedAt).toLocaleTimeString()}
                        </div>
                      </td>
                      <td className="px-4 py-3 max-w-xs">
                        <input
                          type="text"
                          readOnly
                          value={rec.webviewUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono-tabular text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopy(rec)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap cursor-pointer"
                          >
                            {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                            <span>{isCopied ? txt.copied : txt.copyLink}</span>
                          </button>
                          <a
                            href={rec.webviewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
