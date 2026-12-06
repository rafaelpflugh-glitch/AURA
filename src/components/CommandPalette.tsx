import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Mic,
  BarChart3,
  Lightbulb,
  LayoutDashboard,
  MessageSquareText,
  CalendarDays,
  CheckSquare,
  Settings,
  Lock,
  Briefcase,
  User,
} from 'lucide-react';
import type { ProfileId } from '../types';
import type { NavTab } from './SidebarNav';

interface CommandAction {
  id: string;
  label: string;
  hint: string;
  icon: typeof Search;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  profileId: ProfileId;
  onNavigate: (tab: NavTab, studioSub?: 'dashboards' | 'brainstorms') => void;
  onOpenVoice: () => void;
  onToggleProfile: () => void;
  onLockVault: () => void;
}

export function CommandPalette({
  open,
  onClose,
  profileId,
  onNavigate,
  onOpenVoice,
  onToggleProfile,
  onLockVault,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const actions = useMemo<CommandAction[]>(
    () => [
      {
        id: 'voice',
        label: 'Falar com AURA por Voz',
        hint: 'Alt+A · Gemini Live',
        icon: Mic,
        run: () => onOpenVoice(),
      },
      {
        id: 'meeting',
        label: 'Iniciar Nova Reunião ao Vivo',
        hint: 'Copiloto & Ata',
        icon: Mic,
        run: () => onNavigate('meetings'),
      },
      {
        id: 'studio-dash',
        label: 'Estúdio: Gerar Painel Visual',
        hint: 'Gráficos & KPIs',
        icon: BarChart3,
        run: () => onNavigate('studio', 'dashboards'),
      },
      {
        id: 'studio-brain',
        label: 'Estúdio: Novo Brainstorming',
        hint: 'Matriz 2×2 & Ideias',
        icon: Lightbulb,
        run: () => onNavigate('studio', 'brainstorms'),
      },
      {
        id: 'dashboard',
        label: 'Ir para Painel',
        hint: 'Visão geral',
        icon: LayoutDashboard,
        run: () => onNavigate('dashboard'),
      },
      {
        id: 'chat',
        label: 'Ir para Assistente (Chat & Pesquisa Web)',
        hint: 'Anexos & IA',
        icon: MessageSquareText,
        run: () => onNavigate('chat'),
      },
      {
        id: 'calendar',
        label: 'Ir para Agenda',
        hint: 'Compromissos',
        icon: CalendarDays,
        run: () => onNavigate('calendar'),
      },
      {
        id: 'workspace',
        label: 'Ir para Tarefas & Notas',
        hint: 'Produtividade',
        icon: CheckSquare,
        run: () => onNavigate('workspace'),
      },
      {
        id: 'settings',
        label: 'Ir para Ajustes & Sigilo',
        hint: 'API, Modelos & Cofre',
        icon: Settings,
        run: () => onNavigate('settings'),
      },
      {
        id: 'profile',
        label: `Alternar para perfil ${profileId === 'work' ? 'Pessoal' : 'Trabalho'}`,
        hint: 'Contexto isolado',
        icon: profileId === 'work' ? User : Briefcase,
        run: () => onToggleProfile(),
      },
      {
        id: 'lock',
        label: 'Trancar Cofre Agora',
        hint: 'Segurança AES-256',
        icon: Lock,
        run: () => onLockVault(),
      },
    ],
    [profileId, onNavigate, onOpenVoice, onToggleProfile, onLockVault]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) => a.label.toLowerCase().includes(q) || a.hint.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[selectedIdx]) {
        e.preventDefault();
        filtered[selectedIdx].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, selectedIdx, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[14vh] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#111622] border border-indigo-400/25 rounded-2xl shadow-2xl overflow-hidden aura-fade-in"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10 bg-[#0D1018]">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Digite um comando ou tela para abrir..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-slate-400 border border-white/10">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">Nenhum comando encontrado.</p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    item.run();
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-xs transition cursor-pointer ${
                    active
                      ? 'bg-indigo-500/20 text-white border border-indigo-400/30'
                      : 'text-slate-300 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 ${active ? 'text-cyan-400' : 'text-slate-400'}`} />
                    <span className="font-medium">{item.label}</span>
                  </span>
                  <span className="text-[11px] text-slate-500">{item.hint}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
