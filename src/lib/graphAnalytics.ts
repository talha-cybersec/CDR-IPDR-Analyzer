import type { PairStat } from './cdrAnalytics';

export const COMMUNITY_PALETTE = [
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#f43f5e',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
];

export type NodeRole = 'Kingpin / Hub' | 'Bridge / Broker' | 'Active Member' | 'Peripheral';

export interface NodeCentrality {
  number: string;
  degree: number;
  weightedDegree: number;
  betweenness: number;
  closeness: number;
  communityId: number;
  communityColor: string;
  role: NodeRole;
}

export interface CommunitySummary {
  communityId: number;
  color: string;
  members: string[];
  totalInteractions: number;
}

export interface GraphMetricsResult {
  nodes: NodeCentrality[];
  communities: CommunitySummary[];
  nodeMap: Map<string, NodeCentrality>;
  density: number;
  avgDegree: number;
}

export interface ShortestPathResult {
  found: boolean;
  path: string[];
  hops: number;
  edgeKeys: string[];
}

export interface CommonContactResult {
  contact: string;
  matchedSuspects: string[];
  totalInteractions: number;
  perSuspect: Record<string, number>;
}

export function normalizedEdgeKey(a: string, b: string): string {
  return a <= b ? `${a}__${b}` : `${b}__${a}`;
}

export function buildAdjacency(pairs: PairStat[]): Map<string, Map<string, number>> {
  const adj = new Map<string, Map<string, number>>();
  const ensure = (n: string) => {
    let m = adj.get(n);
    if (!m) {
      m = new Map<string, number>();
      adj.set(n, m);
    }
    return m;
  };

  for (const p of pairs) {
    if (!p.source || !p.target || p.source === p.target) continue;
    const mA = ensure(p.source);
    const mB = ensure(p.target);
    mA.set(p.target, (mA.get(p.target) ?? 0) + p.totalInteractions);
    mB.set(p.source, (mB.get(p.source) ?? 0) + p.totalInteractions);
  }

  return adj;
}

/**
 * Deterministic weighted Label Propagation community detection.
 */
