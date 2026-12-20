import Dexie, { type Table } from 'dexie';
import type {
  AuditAction,
  AuditLogEntry,
  CaseRecord,
  CDRRecord,
  IPDRRecord,
  ColumnMappingPreset,
  RecordType,
  ImportedFileMeta,
  RawEvidenceFile,
} from '@/types/records';
import { sha256Hex } from '@/lib/forensicCrypto';

class CdrIpdrAnalyzerDB extends Dexie {
  cases!: Table<CaseRecord, string>;
  cdrRecords!: Table<CDRRecord, number>;
  ipdrRecords!: Table<IPDRRecord, number>;
  mappingPresets!: Table<ColumnMappingPreset, string>;
  auditLogs!: Table<AuditLogEntry, number>;
  rawFiles!: Table<RawEvidenceFile, string>;

  constructor() {
    super('cdr_ipdr_analyzer_db');
    this.version(1).stores({
      cases: 'id, name, createdAt, updatedAt',
      cdrRecords: '++id, caseId, fileId, caller, callee, timestamp, imei, cellId',
      ipdrRecords: '++id, caseId, fileId, msisdn, startTime, destIp, domain, detectedApp',
      mappingPresets: 'id, name, recordType',
    });
    this.version(2).stores({
      cases: 'id, name, createdAt, updatedAt',
      cdrRecords: '++id, caseId, fileId, caller, callee, timestamp, imei, cellId',
      ipdrRecords: '++id, caseId, fileId, msisdn, startTime, destIp, domain, detectedApp',
      mappingPresets: 'id, name, recordType',
      auditLogs: '++id, caseId, timestamp, action',
    });
    this.version(3).stores({
      cases: 'id, name, createdAt, updatedAt',
      cdrRecords: '++id, caseId, fileId, caller, callee, timestamp, imei, cellId',
      ipdrRecords: '++id, caseId, fileId, msisdn, startTime, destIp, domain, detectedApp',
      mappingPresets: 'id, name, recordType',
      auditLogs: '++id, caseId, timestamp, action',
      rawFiles: 'id, caseId, sha256',
    });
  }
}

export const db = new CdrIpdrAnalyzerDB();

const CHUNK_SIZE = 2000;

export async function createCase(name: string, description?: string): Promise<CaseRecord> {
  const now = Date.now();
  const newCase: CaseRecord = {
    id: crypto.randomUUID(),
    name: name.trim() || 'Untitled Case',
    description: description?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
    cdrCount: 0,
    ipdrCount: 0,
    files: [],
  };
  await db.cases.add(newCase);
  return newCase;
}

export async function getAllCases(): Promise<CaseRecord[]> {
  return db.cases.orderBy('updatedAt').reverse().toArray();
}

export async function updateCase(
  caseId: string,
  updates: Partial<Pick<CaseRecord, 'name' | 'description' | 'cdrCount' | 'ipdrCount' | 'files'>>
): Promise<void> {
  await db.cases.update(caseId, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function deleteCase(caseId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.cases, db.cdrRecords, db.ipdrRecords, db.auditLogs, db.rawFiles],
    async () => {
      await db.cdrRecords.where('caseId').equals(caseId).delete();
      await db.ipdrRecords.where('caseId').equals(caseId).delete();
      await db.auditLogs.where('caseId').equals(caseId).delete();
      await db.rawFiles.where('caseId').equals(caseId).delete();
      await db.cases.delete(caseId);
    }
  );
}

export async function bulkAddCdrRecords(records: CDRRecord[]): Promise<void> {
  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    await db.cdrRecords.bulkAdd(records.slice(i, i + CHUNK_SIZE));
  }
}

export async function bulkAddIpdrRecords(records: IPDRRecord[]): Promise<void> {
  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    await db.ipdrRecords.bulkAdd(records.slice(i, i + CHUNK_SIZE));
  }
}

