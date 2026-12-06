import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Clock, Eye, EyeOff, ShieldCheck, Volume2, VolumeX, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ConfidentialityLevel, ProfileId } from '../types';

export interface UpcomingReminderItem {
  id: string;
  kind: 'event' | 'task';
  profileId: ProfileId;
  title: string;
  at: string;
  confidentiality: ConfidentialityLevel;
}

interface ReminderPrefs {
  leadMinutes: number;
  discreetMode: boolean;
  soundEnabled: boolean;
}

const PREFS_KEY = 'aura_reminder_prefs';

function loadPrefs(): ReminderPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ReminderPrefs>;
      return {
        leadMinutes: typeof p.leadMinutes === 'number' ? p.leadMinutes : 15,
        discreetMode: typeof p.discreetMode === 'boolean' ? p.discreetMode : true,
        soundEnabled: typeof p.soundEnabled === 'boolean' ? p.soundEnabled : true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { leadMinutes: 15, discreetMode: true, soundEnabled: true };
}

function savePrefs(prefs: ReminderPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function formatReminderNotification(
  item: Pick<UpcomingReminderItem, 'kind' | 'title' | 'at' | 'confidentiality'>,
  minutesLeft: number,
  discreetMode: boolean
): { title: string; body: string } {
  const timeLabel =
    minutesLeft <= 0
      ? 'agora'
      : minutesLeft === 1
        ? 'em 1 minuto'
        : `em ${minutesLeft} min`;
  const hhmm = new Date(item.at).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (discreetMode || item.confidentiality !== 'normal') {
    const kindWord = item.kind === 'event' ? 'compromisso agendado' : 'prazo próximo';
    return {
      title: 'AURA · Lembrete Discreto',
      body: `Você tem um ${kindWord} ${timeLabel} (${hhmm}). Abra a AURA para visualizar com segurança.`,
    };
  }

  return {
    title: item.kind === 'event' ? 'AURA · Compromisso próximo' : 'AURA · Prazo de tarefa',
    body: `${item.title} · ${timeLabel} (${hhmm})`,
  };
}

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    osc1.frequency.setValueAtTime(880, now + 0.12);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    osc1.connect(gain);
    gain.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.48);
  } catch {
    // autoplay / audio blocked gracefully
  }
}

interface ActiveToast {
  item: UpcomingReminderItem;
  minutesLeft: number;
  revealed: boolean;
}

interface ReminderCenterProps {
  refreshKey: number;
  onNavigateCalendar: () => void;
  onNavigateWorkspace: () => void;
}

