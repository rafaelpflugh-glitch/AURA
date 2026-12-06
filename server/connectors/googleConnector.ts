import type { VaultDatabase } from '../db/vaultDb.js';
import type { GoogleTokens, ProfileId } from '../types.js';

export interface EmailSummary {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export class GoogleConnector {
  private readonly vault: VaultDatabase;

  constructor(vault: VaultDatabase) {
    this.vault = vault;
  }

  getRequiredScopes(): string[] {
    const settings = this.vault.getSettings();
    const scopes = new Set<string>(['https://www.googleapis.com/auth/userinfo.email']);

    for (const profileId of ['personal', 'work'] as ProfileId[]) {
      const cfg = settings.connectors[profileId];
      if (!cfg.enabled) continue;
      if (cfg.calendarRead && !cfg.calendarWrite) {
        scopes.add('https://www.googleapis.com/auth/calendar.readonly');
      }
      if (cfg.calendarWrite) {
        scopes.add('https://www.googleapis.com/auth/calendar');
      }
      if (cfg.gmailRead) {
        scopes.add('https://www.googleapis.com/auth/gmail.readonly');
      }
      if (cfg.gmailDraft) {
        scopes.add('https://www.googleapis.com/auth/gmail.compose');
      }
    }
    return [...scopes];
  }

  getAuthUrl(redirectUri: string): string {
    const clientId = this.vault.getSecret('google_client_id');
    if (!clientId) {
      throw new Error('Configure o Google Client ID nas configurações antes de conectar.');
    }
    const scopes = this.getRequiredScopes();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      scope: scopes.join(' '),
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async handleCallback(code: string, redirectUri: string): Promise<GoogleTokens> {
    const clientId = this.vault.getSecret('google_client_id');
    const clientSecret = this.vault.getSecret('google_client_secret');
    if (!clientId || !clientSecret) {
      throw new Error('Google Client ID e Client Secret são obrigatórios.');
    }

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Falha ao trocar código OAuth: ${body}`);
    }

    const data = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      scope?: string;
    };

    const existing = this.vault.getGoogleTokens();
    let email = existing?.email;
    try {
      const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      if (userRes.ok) {
        const userData = (await userRes.json()) as { email?: string };
        email = userData.email ?? email;
      }
    } catch {
      // optional email lookup
    }

    const tokens: GoogleTokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || existing?.refreshToken || '',
      expiryDate: Date.now() + (data.expires_in - 60) * 1000,
      scope: data.scope || '',
      email,
    };

    this.vault.setGoogleTokens(tokens);
    return tokens;
  }

  private async getValidAccessToken(): Promise<string> {
    const tokens = this.vault.getGoogleTokens();
    if (!tokens) {
      throw new Error('Conta Google não conectada.');
    }

    if (Date.now() < tokens.expiryDate && tokens.accessToken) {
      return tokens.accessToken;
    }

    if (!tokens.refreshToken) {
      throw new Error('Sessão Google expirada. Reconecte nas configurações.');
    }

    const clientId = this.vault.getSecret('google_client_id');
    const clientSecret = this.vault.getSecret('google_client_secret');
    if (!clientId || !clientSecret) {
      throw new Error('Credenciais Google OAuth ausentes.');
    }

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: tokens.refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!res.ok) {
      throw new Error('Não foi possível renovar o token do Google. Reconecte a conta.');
    }

    const data = (await res.json()) as { access_token: string; expires_in: number };
    const updated: GoogleTokens = {
      ...tokens,
      accessToken: data.access_token,
      expiryDate: Date.now() + (data.expires_in - 60) * 1000,
    };
    this.vault.setGoogleTokens(updated);
    return updated.accessToken;
  }

  async syncCalendar(profileId: ProfileId): Promise<{ imported: number; updated: number }> {
    const cfg = this.vault.getProfileConnector(profileId);
    if (!cfg.enabled || !cfg.calendarRead) {
      throw new Error(`Leitura do Google Calendar não está habilitada para o perfil ${profileId}.`);
    }

    const token = await this.getValidAccessToken();
    const timeMin = new Date(Date.now() - 24 * 3600_000).toISOString();
    const timeMax = new Date(Date.now() + 30 * 24 * 3600_000).toISOString();

    const params = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      timeMin,
      timeMax,
      maxResults: '100',
    });

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Erro ao ler Google Calendar: ${text}`);
    }

