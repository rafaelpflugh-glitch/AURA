import { useState, type FormEvent } from 'react';
import { Mic, Send, Wand2, AlertTriangle, X, ArrowRight } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { MarkdownText } from './MarkdownText';
import type { DashboardData, ProfileId } from '../types';
import type { NavTab } from './SidebarNav';

interface DashboardViewProps {
  profileId: ProfileId;
  data: DashboardData | null;
  onRefresh: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenVoice: () => void;
}

export function DashboardView({ profileId, data, onRefresh, onNavigate, onOpenVoice }: DashboardViewProps) {
  const [quickCmd, setQuickCmd] = useState('');
  const [cmdReply, setCmdReply] = useState<string | null>(null);
  const [cmdActions, setCmdActions] = useState<Array<{ tool: string; summary: string }>>([]);
  const [busy, setBusy] = useState(false);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const dateLabel = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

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
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Quiet Editorial Header */}
      <header className="space-y-1.5 pt-2">
        <h1 className="text-2xl sm:text-3xl font-semibold text-white tracking-tight">
          {greeting}.
        </h1>
        <p className="text-xs sm:text-sm text-zinc-400 capitalize">
          {dateLabel}
          {data && (
            <span className="normal-case text-zinc-500">
              {' · '}
              {data.stats.todayEventsCount} {data.stats.todayEventsCount === 1 ? 'compromisso hoje' : 'compromissos hoje'}
              {' · '}
              {data.stats.openTasksCount} {data.stats.openTasksCount === 1 ? 'tarefa aberta' : 'tarefas abertas'}
            </span>
          )}
        </p>
      </header>

      {data && !data.stats.geminiConfigured && (
        <div className="px-4 py-3 rounded-2xl bg-[#111318] border border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-200/90">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Adicione sua chave Gemini API para ativar a inteligência e a voz da AURA.</span>
          </div>
          <button
            onClick={() => onNavigate('settings')}
            className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-medium text-xs shrink-0 cursor-pointer"
          >
            Configurar
          </button>
        </div>
      )}

      {/* Primary Centered Command Composer */}
      <section className="space-y-3">
        <form
          onSubmit={handleQuickCommand}
          className="bg-[#111318] border border-white/[0.08] focus-within:border-white/25 rounded-2xl p-2 flex items-center gap-2 transition"
        >
          <input
            value={quickCmd}
            onChange={(e) => setQuickCmd(e.target.value)}
            placeholder="O que vamos resolver agora? (agendar, anotar, planejar...)"
            className="flex-1 bg-transparent px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onOpenVoice}
            title="Falar com AURA (Alt+A)"
            className="p-2.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
          >
            <Mic className="w-4 h-4" />
          </button>
          <button
            type="submit"
            disabled={busy || !quickCmd.trim()}
            className="px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-medium text-xs flex items-center gap-1.5 disabled:opacity-40 transition cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{busy ? 'Pensando...' : 'Enviar'}</span>
          </button>
        </form>

        {/* Two quiet action pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleOrganizeDay}
            disabled={busy}
            className="px-3.5 py-1.5 rounded-full bg-[#111318] hover:bg-[#161922] border border-white/[0.07] text-xs text-zinc-300 flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
            {busy ? 'Organizando...' : 'Organizar meu dia'}
          </button>
          <button
            onClick={() => onNavigate('meetings')}
            className="px-3.5 py-1.5 rounded-full bg-[#111318] hover:bg-[#161922] border border-white/[0.07] text-xs text-zinc-300 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Mic className="w-3.5 h-3.5 text-rose-400" />
            Iniciar reunião
          </button>
        </div>

        {/* Dismissible Editorial Response */}
        {cmdReply && (
          <div className="bg-[#111318] border border-white/[0.08] rounded-2xl p-4 sm:p-5 text-xs space-y-3 relative">
            <button
              onClick={() => setCmdReply(null)}
              title="Fechar"
              className="absolute top-3.5 right-3.5 p-1 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.05] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            {cmdActions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pr-6">
                {cmdActions.map((a, i) => (
                  <span
                    key={i}
                    className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 text-[11px]"
                  >
                    ✓ {a.summary}
                  </span>
                ))}
              </div>
            )}
            <MarkdownText content={cmdReply} />
          </div>
        )}
      </section>

      {/* Two Calm Lists */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Upcoming Agenda */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Agenda</h2>
            <button
              onClick={() => onNavigate('calendar')}
              className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              Ver tudo <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="bg-[#111318] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.05]">
            {!data?.upcomingEvents.length ? (
              <p className="text-xs text-zinc-500 py-8 text-center">Nenhum compromisso próximo.</p>
            ) : (
              data.upcomingEvents.map((ev) => (
                <div key={ev.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm text-zinc-100 truncate">{ev.title}</div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      {new Date(ev.startAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </div>
                  </div>
                  {ev.confidentiality === 'local_only' && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-400 shrink-0">
                      Local
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* Priority Tasks */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Tarefas</h2>
            <button
              onClick={() => onNavigate('workspace')}
              className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              Abrir <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="bg-[#111318] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.05]">
            {!data?.openTasks.length ? (
              <p className="text-xs text-zinc-500 py-8 text-center">Tudo em dia por aqui.</p>
            ) : (
              data.openTasks.map((t) => (
                <div key={t.id} className="px-4 py-3 flex items-center justify-between gap-3 group">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      onClick={() => toggleTaskDone(t.id)}
                      title="Concluir"
                      className="w-4 h-4 rounded-full border border-zinc-600 hover:border-emerald-400 shrink-0 transition cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="text-sm text-zinc-100 truncate">{t.title}</div>
                      <div className="text-[11px] text-zinc-500">
                        {t.estimatedMinutes} min
                        {t.dueAt ? ` · ${new Date(t.dueAt).toLocaleDateString('pt-BR')}` : ''}
                      </div>
                    </div>
                  </div>
                  {(t.priority === 'urgent' || t.priority === 'high') && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        t.priority === 'urgent' ? 'bg-rose-400' : 'bg-amber-400'
                      }`}
                      title={`Prioridade ${t.priority}`}
                    />
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
