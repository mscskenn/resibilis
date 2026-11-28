import { COUNTER_SAMPLE, DELIVERY_SAMPLE, type ReceiptSheetKind } from './story-data.ts';

const PAPER_BG = '#fffdfa';
const INK = '#201a2c';
const MUTED = '#665f70';
const BRAND = '#4e30a4';
const BRAND_WASH = '#f1ebfc';
const RULE = '#d8d0e2';
const SOFT_FILL = '#f5f2f9';

function drawPerforation(ctx: CanvasRenderingContext2D, width: number, y: number) {
  ctx.save();
  ctx.strokeStyle = '#b4a9c4';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(56, y);
  ctx.lineTo(width - 175, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#8b809d';
  ctx.font = '700 17px "DM Sans", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('CUT HERE', width - 56, y + 6);
  ctx.restore();
}

function drawPaperBase(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = PAPER_BG;
  ctx.fillRect(0, 0, width, height);

  // Subtle warm archival tone along edges
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.4)');
  grad.addColorStop(1, 'rgba(78, 48, 164, 0.035)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Crisp paper hairline border
  ctx.strokeStyle = '#dfd9e4';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, width - 4, height - 4);
}

function drawReceiptBadge(ctx: CanvasRenderingContext2D, x: number, y: number, label: string) {
  ctx.save();
  ctx.font = '700 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  const metrics = ctx.measureText(label);
  const padX = 16;
  const w = metrics.width + padX * 2;
  const h = 40;
  ctx.fillStyle = BRAND_WASH;
  ctx.beginPath();
  ctx.roundRect(x - w, y - 28, w, h, 8);
  ctx.fill();
  ctx.fillStyle = BRAND;
  ctx.textAlign = 'right';
  ctx.fillText(label, x - padX, y);
  ctx.restore();
}

function drawSignatureLine(ctx: CanvasRenderingContext2D, right: number, sigY: number) {
  ctx.strokeStyle = '#3b3349';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(right - 250, sigY);
  ctx.lineTo(right, sigY);
  ctx.stroke();
  ctx.fillStyle = MUTED;
  ctx.font = '700 15px "DM Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RECEIVED BY', right - 125, sigY + 24);
}

function drawDeliverySlip(
  ctx: CanvasRenderingContext2D,
  width: number,
  topY: number,
  receiptNo: string,
  compactSecond: boolean,
) {
  const left = 56;
  const right = width - 56;
  const tableWidth = right - left;

  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = '800 32px "DM Sans", system-ui, sans-serif';
  ctx.fillText('DELIVERY RECEIPT', left, topY + 32);

  drawReceiptBadge(ctx, right, topY + 28, receiptNo);

  ctx.fillStyle = MUTED;
  ctx.font = '600 18px "DM Sans", system-ui, sans-serif';
  ctx.fillText(`DELIVERED TO:  ${DELIVERY_SAMPLE.deliveredTo}`, left, topY + 78);
  ctx.fillText(`FROM:  ${DELIVERY_SAMPLE.from}`, left, topY + 108);

  ctx.textAlign = 'right';
  ctx.fillText(`DATE:  ${DELIVERY_SAMPLE.date}`, right, topY + 78);
  ctx.fillText(`C#: ${DELIVERY_SAMPLE.cutNo}   DR#: ${DELIVERY_SAMPLE.drNo}`, right, topY + 108);

  const tableTop = topY + 132;
  const cols = [0, 0.25, 0.4, 0.64, 0.82, 1.0].map((r) => left + tableWidth * r);
  const headers = ['STOCK#', 'SIZE', 'QUANTITY', 'SACKS', 'UNFIN.'];
  const headerH = 44;
  const rowH = 44;

  // Table header fill
  ctx.fillStyle = SOFT_FILL;
  ctx.fillRect(left, tableTop, tableWidth, headerH);

  ctx.fillStyle = INK;
  ctx.font = '700 16px "DM Sans", system-ui, sans-serif';
  headers.forEach((h, i) => {
    const cx = (cols[i] + cols[i + 1]) / 2;
    ctx.textAlign = 'center';
    ctx.fillText(h, cx, tableTop + 28);
  });

  const rows = compactSecond ? DELIVERY_SAMPLE.rows.slice(0, 3) : DELIVERY_SAMPLE.rows;
  rows.forEach((row, idx) => {
    const ry = tableTop + headerH + idx * rowH;
    const values = [row.stock, row.size, row.quantity, row.sacks, row.unfinished];
    ctx.fillStyle = INK;
    ctx.font = '500 19px "DM Sans", system-ui, sans-serif';
    values.forEach((val, ci) => {
      const cx = (cols[ci] + cols[ci + 1]) / 2;
      ctx.textAlign = 'center';
      ctx.fillText(val, cx, ry + 29);
    });
  });

  // Total row
  const totalY = tableTop + headerH + rows.length * rowH;
  ctx.fillStyle = '#faf8fd';
  ctx.fillRect(left, totalY, tableWidth, rowH);
  ctx.fillStyle = INK;
  ctx.font = '800 18px "DM Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TOTAL', (cols[1] + cols[2]) / 2, totalY + 29);
  ctx.fillStyle = BRAND;
  ctx.fillText(
    compactSecond ? '148' : DELIVERY_SAMPLE.totalQuantity,
    (cols[2] + cols[3]) / 2,
    totalY + 29,
  );
  ctx.fillStyle = INK;
  ctx.fillText(
    compactSecond ? '5' : DELIVERY_SAMPLE.totalSacks,
    (cols[3] + cols[4]) / 2,
    totalY + 29,
  );
  ctx.fillText(
    compactSecond ? '2' : DELIVERY_SAMPLE.totalUnfinished,
    (cols[4] + cols[5]) / 2,
    totalY + 29,
  );

  const tableBottom = totalY + rowH;

  // Grid lines
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.5;
  for (let i = 1; i < cols.length - 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(cols[i], tableTop);
    ctx.lineTo(cols[i], tableBottom);
    ctx.stroke();
  }
  for (let r = 0; r <= rows.length; r += 1) {
    const y = tableTop + headerH + r * rowH;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  // Outer table border
  ctx.strokeStyle = '#3b3349';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(left, tableTop, tableWidth, tableBottom - tableTop);

  // Signature line
  drawSignatureLine(ctx, right, tableBottom + 56);
}

