export const companies = ['Fung’s Garments', 'CTG Garments'] as const;
export type ReceiptType = 'delivery' | 'counter';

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

export interface CounterItem {
  id: string;
  description: string;
  size: string;
  c: string;
  dr: string;
  quantity: string;
  price: string;
  amount: string;
}

export interface DeliveryDraft { type: 'delivery'; details: Details; stocks: Stock[] }
export interface CounterDraft { type: 'counter'; details: Details; items: CounterItem[] }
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

export function createItem(): CounterItem {
  return { id: crypto.randomUUID(), description: '', size: '', c: '', dr: '', quantity: '', price: '', amount: '' };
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

function anyText(...values: string[]) {
  return values.some((value) => value.trim().length > 0);
}

export function sizeHasData(row: SizeRow) {
  return anyText(row.size, row.quantity, row.sacks, row.unfinished);
}

export function stockHasData(stock: Stock) {
  return anyText(stock.stock, stock.c, stock.dr) || stock.sizes.some(sizeHasData);
}

export function itemHasData(item: CounterItem) {
  return anyText(item.description, item.size, item.c, item.dr, item.quantity, item.price, item.amount);
}

export function hasEdits(draft: Draft, baseline: Details) {
  const { company, from, date, receivedBy } = draft.details;
  return company !== baseline.company || from !== baseline.from || date !== baseline.date || receivedBy !== baseline.receivedBy
    || (draft.type === 'delivery' ? draft.stocks.some(stockHasData) : draft.items.some(itemHasData));
}

function decimal(value: string, places: number): bigint | undefined {
  const parts = /^(\d+)(?:\.(\d+))?$|^\.(\d+)$/.exec(value.trim());
  if (!parts) return undefined;
  const whole = parts[1] ?? '0';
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
  const cents = decimal(value, 2);
  return cents === undefined ? value : formatMoney(cents);
}

export function counterAmounts(item: CounterItem) {
  const quantity = decimal(item.quantity, 3);
  const price = decimal(item.price, 2);
  const calculated = quantity !== undefined && quantity > 0n && price !== undefined
    ? (quantity * price + 500n) / 1000n : undefined;
  const accepted = item.amount.trim() ? decimal(item.amount, 2) : calculated;
  const overridden = calculated !== undefined && accepted !== undefined && calculated !== accepted;
  return { calculated, accepted, overridden };
}

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && calendarDate(new Date(`${value}T12:00:00`)) === value;
}

export function validateDetails(details: Details): Issues {
  const issues: Issues = {};
  if (!details.company || !companies.includes(details.company)) issues.company = 'Select a company.';
  if (!details.from.trim()) issues.from = 'Enter who the receipt is from.';
  if (!validDate(details.date)) issues.date = 'Enter a valid date.';
  return issues;
}

function validateQuantity(value: string, key: string, issues: Issues) {
  const quantity = decimal(value, 3);
  if (quantity === undefined || quantity === 0n) {
    issues[key] = 'Enter a positive quantity with up to three decimal places.';
  }
  return quantity ?? 0n;
}

function deliveryReview(draft: DeliveryDraft, issues: Issues) {
  const units = draft.stocks.filter(stockHasData).map((stock) => {
    const key = `stock-${stock.id}-stock`;
    if (!stock.stock.trim()) issues[key] = 'Enter a stock number.';
    const sizes = stock.sizes.filter(sizeHasData);
    let quantityTotal = 0n;
    if (!sizes.length) issues[`size-${stock.sizes[0].id}-size`] = 'Add at least one size.';
    for (const row of sizes) {
      const prefix = `size-${row.id}`;
      if (!row.size.trim()) issues[`${prefix}-size`] = 'Enter a size.';
      quantityTotal += validateQuantity(row.quantity, `${prefix}-quantity`, issues);
      if (row.sacks.trim() && decimal(row.sacks, 0) === undefined) issues[`${prefix}-sacks`] = 'Enter a whole number or leave blank.';
      if (row.unfinished.trim() && decimal(row.unfinished, 0) === undefined) issues[`${prefix}-unfinished`] = 'Enter a whole number or leave blank.';
    }
    return { stock, sizes, quantityTotal };
  });
  if (!units.length) issues[`stock-${draft.stocks[0].id}-stock`] = 'Add at least one stock.';
  return { type: draft.type, issues, units };
}

function counterReview(draft: CounterDraft, issues: Issues) {
  let amountTotal = 0n;
  const units = draft.items.filter(itemHasData).map((item) => {
    const prefix = `item-${item.id}`;
    if (!item.description.trim()) issues[`${prefix}-description`] = 'Enter a description.';
    if (!item.size.trim()) issues[`${prefix}-size`] = 'Enter a size.';
    validateQuantity(item.quantity, `${prefix}-quantity`, issues);
    if (decimal(item.price, 2) === undefined) issues[`${prefix}-price`] = 'Enter a non-negative price with up to two decimals.';
    const amounts = counterAmounts(item);
    if (item.amount.trim() && amounts.accepted === undefined) issues[`${prefix}-amount`] = 'Enter a non-negative amount with up to two decimals.';
    if (amounts.accepted !== undefined && amounts.calculated !== undefined) amountTotal += amounts.accepted;
    return { item, ...amounts };
  });
  if (!units.length) issues[`item-${draft.items[0].id}-description`] = 'Add at least one item.';
  return { type: draft.type, issues, units, amountTotal };
}

export function reviewDraft(draft: DeliveryDraft): ReturnType<typeof deliveryReview>;
export function reviewDraft(draft: CounterDraft): ReturnType<typeof counterReview>;
export function reviewDraft(draft: Draft): ReturnType<typeof deliveryReview> | ReturnType<typeof counterReview>;
export function reviewDraft(draft: Draft) {
  const issues = validateDetails(draft.details);
  return draft.type === 'delivery' ? deliveryReview(draft, issues) : counterReview(draft, issues);
}
