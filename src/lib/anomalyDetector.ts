import type { CDRRecord } from '@/types/records';
import {
  computeEntityStats,
  computeNumberTrace,
  computeOverviewStats,
  computePairStats,
  formatDuration,
  haversineDistanceKm,
  isValidCoordinate,
} from './cdrAnalytics';
import {
  computeAppBreakdown,
  computeIpdrOverview,
  formatBytes,
  type EnrichedIPDRRecord,
} from './ipdrAnalytics';
import { sanitizeForLlm } from './promptSanitizer';

export type AnomalySeverity = 'high' | 'medium' | 'low';

export interface AnomalyFinding {
  id: string;
  category: string;
  severity: AnomalySeverity;
  title: string;
  summary: string;
  affectedNumbers: string[];
  evidence: string[];
  evidenceRefs: string[];
}

function getRef(r: { evidenceRef?: string; id?: number }, prefix: string): string {
  return r.evidenceRef || (r.id !== undefined ? `${prefix}-${r.id}` : '');
}

export function detectCaseAnomalies(
  cdrRecords: CDRRecord[],
  ipdrRecords: EnrichedIPDRRecord[]
): AnomalyFinding[] {
  const findings: AnomalyFinding[] = [];

  // 1. IMEI Change / Shared IMEI Detection
  const msisdnToImeis = new Map<string, Set<string>>();
  const imeiToMsisdns = new Map<string, Set<string>>();
  const msisdnImeiRefs = new Map<string, Set<string>>();
  const imeiRefs = new Map<string, Set<string>>();

  for (const r of cdrRecords) {
    if (!r.imei) continue;
    const ref = getRef(r, 'CDR');
    const sub = r.direction === 'incoming' && r.callee ? r.callee : r.caller;
    if (sub) {
      const s1 = msisdnToImeis.get(sub) ?? new Set();
      s1.add(r.imei);
      msisdnToImeis.set(sub, s1);
      if (ref) {
        const rs = msisdnImeiRefs.get(sub) ?? new Set();
        rs.add(ref);
        msisdnImeiRefs.set(sub, rs);
      }

      const s2 = imeiToMsisdns.get(r.imei) ?? new Set();
      s2.add(sub);
      imeiToMsisdns.set(r.imei, s2);
      if (ref) {
        const ir = imeiRefs.get(r.imei) ?? new Set();
        ir.add(ref);
        imeiRefs.set(r.imei, ir);
      }
    }
  }
  for (const ip of ipdrRecords) {
    if (!ip.imei || !ip.msisdn) continue;
    const ref = getRef(ip, 'IPDR');
    const s1 = msisdnToImeis.get(ip.msisdn) ?? new Set();
    s1.add(ip.imei);
    msisdnToImeis.set(ip.msisdn, s1);
    if (ref) {
      const rs = msisdnImeiRefs.get(ip.msisdn) ?? new Set();
      rs.add(ref);
      msisdnImeiRefs.set(ip.msisdn, rs);
    }

    const s2 = imeiToMsisdns.get(ip.imei) ?? new Set();
    s2.add(ip.msisdn);
    imeiToMsisdns.set(ip.imei, s2);
    if (ref) {
      const ir = imeiRefs.get(ip.imei) ?? new Set();
      ir.add(ref);
      imeiRefs.set(ip.imei, ir);
    }
  }

  for (const [num, imeis] of msisdnToImeis.entries()) {
    if (imeis.size >= 2) {
      findings.push({
        id: `multi-imei-${num}`,
        category: 'Device / IMEI',
        severity: 'high',
        title: `Multiple Handsets Used by ${num}`,
        summary: `Subscriber ${num} was observed on ${imeis.size} distinct IMEIs, indicating handset swapping.`,
        affectedNumbers: [num],
        evidence: [`IMEIs: ${Array.from(imeis).join(', ')}`],
        evidenceRefs: Array.from(msisdnImeiRefs.get(num) ?? []).slice(0, 8),
      });
    }
  }

  for (const [imei, nums] of imeiToMsisdns.entries()) {
    if (nums.size >= 2) {
      const list = Array.from(nums);
      findings.push({
        id: `shared-imei-${imei}`,
        category: 'Device / IMEI',
        severity: 'high',
        title: `Shared Handset IMEI (${imei})`,
        summary: `${nums.size} different phone numbers operated from the same IMEI ${imei}.`,
        affectedNumbers: list,
        evidence: [`Numbers: ${list.join(', ')}`],
        evidenceRefs: Array.from(imeiRefs.get(imei) ?? []).slice(0, 8),
      });
    }
  }

  // 2. Late-Night Activity (00:00 - 05:00)
  const nightMap = new Map<string, { count: number; samples: string[]; refs: string[] }>();
  const recordNight = (num: string, iso: string, label: string, ref: string) => {
    const s = nightMap.get(num) ?? { count: 0, samples: [], refs: [] };
    s.count += 1;
    if (s.samples.length < 4) s.samples.push(`${iso} (${label})`);
    if (ref && s.refs.length < 8) s.refs.push(ref);
    nightMap.set(num, s);
  };

  for (const r of cdrRecords) {
    const h = new Date(r.timestamp).getHours();
    if (h >= 0 && h < 5 && r.caller) {
      recordNight(r.caller, r.timestampIso, `${r.type} → ${r.callee}`, getRef(r, 'CDR'));
    }
  }
  for (const ip of ipdrRecords) {
    const h = new Date(ip.startTime).getHours();
    if (h >= 0 && h < 5 && ip.msisdn) {
      recordNight(ip.msisdn, ip.startTimeIso, ip.appName, getRef(ip, 'IPDR'));
    }
  }

  for (const [num, data] of nightMap.entries()) {
    if (data.count >= 2) {
      findings.push({
        id: `night-${num}`,
        category: 'Night Activity',
        severity: data.count >= 5 ? 'high' : 'medium',
        title: `Late-Night Activity (00:00–05:00): ${num}`,
        summary: `${num} logged ${data.count} late-night events between midnight and 5:00 AM.`,
        affectedNumbers: [num],
        evidence: data.samples,
        evidenceRefs: data.refs,
      });
    }
  }

  // 3. Burst Call / SMS Spikes (5+ CDR events within 15 minutes)
  const byNumberCdr = new Map<string, CDRRecord[]>();
  for (const r of cdrRecords) {
    if (r.caller) {
      const arr = byNumberCdr.get(r.caller) ?? [];
      arr.push(r);
      byNumberCdr.set(r.caller, arr);
    }
  }

  for (const [num, list] of byNumberCdr.entries()) {
    const sorted = [...list].sort((a, b) => a.timestamp - b.timestamp);
    let maxBurst = 0;
    let burstStartIso = '';
    let burstRefs: string[] = [];
    let left = 0;
    for (let right = 0; right < sorted.length; right++) {
      while (sorted[right].timestamp - sorted[left].timestamp > 15 * 60 * 1000) {
        left += 1;
      }
      const win = right - left + 1;
      if (win > maxBurst) {
        maxBurst = win;
        burstStartIso = sorted[left].timestampIso;
        burstRefs = sorted
          .slice(left, right + 1)
          .map((x) => getRef(x, 'CDR'))
          .filter(Boolean)
          .slice(0, 8);
      }
    }
    if (maxBurst >= 5) {
      findings.push({
        id: `burst-${num}`,
        category: 'Activity Burst',
        severity: 'medium',
        title: `Communication Burst Detected: ${num}`,
        summary: `${num} generated ${maxBurst} events within a single 15-minute window.`,
        affectedNumbers: [num],
        evidence: [`Peak burst window starting at ${burstStartIso}`],
        evidenceRefs: burstRefs,
      });
    }
  }

  // 4. Rapid / Impossible Location Jumps (>15 km & implied speed >150 km/h)
  for (const [num, list] of byNumberCdr.entries()) {
    const geo = list
      .filter((r) => isValidCoordinate(r.latitude, r.longitude))
      .sort((a, b) => a.timestamp - b.timestamp);

    for (let i = 1; i < geo.length; i++) {
      const prev = geo[i - 1];
      const curr = geo[i];
      const hours = (curr.timestamp - prev.timestamp) / 3600000;
      if (hours <= 0) continue;
      const distKm = haversineDistanceKm(
        prev.latitude!,
        prev.longitude!,
        curr.latitude!,
        curr.longitude!
      );
      const speedKmh = distKm / hours;
      if (distKm > 15 && speedKmh > 150) {
        findings.push({
          id: `loc-jump-${num}-${i}`,
          category: 'Location Anomaly',
          severity: 'high',
          title: `Rapid Location Jump for ${num}`,
          summary: `Moved ${distKm.toFixed(1)} km in ${(hours * 60).toFixed(
            0
          )} min (~${speedKmh.toFixed(0)} km/h implied speed).`,
          affectedNumbers: [num],
          evidence: [
            `From: ${prev.location || `${prev.latitude},${prev.longitude}`} at ${prev.timestampIso}`,
            `To: ${curr.location || `${curr.latitude},${curr.longitude}`} at ${curr.timestampIso}`,
          ],
          evidenceRefs: [getRef(prev, 'CDR'), getRef(curr, 'CDR')].filter(Boolean),
        });
        break;
      }
    }
  }

  // 5. VPN & Encrypted Messaging Activity
  const vpnByNum = new Map<string, EnrichedIPDRRecord[]>();
  const msgByNum = new Map<string, EnrichedIPDRRecord[]>();
  for (const ip of ipdrRecords) {
    if (ip.appCategory === 'VPN / Privacy') {
      const arr = vpnByNum.get(ip.msisdn) ?? [];
      arr.push(ip);
      vpnByNum.set(ip.msisdn, arr);
    } else if (ip.appCategory === 'Messaging') {
      const arr = msgByNum.get(ip.msisdn) ?? [];
      arr.push(ip);
      msgByNum.set(ip.msisdn, arr);
    }
  }

  for (const [num, sessions] of vpnByNum.entries()) {
    findings.push({
      id: `vpn-${num}`,
      category: 'VPN / Obfuscation',
      severity: 'high',
      title: `VPN / Tunnel Traffic Detected: ${num}`,
      summary: `${num} initiated ${sessions.length} VPN/tunnel IPDR session(s), obscuring destination endpoints.`,
      affectedNumbers: [num],
      evidence: sessions.slice(0, 4).map(
        (s) =>
          `${s.startTimeIso} · ${s.destIp ?? '-'}:${s.destPort ?? '-'} (${formatBytes(
            s.totalBytes
          )})`
      ),
      evidenceRefs: sessions.slice(0, 8).map((s) => getRef(s, 'IPDR')).filter(Boolean),
    });
  }

  for (const [num, sessions] of msgByNum.entries()) {
    if (sessions.length >= 3) {
      const apps = Array.from(new Set(sessions.map((s) => s.appName))).join(', ');
      findings.push({
        id: `msg-${num}`,
        category: 'Encrypted Messaging',
        severity: 'low',
        title: `Frequent Encrypted Messaging: ${num}`,
        summary: `${num} had ${sessions.length} messaging sessions (${apps}).`,
        affectedNumbers: [num],
        evidence: sessions.slice(0, 3).map(
          (s) => `${s.startTimeIso} · ${s.appName} (${s.domain || s.destIp || '-'})`
        ),
        evidenceRefs: sessions.slice(0, 8).map((s) => getRef(s, 'IPDR')).filter(Boolean),
      });
    }
  }

  // 6. Newly Emerging Contacts (last 30% of >=48h timeline)
  if (cdrRecords.length >= 4) {
    const sorted = [...cdrRecords].sort((a, b) => a.timestamp - b.timestamp);
    const minTs = sorted[0].timestamp;
    const maxTs = sorted[sorted.length - 1].timestamp;
    const span = maxTs - minTs;
    if (span >= 48 * 3600 * 1000) {
      const cutoff = minTs + span * 0.7;
      const pairs = computePairStats(cdrRecords);
      const emerging = pairs.filter((p) => p.firstContact >= cutoff && p.totalInteractions >= 2);
      for (const p of emerging.slice(0, 5)) {
        const pairRefs = sorted
          .filter(
            (r) =>
              (r.caller === p.source && r.callee === p.target) ||
              (r.caller === p.target && r.callee === p.source)
          )
          .slice(0, 6)
          .map((r) => getRef(r, 'CDR'))
          .filter(Boolean);
        findings.push({
          id: `emerging-${p.source}-${p.target}`,
          category: 'New Contact',
          severity: 'low',
          title: `Newly Emerging Pair: ${p.source} ↔ ${p.target}`,
          summary: `${p.totalInteractions} interactions appeared only in the final 30% of the timeline.`,
          affectedNumbers: [p.source, p.target],
          evidence: [`First contact: ${new Date(p.firstContact).toLocaleString()}`],
          evidenceRefs: pairRefs,
        });
      }
    }
  }

  const order: Record<AnomalySeverity, number> = { high: 0, medium: 1, low: 2 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]);
}

