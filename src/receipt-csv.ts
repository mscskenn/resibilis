import { formatMoney, normalizeMoney, reviewDraft, type Draft } from './receipts.ts';

export function receiptCsv(draft: Draft) {
  const review = reviewDraft(draft);
  if (Object.keys(review.issues).length) throw new Error('Complete the receipt before saving CSV.');
  const details = draft.details;
  const headers = ['Receipt type', 'Company', 'From', 'Date', 'Received By'];
  const shared = [draft.type === 'delivery' ? 'Delivery' : 'Counter', details.company, details.from, details.date, details.receivedBy];
  const rows = review.type === 'delivery'
    ? [
        [...headers, 'Stock#', 'C#', 'DR#', 'Size', 'Quantity', 'No. of Sacks', 'No. of Unfinished'],
        ...review.units.flatMap(({ stock, sizes }) => sizes.map((row) => [
          ...shared, stock.stock, stock.c, stock.dr, row.size, row.quantity, row.sacks, row.unfinished,
        ])),
      ]
    : [
        [...headers, 'Description', 'Size', 'C#', 'DR#', 'Quantity', 'Price', 'Amount'],
        ...review.units.map(({ item, accepted }) => [
          ...shared, item.description, item.size, item.c, item.dr, item.quantity, normalizeMoney(item.price), formatMoney(accepted!),
        ]),
      ];
  return '\uFEFF' + rows.map((row) => row.map(quoteCell).join(',')).join('\r\n') + '\r\n';
}

function quoteCell(value: string) {
  const safe = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
