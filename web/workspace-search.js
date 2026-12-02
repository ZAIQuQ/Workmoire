const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function highlight(value,query){
 const raw=String(value??''),terms=[...new Set(query.trim().split(/\s+/).filter(Boolean))].sort((a,b)=>b.length-a.length).map(term=>term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
 if(!terms.length)return escape(raw);
 const matcher=new RegExp(terms.join('|'),'giu');let last=0,html='';
 for(const match of raw.matchAll(matcher)){html+=escape(raw.slice(last,match.index))+'<mark class="search-hit">'+escape(match[0])+'</mark>';last=match.index+match[0].length;}
 return html+escape(raw.slice(last));
}

export function createWorkspaceSearch({request,canLeave,openDocument,relative,formatBytes,kindNames,documentIcon}){
 const dialog=document.querySelector('#search-dialog'),input=dialog.querySelector('input'),results=dialog.querySelector('#search-results'),pagination=dialog.querySelector('#search-pagination'),status=dialog.querySelector('#search-status');
 const icon=name=>window.WorkmoireIcons.render(name);
 let timer,version=0,controller=null,active=-1,composing=false,returnFocus=null;
 const options=()=>[...results.querySelectorAll('.search-result')];
 function select(index,scroll=false){
  const rows=options();active=rows.length&&index>=0?Math.min(index,rows.length-1):-1;
  rows.forEach((row,i)=>{row.id='workspace-search-result-'+i;row.setAttribute('aria-selected',String(i===active));});
  if(active<0)input.removeAttribute('aria-activedescendant');
  else{input.setAttribute('aria-activedescendant',rows[active].id);if(scroll)rows[active].scrollIntoView({block:'nearest'});}
 }
 function cancel(){clearTimeout(timer);version++;controller?.abort();controller=null;}
 function documentRow(item,query=''){
  const snippet=query?(item.snippet||item.summary||''):'';
  return '<a class="search-result" role="option" tabindex="-1" data-search-id="'+item.id+'" href="/documents/'+item.id+'">'+icon(documentIcon(item.kind))+'<span><strong>'+highlight(item.title||'未命名文档',query)+'</strong>'+(snippet?'<p>'+highlight(snippet,query)+'</p>':'')+'<small>'+escape(kindNames[item.kind]||'文档')+' · '+escape(relative(item.updated_at))+'</small></span><span class="search-open-hint" aria-hidden="true">↵</span></a>';
 }
 function group(title,items){return items.length?'<div class="search-group" role="group" aria-label="'+title+'"><div class="search-section-title" aria-hidden="true">'+title+'</div>'+items.map(item=>documentRow(item)).join('')+'</div>':'';}
 async function load(query,token,offset=0,more=null){
  if(token!==version||!dialog.open)return;
  controller?.abort();const current=new AbortController();controller=current;
  if(more)more.disabled=true;results.setAttribute('aria-busy','true');
  try{
   const path=query?'/api/search?'+new URLSearchParams({limit:'50',q:query,offset:String(offset)}):'/api/items?limit=12&sort=updated';
   const data=await request(path,{signal:current.signal});
   if(token!==version||controller!==current||!dialog.open)return;
   const previousCount=options().length,restoreFocus=more&&document.activeElement===more;
   if(!more)results.replaceChildren();pagination.replaceChildren();
   if(query){
    const files=data.files.map(file=>'<a class="search-result" role="option" tabindex="-1" href="/files/'+file.id+'" target="_blank" rel="noopener">'+icon('document')+'<span><strong>'+highlight(file.name,query)+'</strong><small>附件 · '+formatBytes(file.size)+'</small></span>'+icon('arrow')+'</a>');
    results.insertAdjacentHTML('beforeend',data.items.map(item=>documentRow(item,query)).concat(files).join(''));
   }else results.innerHTML=group('置顶',data.items.filter(item=>item.pinned))+group('最近编辑',data.items.filter(item=>!item.pinned));
   const count=options().length;
   status.textContent=count?(query?'已显示 '+count+' 条结果':'置顶与最近编辑的文档'):(query?'没有找到匹配的内容':'暂无文档');
   if(!count)results.innerHTML='<p class="empty-hint">'+(query?'没有找到匹配的内容，试试标题、标签或正文中的词。':'新建一份文档后，可以在这里快速打开。')+'</p>';
   if(data.next_offset!=null){const button=document.createElement('button');button.type='button';button.className='quiet-button search-more';button.textContent='加载更多结果';button.onclick=()=>load(query,token,data.next_offset,button);pagination.append(button);}
   select(more?active:0);
   if(restoreFocus){input.focus({preventScroll:true});select(previousCount,true);}
  }catch(error){
   if(error.name==='AbortError'||token!==version)return;
   status.textContent='搜索暂时不可用';
   if(more){more.disabled=false;more.textContent='加载失败，点击重试';}
   else{results.innerHTML='<p class="error" role="alert">'+escape(error.message)+'</p>';select(-1);const retry=document.createElement('button');retry.className='quiet-button';retry.textContent='重新加载';retry.onclick=refresh;pagination.replaceChildren(retry);}
  }finally{if(controller===current){controller=null;results.setAttribute('aria-busy','false');}}
 }
 function refresh(){
  cancel();results.replaceChildren();pagination.replaceChildren();select(-1);
  const query=input.value.trim(),token=version;status.textContent='正在加载…';results.setAttribute('aria-busy','true');
  results.innerHTML='<p class="empty-hint">正在加载…</p>';
  if(!composing)timer=setTimeout(()=>load(query,token),query?160:0);
 }
 input.addEventListener('compositionstart',()=>{composing=true;cancel();select(-1);});
 input.addEventListener('compositionend',()=>{composing=false;refresh();});
 input.addEventListener('input',refresh);
 input.addEventListener('keydown',event=>{
  if(event.isComposing||composing||event.keyCode===229||event.altKey||event.ctrlKey||event.metaKey)return;
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dialog.close();return;}
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();select(Math.max(0,active+(event.key==='ArrowDown'?1:-1)),true);}
  if(event.key==='Enter'){event.preventDefault();options()[active]?.click();}
 });
 results.addEventListener('pointermove',event=>{const row=event.target.closest('.search-result');if(row)select(options().indexOf(row));});
 results.addEventListener('click',event=>{
  const link=event.target.closest('a[data-search-id]');
  if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();if(!canLeave())return;dialog.close();openDocument(link.dataset.searchId,true);
 });
 dialog.addEventListener('close',()=>{cancel();composing=false;results.replaceChildren();pagination.replaceChildren();select(-1);input.setAttribute('aria-expanded','false');if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});});
 return {open(){if(dialog.open){input.focus();return;}returnFocus=document.activeElement;dialog.showModal();input.setAttribute('aria-expanded','true');input.focus();input.select();refresh();}};
}
