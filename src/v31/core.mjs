import { counterAmounts, formatMoney, maxCounterExtraSizes } from '../receipts.ts';

export const receiptsPerSheet = 2;
export const deliverySizeLimit = 7;
export const deliveryHeaderFields = ['stock','cut','dr'];
export const deliverySizeFields = ['size','quantity','sack','unfinished'];
export const counterSizeLimit = maxCounterExtraSizes + 1;
export const counterSizeFields = ['size','quantity','price','amount'];
const counterHeaderFields = ['description','cut','dr'];
const deliveryTableColumns = ['stock',...deliverySizeFields];
export const types = {
  delivery: {
    name: 'Delivery Receipt', to: 'Deliver To', titleKey: 'stock',
    tableColumns: deliveryTableColumns,
    columns: [...deliveryTableColumns,'cut','dr']
  },
  counter: {
    name: 'Counter Receipt', to: 'To', titleKey: 'description',
    columns: ['description','size','cut','dr','quantity','price','amount']
  }
};
export const labels = {
  stock: 'Stock#', description: 'Description', size: 'Size', cut: 'C#', dr: 'DR#',
  quantity: 'Quantity', sack: 'No. of Sacks', unfinished: 'No. of Unfinished',
  price: 'Price', amount: 'Amount', receiptNo: 'Receipt No.', date: 'Date',
  from: 'From', to: 'To', receivedBy: 'Received By', type: 'Receipt Type'
};
export const detailKeys = ['receiptNo','date','from','to','receivedBy'];
const itemKeys = [...new Set(Object.values(types).flatMap(type => type.columns))];
export const emptyRow = () => Object.fromEntries(itemKeys.map(key => [key,'']));
const blankFields = fields => Object.fromEntries(fields.map(key=>[key,'']));
export const emptySize = () => blankFields(deliverySizeFields);
export const emptyStock = () => ({...blankFields(deliveryHeaderFields),sizes:[emptySize()]});
export const emptyCounterSize = () => blankFields(counterSizeFields);
export const emptyReceipt = type => ({
  details: blankFields(detailKeys),
  items: [type==='delivery'?emptyStock():emptyRow()]
});
export const clean = value => String(value ?? '').trim();
export const keyName = value => clean(value).toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = {
  stock: ['stock','stockno','stocknumber','stockcode','sku'],
  size: ['size','garmentsize'],
  unfinished: ['unfinished','noofunfinished','numberofunfinished','unfinishedcount'],
  description: ['description','itemdescription','item','garment','product','particulars'],
  cut: ['c','cno','cnumber','cut','cutno','cutnumber','cs','csno'],
  dr: ['dr','drno','drnumber','deliveryreceiptno','deliveryreceiptnumber','r','rno'],
  quantity: ['quantity','qty','pcs','pieces','qnty'],
  sack: ['sack','sacks','sackno','sacknumber','noofsacks','numberofsacks','sackcount','bags'],
  price: ['price','unitprice','rate','priceperpiece','unitcost'],
  amount: ['amount','lineamount','linetotal','extendedprice'],
  receiptGroup: ['receiptgroup'],
  receiptNo: ['receiptno','receiptnumber','receipt','counterno','counternumber','refno','referenceno'],
  date: ['date','receiptdate','issuedate'],
  from: ['from','sender','deliveredby'],
  to: ['to','deliverto','deliveredto','recipient','customer','company'],
  receivedBy: ['receivedby','receiver'],
  type: ['receipttype','type']
};
const fieldKeys = new Map(Object.entries(aliases).flatMap(([field, keys]) => keys.map(key => [key, field])));
export const findColumn = label => fieldKeys.get(keyName(label));
const isItem = key => itemKeys.includes(key);
export const findType = value => {
  const text = keyName(value);
  if (['delivery','deliveryreceipt'].includes(text)) return 'delivery';
  if (['counter','counterreceipt'].includes(text)) return 'counter';
  return null;
};
export const counterSizeHasData = row => counterSizeFields.some(key=>clean(row[key]));
export const counterSizeLines = item => [item,...(item.sizes??[])]
  .filter(counterSizeHasData)
  .map(line=>Object.fromEntries(counterSizeFields.map(key=>[key,line[key]??''])));
export const populated = (type, row) => types[type].columns.some(key => clean(row[key]))
  || (type==='counter' && (row.sizes??[]).some(counterSizeHasData));
export const activeRows = (type, rows) => rows.filter(row => populated(type,row));
export const hasSizeValues = row => deliverySizeFields.some(key=>clean(row[key]));
export const activeReceipts = (type,items) => type==='delivery'
  ? items.filter(item=>deliveryHeaderFields.some(key=>clean(item[key])) || item.sizes.some(hasSizeValues))
  : activeRows(type,items);
