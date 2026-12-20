import type {
  AuditLogEntry,
  CaseRecord,
  CDRRecord,
  IPDRRecord,
} from '@/types/records';
import { formatDuration, isValidCoordinate, type EntityStat, type PairStat } from './cdrAnalytics';
import type { NodeCentrality } from './graphAnalytics';
import type { CoLocationEvent } from './geoForensics';

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'case';
}

function xmlEscape(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function downloadFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports geolocated CDR records, chronological movement trail, and Co-Location meetings
 * as OGC KML 2.2 compatible with Google Earth Pro and QGIS.
 */
export function exportMapToKml(
  caseName: string,
  records: CDRRecord[],
  coLocations: CoLocationEvent[],
  routeTitle = 'Chronological Movement Trail'
): void {
  const geo = records
    .filter((r) => isValidCoordinate(r.latitude, r.longitude))
    .sort((a, b) => a.timestamp - b.timestamp);

  const eventPlacemarks = geo
    .slice(0, 2000)
    .map(
      (r, idx) => `    <Placemark>
      <name>${xmlEscape(`${idx + 1}. ${r.location || r.cellId || 'Cell Site'}`)}</name>
      <TimeStamp><when>${xmlEscape(new Date(r.timestamp).toISOString())}</when></TimeStamp>
      <description>${xmlEscape(
        `Caller: ${r.caller} | Callee: ${r.callee} | Type: ${r.type} (${r.direction}) | Duration: ${formatDuration(
          r.duration
        )} | IMEI: ${r.imei ?? '-'} | Cell: ${r.cellId ?? '-'}`
      )}</description>
      <Point><coordinates>${r.longitude},${r.latitude},0</coordinates></Point>
    </Placemark>`
    )
    .join('\n');

  const trailPlacemark =
    geo.length >= 2
      ? `  <Folder>
    <name>${xmlEscape(routeTitle)}</name>
    <Placemark>
      <name>${xmlEscape(`${caseName} Trail (${geo.length} points)`)}</name>
      <Style>
        <LineStyle><color>ffeb9e02</color><width>3</width></LineStyle>
      </Style>
      <LineString>
        <tessellate>1</tessellate>
        <coordinates>${geo.map((r) => `${r.longitude},${r.latitude},0`).join(' ')}</coordinates>
      </LineString>
    </Placemark>
  </Folder>`
      : '';

  const coLocPlacemarks = coLocations
    .map(
      (c) => `    <Placemark>
      <name>${xmlEscape(`Meeting: ${c.numberA} & ${c.numberB}`)}</name>
      <TimeStamp><when>${xmlEscape(new Date(c.timestamp).toISOString())}</when></TimeStamp>
      <description>${xmlEscape(
        `Location: ${c.location} | Distance: ${c.distanceMeters}m | Time Gap: ${
          c.timeDeltaMin
        }m | Direct Call History: ${c.hasDirectCallHistory ? 'Yes' : 'NO (Covert Co-Location)'}`
      )}</description>
      <Point><coordinates>${c.longitude},${c.latitude},0</coordinates></Point>
    </Placemark>`
    )
    .join('\n');

  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
  <name>${xmlEscape(`CDR Geospatial Export - ${caseName}`)}</name>
  <Folder>
    <name>CDR Cell-Tower Events (${geo.length})</name>
${eventPlacemarks}
  </Folder>
${trailPlacemark}
  <Folder>
    <name>Co-Location Physical Meetings (${coLocations.length})</name>
${coLocPlacemarks}
  </Folder>
</Document>
</kml>`;

  downloadFile(kml, `${slugify(caseName)}-geospatial.kml`, 'application/vnd.google-earth.kml+xml');
}

/**
 * Exports geolocated CDR events, route trail, and co-locations as RFC 7946 GeoJSON.
 */
export function exportMapToGeoJson(
  caseName: string,
  records: CDRRecord[],
  coLocations: CoLocationEvent[]
): void {
  const geo = records
    .filter((r) => isValidCoordinate(r.latitude, r.longitude))
    .sort((a, b) => a.timestamp - b.timestamp);

  const features: Array<Record<string, unknown>> = geo.slice(0, 2000).map((r) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [r.longitude!, r.latitude!],
    },
    properties: {
      featureType: 'cdr_event',
      caller: r.caller,
      callee: r.callee,
      timestamp: r.timestampIso,
      type: r.type,
      direction: r.direction,
      durationSec: r.duration,
      imei: r.imei ?? null,
      cellId: r.cellId ?? null,
      location: r.location ?? null,
    },
  }));

  if (geo.length >= 2) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: geo.map((r) => [r.longitude!, r.latitude!]),
      },
      properties: {
        featureType: 'movement_trail',
        pointCount: geo.length,
      },
    });
  }

  for (const c of coLocations) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [c.longitude, c.latitude],
      },
      properties: {
        featureType: 'colocation_meeting',
        numberA: c.numberA,
        numberB: c.numberB,
        timestamp: c.timestampIso,
        distanceMeters: c.distanceMeters,
        timeDeltaMin: c.timeDeltaMin,
        location: c.location,
        hasDirectCallHistory: c.hasDirectCallHistory,
      },
    });
  }

  const collection = {
    type: 'FeatureCollection',
    name: caseName,
    generatedAt: new Date().toISOString(),
    features,
  };

  downloadFile(
    JSON.stringify(collection, null, 2),
    `${slugify(caseName)}-geospatial.geojson`,
    'application/geo+json'
  );
}

/**
 * Exports the CDR communication network with SNA Centrality & Community attributes
 * in GraphML 1.0 format for Gephi and Maltego.
 */
export function exportNetworkToGraphMl(
  caseName: string,
  entities: EntityStat[],
  pairs: PairStat[],
  nodeMap: Map<string, NodeCentrality>
): void {
  const nodeXml = entities
    .map((e) => {
      const m = nodeMap.get(e.number);
      return `    <node id="${xmlEscape(e.number)}">
      <data key="n_label">${xmlEscape(e.number)}</data>
      <data key="n_role">${xmlEscape(m?.role ?? 'Active Member')}</data>
      <data key="n_community">${m?.communityId ?? 0}</data>
      <data key="n_degree">${m?.degree ?? e.uniqueContacts}</data>
      <data key="n_weighted">${m?.weightedDegree ?? e.totalInteractions}</data>
      <data key="n_betweenness">${m?.betweenness ?? 0}</data>
      <data key="n_closeness">${m?.closeness ?? 0}</data>
      <data key="n_calls">${e.calls}</data>
      <data key="n_sms">${e.sms}</data>
    </node>`;
    })
    .join('\n');

  const edgeXml = pairs
    .map(
      (p, idx) => `    <edge id="e${idx}" source="${xmlEscape(p.source)}" target="${xmlEscape(
        p.target
      )}">
      <data key="e_weight">${p.totalInteractions}</data>
      <data key="e_calls">${p.calls}</data>
      <data key="e_sms">${p.sms}</data>
      <data key="e_duration">${p.totalDurationSec}</data>
      <data key="e_strength">${xmlEscape(p.strength)}</data>
    </edge>`
    )
    .join('\n');

  const graphml = `<?xml version="1.0" encoding="UTF-8"?>
