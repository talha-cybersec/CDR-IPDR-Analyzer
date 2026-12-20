import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Loader2, ArrowUpDown } from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import {
  computeEntityStats,
  computePairStats,
  formatDuration,
  type ConnectionStrength,
  type PairStat,
} from '@/lib/cdrAnalytics';
import { EmptyCdrState } from '@/components/common/EmptyCdrState';

export function EntityMatrixPage() {
  const { records, loading } = useCaseCdrData();
  const [matrixSize, setMatrixSize] = useState<number>(10);
  const [selectedPair, setSelectedPair] = useState<PairStat | null>(null);
  const [search, setSearch] = useState('');
  const [strengthFilter, setStrengthFilter] = useState<'ALL' | ConnectionStrength>('ALL');
  const [sortBy, setSortBy] = useState<'totalInteractions' | 'totalDurationSec' | 'lastContact'>(
    'totalInteractions'
  );
  const [sortDesc, setSortDesc] = useState(true);

  const entities = useMemo(() => computeEntityStats(records), [records]);
  const pairs = useMemo(() => computePairStats(records), [records]);

  const topEntities = useMemo(() => entities.slice(0, matrixSize), [entities, matrixSize]);

  const pairLookup = useMemo(() => {
    const map = new Map<string, PairStat>();
    for (const p of pairs) {
      map.set(`${p.source}__${p.target}`, p);
      map.set(`${p.target}__${p.source}`, p);
    }
    return map;
  }, [pairs]);

  const maxPairCount = useMemo(
    () => Math.max(1, ...pairs.map((p) => p.totalInteractions)),
    [pairs]
  );

  const filteredPairs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pairs
      .filter((p) => {
        if (strengthFilter !== 'ALL' && p.strength !== strengthFilter) return false;
        if (q && !p.source.toLowerCase().includes(q) && !p.target.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = a[sortBy] - b[sortBy];
        return sortDesc ? -diff : diff;
      });
  }, [pairs, search, strengthFilter, sortBy, sortDesc]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Building entity interaction matrix...
      </div>
    );
  }

  if (records.length === 0) {
    return <EmptyCdrState title="No CDR Data for Entity Matrix" />;
  }

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDesc((v) => !v);
    else {
      setSortBy(col);
      setSortDesc(true);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Entity Interaction Matrix & A→B Patterns
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Pairwise communication heatmap and full connection strength breakdown.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">Matrix Size:</span>
          {[10, 15, 20].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setMatrixSize(n)}
              className={`px-2.5 py-1 rounded-lg font-medium border cursor-pointer ${
                matrixSize === n
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
              }`}
            >
              Top {n}
            </button>
          ))}
        </div>
      </div>

      {/* Matrix Heatmap */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="overflow-x-auto">
          <table className="text-[11px] border-collapse">
            <thead>
              <tr>
                <th className="p-2 text-left text-slate-500 font-semibold sticky left-0 bg-white dark:bg-slate-900">
                  Entity
                </th>
                {topEntities.map((col) => (
                  <th
                    key={col.number}
                    className="p-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap"
                  >
                    {col.number.slice(-6)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {topEntities.map((row) => (
                <tr key={row.number}>
                  <td className="p-2 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap sticky left-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
                    <Link
                      to={`/trace?number=${encodeURIComponent(row.number)}`}
                      className="hover:text-sky-500"
                    >
                      {row.number}
                    </Link>
                  </td>
                  {topEntities.map((col) => {
                    if (row.number === col.number) {
                      return (
                        <td
                          key={col.number}
                          className="p-2 text-center bg-slate-100 dark:bg-slate-950 text-slate-400 border border-slate-200/60 dark:border-slate-800/60"
                        >
                          —
                        </td>
                      );
                    }
                    const pair = pairLookup.get(`${row.number}__${col.number}`);
                    const count = pair?.totalInteractions ?? 0;
                    const opacity = count > 0 ? Math.min(0.85, 0.15 + (count / maxPairCount) * 0.7) : 0;
                    return (
                      <td
                        key={col.number}
                        onClick={() => pair && setSelectedPair(pair)}
                        style={
                          count > 0
                            ? { backgroundColor: `rgba(14, 165, 233, ${opacity})` }
                            : undefined
                        }
                        className={`p-2 text-center font-semibold border border-slate-200/60 dark:border-slate-800/60 ${
                          count > 0
                            ? 'cursor-pointer text-slate-900 dark:text-white hover:ring-2 hover:ring-sky-400'
                            : 'text-slate-400/50'
                        }`}
                      >
                        {count > 0 ? count : '0'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selectedPair && (
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <strong className="font-mono">
                {selectedPair.source} ↔ {selectedPair.target}
              </strong>{' '}
              · {selectedPair.totalInteractions} interactions ({selectedPair.calls} calls,{' '}
              {selectedPair.sms} SMS) · Total Duration {formatDuration(selectedPair.totalDurationSec)}
            </div>
            <div className="flex items-center gap-3">
              <Link
                to={`/trace?number=${encodeURIComponent(selectedPair.source)}`}
                className="text-sky-600 dark:text-sky-400 font-semibold hover:underline"
              >
                Trace {selectedPair.source}
              </Link>
              <Link
                to={`/trace?number=${encodeURIComponent(selectedPair.target)}`}
                className="text-sky-600 dark:text-sky-400 font-semibold hover:underline"
              >
                Trace {selectedPair.target}
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* A -> B Patterns Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Communication Patterns ({filteredPairs.length} pairs)
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search number..."
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>

            <select
              value={strengthFilter}
              onChange={(e) => setStrengthFilter(e.target.value as 'ALL' | ConnectionStrength)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Strengths</option>
              <option value="Strong">Strong</option>
              <option value="Medium">Medium</option>
              <option value="Weak">Weak</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
              <tr>
                <th className="px-3 py-2.5">Party A</th>
                <th className="px-3 py-2.5">Party B</th>
                <th
                  onClick={() => toggleSort('totalInteractions')}
                  className="px-3 py-2.5 cursor-pointer hover:text-sky-500"
                >
                  <span className="inline-flex items-center gap-1">
                    Interactions <ArrowUpDown className="h-3 w-3" />
                  </span>
                </th>
                <th className="px-3 py-2.5">Calls / SMS</th>
                <th
                  onClick={() => toggleSort('totalDurationSec')}
                  className="px-3 py-2.5 cursor-pointer hover:text-sky-500"
                >
                  <span className="inline-flex items-center gap-1">
                    Duration <ArrowUpDown className="h-3 w-3" />
                  </span>
                </th>
                <th className="px-3 py-2.5">First Contact</th>
                <th
                  onClick={() => toggleSort('lastContact')}
                  className="px-3 py-2.5 cursor-pointer hover:text-sky-500"
                >
                  <span className="inline-flex items-center gap-1">
                    Last Contact <ArrowUpDown className="h-3 w-3" />
                  </span>
                </th>
                <th className="px-3 py-2.5">Strength</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredPairs.map((p) => (
                <tr key={`${p.source}-${p.target}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2 font-mono">
                    <Link
                      to={`/trace?number=${encodeURIComponent(p.source)}`}
                      className="text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {p.source}
                    </Link>
                  </td>
                  <td className="px-3 py-2 font-mono">
                    <Link
                      to={`/trace?number=${encodeURIComponent(p.target)}`}
                      className="text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {p.target}
                    </Link>
                  </td>
                  <td className="px-3 py-2 font-bold">{p.totalInteractions}</td>
                  <td className="px-3 py-2">
                    {p.calls} / {p.sms}
                  </td>
                  <td className="px-3 py-2">{formatDuration(p.totalDurationSec)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {new Date(p.firstContact).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {new Date(p.lastContact).toLocaleString()}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        p.strength === 'Strong'
                          ? 'bg-rose-500/15 text-rose-500'
                          : p.strength === 'Medium'
                            ? 'bg-amber-500/15 text-amber-500'
                            : 'bg-slate-500/15 text-slate-500'
                      }`}
                    >
                      {p.strength}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
