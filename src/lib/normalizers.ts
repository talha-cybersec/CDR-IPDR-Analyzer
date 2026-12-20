import type { CDRCommunicationType, CDRDirection } from '@/types/records';

/**
 * Normalizes a phone number string.
 * Strips spaces, dashes, and parentheses while preserving '+'.
 * Converts 0092... -> +92... and Pakistani 03XXXXXXXXX -> +923XXXXXXXXX.
 */
export function normalizePhoneNumber(val: unknown): string {
  if (val === null || val === undefined) return '';
  let str = String(val).trim();
  if (!str) return '';

  // Keep leading + if present, remove spaces, dashes, dots, parentheses
  const hasPlus = str.startsWith('+');
  str = str.replace(/[\s\-().]/g, '');
  if (hasPlus && !str.startsWith('+')) {
    str = `+${str}`;
  }

  // Handle scientific notation accidentally exported by Excel if numeric string was small
  // (Mostly strings come in fine, otherwise leave intact if non-digits exist)
  if (/^0092\d{10}$/.test(str)) {
    return `+92${str.slice(4)}`;
  }
  if (/^923\d{9}$/.test(str)) {
    return `+${str}`;
  }
  if (/^03\d{9}$/.test(str)) {
    return `+92${str.slice(1)}`;
  }
  if (/^3\d{9}$/.test(str)) {
    return `+92${str}`;
  }

  return str;
}

function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial <= 0) return null;
  // Excel epoch starts 1899-12-30 (accounting for 1900 leap year bug)
  const utcDays = Math.floor(serial - 25569);
  const fractionalDay = serial - Math.floor(serial);
  const utcMs = utcDays * 86400 * 1000 + Math.round(fractionalDay * 86400 * 1000);
  const date = new Date(utcMs);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatLocalIso(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Parses timestamps from ISO strings, YYYY-MM-DD HH:mm:ss, DD/MM/YYYY HH:mm:ss,
 * DD-MM-YYYY, separate Date + Time columns, or Excel serial numbers.
 */
export function parseTimestamp(
  val: unknown,
  timeVal?: unknown
): { epoch: number; iso: string } | null {
  if (val === null || val === undefined || val === '') return null;

  // Handle numeric Unix epoch (seconds >= 1e9 or ms >= 1e12) or Excel serial number
  if (typeof val === 'number') {
    if (val >= 1e12) {
      const d = new Date(val);
      return Number.isNaN(d.getTime()) ? null : { epoch: d.getTime(), iso: formatLocalIso(d) };
    }
    if (val >= 1e9 && val < 1e10) {
      const d = new Date(Math.round(val * 1000));
      return Number.isNaN(d.getTime()) ? null : { epoch: d.getTime(), iso: formatLocalIso(d) };
    }
    let combinedSerial = val;
    if (typeof timeVal === 'number' && timeVal >= 0 && timeVal < 1) {
      combinedSerial = Math.floor(val) + timeVal;
    }
    const date = excelSerialToDate(combinedSerial);
    if (!date) return null;
    // If timeVal is a string like "14:30:00", apply it
    if (typeof timeVal === 'string' && timeVal.trim()) {
      const timeMatch = timeVal.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?$/i);
      if (timeMatch) {
        let hours = Number(timeMatch[1]);
        const mins = Number(timeMatch[2]);
        const secs = Number(timeMatch[3] || 0);
        const meridiem = timeMatch[4]?.toUpperCase();
        if (meridiem === 'PM' && hours < 12) hours += 12;
        if (meridiem === 'AM' && hours === 12) hours = 0;
        date.setHours(hours, mins, secs, 0);
      }
    }
    return { epoch: date.getTime(), iso: formatLocalIso(date) };
  }

  let dateStr = String(val).trim();
  if (!dateStr) return null;

  // Handle stringified Unix epoch seconds (e.g. Zeek ts "1705310700.123") or milliseconds
  if (/^\d{10}(?:\.\d+)?$/.test(dateStr)) {
    const d = new Date(Math.round(Number(dateStr) * 1000));
    if (!Number.isNaN(d.getTime())) return { epoch: d.getTime(), iso: formatLocalIso(d) };
  }
  if (/^\d{13}$/.test(dateStr)) {
    const d = new Date(Number(dateStr));
    if (!Number.isNaN(d.getTime())) return { epoch: d.getTime(), iso: formatLocalIso(d) };
  }

  // Combine separate time string if provided
  if (timeVal !== null && timeVal !== undefined && String(timeVal).trim() !== '') {
    if (typeof timeVal === 'number' && timeVal >= 0 && timeVal < 1) {
      const totalSeconds = Math.round(timeVal * 86400);
      const hh = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
      const mm = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
      const ss = String(totalSeconds % 60).padStart(2, '0');
      dateStr = `${dateStr} ${hh}:${mm}:${ss}`;
    } else {
      dateStr = `${dateStr} ${String(timeVal).trim()}`;
    }
  }

  // Try DD/MM/YYYY or DD-MM-YYYY (common in Pakistani telco exports)
  const dmyMatch = dateStr.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i
  );
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    // Assume DD/MM/YYYY unless second > 12 (MM/DD/YYYY)
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    let hours = Number(dmyMatch[4] ?? 0);
    const mins = Number(dmyMatch[5] ?? 0);
    const secs = Number(dmyMatch[6] ?? 0);
    const meridiem = dmyMatch[7]?.toUpperCase();
    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;

    const parsed = new Date(year, month - 1, day, hours, mins, secs);
    if (!Number.isNaN(parsed.getTime())) {
      return { epoch: parsed.getTime(), iso: formatLocalIso(parsed) };
    }
  }

  // Try YYYY-MM-DD HH:mm:ss or YYYY/MM/DD HH:mm:ss or ISO
  const ymdMatch = dateStr.match(
    /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );
  if (ymdMatch && !dateStr.endsWith('Z')) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const hours = Number(ymdMatch[4] ?? 0);
    const mins = Number(ymdMatch[5] ?? 0);
    const secs = Number(ymdMatch[6] ?? 0);
    const parsed = new Date(year, month - 1, day, hours, mins, secs);
    if (!Number.isNaN(parsed.getTime())) {
      return { epoch: parsed.getTime(), iso: formatLocalIso(parsed) };
    }
  }

  // Fallback to native Date.parse
  const nativeEpoch = Date.parse(dateStr);
  if (!Number.isNaN(nativeEpoch)) {
    const d = new Date(nativeEpoch);
    return { epoch: nativeEpoch, iso: formatLocalIso(d) };
  }

  return null;
}

