import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { VaultDatabase } from '../db/vaultDb.js';
import { PrivacyShield } from '../security/privacyShield.js';
import type { CopilotSuggestion, DetectedAction, MeetingRecord, TranscriptSegment } from '../types.js';

interface ChunkAnalysisOutput {
  segments: Array<{ speaker: string; text: string }>;
  suggestions: Array<{ category: 'question' | 'insight' | 'alert' | 'suggested_reply'; text: string }>;
  detectedActions: Array<{ type: 'event' | 'task' | 'note'; title: string; details: string; dueAt?: string }>;
}

interface FinalSummaryOutput {
  executiveSummaryMarkdown: string;
  decisions: string[];
  actionItems: Array<{ type: 'event' | 'task' | 'note'; title: string; details: string; dueAt?: string }>;
}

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
    roomHint,
    `Analise o novo trecho de áudio (e/ou texto complementar) em Português do Brasil.`,
    `1. Transcreva fielmente as falas novas identificando o interlocutor quando possível (ex: Participante 1, Você, etc.). Se não houver fala inteligível no trecho, retorne segments vazio.`,
    `2. Gere de 0 a 2 sugestões estratégicas curtas e inteligentes (category: question = pergunta perspicaz para fazer, insight = oportunidade/síntese, alert = risco/contradição/prazo irreal, suggested_reply = resposta recomendada).`,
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

  const parsed = JSON.parse(response.text || '{}') as ChunkAnalysisOutput;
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

export async function finalizeMeeting(opts: {
  vault: VaultDatabase;
  meetingId: string;
}): Promise<MeetingRecord> {
  const { vault, meetingId } = opts;
  const meeting = vault.getMeetingById(meetingId);
  if (!meeting) throw new Error('Reunião não encontrada.');

  const endedAt = new Date().toISOString();
  const apiKey = vault.getSecret('gemini_api_key');

  if (meeting.confidentiality === 'local_only' || !apiKey || meeting.transcript.length === 0) {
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

  const settings = vault.getSettings();
  const model = settings.chatModel || 'gemini-3.5-flash-lite';
  const shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
  const redactionMap = new Map<string, string>();

  const fullTranscript = meeting.transcript
    .map((s) => `[${s.speaker}]: ${s.text}`)
    .join('\n');
  const maskedTranscript = shield.redactValue(fullTranscript, redactionMap).value;

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: [
              `Gere uma Ata Executiva completa em Português (Markdown) para a reunião "${meeting.title}".`,
              `Inclua seções: ## Resumo Executivo, ## Principais Decisões, ## Próximos Passos e Responsáveis, ## Riscos e Pontos de Atenção.`,
              `Também liste decisões objetivas e actionItems estruturados.`,
              `\nTranscrição:\n${maskedTranscript}`,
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
          executiveSummaryMarkdown: { type: Type.STRING },
          decisions: { type: Type.ARRAY, items: { type: Type.STRING } },
          actionItems: {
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
        required: ['executiveSummaryMarkdown', 'decisions', 'actionItems'],
      },
      temperature: 0.25,
    },
  });

  const parsed = JSON.parse(response.text || '{}') as FinalSummaryOutput;
  const existingTitles = new Set(meeting.detectedActions.map((a) => a.title.toLowerCase()));
  const validTypes = new Set(['event', 'task', 'note']);

  const extraActions: DetectedAction[] = (parsed.actionItems || [])
    .filter((a) => a.title?.trim() && !existingTitles.has(a.title.trim().toLowerCase()))
    .map((a) => ({
      id: `act_${crypto.randomUUID().slice(0, 8)}`,
      type: (validTypes.has(a.type) ? a.type : 'task') as DetectedAction['type'],
      title: shield.unmask(a.title.trim(), redactionMap),
      details: shield.unmask((a.details || '').trim(), redactionMap),
      dueAt: a.dueAt || null,
      applied: false,
    }));

  const updated = vault.updateMeeting(meetingId, {
    status: 'completed',
    endedAt,
    executiveSummary: shield.unmask(parsed.executiveSummaryMarkdown || '', redactionMap),
    decisions: (parsed.decisions || []).map((d) => shield.unmask(d, redactionMap)),
    detectedActions: [...meeting.detectedActions, ...extraActions],
  })!;

  vault.addAuditLog({
    profileId: meeting.profileId,
    action: 'meeting_finalize_ata',
    model,
    redactedCount: redactionMap.size,
    details: `Meeting: ${meeting.title}`,
  });

  return updated;
}
