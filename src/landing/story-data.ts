export type ReceiptSheetKind = 'delivery' | 'counter';

export const SILOED_URL = 'https://siloed-app.pages.dev';

export const REEL_FPS = 30;
export const REEL_DURATION_FRAMES = 405;

export interface DeliverySampleRow {
  stock: string;
  size: string;
  quantity: string;
  sacks: string;
  unfinished: string;
}

export interface CounterSampleRow {
  description: string;
  size: string;
  quantity: string;
  price: string;
  amount: string;
}

export interface StorySceneSpec {
  id: 'import' | 'totals' | 'siloed';
  stepLabel: string;
  title: string;
  summary: string;
  badge: string;
  receiptRef: string;
  startFrame: number;
  settledFrame: number;
  durationFrames: number;
}

export const DELIVERY_SAMPLE = {
  receiptNo: 'D042',
  secondReceiptNo: 'D043',
  date: 'Nov 28, 2026',
  deliveredTo: 'Garment Buyer',
  from: 'Sample Workshop',
  cutNo: 'C-118',
  drNo: 'DR-409',
  rows: [
    { stock: 'ST-204', size: 'S', quantity: '36', sacks: '1', unfinished: '0' },
    { stock: 'ST-204', size: 'M', quantity: '64', sacks: '2', unfinished: '0' },
    { stock: 'ST-204', size: 'L', quantity: '48', sacks: '2', unfinished: '2' },
    { stock: 'ST-204', size: 'XL', quantity: '28', sacks: '1', unfinished: '0' },
  ] satisfies DeliverySampleRow[],
  totalQuantity: '176',
  totalSacks: '6',
  totalUnfinished: '2',
};

export const COUNTER_SAMPLE = {
  receiptNo: 'C019',
  secondReceiptNo: 'C020',
  date: 'Nov 28, 2026',
  to: 'Wholesale Partner',
  from: 'Sample Workshop',
  rows: [
    { description: 'Cotton Polo', size: 'M', quantity: '60', price: '245.00', amount: '14,700.00' },
    { description: 'Twill Short', size: 'L', quantity: '40', price: '180.00', amount: '7,200.00' },
    { description: 'Linen Shirt', size: 'XL', quantity: '30', price: '215.00', amount: '6,450.00' },
  ] satisfies CounterSampleRow[],
  totalAmount: '₱28,350.00',
};

export const STORY_SCENES: readonly StorySceneSpec[] = [
  {
    id: 'import',
    stepLabel: '01 · Start anywhere',
    title: 'Drop in an existing file or type by hand',
    summary: 'Bring in a spreadsheet, document, or PDF—or enter items directly. Stocks, sizes, and sack counts arrange themselves cleanly.',
    badge: 'Batch_Nov28.xlsx',
    receiptRef: 'D042',
    startFrame: 0,
    settledFrame: 78,
    durationFrames: 135,
  },
  {
    id: 'totals',
    stepLabel: '02 · Automatic totals',
    title: 'Every size, sack, and centavo lined up',
    summary: 'Switch seamlessly between Delivery stock sheets and Counter receipts with clear line pricing and verified totals.',
    badge: 'Counter Receipt · Verified',
    receiptRef: 'C019',
    startFrame: 135,
    settledFrame: 225,
    durationFrames: 135,
  },
  {
    id: 'siloed',
    stepLabel: '03 · Print, keep & send to Siloed',
    title: 'Two receipts per sheet—and straight into Siloed',
    summary: 'Print at actual A4 size, slice along the cut line, reopen originals from History, or direct finished receipts straight into Siloed.',
    badge: 'A4 Ready · Connected to Siloed',
    receiptRef: 'D042 → Siloed',
    startFrame: 270,
    settledFrame: 350,
    durationFrames: 135,
  },
];

export function sceneIndexForFrame(frame: number): number {
  if (frame <= 0) return 0;
  for (let index = STORY_SCENES.length - 1; index >= 0; index -= 1) {
    if (frame >= STORY_SCENES[index].startFrame) return index;
  }
  return 0;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
