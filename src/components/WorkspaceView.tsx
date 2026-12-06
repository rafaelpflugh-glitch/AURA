import { useEffect, useState, type FormEvent } from 'react';
import { CheckSquare, FileText, Plus, Trash2, Lock, Sparkles, Search, Pin } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ConfidentialityLevel, NoteItem, ProfileId, TaskItem, TaskPriority } from '../types';

interface WorkspaceViewProps {
  profileId: ProfileId;
  onDataMutated: () => void;
}

export function WorkspaceView({ profileId, onDataMutated }: WorkspaceViewProps) {
  const [subTab, setSubTab] = useState<'tasks' | 'notes'>('tasks');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);

  // Task form
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskMinutes, setTaskMinutes] = useState(30);
  const [taskConf, setTaskConf] = useState<ConfidentialityLevel>('normal');

  // Note form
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
      const today = new Date().toISOString().slice(0, 10);
      const res = await apiFetch<{ assistantMessage: { content: string } }>('/chat', {
        method: 'POST',
        body: JSON.stringify({
          profileId,
          message: `Encontre o próximo horário livre hoje (${today}) ou amanhã com find_free_slots e agende um bloco de ${t.estimatedMinutes} minutos para a tarefa "${t.title}".`,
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
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex bg-[#111622] border border-white/10 rounded-xl p-1">
          <button
            onClick={() => setSubTab('tasks')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'tasks' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <CheckSquare className="w-4 h-4" /> Tarefas ({tasks.filter((t) => t.status !== 'done').length})
          </button>
          <button
            onClick={() => setSubTab('notes')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'notes' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4" /> Notas ({notes.length})
          </button>
        </div>
      </div>

      {scheduleMsg && (
        <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-400/30 text-xs text-slate-200 whitespace-pre-wrap">
          {scheduleMsg}
        </div>
      )}

      {subTab === 'tasks' ? (
        <div className="space-y-4">
          <form onSubmit={handleCreateTask} className="bg-[#111622] border border-white/10 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <input
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Nova tarefa..."
              className="md:col-span-5 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
              className="md:col-span-2 bg-[#090B10] border border-white/10 rounded-xl px-2.5 py-2 text-xs text-slate-200"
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
              className="md:col-span-1 bg-[#090B10] border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white"
              title="Duração estimada (min)"
            />
            <select
              value={taskConf}
              onChange={(e) => setTaskConf(e.target.value as ConfidentialityLevel)}
              className="md:col-span-2 bg-[#090B10] border border-white/10 rounded-xl px-2.5 py-2 text-xs text-slate-200"
            >
              <option value="normal">Normal</option>
              <option value="local_only">Local-Only</option>
            </select>
            <button
              type="submit"
              className="md:col-span-2 py-2 px-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Adicionar
            </button>
          </form>

          <div className="space-y-2">
            {tasks.map((t) => (
              <div
                key={t.id}
                className="bg-[#111622] border border-white/8 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={t.status === 'done'}
                    onChange={() => toggleTask(t)}
                    className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer"
                  />
                  <div>
                    <div className={`text-sm font-medium ${t.status === 'done' ? 'line-through text-slate-500' : 'text-white'}`}>
                      {t.title}
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                      <span>{t.estimatedMinutes} min</span>
                      <span>• Prioridade: {t.priority}</span>
                      {t.confidentiality === 'local_only' && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-300">
                          <Lock className="w-3 h-3" /> Local-Only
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
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[11px] flex items-center gap-1 hover:bg-cyan-500/25 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      {schedulingId === t.id ? 'Agendando...' : 'Agendar com IA'}
                    </button>
                  )}
                  <button
                    onClick={() => deleteTask(t.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={noteQuery}
              onChange={(e) => setNoteQuery(e.target.value)}
              placeholder="Buscar em notas..."
              className="w-full bg-[#111622] border border-white/10 rounded-xl pl-10 pr-4 py-2 text-xs text-white"
            />
          </div>

          <form onSubmit={handleCreateNote} className="bg-[#111622] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Título da nota..."
                className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white"
              />
              <select
                value={noteConf}
                onChange={(e) => setNoteConf(e.target.value as ConfidentialityLevel)}
                className="bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200"
              >
                <option value="normal">Normal</option>
                <option value="restricted">Restrito (Redação na IA)</option>
                <option value="local_only">100% Local (Nunca sai do dispositivo)</option>
              </select>
            </div>
            <textarea
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              rows={3}
              placeholder="Escreva anotações, ideias, atas ou segredos operacionais..."
              className="w-full bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Salvar Nota Criptografada
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {notes.map((n) => (
              <div key={n.id} className="bg-[#111622] border border-white/8 rounded-2xl p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-white">{n.title}</h4>
                    {n.confidentiality === 'local_only' && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300 mt-0.5">
                        <Lock className="w-3 h-3" /> Local-Only (Invisível à IA)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => toggleNotePin(n)}
                      className={`p-1 rounded cursor-pointer ${n.pinned ? 'text-amber-400' : 'text-slate-500 hover:text-slate-300'}`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => deleteNote(n.id)} className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">{n.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
