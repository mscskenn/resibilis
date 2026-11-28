import { readFile } from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, PrintScaling, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { counterReceiptPages, displayDate, formatMoney, formatQuantity, reviewDraft, type Details, type Draft, type ReceiptType } from '../receipts.ts';
import { draftSiloedMetadata } from '../siloed.ts';

export const receiptTemplateVersion = 'a4-v31';

const receiptsPerSheet = 2;
const secondSlot = 407.945;
const maxReceipts = 750;
const maxDeliveryRows = 7;
const fontPath = new URL('./templates/NotoSans-Regular.ttf', import.meta.url);
const templates = {
  delivery: new URL('./templates/delivery_receipt.pdf', import.meta.url),
  counter: new URL('./templates/counter_receipt.pdf', import.meta.url),
};

type Rule = readonly [left: number, baseline: number, right: number];
type Box = readonly [left: number, top: number, right: number, bottom: number];
type PrintValue = readonly [field: string, label: string, value: string];
type Alignment = 'left' | 'center' | 'right';
type Text = { value: string; x: number; baseline: number; size: number };
type ReceiptContent = { text: Text[]; sharedDividerCount: number };
type CounterReview = Extract<ReturnType<typeof reviewDraft>, { type: 'counter' }>;
type CounterPage = { text: Text[]; groups: number[]; footer: boolean };

const ink = rgb(0.10, 0.17, 0.22);
const counterRules = rgb(180 / 255, 192 / 255, 201 / 255);

// The coordinates are measured from the upper-left corner of the v31 A4 template.
const layouts = {
  delivery: {
    boundaries: [38, 216.64, 270.64, 449.28, 503.28, 557.28],
    rowTop: 169,
    rowHeight: 22.99,
    signature: [408.28, 391.94, 553.28],
    total: [334.64, 329.94, 449.28, 357.94],
    number: [472.54, 44, 563.28],
    date: [452.70, 66, 563.28],
    company: [111.33, 84, 412],
    from: [71.32, 110, 412],
    c: [440.96, 84, 563.28],
    dr: [448.12, 110, 563.28],
  },
  counter: {
    boundaries: [32, 164, 214, 272, 333, 401, 465, 563.28],
    rowTop: 148,
    rowHeight: 22.5,
    sharedColumns: [0, 2, 3],
    tableBorderWidth: 0.75,
    columnRuleWidth: 0.65,
    signature: [408.28, 371.94, 553.28],
    total: [465, 313.5, 563.28, 338.5],
    number: [477.36, 44, 563.28],
    date: [440.70, 66, 563.28],
    from: [71.32, 84, 412],
    company: [56.21, 110, 412],
  },
} as const;

export class PdfLayoutError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = 'PdfLayoutError';
    this.field = field;
  }
}

export interface PreparedReceiptPdf {
  readonly receiptCount: number;
  readonly pageCount: number;
  render(receiptNumbers: readonly string[]): Promise<Uint8Array>;
}

