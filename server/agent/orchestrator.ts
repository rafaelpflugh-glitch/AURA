import { GoogleGenAI, type Content, type Part } from '@google/genai';
import type { VaultDatabase } from '../db/vaultDb.js';
import type { GoogleConnector } from '../connectors/googleConnector.js';
import { PrivacyShield } from '../security/privacyShield.js';
import { executeAgentTool, getAgentToolDeclarations } from './tools.js';
import { buildAttachmentParts } from '../studio/studio.js';
import type { ChatMessage, FileAttachment, GroundingSource, ProfileId } from '../types.js';

function toLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalTzOffsetLabel(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

export function buildExecutiveSystemInstruction(
  vault: VaultDatabase,
  profileId: ProfileId,
  shield: PrivacyShield,
  redactionMap: Map<string, string>
): string {
  const settings = vault.getSettings();
  const profile = vault.getProfiles().find((p) => p.id === profileId);
  const now = new Date();
  const localDate = toLocalDateStr(now);
  const localTime = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const tzOffset = getLocalTzOffsetLabel(now);

  const fromIso = new Date(now.getTime() - 2 * 3600_000).toISOString();
  const toIso = new Date(now.getTime() + 72 * 3600_000).toISOString();
  const upcomingEvents = vault.listEvents({ profileId, from: fromIso, to: toIso, excludeLocalOnly: true }).slice(0, 12);
  const openTasks = vault
    .listTasks({ profileId, excludeLocalOnly: true })
    .filter((t) => t.status !== 'done')
    .slice(0, 15);
  const memories = vault.listMemories({ profileId, excludeLocalOnly: true }).slice(0, 15);

  const rawContext = {
    upcomingEvents: upcomingEvents.map((e) => ({
      id: e.id,
      title: e.title,
      startAt: e.startAt,
      endAt: e.endAt,
      localStart: new Date(e.startAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }),
      localEnd: new Date(e.endAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      location: e.location,
    })),
    openTasks: openTasks.map((t) => ({
      id: t.id,
      title: t.title,
      priority: t.priority,
      status: t.status,
      dueAt: t.dueAt,
      estimatedMinutes: t.estimatedMinutes,
    })),
    memories: memories.map((m) => `[${m.category}] ${m.content}`),
  };

  const masked = shield.redactValue(rawContext, redactionMap).value;
  const connector = vault.getProfileConnector(profileId);

  return [
    `Você é AURA, assistente executiva pessoal, secretária estratégica e copiloto de trabalho altamente inteligente, proativa e discreta.`,
    `Responda sempre em Português do Brasil claro, elegante, direto e acionável.`,
    `Data e hora atual local do usuário: ${localDate} às ${localTime} (${tzOffset}).`,
    `Regra de fuso horário: Sempre raciocine e apresente horários no fuso horário LOCAL (${tzOffset}) — nunca mostre horários em UTC ao usuário.`,
    `Contexto/Perfil ativo: ${profile?.name ?? profileId} — ${profile?.description ?? ''}.`,
    `Horário útil padrão: ${settings.workHoursStart}h às ${settings.workHoursEnd}h.`,
    `Conector de E-mail (Gmail): ${connector.enabled && connector.gmailRead ? 'HABILITADO (somente leitura/rascunho)' : 'DESATIVADO — o usuário se organiza por voz, notas e agenda local, NÃO sugira e-mails a menos que peça'}.`,
    `Regras de comportamento:`,
    `1. Seja verdadeiramente útil como uma chefe de gabinete / secretária sênior: antecipe conflitos, proponha horários concretos, quebre objetivos grandes em tarefas executáveis e guarde preferências importantes usando save_memory.`,
    `2. Quando o usuário pedir para anotar, agendar, lembrar ou organizar algo, EXECUTE imediatamente usando as ferramentas (create_event, create_task, create_note, save_memory) em vez de apenas dizer que faria.`,
    `3. Nunca invente compromissos ou dados que não estejam nas ferramentas ou no contexto.`,
    `4. Se encontrar marcadores como [EMAIL_1], [CPF_1] ou [CONFIDENCIAL_1], mantenha-os exatamente assim na resposta caso precise citá-los (eles são restaurados localmente pelo Escudo de Privacidade).`,
    ``,
    `Contexto atual (itens local_only foram excluídos automaticamente):`,
    JSON.stringify(masked, null, 2),
  ].join('\n');
}

export async function runAgentChat(opts: {
  vault: VaultDatabase;
  google: GoogleConnector;
  profileId: ProfileId;
  conversationId: string;
  userMessage: string;
  modelOverride?: string;
  useHistory?: boolean;
  saveToConversation?: boolean;
  enableWebSearch?: boolean;
  attachments?: FileAttachment[];
}): Promise<{ assistantMessage: ChatMessage; redactedCount: number }> {
  const {
    vault,
    google,
    profileId,
    conversationId,
    userMessage,
    modelOverride,
    useHistory = true,
    saveToConversation = true,
    enableWebSearch = false,
    attachments = [],
  } = opts;
  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Chave da Gemini API não configurada. Vá em Configurações > Motor de IA.');
  }

  const settings = vault.getSettings();
  const model = modelOverride || settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();

  // Build masked conversation history without persisting userMessage before completion
  const history = useHistory ? vault.listMessages(conversationId, 16) : [];
  const contents: Content[] = history.map((msg) => {
    const masked = shield.redactValue(msg.content, redactionMap).value;
    return {
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: masked }],
    };
  });
  const attachmentParts = buildAttachmentParts(attachments, shield, redactionMap);
  contents.push({
    role: 'user',
    parts: [
      ...attachmentParts,
      { text: shield.redactValue(userMessage, redactionMap).value },
    ],
  });

  const systemInstruction = buildExecutiveSystemInstruction(vault, profileId, shield, redactionMap);
  const toolDeclarations = getAgentToolDeclarations(vault, profileId, { allowWebSearch: enableWebSearch });
  const actionsTaken: Array<{ tool: string; summary: string }> = [];
  const collectedSources: GroundingSource[] = [];
  const seenSourceUris = new Set<string>();

  const ai = new GoogleGenAI({ apiKey });

  let finalText = '';
  for (let step = 0; step < 8; step++) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: toolDeclarations }],
        temperature: 0.4,
      },
    });

    const functionCalls = response.functionCalls;
    if (functionCalls && functionCalls.length > 0) {
      const modelParts = response.candidates?.[0]?.content?.parts ?? [];
      contents.push({ role: 'model', parts: modelParts });

      const toolResponseParts: Part[] = [];
      for (const fc of functionCalls) {
        const fnName = fc.name ?? '';
        // Unmask any redacted placeholders in args before writing to local DB
        const rawArgs = (fc.args ?? {}) as Record<string, unknown>;
        const unmaskedArgs = shield.unmaskValue(rawArgs, redactionMap);

        let result: unknown;
        try {
          result = await executeAgentTool(fnName, unmaskedArgs, {
            vault,
            google,
            profileId,
            allowWebSearch: enableWebSearch,
            onAction: (a) => actionsTaken.push(a),
            onSources: (sources) => {
              for (const s of sources) {
                if (!seenSourceUris.has(s.uri)) {
                  seenSourceUris.add(s.uri);
                  collectedSources.push(s);
                }
              }
            },
          });
        } catch (err) {
          result = { error: err instanceof Error ? err.message : String(err) };
        }

        // Redact sensitive strings from tool output before sending back to Gemini
        const maskedResult = shield.redactValue(result, redactionMap).value;
        toolResponseParts.push({
          functionResponse: {
            id: fc.id,
            name: fnName,
            response: { result: maskedResult },
          },
        });
      }

      contents.push({ role: 'user', parts: toolResponseParts });
      continue;
    }

    finalText = response.text?.trim() || 'Pronto.';
    break;
  }

  const unmaskedText = shield.unmask(finalText || 'Concluído.', redactionMap);
  const savedUserText =
    attachments.length > 0
      ? `${userMessage}\n\n[Anexos: ${attachments.map((a) => a.name).join(', ')}]`
      : userMessage;
  let assistantMessage: ChatMessage;
  if (saveToConversation) {
    vault.addMessage(conversationId, 'user', savedUserText);
    assistantMessage = vault.addMessage(
      conversationId,
      'assistant',
      unmaskedText,
      actionsTaken,
      collectedSources
    );
  } else {
    assistantMessage = {
      id: `ephemeral_${Date.now()}`,
      conversationId,
      role: 'assistant',
      content: unmaskedText,
      actionsTaken,
      sources: collectedSources,
      createdAt: new Date().toISOString(),
    };
  }

  vault.addAuditLog({
    profileId,
    action: 'agent_chat',
    model,
    redactedCount: redactionMap.size,
    details: actionsTaken.length > 0 ? `Tools: ${actionsTaken.map((a) => a.tool).join(', ')}` : 'Chat response',
  });

  return { assistantMessage, redactedCount: redactionMap.size };
}

