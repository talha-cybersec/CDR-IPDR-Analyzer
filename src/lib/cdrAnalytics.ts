import type { CDRRecord } from '@/types/records';

export interface OverviewStats {
  totalRecords: number;
  totalCalls: number;
  totalSms: number;
  totalData: number;
  totalDurationSec: number;
  avgCallDurationSec: number;
  longestCallSec: number;
  uniqueCallers: number;
  uniqueCallees: number;
  uniqueNumbers: number;
  incomingCalls: number;
  outgoingCalls: number;
  missedCalls: number;
  incomingSms: number;
  outgoingSms: number;
  roamingCount: number;
  roamingPct: number;
  activeDevices: number;
  mappedRecords: number;
  uniqueLocations: number;
  uniqueCells: number;
  firstTimestamp?: number;
  lastTimestamp?: number;
}

export interface HourlyActivityPoint {
  hour: string;
  calls: number;
  sms: number;
  total: number;
}

export interface DailyActivityPoint {
  date: string;
  calls: number;
  sms: number;
  durationMin: number;
  total: number;
}

export interface ProviderStat {
  provider: string;
  count: number;
  durationSec: number;
}

export interface EntityStat {
  number: string;
  totalInteractions: number;
  calls: number;
  sms: number;
  incoming: number;
  outgoing: number;
  missed: number;
  totalDurationSec: number;
  uniqueContacts: number;
  firstContact: number;
  lastContact: number;
  imeis: string[];
  imsis: string[];
  locations: string[];
  cellIds: string[];
  providers: string[];
}

export type ConnectionStrength = 'Strong' | 'Medium' | 'Weak';

export interface PairStat {
  source: string;
  target: string;
  totalInteractions: number;
  calls: number;
  sms: number;
  totalDurationSec: number;
  firstContact: number;
  lastContact: number;
  strength: ConnectionStrength;
}

export interface TraceDeviceInfo {
  value: string;
  count: number;
  firstSeen: number;
  lastSeen: number;
}

export interface TraceCellInfo {
  cellId: string;
  lacId?: string;
  location?: string;
  count: number;
}

export interface TraceContactInfo {
  contact: string;
  totalInteractions: number;
  calls: number;
  sms: number;
  incoming: number;
  outgoing: number;
  missed: number;
  totalDurationSec: number;
  firstContact: number;
  lastContact: number;
}

