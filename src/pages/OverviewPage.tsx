import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  PhoneCall,
  MessageSquare,
  Users,
  Clock,
  Smartphone,
  MapPin,
  Radio,
  FileDown,
  FileSpreadsheet,
  BarChart3,
  Share2,
  Table2,
  ArrowRight,
  Database,
  Loader2,
} from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import {
  computeEntityStats,
  computeOverviewStats,
  computePairStats,
  formatDuration,
} from '@/lib/cdrAnalytics';
import { exportCaseSummaryPdf, exportCdrToExcel } from '@/lib/exporters';
import { EmptyCdrState } from '@/components/common/EmptyCdrState';

export function OverviewPage() {
  const { records, loading, activeCase } = useCaseCdrData();

  const stats = useMemo(() => computeOverviewStats(records), [records]);
  const entities = useMemo(() => computeEntityStats(records), [records]);
  const pairs = useMemo(() => computePairStats(records), [records]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Loading CDR dataset...
      </div>
    );
  }

  if (records.length === 0) {
    return <EmptyCdrState />;
  }

  const caseName = activeCase?.name ?? 'Investigation Case';
  const dateRange =
    stats.firstTimestamp && stats.lastTimestamp
      ? `${new Date(stats.firstTimestamp).toLocaleDateString()} — ${new Date(
          stats.lastTimestamp
        ).toLocaleDateString()}`
      : 'N/A';

  const kpis = [
    {
      label: 'Total Records',
      value: stats.totalRecords.toLocaleString(),
      sub: `${stats.totalData} data events`,
      icon: Database,
      color: 'text-sky-500 bg-sky-500/15',
    },
    {
      label: 'Voice Calls',
      value: stats.totalCalls.toLocaleString(),
      sub: `${stats.incomingCalls} in · ${stats.outgoingCalls} out · ${stats.missedCalls} missed`,
      icon: PhoneCall,
      color: 'text-indigo-500 bg-indigo-500/15',
    },
    {
      label: 'SMS Messages',
      value: stats.totalSms.toLocaleString(),
      sub: `${stats.incomingSms} in · ${stats.outgoingSms} out`,
      icon: MessageSquare,
      color: 'text-emerald-500 bg-emerald-500/15',
    },
    {
      label: 'Unique Numbers',
      value: stats.uniqueNumbers.toLocaleString(),
      sub: `${stats.uniqueCallers} A-party · ${stats.uniqueCallees} B-party`,
      icon: Users,
      color: 'text-amber-500 bg-amber-500/15',
    },
    {
      label: 'Total & Avg Duration',
      value: formatDuration(stats.totalDurationSec),
      sub: `Avg ${formatDuration(stats.avgCallDurationSec)} · Max ${formatDuration(stats.longestCallSec)}`,
      icon: Clock,
      color: 'text-cyan-500 bg-cyan-500/15',
    },
    {
      label: 'Active Devices (IMEI)',
      value: stats.activeDevices.toLocaleString(),
      sub: 'Distinct hardware handsets',
      icon: Smartphone,
      color: 'text-purple-500 bg-purple-500/15',
    },
    {
      label: 'Roaming Activity',
      value: `${stats.roamingPct}%`,
      sub: `${stats.roamingCount.toLocaleString()} roaming events`,
      icon: Radio,
      color: 'text-rose-500 bg-rose-500/15',
    },
    {
      label: 'Mapped Locations',
      value: stats.mappedRecords.toLocaleString(),
      sub: `${stats.uniqueLocations} sites · ${stats.uniqueCells} cell IDs`,
      icon: MapPin,
      color: 'text-teal-500 bg-teal-500/15',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              CDR Overview Dashboard
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {dateRange}
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Summary intelligence for <strong>{caseName}</strong>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportCaseSummaryPdf(
                caseName,
                stats,
                entities,
                pairs,
                records,
                undefined,
                activeCase?.files
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium px-3.5 py-2 transition cursor-pointer"
          >
            <FileDown className="h-4 w-4" />
            Export PDF Report
          </button>
          <button
            type="button"
            onClick={() => exportCdrToExcel(records, caseName, 'overview')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium px-3.5 py-2 transition cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
            Export Excel
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 truncate">
                  {kpi.value}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                  {kpi.sub}
                </div>
              </div>
              <div className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${kpi.color}`}>
                <Icon className="h-5 w-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Top 5 Numbers & Top 5 Pairs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Top 5 Most Active Numbers
            </h2>
            <Link
              to="/analytics"
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
            >
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-2.5">
            {entities.slice(0, 5).map((e, idx) => (
              <Link
                key={e.number}
                to={`/trace?number=${encodeURIComponent(e.number)}`}
                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-sky-500/50 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-6 w-6 rounded-full bg-sky-500/15 text-sky-500 text-xs font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-mono font-semibold text-slate-900 dark:text-white truncate">
                      {e.number}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {e.uniqueContacts} contacts · {formatDuration(e.totalDurationSec)}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {e.totalInteractions}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {e.calls}c / {e.sms}s
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Top 5 Most Active Pairs
            </h2>
            <Link
              to="/matrix"
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
            >
              Entity Matrix <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-2.5">
            {pairs.slice(0, 5).map((p) => (
              <div
                key={`${p.source}-${p.target}`}
                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-slate-900 dark:text-white truncate">
                    <Link
                      to={`/trace?number=${encodeURIComponent(p.source)}`}
                      className="hover:text-sky-500"
                    >
                      {p.source}
                    </Link>{' '}
                    <span className="text-slate-400">↔</span>{' '}
                    <Link
                      to={`/trace?number=${encodeURIComponent(p.target)}`}
                      className="hover:text-sky-500"
                    >
                      {p.target}
                    </Link>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {p.calls} calls · {p.sms} SMS · {formatDuration(p.totalDurationSec)}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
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
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {p.totalInteractions}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Quick Navigation Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { to: '/map', label: 'Location Map', desc: `${stats.mappedRecords} mapped events`, icon: MapPin },
          { to: '/network', label: 'Network Graph', desc: `${pairs.length} connection links`, icon: Share2 },
          { to: '/analytics', label: 'Analytics Charts', desc: 'Hourly & daily trends', icon: BarChart3 },
          { to: '/records', label: 'Records Table', desc: 'Search & filter raw logs', icon: Table2 },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-sky-500/50 transition flex items-center gap-3"
            >
              <div className="h-9 w-9 rounded-lg bg-sky-500/10 text-sky-500 flex items-center justify-center shrink-0">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {item.label}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{item.desc}</div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
