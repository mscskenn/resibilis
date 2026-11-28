import { counterReceiptPages, maxCounterProducts } from '../receipts.ts';
import { buildSiloedMetadata, draftSiloedMetadata } from '../siloed.ts';
import { bindSiloedShareButton, canSharePdfFiles, ensurePdfFileName, sharePdfToSiloed } from '../siloed-share.ts';
import { catalogProduct, catalogSize, catalogSizes, closeProductMenu, destroyProductMenu, fungCompany, productControl } from './catalog.mjs';
import {
  activeReceipts, amountFor, clean, counterSizeFields, counterSizeHasData, counterSizeLimit, counterSizeLines,
  deliveryHeaderFields, deliverySizeFields, deliverySizeLimit, emptyCounterSize, emptyReceipt, emptyRow, emptySize,
  emptyStock, groupCounterRows, groupDeliveryRows, hasSizeValues, labels, makeCSV, money, parseDelimited,
  quantityTotal, receiptsPerSheet, totalFor, types,
} from './core.mjs';
import { renderPdfPreview } from './pdf-preview.mjs';

// v31 workspace markup and event handling, adapted to the authenticated receipt API.
export function mountWorkspace(root, services) {
  const lifetime = new AbortController();
  const q = id => root.querySelector('#' + id);
  const editor = q('receipt-workspace');
  const confirmation = q('receipt-confirmation');
  const icons={
    sheet:'<path d="M6 3h9l3 3v15H6z"/><path d="M14 3v4h4M9 11h6m-6 4h6m-6 3h4"/>',
    shield:'<path d="M12 22s7-3 7-10V6l-7-3-7 3v6c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>',
    upload:'<path d="M12 16V3m-4 4 4-4 4 4M4 15v5h16v-5"/>',
    truck:'<path d="M3 6h12v11H3zM15 10h4l2 3v4h-6"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    receipt:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6m-6 4h6m-6 4h4"/>',
    grid:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18m-18 5h18m-12-5v10m6-10v10"/>',
    list:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h10"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    history:'<path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V6m0 6h6m3-5v5l3 2"/>',
    filter:'<path d="M4 7h16M7 12h10m-7 5h4"/>',
    external:'<path d="M14 4h6v6m0-6-9 9m7 0v7H4V6h7"/>',
    share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4m0-11-6.8 4"/>',
    download:'<path d="M12 3v13m-4-4 4 4 4-4M4 17v4h16v-4"/>',
    preview:'<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    alert:'<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5M12 16h.01"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>'
  };
  function addIcon(node,name) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('class','icon');
    svg.innerHTML=icons[name];
    node.append(svg);
  }
  for (const node of root.querySelectorAll('[data-icon]')) addIcon(node,node.dataset.icon);
  function element(tag,text,className) {
    const node=document.createElement(tag);
    if (text!==undefined) node.textContent=text;
    if (className) node.className=className;
    return node;
  }
  const recipients=[fungCompany,'CTG Garments'];
  const importableDetails=['to','receivedBy'];
  const numberMessage='Assigned when you generate the PDF.';
  const counterProductHelp=`Up to ${maxCounterProducts} products on one receipt.`;
  const counterProductLimit=`A Counter receipt can hold up to ${maxCounterProducts} products.`;
  const dateFormatter=new Intl.DateTimeFormat('en-PH',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  function newDraft(kind) {
    const draft=emptyReceipt(kind);
    const now=new Date();
    const month=String(now.getMonth()+1).padStart(2,'0');
    const day=String(now.getDate()).padStart(2,'0');
    draft.details.from=services.senderName()??'';
    draft.details.date=`${now.getFullYear()}-${month}-${day}`;
    return draft;
  }
  const drafts={};
  const mobile = matchMedia('(max-width: 599px)');
  const workflow = [
    {id:'details', heading:'details-heading', action:'Continue to items'},
    {id:'items', heading:'items-heading', action:'Review receipt'},
    {id:'review', heading:'review-heading', action:'View PDF'}
  ];
  let type='delivery';
  let mode='cards';
  const openSizes=new WeakMap();
  let step=0;
  let openItem=0;
  let imported, generation=0;
  const draftFor=kind=>drafts[kind] ||= newDraft(kind);
  const current=()=>draftFor(type);
  const usesProductCatalog=()=>current().details.to===fungCompany;
  const defaultMode=()=>type==='delivery'||mobile.matches?'cards':'grid';
  const fieldLabel=key=>key==='to'&&type==='delivery'?'Deliver to':labels[key];
  function receiptNumbers(draft) {
    const rows=activeReceipts(type,draft.items);
    const assigned=assignedNumbers(draft,type);
    if (!assigned?.length) return '';
    return type==='counter'||rows.length===1?assigned[0]:`${assigned.length} of ${rows.length} assigned`;
  }
  const displayDate=value=>value?dateFormatter.format(new Date(`${value}T00:00:00Z`)):'';
  function supportedRecipient(value) {
    const company=clean(value).toLowerCase();
    return recipients.find(option=>option.toLowerCase()===company) ||
      (["fung's garment","fung’s garment","fung’s garments"].includes(company)?recipients[0]:'');
  }
  const visibleFields=['to','from','date','receiptNo','receivedBy'];
  function status(text='',kind='') {
    const notice=q('status');
    notice.hidden=!text;
    notice.dataset.kind=kind;
    notice.textContent=text;
  }
  function createField(key, value, placeholder='') {
    const input=element('input');
    input.type='text';
    input.value=value??'';
    input.placeholder=placeholder;
    input.autocomplete='off';
    if (['quantity','price','amount'].includes(key)) input.inputMode='decimal';
    if (['sack','unfinished'].includes(key)) input.inputMode='numeric';
    if (['cut','dr','receiptNo','stock'].includes(key)) input.spellcheck=false;
    return input;
  }
  function renderDetails() {
    const body=q('details-fields');
    body.replaceChildren();
    for (const key of visibleFields) {
      const label=element('label');
      label.dataset.field=key;
      const caption=element('span',fieldLabel(key)+':','field-caption');
      if (key==='receivedBy') caption.append(element('small','Optional'));
      label.append(caption);
      const value=key==='receiptNo'?receiptNumbers(current()):current().details[key];
      const input=key==='to'?element('select'):createField(key,value);
      if (key==='to') {
        const prompt=element('option','Select a company');
        prompt.value='';
        prompt.disabled=true;
        input.append(prompt);
        for (const company of recipients) {
          const option=element('option',company);
          option.value=company;
          input.append(option);
        }
        input.value=value;
        input.required=true;
      }
      if (key==='date') {
        input.type='date';
        input.value=value;
        input.required=true;
      }
      if (key==='from') {
        input.required=true;
        input.maxLength=2048;
      }
      if (key==='receiptNo') {
        input.readOnly=true;
        input.placeholder='Automatic';
        caption.id='receipt-number-label';
        input.setAttribute('aria-labelledby',caption.id);
        if (!value) input.setAttribute('aria-describedby','receipt-number-note');
      }
      input.dataset.header=key;
      if (key==='receivedBy') input.enterKeyHint='done';
      label.append(input);
      if (key==='receiptNo') {
        const note=element('small',numberMessage,'receipt-number-note');
        note.id='receipt-number-note';
        note.hidden=Boolean(value);
        label.append(note);
      }
      body.append(label);
    }
  }
  function updateAssignedField() {
    const field = q('details-fields').querySelector('[data-header=receiptNo]');
    if (!field) return;
    const value = receiptNumbers(current());
    field.value = value;
    q('receipt-number-note').hidden = Boolean(value);
    if (value) field.removeAttribute('aria-describedby');
    else field.setAttribute('aria-describedby','receipt-number-note');
  }
  function updateSummary() {
    const draft=current();
    const rows=activeReceipts(type,draft.items);
    const delivery=type==='delivery';
    q('item-count').textContent=rows.length;
    updateAssignedField();
    const receipts=delivery?rows.length:Number(rows.length>0);
    const pages=delivery?Math.ceil(receipts/receiptsPerSheet):counterReceiptPages(rows.map(row=>Math.max(1,counterSizeLines(row).length))).length;
    const summary=`${receipts} ${receipts===1?'receipt':'receipts'} · ${pages} ${pages===1?'sheet':'sheets'}`;
    q('draft-info').textContent=summary;
    q('items-heading-label').textContent=delivery?'Stocks and sizes':'Line items';
    q('items-help').textContent=delivery?'One stock per receipt. Add its sizes below.':counterProductHelp;
    q('items-receipt-type').textContent=delivery?'One stock per receipt':counterProductHelp;
    q('add-row-label').textContent=delivery?'Add stock':'Add item';
    q('add-row').classList.toggle('add-stock',delivery);
    q('add-row').disabled=!delivery && draft.items.length>=maxCounterProducts;
    q('counter-total').hidden=type!=='counter';
    q('counter-total').textContent=`Receipt total  ${money(totalFor(rows))}`;
  }
  function setSizeOptions(select,sizes,value) {
    const selected=catalogSize(sizes,value);
    const placeholder=sizes.length
      ? clean(value) && !selected ? `Select a size (was ${clean(value)})` : 'Select a size'
      : 'Choose a product first';
    select.replaceChildren(new Option(placeholder,''),...sizes.map(size=>new Option(size,size)));
    select.value=selected;
    select.disabled=!sizes.length;
  }
  function itemSize(value,product) {
    if (!usesProductCatalog()) return createField('size',value);
    const select=element('select',undefined,'item-size-select');
    setSizeOptions(select,catalogSizes(product),value);
    return select;
  }
  function updateProductSize(select,sizes,row) {
    if (sizes.length) row.size=catalogSize(sizes,row.size);
    clearFieldError(select);
    setSizeOptions(select,sizes,row.size);
  }
  function counterLine(item, sizeIndex) {
    return sizeIndex ? item.sizes[sizeIndex - 1] : item;
  }
  const requiredDeliveryFields = new Set(['stock', 'cut', 'dr', 'size', 'quantity', 'sack']);
  const requiredCounterFields = new Set(['description', 'size', 'cut', 'dr', 'quantity', 'price']);
  function cellInput(key,index,sizeIndex=0) {
    const item=current().items[index];
    const row=counterLine(item,sizeIndex);
    const input=key==='size'?itemSize(row.size,item.description):createField(key,row[key],key==='description'?'Item description':'');
    input.dataset.cell=key;
    input.dataset.row=index;
    if (sizeIndex) input.dataset.counterSize=sizeIndex;
    if (requiredCounterFields.has(key)) input.required=true;
    input.enterKeyHint=mobile.matches && mode==='cards' && key===types[type].columns.at(-1)?'done':'next';
    input.setAttribute('aria-label',`${labels[key]}, row ${index+1}${sizeIndex ? `, size ${sizeIndex+1}` : ''}`);
    if (key==='amount' && !clean(row.amount) && amountFor(row)) input.placeholder=amountFor(row);
    return input;
  }
  function itemControl(key,index,sizeIndex=0) {
    const input=cellInput(key,index,sizeIndex);
    return key==='description' && usesProductCatalog()?productControl(input,labels[key]):input;
  }
  function itemField(labelText,control,id,wide=false,optional=false) {
    const label=element('label',undefined,wide?'wide':'');
    const caption=element('span',labelText,'field-caption');
    if (optional) caption.append(element('small','Optional'));
    label.append(caption);
    if (control.matches('input,select')) {
      label.append(control);
      return label;
    }
    const input=control.querySelector('input');
    input.id=id;
    label.htmlFor=id;
    const field=element('div',undefined,wide?'catalog-field wide':'catalog-field');
    field.append(label,control);
    return field;
  }
  function removeButton(label,index) {
    const button=element('button',undefined,'button remove-record');
    button.type='button';
    button.setAttribute('aria-label',`${label} ${index+1}`);
    addIcon(button,'trash');
    button.append(label);
    return button;
  }
  function deleteButton(index) {
    const button=removeButton('Remove item',index);
    button.dataset.remove=index;
    return button;
  }
  function counterSizeButton(row,index,action,sizeIndex=0) {
    const button=action==='remove'?removeButton('Remove size',sizeIndex):element('button',undefined,'button add-size');
    button.type='button';
    button.dataset.counterSizeAction=action;
    button.dataset.counterItem=index;
    button.dataset.counterSizeIndex=sizeIndex;
    if (action==='add') {
      addIcon(button,'plus');
      button.append('Add size');
      button.setAttribute('aria-label',`Add size to item ${index+1}`);
      button.disabled=(row.sizes?.length ?? 0) + 1 >= counterSizeLimit;
      if (button.disabled) button.title=`Maximum ${counterSizeLimit} sizes per product.`;
    } else button.setAttribute('aria-label',`Remove size ${sizeIndex+1} from item ${index+1}`);
    return button;
  }
  function counterActions(row,index,{removeItem=false,removeFirstSize=false}={}) {
    const actions=element('div',undefined,'counter-size-actions');
    actions.append(counterSizeButton(row,index,'add'));
    if (removeFirstSize) actions.append(counterSizeButton(row,index,'remove'));
    if (removeItem) actions.append(deleteButton(index));
    if ((row.sizes?.length ?? 0) + 1 >= counterSizeLimit) {
      actions.append(element('small',`Maximum ${counterSizeLimit} sizes per product.`,'size-limit'));
    }
    return actions;
  }
  const itemTitle=(row,index,kind=type)=>clean(row[types[kind].titleKey]) || `Item ${index+1}`;
  function renderCard(row,index,columns) {
    const phone=mobile.matches;
    const card=element(phone?'details':'div',undefined,'row-card');
    if (phone) {
      card.name='receipt-items';
      card.open=index===openItem;
      card.dataset.item=index;
      const summary=element('summary');
      summary.append(element('span',itemTitle(row,index),'row-card-summary'));
      card.append(summary);
    } else {
      const head=element('div',undefined,'row-card-head');
      head.append(element('span',`Row ${index+1}`),deleteButton(index));
      card.append(head);
    }
    const cells=element('div',undefined,'row-card-inputs');
    const grouped=Boolean(row.sizes?.length);
    for (const key of columns) {
      if (grouped && counterSizeFields.includes(key)) continue;
      cells.append(itemField(labels[key],itemControl(key,index),`item-${key}-${index}`,key===types[type].titleKey,key==='amount'));
    }
    card.append(cells);
    for (let sizeIndex=0; grouped && sizeIndex<=row.sizes.length; sizeIndex++) {
      const sizeCard=element('details',undefined,'delivery-size counter-size-card');
      sizeCard.name=`counter-sizes-${index}`;
      sizeCard.dataset.counterItem=index;
      sizeCard.dataset.counterSizeSection=sizeIndex;
      sizeCard.open=(openSizes.get(row)??0)===sizeIndex;
      const summary=element('summary');
      const heading=element('strong',sizeTitle(counterLine(row,sizeIndex),sizeIndex),'size-title');
      heading.dataset.counterSizeTitle=`${index}:${sizeIndex}`;
      summary.append(heading);
      const fields=element('div',undefined,'row-card-inputs');
      for (const key of counterSizeFields) {
        fields.append(itemField(labels[key],itemControl(key,index,sizeIndex),`item-${index}-size-${sizeIndex}-${key}`,false,key==='amount'));
      }
      const body=element('div',undefined,'counter-size-body');
      body.append(fields,counterSizeButton(row,index,'remove',sizeIndex));
      sizeCard.append(summary,body);
      card.append(sizeCard);
    }
    card.append(counterActions(row,index,{removeItem:phone}));
    return card;
  }
  function counterGridToggle(row,index,sizeIndex,open) {
    const button=element('button',sizeTitle(counterLine(row,sizeIndex),sizeIndex),'button text-button counter-size-toggle');
    button.type='button';
    button.dataset.counterGridToggle=sizeIndex;
    button.dataset.counterItem=index;
    button.dataset.counterSizeTitle=`${index}:${sizeIndex}`;
    button.setAttribute('aria-expanded',String(open));
    return button;
  }
  function deliveryField(key,value,group,sizeIndex) {
    const input=key==='size'?itemSize(value,current().items[group].stock):createField(key,value);
    input.dataset.stockGroup=group;
    input.dataset.stockField=key;
    if (sizeIndex!==undefined) input.dataset.sizeIndex=sizeIndex;
    if (requiredDeliveryFields.has(key)) input.required=true;
    const control=key==='stock' && usesProductCatalog()?productControl(input,labels[key]):input;
    return itemField(labels[key]+':',control,`stock-${group}`,key==='stock',key==='unfinished');
  }
  const sizeTitle=(row,index)=>clean(row.size)?`Size ${row.size}`:`Size ${index+1}`;
  const stockTitle=(receipt,index)=>`Stock ${index+1}`+(clean(receipt.stock)?` · ${clean(receipt.stock)}`:'');
  function sizeSummary(size) {
    return [['Qty',size.quantity],['Sacks',size.sack],['Unfinished',size.unfinished]]
      .filter(([,value])=>clean(value)).map(([label,value])=>`${label} ${clean(value)}`).join(' · ');
  }
  function deliveryAction(button,action,group,sizeIndex) {
    button.dataset.stockAction=action;
    button.dataset.stockGroup=group;
    if (sizeIndex!==undefined) button.dataset.sizeIndex=sizeIndex;
    return button;
  }
  function renderDeliveryStock(receipt,group) {
    const card=element('details',undefined,'delivery-stock');
    card.dataset.stock=group;
    card.name='delivery-stocks';
    card.open=group===openItem;
    const summary=element('summary');
    summary.append(element('strong',stockTitle(receipt,group),'stock-title'));
    const body=element('div',undefined,'delivery-stock-body');
    const details=element('div',undefined,'delivery-fields');
    for (const key of deliveryHeaderFields) details.append(deliveryField(key,receipt[key],group));
    body.append(details);
    const sizes=element('div',undefined,'delivery-sizes');
    if (mode==='grid') {
      const frame=element('div',undefined,'grid-frame delivery-grid');
      const table=element('table',undefined,'data-grid');
      table.setAttribute('aria-label',`Sizes for stock ${group+1}`);
      const headerRow=table.createTHead().insertRow();
      for (const key of deliverySizeFields) headerRow.append(element('th',labels[key]+':'));
      const actions=element('th');
      actions.setAttribute('aria-label','Actions');
      headerRow.append(actions);
      const body=table.createTBody();
      for (const [index,size] of receipt.sizes.entries()) {
        const line=body.insertRow();
        for (const key of deliverySizeFields) {
          const input=deliveryField(key,size[key],group,index).querySelector('[data-stock-field]');
          input.setAttribute('aria-label',`${labels[key]}, size row ${index+1}`);
          line.insertCell().append(input);
        }
        line.insertCell().append(deliveryAction(removeButton('Remove size',index),'remove-size',group,index));
      }
      frame.append(table);
      sizes.append(frame);
    } else {
      for (const [index,size] of receipt.sizes.entries()) {
        const line=element('details',undefined,'delivery-size');
        line.dataset.sizeLine=index;
        line.name=`sizes-for-stock-${group}`;
        line.open=(openSizes.get(receipt)??0)===index;
        const summary=element('summary');
        summary.append(element('strong',sizeTitle(size,index),'size-title'),element('small',sizeSummary(size),'size-summary'));
        const fields=element('div',undefined,'delivery-fields');
        for (const key of deliverySizeFields) fields.append(deliveryField(key,size[key],group,index));
        line.append(summary,fields);
        if (receipt.sizes.length>1) {
          const actions=element('div',undefined,'remove-action');
          actions.append(deliveryAction(removeButton('Remove size',index),'remove-size',group,index));
          line.append(actions);
        }
        sizes.append(line);
      }
    }
    body.append(sizes);
    const footer=element('div',undefined,'delivery-stock-foot');
    const add=deliveryAction(element('button',undefined,'button add-size'),'add-size',group);
    add.type='button';
    addIcon(add,'plus');
    add.append('Add size');
    add.disabled=receipt.sizes.length>=deliverySizeLimit;
    const total=element('strong',undefined,'stock-quantity');
    updateStockTotal(total,receipt);
    const remove=deliveryAction(removeButton('Remove stock',group),'remove-stock',group);
    footer.append(total,add,remove);
    if (add.disabled) footer.append(element('small',`Maximum ${deliverySizeLimit} sizes per receipt.`,'size-limit'));
    body.append(footer);
    card.append(summary,body);
    return card;
  }
  function updateStockTotal(node,receipt) {
    const total=quantityTotal(receipt.sizes);
    node.hidden=!total;
    node.textContent=`Total quantity ${total}`;
  }
  function focusDeliveryField(group,key='stock',index) {
    const row=index===undefined?'':`[data-size-index="${index}"]`;
    const input=q('item-editor').querySelector(`[data-stock-group="${group}"][data-stock-field="${key}"]${row}`);
    if (!input) return;
    openItem=group;
    input.closest('details[data-stock]').open=true;
    const size=input.closest('details[data-size-line]');
    if (size) size.open=true;
    input.focus();
    return input;
  }
  function renderItems() {
    closeProductMenu();
    const root=q('item-editor');
    root.replaceChildren();
    const columns=types[type].columns;
    const rows=current().items;
    for (const [id,value] of [['grid-mode','grid'],['card-mode','cards']]) q(id).setAttribute('aria-pressed',String(mode===value));
    if (type==='delivery') {
      root.append(...rows.map(renderDeliveryStock));
    } else if (mode==='grid') {
      const frame=element('div',undefined,'grid-frame');
      const table=element('table',undefined,'data-grid');
      table.setAttribute('aria-label','Receipt items');
      const headings=table.createTHead().insertRow();
      headings.append(element('th','#','row-number'));
      for (const key of columns) headings.append(element('th',labels[key],key));
      const actions=element('th','', 'actions');
      actions.setAttribute('aria-label','Actions');
      headings.append(actions);
      const body=table.createTBody();
      rows.forEach((row,index)=>{
        const grouped=Boolean(row.sizes?.length);
        const activeSize=openSizes.get(row)??0;
        const line=body.insertRow();
        const num=element('th',index+1,'row-number');
        num.scope='row';
        line.append(num);
        for (const key of columns) {
          const cell=line.insertCell();
          const control=itemControl(key,index);
          if (grouped && counterSizeFields.includes(key)) control.hidden=activeSize!==0;
          if (grouped && key==='size') cell.append(counterGridToggle(row,index,0,activeSize===0));
          cell.append(control);
        }
        line.insertCell().append(counterActions(row,index,{removeItem:true,removeFirstSize:grouped}));
        for (const [sizeOffset] of (row.sizes ?? []).entries()) {
          const sizeIndex=sizeOffset+1;
          const extra=body.insertRow();
          extra.className='counter-extra-line';
          extra.insertCell();
          for (const key of columns) {
            const cell=extra.insertCell();
            if (key==='size') cell.append(counterGridToggle(row,index,sizeIndex,activeSize===sizeIndex));
            if (counterSizeFields.includes(key)) {
              const control=itemControl(key,index,sizeIndex);
              control.hidden=activeSize!==sizeIndex;
              cell.append(control);
            }
          }
          extra.insertCell().append(counterSizeButton(row,index,'remove',sizeIndex));
        }
      });
      frame.append(table);root.append(frame);
    } else {
      root.append(...rows.map((row,index)=>renderCard(row,index,columns)));
    }
    updateSummary();
  }
  function render() {
    root.querySelectorAll('[data-type]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.type===type)));
    q('template-name').textContent=types[type].name;
    q('template-paper-label').textContent=type==='delivery'?'2 per A4 sheet':'A4 · fits contents';
    q('template-image').src=`/receipt-design/assets/${type}.png`;
    q('template-image').alt=type==='delivery'?'Blank Delivery Receipt template':'Original Counter Receipt template';
    q('template-link').href=`/receipt-design/assets/${type}.pdf`;
    q('template-link-label').textContent=type==='delivery'?'Open blank template':'Open original template';
    renderDetails();
    renderItems();
    updateStepProgress();
    if (step===2) renderMobileReview();
  }
  function focusCell(index,key=types[type].titleKey,sizeIndex=0) {
    if (type==='delivery') return focusDeliveryField(index,key);
    const item=current().items[index];
    if (mode==='grid' && item?.sizes?.length && counterSizeFields.includes(key) && (openSizes.get(item)??0)!==sizeIndex) {
      openSizes.set(item,sizeIndex);
      renderItems();
    }
    const size=sizeIndex ? `[data-counter-size="${sizeIndex}"]` : ':not([data-counter-size])';
    const input=q('item-editor').querySelector(`[data-row="${index}"][data-cell="${key}"]${size}`);
    const card=input?.closest('details[data-item]');
    if (card) card.open=true;
    const sizeCard=input?.closest('details[data-counter-size-section]');
    if (sizeCard) sizeCard.open=true;
    input?.focus();
    return input;
  }
  function reviewItem(row,index,kind) {
    const item=element('li');
    if (kind==='delivery') {
      const title=clean(row.stock)?`Stock# ${row.stock}`:`Stock ${index+1}`;
      item.append(element('strong',row.receiptNo?`${row.receiptNo} · ${title}`:title));
      const references=[row.cut?`C# ${row.cut}`:'',row.dr?`DR# ${row.dr}`:''].filter(Boolean);
      if (references.length) item.append(element('small',references.join(' · ')));
      for (const [i,size] of row.sizes.filter(hasSizeValues).entries()) {
        item.append(element('small',[sizeTitle(size,i),sizeSummary(size)].filter(Boolean).join(' · '),'delivery-review-size'));
      }
      const total=quantityTotal(row.sizes);
      if (total) item.append(element('small',`Total quantity ${total}`,'delivery-review-total'));
      return item;
    }
    const title=itemTitle(row,index,kind);
    item.append(element('strong',row.receiptNo?`${row.receiptNo} · ${title}`:title));
    if (row.sizes?.some(counterSizeHasData)) {
      const references=[row.cut?`C# ${row.cut}`:'',row.dr?`DR# ${row.dr}`:''].filter(Boolean);
      if (references.length) item.append(element('small',references.join(' · ')));
      for (const [lineIndex,line] of counterSizeLines(row).entries()) {
        const values=[sizeTitle(line,lineIndex),line.quantity && `Qty ${line.quantity}`,line.price && `Price ${line.price}`,amountFor(line) && `Amount ${amountFor(line)}`];
        item.append(element('small',values.filter(Boolean).join(' · '),'delivery-review-size'));
      }
      item.append(element('small',`Product total ${money(totalFor([row]))}`,'delivery-review-total'));
      return item;
    }
    const columns=types[kind].columns.filter(key=>key!==types[kind].titleKey);
    const values=columns.map(key=>[
      key==='quantity'?'Qty':labels[key],clean(key==='amount'?amountFor(row):row[key])
    ]).filter(([,value])=>value);
    if (values.length) {
      const info=element('small');
      info.textContent=values.map(([label,value])=>`${label} ${value}`).join(' · ');
      item.append(info);
    }
    return item;
  }
  function renderMobileReview() {
    const draft=current();
    const rows=activeReceipts(type,draft.items);
    const unit=type==='delivery'?'receipt':'product';
    q('review-receipt-type').textContent=`${types[type].name} · ${rows.length} ${unit}${rows.length===1?'':'s'}`;
    q('review-items-label').textContent=type==='delivery'?'Stocks and sizes':'Items';
    const details=q('mobile-review-details');
    details.replaceChildren();
    for (const key of visibleFields) {
      const value=key==='date'?displayDate(draft.details.date):key==='receiptNo'?receiptNumbers(draft):clean(draft.details[key]);
      if (!value && key!=='receiptNo') continue;
      const pair=element('div');
      pair.append(element('dt',fieldLabel(key)+':'),element('dd',value || numberMessage));
      details.append(pair);
    }
    if (!details.childElementCount) details.append(element('dd','Receipt details are blank.','review-empty'));
    const items=q('mobile-review-items');
    items.replaceChildren();
    const numbers = type==='delivery'?assignedNumbers(draft,type):undefined;
    rows.forEach((row,index)=>items.append(reviewItem({...row,receiptNo:numbers?.[index]},index,type)));
    if (!rows.length) items.append(element('li',type==='delivery'?'Add a stock to make a receipt.':'Add an item to make a receipt.','review-empty'));
    q('mobile-review-total').hidden=type!=='counter'||!rows.length;
    q('mobile-review-total').textContent=`Receipt total  ${money(totalFor(rows))}`;
  }
  const stepButtons=root.querySelectorAll('.mobile-steps button');
  const stepStatus={current:'In progress',completed:'Completed',pending:'Pending'};
  function updateStepProgress() {
    const draft=current();
    const ready=[draft.details.to && draft.details.date,activeReceipts(type,draft.items).length];
    for (const [i,button] of stepButtons.entries()) {
      const progress=i===step?'current':i<step && ready[i]?'completed':'pending';
      button.dataset.stepState=progress;
      button.querySelector('.step-status').textContent=stepStatus[progress];
      if (i===step) button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
    }
  }
  function goToStep(index,{focus=true,keepStatus=false}={}) {
    closeProductMenu();
    step=index;
    const target=workflow[step];
    editor.dataset.mobileStep=target.id;
    updateStepProgress();
    q('mobile-back').hidden=step===0;
    q('mobile-next').textContent=target.action;
    if (step===2) renderMobileReview();
    if (!keepStatus) status();
    if (focus) {
      window.scrollTo(0,0);
      q(target.heading).focus({preventScroll:true});
    }
  }
  function preferredValidationMessage(kind, draft, field, message) {
    const rows = activeReceipts(kind, draft.items);
    return field === 'company' ? 'Select a company for this receipt.' :
      field === 'date' && !draft.details.date ? 'Choose a date for this receipt.' :
      !rows.length && field !== 'date' ? (kind === 'delivery' ? 'Add at least one stock to create a receipt.' : 'Add at least one item to create a receipt.') : message;
  }
  function canAdvanceToStep(targetStep) {
    if (!mobile.matches || targetStep <= step) return true;
    const draft = current();
    const kind = type;
    const prepared = services.prepare(kind, draft, rowId);
    const errors = prepared.errors ?? (prepared.error ? [prepared.error] : []);
    if (!errors.length) return true;
    const detailKeys = new Set(['company', 'from', 'date']);
    const detailErrors = errors
      .filter(({field}) => detailKeys.has(field))
      .map(({field, message}) => ({
        field,
        message: preferredValidationMessage(kind, draft, field, message),
        target: prepared.targets.get(field),
      }));
    if (detailErrors.length) {
      showFieldErrors(detailErrors);
      return false;
    }
    if (targetStep >= 2) {
      const itemErrors = errors
        .filter(({field}) => !detailKeys.has(field))
        .map(({field, message}) => ({
          field,
          message: preferredValidationMessage(kind, draft, field, message),
          target: prepared.targets.get(field),
        }));
      if (itemErrors.length) {
        showFieldErrors(itemErrors);
        return false;
      }
    }
    return true;
  }
  root.querySelectorAll('[data-go-step]').forEach(button=>button.addEventListener('click',()=>{
    const targetStep = Number(button.dataset.goStep);
    if (canAdvanceToStep(targetStep)) goToStep(targetStep);
  }));
  q('mobile-back').addEventListener('click',()=>goToStep(step-1));
  q('mobile-next').addEventListener('click',()=>{
    if (step===2) showPDF();
    else if (canAdvanceToStep(step+1)) goToStep(step+1);
  });
  mobile.addEventListener('change',()=>{
    mode=defaultMode();
    renderItems();
    if (mobile.matches && step===2) renderMobileReview();
  }, {signal:lifetime.signal});
  root.querySelectorAll('[data-type]').forEach(button=>button.addEventListener('click',()=>{
    if (type===button.dataset.type) return;
    type=button.dataset.type;
    mode=defaultMode();
    openItem=0;
    status();
    render();
  }));
  function updateDetail(event) {
    const key=event.target.dataset.header;
    if (!['to','from','date','receivedBy'].includes(key)) return;
    const previous=current().details[key];
    current().details[key]=event.target.value;
    if (previous !== event.target.value) updateAssignedField();
    if (key==='to' && previous!==event.target.value) {
      renderItems();
      if (step===2) renderMobileReview();
      status();
    }
    if (event.target.hasAttribute('aria-invalid') && event.target.value) {
      clearFieldError(event.target);
    }
  }
  q('details-fields').addEventListener('input',updateDetail);
  q('details-fields').addEventListener('change',updateDetail);
  q('details-fields').addEventListener('keydown',event=>{
    if (mobile.matches && event.key==='Enter' && !event.isComposing && event.target.dataset.header==='receivedBy') {
      event.preventDefault();
      event.target.blur();
    }
  });
  q('item-editor').addEventListener('toggle',event=>{
    if (!event.target.isConnected) return;
    if (event.target.matches('details[data-counter-size-section]')) {
      const {counterItem,counterSizeSection}=event.target.dataset;
      const item=current().items[Number(counterItem)];
      const sizeIndex=Number(counterSizeSection);
      if (event.target.open) {
        openSizes.set(item,sizeIndex);
        for (const other of q('item-editor').querySelectorAll(`details[data-counter-item="${counterItem}"][open]`)) {
          if (other!==event.target) other.open=false;
        }
      } else if (openSizes.get(item)===sizeIndex) openSizes.set(item,-1);
      return;
    }
    if (event.target.matches('details[data-stock]')) {
      const group=Number(event.target.dataset.stock);
      if (event.target.open) openItem=group;
      else if (openItem===group) openItem=-1;
    }
    if (event.target.matches('details[data-size-line]') && event.target.open) {
      const group=Number(event.target.closest('[data-stock]').dataset.stock);
      openSizes.set(current().items[group],Number(event.target.dataset.sizeLine));
    }
    if (event.target.matches('details[data-item]') && event.target.open) openItem=Number(event.target.dataset.item);
  },true);
  q('item-editor').addEventListener('input',event=>{
    const {row,cell,stockGroup,stockField,sizeIndex,counterSize}=event.target.dataset;
    if (stockField) {
      const receipt=current().items[Number(stockGroup)];
      const size=sizeIndex===undefined?null:receipt.sizes[Number(sizeIndex)];
      (size??receipt)[stockField]=event.target.value;
      const card=event.target.closest('[data-stock]');
      card.querySelector('.stock-title').textContent=stockTitle(receipt,Number(stockGroup));
      if (stockField==='stock' && usesProductCatalog()) {
        const sizes=catalogSizes(receipt.stock);
        for (const select of card.querySelectorAll('select[data-stock-field="size"]')) {
          const index=Number(select.dataset.sizeIndex);
          updateProductSize(select,sizes,receipt.sizes[index]);
          const title=select.closest('details')?.querySelector('.size-title');
          if (title) title.textContent=sizeTitle(receipt.sizes[index],index);
        }
      }
      const line=event.target.closest('details[data-size-line]');
      if (line) {
        line.querySelector('.size-title').textContent=sizeTitle(size,Number(sizeIndex));
        line.querySelector('.size-summary').textContent=sizeSummary(size);
      }
      updateStockTotal(card.querySelector('.stock-quantity'),receipt);
      if (event.target.hasAttribute('aria-invalid')) {
        clearFieldError(event.target);
      }
      updateSummary();
      return;
    }
    if (!cell) return;
    const item=current().items[Number(row)];
    const sizeLine=counterLine(item,Number(counterSize)||0);
    sizeLine[cell]=event.target.value;
    if (cell==='description' && usesProductCatalog()) {
      const sizes=catalogSizes(item.description);
      for (const select of q('item-editor').querySelectorAll(`select[data-row="${row}"][data-cell="size"]`)) {
        updateProductSize(select,sizes,counterLine(item,Number(select.dataset.counterSize)||0));
      }
    }
    if (cell==='size' || cell==='description') {
      for (const heading of q('item-editor').querySelectorAll(`[data-counter-size-title^="${row}:"]`)) {
        const index=Number(heading.dataset.counterSizeTitle.split(':')[1]);
        heading.textContent=sizeTitle(counterLine(item,index),index);
      }
    }
    const title=event.target.closest('details[data-item]')?.querySelector('.row-card-summary');
    if (title) title.textContent=itemTitle(item,Number(row));
    if (event.target.getAttribute('aria-invalid')==='true') {
      clearFieldError(event.target);
    }
    const selector=counterSize ? `[data-counter-size="${counterSize}"]` : ':not([data-counter-size])';
    const amount=q('item-editor').querySelector(`[data-row="${row}"][data-cell="amount"]${selector}`);
    amount.placeholder=amountFor({...sizeLine,amount:''});
    updateSummary();
  });
  q('item-editor').addEventListener('click',event=>{
    const sizeToggle=event.target.closest('[data-counter-grid-toggle]');
    if (sizeToggle) {
      const {counterItem,counterGridToggle}=sizeToggle.dataset;
      const item=current().items[Number(counterItem)];
      const sizeIndex=Number(counterGridToggle);
      openSizes.set(item,(openSizes.get(item)??0)===sizeIndex?-1:sizeIndex);
      renderItems();
      q('item-editor').querySelector(`[data-counter-grid-toggle="${counterGridToggle}"][data-counter-item="${counterItem}"]`)?.focus();
      return;
    }
    const counterButton=event.target.closest('[data-counter-size-action]');
    if (counterButton) {
      const index=Number(counterButton.dataset.counterItem);
      const item=current().items[index];
      const sizes=item.sizes ??= [];
      const sizeIndex=Number(counterButton.dataset.counterSizeIndex);
      let focusIndex;
      if (counterButton.dataset.counterSizeAction==='add') {
        if (sizes.length+1>=counterSizeLimit) return;
        sizes.push(emptyCounterSize());
        focusIndex=sizes.length;
      } else if (sizeIndex) {
        sizes.splice(sizeIndex-1,1);
        focusIndex=Math.min(sizeIndex,sizes.length);
      } else {
        if (!sizes.length) return;
        Object.assign(item,sizes.shift());
        focusIndex=0;
      }
      openItem=index;
      openSizes.set(item,focusIndex);
      renderItems();
      if (focusCell(index,'size',focusIndex)?.disabled) focusCell(index,'description');
      return;
    }
    const stockButton=event.target.closest('[data-stock-action]');
    if (stockButton) {
      const {stockAction,stockGroup,sizeIndex}=stockButton.dataset;
      const group=Number(stockGroup);
      const stocks=current().items;
      const receipt=stocks[group];
      if (stockAction==='remove-stock') {
        stocks.splice(group,1);
        if (!stocks.length) stocks.push(emptyStock());
        openItem=Math.min(group,stocks.length-1);
        renderItems();
        focusDeliveryField(openItem);
        return;
      }
      if (stockAction==='add-size') {
        if (receipt.sizes.length>=deliverySizeLimit) return;
        receipt.sizes.push(emptySize());
        openSizes.set(receipt,receipt.sizes.length-1);
      } else {
        receipt.sizes.splice(Number(sizeIndex),1);
        if (!receipt.sizes.length) receipt.sizes.push(emptySize());
        openSizes.set(receipt,Math.min(Number(sizeIndex),receipt.sizes.length-1));
      }
      renderItems();
      focusDeliveryField(group,'size',openSizes.get(receipt));
      return;
    }
    const button=event.target.closest('[data-remove]');
    if (!button) return;
    const rows=current().items;
    rows.splice(Number(button.dataset.remove),1);
    if (!rows.length) rows.push(emptyRow());
    openItem=Math.min(Number(button.dataset.remove),rows.length-1);
    renderItems();
    const summary=q('item-editor').querySelector(`[data-item="${openItem}"] summary`);
    if (summary) summary.focus();
    else focusCell(openItem);
  });
  q('item-editor').addEventListener('keydown',event=>{
    const {cell,row,stockGroup,stockField,sizeIndex,counterSize}=event.target.dataset;
    if (event.target.matches('select') || (!cell && !stockField) || event.key!=='Enter' || event.isComposing) return;
    event.preventDefault();
    if (stockField) {
      const group=Number(stockGroup);
      const fields=sizeIndex===undefined?deliveryHeaderFields:deliverySizeFields;
      const next=fields[fields.indexOf(stockField)+1];
      if (next) focusDeliveryField(group,next,sizeIndex);
      else if (sizeIndex===undefined) focusDeliveryField(group,'size',openSizes.get(current().items[group])??0);
      else event.target.closest('[data-stock]').querySelector('[data-stock-action="add-size"]:enabled')?.focus();
      return;
    }
    if (counterSize) {
      const column=counterSizeFields.indexOf(cell);
      const next=counterSizeFields[column+1];
      if (next) focusCell(Number(row),next,Number(counterSize));
      else event.target.blur();
      return;
    }
    if (mobile.matches && mode==='cards') {
      const columns=types[type].columns;
      const next=columns[columns.indexOf(cell)+1];
      if (next) focusCell(Number(row),next);
      else event.target.blur();
      return;
    }
    const index=Number(row)+1;
    if (type==='counter' && index>=maxCounterProducts) return;
    if (!current().items[index]) {current().items.push(emptyRow());renderItems();}
    focusCell(index,cell);
  });
  q('item-editor').addEventListener('paste',event=>{
    const {row,cell,stockGroup,stockField,sizeIndex,counterSize}=event.target.dataset;
    const clipboard=event.clipboardData?.getData('text/plain')||'';
    if ((!cell && sizeIndex===undefined) || !clipboard.includes('\t') && !clipboard.trimEnd().includes('\n')) return;
    if (stockField) {
      event.preventDefault();
      const group=Number(stockGroup), first=Number(sizeIndex), start=deliverySizeFields.indexOf(stockField);
      try {
        const values=parseDelimited(clipboard.replace(/\r?\n$/,''),'\t');
        if (first+values.length>deliverySizeLimit || values.some(line=>start+line.length>deliverySizeFields.length)) {
          throw new Error(`Select the first matching size field. Each stock can hold ${deliverySizeLimit} sizes.`);
        }
        const receipt=current().items[group];
        for (const [offset,line] of values.entries()) {
          const size=receipt.sizes[first+offset] ||= emptySize();
          for (const [column,value] of line.entries()) size[deliverySizeFields[start+column]]=value;
        }
        openSizes.set(receipt,first);
        renderItems();
        focusDeliveryField(group,stockField,first);
        status(`Pasted ${values.length} size ${values.length===1?'row':'rows'}.`);
      } catch (error) {status(error.message,'error');}
      return;
    }
    event.preventDefault();
    const firstRow=Number(row), keys=types[type].columns, start=keys.indexOf(cell);
    let values;
    try {values=parseDelimited(clipboard.replace(/\r?\n$/,''),'\t');}
    catch(error) {status(error.message,'error');return;}
    if (counterSize) {
      const first=Number(counterSize);
      const column=counterSizeFields.indexOf(cell);
      if (first+values.length>counterSizeLimit || values.some(line=>column+line.length>counterSizeFields.length)) {
        status(`Select the first matching field. A Counter product can hold ${counterSizeLimit} sizes.`,'error');
        return;
      }
      const sizes=current().items[firstRow].sizes;
      for (const [offset,line] of values.entries()) {
        const entry=sizes[first+offset-1] ??= emptyCounterSize();
        for (const [field,value] of line.entries()) entry[counterSizeFields[column+field]]=value;
      }
      openItem=firstRow;
      renderItems();
      focusCell(firstRow,cell,first);
      status(`Pasted ${values.length} size ${values.length===1?'row':'rows'}.`);
      return;
    }
    if (firstRow+values.length>maxCounterProducts) {status(counterProductLimit,'error');return;}
    if (values.some(line=>line.length+start>keys.length)) {
      status('Select the first matching cell and paste up to the number of columns in this receipt.','error');return;
    }
    for (const [offset,line] of values.entries()) {
      const item=current().items[firstRow+offset] ||= emptyRow();
      for (const [column,value] of line.entries()) item[keys[start+column]]=value;
    }
    openItem=firstRow;
    renderItems();focusCell(firstRow,cell);
    status(`Pasted ${values.length} ${values.length===1?'row':'rows'}.`);
  });
  for (const [id,value] of [['grid-mode','grid'],['card-mode','cards']]) q(id).addEventListener('click',()=>{mode=value;renderItems();});
  q('add-row').addEventListener('click',()=>{
    if (type==='counter' && current().items.length>=maxCounterProducts) return;
    current().items.push(type==='delivery'?emptyStock():emptyRow());
    openItem=current().items.length-1;
    renderItems();
    focusCell(openItem);
  });
  function fileName(ext) {
    const rows=activeReceipts(type,current().items);
    const number=assignedNumbers(current(),type)?.[0];
    return `${type}-receipt${type==='delivery'&&rows.length>1?'s':''}${number?'-'+number:''}.${ext}`;
  }
  function downloadFile(blob, filename) {
    const url=URL.createObjectURL(blob);
    const link=element('a');
    link.href=url;
    link.download=filename;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30_000);
  }
  function exportCSV() {
    const draft = current();
    const numbers = assignedNumbers(draft, type);
    const rows = activeReceipts(type, draft.items).map((row, index) => ({...row, receiptNo:numbers?.[type==='counter'?0:index]}));
    downloadFile(new Blob([makeCSV(type,draft.details,rows)],{type:'text/csv;charset=utf-8'}),fileName('csv'));
  }
  root.querySelectorAll('[data-export-csv]').forEach(button=>button.addEventListener('click',exportCSV));
  q('import-file').addEventListener('click',()=>q('file-input').click());
  let importRun = 0;
  let pendingImport;
  function resume() {
    if (!services.active() || !pendingImport) return;
    const finish = pendingImport;
    pendingImport = undefined;
    finish();
  }
  q('file-input').addEventListener('change',async event=>{
    const file=event.target.files[0];
    event.target.value='';
    if (!file) return;
    const run = ++importRun;
    q('import-file').disabled=true;
    status(`Reading ${file.name}…`);
    try {
      const {importReceipt}=await import('./import.mjs');
      const result = await importReceipt(file);
      if (run !== importRun) return;
      imported=result;
      const destination=imported.type||type;
      const rows=importedRows(destination);
      if (destination==='counter' && !fitsCounterImport(rows)) throw new Error(counterProductLimit);
      if (destination==='delivery' && rows.length>750) throw new Error('This file has over 750 receipts. Split it into smaller files and try again.');
      if (destination==='delivery' && rows.some(row=>row.sizes.length>deliverySizeLimit)) {
        throw new Error(`A stock has more than ${deliverySizeLimit} sizes. Split its sizes into separate receipt groups and try again.`);
      }
      pendingImport = () => { showImport(file.name); status(); };
      resume();
    } catch(error) {
      if (run !== importRun) return;
      pendingImport = () => status(error.message || 'The file could not be read.', 'error');
      resume();
    } finally {if (run === importRun) q('import-file').disabled=false;}
  });
  function importedRows(kind) {
    if (kind==='delivery') return activeReceipts(kind,groupDeliveryRows(imported.items));
    return groupCounterRows(imported.items);
  }
  function fitsCounterImport(rows) {
    return rows.length+activeReceipts('counter',draftFor('counter').items).length<=maxCounterProducts;
  }
  function showImport(name) {
    const root=q('import-review');
    const destination=imported.type||type;
    const target=draftFor(destination);
    const rows=importedRows(destination);
    const existing=activeReceipts(destination,target.items).length;
    const spec=types[destination];
    q('import-name').textContent=name;
    root.replaceChildren();
    const unit=destination==='delivery'?'receipt':'product';
    root.append(element('p',`${spec.name} · ${rows.length} ${unit}${rows.length===1?'':'s'}`));
    if (existing) root.append(element('p',`${rows.length?'Imported rows will be appended. ':''}Existing receipt details will be kept.`));
    for (const note of imported.notes) root.append(element('p',note));
    const detailList=element('dl',undefined,'review-details');
    const company=supportedRecipient(imported.details.to);
    if (imported.details.to && !company) root.append(element('p','Choose one of the listed companies in Details.'));
    if (imported.details.receiptNo || imported.details.date || imported.details.from) {
      root.append(element('p','ResiBilis assigns new receipt numbers. Sender and date come from Details.'));
    }
    for (const key of importableDetails) {
      const value=key==='to'?company:clean(imported.details[key]);
      if (value) {
        const box=element('div');
        box.append(element('dt',key==='to'?spec.to:labels[key]),element('dd',value));
        detailList.append(box);
      }
    }
    if (detailList.children.length) root.append(detailList);
    if (rows.length) {
      const cards=element('ul',undefined,destination==='delivery'?'mobile-review-items import-items':'mobile-only mobile-review-items import-items');
      rows.slice(0,12).forEach((item,index)=>cards.append(reviewItem(item,index,destination)));
      root.append(cards);
      if (destination!=='delivery') {
        const wrap=element('div',undefined,'grid-frame desktop-copy');
        const table=element('table',undefined,'review-table');
        const heading=table.createTHead().insertRow();
        const cols=spec.columns;
        for (const key of cols) heading.append(element('th',labels[key]));
        const body=table.createTBody();
        for (const item of rows.slice(0,12)) {
          const sizes=counterSizeLines(item);
          for (const size of sizes.length ? sizes : [emptyCounterSize()]) {
            const values={...item,...size};
            const row=body.insertRow();
            for (const key of cols) row.insertCell().textContent=key==='amount'?amountFor(size):values[key]??'';
          }
        }
        wrap.append(table);root.append(wrap);
      }
      if (rows.length>12) root.append(element('p',`Showing 12 of ${rows.length} receipts. All receipts will be imported.`));
    }
    q('import-dialog').showModal();
  }
  q('confirm-import').addEventListener('click',()=>{
    if (!imported) return;
    const destination=imported.type||type;
    const rows=importedRows(destination);
    if (destination==='counter' && !fitsCounterImport(rows)) {
      imported=null;
      q('import-dialog').close();
      status(counterProductLimit,'error');
      return;
    }
    if (type!==destination) {
      type=destination;
      mode=defaultMode();
    }
    const draft=current();
    const incoming={to:supportedRecipient(imported.details.to),receivedBy:clean(imported.details.receivedBy)};
    const detailsDiffer=importableDetails.some(key=>clean(draft.details[key]) && incoming[key] && clean(draft.details[key])!==incoming[key]);
    const transferred=importableDetails.some(key=>!clean(draft.details[key]) && incoming[key]);
    for (const key of importableDetails) if (!clean(draft.details[key]) && incoming[key]) draft.details[key]=incoming[key];
    if (rows.length) {
      const previous=activeReceipts(type,draft.items);
      draft.items=[...previous,...rows];
      openItem=previous.length;
    } else openItem=0;
    imported=null;
    q('import-dialog').close();
    render();
    if (mobile.matches) goToStep(rows.length?1:0);
    const result=rows.length?`Imported ${rows.length} ${rows.length===1?'row':'rows'}.`:transferred?'Imported receipt details.':'No new fields to import.';
    status(`${result}${detailsDiffer?' Existing receipt details were kept.':''} Review your receipts before printing.`);
  });
  q('new-receipt').addEventListener('click',()=>{
    drafts[type]=newDraft(type);
    openItem=0;
    confirmation.hidden=true;
    editor.hidden=false;
    render();
    goToStep(0);
  });
  for (const button of root.querySelectorAll('.modal .close')) button.addEventListener('click',()=>button.closest('dialog').close());

  const historyDialog = q('history-dialog');
  const historyFilters = q('history-filters');
  const historyFilterToggle = q('history-filter-toggle');
  const historyDate = q('history-date');
  const historyType = q('history-type');
  const allHistoryTypes = historyType.querySelector('input[value=""]');
  const historyDateChip = q('history-date-chip');
  const historyTypeChip = q('history-type-chip');
  const historyTime = new Intl.DateTimeFormat('en-PH', {dateStyle:'medium', timeStyle:'short'});
  let historyPage = null;
  let historyLoad;
  let historyActions;
  let historyTrigger;
  function showHistoryFilters(open) {
    historyFilters.hidden = !open;
    historyFilterToggle.setAttribute('aria-expanded', String(open));
  }

  function updateHistoryFilterChips(date, typeOption) {
    const receiptType = typeOption.value;
    const dateLabel = date && historyDate.validity.valid ? displayDate(date) : date;
    const typeLabel = typeOption.labels[0].textContent.trim();
    q('history-date-value').textContent = dateLabel;
    q('history-type-value').textContent = typeLabel;
    historyDateChip.setAttribute('aria-label', `Remove receipt date ${dateLabel}`);
    historyTypeChip.setAttribute('aria-label', `Remove receipt type ${typeLabel}`);
    historyDateChip.hidden = !date;
    historyTypeChip.hidden = !receiptType;
    q('history-clear').hidden = !(date && receiptType);
    q('history-applied').hidden = !(date || receiptType);
    historyFilterToggle.toggleAttribute('data-filtered', Boolean(date || receiptType));
  }

  function historyEntry(entry) {
    const item = element('li', undefined, 'history-entry');
    const summary = element('div', undefined, 'history-entry-summary');
    const icon = element('span', undefined, 'history-mark');
    addIcon(icon, entry.type === 'delivery' ? 'truck' : 'receipt');
    const details = element('div', undefined, 'history-entry-details');
    const numbers = entry.receiptNumbers.slice(0, 3).join(', ');
    const extra = entry.receiptNumbers.length > 3 ? ' +' + (entry.receiptNumbers.length - 3) + ' more' : '';
    details.append(
      element('strong', numbers + extra),
      element('p', types[entry.type].name + ' · ' + entry.company),
      element('p', 'Receipt date ' + displayDate(entry.receiptDate) + ' · Saved ' + historyTime.format(new Date(entry.savedAt)))
    );
    summary.append(icon, details);
    const actions = element('div', undefined, 'history-actions');
    const open = element('a', 'Open PDF', 'button primary');
    open.href = services.pdfUrl(entry.id);
    open.target = '_blank';
    open.rel = 'noopener';
    const download = element('button', undefined, 'button secondary');
    download.type = 'button';
    addIcon(download, 'download');
    download.append('Download');
    download.addEventListener('click', async () => {
      const {signal} = historyActions;
      download.disabled = true;
      try {
        const blob = await services.pdf(entry.id, signal);
        if (signal.aborted) return;
        downloadFile(blob, entry.filename);
      } catch (error) {
        if (!signal.aborted) {
          q('history-status').textContent = 'Couldn’t download the PDF. Try again.';
          if (error.status === 401) services.expire();
        }
      } finally {
        if (!signal.aborted) download.disabled = false;
      }
    });
    actions.append(open, download);
    if (canSharePdfFiles()) {
      const share = element('button', undefined, 'button secondary');
      share.type = 'button';
      share.dataset.shareSiloed = '';
      addIcon(share, 'share');
      const spinner = element('span', undefined, 'download-spinner');
      spinner.setAttribute('aria-hidden', 'true');
      const shareLabel = element('span', 'Import to Siloed');
      share.append(spinner, shareLabel);
      share.addEventListener('click', async () => {
        const {signal} = historyActions;
        share.disabled = true;
        share.toggleAttribute('data-downloading', true);
        shareLabel.textContent = 'Downloading…';
        try {
          const [blob] = await Promise.all([
            services.pdf(entry.id, signal),
            new Promise(resolve => setTimeout(resolve, minimumDownloadFeedbackMs)),
          ]);
          if (signal.aborted) return;
          const fileName = ensurePdfFileName(entry.filename);
          downloadFile(blob, fileName);
          const outcome = await sharePdfToSiloed({
            pdfBlob: blob,
            fileName,
            metadata: buildSiloedMetadata({
              source: entry.company,
              date: entry.receiptDate,
              category: 'receipt',
            }),
            fallbackDownload: () => {},
          });
          if (!signal.aborted && outcome === 'shared') {
            q('history-status').textContent = sharedConfirmationMessage;
          }
        } catch (error) {
          if (!signal.aborted) {
            q('history-status').textContent = 'Couldn’t share the PDF. Try again.';
            if (error.status === 401) services.expire();
          }
        } finally {
          if (!signal.aborted) {
            share.disabled = false;
            share.toggleAttribute('data-downloading', false);
            shareLabel.textContent = 'Import to Siloed';
          }
        }
      });
      actions.append(share);
    }
    item.append(summary, actions);
    return item;
  }

  async function loadHistory() {
    historyLoad?.abort();
    const request = new AbortController();
    historyLoad = request;
    const statusNode = q('history-status');
    const list = q('history-list');
    const more = q('history-more');
    const typeOption = historyType.querySelector('input:checked');
    const filters = {date: historyDate.value, type: typeOption.value};
    const filtered = Boolean(filters.date || filters.type);
    updateHistoryFilterChips(filters.date, typeOption);
    q('history-empty').hidden = true;
    statusNode.textContent = 'Loading receipt history…';
    more.hidden = true;
    try {
      const {entries, next} = await services.history(historyPage, filters, request.signal);
      if (request.signal.aborted) return;
      list.append(...entries.map(historyEntry));
      historyPage = next;
      statusNode.textContent = '';
      q('history-empty-title').textContent = filtered ? 'No matching receipts' : 'No receipts yet';
      q('history-empty-message').textContent = filtered ? 'Change or remove a filter to see more receipts.' : 'Your generated PDFs will appear here.';
      q('history-empty').hidden = Boolean(list.childElementCount);
      more.textContent = 'Show older PDFs';
      more.hidden = !next;
    } catch (error) {
      if (request.signal.aborted) return;
      if (error.status === 401) { services.expire(); return; }
      statusNode.textContent = error.status === 400 ? error.message : 'History could not be loaded.';
      more.textContent = 'Try again';
      more.hidden = false;
    }
  }
  function refreshHistory() {
    historyPage = null;
    q('history-list').replaceChildren();
    void loadHistory();
  }
  historyFilterToggle.addEventListener('click', () => showHistoryFilters(historyFilters.hidden));
  historyDate.addEventListener('change', refreshHistory);
  historyType.addEventListener('change', refreshHistory);
  for (const button of [historyDateChip, historyTypeChip, q('history-clear')]) {
    button.addEventListener('click', () => {
      if (button !== historyTypeChip) historyDate.value = '';
      if (button !== historyDateChip) allHistoryTypes.checked = true;
      historyFilterToggle.focus({preventScroll:true});
      refreshHistory();
    });
  }
  q('history-more').addEventListener('click', loadHistory);
  for (const button of root.querySelectorAll('[data-open-history]')) {
    button.addEventListener('click', () => {
      historyTrigger = button;
      historyDate.value = '';
      allHistoryTypes.checked = true;
      showHistoryFilters(false);
      historyActions = new AbortController();
      historyDialog.showModal();
      refreshHistory();
    });
  }
  historyDialog.addEventListener('close', () => {
    if (historyDialog.open) return;
    historyLoad?.abort();
    historyActions?.abort();
    if (!lifetime.signal.aborted && confirmation.hidden) historyTrigger?.focus({preventScroll:true});
  });

  const operations = new WeakMap();
  const rowIds = new WeakMap();
  const pdfDialog = q('pdf-dialog');
  const download = q('download-pdf');
  const downloadLabel = q('download-pdf-label');
  const shareSiloed = q('share-siloed-pdf');
  const shareSiloedLabel = q('share-siloed-pdf-label');
  const minimumDownloadFeedbackMs = 600;
  let previewRequest;
  function setDownloading(pending) {
    download.disabled = pending;
    download.toggleAttribute('data-downloading', pending);
    downloadLabel.textContent = pending ? 'Downloading…' : 'Download PDF';
    if (pending) shareSiloed.disabled = true;
    else if (pdfDialog.open && shareSiloed.onclick) shareSiloed.disabled = false;
  }
  function setSharing(pending) {
    shareSiloed.toggleAttribute('data-downloading', pending);
    shareSiloedLabel.textContent = pending ? 'Downloading…' : 'Import to Siloed';
    if (pending) download.disabled = true;
    else if (pdfDialog.open && download.onclick) download.disabled = false;
  }
  function rowId(row) {
    if (!rowIds.has(row)) rowIds.set(row, crypto.randomUUID());
    return rowIds.get(row);
  }

  function fieldContainer(input) {
    return input.closest('.catalog-field') || input.closest('label');
  }

  function clearFieldError(input) {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    fieldContainer(input)?.querySelector('.field-error-text')?.remove();
    if (!editor.querySelector('[aria-invalid="true"]') && q('status').dataset.kind === 'error') {
      status();
    }
  }

  function clearAllFieldErrors() {
    for (const invalid of editor.querySelectorAll('[aria-invalid="true"]')) {
      invalid.removeAttribute('aria-invalid');
      invalid.removeAttribute('aria-describedby');
    }
    for (const note of editor.querySelectorAll('.field-error-text')) note.remove();
  }

  function attachInlineError(input, message, errorId) {
    input.setAttribute('aria-invalid', 'true');
    if (input.closest('.data-grid')) {
      input.setAttribute('aria-describedby', 'status');
      return;
    }
    const container = fieldContainer(input);
    if (!container) {
      input.setAttribute('aria-describedby', 'status');
      return;
    }
    container.querySelector('.field-error-text')?.remove();
    const note = element('p', undefined, 'field-error-text');
    note.id = errorId;
    note.setAttribute('role', 'alert');
    addIcon(note, 'alert');
    note.append(element('span', message));
    container.append(note);
    input.setAttribute('aria-describedby', errorId);
  }

  function findTargetInput(target) {
    if (!target) return q('item-editor').querySelector('[data-stock-group="0"][data-stock-field], [data-row="0"][data-cell]');
    if ('header' in target) return q('details-fields').querySelector('[data-header="' + target.header + '"]');
    if ('group' in target) {
      const row = target.size === undefined ? '' : `[data-size-index="${target.size}"]`;
      return q('item-editor').querySelector(`[data-stock-group="${target.group}"][data-stock-field="${target.field}"]${row}`);
    }
    const size = target.size ? `[data-counter-size="${target.size}"]` : ':not([data-counter-size])';
    return q('item-editor').querySelector(`[data-row="${target.row}"][data-cell="${target.field}"]${size}`);
  }

  function showFieldErrors(entries) {
    if (!entries.length) return;
    clearAllFieldErrors();
    const [first] = entries;
    let firstInput;
    if (!first.target) {
      if (mobile.matches) goToStep(1, {focus:false, keepStatus:true});
      firstInput = focusCell(0);
    } else if ('header' in first.target) {
      if (mobile.matches) goToStep(0, {focus:false, keepStatus:true});
      firstInput = q('details-fields').querySelector('[data-header="' + first.target.header + '"]');
    } else {
      if (mobile.matches) goToStep(1, {focus:false, keepStatus:true});
      firstInput = 'group' in first.target
        ? focusDeliveryField(first.target.group, first.target.field, first.target.size)
        : focusCell(first.target.row, first.target.field, first.target.size);
    }

    let highlightedCount = 0;
    for (const [index, entry] of entries.entries()) {
      const input = index === 0 ? firstInput : findTargetInput(entry.target);
      if (!input) continue;
      attachInlineError(input, entry.message, `field-error-${entry.field || index}`);
      highlightedCount += 1;
    }

    const bannerMessage = entries.length > 1 && highlightedCount > 1
      ? `Complete the ${entries.length} highlighted fields to continue.`
      : first.message;
    status(bannerMessage, 'error');
    if (firstInput) {
      firstInput.focus();
      firstInput.scrollIntoView({block:'nearest'});
    }
  }

  function showFieldError(message, target) {
    showFieldErrors([{ field: 'single', message, target }]);
  }

  function assignedNumbers(draft, kind) {
    const revisions = operations.get(draft);
    if (!revisions) return undefined;
    const currentRevision = services.prepare(kind, draft, rowId).revision;
    return revisions.get(currentRevision)?.export?.receiptNumbers;
  }

  const confirmationMessage = q('confirmation-message');
  const defaultConfirmationMessage = 'Your PDF download has started. You can find the saved copy in History.';
  const sharedConfirmationMessage = 'Shared PDF to Siloed · Saved in History';
  let activeConfirmationId = null;

  function nextPaintFrame() {
    if (typeof requestAnimationFrame !== 'function') return Promise.resolve();
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }

  function markConfirmationShared(entryId) {
    if (lifetime.signal.aborted || confirmation.hidden || activeConfirmationId !== entryId) return;
    confirmationMessage.textContent = sharedConfirmationMessage;
  }

  function showConfirmation(entry) {
    activeConfirmationId = entry.id;
    const numbers = entry.receiptNumbers;
    const name = types[entry.type].name;
    const title = q('confirmation-title');
    title.textContent = numbers.length === 1 ? 'Receipt saved' : 'Receipts saved';
    q('confirmation-reference').textContent = numbers.length === 1
      ? `${name} ${numbers[0]}`
      : `${numbers.length} ${name}s · ${numbers[0]}–${numbers.at(-1)}`;
    confirmationMessage.textContent = defaultConfirmationMessage;
    const link = q('download-again');
    link.href = services.pdfUrl(entry.id, true);
    link.download = entry.filename;
    editor.hidden = true;
    confirmation.hidden = false;
    if (pdfDialog.open) pdfDialog.close();
    window.scrollTo(0, 0);
    title.focus({preventScroll:true});
  }

  async function showPDF() {
    if (pdfDialog.open || !services.active()) return;
    const draft = current();
    const kind = type;
    const rows = activeReceipts(kind, draft.items);
    const prepared = services.prepare(kind, draft, rowId);
    const errors = prepared.errors ?? (prepared.error ? [prepared.error] : []);
    if (errors.length) {
      showFieldErrors(errors.map(({field, message}) => ({
        field,
        message: preferredValidationMessage(kind, draft, field, message),
        target: prepared.targets.get(field),
      })));
      return;
    }

    let revisions = operations.get(draft);
    if (!revisions) {
      revisions = new Map();
      operations.set(draft, revisions);
    }
    let operation = revisions.get(prepared.revision);
    if (!operation) {
      operation = {key:crypto.randomUUID()};
      revisions.set(prepared.revision, operation);
    }

    const run = ++generation;
    const request = new AbortController();
    previewRequest = request;
    const isCurrent = () => run === generation && !request.signal.aborted && pdfDialog.open;
    const pages = q('pdf-pages');
    const retry = q('retry-history');
    const statusNode = q('pdf-status');
    const openPdf = q('open-pdf');
    status();
    q('pdf-title').textContent = types[kind].name;
    pages.replaceChildren();
    retry.hidden = true;
    retry.onclick = null;
    openPdf.removeAttribute('href');
    openPdf.setAttribute('aria-disabled', 'true');
    download.disabled = true;
    shareSiloed.hidden = !canSharePdfFiles();
    shareSiloed.disabled = true;
    shareSiloed.onclick = null;
    setSharing(false);
    pdfDialog.showModal();

    async function saveAndPreview() {
      retry.hidden = true;
      statusNode.textContent = operation.export ? 'Opening saved PDF…' : 'Generating and saving PDF…';
      let entry;
      try {
        if (!operation.export && !operation.pending) {
          operation.pending = services.issue(prepared.draft, operation.key).then(saved => {
            operation.export = saved;
            return saved;
          }).finally(() => { operation.pending = undefined; });
        }
        entry = operation.export ?? await operation.pending;
        if (!isCurrent()) return;
        renderDetails();
        if (step === 2) renderMobileReview();
      } catch (error) {
        if (!isCurrent()) return;
        if (error.status === 401) { services.expire(); return; }
        const target = prepared.targets.get(error.field);
        if (target) {
          pdfDialog.close();
          showFieldError(error.message, target);
          return;
        }
        statusNode.textContent = error.message || 'The PDF could not be saved to History.';
        retry.hidden = Boolean(error.status && error.status < 500);
        return;
      }

      statusNode.textContent = 'Saved to History · A4 · Open PDF to print';
      openPdf.href = services.pdfUrl(entry.id);
      openPdf.removeAttribute('aria-disabled');
      let pdfFile;
      let loadedPdfBlob;
      function getPdfFile() {
        pdfFile ??= services.pdf(entry.id, request.signal).then(blob => {
          loadedPdfBlob = blob;
          return blob;
        }).catch(error => {
          pdfFile = undefined;
          loadedPdfBlob = undefined;
          throw error;
        });
        return pdfFile;
      }

      let downloadAttempted = false;
      const siloedMetadata = draftSiloedMetadata(prepared.draft);
      bindSiloedShareButton({
        button: shareSiloed,
        async getPdfBlob() {
          statusNode.textContent = 'Preparing PDF download…';
          const [blob] = await Promise.all([
            loadedPdfBlob ?? getPdfFile(),
            new Promise(resolve => setTimeout(resolve, minimumDownloadFeedbackMs)),
          ]);
          return blob;
        },
        fileName: entry.filename,
        metadata: siloedMetadata,
        fallbackDownload: () => {},
        isCurrent,
        async beforeShare(file, blob) {
          downloadAttempted = true;
          downloadFile(blob, file.name);
          showConfirmation(entry);
          await nextPaintFrame();
        },
        onPendingChange: setSharing,
        onOutcome(outcome) {
          if (outcome === 'shared') markConfirmationShared(entry.id);
        },
        onError(error) {
          if (error?.status === 401) { services.expire(); return; }
          statusNode.textContent = 'Couldn’t prepare the PDF to share. The receipt is saved in History. Try again.';
        },
      });
      download.disabled = false;
      download.onclick = async () => {
        if (!isCurrent()) return;
        downloadAttempted = true;
        setDownloading(true);
        statusNode.textContent = 'Preparing PDF download…';
        try {
          // Let the download state paint even when the preview already holds the PDF.
          const [blob] = await Promise.all([
            getPdfFile(),
            new Promise(resolve => setTimeout(resolve, minimumDownloadFeedbackMs)),
          ]);
          if (!isCurrent()) return;
          downloadFile(blob, entry.filename);
        } catch (error) {
          if (!isCurrent()) return;
          if (error.status === 401) { services.expire(); return; }
          statusNode.textContent = 'Couldn’t start the PDF download. The receipt is saved in History. Try again.';
          setDownloading(false);
          return;
        }
        showConfirmation(entry);
      };

      function previewFailed(error) {
        if (!isCurrent()) return;
        if (error.status === 401) { services.expire(); return; }
        if (!downloadAttempted) statusNode.textContent = 'Saved to History. Open the PDF to preview or print.';
      }
      try {
        const [{openPDF}, blob] = await Promise.all([import('./pdf.mjs'), getPdfFile()]);
        if (!isCurrent()) return;
        const pdf = await openPDF(new Uint8Array(await blob.arrayBuffer()));
        if (isCurrent() && !downloadAttempted) statusNode.textContent = 'Saved to History · A4 · ' + pdf.numPages + (pdf.numPages === 1 ? ' sheet' : ' sheets');
        await renderPdfPreview(pdf, pages, request.signal, previewFailed);
      } catch (error) {
        previewFailed(error);
      }
    }
    retry.onclick = saveAndPreview;
    await saveAndPreview();
  }

  q('preview').addEventListener('click', showPDF);
  pdfDialog.addEventListener('close', () => {
    if (pdfDialog.open) return;
    generation += 1;
    previewRequest?.abort();
    previewRequest = undefined;
    q('retry-history').onclick = null;
    download.onclick = null;
    shareSiloed.onclick = null;
    shareSiloed.disabled = true;
    setSharing(false);
    setDownloading(false);
    q('pdf-pages').replaceChildren();
  });
  const workspaceBrand = q('workspace-brand');
  workspaceBrand?.addEventListener('click', (event) => {
    if (!services.openOverview || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    services.openOverview();
  });
  const signOut = q('workspace-sign-out');
  const signOutDialog = q('sign-out-dialog');
  const signOutForm = q('sign-out-form');
  const forgetAccountOption = q('sign-out-account-option');
  const forgetAccount = q('forget-google-account');
  const cancelSignOut = q('cancel-sign-out');
  const confirmSignOut = q('confirm-sign-out');
  const signOutError = q('sign-out-error');
  signOut.hidden = !services.signOut;
  signOut.addEventListener('click', () => {
    signOutForm.reset();
    forgetAccountOption.hidden = !services.hasRememberedAccount?.();
    signOutError.hidden = true;
    signOutDialog.showModal();
  });
  signOutDialog.addEventListener('cancel', (event) => {
    if (confirmSignOut.disabled) event.preventDefault();
  });
  signOutForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!services.signOut || confirmSignOut.disabled) return;
    const removeAccount = forgetAccount.checked;
    confirmSignOut.disabled = cancelSignOut.disabled = forgetAccount.disabled = true;
    confirmSignOut.textContent = 'Signing out…';
    signOutError.hidden = true;
    try {
      await services.signOut(removeAccount);
      if (signOutDialog.open) signOutDialog.close();
    } catch {
      if (!lifetime.signal.aborted) signOutError.hidden = false;
    } finally {
      if (!lifetime.signal.aborted) {
        confirmSignOut.disabled = cancelSignOut.disabled = forgetAccount.disabled = false;
        confirmSignOut.textContent = 'Sign out';
      }
    }
  });

  render();
  goToStep(0, {focus:false});
  function suspend() {
    closeProductMenu();
    importRun += 1;
    pendingImport = undefined;
    imported = undefined;
    q('import-file').disabled = false;
    status();
    historyLoad?.abort();
    historyActions?.abort();
    previewRequest?.abort();
    for (const dialog of root.querySelectorAll('dialog[open]')) dialog.close();
  }
  return {
    resume,
    suspend,
    dispose() {
      lifetime.abort();
      suspend();
      destroyProductMenu();
    },
  };
}
