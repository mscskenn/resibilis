import { catalogProduct, catalogSize, catalogSizes, fungCompany } from './catalog.ts';

export const companies = [fungCompany, 'CTG Garments', 'Fung’s Garments'] as const;
export const maxReceiptBatch = 750;
export const maxCounterExtraSizes = 6;
export const maxCounterProducts = 10;
export const counterRowsPerPage = 27;
export type ReceiptType = 'delivery' | 'counter';
export type ReceiptHistoryFilters = { date?: string; type?: ReceiptType };

export interface Details {
  company: '' | (typeof companies)[number];
  from: string;
  date: string;
  receivedBy: string;
}

export interface SizeRow {
  id: string;
  size: string;
  quantity: string;
  sacks: string;
  unfinished: string;
}

export interface Stock {
  id: string;
  stock: string;
  c: string;
  dr: string;
  sizes: SizeRow[];
}

export interface CounterSizeRow {
  id: string;
  size: string;
  quantity: string;
  price: string;
  amount: string;
}

export interface CounterItem extends CounterSizeRow {
  description: string;
  c: string;
  dr: string;
  sizes?: CounterSizeRow[];
}

export interface DeliveryDraft { type: 'delivery'; details: Details; stocks: Stock[] }
export interface CounterDraft { type: 'counter'; details: Details; items: CounterItem[]; singleReceipt?: true }
export type Draft = DeliveryDraft | CounterDraft;
export type Issues = Record<string, string>;

function calendarDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`;
}

export function displayDate(value: string) {
  if (!validDate(value)) return 'Not selected';
  return new Intl.DateTimeFormat('en-PH', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(`${value}T12:00:00`));
}

export function createSize(): SizeRow {
  return { id: crypto.randomUUID(), size: '', quantity: '', sacks: '', unfinished: '' };
}

export function createStock(): Stock {
  return { id: crypto.randomUUID(), stock: '', c: '', dr: '', sizes: [createSize()] };
}

export function createCounterSize(): CounterSizeRow {
  return { id: crypto.randomUUID(), size: '', quantity: '', price: '', amount: '' };
}

export function createItem(): CounterItem {
  return { ...createCounterSize(), description: '', c: '', dr: '' };
}

export function createDraft(type: 'delivery', now?: Date): DeliveryDraft;
export function createDraft(type: 'counter', now?: Date): CounterDraft;
export function createDraft(type: ReceiptType, now = new Date()): Draft {
  const details: Details = { company: '', from: 'Joel Moscosa', date: calendarDate(now), receivedBy: '' };
  return type === 'delivery'
    ? { type, details, stocks: [createStock()] }
    : { type, details, items: [createItem()] };
}

export function createDrafts() {
  return { delivery: createDraft('delivery'), counter: createDraft('counter') };
}

export function counterReceiptPages(lineCounts: readonly number[]) {
  const pages: number[][] = [];
  let used = 0;
  for (const count of lineCounts) {
    if (!pages.length || used + count > counterRowsPerPage) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1)!.push(count);
    used += count;
  }
  return pages;
}

function anyText(...values: string[]) {
  return values.some((value) => value.trim().length > 0);
}

export function sizeHasData(row: SizeRow) {
  return anyText(row.size, row.quantity, row.sacks, row.unfinished);
}

export function stockHasData(stock: Stock) {
  return anyText(stock.stock, stock.c, stock.dr) || stock.sizes.some(sizeHasData);
}

export function counterSizeHasData(row: CounterSizeRow) {
  return anyText(row.size, row.quantity, row.price, row.amount);
}

export function itemHasData(item: CounterItem) {
  return anyText(item.description, item.c, item.dr) || counterSizeHasData(item) || (item.sizes?.some(counterSizeHasData) ?? false);
}

export function hasEdits(draft: Draft, baseline: Details) {
  const { company, from, date, receivedBy } = draft.details;
  return company !== baseline.company || from !== baseline.from || date !== baseline.date || receivedBy !== baseline.receivedBy
    || (draft.type === 'delivery' ? draft.stocks.some(stockHasData) : draft.items.some(itemHasData));
}

export function parseReceiptDecimal(value: string, places: number): bigint | undefined {
  const numeric = value.trim().replace(/^[₱$]\s*/, '');
  const parts = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d*))?$|^\.(\d+)$/.exec(numeric);
  if (!parts) return undefined;
  const whole = parts[1]?.replaceAll(',', '') ?? '0';
  const fraction = parts[2] ?? parts[3] ?? '';
  if (fraction.length > places) return undefined;
  return BigInt(whole + fraction.padEnd(places, '0'));
}

function formatDecimal(value: bigint, places: number, trim = false) {
  const digits = value.toString().padStart(places + 1, '0');
  const fraction = digits.slice(-places);
  const visibleFraction = trim ? fraction.replace(/0+$/, '') : fraction;
  return digits.slice(0, -places) + (visibleFraction ? `.${visibleFraction}` : '');
}

export const formatMoney = (value: bigint) => formatDecimal(value, 2);
export const formatQuantity = (value: bigint) => formatDecimal(value, 3, true);
export function normalizeMoney(value: string) {
  const cents = parseReceiptDecimal(value, 2);
  return cents === undefined ? value : formatMoney(cents);
}

export function counterAmounts(item: Pick<CounterSizeRow, 'quantity' | 'price' | 'amount'>) {
  const quantity = parseReceiptDecimal(item.quantity, 3);
  const price = parseReceiptDecimal(item.price, 2);
  const calculated = quantity !== undefined && price !== undefined
    ? (quantity * price + 500n) / 1000n : undefined;
  const accepted = item.amount.trim() ? parseReceiptDecimal(item.amount, 2) : calculated;
  const overridden = calculated !== undefined && accepted !== undefined && calculated !== accepted;
  return { calculated, accepted, overridden };
}

export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000') && calendarDate(new Date(`${value}T12:00:00`)) === value;
}

export function validateDetails(details: Details): Issues {
  const issues: Issues = {};
  if (!details.company || !companies.includes(details.company)) issues.company = 'Select a company.';
  if (!details.from.trim()) issues.from = 'Enter who the receipt is from.';
  if (!validDate(details.date)) issues.date = 'Enter a valid date.';
  return issues;
}

function validateQuantity(value: string, key: string, issues: Issues) {
  const quantity = parseReceiptDecimal(value, 3);
  if (value.trim() && quantity === undefined) {
    issues[key] = 'Enter a non-negative quantity with up to three decimal places.';
  }
  return quantity ?? 0n;
}

function isFungCompany(company: Details['company']) {
  return company === fungCompany || company === 'Fung’s Garments';
}

function validateCatalogSize(size: string, product: string | undefined, key: string, issues: Issues) {
  if (!product || !size.trim()) return size;
  const selected = catalogSize(catalogSizes(product), size);
  if (!selected) issues[key] = 'Choose a size from the list for this product.';
  return selected || size;
}

function deliveryReview(draft: DeliveryDraft, issues: Issues) {
  const catalog = isFungCompany(draft.details.company);
  const units = draft.stocks.filter(stockHasData).map((entry) => {
    const stockPrefix = `stock-${entry.id}`;
    const product = catalog ? catalogProduct(entry.stock) : undefined;
    if (catalog && !product) issues[`${stockPrefix}-stock`] = 'Choose a Fung’s Garments product for Stock#.';
    else if (!catalog && !entry.stock.trim()) issues[`${stockPrefix}-stock`] = 'Enter Stock#.';
    if (!entry.c.trim()) issues[`${stockPrefix}-c`] = 'Enter C#.';
    if (!entry.dr.trim()) issues[`${stockPrefix}-dr`] = 'Enter DR#.';
    let quantityTotal = 0n;
    const populatedSizes = entry.sizes.filter(sizeHasData);
    const sizesToReview = populatedSizes.length ? populatedSizes : entry.sizes.slice(0, 1);
    const sizes = sizesToReview.map((row) => {
      const prefix = `size-${row.id}`;
      let size = row.size;
      if (!row.size.trim()) {
        issues[`${prefix}-size`] = catalog ? 'Choose a size from the list for this product.' : 'Enter a size.';
      } else {
        size = validateCatalogSize(row.size, product, `${prefix}-size`, issues);
      }
      if (!row.quantity.trim()) {
        issues[`${prefix}-quantity`] = 'Enter a quantity.';
      } else {
        quantityTotal += validateQuantity(row.quantity, `${prefix}-quantity`, issues);
      }
      if (!row.sacks.trim()) {
        issues[`${prefix}-sacks`] = 'Enter No. of Sacks.';
      } else if (parseReceiptDecimal(row.sacks, 0) === undefined) {
        issues[`${prefix}-sacks`] = 'Enter a whole number for No. of Sacks.';
      }
      if (row.unfinished.trim() && parseReceiptDecimal(row.unfinished, 0) === undefined) issues[`${prefix}-unfinished`] = 'Enter a whole number or leave blank.';
      return { ...row, size };
    });
    const stock = { ...entry, stock: product ?? entry.stock };
    return { stock, sizes, quantityTotal };
  });
  if (!units.length) issues[`stock-${draft.stocks[0].id}-stock`] = 'Add at least one stock.';
  return { type: draft.type, issues, units };
}

function reviewCounterSize(row: CounterSizeRow, product: string | undefined, catalog: boolean, fieldPrefix: string, issues: Issues) {
  let size = row.size;
  if (!row.size.trim()) {
    issues[`${fieldPrefix}-size`] = catalog ? 'Choose a size from the list for this product.' : 'Enter a size.';
  } else {
    size = validateCatalogSize(row.size, product, `${fieldPrefix}-size`, issues);
  }
  if (!row.quantity.trim()) {
    issues[`${fieldPrefix}-quantity`] = 'Enter a quantity.';
  } else {
    validateQuantity(row.quantity, `${fieldPrefix}-quantity`, issues);
  }
  if (!row.price.trim()) {
    issues[`${fieldPrefix}-price`] = 'Enter a price.';
  } else if (parseReceiptDecimal(row.price, 2) === undefined) {
    issues[`${fieldPrefix}-price`] = 'Enter a non-negative price with up to two decimals.';
  }
  const amounts = counterAmounts(row);
  if (row.amount.trim() && amounts.accepted === undefined) issues[`${fieldPrefix}-amount`] = 'Enter a non-negative amount with up to two decimals.';
  const { id, price, quantity, amount } = row;
  return { id, size, quantity, price, amount, fieldPrefix, ...amounts };
}

function counterReview(draft: CounterDraft, issues: Issues) {
  const catalog = isFungCompany(draft.details.company);
  let amountTotal = 0n;
  const units = draft.items.filter(itemHasData).map(({ sizes: extras = [], ...primary }) => {
    const prefix = `item-${primary.id}`;
    const product = catalog ? catalogProduct(primary.description) : undefined;
    if (catalog && !product) issues[`${prefix}-description`] = 'Choose a Fung’s Garments product for Description.';
    else if (!catalog && !primary.description.trim()) issues[`${prefix}-description`] = 'Enter a description.';
    if (!primary.c.trim()) issues[`${prefix}-c`] = 'Enter C#.';
    if (!primary.dr.trim()) issues[`${prefix}-dr`] = 'Enter DR#.';
    const populatedExtras = extras.filter(counterSizeHasData);
    const primaryIsPromotedBlank = populatedExtras.length > 0 && !counterSizeHasData(primary);
    const first = primaryIsPromotedBlank
      ? { id: primary.id, size: primary.size, quantity: primary.quantity, price: primary.price, amount: primary.amount, fieldPrefix: prefix, ...counterAmounts(primary) }
      : reviewCounterSize(primary, product, catalog, prefix, issues);
    const { size, calculated, accepted, overridden } = first;
    const item = { ...primary, description: product ?? primary.description, size };
    const sizes = populatedExtras.map((row) => reviewCounterSize(row, product, catalog, `counter-size-${row.id}`, issues));
    if (sizes.length > maxCounterExtraSizes) issues[`${prefix}-description`] = `A Counter product can hold up to ${maxCounterExtraSizes + 1} sizes.`;
    const lines = primaryIsPromotedBlank ? sizes : [first, ...sizes];
    let receiptTotal = primaryIsPromotedBlank ? undefined : accepted;
    for (const row of sizes) {
      if (row.accepted !== undefined) receiptTotal = (receiptTotal ?? 0n) + row.accepted;
    }
    amountTotal += receiptTotal ?? 0n;
    return { item, calculated, accepted, overridden, sizes, lines, amountTotal: receiptTotal };
  });
  if (!units.length) issues[`item-${draft.items[0].id}-description`] = 'Add at least one item.';
  if (draft.singleReceipt && units.length > maxCounterProducts) {
    issues.items = `A Counter receipt can hold up to ${maxCounterProducts} products.`;
  }
  return { type: draft.type, issues, units, amountTotal };
}

export function reviewDraft(draft: DeliveryDraft): ReturnType<typeof deliveryReview>;
export function reviewDraft(draft: CounterDraft): ReturnType<typeof counterReview>;
export function reviewDraft(draft: Draft): ReturnType<typeof deliveryReview> | ReturnType<typeof counterReview>;
export function reviewDraft(draft: Draft) {
  const issues = validateDetails(draft.details);
  if ((draft.type === 'delivery' ? draft.stocks.filter(stockHasData) : draft.items.filter(itemHasData)).length > maxReceiptBatch) {
    issues.items = `Print up to ${maxReceiptBatch} receipts at a time.`;
  }
  return draft.type === 'delivery' ? deliveryReview(draft, issues) : counterReview(draft, issues);
}
