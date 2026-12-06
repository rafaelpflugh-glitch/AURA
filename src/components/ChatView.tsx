import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, Sparkles, Trash2, CheckCircle2, Cpu, Mic, Globe, Paperclip, X, ExternalLink } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { ACCEPTED_UPLOAD_TYPES, readFilesAsAttachments } from '../lib/files';
import { MarkdownText } from './MarkdownText';
import type { ChatMessage, FileAttachment, ProfileId } from '../types';

interface ChatViewProps {
  profileId: ProfileId;
  defaultModel: string;
  onDataMutated: () => void;
  onOpenVoice: () => void;
}

const CHAT_MODEL_OPTIONS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Rápido)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Agente)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Avançado)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Raciocínio)' },
];

const QUICK_PROMPTS = [
  'Organize minha agenda de hoje e sugira blocos de foco',
  'Quais são minhas prioridades mais urgentes agora?',
  'Crie uma pauta executiva para minha próxima reunião',
  'Anote minhas ideias de projeto e transforme em tarefas',
];

export function ChatView({ profileId, defaultModel, onDataMutated, onOpenVoice }: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState(defaultModel || 'gemini-3.5-flash-lite');
  const [webSearch, setWebSearch] = useState(false);
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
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
    const currentAttachments = attachments;
    const optimistic: ChatMessage = {
      id: `tmp_${Date.now()}`,
      conversationId: 'local',
      role: 'user',
      content:
        currentAttachments.length > 0
          ? `${text.trim()}\n\n[Anexos: ${currentAttachments.map((a) => a.name).join(', ')}]`
          : text.trim(),
      actionsTaken: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setInput('');
    setAttachments([]);
    setLoading(true);

    try {
      const res = await apiFetch<{ assistantMessage: ChatMessage }>('/chat', {
        method: 'POST',
        body: JSON.stringify({
          profileId,
          message: text.trim(),
          modelOverride: model,
          enableWebSearch: webSearch,
          attachments: currentAttachments,
        }),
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
    <div className="flex flex-col h-[calc(100vh-8.5rem)] md:h-[calc(100vh-3rem)] bg-[#111622] border border-white/10 rounded-2xl overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/8 flex flex-wrap items-center justify-between gap-2 bg-[#0D1018]">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          <span className="text-sm font-semibold text-white">Assistente Executiva AURA</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 text-slate-400">
            {profileId === 'work' ? 'Trabalho' : 'Pessoal'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWebSearch((w) => !w)}
            title="Permitir pesquisa ao vivo na Web via Google Search"
            className={`px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1.5 transition cursor-pointer ${
              webSearch
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                : 'bg-[#090B10] border-white/10 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pesquisa Web</span>
          </button>

          <div className="flex items-center gap-1.5 bg-[#090B10] border border-white/10 rounded-lg px-2 py-1 text-xs">
            <Cpu className="w-3.5 h-3.5 text-indigo-400" />
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="bg-transparent text-slate-200 focus:outline-none text-xs"
            >
              {CHAT_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-[#111622]">
                  {opt.label}
                </option>
              ))}
              {!CHAT_MODEL_OPTIONS.some((o) => o.id === model) && (
                <option value={model} className="bg-[#111622]">
                  {model}
                </option>
              )}
            </select>
          </div>
          <button
            onClick={handleClear}
            title="Limpar conversa"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-white/5 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="py-10 text-center space-y-4 max-w-lg mx-auto">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center">
              <Sparkles className="w-6 h-6 text-cyan-400" />
            </div>
            <div>
              <h3 className="text-base font-medium text-white">Como posso ajudar agora?</h3>
              <p className="text-xs text-slate-400 mt-1">
                Eu crio compromissos sem conflito, organizo tarefas, faço anotações e guardo seu contexto com sigilo.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  onClick={() => sendMessage(q)}
                  className="p-3 rounded-xl bg-[#090B10] border border-white/8 hover:border-cyan-500/40 text-xs text-slate-300 transition cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm space-y-2 ${
                m.role === 'user'
                  ? 'bg-indigo-600/90 text-white'
                  : 'bg-[#090B10] border border-white/8 text-slate-200'
              }`}
            >
              {m.actionsTaken && m.actionsTaken.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {m.actionsTaken.map((a, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px]"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {a.summary}
                    </span>
                  ))}
                </div>
              )}
              {m.role === 'user' ? (
                <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
              ) : (
                <MarkdownText content={m.content} />
              )}
              {m.sources && m.sources.length > 0 && (
                <div className="pt-2 border-t border-white/8 flex flex-wrap gap-1.5">
                  {m.sources.map((s, idx) => (
                    <a
                      key={idx}
                      href={s.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 text-[11px] hover:bg-cyan-500/20"
                    >
                      <ExternalLink className="w-2.5 h-2.5" />
                      <span className="max-w-[180px] truncate">{s.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-2xl bg-[#090B10] border border-white/8 text-xs text-cyan-300 animate-pulse">
              AURA está raciocinando e verificando sua agenda...
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Attachments + Input */}
      <div className="border-t border-white/8 bg-[#0D1018]">
        {attachments.length > 0 && (
          <div className="px-3 pt-2.5 flex flex-wrap gap-1.5">
            {attachments.map((f, idx) => (
              <span
                key={idx}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 text-xs"
              >
                {f.name}
                <button
                  type="button"
                  onClick={() => setAttachments((p) => p.filter((_, i) => i !== idx))}
                  className="cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <form onSubmit={handleSubmit} className="p-3 flex gap-2">
          <label
            title="Anexar PDF, CSV, TXT ou Imagem"
            className="px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <Paperclip className="w-4 h-4" />
            <input
              type="file"
              multiple
              accept={ACCEPTED_UPLOAD_TYPES}
              className="hidden"
              onChange={async (e) => {
                try {
                  const added = await readFilesAsAttachments(e.target.files);
                  setAttachments((prev) => [...prev, ...added].slice(0, 4));
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Erro ao ler anexo.');
                }
                e.target.value = '';
              }}
            />
          </label>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Escreva, pesquise ou anexe um arquivo para analisar..."
            className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
          />
          <button
            type="button"
            onClick={onOpenVoice}
            title="Falar com AURA (Alt+A)"
            className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-cyan-300 flex items-center justify-center cursor-pointer"
          >
            <Mic className="w-4 h-4" />
          </button>
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