<graphml xmlns="http://graphml.graphdrawing.org/xmlns"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://graphml.graphdrawing.org/xmlns http://graphml.graphdrawing.org/xmlns/1.0/graphml.xsd">
  <key id="n_label" for="node" attr.name="label" attr.type="string"/>
  <key id="n_role" for="node" attr.name="role" attr.type="string"/>
  <key id="n_community" for="node" attr.name="communityId" attr.type="int"/>
  <key id="n_degree" for="node" attr.name="degree" attr.type="int"/>
  <key id="n_weighted" for="node" attr.name="weightedDegree" attr.type="int"/>
  <key id="n_betweenness" for="node" attr.name="betweenness" attr.type="double"/>
  <key id="n_closeness" for="node" attr.name="closeness" attr.type="double"/>
  <key id="n_calls" for="node" attr.name="calls" attr.type="int"/>
  <key id="n_sms" for="node" attr.name="sms" attr.type="int"/>
  <key id="e_weight" for="edge" attr.name="weight" attr.type="int"/>
  <key id="e_calls" for="edge" attr.name="calls" attr.type="int"/>
  <key id="e_sms" for="edge" attr.name="sms" attr.type="int"/>
  <key id="e_duration" for="edge" attr.name="durationSec" attr.type="int"/>
  <key id="e_strength" for="edge" attr.name="strength" attr.type="string"/>
  <graph id="${xmlEscape(caseName)}" edgedefault="undirected">
${nodeXml}
${edgeXml}
  </graph>
