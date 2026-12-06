import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, Plus, Trash2, RefreshCw, Sparkles, MapPin, Lock, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../lib/api';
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

  // Form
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
      setAiFeedback(err instanceof Error ? err.message : 'Erro ao agendar com IA.');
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
      setConflictWarn(`Evento criado, mas há conflito com: ${res.conflicts.map((c) => c.title).join(', ')}`);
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

  // Group events by date label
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
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-white flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-cyan-400" /> Agenda ({profileId === 'work' ? 'Trabalho' : 'Pessoal'})
          </h1>
          <p className="text-xs text-slate-400">
            Agenda local criptografada com detecção automática de conflitos.
          </p>
        </div>

        <div className="flex gap-2">
          {googleEnabled && (
            <button
              onClick={handleGoogleSync}
              className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-200 hover:bg-white/10 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sincronizar Google
            </button>
          )}
          <button
            onClick={() => setShowForm((s) => !s)}
            className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Novo Evento
          </button>
        </div>
      </div>

      {syncMsg && (
        <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-200">
          {syncMsg}
        </div>
      )}

      {/* AI Natural Scheduler */}
      <div className="bg-[#111622] border border-white/10 rounded-2xl p-4 space-y-2.5">
        <form onSubmit={handleAiSchedule} className="flex gap-2">
          <div className="relative flex-1">
            <Sparkles className="w-4 h-4 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder='Agende em linguagem natural: "Encaixa 1h de foco amanhã à tarde no primeiro horário livre"'
              className="w-full bg-[#090B10] border border-white/10 rounded-xl pl-9 pr-4 py-2 text-xs text-white focus:outline-none focus:border-cyan-500/50"
            />
          </div>
          <button
            type="submit"
            disabled={aiBusy || !aiPrompt.trim()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
          >
            {aiBusy ? 'Agendando...' : 'Pedir à AURA'}
          </button>
        </form>
        {aiFeedback && <p className="text-xs text-slate-300 whitespace-pre-wrap">{aiFeedback}</p>}
      </div>

      {/* Create Event Form */}
      {showForm && (
        <form onSubmit={handleCreateEvent} className="bg-[#111622] border border-indigo-400/30 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Novo Compromisso</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título do compromisso"
              className="bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
            />
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Local ou link da chamada"
              className="bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
            />
            <div>
              <label className="text-[11px] text-slate-400">Início</label>
              <input
                type="datetime-local"
                required
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                className="w-full bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white mt-1"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Término</label>
              <input
                type="datetime-local"
                required
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                className="w-full bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white mt-1"
              />
            </div>
          </div>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Pauta ou observações..."
            rows={2}
            className="w-full bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={confidentiality}
              onChange={(e) => setConfidentiality(e.target.value as ConfidentialityLevel)}
              className="bg-[#090B10] border border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="normal">Sigilo Normal</option>
              <option value="restricted">Restrito</option>
              <option value="local_only">100% Local (invisível à nuvem)</option>
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="px-3 py-1.5 rounded-xl text-xs text-slate-400">
                Cancelar
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-xl bg-indigo-500 text-white text-xs font-semibold cursor-pointer">
                Salvar Evento
              </button>
            </div>
          </div>
          {conflictWarn && (
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {conflictWarn}
            </div>
          )}
        </form>
      )}

      {/* Timeline List */}
      {Object.keys(grouped).length === 0 ? (
        <div className="bg-[#111622] border border-white/8 rounded-2xl p-10 text-center text-xs text-slate-500">
          Sua agenda está livre. Adicione um evento manualmente ou peça para a AURA organizar seu dia.
        </div>
      ) : (
        <div className="space-y-4">
          {Object.entries(grouped).map(([dateLabel, dayEvents]) => (
            <div key={dateLabel} className="bg-[#111622] border border-white/8 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-400 capitalize">{dateLabel}</h3>
              <div className="space-y-2">
                {dayEvents.map((ev) => (
                  <div key={ev.id} className="p-3 rounded-xl bg-[#090B10] border border-white/8 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-indigo-300">
                          {new Date(ev.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          {' – '}
                          {new Date(ev.endAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-sm font-medium text-white">{ev.title}</span>
                        {ev.source === 'google' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300">Google</span>
                        )}
                        {ev.confidentiality === 'local_only' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 inline-flex items-center gap-0.5">
                            <Lock className="w-2.5 h-2.5" /> Local
                          </span>
                        )}
                      </div>
                      {ev.location && (
                        <div className="text-xs text-slate-400 flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {ev.location}
                        </div>
                      )}
                      {ev.description && <p className="text-xs text-slate-400">{ev.description}</p>}
                    </div>
                    <button
                      onClick={() => handleDelete(ev.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer"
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
