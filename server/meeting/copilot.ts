import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { VaultDatabase } from '../db/vaultDb.js';
import { PrivacyShield } from '../security/privacyShield.js';
import type {
  CopilotSuggestion,
  DetectedAction,
  MeetingIdea,
  MeetingLens,
  MeetingPostData,
  MeetingRecord,
  MeetingResolution,
  MeetingRisk,
  MeetingTopic,
  TranscriptSegment,
} from '../types.js';

export function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  let cleaned = raw.trim();
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

function getLensPromptGuidance(lens: MeetingLens | undefined): string {
  switch (lens) {
    case 'brainstorm_products':
      return [
        'Lente Especializada Ativa: BRAINSTORMING DE NOVOS PRODUTOS DIGITAIS & NEGÓCIOS DIGITAIS.',
        'Priorize detectar: dores do mercado/ICP, proposta de valor digital, modelos de receita e monetização (SaaS, assinatura, freemium, B2B/B2C, marketplace, diagnóstico pago, API/white-label), hipóteses de MVP enxuto em 30 dias, diferenciais competitivos, viabilidade técnica e riscos comerciais/operacionais.',
      ].join(' ');
    case 'executive':
      return 'Lente Especializada Ativa: REUNIÃO EXECUTIVA. Priorize metas, KPIs, orçamento, aprovações estratégicas, governança, prazos e responsáveis.';
    case 'commercial':
      return 'Lente Especializada Ativa: REUNIÃO COMERCIAL. Priorize necessidades do cliente, objeções, precificação, escopo de proposta e próximos passos de fechamento.';
    default:
      return 'Lente Geral: extraia fatos, decisões, ideias, riscos e próximos passos com clareza executiva.';
  }
}

interface ChunkAnalysisOutput {
  segments: Array<{ speaker: string; text: string }>;
  suggestions: Array<{ category: 'question' | 'insight' | 'alert' | 'suggested_reply'; text: string }>;
  detectedActions: Array<{ type: 'event' | 'task' | 'note'; title: string; details: string; dueAt?: string }>;
}

interface FullTranscriptionOutput {
  participants: string[];
  segments: Array<{ speaker: string; text: string }>;
}

interface FinalSummaryOutput {
  executiveSummaryMarkdown: string;
  participants: string[];
  topics: Array<{ title: string; summary: string; keyPoints: string[] }>;
  resolutions: Array<{
    title: string;
    rationale: string;
    owner: string;
    deadline?: string;
    status?: 'approved' | 'pending' | 'revisit';
  }>;
  ideas: Array<{
    title: string;
    description: string;
    author: string;
    impact?: 'high' | 'medium' | 'low';
  }>;
  risks: Array<{
    description: string;
    severity?: 'high' | 'medium' | 'low';
    mitigation: string;
  }>;
  actionItems: Array<{
    type: 'event' | 'task' | 'note';
    title: string;
    details: string;
    dueAt?: string;
    owner?: string;
    priority?: 'high' | 'medium' | 'low';
  }>;
}

const MAX_INLINE_AUDIO_BYTES = 19 * 1024 * 1024;

