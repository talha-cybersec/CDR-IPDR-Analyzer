import type { ColumnMappingPreset, RecordType } from '@/types/records';

export const BUILT_IN_PRESETS: ColumnMappingPreset[] = [
  {
    id: 'standard-cdr',
    name: 'Standard CDR',
    recordType: 'cdr',
    isBuiltIn: true,
    mapping: {
      caller: 'caller',
      callee: 'callee',
      timestamp: 'timestamp',
      endTime: 'endTime',
      duration: 'duration',
      type: 'type',
      direction: 'direction',
      imei: 'imei',
      imsi: 'imsi',
      serviceProvider: 'serviceProvider',
      latitude: 'latitude',
      longitude: 'longitude',
      cellId: 'cellId',
      lacId: 'lacId',
      cellSector: 'cellSector',
      location: 'location',
      roaming: 'roaming',
    },
  },
  {
    id: 'jazz-cdr',
    name: 'Jazz (Pakistan) CDR',
    recordType: 'cdr',
    isBuiltIn: true,
    mapping: {
      caller: 'A_NUMBER',
      callee: 'B_NUMBER',
      timestamp: 'CALL_DATE',
      duration: 'DURATION',
      type: 'CALL_TYPE',
      direction: 'CALL_DIRECTION',
      imei: 'IMEI',
      imsi: 'IMSI',
      cellId: 'CELL_ID',
      lacId: 'LAC_ID',
      latitude: 'LAT',
      longitude: 'LONG',
      location: 'SITE_ADDRESS',
      serviceProvider: 'OPERATOR',
    },
    separateDateColumn: 'CALL_DATE',
    separateTimeColumn: 'CALL_TIME',
  },
  {
    id: 'zong-cdr',
    name: 'Zong (Pakistan) CDR',
    recordType: 'cdr',
    isBuiltIn: true,
    mapping: {
      caller: 'Calling Party',
      callee: 'Called Party',
      timestamp: 'Date',
      duration: 'Duration(s)',
      type: 'Service Type',
      direction: 'Call Type',
      imei: 'IMEI',
      imsi: 'IMSI',
      cellId: 'Cell ID',
      lacId: 'LAC',
      latitude: 'Latitude',
      longitude: 'Longitude',
      location: 'Site Location',
    },
    separateDateColumn: 'Date',
    separateTimeColumn: 'Time',
  },
  {
    id: 'telenor-cdr',
    name: 'Telenor (Pakistan) CDR',
    recordType: 'cdr',
    isBuiltIn: true,
    mapping: {
      caller: 'MSISDN_A',
      callee: 'MSISDN_B',
      timestamp: 'START_TIME',
      duration: 'CALL_DURATION',
      type: 'EVENT_TYPE',
      direction: 'DIRECTION',
      imei: 'IMEI_NUMBER',
      imsi: 'IMSI_NUMBER',
      cellId: 'CELL_ID',
      lacId: 'LAC_ID',
      latitude: 'LATITUDE',
      longitude: 'LONGITUDE',
      location: 'CELL_SITE',
    },
  },
  {
    id: 'ufone-cdr',
    name: 'Ufone (Pakistan) CDR',
    recordType: 'cdr',
    isBuiltIn: true,
    mapping: {
      caller: 'A_PARTY',
      callee: 'B_PARTY',
      timestamp: 'CALL_START_TIME',
      duration: 'DURATION_SEC',
      type: 'CALL_TYPE',
      imei: 'IMEI',
      imsi: 'IMSI',
      cellId: 'CELL_ID',
      lacId: 'LAC',
      latitude: 'LAT',
      longitude: 'LON',
      location: 'LOCATION',
    },
  },
  {
    id: 'standard-ipdr',
    name: 'Standard IPDR',
    recordType: 'ipdr',
    isBuiltIn: true,
    mapping: {
      msisdn: 'msisdn',
      imei: 'imei',
      imsi: 'imsi',
      startTime: 'startTime',
      endTime: 'endTime',
      duration: 'duration',
      sourceIp: 'sourceIp',
      sourcePort: 'sourcePort',
      destIp: 'destIp',
      destPort: 'destPort',
      protocol: 'protocol',
      domain: 'domain',
      bytesUp: 'bytesUp',
      bytesDown: 'bytesDown',
      totalBytes: 'totalBytes',
      cellId: 'cellId',
      lacId: 'lacId',
      latitude: 'latitude',
      longitude: 'longitude',
      location: 'location',
      serviceProvider: 'serviceProvider',
    },
  },
  {
    id: 'wireshark-ipdr',
    name: 'Wireshark CSV Export',
    recordType: 'ipdr',
    isBuiltIn: true,
    mapping: {
      msisdn: 'Source',
      startTime: 'Time',
      sourceIp: 'Source',
      destIp: 'Destination',
      protocol: 'Protocol',
      totalBytes: 'Length',
      domain: 'Info',
    },
  },
  {
    id: 'zeek-conn-ipdr',
    name: 'Zeek conn.log (CSV/TSV)',
    recordType: 'ipdr',
    isBuiltIn: true,
    mapping: {
      msisdn: 'id.orig_h',
      startTime: 'ts',
      sourceIp: 'id.orig_h',
      sourcePort: 'id.orig_p',
      destIp: 'id.resp_h',
      destPort: 'id.resp_p',
      protocol: 'proto',
      duration: 'duration',
      bytesUp: 'orig_bytes',
      bytesDown: 'resp_bytes',
      domain: 'service',
    },
  },
];

