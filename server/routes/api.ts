import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import QRCode from 'qrcode';
import { z } from 'zod';
import { getPrioritizedLanInterfaces } from '../network/lan.js';
import type { VaultDatabase } from '../db/vaultDb.js';
import type { SessionManager } from '../security/session.js';
import type { GoogleConnector } from '../connectors/googleConnector.js';
import { organizeDayWithAi, runAgentChat } from '../agent/orchestrator.js';
import { analyzeMeetingChunk, finalizeMeeting, reprocessMeeting } from '../meeting/copilot.js';
import {
  expandBrainstormBoard,
  generateBrainstormBoard,
  generateVisualDashboard,
} from '../studio/studio.js';
import {
  clearDigitalProductsDemo,
  loadDigitalProductsDemo,
} from '../studio/demoSeed.js';
import type {
  ConfidentialityLevel,
  DetectedAction,
  MeetingRecord,
  ProfileId,
  TaskPriority,
  TaskStatus,
} from '../types.js';

function parseProfile(raw: unknown): ProfileId {
  return raw === 'personal' ? 'personal' : 'work';
}

function sendError(res: Response, status: number, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  res.status(status).json({ error: message });
}

function applyDetectedActionToVault(
  vault: VaultDatabase,
  meeting: MeetingRecord,
  action: DetectedAction
): unknown {
  const originSuffix = `(Origem: reunião "${meeting.title}"${action.owner ? ` • Resp.: ${action.owner}` : ''})`;
  if (action.type === 'event') {
    const start =
      action.dueAt && !Number.isNaN(Date.parse(action.dueAt))
        ? new Date(action.dueAt)
        : new Date(Date.now() + 24 * 3600_000);
    const end = new Date(start.getTime() + 60 * 60_000);
    return vault.createEvent({
      profileId: meeting.profileId,
      title: action.title,
      description: `${action.details}\n${originSuffix}`,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      confidentiality: meeting.confidentiality,
    });
  }
  if (action.type === 'note') {
    return vault.createNote({
      profileId: meeting.profileId,
      title: action.title,
      content: `${action.details}\n\n— Reunião: ${meeting.title}${action.owner ? ` (${action.owner})` : ''}`,
      confidentiality: meeting.confidentiality,
    });
  }
  return vault.createTask({
    profileId: meeting.profileId,
    title: action.title,
    description: `${action.details}\n${originSuffix}`,
    dueAt: action.dueAt,
    priority: action.priority ?? 'high',
    confidentiality: meeting.confidentiality,
  });
}

