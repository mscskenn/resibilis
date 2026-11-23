import { catalogProduct, matchingProducts } from '../catalog.ts';
export { catalogProduct, catalogSize, catalogSizes, fungCompany, matchingProducts } from '../catalog.ts';

let activeInput, popup, list, empty, listeners;
let highlighted=-1;
let committing=false;

export function closeProductMenu() {
  activeInput?.setAttribute('aria-expanded','false');
  activeInput?.removeAttribute('aria-activedescendant');
  activeInput=null;
  if (popup) popup.hidden=true;
}

export function destroyProductMenu() {
  closeProductMenu();
  listeners?.abort();
  popup?.remove();
  popup=list=empty=listeners=null;
  highlighted=-1;
}

function positionMenu() {
  if (!activeInput || popup.hidden) return;
  const rect=activeInput.getBoundingClientRect();
  const viewport=window.visualViewport;
  const top=viewport?.offsetTop??0;
  const bottom=top+(viewport?.height??window.innerHeight);
  if (!activeInput.isConnected || rect.bottom<=top || rect.top>=bottom) {
    closeProductMenu();
    return;
  }
  const pageWidth=document.documentElement.clientWidth;
  const width=Math.min(Math.max(rect.width,300),pageWidth-16);
  const below=bottom-rect.bottom-10;
  const above=rect.top-top-10;
  const openAbove=below<190 && above>below;
  const height=Math.min(320,Math.max(0,openAbove?above:below));
  popup.style.width=width+'px';
  popup.style.left=Math.max(8,Math.min(rect.left,pageWidth-width-8))+'px';
  popup.style.maxHeight=height+'px';
  popup.style.top=openAbove?'auto':rect.bottom+4+'px';
  popup.style.bottom=openAbove?window.innerHeight-rect.top+4+'px':'auto';
}

function choose(value) {
  const input=activeInput;
  if (!input || !value) return;
  input.value=value;
  committing=true;
  input.dispatchEvent(new Event('input',{bubbles:true}));
  committing=false;
  closeProductMenu();
}

function prepareMenu() {
  if (popup) return;
  popup=document.createElement('div');
  popup.className='product-popup';
  popup.hidden=true;
  list=document.createElement('div');
  list.id='product-options';
  list.setAttribute('role','listbox');
  list.setAttribute('aria-label','Fung’s Garments products');
  empty=document.createElement('p');
  empty.setAttribute('role','status');
  empty.textContent='No matching products.';
  popup.append(list,empty);
  document.body.append(popup);
  popup.addEventListener('pointerdown',event=>{
    if (event.target.closest('[role=option]')) event.preventDefault();
  });
  popup.addEventListener('click',event=>choose(event.target.closest('[role=option]')?.textContent));
  listeners=new AbortController();
  const {signal}=listeners;
  document.addEventListener('pointerdown',event=>{
    if (activeInput && !activeInput.parentElement?.contains(event.target) && !popup.contains(event.target)) closeProductMenu();
  },{signal});
  window.addEventListener('scroll',positionMenu,{capture:true,signal});
  window.addEventListener('resize',positionMenu,{signal});
  window.visualViewport?.addEventListener('resize',positionMenu,{signal});
  window.visualViewport?.addEventListener('scroll',positionMenu,{signal});
}

function show(input,query) {
  prepareMenu();
  if (input!==activeInput) closeProductMenu();
  activeInput=input;
  highlighted=-1;
  input.removeAttribute('aria-activedescendant');
  const options=matchingProducts(query).map((product,index)=>{
    const option=document.createElement('div');
    option.id=`product-option-${index}`;
    option.setAttribute('role','option');
    option.setAttribute('aria-selected','false');
    option.textContent=product;
    return option;
  });
  list.replaceChildren(...options);
  empty.hidden=options.length>0;
  popup.hidden=false;
  popup.scrollTop=0;
  input.setAttribute('aria-expanded','true');
  positionMenu();
}

function keydown(event) {
  const input=event.currentTarget;
  if (event.isComposing) return;
  const open=input===activeInput;
  if (event.key==='ArrowDown' || event.key==='ArrowUp') {
    event.preventDefault();
    if (!open) show(input,catalogProduct(input.value)?'':input.value);
    const options=[...list.children];
    if (!options.length) return;
    const direction=event.key==='ArrowDown'?1:-1;
    options[highlighted]?.setAttribute('aria-selected','false');
    highlighted=highlighted===-1 && direction===-1?options.length-1:(highlighted+direction+options.length)%options.length;
    const option=options[highlighted];
    option.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView({block:'nearest'});
    return;
  }
  if (!open) return;
  if (event.key==='Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeProductMenu();
  }
  if (event.key==='Enter' && (highlighted>=0 || (list.children.length===1 && !catalogProduct(input.value)))) {
    event.preventDefault();
    event.stopPropagation();
    choose(list.children[Math.max(0,highlighted)].textContent);
  } else if (event.key==='Enter' && !catalogProduct(input.value)) {
    event.preventDefault();
    event.stopPropagation();
  }
}

export function productControl(input,fieldName) {
  prepareMenu();
  const wrapper=document.createElement('div');
  wrapper.className='product-control';
  const button=document.createElement('button');
  button.className='product-toggle';
  button.type='button';
  button.tabIndex=-1;
  button.setAttribute('aria-label',`Show ${fieldName} options`);
  button.setAttribute('aria-controls','product-options');
  input.placeholder='Type to search';
  input.spellcheck=false;
  input.setAttribute('role','combobox');
  input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls','product-options');
  input.setAttribute('aria-expanded','false');
  input.addEventListener('click',()=>show(input,catalogProduct(input.value)?'':input.value));
  input.addEventListener('input',()=>{if(!committing) show(input,input.value);});
  input.addEventListener('keydown',keydown);
  input.addEventListener('blur',()=>{if(input===activeInput) closeProductMenu();});
  button.addEventListener('pointerdown',event=>event.preventDefault());
  button.addEventListener('click',()=>{
    input.focus();
    if (input===activeInput) closeProductMenu();
    else show(input,'');
  });
  wrapper.append(input,button);
  return wrapper;
}
