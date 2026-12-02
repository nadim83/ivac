import { useEffect, useState } from 'react';
import { ApplicantEditorView } from './components/ApplicantEditorView';
import { BridgeSetupView } from './components/BridgeSetupView';
import { PaymentVaultView } from './components/PaymentVaultView';
import { RunnerGridView } from './components/RunnerGridView';
import { TopBar } from './components/TopBar';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { useMultiRunner } from './hooks/useMultiRunner';
import type { AppView, Language, ThemeMode } from './types';

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('ivac_multidesk_lang');
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('ivac_multidesk_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [activeView, setActiveView] = useState<AppView>('queue');
  const [editorSelectedId, setEditorSelectedId] = useState<string | null>(null);

  const {
    profiles,
    payments,
    maxConcurrency,
    setMaxConcurrency,
    executionMode,
    setExecutionMode,
    soundEnabled,
    setSoundEnabled,
    soundVolume,
    pairCode,
    setPairCode,
    otpRelayEnabled,
    setOtpRelayEnabled,
    bridge,
    stats,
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
  } = useMultiRunner();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('ivac_multidesk_theme', theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem('ivac_multidesk_lang', lang);
    } catch {
      // Ignore
    }
  }, [lang]);

  const handleAddApplicant = () => {
    const newId = addApplicant();
    setEditorSelectedId(newId);
    setActiveView('editor');
  };

  const handleEditApplicant = (id: string) => {
    setEditorSelectedId(id);
    setActiveView('editor');
  };

  const selectedCount = profiles.filter((p) => p.selected).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <TopBar
        lang={lang}
        activeView={activeView}
        onChangeView={setActiveView}
        onAddApplicant={handleAddApplicant}
      />

      <WorkspaceToolbar
        lang={lang}
        onChangeLang={setLang}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        maxConcurrency={maxConcurrency}
        onChangeConcurrency={setMaxConcurrency}
        executionMode={executionMode}
        onChangeExecutionMode={setExecutionMode}
        bridgeConnected={bridge.connected}
        totalCount={profiles.length}
        selectedCount={selectedCount}
        activeCount={stats.activeCount}
        onRunAll={() => {
          const res = runAllApplicants();
          if (res?.needsBridge) setActiveView('bridge');
        }}
        onStartSelected={() => {
          const res = startSelectedApplicants();
          if (res?.needsBridge) setActiveView('bridge');
        }}
        onPauseAll={pauseAllApplicants}
        onStopAll={stopAllApplicants}
      />

      <main>
        {activeView === 'queue' && (
          <RunnerGridView
            lang={lang}
            profiles={profiles}
            executionMode={executionMode}
            bridgeConnected={bridge.connected}
            stats={stats}
            onToggleSelect={(id, selected) => updateApplicant(id, { selected })}
            onSelectAll={(selected) => profiles.forEach((p) => updateApplicant(p.id, { selected }))}
            onStart={startApplicant}
            onPause={pauseApplicant}
            onResume={resumeApplicant}
            onStop={stopApplicant}
            onSubmitOtp={submitApplicantOtp}
            onEdit={handleEditApplicant}
            onRemove={removeApplicant}
            onLoadSamples={loadSampleBatch}
            onQuickAdd5={() => quickAddProfiles(5)}
            onAddApplicant={handleAddApplicant}
            onOpenBridge={() => setActiveView('bridge')}
          />
        )}

        {activeView === 'editor' && (
          <ApplicantEditorView
            lang={lang}
            profiles={profiles}
            selectedId={editorSelectedId}
            onSelectId={setEditorSelectedId}
            onUpdateProfile={updateApplicant}
            onAddProfile={() => {
              const id = addApplicant();
              setEditorSelectedId(id);
            }}
            onCloneProfile={(id) => {
              const clonedId = cloneApplicant(id);
              if (clonedId) setEditorSelectedId(clonedId);
            }}
            onRemoveProfile={removeApplicant}
          />
        )}

        {activeView === 'vault' && (
          <PaymentVaultView
            lang={lang}
            payments={payments}
            soundEnabled={soundEnabled}
            soundVolume={soundVolume}
            onMarkCopied={markPaymentCopied}
            onClearPayments={clearPayments}
          />
        )}

        {activeView === 'bridge' && (
          <BridgeSetupView
            lang={lang}
            profiles={profiles}
            bridge={bridge}
            pairCode={pairCode}
            otpRelayEnabled={otpRelayEnabled}
            onChangePairCode={setPairCode}
            onToggleOtpRelay={setOtpRelayEnabled}
            onConnectBridge={connectBridge}
            onRefreshTabs={refreshBridgeTabs}
            onBindTab={bindTabToProfile}
          />
        )}
      </main>
    </div>
  );
}
