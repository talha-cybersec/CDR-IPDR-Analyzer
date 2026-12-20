import type { CDRRecord } from '@/types/records';
import type { EnrichedIPDRRecord } from './ipdrAnalytics';
import { formatBytes } from './ipdrAnalytics';

export type TrafficBehaviorProfile =
  | 'Encrypted Voice / Video Call'
  | 'Encrypted Media Transfer'
  | 'Encrypted Text / Signaling'
  | 'VPN / Obfuscated Tunnel'
  | 'Streaming / Bulk Download'
  | 'Standard Web / DNS';

export interface FingerprintedIpdr extends EnrichedIPDRRecord {
  trafficProfile: TrafficBehaviorProfile;
  upDownRatio: number;
  kbps: number;
}

export interface AntiForensicAlert {
  id: string;
  technique:
    | 'Channel Switching'
    | 'Burner Phone'
    | 'SIM-Box / IMEI Swap'
    | 'Radio Silence'
    | 'VPN Obfuscation';
  severity: 'high' | 'medium' | 'low';
  number: string;
  title: string;
  summary: string;
  evidence: string[];
  evidenceRefs: string[];
}

function refOf(r: { evidenceRef?: string; id?: number }, prefix: string): string {
  return r.evidenceRef || (r.id !== undefined ? `${prefix}-${r.id}` : '');
}

export function fingerprintIpdrSessions(records: EnrichedIPDRRecord[]): FingerprintedIpdr[] {
  return records.map((r) => {
    const up = r.bytesUp ?? 0;
    const down = r.bytesDown ?? 0;
    const total = r.totalBytes ?? up + down;
    const upDownRatio = down > 0 ? Number((up / down).toFixed(2)) : 0;
    const kbps = r.duration > 0 ? Number(((total * 8) / (r.duration * 1000)).toFixed(1)) : 0;

    let trafficProfile: TrafficBehaviorProfile = 'Standard Web / DNS';
    if (r.appCategory === 'VPN / Privacy') {
      trafficProfile = 'VPN / Obfuscated Tunnel';
    } else if (r.appCategory === 'Messaging' || r.appCategory === 'Social Media') {
      if (r.duration >= 60 && upDownRatio >= 0.12 && upDownRatio <= 3.5 && total >= 400_000) {
        trafficProfile = 'Encrypted Voice / Video Call';
      } else if (total >= 1_000_000) {
        trafficProfile = 'Encrypted Media Transfer';
      } else {
        trafficProfile = 'Encrypted Text / Signaling';
      }
    } else if (r.appCategory === 'Streaming' || (down >= 5_000_000 && upDownRatio < 0.1)) {
      trafficProfile = 'Streaming / Bulk Download';
    }

    return {
      ...r,
      trafficProfile,
      upDownRatio,
      kbps,
    };
  });
}

