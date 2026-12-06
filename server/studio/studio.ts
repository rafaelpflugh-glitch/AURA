import crypto from 'node:crypto';
import { GoogleGenAI, Type, type Part } from '@google/genai';
import type { VaultDatabase } from '../db/vaultDb.js';
import { PrivacyShield } from '../security/privacyShield.js';
import type {
  BrainstormBoard,
  BrainstormIdea,
  ConfidentialityLevel,
  DashboardWidget,
  FileAttachment,
  GroundingSource,
  ProfileId,
  VisualDashboard,
} from '../types.js';

function isTextAttachment(att: FileAttachment): boolean {
  const mt = (att.mimeType || '').toLowerCase();
  const name = (att.name || '').toLowerCase();
  return (
    mt.startsWith('text/') ||
    mt === 'application/json' ||
    mt === 'application/csv' ||
    mt === 'application/vnd.ms-excel' ||
    name.endsWith('.csv') ||
    name.endsWith('.tsv') ||
    name.endsWith('.txt') ||
    name.endsWith('.md') ||
    name.endsWith('.json') ||
    name.endsWith('.log')
  );
}

export function buildAttachmentParts(
  attachments: FileAttachment[],
  shield: PrivacyShield,
  redactionMap: Map<string, string>
): Part[] {
  const parts: Part[] = [];
  for (const att of attachments) {
    if (!att.dataBase64) continue;
    if (isTextAttachment(att)) {
      const rawText = Buffer.from(att.dataBase64, 'base64').toString('utf8').slice(0, 120_000);
      const masked = shield.redactValue(rawText, redactionMap).value;
      parts.push({
        text: `--- Arquivo anexado: ${att.name} (${att.mimeType || 'text/plain'}) ---\n${masked}\n--- Fim do arquivo ---`,
      });
    } else {
      parts.push({
        inlineData: {
          data: att.dataBase64,
          mimeType: att.mimeType || 'application/octet-stream',
        },
      });
      parts.push({
        text: `(Arquivo multimodal anexado: ${att.name})`,
      });
    }
  }
  return parts;
}

export async function runWebResearch(opts: {
  vault: VaultDatabase;
  profileId: ProfileId;
  query: string;
}): Promise<{ summary: string; sources: GroundingSource[] }> {
  const { vault, profileId, query } = opts;
  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Configure sua chave Gemini API em Ajustes para pesquisar na web.');
  }

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();
  const maskedQuery = shield.redactValue(query, redactionMap).value;

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: maskedQuery,
    config: {
      systemInstruction:
        'Você é uma analista de pesquisa executiva. Pesquise dados atualizados usando Google Search e responda em Português do Brasil com números claros, datas e síntese objetiva.',
      tools: [{ googleSearch: {} }],
      temperature: 0.2,
    },
  });

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seenUris = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seenUris.has(uri)) continue;
    seenUris.add(uri);
    sources.push({
      title: chunk.web?.title?.trim() || uri,
      uri,
    });
  }

  const summary = shield.unmask(response.text?.trim() || 'Sem resultados encontrados.', redactionMap);

  vault.addAuditLog({
    profileId,
    action: 'web_research',
    model,
    redactedCount: redactionMap.size,
    details: `Query (${sources.length} fontes)`,
  });

  return { summary, sources };
}

function buildVaultSnapshot(vault: VaultDatabase, profileId: ProfileId, meetingId?: string): unknown {
  const events = vault.listEvents({ profileId, excludeLocalOnly: true }).slice(0, 20);
  const tasks = vault.listTasks({ profileId, excludeLocalOnly: true }).slice(0, 30);
  const meetings = meetingId
    ? (() => {
        const m = vault.getMeetingById(meetingId);
        if (!m) throw new Error('Reunião não encontrada.');
        if (m.confidentiality === 'local_only') {
          throw new Error('Reunião marcada como Local-Only: bloqueada para envio à nuvem.');
        }
        return [m];
      })()
    : vault.listMeetings({ profileId, excludeLocalOnly: true }).slice(0, 6);

  return {
    events: events.map((e) => ({
      title: e.title,
      startAt: e.startAt,
      endAt: e.endAt,
    })),
    tasks: tasks.map((t) => ({
      title: t.title,
      status: t.status,
      priority: t.priority,
      estimatedMinutes: t.estimatedMinutes,
      dueAt: t.dueAt,
    })),
    meetings: meetings.map((m) => ({
      title: m.title,
      startedAt: m.startedAt,
      meetingLens: m.postData?.meetingLens ?? 'general',
      participants: m.postData?.participants ?? [],
      topics: m.postData?.topics ?? [],
      resolutions: m.postData?.resolutions ?? [],
      ideas: m.postData?.ideas ?? [],
      risks: m.postData?.risks ?? [],
      decisions: m.decisions,
      detectedActions: m.detectedActions.map((a) => ({
        type: a.type,
        title: a.title,
        owner: a.owner,
        priority: a.priority,
        applied: a.applied,
      })),
      executiveSummary: m.executiveSummary,
      transcriptSnippet: m.transcript.slice(-20).map((s) => `${s.speaker}: ${s.text}`),
    })),
  };
}

