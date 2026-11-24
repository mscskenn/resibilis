import { createHash, randomUUID } from 'node:crypto';
import { formatMoney, formatQuantity, normalizeMoney, reviewDraft, type Draft, type ReceiptHistoryFilters, type ReceiptType } from '../receipts.ts';
import { PdfLayoutError, prepareReceiptPdf, receiptTemplateVersion } from './receipt-pdf.ts';

export interface ReceiptConnection {
  query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: Row[] }>;
}

export interface ReceiptDatabase extends ReceiptConnection {
  transaction<T>(run: (connection: ReceiptConnection) => Promise<T>): Promise<T>;
}

export type ReceiptExport = {
  id: string;
  type: ReceiptType;
  receiptDate: string;
  company: string;
  savedAt: string;
  filename: string;
  checksum: string;
  templateVersion: string;
  pageCount: number;
  receiptNumbers: string[];
};

type StoredExport = ReceiptExport & { inputChecksum: string };

const exportColumns = `e.id, e.receipt_type AS type, to_char(e.receipt_date, 'YYYY-MM-DD') AS "receiptDate",
  e.company, to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "savedAt",
  e.filename, e.checksum, e.template_version AS "templateVersion", e.page_count AS "pageCount",
  array_agg(r.receipt_number ORDER BY r.position) AS "receiptNumbers"`;
const maxSequence = 9_223_372_036_854_775_807n;
const maxPdfBytes = 4 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function checksum(value: string | Uint8Array) {
  return createHash('sha256').update(value).digest('hex');
}

export class IssuanceError extends Error {
  readonly code: 'forbidden-owner' | 'invalid-issue-key' | 'idempotency-conflict' | 'series-unavailable' | 'integrity-failure';

  constructor(code: IssuanceError['code'], message: string) {
    super(message);
    this.name = 'IssuanceError';
    this.code = code;
  }
}

export async function provisionReceiptOwner(database: ReceiptDatabase, googleSubject: string, firstUnused: Record<ReceiptType, bigint>) {
  if (!googleSubject.trim()) throw new Error('A verified Google subject is required to provision the owner.');
  for (const next of [firstUnused.delivery, firstUnused.counter]) {
    if (next < 1n || next >= maxSequence) throw new Error('Enter a valid first unused sequence for each receipt type.');
  }
  return database.transaction((connection) => initializeReceiptOwner(connection, googleSubject, firstUnused));
}

export async function initializeReceiptOwner(connection: ReceiptConnection, googleSubject: string, firstUnused: Record<ReceiptType, bigint>) {
  await connection.query('INSERT INTO receipt_owners (id, google_subject) VALUES ($1, $2) ON CONFLICT (google_subject) DO NOTHING',
    [randomUUID(), googleSubject]);
  const { rows: [{ id }] } = await connection.query<{ id: string }>('SELECT id FROM receipt_owners WHERE google_subject = $1', [googleSubject]);
  await connection.query(`INSERT INTO receipt_series (owner_id, receipt_type, next_sequence)
    VALUES ($1, 'delivery', $2), ($1, 'counter', $3) ON CONFLICT (owner_id, receipt_type) DO NOTHING`,
    [id, firstUnused.delivery.toString(), firstUnused.counter.toString()]);
  return id;
}