    const payload = (await res.json()) as {
      items?: Array<{
        id: string;
        summary?: string;
        description?: string;
        location?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
        attendees?: Array<{ email?: string }>;
      }>;
    };

    let imported = 0;
    let updated = 0;

    for (const item of payload.items || []) {
      const startAt = item.start?.dateTime || (item.start?.date ? `${item.start.date}T09:00:00.000Z` : null);
      const endAt = item.end?.dateTime || (item.end?.date ? `${item.end.date}T10:00:00.000Z` : null);
      if (!startAt || !endAt) continue;

      const existing = this.vault.getEventByExternalId(profileId, item.id);
      const attendees = (item.attendees || []).map((a) => a.email || '').filter(Boolean);

      if (existing) {
        this.vault.updateEvent(existing.id, {
          title: item.summary || '(Sem título)',
          description: item.description || '',
          startAt,
          endAt,
          location: item.location || '',
          attendees,
        });
        updated += 1;
      } else {
        this.vault.createEvent({
          profileId,
          title: item.summary || '(Sem título)',
          description: item.description || '',
          startAt,
          endAt,
          location: item.location || '',
          attendees,
          source: 'google',
          externalId: item.id,
          confidentiality: 'normal',
        });
        imported += 1;
      }
    }

    return { imported, updated };
  }

  async pushEventToGoogle(profileId: ProfileId, eventId: string): Promise<string | null> {
    const cfg = this.vault.getProfileConnector(profileId);
    if (!cfg.enabled || !cfg.calendarWrite) return null;
    const ev = this.vault.getEventById(eventId);
    if (!ev || ev.confidentiality === 'local_only') return null;

    const token = await this.getValidAccessToken();
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: ev.title,
        description: ev.description,
        location: ev.location,
        start: { dateTime: ev.startAt },
        end: { dateTime: ev.endAt },
      }),
    });

    if (!res.ok) return null;
    const created = (await res.json()) as { id?: string };
    if (created.id) {
      this.vault.updateEvent(ev.id, { externalId: created.id, source: 'google' });
      return created.id;
    }
    return null;
  }

  async listEmails(profileId: ProfileId, query = 'is:unread', maxResults = 8): Promise<EmailSummary[]> {
    const cfg = this.vault.getProfileConnector(profileId);
    if (!cfg.enabled || !cfg.gmailRead) {
      throw new Error(`Leitura do Gmail não está habilitada para o perfil ${profileId}.`);
    }

    const token = await this.getValidAccessToken();
    const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=${Math.min(15, maxResults)}`;
    const listRes = await fetch(listUrl, { headers: { Authorization: `Bearer ${token}` } });
    if (!listRes.ok) {
      throw new Error(`Erro ao consultar Gmail: ${await listRes.text()}`);
    }

    const listJson = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
    const messages = listJson.messages || [];
    const results: EmailSummary[] = [];

    for (const msg of messages.slice(0, maxResults)) {
      const detailRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!detailRes.ok) continue;
      const detail = (await detailRes.json()) as {
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      };
      const headers = detail.payload?.headers || [];
      const getHeader = (name: string) => headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

      results.push({
        id: detail.id,
        threadId: detail.threadId,
        from: getHeader('From'),
        subject: getHeader('Subject') || '(Sem assunto)',
        date: getHeader('Date'),
        snippet: detail.snippet || '',
      });
    }

    return results;
  }

  async createEmailDraft(
    profileId: ProfileId,
    to: string,
    subject: string,
    body: string
  ): Promise<{ draftId: string }> {
    const cfg = this.vault.getProfileConnector(profileId);
    if (!cfg.enabled || !cfg.gmailDraft) {
      throw new Error(`Criação de rascunhos no Gmail não está habilitada para o perfil ${profileId}.`);
    }

    const token = await this.getValidAccessToken();
    const rawMime = [
      `To: ${to}`,
      `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      body,
    ].join('\r\n');

    const encoded = Buffer.from(rawMime, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: { raw: encoded } }),
    });

    if (!res.ok) {
      throw new Error(`Erro ao criar rascunho no Gmail: ${await res.text()}`);
    }
    const created = (await res.json()) as { id: string };
    return { draftId: created.id };
  }
}