export function parseNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  const cleaned = String(val).replace(/,/g, '').trim();
  if (!cleaned) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

export function parseDurationSeconds(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  const str = String(val).trim();
  // Support HH:MM:SS or MM:SS
  const hmsMatch = str.match(/^(\d+):(\d{2}):(\d{2})$/);
  if (hmsMatch) {
    return Number(hmsMatch[1]) * 3600 + Number(hmsMatch[2]) * 60 + Number(hmsMatch[3]);
  }
  const msMatch = str.match(/^(\d+):(\d{2})$/);
  if (msMatch) {
    return Number(msMatch[1]) * 60 + Number(msMatch[2]);
  }
  const num = parseNumber(str);
  return num !== undefined ? Math.max(0, Math.round(num)) : 0;
}

export function parseBooleanFlag(val: unknown): boolean | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes', 'y', 'roaming', 'on'].includes(s)) return true;
  if (['false', '0', 'no', 'n', 'home', 'off'].includes(s)) return false;
  return undefined;
}

/**
 * Handles both formats:
 * - basic sample-cdr-data.csv where `type` contains "outgoing", "incoming", or "sms"
 * - enhanced-sample-cdr-data.csv where `type` is "voice"/"sms" and `direction` is "outgoing"/"incoming"/"missed"
 * - Pakistani telco labels like "MOC" (Mobile Originating Call), "MTC" (Mobile Terminating Call), "SMS-MO", "SMS-MT"
 */
export function normalizeCdrTypeAndDirection(
  typeVal?: string,
  dirVal?: string
): { type: CDRCommunicationType; direction: CDRDirection } {
  const t = (typeVal || '').trim().toLowerCase();
  const d = (dirVal || '').trim().toLowerCase();

  let type: CDRCommunicationType = 'voice';
  let direction: CDRDirection = 'unknown';

  // Determine type
  if (t.includes('sms') || t.includes('text') || t.includes('msg') || d.includes('sms')) {
    type = 'sms';
  } else if (t.includes('data') || t.includes('gprs') || t.includes('internet') || t.includes('4g') || t.includes('3g')) {
    type = 'data';
  } else if (
    t.includes('voice') ||
    t.includes('call') ||
    t.includes('moc') ||
    t.includes('mtc') ||
    t === 'incoming' ||
    t === 'outgoing' ||
    t === 'missed' ||
    t === ''
  ) {
    type = 'voice';
  } else {
    type = 'other';
  }

  // Determine direction (prefer explicit direction column, fallback to type column)
  const dirSource = d || t;
  if (
    dirSource.includes('out') ||
    dirSource.includes('moc') ||
    dirSource.includes('orig') ||
    dirSource.includes('mo') ||
    dirSource === 'sent'
  ) {
    direction = 'outgoing';
  } else if (
    dirSource.includes('in') ||
    dirSource.includes('mtc') ||
    dirSource.includes('term') ||
    dirSource.includes('mt') ||
    dirSource === 'received'
  ) {
    direction = 'incoming';
  } else if (dirSource.includes('miss') || dirSource.includes('unanswered')) {
    direction = 'missed';
  }

  return { type, direction };
}

export function cleanString(val: unknown): string | undefined {
  if (val === null || val === undefined) return undefined;
  const str = String(val).trim();
  return str === '' ? undefined : str;
}
