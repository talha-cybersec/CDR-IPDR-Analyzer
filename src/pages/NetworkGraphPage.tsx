import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import cytoscape, { type Core } from 'cytoscape';
import {
  Maximize2,
  Download,
  Loader2,
  PhoneCall,
  ExternalLink,
  Share2,
  Route,
  Users,
  Award,
  ArrowUpDown,
} from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import {
  computeEntityStats,
  computePairStats,
  formatDuration,
  type EntityStat,
  type PairStat,
} from '@/lib/cdrAnalytics';
import {
  computeGraphMetrics,
  findCommonContacts,
  findShortestPath,
  normalizedEdgeKey,
  type NodeRole,
  type ShortestPathResult,
} from '@/lib/graphAnalytics';
import { EmptyCdrState } from '@/components/common/EmptyCdrState';
import { useTheme } from '@/context/ThemeContext';
import { exportNetworkToGraphMl } from '@/lib/dfirInteroperability';

type GraphLayout = 'cose' | 'circle' | 'breadthfirst';
type ColorMode = 'standard' | 'communities';
type SnaTab = 'centrality' | 'common';
type CentralitySortKey = 'betweenness' | 'degree' | 'closeness' | 'weightedDegree';

function roleBadgeClass(role: NodeRole): string {
  switch (role) {
    case 'Kingpin / Hub':
      return 'bg-rose-500/15 text-rose-500';
    case 'Bridge / Broker':
      return 'bg-amber-500/15 text-amber-500';
    case 'Active Member':
      return 'bg-sky-500/15 text-sky-500';
    default:
      return 'bg-slate-500/15 text-slate-500';
  }
}

