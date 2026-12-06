import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2, RefreshCw, MapPin, Lock, AlertTriangle, Send, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { MarkdownText } from './MarkdownText';
import type { AppSettings, CalendarEvent, ConfidentialityLevel, ProfileId } from '../types';

interface CalendarViewProps {
  profileId: ProfileId;
  settings: AppSettings | null;
  onDataMutated: () => void;
}

function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CalendarView({ profileId, settings, onDataMutated }: CalendarViewProps) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFeedback, setAiFeedback] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [startLocal, setStartLocal] = useState(() => toLocalInputValue(new Date(Date.now() + 3600_000)));
  const [endLocal, setEndLocal] = useState(() => toLocalInputValue(new Date(Date.now() + 7200_000)));
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [confidentiality, setConfidentiality] = useState<ConfidentialityLevel>('normal');
  const [conflictWarn, setConflictWarn] = useState<string | null>(null);

  async function loadEvents() {
    const res = await apiFetch<{ events: CalendarEvent[] }>(`/events?profile=${profileId}`);
    setEvents(res.events);
  }

  useEffect(() => {
    loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  async function handleAiSchedule(e: FormEvent) {
    e.preventDefault();
    if (!aiPrompt.trim() || aiBusy) return;
    setAiBusy(true);
    setAiFeedback(null);
    try {
      const res = await apiFetch<{ assistantMessage: { content: string } }>('/chat', {
        method: 'POST',
        body: JSON.stringify({ profileId, message: aiPrompt.trim() }),
      });
      setAiFeedback(res.assistantMessage.content);
      setAiPrompt('');
      await loadEvents();
      onDataMutated();
    } catch (err) {
      setAiFeedback(err instanceof Error ? err.message : 'Erro ao agendar.');
    } finally {
      setAiBusy(false);
    }
  }

  async function handleCreateEvent(e: FormEvent) {
    e.preventDefault();
    setConflictWarn(null);
    const res = await apiFetch<{ event: CalendarEvent; conflicts: CalendarEvent[] }>('/events', {
      method: 'POST',
      body: JSON.stringify({
        profileId,
        title: title.trim(),
        startAt: new Date(startLocal).toISOString(),
        endAt: new Date(endLocal).toISOString(),
        location: location.trim(),
        description: description.trim(),
        confidentiality,
      }),
    });
    if (res.conflicts.length > 0) {
      setConflictWarn(`Conflito detectado com: ${res.conflicts.map((c) => c.title).join(', ')}`);
    } else {
      setShowForm(false);
    }
    setTitle('');
    setLocation('');
    setDescription('');
    await loadEvents();
    onDataMutated();
  }

  async function handleDelete(id: string) {
    await apiFetch(`/events/${id}`, { method: 'DELETE' });
    await loadEvents();
    onDataMutated();
  }

  async function handleGoogleSync() {
    setSyncMsg(null);
    try {
      const res = await apiFetch<{ imported: number; updated: number }>('/connectors/google/sync', {
        method: 'POST',
        body: JSON.stringify({ profileId }),
      });
      setSyncMsg(`Sincronizado: +${res.imported} novos, ${res.updated} atualizados.`);
      await loadEvents();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Falha na sincronização.');
    }
  }

  const googleEnabled = Boolean(
    settings?.googleConnected &&
      settings.connectors[profileId]?.enabled &&
      settings.connectors[profileId]?.calendarRead
  );

  const grouped = events.reduce<Record<string, CalendarEvent[]>>((acc, ev) => {
    const key = new Date(ev.startAt).toLocaleDateString('pt-BR', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
    });
    if (!acc[key]) acc[key] = [];
    acc[key].push(ev);
    return acc;
  }, {});

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">Agenda</h1>
          <p className="text-xs text-zinc-500">
            {profileId === 'work' ? 'Trabalho' : 'Pessoal'} · Detecção automática de conflitos
          </p>
        </div>

        <div className="flex gap-2">
          {googleEnabled && (
            <button
              onClick={handleGoogleSync}
              className="px-3.5 py-2 rounded-xl bg-[#111318] border border-white/[0.08] text-xs text-zinc-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sincronizar Google
            </button>
          )}
          <button
            onClick={() => setShowForm((s) => !s)}
            className="px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Novo evento
          </button>
        </div>
      </div>

      {syncMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-[#111318] border border-white/[0.08] text-xs text-zinc-300">
          {syncMsg}
        </div>
      )}

      {/* Natural Language Scheduler */}
      <div className="space-y-2.5">
        <form
          onSubmit={handleAiSchedule}
          className="bg-[#111318] border border-white/[0.08] focus-within:border-white/25 rounded-2xl p-2 flex items-center gap-2 transition"
        >
          <input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder='Agendar por texto: "Marca reunião amanhã 14h com João" ou "Encaixa 1h livre na quarta"...'
            className="flex-1 bg-transparent px-3 py-1.5 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={aiBusy || !aiPrompt.trim()}
            className="px-3.5 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-medium text-xs flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{aiBusy ? 'Agendando...' : 'Agendar'}</span>
          </button>
        </form>
        {aiFeedback && (
          <div className="bg-[#111318] border border-white/[0.08] rounded-2xl p-4 text-xs relative">
            <button
              onClick={() => setAiFeedback(null)}
              className="absolute top-3 right-3 text-zinc-500 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <MarkdownText content={aiFeedback} />
          </div>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleCreateEvent} className="bg-[#111318] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-medium text-white">Novo compromisso</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título"
              className="bg-[#161922] border border-white/[0.08] rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Local ou link (opcional)"
              className="bg-[#161922] border border-white/[0.08] rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <div>
              <label className="text-[11px] text-zinc-500">Início</label>
              <input
                type="datetime-local"
                required
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                className="w-full bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white mt-1"
              />
            </div>
            <div>
              <label className="text-[11px] text-zinc-500">Término</label>
              <input
                type="datetime-local"
                required
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                className="w-full bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white mt-1"
              />
            </div>
          </div>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Observações (opcional)..."
            rows={2}
            className="w-full bg-[#161922] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={confidentiality}
              onChange={(e) => setConfidentiality(e.target.value as ConfidentialityLevel)}
              className="bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs text-zinc-300"
            >
              <option value="normal">Sigilo: Normal</option>
              <option value="restricted">Sigilo: Restrito</option>
              <option value="local_only">Sigilo: 100% Local</option>
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3 py-1.5 rounded-xl text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-white text-zinc-950 text-xs font-medium cursor-pointer"
              >
                Salvar
              </button>
            </div>
          </div>
          {conflictWarn && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {conflictWarn}
            </div>
          )}
        </form>
      )}

      {Object.keys(grouped).length === 0 ? (
        <div className="bg-[#111318] border border-white/[0.06] rounded-2xl p-12 text-center text-xs text-zinc-500">
          Nenhum compromisso agendado.
        </div>
      ) : (
        <div className="space-y-5">
          {Object.entries(grouped).map(([dateLabel, dayEvents]) => (
            <div key={dateLabel} className="space-y-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500 capitalize px-1">
                {dateLabel}
              </h3>
              <div className="bg-[#111318] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.05]">
                {dayEvents.map((ev) => (
                  <div key={ev.id} className="px-4 py-3.5 flex items-start justify-between gap-3 group">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-xs font-mono text-zinc-400">
                          {new Date(ev.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          {' – '}
                          {new Date(ev.endAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-sm font-medium text-zinc-100">{ev.title}</span>
                        {ev.source === 'google' && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-400">
                            Google
                          </span>
                        )}
                        {ev.confidentiality === 'local_only' && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-400 inline-flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" /> Local
                          </span>
                        )}
                      </div>
                      {ev.location && (
                        <div className="text-xs text-zinc-500 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {ev.location}
                        </div>
                      )}
                      {ev.description && <p className="text-xs text-zinc-400">{ev.description}</p>}
                    </div>
                    <button
                      onClick={() => handleDelete(ev.id)}
                      className="p-1.5 rounded-lg text-zinc-600 hover:text-rose-400 opacity-70 group-hover:opacity-100 cursor-pointer"
                      title="Excluir"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
