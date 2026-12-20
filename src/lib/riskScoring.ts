import type { CDRRecord } from '@/types/records';
import { computeEntityStats, computePairStats } from './cdrAnalytics';
import { computeGraphMetrics } from './graphAnalytics';
import { detectCoLocations } from './geoForensics';
import { detectTelecomAntiForensics, type FingerprintedIpdr } from './antiForensics';
import { detectCaseAnomalies } from './anomalyDetector';

export type RiskTier = 'Critical' | 'High' | 'Medium' | 'Low';

export interface RiskFactor {
  label: string;
  points: number;
  detail: string;
  module: 'M2 Graph' | 'M3 Geo' | 'M4 IPDR' | 'M5 Anomaly';
}

export interface SuspectRiskProfile {
  number: string;
  score: number;
  tier: RiskTier;
  factors: RiskFactor[];
  totalCdr: number;
  totalIpdr: number;
}

export function computeSuspectRiskScores(
  cdrRecords: CDRRecord[],
  ipdrRecords: FingerprintedIpdr[]
): SuspectRiskProfile[] {
  const entities = computeEntityStats(cdrRecords);
  const pairs = computePairStats(cdrRecords);
  const graph = computeGraphMetrics(pairs);
  const coLocations = detectCoLocations(cdrRecords, 500, 15);
  const antiForensics = detectTelecomAntiForensics(cdrRecords, ipdrRecords);
  const anomalies = detectCaseAnomalies(cdrRecords, ipdrRecords);

  const allNumbers = new Set<string>();
  const cdrCounts = new Map<string, number>();
  const ipdrCounts = new Map<string, number>();

  for (const e of entities) {
    allNumbers.add(e.number);
    cdrCounts.set(e.number, e.totalInteractions);
  }
  for (const ip of ipdrRecords) {
    if (!ip.msisdn) continue;
    allNumbers.add(ip.msisdn);
    ipdrCounts.set(ip.msisdn, (ipdrCounts.get(ip.msisdn) ?? 0) + 1);
  }

  const profiles: SuspectRiskProfile[] = [];

  for (const num of allNumbers) {
    const factors: RiskFactor[] = [];
    const seenTags = new Set<string>();
    const addFactor = (tag: string, factor: RiskFactor) => {
      if (seenTags.has(tag)) return;
      seenTags.add(tag);
      factors.push(factor);
    };

    // Module 4 Anti-Forensic signals
    for (const af of antiForensics) {
      if (af.number !== num && !af.evidence.some((ev) => ev.includes(num))) continue;
      if (af.technique === 'SIM-Box / IMEI Swap') {
        addFactor('imei-swap', {
          label: 'IMEI Swap / Multi-SIM',
          points: 25,
          detail: af.summary,
          module: 'M4 IPDR',
        });
      } else if (af.technique === 'VPN Obfuscation') {
        addFactor('vpn', {
          label: 'VPN / Tunnel Obfuscation',
          points: 20,
          detail: af.summary,
          module: 'M4 IPDR',
        });
      } else if (af.technique === 'Channel Switching') {
        addFactor('channel-switch', {
          label: 'GSM → Encrypted Switch',
          points: 15,
          detail: af.summary,
          module: 'M4 IPDR',
        });
      } else if (af.technique === 'Burner Phone' || af.technique === 'Radio Silence') {
        addFactor('evasion-timing', {
          label: af.technique,
          points: 10,
          detail: af.summary,
          module: 'M4 IPDR',
        });
      }
    }

    // Module 5 Anomaly signals (Location Jump, Night Activity, Burst)
    for (const an of anomalies) {
      if (!an.affectedNumbers.includes(num)) continue;
      if (an.category === 'Location Anomaly') {
        addFactor('loc-jump', {
          label: 'Impossible Location Jump',
          points: 15,
          detail: an.summary,
          module: 'M5 Anomaly',
        });
      } else if (an.category === 'Night Activity') {
        addFactor('night', {
          label: 'Late-Night Activity (00–05h)',
          points: 10,
          detail: an.summary,
          module: 'M5 Anomaly',
        });
      } else if (an.category === 'Activity Burst') {
        addFactor('burst', {
          label: '15-Min Burst Spike',
          points: 10,
          detail: an.summary,
          module: 'M5 Anomaly',
        });
      }
    }

    // Module 3 Co-Location meetings
    const secretMeetings = coLocations.filter(
      (c) => (c.numberA === num || c.numberB === num) && !c.hasDirectCallHistory
    );
    const otherMeetings = coLocations.filter(
      (c) => (c.numberA === num || c.numberB === num) && c.hasDirectCallHistory
    );
    if (secretMeetings.length > 0) {
      addFactor('coloc-secret', {
        label: 'Secret Physical Meeting',
        points: 15,
        detail: `${secretMeetings.length} co-location hit(s) with no direct call history`,
        module: 'M3 Geo',
      });
    } else if (otherMeetings.length > 0) {
      addFactor('coloc-regular', {
        label: 'Tower Co-Location',
        points: 8,
        detail: `${otherMeetings.length} physical co-location hit(s)`,
        module: 'M3 Geo',
      });
    }

    // Module 2 Graph Centrality Role
    const nodeMetric = graph.nodeMap.get(num);
    if (
      nodeMetric &&
      (nodeMetric.role === 'Kingpin / Hub' || nodeMetric.role === 'Bridge / Broker')
    ) {
      addFactor('graph-role', {
        label: `SNA ${nodeMetric.role}`,
        points: 10,
        detail: `Betweenness ${nodeMetric.betweenness} · Degree ${nodeMetric.degree}`,
        module: 'M2 Graph',
      });
    }

    const rawScore = factors.reduce((s, f) => s + f.points, 0);
    const score = Math.min(100, rawScore);
    const tier: RiskTier =
      score >= 70 ? 'Critical' : score >= 45 ? 'High' : score >= 20 ? 'Medium' : 'Low';

    profiles.push({
      number: num,
      score,
      tier,
      factors,
      totalCdr: cdrCounts.get(num) ?? 0,
      totalIpdr: ipdrCounts.get(num) ?? 0,
    });
  }

  return profiles.sort(
    (a, b) => b.score - a.score || b.totalCdr + b.totalIpdr - (a.totalCdr + a.totalIpdr)
  );
}
