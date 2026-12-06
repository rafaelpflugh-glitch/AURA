import { useCallback, useEffect, useState } from 'react';
import { QrCode, Search, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { apiFetch, getSessionToken, setOnVaultLocked } from './lib/api';
import { applyUiScale, getSavedUiScale, type UiScale } from './lib/uiScale';
import { VaultLockScreen } from './components/VaultLockScreen';
import { SidebarNav, type NavTab } from './components/SidebarNav';
import { VoiceSummonOrb } from './components/VoiceSummonOrb';
import { DashboardView } from './components/DashboardView';
import { ChatView } from './components/ChatView';
import { MeetingsView } from './components/MeetingsView';
import { CalendarView } from './components/CalendarView';
import { WorkspaceView } from './components/WorkspaceView';
import { SettingsView } from './components/SettingsView';
import { StudioView } from './components/StudioView';
import { CommandPalette } from './components/CommandPalette';
import { ReminderCenter } from './components/ReminderCenter';
import { MobileConnectModal } from './components/MobileConnectPanel';
import type { AppSettings, DashboardData, ProfileId } from './types';

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'Painel Executivo',
  chat: 'Assistente Inteligente',
  meetings: 'Reuniões & Copiloto',
  studio: 'Estúdio & Painéis',
  calendar: 'Agenda',
  workspace: 'Tarefas & Notas',
  settings: 'Ajustes & Sigilo',
};

