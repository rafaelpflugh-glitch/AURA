import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MonitorSpeaker,
  Square,
  Sparkles,
  Volume2,
  VolumeX,
  AlertCircle,
  HelpCircle,
  MessageSquarePlus,
  FileText,
  Trash2,
  Copy,
  RefreshCw,
  Lock,
  Users,
  ChevronDown,
} from 'lucide-react';
import { apiFetch, buildWsUrl } from '../lib/api';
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
import { MarkdownText } from './MarkdownText';
import type { ConfidentialityLevel, MeetingAudioSource, MeetingRecord, ProfileId } from '../types';

interface MeetingsViewProps {
  profileId: ProfileId;
  onDataMutated: () => void;
}

export function MeetingsView({ profileId, onDataMutated }: MeetingsViewProps) {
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

  const streamCleanupRef = useRef<(() => void) | null>(null);
  const fullRecorderRef = useRef<MediaRecorder | null>(null);
  const chunkRecorderRef = useRef<MediaRecorder | null>(null);
  const fullChunksRef = useRef<Blob[]>([]);
  const chunkTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);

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
      setSelected(res.meetings.find((m) => m.id === selectId) || null);
    } else if (selected) {
      setSelected(res.meetings.find((m) => m.id === selected.id) || null);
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
    const meetingTitle =
      title.trim() ||
      `Reunião ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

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

    if (chunkTimerRef.current) window.clearInterval(chunkTimerRef.current);
    if (clockTimerRef.current) window.clearInterval(clockTimerRef.current);
    chunkTimerRef.current = null;
    clockTimerRef.current = null;
    if (chunkRecorderRef.current && chunkRecorderRef.current.state === 'recording') {
      chunkRecorderRef.current.stop();
    }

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

  function formatDuration(sec: number) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  const suggestionBadge = (cat: string) => {
    switch (cat) {
      case 'question':
        return { label: 'Pergunta', cls: 'text-sky-300', icon: HelpCircle };
      case 'alert':
        return { label: 'Alerta', cls: 'text-rose-300', icon: AlertCircle };
      case 'suggested_reply':
        return { label: 'Resposta sugerida', cls: 'text-emerald-300', icon: MessageSquarePlus };
      default:
        return { label: 'Insight', cls: 'text-indigo-300', icon: Sparkles };
    }
  };

  const activeDeviceLabel =
    devices.find((d) => d.deviceId === selectedDeviceId)?.label || 'Microfone padrão';
  const confLabel =
    confidentiality === 'local_only' ? '100% Local' : confidentiality === 'restricted' ? 'Restrito' : 'Normal';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">Reuniões</h1>
          <p className="text-xs text-zinc-500">
            Copiloto silencioso, gravação criptografada e ata executiva.
          </p>
        </div>
        {recordingId && (
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-medium self-start">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
            Gravando · {formatDuration(elapsedSec)}
          </div>
        )}
      </div>

      {/* Minimal Start / Live Bar */}
      <div className="bg-[#111318] border border-white/[0.06] rounded-2xl p-4 space-y-3">
        {!recordingId ? (
          <>
            <div className="flex flex-col md:flex-row gap-2.5">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Assunto da reunião (opcional)..."
                className="flex-1 bg-[#161922] border border-white/[0.08] rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/25"
              />

              <div className="bg-[#161922] border border-white/[0.08] rounded-xl p-0.5 grid grid-cols-3 text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => setAudioSource('mic')}
                  className={`flex items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 cursor-pointer transition ${
                    audioSource === 'mic' ? 'bg-white/10 text-white font-medium' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" /> Celular
                </button>
                <button
                  type="button"
                  onClick={() => setAudioSource('room_mic')}
                  className={`flex items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 cursor-pointer transition ${
                    audioSource === 'room_mic' ? 'bg-white/10 text-white font-medium' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" /> Sala
                </button>
                <button
                  type="button"
                  onClick={() => setAudioSource('meeting_pc')}
                  className={`flex items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 cursor-pointer transition ${
                    audioSource === 'meeting_pc' ? 'bg-white/10 text-white font-medium' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <MonitorSpeaker className="w-3.5 h-3.5" /> PC + Mic
                </button>
              </div>

              <button
                onClick={handleStartMeeting}
                className="py-2 px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-medium text-xs flex items-center justify-center gap-2 transition shrink-0 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                Iniciar gravação
              </button>
            </div>

            {/* Progressive Disclosure Toggle */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setShowAudioOptions((v) => !v)}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAudioOptions ? 'rotate-180' : ''}`} />
                Opções de áudio e sigilo ({activeDeviceLabel} · {confLabel})
              </button>
            </div>

            {showAudioOptions && (
              <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedDeviceId(id);
                    setSavedMicDeviceId(id);
                  }}
                  className="flex-1 min-w-[200px] bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value="">Padrão do dispositivo</option>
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
                  className="px-2.5 py-1.5 rounded-xl bg-[#161922] hover:bg-white/[0.06] border border-white/[0.08] text-[11px] text-zinc-300 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Detectar mics
                </button>

                <button
                  type="button"
                  onClick={toggleMicTest}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] flex items-center gap-1.5 cursor-pointer ${
                    testingMic
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-[#161922] border-white/[0.08] text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <Volume2 className="w-3 h-3" /> {testingMic ? 'Parar' : 'Testar'}
                </button>

                {testingMic && (
                  <div className="w-20 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-75"
                      style={{ width: `${Math.round(testLevel * 100)}%` }}
                    />
                  </div>
                )}

                <select
                  value={confidentiality}
                  onChange={(e) => setConfidentiality(e.target.value as ConfidentialityLevel)}
                  className="bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-1.5 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value="normal">Sigilo: Normal</option>
                  <option value="restricted">Sigilo: Restrito</option>
                  <option value="local_only">Sigilo: 100% Local</option>
                </select>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {confidentiality !== 'local_only' && (
              <>
                <button
                  onClick={handleAnalyzeNow}
                  disabled={analyzingChunk}
                  className="px-3.5 py-2 rounded-xl bg-[#161922] border border-white/[0.08] text-zinc-200 text-xs font-medium flex items-center gap-1.5 hover:bg-white/[0.06] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${analyzingChunk ? 'animate-spin' : ''}`} />
                  {analyzingChunk ? 'Analisando...' : 'Analisar agora'}
                </button>

                <button
                  onClick={toggleVoiceParticipation}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    voiceActive
                      ? 'bg-white text-zinc-950 border-white'
                      : 'bg-[#161922] border-white/[0.08] text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  {voiceActive ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  {voiceActive ? 'AURA ativa por voz' : 'Participar com voz'}
                </button>
              </>
            )}

            <button
              onClick={handleStopMeeting}
              disabled={finalizing}
              className="ml-auto px-4 py-2 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              {finalizing ? 'Gerando ata...' : 'Encerrar e gerar ata'}
            </button>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* History */}
        <div className="lg:col-span-4 space-y-2">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 px-1">
            Histórico ({meetings.length})
          </div>
          <div className="bg-[#111318] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.05] max-h-[540px] overflow-y-auto">
            {meetings.length === 0 ? (
              <p className="text-xs text-zinc-500 py-8 text-center">Nenhuma reunião gravada.</p>
            ) : (
              meetings.map((m) => (
                <div
                  key={m.id}
                  onClick={() => setSelected(m)}
                  className={`px-4 py-3 cursor-pointer transition flex items-start justify-between gap-2 ${
                    selected?.id === m.id ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm text-zinc-100 truncate">{m.title}</div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      {new Date(m.startedAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {' · '}
                      {m.status === 'recording' ? 'Ao vivo' : 'Concluída'}
                    </div>
                  </div>
                  {m.id !== recordingId && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteMeeting(m.id);
                      }}
                      className="text-zinc-600 hover:text-rose-400 p-1 cursor-pointer"
                      title="Excluir"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Selected Detail */}
        <div className="lg:col-span-8 space-y-4">
          {!selected ? (
            <div className="bg-[#111318] border border-white/[0.06] rounded-2xl p-12 text-center text-xs text-zinc-500">
              Inicie uma gravação ou selecione uma reunião ao lado.
            </div>
          ) : (
            <>
              <div className="bg-[#111318] border border-white/[0.06] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-white">{selected.title}</h2>
                    {selected.confidentiality === 'local_only' && (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-400">
                        <Lock className="w-2.5 h-2.5" /> Local
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {selected.audioSource === 'room_mic'
                      ? 'Microfone da Sala'
                      : selected.audioSource === 'meeting_pc'
                        ? 'PC + Mic'
                        : 'Celular / Mic'}{' '}
                    · {selected.transcript.length} falas · {selected.suggestions.length} sugestões
                  </p>
                </div>

                {selected.hasAudio && (
                  <audio controls src={`/api/meetings/${selected.id}/audio`} className="h-8 max-w-xs" />
                )}
              </div>

              {selected.id === recordingId && selected.confidentiality !== 'local_only' && (
                <div className="flex gap-2">
                  <input
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendManualContext()}
                    placeholder="Enviar contexto discreto ao copiloto..."
                    className="flex-1 bg-[#111318] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/25"
                  />
                  <button
                    onClick={handleSendManualContext}
                    disabled={analyzingChunk || !manualNote.trim()}
                    className="px-3.5 py-2 rounded-xl bg-white text-zinc-950 text-xs font-medium disabled:opacity-40 cursor-pointer"
                  >
                    Enviar
                  </button>
                </div>
              )}

              {selected.executiveSummary && (
                <div className="bg-[#111318] border border-white/[0.08] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5" /> Ata Executiva
                    </h3>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(selected.executiveSummary);
                        setCopiedAta(true);
                        setTimeout(() => setCopiedAta(false), 2000);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#161922] hover:bg-white/[0.08] text-xs text-zinc-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> {copiedAta ? 'Copiada' : 'Copiar'}
                    </button>
                  </div>
                  <div className="text-xs text-zinc-200">
                    <MarkdownText content={selected.executiveSummary} />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#111318] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                  <h3 className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    Sugestões do Copiloto
                  </h3>
                  {selected.suggestions.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4">Aguardando falas...</p>
                  ) : (
                    <div className="space-y-2.5 max-h-64 overflow-y-auto">
                      {[...selected.suggestions].reverse().map((s) => {
                        const badge = suggestionBadge(s.category);
                        const Icon = badge.icon;
                        return (
                          <div key={s.id} className="p-3 rounded-xl bg-[#161922] space-y-1">
                            <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${badge.cls}`}>
                              <Icon className="w-3 h-3" /> {badge.label}
                            </span>
                            <p className="text-xs text-zinc-200 leading-relaxed">{s.text}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="bg-[#111318] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                  <h3 className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    Ações Detectadas
                  </h3>
                  {selected.detectedActions.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4">Nenhuma ação detectada ainda.</p>
                  ) : (
                    <div className="space-y-2.5 max-h-64 overflow-y-auto">
                      {selected.detectedActions.map((a) => (
                        <div key={a.id} className="p-3 rounded-xl bg-[#161922] space-y-2">
                          <div>
                            <span className="text-[10px] uppercase font-medium text-zinc-500">
                              {a.type === 'event' ? 'Agenda' : a.type === 'note' ? 'Nota' : 'Tarefa'}
                            </span>
                            <div className="text-xs font-medium text-zinc-100">{a.title}</div>
                            {a.details && <p className="text-[11px] text-zinc-400 mt-0.5">{a.details}</p>}
                          </div>
                          <button
                            disabled={a.applied}
                            onClick={() => handleApplyAction(selected.id, a.id)}
                            className={`w-full py-1.5 rounded-lg text-[11px] font-medium transition ${
                              a.applied
                                ? 'bg-emerald-500/10 text-emerald-300'
                                : 'bg-white/[0.08] hover:bg-white/[0.14] text-white cursor-pointer'
                            }`}
                          >
                            {a.applied ? '✓ Aplicado' : '+ Adicionar'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-[#111318] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                <h3 className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  Transcrição
                </h3>
                {selected.transcript.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-3">
                    {selected.confidentiality === 'local_only'
                      ? 'Modo 100% Local — áudio gravado criptografado sem envio à nuvem.'
                      : 'Aguardando falas...'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {selected.transcript.map((seg) => (
                      <div key={seg.id} className="text-xs leading-relaxed">
                        <span className="text-zinc-600 mr-2 font-mono text-[11px]">
                          {new Date(seg.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-zinc-400 font-medium mr-1.5">{seg.speaker}:</span>
                        <span className="text-zinc-200">{seg.text}</span>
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
