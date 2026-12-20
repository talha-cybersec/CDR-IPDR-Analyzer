import type { CDRRecord, IPDRRecord, RecordType } from '@/types/records';
import {
  cleanString,
  normalizeCdrTypeAndDirection,
  normalizePhoneNumber,
  parseBooleanFlag,
  parseDurationSeconds,
  parseNumber,
  parseTimestamp,
} from './normalizers';

export interface MappingConfig {
  recordType: RecordType;
  mapping: Record<string, string>;
  separateDateColumn?: string;
  separateTimeColumn?: string;
}

export function mapRawRowToCdr(
  raw: Record<string, unknown>,
  config: MappingConfig,
  caseId: string,
  fileId: string,
  fileTag = 'CDR',
  sourceRowNumber?: number
): CDRRecord | null {
  const m = config.mapping;
  const caller = normalizePhoneNumber(m.caller ? raw[m.caller] : undefined);
  const callee = normalizePhoneNumber(m.callee ? raw[m.callee] : undefined);

  const dateVal = config.separateDateColumn
    ? raw[config.separateDateColumn]
    : m.timestamp
      ? raw[m.timestamp]
      : undefined;
  const timeVal = config.separateTimeColumn ? raw[config.separateTimeColumn] : undefined;
  const parsedTs = parseTimestamp(dateVal, timeVal);

  if (!caller || !callee || !parsedTs) {
    return null;
  }

  const parsedEnd = m.endTime ? parseTimestamp(raw[m.endTime]) : null;
  let duration = m.duration ? parseDurationSeconds(raw[m.duration]) : 0;
  if (duration === 0 && parsedEnd && parsedEnd.epoch > parsedTs.epoch) {
    duration = Math.round((parsedEnd.epoch - parsedTs.epoch) / 1000);
  }

  const rawType = m.type ? cleanString(raw[m.type]) : undefined;
  const rawDir = m.direction ? cleanString(raw[m.direction]) : undefined;
  const { type, direction } = normalizeCdrTypeAndDirection(rawType, rawDir);

  return {
    caseId,
    fileId,
    sourceRowNumber,
    evidenceRef:
      sourceRowNumber !== undefined
        ? `${fileTag}/ROW-${String(sourceRowNumber).padStart(6, '0')}`
        : undefined,
    caller,
    callee,
    timestamp: parsedTs.epoch,
    timestampIso: parsedTs.iso,
    endTime: parsedEnd?.epoch,
    duration,
    type,
    direction,
    imei: m.imei ? cleanString(raw[m.imei]) : undefined,
    imsi: m.imsi ? cleanString(raw[m.imsi]) : undefined,
    serviceProvider: m.serviceProvider ? cleanString(raw[m.serviceProvider]) : undefined,
    latitude: m.latitude ? parseNumber(raw[m.latitude]) : undefined,
    longitude: m.longitude ? parseNumber(raw[m.longitude]) : undefined,
    cellId: m.cellId ? cleanString(raw[m.cellId]) : undefined,
    lacId: m.lacId ? cleanString(raw[m.lacId]) : undefined,
    cellSector: m.cellSector ? cleanString(raw[m.cellSector]) : undefined,
    location: m.location ? cleanString(raw[m.location]) : undefined,
    roaming: m.roaming ? parseBooleanFlag(raw[m.roaming]) : undefined,
    raw,
  };
}

export function mapRawRowToIpdr(
  raw: Record<string, unknown>,
  config: MappingConfig,
  caseId: string,
  fileId: string,
  fileTag = 'IPDR',
  sourceRowNumber?: number
): IPDRRecord | null {
  const m = config.mapping;
  const msisdn = normalizePhoneNumber(m.msisdn ? raw[m.msisdn] : undefined);

  const dateVal = config.separateDateColumn
    ? raw[config.separateDateColumn]
    : m.startTime
      ? raw[m.startTime]
      : undefined;
  const timeVal = config.separateTimeColumn ? raw[config.separateTimeColumn] : undefined;
  const parsedTs = parseTimestamp(dateVal, timeVal);

  if (!msisdn || !parsedTs) {
    return null;
  }

  const parsedEnd = m.endTime ? parseTimestamp(raw[m.endTime]) : null;
  let duration = m.duration ? parseDurationSeconds(raw[m.duration]) : 0;
  if (duration === 0 && parsedEnd && parsedEnd.epoch > parsedTs.epoch) {
    duration = Math.round((parsedEnd.epoch - parsedTs.epoch) / 1000);
  }

  const bytesUp = m.bytesUp ? parseNumber(raw[m.bytesUp]) : undefined;
  const bytesDown = m.bytesDown ? parseNumber(raw[m.bytesDown]) : undefined;
  let totalBytes = m.totalBytes ? parseNumber(raw[m.totalBytes]) : undefined;
  if (totalBytes === undefined && (bytesUp !== undefined || bytesDown !== undefined)) {
    totalBytes = (bytesUp ?? 0) + (bytesDown ?? 0);
  }

  return {
    caseId,
    fileId,
    sourceRowNumber,
    evidenceRef:
      sourceRowNumber !== undefined
        ? `${fileTag}/ROW-${String(sourceRowNumber).padStart(6, '0')}`
        : undefined,
    msisdn,
    imei: m.imei ? cleanString(raw[m.imei]) : undefined,
    imsi: m.imsi ? cleanString(raw[m.imsi]) : undefined,
    startTime: parsedTs.epoch,
    startTimeIso: parsedTs.iso,
    originalStartTime: parsedTs.epoch,
    originalStartTimeIso: parsedTs.iso,
    clockSkewAppliedSec: 0,
    endTime: parsedEnd?.epoch,
    duration,
    sourceIp: m.sourceIp ? cleanString(raw[m.sourceIp]) : undefined,
    sourcePort: m.sourcePort ? parseNumber(raw[m.sourcePort]) : undefined,
    destIp: m.destIp ? cleanString(raw[m.destIp]) : undefined,
    destPort: m.destPort ? parseNumber(raw[m.destPort]) : undefined,
    protocol: m.protocol ? cleanString(raw[m.protocol])?.toUpperCase() : undefined,
    domain: m.domain ? cleanString(raw[m.domain])?.toLowerCase() : undefined,
    bytesUp,
    bytesDown,
    totalBytes,
    cellId: m.cellId ? cleanString(raw[m.cellId]) : undefined,
    lacId: m.lacId ? cleanString(raw[m.lacId]) : undefined,
    latitude: m.latitude ? parseNumber(raw[m.latitude]) : undefined,
    longitude: m.longitude ? parseNumber(raw[m.longitude]) : undefined,
    location: m.location ? cleanString(raw[m.location]) : undefined,
    serviceProvider: m.serviceProvider ? cleanString(raw[m.serviceProvider]) : undefined,
    raw,
  };
}
