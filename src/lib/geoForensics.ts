import type { CDRRecord } from '@/types/records';
import { haversineDistanceKm, isValidCoordinate } from './cdrAnalytics';

export interface CoLocationEvent {
  id: string;
  numberA: string;
  numberB: string;
  timestamp: number;
  timestampIso: string;
  timeDeltaMin: number;
  distanceMeters: number;
  matchType: 'Coordinate Proximity' | 'Same Cell Tower' | 'Both';
  latitude: number;
  longitude: number;
  location: string;
  cellId?: string;
  hasDirectCallHistory: boolean;
  evidenceRefs: string[];
}

export interface TowerAnchor {
  label: string;
  count: number;
  lat: number;
  lng: number;
}

export interface HomeWorkProfile {
  number: string;
  totalGeoEvents: number;
  likelyHome?: TowerAnchor;
  likelyWork?: TowerAnchor;
  commuteKm?: number;
  confidence: 'High' | 'Medium' | 'Low';
}

export interface GeofenceSuspect {
  number: string;
  hitsInWindow: number;
  firstSeenIso: string;
  lastSeenIso: string;
  minDistanceMeters: number;
  imeis: string[];
  cells: string[];
}

export interface RouteStep {
  record: CDRRecord;
  stepIndex: number;
  legDistanceKm: number;
  elapsedMin: number;
  impliedSpeedKmh: number;
  isImpossibleJump: boolean;
}

function pairKey(a: string, b: string): string {
  return a <= b ? `${a}__${b}` : `${b}__${a}`;
}

export function detectCoLocations(
  records: CDRRecord[],
  maxDistanceMeters = 500,
  maxTimeDeltaMin = 15
): CoLocationEvent[] {
  const directPairs = new Set<string>();
  for (const r of records) {
    if (r.caller && r.callee) {
      directPairs.add(pairKey(r.caller, r.callee));
    }
  }

  const geoSorted = records
    .filter((r) => Boolean(r.caller) && isValidCoordinate(r.latitude, r.longitude))
    .sort((a, b) => a.timestamp - b.timestamp);

  const windowMs = maxTimeDeltaMin * 60 * 1000;
  const dedupCooldownMs = 30 * 60 * 1000;
  const lastPairEvent = new Map<string, number>();
  const events: CoLocationEvent[] = [];

  for (let i = 0; i < geoSorted.length; i++) {
    const a = geoSorted[i];
    for (let j = i + 1; j < geoSorted.length; j++) {
      const b = geoSorted[j];
      const deltaMs = b.timestamp - a.timestamp;
      if (deltaMs > windowMs) break;
      if (a.caller === b.caller) continue;

      const sameCell = Boolean(a.cellId && b.cellId && a.cellId === b.cellId);
      const distMeters = Math.round(
        haversineDistanceKm(a.latitude!, a.longitude!, b.latitude!, b.longitude!) * 1000
      );
      const withinDist = distMeters <= maxDistanceMeters;

      if (!sameCell && !withinDist) continue;

      const matchType: CoLocationEvent['matchType'] =
        sameCell && withinDist
          ? 'Both'
          : sameCell
            ? 'Same Cell Tower'
            : 'Coordinate Proximity';

      const key = pairKey(a.caller, b.caller);
      const prevTs = lastPairEvent.get(key);
      if (prevTs !== undefined && b.timestamp - prevTs < dedupCooldownMs) continue;
      lastPairEvent.set(key, b.timestamp);

      const refs = [
        a.evidenceRef || (a.id ? `CDR-${a.id}` : ''),
        b.evidenceRef || (b.id ? `CDR-${b.id}` : ''),
      ].filter(Boolean);

      const [numA, numB] = a.caller <= b.caller ? [a.caller, b.caller] : [b.caller, a.caller];
      events.push({
        id: `${key}-${a.timestamp}-${b.timestamp}`,
        numberA: numA,
        numberB: numB,
        timestamp: a.timestamp,
        timestampIso: a.timestampIso,
        timeDeltaMin: Number((deltaMs / 60000).toFixed(1)),
        distanceMeters: distMeters,
        matchType,
        latitude: (a.latitude! + b.latitude!) / 2,
        longitude: (a.longitude! + b.longitude!) / 2,
        location: a.location || b.location || `Cell ${a.cellId ?? 'Unknown'}`,
        cellId: a.cellId || b.cellId,
        hasDirectCallHistory: directPairs.has(key),
        evidenceRefs: refs,
      });

      if (events.length >= 150) break;
    }
    if (events.length >= 150) break;
  }

  return events
    .sort((x, y) => x.distanceMeters - y.distanceMeters || x.timeDeltaMin - y.timeDeltaMin)
    .slice(0, 100);
}

function pickTopAnchor(
  bucket: Map<string, { label: string; count: number; latSum: number; lngSum: number }>
): TowerAnchor | undefined {
  let best: { label: string; count: number; latSum: number; lngSum: number } | null = null;
  for (const item of bucket.values()) {
    if (!best || item.count > best.count) best = item;
  }
  if (!best) return undefined;
  return {
    label: best.label,
    count: best.count,
    lat: best.latSum / best.count,
    lng: best.lngSum / best.count,
  };
}

