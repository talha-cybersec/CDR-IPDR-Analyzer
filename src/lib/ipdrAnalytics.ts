import type { CDRRecord, IPDRRecord } from '@/types/records';
import {
  identifyIpdrApp,
  type AppCategory,
  type AppMatchResult,
  type AppSignatureRule,
} from './appSignatures';

export interface EnrichedIPDRRecord extends IPDRRecord {
  appName: string;
  appCategory: AppCategory;
  matchedBy: AppMatchResult['matchedBy'];
  matchConfidence: AppMatchResult['confidence'];
}

export interface IpdrOverviewStats {
  totalSessions: number;
  totalBytes: number;
  totalBytesUp: number;
  totalBytesDown: number;
  totalDurationSec: number;
  uniqueSubscribers: number;
  uniqueDestIps: number;
  uniqueDomains: number;
  identifiedApps: number;
  messagingSessions: number;
  vpnSessions: number;
  firstTimestamp?: number;
  lastTimestamp?: number;
}

export interface AppBreakdownItem {
  appName: string;
  category: AppCategory;
  sessions: number;
  totalBytes: number;
  bytesUp: number;
  bytesDown: number;
  uniqueUsers: number;
}

export interface DestinationStat {
  target: string;
  destIp?: string;
  appName: string;
  category: AppCategory;
  sessions: number;
  totalBytes: number;
  ports: number[];
}

export interface PortProtocolStat {
  key: string;
  protocol: string;
  port?: number;
  sessions: number;
  totalBytes: number;
}

export interface IpdrHourlyPoint {
  hour: string;
  sessions: number;
  volumeMb: number;
}

export interface UnifiedEvent {
  id: string;
  source: 'cdr' | 'ipdr';
  timestamp: number;
  timestampIso: string;
  msisdn: string;
  linkedViaImei: boolean;
  imei?: string;
  location?: string;
  cellId?: string;
  categoryLabel: string;
  title: string;
  subtitle: string;
  durationSec: number;
  bytes?: number;
  isHighlightApp?: boolean;
  rawCdr?: CDRRecord;
  rawIpdr?: EnrichedIPDRRecord;
}

