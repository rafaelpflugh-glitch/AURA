import { useState, type FormEvent } from 'react';
import {
  Sparkles,
  Calendar,
  CheckCircle2,
  Mic,
  ShieldCheck,
  Send,
  Wand2,
  AlertTriangle,
  Clock,
  BarChart3,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { MarkdownText } from './MarkdownText';
import type { DashboardData, ProfileId } from '../types';
import type { NavTab } from './SidebarNav';

interface DashboardViewProps {
  profileId: ProfileId;
  data: DashboardData | null;
  onRefresh: () => void;
  onNavigate: (tab: NavTab) => void;
}

export function DashboardView({ profileId, data, onRefresh, onNavigate }: DashboardViewProps) {
  const [quickCmd, setQuickCmd] = useState('');
  const [cmdReply, setCmdReply] = useState<string | null>(null);
  const [cmdActions, setCmdActions] = useState<Array<{ tool: string; summary: string }>>([]);
  const [busy, setBusy] = useState(false);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  async function handleQuickCommand(e: FormEvent) {
    e.preventDefault();
    if (!quickCmd.trim() || busy) return;
    setBusy(true);
    setCmdReply(null);
    setCmdActions([]);
    try {
      const res = await apiFetch<{
        assistantMessage: { content: string; actionsTaken: Array<{ tool: string; summary: string }> };
      }>('/chat', {
        method: 'POST',
        body: JSON.stringify({ profileId, message: quickCmd.trim() }),
      });
      setCmdReply(res.assistantMessage.content);
      setCmdActions(res.assistantMessage.actionsTaken || []);
      setQuickCmd('');
      onRefresh();
    } catch (err) {
      setCmdReply(err instanceof Error ? err.message : 'Erro ao executar comando.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOrganizeDay() {
    if (busy) return;
    setBusy(true);
    setCmdReply(null);
    setCmdActions([]);
    try {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const res = await apiFetch<{
        assistantMessage: { content: string; actionsTaken: Array<{ tool: string; summary: string }> };
      }>('/agent/organize-day', {
        method: 'POST',
        body: JSON.stringify({ profileId, date: today }),
      });
      setCmdReply(res.assistantMessage.content);
      setCmdActions(res.assistantMessage.actionsTaken || []);
      onRefresh();
    } catch (err) {
      setCmdReply(err instanceof Error ? err.message : 'Erro ao organizar dia.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleTaskDone(taskId: string) {
    await apiFetch(`/tasks/${taskId}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'done' }),
    });
    onRefresh();
  }

  return (
    <div className="space-y-6">
      {/* Header + AI Warning */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">
            {greeting}. Pronto para organizar seu {profileId === 'work' ? 'trabalho' : 'dia'}?
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            {new Date().toLocaleDateString('pt-BR', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleOrganizeDay}
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-xs flex items-center gap-2 hover:opacity-90 transition disabled:opacity-50 cursor-pointer"
          >
            <Wand2 className="w-4 h-4" />
            Organizar meu dia com IA
          </button>
          <button
            onClick={() => onNavigate('meetings')}
            className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 font-medium text-xs flex items-center gap-2 hover:bg-rose-500/25 transition cursor-pointer"
          >
            <Mic className="w-4 h-4" />
            Nova Reunião ao Vivo
          </button>
          <button
            onClick={() => onNavigate('studio')}
            className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-200 font-medium text-xs flex items-center gap-2 hover:bg-white/10 transition cursor-pointer"
          >
            <BarChart3 className="w-4 h-4 text-cyan-400" />
            Estúdio & Painéis
          </button>
        </div>
      </div>

      {data && !data.stats.geminiConfigured && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-amber-200">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <span>
              Configure sua chave da <strong>Gemini API</strong> para ativar inteligência executiva, voz ao vivo e copiloto de reuniões.
            </span>
          </div>
          <button
            onClick={() => onNavigate('settings')}
            className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs shrink-0 cursor-pointer"
          >
            Configurar agora
          </button>
        </div>
      )}

      {/* Quick Executive Command Bar */}
      <div className="bg-[#111622] border border-white/10 rounded-2xl p-4 space-y-3">
        <form onSubmit={handleQuickCommand} className="flex gap-2">
          <div className="relative flex-1">
            <Sparkles className="w-4 h-4 text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={quickCmd}
              onChange={(e) => setQuickCmd(e.target.value)}
              placeholder='Diga algo à AURA: "Marca reunião amanhã 14h com João", "Anota que preciso revisar contrato"...'
              className="w-full bg-[#090B10] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !quickCmd.trim()}
            className="px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">{busy ? 'Pensando...' : 'Executar'}</span>
          </button>
        </form>

        {cmdReply && (
          <div className="p-3.5 rounded-xl bg-[#090B10] border border-indigo-500/25 text-xs text-slate-200 space-y-2 relative">
            <button
              onClick={() => setCmdReply(null)}
              title="Fechar resposta"
              className="absolute top-3 right-3 p-1 rounded-lg text-slate-500 hover:text-white hover:bg-white/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            {cmdActions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pr-6">
                {cmdActions.map((a, i) => (
                  <span key={i} className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    ✓ {a.summary}
                  </span>
                ))}
              </div>
            )}
            <MarkdownText content={cmdReply} />
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#111622] border border-white/8 rounded-2xl p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-cyan-400" /> Compromissos Hoje
          </div>
          <div className="text-2xl font-semibold text-white mt-1">{data?.stats.todayEventsCount ?? 0}</div>
        </div>
        <div className="bg-[#111622] border border-white/8 rounded-2xl p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400" /> Tarefas Abertas
          </div>
          <div className="text-2xl font-semibold text-white mt-1">
            {data?.stats.openTasksCount ?? 0}
            {(data?.stats.urgentTasksCount ?? 0) > 0 && (
              <span className="ml-2 text-xs font-normal text-amber-400">
                ({data?.stats.urgentTasksCount} prioritárias)
              </span>
            )}
          </div>
        </div>
        <div className="bg-[#111622] border border-white/8 rounded-2xl p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Mic className="w-3.5 h-3.5 text-rose-400" /> Reuniões Gravadas
          </div>
          <div className="text-2xl font-semibold text-white mt-1">{data?.stats.meetingsCount ?? 0}</div>
        </div>
        <div className="bg-[#111622] border border-white/8 rounded-2xl p-4">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Escudo de Sigilo
          </div>
          <div className="text-sm font-semibold text-emerald-300 mt-2">
            {data?.stats.privacyShieldEnabled ? 'AES-256 + Redação Ativa' : 'AES-256 (Redação Off)'}
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Today's Timeline */}
        <section className="bg-[#111622] border border-white/8 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" /> Agenda de Hoje & Próximos Dias
            </h2>
            <button onClick={() => onNavigate('calendar')} className="text-xs text-cyan-400 hover:underline cursor-pointer">
              Ver agenda →
            </button>
          </div>
          {!data?.upcomingEvents.length ? (
            <div className="py-6 text-center space-y-2.5">
              <p className="text-xs text-slate-500">
                Nenhum compromisso próximo. Peça à AURA para organizar sua agenda.
              </p>
              <button
                onClick={() => onNavigate('calendar')}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 text-xs hover:bg-cyan-500/20 cursor-pointer"
              >
                + Agendar agora
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {data.upcomingEvents.map((ev) => (
                <div key={ev.id} className="p-3 rounded-xl bg-[#090B10] border border-white/8 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">{ev.title}</div>
                    <div className="text-xs text-slate-400">
                      {new Date(ev.startAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {ev.location ? ` • ${ev.location}` : ''}
                    </div>
                  </div>
                  {ev.confidentiality === 'local_only' && (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 shrink-0">
                      Local-Only
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Priority Tasks */}
        <section className="bg-[#111622] border border-white/8 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-indigo-400" /> Tarefas Prioritárias
            </h2>
            <button onClick={() => onNavigate('workspace')} className="text-xs text-indigo-400 hover:underline cursor-pointer">
              Abrir workspace →
            </button>
          </div>
          {!data?.openTasks.length ? (
            <div className="py-6 text-center space-y-2.5">
              <p className="text-xs text-slate-500">
                Nenhuma tarefa pendente no momento.
              </p>
              <button
                onClick={() => onNavigate('workspace')}
                className="px-3 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-400/25 text-indigo-300 text-xs hover:bg-indigo-500/20 cursor-pointer"
              >
                + Criar tarefa
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {data.openTasks.map((t) => (
                <div key={t.id} className="p-3 rounded-xl bg-[#090B10] border border-white/8 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      onClick={() => toggleTaskDone(t.id)}
                      title="Concluir tarefa"
                      className="w-4 h-4 rounded border border-slate-500 hover:border-emerald-400 shrink-0 cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-sm text-white truncate">{t.title}</div>
                      <div className="text-[11px] text-slate-400">
                        {t.estimatedMinutes} min {t.dueAt ? `• Até ${new Date(t.dueAt).toLocaleDateString('pt-BR')}` : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full uppercase font-semibold shrink-0 ${
                      t.priority === 'urgent'
                        ? 'bg-rose-500/20 text-rose-300'
                        : t.priority === 'high'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-700/50 text-slate-300'
                    }`}
                  >
                    {t.priority}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
