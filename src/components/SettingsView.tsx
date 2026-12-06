import { useEffect, useState, type FormEvent } from 'react';
import {
  Cpu,
  Shield,
  Mail,
  Smartphone,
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

  async function saveAiAndPrivacy(e: FormEvent) {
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
    setStatusMsg('Configurações salvas e criptografadas no cofre.');
    onUpdated();
  }

  async function testGemini() {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; model: string; reply: string }>('/settings/test-gemini', {
        method: 'POST',
      });
      setStatusMsg(`Conexão Gemini OK (${res.model}): "${res.reply}"`);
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
      if (res.fromApi) {
        setStatusMsg(`Modelos carregados da sua conta: ${res.chatModels.length} de texto e ${res.liveModels.length} de voz ao vivo.`);
      } else {
        setStatusMsg(res.warning ? `Usando lista padrão (${res.warning})` : 'Usando lista padrão de modelos 2026.');
      }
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
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-white">Configurações, Sigilo & Conectores</h1>
          <p className="text-xs text-slate-400">
            Gerencie o cérebro Gemini, criptografia, proteção de dados sensíveis e acesso no celular.
          </p>
        </div>

        <div className="flex bg-[#111622] border border-white/10 rounded-xl p-1 self-start text-xs">
          <button
            type="button"
            onClick={() => setTab('ai')}
            className={`px-3.5 py-2 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ${
              tab === 'ai' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" /> IA & Áudio
          </button>
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`px-3.5 py-2 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ${
              tab === 'privacy' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Shield className="w-3.5 h-3.5" /> Sigilo & Auditoria
          </button>
          <button
            type="button"
            onClick={() => setTab('connections')}
            className={`px-3.5 py-2 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer ${
              tab === 'connections' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" /> Conexões & Celular
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-indigo-500/15 border border-indigo-400/30 text-xs text-indigo-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      <form onSubmit={saveAiAndPrivacy} className="space-y-5">
        {tab === 'ai' && (
          <section className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" /> Motor de Inteligência (Gemini API)
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="text-xs text-slate-300 flex items-center justify-between mb-1">
                  <span>Chave Gemini API</span>
                  <span className="text-[11px] text-emerald-400">
                    {settings?.geminiApiKeySet ? '✓ Chave salva criptografada' : 'Não configurada'}
                  </span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder={settings?.geminiApiKeySet ? '•••••••••••••••• (digite para substituir)' : 'Cole sua chave AIza...'}
                    className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={testGemini}
                    disabled={testing}
                    className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                    Testar
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-300">Modelo Principal (Chat & Reuniões)</label>
                  <button
                    type="button"
                    onClick={discoverModels}
                    disabled={loadingModels}
                    className="text-[11px] text-cyan-400 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {loadingModels ? 'Buscando...' : 'Buscar modelos da conta'}
                  </button>
                </div>
                <select
                  value={chatModel}
                  onChange={(e) => setChatModel(e.target.value)}
                  className="w-full bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                >
                  {[...new Set([chatModel, ...availableChatModels])].filter(Boolean).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Modelo de Voz ao Vivo (Live API)</label>
                <input
                  list="aura-live-models"
                  value={liveModel}
                  onChange={(e) => setLiveModel(e.target.value)}
                  className="w-full bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
                <datalist id="aura-live-models">
                  {availableLiveModels.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Voz da AURA</label>
                <select
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value)}
                  className="w-full bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="Aoede">Aoede (Executiva Clara)</option>
                  <option value="Kore">Kore (Firme e Direta)</option>
                  <option value="Puck">Puck (Leve e Dinâmica)</option>
                  <option value="Charon">Charon (Grave)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Microfone Padrão (Celular, Headset ou Sala)
                </label>
                <div className="flex gap-2">
                  <select
                    value={preferredMicId}
                    onChange={(e) => {
                      setPreferredMicId(e.target.value);
                      setSavedMicDeviceId(e.target.value);
                    }}
                    className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="">Padrão do dispositivo (Automático)</option>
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
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                    title="Detectar microfones"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end border-t border-white/8">
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Salvar no Cofre
              </button>
            </div>
          </section>
        )}

        {tab === 'privacy' && (
          <div className="space-y-4">
            <section className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-400" /> Escudo de Privacidade (Redação Automática)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Mascara CPF, CNPJ, e-mails, telefones, chaves e termos sigilosos antes de enviar à IA.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={shieldEnabled}
                  onChange={(e) => setShieldEnabled(e.target.checked)}
                  className="w-5 h-5 accent-emerald-500 cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-slate-300">
                  Termos Sigilosos Personalizados (clientes, projetos secretos, valores internos)
                </label>
                <div className="flex gap-2">
                  <input
                    value={newTerm}
                    onChange={(e) => setNewTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTerm())}
                    placeholder="Ex: Projeto Fênix, Acme Corp..."
                    className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={addTerm}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {terms.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs"
                    >
                      {t}
                      <button
                        type="button"
                        onClick={() => setTerms((prev) => prev.filter((x) => x !== t))}
                        className="hover:text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Bloqueio automático por inatividade (min)</label>
                <input
                  type="number"
                  min={1}
                  max={480}
                  value={autoLockMinutes}
                  onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                  className="w-36 bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/8">
                <a
                  href="/api/vault/backup"
                  className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar Backup Criptografado (.enc)
                </a>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Salvar Tudo no Cofre
                </button>
              </div>
            </section>

            <section className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-semibold text-white">Log de Auditoria de Chamadas à IA</h2>
              <div className="max-h-56 overflow-y-auto space-y-1.5 text-xs">
                {auditLogs.length === 0 ? (
                  <p className="text-slate-500">Nenhuma chamada externa registrada ainda.</p>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="p-2.5 rounded-xl bg-[#090B10] border border-white/8 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-cyan-300 font-medium">{log.action}</span>
                        <span className="text-slate-400"> • {log.model} • {log.details}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 shrink-0">
                        {log.redactedCount > 0 && (
                          <span className="mr-2 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                            {log.redactedCount} mascarados
                          </span>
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
            <section className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Mail className="w-4 h-4 text-amber-400" /> Conector Opcional Google (Perfil: {profileId === 'work' ? 'Trabalho' : 'Pessoal'})
                  </h2>
                  <p className="text-xs text-slate-400">
                    Desativado por padrão. Ative apenas se quiser integrar Gmail (somente leitura/rascunho) ou Google Calendar.
                  </p>
                </div>
                {settings?.googleConnected ? (
                  <button
                    type="button"
                    onClick={disconnectGoogle}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs cursor-pointer"
                  >
                    Desconectar ({settings.googleEmail || 'Google'})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={connectGoogle}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs cursor-pointer"
                  >
                    Conectar Conta Google
                  </button>
                )}
              </div>

              {activeConnector && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#090B10] border border-white/8 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.enabled}
                      onChange={(e) => updateConnector({ enabled: e.target.checked })}
                    />
                    Habilitar neste perfil
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#090B10] border border-white/8 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.calendarRead}
                      onChange={(e) => updateConnector({ calendarRead: e.target.checked })}
                    />
                    Ler Google Calendar
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#090B10] border border-white/8 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.calendarWrite}
                      onChange={(e) => updateConnector({ calendarWrite: e.target.checked })}
                    />
                    Criar no Google Calendar
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#090B10] border border-white/8 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.gmailRead}
                      onChange={(e) => updateConnector({ gmailRead: e.target.checked })}
                    />
                    Ler E-mails (Gmail)
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#090B10] border border-white/8 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeConnector.gmailDraft}
                      onChange={(e) => updateConnector({ gmailDraft: e.target.checked })}
                    />
                    Criar Rascunhos (sem envio)
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                <input
                  type="password"
                  value={googleClientId}
                  onChange={(e) => setGoogleClientId(e.target.value)}
                  placeholder={settings?.googleClientIdSet ? 'Client ID salvo (digite para trocar)' : 'Google OAuth Client ID (opcional)'}
                  className="bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
                <input
                  type="password"
                  value={googleClientSecret}
                  onChange={(e) => setGoogleClientSecret(e.target.value)}
                  placeholder={settings?.googleClientSecretSet ? 'Client Secret salvo (digite para trocar)' : 'Google OAuth Client Secret (opcional)'}
                  className="bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Salvar Credenciais
                </button>
              </div>
            </section>

            <section className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-2 text-xs text-slate-300">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-cyan-400" /> Usar no Celular (PWA sem WhatsApp/Telegram)
              </h2>
              <p>1. Abra a AURA pelo ícone <strong>AURA.bat</strong> na Área de Trabalho do PC.</p>
              <p>2. No celular (mesmo Wi-Fi), acesse o link <code className="px-1.5 py-0.5 rounded bg-white/5 text-cyan-300">https://...3443</code> mostrado na janela.</p>
              <p>3. Toque em <strong>Adicionar à Tela Inicial</strong> para salvar o ícone e usar microfone + voz.</p>
            </section>
          </div>
        )}
      </form>
    </div>
  );
}