export interface CorrelationFinding {
  id: string;
  cdrTime: number;
  cdrTimeIso: string;
  cdrSummary: string;
  ipdrTime: number;
  ipdrTimeIso: string;
  ipdrSummary: string;
  deltaMinutes: number;
  appName: string;
  appCategory: AppCategory;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(2)} ${units[idx]}`;
}

export function enrichIpdrRecords(
  records: IPDRRecord[],
  rules: AppSignatureRule[]
): EnrichedIPDRRecord[] {
  return records.map((r) => {
    const match = identifyIpdrApp(r, rules);
    return {
      ...r,
      appName: match.appName,
      appCategory: match.category,
      matchedBy: match.matchedBy,
      matchConfidence: match.confidence,
    };
  });
}

export function computeIpdrOverview(records: EnrichedIPDRRecord[]): IpdrOverviewStats {
  const subs = new Set<string>();
  const destIps = new Set<string>();
  const domains = new Set<string>();
  const apps = new Set<string>();

  let totalBytes = 0;
  let totalBytesUp = 0;
  let totalBytesDown = 0;
  let totalDurationSec = 0;
  let messagingSessions = 0;
  let vpnSessions = 0;
  let firstTimestamp: number | undefined;
  let lastTimestamp: number | undefined;

  for (const r of records) {
    if (r.msisdn) subs.add(r.msisdn);
    if (r.destIp) destIps.add(r.destIp);
    if (r.domain) domains.add(r.domain);
    if (r.matchedBy !== 'fallback') apps.add(r.appName);

    const up = r.bytesUp ?? 0;
    const down = r.bytesDown ?? 0;
    const tot = r.totalBytes ?? up + down;
    totalBytesUp += up;
    totalBytesDown += down;
    totalBytes += tot;
    totalDurationSec += r.duration || 0;

    if (r.appCategory === 'Messaging') messagingSessions += 1;
    if (r.appCategory === 'VPN / Privacy') vpnSessions += 1;

    if (firstTimestamp === undefined || r.startTime < firstTimestamp) firstTimestamp = r.startTime;
    if (lastTimestamp === undefined || r.startTime > lastTimestamp) lastTimestamp = r.startTime;
  }

  return {
    totalSessions: records.length,
    totalBytes,
    totalBytesUp,
    totalBytesDown,
    totalDurationSec,
    uniqueSubscribers: subs.size,
    uniqueDestIps: destIps.size,
    uniqueDomains: domains.size,
    identifiedApps: apps.size,
    messagingSessions,
    vpnSessions,
    firstTimestamp,
    lastTimestamp,
  };
}

export function computeAppBreakdown(records: EnrichedIPDRRecord[]): AppBreakdownItem[] {
  const map = new Map<
    string,
    {
      appName: string;
      category: AppCategory;
      sessions: number;
      totalBytes: number;
      bytesUp: number;
      bytesDown: number;
      users: Set<string>;
    }
  >();

  for (const r of records) {
    const cur = map.get(r.appName) ?? {
      appName: r.appName,
      category: r.appCategory,
      sessions: 0,
      totalBytes: 0,
      bytesUp: 0,
      bytesDown: 0,
      users: new Set(),
    };
    const up = r.bytesUp ?? 0;
    const down = r.bytesDown ?? 0;
    cur.sessions += 1;
    cur.bytesUp += up;
    cur.bytesDown += down;
    cur.totalBytes += r.totalBytes ?? up + down;
    if (r.msisdn) cur.users.add(r.msisdn);
    map.set(r.appName, cur);
  }

  return Array.from(map.values())
    .map((v) => ({
      appName: v.appName,
      category: v.category,
      sessions: v.sessions,
      totalBytes: v.totalBytes,
      bytesUp: v.bytesUp,
      bytesDown: v.bytesDown,
      uniqueUsers: v.users.size,
    }))
    .sort((a, b) => b.sessions - a.sessions || b.totalBytes - a.totalBytes);
}

export function computeTopDestinations(records: EnrichedIPDRRecord[]): DestinationStat[] {
  const map = new Map<
    string,
    {
      target: string;
      destIp?: string;
      appName: string;
      category: AppCategory;
      sessions: number;
      totalBytes: number;
      ports: Set<number>;
    }
  >();

  for (const r of records) {
    const target = r.domain || r.destIp || 'Unknown';
    const cur = map.get(target) ?? {
      target,
      destIp: r.destIp,
      appName: r.appName,
      category: r.appCategory,
      sessions: 0,
      totalBytes: 0,
      ports: new Set(),
    };
    cur.sessions += 1;
    cur.totalBytes += r.totalBytes ?? (r.bytesUp ?? 0) + (r.bytesDown ?? 0);
    if (!cur.destIp && r.destIp) cur.destIp = r.destIp;
    if (typeof r.destPort === 'number') cur.ports.add(r.destPort);
    map.set(target, cur);
  }

  return Array.from(map.values())
    .map((v) => ({
      target: v.target,
      destIp: v.destIp,
      appName: v.appName,
      category: v.category,
      sessions: v.sessions,
      totalBytes: v.totalBytes,
      ports: Array.from(v.ports).sort((a, b) => a - b),
    }))
    .sort((a, b) => b.sessions - a.sessions || b.totalBytes - a.totalBytes);
}

export function computePortProtocolStats(records: EnrichedIPDRRecord[]): PortProtocolStat[] {
  const map = new Map<string, PortProtocolStat>();

  for (const r of records) {
    const proto = r.protocol || 'IP';
    const key = `${proto}:${r.destPort ?? 'N/A'}`;
    const cur = map.get(key) ?? {
      key,
      protocol: proto,
      port: r.destPort,
      sessions: 0,
      totalBytes: 0,
    };
    cur.sessions += 1;
    cur.totalBytes += r.totalBytes ?? (r.bytesUp ?? 0) + (r.bytesDown ?? 0);
    map.set(key, cur);
  }

  return Array.from(map.values()).sort((a, b) => b.sessions - a.sessions);
}

export function computeIpdrHourlyActivity(records: EnrichedIPDRRecord[]): IpdrHourlyPoint[] {
  const buckets = Array.from({ length: 24 }, (_, h) => ({
    hour: String(h).padStart(2, '0'),
    sessions: 0,
    bytes: 0,
  }));

  for (const r of records) {
    const h = new Date(r.startTime).getHours();
    const b = buckets[h];
    if (!b) continue;
    b.sessions += 1;
    b.bytes += r.totalBytes ?? (r.bytesUp ?? 0) + (r.bytesDown ?? 0);
  }

  return buckets.map((b) => ({
    hour: b.hour,
    sessions: b.sessions,
    volumeMb: Number((b.bytes / (1024 * 1024)).toFixed(2)),
  }));
}

export function computeUnifiedTimeline(
  cdrRecords: CDRRecord[],
  ipdrRecords: EnrichedIPDRRecord[],
  targetNumber: string,
  includeSharedImei: boolean
): {
  events: UnifiedEvent[];
  correlations: CorrelationFinding[];
  targetImeis: string[];
} {
  // Collect IMEIs belonging to the target MSISDN
  const imeiSet = new Set<string>();
  for (const c of cdrRecords) {
    if (c.imei && (c.caller === targetNumber || (c.callee === targetNumber && c.direction === 'incoming'))) {
      imeiSet.add(c.imei);
    }
  }
  for (const ip of ipdrRecords) {
    if (ip.imei && ip.msisdn === targetNumber) {
      imeiSet.add(ip.imei);
    }
  }

  const events: UnifiedEvent[] = [];

  for (const c of cdrRecords) {
    const directMatch = c.caller === targetNumber || c.callee === targetNumber;
    const imeiMatch = !directMatch && includeSharedImei && Boolean(c.imei && imeiSet.has(c.imei));
    if (!directMatch && !imeiMatch) continue;

    const isCaller = c.caller === targetNumber;
    const other = isCaller ? c.callee : c.caller;

    events.push({
      id: `cdr-${c.id ?? `${c.timestamp}-${c.caller}-${c.callee}`}`,
      source: 'cdr',
      timestamp: c.timestamp,
      timestampIso: c.timestampIso,
      msisdn: isCaller ? c.caller : c.callee,
      linkedViaImei: imeiMatch,
      imei: c.imei,
      location: c.location,
      cellId: c.cellId,
      categoryLabel: c.type === 'sms' ? 'SMS' : 'Voice',
      title: `${c.type === 'sms' ? 'SMS' : 'Voice Call'} (${c.direction}) ↔ ${other}`,
      subtitle: imeiMatch
        ? `Matched via shared IMEI (${c.caller} → ${c.callee})`
        : `${c.caller} → ${c.callee}`,
      durationSec: c.duration || 0,
      rawCdr: c,
    });
  }

  for (const ip of ipdrRecords) {
    const directMatch = ip.msisdn === targetNumber;
    const imeiMatch = !directMatch && includeSharedImei && Boolean(ip.imei && imeiSet.has(ip.imei));
    if (!directMatch && !imeiMatch) continue;

    const bytes = ip.totalBytes ?? (ip.bytesUp ?? 0) + (ip.bytesDown ?? 0);
    const destDisplay = ip.domain || (ip.destIp ? `${ip.destIp}${ip.destPort ? `:${ip.destPort}` : ''}` : 'Data Session');

    events.push({
      id: `ipdr-${ip.id ?? `${ip.startTime}-${ip.msisdn}-${ip.destIp}`}`,
      source: 'ipdr',
      timestamp: ip.startTime,
      timestampIso: ip.startTimeIso,
      msisdn: ip.msisdn,
      linkedViaImei: imeiMatch,
      imei: ip.imei,
      location: ip.location,
      cellId: ip.cellId,
      categoryLabel: ip.appCategory,
      title: `${ip.appName} · ${destDisplay}`,
      subtitle: `${ip.protocol ?? 'IP'} · ${ip.sourceIp ?? '-'} → ${ip.destIp ?? '-'}${
        ip.destPort ? `:${ip.destPort}` : ''
      }`,
      durationSec: ip.duration || 0,
      bytes,
      isHighlightApp: ip.appCategory === 'Messaging' || ip.appCategory === 'VPN / Privacy',
      rawIpdr: ip,
    });
  }

  events.sort((a, b) => a.timestamp - b.timestamp);

  // Detect ±10 minute correlations between CDR events and Messaging/VPN IPDR sessions
  const WINDOW_MS = 10 * 60 * 1000;
  const cdrEvents = events.filter((e) => e.source === 'cdr');
  const sensitiveIpdr = events.filter((e) => e.source === 'ipdr' && e.isHighlightApp);
  const correlations: CorrelationFinding[] = [];

  for (const ce of cdrEvents) {
    for (const ie of sensitiveIpdr) {
      const diffMs = Math.abs(ie.timestamp - ce.timestamp);
      if (diffMs <= WINDOW_MS) {
        correlations.push({
          id: `${ce.id}__${ie.id}`,
          cdrTime: ce.timestamp,
          cdrTimeIso: ce.timestampIso,
          cdrSummary: ce.title,
          ipdrTime: ie.timestamp,
          ipdrTimeIso: ie.timestampIso,
          ipdrSummary: ie.title,
          deltaMinutes: Number((diffMs / 60000).toFixed(1)),
          appName: ie.rawIpdr?.appName ?? 'App',
          appCategory: ie.rawIpdr?.appCategory ?? 'Messaging',
        });
      }
      if (correlations.length >= 25) break;
    }
    if (correlations.length >= 25) break;
  }

  correlations.sort((a, b) => a.deltaMinutes - b.deltaMinutes);

  return {
    events,
    correlations,
    targetImeis: Array.from(imeiSet),
  };
}
