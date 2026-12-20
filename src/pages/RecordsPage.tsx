import { useMemo, useState } from 'react';
import {
  Search,
  FileSpreadsheet,
  FileDown,
  ArrowUpDown,
  RotateCcw,
  Loader2,
  X,
} from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import { formatDuration } from '@/lib/cdrAnalytics';
import { exportCdrToExcel, exportFilteredRecordsPdf } from '@/lib/exporters';
import { EmptyCdrState } from '@/components/common/EmptyCdrState';
import type { CDRRecord } from '@/types/records';

type SortKey = 'timestamp' | 'caller' | 'callee' | 'duration' | 'type' | 'direction';

export function RecordsPage() {
  const { records, loading, activeCase } = useCaseCdrData();

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'voice' | 'sms' | 'data'>('all');
  const [dirFilter, setDirFilter] = useState<'all' | 'incoming' | 'outgoing' | 'missed'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [sortKey, setSortKey] = useState<SortKey>('timestamp');
  const [sortDesc, setSortDesc] = useState(true);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(1);
  const [selectedRecord, setSelectedRecord] = useState<CDRRecord | null>(null);

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;

    const list = records.filter((r) => {
      if (typeFilter !== 'all' && r.type !== typeFilter) return false;
      if (dirFilter !== 'all' && r.direction !== dirFilter) return false;
      if (fromMs !== null && r.timestamp < fromMs) return false;
      if (toMs !== null && r.timestamp > toMs) return false;
      if (q) {
        const hay = `${r.evidenceRef ?? ''} ${r.caller} ${r.callee} ${r.imei ?? ''} ${
          r.imsi ?? ''
        } ${r.cellId ?? ''} ${r.location ?? ''} ${r.serviceProvider ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') {
        cmp = av - bv;
      } else {
        cmp = String(av ?? '').localeCompare(String(bv ?? ''));
      }
      return sortDesc ? -cmp : cmp;
    });
  }, [records, query, typeFilter, dirFilter, dateFrom, dateTo, sortKey, sortDesc]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, currentPage, pageSize]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDesc((v) => !v);
    else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const handleClear = () => {
    setQuery('');
    setTypeFilter('all');
    setDirFilter('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Loading CDR records...
      </div>
    );
  }

  if (records.length === 0) {
    return <EmptyCdrState title="No CDR Records Found" />;
  }

  const caseName = activeCase?.name ?? 'Investigation';

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Detailed CDR Records
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Showing {filteredRecords.length.toLocaleString()} of {records.length.toLocaleString()} records
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportFilteredRecordsPdf(caseName, filteredRecords)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium px-3.5 py-2 transition cursor-pointer"
          >
            <FileDown className="h-4 w-4" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => exportCdrToExcel(filteredRecords, caseName, 'filtered-records')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium px-3.5 py-2 transition cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
            Export Excel
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div className="lg:col-span-2">
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Search Number, IMEI, Cell ID, Location
          </label>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Type</label>
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as typeof typeFilter);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All Types</option>
            <option value="voice">Voice</option>
            <option value="sms">SMS</option>
            <option value="data">Data</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Direction</label>
          <select
            value={dirFilter}
            onChange={(e) => {
              setDirFilter(e.target.value as typeof dirFilter);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="all">All Directions</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
            <option value="missed">Missed</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={handleClear}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Clear filters"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Evidence Ref</th>
                {(
                  [
                    ['timestamp', 'Timestamp'],
                    ['caller', 'Caller (A)'],
                    ['callee', 'Callee (B)'],
                    ['duration', 'Duration'],
                    ['type', 'Type'],
                    ['direction', 'Direction'],
                  ] as Array<[SortKey, string]>
                ).map(([k, label]) => (
                  <th
                    key={k}
                    onClick={() => toggleSort(k)}
                    className="px-3 py-2.5 cursor-pointer hover:text-sky-500 whitespace-nowrap"
                  >
                    <span className="inline-flex items-center gap-1">
                      {label}
                      <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </th>
                ))}
                <th className="px-3 py-2.5">IMEI</th>
                <th className="px-3 py-2.5">Provider</th>
                <th className="px-3 py-2.5">Location / Cell</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pagedRows.map((r, idx) => (
                <tr
                  key={r.id ?? idx}
                  onClick={() => setSelectedRecord(r)}
                  className="hover:bg-sky-500/5 cursor-pointer"
                >
                  <td className="px-3 py-2 font-mono text-[10px] text-slate-500 whitespace-nowrap">
                    {r.evidenceRef || (r.id ? `REC-${r.id}` : '-')}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{r.timestampIso}</td>
                  <td className="px-3 py-2 font-mono">{r.caller}</td>
                  <td className="px-3 py-2 font-mono">{r.callee}</td>
                  <td className="px-3 py-2">{formatDuration(r.duration)}</td>
                  <td className="px-3 py-2 capitalize">{r.type}</td>
                  <td className="px-3 py-2 capitalize">{r.direction}</td>
                  <td className="px-3 py-2 font-mono">{r.imei || '-'}</td>
                  <td className="px-3 py-2">{r.serviceProvider || '-'}</td>
                  <td className="px-3 py-2">{r.location || r.cellId || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-500">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1"
            >
              {[25, 50, 100, 250].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <span className="text-slate-500">
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Record Detail Modal */}
      {selectedRecord && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setSelectedRecord(null)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 max-h-[85vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                CDR Record Details
              </h3>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              {[
                ['Evidence Ref', selectedRecord.evidenceRef || (selectedRecord.id ? `REC-${selectedRecord.id}` : '-')],
                ['Source Row #', selectedRecord.sourceRowNumber !== undefined ? String(selectedRecord.sourceRowNumber) : '-'],
                ['Caller (A)', selectedRecord.caller],
                ['Callee (B)', selectedRecord.callee],
                ['Timestamp', selectedRecord.timestampIso],
                ['Duration', formatDuration(selectedRecord.duration)],
                ['Type', selectedRecord.type],
                ['Direction', selectedRecord.direction],
                ['IMEI', selectedRecord.imei || '-'],
                ['IMSI', selectedRecord.imsi || '-'],
                ['Service Provider', selectedRecord.serviceProvider || '-'],
                ['Cell ID / LAC', `${selectedRecord.cellId || '-'} / ${selectedRecord.lacId || '-'}`],
                ['Sector', selectedRecord.cellSector || '-'],
                ['Location', selectedRecord.location || '-'],
                [
                  'Coordinates',
                  selectedRecord.latitude !== undefined && selectedRecord.longitude !== undefined
                    ? `${selectedRecord.latitude}, ${selectedRecord.longitude}`
                    : '-',
                ],
                [
                  'Roaming',
                  selectedRecord.roaming === undefined ? '-' : selectedRecord.roaming ? 'Yes' : 'No',
                ],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5">
                  <div className="text-[10px] uppercase text-slate-400">{k}</div>
                  <div className="font-mono font-medium mt-0.5 break-all">{v}</div>
                </div>
              ))}
            </div>

            {selectedRecord.raw && (
              <div>
                <div className="text-[11px] font-semibold uppercase text-slate-500 mb-1.5">
                  Raw Imported Fields
                </div>
                <pre className="rounded-xl bg-slate-950 text-slate-200 p-3 text-[11px] overflow-x-auto">
                  {JSON.stringify(selectedRecord.raw, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
