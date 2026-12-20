import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CDRRecord, ImportedFileMeta } from '@/types/records';
import {
  computeOverviewStats,
  formatDuration,
  type EntityStat,
  type NumberTraceData,
  type OverviewStats,
  type PairStat,
} from './cdrAnalytics';
import {
  computeIpdrOverview,
  formatBytes,
  type CorrelationFinding,
  type EnrichedIPDRRecord,
  type UnifiedEvent,
} from './ipdrAnalytics';

function sanitizeFileSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'case';
}

export function exportCdrToExcel(
  records: CDRRecord[],
  caseName: string,
  suffix = 'cdr-export'
): void {
  const stats = computeOverviewStats(records);

  const summaryRows = [
    { Metric: 'Case Name', Value: caseName },
    { Metric: 'Exported At', Value: new Date().toLocaleString() },
    { Metric: 'Total Records', Value: stats.totalRecords },
    { Metric: 'Voice Calls', Value: stats.totalCalls },
    { Metric: 'SMS Messages', Value: stats.totalSms },
    { Metric: 'Total Duration', Value: formatDuration(stats.totalDurationSec) },
    { Metric: 'Average Call Duration', Value: formatDuration(stats.avgCallDurationSec) },
    { Metric: 'Unique Numbers', Value: stats.uniqueNumbers },
    { Metric: 'Active IMEIs', Value: stats.activeDevices },
    { Metric: 'Roaming Records', Value: `${stats.roamingCount} (${stats.roamingPct}%)` },
  ];

  const recordRows = records.map((r) => ({
    Caller: r.caller,
    Callee: r.callee,
    Timestamp: r.timestampIso,
    'Duration (s)': r.duration,
    Type: r.type,
    Direction: r.direction,
    IMEI: r.imei ?? '',
    IMSI: r.imsi ?? '',
    'Service Provider': r.serviceProvider ?? '',
    'Cell ID': r.cellId ?? '',
    'LAC ID': r.lacId ?? '',
    Sector: r.cellSector ?? '',
    Latitude: r.latitude ?? '',
    Longitude: r.longitude ?? '',
    Location: r.location ?? '',
    Roaming: r.roaming === undefined ? '' : r.roaming ? 'Yes' : 'No',
  }));

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  const wsRecords = XLSX.utils.json_to_sheet(recordRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');
  XLSX.utils.book_append_sheet(wb, wsRecords, 'CDR_Records');
  XLSX.writeFile(wb, `${sanitizeFileSlug(caseName)}-${suffix}.xlsx`);
}

function addPdfHeader(doc: jsPDF, title: string, subtitle: string) {
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(title, 14, 13);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 184);
  doc.text(subtitle, 14, 21);
  doc.setTextColor(15, 23, 42);
}

