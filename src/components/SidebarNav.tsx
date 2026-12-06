import {
  LayoutDashboard,
  MessageSquareText,
  Mic,
  CalendarDays,
  CheckSquare,
  Settings,
  Lock,
  Shield,
  Briefcase,
  User,
  BarChart3,
} from 'lucide-react';
import type { ProfileId } from '../types';

export type NavTab = 'dashboard' | 'chat' | 'meetings' | 'studio' | 'calendar' | 'workspace' | 'settings';

interface SidebarNavProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  profileId: ProfileId;
  onProfileChange: (p: ProfileId) => void;
  privacyShieldEnabled: boolean;
  onLockVault: () => void;
  onOpenVoice: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Painel', shortLabel: 'Hoje', icon: LayoutDashboard },
  { id: 'chat', label: 'Assistente', shortLabel: 'AURA', icon: MessageSquareText },
  { id: 'meetings', label: 'Reuniões', shortLabel: 'Reuniões', icon: Mic },
  { id: 'studio', label: 'Estúdio & Painéis', shortLabel: 'Estúdio', icon: BarChart3 },
  { id: 'calendar', label: 'Agenda', shortLabel: 'Agenda', icon: CalendarDays },
  { id: 'workspace', label: 'Tarefas & Notas', shortLabel: 'Notas', icon: CheckSquare },
  { id: 'settings', label: 'Ajustes & Sigilo', shortLabel: 'Ajustes', icon: Settings },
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
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 bg-[#0D1018] border-r border-white/8 p-4 shrink-0 justify-between">
        <div className="space-y-5">
          {/* Brand */}
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-slate-950 font-bold text-sm shadow-lg shadow-indigo-500/20">
                A
              </div>
              <div>
                <div className="text-sm font-semibold text-white tracking-wide">AURA</div>
                <div className="text-[11px] text-slate-400">Secretária & Copiloto</div>
              </div>
            </div>
            <button
              onClick={onLockVault}
              title="Trancar cofre imediatamente"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition cursor-pointer"
            >
              <Lock className="w-4 h-4" />
            </button>
          </div>

          {/* Profile Switcher */}
          <div className="bg-[#090B10] p-1 rounded-xl border border-white/8 grid grid-cols-2 gap-1">
            <button
              onClick={() => onProfileChange('work')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition cursor-pointer ${
                profileId === 'work'
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              Trabalho
            </button>
            <button
              onClick={() => onProfileChange('personal')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition cursor-pointer ${
                profileId === 'personal'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              Pessoal
            </button>
          </div>

          {/* Navigation */}
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onTabChange(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                    active
                      ? 'bg-indigo-500/15 text-white border border-indigo-400/25'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-cyan-400' : ''}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Voice Summon + Privacy Footer */}
        <div className="space-y-2.5">
          <button
            onClick={onOpenVoice}
            title="Chamar AURA por voz (Alt+A)"
            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-between shadow-lg shadow-cyan-500/15 hover:opacity-95 transition cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Mic className="w-4 h-4" />
              Chamar AURA (Voz)
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-950/20 text-[10px] font-mono">Alt+A</kbd>
          </button>

          <div className="p-3 rounded-xl bg-[#090B10] border border-white/8 text-xs">
            <div className="flex items-center gap-2 font-medium text-slate-200">
              <Shield className={`w-4 h-4 ${privacyShieldEnabled ? 'text-emerald-400' : 'text-amber-400'}`} />
              Escudo {privacyShieldEnabled ? 'Ativo' : 'Pausado'}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Cofre AES-256-GCM • Sigilo local
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 bg-[#0D1018]/95 backdrop-blur border-b border-white/8 sticky top-0 z-30">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 flex items-center justify-center text-slate-950 font-bold text-xs">
            A
          </div>
          <span className="font-semibold text-sm text-white">AURA</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="bg-[#090B10] p-0.5 rounded-lg border border-white/8 flex text-[11px]">
            <button
              onClick={() => onProfileChange('work')}
              className={`px-2 py-1 rounded-md font-medium ${
                profileId === 'work' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400'
              }`}
            >
              Trabalho
            </button>
            <button
              onClick={() => onProfileChange('personal')}
              className={`px-2 py-1 rounded-md font-medium ${
                profileId === 'personal' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400'
              }`}
            >
              Pessoal
            </button>
          </div>
          <button
            onClick={onLockVault}
            className="p-2 rounded-lg bg-white/5 text-slate-300"
            title="Trancar cofre"
          >
            <Lock className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-[#0D1018]/95 backdrop-blur-xl border-t border-white/10 z-30 flex justify-around py-1.5 px-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onTabChange(item.id)}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
                active ? 'text-cyan-400' : 'text-slate-400'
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
