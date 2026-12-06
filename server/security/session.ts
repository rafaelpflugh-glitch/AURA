import type { Request, Response, NextFunction } from 'express';
import { generateTokenHex } from './crypto.js';
import type { VaultDatabase } from '../db/vaultDb.js';

export class SessionManager {
  private activeToken: string | null = null;
  private lockTimer: NodeJS.Timeout | null = null;
  private readonly vault: VaultDatabase;

  constructor(vault: VaultDatabase) {
    this.vault = vault;
  }

  issueSession(): string {
    this.activeToken = generateTokenHex(32);
    this.resetIdleTimer();
    return this.activeToken;
  }

  revokeSession(): void {
    this.activeToken = null;
    if (this.lockTimer) {
      clearTimeout(this.lockTimer);
      this.lockTimer = null;
    }
    this.vault.lock();
  }

  resetIdleTimer(): void {
    if (this.lockTimer) {
      clearTimeout(this.lockTimer);
      this.lockTimer = null;
    }
    if (!this.vault.isUnlocked()) return;
    let minutes = 30;
    try {
      minutes = this.vault.getSettings().autoLockMinutes || 30;
    } catch {
      minutes = 30;
    }
    this.lockTimer = setTimeout(() => {
      this.revokeSession();
    }, minutes * 60_000);
    this.lockTimer.unref?.();
  }

  extractToken(req: {
    headers: Record<string, string | string[] | undefined>;
    cookies?: Record<string, string>;
    query?: Record<string, unknown>;
  }): string | null {
    const headerToken = req.headers['x-aura-token'];
    if (typeof headerToken === 'string' && headerToken) return headerToken;
    const cookieToken = req.cookies?.aura_session;
    if (typeof cookieToken === 'string' && cookieToken) return cookieToken;
    const queryToken = req.query?.token;
    if (typeof queryToken === 'string' && queryToken) return queryToken;
    return null;
  }

  isAuthorized(token: string | null): boolean {
    if (!this.vault.isUnlocked() || !this.activeToken || !token) {
      return false;
    }
    const valid = token === this.activeToken;
    if (valid) {
      this.resetIdleTimer();
    }
    return valid;
  }

  requireUnlocked = (req: Request, res: Response, next: NextFunction): void => {
    if (!this.vault.isInitialized()) {
      res.status(423).json({ error: 'VAULT_NOT_INITIALIZED', message: 'Cofre ainda não configurado.' });
      return;
    }
    if (!this.vault.isUnlocked()) {
      res.status(423).json({ error: 'VAULT_LOCKED', message: 'Cofre bloqueado. Desbloqueie para continuar.' });
      return;
    }
    const token = this.extractToken(req as unknown as {
      headers: Record<string, string | string[] | undefined>;
      cookies?: Record<string, string>;
      query?: Record<string, unknown>;
    });
    if (!this.isAuthorized(token)) {
      res.status(423).json({ error: 'SESSION_EXPIRED', message: 'Sessão expirada ou inválida. Desbloqueie o cofre.' });
      return;
    }
    next();
  };
}