function snapshotDraft(draft: Draft) {
  const review = reviewDraft(draft);
  const invalid = Object.entries(review.issues)[0];
  if (invalid) throw new PdfLayoutError(invalid[0], invalid[1]);
  const { company, from, date, receivedBy } = draft.details;
  const details = { company, from, date, receivedBy };
  if (review.type === 'delivery') {
    return {
      type: review.type,
      units: review.units.map(({ stock, sizes, quantityTotal }) => ({
        details, stock: stock.stock, c: stock.c, dr: stock.dr,
        sizes: sizes.map(({ size, quantity, unfinished, sacks }) => ({ size, quantity, unfinished, sacks })),
        quantityTotal: sizes.some(({ quantity }) => quantity.trim()) ? formatQuantity(quantityTotal) : '',
      })),
    };
  }
  const items = review.units.map(({ item, lines: [first, ...sizes], amountTotal }) => {
    const { size, quantity, price, amount, accepted, calculated } = first;
    return {
      description: item.description, size, c: item.c, dr: item.dr,
      quantity, price, amount: accepted === undefined ? '' : amount.trim() || formatMoney(accepted),
      calculatedAmount: calculated === undefined ? '' : formatMoney(calculated),
      ...(sizes.length ? {
        sizes: sizes.map(({ size, quantity, price, amount, accepted, calculated }) => ({
          size, quantity, price, amount: accepted === undefined ? '' : amount.trim() || formatMoney(accepted),
          calculatedAmount: calculated === undefined ? '' : formatMoney(calculated),
        })),
        amountTotal: amountTotal === undefined ? '' : formatMoney(amountTotal),
      } : {}),
    };
  });
  if (draft.type === 'counter' && draft.singleReceipt) {
    return {
      type: review.type,
      singleReceipt: true as const,
      units: [{
        details,
        items,
        amountTotal: review.units.some((unit) => unit.amountTotal !== undefined) ? formatMoney(review.amountTotal) : '',
      }],
    };
  }
  return { type: review.type, units: items.map((item) => ({ details, ...item })) };
}

async function existingExport(connection: ReceiptConnection, ownerId: string, issueKey: string, expectedInput: string, legacyInput: string) {
  const { rows: [existing] } = await connection.query<StoredExport>(`SELECT ${exportColumns}, e.input_checksum AS "inputChecksum"
    FROM receipt_exports e JOIN issued_receipts r ON r.export_id = e.id
    WHERE e.owner_id = $1 AND e.issue_key = $2 GROUP BY e.id`, [ownerId, issueKey]);
  if (!existing) return undefined;
  const { inputChecksum, ...result } = existing;
  if (inputChecksum !== (result.templateVersion === 'a4-v1' ? legacyInput : expectedInput)) {
    throw new IssuanceError('idempotency-conflict', 'This issuance key was used for a different draft.');
  }
  return result;
}

