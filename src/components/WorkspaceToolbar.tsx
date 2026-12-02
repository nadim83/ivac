import { Moon, Pause, Play, Square, Sun, Volume2, VolumeX } from 'lucide-react';
import type { ExecutionMode, Language, ThemeMode } from '../types';
import { getText } from '../i18n';

interface WorkspaceToolbarProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  maxConcurrency: number;
  onChangeConcurrency: (n: number) => void;
  executionMode: ExecutionMode;
  onChangeExecutionMode: (mode: ExecutionMode) => void;
  bridgeConnected: boolean;
  totalCount: number;
  selectedCount: number;
  activeCount: number;
  onRunAll: () => void;
  onStartSelected: () => void;
  onPauseAll: () => void;
  onStopAll: () => void;
}

export function WorkspaceToolbar({
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  soundEnabled,
  onToggleSound,
  maxConcurrency,
  onChangeConcurrency,
  executionMode,
  onChangeExecutionMode,
  bridgeConnected,
  totalCount,
  selectedCount,
  activeCount,
  onRunAll,
  onStartSelected,
  onPauseAll,
  onStopAll,
}: WorkspaceToolbarProps) {
  const txt = getText(lang);

  return (
    <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-6 py-2.5">
        {/* Batch Execution Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRunAll}
            disabled={totalCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {txt.runAll} ({totalCount})
            </span>
          </button>

          <button
            type="button"
            onClick={onStartSelected}
            disabled={selectedCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {txt.startSelected} ({selectedCount})
            </span>
          </button>

          <button
            type="button"
            onClick={onPauseAll}
            disabled={activeCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{txt.pauseAll}</span>
          </button>

          <button
            type="button"
            onClick={onStopAll}
            disabled={activeCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{txt.stopAll}</span>
          </button>

          <span className="hidden sm:inline-block h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1" aria-hidden="true" />

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
            <span>{txt.concurrency}:</span>
            <select
              value={maxConcurrency}
              onChange={(e) => onChangeConcurrency(Number(e.target.value))}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value={0}>{txt.unlimited}</option>
              <option value={2}>2</option>
              <option value={4}>4</option>
              <option value={8}>8</option>
              <option value={15}>15</option>
            </select>
          </label>
        </div>

        {/* Mode, Sound, Language, Theme */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => onChangeExecutionMode('simulation')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                executionMode === 'simulation'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {txt.modeSim}
            </button>
            <button
              type="button"
              onClick={() => onChangeExecutionMode('bridge')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                executionMode === 'bridge'
                  ? 'bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {txt.modeBridge} {bridgeConnected ? '· ON' : ''}
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? txt.soundOn : txt.soundOff}
            title={soundEnabled ? txt.soundOn : txt.soundOff}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden lg:inline">{soundEnabled ? txt.soundOn : txt.soundOff}</span>
          </button>

          <div className="flex items-center rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'en'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('bn')}
              className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'bn'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              বাংলা
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