const CDR_ALIASES: Record<string, string[]> = {
  caller: ['caller', 'a_number', 'anumber', 'a_party', 'aparty', 'calling_party', 'callingparty', 'msisdn_a', 'source', 'from', 'originating_number', 'a number'],
  callee: ['callee', 'b_number', 'bnumber', 'b_party', 'bparty', 'called_party', 'calledparty', 'msisdn_b', 'target', 'to', 'terminating_number', 'b number', 'dialed_number'],
  timestamp: ['timestamp', 'starttime', 'start_time', 'call_start_time', 'datetime', 'date_time', 'call_date', 'date', 'time'],
  endTime: ['endtime', 'end_time', 'call_end_time', 'disconnect_time'],
  duration: ['duration', 'duration(s)', 'duration_sec', 'call_duration', 'sec', 'seconds', 'length'],
  type: ['type', 'call_type', 'service_type', 'event_type', 'record_type', 'comm_type'],
  direction: ['direction', 'call_direction', 'dir', 'in_out'],
  imei: ['imei', 'imei_number', 'device_imei', 'handset_imei'],
  imsi: ['imsi', 'imsi_number', 'sim_imsi'],
  serviceProvider: ['serviceprovider', 'service_provider', 'provider', 'operator', 'carrier', 'network', 'telco'],
  latitude: ['latitude', 'lat', 'cell_lat', 'tower_lat'],
  longitude: ['longitude', 'long', 'lon', 'lng', 'cell_lon', 'tower_lon'],
  cellId: ['cellid', 'cell_id', 'cgi', 'tower_id', 'bts_id'],
  lacId: ['lacid', 'lac_id', 'lac', 'tac'],
  cellSector: ['cellsector', 'cell_sector', 'sector', 'azimuth'],
  location: ['location', 'site_address', 'site_location', 'cell_site', 'address', 'area', 'city', 'tower_name'],
  roaming: ['roaming', 'is_roaming', 'roam'],
};

