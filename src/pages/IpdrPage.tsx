import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Globe,
  HardDrive,
  Users,
  MessageCircle,
  ShieldAlert,
  AppWindow,
  FileSpreadsheet,
  SlidersHorizontal,
  Search,
  Loader2,
  Upload,
  X,
  Plus,
  Trash2,
  RotateCcw,
  Activity,
  Shield,
} from 'lucide-react';
import { useCaseIpdrData } from '@/lib/useCaseIpdrData';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import {
  detectTelecomAntiForensics,
  fingerprintIpdrSessions,
} from '@/lib/antiForensics';
import { useTheme } from '@/context/ThemeContext';
import {
  APP_CATEGORIES,
  loadAppRules,
  resetAppRules,
  saveAppRules,
  type AppCategory,
  type AppSignatureRule,
} from '@/lib/appSignatures';
import {
  computeAppBreakdown,
  computeIpdrHourlyActivity,
  computeIpdrOverview,
  computePortProtocolStats,
  computeTopDestinations,
  enrichIpdrRecords,
  formatBytes,
} from '@/lib/ipdrAnalytics';
import { exportIpdrToExcel } from '@/lib/exporters';

function categoryBadgeClass(cat: AppCategory): string {
  switch (cat) {
    case 'Messaging':
      return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400';
    case 'VPN / Privacy':
      return 'bg-rose-500/15 text-rose-600 dark:text-rose-400';
    case 'Social Media':
      return 'bg-sky-500/15 text-sky-600 dark:text-sky-400';
    case 'Streaming':
      return 'bg-purple-500/15 text-purple-600 dark:text-purple-400';
    case 'Cloud / Email':
      return 'bg-amber-500/15 text-amber-600 dark:text-amber-400';
    default:
      return 'bg-slate-500/15 text-slate-600 dark:text-slate-400';
  }
}

