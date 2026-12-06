import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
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
  server: http.Server;
  httpsServer?: https.Server;
  vault: VaultDatabase;
  sessions: SessionManager;
  isHttps: boolean;
}

function getLocalLanIps(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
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

  const server = http.createServer(app);
  const wssHttp = new WebSocketServer({ server, path: '/ws/live' });
  attachLiveRelay({ wss: wssHttp, vault, sessions, google });

  const certPath = path.resolve(process.cwd(), 'certs', 'cert.pem');
  const keyPath = path.resolve(process.cwd(), 'certs', 'key.pem');
  const hasCerts =
    process.env.DISABLE_HTTPS !== 'true' && fs.existsSync(certPath) && fs.existsSync(keyPath);

  let httpsServer: https.Server | undefined;
  if (hasCerts) {
    httpsServer = https.createServer(
      {
        cert: fs.readFileSync(certPath),
        key: fs.readFileSync(keyPath),
      },
      app
    );
    const wssHttps = new WebSocketServer({ server: httpsServer, path: '/ws/live' });
    attachLiveRelay({ wss: wssHttps, vault, sessions, google });
  }

  return { app, server, httpsServer, vault, sessions, isHttps: Boolean(httpsServer) };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const { server, httpsServer, vault } = createAuraServer();
  const httpPort = Number(process.env.PORT || 3001);
  const httpsPort = Number(process.env.HTTPS_PORT || 3443);

  server.listen(httpPort, '0.0.0.0', () => {
    console.log(`🛡️  AURA (PC):      http://localhost:${httpPort}`);
  });

  if (httpsServer) {
    httpsServer.listen(httpsPort, '0.0.0.0', () => {
      const ips = getLocalLanIps();
      if (ips.length > 0) {
        console.log('📱 AURA (Celular HTTPS / PWA):');
        for (const ip of ips) {
          console.log(`   https://${ip}:${httpsPort}`);
        }
      } else {
        console.log(`📱 AURA (HTTPS): https://localhost:${httpsPort}`);
      }
    });
  }

  const shutdown = () => {
    try {
      vault.persist();
    } catch {
      // ignore if locked
    }
    server.close(() => {
      if (httpsServer) {
        httpsServer.close(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
