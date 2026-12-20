import type { IPDRRecord } from '@/types/records';

export type AppCategory =
  | 'Messaging'
  | 'Social Media'
  | 'VPN / Privacy'
  | 'Streaming'
  | 'Cloud / Email'
  | 'DNS / Infra'
  | 'Web / Other';

export interface AppSignatureRule {
  id: string;
  appName: string;
  category: AppCategory;
  domains: string[];
  ipPrefixes: string[];
  ports: number[];
  isBuiltIn: boolean;
}

export interface AppMatchResult {
  appName: string;
  category: AppCategory;
  matchedBy: 'domain' | 'ip' | 'port' | 'fallback';
  confidence: 'High' | 'Medium' | 'Low';
}

export const APP_CATEGORIES: AppCategory[] = [
  'Messaging',
  'Social Media',
  'VPN / Privacy',
  'Streaming',
  'Cloud / Email',
  'DNS / Infra',
  'Web / Other',
];

export const DEFAULT_APP_RULES: AppSignatureRule[] = [
  {
    id: 'rule-whatsapp',
    appName: 'WhatsApp',
    category: 'Messaging',
    domains: ['whatsapp.com', 'whatsapp.net', 'wa.me'],
    ipPrefixes: [],
    ports: [5222, 5223],
    isBuiltIn: true,
  },
  {
    id: 'rule-telegram',
    appName: 'Telegram',
    category: 'Messaging',
    domains: ['telegram.org', 't.me', 'telegram.me'],
    ipPrefixes: ['149.154.160.0/20', '91.108.4.0/22', '91.108.56.0/22'],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-signal',
    appName: 'Signal',
    category: 'Messaging',
    domains: ['signal.org', 'whispersystems.org'],
    ipPrefixes: [],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-imo',
    appName: 'IMO',
    category: 'Messaging',
    domains: ['imo.im', 'imoim.net'],
    ipPrefixes: [],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-facebook',
    appName: 'Facebook',
    category: 'Social Media',
    domains: ['facebook.com', 'fbcdn.net', 'fb.com', 'messenger.com'],
    ipPrefixes: ['31.13.64.0/18', '185.60.216.0/22'],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-instagram',
    appName: 'Instagram',
    category: 'Social Media',
    domains: ['instagram.com', 'cdninstagram.com'],
    ipPrefixes: [],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-tiktok',
    appName: 'TikTok',
    category: 'Social Media',
    domains: ['tiktok.com', 'tiktokcdn.com', 'musical.ly'],
    ipPrefixes: [],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-youtube',
    appName: 'YouTube',
    category: 'Streaming',
    domains: ['youtube.com', 'youtu.be', 'googlevideo.com'],
    ipPrefixes: [],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-vpn',
    appName: 'VPN / Tunnel',
    category: 'VPN / Privacy',
    domains: [
      'vpn',
      'openvpn',
      'wireguard',
      'nordvpn',
      'expressvpn',
      'protonvpn',
      'mullvad',
      'surfshark',
      'torproject',
    ],
    ipPrefixes: [],
    ports: [1194, 51820, 500, 4500, 1701, 1723, 9001],
    isBuiltIn: true,
  },
  {
    id: 'rule-google',
    appName: 'Google Services',
    category: 'Cloud / Email',
    domains: ['google.com', 'googleapis.com', 'gstatic.com', 'gmail.com'],
    ipPrefixes: ['142.250.0.0/15', '172.217.0.0/16'],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-apple',
    appName: 'Apple / iCloud',
    category: 'Cloud / Email',
    domains: ['icloud.com', 'apple.com', 'mzstatic.com'],
    ipPrefixes: ['17.0.0.0/8'],
    ports: [],
    isBuiltIn: true,
  },
  {
    id: 'rule-dns',
    appName: 'DNS / Infrastructure',
    category: 'DNS / Infra',
    domains: ['dns.google', 'cloudflare-dns.com', 'quad9.net'],
    ipPrefixes: ['8.8.8.8/32', '8.8.4.4/32', '1.1.1.1/32', '1.0.0.1/32'],
    ports: [53, 853],
    isBuiltIn: true,
  },
  {
    id: 'rule-meta-ip',
    appName: 'Meta Network (Generic)',
    category: 'Social Media',
    domains: [],
    ipPrefixes: ['157.240.0.0/16'],
    ports: [],
    isBuiltIn: true,
  },
];

