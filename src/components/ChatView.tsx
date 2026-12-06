import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, Trash2, CheckCircle2, Mic } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { MarkdownText } from './MarkdownText';
import type { ChatMessage, ProfileId } from '../types';

interface ChatViewProps {
  profileId: ProfileId;
  defaultModel: string;
  onDataMutated: () => void;
  onOpenVoice: () => void;
}

const CHAT_MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
];

const QUICK_PROMPTS = [
  'Organize minha agenda de amanhã com blocos de foco',
  'Quais são minhas prioridades mais urgentes?',
  'Monte uma pauta objetiva para minha próxima reunião',
  'Transforme minhas ideias em tarefas organizadas',
];

export function ChatView({ profileId, defaultModel, onDataMutated, onOpenVoice }: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState(defaultModel || 'gemini-3.5-flash-lite');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setModel(defaultModel || 'gemini-3.5-flash-lite');
  }, [defaultModel]);

  async function loadHistory() {
    try {
      const res = await apiFetch<{ messages: ChatMessage[] }>(`/conversations?profile=${profileId}`);
      setMessages(res.messages);
    } catch {
      // handled globally if locked
    }
  }

  useEffect(() => {
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendMessage(text: string) {
    if (!text.trim() || loading) return;
    setError(null);
    const optimistic: ChatMessage = {
      id: `tmp_${Date.now()}`,
      conversationId: 'local',
      role: 'user',
      content: text.trim(),
      actionsTaken: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setInput('');
    setLoading(true);

    try {
      const res = await apiFetch<{ assistantMessage: ChatMessage }>('/chat', {
        method: 'POST',
        body: JSON.stringify({ profileId, message: text.trim(), modelOverride: model }),
      });
      setMessages((prev) => [...prev, res.assistantMessage]);
      if (res.assistantMessage.actionsTaken?.length > 0) {
        onDataMutated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao conversar com AURA.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    sendMessage(input);
  }

  async function handleClear() {
    await apiFetch(`/conversations?profile=${profileId}`, { method: 'DELETE' });
    setMessages([]);
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] md:h-[calc(100vh-4rem)] max-w-3xl mx-auto">
      {/* Quiet Header */}
      <div className="pb-3 border-b border-white/[0.06] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-white">Conversar</span>
          <span className="text-xs text-zinc-500">· {profileId === 'work' ? 'Trabalho' : 'Pessoal'}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="bg-[#111318] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs text-zinc-300 focus:outline-none"
          >
            {CHAT_MODEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-[#111318]">
                {opt.label}
              </option>
            ))}
            {!CHAT_MODEL_OPTIONS.some((o) => o.id === model) && (
              <option value={model} className="bg-[#111318]">
                {model}
              </option>
            )}
          </select>
          <button
            onClick={handleClear}
            title="Limpar conversa"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.05] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Airy Message Stream */}
      <div className="flex-1 overflow-y-auto py-6 space-y-6">
        {messages.length === 0 && (
          <div className="py-12 text-center space-y-6 max-w-md mx-auto">
            <div className="space-y-1.5">
              <h3 className="text-lg font-medium text-white">Como posso ajudar?</h3>
              <p className="text-xs text-zinc-500">
                Agenda sem conflitos, tarefas organizadas, anotações e decisões com sigilo.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  onClick={() => sendMessage(q)}
                  className="p-3 rounded-xl bg-[#111318] border border-white/[0.06] hover:border-white/20 text-xs text-zinc-300 transition cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[82%] rounded-2xl px-4 py-2.5 text-sm bg-white/[0.08] text-zinc-100 whitespace-pre-wrap leading-relaxed">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={m.id} className="space-y-2 text-sm text-zinc-200 pr-4">
              {m.actionsTaken && m.actionsTaken.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {m.actionsTaken.map((a, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[11px]"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {a.summary}
                    </span>
                  ))}
                </div>
              )}
              <MarkdownText content={m.content} />
            </div>
          )
        )}

        {loading && (
          <div className="text-xs text-zinc-500 animate-pulse">AURA está pensando...</div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Minimal Floating Pill Composer */}
      <form
        onSubmit={handleSubmit}
        className="bg-[#111318] border border-white/[0.08] focus-within:border-white/25 rounded-2xl p-2 flex items-center gap-2 transition"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Escreva para a AURA..."
          className="flex-1 bg-transparent px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={onOpenVoice}
          title="Falar com AURA (Alt+A)"
          className="p-2.5 rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
        >
          <Mic className="w-4 h-4" />
        </button>
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="p-2.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 disabled:opacity-40 transition cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