export function inferHomeWorkProfiles(records: CDRRecord[]): HomeWorkProfile[] {
  const byNumber = new Map<
    string,
    {
      total: number;
      night: Map<string, { label: string; count: number; latSum: number; lngSum: number }>;
      day: Map<string, { label: string; count: number; latSum: number; lngSum: number }>;
    }
  >();

  for (const r of records) {
    if (!r.caller || !isValidCoordinate(r.latitude, r.longitude)) continue;
    let entry = byNumber.get(r.caller);
    if (!entry) {
      entry = { total: 0, night: new Map(), day: new Map() };
      byNumber.set(r.caller, entry);
    }
    entry.total += 1;

    const hour = new Date(r.timestamp).getHours();
    const label = r.location || (r.cellId ? `Cell ${r.cellId}` : `${r.latitude!.toFixed(3)},${r.longitude!.toFixed(3)}`);
    const key = `${label}__${r.latitude!.toFixed(2)},${r.longitude!.toFixed(2)}`;

    const targetBucket =
      hour >= 22 || hour < 6 ? entry.night : hour >= 9 && hour < 17 ? entry.day : null;
    if (targetBucket) {
      const cur = targetBucket.get(key) ?? { label, count: 0, latSum: 0, lngSum: 0 };
      cur.count += 1;
      cur.latSum += r.latitude!;
      cur.lngSum += r.longitude!;
      targetBucket.set(key, cur);
    }
  }

  const profiles: HomeWorkProfile[] = [];
  for (const [number, data] of byNumber.entries()) {
    const likelyHome = pickTopAnchor(data.night);
    const likelyWork = pickTopAnchor(data.day);
    if (!likelyHome && !likelyWork) continue;

    const commuteKm =
      likelyHome && likelyWork
        ? Number(
            haversineDistanceKm(likelyHome.lat, likelyHome.lng, likelyWork.lat, likelyWork.lng).toFixed(2)
          )
        : undefined;

    const maxAnchorHits = Math.max(likelyHome?.count ?? 0, likelyWork?.count ?? 0);
    const confidence: HomeWorkProfile['confidence'] =
      maxAnchorHits >= 5 && likelyHome && likelyWork
        ? 'High'
        : maxAnchorHits >= 2
          ? 'Medium'
          : 'Low';

    profiles.push({
      number,
      totalGeoEvents: data.total,
      likelyHome,
      likelyWork,
      commuteKm,
      confidence,
    });
  }

  return profiles.sort((a, b) => b.totalGeoEvents - a.totalGeoEvents);
}

export function analyzeCrimeSceneWindow(
  records: CDRRecord[],
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  startMs?: number,
  endMs?: number
): GeofenceSuspect[] {
  const map = new Map<
    string,
    {
      hits: number;
      firstTs: number;
      firstIso: string;
      lastTs: number;
      lastIso: string;
      minDistM: number;
      imeis: Set<string>;
      cells: Set<string>;
    }
  >();

  for (const r of records) {
    if (!r.caller || !isValidCoordinate(r.latitude, r.longitude)) continue;
    if (startMs !== undefined && r.timestamp < startMs) continue;
    if (endMs !== undefined && r.timestamp > endMs) continue;

    const distKm = haversineDistanceKm(centerLat, centerLng, r.latitude!, r.longitude!);
    if (distKm > radiusKm) continue;
    const distM = Math.round(distKm * 1000);

    const cur = map.get(r.caller) ?? {
      hits: 0,
      firstTs: r.timestamp,
      firstIso: r.timestampIso,
      lastTs: r.timestamp,
      lastIso: r.timestampIso,
      minDistM: distM,
      imeis: new Set(),
      cells: new Set(),
    };

    cur.hits += 1;
    if (r.timestamp < cur.firstTs) {
      cur.firstTs = r.timestamp;
      cur.firstIso = r.timestampIso;
    }
    if (r.timestamp > cur.lastTs) {
      cur.lastTs = r.timestamp;
      cur.lastIso = r.timestampIso;
    }
    if (distM < cur.minDistM) cur.minDistM = distM;
    if (r.imei) cur.imeis.add(r.imei);
    if (r.cellId) cur.cells.add(r.cellId);
    map.set(r.caller, cur);
  }

  return Array.from(map.entries())
    .map(([number, v]) => ({
      number,
      hitsInWindow: v.hits,
      firstSeenIso: v.firstIso,
      lastSeenIso: v.lastIso,
      minDistanceMeters: v.minDistM,
      imeis: Array.from(v.imeis),
      cells: Array.from(v.cells),
    }))
    .sort((a, b) => b.hitsInWindow - a.hitsInWindow || a.minDistanceMeters - b.minDistanceMeters);
}

export function computeRouteSteps(geoRecords: CDRRecord[]): RouteStep[] {
  const sorted = [...geoRecords]
    .filter((r) => isValidCoordinate(r.latitude, r.longitude))
    .sort((a, b) => a.timestamp - b.timestamp);

  return sorted.map((record, idx) => {
    if (idx === 0) {
      return {
        record,
        stepIndex: 0,
        legDistanceKm: 0,
        elapsedMin: 0,
        impliedSpeedKmh: 0,
        isImpossibleJump: false,
      };
    }

    const prev = sorted[idx - 1];
    const legDistanceKm = Number(
      haversineDistanceKm(
        prev.latitude!,
        prev.longitude!,
        record.latitude!,
        record.longitude!
      ).toFixed(2)
    );
    const elapsedHours = (record.timestamp - prev.timestamp) / 3600000;
    const elapsedMin = Math.max(0, Math.round((record.timestamp - prev.timestamp) / 60000));
    const impliedSpeedKmh =
      elapsedHours > 0 ? Math.round(legDistanceKm / elapsedHours) : 0;
    const isImpossibleJump = legDistanceKm > 15 && impliedSpeedKmh > 150;

    return {
      record,
      stepIndex: idx,
      legDistanceKm,
      elapsedMin,
      impliedSpeedKmh,
      isImpossibleJump,
    };
  });
}
