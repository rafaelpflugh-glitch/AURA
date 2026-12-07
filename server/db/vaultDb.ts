import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import {
  deriveMasterKey,
  deriveSubkey,
  encryptBuffer,
  decryptBuffer,
  encryptText,
  decryptText,
} from '../security/crypto.js';
import type {
  AppSettings,
  AuditLogEntry,
  BrainstormBoard,
  BrainstormIdea,
  CalendarEvent,
  ChatMessage,
  ConfidentialityLevel,
  DashboardWidget,
  GoogleTokens,
  GroundingSource,
  MeetingLens,
  MeetingPostData,
  MeetingRecord,
  MemoryItem,
  NoteItem,
  Profile,
  ProfileConnectorConfig,
  ProfileId,
  TaskItem,
  TaskPriority,
  TaskStatus,
  VisualDashboard,
} from '../types.js';

const require = createRequire(import.meta.url);

interface VaultMeta {
  version: number;
  salt: string; // base64
  sentinel: string; // encrypted sentinel with DB subkey
  createdAt: string;
}

const SENTINEL_VALUE = 'AURA_VAULT_VERIFIED_V1';

const DEFAULT_CONNECTOR: ProfileConnectorConfig = {
  enabled: false,
  calendarRead: false,
  calendarWrite: false,
  gmailRead: false,
  gmailDraft: false,
};

function nowIso(): string {
  return new Date().toISOString();
}