export function groupDeliveryRows(rows) {
  const groups = new Map();
  for (const row of rows) {
    const stock = clean(row.stock) || clean(row.description);
    const cut = clean(row.cut);
    const dr = clean(row.dr);
    const groupId = row.receiptGroup || row.sourceReceiptNo || '';
    const key = JSON.stringify([groupId,stock,cut,dr]);
    if (!groups.has(key)) groups.set(key,{stock,cut,dr,sizes:[]});
    const sizes = groups.get(key).sizes;
    if (hasSizeValues(row)) {
      sizes.push(Object.fromEntries(deliverySizeFields.map(field=>[field,row[field]])));
    }
  }
  return [...groups.values()].map(group=>({...group,sizes:group.sizes.length?group.sizes:[emptySize()]}));
}
export function groupCounterRows(rows) {
  const groups = new Map();
  const items = [];
  for (const row of rows) {
    const explicitGroup = clean(row.receiptGroup);
    const sourceNumber = clean(row.sourceReceiptNo);
    const key = explicitGroup ? JSON.stringify(['group',explicitGroup]) : sourceNumber
      ? JSON.stringify(['receipt',sourceNumber,...counterHeaderFields.map(field=>clean(row[field]))])
      : null;
    const lines = counterSizeLines(row);
    const group = groups.get(key);
    if (group) {
      for (const field of [...counterHeaderFields,'sourceReceiptNo']) {
        const value = clean(row[field]);
        const existing = clean(group.item[field]);
        if (existing && value && existing!==value) {
          throw new Error(`Counter receipt group ${explicitGroup} has conflicting ${labels[field==='sourceReceiptNo'?'receiptNo':field]} values.`);
        }
        if (!existing && value) group.item[field]=value;
      }
      group.lines.push(...lines);
    } else {
      const entry = {item:{...row},lines};
      if (key) groups.set(key,entry);
      items.push(entry);
    }
  }
  return items.map(({item,lines})=>{
    if (lines.length>counterSizeLimit) {
      throw new Error(`A Counter receipt has more than ${counterSizeLimit} sizes. Split its sizes into separate receipt groups and try again.`);
    }
    const [primary,...extras] = lines;
    Object.assign(item,primary);
    if (extras.length) item.sizes=extras;
    else delete item.sizes;
    return item;
  });
}
export function quantityTotal(rows) {
  const values = rows.map(row=>clean(row.quantity)).filter(Boolean);
  if (values.length===1) return values[0];
  if (!values.length) return '';
  const quantities = values.map(decimalValue).filter(Boolean);
  if (!quantities.length) return '';
  const scale=quantities.reduce((max,quantity)=>Math.max(max,quantity.places),0);
  const sum=quantities.reduce((total,{units,places})=>total+units*powerOfTen(scale-places),0n);
  return formatDecimal(roundDecimal(sum,scale,12),12).replace(/\.?0+$/,'');
}
function decimalValue(value) {
  const text = clean(value).replace(/^[₱$]\s*/, '');
  const parts = /^(-?)(?:(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d*))?|\.(\d+))$/.exec(text);
  if (!parts) return null;
  const whole = parts[2]?.replaceAll(',', '') ?? '0';
  const fraction = (parts[3] ?? parts[4] ?? '').replace(/0+$/, '');
  return { units: BigInt(parts[1] + whole + fraction), places: fraction.length };
}
const powerOfTen = places => 10n ** BigInt(places);
function roundDecimal(units,places,targetPlaces) {
  if (places<=targetPlaces) return units*powerOfTen(targetPlaces-places);
  const divisor=powerOfTen(places-targetPlaces);
  const absolute=units<0n ? -units : units;
  const rounded=(absolute+divisor/2n)/divisor;
  return units<0n ? -rounded : rounded;
}
function formatDecimal(units,places) {
  const absolute=units<0n ? -units : units;
  if (places===2) return (units<0n ? '-' : '')+formatMoney(absolute);
  const digits=absolute.toString().padStart(places+1,'0');
  return `${units<0n ? '-' : ''}${digits.slice(0,-places)}.${digits.slice(-places)}`;
}
export function amountFor(row) {
  if (clean(row.amount)) return clean(row.amount);
  const {calculated}=counterAmounts({quantity:clean(row.quantity),price:clean(row.price),amount:''});
  if (calculated!==undefined) return formatMoney(calculated);
  const quantity=decimalValue(row.quantity);
  const price=decimalValue(row.price);
  if (!quantity || !price) return '';
  return formatDecimal(roundDecimal(quantity.units*price.units,quantity.places+price.places,2),2);
}
export function totalFor(rows) {
  const cents=rows.flatMap(counterSizeLines).reduce((total,row)=>{
    const amount=decimalValue(amountFor(row));
    return amount ? total+roundDecimal(amount.units,amount.places,2) : total;
  },0n);
  return formatDecimal(cents,2);
}
const groupedWhole = new Intl.NumberFormat('en-PH');
export function money(value) {
  const amount = decimalValue(value);
  if (!amount) return '';
  const cents = roundDecimal(amount.units, amount.places, 2);
  const absolute = cents < 0n ? -cents : cents;
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  return `${cents < 0n ? '-' : ''}${groupedWhole.format(absolute / 100n)}.${fraction}`;
}
export function parseDelimited(text, separator) {
  text = text.replace(/^\uFEFF/, '');
  if (!separator) {
    const line = text.trimStart().split(/\r?\n/,1)[0];
    const counts = ['\t',',',';'].map(char => [char, line.split(char).length-1]);
    separator = counts.sort((a,b) => b[1]-a[1])[0][0];
  }
  const rows = [];
  let row = [], cell = '', inside = false;
  for (let i=0;i<text.length;i++) {
    const ch = text[i];
    if (inside && ch === '"') {
      if (text[i+1] === '"') {cell += '"';i++;}
      else inside = false;
    } else if (inside) cell += ch;
    else if (ch === '"' && !cell) inside = true;
    else if (ch === separator) {row.push(cell);cell='';}
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i+1] === '\n') i++;
      row.push(cell);rows.push(row);row=[];cell='';
    } else cell+=ch;
  }
  if (inside) throw new Error('A quoted cell is unfinished. Check the file and try again.');
  if (row.length || cell) rows.push([...row,cell]);
  return rows;
}
export function readDetails(lines) {
  const details = {};
  let type = null;
  for (const line of lines) {
    type ||= findType(line);
    const fields = [...line.matchAll(/(?:^|\s{2,}|\t)((?:receipt|counter)\s*(?:no\.?|number|#)|receipt type|deliver(?:ed)? to|received by|company|date|from|to)(?:\s*:[ \t]*|\s{2,}|\t+)(.*?)(?=(?:\s{2,}|\t)(?:(?:receipt|counter)\s*(?:no\.?|number|#)|receipt type|deliver(?:ed)? to|received by|company|date|from|to)\b|$)/gi)];
    for (const [, name, value] of fields) {
      const key = findColumn(name);
      if (key === 'type') type ||= findType(value);
      else if (key && clean(value)) details[key] ||= clean(value);
    }
  }
  return {details,type};
}
export function columnHeaders(row) {
  const keys = row.map(findColumn);
  const count = new Set(keys.filter(isItem)).size;
  return count >= 2 && keys.some(key=>key==='description'||key==='stock') ? keys : null;
}
export function mappedRows(matrix, { details = {}, type = null } = {}) {
  const headerIndex = matrix.findIndex(row => columnHeaders(row));
  if (headerIndex < 0) throw new Error('Could not find the item headers. Include Stock# or Description and at least one other receipt column, such as C#, DR# or Quantity.');
  const beforeTable = readDetails(matrix.slice(0,headerIndex).map(row=>row.map(clean).join('\t')));
  details = {...beforeTable.details,...details};
  type ||= beforeTable.type;
  const items = [];
  const notes = new Set();
  const headers = columnHeaders(matrix[headerIndex]);
  for (const row of matrix.slice(headerIndex+1)) {
    if (columnHeaders(row)) continue;
    const first = clean(row.find(value => clean(value)));
    if (!first || /^(total|received by)$/i.test(first)) continue;
    const item = {};
    for (const [i,key] of headers.entries()) {
      const value = clean(row[i]);
      if (!value) continue;
      if (key === 'type') {
        const rowType = findType(value);
        if (rowType && type && rowType !== type) throw new Error('The file contains multiple receipt types. Import one receipt at a time.');
        type ||= rowType;
      } else if (detailKeys.includes(key)) {
        if (key==='receiptNo') item.sourceReceiptNo=value;
        if (key !== 'receiptNo' && details[key] && details[key] !== value) notes.add(`Conflicting ${labels[key]} values. Kept the first value.`);
        details[key] ||= value;
      } else if (isItem(key) || key==='receiptGroup') item[key] = value;
    }
    if (Object.keys(item).some(isItem)) items.push({...emptyRow(),...item});
  }
  if (!items.length && !Object.keys(details).length) throw new Error('The matching receipt fields are empty.');
  if (!type && headers.some(key=>key==='price'||key==='amount')) type = 'counter';
  if (!type && headers.some(key=>['stock','sack','unfinished'].includes(key))) type = 'delivery';
  return {details,items,type,notes:[...notes]};
}
export function makeCSV(type, details, rows) {
  const delivery = type==='delivery';
  const keys = ['type',...detailKeys,...types[type].columns,'receiptGroup'];
  const headings = keys.map(key=>key==='to'?types[type].to:key==='receiptGroup'?'Receipt Group':labels[key]);
  rows = rows.flatMap((receipt,index)=>{
    const sizes = delivery ? receipt.sizes.filter(hasSizeValues) : counterSizeLines(receipt);
    const blank = delivery ? emptySize : emptyCounterSize;
    return (sizes.length?sizes:[blank()]).map(size=>({...receipt,...size,receiptGroup:index+1}));
  });
  const esc = value => {
    const text=String(value??'');
    const safe=/^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(text) ? "'"+text : text;
    return '"'+safe.replaceAll('"','""')+'"';
  };
  const data = (rows.length ? rows : [emptyRow()]).map(row => keys.map(key => {
    if (key==='type') return types[type].name;
    if (key==='receiptNo') return row.receiptNo;
    if (key==='amount') return amountFor(row);
    return details[key] ?? row[key];
  }));
  return '\uFEFF' + [headings,...data].map(row => row.map(esc).join(',')).join('\r\n');
}
