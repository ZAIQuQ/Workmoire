// Catalogue layout is local view state; never remount the editor or write a document.
export function createCatalogueLayout({measure}){
 const root=document.documentElement,body=document.body,key='workmoire:catalogue-layout';
 let saved={width:300,compact:false,collapsed:false};
 try{const value=JSON.parse(localStorage.getItem(key));if(value&&typeof value==='object')saved={width:Number.isFinite(value.width)?Math.max(240,Math.min(440,value.width)):300,compact:value.compact===true,collapsed:value.collapsed===true};}catch{}
 let cancelDrag=null;
 const maxWidth=()=>Math.max(240,Math.min(440,Math.floor((document.querySelector('.document-workspace')?.clientWidth||1223)*.36)));
 function persist(){try{localStorage.setItem(key,JSON.stringify(saved));}catch{}}
 function paint(){
  root.style.setProperty('--catalogue-width',saved.width+'px');body.classList.toggle('catalogue-compact',saved.compact);body.classList.toggle('catalogue-collapsed',saved.collapsed);
  const density=document.querySelector('#catalogue-density');if(density){density.setAttribute('aria-pressed',String(saved.compact));density.title=saved.compact?'切换为摘要列表':'切换为紧凑列表';density.setAttribute('aria-label',density.title);}
  const grip=document.querySelector('#catalogue-resize');if(grip){grip.setAttribute('aria-valuenow',String(Math.min(saved.width,maxWidth())));grip.setAttribute('aria-valuemax',String(maxWidth()));}
  measure();
 }
 document.querySelector('#catalogue-reopen').onclick=()=>{saved.collapsed=false;paint();persist();document.querySelector('#catalogue-collapse')?.focus({preventScroll:true});};
 window.addEventListener('resize',()=>{cancelDrag?.();paint();});
 paint();
 return {mount(){
  cancelDrag?.();
  document.querySelector('#catalogue-density').onclick=()=>{saved.compact=!saved.compact;paint();persist();};
  document.querySelector('#catalogue-collapse').onclick=()=>{saved.collapsed=true;paint();persist();document.querySelector('#catalogue-reopen').focus({preventScroll:true});};
  const grip=document.querySelector('#catalogue-resize');
  const width=value=>{saved.width=Math.max(240,Math.min(maxWidth(),value));paint();};
  grip.onkeydown=event=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   event.preventDefault();width(event.key==='Home'?240:event.key==='End'?maxWidth():saved.width+(event.key==='ArrowRight'?1:-1)*(event.shiftKey?40:16));persist();
  };
  grip.ondblclick=()=>{width(300);persist();};
  grip.onpointerdown=event=>{
   if(event.button!==0)return;event.preventDefault();cancelDrag?.();
   const start=event.clientX,original=saved.width,startWidth=Math.min(original,maxWidth()),pointer=event.pointerId;
   grip.setPointerCapture(pointer);body.classList.add('catalogue-resizing');
   const move=e=>{if(e.pointerId===pointer)width(startWidth+e.clientX-start);};
   const finish=(commit=false)=>{if(!cancelDrag)return;cancelDrag=null;grip.removeEventListener('pointermove',move);grip.removeEventListener('pointerup',up);grip.removeEventListener('pointercancel',cancel);grip.removeEventListener('lostpointercapture',cancel);document.removeEventListener('keydown',escape,true);body.classList.remove('catalogue-resizing');if(grip.hasPointerCapture(pointer))grip.releasePointerCapture(pointer);if(!commit){saved.width=original;paint();}else persist();};
   const up=e=>{if(e.pointerId===pointer)finish(true);},cancel=()=>finish(),escape=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish();}};
   cancelDrag=cancel;grip.addEventListener('pointermove',move);grip.addEventListener('pointerup',up);grip.addEventListener('pointercancel',cancel);grip.addEventListener('lostpointercapture',cancel);document.addEventListener('keydown',escape,true);
  };
  paint();
 }};
}