export function IpdrPage() {
  const { records, loading, activeCase } = useCaseIpdrData();
  const { records: cdrRecords } = useCaseCdrData();
  const { theme } = useTheme();

  const [m4Tab, setM4Tab] = useState<'evasion' | 'fingerprint'>('evasion');

  const [rules, setRules] = useState<AppSignatureRule[]>(() => loadAppRules());
  const [rulesModalOpen, setRulesModalOpen] = useState(false);

  // Add/Edit rule form state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [ruleCategory, setRuleCategory] = useState<AppCategory>('Messaging');
  const [ruleDomains, setRuleDomains] = useState('');
  const [ruleIps, setRuleIps] = useState('');
  const [rulePorts, setRulePorts] = useState('');

  // Table filter state
  const [query, setQuery] = useState('');
  const [appFilter, setAppFilter] = useState('ALL');
  const [catFilter, setCatFilter] = useState<'ALL' | AppCategory>('ALL');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  const enriched = useMemo(() => enrichIpdrRecords(records, rules), [records, rules]);
  const fingerprinted = useMemo(() => fingerprintIpdrSessions(enriched), [enriched]);
  const antiForensicAlerts = useMemo(
    () => detectTelecomAntiForensics(cdrRecords, fingerprinted),
    [cdrRecords, fingerprinted]
  );
  const overview = useMemo(() => computeIpdrOverview(enriched), [enriched]);
  const appBreakdown = useMemo(() => computeAppBreakdown(enriched), [enriched]);
  const topDestinations = useMemo(() => computeTopDestinations(enriched), [enriched]);
  const portStats = useMemo(() => computePortProtocolStats(enriched), [enriched]);
  const hourly = useMemo(() => computeIpdrHourlyActivity(enriched), [enriched]);

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fingerprinted.filter((r) => {
      if (appFilter !== 'ALL' && r.appName !== appFilter) return false;
      if (catFilter !== 'ALL' && r.appCategory !== catFilter) return false;
      if (q) {
        const hay = `${r.msisdn} ${r.sourceIp ?? ''} ${r.destIp ?? ''} ${r.domain ?? ''} ${
          r.imei ?? ''
        } ${r.location ?? ''} ${r.appName} ${r.trafficProfile}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fingerprinted, query, appFilter, catFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredSessions.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedSessions = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredSessions.slice(start, start + pageSize);
  }, [filteredSessions, currentPage, pageSize]);

  const startEditRule = (rule: AppSignatureRule) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.appName);
    setRuleCategory(rule.category);
    setRuleDomains(rule.domains.join(', '));
    setRuleIps(rule.ipPrefixes.join(', '));
    setRulePorts(rule.ports.join(', '));
  };

  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleName('');
    setRuleCategory('Messaging');
    setRuleDomains('');
    setRuleIps('');
    setRulePorts('');
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) return;
    const domains = ruleDomains
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const ipPrefixes = ruleIps
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const ports = rulePorts
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535);

    let next: AppSignatureRule[];
    if (editingRuleId) {
      next = rules.map((r) =>
        r.id === editingRuleId
          ? { ...r, appName: ruleName.trim(), category: ruleCategory, domains, ipPrefixes, ports }
          : r
      );
    } else {
      const created: AppSignatureRule = {
        id: `custom-${crypto.randomUUID()}`,
        appName: ruleName.trim(),
        category: ruleCategory,
        domains,
        ipPrefixes,
        ports,
        isBuiltIn: false,
      };
      next = [created, ...rules];
    }

    setRules(next);
    saveAppRules(next);
    resetRuleForm();
  };

  const handleDeleteRule = (id: string) => {
    const next = rules.filter((r) => r.id !== id);
    setRules(next);
    saveAppRules(next);
  };

  const handleResetDefaults = () => {
    const defs = resetAppRules();
    setRules(defs);
    resetRuleForm();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Loading IPDR records...
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center shadow-sm">
        <div className="mx-auto h-12 w-12 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mb-4">
          <Globe className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">
          No IPDR Data in Active Case
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          Import an IPDR CSV/Excel log or click <strong>+ Sample IPDR</strong> on the Import Data page to analyze apps, domains, and internet sessions.
        </p>
        <Link
          to="/import"
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium px-4 py-2.5 transition"
        >
          <Upload className="h-4 w-4" />
          Go to Import Data
        </Link>
      </div>
    );
  }

  const gridStroke = theme === 'dark' ? '#1e293b' : '#e2e8f0';
  const axisTick = { fill: theme === 'dark' ? '#94a3b8' : '#64748b', fontSize: 11 };
  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#0f172a' : '#ffffff',
    borderColor: theme === 'dark' ? '#334155' : '#cbd5e1',
    borderRadius: '0.75rem',
    fontSize: '12px',
    color: theme === 'dark' ? '#f8fafc' : '#0f172a',
  };

  const kpis = [
    {
      label: 'Total IPDR Sessions',
      value: overview.totalSessions.toLocaleString(),
      sub: `${overview.uniqueDestIps} dest IPs · ${overview.uniqueDomains} domains`,
      icon: Globe,
      color: 'text-sky-500 bg-sky-500/15',
    },
    {
      label: 'Total Data Volume',
      value: formatBytes(overview.totalBytes),
      sub: `↑ ${formatBytes(overview.totalBytesUp)} · ↓ ${formatBytes(overview.totalBytesDown)}`,
      icon: HardDrive,
      color: 'text-indigo-500 bg-indigo-500/15',
    },
    {
      label: 'Unique Subscribers',
      value: overview.uniqueSubscribers.toLocaleString(),
      sub: 'Distinct MSISDNs active',
      icon: Users,
      color: 'text-cyan-500 bg-cyan-500/15',
    },
    {
      label: 'Identified Apps',
      value: overview.identifiedApps.toLocaleString(),
      sub: `${rules.length} signature rules active`,
      icon: AppWindow,
      color: 'text-amber-500 bg-amber-500/15',
    },
    {
      label: 'Messaging Apps',
      value: overview.messagingSessions.toLocaleString(),
      sub: 'WhatsApp, Telegram, Signal, IMO',
      icon: MessageCircle,
      color: 'text-emerald-500 bg-emerald-500/15',
    },
    {
      label: 'VPN / Privacy',
      value: overview.vpnSessions.toLocaleString(),
      sub: 'Encrypted tunnels & VPN ports',
      icon: ShieldAlert,
      color: 'text-rose-500 bg-rose-500/15',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            IPDR & Application Intelligence
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Session analytics, data volumes, ports, and automatic messaging/VPN app identification.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setRulesModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium px-3.5 py-2 transition cursor-pointer"
          >
            <SlidersHorizontal className="h-4 w-4 text-sky-500" />
            Manage App Rules ({rules.length})
          </button>
          <button
            type="button"
            onClick={() => exportIpdrToExcel(enriched, activeCase?.name ?? 'Case')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium px-3.5 py-2 transition cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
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

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Identified Applications (Sessions)
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={appBreakdown.slice(0, 10)} layout="vertical" margin={{ left: 30 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis type="number" tick={axisTick} allowDecimals={false} />
                <YAxis type="category" dataKey="appName" tick={axisTick} width={115} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="sessions" name="Sessions" fill="#10b981" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            24-Hour IPDR Activity Pattern
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourly}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="hour" tick={axisTick} />
                <YAxis tick={axisTick} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="sessions" name="Sessions" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Destinations & Ports */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
            Top Destination Domains & IPs
          </h2>
          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Domain / IP</th>
                  <th className="px-3 py-2">Detected App</th>
                  <th className="px-3 py-2">Sessions</th>
                  <th className="px-3 py-2">Volume</th>
                  <th className="px-3 py-2">Ports</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {topDestinations.slice(0, 15).map((d) => (
                  <tr key={d.target}>
                    <td className="px-3 py-2 font-mono">{d.target}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${categoryBadgeClass(
                          d.category
                        )}`}
                      >
                        {d.appName}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-bold">{d.sessions}</td>
                    <td className="px-3 py-2">{formatBytes(d.totalBytes)}</td>
                    <td className="px-3 py-2 font-mono">{d.ports.join(', ') || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
            Top Protocols & Destination Ports
          </h2>
          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Protocol : Port</th>
                  <th className="px-3 py-2">Sessions</th>
                  <th className="px-3 py-2">Data Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {portStats.slice(0, 15).map((p) => (
                  <tr key={p.key}>
                    <td className="px-3 py-2 font-mono font-semibold">{p.key}</td>
                    <td className="px-3 py-2 font-bold">{p.sessions}</td>
                    <td className="px-3 py-2">{formatBytes(p.totalBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* IPDR Sessions Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            IPDR Sessions ({filteredSessions.length.toLocaleString()})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search MSISDN, IP, domain..."
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>

            <select
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value as 'ALL' | AppCategory);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Categories</option>
              {APP_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={appFilter}
              onChange={(e) => {
                setAppFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Apps</option>
              {appBreakdown.map((a) => (
                <option key={a.appName} value={a.appName}>
                  {a.appName} ({a.sessions})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
              <tr>
                <th className="px-3 py-2">Start Time</th>
                <th className="px-3 py-2">MSISDN</th>
                <th className="px-3 py-2">Detected App (Conf.)</th>
                <th className="px-3 py-2">Inferred Behavior</th>
                <th className="px-3 py-2">Domain / Host</th>
                <th className="px-3 py-2">Dest IP:Port</th>
                <th className="px-3 py-2">Proto</th>
                <th className="px-3 py-2">Volume</th>
                <th className="px-3 py-2">Location</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pagedSessions.map((r, idx) => (
                <tr key={r.id ?? idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2 whitespace-nowrap">{r.startTimeIso}</td>
                  <td className="px-3 py-2 font-mono">
                    <Link
                      to={`/timeline?number=${encodeURIComponent(r.msisdn)}`}
                      className="text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {r.msisdn}
                    </Link>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${categoryBadgeClass(
                        r.appCategory
                      )}`}
                    >
                      {r.appName}
                    </span>
                    <span className="ml-1.5 text-[10px] text-slate-400">
                      {r.matchConfidence}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    {r.trafficProfile}
                  </td>
                  <td className="px-3 py-2 font-mono">{r.domain || '-'}</td>
                  <td className="px-3 py-2 font-mono">
                    {r.destIp || '-'}
                    {r.destPort ? `:${r.destPort}` : ''}
                  </td>
                  <td className="px-3 py-2">{r.protocol || '-'}</td>
                  <td className="px-3 py-2">
                    {formatBytes(r.totalBytes ?? (r.bytesUp ?? 0) + (r.bytesDown ?? 0))}
                  </td>
                  <td className="px-3 py-2">{r.location || r.cellId || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-2 text-slate-500">
            <span>Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1"
            >
              {[25, 50, 100].map((n) => (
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

      {/* Module 4: Telecom Anti-Forensics & Encrypted Traffic Fingerprinting */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Telecom Anti-Forensics & Encrypted Traffic Fingerprinting
            </h2>
            <p className="text-xs text-slate-500">
              IPv4 CIDR bitmask classification, encrypted call-vs-text metadata fingerprinting, and evasion detection.
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => setM4Tab('evasion')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                m4Tab === 'evasion'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              Anti-Forensics Alerts ({antiForensicAlerts.length})
            </button>
            <button
              type="button"
              onClick={() => setM4Tab('fingerprint')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                m4Tab === 'fingerprint'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Encrypted Traffic Fingerprinting
            </button>
          </div>
        </div>

        {m4Tab === 'evasion' ? (
          antiForensicAlerts.length === 0 ? (
            <div className="text-xs text-slate-500">
              No channel-switching, burner-phone, radio-silence, or IMEI-swap anti-forensic patterns detected.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {antiForensicAlerts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-semibold text-[10px]">
                      {a.technique}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        a.severity === 'high'
                          ? 'bg-rose-500/15 text-rose-500'
                          : 'bg-amber-500/15 text-amber-500'
                      }`}
                    >
                      {a.severity}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 dark:text-white">{a.title}</div>
                  <div className="text-slate-600 dark:text-slate-300">{a.summary}</div>
                  <div className="font-mono text-[10px] text-slate-500 space-y-0.5">
                    {a.evidence.map((ev, i) => (
                      <div key={i}>• {ev}</div>
                    ))}
                  </div>
                  {a.evidenceRefs.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {a.evidenceRefs.map((ref) => (
                        <span
                          key={ref}
                          className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-mono text-[10px] text-slate-600 dark:text-slate-300"
                        >
                          {ref}
                        </span>
                      ))}
                    </div>
                  )}
                  <div>
                    <Link
                      to={`/timeline?number=${encodeURIComponent(a.number)}`}
                      className="text-sky-600 dark:text-sky-400 font-semibold hover:underline"
                    >
                      Open Unified CDR+IPDR Timeline →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Start Time</th>
                  <th className="px-3 py-2">MSISDN</th>
                  <th className="px-3 py-2">App (Match)</th>
                  <th className="px-3 py-2">Traffic Behavior Profile</th>
                  <th className="px-3 py-2">Up/Down Ratio</th>
                  <th className="px-3 py-2">Throughput</th>
                  <th className="px-3 py-2">Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {fingerprinted
                  .filter(
                    (f) =>
                      f.appCategory === 'Messaging' ||
                      f.appCategory === 'VPN / Privacy' ||
                      f.appCategory === 'Social Media'
                  )
                  .map((f, idx) => (
                    <tr key={f.id ?? idx}>
                      <td className="px-3 py-2 whitespace-nowrap">{f.startTimeIso}</td>
                      <td className="px-3 py-2 font-mono">{f.msisdn}</td>
                      <td className="px-3 py-2">
                        {f.appName}{' '}
                        <span className="text-[10px] text-slate-400">({f.matchedBy})</span>
                      </td>
                      <td className="px-3 py-2 font-semibold text-sky-600 dark:text-sky-400">
                        {f.trafficProfile}
                      </td>
                      <td className="px-3 py-2 font-mono">{f.upDownRatio}</td>
                      <td className="px-3 py-2 font-mono">{f.kbps} kbps</td>
                      <td className="px-3 py-2">{formatBytes(f.totalBytes)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* App Signature Rules Modal */}
      {rulesModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setRulesModalOpen(false)}
        >
          <div
            className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 max-h-[88vh] overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  App Identification Signature Rules
                </h3>
                <p className="text-xs text-slate-500">
                  Changes immediately re-classify all IPDR sessions in your browser.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Defaults
                </button>
                <button
                  type="button"
                  onClick={() => setRulesModalOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Add / Edit Rule Form */}
            <form
              onSubmit={handleSaveRule}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3"
            >
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {editingRuleId ? 'Edit Signature Rule' : 'Add Custom Signature Rule'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="App Name (e.g., Snapchat)"
                  required
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <select
                  value={ruleCategory}
                  onChange={(e) => setRuleCategory(e.target.value as AppCategory)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                >
                  {APP_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={ruleDomains}
                  onChange={(e) => setRuleDomains(e.target.value)}
                  placeholder="Domains (comma-separated, e.g., snapchat.com, sc-cdn.net)"
                  className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={ruleIps}
                  onChange={(e) => setRuleIps(e.target.value)}
                  placeholder="IP Prefixes (e.g., 35.186., 149.154.)"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={rulePorts}
                  onChange={(e) => setRulePorts(e.target.value)}
                  placeholder="Ports (e.g., 5222, 1194)"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                {editingRuleId && (
                  <button
                    type="button"
                    onClick={resetRuleForm}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-medium hover:bg-sky-500 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {editingRuleId ? 'Update Rule' : 'Add Rule'}
                </button>
              </div>
            </form>

            {/* Rules List */}
            <div className="space-y-2">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {rule.appName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${categoryBadgeClass(
                          rule.category
                        )}`}
                      >
                        {rule.category}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      Domains: {rule.domains.join(', ') || '—'} · IPs:{' '}
                      {rule.ipPrefixes.join(', ') || '—'} · Ports: {rule.ports.join(', ') || '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startEditRule(rule)}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Edit
                    </button>
                    {!rule.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule.id)}
                        className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
