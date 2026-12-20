import { Link } from 'react-router-dom';
import { Construction, Upload, ArrowRight } from 'lucide-react';
import { useCases } from '@/context/CaseContext';

interface PlaceholderPageProps {
  title: string;
  phase: 'Phase 2' | 'Phase 3' | 'Phase 4';
  description: string;
  highlights: string[];
}

export function PlaceholderPage({ title, phase, description, highlights }: PlaceholderPageProps) {
  const { activeCase } = useCases();

  return (
    <div className="max-w-3xl mx-auto py-8">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 mb-4">
          <Construction className="h-3.5 w-3.5" />
          Scheduled for {phase}
        </div>

        <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">{title}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">{description}</p>

        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-5 mb-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
            Planned Capabilities
          </h2>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {highlights.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-sky-500 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Active Case: <strong className="text-slate-800 dark:text-slate-200">{activeCase?.name ?? 'None'}</strong>{' '}
            ({activeCase?.cdrCount.toLocaleString() ?? 0} CDR · {activeCase?.ipdrCount.toLocaleString() ?? 0} IPDR)
          </div>

          <Link
            to="/import"
            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium px-4 py-2 transition"
          >
            <Upload className="h-4 w-4" />
            Go to Import Data
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
