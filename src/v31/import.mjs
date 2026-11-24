import { counterRowsPerPage, maxCounterProducts } from '../receipts.ts';
import { clean, columnHeaders, counterSizeLimit, emptyRow, keyName, labels, findColumn, findType, mappedRows, parseDelimited, readDetails, types } from './core.mjs';
import { layouts, openPDF, secondReceiptOffset } from './pdf.mjs';

const zipModule = '/receipt-design/vendor/jszip.min.js';
const wordModule = '/receipt-design/vendor/legacy-word.mjs';
const direct = (node,name) => [...(node?.children||[])].filter(child=>child.localName===name);
const descendants = (node,name) => [...(node?.getElementsByTagNameNS('*',name)||[])];
const attr = (node,name) => [...(node?.attributes||[])].find(a=>a.localName===name)?.value;
const textAt = (node,name) => descendants(node,name)[0]?.textContent ?? '';
function parseXML(text) {
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if (descendants(doc,'parsererror').length) throw new Error('A document component could not be read.');
  return doc;
}
async function zipFile(data) {
  await import(/* @vite-ignore */ new URL(zipModule, location.origin).href);
  return globalThis.JSZip.loadAsync(data);
}
async function xmlAt(zip,path) {
  const member=zip.file(path);
  return member ? parseXML(await member.async('string')) : null;
}
const paragraphs = node => descendants(node,'p').map(p=>descendants(p,'t').map(t=>t.textContent).join('')).join(' ').trim();
function parsePlain(text,separators) {
  if (!clean(text)) throw new Error('The document has no extractable text.');
  const matrix = text.includes('\t') || separators ?
    parseDelimited(text,separators) :
    text.split(/\r?\n/).map(line=>line.split(/\s{2,}/));
  const input = matrix.find(columnHeaders);
  const details = readDetails(text.split(/\r?\n/));
  if (!input && /(^|\n)\s*(?:Description|Stock#)[\s,;]/i.test(text)) return mappedRows(parseDelimited(text),details);
  return mappedRows(matrix,details);
}
async function readDocx(data) {
  const zip=await zipFile(data);
  const doc=await xmlAt(zip,'word/document.xml');
  if (!doc) throw new Error('This Word file has no readable document.');
  const body=descendants(doc,'body')[0];
  const lines=[];
  const matrix=[];
  for (const node of body?.children || []) {
    if (node.localName==='p') {
      const parts=[];
      for (const item of node.getElementsByTagName('*')) {
        if (item.localName==='t') parts.push(item.textContent);
        if (item.localName==='tab') parts.push('\t');
      }
      lines.push(parts.join(''));
    }
    if (node.localName==='tbl') {
      const rows=direct(node,'tr').map(row=>direct(row,'tc').map(paragraphs));
      if (rows.some(columnHeaders)) matrix.push(...rows);
      else lines.push(...rows.map(row=>row.join('\t')));
    }
  }
  return matrix.length ? mappedRows(matrix,readDetails(lines)) : parsePlain(lines.join('\n'));
}

function excelColumn(ref) {
  return [...(ref.match(/^[A-Z]+/i)?.[0]||'A').toUpperCase()].reduce((index,char)=>index*26+char.charCodeAt(0)-64,0)-1;
}
function applyExcelFormat(value,id,formats,date1904) {
  if (!/^-?\d+(\.\d+)?$/.test(value)) return value;
  const pattern=formats.get(String(id));
  if (pattern && /^0{2,}$/.test(pattern) && /^\d+$/.test(value)) return value.padStart(pattern.length,'0');
  const dateStyle=(id>=14 && id<=17)||id===22||/y{2,4}.*[md]|[md].*y{2,4}/i.test(pattern||'');
  if (dateStyle && Number(value)>=1 && Number(value)<3000000) {
    const serial=Math.floor(Number(value));
    const base=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,serial<60?31:30);
    return new Date(base+serial*86400000).toISOString().slice(0,10);
  }
  return value;
}
async function readXlsx(data) {
  const zip=await zipFile(data);
  const [book,rels,strings,style]=await Promise.all(['xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/sharedStrings.xml','xl/styles.xml'].map(path=>xmlAt(zip,path)));
  if (!book || !rels) throw new Error('This Excel file does not contain a readable workbook.');
  const values=descendants(strings,'si').map(item=>descendants(item,'t').map(node=>node.textContent).join(''));
  const formats=new Map(descendants(style,'numFmt').map(node=>[attr(node,'numFmtId'),attr(node,'formatCode')]));
  const styleIds=direct(descendants(style,'cellXfs')[0],'xf').map(node=>Number(attr(node,'numFmtId')||0));
  const targets=new Map(descendants(rels,'Relationship').map(node=>[attr(node,'Id'),attr(node,'Target')]));
  const date1904=['1','true'].includes(attr(descendants(book,'workbookPr')[0],'date1904'));
  const candidates=[];
  for (const sheet of descendants(book,'sheet')) {
    const target=targets.get(attr(sheet,'id'));
    if (!target || target.startsWith('http')) continue;
    const path=target.startsWith('/')?target.slice(1):new URL(target,'https://workbook.local/xl/').pathname.slice(1);
    const doc=await xmlAt(zip,path);
    if (!doc) continue;
    const matrix=descendants(doc,'row').map(row=>{
      const cells=[];
      for (const [index,cell] of direct(row,'c').entries()) {
        const position=attr(cell,'r')?excelColumn(attr(cell,'r')):index;
        const kind=attr(cell,'t');
        const value=textAt(cell,'v');
        cells[position]=kind==='s' ? values[Number(value)]??'' :
          kind==='inlineStr' ? descendants(cell,'t').map(t=>t.textContent).join('') :
          kind==='e' ? '' : (!kind || kind==='n') ? applyExcelFormat(value,styleIds[Number(attr(cell,'s')||0)]??0,formats,date1904) : value;
      }
      return Array.from(cells,cell=>cell??'');
    });
    if (!matrix.some(columnHeaders)) continue;
    candidates.push(mappedRows(matrix));
  }
  if (!candidates.length) throw new Error('No Excel sheet has matching receipt headers.');
  if (candidates.length>1) candidates[0].notes.push('Imported the first matching sheet. Save each additional receipt as its own file.');
  return candidates[0];
}
function textLines(items) {
  const rows=[];
  for (const item of items.sort((a,b)=>a.top-b.top || a.x-b.x)) {
    const last=rows.at(-1);
    if (!last || Math.abs(item.top-last.top)>4.1) rows.push({top:item.top,cells:[item]});
    else last.cells.push(item);
  }
  return rows.map(r=>({...r,cells:r.cells.sort((a,b)=>a.x-b.x)}));
}
const joinText = items=>items.map(item=>item.text).join(' ').trim();
const counterRowsSubject = 'ResiBilis Counter Rows v1:';
const counterSharedColumns = new Set(['description','cut','dr']);

async function counterPageGroups(pdf) {
  const metadata=await pdf.getMetadata().catch(()=>null);
  const subject=metadata?.info?.Subject;
  if (typeof subject!=='string' || !subject.startsWith(counterRowsSubject)) return null;
  const encoded=subject.slice(counterRowsSubject.length);
  let pages;
  try {
    if (encoded.length<=maxCounterProducts*6) pages=JSON.parse(encoded);
  } catch { /* Report an invalid layout below. */ }
  if (!Array.isArray(pages) || pages.length!==pdf.numPages || pages.length>maxCounterProducts
    || pages.some(page=>!Array.isArray(page) || !page.length || page.length>maxCounterProducts
      || page.some(count=>!Number.isInteger(count) || count<1 || count>counterSizeLimit)
      || page.reduce((total,count)=>total+count,0)>counterRowsPerPage)
    || pages.flat().length>maxCounterProducts) {
    throw new Error('The Counter PDF has invalid product row information.');
  }
  return pages;
}

function adaptiveCounterPage(lines, groups, pageIndex, finalPage) {
  const {fields,horizontal,rowTop,rowHeight,signature}=layouts.counter;
  const pageItems=lines.flatMap(line=>line.cells);
  const [numberLeft,numberBaseline,numberRight]=fields.receiptNo;
  const receiptNumber=pageItems.find(item=>item.x>=numberLeft && item.x<numberRight
    && Math.abs(item.top-numberBaseline+3)<4 && /^C\d{3,}$/.test(item.text));
  if (!receiptNumber) throw new Error('The Counter PDF is missing its receipt number.');
  // PDF.js can return clipped labels from the template. The printed values share the receipt number's font.
  const printed=pageItems.filter(item=>item.font===receiptNumber.font);
  const textWithin=(left,right,top,bottom)=>joinText(printed.filter(item=>
    item.x>=left && item.x<right && item.top>=top && item.top<bottom));
  const details={};
  for (const [key,[left,baseline,right]] of Object.entries(fields)) {
    const value=textWithin(left,right,baseline-7,baseline+1);
    if (value) details[key]=value;
  }

  const items=[];
  let groupTop=rowTop;
  for (const [groupIndex,count] of groups.entries()) {
    const groupBottom=groupTop+count*rowHeight;
    const rows=Array.from({length:count},emptyRow);
    for (const [column,key] of types.counter.columns.entries()) {
      const left=horizontal[column], right=horizontal[column+1];
      if (counterSharedColumns.has(key)) {
        rows[0][key]=textWithin(left,right,groupTop,groupBottom);
      } else {
        for (const [rowIndex,row] of rows.entries()) {
          const top=groupTop+rowIndex*rowHeight;
          row[key]=textWithin(left,right,top,top+rowHeight);
        }
      }
    }
    for (const row of rows.filter(row=>Object.values(row).some(clean))) {
      items.push({...row,receiptGroup:`pdf-${pageIndex}-${groupIndex}`,sourceReceiptNo:details.receiptNo??''});
    }
    groupTop=groupBottom;
  }
  if (finalPage) {
    const [left,,right]=signature;
    const baseline=groupTop+53;
    const value=textWithin(left,right,baseline-5,baseline+5);
    if (value) details.receivedBy=value;
  }
  return {details,type:'counter',items,notes:[]};
}

const legacyLayouts = {
  delivery: {
    horizontal:[38,248,330,403,485,557.28], rowHeight:34, signature:724,
    fields:{receiptNo:[463.28,62,557.28],to:[103.19,122,387.28],from:[78.48,158,387.28],date:[449.84,122,557.28]},
    headers:['Description','C#','DR#','Quantity','Sack #']
  },
  counter: {
    horizontal:[38,185,249,315,385,449,557.28], rowHeight:32, signature:782,
    fields:{receiptNo:[463.28,62,557.28],from:[78.48,122,387.28],to:[64.6,158,387.28],date:[449.84,122,557.28]},
    headers:['Description','C#','DR#','Quantity','Price','Amount']
  }
};
function legacyPage(lines,type) {
  const layout=legacyLayouts[type];
  const titleLine=lines.find(line=>line.top<85 && keyName(joinText(line.cells)).includes(keyName(types[type].name)));
  const headings = lines.find(line=>line.top>=205 && line.top<=225 && line.cells.map(c=>findColumn(c.text)).includes('description') && line.cells.map(c=>findColumn(c.text)).includes('dr'));
  if (!titleLine || !headings) return null;
  const items=lines.flatMap(line=>line.cells);
  const details={};
  for (const [key,[x,y,right]] of Object.entries(layout.fields)) {
    details[key]=joinText(items.filter(i=>i.top>y-16 && i.top<=y+1 && i.x>=x-0.75 && i.x<=right));
  }
  details.receivedBy=joinText(items.filter(i=>i.top>layout.signature-17 && i.top<=layout.signature+1 && i.x>=122 && i.x<=503));
  const rows=[];
  for (let index=0;index<13;index++) {
    const from=234+index*layout.rowHeight;
    const rowItems=items.filter(i=>i.top>from && i.top<=from+layout.rowHeight);
    rows.push(layout.horizontal.slice(0,-1).map((left,cell)=>joinText(rowItems.filter(i=>i.x>=left && i.x<layout.horizontal[cell+1]))));
  }
  return {matrix:[layout.headers,...rows],details:Object.fromEntries(Object.entries(details).filter(([,value])=>value)),type};
}
function deliveryTable(items,layout,columns) {
  const headings=items.filter(item=>item.top>layout.rowTop-41 && item.top<layout.rowTop);
  if (headings.some(item=>item.x>=503.28 && keyName(item.text).includes('plastic'))) {
    // The six-column revision placed the retained fields left of Plastic.
    return {columns,horizontal:[38,189.64,243.64,395.28,449.28,503.28]};
  }
  const sacksOnRight=headings.some(item=>item.x>=layout.horizontal.at(-2) && keyName(item.text).includes('sacks'));
  return {columns:sacksOnRight?['stock','size','quantity','unfinished','sack']:columns,horizontal:layout.horizontal};
}
function twoUpPage(lines,type,pageIndex) {
  const items=lines.flatMap(line=>line.cells);
  const layout=layouts[type], spec=types[type];
  const title=keyName(spec.name);
  const hasTitle=offset=>lines.some(line=>Math.abs(line.top-offset-42)<8 &&
    keyName(joinText(line.cells.filter(item=>item.x<220))).includes(title));
  if (!hasTitle(0) || !hasTitle(secondReceiptOffset)) return null;
  const table=type==='delivery'?deliveryTable(items,layout,spec.tableColumns):{
    columns:spec.columns, horizontal:layout.horizontal
  };
  const headers=[...spec.columns.map(key=>labels[key]),'Receipt Group'];
  if (type==='counter') headers.push(labels.receiptNo);
  const slices=[0,secondReceiptOffset].map((offset,slot)=>{
    const details={}, headerItem={};
    for (const [key,[left,line,right]] of Object.entries(layout.fields)) {
      const value=joinText(items.filter(i=>Math.abs(i.top-offset-line+3)<4 && i.x>=left && i.x<right));
      if (value) (key==='cut'||key==='dr'?headerItem:details)[key]=value;
    }
    const [left,signature,right]=layout.signature;
    const receivedBy=joinText(items.filter(i=>Math.abs(i.top-offset-signature+3)<4 && i.x>=left && i.x<right));
    if (receivedBy) details.receivedBy=receivedBy;
    const rows=[];
    let stock='';
    for (let index=0;index<layout.rowCount;index++) {
      const top=offset+layout.rowTop+index*layout.rowHeight;
      const rowItems=items.filter(i=>i.top>top+.25 && i.top<top+layout.rowHeight-.25);
      const row={};
      for (const [i,key] of table.columns.entries()) {
        row[key]=joinText(rowItems.filter(item=>item.x>=table.horizontal[i] && item.x<table.horizontal[i+1]));
      }
      if (Object.values(row).some(clean) || (index===0 && Object.values(headerItem).some(clean))) {
        if (type==='delivery') {
          stock=row.stock||stock;
          row.stock=stock;
        }
        const values=[...spec.columns.map(key=>row[key]??headerItem[key]??''),`pdf-${pageIndex}-${slot}`];
        if (type==='counter') values.push(details.receiptNo??'');
        rows.push(values);
      }
    }
    return {matrix:[headers,...rows],details,type};
  });
  return slices.filter(slice=>slice.matrix.length>1 || Object.keys(slice.details).length);
}
function genericPage(lines) {
  const tableIndex=lines.findIndex(line=>columnHeaders(line.cells.map(cell=>cell.text)));
  if (tableIndex < 0) {
    const raw=lines.map(line=>joinText(line.cells)).join('\n');
    if (raw.length) return parsePlain(lines.map(line=>line.cells.map(cell=>cell.text).join('\t')).join('\n'));
    throw new Error('The PDF has no selectable text. Add the values manually or import a digital CSV, Excel or Word file.');
  }
  const titleLines=lines.slice(0,tableIndex).map(line=>line.cells.map(cell=>cell.text).join('\t'));
  const {details,type}=readDetails(titleLines);
  const header=lines[tableIndex].cells.filter(cell=>findColumn(cell.text));
  const boundaries=header.slice(1).map((cell,index)=>(header[index].x+header[index].width+cell.x)/2);
  const rows=[header.map(cell=>cell.text)];
  for (const line of lines.slice(tableIndex+1)) {
    const cells=Array(header.length).fill('');
    for (const cell of line.cells) {
      const index=boundaries.findIndex(right=>cell.x<right);
      const slot=index===-1?header.length-1:index;
      cells[slot]+=(cells[slot]?' ':'')+cell.text;
    }
    if (/^(total|received by)$/i.test(clean(cells.find(clean)))) continue;
    rows.push(cells);
  }
  return mappedRows(rows,{details,type});
}
async function readPDF(data) {
  const pdf=await openPDF(data);
  const results=[];
  try {
    if (pdf.numPages>60) throw new Error('Import a PDF with 60 pages or fewer.');
    const counterGroups=await counterPageGroups(pdf);
    for (let index=1;index<=pdf.numPages;index++) {
      const page=await pdf.getPage(index);
      const view=page.getViewport({scale:1});
      const content=await page.getTextContent();
      const items=content.items.filter(item=>item.str?.trim()).map(item=>({
        text:item.str.trim(),x:item.transform[4],top:view.height-item.transform[5],width:item.width,font:item.fontName
      }));
      const lines=textLines(items);
      const type=Object.keys(types).find(key=>lines.slice(0,5).some(line=>keyName(joinText(line.cells)).includes(keyName(types[key].name))));
      const a4=Math.abs(view.width-595.276)<.2 && Math.abs(view.height-841.89)<.2;
      if (counterGroups) {
        if (!a4 || type!=='counter') throw new Error('The Counter PDF does not match its product row information.');
        results.push(adaptiveCounterPage(lines,counterGroups[index-1],index,index===pdf.numPages));
        continue;
      }
      const twoUp=type && a4 && twoUpPage(lines,type,index);
      if (twoUp) {
        results.push(...twoUp.map(receipt=>mappedRows(receipt.matrix,receipt)));
        continue;
      }
      const legacy=type && a4 && legacyPage(lines,type);
      if (legacy) {
        if (!Object.keys(legacy.details).length && !legacy.matrix.slice(1).some(row=>row.some(clean))) continue;
        results.push(mappedRows(legacy.matrix,legacy));
      } else results.push(genericPage(lines));
    }
  } finally { await pdf.destroy(); }
  if (!results.length) throw new Error('This PDF is a blank receipt template.');
  const typesSeen=new Set(results.map(item=>item.type).filter(Boolean));
  if (typesSeen.size>1) throw new Error('This PDF contains both receipt types. Import one type at a time.');
  const details=Object.assign({},...results.map(item=>item.details).reverse());
  const notes=new Set(results.flatMap(item=>item.notes));
  if (results.some(item=>['to','receivedBy'].some(key=>item.details[key] && item.details[key]!==details[key]))) {
    notes.add('The PDF has different recipients or received-by names. Check the shared receipt details.');
  }
  return {details,type:[...typesSeen][0]??null,items:results.flatMap(item=>item.items),notes:[...notes]};
}
async function readLegacyWord(data) {
  const header = new TextDecoder().decode(data.slice(0,64));
  if (/^\s*(?:<!doctype html|<html|<table)/i.test(header)) {
    const template=document.createElement('template');
    template.innerHTML=new TextDecoder().decode(data);
    const doc=template.content;
    const rows=[...doc.querySelectorAll('tr')].map(row=>[...row.cells].map(cell=>cell.textContent.trim()));
    if (rows.length) return mappedRows(rows,readDetails([...doc.querySelectorAll('p,h1,h2')].map(p=>p.textContent)));
    return parsePlain(doc.textContent);
  }
  const {wordBody}=await import(/* @vite-ignore */ new URL(wordModule, location.origin).href);
  return parsePlain(await wordBody(data));
}

export async function importReceipt(file) {
  if (file.size>20*1024*1024) throw new Error('Choose a file smaller than 20 MB.');
  const extension=file.name.split('.').at(-1).toLowerCase();
  if (['csv','tsv','txt'].includes(extension)) {
    const text=await file.text();
    return extension==='txt' ? parsePlain(text) : mappedRows(parseDelimited(text,extension==='tsv'?'\t':undefined));
  }
  const bytes=await file.arrayBuffer();
  if (extension==='xlsx') return readXlsx(bytes);
  if (extension==='docx') return readDocx(bytes);
  if (extension==='doc') return readLegacyWord(bytes);
  if (extension==='pdf') return readPDF(bytes);
  throw new Error('Choose a CSV, TSV, TXT, XLSX, PDF, DOC or DOCX file.');
}