function normalizeIso(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export class VaultDatabase {
  private readonly dataDir: string;
  private readonly metaPath: string;
  private readonly vaultPath: string;
  private readonly audioDir: string;

  private sqlPromise: Promise<SqlJsStatic> | null = null;
  private db: Database | null = null;
  private masterKey: Buffer | null = null;
  private dbKey: Buffer | null = null;
  private audioKey: Buffer | null = null;
  private secretKey: Buffer | null = null;

  constructor(dataDir = path.resolve(process.cwd(), 'data')) {
    this.dataDir = dataDir;
    this.metaPath = path.join(this.dataDir, 'vault.meta.json');
    this.vaultPath = path.join(this.dataDir, 'aura.vault.enc');
    this.audioDir = path.join(this.dataDir, 'audio');
  }

  private async getSql(): Promise<SqlJsStatic> {
    if (!this.sqlPromise) {
      const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
      this.sqlPromise = initSqlJs({
        locateFile: () => wasmPath,
      });
    }
    return this.sqlPromise;
  }

  isInitialized(): boolean {
    return fs.existsSync(this.metaPath) && fs.existsSync(this.vaultPath);
  }

  isUnlocked(): boolean {
    return this.db !== null && this.dbKey !== null;
  }

  getVaultFilePath(): string {
    return this.vaultPath;
  }

  private setKeysFromPassphrase(passphrase: string, salt: Buffer): void {
    const master = deriveMasterKey(passphrase, salt);
    this.masterKey = master;
    this.dbKey = deriveSubkey(master, 'sqlite-vault-v1');
    this.audioKey = deriveSubkey(master, 'audio-vault-v1');
    this.secretKey = deriveSubkey(master, 'secrets-vault-v1');
  }

  async setup(passphrase: string, initialGeminiKey?: string): Promise<void> {
    if (passphrase.trim().length < 6) {
      throw new Error('A senha mestra deve ter pelo menos 6 caracteres.');
    }
    if (this.isInitialized()) {
      throw new Error('O cofre já foi inicializado.');
    }

    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.audioDir, { recursive: true });

    const salt = crypto.randomBytes(16);
    this.setKeysFromPassphrase(passphrase, salt);

    const SQL = await this.getSql();
    this.db = new SQL.Database();
    this.createSchema();
    this.seedDefaults();

    if (initialGeminiKey && initialGeminiKey.trim()) {
      this.setSecret('gemini_api_key', initialGeminiKey.trim());
    }

    const meta: VaultMeta = {
      version: 1,
      salt: salt.toString('base64'),
      sentinel: encryptText(SENTINEL_VALUE, this.dbKey!),
      createdAt: nowIso(),
    };

    fs.writeFileSync(this.metaPath, JSON.stringify(meta, null, 2), 'utf8');
    this.persist();
  }

  async unlock(passphrase: string): Promise<void> {
    if (!this.isInitialized()) {
      throw new Error('Cofre ainda não inicializado.');
    }
    const metaRaw = fs.readFileSync(this.metaPath, 'utf8');
    const meta = JSON.parse(metaRaw) as VaultMeta;
    const salt = Buffer.from(meta.salt, 'base64');

    // Derive and verify candidate keys locally first so a failed unlock attempt
    // on a second device can never corrupt or lock an already-open vault.
    const candidateMaster = deriveMasterKey(passphrase, salt);
    const candidateDbKey = deriveSubkey(candidateMaster, 'sqlite-vault-v1');
    const candidateAudioKey = deriveSubkey(candidateMaster, 'audio-vault-v1');
    const candidateSecretKey = deriveSubkey(candidateMaster, 'secrets-vault-v1');

    const zeroCandidates = () => {
      candidateMaster.fill(0);
      candidateDbKey.fill(0);
      candidateAudioKey.fill(0);
      candidateSecretKey.fill(0);
    };

    try {
      const check = decryptText(meta.sentinel, candidateDbKey);
      if (check !== SENTINEL_VALUE) {
        throw new Error('Invalid sentinel');
      }
    } catch {
      zeroCandidates();
      throw new Error('Senha mestra incorreta.');
    }

    // If vault is already unlocked (e.g. another device is connected), keep the live DB open
    if (this.isUnlocked()) {
      zeroCandidates();
      return;
    }

    try {
      const encDb = fs.readFileSync(this.vaultPath);
      const plainDb = decryptBuffer(encDb, candidateDbKey);
      const SQL = await this.getSql();
      const openedDb = new SQL.Database(new Uint8Array(plainDb));

      this.masterKey = candidateMaster;
      this.dbKey = candidateDbKey;
      this.audioKey = candidateAudioKey;
      this.secretKey = candidateSecretKey;
      this.db = openedDb;

      this.createSchema(); // ensures migrations if any new table was added

      // Silent one-time migration from deprecated 2.5 defaults to active 3.5/4 models
      const currentChatModel = this.getSetting('chat_model', '');
      if (currentChatModel === 'gemini-2.5-flash' || currentChatModel === 'gemini-2.5-pro') {
        this.setSetting('chat_model', 'gemini-3.5-flash-lite');
      }
      const currentLiveModel = this.getSetting('live_model', '');
      if (currentLiveModel === 'gemini-2.5-flash-native-audio-preview-12-2025') {
        this.setSetting('live_model', 'gemini-3.1-flash-live-preview');
      }
    } catch {
      zeroCandidates();
      this.lock();
      throw new Error(
        'Senha validada, mas o arquivo aura.vault.enc não pôde ser decifrado (pode ter sido salvo por uma sessão antiga corrompida).'
      );
    }
  }

  lock(): void {
    if (this.db) {
      try {
        this.persist();
      } catch {
        // ignore persist error if key wasn't valid during failed unlock
      }
      this.db.close();
      this.db = null;
    }
    for (const buf of [this.masterKey, this.dbKey, this.audioKey, this.secretKey]) {
      if (buf) buf.fill(0);
    }
    this.masterKey = null;
    this.dbKey = null;
    this.audioKey = null;
    this.secretKey = null;
  }

  persist(): void {
    if (!this.db || !this.dbKey) return;
    const rawBytes = Buffer.from(this.db.export());
    const encrypted = encryptBuffer(rawBytes, this.dbKey);
    const tmpPath = `${this.vaultPath}.tmp`;
    fs.writeFileSync(tmpPath, encrypted);
    if (fs.existsSync(this.vaultPath)) {
      try {
        fs.copyFileSync(this.vaultPath, `${this.vaultPath}.bak`);
      } catch {
        // ignore backup copy failure
      }
    }
    fs.renameSync(tmpPath, this.vaultPath);
  }

  private assertOpen(): Database {
    if (!this.db || !this.dbKey) {
      throw new Error('VAULT_LOCKED');
    }
    return this.db;
  }

  private queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const db = this.assertOpen();
    const stmt = db.prepare(sql);
    stmt.bind(params as (string | number | null | Uint8Array)[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  private run(sql: string, params: unknown[] = [], persistAfter = true): void {
    const db = this.assertOpen();
    db.run(sql, params as (string | number | null | Uint8Array)[]);
    if (persistAfter) {
      this.persist();
    }
  }

  private createSchema(): void {
    const db = this.assertOpen();
    db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        default_confidentiality TEXT NOT NULL DEFAULT 'normal'
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        location TEXT NOT NULL DEFAULT '',
        attendees_json TEXT NOT NULL DEFAULT '[]',
        source TEXT NOT NULL DEFAULT 'local',
        external_id TEXT,
        confidentiality TEXT NOT NULL DEFAULT 'normal',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'todo',
        priority TEXT NOT NULL DEFAULT 'medium',
        due_at TEXT,
        estimated_minutes INTEGER NOT NULL DEFAULT 30,
        tags_json TEXT NOT NULL DEFAULT '[]',
        confidentiality TEXT NOT NULL DEFAULT 'normal',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        pinned INTEGER NOT NULL DEFAULT 0,
        confidentiality TEXT NOT NULL DEFAULT 'normal',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS meetings (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'recording',
        audio_source TEXT NOT NULL DEFAULT 'mic',
        started_at TEXT NOT NULL,
        ended_at TEXT,
        transcript_json TEXT NOT NULL DEFAULT '[]',
        suggestions_json TEXT NOT NULL DEFAULT '[]',
        detected_actions_json TEXT NOT NULL DEFAULT '[]',
        executive_summary TEXT NOT NULL DEFAULT '',
        decisions_json TEXT NOT NULL DEFAULT '[]',
        has_audio INTEGER NOT NULL DEFAULT 0,
        audio_mime TEXT NOT NULL DEFAULT 'audio/webm',
        post_data_json TEXT NOT NULL DEFAULT '{}',
        confidentiality TEXT NOT NULL DEFAULT 'restricted',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'preference',
        content TEXT NOT NULL,
        confidentiality TEXT NOT NULL DEFAULT 'normal',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        actions_json TEXT NOT NULL DEFAULT '[]',
        sources_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS brainstorms (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        goal TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        ideas_json TEXT NOT NULL DEFAULT '[]',
        confidentiality TEXT NOT NULL DEFAULT 'normal',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS dashboards (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        widgets_json TEXT NOT NULL DEFAULT '[]',
        confidentiality TEXT NOT NULL DEFAULT 'normal',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        action TEXT NOT NULL,
        model TEXT NOT NULL,
        redacted_count INTEGER NOT NULL DEFAULT 0,
        details TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
    `);
    try {
      db.exec(`ALTER TABLE messages ADD COLUMN sources_json TEXT NOT NULL DEFAULT '[]'`);
    } catch {
      // column already exists
    }
    try {
      db.exec(`ALTER TABLE meetings ADD COLUMN audio_mime TEXT NOT NULL DEFAULT 'audio/webm'`);
    } catch {
      // column already exists
    }
    try {
      db.exec(`ALTER TABLE meetings ADD COLUMN post_data_json TEXT NOT NULL DEFAULT '{}'`);
    } catch {
      // column already exists
    }
  }

  private seedDefaults(): void {
    this.run(
      `INSERT OR IGNORE INTO profiles (id, name, description, default_confidentiality) VALUES (?, ?, ?, ?)`,
      ['personal', 'Pessoal', 'Vida pessoal, rotina, organização diária e notas privadas', 'normal'],
      false
    );
    this.run(
      `INSERT OR IGNORE INTO profiles (id, name, description, default_confidentiality) VALUES (?, ?, ?, ?)`,
      ['work', 'Trabalho', 'Reuniões corporativas, entregas, decisões e sigilo reforçado', 'restricted'],
      false
    );

    const defaults: Record<string, string> = {
      chat_model: 'gemini-3.5-flash-lite',
      live_model: 'gemini-3.1-flash-live-preview',
      voice_name: 'Aoede',
      privacy_shield_enabled: 'true',
      custom_confidential_terms: JSON.stringify([]),
      auto_lock_minutes: '30',
      work_hours_start: '9',
      work_hours_end: '18',
      connectors_json: JSON.stringify({
        personal: { ...DEFAULT_CONNECTOR },
        work: { ...DEFAULT_CONNECTOR },
      }),
    };

    for (const [key, value] of Object.entries(defaults)) {
      this.run(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`, [key, value], false);
    }

    if (process.env.GEMINI_API_KEY?.trim()) {
      this.setSecret('gemini_api_key', process.env.GEMINI_API_KEY.trim());
    }
  }

  // ---- Secrets & Settings ----
  setSetting(key: string, value: string): void {
    this.run(
      `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value]
    );
  }

  getSetting(key: string, fallback = ''): string {
    const row = this.queryOne<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [key]);
    return row ? row.value : fallback;
  }

  setSecret(name: string, plainValue: string): void {
    this.assertOpen();
    if (!plainValue) {
      this.run(`DELETE FROM settings WHERE key = ?`, [`secret:${name}`]);
      return;
    }
    const encrypted = encryptText(plainValue, this.secretKey!);
    this.setSetting(`secret:${name}`, encrypted);
  }

  getSecret(name: string): string | null {
    this.assertOpen();
    const row = this.queryOne<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [`secret:${name}`]);
    if (!row) return null;
    try {
      return decryptText(row.value, this.secretKey!);
    } catch {
      return null;
    }
  }

  getSettings(): AppSettings {
    const connectorsRaw = this.getSetting('connectors_json', '{}');
    let connectors: Record<ProfileId, ProfileConnectorConfig>;
    try {
      const parsed = JSON.parse(connectorsRaw);
      connectors = {
        personal: { ...DEFAULT_CONNECTOR, ...(parsed.personal || {}) },
        work: { ...DEFAULT_CONNECTOR, ...(parsed.work || {}) },
      };
    } catch {
      connectors = { personal: { ...DEFAULT_CONNECTOR }, work: { ...DEFAULT_CONNECTOR } };
    }

    let customTerms: string[] = [];
    try {
      customTerms = JSON.parse(this.getSetting('custom_confidential_terms', '[]'));
    } catch {
      customTerms = [];
    }

    const tokens = this.getGoogleTokens();

    return {
      geminiApiKeySet: Boolean(this.getSecret('gemini_api_key')),
      chatModel: this.getSetting('chat_model', 'gemini-3.5-flash-lite'),
      liveModel: this.getSetting('live_model', 'gemini-3.1-flash-live-preview'),
      voiceName: this.getSetting('voice_name', 'Aoede'),
      privacyShieldEnabled: this.getSetting('privacy_shield_enabled', 'true') === 'true',
      customConfidentialTerms: Array.isArray(customTerms) ? customTerms : [],
      autoLockMinutes: Number(this.getSetting('auto_lock_minutes', '30')) || 30,
      workHoursStart: Number(this.getSetting('work_hours_start', '9')) || 9,
      workHoursEnd: Number(this.getSetting('work_hours_end', '18')) || 18,
      googleClientIdSet: Boolean(this.getSecret('google_client_id')),
      googleClientSecretSet: Boolean(this.getSecret('google_client_secret')),
      googleConnected: Boolean(tokens?.refreshToken || tokens?.accessToken),
      googleEmail: tokens?.email ?? null,
      connectors,
    };
  }

  updateSettings(patch: Partial<{
    geminiApiKey: string;
    chatModel: string;
    liveModel: string;
    voiceName: string;
    privacyShieldEnabled: boolean;
    customConfidentialTerms: string[];
    autoLockMinutes: number;
    workHoursStart: number;
    workHoursEnd: number;
    googleClientId: string;
    googleClientSecret: string;
  }>): AppSettings {
    if (patch.geminiApiKey !== undefined) this.setSecret('gemini_api_key', patch.geminiApiKey.trim());
    if (patch.googleClientId !== undefined) this.setSecret('google_client_id', patch.googleClientId.trim());
    if (patch.googleClientSecret !== undefined) this.setSecret('google_client_secret', patch.googleClientSecret.trim());
    if (patch.chatModel !== undefined) this.setSetting('chat_model', patch.chatModel);
    if (patch.liveModel !== undefined) this.setSetting('live_model', patch.liveModel);
    if (patch.voiceName !== undefined) this.setSetting('voice_name', patch.voiceName);
    if (patch.privacyShieldEnabled !== undefined) {
      this.setSetting('privacy_shield_enabled', patch.privacyShieldEnabled ? 'true' : 'false');
    }
    if (patch.customConfidentialTerms !== undefined) {
      this.setSetting('custom_confidential_terms', JSON.stringify(patch.customConfidentialTerms));
    }
    if (patch.autoLockMinutes !== undefined) {
      this.setSetting('auto_lock_minutes', String(Math.max(1, patch.autoLockMinutes)));
    }
    if (patch.workHoursStart !== undefined) {
      this.setSetting('work_hours_start', String(Math.min(23, Math.max(0, patch.workHoursStart))));
    }
    if (patch.workHoursEnd !== undefined) {
      this.setSetting('work_hours_end', String(Math.min(23, Math.max(1, patch.workHoursEnd))));
    }
    return this.getSettings();
  }

  getProfileConnector(profileId: ProfileId): ProfileConnectorConfig {
    return this.getSettings().connectors[profileId];
  }

  setProfileConnector(profileId: ProfileId, config: Partial<ProfileConnectorConfig>): ProfileConnectorConfig {
    const current = this.getSettings().connectors;
    current[profileId] = { ...current[profileId], ...config };
    this.setSetting('connectors_json', JSON.stringify(current));
    return current[profileId];
  }

  setGoogleTokens(tokens: GoogleTokens | null): void {
    if (!tokens) {
      this.setSecret('google_tokens', '');
      return;
    }
    this.setSecret('google_tokens', JSON.stringify(tokens));
  }

  getGoogleTokens(): GoogleTokens | null {
    const raw = this.getSecret('google_tokens');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as GoogleTokens;
    } catch {
      return null;
    }
  }

  getProfiles(): Profile[] {
    const rows = this.queryAll<{
      id: ProfileId;
      name: string;
      description: string;
      default_confidentiality: ConfidentialityLevel;
    }>(`SELECT * FROM profiles`);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      defaultConfidentiality: r.default_confidentiality,
    }));
  }

  // ---- Events ----
  private mapEvent(row: Record<string, unknown>): CalendarEvent {
    return {
      id: String(row.id),
      profileId: row.profile_id as ProfileId,
      title: String(row.title),
      description: String(row.description ?? ''),
      startAt: String(row.start_at),
      endAt: String(row.end_at),
      location: String(row.location ?? ''),
      attendees: JSON.parse(String(row.attendees_json || '[]')),
      source: (row.source as 'local' | 'google') ?? 'local',
      externalId: row.external_id ? String(row.external_id) : null,
      confidentiality: (row.confidentiality as ConfidentialityLevel) ?? 'normal',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listEvents(opts: {
    profileId: ProfileId;
    from?: string;
    to?: string;
    excludeLocalOnly?: boolean;
  }): CalendarEvent[] {
    const clauses = [`profile_id = ?`];
    const params: unknown[] = [opts.profileId];

    if (opts.from) {
      clauses.push(`end_at >= ?`);
      params.push(normalizeIso(opts.from));
    }
    if (opts.to) {
      clauses.push(`start_at <= ?`);
      params.push(normalizeIso(opts.to));
    }
    if (opts.excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }

    const rows = this.queryAll(
      `SELECT * FROM events WHERE ${clauses.join(' AND ')} ORDER BY start_at ASC`,
      params
    );
    return rows.map((r) => this.mapEvent(r));
  }

  findOverlappingEvents(
    profileId: ProfileId,
    startAt: string,
    endAt: string,
    excludeId?: string,
    excludeLocalOnly = false
  ): CalendarEvent[] {
    const clauses = [`profile_id = ?`, `start_at < ?`, `end_at > ?`];
    const params: unknown[] = [profileId, normalizeIso(endAt), normalizeIso(startAt)];
    if (excludeId) {
      clauses.push(`id != ?`);
      params.push(excludeId);
    }
    if (excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }
    const rows = this.queryAll(
      `SELECT * FROM events WHERE ${clauses.join(' AND ')} ORDER BY start_at ASC`,
      params
    );
    return rows.map((r) => this.mapEvent(r));
  }

  findFreeSlots(
    profileId: ProfileId,
    dateStr: string, // YYYY-MM-DD
    durationMinutes = 30,
    workStartHour = 9,
    workEndHour = 18,
    minStartMs?: number
  ): Array<{ startAt: string; endAt: string }> {
    const dayStart = new Date(`${dateStr}T${String(workStartHour).padStart(2, '0')}:00:00`);
    const dayEnd = new Date(`${dateStr}T${String(workEndHour).padStart(2, '0')}:00:00`);
    if (Number.isNaN(dayStart.getTime()) || Number.isNaN(dayEnd.getTime())) {
      return [];
    }

    const effectiveStartMs = minStartMs ? Math.max(dayStart.getTime(), minStartMs) : dayStart.getTime();
    if (effectiveStartMs >= dayEnd.getTime()) {
      return [];
    }

    const events = this.listEvents({
      profileId,
      from: new Date(effectiveStartMs).toISOString(),
      to: dayEnd.toISOString(),
    });

    const slots: Array<{ startAt: string; endAt: string }> = [];
    let cursor = effectiveStartMs;
    const minDurationMs = durationMinutes * 60_000;

    for (const ev of events) {
      const evStart = Math.max(effectiveStartMs, new Date(ev.startAt).getTime());
      const evEnd = Math.min(dayEnd.getTime(), new Date(ev.endAt).getTime());
      if (evStart - cursor >= minDurationMs) {
        slots.push({
          startAt: new Date(cursor).toISOString(),
          endAt: new Date(evStart).toISOString(),
        });
      }
      if (evEnd > cursor) {
        cursor = evEnd;
      }
    }

    if (dayEnd.getTime() - cursor >= minDurationMs) {
      slots.push({
        startAt: new Date(cursor).toISOString(),
        endAt: dayEnd.toISOString(),
      });
    }

    return slots;
  }

  createEvent(input: {
    profileId: ProfileId;
    title: string;
    description?: string;
    startAt: string;
    endAt: string;
    location?: string;
    attendees?: string[];
    source?: 'local' | 'google';
    externalId?: string | null;
    confidentiality?: ConfidentialityLevel;
  }): CalendarEvent {
    const id = newId('evt');
    const now = nowIso();
    this.run(
      `INSERT INTO events (id, profile_id, title, description, start_at, end_at, location, attendees_json, source, external_id, confidentiality, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.profileId,
        input.title,
        input.description ?? '',
        normalizeIso(input.startAt),
        normalizeIso(input.endAt),
        input.location ?? '',
        JSON.stringify(input.attendees ?? []),
        input.source ?? 'local',
        input.externalId ?? null,
        input.confidentiality ?? 'normal',
        now,
        now,
      ]
    );
    return this.getEventById(id)!;
  }

  getEventById(id: string): CalendarEvent | null {
    const row = this.queryOne(`SELECT * FROM events WHERE id = ?`, [id]);
    return row ? this.mapEvent(row) : null;
  }

  getEventByExternalId(profileId: ProfileId, externalId: string): CalendarEvent | null {
    const row = this.queryOne(
      `SELECT * FROM events WHERE profile_id = ? AND external_id = ?`,
      [profileId, externalId]
    );
    return row ? this.mapEvent(row) : null;
  }

  updateEvent(
    id: string,
    patch: Partial<{
      title: string;
      description: string;
      startAt: string;
      endAt: string;
      location: string;
      attendees: string[];
      confidentiality: ConfidentialityLevel;
      externalId: string | null;
      source: 'local' | 'google';
    }>
  ): CalendarEvent | null {
    const existing = this.getEventById(id);
    if (!existing) return null;
    const now = nowIso();
    this.run(
      `UPDATE events SET
        title = ?, description = ?, start_at = ?, end_at = ?, location = ?,
        attendees_json = ?, confidentiality = ?, external_id = ?, source = ?, updated_at = ?
       WHERE id = ?`,
      [
        patch.title ?? existing.title,
        patch.description ?? existing.description,
        patch.startAt ? normalizeIso(patch.startAt) : existing.startAt,
        patch.endAt ? normalizeIso(patch.endAt) : existing.endAt,
        patch.location ?? existing.location,
        JSON.stringify(patch.attendees ?? existing.attendees),
        patch.confidentiality ?? existing.confidentiality,
        patch.externalId !== undefined ? patch.externalId : existing.externalId,
        patch.source ?? existing.source,
        now,
        id,
      ]
    );
    return this.getEventById(id);
  }

  deleteEvent(id: string): boolean {
    const existing = this.getEventById(id);
    if (!existing) return false;
    this.run(`DELETE FROM events WHERE id = ?`, [id]);
    return true;
  }

  // ---- Tasks ----
  private mapTask(row: Record<string, unknown>): TaskItem {
    return {
      id: String(row.id),
      profileId: row.profile_id as ProfileId,
      title: String(row.title),
      description: String(row.description ?? ''),
      status: row.status as TaskStatus,
      priority: row.priority as TaskPriority,
      dueAt: row.due_at ? String(row.due_at) : null,
      estimatedMinutes: Number(row.estimated_minutes ?? 30),
      tags: JSON.parse(String(row.tags_json || '[]')),
      confidentiality: (row.confidentiality as ConfidentialityLevel) ?? 'normal',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listTasks(opts: {
    profileId: ProfileId;
    status?: TaskStatus;
    excludeLocalOnly?: boolean;
  }): TaskItem[] {
    const clauses = [`profile_id = ?`];
    const params: unknown[] = [opts.profileId];
    if (opts.status) {
      clauses.push(`status = ?`);
      params.push(opts.status);
    }
    if (opts.excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }
    const rows = this.queryAll(
      `SELECT * FROM tasks WHERE ${clauses.join(' AND ')}
       ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END,
                CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                COALESCE(due_at, '9999-12-31') ASC`,
      params
    );
    return rows.map((r) => this.mapTask(r));
  }

  getTaskById(id: string): TaskItem | null {
    const row = this.queryOne(`SELECT * FROM tasks WHERE id = ?`, [id]);
    return row ? this.mapTask(row) : null;
  }

  createTask(input: {
    profileId: ProfileId;
    title: string;
    description?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    dueAt?: string | null;
    estimatedMinutes?: number;
    tags?: string[];
    confidentiality?: ConfidentialityLevel;
  }): TaskItem {
    const id = newId('tsk');
    const now = nowIso();
    this.run(
      `INSERT INTO tasks (id, profile_id, title, description, status, priority, due_at, estimated_minutes, tags_json, confidentiality, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.profileId,
        input.title,
        input.description ?? '',
        input.status ?? 'todo',
        input.priority ?? 'medium',
        input.dueAt ?? null,
        input.estimatedMinutes ?? 30,
        JSON.stringify(input.tags ?? []),
        input.confidentiality ?? 'normal',
        now,
        now,
      ]
    );
    return this.getTaskById(id)!;
  }

  updateTask(
    id: string,
    patch: Partial<{
      title: string;
      description: string;
      status: TaskStatus;
      priority: TaskPriority;
      dueAt: string | null;
      estimatedMinutes: number;
      tags: string[];
      confidentiality: ConfidentialityLevel;
    }>
  ): TaskItem | null {
    const existing = this.getTaskById(id);
    if (!existing) return null;
    const now = nowIso();
    this.run(
      `UPDATE tasks SET
        title = ?, description = ?, status = ?, priority = ?, due_at = ?,
        estimated_minutes = ?, tags_json = ?, confidentiality = ?, updated_at = ?
       WHERE id = ?`,
      [
        patch.title ?? existing.title,
        patch.description ?? existing.description,
        patch.status ?? existing.status,
        patch.priority ?? existing.priority,
        patch.dueAt !== undefined ? patch.dueAt : existing.dueAt,
        patch.estimatedMinutes ?? existing.estimatedMinutes,
        JSON.stringify(patch.tags ?? existing.tags),
        patch.confidentiality ?? existing.confidentiality,
        now,
        id,
      ]
    );
    return this.getTaskById(id);
  }

  deleteTask(id: string): boolean {
    const existing = this.getTaskById(id);
    if (!existing) return false;
    this.run(`DELETE FROM tasks WHERE id = ?`, [id]);
    return true;
  }

  // ---- Notes ----
  private mapNote(row: Record<string, unknown>): NoteItem {
    return {
      id: String(row.id),
      profileId: row.profile_id as ProfileId,
      title: String(row.title),
      content: String(row.content ?? ''),
      tags: JSON.parse(String(row.tags_json || '[]')),
      pinned: Boolean(row.pinned),
      confidentiality: (row.confidentiality as ConfidentialityLevel) ?? 'normal',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listNotes(opts: {
    profileId: ProfileId;
    query?: string;
    excludeLocalOnly?: boolean;
  }): NoteItem[] {
    const clauses = [`profile_id = ?`];
    const params: unknown[] = [opts.profileId];
    if (opts.excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }
    if (opts.query?.trim()) {
      clauses.push(`(title LIKE ? OR content LIKE ? OR tags_json LIKE ?)`);
      const q = `%${opts.query.trim()}%`;
      params.push(q, q, q);
    }
    const rows = this.queryAll(
      `SELECT * FROM notes WHERE ${clauses.join(' AND ')} ORDER BY pinned DESC, updated_at DESC`,
      params
    );
    return rows.map((r) => this.mapNote(r));
  }

  getNoteById(id: string): NoteItem | null {
    const row = this.queryOne(`SELECT * FROM notes WHERE id = ?`, [id]);
    return row ? this.mapNote(row) : null;
  }

  createNote(input: {
    profileId: ProfileId;
    title: string;
    content?: string;
    tags?: string[];
    pinned?: boolean;
    confidentiality?: ConfidentialityLevel;
  }): NoteItem {
    const id = newId('nte');
    const now = nowIso();
    this.run(
      `INSERT INTO notes (id, profile_id, title, content, tags_json, pinned, confidentiality, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.profileId,
        input.title,
        input.content ?? '',
        JSON.stringify(input.tags ?? []),
        input.pinned ? 1 : 0,
        input.confidentiality ?? 'normal',
        now,
        now,
      ]
    );
    return this.getNoteById(id)!;
  }

  updateNote(
    id: string,
    patch: Partial<{
      title: string;
      content: string;
      tags: string[];
      pinned: boolean;
      confidentiality: ConfidentialityLevel;
    }>
  ): NoteItem | null {
    const existing = this.getNoteById(id);
    if (!existing) return null;
    const now = nowIso();
    this.run(
      `UPDATE notes SET title = ?, content = ?, tags_json = ?, pinned = ?, confidentiality = ?, updated_at = ? WHERE id = ?`,
      [
        patch.title ?? existing.title,
        patch.content ?? existing.content,
        JSON.stringify(patch.tags ?? existing.tags),
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned ? 1 : 0,
        patch.confidentiality ?? existing.confidentiality,
        now,
        id,
      ]
    );
    return this.getNoteById(id);
  }

  deleteNote(id: string): boolean {
    const existing = this.getNoteById(id);
    if (!existing) return false;
    this.run(`DELETE FROM notes WHERE id = ?`, [id]);
    return true;
  }

  // ---- Meetings & Encrypted Audio ----
  private normalizePostData(raw: unknown): MeetingPostData {
    const parsed = raw && typeof raw === 'object' ? (raw as Partial<MeetingPostData>) : {};
    const validLenses = new Set<MeetingLens>(['general', 'brainstorm_products', 'executive', 'commercial']);
    const lens =
      typeof parsed.meetingLens === 'string' && validLenses.has(parsed.meetingLens as MeetingLens)
        ? (parsed.meetingLens as MeetingLens)
        : 'general';
    return {
      meetingLens: lens,
      participants: Array.isArray(parsed.participants) ? parsed.participants : [],
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
      resolutions: Array.isArray(parsed.resolutions) ? parsed.resolutions : [],
      ideas: Array.isArray(parsed.ideas) ? parsed.ideas : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks : [],
      cleanedTranscriptCount:
        typeof parsed.cleanedTranscriptCount === 'number' ? parsed.cleanedTranscriptCount : 0,
      lastProcessedAt: typeof parsed.lastProcessedAt === 'string' ? parsed.lastProcessedAt : null,
      processingMode: parsed.processingMode ?? 'live_chunks',
    };
  }

  private mapMeeting(row: Record<string, unknown>): MeetingRecord {
    let rawPostData: unknown = {};
    try {
      rawPostData = JSON.parse(String(row.post_data_json || '{}'));
    } catch {
      rawPostData = {};
    }
    return {
      id: String(row.id),
      profileId: row.profile_id as ProfileId,
      title: String(row.title),
      status: (row.status as 'recording' | 'completed') ?? 'recording',
      audioSource: (row.audio_source as MeetingRecord['audioSource']) ?? 'mic',
      startedAt: String(row.started_at),
      endedAt: row.ended_at ? String(row.ended_at) : null,
      transcript: JSON.parse(String(row.transcript_json || '[]')),
      suggestions: JSON.parse(String(row.suggestions_json || '[]')),
      detectedActions: JSON.parse(String(row.detected_actions_json || '[]')),
      executiveSummary: String(row.executive_summary ?? ''),
      decisions: JSON.parse(String(row.decisions_json || '[]')),
      hasAudio: Boolean(row.has_audio),
      audioMime: String(row.audio_mime || 'audio/webm'),
      postData: this.normalizePostData(rawPostData),
      confidentiality: (row.confidentiality as ConfidentialityLevel) ?? 'restricted',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listMeetings(opts: { profileId: ProfileId; excludeLocalOnly?: boolean }): MeetingRecord[] {
    const clauses = [`profile_id = ?`];
    const params: unknown[] = [opts.profileId];
    if (opts.excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }
    const rows = this.queryAll(
      `SELECT * FROM meetings WHERE ${clauses.join(' AND ')} ORDER BY started_at DESC`,
      params
    );
    return rows.map((r) => this.mapMeeting(r));
  }

  getMeetingById(id: string): MeetingRecord | null {
    const row = this.queryOne(`SELECT * FROM meetings WHERE id = ?`, [id]);
    return row ? this.mapMeeting(row) : null;
  }

  createMeeting(input: {
    profileId: ProfileId;
    title: string;
    audioSource?: MeetingRecord['audioSource'];
    confidentiality?: ConfidentialityLevel;
    meetingLens?: MeetingLens;
  }): MeetingRecord {
    const id = newId('mtg');
    const now = nowIso();
    const initialPostData = this.normalizePostData({
      meetingLens: input.meetingLens ?? 'general',
    });
    this.run(
      `INSERT INTO meetings (id, profile_id, title, status, audio_source, started_at, post_data_json, confidentiality, created_at, updated_at)
       VALUES (?, ?, ?, 'recording', ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.profileId,
        input.title,
        input.audioSource ?? 'mic',
        now,
        JSON.stringify(initialPostData),
        input.confidentiality ?? 'restricted',
        now,
        now,
      ]
    );
    return this.getMeetingById(id)!;
  }

  updateMeeting(
    id: string,
    patch: Partial<{
      title: string;
      status: 'recording' | 'completed';
      endedAt: string | null;
      transcript: MeetingRecord['transcript'];
      suggestions: MeetingRecord['suggestions'];
      detectedActions: MeetingRecord['detectedActions'];
      executiveSummary: string;
      decisions: string[];
      hasAudio: boolean;
      audioMime: string;
      postData: MeetingPostData;
      confidentiality: ConfidentialityLevel;
    }>
  ): MeetingRecord | null {
    const existing = this.getMeetingById(id);
    if (!existing) return null;
    const now = nowIso();
    this.run(
      `UPDATE meetings SET
        title = ?, status = ?, ended_at = ?, transcript_json = ?, suggestions_json = ?,
        detected_actions_json = ?, executive_summary = ?, decisions_json = ?,
        has_audio = ?, audio_mime = ?, post_data_json = ?, confidentiality = ?, updated_at = ?
       WHERE id = ?`,
      [
        patch.title ?? existing.title,
        patch.status ?? existing.status,
        patch.endedAt !== undefined ? patch.endedAt : existing.endedAt,
        JSON.stringify(patch.transcript ?? existing.transcript),
        JSON.stringify(patch.suggestions ?? existing.suggestions),
        JSON.stringify(patch.detectedActions ?? existing.detectedActions),
        patch.executiveSummary ?? existing.executiveSummary,
        JSON.stringify(patch.decisions ?? existing.decisions),
        patch.hasAudio !== undefined ? (patch.hasAudio ? 1 : 0) : existing.hasAudio ? 1 : 0,
        patch.audioMime ?? existing.audioMime,
        JSON.stringify(patch.postData ? this.normalizePostData(patch.postData) : existing.postData),
        patch.confidentiality ?? existing.confidentiality,
        now,
        id,
      ]
    );
    return this.getMeetingById(id);
  }

  deleteMeeting(id: string): boolean {
    const existing = this.getMeetingById(id);
    if (!existing) return false;
    this.run(`DELETE FROM meetings WHERE id = ?`, [id]);
    const audioPath = path.join(this.audioDir, `${id}.enc`);
    if (fs.existsSync(audioPath)) {
      fs.unlinkSync(audioPath);
    }
    return true;
  }

  saveEncryptedAudio(meetingId: string, audioBuffer: Buffer, mimeType = 'audio/webm'): void {
    this.assertOpen();
    fs.mkdirSync(this.audioDir, { recursive: true });
    const encrypted = encryptBuffer(audioBuffer, this.audioKey!);
    const target = path.join(this.audioDir, `${meetingId}.enc`);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, encrypted);
    fs.renameSync(tmp, target);
    this.updateMeeting(meetingId, { hasAudio: true, audioMime: mimeType || 'audio/webm' });
  }

  readEncryptedAudio(meetingId: string): Buffer | null {
    this.assertOpen();
    const target = path.join(this.audioDir, `${meetingId}.enc`);
    if (!fs.existsSync(target)) return null;
    const enc = fs.readFileSync(target);
    return decryptBuffer(enc, this.audioKey!);
  }

  // ---- Memories ----
  listMemories(opts: {
    profileId: ProfileId;
    query?: string;
    excludeLocalOnly?: boolean;
  }): MemoryItem[] {
    const clauses = [`profile_id = ?`];
    const params: unknown[] = [opts.profileId];
    if (opts.excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }
    if (opts.query?.trim()) {
      clauses.push(`(content LIKE ? OR category LIKE ?)`);
      const q = `%${opts.query.trim()}%`;
      params.push(q, q);
    }
    const rows = this.queryAll(
      `SELECT * FROM memories WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`,
      params
    );
    return rows.map((r) => ({
      id: String(r.id),
      profileId: r.profile_id as ProfileId,
      category: String(r.category),
      content: String(r.content),
      confidentiality: (r.confidentiality as ConfidentialityLevel) ?? 'normal',
      createdAt: String(r.created_at),
    }));
  }

  saveMemory(input: {
    profileId: ProfileId;
    category: string;
    content: string;
    confidentiality?: ConfidentialityLevel;
  }): MemoryItem {
    const id = newId('mem');
    const now = nowIso();
    this.run(
      `INSERT INTO memories (id, profile_id, category, content, confidentiality, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.profileId, input.category, input.content, input.confidentiality ?? 'normal', now]
    );
    return {
      id,
      profileId: input.profileId,
      category: input.category,
      content: input.content,
      confidentiality: input.confidentiality ?? 'normal',
      createdAt: now,
    };
  }

  deleteMemory(id: string): boolean {
    const row = this.queryOne(`SELECT id FROM memories WHERE id = ?`, [id]);
    if (!row) return false;
    this.run(`DELETE FROM memories WHERE id = ?`, [id]);
    return true;
  }

  // ---- Conversations & Messages ----
  getOrCreateDefaultConversation(profileId: ProfileId): string {
    const existing = this.queryOne<{ id: string }>(
      `SELECT id FROM conversations WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 1`,
      [profileId]
    );
    if (existing) return existing.id;
    const id = newId('conv');
    const now = nowIso();
    this.run(
      `INSERT INTO conversations (id, profile_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      [id, profileId, `Conversa ${profileId === 'work' ? 'Trabalho' : 'Pessoal'}`, now, now]
    );
    return id;
  }

  createConversation(profileId: ProfileId, title: string): string {
    const id = newId('conv');
    const now = nowIso();
    this.run(
      `INSERT INTO conversations (id, profile_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      [id, profileId, title, now, now]
    );
    return id;
  }

  listMessages(conversationId: string, limit = 50): ChatMessage[] {
    const rows = this.queryAll(
      `SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?`,
      [conversationId, limit]
    );
    return rows.reverse().map((r) => ({
      id: String(r.id),
      conversationId: String(r.conversation_id),
      role: r.role as 'user' | 'assistant' | 'system',
      content: String(r.content),
      actionsTaken: JSON.parse(String(r.actions_json || '[]')),
      sources: JSON.parse(String(r.sources_json || '[]')),
      createdAt: String(r.created_at),
    }));
  }

  addMessage(
    conversationId: string,
    role: 'user' | 'assistant' | 'system',
    content: string,
    actionsTaken: Array<{ tool: string; summary: string }> = [],
    sources: GroundingSource[] = []
  ): ChatMessage {
    const id = newId('msg');
    const now = nowIso();
    this.run(
      `INSERT INTO messages (id, conversation_id, role, content, actions_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, conversationId, role, content, JSON.stringify(actionsTaken), JSON.stringify(sources), now],
      false
    );
    this.run(`UPDATE conversations SET updated_at = ? WHERE id = ?`, [now, conversationId]);
    return { id, conversationId, role, content, actionsTaken, sources, createdAt: now };
  }

  clearConversation(conversationId: string): void {
    this.run(`DELETE FROM messages WHERE conversation_id = ?`, [conversationId]);
  }

  // ---- Brainstorms ----
  private mapBrainstorm(row: Record<string, unknown>): BrainstormBoard {
    return {
      id: String(row.id),
      profileId: row.profile_id as ProfileId,
      title: String(row.title),
      goal: String(row.goal ?? ''),
      summary: String(row.summary ?? ''),
      ideas: JSON.parse(String(row.ideas_json || '[]')),
      confidentiality: (row.confidentiality as ConfidentialityLevel) ?? 'normal',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listBrainstorms(opts: { profileId: ProfileId; excludeLocalOnly?: boolean }): BrainstormBoard[] {
    const clauses = [`profile_id = ?`];
    const params: unknown[] = [opts.profileId];
    if (opts.excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }
    const rows = this.queryAll(
      `SELECT * FROM brainstorms WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC`,
      params
    );
    return rows.map((r) => this.mapBrainstorm(r));
  }

  getBrainstormById(id: string): BrainstormBoard | null {
    const row = this.queryOne(`SELECT * FROM brainstorms WHERE id = ?`, [id]);
    return row ? this.mapBrainstorm(row) : null;
  }

  createBrainstorm(input: {
    profileId: ProfileId;
    title: string;
    goal?: string;
    summary?: string;
    ideas?: BrainstormIdea[];
    confidentiality?: ConfidentialityLevel;
  }): BrainstormBoard {
    const id = newId('brn');
    const now = nowIso();
    this.run(
      `INSERT INTO brainstorms (id, profile_id, title, goal, summary, ideas_json, confidentiality, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.profileId,
        input.title,
        input.goal ?? '',
        input.summary ?? '',
        JSON.stringify(input.ideas ?? []),
        input.confidentiality ?? 'normal',
        now,
        now,
      ]
    );
    return this.getBrainstormById(id)!;
  }

  updateBrainstorm(
    id: string,
    patch: Partial<{
      title: string;
      goal: string;
      summary: string;
      ideas: BrainstormIdea[];
      confidentiality: ConfidentialityLevel;
    }>
  ): BrainstormBoard | null {
    const existing = this.getBrainstormById(id);
    if (!existing) return null;
    const now = nowIso();
    this.run(
      `UPDATE brainstorms SET title = ?, goal = ?, summary = ?, ideas_json = ?, confidentiality = ?, updated_at = ? WHERE id = ?`,
      [
        patch.title ?? existing.title,
        patch.goal ?? existing.goal,
        patch.summary ?? existing.summary,
        JSON.stringify(patch.ideas ?? existing.ideas),
        patch.confidentiality ?? existing.confidentiality,
        now,
        id,
      ]
    );
    return this.getBrainstormById(id);
  }

  deleteBrainstorm(id: string): boolean {
    const existing = this.getBrainstormById(id);
    if (!existing) return false;
    this.run(`DELETE FROM brainstorms WHERE id = ?`, [id]);
    return true;
  }

  // ---- Visual Dashboards ----
  private mapDashboard(row: Record<string, unknown>): VisualDashboard {
    return {
      id: String(row.id),
      profileId: row.profile_id as ProfileId,
      title: String(row.title),
      subtitle: String(row.subtitle ?? ''),
      summary: String(row.summary ?? ''),
      widgets: JSON.parse(String(row.widgets_json || '[]')),
      confidentiality: (row.confidentiality as ConfidentialityLevel) ?? 'normal',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  listDashboards(opts: { profileId: ProfileId; excludeLocalOnly?: boolean }): VisualDashboard[] {
    const clauses = [`profile_id = ?`];
    const params: unknown[] = [opts.profileId];
    if (opts.excludeLocalOnly) {
      clauses.push(`confidentiality != 'local_only'`);
    }
    const rows = this.queryAll(
      `SELECT * FROM dashboards WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC`,
      params
    );
    return rows.map((r) => this.mapDashboard(r));
  }

  getDashboardById(id: string): VisualDashboard | null {
    const row = this.queryOne(`SELECT * FROM dashboards WHERE id = ?`, [id]);
    return row ? this.mapDashboard(row) : null;
  }

  createDashboard(input: {
    profileId: ProfileId;
    title: string;
    subtitle?: string;
    summary?: string;
    widgets?: DashboardWidget[];
    confidentiality?: ConfidentialityLevel;
  }): VisualDashboard {
    const id = newId('dsh');
    const now = nowIso();
    this.run(
      `INSERT INTO dashboards (id, profile_id, title, subtitle, summary, widgets_json, confidentiality, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.profileId,
        input.title,
        input.subtitle ?? '',
        input.summary ?? '',
        JSON.stringify(input.widgets ?? []),
        input.confidentiality ?? 'normal',
        now,
        now,
      ]
    );
    return this.getDashboardById(id)!;
  }

  updateDashboard(
    id: string,
    patch: Partial<{
      title: string;
      subtitle: string;
      summary: string;
      widgets: DashboardWidget[];
      confidentiality: ConfidentialityLevel;
    }>
  ): VisualDashboard | null {
    const existing = this.getDashboardById(id);
    if (!existing) return null;
    const now = nowIso();
    this.run(
      `UPDATE dashboards SET title = ?, subtitle = ?, summary = ?, widgets_json = ?, confidentiality = ?, updated_at = ? WHERE id = ?`,
      [
        patch.title ?? existing.title,
        patch.subtitle ?? existing.subtitle,
        patch.summary ?? existing.summary,
        JSON.stringify(patch.widgets ?? existing.widgets),
        patch.confidentiality ?? existing.confidentiality,
        now,
        id,
      ]
    );
    return this.getDashboardById(id);
  }

  deleteDashboard(id: string): boolean {
    const existing = this.getDashboardById(id);
    if (!existing) return false;
    this.run(`DELETE FROM dashboards WHERE id = ?`, [id]);
    return true;
  }

  // ---- Audit Logs ----
  addAuditLog(entry: {
    profileId: ProfileId;
    action: string;
    model: string;
    redactedCount: number;
    details: string;
  }): AuditLogEntry {
    const id = newId('aud');
    const now = nowIso();
    this.run(
      `INSERT INTO audit_logs (id, profile_id, action, model, redacted_count, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, entry.profileId, entry.action, entry.model, entry.redactedCount, entry.details, now]
    );
    return { id, ...entry, createdAt: now };
  }

  listAuditLogs(limit = 100): AuditLogEntry[] {
    const rows = this.queryAll(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?`, [limit]);
    return rows.map((r) => ({
      id: String(r.id),
      profileId: r.profile_id as ProfileId,
      action: String(r.action),
      model: String(r.model),
      redactedCount: Number(r.redacted_count ?? 0),
      details: String(r.details ?? ''),
      createdAt: String(r.created_at),
    }));
  }
}