const IPDR_ALIASES: Record<string, string[]> = {
  msisdn: ['msisdn', 'subscriber', 'phone', 'phone_number', 'mobile', 'a_number', 'calling_number', 'id.orig_h', 'source'],
  startTime: ['starttime', 'start_time', 'session_start', 'timestamp', 'datetime', 'date_time', 'date', 'ts', 'time'],
  endTime: ['endtime', 'end_time', 'session_end'],
  duration: ['duration', 'session_duration', 'duration_sec'],
  sourceIp: ['sourceip', 'source_ip', 'src_ip', 'srcip', 'private_ip', 'client_ip', 'subscriber_ip', 'id.orig_h', 'source'],
  sourcePort: ['sourceport', 'source_port', 'src_port', 'srcport', 'nat_port', 'id.orig_p'],
  destIp: ['destip', 'dest_ip', 'dst_ip', 'dstip', 'destination_ip', 'remote_ip', 'server_ip', 'id.resp_h', 'destination'],
  destPort: ['destport', 'dest_port', 'dst_port', 'dstport', 'destination_port', 'remote_port', 'port', 'id.resp_p'],
  protocol: ['protocol', 'proto', 'l4_proto', 'ip_protocol'],
  domain: ['domain', 'sni', 'host', 'hostname', 'url', 'fqdn', 'app_domain', 'website', 'service', 'info'],
  bytesUp: ['bytesup', 'bytes_up', 'uplink', 'upload_bytes', 'tx_bytes', 'bytes_sent', 'orig_bytes'],
  bytesDown: ['bytesdown', 'bytes_down', 'downlink', 'download_bytes', 'rx_bytes', 'bytes_received', 'resp_bytes'],
  totalBytes: ['totalbytes', 'total_bytes', 'data_volume', 'bytes', 'volume', 'length'],
  imei: ['imei', 'imei_number'],
  imsi: ['imsi', 'imsi_number'],
  cellId: ['cellid', 'cell_id', 'cgi'],
  lacId: ['lacid', 'lac_id', 'lac'],
  latitude: ['latitude', 'lat'],
  longitude: ['longitude', 'long', 'lon', 'lng'],
  location: ['location', 'site_address', 'site_location', 'address', 'area'],
  serviceProvider: ['serviceprovider', 'service_provider', 'operator', 'provider'],
};

function normHeader(h: string): string {
  return h.toLowerCase().replace(/[\s\-_().]/g, '');
}

function buildMappingFromAliases(
  headers: string[],
  aliases: Record<string, string[]>
): { mapping: Record<string, string>; score: number; separateDateColumn?: string; separateTimeColumn?: string } {
  const mapping: Record<string, string> = {};
  let score = 0;

  const headerLookup = new Map<string, string>();
  for (const h of headers) {
    headerLookup.set(normHeader(h), h);
  }

  for (const [field, candidateAliases] of Object.entries(aliases)) {
    for (const alias of candidateAliases) {
      const match = headerLookup.get(normHeader(alias));
      if (match) {
        mapping[field] = match;
        score += 1;
        break;
      }
    }
  }

  // Detect split Date + Time columns
  let separateDateColumn: string | undefined;
  let separateTimeColumn: string | undefined;
  const dateCol = headers.find((h) => ['date', 'call_date', 'calldate'].includes(normHeader(h)));
  const timeCol = headers.find((h) => ['time', 'call_time', 'calltime'].includes(normHeader(h)));
  if (dateCol && timeCol) {
    separateDateColumn = dateCol;
    separateTimeColumn = timeCol;
    if (!mapping.timestamp && !mapping.startTime) {
      mapping.timestamp = dateCol;
      mapping.startTime = dateCol;
    }
  }

  return { mapping, score, separateDateColumn, separateTimeColumn };
}

export interface DetectionResult {
  recordType: RecordType;
  confidence: 'high' | 'medium' | 'low';
  matchedPresetId: string;
  mapping: Record<string, string>;
  separateDateColumn?: string;
  separateTimeColumn?: string;
}