export async function analyzeMeetingChunk(opts: {
  vault: VaultDatabase;
  meetingId: string;
  audioBase64?: string;
  mimeType?: string;
  extraText?: string;
}): Promise<{
  meeting: MeetingRecord;
  newSegments: TranscriptSegment[];
  newSuggestions: CopilotSuggestion[];
  newActions: DetectedAction[];
}> {
  const { vault, meetingId, audioBase64, mimeType, extraText } = opts;
  const meeting = vault.getMeetingById(meetingId);
  if (!meeting) {
    throw new Error('Reunião não encontrada.');
  }
  if (meeting.confidentiality === 'local_only') {
    throw new Error('Reunião marcada como Local-Only: análise na nuvem bloqueada por política de sigilo.');
  }

  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Configure sua chave Gemini API para ativar o copiloto.');
  }

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();

  const recentTranscript = meeting.transcript
    .slice(-12)
    .map((s) => `[${s.speaker}]: ${s.text}`)
    .join('\n');
  const maskedContext = shield.redactValue(recentTranscript, redactionMap).value;

  const roomHint =
    meeting.audioSource === 'room_mic'
      ? 'Origem do áudio: Microfone de sala de reuniões presencial com múltiplos participantes ao redor. Atenção extra para separar interlocutores distintos e captar vozes mais distantes.'
      : meeting.audioSource === 'meeting_pc'
        ? 'Origem do áudio: Áudio do sistema/chamada no PC misturado com microfone local.'
        : 'Origem do áudio: Microfone pessoal/celular.';

  const promptText = [
    `Você é AURA, copiloto executiva silenciosa acompanhando a reunião "${meeting.title}".`,
    `Data/hora atual: ${new Date().toISOString()}.`,
    getLensPromptGuidance(meeting.postData?.meetingLens),
    roomHint,
    `Analise o novo trecho de áudio (e/ou texto complementar) em Português do Brasil.`,
    `1. Transcreva fielmente as falas novas identificando o interlocutor quando possível (ex: Participante 1, Você, etc.). Se não houver fala inteligível no trecho, retorne segments vazio.`,
    `2. Gere de 0 a 2 sugestões estratégicas curtas e inteligentes (category: question = pergunta perspicaz para fazer, insight = oportunidade/síntese/modelo de negócio, alert = risco/contradição/prazo irreal, suggested_reply = resposta recomendada).`,
    `3. Extraia eventuais compromissos, tarefas ou notas combinadas (detectedActions).`,
    maskedContext ? `\nContexto recente da reunião:\n${maskedContext}` : '',
    extraText ? `\nTexto adicional capturado:\n${shield.redactValue(extraText, redactionMap).value}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
  if (audioBase64 && mimeType) {
    parts.push({ inlineData: { data: audioBase64, mimeType } });
  }
  parts.push({ text: promptText });

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          segments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speaker: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['speaker', 'text'],
            },
          },
          suggestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['category', 'text'],
            },
          },
          detectedActions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                title: { type: Type.STRING },
                details: { type: Type.STRING },
                dueAt: { type: Type.STRING },
              },
              required: ['type', 'title', 'details'],
            },
          },
        },
        required: ['segments', 'suggestions', 'detectedActions'],
      },
      temperature: 0.25,
    },
  });

  const parsed = safeParseJson<ChunkAnalysisOutput>(response.text, {
    segments: [],
    suggestions: [],
    detectedActions: [],
  });
  const now = new Date().toISOString();

  const newSegments: TranscriptSegment[] = (parsed.segments || [])
    .filter((s) => s.text?.trim())
    .map((s) => ({
      id: `seg_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: now,
      speaker: s.speaker || 'Participante',
      text: shield.unmask(s.text.trim(), redactionMap),
    }));

  const validCats = new Set(['question', 'insight', 'alert', 'suggested_reply']);
  const newSuggestions: CopilotSuggestion[] = (parsed.suggestions || [])
    .filter((s) => s.text?.trim())
    .map((s) => ({
      id: `sug_${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      category: (validCats.has(s.category) ? s.category : 'insight') as CopilotSuggestion['category'],
      text: shield.unmask(s.text.trim(), redactionMap),
    }));

  const validTypes = new Set(['event', 'task', 'note']);
  const newActions: DetectedAction[] = (parsed.detectedActions || [])
    .filter((a) => a.title?.trim())
    .map((a) => ({
      id: `act_${crypto.randomUUID().slice(0, 8)}`,
      type: (validTypes.has(a.type) ? a.type : 'task') as DetectedAction['type'],
      title: shield.unmask(a.title.trim(), redactionMap),
      details: shield.unmask((a.details || '').trim(), redactionMap),
      dueAt: a.dueAt || null,
      applied: false,
    }));

  const updated = vault.updateMeeting(meetingId, {
    transcript: [...meeting.transcript, ...newSegments],
    suggestions: [...meeting.suggestions, ...newSuggestions],
    detectedActions: [...meeting.detectedActions, ...newActions],
  })!;

  vault.addAuditLog({
    profileId: meeting.profileId,
    action: 'meeting_chunk_copilot',
    model,
    redactedCount: redactionMap.size,
    details: `Meeting: ${meeting.title} (+${newSegments.length} segs, +${newSuggestions.length} sugs)`,
  });

  return { meeting: updated, newSegments, newSuggestions, newActions };
}

export async function transcribeFullMeetingAudio(opts: {
  vault: VaultDatabase;
  meetingId: string;
  audioBuffer: Buffer;
  mimeType: string;
}): Promise<{ segments: TranscriptSegment[]; participants: string[]; cleanedCount: number }> {
  const { vault, meetingId, audioBuffer, mimeType } = opts;
  const meeting = vault.getMeetingById(meetingId);
  if (!meeting) throw new Error('Reunião não encontrada.');
  if (meeting.confidentiality === 'local_only') {
    throw new Error('Reunião marcada como Local-Only: transcrição na nuvem bloqueada por política de sigilo.');
  }

  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Configure sua chave Gemini API para transcrever áudio.');
  }

  if (audioBuffer.byteLength === 0) {
    throw new Error('Arquivo de áudio vazio.');
  }
  if (audioBuffer.byteLength > MAX_INLINE_AUDIO_BYTES) {
    throw new Error(
      `Áudio excede o limite de ${(MAX_INLINE_AUDIO_BYTES / (1024 * 1024)).toFixed(0)} MB para transcrição integral direta.`
    );
  }

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();
  const maskedTitle = shield.redactValue(meeting.title, redactionMap).value;

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'audio/webm',
              data: audioBuffer.toString('base64'),
            },
          },
          {
            text: [
              `Transcreva integralmente em Português do Brasil o áudio completo da reunião "${maskedTitle}".`,
              `Regras de alta precisão e tratamento:`,
              `1. Realize diarização consistente de falantes (ex.: "Participante 1", "Participante 2" ou nomes citados no áudio).`,
              `2. Corrija pontuação, remova vícios de preenchimento repetitivos ("hã", "né", "tipo assim", pausas vazias) sem perder conteúdo factual, números, datas, valores ou compromissos.`,
              `3. Ignore ruídos de fundo ou trechos sem fala humana inteligível.`,
              `4. Liste os participantes identificados em "participants".`,
            ].join('\n'),
          },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          participants: { type: Type.ARRAY, items: { type: Type.STRING } },
          segments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speaker: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['speaker', 'text'],
            },
          },
        },
        required: ['participants', 'segments'],
      },
      temperature: 0.1,
    },
  });

  const parsed = safeParseJson<FullTranscriptionOutput>(response.text, {
    participants: [],
    segments: [],
  });
  const rawSegments = Array.isArray(parsed.segments) ? parsed.segments : [];
  const baseTs = Date.now();
  const segments: TranscriptSegment[] = rawSegments
    .filter((s) => s.text && s.text.trim().length > 0)
    .map((s, idx) => ({
      id: `seg_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date(baseTs + idx * 1000).toISOString(),
      speaker: shield.unmask(s.speaker?.trim() || 'Participante', redactionMap),
      text: shield.unmask(s.text.trim(), redactionMap),
    }));

  const participants = Array.from(
    new Set([
      ...(parsed.participants || []).map((p) => shield.unmask(p.trim(), redactionMap)).filter(Boolean),
      ...segments.map((s) => s.speaker).filter(Boolean),
    ])
  );

  vault.addAuditLog({
    profileId: meeting.profileId,
    action: 'meeting_full_transcribe',
    model,
    redactedCount: redactionMap.size,
    details: `Meeting: ${meeting.title} (${segments.length} segments)`,
  });

  return { segments, participants, cleanedCount: segments.length };
}