interface RawBrainstormResponse {
  title: string;
  summary: string;
  ideas: Array<{
    title: string;
    description: string;
    category: string;
    impact: string;
    effort: string;
    pros: string[];
    cons: string[];
  }>;
}

function normalizeLevel(raw: string, allowed: string[], fallback: string): string {
  const lower = (raw || '').toLowerCase().trim();
  return allowed.includes(lower) ? lower : fallback;
}

export async function generateBrainstormBoard(opts: {
  vault: VaultDatabase;
  profileId: ProfileId;
  topic: string;
  goal?: string;
  meetingId?: string;
  attachments?: FileAttachment[];
  confidentiality?: ConfidentialityLevel;
}): Promise<BrainstormBoard> {
  const { vault, profileId, topic, goal = '', meetingId, attachments = [], confidentiality = 'normal' } = opts;
  if (confidentiality === 'local_only') {
    throw new Error('Quadros em modo Local-Only não são enviados à nuvem.');
  }

  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Configure sua chave Gemini API em Ajustes para gerar brainstorming.');
  }

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();

  const snapshot = buildVaultSnapshot(vault, profileId, meetingId);
  const maskedSnapshot = shield.redactValue(snapshot, redactionMap).value;
  const maskedTopic = shield.redactValue(topic, redactionMap).value;
  const maskedGoal = shield.redactValue(goal, redactionMap).value;

  const promptText = [
    `Você é uma facilitadora estratégica de Brainstorming executivo.`,
    `Crie um quadro rico com 6 a 8 ideias práticas, criativas e bem avaliadas em Português do Brasil.`,
    `Tema: ${maskedTopic}`,
    maskedGoal ? `Objetivo / Restrição: ${maskedGoal}` : '',
    `Para cada ideia, classifique impact (high | medium | low), effort (low | medium | high), category curta, 2 prós e 2 contras objetivos.`,
    `\nContexto do cofre/reunião:\n${JSON.stringify(maskedSnapshot, null, 2)}`,
  ]
    .filter(Boolean)
    .join('\n');

  const parts: Part[] = [...buildAttachmentParts(attachments, shield, redactionMap), { text: promptText }];
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          summary: { type: Type.STRING },
          ideas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                category: { type: Type.STRING },
                impact: { type: Type.STRING },
                effort: { type: Type.STRING },
                pros: { type: Type.ARRAY, items: { type: Type.STRING } },
                cons: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['title', 'description', 'category', 'impact', 'effort', 'pros', 'cons'],
            },
          },
        },
        required: ['title', 'summary', 'ideas'],
      },
      temperature: 0.65,
    },
  });

  const parsed = JSON.parse(response.text || '{}') as RawBrainstormResponse;
  const ideas: BrainstormIdea[] = (parsed.ideas || []).map((idea) => ({
    id: `idea_${crypto.randomUUID().slice(0, 8)}`,
    title: shield.unmask(idea.title || 'Ideia', redactionMap),
    description: shield.unmask(idea.description || '', redactionMap),
    category: shield.unmask(idea.category || 'Geral', redactionMap),
    impact: normalizeLevel(idea.impact, ['high', 'medium', 'low'], 'medium') as BrainstormIdea['impact'],
    effort: normalizeLevel(idea.effort, ['low', 'medium', 'high'], 'medium') as BrainstormIdea['effort'],
    pros: (idea.pros || []).map((p) => shield.unmask(p, redactionMap)),
    cons: (idea.cons || []).map((c) => shield.unmask(c, redactionMap)),
    status: 'idea',
    votes: 0,
  }));

  const board = vault.createBrainstorm({
    profileId,
    title: shield.unmask(parsed.title || topic, redactionMap),
    goal,
    summary: shield.unmask(parsed.summary || '', redactionMap),
    ideas,
    confidentiality,
  });

  vault.addAuditLog({
    profileId,
    action: 'brainstorm_generate',
    model,
    redactedCount: redactionMap.size,
    details: `Board: ${board.title} (${ideas.length} ideias)`,
  });

  return board;
}