export function createApiRouter(opts: {
  vault: VaultDatabase;
  sessions: SessionManager;
  google: GoogleConnector;
}): express.Router {
  const { vault, sessions, google } = opts;
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'aura-assistant', timestamp: new Date().toISOString() });
  });

  // ---- Vault lifecycle (public) ----
  router.get('/vault/status', (req, res) => {
    const initialized = vault.isInitialized();
    const unlocked = vault.isUnlocked();
    const token = sessions.extractToken(req as unknown as {
      headers: Record<string, string | string[] | undefined>;
      cookies?: Record<string, string>;
      query?: Record<string, unknown>;
    });
    const authorized = unlocked && sessions.isAuthorized(token);
    res.json({ initialized, unlocked, authorized });
  });

  router.post('/vault/setup', async (req, res) => {
    try {
      const schema = z.object({
        passphrase: z.string().min(6, 'Senha mestra precisa de no mínimo 6 caracteres'),
        geminiApiKey: z.string().optional(),
      });
      const body = schema.parse(req.body);
      await vault.setup(body.passphrase, body.geminiApiKey);
      const token = sessions.issueSession();
      res.cookie('aura_session', token, { httpOnly: true, sameSite: 'lax' });
      res.json({ ok: true, token });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/vault/unlock', async (req, res) => {
    try {
      const schema = z.object({ passphrase: z.string().min(1) });
      const body = schema.parse(req.body);
      await vault.unlock(body.passphrase);
      const token = sessions.issueSession();
      res.cookie('aura_session', token, { httpOnly: true, sameSite: 'lax' });
      res.json({ ok: true, token });
    } catch (err) {
      sendError(res, 401, err);
    }
  });

  router.post('/vault/lock', (_req, res) => {
    sessions.revokeSession();
    res.clearCookie('aura_session');
    res.json({ ok: true });
  });

  // ---- Protected routes ----
  router.use(sessions.requireUnlocked);

  router.get('/vault/backup', (_req, res) => {
    vault.persist();
    const filePath = vault.getVaultFilePath();
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Arquivo do cofre não encontrado.' });
      return;
    }
    res.download(filePath, `aura-backup-${new Date().toISOString().slice(0, 10)}.vault.enc`);
  });

  // ---- Settings & Audit ----
  router.get('/settings', (_req, res) => {
    res.json({
      settings: vault.getSettings(),
      profiles: vault.getProfiles(),
    });
  });

  router.put('/settings', (req, res) => {
    try {
      const schema = z.object({
        geminiApiKey: z.string().optional(),
        chatModel: z.string().optional(),
        liveModel: z.string().optional(),
        voiceName: z.string().optional(),
        privacyShieldEnabled: z.boolean().optional(),
        customConfidentialTerms: z.array(z.string()).optional(),
        autoLockMinutes: z.number().min(1).max(480).optional(),
        workHoursStart: z.number().min(0).max(23).optional(),
        workHoursEnd: z.number().min(1).max(23).optional(),
        googleClientId: z.string().optional(),
        googleClientSecret: z.string().optional(),
      });
      const patch = schema.parse(req.body);
      const updated = vault.updateSettings(patch);
      sessions.resetIdleTimer();
      res.json({ settings: updated });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/settings/test-gemini', async (_req, res) => {
    try {
      const apiKey = vault.getSecret('gemini_api_key');
      if (!apiKey) {
        res.status(400).json({ error: 'Nenhuma chave Gemini API salva no cofre.' });
        return;
      }
      const settings = vault.getSettings();
      const ai = new GoogleGenAI({ apiKey });
      const result = await ai.models.generateContent({
        model: settings.chatModel || 'gemini-3.5-flash-lite',
        contents: 'Responda apenas: OK',
      });
      res.json({ ok: true, model: settings.chatModel, reply: result.text?.trim() || 'OK' });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.get('/settings/models', async (_req, res) => {
    const fallbackChat = [
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
    ];
    const fallbackLive = [
      'gemini-3.1-flash-live-preview',
      'gemini-4-live',
      'gemini-3.8-live',
    ];

    const apiKey = vault.getSecret('gemini_api_key');
    if (!apiKey) {
      res.json({ chatModels: fallbackChat, liveModels: fallbackLive, fromApi: false });
      return;
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const pager = await ai.models.list();
      const chatSet = new Set<string>();
      const liveSet = new Set<string>();

      for await (const m of pager) {
        const id = (m.name || '').replace(/^models\//, '').trim();
        if (!id || !id.startsWith('gemini-')) continue;
        const actions = m.supportedActions || [];
        if (actions.includes('bidiGenerateContent') || id.includes('live')) {
          liveSet.add(id);
        }
        if (actions.includes('generateContent') || (!actions.length && !id.includes('embedding'))) {
          chatSet.add(id);
        }
      }

      res.json({
        chatModels: chatSet.size > 0 ? [...chatSet] : fallbackChat,
        liveModels: liveSet.size > 0 ? [...liveSet] : fallbackLive,
        fromApi: true,
      });
    } catch (err) {
      res.json({
        chatModels: fallbackChat,
        liveModels: fallbackLive,
        fromApi: false,
        warning: err instanceof Error ? err.message : String(err),
      });
    }
  });

  router.get('/audit-logs', (req, res) => {
    const limit = Math.min(200, Number(req.query.limit || 60));
    res.json({ logs: vault.listAuditLogs(limit) });
  });

  // ---- Dashboard ----
  router.get('/dashboard', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString();
    const nextWeek = new Date(now.getTime() + 7 * 24 * 3600_000).toISOString();

    const todayEvents = vault.listEvents({ profileId, from: startOfDay, to: endOfDay });
    const upcomingEvents = vault.listEvents({ profileId, from: now.toISOString(), to: nextWeek }).slice(0, 8);
    const tasks = vault.listTasks({ profileId });
    const openTasks = tasks.filter((t) => t.status !== 'done');
    const meetings = vault.listMeetings({ profileId }).slice(0, 5);
    const notesCount = vault.listNotes({ profileId }).length;
    const settings = vault.getSettings();

    res.json({
      profileId,
      todayEvents,
      upcomingEvents,
      openTasks: openTasks.slice(0, 8),
      recentMeetings: meetings,
      stats: {
        todayEventsCount: todayEvents.length,
        openTasksCount: openTasks.length,
        urgentTasksCount: openTasks.filter((t) => t.priority === 'urgent' || t.priority === 'high').length,
        meetingsCount: vault.listMeetings({ profileId }).length,
        notesCount,
        privacyShieldEnabled: settings.privacyShieldEnabled,
        geminiConfigured: settings.geminiApiKeySet,
      },
    });
  });

  // ---- Chat & AI Day Organizer ----
  router.get('/conversations', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    const conversationId = vault.getOrCreateDefaultConversation(profileId);
    const messages = vault.listMessages(conversationId, 60);
    res.json({ conversationId, messages });
  });

  router.delete('/conversations', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    const conversationId = vault.getOrCreateDefaultConversation(profileId);
    vault.clearConversation(conversationId);
    res.json({ ok: true });
  });

  router.post('/chat', async (req: Request, res: Response) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        message: z.string().min(1),
        modelOverride: z.string().optional(),
        enableWebSearch: z.boolean().optional(),
        attachments: z
          .array(
            z.object({
              name: z.string().min(1),
              mimeType: z.string(),
              dataBase64: z.string().min(1),
            })
          )
          .optional(),
      });
      const body = schema.parse(req.body);
      const conversationId = vault.getOrCreateDefaultConversation(body.profileId);
      const result = await runAgentChat({
        vault,
        google,
        profileId: body.profileId,
        conversationId,
        userMessage: body.message,
        modelOverride: body.modelOverride,
        enableWebSearch: body.enableWebSearch,
        attachments: body.attachments,
      });
      res.json(result);
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/agent/organize-day', async (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        date: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const dateStr = body.date || new Date().toISOString().slice(0, 10);
      const result = await organizeDayWithAi({
        vault,
        google,
        profileId: body.profileId,
        dateStr,
      });
      res.json(result);
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  // ---- Events ----
  router.get('/events', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    res.json({ events: vault.listEvents({ profileId, from, to }) });
  });

  router.post('/events', (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        title: z.string().min(1),
        description: z.string().optional(),
        startAt: z.string().min(1),
        endAt: z.string().min(1),
        location: z.string().optional(),
        attendees: z.array(z.string()).optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
      });
      const body = schema.parse(req.body);
      const conflicts = vault.findOverlappingEvents(body.profileId, body.startAt, body.endAt);
      const event = vault.createEvent(body);
      res.status(201).json({ event, conflicts });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.put('/events/:id', (req, res) => {
    try {
      const schema = z.object({
        title: z.string().optional(),
        description: z.string().optional(),
        startAt: z.string().optional(),
        endAt: z.string().optional(),
        location: z.string().optional(),
        attendees: z.array(z.string()).optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
      });
      const patch = schema.parse(req.body);
      const event = vault.updateEvent(String(req.params.id), patch);
      if (!event) {
        res.status(404).json({ error: 'Evento não encontrado.' });
        return;
      }
      res.json({ event });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.delete('/events/:id', (req, res) => {
    const deleted = vault.deleteEvent(String(req.params.id));
    res.json({ deleted });
  });

  // ---- Tasks ----
  router.get('/tasks', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    const status = typeof req.query.status === 'string' ? (req.query.status as TaskStatus) : undefined;
    res.json({ tasks: vault.listTasks({ profileId, status }) });
  });

  router.post('/tasks', (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        title: z.string().min(1),
        description: z.string().optional(),
        status: z.enum(['todo', 'in_progress', 'done']).optional(),
        priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
        dueAt: z.string().nullable().optional(),
        estimatedMinutes: z.number().optional(),
        tags: z.array(z.string()).optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
      });
      const body = schema.parse(req.body);
      const task = vault.createTask({
        ...body,
        priority: body.priority as TaskPriority | undefined,
        confidentiality: body.confidentiality as ConfidentialityLevel | undefined,
      });
      res.status(201).json({ task });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.put('/tasks/:id', (req, res) => {
    try {
      const schema = z.object({
        title: z.string().optional(),
        description: z.string().optional(),
        status: z.enum(['todo', 'in_progress', 'done']).optional(),
        priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
        dueAt: z.string().nullable().optional(),
        estimatedMinutes: z.number().optional(),
        tags: z.array(z.string()).optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
      });
      const patch = schema.parse(req.body);
      const task = vault.updateTask(String(req.params.id), patch);
      if (!task) {
        res.status(404).json({ error: 'Tarefa não encontrada.' });
        return;
      }
      res.json({ task });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.delete('/tasks/:id', (req, res) => {
    res.json({ deleted: vault.deleteTask(String(req.params.id)) });
  });

  // ---- Notes ----
  router.get('/notes', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json({ notes: vault.listNotes({ profileId, query }) });
  });

  router.post('/notes', (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        title: z.string().min(1),
        content: z.string().optional(),
        tags: z.array(z.string()).optional(),
        pinned: z.boolean().optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
      });
      const note = vault.createNote(schema.parse(req.body));
      res.status(201).json({ note });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.put('/notes/:id', (req, res) => {
    try {
      const schema = z.object({
        title: z.string().optional(),
        content: z.string().optional(),
        tags: z.array(z.string()).optional(),
        pinned: z.boolean().optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
      });
      const note = vault.updateNote(String(req.params.id), schema.parse(req.body));
      if (!note) {
        res.status(404).json({ error: 'Nota não encontrada.' });
        return;
      }
      res.json({ note });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.delete('/notes/:id', (req, res) => {
    res.json({ deleted: vault.deleteNote(String(req.params.id)) });
  });

  // ---- Memories ----
  router.get('/memories', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    res.json({ memories: vault.listMemories({ profileId }) });
  });

  router.delete('/memories/:id', (req, res) => {
    res.json({ deleted: vault.deleteMemory(String(req.params.id)) });
  });

  // ---- Meetings ----
  router.get('/meetings', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    res.json({ meetings: vault.listMeetings({ profileId }) });
  });

  router.post('/meetings', (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        title: z.string().min(1),
        audioSource: z.enum(['mic', 'room_mic', 'meeting_pc']).optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
        meetingLens: z.enum(['general', 'brainstorm_products', 'executive', 'commercial']).optional(),
      });
      const meeting = vault.createMeeting(schema.parse(req.body));
      res.status(201).json({ meeting });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/meetings/import-audio', async (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        title: z.string().min(1),
        audioBase64: z.string().min(1),
        mimeType: z.string().optional(),
        audioSource: z.enum(['mic', 'room_mic', 'meeting_pc']).optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
        meetingLens: z.enum(['general', 'brainstorm_products', 'executive', 'commercial']).optional(),
        customFocus: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const buffer = Buffer.from(body.audioBase64, 'base64');
      if (buffer.byteLength === 0) {
        res.status(400).json({ error: 'Arquivo de áudio inválido ou vazio.' });
        return;
      }

      const meeting = vault.createMeeting({
        profileId: body.profileId,
        title: body.title.trim(),
        audioSource: body.audioSource ?? 'mic',
        confidentiality: body.confidentiality ?? 'restricted',
        meetingLens: body.meetingLens ?? 'general',
      });
      const mime = body.mimeType || 'audio/webm';
      vault.saveEncryptedAudio(meeting.id, buffer, mime);
      vault.updateMeeting(meeting.id, {
        postData: {
          ...meeting.postData,
          processingMode: 'imported_audio',
        },
      });

      if (meeting.confidentiality === 'local_only') {
        const localUpdated = vault.updateMeeting(meeting.id, {
          status: 'completed',
          endedAt: new Date().toISOString(),
          executiveSummary:
            'Áudio importado e criptografado em modo Local-Only (sem processamento na nuvem).',
        });
        res.status(201).json({ meeting: localUpdated });
        return;
      }

      const processed = await reprocessMeeting({
        vault,
        meetingId: meeting.id,
        useFullAudio: true,
        customFocus: body.customFocus,
      });
      res.status(201).json({ meeting: processed });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.get('/meetings/:id', (req, res) => {
    const meeting = vault.getMeetingById(String(req.params.id));
    if (!meeting) {
      res.status(404).json({ error: 'Reunião não encontrada.' });
      return;
    }
    res.json({ meeting });
  });

  router.post('/meetings/:id/chunk', async (req, res) => {
    try {
      const schema = z.object({
        audioBase64: z.string().optional(),
        mimeType: z.string().optional(),
        extraText: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const result = await analyzeMeetingChunk({
        vault,
        meetingId: String(req.params.id),
        audioBase64: body.audioBase64,
        mimeType: body.mimeType,
        extraText: body.extraText,
      });
      res.json(result);
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/meetings/:id/audio', (req, res) => {
    try {
      const schema = z.object({
        audioBase64: z.string().min(1),
        mimeType: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const meetingId = String(req.params.id);
      const meeting = vault.getMeetingById(meetingId);
      if (!meeting) {
        res.status(404).json({ error: 'Reunião não encontrada.' });
        return;
      }
      const buffer = Buffer.from(body.audioBase64, 'base64');
      vault.saveEncryptedAudio(meetingId, buffer, body.mimeType || 'audio/webm');
      res.json({ ok: true, sizeBytes: buffer.length });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.get('/meetings/:id/audio', (req, res) => {
    const meetingId = String(req.params.id);
    const audio = vault.readEncryptedAudio(meetingId);
    if (!audio) {
      res.status(404).json({ error: 'Áudio gravado não encontrado.' });
      return;
    }
    const meeting = vault.getMeetingById(meetingId);
    res.setHeader('Content-Type', meeting?.audioMime || 'audio/webm');
    res.send(audio);
  });

  router.post('/meetings/:id/finalize', async (req, res) => {
    try {
      const meeting = await finalizeMeeting({
        vault,
        meetingId: String(req.params.id),
      });
      res.json({ meeting });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/meetings/:id/reprocess', async (req, res) => {
    try {
      const schema = z.object({
        useFullAudio: z.boolean().optional(),
        customFocus: z.string().optional(),
      });
      const body = schema.parse(req.body ?? {});
      const meeting = await reprocessMeeting({
        vault,
        meetingId: String(req.params.id),
        useFullAudio: body.useFullAudio ?? true,
        customFocus: body.customFocus,
      });
      res.json({ meeting });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.put('/meetings/:id/treat', (req, res) => {
    try {
      const schema = z.object({
        title: z.string().min(1).optional(),
        executiveSummary: z.string().optional(),
        transcript: z
          .array(
            z.object({
              id: z.string(),
              timestamp: z.string(),
              speaker: z.string(),
              text: z.string(),
            })
          )
          .optional(),
        detectedActions: z
          .array(
            z.object({
              id: z.string(),
              type: z.enum(['event', 'task', 'note']),
              title: z.string(),
              details: z.string(),
              dueAt: z.string().nullable(),
              applied: z.boolean(),
              owner: z.string().optional(),
              priority: z.enum(['high', 'medium', 'low']).optional(),
            })
          )
          .optional(),
        postData: z
          .object({
            meetingLens: z.enum(['general', 'brainstorm_products', 'executive', 'commercial']).optional(),
            participants: z.array(z.string()),
            topics: z.array(
              z.object({
                id: z.string(),
                title: z.string(),
                summary: z.string(),
                keyPoints: z.array(z.string()),
              })
            ),
            resolutions: z.array(
              z.object({
                id: z.string(),
                title: z.string(),
                rationale: z.string(),
                owner: z.string(),
                deadline: z.string().nullable(),
                status: z.enum(['approved', 'pending', 'revisit']),
              })
            ),
            ideas: z.array(
              z.object({
                id: z.string(),
                title: z.string(),
                description: z.string(),
                author: z.string(),
                impact: z.enum(['high', 'medium', 'low']),
                promotedTo: z.enum(['task', 'note', 'brainstorm']).optional(),
              })
            ),
            risks: z.array(
              z.object({
                id: z.string(),
                description: z.string(),
                severity: z.enum(['high', 'medium', 'low']),
                mitigation: z.string(),
              })
            ),
            cleanedTranscriptCount: z.number(),
            lastProcessedAt: z.string().nullable(),
            processingMode: z.enum([
              'live_chunks',
              'full_audio_high_precision',
              'imported_audio',
              'manual_treated',
            ]),
          })
          .optional(),
        speakerRenames: z.record(z.string(), z.string()).optional(),
      });

      const body = schema.parse(req.body);
      const meeting = vault.getMeetingById(String(req.params.id));
      if (!meeting) {
        res.status(404).json({ error: 'Reunião não encontrada.' });
        return;
      }

      const renames = body.speakerRenames ?? {};
      const mapSpeaker = (name: string) => {
        const trimmed = name.trim();
        const next = renames[trimmed];
        return next && next.trim() ? next.trim() : name;
      };

      const nextTranscript = (body.transcript ?? meeting.transcript).map((seg) => ({
        ...seg,
        speaker: mapSpeaker(seg.speaker),
      }));

      const nextActions = (body.detectedActions ?? meeting.detectedActions).map((act) => ({
        ...act,
        owner: act.owner ? mapSpeaker(act.owner) : act.owner,
      }));

      const basePost = body.postData ?? meeting.postData;
      const nextParticipants = Array.from(
        new Set([
          ...basePost.participants.map(mapSpeaker).filter(Boolean),
          ...nextTranscript.map((s) => s.speaker).filter(Boolean),
        ])
      );
      const nextResolutions = basePost.resolutions.map((r) => ({
        ...r,
        owner: mapSpeaker(r.owner),
      }));
      const nextIdeas = basePost.ideas.map((i) => ({
        ...i,
        author: mapSpeaker(i.author),
      }));

      const nextPostData = {
        ...basePost,
        meetingLens: basePost.meetingLens ?? meeting.postData.meetingLens ?? 'general',
        participants: nextParticipants,
        resolutions: nextResolutions,
        ideas: nextIdeas,
        cleanedTranscriptCount: nextTranscript.length,
        lastProcessedAt: new Date().toISOString(),
        processingMode: 'manual_treated' as const,
      };

      const nextDecisions = nextResolutions.map((r) =>
        r.owner && r.owner !== 'A definir' ? `${r.title} (Resp.: ${r.owner})` : r.title
      );

      const updated = vault.updateMeeting(meeting.id, {
        title: body.title ?? meeting.title,
        executiveSummary: body.executiveSummary ?? meeting.executiveSummary,
        transcript: nextTranscript,
        detectedActions: nextActions,
        postData: nextPostData,
        decisions: nextDecisions.length > 0 ? nextDecisions : meeting.decisions,
      });
      res.json({ meeting: updated });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/meetings/:id/apply-action', (req, res) => {
    try {
      const schema = z.object({ actionId: z.string().min(1) });
      const { actionId } = schema.parse(req.body);
      const meeting = vault.getMeetingById(String(req.params.id));
      if (!meeting) {
        res.status(404).json({ error: 'Reunião não encontrada.' });
        return;
      }
      const action = meeting.detectedActions.find((a) => a.id === actionId);
      if (!action) {
        res.status(404).json({ error: 'Ação não encontrada.' });
        return;
      }

      const created = applyDetectedActionToVault(vault, meeting, action);
      const updatedActions = meeting.detectedActions.map((a) =>
        a.id === actionId ? { ...a, applied: true } : a
      );
      const updatedMeeting = vault.updateMeeting(meeting.id, { detectedActions: updatedActions });
      res.json({ meeting: updatedMeeting, created });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/meetings/:id/apply-all-actions', (req, res) => {
    try {
      const meeting = vault.getMeetingById(String(req.params.id));
      if (!meeting) {
        res.status(404).json({ error: 'Reunião não encontrada.' });
        return;
      }
      const pending = meeting.detectedActions.filter((a) => !a.applied);
      const createdItems = pending.map((action) => applyDetectedActionToVault(vault, meeting, action));
      const updatedActions = meeting.detectedActions.map((a) => ({ ...a, applied: true }));
      const updatedMeeting = vault.updateMeeting(meeting.id, { detectedActions: updatedActions });
      res.json({ meeting: updatedMeeting, createdCount: createdItems.length });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/meetings/:id/promote-idea', (req, res) => {
    try {
      const schema = z.object({
        ideaId: z.string().min(1),
        target: z.enum(['task', 'note']),
      });
      const { ideaId, target } = schema.parse(req.body);
      const meeting = vault.getMeetingById(String(req.params.id));
      if (!meeting) {
        res.status(404).json({ error: 'Reunião não encontrada.' });
        return;
      }
      const idea = meeting.postData.ideas.find((i) => i.id === ideaId);
      if (!idea) {
        res.status(404).json({ error: 'Ideia não encontrada.' });
        return;
      }

      const priority: TaskPriority = idea.impact === 'high' ? 'high' : idea.impact === 'low' ? 'low' : 'medium';
      const created =
        target === 'note'
          ? vault.createNote({
              profileId: meeting.profileId,
              title: `Ideia: ${idea.title}`,
              content: `${idea.description}\n\nAutor: ${idea.author} • Impacto: ${idea.impact}\n— Reunião: ${meeting.title}`,
              tags: ['ideia', 'pos-reuniao'],
              confidentiality: meeting.confidentiality,
            })
          : vault.createTask({
              profileId: meeting.profileId,
              title: idea.title,
              description: `${idea.description}\n(Ideia de ${idea.author} na reunião "${meeting.title}")`,
              priority,
              confidentiality: meeting.confidentiality,
            });

      const updatedPostData = {
        ...meeting.postData,
        ideas: meeting.postData.ideas.map((i) =>
          i.id === ideaId ? { ...i, promotedTo: target } : i
        ),
        lastProcessedAt: new Date().toISOString(),
      };
      const updatedMeeting = vault.updateMeeting(meeting.id, {
        postData: updatedPostData,
        detectedActions:
          target === 'task'
            ? [
                ...meeting.detectedActions,
                {
                  id: `act_${crypto.randomUUID().slice(0, 8)}`,
                  type: 'task',
                  title: idea.title,
                  details: idea.description,
                  dueAt: null,
                  applied: true,
                  owner: idea.author,
                  priority,
                },
              ]
            : meeting.detectedActions,
      });
      res.json({ meeting: updatedMeeting, created });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.delete('/meetings/:id', (req, res) => {
    res.json({ deleted: vault.deleteMeeting(String(req.params.id)) });
  });

  // ---- Google Connector ----
  router.get('/connectors/google', (_req, res) => {
    const settings = vault.getSettings();
    res.json({
      connected: settings.googleConnected,
      email: settings.googleEmail,
      clientIdSet: settings.googleClientIdSet,
      clientSecretSet: settings.googleClientSecretSet,
      connectors: settings.connectors,
    });
  });

  router.put('/connectors/google', (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        enabled: z.boolean().optional(),
        calendarRead: z.boolean().optional(),
        calendarWrite: z.boolean().optional(),
        gmailRead: z.boolean().optional(),
        gmailDraft: z.boolean().optional(),
      });
      const body = schema.parse(req.body);
      const updated = vault.setProfileConnector(body.profileId, body);
      res.json({ connector: updated });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.get('/connectors/google/auth-url', (req, res) => {
    try {
      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
      const host = req.headers.host || 'localhost:3001';
      const redirectUri = `${proto}://${host}/api/connectors/google/callback`;
      const url = google.getAuthUrl(redirectUri);
      res.json({ url, redirectUri });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.get('/connectors/google/callback', async (req, res) => {
    try {
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      if (!code) {
        res.status(400).send('Código OAuth ausente.');
        return;
      }
      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
      const host = req.headers.host || 'localhost:3001';
      const redirectUri = `${proto}://${host}/api/connectors/google/callback`;
      await google.handleCallback(code, redirectUri);
      res.send('<html><body style="background:#090B10;color:#e2e8f0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;"><div><h2>Google conectado ao cofre AURA!</h2><p>Você pode fechar esta aba e voltar ao aplicativo.</p></div></body></html>');
    } catch (err) {
      res.status(400).send(`Erro ao conectar Google: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  router.post('/connectors/google/sync', async (req, res) => {
    try {
      const profileId = parseProfile(req.body?.profileId);
      const result = await google.syncCalendar(profileId);
      res.json(result);
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/connectors/google/disconnect', (_req, res) => {
    vault.setGoogleTokens(null);
    res.json({ ok: true });
  });

  // ---- Studio: Brainstorming ----
  router.get('/brainstorms', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    res.json({ brainstorms: vault.listBrainstorms({ profileId }) });
  });

  router.post('/brainstorms/generate', async (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        topic: z.string().min(1),
        goal: z.string().optional(),
        meetingId: z.string().optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
        attachments: z
          .array(
            z.object({
              name: z.string().min(1),
              mimeType: z.string(),
              dataBase64: z.string().min(1),
            })
          )
          .optional(),
      });
      const body = schema.parse(req.body);
      const board = await generateBrainstormBoard({
        vault,
        profileId: body.profileId,
        topic: body.topic,
        goal: body.goal,
        meetingId: body.meetingId,
        attachments: body.attachments,
        confidentiality: body.confidentiality,
      });
      res.status(201).json({ board });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/brainstorms/:id/expand', async (req, res) => {
    try {
      const schema = z.object({ instruction: z.string().min(1) });
      const { instruction } = schema.parse(req.body);
      const board = await expandBrainstormBoard({
        vault,
        boardId: String(req.params.id),
        instruction,
      });
      res.json({ board });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.put('/brainstorms/:id', (req, res) => {
    try {
      const schema = z.object({
        title: z.string().optional(),
        goal: z.string().optional(),
        summary: z.string().optional(),
        ideas: z.array(z.any()).optional(),
      });
      const patch = schema.parse(req.body);
      const board = vault.updateBrainstorm(String(req.params.id), patch);
      if (!board) {
        res.status(404).json({ error: 'Quadro não encontrado.' });
        return;
      }
      res.json({ board });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.post('/brainstorms/:id/to-task', (req, res) => {
    try {
      const schema = z.object({ ideaId: z.string().min(1) });
      const { ideaId } = schema.parse(req.body);
      const board = vault.getBrainstormById(String(req.params.id));
      if (!board) {
        res.status(404).json({ error: 'Quadro não encontrado.' });
        return;
      }
      const idea = board.ideas.find((i) => i.id === ideaId);
      if (!idea) {
        res.status(404).json({ error: 'Ideia não encontrada.' });
        return;
      }
      const task = vault.createTask({
        profileId: board.profileId,
        title: idea.title,
        description: `${idea.description}\n\n(Origem: Brainstorming "${board.title}")`,
        priority: idea.impact === 'high' ? 'high' : 'medium',
        estimatedMinutes: idea.effort === 'high' ? 90 : idea.effort === 'medium' ? 45 : 25,
        tags: [idea.category],
        confidentiality: board.confidentiality,
      });
      const updatedIdeas = board.ideas.map((i) =>
        i.id === ideaId ? { ...i, status: 'approved' as const } : i
      );
      const updatedBoard = vault.updateBrainstorm(board.id, { ideas: updatedIdeas });
      res.json({ board: updatedBoard, task });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.delete('/brainstorms/:id', (req, res) => {
    res.json({ deleted: vault.deleteBrainstorm(String(req.params.id)) });
  });

  // ---- Studio: Visual Dashboards ----
  router.get('/dashboards', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    res.json({ dashboards: vault.listDashboards({ profileId }) });
  });

  router.post('/dashboards/generate', async (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
        prompt: z.string().min(1),
        meetingId: z.string().optional(),
        confidentiality: z.enum(['normal', 'restricted', 'local_only']).optional(),
        attachments: z
          .array(
            z.object({
              name: z.string().min(1),
              mimeType: z.string(),
              dataBase64: z.string().min(1),
            })
          )
          .optional(),
      });
      const body = schema.parse(req.body);
      const dashboard = await generateVisualDashboard({
        vault,
        profileId: body.profileId,
        prompt: body.prompt,
        meetingId: body.meetingId,
        attachments: body.attachments,
        confidentiality: body.confidentiality,
      });
      res.status(201).json({ dashboard });
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.delete('/dashboards/:id', (req, res) => {
    res.json({ deleted: vault.deleteDashboard(String(req.params.id)) });
  });

  // ---- Discreet Reminders ----
  router.get('/reminders/upcoming', (_req, res) => {
    const now = Date.now();
    const minTs = now - 5 * 60_000;
    const maxTs = now + 24 * 60 * 60_000;
    const profiles: ProfileId[] = ['work', 'personal'];

    const reminders: Array<{
      id: string;
      kind: 'event' | 'task';
      profileId: ProfileId;
      title: string;
      at: string;
      confidentiality: ConfidentialityLevel;
    }> = [];

    for (const pid of profiles) {
      for (const ev of vault.listEvents({ profileId: pid })) {
        const ts = Date.parse(ev.startAt);
        if (!Number.isNaN(ts) && ts >= minTs && ts <= maxTs) {
          reminders.push({
            id: `ev:${ev.id}`,
            kind: 'event',
            profileId: pid,
            title: ev.title,
            at: ev.startAt,
            confidentiality: ev.confidentiality,
          });
        }
      }
      for (const t of vault.listTasks({ profileId: pid })) {
        if (t.status === 'done' || !t.dueAt) continue;
        const ts = Date.parse(t.dueAt);
        if (!Number.isNaN(ts) && ts >= minTs && ts <= maxTs) {
          reminders.push({
            id: `tsk:${t.id}`,
            kind: 'task',
            profileId: pid,
            title: t.title,
            at: t.dueAt,
            confidentiality: t.confidentiality,
          });
        }
      }
    }

    reminders.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    res.json({ reminders });
  });

  // ---- Mobile Connect & Offline QR Code ----
  router.get('/network/mobile-connect', async (_req, res) => {
    try {
      const httpPort = Number(process.env.PORT || 3001);
      const httpsPort = Number(process.env.HTTPS_PORT || 3443);
      const certPath = path.resolve(process.cwd(), 'certs', 'cert.pem');
      const keyPath = path.resolve(process.cwd(), 'certs', 'key.pem');
      const httpsEnabled =
        process.env.DISABLE_HTTPS !== 'true' && fs.existsSync(certPath) && fs.existsSync(keyPath);

      const rawInterfaces = getPrioritizedLanInterfaces();
      const entries =
        rawInterfaces.length > 0
          ? rawInterfaces
          : [{ interfaceName: 'Localhost', ip: 'localhost', isVirtual: false }];

      const qrOpts = {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'M' as const,
        color: { dark: '#090B10', light: '#FFFFFF' },
      };

      const candidates = await Promise.all(
        entries.map(async (item) => {
          const httpsUrl = `https://${item.ip}:${httpsPort}`;
          const httpUrl = `http://${item.ip}:${httpPort}`;
          const [qrDataUrlHttps, qrDataUrlHttp] = await Promise.all([
            QRCode.toDataURL(httpsUrl, qrOpts),
            QRCode.toDataURL(httpUrl, qrOpts),
          ]);
          return {
            ...item,
            httpsUrl,
            httpUrl,
            qrDataUrlHttps,
            qrDataUrlHttp,
          };
        })
      );

      res.json({ httpsEnabled, httpsPort, httpPort, candidates });
    } catch (err) {
      sendError(res, 500, err);
    }
  });

  // ---- Presentation Demo Kit ----
  router.post('/demo/load-digital-products', (req, res) => {
    try {
      const schema = z.object({
        profileId: z.enum(['personal', 'work']),
      });
      const { profileId } = schema.parse(req.body ?? { profileId: 'work' });
      const result = loadDigitalProductsDemo(vault, profileId);
      res.json(result);
    } catch (err) {
      sendError(res, 400, err);
    }
  });

  router.delete('/demo/clear', (req, res) => {
    const profileId = parseProfile(req.query.profile);
    res.json(clearDigitalProductsDemo(vault, profileId));
  });

  return router;
}
