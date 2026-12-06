import {
  Home,
  MessageSquare,
  Mic,
  CalendarDays,
  CheckSquare,
  SlidersHorizontal,
  Lock,
} from 'lucide-react';
import type { ProfileId } from '../types';

export type NavTab = 'dashboard' | 'chat' | 'meetings' | 'calendar' | 'workspace' | 'settings';

interface SidebarNavProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  profileId: ProfileId;
  onProfileChange: (p: ProfileId) => void;
  privacyShieldEnabled: boolean;
  onLockVault: () => void;
  onOpenVoice: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof Home }> = [
  { id: 'dashboard', label: 'Início', shortLabel: 'Início', icon: Home },
  { id: 'chat', label: 'Conversar', shortLabel: 'AURA', icon: MessageSquare },
  { id: 'meetings', label: 'Reuniões', shortLabel: 'Reuniões', icon: Mic },
  { id: 'calendar', label: 'Agenda', shortLabel: 'Agenda', icon: CalendarDays },
  { id: 'workspace', label: 'Notas & Tarefas', shortLabel: 'Notas', icon: CheckSquare },
  { id: 'settings', label: 'Ajustes', shortLabel: 'Ajustes', icon: SlidersHorizontal },
];

export function SidebarNav({
  activeTab,
  onTabChange,
  profileId,
  onProfileChange,
  privacyShieldEnabled,
  onLockVault,
  onOpenVoice,
}: SidebarNavProps) {
  return (
    <>
      {/* Minimalist Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-56 bg-[#0C0D12] border-r border-white/[0.06] px-3.5 py-5 shrink-0 justify-between">
        <div className="space-y-5">
          {/* Brand */}
          <div className="flex items-center justify-between px-1.5">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-white text-zinc-950 flex items-center justify-center font-semibold text-xs">
                A
              </div>
              <span className="text-sm font-semibold text-white tracking-tight">AURA</span>
            </div>
            <button
              onClick={onLockVault}
              title="Trancar cofre"
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.05] transition cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Monochrome Segmented Profile Switcher */}
          <div className="bg-[#111318] p-0.5 rounded-xl border border-white/[0.06] grid grid-cols-2 gap-0.5">
            <button
              onClick={() => onProfileChange('work')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-[10px] text-xs font-medium transition cursor-pointer ${
                profileId === 'work'
                  ? 'bg-white/[0.09] text-white'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${profileId === 'work' ? 'bg-amber-400' : 'bg-transparent'}`} />
              Trabalho
            </button>
            <button
              onClick={() => onProfileChange('personal')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-[10px] text-xs font-medium transition cursor-pointer ${
                profileId === 'personal'
                  ? 'bg-white/[0.09] text-white'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${profileId === 'personal' ? 'bg-emerald-400' : 'bg-transparent'}`} />
              Pessoal
            </button>
          </div>

          {/* Navigation */}
          <nav className="space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onTabChange(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition cursor-pointer ${
                    active
                      ? 'bg-white/[0.08] text-white'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-white' : 'text-zinc-500'}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Voice Button & Quiet Privacy Status */}
        <div className="space-y-3">
          <button
            onClick={onOpenVoice}
            title="Falar com AURA (Alt+A)"
            className="w-full py-2 px-3 rounded-xl bg-[#161922] hover:bg-[#1C202B] border border-white/[0.09] text-zinc-100 text-xs font-medium flex items-center justify-between transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Mic className="w-3.5 h-3.5 text-indigo-400" />
              Falar com AURA
            </span>
            <kbd className="text-[10px] text-zinc-500 font-mono">Alt+A</kbd>
          </button>

          <div className="flex items-center gap-2 px-2 text-[11px] text-zinc-500">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                privacyShieldEnabled ? 'bg-emerald-400/80' : 'bg-amber-400/80'
              }`}
            />
            <span>Escudo {privacyShieldEnabled ? 'ativo' : 'pausado'} · AES-256</span>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 bg-[#0C0D12]/95 backdrop-blur border-b border-white/[0.06] sticky top-0 z-30">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-white text-zinc-950 flex items-center justify-center font-semibold text-xs">
            A
          </div>
          <span className="font-semibold text-sm text-white tracking-tight">AURA</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="bg-[#111318] p-0.5 rounded-lg border border-white/[0.06] flex text-[11px]">
            <button
              onClick={() => onProfileChange('work')}
              className={`px-2 py-1 rounded-md font-medium ${
                profileId === 'work' ? 'bg-white/10 text-white' : 'text-zinc-500'
              }`}
            >
              Trabalho
            </button>
            <button
              onClick={() => onProfileChange('personal')}
              className={`px-2 py-1 rounded-md font-medium ${
                profileId === 'personal' ? 'bg-white/10 text-white' : 'text-zinc-500'
              }`}
            >
              Pessoal
            </button>
          </div>
          <button
            onClick={onLockVault}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
            title="Trancar cofre"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-[#0C0D12]/95 backdrop-blur-xl border-t border-white/[0.06] z-30 flex justify-around py-1.5 px-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onTabChange(item.id)}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
                active ? 'text-white' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
