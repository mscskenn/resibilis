import { deliverySizeLimit } from './core.mjs';

const vendorPath = '/receipt-design/vendor/';
const pdfModule = `${vendorPath}pdf.min.mjs`;

// The importer uses the same coordinates as the server's v31 A4 template.
export const layouts = {
  delivery: {
    horizontal: [38,216.64,270.64,449.28,503.28,557.28],
    rowTop: 169, rowHeight: 22.99, rowCount: deliverySizeLimit, signature: [408.28,391.94,553.28],
    fields: {
      receiptNo: [472.54,44,563.28], date: [452.70,66,563.28], to: [111.33,84,412], from: [71.32,110,412],
      cut: [440.96,84,563.28], dr: [448.12,110,563.28]
    }
  },
  counter: {
    horizontal: [32,164,214,272,333,401,465,563.28],
    rowTop: 148, rowHeight: 22.5, rowCount: 7, signature: [408.28,371.94,553.28],
    fields: {receiptNo: [477.36,44,563.28], date: [440.70,66,563.28], from: [71.32,84,412], to: [56.21,110,412]}
  }
};
export const secondReceiptOffset = 407.945;

let reading;
export function pdfReader() {
  reading ||= import(/* @vite-ignore */ new URL(pdfModule, location.origin).href).then(lib => {
    lib.GlobalWorkerOptions.workerSrc = new URL(`${vendorPath}pdf.worker.min.mjs`, location.origin).href;
    return lib;
  }).catch(error => {
    reading = null;
    throw error;
  });
  return reading;
}

export async function openPDF(data) {
  const lib = await pdfReader();
  const task = lib.getDocument({
    data,
    isEvalSupported: false,
    standardFontDataUrl: new URL(`${vendorPath}standard_fonts/`, location.origin).href,
  });
  try {
    return await task.promise;
  } catch (error) {
    await task.destroy().catch(() => {});
    throw error;
  }
}