export async function attachFileToCase(caseId: string, fileMeta: ImportedFileMeta): Promise<void> {
  await db.transaction('rw', db.cases, async () => {
    const existing = await db.cases.get(caseId);
    if (!existing) return;
    const files = [...existing.files, fileMeta];
    const cdrCount =
      existing.cdrCount + (fileMeta.recordType === 'cdr' ? fileMeta.rowCount : 0);
    const ipdrCount =
      existing.ipdrCount + (fileMeta.recordType === 'ipdr' ? fileMeta.rowCount : 0);
    await db.cases.update(caseId, {
      files,
      cdrCount,
      ipdrCount,
      updatedAt: Date.now(),
    });
  });
}

export async function deleteFileFromCase(
  caseId: string,
  fileId: string,
  recordType: RecordType
): Promise<void> {
  await db.transaction('rw', db.cases, db.cdrRecords, db.ipdrRecords, db.rawFiles, async () => {
    if (recordType === 'cdr') {
      await db.cdrRecords.where('fileId').equals(fileId).delete();
    } else {
      await db.ipdrRecords.where('fileId').equals(fileId).delete();
    }
    await db.rawFiles.delete(fileId);
    const existing = await db.cases.get(caseId);
    if (!existing) return;
    const files = existing.files.filter((f) => f.id !== fileId);
    const cdrCount = await db.cdrRecords.where('caseId').equals(caseId).count();
    const ipdrCount = await db.ipdrRecords.where('caseId').equals(caseId).count();
    await db.cases.update(caseId, {
      files,
      cdrCount,
      ipdrCount,
      updatedAt: Date.now(),
    });
  });
}

export async function saveRawEvidenceFile(file: RawEvidenceFile): Promise<void> {
  await db.rawFiles.put(file);
}

export async function getRawEvidenceFilesForCase(caseId: string): Promise<RawEvidenceFile[]> {
  return db.rawFiles.where('caseId').equals(caseId).toArray();
}

export async function getSampleRecordsForCase(
  caseId: string,
  limit = 50
): Promise<{ cdr: CDRRecord[]; ipdr: IPDRRecord[] }> {
  const [cdr, ipdr] = await Promise.all([
    db.cdrRecords.where('caseId').equals(caseId).limit(limit).toArray(),
    db.ipdrRecords.where('caseId').equals(caseId).limit(limit).toArray(),
  ]);
  return { cdr, ipdr };
}

export async function getAllCdrRecordsForCase(caseId: string): Promise<CDRRecord[]> {
  const rows = await db.cdrRecords.where('caseId').equals(caseId).toArray();
  return rows.sort((a, b) => a.timestamp - b.timestamp);
}

export async function getAllIpdrRecordsForCase(caseId: string): Promise<IPDRRecord[]> {
  const rows = await db.ipdrRecords.where('caseId').equals(caseId).toArray();
  return rows.sort((a, b) => a.startTime - b.startTime);
}

export async function getCustomPresets(): Promise<ColumnMappingPreset[]> {
  return db.mappingPresets.toArray();
}

export async function saveCustomPreset(
  preset: Omit<ColumnMappingPreset, 'id' | 'isBuiltIn'>
): Promise<ColumnMappingPreset> {
  const record: ColumnMappingPreset = {
    ...preset,
    id: `custom-${crypto.randomUUID()}`,
    isBuiltIn: false,
  };
  await db.mappingPresets.put(record);
  return record;
}

export async function deleteCustomPreset(id: string): Promise<void> {
  await db.mappingPresets.delete(id);
}

function formatLocalTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export async function computeAuditEntryHash(
  entry: Omit<AuditLogEntry, 'id' | 'entryHash'>
): Promise<string> {
  const canonical = JSON.stringify({
    caseId: entry.originCaseId ?? entry.caseId,
    timestamp: entry.timestamp,
    timestampIso: entry.timestampIso,
    actor: entry.actor,
    action: entry.action,
    details: entry.details,
    evidenceHash: entry.evidenceHash ?? '',
    prevHash: entry.prevHash,
  });
  return sha256Hex(canonical);
}

export async function appendAuditLog(
  caseId: string,
  actor: string,
  action: AuditAction,
  details: string,
  evidenceHash?: string
): Promise<AuditLogEntry> {
  const existing = await getAuditLogsForCase(caseId);
  const prevHash = existing.length > 0 ? existing[existing.length - 1].entryHash : 'GENESIS';
  const now = Date.now();
  const base: Omit<AuditLogEntry, 'id' | 'entryHash'> = {
    caseId,
    originCaseId: caseId,
    timestamp: now,
    timestampIso: formatLocalTimestamp(now),
    actor: actor || 'Analyst',
    action,
    details,
    evidenceHash,
    prevHash,
  };
  const entryHash = await computeAuditEntryHash(base);
  const fullEntry: AuditLogEntry = { ...base, entryHash };
  const id = await db.auditLogs.add(fullEntry);
  return { ...fullEntry, id };
}