export async function issueReceiptBatch(database: ReceiptDatabase, ownerId: string, draft: Draft, issueKey: string): Promise<ReceiptExport> {
  if (!uuid.test(issueKey)) throw new IssuanceError('invalid-issue-key', 'Enter a valid issuance key.');
  const stableDraft = structuredClone(draft);
  const snapshot = snapshotDraft(stableDraft);
  const inputChecksum = checksum(JSON.stringify(snapshot));
  // Before v31, the renderer printed normalized Counter money rather than entered formatting.
  const legacyChecksum = snapshot.type === 'counter' && !snapshot.singleReceipt ? checksum(JSON.stringify({
    type: snapshot.type,
    units: snapshot.units.map((unit) => ({ ...unit, price: normalizeMoney(unit.price), amount: normalizeMoney(unit.amount) })),
  })) : inputChecksum;
  const existing = await existingExport(database, ownerId, issueKey, inputChecksum, legacyChecksum);
  if (existing) return existing;
  const prepared = await prepareReceiptPdf(stableDraft);
  const templateVersion = snapshot.singleReceipt ? 'a4-counter-flow-v1' : receiptTemplateVersion;
  return database.transaction(async (connection) => {
    // Acquire the owner lock first because an issuance key might be retried against either series.
    const owner = await connection.query('SELECT id FROM receipt_owners WHERE id = $1 FOR UPDATE', [ownerId]);
    if (!owner.rows.length) throw new IssuanceError('forbidden-owner', 'This account does not have access.');
    const retry = await existingExport(connection, ownerId, issueKey, inputChecksum, legacyChecksum);
    if (retry) return retry;

    const type = stableDraft.type;
    const { rows: [series] } = await connection.query<{ sequence: string }>(`SELECT next_sequence::text AS sequence
      FROM receipt_series WHERE owner_id = $1 AND receipt_type = $2 FOR UPDATE`, [ownerId, type]);
    if (!series) throw new IssuanceError('series-unavailable', 'Set the next unused receipt number before issuing.');
    const start = BigInt(series.sequence);
    const next = start + BigInt(prepared.receiptCount);
    if (next > maxSequence) throw new IssuanceError('series-unavailable', 'The receipt number series is full.');

    const prefix = type === 'delivery' ? 'D' : 'C';
    const records = snapshot.units.map((receipt, index) => {
      const sequence = (start + BigInt(index)).toString();
      return { position: index + 1, sequence, number: prefix + sequence.padStart(3, '0'), snapshot: receipt };
    });
    const numbers = records.map(({ number }) => number);
    const bytes = await prepared.render(numbers);
    if (bytes.byteLength > maxPdfBytes) throw new PdfLayoutError('items', 'The PDF is too large to save. Review a smaller batch.');

    const id = randomUUID();
    const { date, company } = stableDraft.details;
    const filename = `${type}-receipt${numbers.length > 1 ? 's' : ''}-${numbers[0]}.pdf`;
    const digest = checksum(bytes);
    const { rows: [{ savedAt }] } = await connection.query<{ savedAt: string }>(`INSERT INTO receipt_exports
      (id, owner_id, receipt_type, receipt_date, company, pdf, checksum, filename, template_version, issue_key, input_checksum, page_count)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "savedAt"`,
      [id, ownerId, type, date, company, Buffer.from(bytes), digest, filename, templateVersion, issueKey, inputChecksum, prepared.pageCount]);
    await connection.query(`INSERT INTO issued_receipts (export_id, owner_id, receipt_type, position, receipt_number, sequence, receipt_date, snapshot)
      SELECT $1, $2, $3, position, number, sequence, $4, snapshot
      FROM jsonb_to_recordset($5::jsonb) AS items(position integer, number text, sequence bigint, snapshot jsonb)`,
      [id, ownerId, type, date, JSON.stringify(records)]);
    await connection.query('UPDATE receipt_series SET next_sequence = $3 WHERE owner_id = $1 AND receipt_type = $2', [ownerId, type, next.toString()]);

    return {
      id, type, receiptDate: date, company, savedAt, filename, checksum: digest,
      templateVersion, pageCount: prepared.pageCount, receiptNumbers: numbers,
    };
  });
}

export async function listReceiptHistory(database: ReceiptConnection, ownerId: string, options: ReceiptHistoryFilters & { limit?: number; after?: string | null } = {}): Promise<ReceiptExport[]> {
  const { after = null, limit = null, date = null, type = null } = options;
  const { rows } = await database.query<ReceiptExport>(`SELECT ${exportColumns}
    FROM receipt_exports e JOIN issued_receipts r ON r.export_id = e.id
    WHERE e.owner_id = $1
      AND ($4::date IS NULL OR e.receipt_date = $4)
      AND ($5::text IS NULL OR e.receipt_type = $5)
      AND ($2::uuid IS NULL OR (e.created_at, e.id) < (
      SELECT created_at, id FROM receipt_exports WHERE owner_id = $1 AND id = $2
    )) GROUP BY e.id ORDER BY e.created_at DESC, e.id DESC LIMIT $3`, [ownerId, after, limit, date, type]);
  return rows;
}

export async function getSavedPdf(database: ReceiptConnection, ownerId: string, exportId: string) {
  if (!uuid.test(exportId)) return undefined;
  const { rows: [file] } = await database.query<{ bytes: Uint8Array; filename: string; checksum: string }>(
    'SELECT pdf AS bytes, filename, checksum FROM receipt_exports WHERE owner_id = $1 AND id = $2', [ownerId, exportId]);
  if (!file) return undefined;
  if (checksum(file.bytes) !== file.checksum) throw new IssuanceError('integrity-failure', 'The saved PDF checksum does not match.');
  return file;
}