async function synthesizeStructuredPostMeeting(opts: {
  vault: VaultDatabase;
  meeting: MeetingRecord;
  transcript: TranscriptSegment[];
  knownParticipants: string[];
  processingMode: MeetingPostData['processingMode'];
  customFocus?: string;
}): Promise<{
  executiveSummary: string;
  decisions: string[];
  detectedActions: DetectedAction[];
  postData: MeetingPostData;
}> {
  const { vault, meeting, transcript, knownParticipants, processingMode, customFocus } = opts;
  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Configure sua chave Gemini API para processar a ata pós-reunião.');
  }

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();

  const fullTranscript = transcript.map((s) => `[${s.speaker}]: ${s.text}`).join('\n');
  const maskedTranscript = shield.redactValue(fullTranscript, redactionMap).value;
  const maskedTitle = shield.redactValue(meeting.title, redactionMap).value;
  const maskedParticipants = shield.redactValue(knownParticipants.join(', '), redactionMap).value;
  const maskedFocus = customFocus?.trim()
    ? shield.redactValue(customFocus.trim(), redactionMap).value
    : '';

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: [
              `Você é um secretário executivo sênior. Faça o tratamento e filtragem completa da reunião "${maskedTitle}" em Português do Brasil.`,
              `Data da reunião: ${meeting.startedAt}`,
              getLensPromptGuidance(meeting.postData?.meetingLens),
              maskedParticipants ? `Participantes conhecidos: ${maskedParticipants}` : '',
              maskedFocus ? `Foco especial solicitado pelo usuário: ${maskedFocus}` : '',
              `Produza um resultado rigoroso, factual e acionável:`,
              `1. executiveSummaryMarkdown: Ata Executiva completa em Markdown com seções ## Resumo Executivo, ## Pautas Discutidas, ## Resoluções e Decisões, ## Ideias Levantadas, ## Riscos e Bloqueios, ## Próximos Passos.`,
              `2. participants: lista final de participantes identificados.`,
              `3. topics: blocos temáticos discutidos (title, summary, keyPoints).`,
              `4. resolutions: decisões tomadas (title, rationale, owner, deadline em ISO-8601 ou texto curto ou vazio, status: 'approved' | 'pending' | 'revisit').`,
              `5. ideas: ideias e oportunidades surgidas na discussão (title, description, author, impact: 'high' | 'medium' | 'low').`,
              `6. risks: riscos, dependências ou bloqueios identificados (description, severity: 'high' | 'medium' | 'low', mitigation).`,
              `7. actionItems: próximos passos estruturados com type ('task' | 'event' | 'note'), title, details, dueAt (ISO-8601 se houver prazo explícito, senão vazio), owner, priority ('high' | 'medium' | 'low').`,
              `\nTranscrição tratada:\n${maskedTranscript}`,
            ]
              .filter(Boolean)
              .join('\n'),
          },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummaryMarkdown: { type: Type.STRING },
          participants: { type: Type.ARRAY, items: { type: Type.STRING } },
          topics: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                summary: { type: Type.STRING },
                keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['title', 'summary', 'keyPoints'],
            },
          },
          resolutions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                rationale: { type: Type.STRING },
                owner: { type: Type.STRING },
                deadline: { type: Type.STRING },
                status: { type: Type.STRING },
              },
              required: ['title', 'rationale', 'owner'],
            },
          },
          ideas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                author: { type: Type.STRING },
                impact: { type: Type.STRING },
              },
              required: ['title', 'description', 'author'],
            },
          },
          risks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                description: { type: Type.STRING },
                severity: { type: Type.STRING },
                mitigation: { type: Type.STRING },
              },
              required: ['description', 'mitigation'],
            },
          },
          actionItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                title: { type: Type.STRING },
                details: { type: Type.STRING },
                dueAt: { type: Type.STRING },
                owner: { type: Type.STRING },
                priority: { type: Type.STRING },
              },
              required: ['type', 'title', 'details'],
            },
          },
        },
        required: [
          'executiveSummaryMarkdown',
          'participants',
          'topics',
          'resolutions',
          'ideas',
          'risks',
          'actionItems',
        ],
      },
      temperature: 0.2,
    },
  });

  const parsed = safeParseJson<FinalSummaryOutput>(response.text, {
    executiveSummaryMarkdown: '',
    participants: knownParticipants,
    topics: [],
    resolutions: [],
    ideas: [],
    risks: [],
    actionItems: [],
  });
  const validTypes = new Set(['event', 'task', 'note']);
  const validLevels = new Set(['high', 'medium', 'low']);
  const validResStatuses = new Set(['approved', 'pending', 'revisit']);

  const topics: MeetingTopic[] = (parsed.topics || [])
    .filter((t) => t.title?.trim())
    .map((t) => ({
      id: `top_${crypto.randomUUID().slice(0, 8)}`,
      title: shield.unmask(t.title.trim(), redactionMap),
      summary: shield.unmask((t.summary || '').trim(), redactionMap),
      keyPoints: (t.keyPoints || []).map((k) => shield.unmask(k.trim(), redactionMap)).filter(Boolean),
    }));

  const resolutions: MeetingResolution[] = (parsed.resolutions || [])
    .filter((r) => r.title?.trim())
    .map((r) => ({
      id: `res_${crypto.randomUUID().slice(0, 8)}`,
      title: shield.unmask(r.title.trim(), redactionMap),
      rationale: shield.unmask((r.rationale || '').trim(), redactionMap),
      owner: shield.unmask((r.owner || 'A definir').trim(), redactionMap),
      deadline: r.deadline?.trim() ? shield.unmask(r.deadline.trim(), redactionMap) : null,
      status: (validResStatuses.has(r.status || '') ? r.status : 'approved') as MeetingResolution['status'],
    }));

  const ideas: MeetingIdea[] = (parsed.ideas || [])
    .filter((i) => i.title?.trim())
    .map((i) => ({
      id: `idea_${crypto.randomUUID().slice(0, 8)}`,
      title: shield.unmask(i.title.trim(), redactionMap),
      description: shield.unmask((i.description || '').trim(), redactionMap),
      author: shield.unmask((i.author || 'Equipe').trim(), redactionMap),
      impact: (validLevels.has(i.impact || '') ? i.impact : 'medium') as MeetingIdea['impact'],
    }));

  const risks: MeetingRisk[] = (parsed.risks || [])
    .filter((r) => r.description?.trim())
    .map((r) => ({
      id: `risk_${crypto.randomUUID().slice(0, 8)}`,
      description: shield.unmask(r.description.trim(), redactionMap),
      severity: (validLevels.has(r.severity || '') ? r.severity : 'medium') as MeetingRisk['severity'],
      mitigation: shield.unmask((r.mitigation || '').trim(), redactionMap),
    }));

  const existingTitles = new Set(meeting.detectedActions.map((a) => a.title.trim().toLowerCase()));
  const extraActions: DetectedAction[] = (parsed.actionItems || [])
    .filter((a) => a.title?.trim() && !existingTitles.has(a.title.trim().toLowerCase()))
    .map((a) => ({
      id: `act_${crypto.randomUUID().slice(0, 8)}`,
      type: (validTypes.has(a.type) ? a.type : 'task') as DetectedAction['type'],
      title: shield.unmask(a.title.trim(), redactionMap),
      details: shield.unmask((a.details || '').trim(), redactionMap),
      dueAt: a.dueAt?.trim() ? shield.unmask(a.dueAt.trim(), redactionMap) : null,
      applied: false,
      owner: a.owner?.trim() ? shield.unmask(a.owner.trim(), redactionMap) : undefined,
      priority: (validLevels.has(a.priority || '') ? a.priority : 'medium') as DetectedAction['priority'],
    }));

  const participants = Array.from(
    new Set([
      ...knownParticipants,
      ...(parsed.participants || []).map((p) => shield.unmask(p.trim(), redactionMap)).filter(Boolean),
    ])
  );

  const decisions = resolutions.map((r) =>
    r.owner && r.owner !== 'A definir' ? `${r.title} (Resp.: ${r.owner})` : r.title
  );

  vault.addAuditLog({
    profileId: meeting.profileId,
    action: 'meeting_finalize_ata',
    model,
    redactedCount: redactionMap.size,
    details: `Meeting: ${meeting.title} [${processingMode}]`,
  });

  return {
    executiveSummary: shield.unmask(parsed.executiveSummaryMarkdown || '', redactionMap),
    decisions,
    detectedActions: [...meeting.detectedActions, ...extraActions],
    postData: {
      meetingLens: meeting.postData?.meetingLens ?? 'general',
      participants,
      topics,
      resolutions,
      ideas,
      risks,
      cleanedTranscriptCount: transcript.length,
      lastProcessedAt: new Date().toISOString(),
      processingMode,
    },
  };
}

