import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { CDRRecord, IPDRRecord } from '@/types/records';
import { mapRawRowToCdr, mapRawRowToIpdr, type MappingConfig } from '@/lib/recordMapper';

export interface WorkerPreviewRequest {
  type: 'preview';
  requestId: string;
  fileName: string;
  buffer: ArrayBuffer;
}

export interface WorkerParseRequest {
  type: 'parse';
  requestId: string;
  fileName: string;
  buffer: ArrayBuffer;
  caseId: string;
  fileId: string;
  fileTag?: string;
  config: MappingConfig;
}

export type WorkerRequest = WorkerPreviewRequest | WorkerParseRequest;

export type WorkerResponse =
  | {
      type: 'preview-result';
      requestId: string;
      headers: string[];
      sampleRows: Record<string, unknown>[];
      totalRows: number;
    }
  | {
      type: 'progress';
      requestId: string;
      processed: number;
      total: number;
    }
  | {
      type: 'batch';
      requestId: string;
      recordType: 'cdr' | 'ipdr';
      records: (CDRRecord | IPDRRecord)[];
    }
  | {
      type: 'complete';
      requestId: string;
      totalRows: number;
      importedRows: number;
      skippedRows: number;
      errors: string[];
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };

function isExcelFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods');
}

function extractRowsFromBuffer(
  fileName: string,
  buffer: ArrayBuffer
): { headers: string[]; rows: Record<string, unknown>[] } {
  if (isExcelFile(fileName)) {
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return { headers: [], rows: [] };
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
      raw: true,
    });
    const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
    return { headers, rows };
  }

  const decoder = new TextDecoder('utf-8');
  const text = decoder.decode(buffer);
  const parsed = Papa.parse<Record<string, unknown>>(text, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
    transformHeader: (h) => h.trim(),
  });

  const headers = parsed.meta.fields?.filter(Boolean) ?? [];
  return { headers, rows: parsed.data };
}

const BATCH_SIZE = 2000;

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  try {
    if (msg.type === 'preview') {
      const { headers, rows } = extractRowsFromBuffer(msg.fileName, msg.buffer);
      const response: WorkerResponse = {
        type: 'preview-result',
        requestId: msg.requestId,
        headers,
        sampleRows: rows.slice(0, 10),
        totalRows: rows.length,
      };
      self.postMessage(response);
      return;
    }

    if (msg.type === 'parse') {
      const { rows } = extractRowsFromBuffer(msg.fileName, msg.buffer);
      const totalRows = rows.length;
      let importedRows = 0;
      let skippedRows = 0;
      const errors: string[] = [];
      let batch: (CDRRecord | IPDRRecord)[] = [];

      for (let i = 0; i < totalRows; i++) {
        const raw = rows[i];
        const rowNum = i + 2;
        const tag = msg.fileTag || (msg.config.recordType === 'cdr' ? 'CDR-F1' : 'IPDR-F1');
        const mapped =
          msg.config.recordType === 'cdr'
            ? mapRawRowToCdr(raw, msg.config, msg.caseId, msg.fileId, tag, rowNum)
            : mapRawRowToIpdr(raw, msg.config, msg.caseId, msg.fileId, tag, rowNum);

        if (mapped) {
          batch.push(mapped);
          importedRows += 1;
        } else {
          skippedRows += 1;
          if (errors.length < 15) {
            errors.push(`Row ${i + 2}: missing required fields or invalid timestamp`);
          }
        }

        if (batch.length >= BATCH_SIZE) {
          self.postMessage({
            type: 'batch',
            requestId: msg.requestId,
            recordType: msg.config.recordType,
            records: batch,
          } satisfies WorkerResponse);
          batch = [];
        }

        if ((i + 1) % 1000 === 0 || i === totalRows - 1) {
          self.postMessage({
            type: 'progress',
            requestId: msg.requestId,
            processed: i + 1,
            total: totalRows,
          } satisfies WorkerResponse);
        }
      }

      if (batch.length > 0) {
        self.postMessage({
          type: 'batch',
          requestId: msg.requestId,
          recordType: msg.config.recordType,
          records: batch,
        } satisfies WorkerResponse);
      }

      self.postMessage({
        type: 'complete',
        requestId: msg.requestId,
        totalRows,
        importedRows,
        skippedRows,
        errors,
      } satisfies WorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : 'Failed to parse file',
    } satisfies WorkerResponse);
  }
};
