import type { IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import type { VaultDatabase } from '../db/vaultDb.js';
import type { SessionManager } from '../security/session.js';
import type { GoogleConnector } from '../connectors/googleConnector.js';
import { PrivacyShield } from '../security/privacyShield.js';
import { buildExecutiveSystemInstruction } from '../agent/orchestrator.js';
import { executeAgentTool, getAgentToolDeclarations } from '../agent/tools.js';
import type { ProfileId } from '../types.js';

interface ClientControlMessage {
  type: 'start' | 'audio' | 'text' | 'stop';
  profileId?: ProfileId;
  mode?: 'summon' | 'meeting';
  meetingId?: string;
  data?: string; // base64 16kHz PCM16
  text?: string;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveRelay(opts: {
  wss: WebSocketServer;
  vault: VaultDatabase;
  sessions: SessionManager;
  google: GoogleConnector;
}): void {
  const { wss, vault, sessions, google } = opts;

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const cookieHeader = req.headers.cookie || '';
    const cookies: Record<string, string> = {};
    for (const part of cookieHeader.split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k) cookies[k] = decodeURIComponent(v.join('='));
    }

    const token =
      url.searchParams.get('token') ||
      (typeof req.headers['x-aura-token'] === 'string' ? req.headers['x-aura-token'] : null) ||
      cookies.aura_session ||
      null;

    if (!sessions.isAuthorized(token)) {
      sendJson(ws, { type: 'error', message: 'Cofre bloqueado ou sessão inválida.' });
      ws.close(4423, 'Locked');
      return;
    }

    let liveSession: Session | null = null;
    let isExecutingTool = false;
    let activeProfile: ProfileId = 'work';
    let shield = new PrivacyShield(true);
    let redactionMap = new Map<string, string>();
    let closed = false;

    const closeLive = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    };

    ws.on('message', async (raw) => {
      if (closed) return;
      let msg: ClientControlMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientControlMessage;
      } catch {
        return;
      }

      if (msg.type === 'start') {
        closeLive();
        if (!sessions.isAuthorized(token)) {
          sendJson(ws, { type: 'error', message: 'Cofre bloqueado.' });
          return;
        }

        const apiKey = vault.getSecret('gemini_api_key');
        if (!apiKey) {
          sendJson(ws, {
            type: 'error',
            code: 'NO_API_KEY',
            message: 'Configure sua chave da Gemini API em Configurações > Motor de IA para usar a voz em tempo real.',
          });
          return;
        }

        activeProfile = msg.profileId === 'personal' ? 'personal' : 'work';
        const mode = msg.mode === 'meeting' ? 'meeting' : 'summon';
        const settings = vault.getSettings();
        shield = new PrivacyShield(settings.privacyShieldEnabled, settings.customConfidentialTerms);
        redactionMap = new Map<string, string>();

        let extraInstruction = '';
        if (mode === 'meeting' && msg.meetingId) {
          const mtg = vault.getMeetingById(msg.meetingId);
          if (mtg?.confidentiality === 'local_only') {
            sendJson(ws, {
              type: 'error',
              message: 'Reunião em modo Local-Only: participação por voz em nuvem bloqueada.',
            });
            return;
          }
          if (mtg) {
            const snippet = mtg.transcript
              .slice(-10)
              .map((s) => `[${s.speaker}]: ${s.text}`)
              .join('\n');
            extraInstruction = `\nVocê está participando ao vivo da reunião "${mtg.title}". Fale de forma concisa, natural, executiva e só intervenha com valor real. Trecho recente:\n${shield.redactValue(snippet, redactionMap).value}`;
          }
        }

        const systemInstruction =
          buildExecutiveSystemInstruction(vault, activeProfile, shield, redactionMap) +
          extraInstruction +
          '\nEm modo de voz, seja natural, objetiva e concisa (frases curtas).';

        const toolDeclarations = getAgentToolDeclarations(vault, activeProfile);
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { apiVersion: 'v1beta' },
        });

        try {
          sendJson(ws, { type: 'status', state: 'connecting' });
          liveSession = await ai.live.connect({
            model: settings.liveModel || 'gemini-2.5-flash-native-audio-preview-12-2025',
            config: {
              responseModalities: [Modality.AUDIO],
              systemInstruction,
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: settings.voiceName || 'Aoede',
                  },
                },
              },
              tools: [{ functionDeclarations: toolDeclarations }],
            },
            callbacks: {
              onopen: () => {
                sendJson(ws, { type: 'status', state: 'ready' });
                vault.addAuditLog({
                  profileId: activeProfile,
                  action: `voice_live_${mode}`,
                  model: settings.liveModel,
                  redactedCount: redactionMap.size,
                  details: mode === 'meeting' ? `Meeting live voice` : 'Global voice summon',
                });
              },
              onmessage: async (serverMsg: LiveServerMessage) => {
                if (closed) return;

                if (serverMsg.toolCall?.functionCalls && serverMsg.toolCall.functionCalls.length > 0) {
                  isExecutingTool = true;
                  try {
                    const functionResponses = [];
                    for (const fc of serverMsg.toolCall.functionCalls) {
                      const fnName = fc.name ?? '';
                      const rawArgs = (fc.args ?? {}) as Record<string, unknown>;
                      const unmaskedArgs = JSON.parse(
                        shield.unmask(JSON.stringify(rawArgs), redactionMap)
                      ) as Record<string, unknown>;

                      let result: unknown;
                      try {
                        result = await executeAgentTool(fnName, unmaskedArgs, {
                          vault,
                          google,
                          profileId: activeProfile,
                          onAction: (a) => sendJson(ws, { type: 'tool_action', action: a }),
                        });
                      } catch (err) {
                        result = { error: err instanceof Error ? err.message : String(err) };
                      }

                      const maskedResult = shield.redactValue(result, redactionMap).value;
                      functionResponses.push({
                        id: fc.id,
                        name: fnName,
                        response: { result: maskedResult },
                      });
                    }
                    liveSession?.sendToolResponse({ functionResponses });
                  } finally {
                    isExecutingTool = false;
                  }
                  return;
                }

                const sc = serverMsg.serverContent;
                if (!sc) return;

                if (sc.interrupted) {
                  sendJson(ws, { type: 'interrupted' });
                }

                if (sc.inputTranscription?.text) {
                  sendJson(ws, {
                    type: 'input_transcript',
                    text: sc.inputTranscription.text,
                  });
                }

                if (sc.outputTranscription?.text) {
                  sendJson(ws, {
                    type: 'output_transcript',
                    text: shield.unmask(sc.outputTranscription.text, redactionMap),
                  });
                }

                if (sc.modelTurn?.parts) {
                  for (const part of sc.modelTurn.parts) {
                    if (part.inlineData?.data) {
                      sendJson(ws, {
                        type: 'audio',
                        data: part.inlineData.data,
                        mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                      });
                    }
                    if (part.text) {
                      sendJson(ws, {
                        type: 'text',
                        text: shield.unmask(part.text, redactionMap),
                      });
                    }
                  }
                }

                if (sc.turnComplete) {
                  sendJson(ws, { type: 'turn_complete' });
                }
              },
              onerror: (err) => {
                sendJson(ws, {
                  type: 'error',
                  message: err?.message || 'Erro na sessão de voz Gemini Live.',
                });
              },
              onclose: (ev) => {
                sendJson(ws, {
                  type: 'status',
                  state: 'closed',
                  reason: ev?.reason || '',
                });
              },
            },
          });
        } catch (err) {
          sendJson(ws, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Falha ao conectar à Gemini Live API.',
          });
        }
        return;
      }

      if (msg.type === 'audio' && msg.data && liveSession) {
        // Guard against WebSocket 1008 policy drop while tool execution is in flight
        if (isExecutingTool) return;
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // ignore transient send error
        }
        return;
      }

      if (msg.type === 'text' && msg.text && liveSession) {
        if (isExecutingTool) return;
        const masked = shield.redactValue(msg.text, redactionMap).value;
        liveSession.sendRealtimeInput({ text: masked });
        return;
      }

      if (msg.type === 'stop') {
        closeLive();
        sendJson(ws, { type: 'status', state: 'closed' });
      }
    });

    ws.on('close', () => {
      closed = true;
      closeLive();
    });
  });
}