export async function finalizeMeeting(opts: {
  vault: VaultDatabase;
  meetingId: string;
}): Promise<MeetingRecord> {
  const { vault, meetingId } = opts;
  const meeting = vault.getMeetingById(meetingId);
  if (!meeting) throw new Error('Reunião não encontrada.');

  const endedAt = meeting.endedAt ?? new Date().toISOString();
  const apiKey = vault.getSecret('gemini_api_key');

  if (meeting.confidentiality === 'local_only' || !apiKey) {
    return vault.updateMeeting(meetingId, {
      status: 'completed',
      endedAt,
      executiveSummary:
        meeting.executiveSummary ||
        (meeting.confidentiality === 'local_only'
          ? 'Reunião concluída em modo Local-Only (sem processamento na nuvem).'
          : 'Reunião concluída sem transcrição suficiente para gerar ata automática.'),
    })!;
  }

  let activeTranscript = meeting.transcript;
  let knownParticipants = meeting.postData.participants || [];
  let processingMode: MeetingPostData['processingMode'] = 'live_chunks';

  // Stage 1: If full encrypted audio exists within inline limits, run high-precision full-audio transcription
  if (meeting.hasAudio) {
    const audioBuffer = vault.readEncryptedAudio(meetingId);
    if (audioBuffer && audioBuffer.byteLength > 0 && audioBuffer.byteLength <= MAX_INLINE_AUDIO_BYTES) {
      try {
        const fullResult = await transcribeFullMeetingAudio({
          vault,
          meetingId,
          audioBuffer,
          mimeType: meeting.audioMime || 'audio/webm',
        });
        if (fullResult.segments.length > 0) {
          activeTranscript = fullResult.segments;
          knownParticipants = fullResult.participants;
          processingMode = 'full_audio_high_precision';
        }
      } catch {
        // Fallback to live chunks transcript if full audio transcription fails
      }
    }
  }

  if (activeTranscript.length === 0) {
    return vault.updateMeeting(meetingId, {
      status: 'completed',
      endedAt,
      executiveSummary:
        meeting.executiveSummary ||
        'Reunião concluída sem fala suficiente detectada no áudio para gerar ata automática.',
    })!;
  }

  // Stage 2: Structured synthesis (Ata Executiva, Resoluções, Ideias, Riscos, Ações)
  const structured = await synthesizeStructuredPostMeeting({
    vault,
    meeting,
    transcript: activeTranscript,
    knownParticipants,
    processingMode,
  });

  return vault.updateMeeting(meetingId, {
    status: 'completed',
    endedAt,
    transcript: activeTranscript,
    executiveSummary: structured.executiveSummary,
    decisions: structured.decisions,
    detectedActions: structured.detectedActions,
    postData: structured.postData,
  })!;
}