export default function App() {
  const [vaultState, setVaultState] = useState<'loading' | 'locked' | 'unlocked'>('loading');
  const [initialized, setInitialized] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [studioSubTab, setStudioSubTab] = useState<'dashboards' | 'brainstorms'>('dashboards');
  const [profileId, setProfileId] = useState<ProfileId>('work');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileQrOpen, setMobileQrOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [uiScale, setUiScale] = useState<UiScale>(() => {
    const saved = getSavedUiScale();
    applyUiScale(saved);
    return saved;
  });
  const [reminderTick, setReminderTick] = useState(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  const checkVaultStatus = useCallback(async () => {
    try {
      const token = getSessionToken();
      const res = await fetch('/api/vault/status', {
        credentials: 'include',
        headers: token ? { 'x-aura-token': token } : undefined,
      });
      const status = (await res.json()) as {
        initialized: boolean;
        unlocked: boolean;
        authorized: boolean;
      };
      setInitialized(status.initialized);
      setVaultState(status.authorized ? 'unlocked' : 'locked');
    } catch {
      setVaultState('locked');
    }
  }, []);

  const refreshData = useCallback(async () => {
    if (vaultState !== 'unlocked') return;
    try {
      const [sRes, dRes] = await Promise.all([
        apiFetch<{ settings: AppSettings }>('/settings'),
        apiFetch<DashboardData>(`/dashboard?profile=${profileId}`),
      ]);
      setSettings(sRes.settings);
      setDashboard(dRes);
      setReminderTick((n) => n + 1);
    } catch {
      // 423 triggers lock handler
    }
  }, [vaultState, profileId]);

  useEffect(() => {
    setOnVaultLocked(() => {
      setVaultState('locked');
      setInitialized(true);
    });
    checkVaultStatus();
  }, [checkVaultStatus]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    if (vaultState !== 'unlocked') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [vaultState]);

  async function handleLockVault() {
    await fetch('/api/vault/lock', { method: 'POST', credentials: 'include' });
    setVaultState('locked');
    setInitialized(true);
  }

  if (vaultState === 'loading') {
    return (
      <div className="min-h-screen bg-[#090B10] flex items-center justify-center text-sm text-slate-400">
        Verificando cofre criptografado...
      </div>
    );
  }

  if (vaultState === 'locked') {
    return (
      <VaultLockScreen
        initialized={initialized}
        onUnlocked={() => {
          setInitialized(true);
          setVaultState('unlocked');
          showToast('Cofre desbloqueado com sucesso.');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#090B10] aura-ambient-bg text-slate-100 flex flex-col md:flex-row">
      <SidebarNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        profileId={profileId}
        onProfileChange={(p) => {
          setProfileId(p);
          showToast(`Perfil alterado para ${p === 'work' ? 'Trabalho' : 'Pessoal'}`);
        }}
        privacyShieldEnabled={settings?.privacyShieldEnabled ?? true}
        onLockVault={handleLockVault}
        onOpenVoice={() => setVoiceOpen(true)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Product Top Bar (PC & Mobile) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-6 py-2.5 border-b border-white/[0.06] bg-[#090B10]/80 backdrop-blur-md sticky top-0 z-20">
          <div className="hidden md:flex items-center gap-2.5">
            <span className="text-sm font-semibold text-slate-200">{TAB_TITLES[activeTab]}</span>
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full border ${
                profileId === 'work'
                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                  : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
              }`}
            >
              {profileId === 'work' ? 'Trabalho' : 'Pessoal'}
            </span>
          </div>

          <div className="flex items-center gap-2 md:gap-3 ml-auto">
            {/* Font & Icon Size Selector */}
            <div
              className="flex items-center bg-[#111622] border border-white/10 rounded-xl p-0.5 text-[11px]"
              title="Tamanho das fontes e ícones"
            >
              {(
                [
                  { id: 'compact', label: 'A-' },
                  { id: 'comfortable', label: 'A' },
                  { id: 'large', label: 'A+' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setUiScale(opt.id);
                    applyUiScale(opt.id);
                  }}
                  className={`px-2 py-1 rounded-lg font-semibold cursor-pointer transition ${
                    uiScale === opt.id
                      ? 'bg-indigo-500/25 text-cyan-300'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <ReminderCenter
              refreshKey={reminderTick}
              onNavigateCalendar={() => setActiveTab('calendar')}
              onNavigateWorkspace={() => setActiveTab('workspace')}
            />

            <button
              type="button"
              onClick={() => setMobileQrOpen(true)}
              title="Conectar celular via QR Code"
              className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111622] hover:bg-[#161C2C] border border-white/10 text-xs text-slate-300 hover:text-white transition cursor-pointer"
            >
              <QrCode className="w-4 h-4 text-cyan-400" />
              <span>Celular</span>
            </button>

            <button
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#111622] hover:bg-[#161C2C] border border-white/10 text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer"
            >
              <Search className="w-4 h-4 text-cyan-400" />
              <span className="hidden sm:inline">Comando rápido...</span>
              <kbd className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400 border border-white/10 font-mono">
                Ctrl+K
              </kbd>
            </button>

            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Cofre AES-256</span>
            </div>
          </div>
        </div>

        <main
          key={activeTab}
          className="flex-1 p-4 md:p-6 pb-24 md:pb-8 max-w-7xl w-full mx-auto overflow-y-auto aura-fade-in"
        >
          {activeTab === 'dashboard' && (
            <DashboardView
              profileId={profileId}
              data={dashboard}
              onRefresh={refreshData}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === 'chat' && (
            <ChatView
              profileId={profileId}
              defaultModel={settings?.chatModel || 'gemini-3.5-flash-lite'}
              onDataMutated={refreshData}
              onOpenVoice={() => setVoiceOpen(true)}
            />
          )}
          {activeTab === 'meetings' && (
            <MeetingsView
              profileId={profileId}
              onDataMutated={refreshData}
              onOpenStudio={(sub) => {
                setStudioSubTab(sub);
                setActiveTab('studio');
              }}
            />
          )}
          {activeTab === 'studio' && (
            <StudioView
              profileId={profileId}
              initialSubTab={studioSubTab}
              onDataMutated={refreshData}
            />
          )}
          {activeTab === 'calendar' && (
            <CalendarView
              profileId={profileId}
              settings={settings}
              onDataMutated={refreshData}
            />
          )}
          {activeTab === 'workspace' && (
            <WorkspaceView profileId={profileId} onDataMutated={refreshData} />
          )}
          {activeTab === 'settings' && (
            <SettingsView
              profileId={profileId}
              settings={settings}
              onUpdated={() => {
                refreshData();
                showToast('Ajustes salvos no cofre.');
              }}
            />
          )}
        </main>
      </div>

      <VoiceSummonOrb
        profileId={profileId}
        open={voiceOpen}
        onOpenChange={setVoiceOpen}
        hideFloatingButton={activeTab === 'chat'}
        onDataMutated={refreshData}
        onGoToSettings={() => setActiveTab('settings')}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        profileId={profileId}
        onNavigate={(tab, sub) => {
          if (sub) setStudioSubTab(sub);
          setActiveTab(tab);
        }}
        onOpenVoice={() => setVoiceOpen(true)}
        onToggleProfile={() => {
          const next = profileId === 'work' ? 'personal' : 'work';
          setProfileId(next);
          showToast(`Perfil alterado para ${next === 'work' ? 'Trabalho' : 'Pessoal'}`);
        }}
        onLockVault={handleLockVault}
      />

      <MobileConnectModal open={mobileQrOpen} onClose={() => setMobileQrOpen(false)} />

      {toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#111622]/95 border border-cyan-400/30 shadow-xl text-xs text-slate-100 flex items-center gap-2 aura-fade-in">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
