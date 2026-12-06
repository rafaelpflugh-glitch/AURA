import { useEffect, useState, type FormEvent } from 'react';
import {
  Download,
  CheckCircle2,
  Plus,
  X,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  getSavedMicDeviceId,
  listAudioInputDevices,
  setSavedMicDeviceId,
  type AudioDeviceOption,
} from '../lib/audio';
import type { AppSettings, AuditLogEntry, ProfileConnectorConfig, ProfileId } from '../types';

interface SettingsViewProps {
  profileId: ProfileId;
  settings: AppSettings | null;
  onUpdated: () => void;
}

const DEFAULT_CHAT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
];

const DEFAULT_LIVE_MODELS = [
  'gemini-3.1-flash-live-preview',
  'gemini-4-live',
  'gemini-3.8-live',
];

export function SettingsView({ profileId, settings, onUpdated }: SettingsViewProps) {
  const [tab, setTab] = useState<'ai' | 'privacy' | 'connections'>('ai');

  const [geminiKey, setGeminiKey] = useState('');
  const [chatModel, setChatModel] = useState(settings?.chatModel || 'gemini-3.5-flash-lite');
  const [liveModel, setLiveModel] = useState(
    settings?.liveModel || 'gemini-3.1-flash-live-preview'
  );
  const [availableChatModels, setAvailableChatModels] = useState<string[]>(DEFAULT_CHAT_MODELS);
  const [availableLiveModels, setAvailableLiveModels] = useState<string[]>(DEFAULT_LIVE_MODELS);
  const [loadingModels, setLoadingModels] = useState(false);
  const [voiceName, setVoiceName] = useState(settings?.voiceName || 'Aoede');
  const [shieldEnabled, setShieldEnabled] = useState(settings?.privacyShieldEnabled ?? true);
  const [terms, setTerms] = useState<string[]>(settings?.customConfidentialTerms || []);
  const [newTerm, setNewTerm] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState(settings?.autoLockMinutes ?? 30);

  const [googleClientId, setGoogleClientId] = useState('');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [micDevices, setMicDevices] = useState<AudioDeviceOption[]>([]);
  const [preferredMicId, setPreferredMicId] = useState<string>(() => getSavedMicDeviceId());

  useEffect(() => {
    listAudioInputDevices(false).then(setMicDevices).catch(() => {});
  }, []);

  useEffect(() => {
    if (!settings) return;
    setChatModel(settings.chatModel);
    setLiveModel(settings.liveModel);
    setVoiceName(settings.voiceName);
    setShieldEnabled(settings.privacyShieldEnabled);
    setTerms(settings.customConfidentialTerms);
    setAutoLockMinutes(settings.autoLockMinutes);
  }, [settings]);

  useEffect(() => {
    apiFetch<{ logs: AuditLogEntry[] }>('/audit-logs?limit=40')
      .then((res) => setAuditLogs(res.logs))
      .catch(() => {});
  }, []);

  async function saveAll(e: FormEvent) {
    e.preventDefault();
    setStatusMsg(null);
    await apiFetch('/settings', {
      method: 'PUT',
      body: JSON.stringify({
        ...(geminiKey.trim() ? { geminiApiKey: geminiKey.trim() } : {}),
        chatModel,
        liveModel,
        voiceName,
        privacyShieldEnabled: shieldEnabled,
        customConfidentialTerms: terms,
        autoLockMinutes,
        ...(googleClientId.trim() ? { googleClientId: googleClientId.trim() } : {}),
        ...(googleClientSecret.trim() ? { googleClientSecret: googleClientSecret.trim() } : {}),
      }),
    });
    setGeminiKey('');
    setGoogleClientId('');
    setGoogleClientSecret('');
    setStatusMsg('Configurações salvas no cofre.');
    onUpdated();
  }

  async function testGemini() {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; model: string; reply: string }>('/settings/test-gemini', {
        method: 'POST',
      });
      setStatusMsg(`Conexão OK (${res.model}): "${res.reply}"`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Falha ao testar Gemini.');
    } finally {
      setTesting(false);
    }
  }

  async function discoverModels() {
    setLoadingModels(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{
        chatModels: string[];
        liveModels: string[];
        fromApi: boolean;
        warning?: string;
      }>('/settings/models');
      setAvailableChatModels(res.chatModels);
      setAvailableLiveModels(res.liveModels);
      setStatusMsg(
        res.fromApi
          ? `Modelos encontrados: ${res.chatModels.length} de texto e ${res.liveModels.length} de voz.`
          : res.warning || 'Usando lista padrão de modelos.'
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Falha ao listar modelos.');
    } finally {
      setLoadingModels(false);
    }
  }

  function addTerm() {
    const clean = newTerm.trim();
    if (!clean || terms.includes(clean)) return;
    setTerms((prev) => [...prev, clean]);
    setNewTerm('');
  }

  async function updateConnector(patch: Partial<ProfileConnectorConfig>) {
    await apiFetch('/connectors/google', {
      method: 'PUT',
      body: JSON.stringify({ profileId, ...patch }),
    });
    onUpdated();
  }

  async function connectGoogle() {
    try {
      const res = await apiFetch<{ url: string }>('/connectors/google/auth-url');
      window.open(res.url, '_blank', 'noopener');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Erro ao iniciar OAuth Google.');
    }
  }

  async function disconnectGoogle() {
    await apiFetch('/connectors/google/disconnect', { method: 'POST' });
    onUpdated();
  }

  const activeConnector = settings?.connectors[profileId];

  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">Ajustes</h1>
          <p className="text-xs text-zinc-500">Motor de IA, privacidade do cofre e conexões.</p>
        </div>

        <div className="bg-[#111318] border border-white/[0.06] rounded-xl p-0.5 flex text-xs self-start">
          <button
            type="button"
            onClick={() => setTab('ai')}
            className={`px-3 py-1.5 rounded-[10px] font-medium cursor-pointer transition ${
              tab === 'ai' ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            IA & Áudio
          </button>
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`px-3 py-1.5 rounded-[10px] font-medium cursor-pointer transition ${
              tab === 'privacy' ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Privacidade
          </button>
          <button
            type="button"
            onClick={() => setTab('connections')}
            className={`px-3 py-1.5 rounded-[10px] font-medium cursor-pointer transition ${
              tab === 'connections' ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Conexões & Celular
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-xl bg-[#111318] border border-white/[0.08] text-xs text-zinc-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      <form onSubmit={saveAll} className="space-y-5">
        {tab === 'ai' && (
          <section className="bg-[#111318] border border-white/[0.06] rounded-2xl p-5 space-y-4">
            <div>
              <label className="text-xs text-zinc-300 flex items-center justify-between mb-1.5">
                <span>Chave Gemini API</span>
                <span className="text-[11px] text-emerald-400">
                  {settings?.geminiApiKeySet ? '✓ Salva criptografada' : 'Não configurada'}
                </span>
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder={settings?.geminiApiKeySet ? '•••••••••••••••• (digite para trocar)' : 'Cole sua chave AIza...'}
                  className="flex-1 bg-[#161922] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={testGemini}
                  disabled={testing}
                  className="px-3.5 py-2 rounded-xl bg-[#161922] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-zinc-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                  Testar
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs text-zinc-300">Modelo Principal</label>
                  <button
                    type="button"
                    onClick={discoverModels}
                    disabled={loadingModels}
                    className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {loadingModels ? 'Buscando...' : 'Buscar modelos da conta'}
                  </button>
                </div>
                <select
                  value={chatModel}
                  onChange={(e) => setChatModel(e.target.value)}
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                >
                  {[...new Set([chatModel, ...availableChatModels])].filter(Boolean).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">Modelo de Voz ao Vivo</label>
                <input
                  list="aura-live-models"
                  value={liveModel}
                  onChange={(e) => setLiveModel(e.target.value)}
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                />
                <datalist id="aura-live-models">
                  {availableLiveModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">Voz da AURA</label>
                <select
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value)}
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="Aoede">Aoede (Executiva Clara)</option>
                  <option value="Kore">Kore (Firme e Direta)</option>
                  <option value="Puck">Puck (Leve e Dinâmica)</option>
                  <option value="Charon">Charon (Grave)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">Microfone Padrão</label>
                <div className="flex gap-2">
                  <select
                    value={preferredMicId}
                    onChange={(e) => {
                      setPreferredMicId(e.target.value);
                      setSavedMicDeviceId(e.target.value);
                    }}
                    className="flex-1 bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="">Automático</option>
                    {micDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                        {d.isExternalHint ? ' (Sala / Externo)' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => listAudioInputDevices(true).then(setMicDevices).catch(() => {})}
                    className="px-3 py-2 rounded-xl bg-[#161922] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-zinc-300 cursor-pointer"
                    title="Detectar microfones"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-medium text-xs cursor-pointer"
              >
                Salvar ajustes
              </button>
            </div>
          </section>
        )}

        {tab === 'privacy' && (
          <div className="space-y-4">
            <section className="bg-[#111318] border border-white/[0.06] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-medium text-white">Escudo de Privacidade</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Mascara CPF, CNPJ, e-mails, telefones, chaves e termos sigilosos antes de ir à IA.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={shieldEnabled}
                  onChange={(e) => setShieldEnabled(e.target.checked)}
                  className="w-4 h-4 accent-white cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-zinc-300">Termos sigilosos personalizados</label>
                <div className="flex gap-2">
                  <input
                    value={newTerm}
                    onChange={(e) => setNewTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTerm())}
                    placeholder="Ex: Projeto Fênix, Cliente X..."
                    className="flex-1 bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                  />
                  <button
                    type="button"
                    onClick={addTerm}
                    className="px-3 py-2 rounded-xl bg-[#161922] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-zinc-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar
                  </button>
                </div>
                {terms.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {terms.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] text-zinc-200 text-xs"
                      >
                        {t}
                        <button
                          type="button"
                          onClick={() => setTerms((prev) => prev.filter((x) => x !== t))}
                          className="text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs text-zinc-300 mb-1.5">Bloqueio automático (minutos)</label>
                <input
                  type="number"
                  min={1}
                  max={480}
                  value={autoLockMinutes}
                  onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                  className="w-32 bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06]">
                <a
                  href="/api/vault/backup"
                  className="px-3.5 py-2 rounded-xl bg-[#161922] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-zinc-300 flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar backup (.enc)
                </a>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-medium text-xs cursor-pointer"
                >
                  Salvar ajustes
                </button>
              </div>
            </section>

            <section className="bg-[#111318] border border-white/[0.06] rounded-2xl p-5 space-y-3">
              <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                Auditoria de chamadas à IA
              </h2>
              <div className="max-h-52 overflow-y-auto divide-y divide-white/[0.05] text-xs">
                {auditLogs.length === 0 ? (
                  <p className="text-zinc-500 py-3">Nenhuma chamada registrada ainda.</p>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="truncate">
                        <span className="text-zinc-200 font-medium">{log.action}</span>
                        <span className="text-zinc-500"> · {log.model} · {log.details}</span>
                      </div>
                      <div className="text-[11px] text-zinc-500 shrink-0">
                        {log.redactedCount > 0 && (
                          <span className="mr-2 text-emerald-400">{log.redactedCount} mascarados</span>
                        )}
                        {new Date(log.createdAt).toLocaleTimeString('pt-BR')}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {tab === 'connections' && (
          <div className="space-y-4">
            <section className="bg-[#111318] border border-white/[0.06] rounded-2xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-medium text-white">
                    Conector Google ({profileId === 'work' ? 'Trabalho' : 'Pessoal'})
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Opcional. Desativado por padrão até você habilitar.
                  </p>
                </div>
                {settings?.googleConnected ? (
                  <button
                    type="button"
                    onClick={disconnectGoogle}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs cursor-pointer"
                  >
                    Desconectar ({settings.googleEmail || 'Google'})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={connectGoogle}
                    className="px-3.5 py-1.5 rounded-xl bg-white text-zinc-950 text-xs font-medium cursor-pointer"
                  >
                    Conectar Google
                  </button>
                )}
              </div>

              {activeConnector && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#161922] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.enabled}
                      onChange={(e) => updateConnector({ enabled: e.target.checked })}
                    />
                    Habilitar neste perfil
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#161922] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.calendarRead}
                      onChange={(e) => updateConnector({ calendarRead: e.target.checked })}
                    />
                    Ler Google Calendar
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#161922] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.calendarWrite}
                      onChange={(e) => updateConnector({ calendarWrite: e.target.checked })}
                    />
                    Criar no Google Calendar
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#161922] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.gmailRead}
                      onChange={(e) => updateConnector({ gmailRead: e.target.checked })}
                    />
                    Ler Gmail
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#161922] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.gmailDraft}
                      onChange={(e) => updateConnector({ gmailDraft: e.target.checked })}
                    />
                    Criar Rascunhos (sem envio)
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="password"
                  value={googleClientId}
                  onChange={(e) => setGoogleClientId(e.target.value)}
                  placeholder={settings?.googleClientIdSet ? 'Client ID salvo' : 'Google Client ID (opcional)'}
                  className="bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                />
                <input
                  type="password"
                  value={googleClientSecret}
                  onChange={(e) => setGoogleClientSecret(e.target.value)}
                  placeholder={settings?.googleClientSecretSet ? 'Client Secret salvo' : 'Google Client Secret (opcional)'}
                  className="bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-medium text-xs cursor-pointer"
                >
                  Salvar credenciais
                </button>
              </div>
            </section>

            <section className="bg-[#111318] border border-white/[0.06] rounded-2xl p-5 space-y-2 text-xs text-zinc-400">
              <h2 className="text-sm font-medium text-white">Usar no Celular (PWA)</h2>
              <p>1. Abra pelo <code className="px-1 py-0.5 rounded bg-white/[0.06] text-zinc-200">AURA.bat</code> no PC.</p>
              <p>2. No celular (mesmo Wi-Fi), acesse o link <code className="px-1 py-0.5 rounded bg-white/[0.06] text-zinc-200">https://...3443</code> mostrado na janela.</p>
              <p>3. Toque em <strong>Adicionar à Tela Inicial</strong> para salvar o ícone da AURA.</p>
            </section>
          </div>
        )}
      </form>
    </div>
  );
}
