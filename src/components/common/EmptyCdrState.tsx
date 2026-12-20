import { Link } from 'react-router-dom';
import { Database, Upload } from 'lucide-react';

export function EmptyCdrState({ title = 'No CDR Data in Active Case' }: { title?: string }) {
  return (
    <div className="max-w-xl mx-auto my-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center shadow-sm">
      <div className="mx-auto h-12 w-12 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center mb-4">
        <Database className="h-6 w-6" />
      </div>
      <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">{title}</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
        Import a CDR CSV or Excel file (or load one of the built-in samples) to populate this view.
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
