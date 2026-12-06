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

const VIRTUAL_MAC_PREFIXES = [
  '0a:00:27:', // VirtualBox Host-Only
  '00:50:56:', // VMware
  '00:0c:29:', // VMware
  '00:15:5d:', // Hyper-V / WSL
  '02:42:', // Docker bridge
];

export function isVirtualInterface(name: string, ip: string, mac?: string): boolean {
  const lowerName = (name || '').toLowerCase();
  if (VIRTUAL_KEYWORDS.some((kw) => lowerName.includes(kw))) {
    return true;
  }
  const lowerMac = (mac || '').toLowerCase();
  if (lowerMac && VIRTUAL_MAC_PREFIXES.some((prefix) => lowerMac.startsWith(prefix))) {
    return true;
  }
  if (ip.startsWith('192.168.56.') || ip.startsWith('192.168.99.') || ip.startsWith('169.254.')) {
    return true;
  }
  return false;
}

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
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !seenIps.has(iface.address)) {
        seenIps.add(iface.address);
        list.push({
          interfaceName: name,
          ip: iface.address,
          isVirtual: isVirtualInterface(name, iface.address, iface.mac),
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
