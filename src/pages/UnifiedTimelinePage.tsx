import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Clock,
  PhoneCall,
  Globe,
  Link2,
  FileDown,
  Loader2,
  Search,
  Upload,
  AlertCircle,
} from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import { useCaseIpdrData } from '@/lib/useCaseIpdrData';
import { formatDuration } from '@/lib/cdrAnalytics';
import { loadAppRules } from '@/lib/appSignatures';
import {
  computeUnifiedTimeline,
  enrichIpdrRecords,
  formatBytes,
} from '@/lib/ipdrAnalytics';
import { exportUnifiedTimelinePdf } from '@/lib/exporters';

interface SubscriberOption {
  number: string;
  cdrCount: number;
  ipdrCount: number;
  total: number;
}

export function UnifiedTimelinePage() {
  const { records: cdrRecords, loading: loadingCdr, activeCase } = useCaseCdrData();
  const { records: rawIpdrRecords, loading: loadingIpdr } = useCaseIpdrData();
  const [searchParams, setSearchParams] = useSearchParams();

  const [includeSharedImei, setIncludeSharedImei] = useState(true);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'cdr' | 'ipdr'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const rules = useMemo(() => loadAppRules(), []);
  const ipdrRecords = useMemo(
    () => enrichIpdrRecords(rawIpdrRecords, rules),
    [rawIpdrRecords, rules]
  );

  const subscriberOptions = useMemo<SubscriberOption[]>(() => {
    const map = new Map<string, { cdrCount: number; ipdrCount: number }>();

    for (const c of cdrRecords) {
      if (c.caller) {
        const cur = map.get(c.caller) ?? { cdrCount: 0, ipdrCount: 0 };
        cur.cdrCount += 1;
        map.set(c.caller, cur);
      }
      if (c.callee && c.callee !== c.caller) {
        const cur = map.get(c.callee) ?? { cdrCount: 0, ipdrCount: 0 };
        cur.cdrCount += 1;
        map.set(c.callee, cur);
      }
    }

    for (const ip of ipdrRecords) {
      if (ip.msisdn) {
        const cur = map.get(ip.msisdn) ?? { cdrCount: 0, ipdrCount: 0 };
        cur.ipdrCount += 1;
        map.set(ip.msisdn, cur);
      }
    }

    return Array.from(map.entries())
      .map(([number, v]) => ({
        number,
        cdrCount: v.cdrCount,
        ipdrCount: v.ipdrCount,
        total: v.cdrCount + v.ipdrCount,
      }))
      .sort((a, b) => {
        // Prefer numbers that appear in BOTH CDR and IPDR
        const aBoth = a.cdrCount > 0 && a.ipdrCount > 0 ? 1 : 0;
        const bBoth = b.cdrCount > 0 && b.ipdrCount > 0 ? 1 : 0;
        if (aBoth !== bBoth) return bBoth - aBoth;
        return b.total - a.total;
      });
  }, [cdrRecords, ipdrRecords]);

  const requestedNumber = searchParams.get('number');
  const activeNumber =
    requestedNumber && subscriberOptions.some((s) => s.number === requestedNumber)
      ? requestedNumber
      : subscriberOptions[0]?.number ?? '';

  const unified = useMemo(() => {
    if (!activeNumber) return { events: [], correlations: [], targetImeis: [] };
    return computeUnifiedTimeline(cdrRecords, ipdrRecords, activeNumber, includeSharedImei);
  }, [cdrRecords, ipdrRecords, activeNumber, includeSharedImei]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unified.events.filter((e) => {
      if (sourceFilter !== 'all' && e.source !== sourceFilter) return false;
      if (q) {
        const hay = `${e.title} ${e.subtitle} ${e.location ?? ''} ${e.imei ?? ''} ${
          e.categoryLabel
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unified.events, sourceFilter, searchQuery]);

  const stats = useMemo(() => {
    let cdrCount = 0;
    let ipdrCount = 0;
    let totalBytes = 0;
    const apps = new Set<string>();
    for (const e of unified.events) {
      if (e.source === 'cdr') cdrCount += 1;
      else {
        ipdrCount += 1;
        totalBytes += e.bytes ?? 0;
        if (e.rawIpdr?.appName) apps.add(e.rawIpdr.appName);
      }
    }
    return { cdrCount, ipdrCount, totalBytes, distinctApps: apps.size };
  }, [unified.events]);

  if (loadingCdr || loadingIpdr) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Correlating CDR and IPDR timelines...
      </div>
    );
  }

  if (cdrRecords.length === 0 && ipdrRecords.length === 0) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center shadow-sm">
        <div className="mx-auto h-12 w-12 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center mb-4">
          <Clock className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">
          No CDR or IPDR Records Loaded
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          Import CDR and IPDR files for your investigation case to build a unified timeline per number.
        </p>
        <Link
          to="/import"
          className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium px-4 py-2.5 transition"
        >
          <Upload className="h-4 w-4" />
          Go to Import Data
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Unified CDR + IPDR Timeline
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Correlate voice calls, SMS, and internet app activity per MSISDN or shared IMEI.
          </p>
        </div>

        <button
          type="button"
          disabled={!activeNumber || unified.events.length === 0}
          onClick={() =>
            exportUnifiedTimelinePdf(
              activeCase?.name ?? 'Case',
              activeNumber,
              unified.events,
              unified.correlations
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-2 transition cursor-pointer"
        >
          <FileDown className="h-4 w-4" />
          Export Timeline PDF
        </button>
      </div>

      {/* Controls Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-5">
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Target Subscriber (MSISDN)
          </label>
          <select
            value={activeNumber}
            onChange={(e) => setSearchParams({ number: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono font-semibold"
          >
            {subscriberOptions.map((s) => {
              const tag =
                s.cdrCount > 0 && s.ipdrCount > 0
                  ? 'CDR + IPDR'
                  : s.cdrCount > 0
                    ? 'CDR only'
                    : 'IPDR only';
              return (
                <option key={s.number} value={s.number}>
                  {s.number} — [{tag}] ({s.cdrCount} CDR / {s.ipdrCount} IPDR)
                </option>
              );
            })}
          </select>
        </div>

        <div className="md:col-span-3">
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Search Events
          </label>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="App, domain, counterparty..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Source</label>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | 'cdr' | 'ipdr')}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs"
          >
            <option value="all">All Sources</option>
            <option value="cdr">CDR Only</option>
            <option value="ipdr">IPDR Only</option>
          </select>
        </div>

        <div className="md:col-span-2 flex items-center h-9">
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={includeSharedImei}
              onChange={(e) => setIncludeSharedImei(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Link Shared IMEI</span>
          </label>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Combined Events', value: unified.events.length },
          { label: 'CDR Calls / SMS', value: stats.cdrCount },
          { label: 'IPDR Sessions', value: stats.ipdrCount },
          { label: 'Total Data Volume', value: formatBytes(stats.totalBytes) },
          { label: 'Distinct Apps', value: stats.distinctApps },
          { label: 'Correlated Windows', value: unified.correlations.length },
        ].map((k) => (
          <div
            key={k.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5"
          >
            <div className="text-[11px] text-slate-500">{k.label}</div>
            <div className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Cross-Link Correlation Findings */}
      {unified.correlations.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-amber-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Correlated Call + Messaging/VPN Activity (±10 min window)
            </h2>
          </div>
          <div className="overflow-x-auto max-h-56">
            <table className="w-full text-left text-xs">
              <thead className="text-slate-500 border-b border-amber-500/20">
                <tr>
                  <th className="px-3 py-2">CDR Event Time</th>
                  <th className="px-3 py-2">CDR Activity</th>
                  <th className="px-3 py-2">IPDR Session Time</th>
                  <th className="px-3 py-2">App / IPDR Activity</th>
                  <th className="px-3 py-2">Gap</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-500/10">
                {unified.correlations.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{c.cdrTimeIso}</td>
                    <td className="px-3 py-2">{c.cdrSummary}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{c.ipdrTimeIso}</td>
                    <td className="px-3 py-2 font-medium">{c.ipdrSummary}</td>
                    <td className="px-3 py-2 font-semibold text-amber-600 dark:text-amber-400">
                      {c.deltaMinutes}m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {unified.targetImeis.length > 0 && (
        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
          <AlertCircle className="h-3.5 w-3.5 text-sky-500" />
          <span>
            Associated IMEI(s) for {activeNumber}:{' '}
            <strong className="font-mono text-slate-700 dark:text-slate-200">
              {unified.targetImeis.join(', ')}
            </strong>
          </span>
        </div>
      )}

      {/* Unified Chronological Feed */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Chronological Event Feed ({filteredEvents.length})
          </h2>
        </div>

        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
              <tr>
                <th className="px-3 py-2.5">Timestamp</th>
                <th className="px-3 py-2.5">Source</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Activity Details</th>
                <th className="px-3 py-2.5">Dur / Volume</th>
                <th className="px-3 py-2.5">IMEI</th>
                <th className="px-3 py-2.5">Location / Cell</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredEvents.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px]">
                    {e.timestampIso}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        e.source === 'cdr'
                          ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                          : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {e.source === 'cdr' ? (
                        <PhoneCall className="h-2.5 w-2.5" />
                      ) : (
                        <Globe className="h-2.5 w-2.5" />
                      )}
                      {e.source}
                      {e.linkedViaImei ? ' (IMEI)' : ''}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        e.isHighlightApp
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {e.categoryLabel}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-slate-900 dark:text-white">{e.title}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{e.subtitle}</div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {e.source === 'cdr'
                      ? formatDuration(e.durationSec)
                      : `${formatBytes(e.bytes)} (${formatDuration(e.durationSec)})`}
                  </td>
                  <td className="px-3 py-2.5 font-mono">{e.imei || '-'}</td>
                  <td className="px-3 py-2.5">{e.location || e.cellId || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