export function buildCaseIntelligenceBrief(
  caseName: string,
  cdrRecords: CDRRecord[],
  ipdrRecords: EnrichedIPDRRecord[],
  anomalies: AnomalyFinding[]
): string {
  const cdrStats = computeOverviewStats(cdrRecords);
  const entities = computeEntityStats(cdrRecords).slice(0, 10);
  const pairs = computePairStats(cdrRecords).slice(0, 10);
  const ipdrStats = computeIpdrOverview(ipdrRecords);
  const apps = computeAppBreakdown(ipdrRecords).slice(0, 10);

  const lines: string[] = [
    `CASE: ${caseName}`,
    `CDR SUMMARY: ${cdrStats.totalRecords} total (${cdrStats.totalCalls} calls, ${cdrStats.totalSms} SMS), ${cdrStats.uniqueNumbers} unique numbers, total duration ${formatDuration(
      cdrStats.totalDurationSec
    )}, ${cdrStats.activeDevices} IMEIs, roaming ${cdrStats.roamingPct}%.`,
  ];

  if (cdrStats.firstTimestamp && cdrStats.lastTimestamp) {
    lines.push(
      `CDR PERIOD: ${new Date(cdrStats.firstTimestamp).toISOString()} to ${new Date(
        cdrStats.lastTimestamp
      ).toISOString()}`
    );
  }

  if (entities.length > 0) {
    lines.push(
      'TOP NUMBERS:\n' +
        entities
          .map(
            (e) =>
              `- ${e.number}: ${e.totalInteractions} events (${e.calls}c/${e.sms}s), ${e.uniqueContacts} contacts, dur ${formatDuration(
                e.totalDurationSec
              )}, IMEIs=[${e.imeis.join(',') || 'none'}]`
          )
          .join('\n')
    );
  }

  if (pairs.length > 0) {
    lines.push(
      'TOP PAIRS:\n' +
        pairs
          .map(
            (p) =>
              `- ${p.source} <-> ${p.target}: ${p.totalInteractions} (${p.strength}), dur ${formatDuration(
                p.totalDurationSec
              )}`
          )
          .join('\n')
    );
  }

  if (ipdrRecords.length > 0) {
    lines.push(
      `IPDR SUMMARY: ${ipdrStats.totalSessions} sessions, total volume ${formatBytes(
        ipdrStats.totalBytes
      )}, ${ipdrStats.uniqueSubscribers} subscribers, ${ipdrStats.messagingSessions} messaging, ${
        ipdrStats.vpnSessions
      } VPN.`
    );
    lines.push(
      'TOP APPS:\n' +
        apps
          .map(
            (a) =>
              `- ${a.appName} (${a.category}): ${a.sessions} sessions, ${formatBytes(
                a.totalBytes
              )}, ${a.uniqueUsers} users`
          )
          .join('\n')
    );
  }

  if (anomalies.length > 0) {
    lines.push(
      'DETECTED ANOMALIES:\n' +
        anomalies
          .slice(0, 12)
          .map((a) => `- [${a.severity.toUpperCase()}] ${a.title}: ${a.summary}`)
          .join('\n')
    );
  }

  return sanitizeForLlm(lines.join('\n\n')).sanitized;
}

