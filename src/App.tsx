import { useCallback, useEffect, useState } from 'react';
import { apiFetch, setOnVaultLocked } from './lib/api';
import { VaultLockScreen } from './components/VaultLockScreen';
import { SidebarNav, type NavTab } from './components/SidebarNav';
import { VoiceSummonOrb } from './components/VoiceSummonOrb';
import { DashboardView } from './components/DashboardView';
import { ChatView } from './components/ChatView';
import { MeetingsView } from './components/MeetingsView';
import { CalendarView } from './components/CalendarView';
import { WorkspaceView } from './components/WorkspaceView';
import { SettingsView } from './components/SettingsView';
import type { AppSettings, DashboardData, ProfileId } from './types';

export default function App() {
  const [vaultState, setVaultState] = useState<'loading' | 'locked' | 'unlocked'>('loading');
  const [initialized, setInitialized] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [profileId, setProfileId] = useState<ProfileId>('work');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);

  const checkVaultStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/vault/status', { credentials: 'include' });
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

  async function handleLockVault() {
    await fetch('/api/vault/lock', { method: 'POST', credentials: 'include' });
    setVaultState('locked');
    setInitialized(true);
  }

  if (vaultState === 'loading') {
    return (
      <div className="min-h-screen bg-[#0A0B0E] flex items-center justify-center text-xs text-zinc-500">
        Verificando cofre...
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
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0B0E] text-zinc-100 flex flex-col md:flex-row">
      <SidebarNav
        activeTab={activeTab}
        onTabChange={setActiveTab}
        profileId={profileId}
        onProfileChange={setProfileId}
        privacyShieldEnabled={settings?.privacyShieldEnabled ?? true}
        onLockVault={handleLockVault}
        onOpenVoice={() => setVoiceOpen(true)}
      />

      <main className="flex-1 px-4 py-5 md:px-10 md:py-8 pb-24 md:pb-10 max-w-5xl w-full mx-auto overflow-y-auto">
        {activeTab === 'dashboard' && (
          <DashboardView
            profileId={profileId}
            data={dashboard}
            onRefresh={refreshData}
            onNavigate={setActiveTab}
            onOpenVoice={() => setVoiceOpen(true)}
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
          <MeetingsView profileId={profileId} onDataMutated={refreshData} />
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
            onUpdated={refreshData}
          />
        )}
      </main>

      <VoiceSummonOrb
        profileId={profileId}
        open={voiceOpen}
        onOpenChange={setVoiceOpen}
        hideFloatingButton={activeTab === 'chat' || activeTab === 'dashboard'}
        onDataMutated={refreshData}
        onGoToSettings={() => setActiveTab('settings')}
      />
    </div>
  );
}
