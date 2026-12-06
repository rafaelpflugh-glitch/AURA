import os from 'node:os';

export interface LanCandidate {
  interfaceName: string;
  ip: string;
  isVirtual: boolean;
}

const VIRTUAL_KEYWORDS = [
  'vethernet',
  'wsl',
  'docker',
  'hyper-v',
  'vmware',
  'virtualbox',
  'tailscale',
  'zerotier',
  'loopback',
];

function scoreCandidate(c: LanCandidate): number {
  let score = 0;
  if (!c.isVirtual) score += 1000;
  const lower = c.interfaceName.toLowerCase();
  if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan')) {
    score += 300;
  } else if (lower.includes('ethernet')) {
    score += 200;
  }
  if (c.ip.startsWith('192.168.')) {
    score += 100;
  } else if (c.ip.startsWith('10.')) {
    score += 60;
  } else if (c.ip.startsWith('172.')) {
    score += 40;
  }
  return score;
}

export function getPrioritizedLanInterfaces(): LanCandidate[] {
  const interfaces = os.networkInterfaces();
  const seenIps = new Set<string>();
  const list: LanCandidate[] = [];

  for (const name of Object.keys(interfaces)) {
    const lowerName = name.toLowerCase();
    const isVirtual = VIRTUAL_KEYWORDS.some((kw) => lowerName.includes(kw));
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !seenIps.has(iface.address)) {
        seenIps.add(iface.address);
        list.push({
          interfaceName: name,
          ip: iface.address,
          isVirtual,
        });
      }
    }
  }

  list.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
  return list;
}

export function getLocalLanIps(): string[] {
  return getPrioritizedLanInterfaces().map((c) => c.ip);
}