export function detectTelecomAntiForensics(
  cdrRecords: CDRRecord[],
  ipdrRecords: FingerprintedIpdr[]
): AntiForensicAlert[] {
  const alerts: AntiForensicAlert[] = [];

  // 1. GSM-to-Encrypted-App Channel Switching (±10 min window)
  const cdrBySub = new Map<string, CDRRecord[]>();
  const ipdrBySub = new Map<string, FingerprintedIpdr[]>();

  for (const c of cdrRecords) {
    if (c.caller) {
      const arr = cdrBySub.get(c.caller) ?? [];
      arr.push(c);
      cdrBySub.set(c.caller, arr);
    }
    if (c.callee && c.callee !== c.caller) {
      const arr = cdrBySub.get(c.callee) ?? [];
      arr.push(c);
      cdrBySub.set(c.callee, arr);
    }
  }
  for (const ip of ipdrRecords) {
    if (ip.msisdn) {
      const arr = ipdrBySub.get(ip.msisdn) ?? [];
      arr.push(ip);
      ipdrBySub.set(ip.msisdn, arr);
    }
  }

  for (const [num, cList] of cdrBySub.entries()) {
    const ipList = (ipdrBySub.get(num) ?? []).filter(
      (i) => i.appCategory === 'Messaging' || i.appCategory === 'VPN / Privacy'
    );
    if (ipList.length === 0) continue;

    const hits: string[] = [];
    const hitRefs = new Set<string>();
    let hasVpnSwitch = false;
    for (const c of cList) {
      for (const ip of ipList) {
        const diffMin = Math.abs(ip.startTime - c.timestamp) / 60000;
        if (diffMin <= 10) {
          if (ip.appCategory === 'VPN / Privacy') hasVpnSwitch = true;
          const cr = refOf(c, 'CDR');
          const ir = refOf(ip, 'IPDR');
          if (cr) hitRefs.add(cr);
          if (ir) hitRefs.add(ir);
          hits.push(
            `${c.timestampIso} (${c.type} ${c.direction}) ↔ ${ip.startTimeIso} (${ip.appName} / ${ip.trafficProfile}, Δ ${diffMin.toFixed(
              1
            )}m)`
          );
          break;
        }
      }
    }

    if (hits.length > 0) {
      alerts.push({
        id: `af-switch-${num}`,
        technique: 'Channel Switching',
        severity: hits.length >= 2 || hasVpnSwitch ? 'high' : 'medium',
        number: num,
        title: `GSM → Encrypted Channel Switching: ${num}`,
        summary: `${num} switched between GSM calls/SMS and encrypted messaging/VPN within ±10 minutes ${hits.length} time(s).`,
        evidence: hits.slice(0, 5),
        evidenceRefs: Array.from(hitRefs).slice(0, 8),
      });
    }
  }

  // 2. Burner Phone Pattern (active <= 24h inside a >= 48h case span)
  const allTimestamps = [
    ...cdrRecords.map((r) => r.timestamp),
    ...ipdrRecords.map((r) => r.startTime),
  ];
  if (allTimestamps.length > 0) {
    const minCase = Math.min(...allTimestamps);
    const maxCase = Math.max(...allTimestamps);
    if (maxCase - minCase >= 48 * 3600 * 1000) {
      const spanMap = new Map<string, { min: number; max: number; count: number; refs: string[] }>();
      const track = (num: string, ts: number, ref: string) => {
        if (!num) return;
        const cur = spanMap.get(num) ?? { min: ts, max: ts, count: 0, refs: [] };
        if (ts < cur.min) cur.min = ts;
        if (ts > cur.max) cur.max = ts;
        cur.count += 1;
        if (ref && cur.refs.length < 8) cur.refs.push(ref);
        spanMap.set(num, cur);
      };
      for (const c of cdrRecords) {
        const ref = refOf(c, 'CDR');
        track(c.caller, c.timestamp, ref);
        track(c.callee, c.timestamp, ref);
      }
      for (const ip of ipdrRecords) {
        track(ip.msisdn, ip.startTime, refOf(ip, 'IPDR'));
      }

      for (const [num, s] of spanMap.entries()) {
        const activeHours = (s.max - s.min) / 3600000;
        if (s.count >= 3 && activeHours <= 24) {
          alerts.push({
            id: `af-burner-${num}`,
            technique: 'Burner Phone',
            severity: 'medium',
            number: num,
            title: `Burner / Short-Lived Activity: ${num}`,
            summary: `${num} generated ${s.count} events exclusively within a ${activeHours.toFixed(
              1
            )}h window inside a multi-day case.`,
            evidence: [
              `Active from ${new Date(s.min).toLocaleString()} to ${new Date(
                s.max
              ).toLocaleString()}`,
            ],
            evidenceRefs: s.refs,
          });
        }
      }
    }
  }

  // 3. SIM-Box / IMEI Swap Detection
  const msisdnImeis = new Map<string, Set<string>>();
  const imeiMsisdns = new Map<string, Set<string>>();
  const msisdnRefs = new Map<string, Set<string>>();
  const imeiRefs = new Map<string, Set<string>>();
  for (const c of cdrRecords) {
    if (!c.imei) continue;
    const ref = refOf(c, 'CDR');
    const sub = c.direction === 'incoming' && c.callee ? c.callee : c.caller;
    if (!sub) continue;
    const s1 = msisdnImeis.get(sub) ?? new Set();
    s1.add(c.imei);
    msisdnImeis.set(sub, s1);
    if (ref) {
      const r1 = msisdnRefs.get(sub) ?? new Set();
      r1.add(ref);
      msisdnRefs.set(sub, r1);
    }

    const s2 = imeiMsisdns.get(c.imei) ?? new Set();
    s2.add(sub);
    imeiMsisdns.set(c.imei, s2);
    if (ref) {
      const r2 = imeiRefs.get(c.imei) ?? new Set();
      r2.add(ref);
      imeiRefs.set(c.imei, r2);
    }
  }
  for (const ip of ipdrRecords) {
    if (!ip.imei || !ip.msisdn) continue;
    const ref = refOf(ip, 'IPDR');
    const s1 = msisdnImeis.get(ip.msisdn) ?? new Set();
    s1.add(ip.imei);
    msisdnImeis.set(ip.msisdn, s1);
    if (ref) {
      const r1 = msisdnRefs.get(ip.msisdn) ?? new Set();
      r1.add(ref);
      msisdnRefs.set(ip.msisdn, r1);
    }

    const s2 = imeiMsisdns.get(ip.imei) ?? new Set();
    s2.add(ip.msisdn);
    imeiMsisdns.set(ip.imei, s2);
    if (ref) {
      const r2 = imeiRefs.get(ip.imei) ?? new Set();
      r2.add(ref);
      imeiRefs.set(ip.imei, r2);
    }
  }

  for (const [num, imeis] of msisdnImeis.entries()) {
    if (imeis.size >= 2) {
      alerts.push({
        id: `af-imei-swap-${num}`,
        technique: 'SIM-Box / IMEI Swap',
        severity: 'high',
        number: num,
        title: `Handset / IMEI Swap Detected: ${num}`,
        summary: `${num} rotated across ${imeis.size} different device IMEIs.`,
        evidence: [`IMEIs: ${Array.from(imeis).join(', ')}`],
        evidenceRefs: Array.from(msisdnRefs.get(num) ?? []).slice(0, 8),
      });
    }
  }
  for (const [imei, nums] of imeiMsisdns.entries()) {
    if (nums.size >= 2) {
      const list = Array.from(nums);
      alerts.push({
        id: `af-shared-imei-${imei}`,
        technique: 'SIM-Box / IMEI Swap',
        severity: 'high',
        number: list[0],
        title: `Multi-SIM Shared Handset (IMEI ${imei})`,
        summary: `${nums.size} distinct MSISDNs used hardware IMEI ${imei}.`,
        evidence: [`Numbers: ${list.join(', ')}`],
        evidenceRefs: Array.from(imeiRefs.get(imei) ?? []).slice(0, 8),
      });
    }
  }

  // 4. Radio-Silence / Dark Periods (>= 18h sudden gap for active numbers)
  const timelineMap = new Map<string, Array<{ ts: number; ref: string }>>();
  for (const c of cdrRecords) {
    if (c.caller) {
      const arr = timelineMap.get(c.caller) ?? [];
      arr.push({ ts: c.timestamp, ref: refOf(c, 'CDR') });
      timelineMap.set(c.caller, arr);
    }
  }
  for (const ip of ipdrRecords) {
    if (ip.msisdn) {
      const arr = timelineMap.get(ip.msisdn) ?? [];
      arr.push({ ts: ip.startTime, ref: refOf(ip, 'IPDR') });
      timelineMap.set(ip.msisdn, arr);
    }
  }

  for (const [num, items] of timelineMap.entries()) {
    if (items.length < 5) continue;
    const sorted = [...items].sort((a, b) => a.ts - b.ts);
    if (sorted[sorted.length - 1].ts - sorted[0].ts < 36 * 3600 * 1000) continue;

    let maxGapMs = 0;
    let gapStart = 0;
    let gapEnd = 0;
    let gapRefs: string[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i].ts - sorted[i - 1].ts;
      if (gap > maxGapMs) {
        maxGapMs = gap;
        gapStart = sorted[i - 1].ts;
        gapEnd = sorted[i].ts;
        gapRefs = [sorted[i - 1].ref, sorted[i].ref].filter(Boolean);
      }
    }
    const gapHrs = maxGapMs / 3600000;
    if (gapHrs >= 18) {
      alerts.push({
        id: `af-silence-${num}`,
        technique: 'Radio Silence',
        severity: 'medium',
        number: num,
        title: `Radio-Silence Gap (${gapHrs.toFixed(1)}h): ${num}`,
        summary: `${num} went completely dark (zero GSM & IPDR traffic) for ${gapHrs.toFixed(
          1
        )} hours despite high activity before and after.`,
        evidence: [
          `Dark window: ${new Date(gapStart).toLocaleString()} → ${new Date(
            gapEnd
          ).toLocaleString()}`,
        ],
        evidenceRefs: gapRefs,
      });
    }
  }

  // 5. VPN Obfuscation
  for (const [num, ipList] of ipdrBySub.entries()) {
    const vpns = ipList.filter((i) => i.appCategory === 'VPN / Privacy');
    if (vpns.length > 0) {
      alerts.push({
        id: `af-vpn-${num}`,
        technique: 'VPN Obfuscation',
        severity: 'high',
        number: num,
        title: `VPN / Encrypted Tunnel Obfuscation: ${num}`,
        summary: `${num} established ${vpns.length} VPN/tunnel session(s), hiding downstream destinations.`,
        evidence: vpns
          .slice(0, 4)
          .map(
            (v) =>
              `${v.startTimeIso} · ${v.destIp ?? '-'}:${v.destPort ?? '-'} (${formatBytes(
                v.totalBytes
              )})`
          ),
        evidenceRefs: vpns.slice(0, 8).map((v) => refOf(v, 'IPDR')).filter(Boolean),
      });
    }
  }

  const order = { high: 0, medium: 1, low: 2 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}
