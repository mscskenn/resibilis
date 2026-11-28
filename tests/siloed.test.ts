import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createDraft, createItem } from '../src/receipts.ts';
import {
  buildSiloedMetadata,
  DEFAULT_SILOED_CATEGORY,
  DEFAULT_SILOED_SOURCE,
  draftSiloedMetadata,
  MAX_SILOED_METADATA_BYTES,
  MAX_SILOED_SOURCE_LENGTH,
  SILOED_PREFIX,
} from '../src/siloed.ts';
import {
  bindSiloedShareButton,
  canSharePdfFiles,
  createShareablePdfFile,
  ensurePdfFileName,
  isAndroidBrowser,
  PDF_MIME_TYPE,
  sharePdfToSiloed,
  type ShareNavigator,
  type SiloedButtonLike,
  type SiloedShareOutcome,
} from '../src/siloed-share.ts';

function parseSiloed(encoded: string) {
  assert.ok(encoded.startsWith(SILOED_PREFIX), `Expected "${SILOED_PREFIX}" prefix, got: ${encoded}`);
  assert.ok(new TextEncoder().encode(encoded).byteLength <= MAX_SILOED_METADATA_BYTES);
  return JSON.parse(encoded.slice(SILOED_PREFIX.length)) as Record<string, unknown>;
}

test('buildSiloedMetadata formats exact siloed:v1 payload with defaults and valid fields', () => {
  const encoded = buildSiloedMetadata({
    source: 'CTG Garments',
    date: '2026-11-28',
    total: '1450.00',
    category: 'receipt',
  });
  assert.equal(encoded, 'siloed:v1 {"source":"CTG Garments","date":"2026-11-28","total":"1450.00","category":"receipt"}');

  assert.deepEqual(parseSiloed(buildSiloedMetadata()), {
    source: DEFAULT_SILOED_SOURCE,
    category: DEFAULT_SILOED_CATEGORY,
  });
  assert.deepEqual(parseSiloed(buildSiloedMetadata({ source: '  \x00\n\t  ', total: 1450 })), {
    source: 'ResiBilis',
    total: 1450,
    category: 'receipt',
  });
  assert.deepEqual(parseSiloed(buildSiloedMetadata({ total: -0 })), {
    source: 'ResiBilis',
    total: 0,
    category: 'receipt',
  });
});

