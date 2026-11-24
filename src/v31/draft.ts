import { itemHasData, reviewDraft, sizeHasData, stockHasData, type CounterItem, type Details, type Draft, type ReceiptType, type SizeRow, type Stock } from '../receipts.ts';

type LegacySize = { size: string; quantity: string; sack: string; unfinished: string };
type LegacyStock = { stock: string; cut: string; dr: string; sizes: LegacySize[] };
type LegacyItem = Omit<CounterItem, 'id' | 'c'> & { cut: string };
export type WorkspaceDraft = {
  details: { to: Details['company']; from: string; date: string; receivedBy: string };
  items: (LegacyStock | LegacyItem)[];
};

export type FieldTarget = { header: string } | { group: number; field: string; size?: number } | { row: number; field: string };

export function prepareWorkspaceDraft(type: ReceiptType, source: WorkspaceDraft, id: (row: object) => string) {
  const { to, from, date, receivedBy } = source.details;
  const details = { company: to, from: from.trim(), date, receivedBy: receivedBy.trim() };
  const targets = new Map<string, FieldTarget>([
    ['company', { header: 'to' }], ['from', { header: 'from' }], ['date', { header: 'date' }], ['received-by', { header: 'receivedBy' }],
  ]);
  let draft: Draft;
  if (type === 'delivery') {
    const allStocks = (source.items as LegacyStock[]).map((row, group): Stock => {
      const stockId = id(row);
      for (const [key, field] of [['stock', 'stock'], ['c', 'cut'], ['dr', 'dr']]) {
        targets.set(`stock-${stockId}-${key}`, { group, field });
      }
      const sizes = row.sizes.map((line, size): SizeRow => {
        const sizeId = id(line);
        for (const [key, field] of [['size', 'size'], ['quantity', 'quantity'], ['sacks', 'sack'], ['unfinished', 'unfinished']]) {
          targets.set(`size-${sizeId}-${key}`, { group, field, size });
        }
        return { id: sizeId, size: line.size.trim(), quantity: line.quantity.trim(), sacks: line.sack.trim(), unfinished: line.unfinished.trim() };
      });
      const populated = sizes.filter(sizeHasData);
      return { id: stockId, stock: row.stock.trim(), c: row.cut.trim(), dr: row.dr.trim(), sizes: populated.length ? populated : sizes.slice(0, 1) };
    });
    const stocks = allStocks.filter(stockHasData);
    draft = { type, details, stocks: stocks.length ? stocks : allStocks.slice(0, 1) };
  } else {
    const allItems = (source.items as LegacyItem[]).map((entry, row): CounterItem => {
      const itemId = id(entry);
      for (const key of ['description', 'size', 'c', 'dr', 'quantity', 'price', 'amount']) {
        targets.set(`item-${itemId}-${key}`, { row, field: key === 'c' ? 'cut' : key });
      }
      const { description, size, cut, dr, quantity, price, amount } = entry;
      return { id: itemId, description: description.trim(), size: size.trim(), c: cut.trim(), dr: dr.trim(), quantity: quantity.trim(), price: price.trim(), amount: amount.trim() };
    });
    const items = allItems.filter(itemHasData);
    draft = { type, details, items: items.length ? items : allItems.slice(0, 1) };
  }
  const invalid = Object.entries(reviewDraft(draft).issues)[0];
  return {
    draft,
    targets,
    error: invalid ? { field: invalid[0], message: invalid[1] } : undefined,
    revision: JSON.stringify(draft, (key, value) => key === 'id' ? undefined : value),
  };
}
