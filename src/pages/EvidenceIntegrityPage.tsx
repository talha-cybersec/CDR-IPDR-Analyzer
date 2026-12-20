import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  RefreshCw,
  Clock,
  Trash2,
  Lock,
  Unlock,
  Download,
  Upload,
  Loader2,
  FlaskConical,
  FileText,
  KeyRound,
} from 'lucide-react';
import type {
  AuditLogEntry,
  CaseRecord,
  CDRRecord,
  IPDRRecord,
  RawEvidenceFile,
} from '@/types/records';
import {
  appendAuditLog,
  applyClockSkewToIpdr,
  getAuditLogsForCase,
  getRawEvidenceFilesForCase,
  importDecryptedVaultCase,
  removeDuplicateRecordsForCase,
  verifyAuditChain,
} from '@/db/database';
import { useCases } from '@/context/CaseContext';
import { useAuth } from '@/context/AuthContext';
import { useCaseCdrData } from '@/lib/useCaseCdrData';
import { useCaseIpdrData } from '@/lib/useCaseIpdrData';
import { analyzeCaseIntegrity } from '@/lib/forensicIntegrity';
import {
  base64ToUint8Array,
  decryptVaultPackage,
  encryptVaultPackage,
  signAuditCheckpoint,
  verifyAuditCheckpointSignature,
} from '@/lib/forensicCrypto';
import { exportCaseToUcoJsonLd, type UcoValidationResult } from '@/lib/dfirInteroperability';

interface VaultPayload {
  caseRecord: CaseRecord;
  cdrRecords: CDRRecord[];
  ipdrRecords: IPDRRecord[];
  auditLogs: AuditLogEntry[];
  rawFiles?: RawEvidenceFile[];
}

interface SignedAuditCheckpoint {
  version: number;
  payload: {
    caseId: string;
    caseName: string;
    exportedAt: number;
    exportedBy: string;
    entryCount: number;
    headHash: string;
  };
  signatureHmacSha256: string;
}

