import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import { WebSocketServer } from 'ws';
import { VaultDatabase } from './db/vaultDb.js';
import { SessionManager } from './security/session.js';
import { GoogleConnector } from './connectors/googleConnector.js';
import { createApiRouter } from './routes/api.js';
import { attachLiveRelay } from './live/liveRelay.js';

export interface AuraServerContext {
  app: express.Express;
  server: http.Server | https.Server;
  vault: VaultDatabase;
  sessions: SessionManager;
  isHttps: boolean;
}

export function createAuraServer(dataDir?: string): AuraServerContext {
  const vault = new VaultDatabase(dataDir);
  const sessions = new SessionManager(vault);
  const google = new GoogleConnector(vault);

  const app = express();
  app.use(cookieParser());
  app.use(express.json({ limit: '25mb' }));

  app.use('/api', createApiRouter({ vault, sessions, google }));

  const clientDist = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  const certPath = path.resolve(process.cwd(), 'certs', 'cert.pem');
  const keyPath = path.resolve(process.cwd(), 'certs', 'key.pem');
  const useHttps =
    process.env.USE_HTTPS === 'true' && fs.existsSync(certPath) && fs.existsSync(keyPath);

  const server = useHttps
    ? https.createServer(
        {
          cert: fs.readFileSync(certPath),
          key: fs.readFileSync(keyPath),
        },
        app
      )
    : http.createServer(app);

  const wss = new WebSocketServer({ server, path: '/ws/live' });
  attachLiveRelay({ wss, vault, sessions, google });

  return { app, server, vault, sessions, isHttps: useHttps };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const { server, vault, isHttps } = createAuraServer();
  const port = Number(process.env.PORT || (isHttps ? 3443 : 3001));

  server.listen(port, '0.0.0.0', () => {
    const proto = isHttps ? 'https' : 'http';
    console.log(`🛡️  AURA Vault Server rodando em ${proto}://0.0.0.0:${port}`);
  });

  const shutdown = () => {
    try {
      vault.persist();
    } catch {
      // ignore if locked
    }
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
