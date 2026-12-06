import { Type, type FunctionDeclaration } from '@google/genai';
import type { VaultDatabase } from '../db/vaultDb.js';
import type { GoogleConnector } from '../connectors/googleConnector.js';
import {
  generateBrainstormBoard,
  generateVisualDashboard,
  runWebResearch,
} from '../studio/studio.js';
import type {
  ConfidentialityLevel,
  GroundingSource,
  ProfileId,
  TaskPriority,
  TaskStatus,
} from '../types.js';

export interface ToolContext {
  vault: VaultDatabase;
  google: GoogleConnector;
  profileId: ProfileId;
  allowWebSearch?: boolean;
  onAction?: (action: { tool: string; summary: string }) => void;
  onSources?: (sources: GroundingSource[]) => void;
}

export function getAgentToolDeclarations(
  vault: VaultDatabase,
  profileId: ProfileId,
  options?: { allowWebSearch?: boolean }
): FunctionDeclaration[] {
  const baseTools: FunctionDeclaration[] = [
    {
      name: 'list_events',
      description: 'Lista compromissos da agenda local dentro de um intervalo de datas.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          fromIso: { type: Type.STRING, description: 'Data/hora inicial em ISO 8601 (opcional)' },
          toIso: { type: Type.STRING, description: 'Data/hora final em ISO 8601 (opcional)' },
        },
      },
    },
    {
      name: 'find_free_slots',
      description: 'Encontra horários livres na agenda para uma data específica (YYYY-MM-DD).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: 'Data no formato YYYY-MM-DD' },
          durationMinutes: { type: Type.NUMBER, description: 'Duração desejada em minutos (padrão 30)' },
        },
        required: ['date'],
      },
    },
    {
      name: 'create_event',
      description: 'Cria um novo compromisso na agenda, verificando conflitos de horário automaticamente.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Título do compromisso' },
          startAt: { type: Type.STRING, description: 'Início em ISO 8601 com fuso horário local' },
          endAt: { type: Type.STRING, description: 'Término em ISO 8601 com fuso horário local' },
          description: { type: Type.STRING, description: 'Descrição ou pauta opcional' },
          location: { type: Type.STRING, description: 'Local ou link da reunião' },
          attendees: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Lista de participantes' },
          confidentiality: { type: Type.STRING, description: 'normal ou restricted' },
        },
        required: ['title', 'startAt', 'endAt'],
      },
    },
    {
      name: 'update_event',
      description: 'Atualiza horário, título, local ou descrição de um compromisso existente.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          eventId: { type: Type.STRING, description: 'ID do evento (prefixo evt_)' },
          title: { type: Type.STRING },
          startAt: { type: Type.STRING },
          endAt: { type: Type.STRING },
          description: { type: Type.STRING },
          location: { type: Type.STRING },
        },
        required: ['eventId'],
      },
    },
    {
      name: 'delete_event',
      description: 'Remove um compromisso da agenda pelo ID.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          eventId: { type: Type.STRING, description: 'ID do evento' },
        },
        required: ['eventId'],
      },
    },
    {
      name: 'list_tasks',
      description: 'Lista tarefas do usuário filtradas por status (todo, in_progress, done).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          status: { type: Type.STRING, description: 'Opcional: todo, in_progress ou done' },
        },
      },
    },
    {
      name: 'create_task',
      description: 'Cria uma nova tarefa com prioridade, prazo e estimativa de tempo.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Título claro e acionável da tarefa' },
          description: { type: Type.STRING, description: 'Detalhes ou subtarefas' },
          priority: { type: Type.STRING, description: 'low, medium, high ou urgent' },
          dueAt: { type: Type.STRING, description: 'Prazo opcional em ISO 8601' },
          estimatedMinutes: { type: Type.NUMBER, description: 'Tempo estimado em minutos' },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['title'],
      },
    },
    {
      name: 'update_task',
      description: 'Atualiza status, prioridade, prazo ou título de uma tarefa.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          taskId: { type: Type.STRING },
          title: { type: Type.STRING },
          status: { type: Type.STRING, description: 'todo, in_progress ou done' },
          priority: { type: Type.STRING, description: 'low, medium, high ou urgent' },
          dueAt: { type: Type.STRING },
        },
        required: ['taskId'],
      },
    },
    {
      name: 'complete_task',
      description: 'Marca uma tarefa como concluída (done).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          taskId: { type: Type.STRING },
        },
        required: ['taskId'],
      },
    },
    {
      name: 'create_note',
      description: 'Cria uma anotação estruturada no caderno do usuário.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          content: { type: Type.STRING, description: 'Conteúdo em Markdown' },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          pinned: { type: Type.BOOLEAN },
        },
        required: ['title', 'content'],
      },
    },
    {
      name: 'search_notes',
      description: 'Busca anotações do usuário por palavra-chave.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING },
        },
      },
    },
    {
      name: 'list_meetings',
      description: 'Lista reuniões gravadas recentemente com status e resumo executivo.',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    },
    {
      name: 'get_meeting_summary',
      description: 'Obtém ata executiva, decisões e transcrição de uma reunião específica.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          meetingId: { type: Type.STRING },
        },
        required: ['meetingId'],
      },
    },
    {
      name: 'save_memory',
      description: 'Salva uma preferência, fato importante, pessoa ou contexto duradouro do usuário na memória de longo prazo.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, description: 'Ex: preference, project, contact, routine' },
          content: { type: Type.STRING, description: 'Informação concisa a lembrar' },
        },
        required: ['category', 'content'],
      },
    },
    {
      name: 'search_memory',
      description: 'Consulta memórias salvas do usuário.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING },
        },
      },
    },
    {
      name: 'create_brainstorm',
      description: 'Gera e salva um quadro estruturado de Brainstorming com 6 a 8 ideias avaliadas (impacto, esforço, prós e contras).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          topic: { type: Type.STRING, description: 'Tema central do brainstorming' },
          goal: { type: Type.STRING, description: 'Objetivo ou restrição opcional' },
          meetingId: { type: Type.STRING, description: 'ID de reunião opcional para contextualizar' },
        },
        required: ['topic'],
      },
    },
    {
      name: 'create_visual_dashboard',
      description: 'Gera e salva um painel visual executivo com KPIs, gráficos de barras/linhas/pizza, tabela e linha do tempo na aba Estúdio.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          prompt: { type: Type.STRING, description: 'O que o painel deve analisar e visualizar' },
          meetingId: { type: Type.STRING, description: 'ID de reunião opcional para focar no painel' },
        },
        required: ['prompt'],
      },
    },
  ];

  if (options?.allowWebSearch) {
    baseTools.push({
      name: 'research_web',
      description: 'Pesquisa dados atualizados na internet via Google Search e retorna síntese com fontes.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Consulta de pesquisa clara e objetiva' },
        },
        required: ['query'],
      },
    });
  }

  // Expose email tools ONLY if explicitly enabled for the active profile
  const connector = vault.getProfileConnector(profileId);
  if (connector.enabled && connector.gmailRead) {
    baseTools.push({
      name: 'list_emails',
      description: 'Lista e-mails recentes do Gmail conectado (somente leitura).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING, description: 'Filtro estilo Gmail, ex: is:unread, from:chefe' },
          maxResults: { type: Type.NUMBER, description: 'Máximo de e-mails (até 10)' },
        },
      },
    });
  }
  if (connector.enabled && connector.gmailDraft) {
    baseTools.push({
      name: 'create_email_draft',
      description: 'Cria um RASCUNHO de e-mail no Gmail (nunca envia automaticamente).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          to: { type: Type.STRING },
          subject: { type: Type.STRING },
          body: { type: Type.STRING },
        },
        required: ['to', 'subject', 'body'],
      },
    });
  }

  return baseTools;
}