test('buildSiloedMetadata sanitizes control chars, caps source length, and drops invalid dates/totals', () => {
  const dirtySource = `  Fung’s\tGarments\r\nMain\x00\x07\x7f  `;
  const cleaned = parseSiloed(buildSiloedMetadata({ source: dirtySource, date: '2026-11-28' }));
  assert.equal(cleaned.source, 'Fung’s Garments Main');
  assert.equal(cleaned.date, '2026-11-28');

  const overlong = 'A'.repeat(119) + '😀' + 'B'.repeat(20);
  const capped = parseSiloed(buildSiloedMetadata({ source: overlong }));
  assert.equal(typeof capped.source, 'string');
  assert.ok((capped.source as string).length <= MAX_SILOED_SOURCE_LENGTH);
  assert.equal((capped.source as string).length, 119);

  for (const invalidDate of ['', '2026-02-29', '2026-02-30', '1899-12-31', '0000-01-01', '28-11-2026', '2026/11/28', 'not-a-date']) {
    const parsed = parseSiloed(buildSiloedMetadata({ source: 'Store', date: invalidDate }));
    assert.equal('date' in parsed, false, `Expected invalid date "${invalidDate}" to be omitted`);
  }

  for (const invalidTotal of ['', '   ', '\x00', Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const parsed = parseSiloed(buildSiloedMetadata({ source: 'Store', total: invalidTotal }));
    assert.equal('total' in parsed, false, `Expected invalid total "${String(invalidTotal)}" to be omitted`);
  }
});

test('draftSiloedMetadata extracts company, date, and counter total without adding total for delivery', () => {
  const delivery = createDraft('delivery', new Date(2026, 10, 28));
  delivery.details.company = 'CTG Garments';
  Object.assign(delivery.stocks[0], { stock: '00042', c: '001', dr: '002' });
  Object.assign(delivery.stocks[0].sizes[0], { size: 'M', quantity: '12', sacks: '2' });
  assert.deepEqual(parseSiloed(draftSiloedMetadata(delivery)), {
    source: 'CTG Garments',
    date: '2026-11-28',
    category: 'receipt',
  });

  const counter = createDraft('counter', new Date(2026, 10, 28));
  counter.details.company = 'Fung’s Garments';
  counter.singleReceipt = true;
  counter.items = [
    { ...createItem(), description: 'A5 Kids Body Basic T-Shirt White', size: '#8', c: '001', dr: '002', quantity: '2', price: '100.00', amount: '' },
    { ...createItem(), description: 'A5 Kids Body Basic T-Shirt White', size: '#10', c: '001', dr: '002', quantity: '1', price: '50.00', amount: '49.50' },
  ];
  assert.deepEqual(parseSiloed(draftSiloedMetadata(counter)), {
    source: 'Fung’s Garments',
    date: '2026-11-28',
    total: '249.50',
    category: 'receipt',
  });
});

test('ensurePdfFileName and createShareablePdfFile guarantee .pdf extension and application/pdf MIME', () => {
  assert.equal(ensurePdfFileName('counter-receipt-C001.pdf'), 'counter-receipt-C001.pdf');
  assert.equal(ensurePdfFileName('counter-receipt-C001.PDF'), 'counter-receipt-C001.pdf');
  assert.equal(ensurePdfFileName('counter-receipt-C001'), 'counter-receipt-C001.pdf');
  assert.equal(ensurePdfFileName('   '), 'receipt.pdf');

  const file = createShareablePdfFile(new Blob(['%PDF-1.7'], { type: 'application/octet-stream' }), 'receipt-D001');
  assert.equal(file.name, 'receipt-D001.pdf');
  assert.equal(file.type, PDF_MIME_TYPE);
});

test('canSharePdfFiles enables PDF sharing only on Android browsers and hides it on Windows/macOS desktop Chrome', () => {
  const probed: ShareData[] = [];
  const androidNav: ShareNavigator = {
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
    userAgentData: { platform: 'Android', mobile: true },
    canShare(data) {
      if (data) probed.push(data);
      return Boolean(data?.files?.length === 1 && data.files[0].type === PDF_MIME_TYPE);
    },
    async share() {},
  };

  assert.equal(isAndroidBrowser(androidNav), true);
  assert.equal(canSharePdfFiles(androidNav), true);
  assert.equal(probed.length, 1);
  assert.equal(probed[0].files?.[0].name, 'receipt.pdf');
  assert.equal(probed[0].files?.[0].type, PDF_MIME_TYPE);

  // Android browser without userAgentData falls back to userAgent string.
  const androidUaOnly: ShareNavigator = {
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-S918B) Gecko/128.0 Firefox/128.0',
    canShare: () => true,
    async share() {},
  };
  assert.equal(canSharePdfFiles(androidUaOnly), true);

  // Desktop Windows/macOS/Linux Chrome supports navigator.canShare(), but must NOT show Import to Siloed.
  const windowsChrome: ShareNavigator = {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    userAgentData: { platform: 'Windows', mobile: false },
    canShare: () => true,
    async share() {},
  };
  const macChrome: ShareNavigator = {
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    userAgentData: { platform: 'macOS', mobile: false },
    canShare: () => true,
    async share() {},
  };
  assert.equal(isAndroidBrowser(windowsChrome), false);
  assert.equal(canSharePdfFiles(windowsChrome), false);
  assert.equal(canSharePdfFiles(macChrome), false);

  assert.equal(canSharePdfFiles(undefined), false);
  assert.equal(canSharePdfFiles({}), false);
  assert.equal(canSharePdfFiles({ userAgentData: { platform: 'Android' }, share: async () => {} }), false);
  assert.equal(canSharePdfFiles({ userAgentData: { platform: 'Android' }, canShare: () => false, share: async () => {} }), false);
  assert.equal(canSharePdfFiles({ userAgentData: { platform: 'Android' }, canShare: () => { throw new Error('unsupported'); }, share: async () => {} }), false);
});

test('Import to Siloed button hides on desktop browsers, downloads + shows confirmation before sharing on Android, and updates message after share', async () => {
  const unsupportedButton: SiloedButtonLike = { hidden: false, disabled: false, onclick: () => {} };
  const boundUnsupported = bindSiloedShareButton({
    button: unsupportedButton,
    getPdfBlob: () => new Blob(['%PDF-1.7']),
    fileName: 'delivery-receipt-D001.pdf',
    metadata: buildSiloedMetadata({ source: 'CTG Garments', date: '2026-11-28' }),
    fallbackDownload: () => { throw new Error('Should not download when hidden'); },
    navigator: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0',
      userAgentData: { platform: 'Windows', mobile: false },
      canShare: () => true,
      async share() {},
    },
  });
  assert.equal(boundUnsupported, false);
  assert.equal(unsupportedButton.hidden, true);
  assert.equal(unsupportedButton.disabled, true);
  assert.equal(unsupportedButton.onclick, null);

  const steps: string[] = [];
  const sharedCalls: ShareData[] = [];
  const outcomes: SiloedShareOutcome[] = [];
  const button: SiloedButtonLike = { hidden: true, disabled: true, onclick: null };
  const metadata = buildSiloedMetadata({ source: 'CTG Garments', date: '2026-11-28', total: '1450.00', category: 'receipt' });
  let dialogOpen = true;
  const nav: ShareNavigator = {
    userAgentData: { platform: 'Android', mobile: true },
    canShare: (data) => Boolean(data?.files?.length === 1 && data.files[0].type === PDF_MIME_TYPE),
    async share(data) {
      steps.push('share');
      sharedCalls.push(data);
    },
  };

  const bound = bindSiloedShareButton({
    button,
    getPdfBlob: () => new Blob(['%PDF-1.7\n'], { type: PDF_MIME_TYPE }),
    fileName: 'counter-receipt-C001',
    metadata,
    fallbackDownload: () => steps.push('fallback'),
    navigator: nav,
    isCurrent: () => dialogOpen,
    beforeShare(file) {
      steps.push(`download:${file.name}`);
      steps.push('show-confirmation');
      dialogOpen = false;
    },
    onOutcome(outcome) {
      outcomes.push(outcome);
      if (outcome === 'shared') steps.push('confirmation:Shared PDF to Siloed · Saved in History');
    },
  });

  assert.equal(bound, true);
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);
  assert.ok(button.onclick);

  await button.onclick();

  assert.deepEqual(steps, [
    'download:counter-receipt-C001.pdf',
    'show-confirmation',
    'share',
    'confirmation:Shared PDF to Siloed · Saved in History',
  ]);
  assert.deepEqual(outcomes, ['shared']);
  assert.equal(sharedCalls.length, 1);
  assert.equal(sharedCalls[0].title, 'counter-receipt-C001.pdf');
  assert.equal(sharedCalls[0].text, metadata);
  assert.equal(sharedCalls[0].files?.length, 1);
  assert.equal(sharedCalls[0].files?.[0].name, 'counter-receipt-C001.pdf');
  assert.equal(sharedCalls[0].files?.[0].type, PDF_MIME_TYPE);
});

