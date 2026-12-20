import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FolderKanban,
  Plus,
  Trash2,
  Edit3,
  Check,
  Upload,
  FileSpreadsheet,
} from 'lucide-react';
import { useCases } from '@/context/CaseContext';

export function CasesPage() {
  const { cases, activeCaseId, createNewCase, selectCase, renameCase, removeCase } = useCases();
  const navigate = useNavigate();

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await createNewCase(newName.trim(), newDesc.trim() || undefined);
    setNewName('');
    setNewDesc('');
  };

  const handleSaveRename = async (caseId: string) => {
    if (!editName.trim()) return;
    await renameCase(caseId, editName.trim());
    setEditingId(null);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Investigation Cases
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Organize CDR and IPDR files into isolated cases stored locally in IndexedDB.
        </p>
      </div>

      {/* Create Case Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-4">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
            Case Name
          </label>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g., Case #2026-041 Lahore"
            required
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <div className="md:col-span-6">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
            Description (optional)
          </label>
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Brief note about target numbers or scope"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium px-4 py-2 transition cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Create
          </button>
        </div>
      </form>

      {/* Case Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cases.map((c) => {
          const isActive = c.id === activeCaseId;
          const isEditing = editingId === c.id;

          return (
            <div
              key={c.id}
              className={`rounded-2xl border p-5 transition bg-white dark:bg-slate-900 ${
                isActive
                  ? 'border-sky-500 ring-1 ring-sky-500/30'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="h-9 w-9 rounded-lg bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                    <FolderKanban className="h-5 w-5" />
                  </div>
                  {isEditing ? (
                    <div className="flex items-center gap-1.5 flex-1">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="flex-1 rounded-md border border-sky-500 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-sm"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveRename(c.id)}
                        className="p-1.5 rounded-md bg-sky-600 text-white cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <div className="text-base font-bold truncate text-slate-900 dark:text-white">
                        {c.name}
                      </div>
                      {c.description && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {c.description}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {isActive && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-600 dark:text-sky-400 shrink-0">
                    Active
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 mb-4 text-center">
                <div>
                  <div className="text-sm font-bold text-sky-600 dark:text-sky-400">
                    {c.cdrCount.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-500">CDR Rows</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                    {c.ipdrCount.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-slate-500">IPDR Rows</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-700 dark:text-slate-300 flex items-center justify-center gap-1">
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {c.files.length}
                  </div>
                  <div className="text-[11px] text-slate-500">Files</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">
                  Updated {new Date(c.updatedAt).toLocaleDateString()}
                </span>

                <div className="flex items-center gap-2">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => selectCase(c.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Set Active
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      selectCase(c.id);
                      navigate('/import');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600/15 text-sky-600 dark:text-sky-400 font-medium hover:bg-sky-600/25 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(c.id);
                      setEditName(c.name);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    title="Rename case"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  {cases.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Delete case "${c.name}" and all its records?`)) {
                          removeCase(c.id);
                        }
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                      title="Delete case"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
