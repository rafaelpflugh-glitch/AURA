import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MonitorSpeaker,
  Square,
  Sparkles,
  Volume2,
  VolumeX,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  MessageSquarePlus,
  FileText,
  Trash2,
  Copy,
  RefreshCw,
  Lock,
  Users,
  Download,
  Printer,
  BarChart3,
  Lightbulb,
  ChevronDown,
} from 'lucide-react';
import { apiFetch, buildWsUrl } from '../lib/api';
import { downloadTextFile } from '../lib/files';
import { MarkdownText } from './MarkdownText';
import {
  arrayBufferToBase64,
  createMixedAudioStream,
  getSavedMicDeviceId,
  listAudioInputDevices,
  MicLevelTester,
  PcmCapture,
  PcmPlayer,
  setSavedMicDeviceId,
  type AudioDeviceOption,
} from '../lib/audio';
import type { ConfidentialityLevel, MeetingAudioSource, MeetingRecord, ProfileId } from '../types';

interface MeetingsViewProps {
  profileId: ProfileId;
  onDataMutated: () => void;
  onOpenStudio?: (subTab: 'dashboards' | 'brainstorms') => void;
}

export function MeetingsView({ profileId, onDataMutated, onOpenStudio }: MeetingsViewProps) {
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [selected, setSelected] = useState<MeetingRecord | null>(null);

  // New meeting config
  const [title, setTitle] = useState('');
  const [audioSource, setAudioSource] = useState<MeetingAudioSource>('mic');
  const [devices, setDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => getSavedMicDeviceId());
  const [testingMic, setTestingMic] = useState(false);
  const [testLevel, setTestLevel] = useState(0);
  const [confidentiality, setConfidentiality] = useState<ConfidentialityLevel>(
    profileId === 'work' ? 'restricted' : 'normal'
  );
  const [showAudioOptions, setShowAudioOptions] = useState(false);

  // Live recording state
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [analyzingChunk, setAnalyzingChunk] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [manualNote, setManualNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copiedAta, setCopiedAta] = useState(false);
  const [studioBusy, setStudioBusy] = useState<'dashboard' | 'brainstorm' | null>(null);

  const streamCleanupRef = useRef<(() => void) | null>(null);
  const fullRecorderRef = useRef<MediaRecorder | null>(null);
  const chunkRecorderRef = useRef<MediaRecorder | null>(null);
  const fullChunksRef = useRef<Blob[]>([]);
  const chunkTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);

  // Voice intervention (on-demand)
  const liveWsRef = useRef<WebSocket | null>(null);
  const liveCapRef = useRef<PcmCapture | null>(null);
  const livePlayerRef = useRef<PcmPlayer | null>(null);
  const micTesterRef = useRef<MicLevelTester | null>(null);

  async function refreshAudioDevices(askPermission = false) {
    try {
      const list = await listAudioInputDevices(askPermission);
      setDevices(list);
    } catch (err) {
      if (askPermission) {
        setError(err instanceof Error ? err.message : 'Permissão de microfone negada.');
      }
    }
  }

  async function loadMeetings(selectId?: string) {
    const res = await apiFetch<{ meetings: MeetingRecord[] }>(`/meetings?profile=${profileId}`);
    setMeetings(res.meetings);
    if (selectId) {
      const found = res.meetings.find((m) => m.id === selectId) || null;
      setSelected(found);
    } else if (selected) {
      const updated = res.meetings.find((m) => m.id === selected.id) || null;
      setSelected(updated);
    }
  }

  useEffect(() => {
    setConfidentiality(profileId === 'work' ? 'restricted' : 'normal');
    loadMeetings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  useEffect(() => {
    refreshAudioDevices(false);
    const onDeviceChange = () => refreshAudioDevices(false);
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      micTesterRef.current?.stop();
      stopVoiceParticipation();
      cleanupRecordingResources();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function cleanupRecordingResources() {
    if (chunkTimerRef.current) window.clearInterval(chunkTimerRef.current);
    if (clockTimerRef.current) window.clearInterval(clockTimerRef.current);
    chunkTimerRef.current = null;
    clockTimerRef.current = null;

    if (chunkRecorderRef.current && chunkRecorderRef.current.state !== 'inactive') {
      chunkRecorderRef.current.stop();
    }
    if (fullRecorderRef.current && fullRecorderRef.current.state !== 'inactive') {
      fullRecorderRef.current.stop();
    }
    streamCleanupRef.current?.();
    streamCleanupRef.current = null;
    activeStreamRef.current = null;
  }

  async function sendAudioChunkForAnalysis(meetingId: string, blob: Blob) {
    if (blob.size < 1000) return;
    setAnalyzingChunk(true);
    try {
      const buf = await blob.arrayBuffer();
      const b64 = arrayBufferToBase64(buf);
      const res = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${meetingId}/chunk`, {
        method: 'POST',
        body: JSON.stringify({
          audioBase64: b64,
          mimeType: blob.type || 'audio/webm',
        }),
      });
      setSelected(res.meeting);
      setMeetings((prev) => prev.map((m) => (m.id === res.meeting.id ? res.meeting : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na análise ao vivo.');
    } finally {
      setAnalyzingChunk(false);
    }
  }

  function startChunkCycle(meetingId: string, stream: MediaStream, mimeType: string) {
    const startSingleSlice = () => {
      if (!activeStreamRef.current) return;
      const sliceRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const parts: Blob[] = [];
      sliceRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) parts.push(ev.data);
      };
      sliceRecorder.onstop = () => {
        if (parts.length > 0 && confidentiality !== 'local_only') {
          const combined = new Blob(parts, { type: mimeType || 'audio/webm' });
          sendAudioChunkForAnalysis(meetingId, combined);
        }
      };
      chunkRecorderRef.current = sliceRecorder;
      sliceRecorder.start();
    };

    startSingleSlice();
    chunkTimerRef.current = window.setInterval(() => {
      if (chunkRecorderRef.current && chunkRecorderRef.current.state === 'recording') {
        chunkRecorderRef.current.stop();
      }
      startSingleSlice();
    }, 15_000);
  }

  async function toggleMicTest() {
    if (testingMic) {
      micTesterRef.current?.stop();
      micTesterRef.current = null;
      setTestingMic(false);
      setTestLevel(0);
      return;
    }
    setError(null);
    try {
      const tester = new MicLevelTester();
      micTesterRef.current = tester;
      await tester.start(selectedDeviceId || undefined, audioSource, (lvl) => {
        setTestLevel(lvl);
      });
      setTestingMic(true);
      await refreshAudioDevices(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao testar microfone.');
      setTestingMic(false);
    }
  }

  async function handleStartMeeting() {
    setError(null);
    if (testingMic) {
      micTesterRef.current?.stop();
      micTesterRef.current = null;
      setTestingMic(false);
      setTestLevel(0);
    }
    const meetingTitle = title.trim() || `Reunião ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

    try {
      const { stream, cleanup } = await createMixedAudioStream(audioSource, {
        deviceId: selectedDeviceId || undefined,
      });
      await refreshAudioDevices(false);
      streamCleanupRef.current = cleanup;
      activeStreamRef.current = stream;

      const res = await apiFetch<{ meeting: MeetingRecord }>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          profileId,
          title: meetingTitle,
          audioSource,
          confidentiality,
        }),
      });

      const mtg = res.meeting;
      setSelected(mtg);
      setMeetings((prev) => [mtg, ...prev]);
      setRecordingId(mtg.id);
      setElapsedSec(0);
      setTitle('');

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

      fullChunksRef.current = [];
      const fullRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      fullRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) fullChunksRef.current.push(ev.data);
      };
      fullRecorder.start(2000);
      fullRecorderRef.current = fullRecorder;

      if (confidentiality !== 'local_only') {
        startChunkCycle(mtg.id, stream, mimeType);
      }

      clockTimerRef.current = window.setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupRecordingResources();
      setError(
        err instanceof Error
          ? `Não foi possível iniciar captura de áudio: ${err.message}`
          : 'Erro ao capturar áudio.'
      );
    }
  }

  function handleAnalyzeNow() {
    if (chunkRecorderRef.current && chunkRecorderRef.current.state === 'recording') {
      chunkRecorderRef.current.stop();
    }
  }

  async function handleSendManualContext() {
    if (!selected || !manualNote.trim()) return;
    setAnalyzingChunk(true);
    try {
      const res = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${selected.id}/chunk`, {
        method: 'POST',
        body: JSON.stringify({ extraText: manualNote.trim() }),
      });
      setSelected(res.meeting);
      setManualNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar contexto.');
    } finally {
      setAnalyzingChunk(false);
    }
  }

  async function handleStopMeeting() {
    if (!recordingId) return;
    const id = recordingId;
    stopVoiceParticipation();
    setFinalizing(true);

    // Stop timers and chunk recorder first
    if (chunkTimerRef.current) window.clearInterval(chunkTimerRef.current);
    if (clockTimerRef.current) window.clearInterval(clockTimerRef.current);
    chunkTimerRef.current = null;
    clockTimerRef.current = null;
    if (chunkRecorderRef.current && chunkRecorderRef.current.state === 'recording') {
      chunkRecorderRef.current.stop();
    }

    // Stop full recorder and wait for final data flush
    await new Promise<void>((resolve) => {
      if (!fullRecorderRef.current || fullRecorderRef.current.state === 'inactive') {
        resolve();
        return;
      }
      fullRecorderRef.current.onstop = () => resolve();
      fullRecorderRef.current.stop();
    });

    streamCleanupRef.current?.();
    streamCleanupRef.current = null;
    activeStreamRef.current = null;

    try {
      if (fullChunksRef.current.length > 0) {
        const fullBlob = new Blob(fullChunksRef.current, { type: 'audio/webm' });
        const b64 = arrayBufferToBase64(await fullBlob.arrayBuffer());
        await apiFetch(`/meetings/${id}/audio`, {
          method: 'POST',
          body: JSON.stringify({ audioBase64: b64 }),
        });
      }

      const fin = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${id}/finalize`, {
        method: 'POST',
      });
      setSelected(fin.meeting);
      setMeetings((prev) => prev.map((m) => (m.id === fin.meeting.id ? fin.meeting : m)));
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao finalizar reunião.');
    } finally {
      setRecordingId(null);
      setFinalizing(false);
    }
  }

  async function toggleVoiceParticipation() {
    if (voiceActive) {
      stopVoiceParticipation();
      return;
    }
    if (!recordingId || !activeStreamRef.current) return;
    setError(null);
    const player = new PcmPlayer();
    livePlayerRef.current = player;

    const ws = new WebSocket(buildWsUrl('/ws/live'));
    liveWsRef.current = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'start', profileId, mode: 'meeting', meetingId: recordingId }));
    };
    ws.onmessage = async (ev) => {
      const msg = JSON.parse(ev.data) as { type: string; state?: string; data?: string; message?: string };
      if (msg.type === 'status' && msg.state === 'ready') {
        setVoiceActive(true);
        const cap = new PcmCapture();
        liveCapRef.current = cap;
        await cap.start({
          sourceMode: 'mic',
          existingStream: activeStreamRef.current || undefined,
          onPcmChunk: (b64) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'audio', data: b64 }));
            }
          },
        });
      } else if (msg.type === 'audio' && msg.data) {
        player.enqueueBase64Pcm24k(msg.data);
      } else if (msg.type === 'interrupted') {
        player.interrupt();
      } else if (msg.type === 'error') {
        setError(msg.message || 'Erro no modo voz da reunião.');
        stopVoiceParticipation();
      }
    };
  }

  function stopVoiceParticipation() {
    try {
      liveWsRef.current?.send(JSON.stringify({ type: 'stop' }));
      liveWsRef.current?.close();
    } catch {
      // ignore
    }
    liveWsRef.current = null;
    liveCapRef.current?.stop();
    liveCapRef.current = null;
    livePlayerRef.current?.close();
    livePlayerRef.current = null;
    setVoiceActive(false);
  }

  async function handleApplyAction(meetingId: string, actionId: string) {
    const res = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${meetingId}/apply-action`, {
      method: 'POST',
      body: JSON.stringify({ actionId }),
    });
    setSelected(res.meeting);
    setMeetings((prev) => prev.map((m) => (m.id === res.meeting.id ? res.meeting : m)));
    onDataMutated();
  }

  async function handleDeleteMeeting(id: string) {
    await apiFetch(`/meetings/${id}`, { method: 'DELETE' });
    if (selected?.id === id) setSelected(null);
    loadMeetings();
  }

  async function handleGenerateFromMeeting(kind: 'dashboard' | 'brainstorm') {
    if (!selected || studioBusy) return;
    setError(null);
    setStudioBusy(kind);
    try {
      if (kind === 'dashboard') {
        await apiFetch('/dashboards/generate', {
          method: 'POST',
          body: JSON.stringify({
            profileId,
            meetingId: selected.id,
            prompt: `Painel executivo da reunião "${selected.title}" com decisões, responsáveis, ações e riscos.`,
            confidentiality: selected.confidentiality,
          }),
        });
        onOpenStudio?.('dashboards');
      } else {
        await apiFetch('/brainstorms/generate', {
          method: 'POST',
          body: JSON.stringify({
            profileId,
            meetingId: selected.id,
            topic: `Desdobramentos e ideias para: ${selected.title}`,
            goal: 'Explorar soluções, próximos passos e oportunidades levantadas na reunião.',
            confidentiality: selected.confidentiality,
          }),
        });
        onOpenStudio?.('brainstorms');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao gerar no Estúdio.');
    } finally {
      setStudioBusy(null);
    }
  }

  function exportMeetingPdf(m: MeetingRecord) {
    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) return;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const decisionsHtml = m.decisions.length
      ? `<h2>Decisões Aprovadas</h2><ul>${m.decisions.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`
      : '';
    const actionsHtml = m.detectedActions.length
      ? `<h2>Ações & Responsabilidades</h2><ul>${m.detectedActions
          .map((a) => `<li><strong>[${esc(a.type)}]</strong> ${esc(a.title)} — ${esc(a.details)}</li>`)
          .join('')}</ul>`
      : '';
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(m.title)}</title>
      <style>body{font-family:Inter,system-ui,sans-serif;padding:36px;color:#0f172a;line-height:1.55}
      h1{margin:0 0 4px;font-size:22px} .meta{color:#64748b;font-size:12px;margin-bottom:20px}
      h2{font-size:15px;margin-top:20px;border-bottom:1px solid #e2e8f0;padding-bottom:4px}
      pre{white-space:pre-wrap;font-family:inherit;font-size:13px;background:#f8fafc;padding:14px;border-radius:8px;border:1px solid #e2e8f0}
      ul{font-size:13px;padding-left:20px} @media print{body{padding:16px}}</style></head><body>
      <h1>${esc(m.title)}</h1>
      <div class="meta">Ata gerada pela AURA · ${new Date(m.startedAt).toLocaleString('pt-BR')}</div>
      ${decisionsHtml}
      ${actionsHtml}
      <h2>Ata Executiva</h2>
      <pre>${esc(m.executiveSummary || 'Sem resumo executivo.')}</pre>
      <script>window.onload=()=>window.print();</script></body></html>`);
    win.document.close();
  }

  function formatDuration(sec: number) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  const suggestionBadge = (cat: string) => {
    switch (cat) {
      case 'question':
        return { label: 'Pergunta sugerida', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30', icon: HelpCircle };
      case 'alert':
        return { label: 'Alerta / Risco', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30', icon: AlertCircle };
      case 'suggested_reply':
        return { label: 'Resposta sugerida', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', icon: MessageSquarePlus };
      default:
        return { label: 'Insight', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', icon: Sparkles };
    }
  };

  return (
    <div className="space-y-5">
      {/* Start / Live Cockpit Bar */}
      <div className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold text-white">Cockpit de Reuniões & Copiloto</h1>
            <p className="text-xs text-slate-400">
              Escuta, grava criptografado (AES-256), sugere argumentos em tempo real e gera Ata Executiva.
            </p>
          </div>
          {recordingId && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
              GRAVANDO • {formatDuration(elapsedSec)}
            </div>
          )}
        </div>

        {!recordingId ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Título da reunião (ex: Alinhamento Q4 com Diretoria)"
                className="md:col-span-6 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
              />

              <div className="md:col-span-4 grid grid-cols-3 bg-[#090B10] border border-white/10 rounded-xl p-1 text-[11px] gap-1">
                <button
                  type="button"
                  onClick={() => setAudioSource('mic')}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 cursor-pointer ${
                    audioSource === 'mic' ? 'bg-indigo-500/20 text-indigo-300 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5 shrink-0" /> Celular/Mic
                </button>
                <button
                  type="button"
                  onClick={() => setAudioSource('room_mic')}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 cursor-pointer ${
                    audioSource === 'room_mic' ? 'bg-emerald-500/20 text-emerald-300 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" /> Mic da Sala
                </button>
                <button
                  type="button"
                  onClick={() => setAudioSource('meeting_pc')}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 cursor-pointer ${
                    audioSource === 'meeting_pc' ? 'bg-cyan-500/20 text-cyan-300 font-medium' : 'text-slate-400'
                  }`}
                >
                  <MonitorSpeaker className="w-3.5 h-3.5 shrink-0" /> PC + Mic
                </button>
              </div>

              <button
                onClick={handleStartMeeting}
                className="md:col-span-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Iniciar
              </button>
            </div>

            {/* Progressive Disclosure Toggle */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowAudioOptions((v) => !v)}
                className="text-xs text-slate-400 hover:text-cyan-300 flex items-center gap-1.5 cursor-pointer transition"
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAudioOptions ? 'rotate-180' : ''}`} />
                <span>
                  Opções de microfone & sigilo (
                  {devices.find((d) => d.deviceId === selectedDeviceId)?.label || 'Padrão'} ·{' '}
                  {confidentiality === 'local_only' ? '100% Local' : confidentiality === 'restricted' ? 'Restrito' : 'Normal'}
                  )
                </span>
              </button>
            </div>

            {showAudioOptions && (
              <div className="flex flex-wrap items-center gap-2 bg-[#090B10] border border-white/8 rounded-xl px-3 py-2.5 text-xs">
                <span className="text-slate-400 font-medium shrink-0">Microfone:</span>
                <select
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedDeviceId(id);
                    setSavedMicDeviceId(id);
                  }}
                  className="flex-1 min-w-[190px] bg-[#111622] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
                >
                  <option value="">Padrão do dispositivo (Automático)</option>
                  {devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                      {d.isExternalHint ? ' (Sala / Externo)' : ''}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => refreshAudioDevices(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Detectar mics
                </button>

                <button
                  type="button"
                  onClick={toggleMicTest}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                    testingMic
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
                  }`}
                >
                  <Volume2 className="w-3 h-3" /> {testingMic ? 'Parar teste' : 'Testar'}
                </button>

                {testingMic && (
                  <div className="w-24 h-2 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-75"
                      style={{ width: `${Math.round(testLevel * 100)}%` }}
                    />
                  </div>
                )}

                <select
                  value={confidentiality}
                  onChange={(e) => setConfidentiality(e.target.value as ConfidentialityLevel)}
                  className="bg-[#111622] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
                >
                  <option value="normal">Sigilo: Normal</option>
                  <option value="restricted">Sigilo: Restrito</option>
                  <option value="local_only">Sigilo: 100% Local</option>
                </select>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            {confidentiality !== 'local_only' && (
              <>
                <button
                  onClick={handleAnalyzeNow}
                  disabled={analyzingChunk}
                  className="px-3.5 py-2 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-medium flex items-center gap-1.5 hover:bg-indigo-500/30 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${analyzingChunk ? 'animate-spin' : ''}`} />
                  {analyzingChunk ? 'Analisando trecho...' : 'Analisar agora'}
                </button>

                <button
                  onClick={toggleVoiceParticipation}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    voiceActive
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-semibold'
                      : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {voiceActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  {voiceActive ? 'AURA Falando / Ativa' : 'Participar com Voz (AURA Live)'}
                </button>
              </>
            )}

            <button
              onClick={handleStopMeeting}
              disabled={finalizing}
              className="ml-auto px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              {finalizing ? 'Gerando Ata Executiva...' : 'Encerrar & Gerar Ata'}
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Main Meeting Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* History List */}
        <div className="lg:col-span-4 bg-[#111622] border border-white/8 rounded-2xl p-4 space-y-3 h-fit">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Histórico de Reuniões ({meetings.length})
          </h2>
          {meetings.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">Nenhuma reunião gravada ainda.</p>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {meetings.map((m) => (
                <div
                  key={m.id}
                  onClick={() => setSelected(m)}
                  className={`p-3 rounded-xl border cursor-pointer transition ${
                    selected?.id === m.id
                      ? 'bg-indigo-500/15 border-indigo-400/40'
                      : 'bg-[#090B10] border-white/8 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{m.title}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {new Date(m.startedAt).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {' • '}
                        {m.status === 'recording' ? 'Ao vivo' : 'Concluída'}
                      </div>
                    </div>
                    {m.id !== recordingId && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteMeeting(m.id);
                        }}
                        className="text-slate-500 hover:text-rose-400 p-1"
                        title="Excluir reunião"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Selected Meeting Detail / Live Copilot Panels */}
        <div className="lg:col-span-8 space-y-4">
          {!selected ? (
            <div className="bg-[#111622] border border-white/8 rounded-2xl p-10 text-center text-xs text-slate-500">
              Inicie uma nova reunião acima ou selecione uma reunião do histórico para ver transcrição, sugestões do copiloto e ata.
            </div>
          ) : (
            <>
              {/* Title + Audio Replay */}
              <div className="bg-[#111622] border border-white/8 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold text-white">{selected.title}</h2>
                    {selected.confidentiality === 'local_only' && (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                        <Lock className="w-3 h-3" /> Local-Only
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">
                    Fonte:{' '}
                    {selected.audioSource === 'room_mic'
                      ? 'Microfone da Sala'
                      : selected.audioSource === 'meeting_pc'
                        ? 'Sistema PC + Mic'
                        : 'Microfone Pessoal / Celular'}{' '}
                    • {selected.transcript.length} falas • {selected.suggestions.length} sugestões
                  </p>
                </div>

                {selected.hasAudio && (
                  <audio controls src={`/api/meetings/${selected.id}/audio`} className="h-9 max-w-xs" />
                )}
              </div>

              {/* Manual context input during live meeting */}
              {selected.id === recordingId && selected.confidentiality !== 'local_only' && (
                <div className="flex gap-2">
                  <input
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendManualContext()}
                    placeholder="Sussurre contexto para o copiloto (ex: 'O orçamento máximo é R$ 50 mil')..."
                    className="flex-1 bg-[#111622] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-500/50"
                  />
                  <button
                    onClick={handleSendManualContext}
                    disabled={analyzingChunk || !manualNote.trim()}
                    className="px-3.5 py-2 rounded-xl bg-indigo-500 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    Enviar ao Copiloto
                  </button>
                </div>
              )}

              {/* Approved Decisions Cards */}
              {selected.decisions.length > 0 && (
                <div className="bg-[#111622] border border-emerald-500/25 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Decisões Aprovadas ({selected.decisions.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {selected.decisions.map((dec, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-[#090B10] border border-emerald-500/20 text-xs text-slate-200 flex items-start gap-2">
                        <span className="text-emerald-400 font-mono text-[11px] mt-0.5">#{idx + 1}</span>
                        <span className="leading-relaxed">{dec}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Executive Summary (Ata) */}
              {selected.executiveSummary && (
                <div className="bg-[#111622] border border-indigo-400/25 rounded-2xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <FileText className="w-4 h-4 text-cyan-400" /> Ata Executiva
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => handleGenerateFromMeeting('dashboard')}
                        disabled={studioBusy !== null}
                        className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs text-cyan-200 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <BarChart3 className="w-3.5 h-3.5" /> {studioBusy === 'dashboard' ? 'Gerando...' : 'Gerar Painel'}
                      </button>
                      <button
                        onClick={() => handleGenerateFromMeeting('brainstorm')}
                        disabled={studioBusy !== null}
                        className="px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 text-xs text-indigo-200 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Lightbulb className="w-3.5 h-3.5" /> {studioBusy === 'brainstorm' ? 'Gerando...' : 'Brainstorming'}
                      </button>
                      <button
                        onClick={() =>
                          downloadTextFile(
                            `${selected.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.md`,
                            `# ${selected.title}\n\n${selected.executiveSummary}`
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> .md
                      </button>
                      <button
                        onClick={() => exportMeetingPdf(selected)}
                        className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" /> PDF
                      </button>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(selected.executiveSummary);
                          setCopiedAta(true);
                          setTimeout(() => setCopiedAta(false), 2000);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> {copiedAta ? 'Copiada!' : 'Copiar'}
                      </button>
                    </div>
                  </div>
                  <div className="text-xs text-slate-200 bg-[#090B10] p-4 rounded-xl border border-white/8">
                    <MarkdownText content={selected.executiveSummary} />
                  </div>
                </div>
              )}

              {/* Split Panels: Suggestions & Detected Actions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#111622] border border-white/8 rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" /> Sugestões do Copiloto
                  </h3>
                  {selected.suggestions.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">Aguardando falas para gerar sugestões estratégicas...</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {[...selected.suggestions].reverse().map((s) => {
                        const badge = suggestionBadge(s.category);
                        const Icon = badge.icon;
                        return (
                          <div key={s.id} className="p-3 rounded-xl bg-[#090B10] border border-white/8 space-y-1.5">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border ${badge.cls}`}>
                              <Icon className="w-3 h-3" /> {badge.label}
                            </span>
                            <p className="text-xs text-slate-200 leading-relaxed">{s.text}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="bg-[#111622] border border-white/8 rounded-2xl p-4 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Ações Detectadas
                  </h3>
                  {selected.detectedActions.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">Nenhuma tarefa ou evento detectado ainda.</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {selected.detectedActions.map((a) => (
                        <div key={a.id} className="p-3 rounded-xl bg-[#090B10] border border-white/8 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="text-[10px] uppercase font-semibold text-indigo-300">
                                {a.type === 'event' ? 'Agenda' : a.type === 'note' ? 'Nota' : 'Tarefa'}
                              </span>
                              <div className="text-xs font-medium text-white">{a.title}</div>
                              {a.details && <p className="text-[11px] text-slate-400 mt-0.5">{a.details}</p>}
                            </div>
                          </div>
                          <button
                            disabled={a.applied}
                            onClick={() => handleApplyAction(selected.id, a.id)}
                            className={`w-full py-1.5 rounded-lg text-[11px] font-medium transition ${
                              a.applied
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 cursor-pointer'
                            }`}
                          >
                            {a.applied
                              ? '✓ Aplicado ao Cofre'
                              : a.type === 'event'
                                ? '+ Criar na Agenda'
                                : a.type === 'note'
                                  ? '+ Salvar em Notas'
                                  : '+ Criar Tarefa'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Transcript */}
              <div className="bg-[#111622] border border-white/8 rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Transcrição ao Vivo
                </h3>
                {selected.transcript.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {selected.confidentiality === 'local_only'
                      ? 'Modo 100% Local ativo — o áudio está sendo gravado criptografado sem transcrição na nuvem.'
                      : 'Aguardando segmentos de transcrição...'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {selected.transcript.map((seg) => (
                      <div key={seg.id} className="text-xs leading-relaxed">
                        <span className="text-slate-500 mr-2">
                          {new Date(seg.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-cyan-400 font-semibold mr-1.5">{seg.speaker}:</span>
                        <span className="text-slate-200">{seg.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
