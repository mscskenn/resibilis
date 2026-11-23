import { amountFor, clean, deliverySizeLimit, hasSizeValues, labels, quantityTotal, receiptsPerSheet, totalFor, types } from './core.mjs';

const assets = new URL('./assets/', import.meta.url);
export const layouts = {
  delivery: {
    horizontal: [38,216.64,270.64,449.28,503.28,557.28],
    rowTop:169, rowHeight:22.99, rowCount:deliverySizeLimit, signature:[408.28,391.94,553.28],
    total:[334.64,329.94,449.28,357.94],
    fields:{
      receiptNo:[472.54,44,563.28],date:[452.70,66,563.28],to:[111.33,84,412],from:[71.32,110,412],
      cut:[440.96,84,563.28],dr:[448.12,110,563.28]
    }
  },
  counter: {
    horizontal: [32,164,214,272,333,401,465,563.28],
    rowTop:148, rowHeight:22.5, rowCount:7, signature:[408.28,371.94,553.28],
    total:[465,313.5,563.28,338.5],
    fields:{receiptNo:[477.36,44,563.28],date:[440.70,66,563.28],from:[71.32,84,412],to:[56.21,110,412]}
  }
};
export const secondReceiptOffset = 407.945;
let libraries, fontAsset, reading;
const blankAssets = {};
function getWriter() {
  libraries ||= Promise.all([import('./vendor/pdf-lib.min.js'),import('./vendor/fontkit.umd.min.js')])
    .then(()=>({lib:globalThis.PDFLib,fontkit:globalThis.fontkit})).catch(error=>{libraries=null;throw error;});
  return libraries;
}
async function fetchAsset(name) {
  const response = await fetch(new URL(name,assets));
  if (!response.ok) throw new Error('The print template could not be loaded. Please try again.');
  return response.arrayBuffer();
}
export async function pdfReader() {
  reading ||= import('./vendor/pdf.min.mjs').then(lib => {
    lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs',import.meta.url).href;
    return lib;
  }).catch(error=>{reading=null;throw error;});
  return reading;
}
export async function openPDF(data) {
  const lib = await pdfReader();
  return lib.getDocument({data, isEvalSupported:false, standardFontDataUrl:new URL('./vendor/standard_fonts/',import.meta.url).href}).promise;
}
function fit(font, text, width, maxLines, initial, minimum) {
  for (let size=initial;size>=minimum;size-=0.5) {
    const lines=[];
    let line='';
    for (const word of text.split(/\s+/u)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate,size)<=width) {line=candidate;continue;}
      if (line) {lines.push(line);line='';}
      if (font.widthOfTextAtSize(word,size)<=width) {line=word;continue;}
      if (maxLines===1) {lines.push(word);continue;}
      for (const letter of word) {
        if (line && font.widthOfTextAtSize(line+letter,size)>width) {lines.push(line);line='';}
        line+=letter;
      }
    }
    if (line) lines.push(line);
    if (lines.length<=maxLines && lines.every(line=>font.widthOfTextAtSize(line,size)<=width)) return {lines,size};
  }
  return null;
}
function drawText(page, font, ink, value, bounds, label, options={}) {
  const text=clean(value);
  if (!text) return;
  const [x, topBaseline, width]=bounds;
  const {align='left',maxLines=1,initial=10,minimum=5}=options;
  const result=fit(font,text,width,maxLines,initial,minimum);
  if (!result) throw new Error(`${label} is too long for the print template. Shorten it or split it across rows.`);
  const {lines,size}=result;
  for (const [index,line] of lines.entries()) {
    const dx=align==='center'?(width-font.widthOfTextAtSize(line,size))/2:align==='right'?width-font.widthOfTextAtSize(line,size):0;
    page.drawText(line,{font,size,color:ink,x:x+dx,y:page.getHeight()-topBaseline+((lines.length-1)/2-index)*(size+2)});
  }
}
export async function fillReceipt(type, details, rows) {
  const [{lib,fontkit},blank,fontData]=await Promise.all([
    getWriter(),
    blankAssets[type] ||= fetchAsset(`${type}.pdf`).catch(error=>{delete blankAssets[type];throw error;}),
    fontAsset ||= fetchAsset('NotoSans-Regular.ttf').catch(error=>{fontAsset=null;throw error;})
  ]);
  const source=await lib.PDFDocument.load(blank);
  const pdf=await lib.PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font=await pdf.embedFont(fontData,{subset:true});
  const charSet=new Set(font.getCharacterSet());
  const ink=lib.rgb(.10,.17,.22);
  const spec=types[type], layout=layouts[type];
  const draw=(page,value,bounds,label,options)=>{
    if ([...clean(value)].some(char=>!charSet.has(char.codePointAt(0)) && !/\s/u.test(char))) throw new Error(`${label} contains a character the print font does not support.`);
    drawText(page,font,ink,value,bounds,label,options);
  };
  for (let sheet=0;sheet<rows.length;sheet+=receiptsPerSheet) {
    const [page]=await pdf.copyPages(source,[0]);
    pdf.addPage(page);
    for (const [slot,row] of rows.slice(sheet,sheet+receiptsPerSheet).entries()) {
      const offset=slot*secondReceiptOffset;
      for (const [key,[left,line,right]] of Object.entries(layout.fields)) {
        draw(page,row[key] ?? details[key],[left+2,offset+line-3,right-left-4],labels[key]);
      }
      const lineItems=type==='delivery'?row.sizes.filter(hasSizeValues):[row];
      if (!lineItems.length) lineItems.push({});
      if (lineItems.length>layout.rowCount) throw new Error(`Only ${layout.rowCount} sizes fit on a Delivery Receipt.`);
      for (const [lineIndex,line] of lineItems.entries()) {
        for (const [index,key] of (spec.tableColumns ?? spec.columns).entries()) {
          const left=layout.horizontal[index], right=layout.horizontal[index+1];
          const textColumn=index===0;
          const baseline=layout.rowTop+layout.rowHeight*(lineIndex+.5)+3;
          const value=key==='amount'?amountFor(line):key==='stock'?(lineIndex===0?row.stock:''):line[key];
          draw(page,value,[left+5,offset+baseline,right-left-10],
            `${labels[key]} in receipt ${sheet+slot+1}`,{maxLines:textColumn?2:1,align:textColumn?'left':['amount','price'].includes(key)?'right':'center',initial:textColumn?8.5:9});
        }
      }
      const [totalLeft,totalTop,totalRight,totalBottom]=layout.total;
      const total=type==='delivery'?quantityTotal(lineItems):amountFor(row)?totalFor([row]):'';
      draw(page,total,[totalLeft+5,offset+(totalTop+totalBottom)/2+3,totalRight-totalLeft-10],'Total',{align:'right'});
      const [left,line,right]=layout.signature;
      draw(page,details.receivedBy,[left+2,offset+line-3,right-left-4],labels.receivedBy,{align:'center'});
    }
  }
  pdf.setTitle(spec.name+(rows[0]?.receiptNo?' '+rows[0].receiptNo:''));
  pdf.setCreator('ResiBilis');
  return pdf.save();
}
