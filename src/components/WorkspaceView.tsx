import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2, Lock, Sparkles, Search, Pin } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { MarkdownText } from './MarkdownText';
import type { ConfidentialityLevel, NoteItem, ProfileId, TaskItem, TaskPriority } from '../types';

interface WorkspaceViewProps {
  profileId: ProfileId;
  onDataMutated: () => void;
}

export function WorkspaceView({ profileId, onDataMutated }: WorkspaceViewProps) {
  const [subTab, setSubTab] = useState<'tasks' | 'notes'>('tasks');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);

  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskMinutes, setTaskMinutes] = useState(30);
  const [taskConf, setTaskConf] = useState<ConfidentialityLevel>('normal');

  const [noteQuery, setNoteQuery] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteConf, setNoteConf] = useState<ConfidentialityLevel>('normal');
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [scheduleMsg, setScheduleMsg] = useState<string | null>(null);

  async function loadAll() {
    const [tRes, nRes] = await Promise.all([
      apiFetch<{ tasks: TaskItem[] }>(`/tasks?profile=${profileId}`),
      apiFetch<{ notes: NoteItem[] }>(`/notes?profile=${profileId}&q=${encodeURIComponent(noteQuery)}`),
    ]);
    setTasks(tRes.tasks);
    setNotes(nRes.notes);
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, noteQuery]);

  async function handleCreateTask(e: FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await apiFetch('/tasks', {
      method: 'POST',
      body: JSON.stringify({
        profileId,
        title: taskTitle.trim(),
        priority: taskPriority,
        estimatedMinutes: taskMinutes,
        confidentiality: taskConf,
      }),
    });
    setTaskTitle('');
    await loadAll();
    onDataMutated();
  }

  async function toggleTask(t: TaskItem) {
    const nextStatus = t.status === 'done' ? 'todo' : 'done';
    await apiFetch(`/tasks/${t.id}`, {
      method: 'PUT',
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadAll();
    onDataMutated();
  }

  async function deleteTask(id: string) {
    await apiFetch(`/tasks/${id}`, { method: 'DELETE' });
    await loadAll();
    onDataMutated();
  }

  async function aiScheduleTask(t: TaskItem) {
    setSchedulingId(t.id);
    setScheduleMsg(null);
    try {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const tomorrow = `${tomorrowDate.getFullYear()}-${String(tomorrowDate.getMonth() + 1).padStart(2, '0')}-${String(tomorrowDate.getDate()).padStart(2, '0')}`;
      const res = await apiFetch<{ assistantMessage: { content: string } }>('/chat', {
        method: 'POST',
        body: JSON.stringify({
          profileId,
          message: `Encontre o próximo horário livre hoje (${today}) ou amanhã (${tomorrow}) com find_free_slots e agende um bloco de ${t.estimatedMinutes} minutos para a tarefa "${t.title}".`,
        }),
      });
      setScheduleMsg(res.assistantMessage.content);
      onDataMutated();
    } catch (err) {
      setScheduleMsg(err instanceof Error ? err.message : 'Erro ao agendar tarefa.');
    } finally {
      setSchedulingId(null);
    }
  }

  async function handleCreateNote(e: FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    await apiFetch('/notes', {
      method: 'POST',
      body: JSON.stringify({
        profileId,
        title: noteTitle.trim(),
        content: noteContent.trim(),
        confidentiality: noteConf,
      }),
    });
    setNoteTitle('');
    setNoteContent('');
    await loadAll();
    onDataMutated();
  }

  async function toggleNotePin(n: NoteItem) {
    await apiFetch(`/notes/${n.id}`, {
      method: 'PUT',
      body: JSON.stringify({ pinned: !n.pinned }),
    });
    await loadAll();
  }

  async function deleteNote(id: string) {
    await apiFetch(`/notes/${id}`, { method: 'DELETE' });
    await loadAll();
    onDataMutated();
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">Notas & Tarefas</h1>
          <p className="text-xs text-zinc-500">{profileId === 'work' ? 'Trabalho' : 'Pessoal'}</p>
        </div>

        <div className="bg-[#111318] border border-white/[0.06] rounded-xl p-0.5 flex text-xs">
          <button
            onClick={() => setSubTab('tasks')}
            className={`px-3.5 py-1.5 rounded-[10px] font-medium cursor-pointer transition ${
              subTab === 'tasks' ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Tarefas ({tasks.filter((t) => t.status !== 'done').length})
          </button>
          <button
            onClick={() => setSubTab('notes')}
            className={`px-3.5 py-1.5 rounded-[10px] font-medium cursor-pointer transition ${
              subTab === 'notes' ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Notas ({notes.length})
          </button>
        </div>
      </div>

      {scheduleMsg && (
        <div className="bg-[#111318] border border-white/[0.08] rounded-2xl p-4 text-xs">
          <MarkdownText content={scheduleMsg} />
        </div>
      )}

      {subTab === 'tasks' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateTask}
            className="bg-[#111318] border border-white/[0.08] rounded-2xl p-2.5 flex flex-wrap md:flex-nowrap items-center gap-2"
          >
            <input
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Nova tarefa..."
              className="flex-1 min-w-[180px] bg-transparent px-3 py-1.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
              className="bg-[#161922] border border-white/[0.08] rounded-xl px-2.5 py-1.5 text-xs text-zinc-300"
            >
              <option value="low">Baixa</option>
              <option value="medium">Média</option>
              <option value="high">Alta</option>
              <option value="urgent">Urgente</option>
            </select>
            <input
              type="number"
              min={5}
              max={480}
              value={taskMinutes}
              onChange={(e) => setTaskMinutes(Number(e.target.value))}
              className="w-16 bg-[#161922] border border-white/[0.08] rounded-xl px-2.5 py-1.5 text-xs text-white"
              title="Duração (min)"
            />
            <select
              value={taskConf}
              onChange={(e) => setTaskConf(e.target.value as ConfidentialityLevel)}
              className="bg-[#161922] border border-white/[0.08] rounded-xl px-2.5 py-1.5 text-xs text-zinc-300"
            >
              <option value="normal">Normal</option>
              <option value="local_only">Local</option>
            </select>
            <button
              type="submit"
              className="py-1.5 px-3.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar
            </button>
          </form>

          <div className="bg-[#111318] border border-white/[0.06] rounded-2xl divide-y divide-white/[0.05]">
            {tasks.length === 0 ? (
              <p className="text-xs text-zinc-500 py-10 text-center">Nenhuma tarefa cadastrada.</p>
            ) : (
              tasks.map((t) => (
                <div key={t.id} className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={t.status === 'done'}
                      onChange={() => toggleTask(t)}
                      className="mt-1 w-4 h-4 accent-white cursor-pointer"
                    />
                    <div>
                      <div className={`text-sm ${t.status === 'done' ? 'line-through text-zinc-500' : 'text-zinc-100'}`}>
                        {t.title}
                      </div>
                      <div className="text-[11px] text-zinc-500 flex items-center gap-2 mt-0.5">
                        <span>{t.estimatedMinutes} min</span>
                        <span>· {t.priority}</span>
                        {t.confidentiality === 'local_only' && (
                          <span className="inline-flex items-center gap-0.5 text-zinc-400">
                            <Lock className="w-2.5 h-2.5" /> Local
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    {t.status !== 'done' && t.confidentiality !== 'local_only' && (
                      <button
                        onClick={() => aiScheduleTask(t)}
                        disabled={schedulingId === t.id}
                        className="px-2.5 py-1 rounded-lg bg-[#161922] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3 text-indigo-400" />
                        {schedulingId === t.id ? 'Agendando...' : 'Agendar'}
                      </button>
                    )}
                    <button
                      onClick={() => deleteTask(t.id)}
                      className="p-1.5 text-zinc-600 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={noteQuery}
              onChange={(e) => setNoteQuery(e.target.value)}
              placeholder="Buscar em notas..."
              className="w-full bg-[#111318] border border-white/[0.06] rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/20"
            />
          </div>

          <form onSubmit={handleCreateNote} className="bg-[#111318] border border-white/[0.08] rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Título da nota..."
                className="flex-1 bg-[#161922] border border-white/[0.08] rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
              <select
                value={noteConf}
                onChange={(e) => setNoteConf(e.target.value as ConfidentialityLevel)}
                className="bg-[#161922] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-zinc-300"
              >
                <option value="normal">Normal</option>
                <option value="restricted">Restrito</option>
                <option value="local_only">100% Local</option>
              </select>
            </div>
            <textarea
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              rows={3}
              placeholder="Escreva anotações ou ideias..."
              className="w-full bg-[#161922] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Salvar nota
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {notes.map((n) => (
              <div key={n.id} className="bg-[#111318] border border-white/[0.06] rounded-2xl p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-medium text-white">{n.title}</h4>
                    {n.confidentiality === 'local_only' && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-zinc-400 mt-0.5">
                        <Lock className="w-2.5 h-2.5" /> Local
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => toggleNotePin(n)}
                      className={`p-1 rounded cursor-pointer ${n.pinned ? 'text-amber-400' : 'text-zinc-600 hover:text-zinc-300'}`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteNote(n.id)} className="p-1 text-zinc-600 hover:text-rose-400 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-zinc-400 whitespace-pre-wrap leading-relaxed">{n.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