test('sharePdfToSiloed silently ignores AbortError and falls back to PDF download on other errors or unsupported files', async () => {
  const metadata = buildSiloedMetadata({ source: 'CTG Garments', date: '2026-11-28' });
  const pdfBlob = new Blob(['%PDF-1.7\n'], { type: PDF_MIME_TYPE });

  const abortFallbacks: string[] = [];
  const abortOutcome = await sharePdfToSiloed({
    pdfBlob,
    fileName: 'delivery-receipt-D001.pdf',
    metadata,
    fallbackDownload: (_blob, name) => abortFallbacks.push(name),
    navigator: {
      canShare: () => true,
      async share() { throw new DOMException('User cancelled', 'AbortError'); },
    },
  });
  assert.equal(abortOutcome, 'cancelled');
  assert.deepEqual(abortFallbacks, []);

  const errorFallbacks: Array<{ type: string; name: string }> = [];
  const errorOutcome = await sharePdfToSiloed({
    pdfBlob,
    fileName: 'delivery-receipt-D001',
    metadata,
    fallbackDownload: (blob, name) => errorFallbacks.push({ type: blob.type, name }),
    navigator: {
      canShare: () => true,
      async share() { throw new DOMException('Gesture expired', 'NotAllowedError'); },
    },
  });
  assert.equal(errorOutcome, 'fallback');
  assert.deepEqual(errorFallbacks, [{ type: PDF_MIME_TYPE, name: 'delivery-receipt-D001.pdf' }]);

  const unsupportedFallbacks: string[] = [];
  const unsupportedOutcome = await sharePdfToSiloed({
    pdfBlob,
    fileName: 'delivery-receipt-D002.pdf',
    metadata,
    fallbackDownload: (_blob, name) => unsupportedFallbacks.push(name),
    navigator: {
      canShare: () => false,
      async share() { throw new Error('Should not be called'); },
    },
  });
  assert.equal(unsupportedOutcome, 'fallback');
  assert.deepEqual(unsupportedFallbacks, ['delivery-receipt-D002.pdf']);
});

test('workspace markup and mobile CSS configure the Import to Siloed toolbar cleanly and keep CSV separate', async () => {
  const [html, mobileCss] = await Promise.all([
    readFile(new URL('../src/v31/workspace.html', import.meta.url), 'utf8'),
    readFile(new URL('../public/receipt-design/mobile.css', import.meta.url), 'utf8'),
  ]);
  assert.match(html, /id="confirmation-message"/);
  assert.match(html, /id="share-siloed-pdf"[^>]*hidden[^>]*disabled/);
  assert.match(html, /id="share-siloed-pdf"[\s\S]*?class="download-spinner"/);
  assert.match(html, /id="share-siloed-pdf-label">Import to Siloed</);
  const pdfFooter = html.slice(html.indexOf('id="pdf-dialog"'), html.indexOf('</dialog>', html.indexOf('id="pdf-dialog"')));
  assert.match(pdfFooter, /id="share-siloed-pdf"/);
  assert.match(pdfFooter, /id="download-pdf"/);
  assert.doesNotMatch(pdfFooter, /export-csv/i);

  assert.match(mobileCss, /\.history-actions:has\(\[data-share-siloed\]\)/);
  assert.match(mobileCss, /\.pdf-modal \.modal-foot:has\(#share-siloed-pdf:not\(\[hidden\]\)\)/);
});