export async function getAuditLogsForCase(caseId: string): Promise<AuditLogEntry[]> {
  const logs = await db.auditLogs.where('caseId').equals(caseId).toArray();
  return logs.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

export async function verifyAuditChain(logs: AuditLogEntry[]): Promise<{
  valid: boolean;
  totalEntries: number;
  brokenAtIndex?: number;
  latestHash: string;
}> {
  if (logs.length === 0) {
    return { valid: true, totalEntries: 0, latestHash: 'GENESIS' };
  }

  let expectedPrev = 'GENESIS';
  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    if (log.prevHash !== expectedPrev) {
      return {
        valid: false,
        totalEntries: logs.length,
        brokenAtIndex: i,
        latestHash: logs[logs.length - 1].entryHash,
      };
    }
    const recomputed = await computeAuditEntryHash({
      caseId: log.caseId,
      originCaseId: log.originCaseId,
      timestamp: log.timestamp,
      timestampIso: log.timestampIso,
      actor: log.actor,
      action: log.action,
      details: log.details,
      evidenceHash: log.evidenceHash,
      prevHash: log.prevHash,
    });
    if (recomputed !== log.entryHash) {
      return {
        valid: false,
        totalEntries: logs.length,
        brokenAtIndex: i,
        latestHash: logs[logs.length - 1].entryHash,
      };
    }
    expectedPrev = log.entryHash;
  }

  return {
    valid: true,
    totalEntries: logs.length,
    latestHash: logs[logs.length - 1].entryHash,
  };
}

export async function removeDuplicateRecordsForCase(
  caseId: string,
  actor: string
): Promise<{ removedCdr: number; removedIpdr: number }> {
  const [cdrRows, ipdrRows] = await Promise.all([
    db.cdrRecords.where('caseId').equals(caseId).toArray(),
    db.ipdrRecords.where('caseId').equals(caseId).toArray(),
  ]);

  const seenCdr = new Set<string>();
  const dupCdrIds: number[] = [];
  for (const r of cdrRows) {
    const sig = `${r.caller}|${r.callee}|${r.timestamp}|${r.duration}|${r.type}|${r.direction}`;
    if (seenCdr.has(sig)) {
      if (r.id !== undefined) dupCdrIds.push(r.id);
    } else {
      seenCdr.add(sig);
    }
  }

  const seenIpdr = new Set<string>();
  const dupIpdrIds: number[] = [];
  for (const ip of ipdrRows) {
    const sig = `${ip.msisdn}|${ip.startTime}|${ip.destIp ?? ''}|${ip.destPort ?? ''}|${
      ip.totalBytes ?? ''
    }`;
    if (seenIpdr.has(sig)) {
      if (ip.id !== undefined) dupIpdrIds.push(ip.id);
    } else {
      seenIpdr.add(sig);
    }
  }

  await db.transaction('rw', db.cases, db.cdrRecords, db.ipdrRecords, async () => {
    if (dupCdrIds.length > 0) await db.cdrRecords.bulkDelete(dupCdrIds);
    if (dupIpdrIds.length > 0) await db.ipdrRecords.bulkDelete(dupIpdrIds);
    const cdrCount = await db.cdrRecords.where('caseId').equals(caseId).count();
    const ipdrCount = await db.ipdrRecords.where('caseId').equals(caseId).count();
    await db.cases.update(caseId, { cdrCount, ipdrCount, updatedAt: Date.now() });
  });

  if (dupCdrIds.length > 0 || dupIpdrIds.length > 0) {
    await appendAuditLog(
      caseId,
      actor,
      'DUPLICATES_CLEANED',
      `Removed ${dupCdrIds.length} duplicate CDR and ${dupIpdrIds.length} duplicate IPDR records.`
    );
  }

  return { removedCdr: dupCdrIds.length, removedIpdr: dupIpdrIds.length };
}

