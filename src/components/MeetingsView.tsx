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
  Upload,
  Filter,
  Search,
  Edit3,
  Save,
  Plus,
  ShieldAlert,
  CheckCheck,
  ListChecks,
  X,
  Presentation,
  ShieldCheck,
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
import type {
  ConfidentialityLevel,
  MeetingAudioSource,
  MeetingLens,
  MeetingPostData,
  MeetingRecord,
  MeetingResolution,
  ProfileId,
  TranscriptSegment,
} from '../types';

function createAudioRecorder(stream: MediaStream, mimeType: string): MediaRecorder {
  const opts: MediaRecorderOptions = mimeType
    ? { mimeType, audioBitsPerSecond: 32_000 }
    : { audioBitsPerSecond: 32_000 };
  try {
    return new MediaRecorder(stream, opts);
  } catch {
    return new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  }
}

const MEETING_LENS_OPTIONS: Array<{ id: MeetingLens; label: string }> = [
  { id: 'brainstorm_products', label: 'Brainstorming Produtos Digitais' },
  { id: 'executive', label: 'Executiva' },
  { id: 'commercial', label: 'Comercial' },
  { id: 'general', label: 'Geral' },
];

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
  const [meetingLens, setMeetingLens] = useState<MeetingLens>('brainstorm_products');
  const [demoBusy, setDemoBusy] = useState(false);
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

  // Post-meeting workbench state
  const [postTab, setPostTab] = useState<'ata' | 'resolutions' | 'ideas' | 'actions' | 'transcript'>('ata');
  const [importingAudio, setImportingAudio] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);
  const [showReprocessFocus, setShowReprocessFocus] = useState(false);
  const [reprocessFocus, setReprocessFocus] = useState('');
  const [editingAta, setEditingAta] = useState(false);
  const [ataDraft, setAtaDraft] = useState('');
  const [resolutionFilter, setResolutionFilter] = useState<'all' | 'approved' | 'pending' | 'revisit'>('all');
  const [ideaImpactFilter, setIdeaImpactFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [actionTypeFilter, setActionTypeFilter] = useState<'all' | 'task' | 'event' | 'note'>('all');
  const [actionStatusFilter, setActionStatusFilter] = useState<'all' | 'pending' | 'applied'>('all');
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [speakerFilter, setSpeakerFilter] = useState<string>('all');
  const [speakerRenames, setSpeakerRenames] = useState<Record<string, string>>({});
  const [addingResolution, setAddingResolution] = useState(false);
  const [newResolutionTitle, setNewResolutionTitle] = useState('');
  const [newResolutionOwner, setNewResolutionOwner] = useState('');
  const [treatmentBusy, setTreatmentBusy] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);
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
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na análise ao vivo.');
    } finally {
      setAnalyzingChunk(false);
    }
  }

  function startChunkCycle(meetingId: string, stream: MediaStream, mimeType: string) {
    const startSingleSlice = () => {
      if (!activeStreamRef.current) return;
      const sliceRecorder = createAudioRecorder(stream, mimeType);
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
          meetingLens,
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
      const fullRecorder = createAudioRecorder(stream, mimeType);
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
        const recMime = fullRecorderRef.current?.mimeType || 'audio/webm';
        const fullBlob = new Blob(fullChunksRef.current, { type: recMime });
        const b64 = arrayBufferToBase64(await fullBlob.arrayBuffer());
        await apiFetch(`/meetings/${id}/audio`, {
          method: 'POST',
          body: JSON.stringify({ audioBase64: b64, mimeType: recMime }),
        });
      }

      const fin = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${id}/finalize`, {
        method: 'POST',
      });
      setSelected(fin.meeting);
      setPostTab('ata');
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

  function updateSelectedAndList(updated: MeetingRecord) {
    setSelected(updated);
    setMeetings((prev) => {
      const exists = prev.some((m) => m.id === updated.id);
      return exists ? prev.map((m) => (m.id === updated.id ? updated : m)) : [updated, ...prev];
    });
  }

  async function handleImportAudio(file: File | undefined) {
    if (!file) return;
    if (file.size > 19 * 1024 * 1024) {
      setError('O arquivo excede 19 MB (limite para processamento integral direto de áudio).');
      return;
    }
    setError(null);
    setImportingAudio(true);
    try {
      const b64 = arrayBufferToBase64(await file.arrayBuffer());
      const derivedTitle = title.trim() || file.name.replace(/\.[^.]+$/, '') || 'Reunião Importada';
      const res = await apiFetch<{ meeting: MeetingRecord }>('/meetings/import-audio', {
        method: 'POST',
        body: JSON.stringify({
          profileId,
          title: derivedTitle,
          audioBase64: b64,
          mimeType: file.type || 'audio/mp3',
          audioSource,
          confidentiality,
          meetingLens,
        }),
      });
      updateSelectedAndList(res.meeting);
      setTitle('');
      setPostTab('ata');
      setSpeakerFilter('all');
      setEditingAta(false);
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar e transcrever áudio.');
    } finally {
      setImportingAudio(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  }

  async function handleReprocessMeeting() {
    if (!selected || reprocessing) return;
    setError(null);
    setReprocessing(true);
    try {
      const res = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${selected.id}/reprocess`, {
        method: 'POST',
        body: JSON.stringify({
          useFullAudio: selected.hasAudio,
          customFocus: reprocessFocus.trim() || undefined,
        }),
      });
      updateSelectedAndList(res.meeting);
      setShowReprocessFocus(false);
      setReprocessFocus('');
      setEditingAta(false);
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao reprocessar reunião.');
    } finally {
      setReprocessing(false);
    }
  }

  async function saveTreatment(patch: {
    title?: string;
    executiveSummary?: string;
    transcript?: TranscriptSegment[];
    postData?: MeetingPostData;
    speakerRenames?: Record<string, string>;
  }) {
    if (!selected) return;
    setTreatmentBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${selected.id}/treat`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      updateSelectedAndList(res.meeting);
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar tratamento da reunião.');
    } finally {
      setTreatmentBusy(false);
    }
  }

  async function handleSaveAta() {
    await saveTreatment({ executiveSummary: ataDraft });
    setEditingAta(false);
  }

  async function handleRenameSpeakers() {
    const clean: Record<string, string> = {};
    for (const [oldName, newName] of Object.entries(speakerRenames)) {
      const trimmed = newName.trim();
      if (trimmed && trimmed !== oldName) {
        clean[oldName] = trimmed;
      }
    }
    if (Object.keys(clean).length === 0) return;
    await saveTreatment({ speakerRenames: clean });
    setSpeakerRenames({});
    setSpeakerFilter('all');
  }

  async function handleDeleteSegment(segId: string) {
    if (!selected) return;
    const nextTranscript = selected.transcript.filter((s) => s.id !== segId);
    await saveTreatment({ transcript: nextTranscript });
  }

  async function handleUpdateResolutionStatus(resId: string, status: MeetingResolution['status']) {
    if (!selected) return;
    const nextRes = selected.postData.resolutions.map((r) => (r.id === resId ? { ...r, status } : r));
    await saveTreatment({ postData: { ...selected.postData, resolutions: nextRes } });
  }

  async function handleAddResolution() {
    if (!selected || !newResolutionTitle.trim()) return;
    const newItem: MeetingResolution = {
      id: `res_${Date.now().toString(36)}`,
      title: newResolutionTitle.trim(),
      rationale: 'Registrada manualmente no tratamento pós-reunião.',
      owner: newResolutionOwner.trim() || 'A definir',
      deadline: null,
      status: 'approved',
    };
    await saveTreatment({
      postData: {
        ...selected.postData,
        resolutions: [...selected.postData.resolutions, newItem],
      },
    });
    setNewResolutionTitle('');
    setNewResolutionOwner('');
    setAddingResolution(false);
  }

  async function handlePromoteIdea(ideaId: string, target: 'task' | 'note') {
    if (!selected) return;
    setError(null);
    try {
      const res = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${selected.id}/promote-idea`, {
        method: 'POST',
        body: JSON.stringify({ ideaId, target }),
      });
      updateSelectedAndList(res.meeting);
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao converter ideia.');
    }
  }

  async function handleApplyAllActions() {
    if (!selected) return;
    setError(null);
    try {
      const res = await apiFetch<{ meeting: MeetingRecord }>(`/meetings/${selected.id}/apply-all-actions`, {
        method: 'POST',
      });
      updateSelectedAndList(res.meeting);
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao aplicar ações no cofre.');
    }
  }

  async function handleLoadDemo() {
    if (demoBusy) return;
    setError(null);
    setDemoBusy(true);
    try {
      const res = await apiFetch<{ meetingId: string }>('/demo/load-digital-products', {
        method: 'POST',
        body: JSON.stringify({ profileId }),
      });
      await loadMeetings(res.meetingId);
      setPostTab('ata');
      setEditingAta(false);
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados de demonstração.');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleClearDemo() {
    if (demoBusy) return;
    setError(null);
    setDemoBusy(true);
    try {
      await apiFetch(`/demo/clear?profile=${profileId}`, { method: 'DELETE' });
      if (selected?.title.startsWith('[DEMO]')) setSelected(null);
      await loadMeetings();
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao limpar dados de demonstração.');
    } finally {
      setDemoBusy(false);
    }
  }

  function exportMeetingPdf(m: MeetingRecord) {
    const win = window.open('', '_blank', 'width=940,height=760');
    if (!win) return;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const participantsHtml = m.postData.participants.length
      ? `<p class="meta"><strong>Participantes:</strong> ${m.postData.participants.map(esc).join(', ')}</p>`
      : '';
    const resolutionsHtml = m.postData.resolutions.length
      ? `<h2>Resoluções & Decisões (${m.postData.resolutions.length})</h2><ul>${m.postData.resolutions
          .map(
            (r) =>
              `<li><strong>[${esc(r.status.toUpperCase())}]</strong> ${esc(r.title)} <em>(Resp.: ${esc(r.owner)}${r.deadline ? ` • Prazo: ${esc(r.deadline)}` : ''})</em><br/><span style="color:#475569">${esc(r.rationale)}</span></li>`
          )
          .join('')}</ul>`
      : m.decisions.length
        ? `<h2>Decisões Aprovadas</h2><ul>${m.decisions.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`
        : '';
    const topicsHtml = m.postData.topics.length
      ? `<h2>Pautas Discutidas</h2><ul>${m.postData.topics
          .map((t) => `<li><strong>${esc(t.title)}</strong>: ${esc(t.summary)}</li>`)
          .join('')}</ul>`
      : '';
    const ideasHtml = m.postData.ideas.length
      ? `<h2>Ideias & Oportunidades</h2><ul>${m.postData.ideas
          .map((i) => `<li><strong>[${esc(i.impact.toUpperCase())}]</strong> ${esc(i.title)} (${esc(i.author)}): ${esc(i.description)}</li>`)
          .join('')}</ul>`
      : '';
    const risksHtml = m.postData.risks.length
      ? `<h2>Riscos & Mitigação</h2><ul>${m.postData.risks
          .map((r) => `<li><strong>[${esc(r.severity.toUpperCase())}]</strong> ${esc(r.description)} — <em>Mitigação: ${esc(r.mitigation)}</em></li>`)
          .join('')}</ul>`
      : '';
    const actionsHtml = m.detectedActions.length
      ? `<h2>Ações & Responsabilidades</h2><ul>${m.detectedActions
          .map(
            (a) =>
              `<li><strong>[${esc(a.type)}]</strong> ${esc(a.title)}${a.owner ? ` (${esc(a.owner)})` : ''} — ${esc(a.details)}</li>`
          )
          .join('')}</ul>`
      : '';
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(m.title)}</title>
      <style>body{font-family:Inter,system-ui,sans-serif;padding:36px;color:#0f172a;line-height:1.55}
      h1{margin:0 0 4px;font-size:22px} .meta{color:#64748b;font-size:12px;margin-bottom:10px}
      h2{font-size:15px;margin-top:20px;border-bottom:1px solid #e2e8f0;padding-bottom:4px}
      pre{white-space:pre-wrap;font-family:inherit;font-size:13px;background:#f8fafc;padding:14px;border-radius:8px;border:1px solid #e2e8f0}
      ul{font-size:13px;padding-left:20px} li{margin-bottom:6px} @media print{body{padding:16px}}</style></head><body>
      <h1>${esc(m.title)}</h1>
      <div class="meta">Ata gerada pela AURA · ${new Date(m.startedAt).toLocaleString('pt-BR')}</div>
      ${participantsHtml}
      ${resolutionsHtml}
      ${topicsHtml}
      ${ideasHtml}
      ${risksHtml}
      ${actionsHtml}
      <h2>Ata Executiva Completa</h2>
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
          <div className="flex flex-wrap items-center gap-2">
            {recordingId ? (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                GRAVANDO • {formatDuration(elapsedSec)}
              </div>
            ) : (
              <>
                <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px]">
                  <ShieldCheck className="w-3.5 h-3.5" /> Escudo Ativo · Áudio 32kbps (~60 min)
                </span>
                {meetings.some((m) => m.title.startsWith('[DEMO]')) ? (
                  <button
                    type="button"
                    onClick={handleClearDemo}
                    disabled={demoBusy}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/30 text-[11px] text-slate-300 hover:text-rose-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {demoBusy ? 'Limpando...' : 'Limpar Demo'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleLoadDemo}
                    disabled={demoBusy}
                    className="px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-[11px] font-medium text-cyan-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Carregar reunião, painel e brainstorming de demonstração ([DEMO]) para apresentação"
                  >
                    <Presentation className="w-3.5 h-3.5" /> {demoBusy ? 'Carregando...' : 'Carregar Demo'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {!recordingId ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Título da reunião (ex: Alinhamento Q4 com Diretoria)"
                className="md:col-span-5 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
              />

              <div className="md:col-span-3 grid grid-cols-3 bg-[#090B10] border border-white/10 rounded-xl p-1 text-[11px] gap-1">
                <button
                  type="button"
                  onClick={() => setAudioSource('mic')}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 cursor-pointer ${
                    audioSource === 'mic' ? 'bg-indigo-500/20 text-indigo-300 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5 shrink-0" /> Mic
                </button>
                <button
                  type="button"
                  onClick={() => setAudioSource('room_mic')}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 cursor-pointer ${
                    audioSource === 'room_mic' ? 'bg-emerald-500/20 text-emerald-300 font-medium' : 'text-slate-400'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" /> Sala
                </button>
                <button
                  type="button"
                  onClick={() => setAudioSource('meeting_pc')}
                  className={`flex items-center justify-center gap-1 rounded-lg py-1.5 px-1.5 cursor-pointer ${
                    audioSource === 'meeting_pc' ? 'bg-cyan-500/20 text-cyan-300 font-medium' : 'text-slate-400'
                  }`}
                >
                  <MonitorSpeaker className="w-3.5 h-3.5 shrink-0" /> PC
                </button>
              </div>

              <button
                onClick={handleStartMeeting}
                disabled={importingAudio}
                className="md:col-span-2 py-2.5 px-3 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer disabled:opacity-50"
              >
                <Mic className="w-4 h-4" />
                Iniciar
              </button>

              <input
                ref={importInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac"
                className="hidden"
                onChange={(e) => handleImportAudio(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                disabled={importingAudio}
                className="md:col-span-2 py-2.5 px-3 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 text-indigo-200 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Enviar gravação pronta (MP3, WAV, M4A, WebM) até 19 MB para transcrição integral e ata"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                {importingAudio ? 'Transcrevendo...' : 'Importar Áudio'}
              </button>
            </div>

            {/* Specialized Meeting Lens Selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-500 mr-1">Lente da IA:</span>
              {MEETING_LENS_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMeetingLens(opt.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] border transition cursor-pointer ${
                    meetingLens === opt.id
                      ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200 font-medium'
                      : 'bg-[#090B10] border-white/8 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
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
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-rose-400 hover:text-rose-200 p-0.5 cursor-pointer shrink-0"
              title="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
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
                  onClick={() => {
                    setSelected(m);
                    setEditingAta(false);
                    setSpeakerFilter('all');
                  }}
                  className={`p-3 rounded-xl border cursor-pointer transition ${
                    selected?.id === m.id
                      ? 'bg-indigo-500/15 border-indigo-400/40'
                      : 'bg-[#090B10] border-white/8 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">{m.title}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>
                          {new Date(m.startedAt).toLocaleString('pt-BR', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span>•</span>
                        <span>{m.status === 'recording' ? 'Ao vivo' : 'Concluída'}</span>
                        {m.postData.resolutions.length > 0 && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300">
                            {m.postData.resolutions.length} res.
                          </span>
                        )}
                        {m.postData.ideas.length > 0 && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300">
                            {m.postData.ideas.length} ideias
                          </span>
                        )}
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

        {/* Selected Meeting Detail / Live Cockpit & Central Pós-Reunião */}
        <div className="lg:col-span-8 space-y-4">
          {!selected ? (
            <div className="bg-[#111622] border border-white/8 rounded-2xl p-10 text-center text-xs text-slate-500">
              Inicie uma nova reunião, importe uma gravação de áudio acima ou selecione uma reunião do histórico para abrir a Central Pós-Reunião.
            </div>
          ) : (() => {
            const uniqueSpeakers = Array.from(
              new Set(selected.transcript.map((s) => s.speaker.trim()).filter(Boolean))
            );
            const filteredResolutions = selected.postData.resolutions.filter(
              (r) => resolutionFilter === 'all' || r.status === resolutionFilter
            );
            const filteredIdeas = selected.postData.ideas.filter(
              (i) => ideaImpactFilter === 'all' || i.impact === ideaImpactFilter
            );
            const filteredActions = selected.detectedActions.filter((a) => {
              if (actionTypeFilter !== 'all' && a.type !== actionTypeFilter) return false;
              if (actionStatusFilter === 'pending' && a.applied) return false;
              if (actionStatusFilter === 'applied' && !a.applied) return false;
              return true;
            });
            const pendingActionsCount = selected.detectedActions.filter((a) => !a.applied).length;
            const filteredTranscript = selected.transcript.filter((seg) => {
              if (speakerFilter !== 'all' && seg.speaker !== speakerFilter) return false;
              if (transcriptSearch.trim()) {
                const q = transcriptSearch.trim().toLowerCase();
                return (
                  seg.text.toLowerCase().includes(q) ||
                  seg.speaker.toLowerCase().includes(q)
                );
              }
              return true;
            });

            const modeBadge =
              selected.postData.processingMode === 'full_audio_high_precision'
                ? { label: 'Alta Precisão (Áudio Integral)', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' }
                : selected.postData.processingMode === 'imported_audio'
                  ? { label: 'Áudio Importado', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30' }
                  : selected.postData.processingMode === 'manual_treated'
                    ? { label: 'Tratado Manualmente', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
                    : null;

            return (
              <>
                {/* Header + Audio Replay + High Precision Reprocess */}
                <div className="bg-[#111622] border border-white/8 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-white">{selected.title}</h2>
                        {selected.confidentiality === 'local_only' && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            <Lock className="w-3 h-3" /> Local-Only
                          </span>
                        )}
                        {modeBadge && (
                          <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded border ${modeBadge.cls}`}>
                            <Sparkles className="w-3 h-3" /> {modeBadge.label}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        Fonte:{' '}
                        {selected.audioSource === 'room_mic'
                          ? 'Microfone da Sala'
                          : selected.audioSource === 'meeting_pc'
                            ? 'Sistema PC + Mic'
                            : 'Microfone / Arquivo'}{' '}
                        • {selected.transcript.length} falas • {selected.postData.resolutions.length} resoluções •{' '}
                        {selected.postData.ideas.length} ideias • {selected.detectedActions.length} ações
                      </p>
                      {selected.postData.participants.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[10px] text-slate-500 uppercase tracking-wider">Participantes:</span>
                          {selected.postData.participants.map((p, idx) => (
                            <span
                              key={idx}
                              className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300"
                            >
                              {p}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0">
                      {selected.hasAudio && (
                        <audio controls src={`/api/meetings/${selected.id}/audio`} className="h-9 max-w-xs" />
                      )}
                      {selected.id !== recordingId && selected.confidentiality !== 'local_only' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowReprocessFocus((v) => !v)}
                            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-300 flex items-center gap-1 cursor-pointer"
                            title="Definir foco para reprocessamento"
                          >
                            <Filter className="w-3 h-3" /> Foco
                          </button>
                          <button
                            type="button"
                            onClick={handleReprocessMeeting}
                            disabled={reprocessing}
                            className="px-3 py-1 rounded-lg bg-gradient-to-r from-indigo-500/30 to-cyan-500/30 hover:from-indigo-500/40 hover:to-cyan-500/40 border border-cyan-500/40 text-xs font-medium text-cyan-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${reprocessing ? 'animate-spin' : ''}`} />
                            {reprocessing
                              ? 'Reprocessando áudio...'
                              : selected.hasAudio
                                ? 'Reprocessar Alta Precisão'
                                : 'Regerar Ata & Dados'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {showReprocessFocus && selected.id !== recordingId && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-white/8">
                      <input
                        value={reprocessFocus}
                        onChange={(e) => setReprocessFocus(e.target.value)}
                        placeholder="Foco opcional do tratamento (ex: 'Destacar prazos comerciais e valores de orçamento')..."
                        className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500/50"
                      />
                      <button
                        type="button"
                        onClick={handleReprocessMeeting}
                        disabled={reprocessing}
                        className="px-3.5 py-1.5 rounded-xl bg-cyan-500 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                      >
                        Aplicar & Reprocessar
                      </button>
                    </div>
                  )}
                </div>

                {/* Live Recording View vs Post-Meeting Workbench */}
                {selected.id === recordingId ? (
                  <>
                    {selected.confidentiality !== 'local_only' && (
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
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Ações Detectadas ao Vivo
                        </h3>
                        {selected.detectedActions.length === 0 ? (
                          <p className="text-xs text-slate-500 py-4">Nenhuma tarefa ou evento detectado ainda.</p>
                        ) : (
                          <div className="space-y-2 max-h-64 overflow-y-auto">
                            {selected.detectedActions.map((a) => (
                              <div key={a.id} className="p-3 rounded-xl bg-[#090B10] border border-white/8 space-y-2">
                                <div>
                                  <span className="text-[10px] uppercase font-semibold text-indigo-300">
                                    {a.type === 'event' ? 'Agenda' : a.type === 'note' ? 'Nota' : 'Tarefa'}
                                  </span>
                                  <div className="text-xs font-medium text-white">{a.title}</div>
                                  {a.details && <p className="text-[11px] text-slate-400 mt-0.5">{a.details}</p>}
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
                                  {a.applied ? '✓ Aplicado ao Cofre' : '+ Aplicar ao Cofre'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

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
                ) : (
                  <>
                    {/* Central Pós-Reunião Tabs */}
                    <div className="flex flex-wrap gap-1.5 bg-[#111622] border border-white/8 rounded-2xl p-1.5">
                      {(
                        [
                          { id: 'ata', label: 'Ata Executiva', icon: FileText },
                          {
                            id: 'resolutions',
                            label: `Resoluções (${selected.postData.resolutions.length || selected.decisions.length})`,
                            icon: CheckCircle2,
                          },
                          { id: 'ideas', label: `Ideias (${selected.postData.ideas.length})`, icon: Lightbulb },
                          { id: 'actions', label: `Ações (${selected.detectedActions.length})`, icon: ListChecks },
                          { id: 'transcript', label: `Transcrição & Tratamento (${selected.transcript.length})`, icon: Filter },
                        ] as const
                      ).map((tab) => {
                        const Icon = tab.icon;
                        const active = postTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setPostTab(tab.id)}
                            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                              active
                                ? 'bg-indigo-500/20 text-white border border-indigo-400/40'
                                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5 text-cyan-400" />
                            <span>{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Tab 1: Ata Executiva + Tópicos + Riscos */}
                    {postTab === 'ata' && (
                      <div className="space-y-4">
                        <div className="bg-[#111622] border border-indigo-400/25 rounded-2xl p-5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                              <FileText className="w-4 h-4 text-cyan-400" /> Ata Executiva
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {editingAta ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={handleSaveAta}
                                    disabled={treatmentBusy}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <Save className="w-3.5 h-3.5" /> Salvar Ata
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingAta(false)}
                                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" /> Cancelar
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAtaDraft(selected.executiveSummary);
                                    setEditingAta(true);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" /> Editar Ata
                                </button>
                              )}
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

                          {editingAta ? (
                            <textarea
                              value={ataDraft}
                              onChange={(e) => setAtaDraft(e.target.value)}
                              rows={14}
                              className="w-full bg-[#090B10] border border-cyan-500/40 rounded-xl p-4 text-xs text-slate-100 font-mono leading-relaxed focus:outline-none"
                            />
                          ) : selected.executiveSummary ? (
                            <div className="text-xs text-slate-200 bg-[#090B10] p-4 rounded-xl border border-white/8">
                              <MarkdownText content={selected.executiveSummary} />
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500 py-4">
                              Nenhuma ata gerada ainda. Clique em "Reprocessar Alta Precisão" acima para gerar a ata completa.
                            </p>
                          )}
                        </div>

                        {selected.postData.topics.length > 0 && (
                          <div className="bg-[#111622] border border-white/8 rounded-2xl p-5 space-y-3">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                              Pautas & Blocos Temáticos ({selected.postData.topics.length})
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              {selected.postData.topics.map((t) => (
                                <div key={t.id} className="p-3.5 rounded-xl bg-[#090B10] border border-white/8 space-y-1.5">
                                  <div className="text-xs font-semibold text-white">{t.title}</div>
                                  <p className="text-[11px] text-slate-400 leading-relaxed">{t.summary}</p>
                                  {t.keyPoints.length > 0 && (
                                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-300 pt-1">
                                      {t.keyPoints.map((kp, i) => (
                                        <li key={i}>{kp}</li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {selected.postData.risks.length > 0 && (
                          <div className="bg-[#111622] border border-rose-500/20 rounded-2xl p-5 space-y-3">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                              <ShieldAlert className="w-3.5 h-3.5" /> Riscos & Bloqueios ({selected.postData.risks.length})
                            </h3>
                            <div className="space-y-2">
                              {selected.postData.risks.map((r) => (
                                <div key={r.id} className="p-3 rounded-xl bg-[#090B10] border border-rose-500/20 space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-white">{r.description}</span>
                                    <span
                                      className={`text-[10px] uppercase px-2 py-0.5 rounded-full font-semibold ${
                                        r.severity === 'high'
                                          ? 'bg-rose-500/20 text-rose-300'
                                          : r.severity === 'medium'
                                            ? 'bg-amber-500/20 text-amber-300'
                                            : 'bg-slate-500/20 text-slate-300'
                                      }`}
                                    >
                                      {r.severity}
                                    </span>
                                  </div>
                                  {r.mitigation && (
                                    <p className="text-[11px] text-slate-400">
                                      <strong className="text-slate-300">Mitigação:</strong> {r.mitigation}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Tab 2: Resoluções */}
                    {postTab === 'resolutions' && (
                      <div className="bg-[#111622] border border-emerald-500/25 rounded-2xl p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Resoluções & Decisões
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { id: 'all', label: 'Todas' },
                                { id: 'approved', label: 'Aprovadas' },
                                { id: 'pending', label: 'Pendentes' },
                                { id: 'revisit', label: 'Revisitar' },
                              ] as const
                            ).map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => setResolutionFilter(f.id)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] cursor-pointer ${
                                  resolutionFilter === f.id
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-white/5 text-slate-400 hover:text-white'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setAddingResolution((v) => !v)}
                              className="px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-[11px] text-indigo-200 flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Nova Resolução
                            </button>
                          </div>
                        </div>

                        {addingResolution && (
                          <div className="p-3 rounded-xl bg-[#090B10] border border-indigo-400/30 flex flex-col sm:flex-row gap-2">
                            <input
                              value={newResolutionTitle}
                              onChange={(e) => setNewResolutionTitle(e.target.value)}
                              placeholder="Título da resolução aprovada..."
                              className="flex-1 bg-[#111622] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white"
                            />
                            <input
                              value={newResolutionOwner}
                              onChange={(e) => setNewResolutionOwner(e.target.value)}
                              placeholder="Responsável"
                              className="sm:w-40 bg-[#111622] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white"
                            />
                            <button
                              type="button"
                              onClick={handleAddResolution}
                              disabled={treatmentBusy || !newResolutionTitle.trim()}
                              className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                            >
                              Adicionar
                            </button>
                          </div>
                        )}

                        {filteredResolutions.length > 0 ? (
                          <div className="space-y-2.5">
                            {filteredResolutions.map((res) => (
                              <div key={res.id} className="p-3.5 rounded-xl bg-[#090B10] border border-white/8 space-y-2">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="text-xs font-semibold text-white">{res.title}</div>
                                    <div className="text-[11px] text-slate-400 mt-0.5">
                                      Responsável: <span className="text-cyan-300">{res.owner}</span>
                                      {res.deadline && <> · Prazo: <span className="text-amber-300">{res.deadline}</span></>}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {(['approved', 'pending', 'revisit'] as const).map((st) => (
                                      <button
                                        key={st}
                                        type="button"
                                        disabled={treatmentBusy}
                                        onClick={() => handleUpdateResolutionStatus(res.id, st)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                                          res.status === st
                                            ? st === 'approved'
                                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                              : st === 'pending'
                                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                            : 'bg-white/5 text-slate-500 hover:text-slate-300'
                                        }`}
                                      >
                                        {st === 'approved' ? 'Aprovada' : st === 'pending' ? 'Pendente' : 'Revisitar'}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                {res.rationale && <p className="text-[11px] text-slate-300 leading-relaxed">{res.rationale}</p>}
                              </div>
                            ))}
                          </div>
                        ) : selected.decisions.length > 0 && resolutionFilter === 'all' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {selected.decisions.map((dec, idx) => (
                              <div key={idx} className="p-3 rounded-xl bg-[#090B10] border border-emerald-500/20 text-xs text-slate-200 flex items-start gap-2">
                                <span className="text-emerald-400 font-mono text-[11px] mt-0.5">#{idx + 1}</span>
                                <span className="leading-relaxed">{dec}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 py-6 text-center">
                            Nenhuma resolução encontrada com esse filtro.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Tab 3: Ideias */}
                    {postTab === 'ideas' && (
                      <div className="bg-[#111622] border border-amber-500/20 rounded-2xl p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                            <Lightbulb className="w-4 h-4 text-amber-400" /> Ideias & Oportunidades ({filteredIdeas.length})
                          </h3>
                          <div className="flex items-center gap-1.5">
                            {(['all', 'high', 'medium', 'low'] as const).map((lvl) => (
                              <button
                                key={lvl}
                                type="button"
                                onClick={() => setIdeaImpactFilter(lvl)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] cursor-pointer ${
                                  ideaImpactFilter === lvl
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                    : 'bg-white/5 text-slate-400 hover:text-white'
                                }`}
                              >
                                {lvl === 'all' ? 'Todas' : lvl === 'high' ? 'Alto Impacto' : lvl === 'medium' ? 'Médio' : 'Baixo'}
                              </button>
                            ))}
                          </div>
                        </div>

                        {filteredIdeas.length === 0 ? (
                          <p className="text-xs text-slate-500 py-6 text-center">
                            Nenhuma ideia registrada com este filtro.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {filteredIdeas.map((idea) => (
                              <div key={idea.id} className="p-4 rounded-xl bg-[#090B10] border border-white/8 flex flex-col justify-between gap-3">
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className={`text-[10px] uppercase px-2 py-0.5 rounded-full font-semibold ${
                                        idea.impact === 'high'
                                          ? 'bg-amber-500/20 text-amber-300'
                                          : idea.impact === 'medium'
                                            ? 'bg-cyan-500/20 text-cyan-300'
                                            : 'bg-slate-500/20 text-slate-300'
                                      }`}
                                    >
                                      Impacto {idea.impact}
                                    </span>
                                    <span className="text-[11px] text-slate-400">{idea.author}</span>
                                  </div>
                                  <div className="text-xs font-semibold text-white">{idea.title}</div>
                                  <p className="text-[11px] text-slate-300 leading-relaxed">{idea.description}</p>
                                </div>
                                {idea.promotedTo ? (
                                  <div className="text-[11px] text-emerald-300 font-medium bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-2.5 py-1.5 text-center">
                                    ✓ Convertida em {idea.promotedTo === 'note' ? 'Nota' : 'Tarefa'}
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handlePromoteIdea(idea.id, 'task')}
                                      className="py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-[11px] text-indigo-200 font-medium cursor-pointer"
                                    >
                                      + Virar Tarefa
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handlePromoteIdea(idea.id, 'note')}
                                      className="py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-200 font-medium cursor-pointer"
                                    >
                                      + Salvar Nota
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Tab 4: Ações */}
                    {postTab === 'actions' && (
                      <div className="bg-[#111622] border border-white/8 rounded-2xl p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                            <ListChecks className="w-4 h-4 text-emerald-400" /> Plano de Ação ({filteredActions.length})
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(['all', 'task', 'event', 'note'] as const).map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => setActionTypeFilter(t)}
                                className={`px-2 py-1 rounded-lg text-[11px] cursor-pointer ${
                                  actionTypeFilter === t
                                    ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40'
                                    : 'bg-white/5 text-slate-400 hover:text-white'
                                }`}
                              >
                                {t === 'all' ? 'Todos' : t === 'task' ? 'Tarefas' : t === 'event' ? 'Agenda' : 'Notas'}
                              </button>
                            ))}
                            {(['all', 'pending', 'applied'] as const).map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setActionStatusFilter(st)}
                                className={`px-2 py-1 rounded-lg text-[11px] cursor-pointer ${
                                  actionStatusFilter === st
                                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                                    : 'bg-white/5 text-slate-400 hover:text-white'
                                }`}
                              >
                                {st === 'all' ? 'Qualquer status' : st === 'pending' ? 'Pendentes' : 'Aplicadas'}
                              </button>
                            ))}
                            {pendingActionsCount > 0 && (
                              <button
                                type="button"
                                onClick={handleApplyAllActions}
                                className="px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCheck className="w-3.5 h-3.5" /> Aplicar Todas ({pendingActionsCount})
                              </button>
                            )}
                          </div>
                        </div>

                        {filteredActions.length === 0 ? (
                          <p className="text-xs text-slate-500 py-6 text-center">
                            Nenhuma ação corresponde aos filtros selecionados.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {filteredActions.map((a) => (
                              <div key={a.id} className="p-3.5 rounded-xl bg-[#090B10] border border-white/8 flex flex-col justify-between gap-2.5">
                                <div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] uppercase font-semibold text-indigo-300">
                                      {a.type === 'event' ? 'Agenda' : a.type === 'note' ? 'Nota' : 'Tarefa'}
                                      {a.priority ? ` · ${a.priority}` : ''}
                                    </span>
                                    {a.owner && <span className="text-[11px] text-cyan-300">{a.owner}</span>}
                                  </div>
                                  <div className="text-xs font-medium text-white mt-0.5">{a.title}</div>
                                  {a.details && <p className="text-[11px] text-slate-400 mt-1">{a.details}</p>}
                                  {a.dueAt && (
                                    <p className="text-[10px] text-amber-300 mt-1">
                                      Prazo: {Number.isNaN(Date.parse(a.dueAt)) ? a.dueAt : new Date(a.dueAt).toLocaleString('pt-BR')}
                                    </p>
                                  )}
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
                    )}

                    {/* Tab 5: Transcrição & Tratamento */}
                    {postTab === 'transcript' && (
                      <div className="bg-[#111622] border border-white/8 rounded-2xl p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-white">
                            Transcrição & Tratamento de Dados ({filteredTranscript.length}/{selected.transcript.length})
                          </h3>
                          <div className="relative sm:w-64">
                            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                            <input
                              value={transcriptSearch}
                              onChange={(e) => setTranscriptSearch(e.target.value)}
                              placeholder="Filtrar por palavra-chave..."
                              className="w-full bg-[#090B10] border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500/50"
                            />
                          </div>
                        </div>

                        {uniqueSpeakers.length > 0 && (
                          <div className="space-y-2.5 bg-[#090B10] border border-white/8 rounded-xl p-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] uppercase tracking-wider text-slate-500 mr-1">Filtrar falante:</span>
                              <button
                                type="button"
                                onClick={() => setSpeakerFilter('all')}
                                className={`px-2 py-0.5 rounded-full text-[11px] cursor-pointer ${
                                  speakerFilter === 'all'
                                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                                    : 'bg-white/5 text-slate-400'
                                }`}
                              >
                                Todos
                              </button>
                              {uniqueSpeakers.map((spk) => (
                                <button
                                  key={spk}
                                  type="button"
                                  onClick={() => setSpeakerFilter(spk)}
                                  className={`px-2 py-0.5 rounded-full text-[11px] cursor-pointer ${
                                    speakerFilter === spk
                                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                                      : 'bg-white/5 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  {spk}
                                </button>
                              ))}
                            </div>

                            <div className="pt-2 border-t border-white/8 flex flex-wrap items-center gap-2">
                              <span className="text-[10px] uppercase tracking-wider text-slate-500">Renomear falantes:</span>
                              {uniqueSpeakers.map((spk) => (
                                <input
                                  key={spk}
                                  value={speakerRenames[spk] ?? ''}
                                  onChange={(e) =>
                                    setSpeakerRenames((prev) => ({ ...prev, [spk]: e.target.value }))
                                  }
                                  placeholder={spk}
                                  className="w-36 bg-[#111622] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white placeholder:text-slate-500"
                                />
                              ))}
                              <button
                                type="button"
                                onClick={handleRenameSpeakers}
                                disabled={treatmentBusy || Object.values(speakerRenames).every((v) => !v.trim())}
                                className="px-2.5 py-1 rounded-lg bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/30 text-[11px] text-indigo-200 cursor-pointer disabled:opacity-40"
                              >
                                Aplicar Nomes
                              </button>
                            </div>
                          </div>
                        )}

                        {filteredTranscript.length === 0 ? (
                          <p className="text-xs text-slate-500 py-6 text-center">
                            {selected.confidentiality === 'local_only' && selected.transcript.length === 0
                              ? 'Modo 100% Local ativo — áudio preservado criptografado sem transcrição na nuvem.'
                              : 'Nenhum segmento de transcrição encontrado.'}
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                            {filteredTranscript.map((seg) => (
                              <div
                                key={seg.id}
                                className="group flex items-start justify-between gap-2 p-2.5 rounded-xl bg-[#090B10] border border-white/6 hover:border-white/15 text-xs leading-relaxed"
                              >
                                <div>
                                  <span className="text-slate-500 mr-2">
                                    {new Date(seg.timestamp).toLocaleTimeString('pt-BR', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                  <span className="text-cyan-400 font-semibold mr-1.5">{seg.speaker}:</span>
                                  <span className="text-slate-200">{seg.text}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSegment(seg.id)}
                                  disabled={treatmentBusy}
                                  title="Remover ruído / trecho irrelevante"
                                  className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 p-1 transition cursor-pointer shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
