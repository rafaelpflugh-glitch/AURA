import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, ShieldCheck, Smartphone, Wifi, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface MobileConnectCandidate {
  interfaceName: string;
  ip: string;
  isVirtual: boolean;
  httpsUrl: string;
  httpUrl: string;
  qrDataUrlHttps: string;
  qrDataUrlHttp: string;
}

interface MobileConnectResponse {
  httpsEnabled: boolean;
  httpsPort: number;
  httpPort: number;
  candidates: MobileConnectCandidate[];
}

export function MobileConnectCard() {
  const [data, setData] = useState<MobileConnectResponse | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [protocol, setProtocol] = useState<'https' | 'http'>('https');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<MobileConnectResponse>('/network/mobile-connect');
      setData(res);
      setSelectedIdx(0);
      setProtocol(res.httpsEnabled ? 'https' : 'http');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao detectar rede local.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const active = data?.candidates[selectedIdx] ?? data?.candidates[0] ?? null;
  const useHttps = protocol === 'https' && Boolean(data?.httpsEnabled);
  const activeUrl = active ? (useHttps ? active.httpsUrl : active.httpUrl) : '';
  const activeQr = active ? (useHttps ? active.qrDataUrlHttps : active.qrDataUrlHttp) : '';

  async function handleCopy() {
    if (!activeUrl) return;
    await navigator.clipboard.writeText(activeUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-cyan-400" /> Conectar Celular por QR Code
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Aponte a câmera do celular (no mesmo Wi-Fi) para abrir a AURA sem precisar digitar IP.
          </p>
        </div>

        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar IPs
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {data && active && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          {/* QR Code Card */}
          <div className="md:col-span-5 flex flex-col items-center justify-center bg-[#090B10] border border-white/8 rounded-2xl p-4 gap-2.5">
            {activeQr ? (
              <div className="bg-white p-3 rounded-2xl shadow-xl">
                <img
                  src={activeQr}
                  alt={`QR Code para ${activeUrl}`}
                  className="w-48 h-48 sm:w-52 sm:h-52 block"
                />
              </div>
            ) : (
              <div className="w-48 h-48 rounded-xl bg-white/5 flex items-center justify-center text-xs text-slate-500">
                Gerando QR Code...
              </div>
            )}
            <span className="text-[11px] text-emerald-300 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> Gerado 100% offline na sua máquina
            </span>
          </div>

          {/* Adapter selector, URL & Instructions */}
          <div className="md:col-span-7 space-y-3.5">
            {data.candidates.length > 1 && (
              <div className="space-y-1.5">
                <span className="text-[11px] uppercase tracking-wider text-slate-400">
                  Adaptador de Rede ({data.candidates.length} detectados)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {data.candidates.map((c, idx) => (
                    <button
                      key={`${c.ip}-${idx}`}
                      type="button"
                      onClick={() => setSelectedIdx(idx)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs border flex items-center gap-1.5 cursor-pointer transition ${
                        selectedIdx === idx
                          ? 'bg-indigo-500/20 border-indigo-400/40 text-white font-medium'
                          : 'bg-[#090B10] border-white/8 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Wifi className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span>{c.interfaceName}</span>
                      <span className="font-mono text-[11px] text-cyan-300">{c.ip}</span>
                      {c.isVirtual && (
                        <span className="text-[10px] px-1.5 rounded bg-white/5 text-slate-400">virtual</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {data.httpsEnabled && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProtocol('https')}
                  className={`px-3 py-1 rounded-lg text-xs border cursor-pointer ${
                    protocol === 'https'
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200 font-medium'
                      : 'bg-[#090B10] border-white/8 text-slate-400'
                  }`}
                >
                  HTTPS :{data.httpsPort} (Recomendado · Mic + PWA)
                </button>
                <button
                  type="button"
                  onClick={() => setProtocol('http')}
                  className={`px-3 py-1 rounded-lg text-xs border cursor-pointer ${
                    protocol === 'http'
                      ? 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200 font-medium'
                      : 'bg-[#090B10] border-white/8 text-slate-400'
                  }`}
                >
                  HTTP :{data.httpPort}
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 bg-[#090B10] border border-white/10 rounded-xl p-2">
              <code className="flex-1 text-xs text-cyan-300 font-mono truncate px-2">
                {activeUrl}
              </code>
              <button
                type="button"
                onClick={handleCopy}
                className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-xs text-white flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado!' : 'Copiar link'}
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-[#090B10] border border-white/8 space-y-1.5 text-xs text-slate-300 leading-relaxed">
              <p>
                <strong>1. Mesmo Wi-Fi:</strong> certifique-se de que o celular e o PC estão na mesma rede.
              </p>
              <p>
                <strong>2. Certificado local (1ª vez):</strong> se aparecer aviso de site privado no HTTPS, toque em{' '}
                <em>Avançado → Continuar / Ir para o site</em> (é a chave segura gerada no seu próprio PC).
              </p>
              <p>
                <strong>3. Ícone na Tela Inicial:</strong> no Chrome/Safari, toque em{' '}
                <em>Compartilhar / Menu → Adicionar à Tela Inicial</em> para usar microfone e voz como app.
              </p>
              <p>
                <strong>4. Se não carregar (timeout no celular):</strong> execute 1 vez o arquivo{' '}
                <code className="px-1 py-0.5 rounded bg-white/5 text-cyan-300">Liberar Celular AURA.bat</code> na Área de Trabalho para liberar as portas 3443/3001 no Firewall do Windows.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface MobileConnectModalProps {
  open: boolean;
  onClose: () => void;
}

export function MobileConnectModal({ open, onClose }: MobileConnectModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 aura-fade-in"
      onClick={onClose}
    >
      <div className="relative w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onClose}
          title="Fechar"
          className="absolute -top-3 -right-3 z-10 p-2 rounded-full bg-[#111622] border border-white/15 text-slate-300 hover:text-white shadow-lg cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <MobileConnectCard />
      </div>
    </div>
  );
}
