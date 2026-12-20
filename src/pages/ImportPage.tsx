import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Upload,
  FileSpreadsheet,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Save,
  Play,
  Database,
  Loader2,
  FileText,
  Bot,
} from 'lucide-react';
import { loadOllamaConfig, suggestColumnMappingWithAi } from '@/lib/ollamaClient';
import {
  CDR_FIELDS,
  IPDR_FIELDS,
  type CDRRecord,
  type ColumnMappingPreset,
  type IPDRRecord,
  type RecordType,
} from '@/types/records';
import {
  appendAuditLog,
  attachFileToCase,
  deleteFileFromCase,
  getCustomPresets,
  getSampleRecordsForCase,
  saveCustomPreset,
  saveRawEvidenceFile,
} from '@/db/database';
import { arrayBufferToBase64, sha256Hex } from '@/lib/forensicCrypto';
import { useAuth } from '@/context/AuthContext';
import {
  applyPresetToHeaders,
  BUILT_IN_PRESETS,
  detectFileTypeAndMapping,
} from '@/lib/columnPresets';
import { mapRawRowToCdr, mapRawRowToIpdr } from '@/lib/recordMapper';
import { useFileParser, type ParseResult } from '@/lib/useFileParser';
import { useCases } from '@/context/CaseContext';

interface QueuedFile {
  id: string;
  file: File;
  headers: string[];
  sampleRows: Record<string, unknown>[];
  totalRows: number;
  recordType: RecordType;
  confidence: 'high' | 'medium' | 'low';
  presetId: string;
  mapping: Record<string, string>;
  separateDateColumn?: string;
  separateTimeColumn?: string;
  status: 'ready' | 'importing' | 'done' | 'error';
  progress: number;
  result?: ParseResult;
  errorMessage?: string;
}

