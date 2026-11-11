import type { ColumnFormat } from '../config/entityColumns';
import { subsidiaryLabel } from '../config/subsidiaries';
import { currencyIsoCode } from '../config/currencies';
import { contractStatusLabel, partidaStatusLabel, vendorTransactionTypeLabel } from '../config/labels';

// Fallback only for values with no known NetSuite currency id attached - this account mixes
// MXN/USD/EUR/COP/ARS/PEN/BRL, so this must never be presented as an assumption of USD.
const fallbackCurrencyFormatter = new Intl.NumberFormat('es-MX', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const currencyFormatterCache = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(isoCode: string): Intl.NumberFormat {
  let formatter = currencyFormatterCache.get(isoCode);
  if (!formatter) {
    formatter = new Intl.NumberFormat('es-MX', { style: 'currency', currency: isoCode, maximumFractionDigits: 2 });
    currencyFormatterCache.set(isoCode, formatter);
  }
  return formatter;
}

const dateFormatter = new Intl.DateTimeFormat('es-MX', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dateTimeFormatter = new Intl.DateTimeFormat('es-MX', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

// NetSuite text-date fields (e.g. custrecord_cryo_finicio) come back as "DD/MM/YYYY", which
// JS's native Date parser treats ambiguously as MM/DD/YYYY - parse this shape explicitly before
// falling back to native parsing, or day/month get silently swapped for any day <= 12.
const DDMMYYYY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  const str = String(value).trim();
  const match = DDMMYYYY.exec(str);
  if (match) {
    const [, day, month, year] = match;
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(str);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isTruthy(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === 'true' || normalized === 't' || normalized === '1' || normalized === 'yes';
  }
  return Boolean(value);
}

/** `currencyId` is the NetSuite currency internal id (e.g. contract's custrecord_cryo_moneda) -
 * without it, falls back to a plain number with no currency symbol rather than guessing USD. */
export function formatCurrency(value: unknown, currencyId?: string | null): string {
  if (value === null || value === undefined || value === '') return '—';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(numeric)) return String(value);

  const isoCode = currencyIsoCode(currencyId);
  if (!isoCode) return fallbackCurrencyFormatter.format(numeric);
  return getCurrencyFormatter(isoCode).format(numeric);
}

export function formatDate(value: unknown): string {
  const date = toDate(value);
  return date ? dateFormatter.format(date) : '—';
}

export function formatDateTime(value: unknown): string {
  const date = toDate(value);
  return date ? dateTimeFormatter.format(date) : '—';
}

const STORED_DATETIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;

/** For datetime columns whose DB value is ALREADY local (Mexico City) wall-clock time, e.g.
 * app_payments.created_at: the mssql driver ships it as "…Z", so formatDateTime would shift it by
 * the browser's UTC offset. This prints the stored digits as-is, same "DD/MM/YYYY, HH:mm" shape. */
export function formatStoredDateTime(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  const match = STORED_DATETIME.exec(value instanceof Date ? value.toISOString() : String(value));
  if (!match) return formatDateTime(value);
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year}, ${hour}:${minute}`;
}

export function formatBoolean(value: unknown, inverted = false): string {
  const truthy = isTruthy(value);
  const displayValue = inverted ? !truthy : truthy;
  return displayValue ? 'Sí' : 'No';
}

/** `currencyId` resolves a 'currency' column's sibling currency-id value (see EntityColumn.currencyColumn) - omit for formats that don't need it. */
export function formatCellValue(value: unknown, format?: ColumnFormat, currencyId?: string | null): string {
  switch (format) {
    case 'currency':
      return formatCurrency(value, currencyId);
    case 'date':
      return formatDate(value);
    case 'datetime':
      return formatDateTime(value);
    case 'boolean':
      return formatBoolean(value, false);
    case 'boolean-inverted':
      return formatBoolean(value, true);
    case 'subsidiary':
      return value === null || value === undefined || value === '' ? '—' : subsidiaryLabel(String(value));
    case 'partida-status':
      return value === null || value === undefined || value === '' ? '—' : partidaStatusLabel(String(value));
    case 'contract-status':
      return value === null || value === undefined || value === '' ? '—' : contractStatusLabel(String(value));
    case 'vendor-transaction-type':
      return value === null || value === undefined || value === '' ? '—' : vendorTransactionTypeLabel(String(value));
    default:
      if (value === null || value === undefined || value === '') return '—';
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
  }
}

/** Relative "hace X" label for the dashboard tiles' "last synced" line. */
export function formatRelativeTime(value: string | null): string {
  const date = toDate(value);
  if (!date) return 'Sin sincronizar aún';

  const diffMs = Date.now() - date.getTime();
  const diffSeconds = Math.round(diffMs / 1000);

  if (diffSeconds < 0) return 'hace un momento';
  if (diffSeconds < 60) return 'hace unos segundos';

  const diffMinutes = Math.round(diffSeconds / 60);
  if (diffMinutes < 60) return `hace ${diffMinutes} min`;

  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `hace ${diffHours} h`;

  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 30) return `hace ${diffDays} d`;

  const diffMonths = Math.round(diffDays / 30);
  if (diffMonths < 12) return `hace ${diffMonths} mes${diffMonths === 1 ? '' : 'es'}`;

  const diffYears = Math.round(diffMonths / 12);
  return `hace ${diffYears} año${diffYears === 1 ? '' : 's'}`;
}

/** Best-effort humanization of raw column keys (snake_case, custrecord_ prefixes) for the detail page. */
export function humanizeKey(key: string): string {
  let label = key;
  if (label.startsWith('custrecord_')) label = label.slice('custrecord_'.length);
  if (label.startsWith('cryo_')) label = label.slice('cryo_'.length);
  label = label.replace(/_dt$/, '');
  label = label.replace(/[_-]+/g, ' ').trim();
  if (!label) return key;
  return label
    .split(' ')
    .map((word) => (word.length > 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(' ');
}
