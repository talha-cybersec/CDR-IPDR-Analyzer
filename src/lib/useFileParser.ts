import { useCallback, useEffect, useRef } from 'react';
import type { CDRRecord, IPDRRecord } from '@/types/records';
import type { MappingConfig } from '@/lib/recordMapper';
import type { WorkerResponse } from '@/workers/fileParser.worker';
import { bulkAddCdrRecords, bulkAddIpdrRecords } from '@/db/database';

export interface PreviewResult {
  headers: string[];
  sampleRows: Record<string, unknown>[];
  totalRows: number;
}

export interface ParseResult {
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  errors: string[];
}

export function useFileParser() {
  const workerRef = useRef<Worker | null>(null);

  useEffect(() => {
    const worker = new Worker(
      new URL('../workers/fileParser.worker.ts', import.meta.url),
      { type: 'module' }
    );
    workerRef.current = worker;

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  const previewFile = useCallback(async (file: File): Promise<PreviewResult> => {
    const worker = workerRef.current;
    if (!worker) throw new Error('File parser worker not initialized');

    const buffer = await file.arrayBuffer();
    const requestId = crypto.randomUUID();

    return new Promise<PreviewResult>((resolve, reject) => {
      const handleMessage = (event: MessageEvent<WorkerResponse>) => {
        const msg = event.data;
        if (msg.requestId !== requestId) return;

        if (msg.type === 'preview-result') {
          worker.removeEventListener('message', handleMessage);
          resolve({
            headers: msg.headers,
            sampleRows: msg.sampleRows,
            totalRows: msg.totalRows,
          });
        } else if (msg.type === 'error') {
          worker.removeEventListener('message', handleMessage);
          reject(new Error(msg.message));
        }
      };

      worker.addEventListener('message', handleMessage);
      worker.postMessage(
        {
          type: 'preview',
          requestId,
          fileName: file.name,
          buffer,
        },
        [buffer]
      );
    });
  }, []);

  const parseAndStoreFile = useCallback(
    async (
      file: File,
      caseId: string,
      fileId: string,
      config: MappingConfig,
      onProgress?: (processed: number, total: number) => void,
      fileTag?: string
    ): Promise<ParseResult> => {
      const worker = workerRef.current;
      if (!worker) throw new Error('File parser worker not initialized');

      const buffer = await file.arrayBuffer();
      const requestId = crypto.randomUUID();

      return new Promise<ParseResult>((resolve, reject) => {
        let writeChain = Promise.resolve();

        const handleMessage = (event: MessageEvent<WorkerResponse>) => {
          const msg = event.data;
          if (msg.requestId !== requestId) return;

          if (msg.type === 'progress') {
            onProgress?.(msg.processed, msg.total);
          } else if (msg.type === 'batch') {
            writeChain = writeChain.then(async () => {
              if (msg.recordType === 'cdr') {
                await bulkAddCdrRecords(msg.records as CDRRecord[]);
              } else {
                await bulkAddIpdrRecords(msg.records as IPDRRecord[]);
              }
            });
          } else if (msg.type === 'complete') {
            worker.removeEventListener('message', handleMessage);
            writeChain
              .then(() => {
                resolve({
                  totalRows: msg.totalRows,
                  importedRows: msg.importedRows,
                  skippedRows: msg.skippedRows,
                  errors: msg.errors,
                });
              })
              .catch(reject);
          } else if (msg.type === 'error') {
            worker.removeEventListener('message', handleMessage);
            reject(new Error(msg.message));
          }
        };

        worker.addEventListener('message', handleMessage);
        worker.postMessage(
          {
            type: 'parse',
            requestId,
            fileName: file.name,
            buffer,
            caseId,
            fileId,
            fileTag,
            config,
          },
          [buffer]
        );
      });
    },
    []
  );

  return { previewFile, parseAndStoreFile };
}