export function ImportPage() {
  const { activeCase, activeCaseId, refreshCases } = useCases();
  const { username } = useAuth();
  const { previewFile, parseAndStoreFile } = useFileParser();

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [selectedQueueId, setSelectedQueueId] = useState<string | null>(null);
  const [customPresets, setCustomPresets] = useState<ColumnMappingPreset[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Save preset UI state
  const [showPresetSave, setShowPresetSave] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');

  // AI column mapping state
  const [aiMappingBusy, setAiMappingBusy] = useState(false);
  const [aiMappingMsg, setAiMappingMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Active case preview records
  const [previewTab, setPreviewTab] = useState<'cdr' | 'ipdr'>('cdr');
  const [casePreview, setCasePreview] = useState<{ cdr: CDRRecord[]; ipdr: IPDRRecord[] }>({
    cdr: [],
    ipdr: [],
  });

  const loadPresetsAndSamples = useCallback(async () => {
    const presets = await getCustomPresets();
    setCustomPresets(presets);
    if (activeCaseId) {
      const samples = await getSampleRecordsForCase(activeCaseId, 50);
      setCasePreview(samples);
    }
  }, [activeCaseId]);

  useEffect(() => {
    loadPresetsAndSamples();
  }, [loadPresetsAndSamples]);

  const allPresets = useMemo(() => [...customPresets, ...BUILT_IN_PRESETS], [customPresets]);

  const enqueueFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setLoadingPreview(true);
      const presets = await getCustomPresets();
      setCustomPresets(presets);

      const newItems: QueuedFile[] = [];
      for (const file of files) {
        try {
          const preview = await previewFile(file);
          const detected = detectFileTypeAndMapping(preview.headers, presets);
          newItems.push({
            id: crypto.randomUUID(),
            file,
            headers: preview.headers,
            sampleRows: preview.sampleRows,
            totalRows: preview.totalRows,
            recordType: detected.recordType,
            confidence: detected.confidence,
            presetId: detected.matchedPresetId,
            mapping: detected.mapping,
            separateDateColumn: detected.separateDateColumn,
            separateTimeColumn: detected.separateTimeColumn,
            status: 'ready',
            progress: 0,
          });
        } catch (err) {
          newItems.push({
            id: crypto.randomUUID(),
            file,
            headers: [],
            sampleRows: [],
            totalRows: 0,
            recordType: 'cdr',
            confidence: 'low',
            presetId: 'standard-cdr',
            mapping: {},
            status: 'error',
            progress: 0,
            errorMessage: err instanceof Error ? err.message : 'Unable to read file',
          });
        }
      }

      setQueue((prev) => [...prev, ...newItems]);
      if (newItems[0]) {
        setSelectedQueueId(newItems[0].id);
      }
      setLoadingPreview(false);
    },
    [previewFile]
  );

  const handleLoadSample = async (samplePath: string, fileName: string) => {
    const response = await fetch(samplePath);
    const blob = await response.blob();
    const file = new File([blob], fileName, { type: 'text/csv' });
    await enqueueFiles([file]);
  };

  const selectedItem = queue.find((q) => q.id === selectedQueueId) ?? queue[0] ?? null;

  const updateSelectedItem = (updater: (item: QueuedFile) => QueuedFile) => {
    if (!selectedItem) return;
    setQueue((prev) => prev.map((q) => (q.id === selectedItem.id ? updater(q) : q)));
  };

  const handlePresetChange = (presetId: string) => {
    if (!selectedItem) return;
    if (presetId === 'auto') {
      const detected = detectFileTypeAndMapping(selectedItem.headers, customPresets);
      updateSelectedItem((item) => ({
        ...item,
        recordType: detected.recordType,
        presetId: detected.matchedPresetId,
        mapping: detected.mapping,
        separateDateColumn: detected.separateDateColumn,
        separateTimeColumn: detected.separateTimeColumn,
      }));
      return;
    }

    const preset = allPresets.find((p) => p.id === presetId);
    if (!preset) return;
    const applied = applyPresetToHeaders(preset, selectedItem.headers);
    updateSelectedItem((item) => ({
      ...item,
      recordType: preset.recordType,
      presetId: preset.id,
      mapping: applied.mapping,
      separateDateColumn: applied.separateDateColumn,
      separateTimeColumn: applied.separateTimeColumn,
    }));
  };

  const handleRecordTypeSwitch = (nextType: RecordType) => {
    if (!selectedItem || selectedItem.recordType === nextType) return;
    const defaultPreset = BUILT_IN_PRESETS.find(
      (p) => p.id === (nextType === 'cdr' ? 'standard-cdr' : 'standard-ipdr')
    )!;
    const applied = applyPresetToHeaders(defaultPreset, selectedItem.headers);
    updateSelectedItem((item) => ({
      ...item,
      recordType: nextType,
      presetId: defaultPreset.id,
      mapping: applied.mapping,
      separateDateColumn: applied.separateDateColumn,
      separateTimeColumn: applied.separateTimeColumn,
    }));
  };

  const handleSaveCustomPreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !newPresetName.trim()) return;
    const saved = await saveCustomPreset({
      name: newPresetName.trim(),
      recordType: selectedItem.recordType,
      mapping: selectedItem.mapping,
      separateDateColumn: selectedItem.separateDateColumn,
      separateTimeColumn: selectedItem.separateTimeColumn,
    });
    const presets = await getCustomPresets();
    setCustomPresets(presets);
    updateSelectedItem((item) => ({ ...item, presetId: saved.id }));
    setNewPresetName('');
    setShowPresetSave(false);
  };

  const normalizedPreviewRows = useMemo(() => {
    if (!selectedItem) return [];
    const config = {
      recordType: selectedItem.recordType,
      mapping: selectedItem.mapping,
      separateDateColumn: selectedItem.separateDateColumn,
      separateTimeColumn: selectedItem.separateTimeColumn,
    };
    return selectedItem.sampleRows.slice(0, 5).map((raw) => {
      if (selectedItem.recordType === 'cdr') {
        return mapRawRowToCdr(raw, config, 'preview', 'preview');
      }
      return mapRawRowToIpdr(raw, config, 'preview', 'preview');
    });
  }, [selectedItem]);

  const requiredFieldsMissing = useMemo(() => {
    if (!selectedItem) return [];
    const fields = selectedItem.recordType === 'cdr' ? CDR_FIELDS : IPDR_FIELDS;
    return fields
      .filter((f) => f.required)
      .filter((f) => {
        if (
          (f.key === 'timestamp' || f.key === 'startTime') &&
          selectedItem.separateDateColumn
        ) {
          return false;
        }
        return !selectedItem.mapping[f.key];
      })
      .map((f) => f.label);
  }, [selectedItem]);

  const handleImportFile = async (item: QueuedFile) => {
    if (!activeCaseId) return;
    const fileId = crypto.randomUUID();
    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'importing', progress: 0 } : q))
    );

    try {
      const startPerf = performance.now();
      const rawBuf = await item.file.arrayBuffer();
      const fileSha256 = await sha256Hex(rawBuf);
      const fileIndex = (activeCase?.files.length ?? 0) + 1;
      const fileTag = `${item.recordType.toUpperCase()}-F${String(fileIndex).padStart(2, '0')}`;

      if (rawBuf.byteLength <= 15 * 1024 * 1024) {
        await saveRawEvidenceFile({
          id: fileId,
          caseId: activeCaseId,
          fileName: item.file.name,
          mimeType: item.file.type || 'text/csv',
          size: item.file.size,
          sha256: fileSha256,
          base64Data: arrayBufferToBase64(rawBuf),
          importedAt: Date.now(),
        });
      }

      const result = await parseAndStoreFile(
        item.file,
        activeCaseId,
        fileId,
        {
          recordType: item.recordType,
          mapping: item.mapping,
          separateDateColumn: item.separateDateColumn,
          separateTimeColumn: item.separateTimeColumn,
        },
        (processed, total) => {
          const pct = total > 0 ? Math.round((processed / total) * 100) : 100;
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, progress: pct } : q))
          );
        },
        fileTag
      );
      const parseDurationMs = Math.max(1, Math.round(performance.now() - startPerf));

      await attachFileToCase(activeCaseId, {
        id: fileId,
        name: item.file.name,
        size: item.file.size,
        recordType: item.recordType,
        rowCount: result.importedRows,
        importedAt: Date.now(),
        presetUsed: item.presetId,
        sha256: fileSha256,
        skippedCount: result.skippedRows,
        parseDurationMs,
      });

      await appendAuditLog(
        activeCaseId,
        username,
        'FILE_IMPORTED',
        `Imported ${result.importedRows} ${item.recordType.toUpperCase()} rows from "${item.file.name}" (${result.skippedRows} skipped) in ${parseDurationMs}ms.`,
        fileSha256
      );

      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'done', progress: 100, result } : q
        )
      );
      setPreviewTab(item.recordType);
      await refreshCases();
      const samples = await getSampleRecordsForCase(activeCaseId, 50);
      setCasePreview(samples);
    } catch (err) {
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'error',
                errorMessage: err instanceof Error ? err.message : 'Import failed',
              }
            : q
        )
      );
    }
  };

  const handleRemoveCaseFile = async (fileId: string, recordType: RecordType) => {
    if (!activeCaseId) return;
    const removedMeta = activeCase?.files.find((f) => f.id === fileId);
    await deleteFileFromCase(activeCaseId, fileId, recordType);
    await appendAuditLog(
      activeCaseId,
      username,
      'FILE_REMOVED',
      `Removed ${recordType.toUpperCase()} file "${removedMeta?.name ?? fileId}" from case.`,
      removedMeta?.sha256
    );
    await refreshCases();
    const samples = await getSampleRecordsForCase(activeCaseId, 50);
    setCasePreview(samples);
  };

  const fieldsList = selectedItem?.recordType === 'ipdr' ? IPDR_FIELDS : CDR_FIELDS;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Universal CDR & IPDR Importer
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload CSV or Excel logs, map telco columns automatically, and store locally in IndexedDB.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleLoadSample('/samples/sample-cdr-data.csv', 'sample-cdr-data.csv')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            + Basic Sample CDR
          </button>
          <button
            type="button"
            onClick={() =>
              handleLoadSample('/samples/enhanced-sample-cdr-data.csv', 'enhanced-sample-cdr-data.csv')
            }
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            + Enhanced Sample CDR
          </button>
          <button
            type="button"
            onClick={() => handleLoadSample('/samples/sample-ipdr-data.csv', 'sample-ipdr-data.csv')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
          >
            + Sample IPDR
          </button>
        </div>
      </div>

      {/* Dropzone */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          enqueueFiles(Array.from(e.dataTransfer.files));
        }}
        className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition cursor-pointer ${
          isDragging
            ? 'border-sky-500 bg-sky-500/10'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500/60'
        }`}
      >
        <input
          type="file"
          multiple
          accept=".csv,.tsv,.xlsx,.xls"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) enqueueFiles(Array.from(e.target.files));
            e.target.value = '';
          }}
        />
        <div className="h-12 w-12 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center mb-3">
          {loadingPreview ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            <Upload className="h-6 w-6" />
          )}
        </div>
        <div className="text-sm font-semibold text-slate-900 dark:text-white">
          Drop CDR or IPDR files here, or click to browse
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Supports CSV, TSV, XLSX, XLS · Multi-file queue · Jazz, Zong, Telenor, Ufone & custom formats
        </div>
      </label>

      {/* Mapping Wizard for Queued Files */}
      {queue.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Queue List */}
          <div className="lg:col-span-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Upload Queue ({queue.length})
            </div>
            {queue.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelectedQueueId(item.id)}
                className={`rounded-xl border p-3.5 cursor-pointer transition ${
                  selectedItem?.id === item.id
                    ? 'border-sky-500 bg-sky-500/5 dark:bg-sky-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileSpreadsheet className="h-4 w-4 text-sky-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate text-slate-900 dark:text-white">
                        {item.file.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {item.totalRows.toLocaleString()} rows · {(item.file.size / 1024).toFixed(1)} KB
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        item.recordType === 'ipdr'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                      }`}
                    >
                      {item.recordType}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setQueue((prev) => prev.filter((q) => q.id !== item.id));
                      }}
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {item.status === 'importing' && (
                  <div className="mt-2.5">
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-sky-500 transition-all"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">Importing... {item.progress}%</div>
                  </div>
                )}

                {item.status === 'done' && item.result && (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Imported {item.result.importedRows.toLocaleString()} rows
                    {item.result.skippedRows > 0 && ` (${item.result.skippedRows} skipped)`}
                  </div>
                )}

                {item.status === 'error' && (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-rose-500">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {item.errorMessage}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Right Mapping Configuration & Live Preview */}
          {selectedItem && (
            <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Column Mapping Wizard
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-500/15 text-sky-600 dark:text-sky-400">
                      <Sparkles className="h-3 w-3" />
                      Auto-detected: {selectedItem.recordType.toUpperCase()} ({selectedItem.confidence})
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    File: {selectedItem.file.name} ({selectedItem.headers.length} columns)
                  </p>
                </div>

                {/* Record Type Switch */}
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => handleRecordTypeSwitch('cdr')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                        selectedItem.recordType === 'cdr'
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      CDR
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRecordTypeSwitch('ipdr')}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                        selectedItem.recordType === 'ipdr'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      IPDR
                    </button>
                  </div>
                </div>
              </div>

              {/* Preset Bar */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Mapping Preset
                  </label>
                  <select
                    value={selectedItem.presetId}
                    onChange={(e) => handlePresetChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-medium"
                  >
                    <option value="auto">Auto-Detect Best Match</option>
                    {allPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.recordType.toUpperCase()}
                        {p.isBuiltIn ? '' : ' · Custom'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pt-4 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={aiMappingBusy}
                    onClick={async () => {
                      if (!selectedItem) return;
                      setAiMappingBusy(true);
                      setAiMappingMsg(null);
                      try {
                        const cfg = loadOllamaConfig();
                        const res = await suggestColumnMappingWithAi(
                          cfg,
                          selectedItem.recordType,
                          selectedItem.headers,
                          selectedItem.sampleRows.slice(0, 3)
                        );
                        const count = Object.keys(res.mapping).length;
                        if (count === 0) {
                          setAiMappingMsg({
                            ok: false,
                            text: 'AI did not match any columns confidently. Check headers or record type.',
                          });
                        } else {
                          updateSelectedItem((item) => ({
                            ...item,
                            mapping: { ...item.mapping, ...res.mapping },
                          }));
                          setAiMappingMsg({
                            ok: true,
                            text: `AI mapped ${count} field(s)${res.notes ? `: ${res.notes}` : '.'}`,
                          });
                        }
                      } catch (err) {
                        setAiMappingMsg({
                          ok: false,
                          text:
                            err instanceof Error
                              ? err.message
                              : 'Could not reach local Ollama. Configure in Settings.',
                        });
                      } finally {
                        setAiMappingBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-xs font-medium hover:bg-sky-500/20 disabled:opacity-50 cursor-pointer"
                  >
                    {aiMappingBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Bot className="h-3.5 w-3.5" />
                    )}
                    AI Suggest Mapping
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowPresetSave((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Custom Preset
                  </button>
                </div>
              </div>

              {aiMappingMsg && (
                <div
                  className={`rounded-xl px-3 py-2 text-xs border ${
                    aiMappingMsg.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {aiMappingMsg.text}
                </div>
              )}

              {showPresetSave && (
                <form
                  onSubmit={handleSaveCustomPreset}
                  className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3"
                >
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    placeholder="Preset name (e.g., Custom Jazz Format)"
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                    required
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-medium hover:bg-sky-500 cursor-pointer"
                  >
                    Save
                  </button>
                </form>
              )}

              {/* Split Date + Time optional override */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Separate Date Column (optional, if split)
                  </label>
                  <select
                    value={selectedItem.separateDateColumn ?? ''}
                    onChange={(e) =>
                      updateSelectedItem((item) => ({
                        ...item,
                        separateDateColumn: e.target.value || undefined,
                      }))
                    }
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Use combined timestamp --</option>
                    {selectedItem.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Separate Time Column (optional, if split)
                  </label>
                  <select
                    value={selectedItem.separateTimeColumn ?? ''}
                    onChange={(e) =>
                      updateSelectedItem((item) => ({
                        ...item,
                        separateTimeColumn: e.target.value || undefined,
                      }))
                    }
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- None --</option>
                    {selectedItem.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Field Mapping Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-h-64 overflow-y-auto pr-1">
                {fieldsList.map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {field.label}
                      {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                    </label>
                    <select
                      value={selectedItem.mapping[field.key] ?? ''}
                      onChange={(e) => {
                        const col = e.target.value;
                        updateSelectedItem((item) => ({
                          ...item,
                          mapping: {
                            ...item.mapping,
                            [field.key]: col,
                          },
                        }));
                      }}
                      className={`w-full rounded-lg border px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 ${
                        field.required && !selectedItem.mapping[field.key]
                          ? 'border-rose-400 dark:border-rose-600'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <option value="">-- Not mapped --</option>
                      {selectedItem.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Normalized Preview */}
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Normalized Live Preview (first 5 rows)
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                      {selectedItem.recordType === 'cdr' ? (
                        <tr>
                          <th className="px-3 py-2">Caller</th>
                          <th className="px-3 py-2">Callee</th>
                          <th className="px-3 py-2">Timestamp</th>
                          <th className="px-3 py-2">Dur (s)</th>
                          <th className="px-3 py-2">Type / Dir</th>
                          <th className="px-3 py-2">Location</th>
                        </tr>
                      ) : (
                        <tr>
                          <th className="px-3 py-2">MSISDN</th>
                          <th className="px-3 py-2">Start Time</th>
                          <th className="px-3 py-2">Dest IP:Port</th>
                          <th className="px-3 py-2">Domain</th>
                          <th className="px-3 py-2">Bytes</th>
                          <th className="px-3 py-2">Location</th>
                        </tr>
                      )}
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {normalizedPreviewRows.map((row, idx) => {
                        if (!row) {
                          return (
                            <tr key={idx} className="text-rose-500 bg-rose-500/5">
                              <td colSpan={6} className="px-3 py-2">
                                Row {idx + 1}: Missing required fields or invalid timestamp
                              </td>
                            </tr>
                          );
                        }
                        if (selectedItem.recordType === 'cdr') {
                          const r = row as CDRRecord;
                          return (
                            <tr key={idx}>
                              <td className="px-3 py-2 font-mono">{r.caller}</td>
                              <td className="px-3 py-2 font-mono">{r.callee}</td>
                              <td className="px-3 py-2">{r.timestampIso}</td>
                              <td className="px-3 py-2">{r.duration}s</td>
                              <td className="px-3 py-2 capitalize">
                                {r.type} · {r.direction}
                              </td>
                              <td className="px-3 py-2">{r.location || r.cellId || '-'}</td>
                            </tr>
                          );
                        }
                        const ip = row as IPDRRecord;
                        return (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-mono">{ip.msisdn}</td>
                            <td className="px-3 py-2">{ip.startTimeIso}</td>
                            <td className="px-3 py-2 font-mono">
                              {ip.destIp ?? '-'}
                              {ip.destPort ? `:${ip.destPort}` : ''}
                            </td>
                            <td className="px-3 py-2">{ip.domain || '-'}</td>
                            <td className="px-3 py-2">
                              {ip.totalBytes ? `${(ip.totalBytes / 1024).toFixed(1)} KB` : '-'}
                            </td>
                            <td className="px-3 py-2">{ip.location || '-'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                {requiredFieldsMissing.length > 0 ? (
                  <div className="text-xs text-rose-500 flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4" />
                    Missing required mapping: {requiredFieldsMissing.join(', ')}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Target Case: <strong>{activeCase?.name}</strong>
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    requiredFieldsMissing.length > 0 ||
                    selectedItem.status === 'importing' ||
                    selectedItem.status === 'done'
                  }
                  onClick={() => handleImportFile(selectedItem)}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium px-4 py-2 transition cursor-pointer"
                >
                  {selectedItem.status === 'importing' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  {selectedItem.status === 'done'
                    ? 'Imported'
                    : `Import ${selectedItem.totalRows.toLocaleString()} Rows`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Case Imported Files & Data Preview */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-sky-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Active Case Data: {activeCase?.name}
            </h2>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setPreviewTab('cdr')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                previewTab === 'cdr' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              CDR Records ({activeCase?.cdrCount.toLocaleString() ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('ipdr')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                previewTab === 'ipdr'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              IPDR Records ({activeCase?.ipdrCount.toLocaleString() ?? 0})
            </button>
          </div>
        </div>

        {/* Imported File Pills */}
        {activeCase && activeCase.files.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {activeCase.files.map((f) => (
              <div
                key={f.id}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
              >
                <FileText className="h-3.5 w-3.5 text-sky-500" />
                <span className="font-medium">{f.name}</span>
                <span className="text-slate-400">
                  ({f.rowCount.toLocaleString()} {f.recordType.toUpperCase()})
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveCaseFile(f.id, f.recordType)}
                  className="text-slate-400 hover:text-rose-500 ml-1 cursor-pointer"
                  title="Remove file from case"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            No files imported into this case yet. Drop a file or click one of the sample buttons above.
          </div>
        )}

        {/* Quick Table Preview */}
        {previewTab === 'cdr' && casePreview.cdr.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-96">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">Caller</th>
                  <th className="px-3 py-2">Callee</th>
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Duration</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Direction</th>
                  <th className="px-3 py-2">IMEI</th>
                  <th className="px-3 py-2">Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {casePreview.cdr.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono">{r.caller}</td>
                    <td className="px-3 py-2 font-mono">{r.callee}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.timestampIso}</td>
                    <td className="px-3 py-2">{r.duration}s</td>
                    <td className="px-3 py-2 capitalize">{r.type}</td>
                    <td className="px-3 py-2 capitalize">{r.direction}</td>
                    <td className="px-3 py-2 font-mono">{r.imei || '-'}</td>
                    <td className="px-3 py-2">{r.location || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {previewTab === 'ipdr' && casePreview.ipdr.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-96">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">MSISDN</th>
                  <th className="px-3 py-2">Start Time</th>
                  <th className="px-3 py-2">Source IP</th>
                  <th className="px-3 py-2">Dest IP:Port</th>
                  <th className="px-3 py-2">Protocol</th>
                  <th className="px-3 py-2">Domain</th>
                  <th className="px-3 py-2">Total Volume</th>
                  <th className="px-3 py-2">Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {casePreview.ipdr.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-mono">{r.msisdn}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.startTimeIso}</td>
                    <td className="px-3 py-2 font-mono">{r.sourceIp || '-'}</td>
                    <td className="px-3 py-2 font-mono">
                      {r.destIp || '-'}
                      {r.destPort ? `:${r.destPort}` : ''}
                    </td>
                    <td className="px-3 py-2">{r.protocol || '-'}</td>
                    <td className="px-3 py-2">{r.domain || '-'}</td>
                    <td className="px-3 py-2">
                      {r.totalBytes ? `${(r.totalBytes / 1024).toFixed(1)} KB` : '-'}
                    </td>
                    <td className="px-3 py-2">{r.location || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
