import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PrintScaling, rgb, type PDFFont } from 'pdf-lib';
import { displayDate, formatMoney, formatQuantity, normalizeMoney, reviewDraft, type Details, type Draft, type ReceiptType } from '../receipts.ts';

export const receiptTemplateVersion = 'a4-v1';

const a4 = { width: 595.2756, height: 841.8898 };
const secondSlot = 407.9449;
const cut = a4.height / 2;
const maxReceipts = 100;
const maxDeliveryRows = 7;
const fontPath = createRequire(import.meta.url).resolve('@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf');
const templates = {
  delivery: new URL('./templates/delivery_receipt.pdf', import.meta.url),
  counter: new URL('./templates/counter_receipt.pdf', import.meta.url),
};

const positions = {
  delivery: { numberLeft: 472.5, dateLeft: 452.7, companyLeft: 111.3, companyY: 84, fromY: 110, receivedY: 391.9 },
  counter: { numberLeft: 477.4, dateLeft: 440.7, companyLeft: 56.2, companyY: 110, fromY: 84, receivedY: 371.9 },
};

type Text = { value: string; x: number; baseline: number; size: number };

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

class ReceiptLayout {
  private readonly font: PDFFont;
  private readonly characters: Set<number>;
  readonly text: Text[] = [];

  constructor(font: PDFFont) {
    this.font = font;
    this.characters = new Set(font.getCharacterSet());
  }

  line(field: string, label: string, value: string, left: number, right: number, baseline: number, align: 'left' | 'center' | 'right' = 'left', size = 10) {
    if (!value.trim()) return;
    const printable = this.printable(field, label, value, false);
    const width = this.font.widthOfTextAtSize(printable, size);
    if (width > right - left) throw new PdfLayoutError(field, `${label} is too long for the printed receipt.`);
    const x = align === 'right' ? right - width : align === 'center' ? (left + right - width) / 2 : left;
    this.text.push({ value: printable, x, baseline, size });
  }

  description(field: string, value: string) {
    const label = 'Description';
    const left = 36;
    const right = 160;
    const size = 9;
    const lines: string[] = [];
    for (const paragraph of this.printable(field, label, value, true).split('\n')) {
      let line = '';
      for (const word of paragraph.trim().split(/\s+/u)) {
        const proposed = line ? `${line} ${word}` : word;
        if (line && this.font.widthOfTextAtSize(proposed, size) > right - left) {
          lines.push(line);
          line = word;
        } else {
          line = proposed;
        }
      }
      lines.push(line);
    }
    if (lines.length > 2) throw new PdfLayoutError(field, 'Description is too long for the printed receipt. Shorten it to fit two lines.');
    const firstBaseline = lines.length === 1 ? 162.5 : 157.75;
    lines.forEach((line, index) => this.line(field, label, line, left, right, firstBaseline + index * 9.5, 'left', size));
  }

  private printable(field: string, label: string, value: string, allowNewline: boolean) {
    const printable = value.replace(/\r\n?/g, '\n').normalize('NFC');
    for (const character of printable) {
      if (allowNewline && character === '\n') continue;
      const code = character.codePointAt(0)!;
      if (code < 32 || (code >= 127 && code < 160) || !this.characters.has(code)) {
        throw new PdfLayoutError(field, `${label} contains a character the PDF cannot print.`);
      }
    }
    return printable;
  }
}

function sharedDetails(layout: ReceiptLayout, type: ReceiptType, details: Details) {
  const place = positions[type];
  layout.line('company', 'Company', details.company, place.companyLeft + 2, 410, place.companyY - 2.5);
  layout.line('from', 'From', details.from, 73.3, 410, place.fromY - 2.5);
  layout.line('date', 'Date', displayDate(details.date), place.dateLeft + 2, 561.3, 63.5);
  layout.line('received-by', 'Received By', details.receivedBy, 410.3, 551.3, place.receivedY - 2.5, 'center');
}

