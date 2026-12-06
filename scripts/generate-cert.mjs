import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import selfsigned from 'selfsigned';

const isCheck = process.argv.includes('--check');

function getLocalLanIps() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

const lanIps = getLocalLanIps();
const altNames = [
  { type: 2, value: 'localhost' },
  { type: 7, ip: '127.0.0.1' },
  ...lanIps.map((ip) => ({ type: 7, ip })),
];

if (isCheck) {
  console.log('Certificate generator ready. Detected LAN IPs:', lanIps.join(', ') || 'none');
  process.exit(0);
}

const attrs = [{ name: 'commonName', value: 'AURA Local Vault' }];
const pems = selfsigned.generate(attrs, {
  days: 365,
  keySize: 2048,
  algorithm: 'sha256',
  extensions: [{ name: 'subjectAltName', altNames }],
});

const certDir = path.resolve(process.cwd(), 'certs');
fs.mkdirSync(certDir, { recursive: true });
fs.writeFileSync(path.join(certDir, 'cert.pem'), pems.cert, 'utf8');
fs.writeFileSync(path.join(certDir, 'key.pem'), pems.private, 'utf8');

console.log('✅ Certificados HTTPS gerados em certs/cert.pem e certs/key.pem');
console.log('Para iniciar com HTTPS para celular/PWA:');
console.log('  $env:USE_HTTPS="true"; npm run build; npm start');
console.log('URLs disponíveis:');
console.log('  https://localhost:3443');
for (const ip of lanIps) {
  console.log(`  https://${ip}:3443`);
}
