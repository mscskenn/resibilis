const phoneWidth=426;
const phoneHeight=918;
const desktop=matchMedia('(min-width: 790px)');
function fitPhone() {
  const demo=document.querySelector('.demo');
  const style=getComputedStyle(demo);
  const width=demo.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
  const height=window.innerHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
  const availableHeight=desktop.matches?Math.max(580,height):Infinity;
  const scale=Math.min(1,width/phoneWidth,availableHeight/phoneHeight);
  document.documentElement.style.setProperty('--scale',String(scale));
}
addEventListener('resize',fitPhone);
fitPhone();

const frame=document.querySelector('iframe');
function useOverlayScrolling() {
  const root=frame.contentDocument?.documentElement;
  if (root) root.style.scrollbarWidth='none';
}
frame.addEventListener('load',useOverlayScrolling);
useOverlayScrolling();