export async function applyClockSkewToIpdr(
  caseId: string,
  offsetSeconds: number,
  actor: string
): Promise<number> {
  const rows = await db.ipdrRecords.where('caseId').equals(caseId).toArray();
  if (rows.length === 0) return 0;

  const offsetMs = offsetSeconds * 1000;
  const updated = rows.map((r) => {
    const origStart = r.originalStartTime ?? r.startTime;
    const origIso = r.originalStartTimeIso ?? r.startTimeIso;
    const prevSkewMs = (r.clockSkewAppliedSec ?? 0) * 1000;
    const origEnd = r.endTime !== undefined ? r.endTime - prevSkewMs : undefined;
    const nextStart = origStart + offsetMs;
    return {
      ...r,
      originalStartTime: origStart,
      originalStartTimeIso: origIso,
      clockSkewAppliedSec: offsetSeconds,
      startTime: nextStart,
      startTimeIso: formatLocalTimestamp(nextStart),
      endTime: origEnd !== undefined ? origEnd + offsetMs : undefined,
    };
  });

  await db.ipdrRecords.bulkPut(updated);
  await db.cases.update(caseId, { updatedAt: Date.now() });
  await appendAuditLog(
    caseId,
    actor,
    'CLOCK_SKEW_ADJUSTED',
    offsetSeconds === 0
      ? `Reset ${updated.length} IPDR records back to original evidence timestamps.`
      : `Applied ${offsetSeconds > 0 ? '+' : ''}${offsetSeconds}s clock-skew offset to ${
          updated.length
        } IPDR records (original timestamps preserved).`
  );
  return updated.length;
}

export async function importDecryptedVaultCase(
  vaultData: {
    caseRecord: CaseRecord;
    cdrRecords: CDRRecord[];
    ipdrRecords: IPDRRecord[];
    auditLogs?: AuditLogEntry[];
    rawFiles?: RawEvidenceFile[];
  },
  actor: string
): Promise<CaseRecord> {
  const priorLogs = [...(vaultData.auditLogs ?? [])].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  if (priorLogs.length > 0) {
    const check = await verifyAuditChain(priorLogs);
    if (!check.valid) {
      throw new Error(
        `Vault custody chain failed verification at entry #${(check.brokenAtIndex ?? 0) + 1}.`
      );
    }
  }

  const newCaseId = crypto.randomUUID();
  const now = Date.now();
  const newCase: CaseRecord = {
    ...vaultData.caseRecord,
    id: newCaseId,
    name: `${vaultData.caseRecord.name} (Vault)`,
    createdAt: now,
    updatedAt: now,
    cdrCount: vaultData.cdrRecords.length,
    ipdrCount: vaultData.ipdrRecords.length,
  };

  await db.cases.add(newCase);

  const remappedCdr = vaultData.cdrRecords.map(({ id: _id, ...rest }) => ({
    ...rest,
    caseId: newCaseId,
  }));
  const remappedIpdr = vaultData.ipdrRecords.map(({ id: _id, ...rest }) => ({
    ...rest,
    caseId: newCaseId,
  }));

  await bulkAddCdrRecords(remappedCdr);
  await bulkAddIpdrRecords(remappedIpdr);

  if (vaultData.rawFiles && vaultData.rawFiles.length > 0) {
    for (const rf of vaultData.rawFiles) {
      await db.rawFiles.put({ ...rf, caseId: newCaseId });
    }
  }

  // Restore full prior custody chain with originCaseId preserved
  for (const log of priorLogs) {
    const { id: _id, ...rest } = log;
    await db.auditLogs.add({
      ...rest,
      caseId: newCaseId,
      originCaseId: log.originCaseId ?? log.caseId,
    });
  }

  await appendAuditLog(
    newCaseId,
    actor,
    'VAULT_IMPORTED',
    `Decrypted & verified vault case "${vaultData.caseRecord.name}" (${remappedCdr.length} CDR, ${
      remappedIpdr.length
    } IPDR, ${vaultData.rawFiles?.length ?? 0} original raw file(s), ${
      priorLogs.length
    } restored custody entries).`
  );

  return newCase;
}
