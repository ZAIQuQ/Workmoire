import {Table,TableView} from '@tiptap/extension-table';
import {Plugin,Selection} from '@tiptap/pm/state';
import {TableMap,addColumn,addRow,findTable,columnResizingPluginKey} from '@tiptap/pm/tables';
import {closeHistory} from '@tiptap/pm/history';

const views=new WeakMap();
const fixed=node=>node.attrs.fixedWidth!==false;
function weights(node){
 const map=TableMap.get(node);return Array.from({length:map.width},(_,col)=>{const pos=map.map[col],cell=node.nodeAt(pos);return cell.attrs.colwidth?.[col-map.colCount(pos)]||80;});
}
function storedWidths(widths,isFixed){
 const scale=isFixed?Math.max(1,25/Math.max(.1,Math.min(...widths))):1;
 return widths.map(value=>Math.max(isFixed?25:80,Math.min(5000,Math.round(value*scale))));
}
function writeWidths(tr,table,widths){
 const map=TableMap.get(table.node);
 for(const pos of new Set(map.map)){
  const cell=table.node.nodeAt(pos),col=map.colCount(pos),colwidth=widths.slice(col,col+cell.attrs.colspan);
  if(JSON.stringify(cell.attrs.colwidth)!==JSON.stringify(colwidth))tr.setNodeMarkup(table.start+pos,null,{...cell.attrs,colwidth});
 }
 return tr;
}
export function selectedTable(editor){
 const selection=editor.state.selection;
 return selection.node?.type.name==='table'?{node:selection.node,pos:selection.from,start:selection.from+1}:findTable(selection.$from);
}

// Use the rendered grid, including columns hidden under a merged header.
function nearestBoundary(elements, coordinate, start, end){
 let low=0, high=elements.length-1;
 if(high<0)return null;
 while(low<high){
  const mid=Math.floor((low+high)/2);
  if(elements[mid].getBoundingClientRect()[end]<coordinate)low=mid+1;
  else high=mid;
 }
 const bounds=elements[low].getBoundingClientRect();
 return Math.abs(coordinate-bounds[start])<Math.abs(coordinate-bounds[end])
  ? {index:low,position:bounds[start]}
  : {index:low+1,position:bounds[end]};
}

class TableInsertControl {
 constructor(renderer, view){
  this.renderer=renderer;
  this.view=view;
  this.overlay=document.createElement('div');
  this.overlay.className='table-insert-overlay';
  this.overlay.contentEditable='false';
  for(const edge of ['top','left']){
   const rail=document.createElement('div');
   rail.className='table-insert-rail table-insert-rail-'+edge;
   rail.setAttribute('aria-hidden','true');
   this.overlay.append(rail);
  }
  this.button=document.createElement('button');
  this.button.type='button';
  this.button.textContent='+';
  this.button.hidden=true;
  this.button.className='table-insert-button';
  this.button.addEventListener('mousedown',event=>event.preventDefault());
  this.button.addEventListener('click',()=>this.insert());
  this.overlay.append(this.button);
  renderer.dom.append(this.overlay);

  this.events=new AbortController();
  const options={signal:this.events.signal};
  renderer.dom.addEventListener('pointermove',event=>this.hover(event),options);
  renderer.dom.addEventListener('pointerleave',()=>this.clear(),options);
  renderer.viewport.addEventListener('scroll',()=>this.clear(),{...options,passive:true});
  renderer.dom.addEventListener('keydown',event=>{if(event.key==='Escape')this.clear();},options);
 }

 clear(){
  if(!this.target)return;
  this.target=null;
  this.button.hidden=true;
  delete this.overlay.dataset.axis;
 }