function layoutReceipts(draft: Draft, review: ReturnType<typeof reviewDraft>, font: PDFFont): Text[][] {
  if (review.type === 'delivery') {
    return review.units.map(({ stock, sizes, quantityTotal }) => {
      const layout = new ReceiptLayout(font);
      const prefix = `stock-${stock.id}`;
      const stockField = `${prefix}-stock`;
      if (sizes.length > maxDeliveryRows) {
        throw new PdfLayoutError(stockField, `Stock ${stock.stock} has more than 7 size rows. The Delivery template fits 7 size rows per receipt.`);
      }
      sharedDetails(layout, 'delivery', draft.details);
      layout.line(`${prefix}-c`, 'C#', stock.c, 443, 561.3, 81.5);
      layout.line(`${prefix}-dr`, 'DR#', stock.dr, 450.1, 561.3, 107.5);
      layout.line(stockField, 'Stock#', stock.stock, 43, 211.6, 184);
      sizes.forEach((row, index) => {
        const y = 184 + index * 23;
        const id = `size-${row.id}`;
        layout.line(`${id}-size`, 'Size', row.size, 220.6, 266.6, y, 'center');
        layout.line(`${id}-quantity`, 'Quantity', row.quantity, 275.6, 444.3, y, 'right');
        layout.line(`${id}-unfinished`, 'No. of Unfinished', row.unfinished, 453.3, 499.3, y, 'right');
        layout.line(`${id}-sacks`, 'No. of Sacks', row.sacks, 507.3, 553.3, y, 'right');
      });
      layout.line(stockField, 'Total quantity', formatQuantity(quantityTotal), 339.6, 444.3, 347.4, 'right');
      return layout.text;
    });
  }

  return review.units.map(({ item, accepted }) => {
    const layout = new ReceiptLayout(font);
    const id = `item-${item.id}`;
    if (accepted === undefined) throw new PdfLayoutError(`${id}-amount`, 'Enter a valid amount.');
    sharedDetails(layout, 'counter', draft.details);
    const amount = formatMoney(accepted);
    const row = 162.5;
    layout.description(`${id}-description`, item.description);
    layout.line(`${id}-size`, 'Size', item.size, 168, 210, row, 'center');
    layout.line(`${id}-c`, 'C#', item.c, 218, 268, row, 'center');
    layout.line(`${id}-dr`, 'DR#', item.dr, 276, 329, row, 'center');
    layout.line(`${id}-quantity`, 'Quantity', item.quantity, 338, 396, row, 'right');
    layout.line(`${id}-price`, 'Price', normalizeMoney(item.price), 406, 460, row, 'right');
    layout.line(`${id}-amount`, 'Amount', amount, 470, 558.3, row, 'right');
    layout.line(`${id}-amount`, 'Total amount', amount, 470, 558.3, 329.5, 'right');
    return layout.text;
  });
}

export async function prepareReceiptPdf(draft: Draft): Promise<PreparedReceiptPdf> {
  const review = reviewDraft(draft);
  const invalid = Object.entries(review.issues)[0];
  if (invalid) throw new PdfLayoutError(invalid[0], invalid[1]);
  if (review.units.length > maxReceipts) throw new PdfLayoutError('items', `Generate up to ${maxReceipts} receipts per batch.`);

  const type = draft.type;
  const [template, fontBytes] = await Promise.all([readFile(templates[type]), readFile(fontPath)]);
  const measurements = await PDFDocument.create();
  measurements.registerFontkit(fontkit);
  const font = await measurements.embedFont(fontBytes);
  const receipts = layoutReceipts(draft, review, font);
  return {
    receiptCount: receipts.length,
    pageCount: Math.ceil(receipts.length / 2),
    render: (numbers) => renderReceiptPdf(type, template, fontBytes, receipts, numbers),
  };
}

async function renderReceiptPdf(type: ReceiptType, template: Uint8Array, fontBytes: Uint8Array, receipts: Text[][], numbers: readonly string[]) {
  const series = type === 'delivery' ? 'D' : 'C';
  const pattern = new RegExp(`^${series}(?:0[0-9]{2}|[1-9][0-9]{2,})$`);
  const assigned = [...numbers];
  if (assigned.length !== receipts.length || new Set(assigned).size !== assigned.length
    || assigned.some((number) => !pattern.test(number) || number === `${series}000`)) {
    throw new PdfLayoutError('receipt-number', `Provide one distinct ${series} receipt number for every receipt.`);
  }

  const pdf = await PDFDocument.create();
  pdf.setTitle(`ResiBilis ${type === 'delivery' ? 'Delivery' : 'Counter'} Receipts`);
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  pdf.registerFontkit(fontkit);
  // The fontkit subset drops glyph outlines from this TrueType font in PDF viewers.
  const font = await pdf.embedFont(fontBytes);
  const [source] = (await PDFDocument.load(template)).getPages();
  const fullBackground = receipts.length > 1 ? await pdf.embedPage(source) : undefined;
  // The single-slot background includes the cut guide through its bottom edge.
  const upperBackground = receipts.length % 2 ? await pdf.embedPage(source, {
    left: 0, right: a4.width, top: a4.height, bottom: cut - 1,
  }) : undefined;
  const ink = rgb(0.13, 0.17, 0.22);

  for (let index = 0; index < receipts.length; index += 2) {
    const page = pdf.addPage([a4.width, a4.height]);
    const paired = index + 1 < receipts.length;
    const background = paired ? fullBackground! : upperBackground!;
    page.drawPage(background, { x: 0, y: paired ? 0 : cut - 1 });
    for (let slot = 0; slot < (paired ? 2 : 1); slot++) {
      const offset = slot * secondSlot;
      const number = new ReceiptLayout(font);
      number.line('receipt-number', 'Receipt number', assigned[index + slot], positions[type].numberLeft + 2, 561.3, 41.5);
      for (const { value, x, baseline, size } of [...number.text, ...receipts[index + slot]]) {
        page.drawText(value, { x, y: a4.height - baseline - offset, size, font, color: ink });
      }
    }
  }
  return pdf.save();
}