export interface NumberTraceData {
  number: string;
  totalInteractions: number;
  calls: number;
  sms: number;
  incoming: number;
  outgoing: number;
  missed: number;
  totalDurationSec: number;
  uniqueContacts: number;
  firstContact?: number;
  lastContact?: number;
  imeis: TraceDeviceInfo[];
  imsis: TraceDeviceInfo[];
  cells: TraceCellInfo[];
  contacts: TraceContactInfo[];
  timeline: CDRRecord[];
  locationPoints: CDRRecord[];
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

export function isValidCoordinate(lat?: number, lng?: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeOverviewStats(records: CDRRecord[]): OverviewStats {
  const callers = new Set<string>();
  const callees = new Set<string>();
  const allNumbers = new Set<string>();
  const imeis = new Set<string>();
  const locations = new Set<string>();
  const cells = new Set<string>();

  let totalCalls = 0;
  let totalSms = 0;
  let totalData = 0;
  let totalDurationSec = 0;
  let longestCallSec = 0;
  let incomingCalls = 0;
  let outgoingCalls = 0;
  let missedCalls = 0;
  let incomingSms = 0;
  let outgoingSms = 0;
  let roamingCount = 0;
  let mappedRecords = 0;
  let firstTimestamp: number | undefined;
  let lastTimestamp: number | undefined;

  for (const r of records) {
    if (r.caller) {
      callers.add(r.caller);
      allNumbers.add(r.caller);
    }
    if (r.callee) {
      callees.add(r.callee);
      allNumbers.add(r.callee);
    }
    if (r.imei) imeis.add(r.imei);
    if (r.location) locations.add(r.location);
    if (r.cellId) cells.add(r.cellId);
    if (r.roaming) roamingCount += 1;
    if (isValidCoordinate(r.latitude, r.longitude)) mappedRecords += 1;

    if (firstTimestamp === undefined || r.timestamp < firstTimestamp) {
      firstTimestamp = r.timestamp;
    }
    if (lastTimestamp === undefined || r.timestamp > lastTimestamp) {
      lastTimestamp = r.timestamp;
    }

    if (r.type === 'sms') {
      totalSms += 1;
      if (r.direction === 'incoming') incomingSms += 1;
      else if (r.direction === 'outgoing') outgoingSms += 1;
    } else if (r.type === 'data') {
      totalData += 1;
    } else {
      totalCalls += 1;
      totalDurationSec += r.duration || 0;
      if ((r.duration || 0) > longestCallSec) longestCallSec = r.duration || 0;
      if (r.direction === 'incoming') incomingCalls += 1;
      else if (r.direction === 'outgoing') outgoingCalls += 1;
      else if (r.direction === 'missed') missedCalls += 1;
    }
  }

  const totalRecords = records.length;
  const answeredCalls = incomingCalls + outgoingCalls || totalCalls;
  const avgCallDurationSec = answeredCalls > 0 ? Math.round(totalDurationSec / answeredCalls) : 0;
  const roamingPct = totalRecords > 0 ? Number(((roamingCount / totalRecords) * 100).toFixed(1)) : 0;

  return {
    totalRecords,
    totalCalls,
    totalSms,
    totalData,
    totalDurationSec,
    avgCallDurationSec,
    longestCallSec,
    uniqueCallers: callers.size,
    uniqueCallees: callees.size,
    uniqueNumbers: allNumbers.size,
    incomingCalls,
    outgoingCalls,
    missedCalls,
    incomingSms,
    outgoingSms,
    roamingCount,
    roamingPct,
    activeDevices: imeis.size,
    mappedRecords,
    uniqueLocations: locations.size,
    uniqueCells: cells.size,
    firstTimestamp,
    lastTimestamp,
  };
}

export function computeHourlyActivity(records: CDRRecord[]): HourlyActivityPoint[] {
  const buckets: HourlyActivityPoint[] = Array.from({ length: 24 }, (_, h) => ({
    hour: String(h).padStart(2, '0'),
    calls: 0,
    sms: 0,
    total: 0,
  }));

  for (const r of records) {
    const hour = new Date(r.timestamp).getHours();
    const b = buckets[hour];
    if (!b) continue;
    if (r.type === 'sms') b.sms += 1;
    else b.calls += 1;
    b.total += 1;
  }

  return buckets;
}

export function computeDailyActivity(records: CDRRecord[]): DailyActivityPoint[] {
  const map = new Map<string, { calls: number; sms: number; durationSec: number; total: number }>();

  for (const r of records) {
    const d = new Date(r.timestamp);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const entry = map.get(key) ?? { calls: 0, sms: 0, durationSec: 0, total: 0 };
    if (r.type === 'sms') entry.sms += 1;
    else {
      entry.calls += 1;
      entry.durationSec += r.duration || 0;
    }
    entry.total += 1;
    map.set(key, entry);
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      calls: v.calls,
      sms: v.sms,
      durationMin: Number((v.durationSec / 60).toFixed(1)),
      total: v.total,
    }));
}

