import { formatMoney, reviewDraft, type Draft } from './receipts.ts';

export const SILOED_PREFIX = 'siloed:v1 ';
export const MAX_SILOED_METADATA_BYTES = 4096;
export const MAX_SILOED_SOURCE_LENGTH = 120;
export const MAX_SILOED_CATEGORY_LENGTH = 60;
export const MAX_SILOED_TOTAL_LENGTH = 64;
export const DEFAULT_SILOED_SOURCE = 'ResiBilis';
export const DEFAULT_SILOED_CATEGORY = 'receipt';

export interface SiloedMetadataInput {
  source?: string | null;
  date?: string | null;
  total?: string | number | null;
  category?: string | null;
}

export interface SiloedMetadataPayload {
  source: string;
  date?: string;
  total?: string | number;
  category: string;
}

const textEncoder = new TextEncoder();

function truncateSafely(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  let end = maxLength;
  const last = value.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return value.slice(0, end).trimEnd();
}

function sanitizeText(value: string | null | undefined, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return truncateSafely(cleaned, maxLength);
}

function isValidSiloedDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  if (year < 1900) return false;
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() + 1 === month && utc.getUTCDate() === day;
}

export function buildSiloedMetadata(input: SiloedMetadataInput = {}): string {
  const source = sanitizeText(input.source, MAX_SILOED_SOURCE_LENGTH) || DEFAULT_SILOED_SOURCE;
  const category = sanitizeText(input.category, MAX_SILOED_CATEGORY_LENGTH) || DEFAULT_SILOED_CATEGORY;
  const payload: SiloedMetadataPayload = { source, category };

  if (typeof input.date === 'string') {
    const trimmedDate = input.date.trim();
    if (isValidSiloedDate(trimmedDate)) payload.date = trimmedDate;
  }

  if (typeof input.total === 'number') {
    if (Number.isFinite(input.total)) payload.total = Object.is(input.total, -0) ? 0 : input.total;
  } else if (typeof input.total === 'string') {
    const cleanedTotal = sanitizeText(input.total, MAX_SILOED_TOTAL_LENGTH);
    if (cleanedTotal) payload.total = cleanedTotal;
  }

  const ordered: SiloedMetadataPayload = {
    source: payload.source,
    ...(payload.date !== undefined ? { date: payload.date } : {}),
    ...(payload.total !== undefined ? { total: payload.total } : {}),
    category: payload.category,
  };

  const encoded = `${SILOED_PREFIX}${JSON.stringify(ordered)}`;
  if (textEncoder.encode(encoded).byteLength > MAX_SILOED_METADATA_BYTES) {
    throw new RangeError(`Siloed metadata exceeds ${MAX_SILOED_METADATA_BYTES} UTF-8 bytes.`);
  }
  return encoded;
}

export function draftSiloedMetadata(draft: Draft, review = reviewDraft(draft)): string {
  const total = review.type === 'counter' && review.units.some(({ amountTotal }) => amountTotal !== undefined)
    ? formatMoney(review.amountTotal)
    : undefined;
  return buildSiloedMetadata({
    source: draft.details.company || draft.details.from,
    date: draft.details.date,
    total,
    category: DEFAULT_SILOED_CATEGORY,
  });
}