export function runLocalStructuredQuery(
  question: string,
  cdrRecords: CDRRecord[],
  ipdrRecords: EnrichedIPDRRecord[],
  anomalies: AnomalyFinding[]
): string {
  const q = question.toLowerCase();
  const sections: string[] = [];

  // Match any phone numbers mentioned in the user's question
  const numberMatches = question.match(/\+?\d{7,15}/g) ?? [];
  const uniqueQueried = Array.from(new Set(numberMatches)).slice(0, 3);

  for (const num of uniqueQueried) {
    const trace = computeNumberTrace(cdrRecords, num);
    const numIpdr = ipdrRecords.filter((ip) => ip.msisdn.includes(num.replace(/^\+/, '')));
    if (trace.totalInteractions > 0 || numIpdr.length > 0) {
      sections.push(
        `QUERY TARGET ${num}: CDR=${trace.totalInteractions} (${trace.calls} calls, ${trace.sms} SMS, ${trace.uniqueContacts} contacts, IMEIs=${
          trace.imeis.map((i) => i.value).join(',') || 'none'
        }); Top contacts=${trace.contacts
          .slice(0, 5)
          .map((c) => `${c.contact}(${c.totalInteractions})`)
          .join(', ')}; IPDR=${numIpdr.length} sessions (${Array.from(
          new Set(numIpdr.map((i) => i.appName))
        ).join(', ')})`
      );
    }
  }

  if (/night|raat|رات|late|midnight|00:|01:|02:|03:|04:/.test(q)) {
    const nightCdr = cdrRecords.filter((r) => {
      const h = new Date(r.timestamp).getHours();
      return h >= 0 && h < 5;
    });
    const nightIpdr = ipdrRecords.filter((r) => {
      const h = new Date(r.startTime).getHours();
      return h >= 0 && h < 5;
    });
    sections.push(
      `NIGHT ACTIVITY (00:00-05:00): ${nightCdr.length} CDR events, ${nightIpdr.length} IPDR sessions.\n` +
        nightCdr
          .slice(0, 8)
          .map((r) => `- CDR ${r.timestampIso}: ${r.caller} -> ${r.callee} (${r.type})`)
          .concat(
            nightIpdr
              .slice(0, 8)
              .map((ip) => `- IPDR ${ip.startTimeIso}: ${ip.msisdn} ${ip.appName} (${ip.domain || ip.destIp})`)
          )
          .join('\n')
    );
  }

  if (/vpn|whatsapp|telegram|signal|app|internet|ipdr/.test(q)) {
    const apps = computeAppBreakdown(ipdrRecords);
    sections.push(
      `IPDR APPS BREAKDOWN:\n` +
        apps
          .map((a) => `- ${a.appName} [${a.category}]: ${a.sessions} sessions, ${formatBytes(a.totalBytes)}`)
          .join('\n')
    );
  }

  if (/location|tower|cell|map|kahan|کہاں/.test(q)) {
    const locCounts = new Map<string, number>();
    for (const r of cdrRecords) {
      const k = r.location || r.cellId;
      if (k) locCounts.set(k, (locCounts.get(k) ?? 0) + 1);
    }
    const topLocs = Array.from(locCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
    sections.push(
      `TOP LOCATIONS/CELLS:\n` + topLocs.map(([loc, cnt]) => `- ${loc}: ${cnt} events`).join('\n')
    );
  }

  if (/suspicious|anomal|risk|alert|mashkook|مشکوک/.test(q) && anomalies.length > 0) {
    sections.push(
      `ALL ANOMALIES (${anomalies.length}):\n` +
        anomalies.map((a) => `- [${a.severity.toUpperCase()}] ${a.title}: ${a.summary}`).join('\n')
    );
  }

  return sanitizeForLlm(sections.join('\n\n')).sanitized;
}
