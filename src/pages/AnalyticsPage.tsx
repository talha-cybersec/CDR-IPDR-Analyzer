import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  Legend,
} from 'recharts';
import { Loader2, ExternalLink } from 'lucide-react';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import {
  computeDailyActivity,
  computeEntityStats,
  computeHourlyActivity,
  computeOverviewStats,
  computePairStats,
  computeProviderStats,
  formatDuration,
} from '@/lib/cdrAnalytics';
import { EmptyCdrState } from '@/components/common/EmptyCdrState';
import { useTheme } from '@/context/ThemeContext';

const PIE_COLORS = ['#0ea5e9', '#10b981', '#f43f5e', '#f59e0b'];

export function AnalyticsPage() {
  const { records, loading } = useCaseCdrData();
  const { theme } = useTheme();

  const stats = useMemo(() => computeOverviewStats(records), [records]);
  const hourly = useMemo(() => computeHourlyActivity(records), [records]);
  const daily = useMemo(() => computeDailyActivity(records), [records]);
  const providers = useMemo(() => computeProviderStats(records), [records]);
  const entities = useMemo(() => computeEntityStats(records), [records]);
  const pairs = useMemo(() => computePairStats(records), [records]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Computing analytics...
      </div>
    );
  }

  if (records.length === 0) {
    return <EmptyCdrState title="No CDR Data for Analytics" />;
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

  const typeDistribution = [
    { name: 'Incoming Calls', value: stats.incomingCalls },
    { name: 'Outgoing Calls', value: stats.outgoingCalls },
    { name: 'Missed Calls', value: stats.missedCalls },
    { name: 'SMS Messages', value: stats.totalSms },
  ].filter((d) => d.value > 0);

  const top10Entities = entities.slice(0, 10);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          CDR Analytics & Trends
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Temporal activity patterns, operator breakdown, and top communicating entities.
        </p>
      </div>

      {/* Row 1: Type Breakdown + Hourly Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Call vs SMS & Direction Ratio
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={typeDistribution}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={90}
                  paddingAngle={3}
                >
                  {typeDistribution.map((_, index) => (
                    <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            24-Hour Activity Pattern
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hourly}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="hour" tick={axisTick} />
                <YAxis tick={axisTick} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="calls" name="Voice Calls" stackId="a" fill="#0ea5e9" radius={[0, 0, 0, 0]} />
                <Bar dataKey="sms" name="SMS" stackId="a" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Daily Timeline + Providers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Daily Communication Timeline
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={daily}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="date" tick={axisTick} />
                <YAxis tick={axisTick} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area
                  type="monotone"
                  dataKey="calls"
                  name="Calls"
                  stroke="#0ea5e9"
                  fill="#0ea5e9"
                  fillOpacity={0.2}
                />
                <Area
                  type="monotone"
                  dataKey="sms"
                  name="SMS"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Service Provider Breakdown
          </h2>
          {providers.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No service provider data available in this dataset.
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={providers} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis type="number" tick={axisTick} allowDecimals={false} />
                  <YAxis type="category" dataKey="provider" tick={axisTick} width={90} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" name="Records" fill="#6366f1" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Top 10 Active Entities Chart + Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Top 10 Most Active Entities
          </h2>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={top10Entities} layout="vertical" margin={{ left: 25 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis type="number" tick={axisTick} allowDecimals={false} />
                <YAxis type="category" dataKey="number" tick={axisTick} width={115} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="calls" name="Calls" stackId="a" fill="#0ea5e9" />
                <Bar dataKey="sms" name="SMS" stackId="a" fill="#10b981" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            Top 10 Most Active Pairs
          </h2>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Party A ↔ Party B</th>
                  <th className="px-3 py-2">Total</th>
                  <th className="px-3 py-2">Calls / SMS</th>
                  <th className="px-3 py-2">Duration</th>
                  <th className="px-3 py-2">Strength</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {pairs.slice(0, 10).map((p) => (
                  <tr key={`${p.source}-${p.target}`}>
                    <td className="px-3 py-2 font-mono">
                      <Link
                        to={`/trace?number=${encodeURIComponent(p.source)}`}
                        className="hover:text-sky-500 inline-flex items-center gap-1"
                      >
                        {p.source}
                      </Link>
                      <span className="text-slate-400 mx-1">↔</span>
                      <Link
                        to={`/trace?number=${encodeURIComponent(p.target)}`}
                        className="hover:text-sky-500"
                      >
                        {p.target}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-bold">{p.totalInteractions}</td>
                    <td className="px-3 py-2">
                      {p.calls} / {p.sms}
                    </td>
                    <td className="px-3 py-2">{formatDuration(p.totalDurationSec)}</td>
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
          <div className="mt-3 text-right">
            <Link
              to="/trace"
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              Open Number Trace <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
