import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, KeyRound, Sparkles, Eye, EyeOff } from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/api';

interface VaultLockScreenProps {
  initialized: boolean;
  onUnlocked: () => void;
}

export function VaultLockScreen({ initialized, onUnlocked }: VaultLockScreenProps) {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!initialized) {
      if (passphrase.trim().length < 6) {
        setError('A senha mestra deve ter no mínimo 6 caracteres.');
        return;
      }
      if (passphrase !== confirmPassphrase) {
        setError('As senhas não coincidem.');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = initialized ? '/vault/unlock' : '/vault/setup';
      const payload = initialized
        ? { passphrase }
        : { passphrase, geminiApiKey: geminiApiKey.trim() || undefined };

      const res = await apiFetch<{ ok: boolean; token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSessionToken(res.token);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao acessar cofre.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090B10] flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-indigo-600/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-[#111622]/90 backdrop-blur-xl border border-white/10 rounded-2xl p-7 shadow-2xl relative z-10">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-500/20 to-cyan-500/20 border border-indigo-400/30 flex items-center justify-center">
            <ShieldCheck className="w-6 h-6 text-cyan-400" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white flex items-center gap-2">
              AURA <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-medium">AES-256-GCM</span>
            </h1>
            <p className="text-xs text-slate-400">
              {initialized ? 'Cofre pessoal & corporativo criptografado' : 'Criar seu cofre executivo privado'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {initialized ? 'Senha Mestra do Cofre' : 'Crie sua Senha Mestra (mín. 6 caracteres)'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPass ? 'text' : 'password'}
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Digite sua senha ou PIN forte"
                autoFocus
                required
                className="w-full bg-[#090B10] border border-white/10 rounded-xl pl-10 pr-10 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {!initialized && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Confirme a Senha Mestra
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={confirmPassphrase}
                    onChange={(e) => setConfirmPassphrase(e.target.value)}
                    placeholder="Repita a senha mestra"
                    required
                    className="w-full bg-[#090B10] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>Chave Gemini API (opcional agora)</span>
                  <span className="text-[11px] text-slate-500">Salva criptografada no cofre</span>
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                    placeholder="AIza... (pode configurar depois em Ajustes)"
                    className="w-full bg-[#090B10] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
                  />
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 hover:from-indigo-400 hover:to-cyan-400 text-slate-950 font-semibold text-sm transition flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {loading
              ? 'Processando criptografia...'
              : initialized
                ? 'Desbloquear Cofre'
                : 'Criar Cofre Criptografado'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-white/5 text-[11px] text-slate-400 space-y-1">
          <p>• Banco local, áudios de reuniões e chaves de API são criptografados com AES-256-GCM.</p>
          <p>• Dados sensíveis (CPF, e-mails, termos sigilosos) são mascarados antes de ir à IA.</p>
        </div>
      </div>
    </div>
  );
}