export async function executeAgentTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolContext
): Promise<unknown> {
  const { vault, google, profileId, onAction } = ctx;
  const settings = vault.getSettings();
  const report = (summary: string) => onAction?.({ tool: name, summary });

  switch (name) {
    case 'list_events': {
      const events = vault.listEvents({
        profileId,
        from: typeof rawArgs.fromIso === 'string' ? rawArgs.fromIso : undefined,
        to: typeof rawArgs.toIso === 'string' ? rawArgs.toIso : undefined,
        excludeLocalOnly: true,
      });
      return { events: events.slice(0, 30) };
    }

    case 'find_free_slots': {
      const now = new Date();
      const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const date = String(rawArgs.date || todayLocal);
      const duration = Number(rawArgs.durationMinutes || 30);
      const isToday = date === todayLocal;
      const rawSlots = vault.findFreeSlots(
        profileId,
        date,
        duration,
        settings.workHoursStart,
        settings.workHoursEnd,
        isToday ? now.getTime() : undefined
      );
      const slots = rawSlots.map((s) => ({
        startAt: s.startAt,
        endAt: s.endAt,
        localStart: new Date(s.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        localEnd: new Date(s.endAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      }));
      return {
        date,
        durationMinutes: duration,
        workHoursLocal: `${settings.workHoursStart}:00-${settings.workHoursEnd}:00`,
        slots,
        note:
          isToday && slots.length === 0
            ? 'O expediente padrão de hoje já encerrou ou não há mais horários livres hoje.'
            : undefined,
      };
    }

    case 'create_event': {
      const title = String(rawArgs.title || 'Compromisso');
      const startAt = String(rawArgs.startAt);
      const endAt = String(rawArgs.endAt);
      const conflicts = vault.findOverlappingEvents(profileId, startAt, endAt, undefined, true);
      const confLevel: ConfidentialityLevel =
        rawArgs.confidentiality === 'restricted' ? 'restricted' : 'normal';

      const event = vault.createEvent({
        profileId,
        title,
        startAt,
        endAt,
        description: typeof rawArgs.description === 'string' ? rawArgs.description : '',
        location: typeof rawArgs.location === 'string' ? rawArgs.location : '',
        attendees: Array.isArray(rawArgs.attendees) ? rawArgs.attendees.map(String) : [],
        confidentiality: confLevel,
      });

      const connector = vault.getProfileConnector(profileId);
      if (connector.enabled && connector.calendarWrite && settings.googleConnected) {
        try {
          await google.pushEventToGoogle(profileId, event.id);
        } catch {
          // keep local even if remote push fails
        }
      }

      report(`Agenda: "${event.title}"`);
      return {
        created: event,
        conflictWarning:
          conflicts.length > 0
            ? `Atenção: há ${conflicts.length} conflito(s): ${conflicts.map((c) => c.title).join(', ')}`
            : null,
      };
    }

    case 'update_event': {
      const id = String(rawArgs.eventId || '');
      const existing = vault.getEventById(id);
      if (!existing || existing.confidentiality === 'local_only') {
        return { error: 'Evento não encontrado ou bloqueado por sigilo local.' };
      }
      const updated = vault.updateEvent(id, {
        title: typeof rawArgs.title === 'string' ? rawArgs.title : undefined,
        startAt: typeof rawArgs.startAt === 'string' ? rawArgs.startAt : undefined,
        endAt: typeof rawArgs.endAt === 'string' ? rawArgs.endAt : undefined,
        description: typeof rawArgs.description === 'string' ? rawArgs.description : undefined,
        location: typeof rawArgs.location === 'string' ? rawArgs.location : undefined,
      });
      if (updated) report(`Agenda atualizada: "${updated.title}"`);
      return { updated };
    }

    case 'delete_event': {
      const id = String(rawArgs.eventId || '');
      const existing = vault.getEventById(id);
      if (!existing || existing.confidentiality === 'local_only') {
        return { error: 'Evento não encontrado.' };
      }
      const ok = vault.deleteEvent(id);
      if (ok) report(`Evento removido: "${existing.title}"`);
      return { deleted: ok };
    }

    case 'list_tasks': {
      const status = typeof rawArgs.status === 'string' ? (rawArgs.status as TaskStatus) : undefined;
      const tasks = vault.listTasks({ profileId, status, excludeLocalOnly: true });
      return { tasks: tasks.slice(0, 40) };
    }

    case 'create_task': {
      const task = vault.createTask({
        profileId,
        title: String(rawArgs.title || 'Nova tarefa'),
        description: typeof rawArgs.description === 'string' ? rawArgs.description : '',
        priority: (['low', 'medium', 'high', 'urgent'].includes(String(rawArgs.priority))
          ? rawArgs.priority
          : 'medium') as TaskPriority,
        dueAt: typeof rawArgs.dueAt === 'string' ? rawArgs.dueAt : null,
        estimatedMinutes: typeof rawArgs.estimatedMinutes === 'number' ? rawArgs.estimatedMinutes : 30,
        tags: Array.isArray(rawArgs.tags) ? rawArgs.tags.map(String) : [],
      });
      report(`Tarefa criada: "${task.title}"`);
      return { created: task };
    }

    case 'update_task': {
      const id = String(rawArgs.taskId || '');
      const existing = vault.getTaskById(id);
      if (!existing || existing.confidentiality === 'local_only') {
        return { error: 'Tarefa não encontrada ou protegida por sigilo local.' };
      }
      const updated = vault.updateTask(id, {
        title: typeof rawArgs.title === 'string' ? rawArgs.title : undefined,
        status: typeof rawArgs.status === 'string' ? (rawArgs.status as TaskStatus) : undefined,
        priority: typeof rawArgs.priority === 'string' ? (rawArgs.priority as TaskPriority) : undefined,
        dueAt: typeof rawArgs.dueAt === 'string' ? rawArgs.dueAt : undefined,
      });
      if (updated) report(`Tarefa atualizada: "${updated.title}"`);
      return { updated };
    }

    case 'complete_task': {
      const id = String(rawArgs.taskId || '');
      const existing = vault.getTaskById(id);
      if (!existing || existing.confidentiality === 'local_only') {
        return { error: 'Tarefa não encontrada.' };
      }
      const updated = vault.updateTask(id, { status: 'done' });
      if (updated) report(`Tarefa concluída: "${updated.title}"`);
      return { completed: updated };
    }

    case 'create_note': {
      const note = vault.createNote({
        profileId,
        title: String(rawArgs.title || 'Nota'),
        content: String(rawArgs.content || ''),
        tags: Array.isArray(rawArgs.tags) ? rawArgs.tags.map(String) : [],
        pinned: Boolean(rawArgs.pinned),
      });
      report(`Nota salva: "${note.title}"`);
      return { created: note };
    }

    case 'search_notes': {
      const notes = vault.listNotes({
        profileId,
        query: typeof rawArgs.query === 'string' ? rawArgs.query : undefined,
        excludeLocalOnly: true,
      });
      return { notes: notes.slice(0, 15) };
    }

    case 'list_meetings': {
      const meetings = vault.listMeetings({ profileId, excludeLocalOnly: true }).slice(0, 10);
      return {
        meetings: meetings.map((m) => ({
          id: m.id,
          title: m.title,
          status: m.status,
          startedAt: m.startedAt,
          endedAt: m.endedAt,
          decisionsCount: m.decisions.length,
          hasSummary: Boolean(m.executiveSummary),
        })),
      };
    }

    case 'get_meeting_summary': {
      const mtg = vault.getMeetingById(String(rawArgs.meetingId || ''));
      if (!mtg || mtg.confidentiality === 'local_only') {
        return { error: 'Reunião não encontrada ou bloqueada por sigilo local.' };
      }
      return {
        id: mtg.id,
        title: mtg.title,
        startedAt: mtg.startedAt,
        executiveSummary: mtg.executiveSummary,
        decisions: mtg.decisions,
        detectedActions: mtg.detectedActions,
        transcriptSnippet: mtg.transcript.slice(-20),
      };
    }

    case 'save_memory': {
      const mem = vault.saveMemory({
        profileId,
        category: String(rawArgs.category || 'preference'),
        content: String(rawArgs.content || ''),
      });
      report(`Memória salva (${mem.category})`);
      return { saved: mem };
    }

    case 'search_memory': {
      const memories = vault.listMemories({
        profileId,
        query: typeof rawArgs.query === 'string' ? rawArgs.query : undefined,
        excludeLocalOnly: true,
      });
      return { memories: memories.slice(0, 20) };
    }

    case 'list_emails': {
      const emails = await google.listEmails(
        profileId,
        typeof rawArgs.query === 'string' ? rawArgs.query : 'is:unread',
        typeof rawArgs.maxResults === 'number' ? rawArgs.maxResults : 6
      );
      return { emails };
    }

    case 'create_email_draft': {
      const res = await google.createEmailDraft(
        profileId,
        String(rawArgs.to || ''),
        String(rawArgs.subject || ''),
        String(rawArgs.body || '')
      );
      report(`Rascunho de e-mail criado`);
      return res;
    }

    case 'create_brainstorm': {
      const board = await generateBrainstormBoard({
        vault,
        profileId,
        topic: String(rawArgs.topic || 'Brainstorming'),
        goal: typeof rawArgs.goal === 'string' ? rawArgs.goal : '',
        meetingId: typeof rawArgs.meetingId === 'string' ? rawArgs.meetingId : undefined,
      });
      report(`💡 Brainstorming criado: "${board.title}"`);
      return {
        boardId: board.id,
        title: board.title,
        ideasCount: board.ideas.length,
        summary: board.summary,
      };
    }

    case 'create_visual_dashboard': {
      const dashboard = await generateVisualDashboard({
        vault,
        profileId,
        prompt: String(rawArgs.prompt || 'Resumo Executivo'),
        meetingId: typeof rawArgs.meetingId === 'string' ? rawArgs.meetingId : undefined,
      });
      report(`📊 Painel gerado: "${dashboard.title}"`);
      return {
        dashboardId: dashboard.id,
        title: dashboard.title,
        widgetsCount: dashboard.widgets.length,
        summary: dashboard.summary,
      };
    }

    case 'research_web': {
      if (!ctx.allowWebSearch) {
        return { error: 'Pesquisa Web não está ativada nesta conversa.' };
      }
      const result = await runWebResearch({
        vault,
        profileId,
        query: String(rawArgs.query || ''),
      });
      if (result.sources.length > 0) {
        ctx.onSources?.(result.sources);
      }
      report(`🌐 Pesquisa Web concluída (${result.sources.length} fontes)`);
      return result;
    }

    default:
      return { error: `Ferramenta desconhecida: ${name}` };
  }
}