export async function reprocessMeeting(opts: {
  vault: VaultDatabase;
  meetingId: string;
  useFullAudio?: boolean;
  customFocus?: string;
}): Promise<MeetingRecord> {
  const { vault, meetingId, useFullAudio = true, customFocus } = opts;
  const meeting = vault.getMeetingById(meetingId);
  if (!meeting) throw new Error('Reunião não encontrada.');
  if (meeting.confidentiality === 'local_only') {
    throw new Error('Reunião marcada como Local-Only: reprocessamento na nuvem bloqueado por política de sigilo.');
  }

  const apiKey = vault.getSecret('gemini_api_key');
  if (!apiKey) {
    throw new Error('Configure sua chave Gemini API para reprocessar a reunião.');
  }

  let activeTranscript = meeting.transcript;
  let knownParticipants = meeting.postData.participants || [];
  let processingMode: MeetingPostData['processingMode'] =
    meeting.postData.processingMode || 'live_chunks';

  if (useFullAudio && meeting.hasAudio) {
    const audioBuffer = vault.readEncryptedAudio(meetingId);
    if (audioBuffer && audioBuffer.byteLength > 0 && audioBuffer.byteLength <= MAX_INLINE_AUDIO_BYTES) {
      const fullResult = await transcribeFullMeetingAudio({
        vault,
        meetingId,
        audioBuffer,
        mimeType: meeting.audioMime || 'audio/webm',
      });
      if (fullResult.segments.length > 0) {
        activeTranscript = fullResult.segments;
        knownParticipants = fullResult.participants;
        processingMode =
          meeting.postData.processingMode === 'imported_audio'
            ? 'imported_audio'
            : 'full_audio_high_precision';
      }
    }
  }

  if (activeTranscript.length === 0) {
    throw new Error('Não há transcrição nem áudio suficiente para reprocessar.');
  }

  const structured = await synthesizeStructuredPostMeeting({
    vault,
    meeting,
    transcript: activeTranscript,
    knownParticipants,
    processingMode,
    customFocus,
  });

  return vault.updateMeeting(meetingId, {
    status: 'completed',
    endedAt: meeting.endedAt ?? new Date().toISOString(),
    transcript: activeTranscript,
    executiveSummary: structured.executiveSummary,
    decisions: structured.decisions,
    detectedActions: structured.detectedActions,
    postData: structured.postData,
  })!;
}