export async function expandBrainstormBoard(opts: {
  vault: VaultDatabase;
  boardId: string;
  instruction: string;
}): Promise<BrainstormBoard> {
  const { vault, boardId, instruction } = opts;
  const existing = vault.getBrainstormById(boardId);
  if (!existing) throw new Error('Quadro de brainstorming não encontrado.');
  if (existing.confidentiality === 'local_only') {
    throw new Error('Quadro Local-Only bloqueado para IA na nuvem.');
  }

  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) throw new Error('Configure sua chave Gemini API em Ajustes.');

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();

  const existingTitles = existing.ideas.map((i) => i.title);
  const prompt = [
    `Adicione de 3 a 5 NOVAS ideias ao quadro "${shield.redactValue(existing.title, redactionMap).value}".`,
    `Objetivo: ${shield.redactValue(existing.goal, redactionMap).value}`,
    `Direcionamento extra do usuário: ${shield.redactValue(instruction, redactionMap).value}`,
    `Não repita nenhuma destas ideias existentes: ${JSON.stringify(shield.redactValue(existingTitles, redactionMap).value)}`,
  ].join('\n');

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          ideas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                category: { type: Type.STRING },
                impact: { type: Type.STRING },
                effort: { type: Type.STRING },
                pros: { type: Type.ARRAY, items: { type: Type.STRING } },
                cons: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['title', 'description', 'category', 'impact', 'effort', 'pros', 'cons'],
            },
          },
        },
        required: ['ideas'],
      },
      temperature: 0.7,
    },
  });

  const parsed = JSON.parse(response.text || '{}') as { ideas?: RawBrainstormResponse['ideas'] };
  const added: BrainstormIdea[] = (parsed.ideas || []).map((idea) => ({
    id: `idea_${crypto.randomUUID().slice(0, 8)}`,
    title: shield.unmask(idea.title || 'Nova ideia', redactionMap),
    description: shield.unmask(idea.description || '', redactionMap),
    category: shield.unmask(idea.category || 'Geral', redactionMap),
    impact: normalizeLevel(idea.impact, ['high', 'medium', 'low'], 'medium') as BrainstormIdea['impact'],
    effort: normalizeLevel(idea.effort, ['low', 'medium', 'high'], 'medium') as BrainstormIdea['effort'],
    pros: (idea.pros || []).map((p) => shield.unmask(p, redactionMap)),
    cons: (idea.cons || []).map((c) => shield.unmask(c, redactionMap)),
    status: 'idea',
    votes: 0,
  }));

  const updated = vault.updateBrainstorm(boardId, {
    ideas: [...existing.ideas, ...added],
  })!;

  vault.addAuditLog({
    profileId: existing.profileId,
    action: 'brainstorm_expand',
    model,
    redactedCount: redactionMap.size,
    details: `+${added.length} ideias em ${existing.title}`,
  });

  return updated;
}

interface RawDashboardResponse {
  title: string;
  subtitle: string;
  summary: string;
  widgets: Array<{
    type: string;
    title: string;
    value?: string;
    delta?: string;
    tone?: string;
    chartItems?: Array<{ label: string; value: number; unit?: string }>;
    columns?: string[];
    rows?: string[][];
    timelineItems?: Array<{ date: string; title: string; status: string }>;
  }>;
}