 hover(event){
  const {view,renderer}=this;
  if(!view.editable||view.composing||event.buttons||event.pointerType==='touch'||columnResizingPluginKey.getState(view.state)?.dragging){
   this.clear();
   return;
  }
  if(event.target===this.button)return;
  const {clientX:x,clientY:y}=event;
  const table=renderer.table.getBoundingClientRect();
  const viewport=renderer.viewport.getBoundingClientRect();
  const left=Math.max(table.left,viewport.left),right=Math.min(table.right,viewport.right);
  const nearLeft=x<=left+5&&y>=table.top-6&&y<=table.bottom+6;
  const nearTop=y<=table.top+5&&x>=left-6&&x<=right+6;
  const isRow=nearLeft&&(!nearTop||x<left);
  if(!isRow&&!nearTop){this.clear();return;}
  const edge=isRow
   ? nearestBoundary(renderer.contentDOM.rows,y,'top','bottom')
   : nearestBoundary(renderer.colgroup.children,x,'left','right');
  const coordinate=isRow?y:x;
  if(!edge||Math.abs(edge.position-coordinate)>8||!isRow&&(edge.position<left-1||edge.position>right+1)){
   this.clear();
   return;
  }
  const bounds=renderer.dom.getBoundingClientRect();
  this.target={isRow,index:edge.index,node:renderer.node};
  this.overlay.dataset.axis=isRow?'row':'column';
  this.overlay.style.setProperty('--insert-position',edge.position-(isRow?bounds.top:bounds.left)+'px');
  this.overlay.style.setProperty('--insert-length',(isRow?right-left:table.height)+'px');
  const name=isRow?'插入一行':'插入一列';
  this.button.setAttribute('aria-label',name);
  this.button.title=name;
  this.button.hidden=false;
 }

 insert(){
  const {view,renderer,target}=this;
  this.clear();
  if(!target||!view.editable||view.composing||target.node!==renderer.node)return;
  const tableStart=view.posAtDOM(renderer.contentDOM,0);
  const table=findTable(view.state.doc.resolve(tableStart));
  if(table?.node!==target.node)return;
  const map=TableMap.get(table.node);
  const {isRow,index}=target;
  if(index>(isRow?map.height:map.width))return;

  const tr=closeHistory(view.state.tr);
  const rect={map,tableStart:table.start,table:table.node};
  if(isRow)addRow(tr,rect,index);
  else addColumn(tr,rect,index);

  // Move the caret to a new cell, skipping spans that cross this boundary.
  const updated=TableMap.get(tr.doc.nodeAt(table.pos));
  const length=isRow?updated.width:updated.height;
  for(let i=0;i<length;i++){
   const offset=isRow?index*updated.width+i:i*updated.width+index;
   const cell=updated.map[offset];
   if(index>0&&cell===updated.map[offset-(isRow?updated.width:1)])continue;
   tr.setSelection(Selection.near(tr.doc.resolve(table.start+cell+1),1));
   break;
  }
  finishCommand(view,tr);
  view.focus();
 }

 destroy(){this.events.abort();}
}