export function EvidenceIntegrityPage() {
  const { activeCase, activeCaseId, refreshCases, selectCase } = useCases();
  const { username } = useAuth();
  const { records: cdrRecords, loading: loadingCdr, refresh: refreshCdr } = useCaseCdrData();
  const { records: ipdrRecords, loading: loadingIpdr, refresh: refreshIpdr } = useCaseIpdrData();

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [rawFiles, setRawFiles] = useState<RawEvidenceFile[]>([]);
  const [chainResult, setChainResult] = useState<{
    valid: boolean;
    totalEntries: number;
    brokenAtIndex?: number;
    latestHash: string;
  } | null>(null);
  const [tamperSimActive, setTamperSimActive] = useState(false);

  const [copiedHashId, setCopiedHashId] = useState<string | null>(null);
  const [skewOffsetSec, setSkewOffsetSec] = useState<number>(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ucoValidation, setUcoValidation] = useState<UcoValidationResult | null>(null);

  // External Signed Audit Checkpoint state
  const [checkpointSecret, setCheckpointSecret] = useState('');
  const [checkpointVerifySecret, setCheckpointVerifySecret] = useState('');
  const [checkpointFile, setCheckpointFile] = useState<File | null>(null);
  const [checkpointVerifyResult, setCheckpointVerifyResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Vault Export / Import state
  const [exportPassword, setExportPassword] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [vaultFile, setVaultFile] = useState<File | null>(null);

  const loadAuditAndVerify = useCallback(async () => {
    if (!activeCaseId) return;
    const [logs, storedRaw] = await Promise.all([
      getAuditLogsForCase(activeCaseId),
      getRawEvidenceFilesForCase(activeCaseId),
    ]);
    setAuditLogs(logs);
    setRawFiles(storedRaw);
    const verified = await verifyAuditChain(logs);
    setChainResult(verified);
    setTamperSimActive(false);
  }, [activeCaseId]);

  useEffect(() => {
    loadAuditAndVerify();
  }, [loadAuditAndVerify, activeCase?.updatedAt]);

  const integrity = useMemo(
    () => analyzeCaseIntegrity(cdrRecords, ipdrRecords),
    [cdrRecords, ipdrRecords]
  );

  useEffect(() => {
    setSkewOffsetSec(integrity.clockSkew.estimatedOffsetSeconds);
  }, [integrity.clockSkew.estimatedOffsetSeconds]);

  const handleCopyHash = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedHashId(id);
    setTimeout(() => setCopiedHashId(null), 1500);
  };

  const handleSimulateTamper = async () => {
    if (auditLogs.length === 0) return;
    if (tamperSimActive) {
      await loadAuditAndVerify();
      return;
    }
    // Create an in-memory tampered copy of entry #0 without touching IndexedDB
    const tampered = auditLogs.map((l, idx) =>
      idx === 0 ? { ...l, details: `${l.details} [ALTERED]` } : l
    );
    const verified = await verifyAuditChain(tampered);
    setChainResult(verified);
    setTamperSimActive(true);
  };

  const handleDeduplicate = async () => {
    if (!activeCaseId) return;
    setBusyAction('dedup');
    setStatusMsg(null);
    try {
      const res = await removeDuplicateRecordsForCase(activeCaseId, username);
      await Promise.all([refreshCases(), refreshCdr(), refreshIpdr(), loadAuditAndVerify()]);
      setStatusMsg({
        ok: true,
        text: `Cleaned ${res.removedCdr} duplicate CDR and ${res.removedIpdr} duplicate IPDR rows.`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Deduplication failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyClockSkew = async (overrideSec?: number) => {
    const offsetToApply = overrideSec !== undefined ? overrideSec : skewOffsetSec;
    if (!activeCaseId) return;
    if (overrideSec === undefined && !offsetToApply) return;
    setBusyAction('skew');
    setStatusMsg(null);
    try {
      const count = await applyClockSkewToIpdr(activeCaseId, offsetToApply, username);
      await Promise.all([refreshCases(), refreshIpdr(), loadAuditAndVerify()]);
      setStatusMsg({
        ok: true,
        text:
          offsetToApply === 0
            ? `Restored ${count} IPDR session timestamps to original imported values (non-destructive rollback).`
            : `Shifted ${count} IPDR session timestamps from original values by ${
                offsetToApply > 0 ? '+' : ''
              }${offsetToApply}s and logged to custody chain.`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Clock-skew adjustment failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadRawFile = (fileId: string) => {
    const found = rawFiles.find((r) => r.id === fileId);
    if (!found) return;
    const bytes = base64ToUint8Array(found.base64Data);
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: found.mimeType || 'application/octet-stream',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = found.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase || !activeCaseId || !chainResult) return;
    setBusyAction('checkpoint-export');
    try {
      const payload = {
        caseId: activeCaseId,
        caseName: activeCase.name,
        exportedAt: Date.now(),
        exportedBy: username,
        entryCount: auditLogs.length,
        headHash: chainResult.latestHash,
      };
      const signatureHmacSha256 = await signAuditCheckpoint(payload, checkpointSecret);
      const checkpoint: SignedAuditCheckpoint = {
        version: 1,
        payload,
        signatureHmacSha256,
      };
      const blob = new Blob([JSON.stringify(checkpoint, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug =
        activeCase.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'case';
      a.download = `${slug}-audit.checkpoint.json`;
      a.click();
      URL.revokeObjectURL(url);
      setCheckpointVerifyResult({
        ok: true,
        text: `Exported HMAC-SHA256 signed checkpoint at entry #${payload.entryCount} (Head ${payload.headHash.slice(0, 12)}...). Store offline outside browser storage.`,
      });
    } catch (err) {
      setCheckpointVerifyResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to sign audit checkpoint.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkpointFile) return;
    setBusyAction('checkpoint-verify');
    try {
      const text = await checkpointFile.text();
      const parsed = JSON.parse(text) as SignedAuditCheckpoint;
      if (!parsed.payload || !parsed.signatureHmacSha256) {
        throw new Error('Invalid checkpoint file structure.');
      }
      const sigValid = await verifyAuditCheckpointSignature(
        parsed.payload,
        parsed.signatureHmacSha256,
        checkpointVerifySecret
      );
      if (!sigValid) {
        setCheckpointVerifyResult({
          ok: false,
          text: 'INVALID HMAC SIGNATURE: Wrong verification secret or checkpoint file was forged/modified.',
        });
        return;
      }

      if (!chainResult?.valid) {
        setCheckpointVerifyResult({
          ok: false,
          text: 'LOCAL CHAIN BROKEN: Signature is authentic, but the local IndexedDB audit chain failed integrity verification.',
        });
        return;
      }

      if (auditLogs.length < parsed.payload.entryCount) {
        setCheckpointVerifyResult({
          ok: false,
          text: `ROLLBACK / TRUNCATION DETECTED: Checkpoint recorded ${parsed.payload.entryCount} custody entries, but database only holds ${auditLogs.length}.`,
        });
        return;
      }

      const targetEntry =
        parsed.payload.entryCount === 0
          ? 'GENESIS'
          : auditLogs[parsed.payload.entryCount - 1]?.entryHash;

      if (targetEntry !== parsed.payload.headHash) {
        setCheckpointVerifyResult({
          ok: false,
          text: `HISTORY REWRITE DETECTED: Entry #${parsed.payload.entryCount} hash (${String(targetEntry).slice(
            0,
            12
          )}...) does not match signed checkpoint (${parsed.payload.headHash.slice(0, 12)}...).`,
        });
        return;
      }

      if (auditLogs.length === parsed.payload.entryCount) {
        setCheckpointVerifyResult({
          ok: true,
          text: `CHECKPOINT VERIFIED (Exact Head Match): Signature valid and all ${auditLogs.length} entries match signed head ${parsed.payload.headHash.slice(
            0,
            12
          )}...`,
        });
      } else {
        setCheckpointVerifyResult({
          ok: true,
          text: `CHECKPOINT VERIFIED (Ancestor Match): Signed entry #${parsed.payload.entryCount} (${parsed.payload.headHash.slice(
            0,
            12
          )}...) is intact, plus ${auditLogs.length - parsed.payload.entryCount} newer valid entries appended.`,
        });
      }
    } catch (err) {
      setCheckpointVerifyResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Checkpoint verification failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase || !activeCaseId) return;
    setBusyAction('export');
    setStatusMsg(null);
    try {
      const currentRawFiles = await getRawEvidenceFilesForCase(activeCaseId);
      const payload: VaultPayload = {
        caseRecord: activeCase,
        cdrRecords,
        ipdrRecords,
        auditLogs,
        rawFiles: currentRawFiles,
      };
      const encryptedJson = await encryptVaultPackage(payload, exportPassword);
      const blob = new Blob([encryptedJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug =
        activeCase.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'case';
      a.download = `${slug}.cdrcase`;
      a.click();
      URL.revokeObjectURL(url);

      await appendAuditLog(
        activeCaseId,
        username,
        'VAULT_EXPORTED',
        `Exported AES-256-GCM encrypted vault (${cdrRecords.length} CDR, ${ipdrRecords.length} IPDR, ${currentRawFiles.length} original files, ${auditLogs.length} custody logs).`
      );
      await loadAuditAndVerify();
      setExportPassword('');
      setStatusMsg({
        ok: true,
        text: `Exported encrypted vault "${slug}.cdrcase" with ${currentRawFiles.length} original source file(s) and full audit chain.`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Vault export failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultFile) return;
    setBusyAction('import');
    setStatusMsg(null);
    try {
      const rawText = await vaultFile.text();
      const { payload, payloadSha256 } = await decryptVaultPackage<VaultPayload>(
        rawText,
        importPassword
      );
      const created = await importDecryptedVaultCase(payload, username);
      await refreshCases();
      selectCase(created.id);
      setVaultFile(null);
      setImportPassword('');
      setStatusMsg({
        ok: true,
        text: `Vault decrypted, audit chain verified & restored (${payload.auditLogs.length} prior entries, ${
          payload.rawFiles?.length ?? 0
        } original files, SHA-256 ${payloadSha256.slice(0, 12)}...). Loaded "${created.name}".`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Vault decryption failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (loadingCdr || loadingIpdr) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <Loader2 className="h-6 w-6 animate-spin mr-2" />
        Verifying case evidence & custody chain...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Evidence Integrity, Chain-of-Custody & Vault
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Module 1 · SHA-256 file hashing, tamper-evident hash-chained audit logs, clock-skew alignment, and AES-256-GCM encrypted case vault.
          </p>
        </div>

        <button
          type="button"
          disabled={!activeCase}
          onClick={async () => {
            if (!activeCase || !activeCaseId) return;
            const validation = exportCaseToUcoJsonLd(
              activeCase,
              cdrRecords,
              ipdrRecords,
              auditLogs
            );
            setUcoValidation(validation);
            await appendAuditLog(
              activeCaseId,
              username,
              'REPORT_EXPORTED',
              `Exported validated CASE/UCO JSON-LD bundle (${validation.exportedCdrCount} CDR, ${validation.exportedIpdrCount} IPDR, ${validation.totalObjects} objects, schemaValid=${validation.valid}).`
            );
            await loadAuditAndVerify();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-2 transition cursor-pointer"
        >
          <Download className="h-4 w-4" />
          Export CASE / UCO JSON-LD
        </button>
      </div>

      {ucoValidation && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            ucoValidation.valid
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
          }`}
        >
          <span className="font-bold">
            {ucoValidation.valid ? 'UCO / CASE Schema Validated:' : 'UCO Schema Issues:'}
          </span>{' '}
          {ucoValidation.totalObjects.toLocaleString()} JSON-LD graph objects ({ucoValidation.uniqueIds.toLocaleString()} unique URNs,{' '}
          {ucoValidation.exportedCdrCount.toLocaleString()} CDR,{' '}
          {ucoValidation.exportedIpdrCount.toLocaleString()} IPDR exported without row caps).
          {!ucoValidation.valid && ucoValidation.errors.length > 0 && (
            <span className="block mt-1 font-mono">{ucoValidation.errors.slice(0, 3).join('; ')}</span>
          )}
        </div>
      )}

      {statusMsg && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            statusMsg.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Section 1: Evidence File SHA-256 Hashes & Throughput */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-sky-500" />
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Ingested Evidence Files & SHA-256 Digests ({activeCase?.files.length ?? 0})
          </h2>
        </div>

        {!activeCase || activeCase.files.length === 0 ? (
          <div className="text-xs text-slate-500">
            No files imported into this case yet. Import CDR or IPDR files to record cryptographic hashes.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                <tr>
                  <th className="px-3 py-2">File Name</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Imported / Skipped</th>
                  <th className="px-3 py-2">Worker Speed</th>
                  <th className="px-3 py-2">SHA-256 Hash</th>
                  <th className="px-3 py-2">Original File Copy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {activeCase.files.map((f) => {
                  const rowsPerSec =
                    f.parseDurationMs && f.parseDurationMs > 0
                      ? Math.round((f.rowCount / f.parseDurationMs) * 1000)
                      : null;
                  const hasRaw = rawFiles.some((r) => r.id === f.id);
                  return (
                    <tr key={f.id}>
                      <td className="px-3 py-2 font-medium">{f.name}</td>
                      <td className="px-3 py-2 uppercase font-bold text-sky-500">
                        {f.recordType}
                      </td>
                      <td className="px-3 py-2">
                        {f.rowCount.toLocaleString()} / {f.skippedCount ?? 0}
                      </td>
                      <td className="px-3 py-2">
                        {f.parseDurationMs
                          ? `${f.parseDurationMs}ms (${rowsPerSec?.toLocaleString()} rows/s)`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {f.sha256 ? (
                          <button
                            type="button"
                            onClick={() => handleCopyHash(f.id, f.sha256!)}
                            className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-sky-500 cursor-pointer"
                            title={f.sha256}
                          >
                            <span>
                              {f.sha256.slice(0, 16)}…{f.sha256.slice(-8)}
                            </span>
                            {copiedHashId === f.id ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        ) : (
                          <span className="text-slate-400">Legacy import (pre-M1)</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {hasRaw ? (
                          <button
                            type="button"
                            onClick={() => handleDownloadRawFile(f.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20 font-medium cursor-pointer"
                          >
                            <Download className="h-3 w-3" />
                            Download Original
                          </button>
                        ) : (
                          <span className="text-slate-400">Not stored (&gt;15MB / legacy)</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 2: Tamper-Evident Hash-Chained Audit Log */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {chainResult?.valid ? (
              <ShieldCheck className="h-5 w-5 text-emerald-500" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-rose-500" />
            )}
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Tamper-Evident Chain-of-Custody Log
              </h2>
              <p className="text-xs text-slate-500">
                {chainResult?.valid
                  ? `CHAIN VERIFIED · ${chainResult.totalEntries} linked SHA-256 entries · Head ${chainResult.latestHash.slice(
                      0,
                      12
                    )}…`
                  : `TAMPERING DETECTED at entry #${(chainResult?.brokenAtIndex ?? 0) + 1}! Hash link broken.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAuditAndVerify}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Verify Hash Chain
            </button>
            {auditLogs.length > 0 && (
              <button
                type="button"
                onClick={handleSimulateTamper}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  tamperSimActive
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                {tamperSimActive ? 'Restore Valid Chain' : 'Simulate Tamper Test'}
              </button>
            )}
          </div>
        </div>

        {auditLogs.length === 0 ? (
          <div className="text-xs text-slate-500">
            No custody events recorded yet for this case. Import a file or export a report to start the hash chain.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Details</th>
                  <th className="px-3 py-2">Prev → Entry Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {auditLogs.map((log, idx) => (
                  <tr
                    key={log.id ?? idx}
                    className={
                      tamperSimActive && idx === chainResult?.brokenAtIndex
                        ? 'bg-rose-500/10'
                        : ''
                    }
                  >
                    <td className="px-3 py-2 font-mono">{idx + 1}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{log.timestampIso}</td>
                    <td className="px-3 py-2">{log.actor}</td>
                    <td className="px-3 py-2">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] font-semibold">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-3 py-2">{log.details}</td>
                    <td className="px-3 py-2 font-mono text-[10px] text-slate-500 whitespace-nowrap">
                      {log.prevHash.slice(0, 8)} → {log.entryHash.slice(0, 10)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* External Signed Audit Checkpoint (Independent of IndexedDB) */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sky-500" />
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                External HMAC-SHA256 Signed Audit Checkpoint
              </h3>
              <p className="text-[11px] text-slate-500">
                Browser IndexedDB storage can be modified by a local attacker; export an HMAC-signed checkpoint offline to independently detect history rewrites or chain truncation.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <form onSubmit={handleExportCheckpoint} className="flex gap-2">
              <input
                type="password"
                value={checkpointSecret}
                onChange={(e) => setCheckpointSecret(e.target.value)}
                placeholder="Signing secret (min 6 chars)"
                minLength={6}
                required
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={!chainResult || busyAction === 'checkpoint-export'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Sign & Export Checkpoint
              </button>
            </form>

            <form onSubmit={handleVerifyCheckpoint} className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                type="file"
                accept=".checkpoint.json,.json"
                required
                onChange={(e) => setCheckpointFile(e.target.files?.[0] ?? null)}
                className="text-[11px] file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-sky-500/15 file:text-sky-600 dark:file:text-sky-400 file:text-[11px] file:font-medium"
              />
              <input
                type="password"
                value={checkpointVerifySecret}
                onChange={(e) => setCheckpointVerifySecret(e.target.value)}
                placeholder="Signing secret"
                required
                className="flex-1 min-w-[110px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={!checkpointFile || busyAction === 'checkpoint-verify'}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 text-xs font-medium cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Verify
              </button>
            </form>
          </div>

          {checkpointVerifyResult && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                checkpointVerifyResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
              }`}
            >
              {checkpointVerifyResult.text}
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Data Quality, Deduplication & Clock-Skew Correction */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Log Integrity & Deduplication
            </h2>
            {(integrity.cdrDuplicateCount > 0 || integrity.ipdrDuplicateCount > 0) && (
              <button
                type="button"
                disabled={busyAction === 'dedup'}
                onClick={handleDeduplicate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Deduplicate ({integrity.cdrDuplicateCount + integrity.ipdrDuplicateCount})
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            {[
              ['Dup CDR', integrity.cdrDuplicateCount],
              ['Dup IPDR', integrity.ipdrDuplicateCount],
              ['Time/Dur Errors', integrity.invertedEndTimeCount + integrity.negativeDurationCount],
              ['Missing Geo', integrity.missingGeoCount],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3"
              >
                <div className="text-lg font-bold text-slate-900 dark:text-white">{val}</div>
                <div className="text-[11px] text-slate-500">{label}</div>
              </div>
            ))}
          </div>

          {integrity.issues.length === 0 ? (
            <div className="text-xs text-emerald-600 dark:text-emerald-400">
              No structural tampering or duplicate anomalies detected in CDR/IPDR logs.
            </div>
          ) : (
            <div className="space-y-2">
              {integrity.issues.map((iss, i) => (
                <div
                  key={i}
                  className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs"
                >
                  <div className="font-bold">{iss.title}</div>
                  <div className="text-slate-600 dark:text-slate-300 mt-0.5">{iss.detail}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-sky-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              CDR ↔ IPDR Clock-Skew Correction
            </h2>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            {integrity.clockSkew.note} (Original imported timestamps remain preserved separately in <code className="font-mono">originalStartTime</code> so offsets are reversible.)
          </p>

          <div className="flex flex-wrap gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setSkewOffsetSec(18000)}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              +18000s (UTC → PKT +5h)
            </button>
            <button
              type="button"
              onClick={() => setSkewOffsetSec(-18000)}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              -18000s (PKT → UTC -5h)
            </button>
            <button
              type="button"
              disabled={ipdrRecords.length === 0 || busyAction === 'skew'}
              onClick={() => {
                setSkewOffsetSec(0);
                void handleApplyClockSkew(0);
              }}
              className="px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
            >
              Reset to Original (0s)
            </button>
            {integrity.clockSkew.estimatedOffsetSeconds !== 0 && (
              <button
                type="button"
                onClick={() => setSkewOffsetSec(integrity.clockSkew.estimatedOffsetSeconds)}
                className="px-2.5 py-1 rounded border border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400 cursor-pointer"
              >
                Use Detected ({integrity.clockSkew.estimatedOffsetSeconds}s)
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="number"
              value={skewOffsetSec}
              onChange={(e) => setSkewOffsetSec(Number(e.target.value))}
              className="w-36 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
            <span className="text-xs text-slate-500">seconds</span>
            <button
              type="button"
              disabled={!skewOffsetSec || ipdrRecords.length === 0 || busyAction === 'skew'}
              onClick={() => void handleApplyClockSkew()}
              className="ml-auto px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              Apply Offset to IPDR
            </button>
          </div>
        </div>
      </div>

      {/* Section 4: AES-256-GCM Encrypted Case Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleExportVault}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-emerald-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Export Encrypted Case Vault (.cdrcase)
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            Encrypts case metadata, original CSV/XLSX evidence files, CDR/IPDR records, and full hash-chained custody logs with AES-256-GCM (PBKDF2 120,000 iterations) + SHA-256 checksum.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              value={exportPassword}
              onChange={(e) => setExportPassword(e.target.value)}
              placeholder="Vault passphrase (min 6 chars)"
              minLength={6}
              required
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={busyAction === 'export'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export Vault
            </button>
          </div>
        </form>

        <form
          onSubmit={handleImportVault}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Unlock className="h-4 w-4 text-sky-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Decrypt & Import Case Vault (.cdrcase)
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="file"
              accept=".cdrcase,.json"
              required
              onChange={(e) => setVaultFile(e.target.files?.[0] ?? null)}
              className="text-xs file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-sky-500/15 file:text-sky-600 dark:file:text-sky-400 file:text-xs file:font-medium"
            />
            <input
              type="password"
              value={importPassword}
              onChange={(e) => setImportPassword(e.target.value)}
              placeholder="Passphrase"
              required
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!vaultFile || busyAction === 'import'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Decrypt & Load Case
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