const RULES_STORAGE_KEY = 'cdr_ipdr_app_rules_v2';

export function ipv4ToUint32(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    num = ((num << 8) | octet) >>> 0;
  }
  return num;
}

export function matchesCidrOrPrefix(ip: string, pattern: string): boolean {
  const cleanIp = ip.trim();
  const cleanPat = pattern.trim();
  if (!cleanIp || !cleanPat) return false;

  if (cleanPat.includes('/')) {
    const [netStr, prefixStr] = cleanPat.split('/');
    const prefixLen = Number(prefixStr);
    if (!Number.isInteger(prefixLen) || prefixLen < 0 || prefixLen > 32) return false;
    const ipInt = ipv4ToUint32(cleanIp);
    const netInt = ipv4ToUint32(netStr);
    if (ipInt === null || netInt === null) return false;
    const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
    return (ipInt & mask) === (netInt & mask);
  }

  return cleanIp.startsWith(cleanPat);
}

export function loadAppRules(): AppSignatureRule[] {
  try {
    const raw = localStorage.getItem(RULES_STORAGE_KEY);
    if (!raw) return DEFAULT_APP_RULES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to defaults if storage is malformed
  }
  return DEFAULT_APP_RULES;
}

export function saveAppRules(rules: AppSignatureRule[]): void {
  localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(rules));
}

export function resetAppRules(): AppSignatureRule[] {
  localStorage.removeItem(RULES_STORAGE_KEY);
  return DEFAULT_APP_RULES;
}

export function identifyIpdrApp(
  record: IPDRRecord,
  rules: AppSignatureRule[]
): AppMatchResult {
  const domain = (record.domain ?? '').trim().toLowerCase();
  const destIp = (record.destIp ?? '').trim();
  const destPort = record.destPort;

  // 1. Domain / SNI match (High confidence)
  if (domain) {
    for (const rule of rules) {
      for (const d of rule.domains) {
        const needle = d.trim().toLowerCase();
        if (!needle) continue;
        if (domain === needle || domain.endsWith(`.${needle}`) || domain.includes(needle)) {
          return {
            appName: rule.appName,
            category: rule.category,
            matchedBy: 'domain',
            confidence: 'High',
          };
        }
      }
    }
  }

  // 2. IPv4 CIDR bitmask / prefix match (Medium confidence)
  if (destIp) {
    for (const rule of rules) {
      for (const prefix of rule.ipPrefixes) {
        if (matchesCidrOrPrefix(destIp, prefix)) {
          return {
            appName: rule.appName,
            category: rule.category,
            matchedBy: 'ip',
            confidence: 'Medium',
          };
        }
      }
    }
  }

  // 3. Port match (Medium confidence)
  if (typeof destPort === 'number') {
    for (const rule of rules) {
      if (rule.ports.includes(destPort)) {
        return {
          appName: rule.appName,
          category: rule.category,
          matchedBy: 'port',
          confidence: 'Medium',
        };
      }
    }
  }

  // 4. Fallback (Low confidence)
  if (destPort === 443) {
    return {
      appName: 'HTTPS Web',
      category: 'Web / Other',
      matchedBy: 'fallback',
      confidence: 'Low',
    };
  }
  if (destPort === 80) {
    return {
      appName: 'HTTP Web',
      category: 'Web / Other',
      matchedBy: 'fallback',
      confidence: 'Low',
    };
  }

  return {
    appName: 'Unknown Traffic',
    category: 'Web / Other',
    matchedBy: 'fallback',
    confidence: 'Low',
  };
}