export function detectFileTypeAndMapping(
  headers: string[],
  customPresets: ColumnMappingPreset[] = []
): DetectionResult {
  const allPresets = [...customPresets, ...BUILT_IN_PRESETS];
  const headerSet = new Set(headers.map(normHeader));

  // Check if any preset matches strongly
  let bestPreset: ColumnMappingPreset | null = null;
  let bestPresetRatio = 0;

  for (const preset of allPresets) {
    const mappedCols = Object.values(preset.mapping).filter(Boolean);
    if (mappedCols.length === 0) continue;
    const hits = mappedCols.filter((col) => headerSet.has(normHeader(col))).length;
    const ratio = hits / mappedCols.length;
    if (hits >= 3 && ratio > bestPresetRatio) {
      bestPresetRatio = ratio;
      bestPreset = preset;
    }
  }

  // Score aliases for CDR vs IPDR
  const cdrMatch = buildMappingFromAliases(headers, CDR_ALIASES);
  const ipdrMatch = buildMappingFromAliases(headers, IPDR_ALIASES);

  // IPDR strong indicators: sourceIp, destIp, destPort, domain, bytesUp, bytesDown, protocol
  const ipdrStrongSignals = ['sourceIp', 'destIp', 'destPort', 'domain', 'bytesUp', 'bytesDown', 'totalBytes', 'protocol'].filter(
    (k) => Boolean(ipdrMatch.mapping[k])
  ).length;

  // CDR strong indicators: caller, callee
  const cdrStrongSignals = ['caller', 'callee'].filter((k) => Boolean(cdrMatch.mapping[k])).length;

  const detectedType: RecordType =
    ipdrStrongSignals >= 2 || (ipdrStrongSignals >= 1 && cdrStrongSignals < 2)
      ? 'ipdr'
      : 'cdr';

  if (bestPreset && bestPresetRatio >= 0.5 && bestPreset.recordType === detectedType) {
    // Remap preset columns to exact header casing from the uploaded file
    const resolvedMapping: Record<string, string> = {};
    for (const [field, presetCol] of Object.entries(bestPreset.mapping)) {
      const exact = headers.find((h) => normHeader(h) === normHeader(presetCol));
      if (exact) resolvedMapping[field] = exact;
    }
    // Fill any extra fields via aliases
    const aliasFallback = detectedType === 'cdr' ? cdrMatch.mapping : ipdrMatch.mapping;
    for (const [field, col] of Object.entries(aliasFallback)) {
      if (!resolvedMapping[field]) resolvedMapping[field] = col;
    }
    return {
      recordType: bestPreset.recordType,
      confidence: bestPresetRatio >= 0.75 ? 'high' : 'medium',
      matchedPresetId: bestPreset.id,
      mapping: resolvedMapping,
      separateDateColumn: bestPreset.separateDateColumn,
      separateTimeColumn: bestPreset.separateTimeColumn,
    };
  }

  const chosen = detectedType === 'ipdr' ? ipdrMatch : cdrMatch;
  return {
    recordType: detectedType,
    confidence: chosen.score >= 4 ? 'high' : chosen.score >= 2 ? 'medium' : 'low',
    matchedPresetId: detectedType === 'ipdr' ? 'standard-ipdr' : 'standard-cdr',
    mapping: chosen.mapping,
    separateDateColumn: chosen.separateDateColumn,
    separateTimeColumn: chosen.separateTimeColumn,
  };
}

export function applyPresetToHeaders(
  preset: ColumnMappingPreset,
  headers: string[]
): { mapping: Record<string, string>; separateDateColumn?: string; separateTimeColumn?: string } {
  const resolved: Record<string, string> = {};
  for (const [field, presetCol] of Object.entries(preset.mapping)) {
    const exact = headers.find((h) => normHeader(h) === normHeader(presetCol));
    if (exact) resolved[field] = exact;
  }
  const separateDateColumn = preset.separateDateColumn
    ? headers.find((h) => normHeader(h) === normHeader(preset.separateDateColumn!))
    : undefined;
  const separateTimeColumn = preset.separateTimeColumn
    ? headers.find((h) => normHeader(h) === normHeader(preset.separateTimeColumn!))
    : undefined;

  return { mapping: resolved, separateDateColumn, separateTimeColumn };
}
