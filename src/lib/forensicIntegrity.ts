import type { CDRRecord, IPDRRecord } from '@/types/records';

export interface IntegrityIssue {
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
}

export interface ClockSkewEstimate {
  overlapSubscribers: number;
  estimatedOffsetSeconds: number;
  confidence: 'high' | 'medium' | 'low';
  note: string;
}

export interface IntegrityReport {
  cdrDuplicateCount: number;
  ipdrDuplicateCount: number;
  negativeDurationCount: number;
  invertedEndTimeCount: number;
  futureTimestampCount: number;
  missingGeoCount: number;
  missingImeiCount: number;
  issues: IntegrityIssue[];
  clockSkew: ClockSkewEstimate;
}

export function analyzeCaseIntegrity(
  cdrRecords: CDRRecord[],
  ipdrRecords: IPDRRecord[]
): IntegrityReport {
  // 1. Exact duplicate detection
  const seenCdr = new Set<string>();
  let cdrDuplicateCount = 0;
  let negativeDurationCount = 0;
  let invertedEndTimeCount = 0;
  let futureTimestampCount = 0;
  let missingGeoCount = 0;
  let missingImeiCount = 0;

  const futureCutoff = Date.now() + 24 * 3600 * 1000;

  for (const r of cdrRecords) {
    const sig = `${r.caller}|${r.callee}|${r.timestamp}|${r.duration}|${r.type}|${r.direction}`;
    if (seenCdr.has(sig)) cdrDuplicateCount += 1;
    else seenCdr.add(sig);

    if (r.duration < 0) negativeDurationCount += 1;
    if (r.endTime !== undefined && r.endTime < r.timestamp) invertedEndTimeCount += 1;
    if (r.timestamp > futureCutoff) futureTimestampCount += 1;
    if (r.latitude === undefined || r.longitude === undefined) missingGeoCount += 1;
    if (!r.imei) missingImeiCount += 1;
  }

  const seenIpdr = new Set<string>();
  let ipdrDuplicateCount = 0;
  for (const ip of ipdrRecords) {
    const sig = `${ip.msisdn}|${ip.startTime}|${ip.destIp ?? ''}|${ip.destPort ?? ''}|${
      ip.totalBytes ?? ''
    }`;
    if (seenIpdr.has(sig)) ipdrDuplicateCount += 1;
    else seenIpdr.add(sig);

    if (ip.duration < 0) negativeDurationCount += 1;
    if (ip.endTime !== undefined && ip.endTime < ip.startTime) invertedEndTimeCount += 1;
    if (ip.startTime > futureCutoff) futureTimestampCount += 1;
  }

  const issues: IntegrityIssue[] = [];
  if (cdrDuplicateCount > 0 || ipdrDuplicateCount > 0) {
    issues.push({
      severity: 'medium',
      title: 'Duplicate Records Detected',
      detail: `${cdrDuplicateCount} duplicate CDR and ${ipdrDuplicateCount} duplicate IPDR rows found (common in overlapping operator dumps).`,
    });
  }
  if (invertedEndTimeCount > 0 || negativeDurationCount > 0) {
    issues.push({
      severity: 'high',
      title: 'Chronological / Duration Tampering Indicator',
      detail: `${invertedEndTimeCount} record(s) have endTime < startTime and ${negativeDurationCount} have negative duration.`,
    });
  }
  if (futureTimestampCount > 0) {
    issues.push({
      severity: 'high',
      title: 'Future-Dated Log Entries',
      detail: `${futureTimestampCount} record(s) carry timestamps ahead of current wall-clock time.`,
    });
  }

  // 2. CDR <-> IPDR Clock-Skew Estimation
  const cdrBySub = new Map<string, number[]>();
  for (const c of cdrRecords) {
    if (c.caller) {
      const arr = cdrBySub.get(c.caller) ?? [];
      arr.push(c.timestamp);
      cdrBySub.set(c.caller, arr);
    }
  }

  const ipdrBySub = new Map<string, number[]>();
  for (const ip of ipdrRecords) {
    if (ip.msisdn) {
      const arr = ipdrBySub.get(ip.msisdn) ?? [];
      arr.push(ip.startTime);
      ipdrBySub.set(ip.msisdn, arr);
    }
  }

  let overlapSubscribers = 0;
  const candidateOffsetsSec: number[] = [];
  const MAX_SKEW_WINDOW_MS = 12 * 3600 * 1000;

  for (const [sub, cdrTimes] of cdrBySub.entries()) {
    const ipTimes = ipdrBySub.get(sub);
    if (!ipTimes || ipTimes.length === 0) continue;
    overlapSubscribers += 1;

    for (const ct of cdrTimes) {
      let bestSignedDiffMs: number | null = null;
      let bestAbs = Infinity;
      for (const it of ipTimes) {
        const diff = ct - it;
        const abs = Math.abs(diff);
        if (abs <= MAX_SKEW_WINDOW_MS && abs < bestAbs) {
          bestAbs = abs;
          bestSignedDiffMs = diff;
        }
      }
      if (bestSignedDiffMs !== null) {
        candidateOffsetsSec.push(Math.round(bestSignedDiffMs / 1000));
      }
    }
  }

  let estimatedOffsetSeconds = 0;
  let confidence: 'high' | 'medium' | 'low' = 'low';
  let note = 'Not enough overlapping CDR & IPDR timestamps to estimate clock skew.';

  if (candidateOffsetsSec.length > 0) {
    const sorted = [...candidateOffsetsSec].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    // Round near-hour timezone offsets cleanly if within 120s of a 30-min boundary
    const nearestHalfHour = Math.round(median / 1800) * 1800;
    estimatedOffsetSeconds = Math.abs(median - nearestHalfHour) <= 120 ? nearestHalfHour : median;

    if (Math.abs(estimatedOffsetSeconds) < 300) {
      estimatedOffsetSeconds = 0;
      confidence = candidateOffsetsSec.length >= 5 ? 'high' : 'medium';
      note = `CDR and IPDR clocks appear aligned within ±5 minutes across ${overlapSubscribers} shared subscriber(s).`;
    } else {
      confidence = candidateOffsetsSec.length >= 5 ? 'high' : 'medium';
      const hrs = (estimatedOffsetSeconds / 3600).toFixed(2);
      note = `Detected ~${estimatedOffsetSeconds > 0 ? '+' : ''}${estimatedOffsetSeconds}s (${hrs}h) offset between CDR and IPDR logs across ${overlapSubscribers} subscriber(s).`;
    }
  }

  return {
    cdrDuplicateCount,
    ipdrDuplicateCount,
    negativeDurationCount,
    invertedEndTimeCount,
    futureTimestampCount,
    missingGeoCount,
    missingImeiCount,
    issues,
    clockSkew: {
      overlapSubscribers,
      estimatedOffsetSeconds,
      confidence,
      note,
    },
  };
}
