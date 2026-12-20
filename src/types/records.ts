export type RecordType = 'cdr' | 'ipdr';

export interface ImportedFileMeta {
  id: string;
  name: string;
  size: number;
  recordType: RecordType;
  rowCount: number;
  importedAt: number;
  presetUsed: string;
  sha256?: string;
  skippedCount?: number;
  parseDurationMs?: number;
}

export type AuditAction =
  | 'CASE_CREATED'
  | 'FILE_IMPORTED'
  | 'FILE_REMOVED'
  | 'REPORT_EXPORTED'
  | 'VAULT_EXPORTED'
  | 'VAULT_IMPORTED'
  | 'CLOCK_SKEW_ADJUSTED'
  | 'DUPLICATES_CLEANED';

export interface RawEvidenceFile {
  id: string;
  caseId: string;
  fileName: string;
  mimeType: string;
  size: number;
  sha256: string;
  base64Data: string;
  importedAt: number;
}

export interface AuditLogEntry {
  id?: number;
  caseId: string;
  originCaseId?: string;
  timestamp: number;
  timestampIso: string;
  actor: string;
  action: AuditAction;
  details: string;
  evidenceHash?: string;
  prevHash: string;
  entryHash: string;
}

export interface CaseRecord {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  cdrCount: number;
  ipdrCount: number;
  files: ImportedFileMeta[];
}

export type CDRCommunicationType = 'voice' | 'sms' | 'data' | 'other';
export type CDRDirection = 'incoming' | 'outgoing' | 'missed' | 'unknown';

export interface CDRRecord {
  id?: number;
  caseId: string;
  fileId: string;
  evidenceRef?: string;
  sourceRowNumber?: number;
  caller: string;
  callee: string;
  timestamp: number;
  timestampIso: string;
  endTime?: number;
  duration: number;
  type: CDRCommunicationType;
  direction: CDRDirection;
  imei?: string;
  imsi?: string;
  serviceProvider?: string;
  latitude?: number;
  longitude?: number;
  cellId?: string;
  lacId?: string;
  cellSector?: string;
  location?: string;
  roaming?: boolean;
  raw?: Record<string, unknown>;
}

export interface IPDRRecord {
  id?: number;
  caseId: string;
  fileId: string;
  evidenceRef?: string;
  sourceRowNumber?: number;
  msisdn: string;
  imei?: string;
  imsi?: string;
  startTime: number;
  startTimeIso: string;
  originalStartTime?: number;
  originalStartTimeIso?: string;
  clockSkewAppliedSec?: number;
  endTime?: number;
  duration: number;
  sourceIp?: string;
  sourcePort?: number;
  destIp?: string;
  destPort?: number;
  protocol?: string;
  domain?: string;
  bytesUp?: number;
  bytesDown?: number;
  totalBytes?: number;
  cellId?: string;
  lacId?: string;
  latitude?: number;
  longitude?: number;
  location?: string;
  serviceProvider?: string;
  detectedApp?: string;
  raw?: Record<string, unknown>;
}

export interface ColumnMappingPreset {
  id: string;
  name: string;
  recordType: RecordType;
  isBuiltIn: boolean;
  mapping: Record<string, string>;
  separateDateColumn?: string;
  separateTimeColumn?: string;
}

export interface FieldDefinition {
  key: string;
  label: string;
  required: boolean;
  description: string;
}

export const CDR_FIELDS: FieldDefinition[] = [
  { key: 'caller', label: 'Caller (A-Number)', required: true, description: 'Originating phone number' },
  { key: 'callee', label: 'Callee (B-Number)', required: true, description: 'Receiving phone number' },
  { key: 'timestamp', label: 'Start Date & Time', required: true, description: 'Call/SMS timestamp (or Date column if split)' },
  { key: 'endTime', label: 'End Time', required: false, description: 'Call end timestamp' },
  { key: 'duration', label: 'Duration (sec)', required: false, description: 'Call duration in seconds' },
  { key: 'type', label: 'Call Type', required: false, description: 'Voice, SMS, Data, etc.' },
  { key: 'direction', label: 'Direction', required: false, description: 'Incoming, Outgoing, Missed' },
  { key: 'imei', label: 'IMEI', required: false, description: '15-digit device hardware ID' },
  { key: 'imsi', label: 'IMSI', required: false, description: 'SIM subscriber ID' },
  { key: 'serviceProvider', label: 'Service Provider', required: false, description: 'Telco operator (Jazz, Zong, Verizon, etc.)' },
  { key: 'latitude', label: 'Latitude', required: false, description: 'Cell tower latitude' },
  { key: 'longitude', label: 'Longitude', required: false, description: 'Cell tower longitude' },
  { key: 'cellId', label: 'Cell ID', required: false, description: 'Tower Cell ID' },
  { key: 'lacId', label: 'LAC ID', required: false, description: 'Location Area Code' },
  { key: 'cellSector', label: 'Cell Sector', required: false, description: 'Tower sector azimuth/ID' },
  { key: 'location', label: 'Location / Site Name', required: false, description: 'Tower address or city/area name' },
  { key: 'roaming', label: 'Roaming', required: false, description: 'Roaming indicator (true/false/Y/N)' },
];

export const IPDR_FIELDS: FieldDefinition[] = [
  { key: 'msisdn', label: 'MSISDN (Phone Number)', required: true, description: 'Subscriber phone number' },
  { key: 'startTime', label: 'Start Date & Time', required: true, description: 'Session start timestamp' },
  { key: 'endTime', label: 'End Time', required: false, description: 'Session end timestamp' },
  { key: 'duration', label: 'Duration (sec)', required: false, description: 'Session duration in seconds' },
  { key: 'sourceIp', label: 'Source IP', required: false, description: 'Assigned subscriber IP address' },
  { key: 'sourcePort', label: 'Source Port', required: false, description: 'Source NAT/TCP/UDP port' },
  { key: 'destIp', label: 'Destination IP', required: false, description: 'Remote server IP address' },
  { key: 'destPort', label: 'Destination Port', required: false, description: 'Remote port (e.g., 443, 53, 5222)' },
  { key: 'protocol', label: 'Protocol', required: false, description: 'TCP, UDP, QUIC, HTTP, etc.' },
  { key: 'domain', label: 'Domain / SNI / URL', required: false, description: 'Accessed domain or host' },
  { key: 'bytesUp', label: 'Bytes Uploaded', required: false, description: 'Uplink volume in bytes' },
  { key: 'bytesDown', label: 'Bytes Downloaded', required: false, description: 'Downlink volume in bytes' },
  { key: 'totalBytes', label: 'Total Bytes', required: false, description: 'Combined uplink + downlink bytes' },
  { key: 'imei', label: 'IMEI', required: false, description: 'Device hardware ID' },
  { key: 'imsi', label: 'IMSI', required: false, description: 'SIM subscriber ID' },
  { key: 'cellId', label: 'Cell ID', required: false, description: 'Tower Cell ID' },
  { key: 'lacId', label: 'LAC ID', required: false, description: 'Location Area Code' },
  { key: 'latitude', label: 'Latitude', required: false, description: 'Tower latitude' },
  { key: 'longitude', label: 'Longitude', required: false, description: 'Tower longitude' },
  { key: 'location', label: 'Location / Site Name', required: false, description: 'Tower address or city/area name' },
  { key: 'serviceProvider', label: 'Service Provider', required: false, description: 'Telco operator' },
];