export function exportCaseSummaryPdf(
  caseName: string,
  stats: OverviewStats,
  topEntities: EntityStat[],
  topPairs: PairStat[],
  sampleRecords: CDRRecord[] = [],
  aiNarrative?: string,
  evidenceFiles?: ImportedFileMeta[]
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dateRange =
    stats.firstTimestamp && stats.lastTimestamp
      ? `${new Date(stats.firstTimestamp).toLocaleString()} — ${new Date(
          stats.lastTimestamp
        ).toLocaleString()}`
      : 'N/A';

  addPdfHeader(
    doc,
    `CDR Investigation Summary: ${caseName}`,
    `Generated ${new Date().toLocaleString()} | Period: ${dateRange}`
  );

  autoTable(doc, {
    startY: 35,
    head: [['Key Metric', 'Value', 'Key Metric', 'Value']],
    body: [
      ['Total Records', String(stats.totalRecords), 'Unique Numbers', String(stats.uniqueNumbers)],
      [
        'Voice Calls',
        `${stats.totalCalls} (${stats.incomingCalls} in / ${stats.outgoingCalls} out / ${stats.missedCalls} missed)`,
        'SMS Messages',
        String(stats.totalSms),
      ],
      [
        'Total Call Duration',
        formatDuration(stats.totalDurationSec),
        'Average Call Duration',
        formatDuration(stats.avgCallDurationSec),
      ],
      [
        'Active Devices (IMEI)',
        String(stats.activeDevices),
        'Mapped Coordinates',
        `${stats.mappedRecords} (${stats.uniqueLocations} sites)`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [2, 132, 199] },
    styles: { fontSize: 8.5 },
  });

  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  if (aiNarrative && aiNarrative.trim()) {
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('AI Investigation Narrative', 14, y);
    y += 5;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    const wrapped = doc.splitTextToSize(aiNarrative.trim(), 182) as string[];
    const pageHeight = doc.internal.pageSize.getHeight();
    for (const line of wrapped) {
      if (y > pageHeight - 18) {
        doc.addPage('a4', 'portrait');
        y = 18;
      }
      doc.text(line, 14, y);
      y += 4.5;
    }
    y += 5;
    if (y > pageHeight - 45) {
      doc.addPage('a4', 'portrait');
      y = 18;
    }
  }

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Top Active Numbers', 14, y);
  autoTable(doc, {
    startY: y + 3,
    head: [['Number', 'Total', 'Calls', 'SMS', 'Duration', 'Contacts', 'IMEIs']],
    body: topEntities.slice(0, 10).map((e) => [
      e.number,
      String(e.totalInteractions),
      String(e.calls),
      String(e.sms),
      formatDuration(e.totalDurationSec),
      String(e.uniqueContacts),
      String(e.imeis.length || '-'),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42] },
    styles: { fontSize: 8 },
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Top Communication Pairs', 14, y);
  autoTable(doc, {
    startY: y + 3,
    head: [['Party A', 'Party B', 'Interactions', 'Calls', 'SMS', 'Duration', 'Strength']],
    body: topPairs.slice(0, 10).map((p) => [
      p.source,
      p.target,
      String(p.totalInteractions),
      String(p.calls),
      String(p.sms),
      formatDuration(p.totalDurationSec),
      p.strength,
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42] },
    styles: { fontSize: 8 },
  });

  if (sampleRecords.length > 0) {
    doc.addPage('a4', 'landscape');
    addPdfHeader(
      doc,
      `Sample CDR Log — ${caseName}`,
      `Showing first ${Math.min(sampleRecords.length, 50)} records`
    );
    autoTable(doc, {
      startY: 34,
      head: [['Caller', 'Callee', 'Timestamp', 'Duration', 'Type', 'Direction', 'IMEI', 'Location']],
      body: sampleRecords.slice(0, 50).map((r) => [
        r.caller,
        r.callee,
        r.timestampIso,
        formatDuration(r.duration),
        r.type,
        r.direction,
        r.imei ?? '-',
        r.location ?? r.cellId ?? '-',
      ]),
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [2, 132, 199] },
    });
  }

  if (evidenceFiles && evidenceFiles.length > 0) {
    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 40;
    const pageH = doc.internal.pageSize.getHeight();
    let hashY = lastY + 10;
    if (hashY > pageH - 45) {
      doc.addPage('a4', 'landscape');
      hashY = 20;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Chain-of-Custody & SHA-256 Evidence Hashes', 14, hashY);
    autoTable(doc, {
      startY: hashY + 3,
      head: [['Evidence File', 'Type', 'Rows', 'Imported At', 'SHA-256 Digest']],
      body: evidenceFiles.map((f) => [
        f.name,
        f.recordType.toUpperCase(),
        String(f.rowCount),
        new Date(f.importedAt).toLocaleString(),
        f.sha256 ?? 'Not hashed',
      ]),
      styles: { fontSize: 7, font: 'courier' },
      headStyles: { fillColor: [15, 23, 42] },
    });
  }

  doc.save(`${sanitizeFileSlug(caseName)}-summary-report.pdf`);
}

export function exportNumberTracePdf(caseName: string, trace: NumberTraceData): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  addPdfHeader(
    doc,
    `Number Focus Report: ${trace.number}`,
    `Case: ${caseName} | Generated ${new Date().toLocaleString()}`
  );

  autoTable(doc, {
    startY: 35,
    head: [['Metric', 'Value', 'Metric', 'Value']],
    body: [
      ['Target Number', trace.number, 'Total Interactions', String(trace.totalInteractions)],
      ['Voice Calls', String(trace.calls), 'SMS Messages', String(trace.sms)],
      ['Incoming / Outgoing / Missed', `${trace.incoming} / ${trace.outgoing} / ${trace.missed}`, 'Total Duration', formatDuration(trace.totalDurationSec)],
      ['Unique Contacts', String(trace.uniqueContacts), 'Unique IMEIs', String(trace.imeis.length)],
      [
        'First Contact',
        trace.firstContact ? new Date(trace.firstContact).toLocaleString() : 'N/A',
        'Last Contact',
        trace.lastContact ? new Date(trace.lastContact).toLocaleString() : 'N/A',
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [2, 132, 199] },
    styles: { fontSize: 8.5 },
  });

  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  if (trace.imeis.length > 0) {
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Associated Devices (IMEI)', 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [['IMEI', 'Records', 'First Seen', 'Last Seen']],
      body: trace.imeis.map((d) => [
        d.value,
        String(d.count),
        new Date(d.firstSeen).toLocaleString(),
        new Date(d.lastSeen).toLocaleString(),
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 23, 42] },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Direct Contacts', 14, y);
  autoTable(doc, {
    startY: y + 3,
    head: [['Contact', 'Total', 'Calls', 'SMS', 'In / Out / Missed', 'Duration']],
    body: trace.contacts.slice(0, 25).map((c) => [
      c.contact,
      String(c.totalInteractions),
      String(c.calls),
      String(c.sms),
      `${c.incoming} / ${c.outgoing} / ${c.missed}`,
      formatDuration(c.totalDurationSec),
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [15, 23, 42] },
  });

  doc.addPage('a4', 'landscape');
  addPdfHeader(
    doc,
    `Communication Timeline: ${trace.number}`,
    `Showing up to 150 chronological events`
  );
  autoTable(doc, {
    startY: 34,
    head: [['Timestamp', 'Caller', 'Callee', 'Type', 'Direction', 'Duration', 'Cell / Location', 'IMEI']],
    body: trace.timeline.slice(0, 150).map((r) => [
      r.timestampIso,
      r.caller,
      r.callee,
      r.type,
      r.direction,
      formatDuration(r.duration),
      r.location || r.cellId || '-',
      r.imei ?? '-',
    ]),
    styles: { fontSize: 7.5 },
    headStyles: { fillColor: [2, 132, 199] },
  });

  doc.save(`${sanitizeFileSlug(caseName)}-trace-${sanitizeFileSlug(trace.number)}.pdf`);
}

export function exportFilteredRecordsPdf(caseName: string, records: CDRRecord[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const capped = records.slice(0, 500);
  addPdfHeader(
    doc,
    `CDR Records Export — ${caseName}`,
    `Exported ${capped.length} of ${records.length} filtered records | ${new Date().toLocaleString()}`
  );
  autoTable(doc, {
    startY: 34,
    head: [['Timestamp', 'Caller', 'Callee', 'Dur', 'Type', 'Direction', 'Provider', 'IMEI', 'Cell ID', 'Location']],
    body: capped.map((r) => [
      r.timestampIso,
      r.caller,
      r.callee,
      formatDuration(r.duration),
      r.type,
      r.direction,
      r.serviceProvider ?? '-',
      r.imei ?? '-',
      r.cellId ?? '-',
      r.location ?? '-',
    ]),
    styles: { fontSize: 7.5 },
    headStyles: { fillColor: [2, 132, 199] },
  });
  doc.save(`${sanitizeFileSlug(caseName)}-filtered-records.pdf`);
}

export function exportIpdrToExcel(
  records: EnrichedIPDRRecord[],
  caseName: string
): void {
  const stats = computeIpdrOverview(records);

  const summaryRows = [
    { Metric: 'Case Name', Value: caseName },
    { Metric: 'Exported At', Value: new Date().toLocaleString() },
    { Metric: 'Total IPDR Sessions', Value: stats.totalSessions },
    { Metric: 'Total Data Volume', Value: formatBytes(stats.totalBytes) },
    { Metric: 'Total Uplink', Value: formatBytes(stats.totalBytesUp) },
    { Metric: 'Total Downlink', Value: formatBytes(stats.totalBytesDown) },
    { Metric: 'Unique Subscribers', Value: stats.uniqueSubscribers },
    { Metric: 'Unique Destination IPs', Value: stats.uniqueDestIps },
    { Metric: 'Identified Apps', Value: stats.identifiedApps },
    { Metric: 'Messaging Sessions', Value: stats.messagingSessions },
    { Metric: 'VPN / Privacy Sessions', Value: stats.vpnSessions },
  ];

  const sessionRows = records.map((r) => ({
    MSISDN: r.msisdn,
    'Start Time': r.startTimeIso,
    'Duration (s)': r.duration,
    'Detected App': r.appName,
    Category: r.appCategory,
    'Source IP': r.sourceIp ?? '',
    'Source Port': r.sourcePort ?? '',
    'Dest IP': r.destIp ?? '',
    'Dest Port': r.destPort ?? '',
    Protocol: r.protocol ?? '',
    Domain: r.domain ?? '',
    'Bytes Up': r.bytesUp ?? '',
    'Bytes Down': r.bytesDown ?? '',
    'Total Bytes': r.totalBytes ?? '',
    IMEI: r.imei ?? '',
    'Cell ID': r.cellId ?? '',
    Location: r.location ?? '',
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'IPDR_Summary');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sessionRows), 'IPDR_Sessions');
  XLSX.writeFile(wb, `${sanitizeFileSlug(caseName)}-ipdr-export.xlsx`);
}

export function exportUnifiedTimelinePdf(
  caseName: string,
  targetNumber: string,
  events: UnifiedEvent[],
  correlations: CorrelationFinding[]
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  addPdfHeader(
    doc,
    `Unified CDR + IPDR Timeline: ${targetNumber}`,
    `Case: ${caseName} | ${events.length} total events | ${correlations.length} correlated windows`
  );

  let startY = 34;

  if (correlations.length > 0) {
    autoTable(doc, {
      startY,
      head: [['CDR Time', 'CDR Event', 'IPDR Time', 'App / IPDR Event', 'Delta (min)']],
      body: correlations.slice(0, 15).map((c) => [
        c.cdrTimeIso,
        c.cdrSummary,
        c.ipdrTimeIso,
        c.ipdrSummary,
        `${c.deltaMinutes}m`,
      ]),
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [217, 119, 6] },
    });
    startY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  autoTable(doc, {
    startY,
    head: [['Timestamp', 'Source', 'Category', 'Details', 'Dur / Volume', 'IMEI', 'Location']],
    body: events.slice(0, 300).map((e) => [
      e.timestampIso,
      e.source.toUpperCase() + (e.linkedViaImei ? ' (IMEI)' : ''),
      e.categoryLabel,
      e.title,
      e.source === 'cdr' ? formatDuration(e.durationSec) : formatBytes(e.bytes),
      e.imei ?? '-',
      e.location || e.cellId || '-',
    ]),
    styles: { fontSize: 7.5 },
    headStyles: { fillColor: [2, 132, 199] },
  });

  doc.save(`${sanitizeFileSlug(caseName)}-unified-${sanitizeFileSlug(targetNumber)}.pdf`);
}