function wrapWords(words: readonly string[], fits: (text: string) => boolean, maxLines: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const proposed = line ? `${line} ${word}` : word;
    if (fits(proposed)) {
      line = proposed;
      continue;
    }
    if (line) lines.push(line);
    if (lines.length >= maxLines) return undefined;
    line = word;
    if (fits(word)) continue;
    if (maxLines === 1) return undefined;

    line = '';
    for (const character of word) {
      if (line && !fits(line + character)) {
        lines.push(line);
        if (lines.length >= maxLines) return undefined;
        line = '';
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines.every(fits) ? lines : undefined;
}

class ReceiptLayout {
  private readonly font: PDFFont;
  private readonly characters: ReadonlySet<number>;
  readonly text: Text[] = [];

  constructor(font: PDFFont, characters: ReadonlySet<number>) {
    this.font = font;
    this.characters = characters;
  }

  private place([field, label, value]: PrintValue, left: number, baseline: number, width: number, align: Alignment, initial: number, maxLines = 1) {
    if (!value.trim()) return;
    const printable = value.trim().replace(/\r\n?/g, '\n').normalize('NFC');
    for (const character of printable) {
      if (maxLines > 1 && character === '\n') continue;
      const code = character.codePointAt(0)!;
      if (code < 32 || (code >= 127 && code < 160) || !this.characters.has(code)) {
        throw new PdfLayoutError(field, `${label} contains a character the PDF cannot print.`);
      }
    }

    const words = printable.split(/\s+/u);
    for (let size = initial; size >= 5; size -= 0.5) {
      const lines = wrapWords(words, (line) => this.font.widthOfTextAtSize(line, size) <= width, maxLines);
      if (!lines) continue;
      for (const [index, line] of lines.entries()) {
        const remaining = width - this.font.widthOfTextAtSize(line, size);
        const x = left + (align === 'right' ? remaining : align === 'center' ? remaining / 2 : 0);
        this.text.push({ value: line, x, baseline: baseline + (index - (lines.length - 1) / 2) * (size + 2), size });
      }
      return;
    }
    throw new PdfLayoutError(field, `${label} is too long for the print template. Shorten it or split it across rows.`);
  }

  header(value: PrintValue, [left, baseline, right]: Rule, align: Alignment = 'left', size = 10) {
    this.place(value, left + 2, baseline - 3, right - left - 4, align, size);
  }

  row(type: ReceiptType, index: number, cells: readonly PrintValue[], sharedRows = 1) {
    const { boundaries, rowTop, rowHeight } = layouts[type];
    const baseline = rowTop + rowHeight * (index + 0.5) + 3;
    cells.forEach((cell, column) => {
      const left = boundaries[column];
      const right = boundaries[column + 1];
      const first = column === 0;
      const shared = type === 'counter' && sharedRows > 1 && layouts.counter.sharedColumns.some((entry) => entry === column);
      const align = first && !shared ? 'left' : type === 'counter' && column >= 5 ? 'right' : 'center';
      const centered = shared ? baseline + rowHeight * (sharedRows - 1) / 2 : baseline;
      this.place(cell, left + 5, centered, right - left - 10, align, first ? 8.5 : 9, first ? 2 : 1);
    });
  }

  total(value: PrintValue, [left, top, right, bottom]: Box) {
    this.place(value, left + 5, (top + bottom) / 2 + 3, right - left - 10, 'right', 10);
  }
}

function sharedDetails(layout: ReceiptLayout, type: ReceiptType, details: Details, signature: Rule | null = layouts[type].signature) {
  const positions = layouts[type];
  if (type === 'delivery') {
    layout.header(['company', 'Company', details.company], positions.company);
    layout.header(['from', 'From', details.from], positions.from);
  } else {
    layout.header(['from', 'From', details.from], positions.from);
    layout.header(['company', 'Company', details.company], positions.company);
  }
  layout.header(['date', 'Date', displayDate(details.date)], positions.date);
  if (signature) layout.header(['received-by', 'Received By', details.receivedBy], signature, 'center');
}

function layoutCounterGroup(layout: ReceiptLayout, { item, lines }: CounterReview['units'][number], startRow: number) {
  const id = `item-${item.id}`;
  lines.forEach((row, index) => {
    const first = index === 0;
    const prefix = row.fieldPrefix;
    const amount = row.accepted === undefined ? '' : row.amount.trim() || formatMoney(row.accepted);
    layout.row('counter', startRow + index, [
      [`${id}-description`, 'Description', first ? item.description : ''],
      [`${prefix}-size`, 'Size', row.size],
      [`${id}-c`, 'C#', first ? item.c : ''],
      [`${id}-dr`, 'DR#', first ? item.dr : ''],
      [`${prefix}-quantity`, 'Quantity', row.quantity],
      [`${prefix}-price`, 'Price', row.price],
      [`${prefix}-amount`, 'Amount', amount],
    ], first ? lines.length : 1);
  });
}

function layoutReceipts(draft: Draft, review: ReturnType<typeof reviewDraft>, font: PDFFont): ReceiptContent[] {
  const characters = new Set(font.getCharacterSet());
  if (review.type === 'delivery') {
    const positions = layouts.delivery;
    return review.units.map(({ stock, sizes, quantityTotal }) => {
      const layout = new ReceiptLayout(font, characters);
      const prefix = `stock-${stock.id}`;
      const stockField = `${prefix}-stock`;
      if (sizes.length > maxDeliveryRows) {
        throw new PdfLayoutError(stockField, `Stock ${stock.stock} has more than 7 size rows. The Delivery template fits 7 size rows per receipt.`);
      }
      sharedDetails(layout, 'delivery', draft.details);
      layout.header([`${prefix}-c`, 'C#', stock.c], positions.c);
      layout.header([`${prefix}-dr`, 'DR#', stock.dr], positions.dr);
      const stockCell: PrintValue = [stockField, 'Stock#', stock.stock];
      if (!sizes.length) layout.row('delivery', 0, [stockCell]);
      sizes.forEach((row, index) => {
        const id = `size-${row.id}`;
        layout.row('delivery', index, [
          index === 0 ? stockCell : [stockField, 'Stock#', ''],
          [`${id}-size`, 'Size', row.size],
          [`${id}-quantity`, 'Quantity', row.quantity],
          [`${id}-sacks`, 'No. of Sacks', row.sacks],
          [`${id}-unfinished`, 'No. of Unfinished', row.unfinished],
        ]);
      });
      const quantities = sizes.map(({ quantity }) => quantity.trim()).filter(Boolean);
      const total = quantities.length > 1 ? formatQuantity(quantityTotal) : quantities[0] ?? '';
      layout.total([stockField, 'Total quantity', total], positions.total);
      return { text: layout.text, sharedDividerCount: 0 };
    });
  }

  return review.units.map((unit) => {
    const layout = new ReceiptLayout(font, characters);
    const { lines, amountTotal } = unit;
    const total = amountTotal === undefined ? '' : formatMoney(amountTotal);
    sharedDetails(layout, 'counter', draft.details);
    layoutCounterGroup(layout, unit, 0);
    layout.total([`${lines[0].fieldPrefix}-amount`, 'Total amount', total], layouts.counter.total);
    return { text: layout.text, sharedDividerCount: lines.length - 1 };
  });
}

function counterFooter(tableBottom: number) {
  const { boundaries: [, , , , , priceLeft, amountLeft, right], signature: [signatureLeft, , signatureRight] } = layouts.counter;
  return {
    priceLeft,
    amountLeft,
    right,
    totalTop: tableBottom + 4,
    totalBottom: tableBottom + 22,
    signature: [signatureLeft, tableBottom + 56, signatureRight] as const,
  };
}

function layoutAdaptiveCounter(details: Details, review: CounterReview, font: PDFFont): CounterPage[] {
  const characters = new Set(font.getCharacterSet());
  const pages = counterReceiptPages(review.units.map(({ lines }) => lines.length));
  const { rowTop, rowHeight } = layouts.counter;
  const amount = review.units.some(({ amountTotal }) => amountTotal !== undefined) ? formatMoney(review.amountTotal) : '';
  let unitIndex = 0;
  return pages.map((groups, pageIndex) => {
    const layout = new ReceiptLayout(font, characters);
    sharedDetails(layout, 'counter', details, null);
    if (pages.length > 1) {
      const label = pageIndex === 0 ? `Page 1 of ${pages.length}` : `Continuation - page ${pageIndex + 1} of ${pages.length}`;
      layout.header(['page', 'Page', label], [30, 64, 412], 'left', 9);
    }
    let rowIndex = 0;
    for (const rows of groups) {
      layoutCounterGroup(layout, review.units[unitIndex++], rowIndex);
      rowIndex += rows;
    }
    const footer = pageIndex === pages.length - 1;
    if (footer) {
      const { priceLeft, amountLeft, right, totalTop, totalBottom, signature } = counterFooter(rowTop + rowIndex * rowHeight);
      layout.header(['total', 'Total', 'TOTAL'], [priceLeft, totalTop + 15, amountLeft], 'center', 9);
      layout.total(['total', 'Total amount', amount], [amountLeft, totalTop, right, totalBottom]);
      layout.header(['received-by', 'Received By', details.receivedBy], signature, 'center');
      layout.header(['received-by', 'Received By', 'RECEIVED BY'], [signature[0], signature[1] + 15, signature[2]], 'center', 8.6);
    }
    return { text: layout.text, groups, footer };
  });
}

export async function prepareReceiptPdf(draft: Draft): Promise<PreparedReceiptPdf> {
  const review = reviewDraft(draft);
  const invalid = Object.entries(review.issues)[0];
  if (invalid) throw new PdfLayoutError(invalid[0], invalid[1]);
  if (!review.units.length) throw new PdfLayoutError('items', 'Add at least one stock or item to create a receipt.');
  if (review.units.length > maxReceipts) throw new PdfLayoutError('items', `Print up to ${maxReceipts} receipts at a time.`);

  const type = draft.type;
  const siloedMetadata = draftSiloedMetadata(draft, review);
  const [template, fontBytes] = await Promise.all([readFile(templates[type]), readFile(fontPath)]);
  const measurements = await PDFDocument.create();
  measurements.registerFontkit(fontkit);
  const font = await measurements.embedFont(fontBytes);
  if (draft.type === 'counter' && draft.singleReceipt && review.type === 'counter') {
    const pages = layoutAdaptiveCounter(draft.details, review, font);
    return {
      receiptCount: 1,
      pageCount: pages.length,
      render: (numbers) => renderAdaptiveCounterPdf(template, fontBytes, pages, numbers, siloedMetadata),
    };
  }
  const receipts = layoutReceipts(draft, review, font);
  return {
    receiptCount: receipts.length,
    pageCount: Math.ceil(receipts.length / receiptsPerSheet),
    render: (numbers) => renderReceiptPdf(type, template, fontBytes, receipts, numbers, siloedMetadata),
  };
}

function assignReceiptNumbers(type: ReceiptType, receiptCount: number, numbers: readonly string[]) {
  const series = type === 'delivery' ? 'D' : 'C';
  const pattern = new RegExp(`^${series}(?:0[0-9]{2}|[1-9][0-9]{2,})$`);
  const assigned = [...numbers];
  if (assigned.length !== receiptCount || new Set(assigned).size !== assigned.length
    || assigned.some((number) => !pattern.test(number) || number === `${series}000`)) {
    throw new PdfLayoutError('receipt-number', `Provide one distinct ${series} receipt number for every receipt.`);
  }
  return assigned;
}

async function receiptDocument(type: ReceiptType, firstNumber: string, fontBytes: Uint8Array) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${type === 'delivery' ? 'Delivery' : 'Counter'} Receipt ${firstNumber}`);
  pdf.setCreator('ResiBilis');
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  pdf.registerFontkit(fontkit);
  // Embed the complete pinned font to retain printable outlines across viewers.
  const font = await pdf.embedFont(fontBytes);
  return { pdf, font };
}

function trimCounterTemplate(source: PDFPage) {
  const stream = source.node.Contents();
  if (!(stream instanceof PDFRawStream)) throw new Error('The pinned Counter template header could not be located.');
  const commands = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
  // The upper AMOUNT heading is the last text operation in the pinned Counter header.
  // Remove later commands so text extractors do not see footer and duplicate labels past the crop.
  const lastHeaderCommand = '(AMOUNT) Tj T* ET';
  const end = commands.indexOf(lastHeaderCommand);
  if (end < 0) throw new Error('The pinned Counter template header could not be located.');
  const header = Buffer.from(commands.slice(0, end + lastHeaderCommand.length) + '\n', 'latin1');
  source.node.set(PDFName.of('Contents'), source.doc.context.register(source.doc.context.flateStream(header)));
}

function drawAdaptiveCounterTable(page: PDFPage, groups: number[], footer: boolean) {
  const { boundaries, rowTop, rowHeight, tableBorderWidth, columnRuleWidth } = layouts.counter;
  const [left, sizeLeft, sizeRight, , quantityLeft, , , right] = boundaries;
  const height = page.getHeight();
  const horizontal = (from: number, to: number, top: number, thickness: number) => page.drawLine({
    start: { x: from, y: height - top }, end: { x: to, y: height - top }, thickness, color: counterRules,
  });
  const vertical = (x: number, top: number, bottom: number, thickness: number) => page.drawLine({
    start: { x, y: height - top }, end: { x, y: height - bottom }, thickness, color: counterRules,
  });
  let y = rowTop;
  // Restore the lower half of the header's bottom border at the crop edge.
  horizontal(left, right, y, tableBorderWidth);
  for (const rows of groups) {
    for (let index = 1; index < rows; index += 1) {
      y += rowHeight;
      horizontal(sizeLeft, sizeRight, y, 0.55);
      horizontal(quantityLeft, right, y, 0.55);
    }
    y += rowHeight;
    horizontal(left, right, y, tableBorderWidth);
  }
  for (const x of boundaries) vertical(x, rowTop, y, x === left || x === right ? tableBorderWidth : columnRuleWidth);
  if (footer) {
    const { priceLeft, amountLeft, totalTop, totalBottom, signature: [signatureLeft, signatureTop, signatureRight] } = counterFooter(y);
    page.drawRectangle({ x: priceLeft, y: height - totalBottom, width: right - priceLeft, height: totalBottom - totalTop, borderColor: counterRules, borderWidth: tableBorderWidth });
    vertical(amountLeft, totalTop, totalBottom, columnRuleWidth);
    page.drawLine({ start: { x: signatureLeft, y: height - signatureTop }, end: { x: signatureRight, y: height - signatureTop }, thickness: 0.95, color: ink });
  }
}

async function renderAdaptiveCounterPdf(template: Uint8Array, fontBytes: Uint8Array, pages: CounterPage[], numbers: readonly string[], siloedMetadata: string) {
  const [assigned] = assignReceiptNumbers('counter', 1, numbers);
  const { pdf, font } = await receiptDocument('counter', assigned, fontBytes);
  pdf.setSubject(`ResiBilis Counter Rows v1:${JSON.stringify(pages.map(({ groups }) => groups))}`);
  const [source] = (await PDFDocument.load(template)).getPages();
  trimCounterTemplate(source);
  const { width, height } = source.getSize();
  const headerBottom = height - layouts.counter.rowTop;
  const background = await pdf.embedPage(source, { left: 0, bottom: headerBottom, right: width, top: height });
  const number = new ReceiptLayout(font, new Set(font.getCharacterSet()));
  number.header(['receipt-number', 'Receipt number', assigned], layouts.counter.number);
  for (const { text, groups, footer } of pages) {
    const page = pdf.addPage([width, height]);
    page.drawPage(background, { x: 0, y: headerBottom });
    drawAdaptiveCounterTable(page, groups, footer);
    for (const { value, x, baseline, size } of [...number.text, ...text]) {
      page.drawText(value, { x, y: height - baseline, size, font, color: ink });
    }
  }
  pdf.setKeywords([siloedMetadata]);
  return pdf.save();
}

async function renderReceiptPdf(type: ReceiptType, template: Uint8Array, fontBytes: Uint8Array, receipts: ReceiptContent[], numbers: readonly string[], siloedMetadata: string) {
  const assigned = assignReceiptNumbers(type, receipts.length, numbers);
  const { pdf, font } = await receiptDocument(type, assigned[0], fontBytes);
  const characters = new Set(font.getCharacterSet());
  const [source] = (await PDFDocument.load(template)).getPages();
  const { width, height } = source.getSize();
  const background = await pdf.embedPage(source);
  const paper = rgb(1, 1, 1);
  const { boundaries, rowTop, rowHeight, sharedColumns, tableBorderWidth, columnRuleWidth } = layouts.counter;

  for (let index = 0; index < receipts.length; index += receiptsPerSheet) {
    const page = pdf.addPage([width, height]);
    page.drawPage(background, { x: 0, y: 0 });
    for (const [slot, receipt] of receipts.slice(index, index + receiptsPerSheet).entries()) {
      const slotOffset = slot * secondSlot;
      for (let divider = 1; divider <= receipt.sharedDividerCount; divider += 1) {
        const y = height - (rowTop + rowHeight * divider) - slotOffset;
        for (const column of sharedColumns) {
          // Cover the horizontal rule between the inside edges of the vertical rules.
          const leftRuleWidth = column === 0 ? tableBorderWidth : columnRuleWidth;
          page.drawLine({
            start: { x: boundaries[column] + leftRuleWidth / 2, y },
            end: { x: boundaries[column + 1] - columnRuleWidth / 2, y },
            thickness: 1.5,
            color: paper,
          });
        }
      }
      const number = new ReceiptLayout(font, characters);
      number.header(['receipt-number', 'Receipt number', assigned[index + slot]], layouts[type].number);
      for (const { value, x, baseline, size } of [...number.text, ...receipt.text]) {
        page.drawText(value, { x, y: height - baseline - slotOffset, size, font, color: ink });
      }
    }
  }
  pdf.setKeywords([siloedMetadata]);
  return pdf.save();
}