function drawCounterSlip(
  ctx: CanvasRenderingContext2D,
  width: number,
  topY: number,
  receiptNo: string,
  compactSecond: boolean,
) {
  const left = 56;
  const right = width - 56;
  const tableWidth = right - left;

  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = '800 32px "DM Sans", system-ui, sans-serif';
  ctx.fillText('COUNTER RECEIPT', left, topY + 32);

  drawReceiptBadge(ctx, right, topY + 28, receiptNo);

  ctx.fillStyle = MUTED;
  ctx.font = '600 18px "DM Sans", system-ui, sans-serif';
  ctx.fillText(`FROM:  ${COUNTER_SAMPLE.from}`, left, topY + 78);
  ctx.fillText(`TO:  ${COUNTER_SAMPLE.to}`, left, topY + 108);

  ctx.textAlign = 'right';
  ctx.fillText(`DATE:  ${COUNTER_SAMPLE.date}`, right, topY + 78);

  const tableTop = topY + 132;
  const cols = [0, 0.34, 0.46, 0.6, 0.78, 1.0].map((r) => left + tableWidth * r);
  const headers = ['DESCRIPTION', 'SIZE', 'QTY', 'PRICE', 'AMOUNT'];
  const headerH = 44;
  const rowH = 46;

  ctx.fillStyle = SOFT_FILL;
  ctx.fillRect(left, tableTop, tableWidth, headerH);

  ctx.fillStyle = INK;
  ctx.font = '700 16px "DM Sans", system-ui, sans-serif';
  headers.forEach((h, i) => {
    const cx = (cols[i] + cols[i + 1]) / 2;
    ctx.textAlign = 'center';
    ctx.fillText(h, cx, tableTop + 28);
  });

  const rows = compactSecond ? COUNTER_SAMPLE.rows.slice(0, 2) : COUNTER_SAMPLE.rows;
  rows.forEach((row, idx) => {
    const ry = tableTop + headerH + idx * rowH;
    ctx.fillStyle = INK;
    ctx.font = '500 19px "DM Sans", system-ui, sans-serif';

    ctx.textAlign = 'left';
    ctx.fillText(row.description, cols[0] + 16, ry + 30);
    ctx.textAlign = 'center';
    ctx.fillText(row.size, (cols[1] + cols[2]) / 2, ry + 30);
    ctx.textAlign = 'right';
    ctx.fillText(row.quantity, cols[3] - 16, ry + 30);
    ctx.fillText(row.price, cols[4] - 16, ry + 30);
    ctx.font = '700 19px "DM Sans", system-ui, sans-serif';
    ctx.fillText(row.amount, cols[5] - 16, ry + 30);
  });

  const tableBottom = tableTop + headerH + rows.length * rowH;

  // Grid lines
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1.5;
  for (let i = 1; i < cols.length - 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(cols[i], tableTop);
    ctx.lineTo(cols[i], tableBottom);
    ctx.stroke();
  }
  for (let r = 0; r < rows.length; r += 1) {
    const y = tableTop + headerH + r * rowH;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#3b3349';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(left, tableTop, tableWidth, tableBottom - tableTop);

  // Total box aligned right (faithful to counter.png)
  const totalBoxTop = tableBottom + 16;
  const totalBoxH = 48;
  ctx.fillStyle = BRAND_WASH;
  ctx.fillRect(cols[3], totalBoxTop, right - cols[3], totalBoxH);
  ctx.strokeStyle = '#3b3349';
  ctx.lineWidth = 2;
  ctx.strokeRect(cols[3], totalBoxTop, right - cols[3], totalBoxH);
  ctx.beginPath();
  ctx.moveTo(cols[4], totalBoxTop);
  ctx.lineTo(cols[4], totalBoxTop + totalBoxH);
  ctx.stroke();

  ctx.fillStyle = INK;
  ctx.font = '800 17px "DM Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TOTAL', (cols[3] + cols[4]) / 2, totalBoxTop + 30);
  ctx.fillStyle = BRAND;
  ctx.font = '800 21px "DM Sans", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(compactSecond ? '₱21,900.00' : COUNTER_SAMPLE.totalAmount, right - 16, totalBoxTop + 31);

  // Signature line
  drawSignatureLine(ctx, right, totalBoxTop + totalBoxH + 50);
}

export function createReceiptCanvas(kind: ReceiptSheetKind): HTMLCanvasElement {
  const width = 1024;
  const height = 1380;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  drawPaperBase(ctx, width, height);

  if (kind === 'delivery') {
    drawDeliverySlip(ctx, width, 54, DELIVERY_SAMPLE.receiptNo, false);
    drawPerforation(ctx, width, 690);
    drawDeliverySlip(ctx, width, 738, DELIVERY_SAMPLE.secondReceiptNo, true);
  } else {
    drawCounterSlip(ctx, width, 54, COUNTER_SAMPLE.receiptNo, false);
    drawPerforation(ctx, width, 690);
    drawCounterSlip(ctx, width, 738, COUNTER_SAMPLE.secondReceiptNo, true);
  }

  return canvas;
}
