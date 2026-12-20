import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  PhoneCall,
  AlertTriangle,
  Smartphone,
  MapPin,
  FileDown,
  Loader2,
  Clock,
  Users,
} from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import {
  computeEntityStats,
  computeNumberTrace,
  formatDuration,
} from '@/lib/cdrAnalytics';
import { exportNumberTracePdf } from '@/lib/exporters';
import { EmptyCdrState } from '@/components/common/EmptyCdrState';

export function NumberTracePage() {
  const { records, loading, activeCase } = useCaseCdrData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [timelineFilter, setTimelineFilter] = useState<'all' | 'voice' | 'sms'>('all');

  const entities = useMemo(() => computeEntityStats(records), [records]);
  const requestedNumber = searchParams.get('number');
  const activeNumber =
    requestedNumber && entities.some((e) => e.number === requestedNumber)
      ? requestedNumber
      : entities[0]?.number ?? '';

  const trace = useMemo(
    () => (activeNumber ? computeNumberTrace(records, activeNumber) : null),
    [records, activeNumber]
  );

  const filteredTimeline = useMemo(() => {
    if (!trace) return [];
    if (timelineFilter === 'all') return trace.timeline;
    return trace.timeline.filter((r) => r.type === timelineFilter);
  }, [trace, timelineFilter]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Loading number trace...
      </div>
    );
  }

  if (records.length === 0 || !trace) {
    return <EmptyCdrState title="No CDR Data for Number Trace" />;
  }

  const selectTargetNumber = (num: string) => {
    setSearchParams({ number: num });
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Number Focus & Trace Analysis
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Deep profile, IMEI intelligence, cell towers, contacts, and timeline for a target number.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeNumber}
            onChange={(e) => selectTargetNumber(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono font-semibold"
          >
            {entities.map((e) => (
              <option key={e.number} value={e.number}>
                {e.number} ({e.totalInteractions} events)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => exportNumberTracePdf(activeCase?.name ?? 'Case', trace)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium px-3.5 py-2 transition cursor-pointer"
          >
            <FileDown className="h-4 w-4" />
            Export Number Focus PDF
          </button>
        </div>
      </div>

      {/* Multi-IMEI Warning Banner */}
      {trace.imeis.length > 1 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Multiple IMEIs Detected ({trace.imeis.length} devices)</div>
            <div>
              This SIM/MSISDN was observed across multiple handset IMEIs, indicating possible device swapping or multi-phone usage.
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total Events', value: trace.totalInteractions, icon: PhoneCall },
          { label: 'Voice / SMS', value: `${trace.calls} / ${trace.sms}`, icon: PhoneCall },
          {
            label: 'In / Out / Missed',
            value: `${trace.incoming} / ${trace.outgoing} / ${trace.missed}`,
            icon: PhoneCall,
          },
          { label: 'Total Duration', value: formatDuration(trace.totalDurationSec), icon: Clock },
          { label: 'Unique Contacts', value: trace.uniqueContacts, icon: Users },
          { label: 'IMEIs / Cells', value: `${trace.imeis.length} / ${trace.cells.length}`, icon: Smartphone },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5"
          >
            <div className="text-[11px] text-slate-500">{card.label}</div>
            <div className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Device IMEI/IMSI + Cell Tower Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-purple-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Device & SIM Intelligence (IMEI / IMSI)
            </h2>
          </div>

          {trace.imeis.length === 0 && trace.imsis.length === 0 ? (
            <div className="text-xs text-slate-500">No IMEI or IMSI data recorded for this number.</div>
          ) : (
            <div className="space-y-3">
              {trace.imeis.length > 0 && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">IMEI</th>
                      <th className="px-3 py-2">Events</th>
                      <th className="px-3 py-2">First Seen</th>
                      <th className="px-3 py-2">Last Seen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {trace.imeis.map((d) => (
                      <tr key={d.value}>
                        <td className="px-3 py-2 font-mono">{d.value}</td>
                        <td className="px-3 py-2 font-semibold">{d.count}</td>
                        <td className="px-3 py-2">{new Date(d.firstSeen).toLocaleString()}</td>
                        <td className="px-3 py-2">{new Date(d.lastSeen).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {trace.imsis.length > 0 && (
                <div className="text-xs text-slate-500">
                  <strong>IMSI(s):</strong>{' '}
                  <span className="font-mono">
                    {trace.imsis.map((i) => `${i.value} (${i.count})`).join(', ')}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-teal-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Cell Tower & Location Activity
            </h2>
          </div>

          {trace.cells.length === 0 ? (
            <div className="text-xs text-slate-500">No cell tower or location data available.</div>
          ) : (
            <div className="overflow-x-auto max-h-56">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-3 py-2">Cell ID</th>
                    <th className="px-3 py-2">LAC</th>
                    <th className="px-3 py-2">Location / Site</th>
                    <th className="px-3 py-2">Events</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {trace.cells.map((c, idx) => (
                    <tr key={`${c.cellId}-${idx}`}>
                      <td className="px-3 py-2 font-mono">{c.cellId}</td>
                      <td className="px-3 py-2 font-mono">{c.lacId || '-'}</td>
                      <td className="px-3 py-2">{c.location || '-'}</td>
                      <td className="px-3 py-2 font-semibold">{c.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Direct Contacts */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          Direct Contacts ({trace.contacts.length})
        </h2>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
              <tr>
                <th className="px-3 py-2">Contact Number</th>
                <th className="px-3 py-2">Total</th>
                <th className="px-3 py-2">Calls / SMS</th>
                <th className="px-3 py-2">In / Out / Missed</th>
                <th className="px-3 py-2">Duration</th>
                <th className="px-3 py-2">First Contact</th>
                <th className="px-3 py-2">Last Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {trace.contacts.map((c) => (
                <tr key={c.contact} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2 font-mono">
                    <button
                      type="button"
                      onClick={() => selectTargetNumber(c.contact)}
                      className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      {c.contact}
                    </button>
                  </td>
                  <td className="px-3 py-2 font-bold">{c.totalInteractions}</td>
                  <td className="px-3 py-2">
                    {c.calls} / {c.sms}
                  </td>
                  <td className="px-3 py-2">
                    {c.incoming} / {c.outgoing} / {c.missed}
                  </td>
                  <td className="px-3 py-2">{formatDuration(c.totalDurationSec)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {new Date(c.firstContact).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {new Date(c.lastContact).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Chronological Timeline */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Chronological Timeline ({filteredTimeline.length} events)
          </h2>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950 text-xs">
            {(['all', 'voice', 'sms'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTimelineFilter(t)}
                className={`px-2.5 py-1 rounded-md font-medium capitalize cursor-pointer ${
                  timelineFilter === t
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Caller</th>
                <th className="px-3 py-2">Callee</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Direction</th>
                <th className="px-3 py-2">Duration</th>
                <th className="px-3 py-2">Cell / Location</th>
                <th className="px-3 py-2">IMEI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredTimeline.map((r, idx) => (
                <tr key={r.id ?? idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2 whitespace-nowrap">{r.timestampIso}</td>
                  <td className="px-3 py-2 font-mono">{r.caller}</td>
                  <td className="px-3 py-2 font-mono">{r.callee}</td>
                  <td className="px-3 py-2 capitalize">{r.type}</td>
                  <td className="px-3 py-2 capitalize">{r.direction}</td>
                  <td className="px-3 py-2">{formatDuration(r.duration)}</td>
                  <td className="px-3 py-2">{r.location || r.cellId || '-'}</td>
                  <td className="px-3 py-2 font-mono">{r.imei || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