export function ReminderCenter({
  refreshKey,
  onNavigateCalendar,
  onNavigateWorkspace,
}: ReminderCenterProps) {
  const [prefs, setPrefs] = useState<ReminderPrefs>(() => loadPrefs());
  const [reminders, setReminders] = useState<UpcomingReminderItem[]>([]);
  const [open, setOpen] = useState(false);
  const [listRevealed, setListRevealed] = useState(false);
  const [activeToast, setActiveToast] = useState<ActiveToast | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  const triggeredIdsRef = useRef<Set<string>>(new Set());
  const snoozedUntilRef = useRef<Map<string, number>>(new Map());
  const panelRef = useRef<HTMLDivElement | null>(null);

  const updatePrefs = (patch: Partial<ReminderPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePrefs(next);
      return next;
    });
  };

  const triggerAlert = useCallback(
    (item: UpcomingReminderItem, minutesLeft: number) => {
      setActiveToast({ item, minutesLeft, revealed: false });
      if (prefs.soundEnabled) {
        playGentleChime();
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const formatted = formatReminderNotification(item, minutesLeft, prefs.discreetMode);
        try {
          const n = new Notification(formatted.title, {
            body: formatted.body,
            tag: item.id,
          });
          n.onclick = () => {
            window.focus();
            n.close();
          };
        } catch {
          // ignore notification dispatch failures
        }
      }
    },
    [prefs.discreetMode, prefs.soundEnabled]
  );

  const fetchReminders = useCallback(async () => {
    try {
      const res = await apiFetch<{ reminders: UpcomingReminderItem[] }>('/reminders/upcoming');
      setReminders(res.reminders || []);
    } catch {
      // vault may be locked
    }
  }, []);

  useEffect(() => {
    fetchReminders();
  }, [fetchReminders, refreshKey]);

  useEffect(() => {
    const fetchTimer = window.setInterval(fetchReminders, 30_000);
    return () => window.clearInterval(fetchTimer);
  }, [fetchReminders]);

  // Evaluate upcoming reminders against leadMinutes window
  useEffect(() => {
    const checkDue = () => {
      const now = Date.now();
      for (const r of reminders) {
        const ts = Date.parse(r.at);
        if (Number.isNaN(ts)) continue;
        const diffMin = Math.round((ts - now) / 60_000);
        const snoozeUntil = snoozedUntilRef.current.get(r.id) ?? 0;
        if (now < snoozeUntil) continue;
        if (diffMin <= prefs.leadMinutes && diffMin >= -5 && !triggeredIdsRef.current.has(r.id)) {
          triggeredIdsRef.current.add(r.id);
          triggerAlert(r, Math.max(0, diffMin));
          break;
        }
      }
    };
    checkDue();
    const timer = window.setInterval(checkDue, 20_000);
    return () => window.clearInterval(timer);
  }, [reminders, prefs.leadMinutes, triggerAlert]);

  // Close popover on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  async function requestBrowserNotifications() {
    if (typeof Notification === 'undefined') return;
    const result = await Notification.requestPermission();
    setNotifPerm(result);
  }

  function handleTestReminder() {
    const sample: UpcomingReminderItem = reminders[0] ?? {
      id: `demo_rem_${Date.now()}`,
      kind: 'event',
      profileId: 'work',
      title: 'Reunião Confidencial de Produtos Digitais',
      at: new Date(Date.now() + prefs.leadMinutes * 60_000).toISOString(),
      confidentiality: 'restricted',
    };
    const diff = Math.max(0, Math.round((Date.parse(sample.at) - Date.now()) / 60_000));
    triggerAlert(sample, diff);
  }

  const toastFormatted = activeToast
    ? formatReminderNotification(
        activeToast.item,
        activeToast.minutesLeft,
        activeToast.revealed ? false : prefs.discreetMode || activeToast.item.confidentiality !== 'normal'
      )
    : null;

  return (
    <>
      <div className="relative" ref={panelRef}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title="Central de Lembretes Discretos"
          className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111622] hover:bg-[#161C2C] border border-white/10 text-xs text-slate-300 hover:text-white transition cursor-pointer"
        >
          {reminders.length > 0 ? (
            <BellRing className="w-4 h-4 text-cyan-400" />
          ) : (
            <Bell className="w-4 h-4 text-slate-400" />
          )}
          <span className="hidden sm:inline">Lembretes</span>
          {reminders.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-[11px] font-semibold">
              {reminders.length}
            </span>
          )}
        </button>

        {open && (
          <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[#111622] border border-white/12 shadow-2xl p-4 space-y-3 z-50 aura-fade-in">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-semibold text-white">Lembretes Discretos</span>
              </div>
              <button
                type="button"
                onClick={() => setListRevealed((v) => !v)}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                title="Mostrar ou ocultar títulos na lista"
              >
                {listRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {listRevealed ? 'Ocultar' : 'Revelar'}
              </button>
            </div>

            {/* Settings Row */}
            <div className="p-2.5 rounded-xl bg-[#090B10] border border-white/8 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Modo Discreto (ocultar assunto)</span>
                <button
                  type="button"
                  onClick={() => updatePrefs({ discreetMode: !prefs.discreetMode })}
                  className={`px-2.5 py-0.5 rounded-full font-medium cursor-pointer border ${
                    prefs.discreetMode
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  {prefs.discreetMode ? 'Ativo' : 'Desativado'}
                </button>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-300">Som suave</span>
                <button
                  type="button"
                  onClick={() => updatePrefs({ soundEnabled: !prefs.soundEnabled })}
                  className="px-2.5 py-0.5 rounded-full bg-white/5 hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  {prefs.soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500" />}
                  {prefs.soundEnabled ? 'Ligado' : 'Mudo'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-300">Avisar antes:</span>
                <div className="flex gap-1">
                  {[5, 15, 30, 60].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => updatePrefs({ leadMinutes: m })}
                      className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                        prefs.leadMinutes === m
                          ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40'
                          : 'bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {typeof Notification !== 'undefined' && notifPerm !== 'granted' && (
                <button
                  type="button"
                  onClick={requestBrowserNotifications}
                  className="flex-1 py-1.5 px-2.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-xs text-indigo-200 font-medium cursor-pointer"
                >
                  Ativar Notificação no Sistema
                </button>
              )}
              <button
                type="button"
                onClick={handleTestReminder}
                className="py-1.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs text-cyan-200 font-medium cursor-pointer"
              >
                Testar Lembrete
              </button>
            </div>

            {/* Upcoming 24h List */}
            <div className="space-y-1.5 max-h-56 overflow-y-auto pt-1 border-t border-white/8">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">
                Próximas 24 horas ({reminders.length})
              </div>
              {reminders.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center">
                  Nenhum compromisso ou prazo nas próximas 24h.
                </p>
              ) : (
                reminders.map((r) => {
                  const timeStr = new Date(r.at).toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const hidden = !listRevealed && (prefs.discreetMode || r.confidentiality !== 'normal');
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        if (r.kind === 'event') onNavigateCalendar();
                        else onNavigateWorkspace();
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-[#090B10] hover:bg-white/5 border border-white/8 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-white truncate">
                          {hidden
                            ? r.kind === 'event'
                              ? 'Compromisso reservado'
                              : 'Prazo reservado'
                            : r.title}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {r.profileId === 'work' ? 'Trabalho' : 'Pessoal'} · {r.kind === 'event' ? 'Agenda' : 'Tarefa'}
                        </div>
                      </div>
                      <span className="text-xs font-mono text-cyan-300 shrink-0 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {timeStr}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Floating Discreet On-Screen Alert */}
      {activeToast && toastFormatted && (
        <div className="fixed top-16 right-4 z-50 w-80 sm:w-96 rounded-2xl bg-[#111622]/95 backdrop-blur-xl border border-cyan-500/40 shadow-2xl p-4 space-y-2.5 aura-fade-in">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <BellRing className="w-4 h-4 shrink-0" />
              <span>{toastFormatted.title}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveToast(null)}
              className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
              title="Fechar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-sm text-slate-100 leading-snug">
            {activeToast.revealed ? `${activeToast.item.title}` : toastFormatted.body}
          </p>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                setActiveToast((prev) => (prev ? { ...prev, revealed: !prev.revealed } : null))
              }
              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
            >
              {activeToast.revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {activeToast.revealed ? 'Ocultar' : 'Revelar'}
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  snoozedUntilRef.current.set(activeToast.item.id, Date.now() + 10 * 60_000);
                  triggeredIdsRef.current.delete(activeToast.item.id);
                  setActiveToast(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 cursor-pointer"
              >
                Adiar 10m
              </button>
              <button
                type="button"
                onClick={() => setActiveToast(null)}
                className="px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
