import { Check, Copy, Download, Link2, RefreshCw, Send, Smartphone } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ApplicantProfile, BridgeState, Language } from '../types';
import { getText } from '../i18n';
import { buildMultiTabExtensionBundle } from '../utils/extensionGenerator';
import { mintPairCode } from '../utils/ivacConstants';

interface BridgeSetupViewProps {
  lang: Language;
  profiles: ApplicantProfile[];
  bridge: BridgeState;
  pairCode: string;
  otpRelayEnabled: boolean;
  onChangePairCode: (code: string) => void;
  onToggleOtpRelay: (enabled: boolean) => void;
  onConnectBridge: (extensionId: string) => void;
  onRefreshTabs: () => void;
  onBindTab: (profileId: string, tabId: number | null) => void;
}

export function BridgeSetupView({
  lang,
  profiles,
  bridge,
  pairCode,
  otpRelayEnabled,
  onChangePairCode,
  onToggleOtpRelay,
  onConnectBridge,
  onRefreshTabs,
  onBindTab,
}: BridgeSetupViewProps) {
  const txt = getText(lang);
  const [extIdInput, setExtIdInput] = useState(bridge.extensionId);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [testOtpPhone, setTestOtpPhone] = useState(profiles[0]?.phone || '01711000001');
  const [testOtpCode, setTestOtpCode] = useState('482915');
  const [testOtpStatus, setTestOtpStatus] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const bundleFiles = useMemo(() => buildMultiTabExtensionBundle(origin), [origin]);

  const handleCopyCode = async (filename: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedFile(filename);
      window.setTimeout(() => setCopiedFile(null), 2000);
    } catch {
      // Ignore
    }
  };

  const handleDownloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleTestOtpPush = async () => {
    setTestOtpStatus(null);
    try {
      const res = await fetch('/api/otp/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: testOtpPhone,
          pairCode,
          otp: testOtpCode,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (data.ok) {
        setTestOtpStatus(
          lang === 'bn'
            ? `OTP (${testOtpCode}) সার্ভারে পৌঁছেছে — যে রানার এই নম্বরে অপেক্ষা করছে সে সাথে সাথে নিয়ে নেবে।`
            : `Pushed OTP ${testOtpCode} for ${testOtpPhone} — waiting runner will auto-fill it within 2s.`
        );
      } else {
        setTestOtpStatus(data.error || 'Push failed');
      }
    } catch {
      setTestOtpStatus('Server unreachable');
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6 space-y-6">
      {/* 1-Click Complete Extension ZIP Download + Architecture */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{txt.bridgeTitle}</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{txt.bridgeDesc}</p>
          </div>
          <a
            href="/api/extension/ivac-multidesk-extension.zip"
            download="ivac-multidesk-extension.zip"
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>
              {lang === 'bn'
                ? 'সম্পূর্ণ এক্সটেনশন ডাউনলোড (.zip)'
                : 'Download Complete Extension (.zip)'}
            </span>
          </a>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {lang === 'bn' ? 'ধাপ ১: আনজিপ ও Chrome-এ লোড করুন' : 'Step 1: Unzip & Load in Chrome'}
            </div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              {lang === 'bn'
                ? 'ডাউনলোড করা ZIP ফাইলটি Extract করুন। এরপর Chrome-এ chrome://extensions খুলে Developer mode চালু করে Load unpacked দিয়ে ফোল্ডারটি সিলেক্ট করুন।'
                : 'Unzip the downloaded file, open chrome://extensions, enable Developer mode, click Load unpacked, and select the ivac-multidesk-extension folder.'}
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {lang === 'bn' ? 'ধাপ ২: ID দিয়ে সংযুক্ত করুন (একবারই)' : 'Step 2: Connect Extension ID Once'}
            </div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              {lang === 'bn'
                ? 'এক্সটেনশনের নিচে থাকা ID কপি করে নিচে বসিয়ে Connect চাপুন। ব্রাউজারে সেভ থাকবে—প্রতিবার দিতে হবে না।'
                : 'Copy the 32-letter Extension ID shown in chrome://extensions, paste it below, and click Connect. It stays saved across reloads.'}
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              {lang === 'bn' ? 'ধাপ ৩: Run All -> ৫ ট্যাব একসাথে চালু' : 'Step 3: Run All -> 5 Isolated Tabs Launch'}
            </div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">
              {lang === 'bn'
                ? '৫ জন আবেদনকারীর ফোন, পাসওয়ার্ড, তারিখ ও PDF দিয়ে Run All চাপলেই ৫টি আলাদা সেশন-আইসোলেটেড appointment.ivacbd.com ট্যাব খুলে একসাথে চলবে।'
                : 'tab_isolate.js separates localStorage per tab so pressing Run All opens 5 isolated appointment.ivacbd.com tabs in one window simultaneously.'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Extension Connection & Tab Binding */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {lang === 'bn' ? 'এক্সটেনশন সংযোগ ও ট্যাব বাইন্ডিং' : 'Extension Connection & Tab Binding'}
            </h2>
            <span
              className={`text-xs font-semibold ${
                bridge.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
              }`}
            >
              {bridge.connected ? `Connected (v${bridge.version})` : 'Disconnected'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={extIdInput}
              onChange={(e) => setExtIdInput(e.target.value)}
              placeholder="Chrome Extension ID (e.g. abcdefghijklmnop...)"
              className="flex-1 min-w-[220px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono-tabular text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => onConnectBridge(extIdInput)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{lang === 'bn' ? 'সংযুক্ত করুন' : 'Connect'}</span>
            </button>
            <button
              type="button"
              onClick={onRefreshTabs}
              disabled={!bridge.connected}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{lang === 'bn' ? 'ট্যাব রিফ্রেশ' : 'Scan Tabs'}</span>
            </button>
          </div>

          {bridge.lastError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
              {bridge.lastError}
            </div>
          )}

          {/* Profile -> Tab Binding Matrix */}
          <div>
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              {lang === 'bn'
                ? 'ঐচ্ছিক ট্যাব বাইন্ডিং — অটো-লঞ্চ না চাইলে নিজে খোলা IVAC ট্যাব সিলেক্ট করুন (খালি রাখলে Run All নিজ থেকেই নতুন ট্যাব খুলবে):'
                : 'Optional manual tab binding — leave unbound to let Run All auto-open isolated tabs:'}
            </div>
            {profiles.length === 0 ? (
              <p className="text-xs text-slate-400">
                {lang === 'bn' ? 'আগে আবেদনকারী যোগ করুন।' : 'Add applicants in the queue first.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {profiles.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</span>
                      <span className="ml-2 font-mono-tabular text-slate-500">{p.phone || '—'}</span>
                    </div>

                    <select
                      value={p.runtime.boundTabId ?? ''}
                      onChange={(e) => onBindTab(p.id, e.target.value ? Number(e.target.value) : null)}
                      disabled={!bridge.connected}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      <option value="">
                        {bridge.connected
                          ? lang === 'bn'
                            ? 'অটো-খুলবে (Run All)'
                            : 'Auto-open on Run'
                          : 'Connect bridge to bind'}
                      </option>
                      {bridge.tabs.map((tab) => (
                        <option key={tab.tabId} value={tab.tabId}>
                          Tab #{tab.tabId} {tab.incognito ? '(Incognito) ' : ''}— {tab.title.slice(0, 34)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Built-in SMS OTP Relay Panel */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{txt.otpRelayTitle}</h2>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={otpRelayEnabled}
                onChange={(e) => onToggleOtpRelay(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>{otpRelayEnabled ? 'Active' : 'Off'}</span>
            </label>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400">{txt.otpRelayDesc}</p>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Pair Key</span>
              <div className="flex items-center gap-2">
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">{pairCode}</span>
                <button
                  type="button"
                  onClick={() => onChangePairCode(mintPairCode())}
                  className="text-emerald-700 hover:underline dark:text-emerald-400 cursor-pointer"
                >
                  Regenerate
                </button>
              </div>
            </div>
            <div className="text-[11px] font-mono-tabular text-slate-600 dark:text-slate-400 break-all">
              POST {origin}/api/otp/push
            </div>
          </div>

          {/* Live OTP Relay Push Tester */}
          <div className="border-t border-slate-100 pt-3 dark:border-slate-800 space-y-2.5">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {lang === 'bn' ? 'OTP রিলে পরীক্ষা করুন:' : 'Test OTP Push to Active Runner:'}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                value={testOtpPhone}
                onChange={(e) => setTestOtpPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="text"
                maxLength={6}
                value={testOtpCode}
                onChange={(e) => setTestOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit OTP"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono-tabular text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button
              type="button"
              onClick={handleTestOtpPush}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{lang === 'bn' ? 'টেস্ট OTP পাঠান' : 'Send Test OTP to Relay'}</span>
            </button>
            {testOtpStatus && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{testOtpStatus}</p>
            )}
          </div>
        </div>
      </div>

      {/* Upgraded Multi-Tab Extension Patch Files */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {lang === 'bn'
              ? 'আপগ্রেডেড মাল্টি-ট্যাব এক্সটেনশন ফাইল (আপনার v19.1.0 ফোল্ডারে সেভ করুন)'
              : 'Upgraded Multi-Tab Extension Files (Drop into your existing extension folder)'}
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {lang === 'bn'
              ? 'আপনার মূল content.js, page.js, dom.js অপরিবর্তিত থাকবে — নিচের ৩টি ফাইল (manifest.json, tab_isolate.js, background.js) এক্সটেনশন ফোল্ডারে সেভ করে chrome://extensions থেকে Reload দিন।'
              : 'Keep your existing page.js, dom.js, and content.js. Save the 3 files below (manifest.json, tab_isolate.js, background.js) into your extension folder and reload in chrome://extensions.'}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {bundleFiles.map((file) => (
            <div
              key={file.filename}
              className="rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                <div>
                  <span className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {file.filename}
                  </span>
                  <div className="text-[11px] text-slate-500">{file.description}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyCode(file.filename, file.content)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                  >
                    {copiedFile === file.filename ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedFile === file.filename ? txt.copied : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadFile(file.filename, file.content)}
                    className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 dark:bg-emerald-600 cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>Save</span>
                  </button>
                </div>
              </div>
              <pre className="h-64 overflow-auto p-3 font-mono-tabular text-[11px] leading-relaxed text-slate-800 dark:text-slate-300">
                {file.content}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
