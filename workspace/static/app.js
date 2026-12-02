"use strict";
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pageNames={documents:"全部文档",papers:"论文资料",relations:"文档关系",trash:"回收站",files:"附件管理"};
const pagePaths={documents:"/",papers:"/papers",relations:"/relations",files:"/attachments",trash:"/trash"};
const documentPath=id=>"/documents/"+id;
let documentRequest=null,detailsRequest=null,revisionRequest=null,readingPosition=null,activeEntry=null,restoringHistory=false;
function readLocation(){
  const id=/^\/documents\/([1-9][0-9]{0,18})$/.exec(location.pathname)?.[1];
  const saved=history.state?.workmoire;
  const page=Object.keys(pagePaths).find(name=>pagePaths[name]===location.pathname);
  return {id,page:page||(id?saved?.page:null),filters:saved?.filters,catalogueView:saved?.catalogueView};
}
function catalogueFilters(){
  return {query:state.query,tag:state.tag,untagged:state.untagged,status:state.status,sort:state.sort};
}
function visibleCatalogueRow(){
  const list=$("#item-list");
  if(!list?.getClientRects().length)return null;
  const top=list.getBoundingClientRect().top;
  const row=[...list.querySelectorAll("[data-result-row]")].find(node=>node.getBoundingClientRect().bottom>top+1);
  return row?{id:row.dataset.rowKey,offset:row.getBoundingClientRect().top-top,loaded:state.items.length}:null;
}
function rememberCatalogue(){
  if(activeEntry?.path!==location.pathname)return;
  activeEntry={...activeEntry,filters:catalogueFilters(),catalogueView:visibleCatalogueRow()||activeEntry.catalogueView};
  history.replaceState({workmoire:activeEntry},"",location.href);
}
function recordLocation(path,mode="push"){
  const position=history.state?.workmoire?.position??0;
  const push=mode==="push"&&path!==location.pathname;
  const catalogueView=path===location.pathname?history.state?.workmoire?.catalogueView:null;
  const entry={path,position:position+(push?1:0),page:state.page,filters:catalogueFilters(),catalogueView};
  history[push?"pushState":"replaceState"]({workmoire:entry},"",path);
  activeEntry=entry;
}
let editorLoad;
function loadEditor(){
  if(window.WorkmoireEditor)return Promise.resolve(window.WorkmoireEditor);
  editorLoad??=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="/static/vendor/editor.js?v=20261202-reading-layout";
    const fail=()=>{
      script.remove();
      reject(new Error("暂时无法加载文档编辑器，请重试"));
    };
    script.onload=()=>window.WorkmoireEditor?resolve(window.WorkmoireEditor):fail();
    script.onerror=fail;
    document.head.append(script);
  }).catch(error=>{editorLoad=null;throw error;});
  return editorLoad;
}
async function renderMarkdown(markdown){return (await loadEditor()).render(markdown);}
function abortDocumentRequest(){documentRequest?.abort();documentRequest=null;}
function routeStatus(message,id,canRetry=false){
  if(!$("#editor"))return;
  document.body.classList.add("has-document");
  $("#editor").innerHTML='<div class="editor-welcome document-route-status"><h2 role="status">'+esc(message)+'</h2>'+
    (canRetry?'<button id="retry-document-route" class="button secondary">重试</button>':'')+
    '<button id="exit-document-route" class="quiet-button">返回目录</button></div>';
  $("#retry-document-route")?.addEventListener("click",()=>openDocument(id,true,{history:"replace",direct:true}));
  $("#exit-document-route").onclick=()=>goPage(state.page,false,catalogueFilters());
}
async function restoreLocation(){
  const route=readLocation();
  if(route.id)return openDocument(route.id,true,{history:"replace",direct:true,page:route.page,filters:route.filters,catalogueView:route.catalogueView});
  return goPage(route.page||"documents",true,{...route.filters,history:"replace",catalogueView:route.catalogueView});
}
window.addEventListener("pagehide",rememberCatalogue);
window.addEventListener("popstate",()=>{
  if(restoringHistory){restoringHistory=false;return;}
  if(!state.authenticated)return;
  const target=history.state?.workmoire;
  if(!canLeave()&&activeEntry){
    abortDocumentRequest();
    const delta=activeEntry.position-(target?.position??0);
    if(delta){restoringHistory=true;history.go(delta);}
    else history.replaceState({workmoire:activeEntry},"",activeEntry.path);
    return;
  }
  restoreLocation();
});
const kindNames={note:"文档",project:"文档",paper:"论文资料",blog:"文档",log:"文档"};
const documentIcon=kind=>kind==="paper"?"book":"document";
const statusNames={inbox:"待整理",active:"进行中",done:"已完成",paused:"暂放"};
const icon=(name,cls="")=>WorkmoireIcons.render(name,cls);
function hydrateIcons(root=document){root.querySelectorAll("[data-icon]").forEach(node=>{node.innerHTML=icon(node.dataset.icon);});}
const state={authenticated:false,setup:false,page:"documents",current:null,baseline:null,editor:null,outline:null,reader:null,toolbar:null,saveControls:null,savePromise:null,pendingTransfers:0,tagSavingId:null,tagDialogOpen:false,untagged:false,mode:localStorage.getItem("workmoire:editor-mode")==="read"?"read":"write",inspector:false,focus:false,focusTools:false,focusLayoutFrame:0,items:[],total:0,cursor:null,query:"",tag:"",status:"",sort:"updated",listVersion:0,listController:null,selectedIds:new Set(),assistant:null,assistantResult:"",saving:false,changes:0,draftTimer:null,draftError:false,draftSavedVersion:-1,draftSavedFor:null,outlineTimer:null,pendingFiles:[],pendingLinks:[],mediaType:"pdf",relationData:null,relationFocus:null,relationController:null,relationVersion:0,relationTimer:0,searchController:null};
let syncWarning=null;
function syncState(){return {authenticated:state.authenticated,current:state.current,dirty:dirty()||Boolean(state.pendingFiles.length||state.pendingLinks.length),canCreate:Boolean(state.current&&state.editor&&($('#edit-title')?.value.trim()||!state.editor.isEmpty())),busy:state.saving||Boolean(state.tagSavingId),composing:state.editor?.isComposing(),draftError:state.draftError,draftCurrent:state.draftSavedFor===state.current&&state.draftSavedVersion===state.changes};}
const autosave=WorkmoireAutosave.create({getState:syncState,save:()=>saveDocument({automatic:true}),probe:probeSync,preserveDraft:writeDraft,onStatus:()=>{state.saveControls?.sync();updateSaveState();}});
async function probeSync(){try{const session=await api('/api/session',{signal:AbortSignal.timeout(5000),cache:'no-store'});return session.authenticated?{status:'saved'}:{status:'unauthorized',kind:'auth',retryable:false};}catch(error){return syncFailure(error);}}
function syncFailure(error){return {status:error.status===409?'conflict':error.status===401?'unauthorized':'error',retryable:!error.status||error.status>=500||error.status===429,kind:!error.status?'network':error.status>=500||error.status===429?'server':'validation',message:error.name==='TimeoutError'?'保存请求超时':error.message};}
function newCreationKey(){return [...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');}

const fields=["kind","title","summary","content","rich_content","tags","status","priority","due_date","entry_date","parent_id","pinned"];
const templates=[
  {key:"blank",name:"空白文档",caption:"直接记录内容，用标签组织文档",kind:"note",symbol:"document",title:"",tags:"",content:""},
  {key:"paper",name:"论文资料",caption:"上传 PDF，整理作者、领域与阅读笔记",kind:"paper",symbol:"book",title:"",tags:"论文",content:""}
];
function toast(message,error=false){const el=$("#toast");el.textContent=message;el.classList.toggle("is-error",error);el.classList.remove("is-hidden");clearTimeout(el.timer);el.timer=setTimeout(()=>el.classList.add("is-hidden"),error?6500:3200);}
async function api(path,options={}){
  const response=await fetch(path,{credentials:"same-origin",...options,headers:{...(options.body instanceof FormData?{}:{"Content-Type":"application/json"}),...options.headers}});
  const body=await response.json().catch(()=>({}));
  if(response.status===401&&state.authenticated){writeDraft();state.authenticated=false;$$('dialog[open]').forEach(d=>d.close());showAuthenticated(false);toast("登录已失效，请重新登录",true);}
  if(!response.ok){const error=new Error(body.error||"请求暂时失败，请重试");error.status=response.status;error.body=body;throw error;}
  return body;
}
const post=(path,payload)=>api(path,{method:"POST",body:JSON.stringify(payload)});
function showAuthenticated(value){$("#auth-view").classList.toggle("is-hidden",value);$("#app-view").classList.toggle("is-hidden",!value);}
function authMode(setup,token=false){state.setup=setup;$("#auth-title").textContent=setup?"创建账号":"登录 Workmoire";$("#auth-subtitle").textContent=setup?"创建用于访问文档和附件的唯一账号。":"使用已创建的账号登录。";$("#auth-submit").textContent=setup?"创建账号":"登录";$("#auth-confirm-row").classList.toggle("is-hidden",!setup);$("#auth-setup-token-row").classList.toggle("is-hidden",!setup||!token);$("#auth-confirm").required=setup;$("#auth-setup-token").required=setup&&token;$("#auth-password").autocomplete=setup?"new-password":"current-password";}
async function signedIn(username){
  state.authenticated=true;
  $("#account-name").textContent=username;
  $("#account-avatar").textContent=username.slice(0,1).toUpperCase();
  showAuthenticated(true);
  WorkmoireAbout.load(api);
  api("/api/assistant/status").then(result=>{
    if(!state.authenticated)return;
    state.assistant=result;
    const button=$("#assistant-content");
    if(button){button.disabled=!result.available;button.title=result.available?"让 Codex 整理这份文档":"当前未配置可用的 Codex";}
  }).catch(()=>{});
  await restoreLocation();
  refreshSidebar();
}
async function boot(){try{const s=await api("/api/session");if(s.authenticated)await signedIn(s.username);else{showAuthenticated(false);authMode(s.setup,s.setup_token_required);}}catch(error){showAuthenticated(false);$("#auth-error").textContent=error.message;}}
$("#auth-form").onsubmit=async event=>{event.preventDefault();const button=$("#auth-submit");$("#auth-error").textContent="";const password=$("#auth-password").value;if(state.setup&&password!==$("#auth-confirm").value){$("#auth-error").textContent="两次密码不一致";return;}button.disabled=true;try{const payload={username:$("#auth-username").value.trim(),password};if(state.setup)payload.setup_token=$("#auth-setup-token").value;const session=await post(state.setup?"/api/setup":"/api/login",payload);$("#auth-password").value="";$("#auth-confirm").value="";$("#auth-setup-token").value="";await signedIn(session.username);}catch(error){$("#auth-error").textContent=error.message;}finally{button.disabled=false;}};
function snapshot(item){return Object.fromEntries(fields.map(key=>[key,key==="pinned"?Boolean(item?.[key]):key==="parent_id"?(item?.[key]??null):key==="rich_content"?item?.[key]??null:item?.[key]??""]));}
function same(a,b){return JSON.stringify(snapshot(a))===JSON.stringify(snapshot(b));}
function metadata(){if(!state.current)return null;return {...state.current,title:$("#edit-title")?.value.trim()??state.current.title,summary:$("#edit-summary")?.value??state.current.summary,tags:state.current.tags,status:$("#edit-status")?.value??state.current.status,due_date:$("#edit-due")?.value??state.current.due_date,parent_id:$("#edit-parent")?.value?Number($("#edit-parent").value):null};}
function collect(){const item=metadata();return item?{...item,content:state.editor?.getValue()??item.content,rich_content:state.editor?.getNative()??item.rich_content??null}:null;}
function dirty(){if(!state.current||!state.editor)return false;const item=snapshot(metadata()),base=snapshot(state.baseline);return Boolean(!state.current.id&&state.current.creation_attempted)||fields.some(key=>!["content","rich_content"].includes(key)&&item[key]!==base[key])||state.editor.hasChanges();}
function draftKey(item=state.current){return item?"workmoire:draft:"+item.kind+":"+(item.id||"new"):null;}
function readDraft(item){try{return JSON.parse(localStorage.getItem(draftKey(item))||"null");}catch{return null;}}
function clearDraft(item){try{localStorage.removeItem(draftKey(item));state.draftError=false;state.draftSavedVersion=-1;state.draftSavedFor=null;}catch{}}
function writeDraft(){clearTimeout(state.draftTimer);if(!state.current||!state.editor)return;if(state.editor.isComposing()){state.draftTimer=setTimeout(writeDraft,500);return;}try{if(!dirty()&&!state.pendingFiles.length&&!state.pendingLinks.length){if(!state.current.id&&readDraft(state.current)?.creation_key&&readDraft(state.current).creation_key!==state.current.creation_key)return;clearDraft(state.current);return;}const draft=collect();localStorage.setItem(draftKey(draft),JSON.stringify({...draft,base_updated_at:state.current.updated_at||"",saved_at:new Date().toISOString(),pending_files:state.pendingFiles,pending_links:state.pendingLinks}));state.draftError=false;state.draftSavedVersion=state.changes;state.draftSavedFor=state.current;}catch{state.draftError=true;}updateSaveState();}
function changed(){state.changes++;autosave.changed();updateCatalogTitle();clearTimeout(state.draftTimer);state.draftTimer=setTimeout(writeDraft,800);updateSaveState();clearTimeout(state.outlineTimer);state.outlineTimer=setTimeout(updateWordCount,350);}
function canLeave(){if(state.editor?.isComposing()){toast("请先完成当前输入");return false;}writeDraft();if(state.saving){toast("正在保存，请稍候");return false;}if(dirty()&&state.draftError){toast("本机草稿写入失败，请先保存文档再切换页面",true);return false;}return !dirty()||window.confirm("还有未保存的修改，已保留在本机草稿。确定离开吗？");}
function destroyEditor(){readingPosition?.();readingPosition=null;detailsRequest?.abort();detailsRequest=null;revisionRequest?.abort();revisionRequest=null;autosave.documentChanged();state.saveControls?.destroy();state.saveControls=null;cancelAnimationFrame(state.focusLayoutFrame);state.focusLayoutFrame=0;const trigger=$("#bug-report-trigger");if(trigger?.closest(".editor-footer"))$("#app-view").append(trigger);clearTimeout(state.draftTimer);clearTimeout(state.outlineTimer);state.reader?.destroy();state.reader=null;state.toolbar?.destroy();state.toolbar=null;state.outline?.destroy();state.outline=null;state.editor?.destroy();state.editor=null;state.draftError=false;}
function resetCurrent(){abortDocumentRequest();if(state.relationTimer){clearTimeout(state.relationTimer);state.relationTimer=0;}state.relationController?.abort();state.relationController=null;state.relationVersion++;state.listController?.abort();state.listController=null;state.listVersion++;destroyEditor();state.current=null;state.baseline=null;state.pendingFiles=[];state.pendingLinks=[];state.focus=false;state.focusTools=false;document.body.classList.remove("focus-mode","has-document");}
function setPage(page,options={}){
  resetCurrent();
  state.page=page;
  state.query=options.query||"";
  state.tag=options.tag||"";
  state.untagged=Boolean(options.untagged);
  state.status=options.status||"";
  state.sort=options.sort||state.sort;
  state.items=[];
  state.total=0;
  state.cursor=null;
  state.selectedIds.clear();
  $("#page-heading").textContent=state.tag?"标签 · "+state.tag:pageNames[page];
  $$(".nav-item").forEach(el=>el.classList.toggle("is-active",el.dataset.page===page));
  setNavigation(false);
}
async function loadCatalogue(view=null){
  const root=$("#item-list");
  const loaded=Number.isInteger(view?.loaded)?Math.max(50,view.loaded):50;
  try{
    if(!await loadItems(false,Math.min(500,loaded)))return;
    renderList();
    while(root===$("#item-list")&&state.cursor&&state.items.length<loaded){
      if(!await loadItems(true,Math.min(500,loaded-state.items.length)))return;
      renderList();
    }
    if(root===$("#item-list")&&Number.isFinite(view?.offset)){
      const row=[...root.querySelectorAll("[data-result-row]")].find(node=>node.dataset.rowKey===view.id);
      if(row)root.scrollTop+=row.getBoundingClientRect().top-root.getBoundingClientRect().top-view.offset;
    }
  }catch(error){if(root===$("#item-list"))toast(error.message,true);}
}
async function goPage(page,force=false,options={}){
  if(!force&&!canLeave())return false;
  if(options.history!=="replace")rememberCatalogue();
  setPage(page,options);
  recordLocation(pagePaths[page],options.history);
  document.title="Workmoire";
  try{
    if(page==="relations")await renderRelations();
    else if(page==="trash")await renderTrash();
    else if(page==="files")await renderFiles();
    else{
      renderWorkspace();
      renderEditor();
      await loadCatalogue(options.catalogueView);
    }
  }catch(error){toast(error.message,true);}
  return true;
}
function renderWorkspace(){
  const paper=state.page==="papers";
  $("#page-content").innerHTML='<div class="document-workspace"><section class="document-list-panel"><div class="list-heading"><div><h1>'+(paper?"论文资料":"文档")+'</h1></div><button id="list-new" class="icon-button" title="'+(paper?"整理论文":"新建文档")+'" aria-label="'+(paper?"整理论文":"新建文档")+'">'+icon("plus")+'</button></div>'+(paper?'<button id="paper-quick-start" class="button paper-quick-start">'+icon("spark")+'上传 PDF 或链接</button>':"")+'<div class="list-search"><span>'+icon("search")+'</span><input id="list-search" type="search" placeholder="搜索这组文档…" aria-label="搜索当前文档"></div><div class="list-controls"><label class="select-all"><input type="checkbox" id="select-all" aria-label="选择当前列表全部文档"><span id="list-total">文档</span></label><select id="list-sort" aria-label="文档排序"><option value="updated">最近编辑</option><option value="title">按标题</option><option value="due">截止日期</option></select></div><div class="list-filter-row"><button id="tag-filter" class="list-filter-button">'+icon('tag')+'<span>标签</span>'+icon('chevron')+'</button><button id="clear-tag-filter" class="icon-button is-hidden" title="清除标签筛选" aria-label="清除标签筛选">'+icon('close')+'</button></div><div id="bulk-actions" class="bulk-actions is-hidden"><span id="bulk-count"></span><button id="bulk-done">标记完成</button><button id="bulk-trash" title="移入回收站">'+icon("trash")+'</button></div><div id="item-list" class="item-list"></div><div id="list-pagination" class="list-pagination"></div></section><section id="editor" class="editor-surface"></section></div>';
  $("#list-new").onclick=paper?openPaper:openTemplates;$("#paper-quick-start")?.addEventListener("click",openPaper);
  let timer;$("#list-search").oninput=event=>{const query=event.target.value;clearTimeout(timer);timer=setTimeout(async()=>{state.query=query;try{if(await loadItems())renderList();}catch(error){toast(error.message,true);}},180);};
  $("#list-search").value=state.query;
  $("#list-sort").onchange=async event=>{state.sort=event.target.value;if(await loadItems())renderList();};$("#list-sort").value=state.sort;
  $("#select-all").onchange=event=>{const ids=state.items.map(x=>x.id);if(event.target.checked){if(ids.length>100){toast("一次最多选择 100 份文档",true);event.target.checked=false;return;}ids.forEach(id=>state.selectedIds.add(id));}else state.selectedIds.clear();renderList();};
  $("#tag-filter").onclick=()=>openTags(state.page=== "papers"?"paper":"");$("#clear-tag-filter").onclick=()=>applyTagFilter("");renderTagFilter();
  $("#bulk-done").onclick=()=>bulkAction("status");$("#bulk-trash").onclick=()=>bulkAction("trash");
}
async function loadItems(append=false,limit=50){const version=++state.listVersion;state.listController?.abort();const controller=new AbortController();state.listController=controller;const params=new URLSearchParams({limit:String(limit),sort:state.sort});if(state.page==="papers")params.set("kind","paper");if(state.query)params.set("q",state.query);if(state.tag)params.set("tag",state.tag);if(state.untagged)params.set("untagged","1");if(state.status)params.set("status",state.status);if(append&&state.cursor)params.set("cursor",state.cursor);try{const data=await api("/api/items?"+params,{signal:controller.signal});if(version!==state.listVersion)return false;state.items=append?state.items.concat(data.items):data.items;state.total=data.total;state.cursor=data.next_cursor;if(!append)state.selectedIds.clear();return true;}catch(error){if(error.name==="AbortError")return false;throw error;}finally{if(state.listController===controller)state.listController=null;}}
function relative(value){if(!value)return "刚刚";const age=Date.now()-new Date(value);if(age<60000)return "刚刚";if(age<3600000)return Math.floor(age/60000)+" 分钟前";if(age<86400000)return Math.floor(age/3600000)+" 小时前";if(age<604800000)return Math.floor(age/86400000)+" 天前";return new Date(value).toLocaleDateString("zh-CN",{month:"short",day:"numeric"});}
function formatBytes(value){return value<1024?value+" B":value<1048576?(value/1024).toFixed(1)+" KB":(value/1048576).toFixed(1)+" MB";}
function plainPreview(item){return (item.summary||item.content_preview||"").replace(/[@#*_`\[\]>]/g,"").replace(/\s+/g," ").slice(0,90)||"暂无摘要或正文";}
function catalogTags(item){return WorkmoireTags.labels(item.tags,item.kind);}
function catalogRow(item,context=false){
  const rowKey=item.id||"draft",tags=catalogTags(item),title=item.title||"未命名文档",selected=state.current&&(state.current.id===item.id);
  return '<div class="document-row '+(selected?'is-selected ':'')+(context?'catalog-context-row':'')+'" data-row-key="'+rowKey+'" '+(!context?'data-result-row="true"':'')+'>'+(!context?'<label class="row-checkbox"><input type="checkbox" data-select="'+item.id+'" '+(state.selectedIds.has(item.id)?'checked':'')+' aria-label="选择 '+esc(title)+'"></label>':'')+
   (item.id?'<a class="document-open" data-open="'+item.id+'" href="'+documentPath(item.id)+'"'+(selected?' aria-current="page"':'')+'>':'<button class="document-open" data-open-draft>')+'<div class="document-row-title">'+icon(documentIcon(item.kind))+'<strong>'+esc(title)+'</strong></div><div class="document-row-summary"><p>'+esc(plainPreview(item))+'</p><time>'+(item.id?esc(relative(item.updated_at)):'未保存')+'</time></div>'+(item.id?'</a>':'</button>')+
   '<div class="row-actions"><button class="row-tags-button" data-manage-tags="'+rowKey+'" title="管理标签" aria-label="管理标签：'+esc(title)+'">'+icon('bookmark')+'</button><button class="pin-button '+(item.pinned?'is-pinned':'')+'" '+(item.id?'data-pin="'+item.id+'"':'disabled')+' title="'+(item.id?(item.pinned?'取消置顶':'置顶'):'保存后可置顶')+'" aria-label="'+(item.pinned?'取消置顶':'置顶')+'">'+icon('pin')+'</button></div>'+
   ((tags.length||item.task_total||item.status==='done')?'<div class="catalog-row-footer"><div class="catalog-row-tags">'+tags.slice(0,2).map(tag=>'<button class="catalog-tag bookmark-tag" data-tag-color="'+WorkmoireTags.color(tag)+'" data-filter-tag="'+esc(tag)+'" title="筛选标签：'+esc(tag)+'">'+esc(tag)+'</button>').join('')+(tags.length>2?'<button class="catalog-tags-more" data-manage-tags="'+rowKey+'" aria-label="查看全部 '+tags.length+' 个标签">+'+(tags.length-2)+'</button>':'')+'</div><div class="catalog-row-progress">'+(item.task_total?icon('task')+item.task_done+' / '+item.task_total:'')+(item.status==='done'?'<span>已完成</span>':'')+'</div></div>':'')+'</div>';
}
function updateCatalogTitle(){if(!state.current)return;const row=$('[data-row-key="'+(state.current.id||'draft')+'"]');if(row){const title=$("#edit-title")?.value||state.current.title||"未命名文档";row.querySelector('.document-row-title strong').textContent=title;row.querySelector('.row-tags-button').setAttribute('aria-label','管理标签：'+title);}}
function renderList(){
  const root=$("#item-list");if(!root)return;
  $("#list-total").textContent=state.total+" 份文档";
  const current=state.current?{...state.current,...(state.editor?metadata():{}),content_preview:state.current.summary||state.items.find(item=>item.id===state.current.id)?.content_preview||"点击继续编辑"}:null;
  const rows=state.items.map(item=>current?.id===item.id?{...item,...current}:item),context=current&&!rows.some(item=>item.id===current.id)?current:null;
  const lookup=new Map([...rows,...(context?[context]:[])].map(item=>[String(item.id||'draft'),item]));
  root.innerHTML=(context?'<div class="catalog-context-label">'+(context.id?'当前打开 · 不在本页列表中':'新文档草稿')+'</div>'+catalogRow(context,true)+(rows.length?'<div class="catalog-context-label">'+(state.tag||state.query||state.untagged?'筛选结果':'已保存的文档')+'</div>':''):'')+(rows.length?rows.map(item=>catalogRow(item)).join(''):context?'':'<div class="list-empty">'+icon('document')+'<strong>'+((state.query||state.tag||state.untagged)?'没有匹配的文档':'暂无文档')+'</strong><p>'+((state.tag||state.untagged)?'更换标签或清除筛选查看其他文档。':state.query?'尝试其他关键词。':state.page==='papers'?'点击“上传 PDF 或链接”添加论文。':'点击“新建文档”创建。')+'</p></div>');
  root.querySelectorAll('[data-open]').forEach(link=>link.onclick=event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    openDocument(link.dataset.open);
  });
  root.querySelector('[data-open-draft]')?.addEventListener('click',()=>{document.body.classList.add('has-document');dockBugReport();});
  root.querySelectorAll('[data-filter-tag]').forEach(button=>button.onclick=()=>applyTagFilter(button.dataset.filterTag));
  root.querySelectorAll('[data-manage-tags]').forEach(button=>button.onclick=()=>openRowTags(lookup.get(button.dataset.manageTags),button));
  root.querySelectorAll('[data-select]').forEach(input=>input.onchange=()=>{const id=Number(input.dataset.select);if(input.checked&&state.selectedIds.size>=100){input.checked=false;toast('一次最多选择 100 份文档',true);return;}if(input.checked)state.selectedIds.add(id);else state.selectedIds.delete(id);renderSelection();});
  root.querySelectorAll('[data-pin]').forEach(button=>button.onclick=async()=>{const item=lookup.get(button.dataset.pin);if(state.current?.id===item.id&&dirty()){toast('请先保存当前修改');return;}try{const result=await post('/api/items/'+item.id+'/pin',{pinned:!item.pinned});if(state.current?.id===item.id){state.current.pinned=result.item.pinned;state.current.updated_at=result.item.updated_at;state.baseline=snapshot(result.item);}if(await loadItems())renderList();}catch(error){toast(error.message,true);}});
  $("#list-pagination").innerHTML=state.cursor?'<button id="load-more" class="quiet-button">加载更多文档</button>':'';$("#load-more")?.addEventListener('click',async event=>{event.currentTarget.disabled=true;try{if(await loadItems(true))renderList();}catch(error){toast(error.message,true);}});renderSelection();
}
function rebaseTagDraft(before,after){
  const draft=readDraft(before);if(!draft||String(draft.base_updated_at||'')!==String(before.updated_at||''))return;
  try{localStorage.setItem(draftKey(before),JSON.stringify({...draft,tags:after.tags,base_updated_at:after.updated_at}));}catch{toast('标签已保存，本机草稿仍保留旧版本，可在打开文档后复制合并',true);}
}
function acceptTagUpdate(before,after){
  rebaseTagDraft(before,after);
  if(state.current?.id===before.id&&state.current.updated_at===before.updated_at){state.current.tags=after.tags;state.current.tags_list=after.tags_list;state.current.updated_at=after.updated_at;state.baseline.tags=after.tags;updateSaveState();if(dirty())writeDraft();}
}
async function refreshTagCatalogue(){if(!$("#item-list"))return;try{if(await loadItems())renderList();refreshSidebar();}catch{toast('标签已保存，列表暂时无法刷新，请稍后重试',true);}}
async function executeTagOperation(plan){
  if(state.saving||state.tagSavingId)throw new Error('文档正在保存，请稍后再操作标签');
  state.tagSavingId=state.current?.id||null;
  try{
    const result=await post('/api/tags/'+(plan.action==='delete'?'delete':'rename'),plan);
    for(const update of result.updates||[])acceptTagUpdate(update.before,update.after);
    if(state.current&&!state.current.id){const tags=WorkmoireTags.labels(state.current.tags,state.current.kind).flatMap(tag=>tag!==result.source?[tag]:result.action==='delete'?[]:[result.target]);state.current.tags=[...new Set(tags)].join(',');changed();writeDraft();}
    if(state.tag===result.source)state.tag=result.action==='delete'?'':result.target;
    await refreshTagCatalogue();return result;
  }finally{state.tagSavingId=null;}
}
async function openRowTags(row,anchor){
  if(!row||state.tagDialogOpen)return;if(state.saving&&state.current?.id===row.id){toast("正文正在保存，请稍候");return;}
  state.tagDialogOpen=true;let item;try{item=row.id&&state.current?.id!==row.id?(await api('/api/items/'+row.id)).item:{...row,tags:state.current?.id===row.id?state.current.tags:row.tags};}catch(error){state.tagDialogOpen=false;toast(error.message,true);return;}
  const draftTarget=!item.id?state.current:null;
  WorkmoireTags.edit({anchor,item,request:api,post,onExecute:executeTagOperation,onClose:()=>{state.tagDialogOpen=false;document.querySelector('[data-row-key="'+(item.id||'draft')+'"] .row-tags-button')?.focus();},
   async onApply(tags,base=item){
    if(!item.id){if(state.current!==draftTarget)throw new Error('文档已切换，请重新打开标签');if(state.current.tags!==tags){state.current.tags=tags;changed();writeDraft();renderList();}return {tags:state.current.tags,kind:state.current.kind};}
    if(state.saving&&state.current?.id===item.id)throw new Error('正文正在保存，请稍后再操作标签');
    state.tagSavingId=item.id;
    try{const result=(await post('/api/items/'+item.id+'/tags',{tags,base_updated_at:base.updated_at})).item;acceptTagUpdate(base,result);Object.assign(item,result);await refreshTagCatalogue();return result;}
    finally{state.tagSavingId=null;}
   }
  });
}

function renderSelection(){const count=state.selectedIds.size;$("#bulk-actions")?.classList.toggle("is-hidden",!count);if($("#bulk-count"))$("#bulk-count").textContent="已选 "+count;const all=$("#select-all");if(all){all.checked=Boolean(state.items.length&&state.items.every(x=>state.selectedIds.has(x.id)));all.indeterminate=!all.checked&&count>0;}}
async function bulkAction(action){if(!canLeave())return;const ids=[...state.selectedIds];if(!ids.length)return;if(action==="trash"&&!window.confirm("将选中的 "+ids.length+" 份文档移入回收站？"))return;try{await post("/api/items/bulk",{ids,action,status:"done"});if(state.current&&ids.includes(state.current.id)){if(action==="trash"){resetCurrent();recordLocation(pagePaths[state.page],"replace");document.title="Workmoire";}else{const data=await api("/api/items/"+state.current.id);state.current=data.item;state.baseline=snapshot(data.item);}renderEditor();}if(await loadItems())renderList();refreshSidebar();toast(action==="trash"?"已移入回收站":"已标记完成");}catch(error){toast(error.message,true);}}
async function openDocument(id,force=false,options={}){
  if(!force&&String(id)===String(state.current?.id)){
    rememberCatalogue();
    recordLocation(documentPath(id));
    document.title=($("#edit-title")?.value||state.current.title||"未命名文档")+" · Workmoire";
    document.body.classList.add("has-document");
    dockBugReport();
    return;
  }
  if(!force&&!canLeave())return;
  abortDocumentRequest();
  const controller=new AbortController();
  const origin=state.current,changes=state.changes,showStatus=options.direct&&!origin;
  if(showStatus){
    setPage(options.page||"documents",options.filters);
    renderWorkspace();
    routeStatus("正在打开文档",id);
  }
  documentRequest=controller;
  try{
    const [{item}]=await Promise.all([
      api("/api/items/"+encodeURIComponent(id),{signal:controller.signal}),loadEditor()
    ]);
    if(documentRequest!==controller||!state.authenticated)return;
    if(origin&&origin===state.current&&(changes!==state.changes||state.saving||state.editor?.isComposing())&&!canLeave()){
      if(options.direct&&activeEntry)history.replaceState({workmoire:activeEntry},"",activeEntry.path);
      return;
    }
    const catalogueOpen=["documents","papers"].includes(state.page)&&Boolean($("#item-list"));
    const page=options.page||(catalogueOpen&&!showStatus?state.page:item.kind==="paper"?"papers":"documents");
    const rebuild=!catalogueOpen||showStatus||page!==state.page||
      options.filters&&Object.keys(catalogueFilters()).some(key=>options.filters[key]!==state[key]);
    if(!options.direct)rememberCatalogue();
    if(rebuild){
      setPage(page,options.filters);
      renderWorkspace();
    }
    documentRequest=null;
    state.current=item;
    state.baseline=snapshot(item);
    state.pendingFiles=[];
    state.pendingLinks=[];
    state.changes=0;
    recordLocation(documentPath(id),options.history);
    document.title=(item.title||"未命名文档")+" · Workmoire";
    renderEditor();
    renderList();
    if(rebuild)loadCatalogue(options.catalogueView);
  }catch(error){
    if(documentRequest!==controller||error.name==="AbortError"||!state.authenticated)return;
    if(options.direct){
      setPage(options.page||"documents",options.filters);
      renderWorkspace();
      recordLocation(documentPath(id),"replace");
      document.title="文档不可用 · Workmoire";
      routeStatus(error.status===404?"文档不存在或已移入回收站":"暂时无法打开文档",id,error.status!==404);
      loadCatalogue();
    }else toast(error.message,true);
  }finally{if(documentRequest===controller)documentRequest=null;}
}
function showCatalogue(){
  writeDraft();
  rememberCatalogue();
  recordLocation(pagePaths[state.page]);
  document.title="Workmoire";
  document.body.classList.remove("has-document");
  dockBugReport();
  renderList();
}
function openTemplates(){if(!state.authenticated)return;setNavigation(false);$("#template-grid").innerHTML=templates.map(t=>'<button class="template-card" data-template="'+t.key+'"><span class="template-symbol">'+icon(t.symbol)+'</span><strong>'+t.name+'</strong><span>'+t.caption+'</span></button>').join("");$("#template-dialog").showModal();$$("[data-template]").forEach(button=>button.onclick=()=>{if(button.dataset.template==="paper"){$("#template-dialog").close();openPaper();}else newDocument(button.dataset.template);});}
async function newDocument(templateKey="blank",overrides={},leaveConfirmed=false){
  if(!leaveConfirmed&&!canLeave())return false;
  const origin=state.current,pageBefore=state.page;
  try{await loadEditor();}catch(error){toast(error.message,true);return false;}
  if(!state.authenticated||state.current!==origin||state.page!==pageBefore)return false;
  const template=templates.find(t=>t.key===templateKey)||templates[0];const page=template.kind==="paper"?"papers":"documents";$("#template-dialog").close();if(!["documents","papers"].includes(state.page)||state.page!==page)await goPage(page,true);else writeDraft();abortDocumentRequest();recordLocation(pagePaths[page]);document.title="新文档 · Workmoire";destroyEditor();state.current={id:null,kind:template.kind,title:template.title,content:template.content,tags:template.tags,summary:"",status:"inbox",priority:2,pinned:false,parent_id:null,due_date:"",entry_date:"",updated_at:"",...overrides,creation_key:newCreationKey()};if(state.current.kind!=="paper")state.current.kind="note";state.current.tags=WorkmoireTags.labels(state.current.tags,state.current.kind).join(",");state.baseline=snapshot({...state.current,title:"",content:"",tags:""});state.pendingFiles=[];state.pendingLinks=[];state.changes=0;state.mode="write";renderList();renderEditor(true);changed();return true;}
function editorTools(){
  const tool=(command,label,name)=>'<button type="button" data-command="'+command+'" data-tooltip="'+label+'" aria-label="'+label+'">'+icon(name)+'</button>';
  const option=(command,label,name)=>'<button type="button" data-command="'+command+'" data-tooltip="'+label+'" aria-label="'+label+'">'+icon(name)+'<span>'+label+'</span></button>';
  const colors=[['#252a34','墨黑'],['#646d7a','灰色'],['#b42318','红色'],['#b65c14','橙色'],['#8a6200','棕黄'],['#28684a','绿色'],['#315db6','蓝色'],['#7250a3','紫色'],['#ab3b72','玫红']];
  return '<div id="editor-toolbar" class="editor-toolbar" role="toolbar" aria-label="文档编辑工具"><div class="toolbar-row toolbar-primary">'+
    '<label class="body-font-control"><span>字体</span><select id="body-font" aria-label="整篇正文字体" data-tooltip="正文字体 · 应用于整篇文档"><option value="sans">Noto Sans SC · 中文黑体</option><option value="serif">Noto Serif SC · 中文宋体</option><option value="inter">Inter · 英文界面</option><option value="atkinson">Atkinson Hyperlegible Next</option><option value="source-serif">Source Serif 4</option><option value="system">系统默认</option><option value="mono">Maple Mono · 代码</option></select></label>'+
    '<select id="line-height" aria-label="整篇文档行间距" data-tooltip="整篇文档行间距 · 应用于所有正文段落和标题"><option value="default">行间距</option><option value="1">紧凑 1.0</option><option value="1.15">标准 1.15</option><option value="1.5">宽松 1.5</option><option value="1.75">论文 1.75</option><option value="2">双倍 2.0</option></select>'+
    '<select id="heading-tool" data-tooltip="段落样式 · 正文或标题" aria-label="段落样式"><option value="0">正文</option>'+[1,2,3,4,5,6].map(level=>'<option value="'+level+'">标题 '+level+'</option>').join('')+'</select><span class="toolbar-divider"></span>'+
    tool('bold','加粗 · Ctrl/⌘ B','bold')+tool('italic','斜体 · Ctrl/⌘ I','italic')+tool('underline','下划线 · Ctrl/⌘ U','underline')+tool('strike','删除线','strike')+tool('inline-code','行内代码','code')+tool('highlight','文字高亮','highlight')+
    '<details class="insert-menu text-color-menu"><summary data-tooltip="文字颜色 · 作用于选中文字" aria-label="文字颜色"><span class="text-color-glyph" aria-hidden="true">A</span>'+icon('chevron')+'</summary><div class="insert-options color-options"><div class="color-heading">文字颜色</div><button type="button" id="reset-text-color" data-text-color="">'+icon('clear')+'默认颜色</button><div class="color-swatches">'+colors.map(([value,label])=>'<button type="button" data-text-color="'+value+'" aria-label="'+label+'文字" data-tooltip="'+label+'文字" style="--swatch:'+value+'"><span aria-hidden="true">A</span></button>').join('')+'</div><label class="custom-text-color"><span>自定义颜色</span><input id="text-color" type="color" value="#252a34" aria-label="自定义文字颜色" data-tooltip="自定义文字颜色"></label></div></details>'+
    tool('clear-format','清除文字格式','clear')+'</div><div class="toolbar-row toolbar-secondary-row">'+
    tool('list','无序列表','list')+tool('ordered-list','有序列表','ordered')+tool('task','待办清单 · Ctrl/⌘ Shift X','task')+tool('quote','引用','quote')+'<span class="toolbar-divider"></span>'+
    tool('align-left','左对齐','align-left')+tool('align-center','居中对齐','align-center')+tool('align-right','右对齐','align-right')+tool('link','网页链接 · Ctrl/⌘ K','link')+'<span class="toolbar-divider"></span>'+
    '<details class="insert-menu block-insert-menu"><summary data-tooltip="插入内容块" aria-label="插入内容块">插入 '+icon('chevron')+'</summary><div class="insert-options">'+
    option('formula','块级公式','formula')+option('inline-math','行内公式','variable')+option('pdf','PDF 阅读器','book')+option('image','图片','image')+option('code','代码块','code')+option('table','表格','table')+option('document-link','文档链接','relations')+option('symbols','常用符号','symbols')+option('divider','分隔线','minus')+'</div></details>'+
    '<details class="insert-menu format-menu"><summary data-tooltip="更多格式 · 上下标与缩进" aria-label="更多格式">更多 '+icon('chevron')+'</summary><div class="insert-options">'+option('subscript','下标','subscript')+option('superscript','上标','superscript')+option('indent','增加缩进 · Tab','indent')+option('outdent','减少缩进 · Shift Tab','outdent')+'</div></details>'+
    '<span class="toolbar-space"></span>'+tool('undo','撤销 · Ctrl/⌘ Z','undo')+tool('redo','重做 · Ctrl/⌘ Shift Z','redo')+'</div></div>'+
    '<div id="table-toolbar" class="table-toolbar is-hidden" role="toolbar" aria-label="表格操作"><span>表格</span><button type="button" data-command="equal-columns" data-tooltip="每列等宽 · 均分整张表格的列宽">每列等宽</button><button type="button" data-command="table-fixed-width" role="switch" aria-label="固定宽度" aria-checked="true" data-tooltip="固定宽度 · 适应正文；关闭后可横向滚动"><span class="table-width-check" aria-hidden="true">'+icon("check")+'</span>固定宽度</button><span class="table-tools-separator" aria-hidden="true"></span>'+[['row-before','上方插行'],['row-after','下方插行'],['column-before','左侧插列'],['column-after','右侧插列'],['delete-row','删除行'],['delete-column','删除列'],['table-header','切换表头'],['merge-cells','合并单元格'],['split-cell','拆分单元格'],['delete-table','删除表格']].map(([command,label])=>'<button type="button" data-command="'+command+'" data-tooltip="'+label+'">'+label+'</button>').join('')+'</div>';
}

function renderEditor(focus=false){
  const root=$("#editor");if(!root)return;destroyEditor();
  document.body.classList.toggle("has-document",Boolean(state.current));
  if(!state.current){root.innerHTML='<div class="editor-welcome"><div class="welcome-symbol">'+icon(state.page==="papers"?"book":"document")+'</div><h2>'+(state.page==="papers"?"添加论文资料":"打开或新建文档")+'</h2><p>'+(state.page==="papers"?"上传 PDF 或提供论文链接，确认文件后创建资料。":"从左侧列表打开文档，或新建文档。支持富文本、公式、图片和 PDF。")+'</p><button id="welcome-new" class="button primary">'+icon("plus")+(state.page==="papers"?"添加论文":"新建文档")+'</button></div>';$("#welcome-new").onclick=state.page==="papers"?openPaper:openTemplates;return;}
  const item=state.current,draft=readDraft(item),hasDraft=Boolean(draft),matching=hasDraft&&String(draft.base_updated_at||"")===String(item.updated_at||"");
  root.innerHTML='<div class="document-editor"><header class="document-topline"><button id="back-to-list" class="quiet-button mobile-only">'+icon("back")+'文档</button><div class="focus-title-slot"></div><div class="focus-left-controls"></div><div class="document-location">'+icon(documentIcon(item.kind))+'<span>'+esc(kindNames[item.kind])+'</span><span class="quiet">/</span><span id="save-state" class="save-state" role="status"></span></div><div class="document-actions"><div class="focus-view-controls"></div><button id="focus-tools-toggle" class="quiet-button focus-tools-toggle" type="button" aria-label="展开编辑工具栏" aria-expanded="false" aria-controls="editor-toolbar" data-tooltip="展开编辑工具栏">'+icon("toolbar")+'<span>工具栏</span></button><button id="paper-desk-toggle" type="button" class="quiet-button paper-desk-toggle" aria-label="打开论文阅读台" aria-pressed="false" hidden>'+icon('split')+'<span>阅读台</span></button><button id="assistant-content" class="icon-button" title="让 Codex 整理这份文档" aria-label="整理文档">'+icon("spark")+'</button><button id="focus-mode" class="icon-button" title="专注模式" aria-label="切换专注模式" aria-pressed="false">'+icon("expand")+'</button><button id="inspector-toggle" class="icon-button" title="文档信息与关联" aria-label="文档信息与关联" aria-expanded="'+state.inspector+'">'+icon("panel")+'</button><button id="share-document" class="button secondary small" title="分享文档">'+icon("share")+'分享</button><button id="save-content" class="button primary small">保存 <kbd>⌘ S</kbd></button></div></header><div id="draft-notice" class="draft-notice '+(!hasDraft?"is-hidden":"")+'">'+(hasDraft?(matching?'<span>这份文档有本机未保存的草稿。</span><button id="restore-draft">恢复草稿</button>':'<span>本机留有一份旧版本草稿，复制后可手动合并。</span><button id="copy-stale-draft">复制旧草稿</button>')+'<button id="dismiss-draft" aria-label="忽略草稿">'+icon("close")+'</button>':"")+'</div><div id="conflict-notice" class="draft-notice is-hidden"></div><div class="document-content-layout"><div class="writing-area"><div class="document-title-block"><textarea id="edit-title" class="editor-title" rows="1" maxlength="200" placeholder="未命名文档" aria-label="文档标题">'+esc(item.title)+'</textarea><div class="document-subline"><span id="document-word-count"></span><span>·</span><span>'+(item.updated_at?"编辑于 "+relative(item.updated_at):"尚未保存")+'</span><button id="outline-toggle" class="outline-toggle" type="button" aria-label="展开文档目录" aria-controls="document-outline" aria-expanded="false" hidden>'+icon('list')+'目录</button><select id="document-width" aria-label="正文宽度" title="正文宽度"><option value="standard">标准</option><option value="wide">宽栏</option><option value="full">铺满</option></select><div class="view-modes" aria-label="编辑视图"><button data-mode="write">'+icon("write")+'编辑</button><button data-mode="read">'+icon("read")+'阅读</button></div></div></div>'+editorTools()+'<div class="document-body"><div id="rich-editor" class="rich-editor-shell"></div><aside id="document-outline" class="outline-rail"></aside></div><footer class="editor-footer"><button id="document-link-button" class="quiet-button">'+icon("relations")+'链接文档</button></footer></div><aside id="doc-inspector" class="doc-inspector '+(!state.inspector?"is-hidden":"")+'"><div class="inspector-heading"><strong>文档信息</strong><button id="inspector-close" class="icon-button" aria-label="关闭文档信息">'+icon("close")+'</button></div><label class="field"><span>一句话摘要</span><textarea id="edit-summary" rows="3" maxlength="500" placeholder="输入文档摘要（最多 500 字）">'+esc(item.summary)+'</textarea></label><details class="inspector-details"><summary>状态与安排</summary><label class="field"><span>状态</span><select id="edit-status">'+Object.entries(statusNames).map(([v,n])=>'<option value="'+v+'" '+(item.status===v?"selected":"")+'>'+n+'</option>').join("")+'</select></label><label class="field"><span>截止日期</span><input id="edit-due" type="date" value="'+esc(item.due_date)+'"></label><label class="field"><span>上级文档</span><select id="edit-parent"><option value="">无上级文档</option>'+(item.parent_id?'<option selected value="'+item.parent_id+'">已关联上级文档</option>':"")+'</select></label></details><section class="inspector-section"><div class="section-label">关联文档 <button id="add-relation" title="链接文档" aria-label="链接文档">'+icon("plus")+'</button></div><div id="document-relations" class="document-relations"></div></section><section class="inspector-section"><div class="section-label">附件 <button id="add-attachment" title="上传附件" aria-label="上传附件">'+icon("plus")+'</button></div><div id="document-assets" class="document-assets"></div></section><details class="inspector-details"><summary>历史版本</summary><div id="document-history" class="document-history"></div></details><div class="inspector-bottom"><button id="export-markdown" class="quiet-button">导出 Markdown</button><button id="duplicate-document" class="quiet-button">另存副本</button><button id="delete-document" class="quiet-button danger">移入回收站</button></div></aside></div></div>';
  state.editor=WorkmoireEditor.mount($("#rich-editor"),{content:item.content,richContent:item.rich_content,baseline:state.baseline,onChange:changed,onSelection:syncEditorTools,command:editorCommand,upload:uploadAsset,openDocument,openPDF:citation=>state.reader?.openCitation(citation),copy:copyText,editable:state.mode!=="read"});$("#edit-title").oninput=()=>{fitTitle();changed();};$("#edit-title").onblur=event=>{if(state.focus)event.currentTarget.scrollLeft=0;};$("#edit-title").onkeydown=event=>{if(event.key==="Enter"){event.preventDefault();state.editor.focus();}};fitTitle();
  ["edit-summary","edit-status","edit-due","edit-parent"].forEach(id=>$("#"+id).oninput=changed);
  $("#share-document").onclick=openDocumentShare;$("#save-content").onclick=saveDocument;$("#inspector-toggle").onclick=toggleInspector;$("#inspector-close").onclick=toggleInspector;$("#focus-mode").onmousedown=event=>{if(document.activeElement!==$("#edit-title"))event.preventDefault();};$("#focus-mode").onclick=()=>setFocusMode(!state.focus);
  $("#document-width").onchange=changeDocumentWidth;
  $("#focus-tools-toggle").onmousedown=event=>event.preventDefault();$("#focus-tools-toggle").onclick=()=>{const anchor=focusScrollAnchor();state.focusTools=!state.focusTools;syncFocusLayout();syncEditorTools();restoreFocusAnchor(anchor);};
  $("#assistant-content").onclick=openAssistant;$("#assistant-content").disabled=!state.assistant?.available;$("#assistant-content").title=state.assistant?.available?"让 Codex 整理这份文档":"当前未配置可用的 Codex";
  $("#export-markdown").onclick=exportMarkdown;
  $("#delete-document").onclick=deleteDocument;$("#duplicate-document").onclick=()=>{const item=collect();newDocument(item.kind==="paper"?"paper":"blank",{...snapshot(item),id:null,title:(item.title||"未命名文档")+" · 副本",parent_id:null,pinned:false});};
  $("#document-link-button").onclick=openLinkPicker;$("#add-relation").onclick=openLinkPicker;$("#add-attachment").onclick=()=>chooseAsset("any");$("#back-to-list").onclick=showCatalogue;
  root.querySelectorAll("[data-command]").forEach(button=>button.onclick=()=>{root.querySelectorAll(".insert-menu").forEach(menu=>menu.open=false);editorCommand(button.dataset.command);});
  root.querySelectorAll(".insert-menu").forEach(menu=>menu.ontoggle=()=>{if(menu.open)root.querySelectorAll(".insert-menu[open]").forEach(other=>{if(other!==menu)other.open=false;});positionInsertMenu(menu);});
  root.querySelectorAll("[data-command]").forEach(button=>button.addEventListener("mousedown",event=>event.preventDefault()));
  root.querySelector('.editor-toolbar').onscroll=()=>{const bounds=root.querySelector('.editor-toolbar').getBoundingClientRect();root.querySelectorAll('.insert-menu[open]').forEach(menu=>{const anchor=menu.querySelector('summary').getBoundingClientRect();if(anchor.right<bounds.left||anchor.left>bounds.right)menu.open=false;else positionInsertMenu(menu);});};
  state.toolbar=WorkmoireToolbar.mount(root,state.editor);
  $("#heading-tool").onchange=event=>state.editor.setHeading(Number(event.target.value));
  root.querySelectorAll(".view-modes [data-mode]").forEach(button=>button.onclick=()=>setMode(button.dataset.mode));
  $("#restore-draft")?.addEventListener("click",()=>{const fresh=readDraft(state.current);if(!fresh||String(fresh.base_updated_at||"")!==String(state.current.updated_at||"")){toast("草稿版本已变化，请重新打开文档",true);return;}const updated=state.current.updated_at;Object.assign(state.current,fresh,{updated_at:updated});state.pendingFiles=fresh.pending_files||[];state.pendingLinks=fresh.pending_links||[];clearDraft(state.current);renderEditor();changed();});
  $("#copy-stale-draft")?.addEventListener("click",()=>copyText((draft.title?"# "+draft.title+"\n\n":"")+(draft.content||"")));$("#dismiss-draft")?.addEventListener("click",()=>{clearDraft(state.current);$("#draft-notice").classList.add("is-hidden");});
  root.onpaste=event=>{if(!event.defaultPrevented&&!event.target.closest(".rich-document"))pasteAsset(event);};root.ondragover=event=>{if(event.dataTransfer.types.includes("Files"))event.preventDefault();};root.ondrop=event=>{if(!event.defaultPrevented&&event.dataTransfer.files.length){event.preventDefault();uploadAsset(event.dataTransfer.files[0]);}};
  state.outline=WorkmoireOutline.create({editor:state.editor,body:root.querySelector(".document-body"),rail:$("#document-outline"),toggle:$("#outline-toggle")});
  setMode(state.mode);updateSaveState();updateWordCount();syncEditorTools();if(state.inspector)loadDocumentDetails();dockBugReport();
  state.reader=WorkmoirePaperDesk.create({root:root.querySelector(".document-editor"),editor:state.editor,getItem:()=>state.current,toggle:$("#paper-desk-toggle"),getFocus:()=>state.focus,setFocus:setFocusMode,setWrite:()=>setMode("write"),copy:copyText,notify:toast,save:saveDocument,capture:uploadPDFCapture});
  state.saveControls=WorkmoireAutosave.mount({root:root.querySelector(".document-editor"),controller:autosave,save:saveDocument});
  if(focus){$("#edit-title").focus();}else state.editor.measure();
  readingPosition=trackReadingPosition(item,state.editor,root.querySelector(".document-editor"));
}
function dockBugReport(){const trigger=$("#bug-report-trigger"),footer=$("#editor .editor-footer"),target=footer&&(innerWidth>760||document.body.classList.contains("has-document"))?footer:$("#app-view");if(trigger&&target&&trigger.parentElement!==target)target.append(trigger);}
function positionInsertMenu(menu=$(".insert-menu")){
  if(!menu?.open)return;
  const options=menu.querySelector(".insert-options"),anchor=menu.querySelector('summary').getBoundingClientRect(),surface=$("#editor").getBoundingClientRect();
  const leftEdge=Math.max(8,surface.left+8),rightEdge=Math.min(innerWidth-8,surface.right-8);
  options.style.maxWidth=Math.max(120,rightEdge-leftEdge)+"px";
  const below=Math.min(innerHeight,surface.bottom)-anchor.bottom-12,above=anchor.top-Math.max(0,surface.top)-12,flip=below<230&&above>below;
  const maxHeight=Math.max(60,Math.min(innerHeight-16,flip?above:below)),width=options.offsetWidth||187;
  const left=Math.max(8,Math.min(Math.max(leftEdge,anchor.left),innerWidth-width-8)),height=Math.min(options.scrollHeight,maxHeight);
  Object.assign(options.style,{left:left+"px",right:"auto",top:Math.max(8,Math.min(innerHeight-height-8,flip?anchor.top-height-7:anchor.bottom+7))+"px",bottom:"auto",maxHeight:maxHeight+"px"});
}
function fitTitle(){const title=$("#edit-title");if(!title)return;title.wrap=state.focus?"off":"soft";if(state.focus){title.style.height="24px";title.title=title.value||"未命名文档";}else{title.removeAttribute("title");title.style.height="auto";title.style.height=title.scrollHeight+"px";title.scrollLeft=0;}}
function focusScrollAnchor(){const scroll=$("#rich-editor .rich-editor-scroll"),doc=$("#rich-editor .rich-document");if(!scroll||!doc)return null;const top=scroll.getBoundingClientRect().top,node=[...doc.children].find(el=>el.getBoundingClientRect().bottom>top+1);return node?{scroll,node,offset:node.getBoundingClientRect().top-top}:null;}
function restoreFocusAnchor(anchor){cancelAnimationFrame(state.focusLayoutFrame);state.focusLayoutFrame=requestAnimationFrame(()=>{state.focusLayoutFrame=0;if(anchor?.node.isConnected&&anchor.scroll.isConnected)anchor.scroll.scrollTop+=anchor.node.getBoundingClientRect().top-anchor.scroll.getBoundingClientRect().top-anchor.offset;const editor=state.editor?.tiptap;if(editor&&!editor.isDestroyed&&!editor.view.composing)editor.view.dispatch(editor.state.tr.setMeta('bubbleMenu','updatePosition'));state.editor?.measure();});}
function trackReadingPosition(item,editor,root){
  const key="workmoire:document-reading-positions";
  const scroll=root.querySelector(".rich-editor-scroll"),doc=editor.view.dom;
  const load=()=>{
    try{
      const value=JSON.parse(sessionStorage.getItem(key)||"[]");
      return Array.isArray(value)?value:[];
    }catch{return [];}
  };
  const saved=item.id&&load().find(entry=>entry?.id===item.id&&entry.revision===item.updated_at);
  const frame=saved&&requestAnimationFrame(()=>{
    if(!root.isConnected||root.classList.contains("paper-desk")||scroll.scrollTop)return;
    const node=doc.children[saved.block];
    if(node&&Number.isFinite(saved.offset)){
      scroll.scrollTop+=node.getBoundingClientRect().top-scroll.getBoundingClientRect().top-saved.offset;
    }
    const {anchor,head}=saved;
    const size=editor.tiptap.state.doc.content.size;
    if(editor.tiptap.isEditable&&[anchor,head].every(pos=>Number.isInteger(pos)&&pos>0&&pos<=size)){
      editor.tiptap.commands.setTextSelection({from:anchor,to:head});
    }
  });
  const remember=()=>{
    if(!item.id||editor.hasChanges()||editor.isComposing()||root.classList.contains("paper-desk"))return;
    if(!scroll.getClientRects().length)return;
    const top=scroll.getBoundingClientRect().top;
    const block=[...doc.children].findIndex(node=>node.getBoundingClientRect().bottom>top+1);
    if(block<0)return;
    const selection=editor.tiptap.state.selection.toJSON();
    const entry={id:item.id,revision:item.updated_at,block,offset:doc.children[block].getBoundingClientRect().top-top};
    if(selection.type==="text"){entry.anchor=selection.anchor;entry.head=selection.head;}
    try{
      sessionStorage.setItem(key,JSON.stringify([entry,...load().filter(prior=>prior?.id!==item.id)].slice(0,40)));
    }catch{}
  };
  window.addEventListener("pagehide",remember);
  return ()=>{
    if(frame)cancelAnimationFrame(frame);
    remember();
    window.removeEventListener("pagehide",remember);
  };
}
const documentWidths=["standard","wide","full"];
function widthPreference(){
  const mode=state.focus?"focus":"normal";
  const fallback=state.focus?"wide":"standard";
  try{
    const value=localStorage.getItem("workmoire:document-width:"+mode);
    return documentWidths.includes(value)?value:fallback;
  }catch{return fallback;}
}
function changeDocumentWidth(event){
  const anchor=focusScrollAnchor();
  const value=event.target.value;
  if(!documentWidths.includes(value))return;
  try{localStorage.setItem("workmoire:document-width:"+(state.focus?"focus":"normal"),value);}catch{}
  $(".document-editor").dataset.width=value;
  restoreFocusAnchor(anchor);
}
function syncFocusLayout(){
  const root=$("#editor .document-editor");if(!root)return;
  root.dataset.mode=state.mode;state.toolbar?.hideTooltip?.();
  const title=$("#edit-title"),toggle=$("#outline-toggle"),width=$("#document-width"),modes=root.querySelector('.view-modes'),subline=root.querySelector('.document-subline');
  const active=document.activeElement,range=active===title?[title.selectionStart,title.selectionEnd]:null;
  const titleHost=root.querySelector(state.focus?'.focus-title-slot':'.document-title-block'),controlsHost=state.focus?root.querySelector('.focus-view-controls'):subline;
  if(title.parentElement!==titleHost)titleHost.prepend(title);
  root.dataset.width=width.value=widthPreference();
  for(const node of [toggle,modes,width])if(node.parentElement!==controlsHost)controlsHost.append(node);
  const actions=root.querySelector('.document-actions'),focusLeft=root.querySelector('.focus-left-controls'),focusViewControls=root.querySelector('.focus-view-controls'),focusToolsButton=$("#focus-tools-toggle"),focusButton=$("#focus-mode"),inspector=$("#inspector-toggle");
  if(state.focus){if(actions.lastElementChild!==focusButton)actions.append(focusButton);}else if(focusButton.nextElementSibling!==inspector)actions.insertBefore(focusButton,inspector);
  if(state.focus){if(focusViewControls.parentElement!==focusLeft)focusLeft.append(focusViewControls);if(focusToolsButton.parentElement!==focusLeft)focusLeft.append(focusToolsButton);}else if(focusToolsButton.parentElement!==actions)actions.insertBefore(focusToolsButton,actions.firstElementChild);
  fitTitle();
  if(range){title.focus({preventScroll:true});title.setSelectionRange(...range);}else if(active instanceof HTMLElement&&root.contains(active)&&active!==document.activeElement&&active.getClientRects().length)active.focus({preventScroll:true});
  const hidden=state.mode==='read'||state.focus&&!state.focusTools;
  root.querySelector('.editor-toolbar').classList.toggle('is-hidden',hidden);
  if(hidden)root.querySelectorAll('.insert-menu[open]').forEach(menu=>menu.open=false);
  const tools=$("#focus-tools-toggle"),toolsLabel=state.focusTools?'收起编辑工具栏':'展开编辑工具栏';tools.setAttribute('aria-expanded',String(state.focusTools));tools.setAttribute('aria-label',toolsLabel);tools.dataset.tooltip=toolsLabel;
  const focus=$("#focus-mode");focus.setAttribute('aria-pressed',String(state.focus));focus.setAttribute('aria-label',state.focus?'退出专注模式':'切换专注模式');focus.dataset.tooltip=state.focus?'退出专注模式 · Esc':'专注模式';focus.innerHTML=icon(state.focus?'collapse':'expand');
}
function setFocusMode(value){if(value&&(!state.current||!state.editor))return;const anchor=focusScrollAnchor();state.focus=Boolean(value);if(state.focus){state.focusTools=false;const notice=$("#toast");if(notice.textContent==="已保存"&&!notice.classList.contains("is-error")){clearTimeout(notice.timer);notice.classList.add("is-hidden");}}document.body.classList.toggle('focus-mode',state.focus);state.outline?.resize?.();syncFocusLayout();syncEditorTools();updateSaveState();updateWordCount();restoreFocusAnchor(anchor);}

function toggleInspector(){state.inspector=!state.inspector;$("#doc-inspector").classList.toggle("is-hidden",!state.inspector);$("#inspector-toggle").setAttribute("aria-expanded",String(state.inspector));fitTitle();state.editor.measure();if(state.inspector)loadDocumentDetails();else{detailsRequest?.abort();revisionRequest?.abort();}}
function setMode(mode){const anchor=state.focus?focusScrollAnchor():null;state.mode=mode==="read"?"read":"write";localStorage.setItem("workmoire:editor-mode",state.mode);$("#rich-editor").dataset.mode=state.mode;$("#edit-title").readOnly=state.mode==="read";$("#editor")?.querySelectorAll(".view-modes [data-mode]").forEach(button=>{const active=button.dataset.mode===state.mode;button.classList.toggle("is-active",active);button.setAttribute("aria-pressed",String(active));});state.editor?.setEditable(state.mode==="write");syncFocusLayout();syncEditorTools();if(anchor)restoreFocusAnchor(anchor);}
function updateSaveState(){
 syncWarning?.sync();const badge=$("#save-state");if(!badge||!state.current||!state.editor)return;
 const changedNow=dirty()||Boolean(state.pendingFiles.length||state.pendingLinks.length),auto=autosave.snapshot();
 let full=state.saving?'保存中…':changedNow?(state.draftError?'未保存 · 草稿写入失败':'未保存 · 本机草稿'):!state.current.id?'新文档':'已保存';
 if(!state.saving&&changedNow){
  if(auto.fault?.kind==='conflict')full='版本冲突 · 自动保存已暂停';
  else if(auto.fault)full=auto.blocked==='offline'?(state.draftError?'离线 · 草稿写入失败':'离线 · 本机草稿'):'保存失败 · 可重试';
  else if(auto.enabled&&auto.phase==='waiting')full='等待自动保存';
 }
 badge.textContent=state.focus&&changedNow&&!state.saving?(state.draftError?'草稿失败':auto.fault?.kind==='conflict'?'版本冲突':auto.fault?'同步异常':auto.enabled?'待保存':'未保存'):full;
 badge.title=full;badge.classList.toggle('is-dirty',changedNow);$('#editor .document-editor').dataset.unsaved=String(changedNow||!state.current.id);
 const button=$('#save-content');if(button)button.innerHTML=(changedNow&&auto.fault?'重试':'保存')+' <kbd>⌘ S</kbd>';
}

function updateWordCount(){if(!state.editor||state.focus||!$("#document-word-count"))return;const count=(state.editor.getText().match(/[\p{Script=Han}]|[\p{L}\p{N}]+/gu)||[]).length;$("#document-word-count").textContent=count+" 字";}
function syncEditorTools(){if(!state.editor)return;state.toolbar?.sync();const root=$("#editor");const toggles=new Set(["bold","italic","underline","strike","inline-code","highlight","list","ordered-list","task","quote","code","align-left","align-center","align-right","subscript","superscript"]);root.querySelectorAll("[data-command]").forEach(button=>{if(toggles.has(button.dataset.command)){const active=state.editor.active(button.dataset.command);button.classList.toggle("is-active",active);button.setAttribute("aria-pressed",String(active));}});if($("#heading-tool"))$("#heading-tool").value=String(state.editor.heading());if($("#line-height"))$("#line-height").value=state.editor.lineHeight();const fixedTable=root.querySelector("[data-command=\"table-fixed-width\"]");if(fixedTable)fixedTable.setAttribute("aria-checked",String(state.editor.tableFixedWidth()));for(const command of ["undo","redo"]){const control=root.querySelector("[data-command=\""+command+"\"]");if(control)control.disabled=!state.editor.tiptap.can()[command]();}$("#table-toolbar")?.classList.toggle("is-hidden",state.mode==="read"||state.focus&&!state.focusTools||!state.editor.active("table"));}
function bindProse(root){root.querySelectorAll(".task-check").forEach(input=>input.disabled=true);root.querySelectorAll(".copy-code").forEach(button=>button.onclick=()=>copyText(button.closest("pre").querySelector("code").textContent));root.querySelectorAll("[data-document-id]").forEach(button=>button.onclick=()=>openDocument(button.dataset.documentId));root.querySelectorAll('a[href^="http"]').forEach(link=>{link.target="_blank";link.rel="noopener noreferrer";});}

function editorCommand(command){if(!state.editor)return;if(state.mode==="read")setMode("write");switch(command){case"image":openMedia("image");break;case"pdf":openMedia("pdf");break;case"document-link":openLinkPicker();break;case"symbols":$("#symbol-dialog").showModal();break;default:state.editor.command(command);}}
function exportMarkdown(){if(!state.current||!state.editor)return;const title=metadata().title||"未命名文档",blob=new Blob(["# "+title+"\n\n"+state.editor.getValue()],{type:"text/markdown;charset=utf-8"}),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=title.replace(/[\/:*?"<>|]/g,"_")+".md";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function copyText(text){try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else{const field=document.createElement("textarea");field.value=text;field.style.position="fixed";field.style.opacity="0";document.body.append(field);field.select();if(!document.execCommand("copy"))throw new Error();field.remove();}toast("已复制");}catch{toast("浏览器未允许复制，请手动选择文本",true);}}
function openDocumentShare(){
  if(!state.current)return;const target=state.current;
  WorkmoireSharing.open({request:api,post,getState:()=>state.current===target?{item:target,ready:Boolean(target.id&&target.rich_content&&!dirty()&&!state.saving)}:null,ensureSaved:async()=>{
    if(state.current!==target)throw new Error('文档已切换，请重新打开分享');
    if(state.saving)await state.savePromise;
    if(!target.id||!target.rich_content||dirty())await saveDocument();
    if(!target.id||!target.rich_content||dirty()||state.current!==target)throw new Error('请先完成文档保存，再生成分享链接');
  }});
}
function saveDocument(options={}){
 if(state.savePromise){const target=state.current,pending=state.savePromise;if(options.automatic)return pending;return pending.then(result=>result?.status==='saved'&&state.current===target&&dirty()?saveDocument(options):result);}
 state.savePromise=performSaveDocument(options).finally(()=>{state.savePromise=null;});return state.savePromise;
}
async function performSaveDocument({automatic=false}={}){
  if(!state.current||state.saving)return {status:"busy"};if(state.tagSavingId&&state.tagSavingId===state.current.id){if(!automatic)toast("标签正在保存，请稍候");return {status:"busy"};}const current=state.current,wasNew=!current.id,oldDraftKey=draftKey(current),data=snapshot(collect());let outcome={status:"error",retryable:true},requestedCreationKey=null;if(!automatic)autosave.manualStarted();
  if(!data.title){data.title=(state.editor.getText().split("\n").find(line=>line.trim())||"未命名文档").slice(0,80);$("#edit-title").value=data.title;}
  if(data.content.length>1048576){if(!automatic)toast("文档超过 1 MB，请拆分后保存",true);const failure={status:"error",retryable:false};if(!automatic)autosave.manualFinished(failure,current);return failure;}
  if(!current.id){current.creation_key=current.creation_key||newCreationKey();current.creation_attempted=true;requestedCreationKey=current.creation_key;writeDraft();}
  const version=state.changes,pendingFiles=[...state.pendingFiles],pendingLinks=[...state.pendingLinks];state.saving=true;$("#save-content").disabled=true;updateSaveState();
  try{
    let result=current.id?await api("/api/items/"+current.id,{method:"PUT",signal:AbortSignal.timeout(30000),body:JSON.stringify({...data,base_updated_at:current.updated_at,autosave:automatic})}):await api("/api/items",{method:"POST",signal:AbortSignal.timeout(30000),body:JSON.stringify({...data,creation_key:current.creation_key,autosave:automatic})});
    if(state.current!==current){outcome={status:"abandoned"};return outcome;}
    if(result.replayed&&state.changes!==version){
      Object.assign(current,result.item);const latest=snapshot(collect());
      result=await api("/api/items/"+current.id,{method:"PUT",signal:AbortSignal.timeout(30000),body:JSON.stringify({...latest,base_updated_at:result.item.updated_at,autosave:true})});
    }
    const live=snapshot(collect());Object.assign(current,result.item);if(wasNew)recordLocation(documentPath(current.id));document.title=(live.title||current.title||"未命名文档")+" · Workmoire";if(state.changes!==version||result.replayed)Object.assign(current,live,{kind:result.item.kind});else{for(const [id,key] of [["edit-title","title"],["edit-summary","summary"],["edit-status","status"],["edit-due","due_date"]])if($("#"+id))$("#"+id).value=result.item[key]||"";}delete current.creation_key;delete current.creation_attempted;fitTitle();state.baseline=snapshot(result.item);state.editor.markBaseline(result.item);
    const failures=[];
    for(const id of pendingFiles){try{await api("/api/files/"+id,{method:"PATCH",body:JSON.stringify({item_id:current.id})});state.pendingFiles=state.pendingFiles.filter(x=>x!==id);}catch{failures.push("附件关联");}}
    for(const id of pendingLinks){try{await post("/api/items/"+current.id+"/links",{target_id:id});state.pendingLinks=state.pendingLinks.filter(x=>x!==id);}catch{failures.push("文档关联");}}
    try{if(!wasNew||JSON.parse(localStorage.getItem(oldDraftKey)||'null')?.creation_key===requestedCreationKey)localStorage.removeItem(oldDraftKey);}catch{}clearDraft(current);if(state.changes!==version||result.replayed&&dirty())writeDraft();
    $("#draft-notice").classList.add("is-hidden");$("#conflict-notice").classList.add("is-hidden");
    renderList();
    if(wasNew)$("#document-history").innerHTML='<span class="quiet">下次保存时保留旧版本。</span>';
    if(state.inspector)loadDocumentDetails();
    loadCatalogue();
    outcome=failures.length?{status:"error",retryable:true}:{status:"saved"};if(!automatic)toast(failures.length?"正文已保存，部分关联失败；请再保存重试。":"已保存");
  }catch(error){
    outcome=syncFailure(error);if(!current.id&&error.status===409&&error.body?.item&&error.body.creation_revision){current.id=error.body.item.id;current.updated_at=error.body.creation_revision;try{if(JSON.parse(localStorage.getItem(oldDraftKey)||'null')?.creation_key===requestedCreationKey)localStorage.removeItem(oldDraftKey);}catch{}delete current.creation_key;delete current.creation_attempted;}writeDraft();if(error.status===409&&error.body?.item){const notice=$("#conflict-notice");notice.classList.remove("is-hidden");notice.innerHTML='<span>其他窗口已更新。当前修改已保留为本机草稿，请打开最新版本后合并。</span><button id="load-current-version">打开最新版本</button>';$("#load-current-version").onclick=()=>openDocument(current.id,true);}if(!automatic)toast(error.name==='TimeoutError'?'保存超时，请检查网络后重试。':error.message,true);
  }finally{state.saving=false;if($("#save-content"))$("#save-content").disabled=false;if(!automatic)autosave.manualFinished(outcome,current);updateSaveState();}
  return outcome;
}
async function deleteDocument(){if(!state.current)return;if(!state.current.id){if(canLeave()){clearDraft(state.current);resetCurrent();renderEditor();}return;}if(!window.confirm("把这份文档移入回收站？未保存的修改会留在本机草稿。"))return;try{writeDraft();const item=state.current;await api("/api/items/"+item.id,{method:"DELETE"});if(state.current!==item)return;resetCurrent();recordLocation(pagePaths[state.page],"replace");document.title="Workmoire";renderEditor();if(await loadItems())renderList();refreshSidebar();toast("已移入回收站，可以恢复");}catch(error){toast(error.message,true);}}
function lineDiff(before,after){
 const left=String(before||'').split('\n'),right=String(after||'').split('\n');
 if(left.length>500||right.length>500)return [{type:'removed',text:'正文较长，打开两个版本查看完整内容。'},{type:'added',text:'当前版本：'+right.length+' 行；旧版本：'+left.length+' 行。'}];
 const matrix=Array.from({length:left.length+1},()=>Array(right.length+1).fill(0));
 for(let i=left.length-1;i>=0;i--)for(let j=right.length-1;j>=0;j--)matrix[i][j]=left[i]===right[j]?matrix[i+1][j+1]+1:Math.max(matrix[i+1][j],matrix[i][j+1]);
 const rows=[];let i=0,j=0;while(i<left.length||j<right.length){if(i<left.length&&j<right.length&&left[i]===right[j]){rows.push({type:'same',text:left[i]});i++;j++;}else if(j<right.length&&(i===left.length||matrix[i][j+1]>=matrix[i+1][j]))rows.push({type:'added',text:right[j++]});else rows.push({type:'removed',text:left[i++]});}return rows;
}
function nativeFormatFingerprint(value){
 let native=value;if(typeof native==='string'){try{native=JSON.parse(native);}catch{return '';}}
 if(!native||native.version!==1||!native.document)return '';
 const normalize=node=>{if(!node||typeof node!=='object')return null;const result={type:node.type};if(node.attrs)result.attrs=node.attrs;if(node.marks)result.marks=node.marks;if(Array.isArray(node.content))result.content=node.content.map(normalize);return result;};
 return JSON.stringify({version:native.version,document:normalize(native.document)});
}
function nativeFormatProfile(value){
 let native=value;if(typeof native==='string'){try{native=JSON.parse(native);}catch{return null;}}
 if(!native||native.version!==1||!native.document)return null;
 const profile={bodyFont:native.document.attrs?.bodyFont||'sans',headings:[],lineHeights:[],alignments:[],indents:[],marks:[],tables:[],codeFolds:[]};
 const visit=node=>{if(!node||typeof node!=='object')return;if(node.type==='heading')profile.headings.push(node.attrs?.level||1);if(node.type==='paragraph'||node.type==='heading'){if(node.attrs?.lineHeight&&node.attrs.lineHeight!=='default')profile.lineHeights.push(node.attrs.lineHeight);if(node.attrs?.textAlign)profile.alignments.push(node.attrs.textAlign);if(node.attrs?.blockIndent)profile.indents.push(node.attrs.blockIndent);}if(node.type==='table')profile.tables.push({fixedWidth:node.attrs?.fixedWidth!==false});if(node.type==='codeBlock'&&node.attrs?.collapsed)profile.codeFolds.push(true);for(const mark of node.marks||[])profile.marks.push(mark.type+(mark.attrs?.color?':color':''));for(const child of node.content||[])visit(child);};
 visit(native.document);for(const key of ['headings','lineHeights','alignments','indents','marks','tables','codeFolds'])profile[key].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));return profile;
}
function nativeFormatNotes(before,after){
 const left=nativeFormatProfile(before),right=nativeFormatProfile(after);if(!left||!right)return [];
 const notes=[],fontNames={system:'系统默认',sans:'Noto Sans SC',serif:'Noto Serif SC',inter:'Inter',atkinson:'Atkinson Hyperlegible Next','source-serif':'Source Serif 4',mono:'Maple Mono'};
 if(left.bodyFont!==right.bodyFont)notes.push('字体：'+(fontNames[left.bodyFont]||left.bodyFont)+' → '+(fontNames[right.bodyFont]||right.bodyFont));
 if(JSON.stringify(left.lineHeights)!==JSON.stringify(right.lineHeights))notes.push('行间距发生变化');
 if(JSON.stringify(left.headings)!==JSON.stringify(right.headings))notes.push('标题层级发生变化');
 if(JSON.stringify(left.marks)!==JSON.stringify(right.marks))notes.push('文字格式或颜色发生变化');
 if(JSON.stringify(left.alignments)!==JSON.stringify(right.alignments)||JSON.stringify(left.indents)!==JSON.stringify(right.indents))notes.push('段落对齐或缩进发生变化');
 if(JSON.stringify(left.tables)!==JSON.stringify(right.tables))notes.push('表格宽度属性发生变化');
 if(JSON.stringify(left.codeFolds)!==JSON.stringify(right.codeFolds))notes.push('代码块折叠状态发生变化');
 return notes;
}
async function loadRevisionPreview(item,revisions,index){
  revisionRequest?.abort();
  const controller=new AbortController();
  revisionRequest=controller;
  const base="/api/items/"+item.id+"/revisions/";
  const fetchRevision=id=>api(base+id,{signal:controller.signal}).then(({revision})=>revision);
  const baseline=snapshot(state.baseline);
  const targets=[fetchRevision(revisions[index].id)];
  if(index>0)targets.push(fetchRevision(revisions[index-1].id));
  try{
    const [revision,after]=await Promise.all(targets);
    if(revisionRequest===controller&&state.current===item&&state.inspector){
      openRevisionPreview(item,revision,after||baseline,index);
    }
  }catch(error){
    if(error.name!=="AbortError"&&revisionRequest===controller&&state.current===item)toast(error.message,true);
  }finally{if(revisionRequest===controller)revisionRequest=null;}
}
function openRevisionPreview(item,revision,after,index){
 const formatNotes=nativeFormatNotes(revision.rich_content,after.rich_content),beforeFormat=nativeFormatFingerprint(revision.rich_content),afterFormat=nativeFormatFingerprint(after.rich_content),formatChanged=Boolean(beforeFormat&&afterFormat&&beforeFormat!==afterFormat),dialog=document.createElement('dialog');dialog.className='dialog revision-preview-dialog';const card=document.createElement('div');card.className='dialog-card';
 const rows=lineDiff(revision.content,after.content).map(row=>'<div class="revision-diff-line revision-diff-'+row.type+'"><span>'+({added:'+',removed:'−',same:' '}[row.type])+'</span><code>'+esc(row.text||' ')+'</code></div>').join('');
 card.innerHTML='<div class="dialog-head"><div><h2>版本改动</h2><p class="dialog-note">'+esc(new Date(revision.created_at).toLocaleString('zh-CN'))+' · '+(index===0?'改动后为当前版本':'改动后为下一条历史版本')+'</p></div><button type="button" class="icon-button revision-close" aria-label="关闭版本预览">'+icon('close')+'</button></div><div class="revision-preview-meta"><strong>'+esc(revision.title||'未命名文档')+'</strong><span>正文改动</span></div><div class="revision-diff" aria-label="正文改动">'+rows+'</div>'+(formatChanged?'<p class="revision-format-note">'+esc(formatNotes.length?formatNotes.join('；'):'富文本格式或内容块属性发生变化')+'，已纳入此版本。</p>':'')+'<div class="dialog-actions"><button type="button" class="button secondary revision-close">关闭</button><button type="button" class="button primary" id="revision-restore">恢复这个版本</button></div>';
  dialog.append(card);document.body.append(dialog);const close=()=>dialog.close();card.querySelectorAll('.revision-close').forEach(button=>button.onclick=close);card.querySelector('#revision-restore').onclick=async()=>{if(!canLeave()||!window.confirm('恢复此版本？当前已保存内容会保留到历史中。'))return;try{const result=await post('/api/items/'+item.id+'/revisions/'+revision.id+'/restore',{});clearDraft(item);state.current=result.item;state.baseline=snapshot(result.item);dialog.close();renderEditor();if(await loadItems())renderList();toast('已恢复历史版本');}catch(error){toast(error.message,true);}};dialog.addEventListener('close',()=>dialog.remove());dialog.addEventListener('click',event=>{if(event.target===dialog)close();});dialog.showModal();
}
async function loadDocumentDetails(){
  const item=state.current;if(!item||!state.inspector)return;
  detailsRequest?.abort();
  const controller=new AbortController();
  detailsRequest=controller;
  const request=path=>api(path,{signal:controller.signal});
  const current=()=>!controller.signal.aborted&&state.current===item;
  const assets=$("#document-assets"),relations=$("#document-relations"),history=$("#document-history");
  if(!item.id){assets.innerHTML='<span class="quiet">点击“＋”上传附件，或粘贴图片。</span>';relations.innerHTML=state.pendingLinks.length?'<span class="quiet">'+state.pendingLinks.length+' 份文档将在保存时关联。</span>':'<span class="quiet">点击“＋”插入文档链接，保存后建立关联。</span>';history.innerHTML='<span class="quiet">保存后自动保留旧版本。</span>';}else{
    const jobs=[
      request("/api/files?item_id="+item.id).then(data=>{if(!current()||assets!==$("#document-assets"))return;assets.innerHTML=data.files.length?data.files.map(file=>'<div class="asset-row"><a href="/files/'+file.id+'" target="_blank" rel="noopener">'+icon(file.content_type==="application/pdf"?"book":"document")+'<span>'+esc(file.name)+'</span></a><button data-insert-asset="'+file.id+'" title="插入正文">＋</button><button data-trash-asset="'+file.id+'" title="移入回收站">×</button></div>').join(""):'<span class="quiet">点击“＋”上传附件，或将图片粘贴到编辑器。</span>';assets.querySelectorAll("[data-insert-asset]").forEach(button=>button.onclick=()=>{const file=data.files.find(f=>f.id===button.dataset.insertAsset);insertAsset(file,file.content_type);});assets.querySelectorAll("[data-trash-asset]").forEach(button=>button.onclick=async()=>{if(!window.confirm("将附件移入回收站？正文中的引用将暂时无法预览。"))return;try{await api("/api/files/"+button.dataset.trashAsset,{method:"DELETE"});loadDocumentDetails();toast("附件已移入回收站");}catch(error){toast(error.message,true);}});}),
      request("/api/items/"+item.id+"/links").then(data=>{if(!current()||relations!==$("#document-relations"))return;relations.innerHTML=data.items.length?data.items.map(link=>'<div class="relation-chip"><button data-open-relation="'+link.id+'">'+icon("document")+esc(link.title)+'</button><button data-unlink="'+link.id+'" title="解除关联">×</button></div>').join(""):'<span class="quiet">点击“＋”插入文档链接，保存后建立关联。</span>';relations.querySelectorAll("[data-open-relation]").forEach(button=>button.onclick=()=>openDocument(button.dataset.openRelation));relations.querySelectorAll("[data-unlink]").forEach(button=>button.onclick=async()=>{try{await api("/api/items/"+item.id+"/links/"+button.dataset.unlink,{method:"DELETE"});loadDocumentDetails();}catch(error){toast(error.message,true);}});}),
      request("/api/items/"+item.id+"/revisions?view=summary").then(data=>{if(!current()||history!==$("#document-history"))return;history.innerHTML=data.revisions.length?data.revisions.map((rev,index)=>'<button class="revision-row" data-revision-index="'+index+'"><span>'+esc(new Date(rev.created_at).toLocaleString("zh-CN"))+'</span><small>'+esc(rev.title)+'</small><em>查看改动</em></button>').join(""):'<span class="quiet">保存改动后自动保留历史版本。</span>';history.querySelectorAll("[data-revision-index]").forEach(button=>button.onclick=()=>loadRevisionPreview(item,data.revisions,Number(button.dataset.revisionIndex)));})
    ];
    const outcomes=await Promise.allSettled(jobs);outcomes.forEach((outcome,index)=>{if(outcome.status==="rejected"&&current())[assets,relations,history][index].innerHTML='<span class="quiet">暂时无法加载，请重新打开文档。</span>';});
  }
  if(!current())return;
  try{const data=await request("/api/item-candidates?mode=parent&limit=50&exclude_id="+(item.id||0)+(item.parent_id?"&selected_id="+item.parent_id:""));if(!current())return;const select=$("#edit-parent"),previous=select.value,rows=[...(data.selected?[data.selected]:[]),...data.items],unique=[...new Map(rows.map(x=>[x.id,x])).values()];select.innerHTML='<option value="">无上级文档</option>'+unique.map(x=>'<option value="'+x.id+'">'+esc(x.title)+'</option>').join("");select.value=previous;}catch{}finally{if(detailsRequest===controller)detailsRequest=null;}
}
function chooseAsset(type){state.mediaType=type;const input=$("#asset-input");input.accept=type==="pdf"?"application/pdf,.pdf":type==="image"?"image/png,image/jpeg,image/gif,image/webp":"";input.value="";input.click();}
async function uploadAsset(file,reservation=null){if(!file||!state.current)return;if(file.size>64*1024*1024){toast("单个附件最大 64 MB",true);return;}const target=state.current,linkedId=target.id;reservation=reservation||state.editor.createBookmark();const progressBox=document.createElement("div");progressBox.className="asset-transfer-card";document.body.append(progressBox);const progress=WorkmoireProgress.panel(progressBox,"上传 "+file.name);progress.stage("准备上传","",1);state.pendingTransfers++;try{const result=await WorkmoireProgress.upload(file,{itemId:linkedId,onProgress:event=>progress.transfer(event),onTransferComplete:()=>progress.stage("文件已发送，等待服务器确认","upload-ack",2)});progress.done("附件上传完成");if(state.current!==target){toast("附件已上传，可在附件管理中找到");return;}if(!linkedId)state.pendingFiles.push(result.id);insertAsset({id:result.id,name:file.name},file.type||(/\.pdf$/i.test(file.name)?"application/pdf":""),reservation);$("#media-dialog").close();loadDocumentDetails();toast("已插入附件，保存文档后保留正文引用");}catch(error){toast(error.message,true);}finally{state.pendingTransfers--;reservation?.release();progress.destroy();progressBox.remove();}}
async function uploadPDFCapture(data){
  if(!state.current||!state.editor||state.editor.isComposing())throw new Error('请先完成当前输入，再插入图表。');
  const target=state.current,editor=state.editor,linkedId=target.id,reservation=editor.createBookmark(),startingDoc=editor.tiptap.state.doc;
  const file=new File([data.blob],'pdf-page-'+data.page+'-excerpt.png',{type:'image/png'}),box=document.createElement('div');box.className='asset-transfer-card';document.body.append(box);
  const progress=WorkmoireProgress.panel(box,'插入原文图表');state.pendingTransfers=(state.pendingTransfers||0)+1;
  try{
   const result=await WorkmoireProgress.upload(file,{itemId:linkedId,onProgress:event=>progress.transfer(event),onTransferComplete:()=>progress.stage('正在保存截图','upload-ack',2)});
   if(state.current===target&&state.editor===editor&&editor.isComposing()){
    progress.stage('请完成中文输入，随后插入图表','',1);
    const deadline=performance.now()+30000;
    await new Promise(resolve=>{const check=()=>{if(state.current!==target||state.editor!==editor||!editor.isComposing()||performance.now()>=deadline)resolve();else setTimeout(check,50);};check();});
   }
   if(state.current!==target||state.editor!==editor){reservation.release();toast('图表已上传，可在附件管理中找到');return false;}
   if(!linkedId)state.pendingFiles.push(result.id);
   const preserveSelection=editor.view.hasFocus()||editor.tiptap.state.doc!==startingDoc;
   if(!editor.insertPDFCapture({...data,src:'/files/'+result.id+'?inline=1',preserveSelection},reservation))throw new Error('图表已上传，请完成当前输入后从附件插入。');
   progress.done('图表已插入笔记');loadDocumentDetails();return true;
  }catch(error){reservation.release();progress.fail(error.message);throw error;}
  finally{state.pendingTransfers--;setTimeout(()=>{progress.destroy();box.remove();},1800);}
}
function insertAsset(file,type,reservation=null){const src="/files/"+file.id+"?inline=1";if(type==="application/pdf")state.editor.insertPDF({src,title:file.name},reservation);else if(type.startsWith("image/")&&!type.includes("svg"))state.editor.insertImage({src,alt:file.name},reservation);else state.editor.insertAttachment(file,reservation);}

function pasteAsset(event){const files=Array.from(event.clipboardData?.items||[]).filter(item=>item.kind==="file"&&item.type.startsWith("image/"));if(files.length){event.preventDefault();event.stopPropagation();uploadAsset(files[0].getAsFile());}}
function openMedia(type){const pdf=type==="pdf";state.mediaType=type;$("#media-title").textContent=pdf?"插入 PDF":"插入图片";$("#media-note").textContent=pdf?"从电脑上传 PDF 后即可在文档内阅读。":"图片可直接粘贴或拖入编辑器，也可以使用 HTTPS 图片链接。";$("#media-form").hidden=pdf;$("#media-link-divider").hidden=pdf;$("#media-url").value="";$("#media-error").textContent="";$("#media-dialog").showModal();}
$("#asset-input").onchange=event=>uploadAsset(event.target.files[0]);$("#media-upload").onclick=()=>chooseAsset(state.mediaType);
$("#media-form").onsubmit=event=>{event.preventDefault();if(state.mediaType!=="image")return;const url=$("#media-url").value.trim();if(!/^https:\/\//i.test(url)){$("#media-error").textContent="请使用 HTTPS 链接";return;}try{state.editor.insertImage({src:url,alt:"图片"});$("#media-dialog").close();}catch(error){$("#media-error").textContent=error.message;}};
async function openLinkPicker(){if(!state.current)return;$("#link-search").value="";$("#link-dialog").showModal();$("#link-search").focus();await loadLinkCandidates("");}
let linkTimer,linkVersion=0;$("#link-search").oninput=event=>{clearTimeout(linkTimer);const query=event.target.value;linkTimer=setTimeout(()=>loadLinkCandidates(query),150);};
async function loadLinkCandidates(query){const version=++linkVersion;try{const data=await api("/api/item-candidates?limit=50&exclude_id="+(state.current?.id||0)+"&q="+encodeURIComponent(query));if(version!==linkVersion)return;$("#link-results").innerHTML=data.items.length?data.items.map(item=>'<button class="picker-row" data-link-id="'+item.id+'">'+icon(documentIcon(item.kind))+'<span><strong>'+esc(item.title)+'</strong><small>'+esc(kindNames[item.kind])+'</small></span><span>↗</span></button>').join(""):'<p class="empty-hint">没有可关联的文档。请修改关键词，或先创建另一份文档。</p>';$("#link-results").querySelectorAll("[data-link-id]").forEach(button=>button.onclick=()=>{const item=data.items.find(x=>x.id===Number(button.dataset.linkId));state.editor.insertReference(item);if(!state.pendingLinks.includes(item.id))state.pendingLinks.push(item.id);writeDraft();$("#link-dialog").close();toast("已插入文档链接，保存时更新关联");});}catch(error){$("#link-results").textContent=error.message;}}
function openPaper(){
  if(!state.authenticated)return;
  WorkmoirePaper.open({request:api,post,renderMarkdown,onUse:async draft=>{if(!canLeave())return false;const opened=await newDocument('paper',{title:draft.title,content:draft.content,tags:['论文',...(draft.tags||[])].join(',')},true);if(!opened)return false;if(draft.file?.id)state.pendingFiles.push(draft.file.id);writeDraft();toast('论文资料已放入编辑器，保存后关联 PDF');return true;}});
}
function openAssistant(){if(!state.current)return;state.assistantResult="";$("#assistant-error").textContent="";$("#assistant-result").innerHTML='<p class="quiet">选择整理方式后开始。</p>';$("#assistant-actions").classList.add("is-hidden");$("#assistant-dialog").showModal();}
$("#assistant-run").onclick=async()=>{const item=collect(),target=state.current,button=$("#assistant-run");if(!item)return;button.disabled=true;button.textContent="正在整理…";$("#assistant-error").textContent="";$("#assistant-actions").classList.add("is-hidden");try{const result=await post("/api/assistant",{task:$("#assistant-task").value,...snapshot(item)});if(state.current!==target)throw new Error("文档已切换，请重新整理");state.assistantResult=result.result;$("#assistant-result").innerHTML=WorkmoireEditor.render(result.result);$("#assistant-actions").classList.remove("is-hidden");}catch(error){$("#assistant-error").textContent=error.message;}finally{button.disabled=false;button.textContent="再次整理";}};
$("#assistant-append").onclick=()=>{if(!state.editor||!state.assistantResult)return;state.editor.appendMarkdown(state.assistantResult);$("#assistant-dialog").close();toast("已追加到未保存的正文");};$("#assistant-summary").onclick=()=>{if(!state.current)return;$("#edit-summary").value=state.assistantResult.slice(0,500);changed();$("#assistant-dialog").close();toast("已填入摘要，保存后生效");};
function refreshSidebar(){renderTagFilter();}
function renderTagFilter(){const button=$("#tag-filter");if(!button)return;button.querySelector("span").textContent=state.tag|| (state.untagged?"无标签":"标签");button.classList.toggle("is-active",Boolean(state.tag||state.untagged));button.classList.toggle("bookmark-tag",Boolean(state.tag));if(state.tag)button.dataset.tagColor=WorkmoireTags.color(state.tag);else delete button.dataset.tagColor;$("#clear-tag-filter").classList.toggle("is-hidden",!state.tag&&!state.untagged);}
async function applyTagFilter(tag,untagged=false){
  if(!["documents","papers"].includes(state.page)){if(!await goPage("documents"))return;}
  state.tag=tag;state.untagged=untagged;renderTagFilter();setNavigation(false);if(innerWidth<=760)showCatalogue();
  try{if(await loadItems())renderList();}catch(error){toast(error.message,true);}
}
function openTags(kind=""){
  WorkmoireTags.open({request:api,post,kind,onExecute:executeTagOperation,onSelect:async(tag,untagged)=>{const target=kind?"papers":"documents";if(state.page!==target&&!await goPage(target))return;await applyTagFilter(tag,untagged);}});
}

async function renderRelations(query=""){
  const root=$("#page-content");root.innerHTML='<div class="standalone-page relations-page"><div class="standalone-heading"><div><h1>文档关系</h1><p>从列表选择文档，查看其上级、下级和关联文档。</p></div></div><div class="relation-workspace"><aside class="relation-picker"><div class="list-search">'+icon("search")+'<input id="relation-search" type="search" placeholder="搜索文档标题…" aria-label="搜索关系文档"></div><div id="relation-documents"></div></aside><section id="relation-map" class="relation-map"></section></div></div>';
  $("#relation-search").value=query;$("#relation-search").oninput=event=>{clearTimeout(state.relationTimer);const q=event.target.value;state.relationTimer=setTimeout(()=>{state.relationTimer=0;loadRelationGraph(q);},180);};await loadRelationGraph(query);
}
async function loadRelationGraph(query=""){
  const version=++state.relationVersion;state.relationController?.abort();const controller=new AbortController();state.relationController=controller;
  try{const data=await api("/api/graph?limit=200"+(query?"&q="+encodeURIComponent(query):""),{signal:controller.signal});if(version!==state.relationVersion||state.page!=="relations")return;state.relationData=data;if(!data.nodes.some(n=>n.id===state.relationFocus))state.relationFocus=data.nodes[0]?.id||null;$("#relation-documents").innerHTML=data.nodes.length?data.nodes.map(node=>'<button class="relation-picker-row" data-focus-id="'+node.id+'">'+icon(documentIcon(node.kind))+'<span>'+esc(node.title)+'</span></button>').join(""):'<p class="empty-hint">还没有匹配的文档。</p>';$("#relation-documents").querySelectorAll("button").forEach(button=>button.onclick=()=>{state.relationFocus=Number(button.dataset.focusId);drawRelationMap();});drawRelationMap();}catch(error){if(error.name!=="AbortError"&&version===state.relationVersion&&state.page==="relations")toast(error.message,true);}finally{if(state.relationController===controller)state.relationController=null;}}
function drawRelationMap(){
  const root=$("#relation-map"),data=state.relationData;if(!root||!data)return;const current=data.nodes.find(n=>n.id===state.relationFocus);
  $("#relation-documents").querySelectorAll("[data-focus-id]").forEach(button=>button.classList.toggle("is-active",Number(button.dataset.focusId)===current?.id));
  if(!current){root.innerHTML='<div class="relation-empty">'+icon("relations")+'<h2>暂无文档关系</h2><p>在文档编辑器中点击“链接文档”，或在“文档信息”中设置“上级文档”。</p></div>';return;}
  const parents=[],children=[],related=[];for(const edge of data.edges){const source=edge.source_id,target=edge.target_id;if(source!==current.id&&target!==current.id)continue;const other=data.nodes.find(n=>n.id===(source===current.id?target:source));if(!other)continue;if(edge.kind==="hierarchy"){if(target===current.id)parents.push(other);else children.push(other);}else related.push(other);}
  const cards=(nodes,type)=>nodes.length?nodes.map(n=>'<button class="map-node" data-map-focus="'+n.id+'"><small>'+esc(type)+'</small><strong>'+esc(n.title)+'</strong><span>'+esc(kindNames[n.kind])+'</span></button>').join(""):'<div class="map-placeholder">'+(type==="上级文档"?"还没有上级文档":"还没有下级文档")+'</div>';
  root.innerHTML='<div class="map-caption"><span>当前文档及相邻关系</span><span>'+((data.truncated?"仅显示前 "+data.nodes.length+" 份文档 · ":""))+(parents.length+children.length+related.length)+' 条连接</span></div><div class="map-hierarchy"><div class="map-column">'+cards(parents,"上级文档")+'</div><span class="map-connector" aria-hidden="true">—</span><button id="map-current" class="map-node map-current"><small>'+esc(kindNames[current.kind])+'</small><strong>'+esc(current.title)+'</strong><span>打开文档 '+icon("arrow")+'</span></button><span class="map-connector" aria-hidden="true">—</span><div class="map-column">'+cards(children,"下级文档")+'</div></div><div class="map-related"><div class="section-label">关联文档</div><div class="map-related-grid">'+(related.length?related.map(n=>'<button class="map-related-card" data-map-focus="'+n.id+'">'+icon(documentIcon(n.kind))+'<span>'+esc(n.title)+'</span><span>↗</span></button>').join(""):'<p class="quiet">打开文档后点击“链接文档”添加关联。</p>')+'</div></div>';
  $("#map-current").onclick=()=>openDocument(current.id);root.querySelectorAll("[data-map-focus]").forEach(button=>button.onclick=()=>{state.relationFocus=Number(button.dataset.mapFocus);drawRelationMap();});
}
async function renderTrash(itemOffset=0,fileOffset=0){const data=await api("/api/trash?item_offset="+itemOffset+"&file_offset="+fileOffset);$("#page-content").innerHTML='<div class="standalone-page"><div class="standalone-heading"><div><h1>回收站</h1><p>误删的文档和附件可以在这里恢复。</p></div></div><div class="trash-grid">'+[["items","文档",data.items],["files","附件",data.files]].map(([type,label,rows])=>'<section class="plain-card"><div class="section-label">'+label+' · '+data.totals[type]+'</div>'+(rows.length?rows.map(item=>'<div class="trash-row"><div><strong>'+esc(item.title||item.name)+'</strong><small>'+esc(relative(item.deleted_at))+'</small></div><button class="button secondary small" data-trash-restore="'+type+':'+item.id+'">恢复</button><button class="quiet-button danger" data-trash-purge="'+type+':'+item.id+'">永久删除</button></div>').join(""):'<p class="empty-hint">这里是空的。</p>')+(data.next_offsets[type]!=null?'<button class="quiet-button" data-trash-more="'+type+'">加载更多</button>':"")+'</section>').join("")+'</div></div>';
  $$("[data-trash-restore]").forEach(button=>button.onclick=async()=>{const [type,id]=button.dataset.trashRestore.split(":");try{await post("/api/trash/"+type+"/"+id+"/restore",{});await renderTrash(itemOffset,fileOffset);refreshSidebar();toast("已恢复");}catch(error){toast(error.message,true);}});$$("[data-trash-purge]").forEach(button=>button.onclick=async()=>{if(!window.confirm("永久删除后无法恢复，确定继续吗？"))return;const [type,id]=button.dataset.trashPurge.split(":");try{await api("/api/trash/"+type+"/"+id,{method:"DELETE"});await renderTrash(itemOffset,fileOffset);toast("已永久删除");}catch(error){toast(error.message,true);}});$$("[data-trash-more]").forEach(button=>button.onclick=()=>renderTrash(button.dataset.trashMore==="items"?data.next_offsets.items:itemOffset,button.dataset.trashMore==="files"?data.next_offsets.files:fileOffset));
}
async function renderFiles(){const data=await api("/api/files?limit=200");$("#page-content").innerHTML='<div class="standalone-page"><div class="standalone-heading"><div><h1>附件管理</h1><p>图片、PDF 和其他附件。'+data.total+' 个文件 · '+formatBytes(data.total_bytes)+'</p></div></div><section class="plain-card file-manager">'+(data.files.length?data.files.map(file=>'<div class="managed-file"><a href="/files/'+file.id+'" target="_blank" rel="noopener">'+icon(file.content_type==="application/pdf"?"book":"document")+'<span><strong>'+esc(file.name)+'</strong><small>'+formatBytes(file.size)+(file.item_title?" · "+esc(file.item_title):" · 未关联文档")+'</small></span></a><button class="quiet-button" data-file-preview="'+file.id+'">打开</button><button class="quiet-button danger" data-file-trash="'+file.id+'">移入回收站</button></div>').join(""):'<p class="empty-hint">在文档中粘贴图片或上传 PDF，附件就会出现在这里。</p>')+'</section></div>';$$("[data-file-preview]").forEach(button=>button.onclick=()=>window.open("/files/"+button.dataset.filePreview+"?inline=1","_blank","noopener"));$$("[data-file-trash]").forEach(button=>button.onclick=async()=>{if(!window.confirm("将这个附件移入回收站？正文中的引用将暂时无法预览。"))return;try{await api("/api/files/"+button.dataset.fileTrash,{method:"DELETE"});await renderFiles();}catch(error){toast(error.message,true);}});}
function highlightSearchText(value,query){const raw=String(value??""),terms=[...new Set(String(query||"").trim().split(/\s+/).filter(Boolean))].sort((a,b)=>b.length-a.length).map(term=>term.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"));if(!terms.length)return esc(raw);const matcher=new RegExp(terms.join("|"),"giu");let match,last=0,html="";while((match=matcher.exec(raw))){html+=esc(raw.slice(last,match.index))+'<mark class="search-hit">'+esc(match[0])+'</mark>';last=matcher.lastIndex;if(!match[0])matcher.lastIndex++;}return html+esc(raw.slice(last));}
let searchTimer,searchVersion=0;
const searchResults=$("#search-results");
$("#global-search").oninput=event=>{
  clearTimeout(searchTimer);
  state.searchController?.abort();
  const version=++searchVersion,query=event.target.value.trim();
  searchResults.innerHTML=query?'<p class="empty-hint" role="status">正在搜索…</p>':'<p class="empty-hint">输入关键词开始搜索。</p>';
  if(query)searchTimer=setTimeout(()=>searchGlobal(query,version),160);
};
searchResults.addEventListener("click",event=>{
  const link=event.target.closest("a[data-search-id]");
  if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  if(!canLeave())return;
  $("#search-dialog").close();
  openDocument(link.dataset.searchId,true);
});
async function searchGlobal(query,version,offset=0,more=null){
  if(version!==searchVersion)return;
  state.searchController?.abort();
  const controller=new AbortController();
  state.searchController=controller;
  if(more)more.disabled=true;
  try{
    const params=new URLSearchParams({limit:"50",q:query,offset:String(offset)});
    const data=await api("/api/search?"+params,{signal:controller.signal});
    if(version!==searchVersion||state.searchController!==controller)return;
    const items=data.items.map(item=>'<a class="search-result" data-search-id="'+item.id+'" href="'+documentPath(item.id)+'">'+icon(documentIcon(item.kind))+'<span><strong>'+highlightSearchText(item.title,query)+'</strong><p>'+highlightSearchText(item.snippet||item.summary||"",query)+'</p><small>'+esc(kindNames[item.kind])+" · "+relative(item.updated_at)+'</small></span></a>');
    const files=data.files.map(file=>'<a class="search-result" href="/files/'+file.id+'" target="_blank" rel="noopener">'+icon("document")+'<span><strong>'+highlightSearchText(file.name,query)+'</strong><small>附件 · '+formatBytes(file.size)+'</small></span></a>');
    const restoreFocus=more&&document.activeElement===more,previous=more?.previousElementSibling;
    if(more)more.remove();
    else searchResults.replaceChildren();
    searchResults.insertAdjacentHTML("beforeend",items.concat(files).join(""));
    if(!offset&&!items.length&&!files.length){
      searchResults.innerHTML='<p class="empty-hint">没有找到匹配的内容。</p>';
    }
    if(data.next_offset!=null){
      const button=document.createElement("button");button.type="button";button.className="quiet-button search-more";
      button.textContent="加载更多结果";
      button.onclick=()=>searchGlobal(query,version,data.next_offset,button);
      searchResults.append(button);
    }
    if(restoreFocus)previous?.nextElementSibling?.focus({preventScroll:true});
  }catch(error){
    if(error.name==="AbortError"||version!==searchVersion)return;
    if(more){more.disabled=false;more.textContent="加载失败，点击重试";}
    else searchResults.innerHTML='<p class="error" role="alert">'+esc(error.message)+'</p>';
  }finally{if(state.searchController===controller)state.searchController=null;}
}
function openSearch(){if(!state.authenticated)return;$("#search-dialog").showModal();$("#global-search").focus();}
function setNavigation(open){$(".sidebar").classList.toggle("is-open",open);$("#sidebar-backdrop").classList.toggle("is-hidden",!open);$("#mobile-menu").setAttribute("aria-expanded",String(open));}
async function openAbout(){
  hideSettings();setNavigation(false);
  try{await loadEditor();if(state.authenticated)WorkmoireAbout.open(api);}catch(error){toast(error.message,true);}
}
$("#about-button").onclick=openAbout;$("#app-version").onclick=openAbout;
function hideSettings(){$("#settings-menu").classList.add("is-hidden");$("#settings-button").setAttribute("aria-expanded","false");}
$("#settings-button").onclick=()=>{const open=$("#settings-menu").classList.toggle("is-hidden");$("#settings-button").setAttribute("aria-expanded",String(!open));};
$$('[data-settings-page]').forEach(button=>button.onclick=()=>{hideSettings();goPage(button.dataset.settingsPage);});
function download(path,name){hideSettings();const a=document.createElement("a");a.href=path;a.download=name;document.body.append(a);a.click();a.remove();}
$("#export-data").onclick=()=>download("/api/export","workmoire-export.json");$("#export-archive").onclick=()=>download("/api/export-archive","workmoire-archive.zip");
$("#import-data").onclick=()=>{hideSettings();$("#import-input").click();};$("#import-archive").onclick=()=>{hideSettings();$("#import-archive-input").click();};
$("#import-input").onchange=async event=>{const file=event.target.files[0];if(!file||!canLeave())return;try{const data=JSON.parse(await file.text());if(!window.confirm("追加导入 "+(data.items?.length||0)+" 份文档？已有内容不会被覆盖。"))return;const result=await post("/api/import",data);toast("已导入 "+result.imported_items+" 份文档");await goPage("documents",true);refreshSidebar();}catch(error){toast(error.message,true);}finally{event.target.value="";}};
$("#import-archive-input").onchange=async event=>{const file=event.target.files[0];if(!file||!canLeave())return;if(!window.confirm("追加导入归档中的文档和附件？已有内容不会被覆盖。"))return;const form=new FormData();form.append("file",file);try{const result=await api("/api/import-archive",{method:"POST",body:form});toast("已导入 "+result.imported_items+" 份文档及 "+result.imported_files+" 个附件");await goPage("documents",true);refreshSidebar();}catch(error){toast(error.message,true);}finally{event.target.value="";}};
$("#change-password").onclick=()=>{hideSettings();$("#password-error").textContent="";$("#password-dialog").showModal();};$("#password-form").onsubmit=async event=>{event.preventDefault();try{await post("/api/password",{old_password:$("#old-password").value,new_password:$("#new-password").value});$("#old-password").value="";$("#new-password").value="";$("#password-dialog").close();toast("密码已更新");}catch(error){$("#password-error").textContent=error.message;}};
$("#logout").onclick=async()=>{if(!canLeave())return;try{await post("/api/logout",{});hideSettings();resetCurrent();state.authenticated=false;showAuthenticated(false);authMode(false);}catch(error){toast(error.message,true);}};
$$('[data-close]').forEach(button=>button.onclick=()=>$("#"+button.dataset.close).close());
$$('dialog').forEach(dialog=>dialog.addEventListener("click",event=>{if(event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}));
$$('.nav-item').forEach(button=>button.onclick=()=>goPage(button.dataset.page));$("#new-document").onclick=openTemplates;$("#brand-home").onclick=event=>{event.preventDefault();goPage("documents");};$("#global-search-trigger").onclick=openSearch;$("#shortcuts-button").onclick=()=>{hideSettings();$("#shortcuts-dialog").showModal();};$("#tag-library-button").onclick=()=>{setNavigation(false);openTags();};$("#mobile-menu").onclick=()=>setNavigation(!$(".sidebar").classList.contains("is-open"));$("#sidebar-backdrop").onclick=()=>setNavigation(false);
$("#symbol-grid").innerHTML="α β γ δ ε θ λ μ π σ φ ψ ω Δ Σ Ω ∂ ∇ ∫ ∑ ∏ √ ∞ ≈ ≠ ≤ ≥ ± × ÷ ∈ ∉ ⊂ ⊆ ∪ ∩ ∅ ∀ ∃ ⇒ ⇔ → ← ↔ · … ✓ ✗".split(" ").map(s=>'<button type="button" data-symbol="'+s+'">'+s+'</button>').join("");$$("[data-symbol]").forEach(button=>button.onclick=()=>{state.editor?.insertText(button.dataset.symbol);$("#symbol-dialog").close();});
document.addEventListener("click",event=>{if(!event.target.closest("#settings-button,#settings-menu"))hideSettings();if(!event.target.closest(".insert-menu")){$$(".insert-menu").forEach(menu=>menu.open=false);}});
document.addEventListener("keydown",event=>{if(!state.authenticated||event.defaultPrevented||event.isComposing)return;const mod=event.ctrlKey||event.metaKey,key=event.key.toLowerCase(),dialog=$('dialog[open]');if(mod&&key==="k"){event.preventDefault();if(!dialog&&state.editor?.selection().text)editorCommand("link");else openSearch();}if(mod&&key==="f"&&state.editor&&!dialog){event.preventDefault();state.editor.showFind();}if(mod&&event.shiftKey&&key==="n"){event.preventDefault();openTemplates();}if(mod&&key==="s"&&state.current&&!dialog){event.preventDefault();saveDocument();}if(key==="escape"){const menuOpen=Boolean($(".insert-menu[open],.save-options-menu:not([hidden])"));hideSettings();setNavigation(false);$$(".insert-menu").forEach(menu=>menu.open=false);if(state.focus&&!dialog&&!menuOpen){setFocusMode(false);$("#focus-mode")?.focus({preventScroll:true});}}});
window.addEventListener("beforeunload",event=>{if(dirty()||state.pendingTransfers>0){writeDraft();event.preventDefault();event.returnValue="";}});
async function serviceStatus(){try{const r=await fetch("/healthz",{cache:"no-store",signal:AbortSignal.timeout(5000)});if(!r.ok)throw Object.assign(new Error("服务连接异常"),{status:r.status});$("#service-status").classList.remove("is-offline");$("#service-status").title="服务在线";}catch(error){$("#service-status").classList.add("is-offline");$("#service-status").title="服务连接异常";autosave.availabilityFailed(syncFailure(error));}}
function collapseNavigation(collapsed){document.body.classList.toggle("navigation-collapsed",collapsed);const button=$("#navigation-toggle");button.setAttribute("aria-expanded",String(!collapsed));button.setAttribute("aria-label",collapsed?"展开侧边栏":"收起侧边栏");button.title=button.getAttribute("aria-label");try{localStorage.setItem("workmoire:navigation-collapsed",String(collapsed));}catch{}state.editor?.measure();}
$("#navigation-toggle").onclick=()=>collapseNavigation(!document.body.classList.contains("navigation-collapsed"));
try{collapseNavigation(localStorage.getItem("workmoire:navigation-collapsed")==="true");}catch{}
syncWarning=WorkmoireAutosave.warning({controller:autosave,getState:syncState,save:saveDocument,copyDraft:()=>{if(state.current&&state.editor)copyText(($('#edit-title')?.value?'# '+$('#edit-title').value+'\n\n':'')+state.editor.getValue());},login:()=>{writeDraft();state.authenticated=false;$$('dialog[open]').forEach(d=>d.close());showAuthenticated(false);authMode(false);$('#auth-username').focus();},resolveConflict:()=>{$('#load-current-version')?.click();}});
hydrateIcons();serviceStatus();setInterval(serviceStatus,60000);boot();

// Re-measure after local font subsets load, including multiline Chinese titles.
document.fonts?.addEventListener("loadingdone",()=>{fitTitle();state.editor?.measure();});

let layoutFrame;
window.addEventListener("resize",()=>{cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(()=>{fitTitle();dockBugReport();$$(".insert-menu[open]").forEach(positionInsertMenu);state.editor?.measure();if(innerWidth>760)setNavigation(false);});});