export async function generateVisualDashboard(opts: {
  vault: VaultDatabase;
  profileId: ProfileId;
  prompt: string;
  meetingId?: string;
  attachments?: FileAttachment[];
  confidentiality?: ConfidentialityLevel;
}): Promise<VisualDashboard> {
  const { vault, profileId, prompt, meetingId, attachments = [], confidentiality = 'normal' } = opts;
  if (confidentiality === 'local_only') {
    throw new Error('Painéis Local-Only não são enviados à nuvem.');
  }

  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Configure sua chave Gemini API em Ajustes para gerar painéis.');
  }

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();

  const snapshot = buildVaultSnapshot(vault, profileId, meetingId);
  const maskedSnapshot = shield.redactValue(snapshot, redactionMap).value;
  const maskedPrompt = shield.redactValue(prompt, redactionMap).value;

  const instructionText = [
    `Você é um especialista em Business Intelligence e Visualização Executiva.`,
    `Gere um painel visual rico e fiel aos dados fornecidos (e/ou arquivos anexados) em Português do Brasil.`,
    `Pedido do usuário: ${maskedPrompt}`,
    `Regras dos widgets:`,
    `- Crie entre 4 e 7 widgets variados combinando: kpi (2 a 4 indicadores no topo), bar, line, donut, table e/ou timeline.`,
    `- Para kpi: preencha value, delta opcional e tone (cyan | indigo | emerald | amber | rose).`,
    `- Para bar, line e donut: preencha chartItems com { label, value (numérico), unit opcional }.`,
    `- Para table: preencha columns e rows (matriz de strings).`,
    `- Para timeline: preencha timelineItems com { date, title, status (done | active | planned) }.`,
    `- Use apenas dados reais do contexto/arquivos; quando fizer projeção ou estimativa, deixe claro no subtitle ou summary.`,
    `\nDados atuais do usuário:\n${JSON.stringify(maskedSnapshot, null, 2)}`,
  ].join('\n');

  const parts: Part[] = [...buildAttachmentParts(attachments, shield, redactionMap), { text: instructionText }];
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          summary: { type: Type.STRING },
          widgets: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                title: { type: Type.STRING },
                value: { type: Type.STRING },
                delta: { type: Type.STRING },
                tone: { type: Type.STRING },
                chartItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.NUMBER },
                      unit: { type: Type.STRING },
                    },
                    required: ['label', 'value'],
                  },
                },
                columns: { type: Type.ARRAY, items: { type: Type.STRING } },
                rows: {
                  type: Type.ARRAY,
                  items: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                timelineItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      date: { type: Type.STRING },
                      title: { type: Type.STRING },
                      status: { type: Type.STRING },
                    },
                    required: ['date', 'title', 'status'],
                  },
                },
              },
              required: ['type', 'title'],
            },
          },
        },
        required: ['title', 'subtitle', 'summary', 'widgets'],
      },
      temperature: 0.25,
    },
  });

  const parsed = JSON.parse(response.text || '{}') as RawDashboardResponse;
  const widgets: DashboardWidget[] = [];

  for (const w of parsed.widgets || []) {
    const id = `w_${crypto.randomUUID().slice(0, 8)}`;
    const kind = (w.type || '').toLowerCase().trim();
    const wTitle = shield.unmask(w.title || 'Indicador', redactionMap);

    if (kind === 'kpi') {
      widgets.push({
        id,
        type: 'kpi',
        title: wTitle,
        value: shield.unmask(w.value || '—', redactionMap),
        delta: w.delta ? shield.unmask(w.delta, redactionMap) : undefined,
        tone: normalizeLevel(w.tone || '', ['cyan', 'indigo', 'emerald', 'amber', 'rose'], 'cyan') as
          | 'cyan'
          | 'indigo'
          | 'emerald'
          | 'amber'
          | 'rose',
      });
    } else if (kind === 'bar' && (w.chartItems?.length ?? 0) > 0) {
      widgets.push({
        id,
        type: 'bar',
        title: wTitle,
        items: (w.chartItems || []).map((it) => ({
          label: shield.unmask(it.label, redactionMap),
          value: Number(it.value) || 0,
          unit: it.unit ? shield.unmask(it.unit, redactionMap) : undefined,
        })),
      });
    } else if (kind === 'line' && (w.chartItems?.length ?? 0) > 0) {
      widgets.push({
        id,
        type: 'line',
        title: wTitle,
        items: (w.chartItems || []).map((it) => ({
          label: shield.unmask(it.label, redactionMap),
          value: Number(it.value) || 0,
        })),
      });
    } else if (kind === 'donut' && (w.chartItems?.length ?? 0) > 0) {
      widgets.push({
        id,
        type: 'donut',
        title: wTitle,
        items: (w.chartItems || []).map((it) => ({
          label: shield.unmask(it.label, redactionMap),
          value: Number(it.value) || 0,
        })),
      });
    } else if (kind === 'table' && (w.columns?.length ?? 0) > 0) {
      widgets.push({
        id,
        type: 'table',
        title: wTitle,
        columns: (w.columns || []).map((c) => shield.unmask(c, redactionMap)),
        rows: (w.rows || []).map((row) => row.map((cell) => shield.unmask(cell, redactionMap))),
      });
    } else if (kind === 'timeline' && (w.timelineItems?.length ?? 0) > 0) {
      widgets.push({
        id,
        type: 'timeline',
        title: wTitle,
        items: (w.timelineItems || []).map((it) => ({
          date: shield.unmask(it.date, redactionMap),
          title: shield.unmask(it.title, redactionMap),
          status: normalizeLevel(it.status, ['done', 'active', 'planned'], 'planned') as
            | 'done'
            | 'active'
            | 'planned',
        })),
      });
    }
  }

  const dashboard = vault.createDashboard({
    profileId,
    title: shield.unmask(parsed.title || 'Painel Executivo', redactionMap),
    subtitle: shield.unmask(parsed.subtitle || '', redactionMap),
    summary: shield.unmask(parsed.summary || '', redactionMap),
    widgets,
    confidentiality,
  });

  vault.addAuditLog({
    profileId,
    action: 'dashboard_generate',
    model,
    redactedCount: redactionMap.size,
    details: `Dashboard: ${dashboard.title} (${widgets.length} widgets)`,
  });

  return dashboard;
}