class DocumentTableView extends TableView {
 constructor(node,minWidth,view,attributes){
  super(node,minWidth,view,attributes);views.set(this.dom,this);
  this.viewport=document.createElement('div');this.viewport.className='table-scroll-area';this.dom.insertBefore(this.viewport,this.table);this.viewport.append(this.table);
  this.scrollbar=document.createElement('input');this.scrollbar.type='range';this.scrollbar.className='table-horizontal-scroll';this.scrollbar.min='0';this.scrollbar.step='1';this.scrollbar.value='0';this.scrollbar.contentEditable='false';this.scrollbar.setAttribute('aria-label','表格横向滚动');this.scrollbar.title='横向滚动表格';this.scrollbar.hidden=true;this.dom.append(this.scrollbar);
  this.scrollbar.oninput=()=>{this.viewport.scrollLeft=Number(this.scrollbar.value);};this.onScroll=()=>this.syncScrollValue();this.viewport.addEventListener('scroll',this.onScroll,{passive:true});
  this.insertion=new TableInsertControl(this,view);
  this.frame=0;this.destroyed=false;this.observer=new ResizeObserver(()=>this.scheduleScrollbar());this.observer.observe(this.viewport);this.observer.observe(this.table);this.paint();
 }
 syncScrollValue(){this.scrollbar.value=String(this.viewport.scrollLeft);this.scrollbar.setAttribute('aria-valuetext',Math.round(this.viewport.scrollLeft/Math.max(1,Number(this.scrollbar.max))*100)+'%');}
 scheduleScrollbar(){if(this.destroyed)return;if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;if(this.destroyed)return;const max=Math.max(0,this.viewport.scrollWidth-this.viewport.clientWidth);this.scrollbar.max=String(max);this.scrollbar.hidden=fixed(this.node)||max<2;this.scrollbar.style.setProperty('--scroll-thumb-width',Math.max(24,this.viewport.clientWidth*this.viewport.clientWidth/Math.max(1,this.viewport.scrollWidth))+'px');this.syncScrollValue();});}

 paint(widths=weights(this.node)){
  const isFixed=fixed(this.node),total=widths.reduce((sum,value)=>sum+value,0);
  this.dom.dataset.fixedWidth=String(isFixed);this.table.dataset.fixedWidth=String(isFixed);this.dom.style.setProperty('--table-columns',String(widths.length));
  this.viewport.setAttribute('role','region');this.viewport.setAttribute('aria-label',isFixed?'固定宽度表格':'可横向滚动的表格');
  if(isFixed){this.viewport.removeAttribute('tabindex');this.viewport.scrollLeft=0;this.scrollbar.hidden=true;}else this.viewport.tabIndex=0;
  while(this.colgroup.children.length<widths.length)this.colgroup.append(document.createElement('col'));
  while(this.colgroup.children.length>widths.length)this.colgroup.lastChild.remove();
  Array.from(this.colgroup.children).forEach((col,index)=>{col.style.minWidth='0';col.style.width=isFixed?widths[index]/total*100+'%':widths[index]+'px';});
  this.table.style.width=isFixed?'100%':total+'px';this.table.style.minWidth='0';this.scheduleScrollbar();
 }
 update(node){if(node.type!==this.node.type)return false;this.insertion.clear();this.node=node;this.paint();return true;}
 measuredWidths(){return Array.from(this.colgroup.children,col=>Math.max(.1,col.getBoundingClientRect().width));}
 stopEvent(event){return event.target===this.scrollbar||this.insertion.overlay.contains(event.target);}
 ignoreMutation(record){return this.insertion.overlay.contains(record.target)||super.ignoreMutation(record);}
 destroy(){this.insertion.destroy();this.destroyed=true;this.observer.disconnect();cancelAnimationFrame(this.frame);this.viewport.removeEventListener('scroll',this.onScroll);this.scrollbar.oninput=null;views.delete(this.dom);}
}
function tableView(editor,table){return views.get(editor.view.nodeDOM(table.pos));}
function finishCommand(view,tr){if(!tr.docChanged)return false;view.dispatch(tr);view.dispatch(closeHistory(view.state.tr));return true;}
export function equalizeColumns(editor){
 const table=selectedTable(editor);if(!editor.isEditable||!table)return false;
 const renderer=tableView(editor,table),count=TableMap.get(table.node).width;if(!renderer||!count)return false;
 const width=renderer.table.getBoundingClientRect().width/count,values=storedWidths(Array(count).fill(width),fixed(table.node));
 return finishCommand(editor.view,writeWidths(closeHistory(editor.state.tr),table,values));
}
export function toggleTableWidth(editor){
 const table=selectedTable(editor);if(!editor.isEditable||!table)return false;
 const renderer=tableView(editor,table),isFixed=fixed(table.node);let tr=closeHistory(editor.state.tr);
 if(isFixed&&renderer)tr=writeWidths(tr,table,storedWidths(renderer.measuredWidths(),false));
 tr.setNodeMarkup(table.pos,null,{...table.node.attrs,fixedWidth:!isFixed});
 return finishCommand(editor.view,tr);
}
function boundedResizePlugin(base){
 let disposeDrag=null;
 const original=base.spec.props.handleDOMEvents;
 return new Plugin({...base.spec,props:{...base.spec.props,handleDOMEvents:{...original,
  mousemove(view,event){
   const result=original.mousemove(view,event),handle=columnResizingPluginKey.getState(view.state)?.activeHandle;
   if(view.editable&&handle>=0&&!columnResizingPluginKey.getState(view.state)?.dragging){
    const table=findTable(view.state.doc.resolve(handle));
    if(table&&fixed(table.node)){
     const map=TableMap.get(table.node),cell=view.state.doc.nodeAt(handle),col=map.colCount(handle-table.start)+cell.attrs.colspan-1;
     if(col===map.width-1)view.dispatch(view.state.tr.setMeta(columnResizingPluginKey,{setHandle:-1}));
    }
   }
   return result;
  },
  mousedown(view,event){
   if(!view.editable||event.button!==0)return false;
   const state=columnResizingPluginKey.getState(view.state);if(!state||state.activeHandle<0||state.dragging)return false;
   const table=findTable(view.state.doc.resolve(state.activeHandle)),renderer=table&&views.get(view.nodeDOM(table.pos));if(!renderer)return false;
   const map=TableMap.get(table.node),cell=view.state.doc.nodeAt(state.activeHandle),col=map.colCount(state.activeHandle-table.start)+cell.attrs.colspan-1,isFixed=fixed(table.node);
   if(isFixed&&col>=map.width-1)return false;
   const originalDoc=view.state.doc,startX=event.clientX,widths=renderer.measuredWidths(),total=widths.reduce((sum,width)=>sum+width,0),minimum=Math.min(40,total/widths.length/2),win=view.dom.ownerDocument.defaultView;
   let done=false;
   function resized(x){const next=widths.slice();let delta=x-startX;if(isFixed){delta=Math.max(minimum-widths[col],Math.min(widths[col+1]-minimum,delta));next[col]+=delta;next[col+1]-=delta;}else next[col]=Math.max(80,Math.min(5000,widths[col]+delta));return next;}
   function dispose(){win.removeEventListener('mousemove',move);win.removeEventListener('mouseup',finish);win.removeEventListener('blur',cancel);win.removeEventListener('keydown',escape,true);disposeDrag=null;}
   function end(commit,event){
    if(done)return;done=true;dispose();const unchanged=view.state.doc===originalDoc&&view.editable;
    if(commit&&unchanged&&Math.abs(event.clientX-startX)>=1){const tr=writeWidths(closeHistory(view.state.tr),table,storedWidths(resized(event.clientX),isFixed));tr.setMeta(columnResizingPluginKey,{setHandle:-1});view.dispatch(tr);view.dispatch(closeHistory(view.state.tr));}
    else{renderer.paint();if(!view.isDestroyed)view.dispatch(view.state.tr.setMeta(columnResizingPluginKey,{setHandle:-1}));}
   }
   function move(event){if(!event.buttons||view.state.doc!==originalDoc||!view.editable)return end(false,event);renderer.paint(resized(event.clientX));}
   function finish(event){end(true,event);}
   function cancel(event){end(false,event);}
   function escape(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();end(false,event);}}
   view.dispatch(closeHistory(view.state.tr).setMeta(columnResizingPluginKey,{setDragging:{startX,startWidth:widths[col]}}));
   disposeDrag=()=>{done=true;dispose();};win.addEventListener('mousemove',move);win.addEventListener('mouseup',finish);win.addEventListener('blur',cancel);win.addEventListener('keydown',escape,true);event.preventDefault();return true;
  }
 }},view(){return {destroy(){disposeDrag?.();}};}});
}
export const DocumentTable=Table.extend({
 addAttributes(){return {...this.parent?.(),fixedWidth:{default:true,parseHTML:element=>element.getAttribute('data-fixed-width')!=='false',renderHTML:attrs=>({'data-fixed-width':String(attrs.fixedWidth!==false)})}};},
 addProseMirrorPlugins(){return (this.parent?.()||[]).map(plugin=>plugin.spec.key===columnResizingPluginKey?boundedResizePlugin(plugin):plugin);},
}).configure({resizable:true,cellMinWidth:80,allowTableNodeSelection:true,View:DocumentTableView});
