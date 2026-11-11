function csvEscape(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Builds a CSV Blob in the browser - same conventions as the API's csvExport.ts (CRLF rows, UTF-8
 * BOM so Excel renders accents/ñ). For reports whose data is already loaded on screen. */
export function buildCsvBlob(header: string[], rows: Array<Array<string | number | null>>): Blob {
  const lines = [header, ...rows].map((row) => row.map((v) => csvEscape(v === null ? '' : String(v))).join(','));
  return new Blob(['﻿' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}