export function NetworkGraphPage() {
  const { records, loading, activeCase } = useCaseCdrData();
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);

  const [layout, setLayout] = useState<GraphLayout>('cose');
  const [colorMode, setColorMode] = useState<ColorMode>('communities');
  const [focusNumber, setFocusNumber] = useState<string>('ALL');
  const [minInteractions, setMinInteractions] = useState<number>(1);
  const [maxNodes, setMaxNodes] = useState<number>(60);
  const [showLabels, setShowLabels] = useState(true);
  const [showLinkCounts, setShowLinkCounts] = useState(true);

  const [selectedNode, setSelectedNode] = useState<EntityStat | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<PairStat | null>(null);

  // Shortest Path Finder state
  const [pathSource, setPathSource] = useState<string>('');
  const [pathTarget, setPathTarget] = useState<string>('');
  const [pathResult, setPathResult] = useState<ShortestPathResult | null>(null);

  // Bottom SNA Panel state
  const [snaTab, setSnaTab] = useState<SnaTab>('centrality');
  const [sortBy, setSortBy] = useState<CentralitySortKey>('betweenness');
  const [sortDesc, setSortDesc] = useState(true);
  const [selectedSuspects, setSelectedSuspects] = useState<string[]>([]);

  const entities = useMemo(() => computeEntityStats(records), [records]);
  const pairs = useMemo(() => computePairStats(records), [records]);
  const graphMetrics = useMemo(() => computeGraphMetrics(pairs), [pairs]);

  const entityMap = useMemo(() => {
    const m = new Map<string, EntityStat>();
    for (const e of entities) m.set(e.number, e);
    return m;
  }, [entities]);

  // Seed default path source/target & suspects when entities load
  useEffect(() => {
    if (entities.length >= 2) {
      setPathSource((prev) => (prev && entityMap.has(prev) ? prev : entities[0].number));
      setPathTarget((prev) =>
        prev && entityMap.has(prev) ? prev : entities[entities.length - 1].number
      );
      setSelectedSuspects((prev) => {
        const valid = prev.filter((n) => entityMap.has(n));
        return valid.length >= 2 ? valid : [entities[0].number, entities[1].number];
      });
    }
  }, [entities, entityMap]);

  const graphData = useMemo(() => {
    let filteredPairs = pairs.filter((p) => p.totalInteractions >= minInteractions);
    if (focusNumber !== 'ALL') {
      filteredPairs = filteredPairs.filter(
        (p) => p.source === focusNumber || p.target === focusNumber
      );
    }

    const allowedNodes = new Set<string>();
    if (focusNumber !== 'ALL') allowedNodes.add(focusNumber);

    for (const p of filteredPairs) {
      if (allowedNodes.size < maxNodes) allowedNodes.add(p.source);
      if (allowedNodes.size < maxNodes) allowedNodes.add(p.target);
    }

    const visiblePairs = filteredPairs.filter(
      (p) => allowedNodes.has(p.source) && allowedNodes.has(p.target)
    );
    const visibleEntities = Array.from(allowedNodes)
      .map((num) => entityMap.get(num))
      .filter((e): e is EntityStat => Boolean(e));

    return { visibleEntities, visiblePairs };
  }, [pairs, minInteractions, focusNumber, maxNodes, entityMap]);

  const pathNodeSet = useMemo(
    () => new Set(pathResult?.found ? pathResult.path : []),
    [pathResult]
  );
  const pathEdgeSet = useMemo(
    () => new Set(pathResult?.found ? pathResult.edgeKeys : []),
    [pathResult]
  );

  useEffect(() => {
    if (!containerRef.current || records.length === 0) return;

    const maxEntityTotal = Math.max(1, ...graphData.visibleEntities.map((e) => e.totalInteractions));
    const maxEdgeTotal = Math.max(1, ...graphData.visiblePairs.map((p) => p.totalInteractions));

    const elements = [
      ...graphData.visibleEntities.map((e) => {
        const ratio = e.totalInteractions / maxEntityTotal;
        const size = 26 + Math.round(ratio * 32);
        const metric = graphMetrics.nodeMap.get(e.number);
        const nodeBg =
          colorMode === 'communities' && metric ? metric.communityColor : '#0284c7';
        return {
          data: {
            id: e.number,
            label: e.number,
            size,
            isCentral: e.number === focusNumber ? 'yes' : 'no',
            inPath: pathNodeSet.has(e.number) ? 'yes' : 'no',
            nodeColor: nodeBg,
            interactions: e.totalInteractions,
          },
        };
      }),
      ...graphData.visiblePairs.map((p) => {
        const width = 1.5 + (p.totalInteractions / maxEdgeTotal) * 5;
        const edgeKey = normalizedEdgeKey(p.source, p.target);
        return {
          data: {
            id: `${p.source}__${p.target}`,
            source: p.source,
            target: p.target,
            label: String(p.totalInteractions),
            width,
            strength: p.strength,
            inPath: pathEdgeSet.has(edgeKey) ? 'yes' : 'no',
          },
        };
      }),
    ];

    const labelColor = theme === 'dark' ? '#e2e8f0' : '#0f172a';
    const edgeLabelBg = theme === 'dark' ? '#0f172a' : '#ffffff';

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            width: 'data(size)',
            height: 'data(size)',
            'background-color': 'data(nodeColor)',
            'border-width': 2,
            'border-color': '#e0f2fe',
            label: showLabels ? 'data(label)' : '',
            color: labelColor,
            'font-size': 10,
            'text-valign': 'bottom',
            'text-margin-y': 5,
          },
        },
        {
          selector: 'node[isCentral="yes"]',
          style: {
            'background-color': '#f59e0b',
            'border-color': '#fef3c7',
            'border-width': 3,
          },
        },
        {
          selector: 'node[inPath="yes"]',
          style: {
            'border-color': '#facc15',
            'border-width': 4,
          },
        },
        {
          selector: 'node:selected',
          style: {
            'background-color': '#10b981',
            'border-color': '#ffffff',
            'border-width': 3,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 'data(width)',
            'line-color': '#64748b',
            'curve-style': 'bezier',
            opacity: pathEdgeSet.size > 0 ? 0.25 : 0.75,
            label: showLinkCounts ? 'data(label)' : '',
            'font-size': 9,
            color: labelColor,
            'text-background-color': edgeLabelBg,
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
          },
        },
        {
          selector: 'edge[strength="Strong"]',
          style: {
            'line-color': '#f43f5e',
            opacity: pathEdgeSet.size > 0 ? 0.3 : 0.9,
          },
        },
        {
          selector: 'edge[strength="Medium"]',
          style: {
            'line-color': '#0ea5e9',
          },
        },
        {
          selector: 'edge[inPath="yes"]',
          style: {
            'line-color': '#f59e0b',
            width: 5,
            opacity: 1,
            'z-index': 99,
          },
        },
        {
          selector: 'edge:selected',
          style: {
            'line-color': '#10b981',
            opacity: 1,
          },
        },
      ],
      layout: {
        name: layout,
        animate: false,
        padding: 30,
      } as cytoscape.LayoutOptions,
    });

    cy.on('tap', 'node', (evt) => {
      const id = evt.target.id();
      setSelectedEdge(null);
      setSelectedNode(entityMap.get(id) ?? null);
    });

    cy.on('tap', 'edge', (evt) => {
      const src = evt.target.data('source');
      const tgt = evt.target.data('target');
      const found = pairs.find((p) => p.source === src && p.target === tgt) ?? null;
      setSelectedNode(null);
      setSelectedEdge(found);
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        setSelectedNode(null);
        setSelectedEdge(null);
      }
    });

    cyRef.current = cy;

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [
    graphData,
    graphMetrics,
    colorMode,
    layout,
    showLabels,
    showLinkCounts,
    theme,
    focusNumber,
    pathNodeSet,
    pathEdgeSet,
    entityMap,
    pairs,
    records.length,
  ]);

  const sortedCentralityNodes = useMemo(() => {
    return [...graphMetrics.nodes].sort((a, b) => {
      const diff = a[sortBy] - b[sortBy];
      return sortDesc ? -diff : diff;
    });
  }, [graphMetrics.nodes, sortBy, sortDesc]);

  const commonContacts = useMemo(
    () => findCommonContacts(pairs, selectedSuspects),
    [pairs, selectedSuspects]
  );

  const handleToggleSuspect = (num: string) => {
    setSelectedSuspects((prev) => {
      if (prev.includes(num)) return prev.filter((x) => x !== num);
      if (prev.length >= 4) return [...prev.slice(1), num];
      return [...prev, num];
    });
  };

  const handleFindPath = () => {
    setPathResult(findShortestPath(pairs, pathSource, pathTarget));
  };

  const handleExportPng = () => {
    const cy = cyRef.current;
    if (!cy) return;
    const dataUrl = cy.png({ full: true, scale: 2, bg: theme === 'dark' ? '#020617' : '#ffffff' });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'cdr-network-graph.png';
    a.click();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Computing graph centrality & communities...
      </div>
    );
  }

  if (records.length === 0) {
    return <EmptyCdrState title="No CDR Data for Network Graph" />;
  }

  const selectedNodeMetric = selectedNode ? graphMetrics.nodeMap.get(selectedNode.number) : null;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Social Network & Graph-Theory Analysis
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {graphData.visibleEntities.length} entities · {graphData.visiblePairs.length} links ·{' '}
            {graphMetrics.communities.length} communities · Density {graphMetrics.density} · Avg Degree{' '}
            {graphMetrics.avgDegree}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => cyRef.current?.fit(undefined, 30)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit Graph
          </button>
          <button
            type="button"
            onClick={() =>
              exportNetworkToGraphMl(
                activeCase?.name ?? 'Case',
                entities,
                pairs,
                graphMetrics.nodeMap
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            Export GraphML (Gephi)
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export PNG
          </button>
        </div>
      </div>

      {/* Controls Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Layout Type</label>
          <select
            value={layout}
            onChange={(e) => setLayout(e.target.value as GraphLayout)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="cose">Force-Directed</option>
            <option value="circle">Circular</option>
            <option value="breadthfirst">Hierarchical</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Node Coloring</label>
          <select
            value={colorMode}
            onChange={(e) => setColorMode(e.target.value as ColorMode)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="communities">Communities (Label Prop.)</option>
            <option value="standard">Standard Uniform</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Central / Focus Number
          </label>
          <select
            value={focusNumber}
            onChange={(e) => setFocusNumber(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">Full Network</option>
            {entities.map((e) => (
              <option key={e.number} value={e.number}>
                {e.number} ({e.totalInteractions})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Min Interactions: {minInteractions}
          </label>
          <input
            type="range"
            min={1}
            max={10}
            value={minInteractions}
            onChange={(e) => setMinInteractions(Number(e.target.value))}
            className="w-full accent-sky-500"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Max Nodes: {maxNodes}
          </label>
          <input
            type="range"
            min={10}
            max={150}
            step={10}
            value={maxNodes}
            onChange={(e) => setMaxNodes(Number(e.target.value))}
            className="w-full accent-sky-500"
          />
        </div>

        <div className="flex flex-col gap-1.5 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showLabels}
              onChange={(e) => setShowLabels(e.target.checked)}
              className="accent-sky-500"
            />
            Show Node Labels
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showLinkCounts}
              onChange={(e) => setShowLinkCounts(e.target.checked)}
              className="accent-sky-500"
            />
            Show Link Counts
          </label>
        </div>
      </div>

      {/* Shortest Path Finder Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Route className="h-4 w-4 text-amber-500" />
            Shortest Connection Path (BFS):
          </div>
          <select
            value={pathSource}
            onChange={(e) => setPathSource(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
          >
            {entities.map((e) => (
              <option key={e.number} value={e.number}>
                {e.number}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-400">→</span>
          <select
            value={pathTarget}
            onChange={(e) => setPathTarget(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
          >
            {entities.map((e) => (
              <option key={e.number} value={e.number}>
                {e.number}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleFindPath}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium cursor-pointer"
          >
            Find Shortest Path
          </button>
          {pathResult && (
            <button
              type="button"
              onClick={() => setPathResult(null)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {pathResult && (
          <div
            className={`rounded-xl px-3.5 py-2 text-xs ${
              pathResult.found
                ? 'bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300'
                : 'bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400'
            }`}
          >
            {pathResult.found ? (
              <span className="font-mono">
                <strong>{pathResult.hops} hop(s):</strong> {pathResult.path.join('  →  ')}
              </span>
            ) : (
              'No connection path exists between these two numbers in the current CDR graph.'
            )}
          </div>
        )}
      </div>

      {/* Community Legend */}
      {colorMode === 'communities' && graphMetrics.communities.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-slate-500 font-semibold">Detected Communities:</span>
          {graphMetrics.communities.slice(0, 8).map((c) => (
            <span
              key={c.communityId}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: c.color }}
              />
              Cluster #{c.communityId + 1} ({c.members.length} nodes)
            </span>
          ))}
        </div>
      )}

      {/* Canvas + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 overflow-hidden">
          <div ref={containerRef} className="w-full h-[520px]" />
        </div>

        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <Share2 className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Selection Inspector
            </h2>
          </div>

          {selectedNode ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-500">Phone Number</div>
                  <div className="text-base font-mono font-bold text-slate-900 dark:text-white">
                    {selectedNode.number}
                  </div>
                </div>
                {selectedNodeMetric && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${roleBadgeClass(
                      selectedNodeMetric.role
                    )}`}
                  >
                    {selectedNodeMetric.role}
                  </span>
                )}
              </div>

              {selectedNodeMetric && (
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-sky-500/20 bg-sky-500/5 p-2.5 text-center">
                  <div>
                    <div className="text-[10px] text-slate-500">Betweenness</div>
                    <div className="font-bold text-sky-600 dark:text-sky-400">
                      {selectedNodeMetric.betweenness}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Closeness</div>
                    <div className="font-bold text-sky-600 dark:text-sky-400">
                      {selectedNodeMetric.closeness}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Community</div>
                    <div className="font-bold flex items-center justify-center gap-1">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: selectedNodeMetric.communityColor }}
                      />
                      #{selectedNodeMetric.communityId + 1}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 p-3">
                <div>
                  <div className="text-slate-500">Total Events</div>
                  <div className="font-bold text-sm">{selectedNode.totalInteractions}</div>
                </div>
                <div>
                  <div className="text-slate-500">Degree (Contacts)</div>
                  <div className="font-bold text-sm">{selectedNode.uniqueContacts}</div>
                </div>
                <div>
                  <div className="text-slate-500">Calls / SMS</div>
                  <div className="font-bold text-sm">
                    {selectedNode.calls} / {selectedNode.sms}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Duration</div>
                  <div className="font-bold text-sm">
                    {formatDuration(selectedNode.totalDurationSec)}
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFocusNumber(selectedNode.number)}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Focus Ego Graph
                </button>
                <Link
                  to={`/trace?number=${encodeURIComponent(selectedNode.number)}`}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-sky-600 text-white font-medium hover:bg-sky-500"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  Trace
                </Link>
              </div>
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3 text-xs">
              <div className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                {selectedEdge.source} ↔ {selectedEdge.target}
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 p-3">
                <div>
                  <div className="text-slate-500">Interactions</div>
                  <div className="font-bold text-sm">{selectedEdge.totalInteractions}</div>
                </div>
                <div>
                  <div className="text-slate-500">Strength</div>
                  <div className="font-bold text-sm">{selectedEdge.strength}</div>
                </div>
                <div>
                  <div className="text-slate-500">Calls / SMS</div>
                  <div className="font-bold text-sm">
                    {selectedEdge.calls} / {selectedEdge.sms}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total Duration</div>
                  <div className="font-bold text-sm">
                    {formatDuration(selectedEdge.totalDurationSec)}
                  </div>
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <Link
                  to={`/trace?number=${encodeURIComponent(selectedEdge.source)}`}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Trace A <ExternalLink className="h-3 w-3" />
                </Link>
                <Link
                  to={`/trace?number=${encodeURIComponent(selectedEdge.target)}`}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Trace B <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p>
                Click any node or link to inspect Brandes Betweenness Centrality, Closeness, Community assignment, and interaction totals.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom 2-Tab SNA Analytics Panel */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => setSnaTab('centrality')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                snaTab === 'centrality'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Award className="h-3.5 w-3.5" />
              Centrality & Role Rankings ({sortedCentralityNodes.length})
            </button>
            <button
              type="button"
              onClick={() => setSnaTab('common')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                snaTab === 'common'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Common Contacts Intersector
            </button>
          </div>
        </div>

        {snaTab === 'centrality' ? (
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Number</th>
                  <th className="px-3 py-2">SNA Role</th>
                  <th className="px-3 py-2">Cluster</th>
                  {(
                    [
                      ['betweenness', 'Betweenness'],
                      ['closeness', 'Closeness'],
                      ['degree', 'Degree'],
                      ['weightedDegree', 'Weighted Deg.'],
                    ] as Array<[CentralitySortKey, string]>
                  ).map(([k, lbl]) => (
                    <th
                      key={k}
                      onClick={() => {
                        if (sortBy === k) setSortDesc((v) => !v);
                        else {
                          setSortBy(k);
                          setSortDesc(true);
                        }
                      }}
                      className="px-3 py-2 cursor-pointer hover:text-sky-500"
                    >
                      <span className="inline-flex items-center gap-1">
                        {lbl} <ArrowUpDown className="h-3 w-3" />
                      </span>
                    </th>
                  ))}
                  <th className="px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {sortedCentralityNodes.map((n) => (
                  <tr key={n.number} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono font-semibold">{n.number}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${roleBadgeClass(
                          n.role
                        )}`}
                      >
                        {n.role}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: n.communityColor }}
                        />
                        #{n.communityId + 1}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono">{n.betweenness}</td>
                    <td className="px-3 py-2 font-mono">{n.closeness}</td>
                    <td className="px-3 py-2 font-semibold">{n.degree}</td>
                    <td className="px-3 py-2 font-semibold">{n.weightedDegree}</td>
                    <td className="px-3 py-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setFocusNumber(n.number)}
                        className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        Focus
                      </button>
                      <Link
                        to={`/trace?number=${encodeURIComponent(n.number)}`}
                        className="text-slate-500 hover:text-sky-500"
                      >
                        Trace
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="text-xs text-slate-500 mb-2">
                Select 2 to 4 suspect numbers to find hidden common contacts:
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {entities.slice(0, 30).map((e) => {
                  const active = selectedSuspects.includes(e.number);
                  return (
                    <button
                      key={e.number}
                      type="button"
                      onClick={() => handleToggleSuspect(e.number)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-mono border cursor-pointer transition ${
                        active
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-sky-500/50'
                      }`}
                    >
                      {e.number}
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedSuspects.length < 2 ? (
              <div className="text-xs text-slate-500">Pick at least 2 numbers above.</div>
            ) : commonContacts.sharedByAll.length === 0 &&
              commonContacts.sharedByMultiple.length === 0 ? (
              <div className="text-xs text-slate-500">
                No common contacts found among the selected numbers.
              </div>
            ) : (
              <div className="space-y-3">
                {commonContacts.sharedByAll.length > 0 && (
                  <div>
                    <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-1.5">
                      Shared by ALL {selectedSuspects.length} Selected Suspects (
                      {commonContacts.sharedByAll.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                          <tr>
                            <th className="px-3 py-2">Common Contact</th>
                            <th className="px-3 py-2">Total Combined</th>
                            <th className="px-3 py-2">Per Suspect Breakdown</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {commonContacts.sharedByAll.map((c) => (
                            <tr key={c.contact}>
                              <td className="px-3 py-2 font-mono font-bold">
                                <Link
                                  to={`/trace?number=${encodeURIComponent(c.contact)}`}
                                  className="text-sky-600 dark:text-sky-400 hover:underline"
                                >
                                  {c.contact}
                                </Link>
                              </td>
                              <td className="px-3 py-2 font-bold">{c.totalInteractions}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">
                                {Object.entries(c.perSuspect)
                                  .map(([s, cnt]) => `${s}: ${cnt}`)
                                  .join(' · ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {commonContacts.sharedByMultiple.length > 0 && (
                  <div className="text-xs text-slate-500">
                    <strong>Partial overlaps (2+ suspects):</strong>{' '}
                    {commonContacts.sharedByMultiple
                      .slice(0, 8)
                      .map((c) => `${c.contact} (${c.matchedSuspects.length})`)
                      .join(', ')}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