</graphml>`;

  downloadFile(graphml, `${slugify(caseName)}-network.graphml`, 'application/graphml+xml');
}

export interface UcoValidationResult {
  valid: boolean;
  totalObjects: number;
  uniqueIds: number;
  exportedCdrCount: number;
  exportedIpdrCount: number;
  errors: string[];
}

const REQUIRED_UCO_CONTEXT_KEYS = [
  'case-investigation',
  'uco-core',
  'uco-observable',
  'uco-action',
  'uco-types',
];

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

/**
 * Validates structural and semantic compliance of an exported CASE / UCO JSON-LD bundle
 * (@context namespaces, unique @id URIs, valid @type classes, SHA-256 hex digests, and ISO-8601 timestamps).
 */
export function validateUcoJsonLdBundle(bundle: {
  '@context'?: Record<string, string>;
  '@graph'?: Array<Record<string, unknown>>;
}): UcoValidationResult {
  const errors: string[] = [];
  const ctx = bundle['@context'];
  if (!ctx || typeof ctx !== 'object') {
    errors.push('Missing @context namespace map.');
  } else {
    for (const key of REQUIRED_UCO_CONTEXT_KEYS) {
      if (typeof ctx[key] !== 'string' || !ctx[key].startsWith('https://')) {
        errors.push(`Invalid or missing @context URI for "${key}".`);
      }
    }
  }

  const graph = bundle['@graph'];
  if (!Array.isArray(graph) || graph.length === 0) {
    errors.push('@graph must be a non-empty array of UCO/CASE objects.');
    return {
      valid: false,
      totalObjects: 0,
      uniqueIds: 0,
      exportedCdrCount: 0,
      exportedIpdrCount: 0,
      errors,
    };
  }

  const seenIds = new Set<string>();
  let exportedCdrCount = 0;
  let exportedIpdrCount = 0;

  for (let i = 0; i < graph.length; i++) {
    const obj = graph[i];
    const id = obj['@id'];
    const type = obj['@type'];

    if (typeof id !== 'string' || !id.startsWith('urn:')) {
      errors.push(`Object[${i}] has invalid @id: ${String(id)}`);
    } else if (seenIds.has(id)) {
      errors.push(`Duplicate @id detected: ${id}`);
    } else {
      seenIds.add(id);
    }

    if (typeof type !== 'string' || !type.includes(':')) {
      errors.push(`Object[${i}] (${String(id)}) missing namespaced @type.`);
    } else if (type === 'uco-observable:PhoneCall' || type === 'uco-observable:SMSMessage') {
      exportedCdrCount++;
    } else if (type === 'uco-observable:NetworkConnection') {
      exportedIpdrCount++;
    }

    for (const timeField of [
      'uco-core:objectCreatedTime',
      'uco-core:modifiedTime',
      'uco-action:startTime',
      'uco-observable:startTime',
    ]) {
      if (timeField in obj && obj[timeField] !== undefined) {
        const ts = obj[timeField];
        if (typeof ts !== 'string' || Number.isNaN(Date.parse(ts))) {
          errors.push(`Object "${String(id)}" has invalid ISO timestamp in ${timeField}.`);
        }
      }
    }

    const facets = obj['uco-core:hasFacet'];
    if (Array.isArray(facets)) {
      for (const facet of facets) {
        const hashObj = (facet as Record<string, unknown>)['uco-observable:hash'] as
          | Record<string, unknown>
          | undefined;
        if (hashObj && typeof hashObj['uco-types:hashValue'] === 'string') {
          if (!SHA256_HEX_RE.test(hashObj['uco-types:hashValue'])) {
            errors.push(`Object "${String(id)}" contains malformed SHA-256 digest.`);
          }
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    totalObjects: graph.length,
    uniqueIds: seenIds.size,
    exportedCdrCount,
    exportedIpdrCount,
    errors,
  };
}

/**
 * Exports investigation metadata, SHA-256 evidence files, hash-chained audit logs,
 * and all telecom observables in validated CASE / UCO JSON-LD standard format.
 */
export function exportCaseToUcoJsonLd(
  caseRecord: CaseRecord,
  cdrRecords: CDRRecord[],
  ipdrRecords: IPDRRecord[],
  auditLogs: AuditLogEntry[]
): UcoValidationResult {
  const graphObjects: Array<Record<string, unknown>> = [];

  graphObjects.push({
    '@id': `urn:case:investigation:${caseRecord.id}`,
    '@type': 'case-investigation:Investigation',
    'uco-core:name': caseRecord.name,
    'uco-core:description': caseRecord.description ?? 'Telecom CDR/IPDR Forensic Investigation',
    'uco-core:objectCreatedTime': new Date(caseRecord.createdAt).toISOString(),
    'uco-core:modifiedTime': new Date(caseRecord.updatedAt).toISOString(),
  });

  for (const f of caseRecord.files) {
    graphObjects.push({
      '@id': `urn:uco:file:${f.id}`,
      '@type': 'uco-observable:File',
      'uco-core:name': f.name,
      'uco-observable:sizeInBytes': f.size,
      'uco-core:description': `${f.recordType.toUpperCase()} evidence (${f.rowCount} rows)`,
      'uco-core:hasFacet': [
        {
          '@type': 'uco-observable:ContentDataFacet',
          'uco-observable:hash': f.sha256
            ? {
                '@type': 'uco-types:Hash',
                'uco-types:hashMethod': 'SHA256',
                'uco-types:hashValue': f.sha256,
              }
            : undefined,
        },
      ],
    });
  }

  for (const [idx, log] of auditLogs.entries()) {
    graphObjects.push({
      '@id': `urn:case:action:${log.id ?? idx}:${log.entryHash}`,
      '@type': 'case-investigation:InvestigativeAction',
      'uco-core:name': log.action,
      'uco-core:description': log.details,
      'uco-action:performer': log.actor,
      'uco-action:startTime': new Date(log.timestamp).toISOString(),
      'uco-core:tag': [`prevHash:${log.prevHash}`, `entryHash:${log.entryHash}`],
    });
  }

  for (const [idx, c] of cdrRecords.entries()) {
    const startIso = Number.isFinite(c.timestamp)
      ? new Date(c.timestamp).toISOString()
      : new Date(0).toISOString();
    graphObjects.push({
      '@id': `urn:uco:cdr:${c.id ?? idx}`,
      '@type':
        c.type === 'sms' ? 'uco-observable:SMSMessage' : 'uco-observable:PhoneCall',
      'uco-observable:from': c.caller,
      'uco-observable:to': c.callee,
      'uco-observable:startTime': startIso,
      'uco-observable:duration': c.duration,
      'uco-observable:direction': c.direction,
      'uco-core:tag': [
        c.evidenceRef ? `evidenceRef:${c.evidenceRef}` : null,
        c.imei ? `imei:${c.imei}` : null,
        c.cellId ? `cellId:${c.cellId}` : null,
        c.location ? `location:${c.location}` : null,
      ].filter(Boolean),
    });
  }

  for (const [idx, ip] of ipdrRecords.entries()) {
    const startIso = Number.isFinite(ip.startTime)
      ? new Date(ip.startTime).toISOString()
      : new Date(0).toISOString();
    graphObjects.push({
      '@id': `urn:uco:ipdr:${ip.id ?? idx}`,
      '@type': 'uco-observable:NetworkConnection',
      'uco-observable:sourceAddress': ip.sourceIp ?? ip.msisdn,
      'uco-observable:sourcePort': ip.sourcePort ?? null,
      'uco-observable:destinationAddress': ip.destIp ?? null,
      'uco-observable:destinationPort': ip.destPort ?? null,
      'uco-observable:protocols': ip.protocol ? [ip.protocol] : [],
      'uco-observable:startTime': startIso,
      'uco-observable:byteCount': ip.totalBytes ?? null,
      'uco-core:tag': [
        ip.evidenceRef ? `evidenceRef:${ip.evidenceRef}` : null,
        `msisdn:${ip.msisdn}`,
        ip.domain ? `domain:${ip.domain}` : null,
        ip.imei ? `imei:${ip.imei}` : null,
        ip.originalStartTimeIso ? `originalStartTime:${ip.originalStartTimeIso}` : null,
      ].filter(Boolean),
    });
  }

  const bundle = {
    '@context': {
      'case-investigation': 'https://ontology.caseontology.org/case/investigation/',
      'uco-core': 'https://ontology.unifiedcyberontology.org/uco/core/',
      'uco-observable': 'https://ontology.unifiedcyberontology.org/uco/observable/',
      'uco-action': 'https://ontology.unifiedcyberontology.org/uco/action/',
      'uco-types': 'https://ontology.unifiedcyberontology.org/uco/types/',
    },
    '@graph': graphObjects,
  };

  const validation = validateUcoJsonLdBundle(bundle);

  downloadFile(
    JSON.stringify(bundle, null, 2),
    `${slugify(caseRecord.name)}-case-uco.jsonld`,
    'application/ld+json'
  );

  return validation;
}
