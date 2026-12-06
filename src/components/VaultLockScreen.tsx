import { useState, type FormEvent } from 'react';
import { Lock, KeyRound, Eye, EyeOff, ArrowRight } from 'lucide-react';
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
    <div className="min-h-screen bg-[#0A0B0E] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#111318] border border-white/[0.07] rounded-2xl p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-11 h-11 rounded-2xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center mb-4">
            <span className="text-base font-semibold tracking-wider text-white">A</span>
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-white">AURA</h1>
          <p className="text-xs text-zinc-500 mt-1">
            {initialized ? 'Digite sua senha para desbloquear' : 'Crie seu cofre pessoal criptografado'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="relative">
            <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showPass ? 'text' : 'password'}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder={initialized ? 'Senha mestra' : 'Crie uma senha (mín. 6 caracteres)'}
              autoFocus
              required
              className="w-full bg-[#161922] border border-white/[0.08] rounded-xl pl-10 pr-10 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/25"
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {!initialized && (
            <>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPass ? 'text' : 'password'}
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  placeholder="Confirme a senha"
                  required
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/25"
                />
              </div>

              <div className="relative">
                <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="Chave Gemini API (opcional agora)"
                  className="w-full bg-[#161922] border border-white/[0.08] rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/25"
                />
              </div>
            </>
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300 text-center">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-medium text-sm transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Desbloqueando...' : initialized ? 'Entrar' : 'Criar cofre'}
            {!loading && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>

        <p className="mt-6 text-center text-[11px] text-zinc-500">
          Criptografia local AES-256-GCM · Escudo de privacidade ativo
        </p>
      </div>
    </div>
  );
}