export function computeProviderStats(records: CDRRecord[]): ProviderStat[] {
  const map = new Map<string, { count: number; durationSec: number }>();
  for (const r of records) {
    if (!r.serviceProvider) continue;
    const key = r.serviceProvider.trim();
    if (!key) continue;
    const cur = map.get(key) ?? { count: 0, durationSec: 0 };
    cur.count += 1;
    cur.durationSec += r.duration || 0;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .map(([provider, v]) => ({ provider, count: v.count, durationSec: v.durationSec }))
    .sort((a, b) => b.count - a.count);
}

interface EntityAccumulator {
  totalInteractions: number;
  calls: number;
  sms: number;
  incoming: number;
  outgoing: number;
  missed: number;
  totalDurationSec: number;
  contacts: Set<string>;
  firstContact: number;
  lastContact: number;
  imeis: Set<string>;
  imsis: Set<string>;
  locations: Set<string>;
  cellIds: Set<string>;
  providers: Set<string>;
}

export function computeEntityStats(records: CDRRecord[]): EntityStat[] {
  const map = new Map<string, EntityAccumulator>();

  const getOrCreate = (num: string, ts: number): EntityAccumulator => {
    let acc = map.get(num);
    if (!acc) {
      acc = {
        totalInteractions: 0,
        calls: 0,
        sms: 0,
        incoming: 0,
        outgoing: 0,
        missed: 0,
        totalDurationSec: 0,
        contacts: new Set(),
        firstContact: ts,
        lastContact: ts,
        imeis: new Set(),
        imsis: new Set(),
        locations: new Set(),
        cellIds: new Set(),
        providers: new Set(),
      };
      map.set(num, acc);
    }
    return acc;
  };

  for (const r of records) {
    const participants: Array<{ num: string; other: string; isCaller: boolean }> = [];
    if (r.caller) participants.push({ num: r.caller, other: r.callee, isCaller: true });
    if (r.callee && r.callee !== r.caller) {
      participants.push({ num: r.callee, other: r.caller, isCaller: false });
    }

    for (const p of participants) {
      const acc = getOrCreate(p.num, r.timestamp);
      acc.totalInteractions += 1;
      if (r.type === 'sms') acc.sms += 1;
      else acc.calls += 1;
      acc.totalDurationSec += r.duration || 0;
      if (p.other) acc.contacts.add(p.other);
      if (r.timestamp < acc.firstContact) acc.firstContact = r.timestamp;
      if (r.timestamp > acc.lastContact) acc.lastContact = r.timestamp;

      if (r.direction === 'missed') {
        acc.missed += 1;
      } else if (p.isCaller) {
        if (r.direction === 'incoming') acc.incoming += 1;
        else acc.outgoing += 1;
        if (r.imei) acc.imeis.add(r.imei);
        if (r.imsi) acc.imsis.add(r.imsi);
        if (r.location) acc.locations.add(r.location);
        if (r.cellId) acc.cellIds.add(r.cellId);
        if (r.serviceProvider) acc.providers.add(r.serviceProvider);
      } else {
        if (r.direction === 'outgoing') acc.incoming += 1;
        else if (r.direction === 'incoming') acc.outgoing += 1;
      }
    }
  }

  return Array.from(map.entries())
    .map(([number, a]) => ({
      number,
      totalInteractions: a.totalInteractions,
      calls: a.calls,
      sms: a.sms,
      incoming: a.incoming,
      outgoing: a.outgoing,
      missed: a.missed,
      totalDurationSec: a.totalDurationSec,
      uniqueContacts: a.contacts.size,
      firstContact: a.firstContact,
      lastContact: a.lastContact,
      imeis: Array.from(a.imeis),
      imsis: Array.from(a.imsis),
      locations: Array.from(a.locations),
      cellIds: Array.from(a.cellIds),
      providers: Array.from(a.providers),
    }))
    .sort((a, b) => b.totalInteractions - a.totalInteractions);
}

export function computePairStats(records: CDRRecord[]): PairStat[] {
  const map = new Map<
    string,
    {
      source: string;
      target: string;
      totalInteractions: number;
      calls: number;
      sms: number;
      totalDurationSec: number;
      firstContact: number;
      lastContact: number;
    }
  >();

  for (const r of records) {
    if (!r.caller || !r.callee) continue;
    // Undirected normalized pair key so A->B and B->A aggregate cleanly
    const [a, b] = r.caller <= r.callee ? [r.caller, r.callee] : [r.callee, r.caller];
    const key = `${a}__${b}`;
    let cur = map.get(key);
    if (!cur) {
      cur = {
        source: a,
        target: b,
        totalInteractions: 0,
        calls: 0,
        sms: 0,
        totalDurationSec: 0,
        firstContact: r.timestamp,
        lastContact: r.timestamp,
      };
      map.set(key, cur);
    }
    cur.totalInteractions += 1;
    if (r.type === 'sms') cur.sms += 1;
    else cur.calls += 1;
    cur.totalDurationSec += r.duration || 0;
    if (r.timestamp < cur.firstContact) cur.firstContact = r.timestamp;
    if (r.timestamp > cur.lastContact) cur.lastContact = r.timestamp;
  }

  const rawList = Array.from(map.values()).sort((x, y) => y.totalInteractions - x.totalInteractions);
  const maxCount = rawList[0]?.totalInteractions ?? 0;
  const strongThreshold = maxCount >= 10 ? 10 : Math.max(4, Math.ceil(maxCount * 0.7));
  const mediumThreshold = maxCount >= 10 ? 5 : 2;

  return rawList.map((p) => ({
    ...p,
    strength:
      p.totalInteractions >= strongThreshold
        ? 'Strong'
        : p.totalInteractions >= mediumThreshold
          ? 'Medium'
          : 'Weak',
  }));
}

export function computeNumberTrace(records: CDRRecord[], targetNumber: string): NumberTraceData {
  const timeline = records
    .filter((r) => r.caller === targetNumber || r.callee === targetNumber)
    .sort((a, b) => a.timestamp - b.timestamp);

  const imeiMap = new Map<string, TraceDeviceInfo>();
  const imsiMap = new Map<string, TraceDeviceInfo>();
  const cellMap = new Map<string, TraceCellInfo>();
  const contactMap = new Map<string, TraceContactInfo>();
  const locationPoints: CDRRecord[] = [];

  let calls = 0;
  let sms = 0;
  let incoming = 0;
  let outgoing = 0;
  let missed = 0;
  let totalDurationSec = 0;

  for (const r of timeline) {
    const isCaller = r.caller === targetNumber;
    const counterparty = isCaller ? r.callee : r.caller;

    if (r.type === 'sms') sms += 1;
    else calls += 1;
    totalDurationSec += r.duration || 0;

    let relDir: 'incoming' | 'outgoing' | 'missed' = 'outgoing';
    if (r.direction === 'missed') {
      missed += 1;
      relDir = 'missed';
    } else if (isCaller) {
      if (r.direction === 'incoming') {
        incoming += 1;
        relDir = 'incoming';
      } else {
        outgoing += 1;
        relDir = 'outgoing';
      }
    } else {
      if (r.direction === 'outgoing') {
        incoming += 1;
        relDir = 'incoming';
      } else {
        outgoing += 1;
        relDir = 'outgoing';
      }
    }

    // Track IMEI/IMSI/Cells when target is the primary subscriber (or caller)
    if (isCaller || r.direction === 'incoming') {
      if (r.imei) {
        const cur = imeiMap.get(r.imei) ?? {
          value: r.imei,
          count: 0,
          firstSeen: r.timestamp,
          lastSeen: r.timestamp,
        };
        cur.count += 1;
        if (r.timestamp < cur.firstSeen) cur.firstSeen = r.timestamp;
        if (r.timestamp > cur.lastSeen) cur.lastSeen = r.timestamp;
        imeiMap.set(r.imei, cur);
      }
      if (r.imsi) {
        const cur = imsiMap.get(r.imsi) ?? {
          value: r.imsi,
          count: 0,
          firstSeen: r.timestamp,
          lastSeen: r.timestamp,
        };
        cur.count += 1;
        if (r.timestamp < cur.firstSeen) cur.firstSeen = r.timestamp;
        if (r.timestamp > cur.lastSeen) cur.lastSeen = r.timestamp;
        imsiMap.set(r.imsi, cur);
      }
    }

    if (r.cellId || r.location) {
      const key = `${r.cellId ?? 'N/A'}__${r.location ?? ''}`;
      const cur = cellMap.get(key) ?? {
        cellId: r.cellId || 'N/A',
        lacId: r.lacId,
        location: r.location,
        count: 0,
      };
      cur.count += 1;
      cellMap.set(key, cur);
    }

    if (isValidCoordinate(r.latitude, r.longitude)) {
      locationPoints.push(r);
    }

    if (counterparty) {
      const c = contactMap.get(counterparty) ?? {
        contact: counterparty,
        totalInteractions: 0,
        calls: 0,
        sms: 0,
        incoming: 0,
        outgoing: 0,
        missed: 0,
        totalDurationSec: 0,
        firstContact: r.timestamp,
        lastContact: r.timestamp,
      };
      c.totalInteractions += 1;
      if (r.type === 'sms') c.sms += 1;
      else c.calls += 1;
      if (relDir === 'incoming') c.incoming += 1;
      else if (relDir === 'outgoing') c.outgoing += 1;
      else c.missed += 1;
      c.totalDurationSec += r.duration || 0;
      if (r.timestamp < c.firstContact) c.firstContact = r.timestamp;
      if (r.timestamp > c.lastContact) c.lastContact = r.timestamp;
      contactMap.set(counterparty, c);
    }
  }

  return {
    number: targetNumber,
    totalInteractions: timeline.length,
    calls,
    sms,
    incoming,
    outgoing,
    missed,
    totalDurationSec,
    uniqueContacts: contactMap.size,
    firstContact: timeline[0]?.timestamp,
    lastContact: timeline[timeline.length - 1]?.timestamp,
    imeis: Array.from(imeiMap.values()).sort((a, b) => b.count - a.count),
    imsis: Array.from(imsiMap.values()).sort((a, b) => b.count - a.count),
    cells: Array.from(cellMap.values()).sort((a, b) => b.count - a.count),
    contacts: Array.from(contactMap.values()).sort(
      (a, b) => b.totalInteractions - a.totalInteractions
    ),
    timeline,
    locationPoints,
  };
}
