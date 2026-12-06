import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, X, Sparkles, CheckCircle2, Send } from 'lucide-react';
import { buildWsUrl } from '../lib/api';
import {
  getSavedMicDeviceId,
  listAudioInputDevices,
  PcmCapture,
  PcmPlayer,
  setSavedMicDeviceId,
  type AudioDeviceOption,
} from '../lib/audio';
import type { ProfileId } from '../types';

interface VoiceSummonOrbProps {
  profileId: ProfileId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hideFloatingButton?: boolean;
  onDataMutated: () => void;
  onGoToSettings: () => void;
}

export function VoiceSummonOrb({
  profileId,
  open,
  onOpenChange,
  hideFloatingButton = false,
  onDataMutated,
  onGoToSettings,
}: VoiceSummonOrbProps) {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'ready' | 'error'>('idle');
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noApiKey, setNoApiKey] = useState(false);
  const [userTranscript, setUserTranscript] = useState('');
  const [aiTranscript, setAiTranscript] = useState('');
  const [actions, setActions] = useState<Array<{ tool: string; summary: string }>>([]);
  const [quickText, setQuickText] = useState('');
  const [devices, setDevices] = useState<AudioDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => getSavedMicDeviceId());

  const wsRef = useRef<WebSocket | null>(null);
  const captureRef = useRef<PcmCapture | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const mutedRef = useRef(false);
  const selectedDeviceRef = useRef(selectedDeviceId);

  useEffect(() => {
    selectedDeviceRef.current = selectedDeviceId;
  }, [selectedDeviceId]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Global keyboard shortcut Alt+A
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const stopSession = () => {
    try {
      wsRef.current?.send(JSON.stringify({ type: 'stop' }));
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    captureRef.current?.stop();
    captureRef.current = null;
    playerRef.current?.close();
    playerRef.current = null;
    setStatus('idle');
    setVolume(0);
  };

  const startSession = async () => {
    setErrorMsg(null);
    setNoApiKey(false);
    setUserTranscript('');
    setAiTranscript('');
    setActions([]);
    setStatus('connecting');

    const player = new PcmPlayer();
    playerRef.current = player;

    const ws = new WebSocket(buildWsUrl('/ws/live'));
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'start', profileId, mode: 'summon' }));
    };

    ws.onmessage = async (ev) => {
      const msg = JSON.parse(ev.data) as {
        type: string;
        state?: string;
        data?: string;
        text?: string;
        message?: string;
        code?: string;
        action?: { tool: string; summary: string };
      };

      if (msg.type === 'status' && msg.state === 'ready') {
        setStatus('ready');
        try {
          const cap = new PcmCapture();
          captureRef.current = cap;
          await cap.start({
            sourceMode: 'mic',
            deviceId: selectedDeviceRef.current || undefined,
            onPcmChunk: (b64, rms) => {
              setVolume(Math.min(1, rms * 8));
              if (!mutedRef.current && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'audio', data: b64 }));
              }
            },
          });
          listAudioInputDevices(false).then(setDevices).catch(() => {});
        } catch (micErr) {
          setErrorMsg(
            micErr instanceof Error
              ? `Microfone indisponível: ${micErr.message}. Você ainda pode digitar comandos abaixo.`
              : 'Microfone indisponível.'
          );
        }
      } else if (msg.type === 'audio' && msg.data) {
        player.enqueueBase64Pcm24k(msg.data);
      } else if (msg.type === 'interrupted') {
        player.interrupt();
      } else if (msg.type === 'input_transcript' && msg.text) {
        setUserTranscript((prev) => `${prev} ${msg.text}`.trim());
      } else if (msg.type === 'output_transcript' && msg.text) {
        setAiTranscript((prev) => `${prev} ${msg.text}`.trim());
      } else if (msg.type === 'turn_complete') {
        // Keep transcript readable across turns
      } else if (msg.type === 'tool_action' && msg.action) {
        setActions((prev) => [...prev, msg.action!]);
        onDataMutated();
      } else if (msg.type === 'error') {
        setStatus('error');
        setErrorMsg(msg.message || 'Erro na sessão de voz.');
        if (msg.code === 'NO_API_KEY') setNoApiKey(true);
      }
    };

    ws.onerror = () => {
      setStatus('error');
      setErrorMsg('Falha na conexão WebSocket com o servidor.');
    };
  };

  useEffect(() => {
    if (open) {
      startSession();
    } else {
      stopSession();
    }
    return () => {
      stopSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleDeviceChange(newDeviceId: string) {
    setSelectedDeviceId(newDeviceId);
    setSavedMicDeviceId(newDeviceId);
    if (status === 'ready' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      captureRef.current?.stop();
      const cap = new PcmCapture();
      captureRef.current = cap;
      try {
        const ws = wsRef.current;
        await cap.start({
          sourceMode: 'mic',
          deviceId: newDeviceId || undefined,
          onPcmChunk: (b64, rms) => {
            setVolume(Math.min(1, rms * 8));
            if (!mutedRef.current && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'audio', data: b64 }));
            }
          },
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Erro ao trocar microfone.');
      }
    }
  }

  function handleSendText() {
    if (!quickText.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text: quickText.trim() }));
    setUserTranscript((prev) => `${prev}\nVocê: ${quickText.trim()}`.trim());
    setQuickText('');
  }

  return (
    <>
      {/* Mobile-only Floating Summon Button (hidden in Chat where mic sits inline) */}
      {!hideFloatingButton && (
        <button
          onClick={() => onOpenChange(true)}
          title="Chamar AURA por voz (Alt+A)"
          className="md:hidden fixed right-4 bottom-20 z-40 w-13 h-13 rounded-full bg-gradient-to-br from-indigo-500 via-cyan-400 to-emerald-400 text-slate-950 flex items-center justify-center aura-orb-glow hover:scale-105 transition cursor-pointer"
        >
          <Mic className="w-6 h-6" />
        </button>
      )}

      {/* Voice Modal */}
      {open && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#111622] border border-white/15 rounded-3xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-cyan-400" />
                <div>
                  <h3 className="text-base font-semibold text-white">AURA Live — Comando por Voz</h3>
                  <p className="text-xs text-slate-400">
                    Perfil: {profileId === 'work' ? 'Trabalho' : 'Pessoal'} • Escutando e executando ações
                  </p>
                </div>
              </div>
              <button
                onClick={() => onOpenChange(false)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Reactive Orb */}
            <div className="flex flex-col items-center py-4">
              <div
                style={{ transform: `scale(${1 + volume * 0.25})` }}
                className={`w-28 h-28 rounded-full flex items-center justify-center transition-transform duration-75 ${
                  status === 'ready'
                    ? 'bg-gradient-to-br from-indigo-500/40 via-cyan-400/30 to-emerald-400/30 border-2 border-cyan-400 shadow-[0_0_50px_rgba(34,211,238,0.35)]'
                    : status === 'connecting'
                      ? 'bg-indigo-500/20 border-2 border-indigo-400/50 animate-pulse'
                      : 'bg-rose-500/20 border-2 border-rose-400/50'
                }`}
              >
                <Volume2 className="w-10 h-10 text-cyan-300" />
              </div>
              <p className="mt-3 text-xs font-medium text-slate-300">
                {status === 'connecting' && 'Conectando à Gemini Live API...'}
                {status === 'ready' && (muted ? 'Microfone mutado' : 'Pode falar naturalmente (ex: "Anota que amanhã às 10h tenho call com o diretor")')}
                {status === 'error' && 'Conexão interrompida'}
              </p>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 space-y-2">
                <p>{errorMsg}</p>
                {noApiKey && (
                  <button
                    onClick={() => {
                      onOpenChange(false);
                      onGoToSettings();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-white font-medium cursor-pointer"
                  >
                    Ir para Configurações
                  </button>
                )}
              </div>
            )}

            {/* Live Transcripts */}
            {(userTranscript || aiTranscript) && (
              <div className="bg-[#090B10] border border-white/8 rounded-2xl p-3.5 max-h-44 overflow-y-auto space-y-2 text-xs">
                {userTranscript && (
                  <p className="text-slate-300">
                    <span className="text-indigo-400 font-semibold">Você:</span> {userTranscript}
                  </p>
                )}
                {aiTranscript && (
                  <p className="text-cyan-200">
                    <span className="text-cyan-400 font-semibold">AURA:</span> {aiTranscript}
                  </p>
                )}
              </div>
            )}

            {/* Executed Tool Actions */}
            {actions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {actions.map((a, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px]"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {a.summary}
                  </span>
                ))}
              </div>
            )}

            {/* Microphone Device Selector */}
            <div className="flex items-center gap-2 text-xs bg-[#090B10] border border-white/8 rounded-xl px-3 py-2">
              <Mic className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <select
                value={selectedDeviceId}
                onChange={(e) => handleDeviceChange(e.target.value)}
                className="flex-1 bg-transparent text-slate-200 focus:outline-none text-xs"
              >
                <option value="" className="bg-[#111622]">Microfone padrão do dispositivo</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId} className="bg-[#111622]">
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMuted((m) => !m)}
                className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 border cursor-pointer ${
                  muted
                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                    : 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                }`}
              >
                {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {muted ? 'Desmutar' : 'Mutar Mic'}
              </button>

              <div className="flex-1 flex gap-1.5">
                <input
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendText()}
                  placeholder="Ou envie um comando de texto..."
                  className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500/50"
                />
                <button
                  onClick={handleSendText}
                  className="p-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