export function computeLabelPropagationCommunities(
  adj: Map<string, Map<string, number>>
): Map<string, number> {
  const nodes = Array.from(adj.keys()).sort();
  const labels = new Map<string, number>();
  nodes.forEach((n, idx) => labels.set(n, idx));

  for (let iter = 0; iter < 25; iter++) {
    let changed = false;
    for (const node of nodes) {
      const neighbors = adj.get(node);
      if (!neighbors || neighbors.size === 0) continue;

      const labelWeights = new Map<number, number>();
      for (const [nbr, weight] of neighbors.entries()) {
        const lbl = labels.get(nbr)!;
        labelWeights.set(lbl, (labelWeights.get(lbl) ?? 0) + weight);
      }

      let bestLabel = labels.get(node)!;
      let bestWeight = -1;
      for (const [lbl, w] of labelWeights.entries()) {
        if (w > bestWeight || (w === bestWeight && lbl < bestLabel)) {
          bestWeight = w;
          bestLabel = lbl;
        }
      }

      if (bestLabel !== labels.get(node)) {
        labels.set(node, bestLabel);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Re-index communities 0..K-1 sorted by community size descending
  const groups = new Map<number, string[]>();
  for (const [node, lbl] of labels.entries()) {
    const arr = groups.get(lbl) ?? [];
    arr.push(node);
    groups.set(lbl, arr);
  }

  const sortedGroups = Array.from(groups.values()).sort((a, b) => b.length - a.length);
  const compact = new Map<string, number>();
  sortedGroups.forEach((members, idx) => {
    for (const m of members) compact.set(m, idx);
  });

  return compact;
}

/**
 * Computes exact Brandes' Betweenness Centrality, BFS Closeness Centrality,
 * Degree / Weighted Degree, Label Propagation Communities, and Node Roles.
 */
export function computeGraphMetrics(pairs: PairStat[]): GraphMetricsResult {
  const adj = buildAdjacency(pairs);
  const vertices = Array.from(adj.keys());
  const n = vertices.length;

  if (n === 0) {
    return {
      nodes: [],
      communities: [],
      nodeMap: new Map(),
      density: 0,
      avgDegree: 0,
    };
  }

  const betweenness = new Map<string, number>();
  const closeness = new Map<string, number>();
  for (const v of vertices) {
    betweenness.set(v, 0);
    closeness.set(v, 0);
  }

  // Brandes' algorithm for undirected unweighted graph + Closeness accumulation
  for (const s of vertices) {
    const stack: string[] = [];
    const pred = new Map<string, string[]>();
    const sigma = new Map<string, number>();
    const dist = new Map<string, number>();

    for (const v of vertices) {
      pred.set(v, []);
      sigma.set(v, 0);
      dist.set(v, -1);
    }

    sigma.set(s, 1);
    dist.set(s, 0);
    const queue: string[] = [s];
    let qHead = 0;

    let reachableCount = 0;
    let totalDist = 0;

    while (qHead < queue.length) {
      const v = queue[qHead++];
      stack.push(v);
      const dV = dist.get(v)!;
      if (v !== s) {
        reachableCount += 1;
        totalDist += dV;
      }

      const neighbors = adj.get(v);
      if (!neighbors) continue;
      for (const w of neighbors.keys()) {
        if (dist.get(w)! < 0) {
          queue.push(w);
          dist.set(w, dV + 1);
        }
        if (dist.get(w) === dV + 1) {
          sigma.set(w, sigma.get(w)! + sigma.get(v)!);
          pred.get(w)!.push(v);
        }
      }
    }

    if (totalDist > 0 && n > 1) {
      // Wasserman-Faust adjustment for disconnected components
      const rawCloseness = reachableCount / totalDist;
      const scale = reachableCount / (n - 1);
      closeness.set(s, Number((rawCloseness * scale).toFixed(4)));
    }

    const delta = new Map<string, number>();
    for (const v of vertices) delta.set(v, 0);

    while (stack.length > 0) {
      const w = stack.pop()!;
      const sigmaW = sigma.get(w)! || 1;
      for (const v of pred.get(w)!) {
        const contrib = (sigma.get(v)! / sigmaW) * (1 + delta.get(w)!);
        delta.set(v, delta.get(v)! + contrib);
      }
      if (w !== s) {
        betweenness.set(w, betweenness.get(w)! + delta.get(w)!);
      }
    }
  }

  // Normalize undirected betweenness by 2 / ((n-1)*(n-2)) -> divide by 2 first since undirected pairs counted twice
  const normDenom = n > 2 ? (n - 1) * (n - 2) : 1;
  const communityMap = computeLabelPropagationCommunities(adj);

  const rawNodes: NodeCentrality[] = vertices.map((num) => {
    const nbrs = adj.get(num)!;
    const degree = nbrs.size;
    let weightedDegree = 0;
    for (const w of nbrs.values()) weightedDegree += w;

    const normBtw = n > 2 ? Number((betweenness.get(num)! / normDenom).toFixed(4)) : 0;
    const commId = communityMap.get(num) ?? 0;
    const color = COMMUNITY_PALETTE[commId % COMMUNITY_PALETTE.length];

    return {
      number: num,
      degree,
      weightedDegree,
      betweenness: normBtw,
      closeness: closeness.get(num) ?? 0,
      communityId: commId,
      communityColor: color,
      role: 'Active Member',
    };
  });

  // Assign forensic roles
  const maxDegree = Math.max(1, ...rawNodes.map((x) => x.degree));
  const maxBtw = Math.max(0, ...rawNodes.map((x) => x.betweenness));

  for (const node of rawNodes) {
    if (node.degree <= 1) {
      node.role = 'Peripheral';
    } else if (maxBtw >= 0.15 && node.betweenness >= maxBtw * 0.7 && node.degree < maxDegree) {
      node.role = 'Bridge / Broker';
    } else if (node.degree >= Math.max(3, Math.ceil(maxDegree * 0.75))) {
      node.role = 'Kingpin / Hub';
    } else if (node.betweenness >= 0.15) {
      node.role = 'Bridge / Broker';
    } else {
      node.role = 'Active Member';
    }
  }

  rawNodes.sort(
    (a, b) =>
      b.betweenness - a.betweenness ||
      b.degree - a.degree ||
      b.weightedDegree - a.weightedDegree
  );

  const nodeMap = new Map<string, NodeCentrality>();
  for (const node of rawNodes) nodeMap.set(node.number, node);

  // Community summaries
  const commAcc = new Map<number, { members: string[]; totalInteractions: number }>();
  for (const node of rawNodes) {
    const cur = commAcc.get(node.communityId) ?? { members: [], totalInteractions: 0 };
    cur.members.push(node.number);
    cur.totalInteractions += node.weightedDegree;
    commAcc.set(node.communityId, cur);
  }

  const communities: CommunitySummary[] = Array.from(commAcc.entries())
    .sort(([a], [b]) => a - b)
    .map(([communityId, v]) => ({
      communityId,
      color: COMMUNITY_PALETTE[communityId % COMMUNITY_PALETTE.length],
      members: v.members,
      totalInteractions: Math.round(v.totalInteractions / 2),
    }));

  const totalEdges = pairs.filter((p) => p.source !== p.target).length;
  const maxPossibleEdges = n > 1 ? (n * (n - 1)) / 2 : 1;
  const density = Number((totalEdges / maxPossibleEdges).toFixed(4));
  const avgDegree = Number(((2 * totalEdges) / n).toFixed(2));

  return { nodes: rawNodes, communities, nodeMap, density, avgDegree };
}

export function findShortestPath(
  pairs: PairStat[],
  source: string,
  target: string
): ShortestPathResult {
  if (!source || !target) {
    return { found: false, path: [], hops: 0, edgeKeys: [] };
  }
  if (source === target) {
    return { found: true, path: [source], hops: 0, edgeKeys: [] };
  }

  const adj = buildAdjacency(pairs);
  if (!adj.has(source) || !adj.has(target)) {
    return { found: false, path: [], hops: 0, edgeKeys: [] };
  }

  const visited = new Set<string>([source]);
  const parent = new Map<string, string>();
  const queue: string[] = [source];
  let qHead = 0;

  while (qHead < queue.length) {
    const curr = queue[qHead++];
    if (curr === target) {
      const path: string[] = [];
      let trace: string | undefined = target;
      while (trace !== undefined) {
        path.push(trace);
        trace = parent.get(trace);
      }
      path.reverse();
      const edgeKeys: string[] = [];
      for (let i = 0; i < path.length - 1; i++) {
        edgeKeys.push(normalizedEdgeKey(path[i], path[i + 1]));
      }
      return { found: true, path, hops: path.length - 1, edgeKeys };
    }

    const nbrs = adj.get(curr);
    if (!nbrs) continue;
    for (const next of nbrs.keys()) {
      if (!visited.has(next)) {
        visited.add(next);
        parent.set(next, curr);
        queue.push(next);
      }
    }
  }

  return { found: false, path: [], hops: 0, edgeKeys: [] };
}

export function findCommonContacts(
  pairs: PairStat[],
  suspects: string[]
): { sharedByAll: CommonContactResult[]; sharedByMultiple: CommonContactResult[] } {
  const uniqueSuspects = Array.from(new Set(suspects)).filter(Boolean);
  if (uniqueSuspects.length < 2) {
    return { sharedByAll: [], sharedByMultiple: [] };
  }

  const adj = buildAdjacency(pairs);
  const suspectSet = new Set(uniqueSuspects);
  const candidateMap = new Map<string, Record<string, number>>();

  for (const s of uniqueSuspects) {
    const nbrs = adj.get(s);
    if (!nbrs) continue;
    for (const [contact, weight] of nbrs.entries()) {
      if (suspectSet.has(contact)) continue;
      const per = candidateMap.get(contact) ?? {};
      per[s] = (per[s] ?? 0) + weight;
      candidateMap.set(contact, per);
    }
  }

  const results: CommonContactResult[] = [];
  for (const [contact, perSuspect] of candidateMap.entries()) {
    const matchedSuspects = Object.keys(perSuspect);
    if (matchedSuspects.length >= 2) {
      const totalInteractions = Object.values(perSuspect).reduce((a, b) => a + b, 0);
      results.push({ contact, matchedSuspects, totalInteractions, perSuspect });
    }
  }

  results.sort(
    (a, b) =>
      b.matchedSuspects.length - a.matchedSuspects.length ||
      b.totalInteractions - a.totalInteractions
  );

  return {
    sharedByAll: results.filter((r) => r.matchedSuspects.length === uniqueSuspects.length),
    sharedByMultiple: results.filter((r) => r.matchedSuspects.length < uniqueSuspects.length),
  };
}