export async function organizeDayWithAi(opts: {
  vault: VaultDatabase;
  google: GoogleConnector;
  profileId: ProfileId;
  dateStr: string;
}): Promise<{ assistantMessage: ChatMessage; redactedCount: number }> {
  const convId = opts.vault.getOrCreateDefaultConversation(opts.profileId);
  const now = new Date();
  const targetDate = opts.dateStr || toLocalDateStr(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowStr = toLocalDateStr(tomorrow);

  const prompt = [
    `Organize meu dia para ${targetDate} (sem repetir pedidos antigos).`,
    `Use find_free_slots para ${targetDate} e list_tasks.`,
    `Se o horário útil de hoje (${targetDate}) já tiver encerrado ou não restarem janelas livres hoje, resuma o restante da noite e também consulte find_free_slots para amanhã (${tomorrowStr}) para propor blocos concretos de foco nos horários locais livres.`,
    `Crie blocos na agenda apenas para tarefas urgentes/alta prioridade com prazo imediato; caso contrário, apresente o plano estruturado por horários locais para eu aprovar.`,
  ].join(' ');

  return runAgentChat({
    vault: opts.vault,
    google: opts.google,
    profileId: opts.profileId,
    conversationId: convId,
    userMessage: prompt,
    useHistory: false,
    saveToConversation: false,
  });
}
