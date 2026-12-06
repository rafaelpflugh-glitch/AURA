import { useEffect, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Lightbulb,
  Sparkles,
  Paperclip,
  X,
  Trash2,
  Printer,
  ThumbsUp,
  CheckCircle2,
  LayoutGrid,
  Grid2X2,
  Plus,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { ACCEPTED_UPLOAD_TYPES, readFilesAsAttachments } from '../lib/files';
import {
  BarChartWidget,
  DonutChartWidget,
  exportDashboardToPrintHtml,
  KpiWidget,
  LineChartWidget,
  TableWidget,
  TimelineWidget,
} from './DashboardWidgets';
import type {
  BrainstormBoard,
  BrainstormIdea,
  ConfidentialityLevel,
  FileAttachment,
  ProfileId,
  VisualDashboard,
} from '../types';

interface StudioViewProps {
  profileId: ProfileId;
  initialSubTab?: 'dashboards' | 'brainstorms';
  onDataMutated: () => void;
}

const DASHBOARD_PRESETS = [
  'Resumo executivo da semana: compromissos, tarefas e decisões',
  'Comparativo de oportunidades, viabilidade e ROI para novos produtos digitais',
  'Painel de gargalos: tarefas atrasadas, prioridades e carga de tempo',
  'Analisar arquivo anexado e montar indicadores e gráficos',
];

const BRAINSTORM_PRESETS = [
  'Novos produtos digitais B2B/SaaS aproveitando nossa base e expertise atual',
  'Modelos de receita recorrente, assinaturas e monetização digital',
  'MVPs enxutos de alto impacto para validar com clientes em 30 dias',
];

export function StudioView({ profileId, initialSubTab = 'dashboards', onDataMutated }: StudioViewProps) {
  const [subTab, setSubTab] = useState<'dashboards' | 'brainstorms'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Dashboards state
  const [dashboards, setDashboards] = useState<VisualDashboard[]>([]);
  const [selectedDash, setSelectedDash] = useState<VisualDashboard | null>(null);
  const [dashPrompt, setDashPrompt] = useState('');
  const [dashFiles, setDashFiles] = useState<FileAttachment[]>([]);
  const [dashConf, setDashConf] = useState<ConfidentialityLevel>('normal');
  const [dashBusy, setDashBusy] = useState(false);

  // Brainstorming state
  const [boards, setBoards] = useState<BrainstormBoard[]>([]);
  const [selectedBoard, setSelectedBoard] = useState<BrainstormBoard | null>(null);
  const [brainTopic, setBrainTopic] = useState('');
  const [brainGoal, setBrainGoal] = useState('');
  const [brainFiles, setBrainFiles] = useState<FileAttachment[]>([]);
  const [brainConf, setBrainConf] = useState<ConfidentialityLevel>('normal');
  const [brainBusy, setBrainBusy] = useState(false);
  const [brainViewMode, setBrainViewMode] = useState<'cards' | 'matrix'>('cards');
  const [expandPrompt, setExpandPrompt] = useState('');

  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    const [dRes, bRes] = await Promise.all([
      apiFetch<{ dashboards: VisualDashboard[] }>(`/dashboards?profile=${profileId}`),
      apiFetch<{ brainstorms: BrainstormBoard[] }>(`/brainstorms?profile=${profileId}`),
    ]);
    setDashboards(dRes.dashboards);
    setSelectedDash((prev) =>
      prev ? dRes.dashboards.find((d) => d.id === prev.id) || dRes.dashboards[0] || null : dRes.dashboards[0] || null
    );
    setBoards(bRes.brainstorms);
    setSelectedBoard((prev) =>
      prev ? bRes.brainstorms.find((b) => b.id === prev.id) || bRes.brainstorms[0] || null : bRes.brainstorms[0] || null
    );
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  async function handleGenerateDashboard(e?: FormEvent, overridePrompt?: string) {
    e?.preventDefault();
    const prompt = (overridePrompt ?? dashPrompt).trim();
    if (!prompt || dashBusy) return;
    setError(null);
    setDashBusy(true);
    try {
      const res = await apiFetch<{ dashboard: VisualDashboard }>('/dashboards/generate', {
        method: 'POST',
        body: JSON.stringify({
          profileId,
          prompt,
          attachments: dashFiles,
          confidentiality: dashConf,
        }),
      });
      setDashboards((prev) => [res.dashboard, ...prev]);
      setSelectedDash(res.dashboard);
      setDashPrompt('');
      setDashFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar painel.');
    } finally {
      setDashBusy(false);
    }
  }

  async function handleDeleteDashboard(id: string) {
    await apiFetch(`/dashboards/${id}`, { method: 'DELETE' });
    setDashboards((prev) => prev.filter((d) => d.id !== id));
    if (selectedDash?.id === id) setSelectedDash(null);
  }

  async function handleGenerateBrainstorm(e?: FormEvent, overrideTopic?: string) {
    e?.preventDefault();
    const topic = (overrideTopic ?? brainTopic).trim();
    if (!topic || brainBusy) return;
    setError(null);
    setBrainBusy(true);
    try {
      const res = await apiFetch<{ board: BrainstormBoard }>('/brainstorms/generate', {
        method: 'POST',
        body: JSON.stringify({
          profileId,
          topic,
          goal: brainGoal.trim(),
          attachments: brainFiles,
          confidentiality: brainConf,
        }),
      });
      setBoards((prev) => [res.board, ...prev]);
      setSelectedBoard(res.board);
      setBrainTopic('');
      setBrainGoal('');
      setBrainFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar brainstorming.');
    } finally {
      setBrainBusy(false);
    }
  }

  async function handleExpandBrainstorm(e: FormEvent) {
    e.preventDefault();
    if (!selectedBoard || !expandPrompt.trim() || brainBusy) return;
    setError(null);
    setBrainBusy(true);
    try {
      const res = await apiFetch<{ board: BrainstormBoard }>(`/brainstorms/${selectedBoard.id}/expand`, {
        method: 'POST',
        body: JSON.stringify({ instruction: expandPrompt.trim() }),
      });
      setSelectedBoard(res.board);
      setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)));
      setExpandPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao expandir ideias.');
    } finally {
      setBrainBusy(false);
    }
  }

  async function updateIdea(ideaId: string, patch: Partial<BrainstormIdea>) {
    if (!selectedBoard) return;
    const updatedIdeas = selectedBoard.ideas.map((i) => (i.id === ideaId ? { ...i, ...patch } : i));
    const res = await apiFetch<{ board: BrainstormBoard }>(`/brainstorms/${selectedBoard.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ideas: updatedIdeas }),
    });
    setSelectedBoard(res.board);
    setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)));
  }

  async function convertIdeaToTask(ideaId: string) {
    if (!selectedBoard) return;
    const res = await apiFetch<{ board: BrainstormBoard }>(`/brainstorms/${selectedBoard.id}/to-task`, {
      method: 'POST',
      body: JSON.stringify({ ideaId }),
    });
    setSelectedBoard(res.board);
    setBoards((prev) => prev.map((b) => (b.id === res.board.id ? res.board : b)));
    onDataMutated();
  }

  async function handleDeleteBoard(id: string) {
    await apiFetch(`/brainstorms/${id}`, { method: 'DELETE' });
    setBoards((prev) => prev.filter((b) => b.id !== id));
    if (selectedBoard?.id === id) setSelectedBoard(null);
  }

  const impactBadge = (val: string) =>
    val === 'high'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : val === 'medium'
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
        : 'bg-slate-700/50 text-slate-300 border-white/10';

  const matrixBuckets = (ideas: BrainstormIdea[]) => ({
    quickWins: ideas.filter((i) => i.impact === 'high' && i.effort === 'low'),
    strategic: ideas.filter((i) => i.impact === 'high' && i.effort !== 'low'),
    fillIns: ideas.filter((i) => i.impact !== 'high' && i.effort === 'low'),
    rethink: ideas.filter((i) => i.impact !== 'high' && i.effort !== 'low'),
  });

  return (
    <div className="space-y-5">
      {/* Header + Subtab Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-400" /> Estúdio de Inteligência AURA
          </h1>
          <p className="text-xs text-slate-400">
            Gere painéis visuais a partir de dados/arquivos e organize sessões de brainstorming com matriz de impacto.
          </p>
        </div>

        <div className="flex bg-[#111622] border border-white/10 rounded-xl p-1 self-start">
          <button
            onClick={() => setSubTab('dashboards')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'dashboards' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <BarChart3 className="w-4 h-4" /> Painéis Visuais ({dashboards.length})
          </button>
          <button
            onClick={() => setSubTab('brainstorms')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              subTab === 'brainstorms' ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Lightbulb className="w-4 h-4" /> Brainstorming ({boards.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {subTab === 'dashboards' ? (
        <div className="space-y-5">
          {/* Generator Bar */}
          <form onSubmit={(e) => handleGenerateDashboard(e)} className="bg-[#111622] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col md:flex-row gap-2">
              <input
                value={dashPrompt}
                onChange={(e) => setDashPrompt(e.target.value)}
                placeholder="Descreva o painel que deseja gerar (ex: 'Mostre progresso de tarefas, reuniões e prioridades da semana')..."
                className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50"
              />
              <label className="px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-white/10 text-xs text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer shrink-0">
                <Paperclip className="w-4 h-4 text-cyan-400" />
                <span>Anexar CSV/PDF</span>
                <input
                  type="file"
                  multiple
                  accept={ACCEPTED_UPLOAD_TYPES}
                  className="hidden"
                  onChange={async (e) => {
                    try {
                      const added = await readFilesAsAttachments(e.target.files);
                      setDashFiles((prev) => [...prev, ...added].slice(0, 4));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Erro ao ler arquivo.');
                    }
                    e.target.value = '';
                  }}
                />
              </label>
              <select
                value={dashConf}
                onChange={(e) => setDashConf(e.target.value as ConfidentialityLevel)}
                className="bg-[#090B10] border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200"
              >
                <option value="normal">Normal</option>
                <option value="restricted">Restrito</option>
              </select>
              <button
                type="submit"
                disabled={dashBusy || !dashPrompt.trim()}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Sparkles className="w-4 h-4" />
                {dashBusy ? 'Gerando...' : 'Gerar Painel'}
              </button>
            </div>

            {dashFiles.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {dashFiles.map((f, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 text-xs">
                    {f.name}
                    <button type="button" onClick={() => setDashFiles((p) => p.filter((_, i) => i !== idx))} className="cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {DASHBOARD_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleGenerateDashboard(undefined, p)}
                  className="px-2.5 py-1 rounded-lg bg-[#090B10] border border-white/8 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </form>

          {/* Saved Dashboards + Renderer */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-3 bg-[#111622] border border-white/8 rounded-2xl p-3.5 space-y-2 h-fit">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
                Painéis Salvos
              </h3>
              {dashboards.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">Nenhum painel gerado ainda.</p>
              ) : (
                dashboards.map((d) => (
                  <div
                    key={d.id}
                    onClick={() => setSelectedDash(d)}
                    className={`p-3 rounded-xl border cursor-pointer flex items-start justify-between gap-2 ${
                      selectedDash?.id === d.id
                        ? 'bg-indigo-500/15 border-indigo-400/40'
                        : 'bg-[#090B10] border-white/8 hover:border-white/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{d.title}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {d.widgets.length} widgets · {new Date(d.createdAt).toLocaleDateString('pt-BR')}
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteDashboard(d.id);
                      }}
                      className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="lg:col-span-9 space-y-4">
              {!selectedDash ? (
                <div className="bg-[#111622] border border-white/8 rounded-2xl p-12 text-center text-xs text-slate-500">
                  Peça para a AURA gerar um painel acima ou anexe um CSV/PDF para visualizar indicadores e gráficos.
                </div>
              ) : (
                <div className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-white">{selectedDash.title}</h2>
                      <p className="text-xs text-slate-400">{selectedDash.subtitle}</p>
                    </div>
                    <button
                      onClick={() => exportDashboardToPrintHtml(selectedDash)}
                      className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer self-start"
                    >
                      <Printer className="w-3.5 h-3.5" /> Exportar PDF / Imprimir
                    </button>
                  </div>

                  {selectedDash.summary && (
                    <div className="p-3.5 rounded-xl bg-[#090B10] border-l-4 border-cyan-400 text-xs text-slate-200 leading-relaxed">
                      {selectedDash.summary}
                    </div>
                  )}

                  {/* KPI Row */}
                  {selectedDash.widgets.some((w) => w.type === 'kpi') && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {selectedDash.widgets
                        .filter((w): w is Extract<typeof w, { type: 'kpi' }> => w.type === 'kpi')
                        .map((w) => (
                          <KpiWidget key={w.id} widget={w} />
                        ))}
                    </div>
                  )}

                  {/* Chart & Table Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {selectedDash.widgets
                      .filter((w) => w.type !== 'kpi')
                      .map((w) => {
                        if (w.type === 'bar') return <BarChartWidget key={w.id} widget={w} />;
                        if (w.type === 'line') return <LineChartWidget key={w.id} widget={w} />;
                        if (w.type === 'donut') return <DonutChartWidget key={w.id} widget={w} />;
                        if (w.type === 'timeline') return <TimelineWidget key={w.id} widget={w} />;
                        if (w.type === 'table') {
                          return (
                            <div key={w.id} className="md:col-span-2">
                              <TableWidget widget={w} />
                            </div>
                          );
                        }
                        return null;
                      })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Brainstorm Generator */}
          <form onSubmit={(e) => handleGenerateBrainstorm(e)} className="bg-[#111622] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <input
                value={brainTopic}
                onChange={(e) => setBrainTopic(e.target.value)}
                placeholder="Tema do brainstorming (ex: 'Como reduzir custos operacionais em 20%')..."
                className="md:col-span-5 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
              />
              <input
                value={brainGoal}
                onChange={(e) => setBrainGoal(e.target.value)}
                placeholder="Objetivo ou restrição (opcional)..."
                className="md:col-span-3 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500"
              />
              <label className="md:col-span-2 px-3 py-2.5 rounded-xl bg-[#090B10] border border-white/10 text-xs text-slate-300 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer">
                <Paperclip className="w-3.5 h-3.5 text-cyan-400" /> Anexar
                <input
                  type="file"
                  multiple
                  accept={ACCEPTED_UPLOAD_TYPES}
                  className="hidden"
                  onChange={async (e) => {
                    try {
                      const added = await readFilesAsAttachments(e.target.files);
                      setBrainFiles((prev) => [...prev, ...added].slice(0, 4));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Erro ao ler arquivo.');
                    }
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="submit"
                disabled={brainBusy || !brainTopic.trim()}
                className="md:col-span-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Lightbulb className="w-4 h-4" />
                {brainBusy ? 'Criando...' : 'Gerar Ideias'}
              </button>
            </div>

            {brainFiles.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {brainFiles.map((f, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 text-xs">
                    {f.name}
                    <button type="button" onClick={() => setBrainFiles((p) => p.filter((_, i) => i !== idx))} className="cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {BRAINSTORM_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleGenerateBrainstorm(undefined, p)}
                  className="px-2.5 py-1 rounded-lg bg-[#090B10] border border-white/8 hover:border-cyan-500/40 text-[11px] text-slate-300 cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </form>

          {/* Saved Boards + Active Board */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-3 bg-[#111622] border border-white/8 rounded-2xl p-3.5 space-y-2 h-fit">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Quadros
                </h3>
                <select
                  value={brainConf}
                  onChange={(e) => setBrainConf(e.target.value as ConfidentialityLevel)}
                  className="bg-[#090B10] border border-white/10 rounded-lg px-2 py-1 text-[10px] text-slate-300"
                >
                  <option value="normal">Normal</option>
                  <option value="restricted">Restrito</option>
                </select>
              </div>
              {boards.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">Nenhum brainstorming salvo.</p>
              ) : (
                boards.map((b) => (
                  <div
                    key={b.id}
                    onClick={() => setSelectedBoard(b)}
                    className={`p-3 rounded-xl border cursor-pointer flex items-start justify-between gap-2 ${
                      selectedBoard?.id === b.id
                        ? 'bg-indigo-500/15 border-indigo-400/40'
                        : 'bg-[#090B10] border-white/8 hover:border-white/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{b.title}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{b.ideas.length} ideias</div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteBoard(b.id);
                      }}
                      className="text-slate-500 hover:text-rose-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="lg:col-span-9 space-y-4">
              {!selectedBoard ? (
                <div className="bg-[#111622] border border-white/8 rounded-2xl p-12 text-center text-xs text-slate-500">
                  Inicie um brainstorming acima para comparar ideias, prós/contras e matriz Impacto × Esforço.
                </div>
              ) : (
                <div className="bg-[#111622] border border-white/10 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-white">{selectedBoard.title}</h2>
                      {selectedBoard.summary && (
                        <p className="text-xs text-slate-400 mt-0.5">{selectedBoard.summary}</p>
                      )}
                    </div>
                    <div className="flex bg-[#090B10] border border-white/10 rounded-xl p-1 text-xs self-start">
                      <button
                        onClick={() => setBrainViewMode('cards')}
                        className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer ${
                          brainViewMode === 'cards' ? 'bg-indigo-500/20 text-indigo-300' : 'text-slate-400'
                        }`}
                      >
                        <LayoutGrid className="w-3.5 h-3.5" /> Cards
                      </button>
                      <button
                        onClick={() => setBrainViewMode('matrix')}
                        className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer ${
                          brainViewMode === 'matrix' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                        }`}
                      >
                        <Grid2X2 className="w-3.5 h-3.5" /> Matriz 2×2
                      </button>
                    </div>
                  </div>

                  {/* Expand Bar */}
                  <form onSubmit={handleExpandBrainstorm} className="flex gap-2">
                    <input
                      value={expandPrompt}
                      onChange={(e) => setExpandPrompt(e.target.value)}
                      placeholder="Pedir mais ideias focadas em algo (ex: 'Ideias de baixo custo usando IA')..."
                      className="flex-1 bg-[#090B10] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={brainBusy || !expandPrompt.trim()}
                      className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-white font-medium flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Aprofundar
                    </button>
                  </form>

                  {brainViewMode === 'cards' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {selectedBoard.ideas.map((idea) => (
                        <div key={idea.id} className="bg-[#090B10] border border-white/8 rounded-2xl p-4 space-y-2.5 flex flex-col justify-between">
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300">
                                {idea.category}
                              </span>
                              <div className="flex items-center gap-1 text-[10px]">
                                <span className={`px-2 py-0.5 rounded border ${impactBadge(idea.impact)}`}>
                                  Impacto: {idea.impact}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-white/5 text-slate-300">
                                  Esforço: {idea.effort}
                                </span>
                              </div>
                            </div>

                            <h4 className="text-sm font-semibold text-white">{idea.title}</h4>
                            <p className="text-xs text-slate-300 leading-relaxed">{idea.description}</p>

                            <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                              <div className="space-y-0.5">
                                <span className="text-emerald-400 font-semibold">Prós</span>
                                {idea.pros.map((p, i) => (
                                  <div key={i} className="text-slate-400">+ {p}</div>
                                ))}
                              </div>
                              <div className="space-y-0.5">
                                <span className="text-rose-400 font-semibold">Contras</span>
                                {idea.cons.map((c, i) => (
                                  <div key={i} className="text-slate-400">- {c}</div>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => updateIdea(idea.id, { votes: idea.votes + 1 })}
                                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer"
                              >
                                <ThumbsUp className="w-3 h-3 text-cyan-400" /> {idea.votes}
                              </button>
                              <select
                                value={idea.status}
                                onChange={(e) =>
                                  updateIdea(idea.id, { status: e.target.value as BrainstormIdea['status'] })
                                }
                                className="bg-[#111622] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-slate-200"
                              >
                                <option value="idea">Ideia</option>
                                <option value="shortlisted">Selecionada</option>
                                <option value="approved">Aprovada</option>
                                <option value="discarded">Descartada</option>
                              </select>
                            </div>

                            <button
                              onClick={() => convertIdeaToTask(idea.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Virar Tarefa
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    (() => {
                      const b = matrixBuckets(selectedBoard.ideas);
                      const quadrants = [
                        { title: 'Ganhos Rápidos (Alto Impacto · Baixo Esforço)', items: b.quickWins, cls: 'border-emerald-500/30 bg-emerald-500/5' },
                        { title: 'Projetos Estratégicos (Alto Impacto · Médio/Alto Esforço)', items: b.strategic, cls: 'border-cyan-500/30 bg-cyan-500/5' },
                        { title: 'Preenchimento (Baixo/Médio Impacto · Baixo Esforço)', items: b.fillIns, cls: 'border-indigo-500/30 bg-indigo-500/5' },
                        { title: 'Avaliar / Baixa Prioridade', items: b.rethink, cls: 'border-white/10 bg-[#090B10]' },
                      ];
                      return (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {quadrants.map((q) => (
                            <div key={q.title} className={`rounded-2xl border p-4 space-y-2 ${q.cls}`}>
                              <h4 className="text-xs font-semibold text-white">{q.title}</h4>
                              {q.items.length === 0 ? (
                                <p className="text-[11px] text-slate-500">Nenhuma ideia neste quadrante.</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {q.items.map((item) => (
                                    <div key={item.id} className="p-2.5 rounded-xl bg-[#090B10]/80 border border-white/8 flex items-center justify-between gap-2 text-xs">
                                      <span className="text-slate-200">{item.title}</span>
                                      <button
                                        onClick={() => convertIdeaToTask(item.id)}
                                        className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 shrink-0 cursor-pointer"
                                      >
                                        + Tarefa
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })()
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
