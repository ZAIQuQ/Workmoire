const {test:base,expect}=require('@playwright/test');
const workspaceOrigin=()=>`http://127.0.0.1:${process.env.WORKMOIRE_TEST_PORT}`;
const shareOrigin=()=>`http://127.0.0.1:${process.env.WORKMOIRE_TEST_SHARE_PORT}`;
const test=base.extend({baseURL:async ({},use)=>await use(workspaceOrigin())});
async function expectShareLink(page){
 const field=page.locator('#share-link');
 await expect(field).toHaveValue(/\/s\/[A-Za-z0-9]{43}$/);
 expect(new URL(await field.inputValue()).origin).toBe(shareOrigin());
}
const releaseVersion=require('../package.json').version;
test.beforeEach(async({page},info)=>{if(!info.tags.includes('@background-autosave'))await page.addInitScript(()=>{globalThis.__WORKMOIRE_TEST_MANUAL_SAVE__=true;});});
// Existing editor tests explicitly exercise manual saves; default-on behavior has its own coverage.
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=','base64');
async function login(page){await page.goto('/');await page.locator('#auth-username').fill('demo-reader');await page.locator('#auth-password').fill('synthetic-password');await page.locator('#auth-submit').click();await expect(page.locator('#item-list')).toBeVisible();await expect(page.locator('#list-total')).toContainText('份文档');}
async function blank(page,title){await page.locator('#new-document').click();await page.locator('[data-template="blank"]').click();await page.locator('#edit-title').fill(title);await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','true');}
async function setContent(page,text){await page.evaluate(text=>state.editor.setValue(text),text);}
async function content(page){return page.evaluate(()=>state.editor.getValue());}
async function native(page){return page.evaluate(()=>state.editor.getNative());}
async function save(page){await page.locator('#save-content').click();await expect(page.locator('#save-state')).toHaveText('已保存');}
async function insert(page,command){await page.locator('.editor-toolbar .block-insert-menu > summary').click();await page.locator('.editor-toolbar .insert-options [data-command="'+command+'"]').click();}
async function reopen(page,id){
 const path='/documents/'+id;
 if(new URL(page.url()).pathname===path)await page.reload();
 else await page.goto(path);
 await expect(page.locator('.rich-document')).toBeVisible();
}

test('sign-in and the catalogue load before the editor bundle, which loads once on document open',async({page})=>{
 const editorRequests=[];
 let release;
 const held=new Promise(resolve=>release=resolve);
 await page.route('**/static/vendor/editor.js?*',async route=>{
  editorRequests.push(route.request().url());
  await held;
  await route.continue();
 });
 try{
  await login(page);
  await expect(page.locator('[data-open="1"]')).toBeVisible();
  expect(editorRequests).toHaveLength(0);
  await page.locator('[data-open="1"]').click();
  await expect.poll(()=>editorRequests.length).toBe(1);
  await expect(page.locator('.rich-document')).toHaveCount(0);
 }finally{release();}
 await expect(page.locator('.rich-document')).toBeVisible();
 await page.locator('[data-open="2"]').click();
 await expect(page.locator('#edit-title')).toHaveValue('Attention Is All You Need');
 expect(editorRequests).toHaveLength(1);
});

test('document URLs survive login, reload, browser history and a missing document',async({page})=>{
 await page.goto('/documents/1');
 await expect(page.locator('#auth-username')).toBeVisible();
 await page.locator('#auth-username').fill('demo-reader');
 await page.locator('#auth-password').fill('synthetic-password');
 await page.locator('#auth-submit').click();
 await expect(page.locator('#edit-title')).toHaveValue('关于稀疏注意力的一点想法');
 await expect(page).toHaveURL(/\/documents\/1$/);
 await expect(page.locator('[data-open="2"]')).toHaveAttribute('href','/documents/2');
 await page.locator('[data-open="2"]').click();
 await expect(page).toHaveURL(/\/documents\/2$/);
 await expect(page.locator('#edit-title')).toHaveValue('Attention Is All You Need');
 await page.goBack();
 await expect(page.locator('#edit-title')).toHaveValue('关于稀疏注意力的一点想法');
 await page.goForward();
 await expect(page.locator('#edit-title')).toHaveValue('Attention Is All You Need');
 await page.reload();
 await expect(page.locator('#edit-title')).toHaveValue('Attention Is All You Need');
 await page.goto('/documents/9999999999999999999');
 await expect(page.locator('.document-route-status')).toContainText('文档不存在或已移入回收站');
 await expect(page.locator('.rich-document')).toHaveCount(0);
 await page.locator('#exit-document-route').click();
 await expect(page).toHaveURL(/\/$/);
});

test('opening from the relationship graph displays the body before the catalogue and only loads details on demand',async({page})=>{
 await login(page);
 await page.locator('[data-page="relations"]').click();
 await expect(page.locator('#map-current')).toBeVisible();
 const details=[];
 page.on('request',request=>{
  const url=new URL(request.url());
  if(/\/api\/items\/\d+\/(links|revisions)$/.test(url.pathname)||url.pathname==='/api/item-candidates'||url.searchParams.has('item_id')&&url.pathname==='/api/files'){
   details.push(url.pathname);
  }
 });
 let release;
 const held=new Promise(resolve=>release=resolve);
 await page.route('**/api/items?*',async route=>{await held;await route.continue();});
 try{
  await page.locator('#map-current').click();
  await expect(page.locator('.rich-document')).toBeVisible();
  await expect(page).toHaveURL(/\/documents\/\d+$/);
  expect(details).toEqual([]);
  await page.locator('#inspector-toggle').click();
  await expect.poll(()=>details.length).toBe(4);
 }finally{release();}
});

test('saving releases the editor while the catalogue refresh is still pending',async({page})=>{
 await login(page);
 await blank(page,'后台刷新目录的独立测试文档');
 await setContent(page,'初次保存正文');
 await save(page);
 await setContent(page,'保存后可以立即导航');
 let release,started;
 const held=new Promise(resolve=>release=resolve),requested=new Promise(resolve=>started=resolve);
 await page.route('**/api/items?*',async route=>{
  started();
  await held;
  await route.continue().catch(()=>{});
 });
 try{
  await page.locator('#save-content').click();
  await requested;
  await expect(page.locator('#save-state')).toHaveText('已保存');
  await page.locator('[data-open="3"]').click();
  await expect(page.locator('#edit-title')).toHaveValue('本周研究待办');
 }finally{release();}
});
test('browser back and reload restore the saved document reading position and caret',async({page})=>{
 await login(page);
 await blank(page,'跨文档阅读位置');
 const body=Array.from({length:75},(_,i)=>'## 第 '+i+' 节\n\n'+('段落内容和页内位置。'.repeat(10))).join('\n\n');
 await setContent(page,body);
 await save(page);
 const id=await page.evaluate(()=>state.current.id);
 const view=page.locator('.rich-editor-scroll');
 await page.evaluate(()=>{
  const editor=state.editor.tiptap;
  editor.commands.setTextSelection({from:1089,to:1088});
 });
 await view.evaluate(el=>{el.scrollTop=1800;});
 const stored=await view.evaluate(el=>el.scrollTop);
 expect(stored).toBeGreaterThan(1000);
 const selection=await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON());
 await page.locator('[data-open="3"]').click();
 await expect(page).toHaveURL(/\/documents\/3$/);
 await page.goBack();
 await expect(page).toHaveURL(new RegExp('/documents/'+id+'$'));
 await expect.poll(()=>view.evaluate(el=>el.scrollTop)).toBeGreaterThan(stored-160);
 await expect.poll(()=>page.evaluate(()=>state.editor.tiptap.state.selection.toJSON())).toEqual(selection);
 await reopen(page,id);
 await expect.poll(()=>view.evaluate(el=>el.scrollTop)).toBeGreaterThan(stored-160);
 const {item}=await (await page.request.get('/api/items/'+id)).json();
 const changed=await page.request.put('/api/items/'+id,{
  data:{...item,content:'库中保存的新版正文',rich_content:null,base_updated_at:item.updated_at}
 });
 expect(changed.ok()).toBeTruthy();
 await reopen(page,id);
 await expect(page.locator('.rich-document')).toHaveText('库中保存的新版正文');
 expect(await view.evaluate(el=>el.scrollTop)).toBe(0);
});

test('a late document response cannot replace the latest selection',async({page})=>{
 await login(page);
 let release;
 const held=new Promise(resolve=>release=resolve);
 const first=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/items/1');
 await page.route('**/api/items/1',async route=>{await held;await route.continue().catch(()=>{});});
 try{
  await page.locator('[data-open="1"]').click();
  await first;
  await page.locator('[data-open="3"]').click();
  await expect(page.locator('#edit-title')).toHaveValue('本周研究待办');
 }finally{release();}
 await expect(page).toHaveURL(/\/documents\/3$/);
});

test('browser back respects draft confirmation and new documents receive a permanent URL on save',async({page})=>{
 await login(page);
 await blank(page,'文档路由测试');
 await setContent(page,'已保存正文');
 await save(page);
 const id=await page.evaluate(()=>state.current.id);
 await expect(page).toHaveURL(new RegExp('/documents/'+id+'$'));
 await setContent(page,'本机未保存正文');
 page.once('dialog',dialog=>dialog.dismiss());
 await page.evaluate(()=>history.back());
 await expect(page).toHaveURL(new RegExp('/documents/'+id+'$'));
 await expect(page.locator('.rich-document')).toHaveText('本机未保存正文');
 page.once('dialog',dialog=>dialog.accept());
 await page.evaluate(()=>history.back());
 await expect(page).toHaveURL(/\/$/);
 await expect(page.locator('.rich-document')).toHaveCount(0);
 await page.goForward();
 await expect(page.locator('#restore-draft')).toBeVisible();
 await page.locator('#restore-draft').click();
 await expect(page.locator('.rich-document')).toHaveText('本机未保存正文');
});

for(const {platform,shortcut,hint} of [
 {platform:'MacIntel',shortcut:'Meta+h',hint:'⌘ + H'},
 {platform:'Linux x86_64',shortcut:'Control+Shift+h',hint:'Ctrl + Shift + H'},
]){
 test(`text highlighting toggles with the ${platform} shortcut`,async({page})=>{
  await page.addInitScript(platform=>Object.defineProperty(navigator,'platform',{value:platform}),platform);
  await login(page);
  await blank(page,'高亮快捷键');
  await setContent(page,'Keep this word plain');
  const editor=page.locator('.rich-document');
  await page.evaluate(()=>{
   state.editor.tiptap.commands.setTextSelection({from:6,to:10});
   state.editor.tiptap.view.focus();
  });
  await expect(editor).toBeFocused();
  await expect(page.locator('.editor-toolbar [data-command="highlight"]')).toHaveAttribute('data-tooltip','文字高亮 · '+hint);
  await page.keyboard.press(shortcut);
  await expect(editor.locator('mark')).toHaveText('this');
  await page.keyboard.press(shortcut);
  await expect(editor.locator('mark')).toHaveCount(0);
  await expect(editor).toHaveText('Keep this word plain');
 });
}

test('legacy documents open as native editable blocks and retain math, code, tables and tasks',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));await login(page);await expect(page.locator('.main-nav .nav-item')).toHaveCount(3);
 await page.locator('[data-open="1"]').click();await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','true');await expect(page.locator('#save-state')).toHaveText('已保存');await expect(page.locator('.rich-bubble-menu')).toBeHidden();expect(await page.evaluate(()=>document.documentElement.scrollHeight)).toBeLessThanOrEqual(1000);
 await expect(page.locator('.rich-document .katex')).toHaveCount(2);await expect(page.locator('.rich-document table')).toHaveCount(1);await expect(page.locator('.native-code-block .hljs-keyword').first()).toBeVisible();await expect(page.locator('.cm-content')).toHaveCount(0);
 await page.locator('.rich-document li[data-type="taskItem"] input').first().check();await expect.poll(()=>content(page)).toContain('- [x] 比较局部窗口');await save(page);
 const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('.rich-document li[data-type="taskItem"] input').first()).toBeChecked();await expect(page.locator('.rich-document .katex')).toHaveCount(2);
 await page.screenshot({path:'artifacts/rich/editor-desktop.png',fullPage:true});expect(errors).toEqual([]);
});

test('native bold, underline, color and alignment survive drafts, save and reload',async({page})=>{
 await login(page);await blank(page,'浏览器测试：富文本格式与草稿');await page.locator('.rich-document').click();await page.keyboard.insertText('中文与 English');await page.keyboard.press('Control+a');await expect(page.locator('.rich-bubble-menu')).toBeVisible();
 await page.locator('.editor-toolbar [data-command="bold"]').click();await page.locator('.editor-toolbar [data-command="underline"]').click();await expect(page.locator('.rich-document strong')).toContainText('中文');await expect(page.locator('.rich-document u')).toContainText('English');
 await page.locator('.text-color-menu > summary').click();await page.locator('#text-color').fill('#2458c5');await page.locator('.editor-toolbar [data-command="align-center"]').click();await expect(page.locator('.rich-document > p').first()).toHaveCSS('text-align','center');
 await save(page);const id=await page.evaluate(()=>state.current.id);const before=await native(page);await reopen(page,id);expect((await native(page)).document).toEqual(before.document);
 await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.insertText(' 草稿新增内容');await page.waitForTimeout(1000);
 page.once('dialog',dialog=>dialog.accept());await page.locator('[data-page="papers"]').click();await page.locator('[data-page="documents"]').click();await page.locator('[data-open="'+id+'"]').click();await page.locator('#restore-draft').click();await expect(page.locator('.rich-document')).toContainText('草稿新增内容');await expect(page.locator('.rich-document u')).toBeVisible();await save(page);
});

test('slash insertion and editable table rows, columns and widths persist',async({page})=>{
 await login(page);await blank(page,'浏览器测试：表格');await page.locator('.rich-document').click();await page.keyboard.type('/table');await expect(page.locator('.rich-slash-menu')).toBeVisible();await page.locator('.rich-slash-menu button').filter({hasText:'可直接编辑'}).click();
 const table=page.locator('.rich-document table');await expect(table.locator('tr')).toHaveCount(3);await table.locator('th').first().click();await page.keyboard.insertText('方法');await page.keyboard.press('Tab');await page.keyboard.insertText('结果');
 await expect(page.locator('#table-toolbar')).toBeVisible();await page.locator('#table-toolbar [data-command="row-after"]').click();await expect(table.locator('tr')).toHaveCount(4);await page.locator('#table-toolbar [data-command="column-after"]').click();await expect(table.locator('tr').first().locator('th,td')).toHaveCount(4);
 const cell=await table.locator('tr').first().locator('th,td').first().boundingBox();await page.mouse.move(cell.x+cell.width-1,cell.y+10);await page.mouse.down();await page.mouse.move(cell.x+cell.width+55,cell.y+10,{steps:6});await page.mouse.up();
 await expect.poll(async()=>JSON.stringify((await native(page)).document)).toMatch(/"colwidth":\[\d+/);await save(page);const id=await page.evaluate(()=>state.current.id),before=await native(page);await reopen(page,id);expect((await native(page)).document).toEqual(before.document);await expect(page.locator('.rich-document table')).toContainText('方法');await expect(page.locator('.rich-document table')).toContainText('结果');
});

test('formula dialog edits rendered equations and inline input rules create real math nodes',async({page})=>{
 await login(page);await blank(page,'浏览器测试：公式');await insert(page,'formula');const equation='\\sum_{i=1}^{n}i=\\frac{n(n+1)}{2}';await page.locator('.math-dialog textarea').fill(equation);await expect(page.locator('.math-dialog-preview .katex')).toBeVisible();await page.locator('.math-dialog button[type="submit"]').click();await expect(page.locator('.native-block-math .katex')).toBeVisible();
 await page.locator('.native-block-math').click();await page.locator('.math-dialog textarea').fill('E=mc^2');await page.locator('.math-dialog button[type="submit"]').click();await expect(page.locator('.native-block-math')).toHaveAttribute('data-latex','E=mc^2');
 await page.locator('.rich-document > p').last().click();await page.keyboard.type('$x^2$');await expect(page.locator('.native-inline-math')).toBeVisible();await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('.native-block-math')).toHaveAttribute('data-latex','E=mc^2');await expect(page.locator('.native-inline-math')).toHaveAttribute('data-latex','x^2');
});

test('inline code at the start of a paragraph leaves room for ordinary text before it',async({page})=>{
 await page.addInitScript(()=>Object.defineProperty(navigator,'platform',{value:'MacIntel'}));
 await login(page);await blank(page,'浏览器测试：行内代码前插入文字');await setContent(page,'sample()');await page.evaluate(()=>{state.editor.tiptap.commands.setTextSelection({from:1,to:9});state.editor.tiptap.view.focus();});await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.press('Meta+e');await expect(page.locator('.rich-document p > code')).toHaveText('sample()');
 const code=page.locator('.rich-document p > code');const bounds=await code.boundingBox();await page.mouse.click(bounds.x+1,bounds.y+bounds.height/2);await expect.poll(()=>page.evaluate(()=>state.editor.tiptap.state.selection.empty)).toBe(true);await expect.poll(()=>page.evaluate(()=>state.editor.tiptap.state.selection.$from.parentOffset)).toBe(0);await page.keyboard.press('Tab');await expect(page.locator('.rich-document > p').first()).toHaveAttribute('data-block-indent','1');await page.keyboard.press('Shift+Tab');await page.keyboard.press('Space');await page.keyboard.insertText('说明 ');await expect(code).toHaveText('sample()');await page.keyboard.press('Meta+b');await page.keyboard.insertText('加粗');await expect(page.locator('.rich-document strong')).toHaveText('加粗');await page.keyboard.press('Meta+b');await expect.poll(()=>page.locator('.rich-document > p').first().textContent()).toBe(' 说明 加粗sample()');expect(await content(page)).not.toMatch(/[\u200b\ufeff]/);await save(page);const id=await page.evaluate(()=>state.current.id),before=await native(page);await reopen(page,id);expect((await native(page)).document).toEqual(before.document);await expect(code).toHaveText('sample()');await expect.poll(()=>page.locator('.rich-document > p').first().textContent()).toBe(' 说明 加粗sample()');
});

test('inline code keyboard boundaries leave code intact and never insert phantom spacer characters',async({page})=>{
 await login(page);await blank(page,'浏览器测试：行内代码边界');await setContent(page,'`sample()`');await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);const code=page.locator('.rich-document p > code');
 const caret=async position=>{await page.evaluate(position=>{state.editor.tiptap.commands.setTextSelection(position);state.editor.tiptap.view.focus();},position);await expect(page.locator('.rich-document')).toBeFocused();};
 await caret(1);const initial=await native(page);await page.evaluate(()=>state.editor.tiptap.commands.setCode());await expect(page.locator('.editor-toolbar [data-command="inline-code"]')).toHaveAttribute('aria-pressed','true');await page.keyboard.press('ArrowLeft');await expect(page.locator('.editor-toolbar [data-command="inline-code"]')).toHaveAttribute('aria-pressed','false');await expect.poll(()=>page.evaluate(()=>state.editor.tiptap.state.selection.from)).toBe(1);expect((await native(page)).document).toEqual(initial.document);await page.keyboard.insertText('Before ');await expect(code).toHaveText('sample()');await page.keyboard.press('Control+z');await expect(page.locator('.rich-document > p').first()).toHaveText('sample()');expect((await native(page)).document).toEqual(initial.document);
 await caret(9);await page.evaluate(()=>state.editor.tiptap.commands.setCode());await expect(page.locator('.editor-toolbar [data-command="inline-code"]')).toHaveAttribute('aria-pressed','true');await page.keyboard.press('ArrowRight');await expect(page.locator('.editor-toolbar [data-command="inline-code"]')).toHaveAttribute('aria-pressed','false');expect((await native(page)).document).toEqual(initial.document);await page.keyboard.insertText(' after');await expect(code).toHaveText('sample()');await expect(page.locator('.rich-document > p').first()).toHaveText('sample() after');await caret(3);await page.keyboard.insertText('X');await expect(code).toHaveText('saXmple()');expect(await content(page)).not.toMatch(/[\u200b\ufeff]/);await save(page);await reopen(page,id);await expect(code).toHaveText('saXmple()');
});

test('inline code boundaries accept native Chinese composition in headings, lists and table cells',async({page})=>{
 await login(page);await blank(page,'浏览器测试：行内代码中文输入');const cdp=await page.context().newCDPSession(page);
 for(const body of ['`sample()`','## `sample()`','- `sample()`','| Code |\n| --- |\n| `sample()` |']){
  await setContent(page,body);await page.evaluate(()=>{let first;state.editor.tiptap.state.doc.descendants((node,pos)=>{if(first===undefined&&node.isText&&node.marks.some(mark=>mark.type.name==='code'))first=pos;});state.editor.tiptap.commands.setTextSelection(first);state.editor.tiptap.view.focus();});await expect(page.locator('.rich-document')).toBeFocused();const code=page.locator('.rich-document code');
  for(const text of ['ce','c']){await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});await expect.poll(()=>page.evaluate(()=>state.editor.getText())).toContain(text+'sample()');}
  await cdp.send('Input.insertText',{text:'前'});await expect.poll(()=>page.evaluate(()=>state.editor.isComposing())).toBe(false);await expect(code).toHaveText('sample()');const data=await native(page);expect(JSON.stringify(data)).not.toMatch(/[\u200b\ufeff]/);await expect.poll(()=>page.evaluate(()=>state.editor.getText())).toContain('前sample()');
 }
});

test('Tab indents paragraphs and headings while retaining editor focus, rich marks and undo',async({page})=>{
 await login(page);await blank(page,'浏览器测试：Tab 缩进');await setContent(page,'**第一段**\n\n## 第二段\n\n第三段');await page.locator('.rich-document > p').first().click();await page.keyboard.press('Home');const before=await native(page);await page.keyboard.press('Tab');await expect(page.locator('.rich-document > p').first()).toHaveAttribute('data-block-indent','1');await expect(page.locator('.rich-document')).toBeFocused();await expect(page.locator('.rich-document strong')).toHaveText('第一段');await page.keyboard.press('Control+z');await expect(page.locator('.rich-document > p').first()).not.toHaveAttribute('data-block-indent');expect((await native(page)).document).toEqual(before.document);await page.keyboard.press('Control+Shift+z');await expect(page.locator('.rich-document > p').first()).toHaveAttribute('data-block-indent','1');await page.keyboard.press('Shift+Tab');await expect(page.locator('.rich-document > p').first()).not.toHaveAttribute('data-block-indent');await page.keyboard.press('Shift+Tab');await expect(page.locator('.rich-document')).toBeFocused();
 await page.evaluate(()=>{const doc=state.editor.tiptap.state.doc;state.editor.tiptap.commands.setTextSelection({from:1,to:doc.child(0).nodeSize+doc.child(1).nodeSize-1});});await page.keyboard.press('Tab');await expect(page.locator('.rich-document > p').first()).toHaveAttribute('data-block-indent','1');await expect(page.locator('.rich-document h2')).toHaveAttribute('data-block-indent','1');await expect(page.locator('.rich-document > p').last()).not.toHaveAttribute('data-block-indent');await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('.rich-document h2')).toHaveAttribute('data-block-indent','1');await page.locator('[data-mode="read"]').click();await expect(page.locator('.rich-document h2')).toHaveAttribute('data-block-indent','1');await page.locator('[data-mode="write"]').click();await page.locator('.rich-document > p').last().click();await page.keyboard.press('Escape');await expect(page.locator('#heading-tool')).toBeFocused();
});

test('Tab nests lists and indents whole code lines without replacing selected source',async({page})=>{
 await login(page);await blank(page,'浏览器测试：列表与代码缩进');
 for(const body of ['- First\n- Second','- [ ] First\n- [ ] Second']){
  await setContent(page,body);await page.locator('.rich-document li p').last().click();await expect.poll(()=>page.evaluate(()=>state.editor.tiptap.state.selection.$from.parent.textContent)).toBe('Second');await page.keyboard.press('Tab');await expect(page.locator('.rich-document li li')).toHaveCount(1);await expect(page.locator('.rich-document li li')).toContainText('Second');await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.press('Shift+Tab');await expect(page.locator('.rich-document li li')).toHaveCount(0);await page.locator('.rich-document li p').first().click();await expect.poll(()=>page.evaluate(()=>state.editor.tiptap.state.selection.$from.parent.textContent)).toBe('First');const first=await native(page);await page.keyboard.press('Tab');expect((await native(page)).document).toEqual(first.document);await expect(page.locator('.rich-document')).toBeFocused();
 }
 await setContent(page,'```python\nalpha()\nbeta()\ngamma()\n```');
 const range=async(from,to=from)=>{await page.evaluate(({from,to})=>{let start;state.editor.tiptap.state.doc.descendants((node,pos)=>{if(start===undefined&&node.type.name==='codeBlock')start=pos+1;});state.editor.tiptap.commands.setTextSelection({from:start+from,to:start+to});state.editor.tiptap.view.focus();},{from,to});await expect(page.locator('.rich-document')).toBeFocused();};
 const code=()=>page.locator('.native-code-block code').textContent();
 await range(0,8);await page.keyboard.press('Tab');await expect.poll(code).toBe('    alpha()\nbeta()\ngamma()');await page.keyboard.press('Shift+Tab');await expect.poll(code).toBe('alpha()\nbeta()\ngamma()');
 await range(2,10);await page.keyboard.press('Tab');await expect.poll(code).toBe('    alpha()\n    beta()\ngamma()');await page.keyboard.press('Shift+Tab');await expect.poll(code).toBe('alpha()\nbeta()\ngamma()');await range(0);await page.keyboard.press('Tab');await expect.poll(code).toBe('    alpha()\nbeta()\ngamma()');await page.keyboard.press('Control+z');await expect.poll(code).toBe('alpha()\nbeta()\ngamma()');await page.keyboard.press('Shift+Tab');await expect(page.locator('.rich-document')).toBeFocused();await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect.poll(code).toBe('alpha()\nbeta()\ngamma()');await page.evaluate(()=>state.editor.tiptap.commands.setContent({type:'doc',content:[{type:'codeBlock',attrs:{language:'python'},content:[{type:'text',text:'\n\talpha()\n  beta()'}]},{type:'paragraph'}]}));await range(0,1);await page.keyboard.press('Tab');await expect.poll(code).toBe('    \n\talpha()\n  beta()');await page.keyboard.press('Shift+Tab');await expect.poll(code).toBe('\n\talpha()\n  beta()');await range(1,18);await page.keyboard.press('Shift+Tab');await expect.poll(code).toBe('\nalpha()\nbeta()');
});

test('Tab keeps table navigation, respects IME composition, and indentation survives sharing',async({page,browser})=>{
 await login(page);await blank(page,'浏览器测试：Tab 边界');await insert(page,'table');const table=page.locator('.rich-document table');await table.locator('th').first().click();await page.keyboard.press('Shift+Tab');await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.insertText('First');await page.keyboard.press('Tab');await page.keyboard.insertText('Second');await expect(table.locator('th').nth(1)).toContainText('Second');await table.locator('td').last().click();await expect.poll(()=>page.evaluate(()=>state.editor.tiptap.can().goToNextCell())).toBe(false);await page.keyboard.press('Tab');await expect(table.locator('tr')).toHaveCount(4);await expect(page.locator('.rich-document')).toBeFocused();
 await setContent(page,'## 缩进标题\n\n正文');await page.locator('.rich-document h2').click();const before=await native(page);const prevented=await page.evaluate(()=>{const event=new KeyboardEvent('keydown',{key:'Tab',isComposing:true,bubbles:true,cancelable:true});document.querySelector('.rich-document').dispatchEvent(event);return event.defaultPrevented;});expect(prevented).toBe(false);expect((await native(page)).document).toEqual(before.document);await page.keyboard.press('Tab');await page.keyboard.press('Tab');await save(page);
 await page.locator('#share-document').click();await page.locator('#share-create').click();await expect(page.locator('#share-link')).toHaveValue(/\/s\/[A-Za-z0-9]{43}$/);const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()};const context=await browser.newContext(),guest=await context.newPage();try{await unlockShare(guest,share);await expect(guest.locator('.rich-document h2')).toHaveAttribute('data-block-indent','2');await expect(guest.locator('.rich-document h2')).toHaveCSS('margin-inline-start',/px$/);}finally{await context.close();}
});

test('formatted HTML paste and Chinese composition work while imported Markdown HTML stays inert',async({page})=>{
 await login(page);await blank(page,'浏览器测试：粘贴与中文输入');await page.locator('.rich-document').click();
 await page.evaluate(()=>{const data=new DataTransfer();data.setData('text/html','<p><strong>跨格式</strong><span style="color:rgb(36, 88, 197)">查找文字</span> <a href="https://example.org/" onclick="window.injected=1">来源</a></p>');data.setData('text/plain','跨格式查找文字 来源');document.querySelector('.rich-document').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));});
 await expect(page.locator('.rich-document strong')).toContainText('跨格式');await expect(page.locator('.rich-document a')).toHaveAttribute('href','https://example.org/');expect(await page.evaluate(()=>window.injected)).toBeUndefined();await save(page);
 await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.evaluate(()=>document.querySelector('.rich-document').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));await page.keyboard.insertText(' 中文组合输入');await page.evaluate(()=>document.querySelector('.rich-document').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'中文组合输入'})));await expect.poll(()=>content(page)).toContain('中文组合输入');
 await page.keyboard.press('Control+f');await page.locator('.rich-findbar input').fill('跨格式查找');await expect(page.locator('.rich-findbar > span')).toHaveText('1 / 1');await page.locator('.rich-findbar [data-rich-command="find-close"]').click();
 await setContent(page,'<img src=x onerror="window.injected=1">\n\n[unsafe](javascript:alert(1))');await expect(page.locator('.rich-document img')).toHaveCount(0);await expect(page.locator('.rich-document a[href^="javascript"]')).toHaveCount(0);expect(await page.evaluate(()=>window.injected)).toBeUndefined();await expect(page.locator('.rich-document')).toContainText('<img');await save(page);
});

test('authenticated images paste once and the native PDF keeps zoom while editing and changing views',async({page,request})=>{
 await login(page);await blank(page,'浏览器测试：图片与 PDF');await page.locator('#asset-input').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:pixel});await expect(page.locator('.rich-document img')).toHaveCount(1);await expect.poll(()=>page.locator('.rich-document img').evaluate(el=>el.naturalWidth)).toBeGreaterThan(0);
 await page.evaluate(bytes=>{const data=new DataTransfer();data.items.add(new File([new Uint8Array(bytes)],'pasted.png',{type:'image/png'}));document.querySelector('.rich-document').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));},Array.from(pixel));await expect(page.locator('.rich-document img')).toHaveCount(2);
 const pdf=await (await page.request.get('/files/'+('b'.repeat(32))+'?inline=1')).body();await page.locator('#asset-input').setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:pdf});await expect(page.locator('.native-pdf iframe')).toHaveCount(1);
 const reader=page.frameLocator('.native-pdf iframe');await expect(reader.locator('.page canvas').first()).toBeVisible();await expect(reader.locator('.textLayer')).toContainText('Workmoire');await reader.locator('#pdf-zoom').selectOption('1.5');await page.evaluate(()=>window.originalPDF=document.querySelector('.native-pdf iframe'));
 await page.locator('.rich-document > p').last().click();await page.keyboard.insertText('继续记录阅读笔记。');expect(await page.evaluate(()=>window.originalPDF===document.querySelector('.native-pdf iframe'))).toBeTruthy();await expect(reader.locator('#pdf-zoom')).toHaveValue('1.5');
 await page.locator('button[data-mode="read"]').click();await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');await expect(reader.locator('#pdf-zoom')).toHaveValue('1.5');await page.locator('button[data-mode="write"]').click();await save(page);
 const id=await page.evaluate(()=>state.current.id),files=(await (await page.request.get('/api/files?item_id='+id)).json()).files;expect(files).toHaveLength(3);const file=files.find(f=>f.name==='fixture.pdf');const range=await page.request.get('/files/'+file.id+'?inline=1',{headers:{Range:'bytes=0-4'}});expect(range.status()).toBe(206);expect((await range.body()).toString()).toBe('%PDF-');expect((await request.get('/files/'+file.id+'?inline=1')).status()).toBe(401);
});

test('native document references navigate and trash remains reversible',async({page})=>{
 await login(page);await blank(page,'浏览器测试：关联文档');await page.locator('#document-link-button').click();await page.locator('#link-search').fill('稀疏注意力');await page.locator('[data-link-id="1"]').click();await expect(page.locator('.native-reference')).toContainText('稀疏注意力');await save(page);const id=await page.evaluate(()=>state.current.id);
 const links=await (await page.request.get('/api/items/'+id+'/links')).json();expect(links.items.some(x=>x.id===1)).toBeTruthy();await page.locator('[data-page="relations"]').click();await page.locator('[data-focus-id="'+id+'"]').click();await expect(page.locator('.map-related-card')).toHaveCount(1);await page.locator('#map-current').click();await page.locator('#inspector-toggle').click();page.once('dialog',dialog=>dialog.accept());await page.locator('#delete-document').click();await expect(page.locator('#editor .editor-welcome')).toBeVisible();await page.locator('#settings-button').click();await page.locator('[data-settings-page="trash"]').click();await page.locator('[data-trash-restore="items:'+id+'"]').click();await expect.poll(async()=>(await page.request.get('/api/items/'+id)).status()).toBe(200);
});

test('document relations remain usable without horizontal overflow on phones',async({page})=>{
 await login(page);await page.setViewportSize({width:390,height:844});await page.locator('#mobile-menu').click();await page.locator('[data-page="relations"]').click();await expect(page.locator('.relation-workspace')).toBeVisible();await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);const picker=page.locator('.relation-picker-row').first();await expect(picker).toBeVisible();await picker.click();await expect(page.locator('#relation-map .map-current')).toBeVisible();await expect(page.locator('#relation-map')).toBeInViewport();await expect(page.locator('.relation-picker')).toHaveCSS('overflow-x','visible');
});

test('relationship search ignores a late response from an obsolete query',async({page})=>{
 await login(page);await page.locator('[data-page="relations"]').click();await expect(page.locator('.relation-workspace')).toBeVisible();let release,started;const gate=new Promise(resolve=>release=resolve),first=new Promise(resolve=>started=resolve);
 await page.route('**/api/graph?*',async route=>{const query=new URL(route.request().url()).searchParams.get('q')||'';if(query==='slow'){started();await gate;}try{await route.continue();}catch{}});
 await page.locator('#relation-search').fill('slow');await first;await page.locator('#relation-search').fill('fast');await expect(page.locator('.relation-picker')).toContainText('还没有匹配的文档。');release();await expect(page.locator('.relation-picker')).toContainText('还没有匹配的文档。');await page.unroute('**/api/graph?*');
});

test('document list search cancels a superseded request',async({page})=>{
 await login(page);let release,started,fastSeen;const gate=new Promise(resolve=>release=resolve),first=new Promise(resolve=>started=resolve),fast=new Promise(resolve=>fastSeen=resolve);
 await page.route('**/api/items?*',async route=>{const query=new URL(route.request().url()).searchParams.get('q')||'';if(query==='slow'){started();await gate;try{await route.continue();}catch{}}else{if(query==='fast')fastSeen();await route.continue();}});
 await page.locator('#list-search').fill('slow');await first;await page.evaluate(()=>{window.oldListSignal=state.listController.signal;});await page.locator('#list-search').fill('fast');await fast;await expect.poll(()=>page.evaluate(()=>window.oldListSignal.aborted)).toBe(true);release();await page.unroute('**/api/items?*');
});

test('conflicting saves preserve the native local draft',async({page})=>{
 await login(page);await blank(page,'浏览器测试：冲突保护');await setContent(page,'最初正文');await save(page);const original=await page.evaluate(()=>({...state.current}));await setContent(page,'**本机未保存的正文**');const update=await page.request.put('/api/items/'+original.id,{data:{kind:'note',title:original.title,content:'另一个窗口的更新',base_updated_at:original.updated_at}});expect(update.status()).toBe(200);
 await page.locator('#save-content').click();await expect(page.locator('#conflict-notice')).toBeVisible();await expect(page.locator('.rich-document strong')).toContainText('本机未保存的正文');await page.locator('#load-current-version').click();await expect(page.locator('.rich-document')).toContainText('另一个窗口的更新');await expect(page.locator('#copy-stale-draft')).toBeVisible();await expect(page.locator('#restore-draft')).toHaveCount(0);
});

test('mobile native editing, insertion menus and PDF controls fit narrow screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});await login(page);await page.locator('[data-open="2"]').click();await page.locator('button[data-mode="read"]').click();const reader=page.frameLocator('.native-pdf iframe');await expect(reader.locator('.page canvas').first()).toBeVisible();
 for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);const fits=await reader.locator('.pdf-toolbar').evaluate(el=>{const bar=el.getBoundingClientRect();return Array.from(el.children).filter(child=>getComputedStyle(child).display!=='none').every(child=>child.getBoundingClientRect().right<=bar.right);});expect(fits).toBeTruthy();}
 await page.screenshot({path:'artifacts/rich/paper-mobile.png'});await page.locator('#back-to-list').click();await page.locator('#mobile-menu').click();await expect(page.locator('#sidebar-backdrop')).toBeVisible();await page.locator('#sidebar-backdrop').click({position:{x:378,y:400}});await expect(page.locator('#sidebar-backdrop')).toBeHidden();
 await page.locator('[data-open="1"]').click();await page.locator('button[data-mode="write"]').click();await expect(page.locator('#save-content')).toBeInViewport();await page.locator('.editor-toolbar .block-insert-menu > summary').click();await expect(page.locator('.insert-options [data-command="pdf"]')).toBeInViewport();const menu=await page.locator('.editor-toolbar .block-insert-menu .insert-options').boundingBox();expect(menu.x).toBeGreaterThanOrEqual(0);expect(menu.y+menu.height).toBeLessThanOrEqual(844);await page.locator('.insert-options [data-command="table"]').click();await expect(page.locator('.rich-document table')).toHaveCount(2);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.screenshot({path:'artifacts/rich/editor-mobile.png'});
});

test('typing during a save preserves native marks and remains unsaved',async({page})=>{
 await login(page);await blank(page,'浏览器测试：保存期间输入');await setContent(page,'第一版');await save(page);const id=await page.evaluate(()=>state.current.id);await setContent(page,'**发出的第二版**');let release;const blocked=new Promise(resolve=>release=resolve);
 await page.route('**/api/items/'+id,async route=>{if(route.request().method()==='PUT'){await blocked;await route.continue();}else await route.continue();});await page.locator('#save-content').click();await expect(page.locator('#save-state')).toHaveText('保存中…');await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.insertText(' 又写下的一行');release();await expect(page.locator('#save-content')).toBeEnabled();await expect(page.locator('.rich-document')).toContainText('又写下的一行');await expect(page.locator('#save-state')).toHaveText('未保存 · 本机草稿');
 const stored=(await (await page.request.get('/api/items/'+id)).json()).item;expect(stored.content).not.toContain('又写下的一行');await page.unroute('**/api/items/'+id);await save(page);expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('又写下的一行');
});

test('a delayed image upload uses a mapped insertion point and stays attached after the first save',async({page})=>{
 await login(page);await blank(page,'浏览器测试：上传与保存交错');await setContent(page,'起始段落');await page.locator('.rich-document').click();await page.keyboard.press('Control+End');let release,received;const waiting=new Promise(resolve=>release=resolve),started=new Promise(resolve=>received=resolve);
 await page.route('**/api/files/upload',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}const response=await route.fetch();received();await waiting;await route.fulfill({response});});await page.locator('#asset-input').setInputFiles({name:'late-image.png',mimeType:'image/png',buffer:pixel});await started;await save(page);const id=await page.evaluate(()=>state.current.id);await page.locator('.rich-document').click();await page.keyboard.press('Control+Home');await page.keyboard.insertText('上传期间输入。');release();await expect(page.locator('.rich-document img')).toHaveCount(1);await expect(page.locator('.rich-document')).toContainText('上传期间输入。');await expect(page.locator('#save-state')).toHaveText('未保存 · 本机草稿');await save(page);const files=(await (await page.request.get('/api/files?item_id='+id)).json()).files;expect(files).toHaveLength(1);expect(files[0].name).toBe('late-image.png');
});

test('fonts remain local and uploaded images retain proportions across viewport changes',async({page})=>{
 const remote=[],failed=[];page.on('request',request=>{if(/^https?:/.test(request.url())&&!request.url().startsWith(workspaceOrigin()+'/'))remote.push(request.url());});page.on('response',response=>{if(response.url().includes('/static/')&&response.status()>=400)failed.push(response.url());});await login(page);await page.evaluate(()=>document.fonts.ready);expect(await page.evaluate(()=>Array.from(document.fonts).some(font=>font.status==='loaded'&&font.family.includes('Inter')))).toBeTruthy();
 await blank(page,'浏览器测试：图片比例');const image=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;const ctx=canvas.getContext('2d');ctx.fillStyle='#f0f2f5';ctx.fillRect(0,0,960,540);ctx.fillStyle='#24292f';ctx.fillRect(80,80,800,30);return canvas.toDataURL('image/png').split(',')[1];});await page.locator('#asset-input').setInputFiles({name:'synthetic [diagram].png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});const picture=page.locator('.rich-document img');await expect.poll(()=>picture.evaluate(el=>el.naturalWidth)).toBe(960);
 await picture.hover();const handle=page.locator('.rich-document [data-resize-handle="bottom-right"]'),grip=await handle.boundingBox();await page.mouse.move(grip.x+5,grip.y+5);await page.mouse.down();await page.mouse.move(grip.x-95,grip.y-50,{steps:8});await page.mouse.up();await expect.poll(async()=>(await native(page)).document.content.find(node=>node.type==='image')?.attrs.width||0).toBeGreaterThan(80);await save(page);
 for(const viewport of [{width:1440,height:1000},{width:1280,height:800},{width:1024,height:768},{width:768,height:1024},{width:390,height:844},{width:320,height:740}]){await page.setViewportSize(viewport);await page.locator('button[data-mode="read"]').click();const bounds=await picture.evaluate(el=>{const rect=el.getBoundingClientRect(),parent=el.closest('.rich-document').getBoundingClientRect();return {ratio:rect.width/rect.height,width:rect.width,parent:parent.width};});expect(bounds.ratio).toBeCloseTo(16/9,2);expect(bounds.width).toBeLessThanOrEqual(bounds.parent+1);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);}
 const markdown=await content(page);await page.locator('button[data-mode="write"]').click();await setContent(page,markdown);await expect(page.locator('.rich-document img')).toHaveAttribute('alt','synthetic [diagram].png');expect(remote).toEqual([]);expect(failed).toEqual([]);
});

test('block controls reorder content and keyboard undo restores it',async({page})=>{
 await login(page);await blank(page,'浏览器测试：内容块移动');await setContent(page,'第一段\n\n第二段\n\n第三段');const paragraphs=page.locator('.rich-document > p');await paragraphs.nth(1).hover();const grip=page.locator('.rich-block-handle [data-rich-command="block-menu"]');await expect(grip).toBeVisible();await grip.click();await page.locator('.rich-block-menu [data-rich-command="move-up"]').click();await expect(paragraphs.first()).toHaveText('第二段');await page.locator('.rich-document').click();await page.keyboard.press('Control+z');await expect(paragraphs.first()).toHaveText('第一段');
 await paragraphs.nth(1).hover();await grip.click();await page.locator('.rich-block-menu [data-rich-command="duplicate"]').click();await expect(paragraphs.filter({hasText:'第二段'})).toHaveCount(2);await save(page);
});

test('each text block handle changes between body and heading levels and saves the style',async({page})=>{
 await login(page);await blank(page,'浏览器测试：块级段落样式');await setContent(page,'第一段\n\n第二段\n\n第三段');const paragraphs=page.locator('.rich-document > p'),style=page.locator('.rich-block-handle .block-style-select');await paragraphs.first().hover();await expect(style).toBeVisible();await expect(style).toHaveValue('0');await style.selectOption('2');await expect(page.locator('.rich-document > h2')).toHaveText('第一段');await expect(style).toHaveValue('2');await style.selectOption('3');await expect(page.locator('.rich-document > h3')).toHaveText('第一段');await style.selectOption('0');await expect(page.locator('.rich-document > p').first()).toHaveText('第一段');await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await page.locator('.rich-document > p').first().hover();await expect(style).toHaveValue('0');await page.locator('.rich-document > p').first().hover();await style.selectOption('1');await expect(page.locator('.rich-document > h1')).toHaveText('第一段');await expect(page.locator('#document-outline [data-outline-index]')).toHaveCount(1);await page.locator('.editor-toolbar [data-command="undo"]').click();await expect(page.locator('.rich-document > p').first()).toHaveText('第一段');
});

test('mobile block handles keep paragraph style controls reachable',async({page})=>{
 await login(page);await blank(page,'浏览器测试：手机块样式');await setContent(page,'手机正文段落\n\n第二段');await page.setViewportSize({width:390,height:844});const paragraph=page.locator('.rich-document > p').first(),style=page.locator('.rich-block-handle .block-style-select');await paragraph.hover();await expect(style).toBeVisible();await expect(style).toBeInViewport();await style.selectOption('1');await expect(page.locator('.rich-document > h1')).toHaveText('手机正文段落');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await page.setViewportSize({width:390,height:844});await page.locator('.rich-document > h1').hover();await expect(style).toHaveValue('1');await expect(style).toBeInViewport();
});

test('long documents update incrementally without Markdown work or PDF reloads on each keystroke',async({page})=>{
 await login(page);await blank(page,'浏览器测试：长文档响应');const long='编辑段落\n\n@[pdf](/files/'+('b'.repeat(32))+'?inline=1)\n\n'+Array.from({length:450},(_,i)=>'## 第 '+i+' 节\n\n这是一段用于验证长文档输入的合成文字。每次输入只更新当前内容块，其他段落与阅读器应保持原位。').join('\n\n');await setContent(page,long);await expect(page.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();await page.waitForTimeout(1000);
 await page.evaluate(()=>{window.performancePDF=document.querySelector('.native-pdf iframe');state.editor.tiptap.commands.setTextSelection(1);state.editor.focus();});const before=await page.evaluate(()=>state.editor.diagnostics.markdownSerializations);const start=Date.now();await page.keyboard.type('Incremental editing stays responsive.');const elapsed=Date.now()-start;
 expect(elapsed).toBeLessThan(4000);expect(await page.evaluate(()=>state.editor.diagnostics.markdownSerializations)).toBe(before);expect(await page.evaluate(()=>window.performancePDF===document.querySelector('.native-pdf iframe'))).toBeTruthy();await expect(page.locator('#save-content')).toBeInViewport();await expect(page.locator('.rich-document > p').first()).toContainText('Incremental editing');
 console.log('Long-document native typing:',elapsed+'ms for 37 characters / 900+ blocks');
});


test('dragging a block moves it without losing text and undo restores the original order',async({page})=>{
 await login(page);await blank(page,'浏览器测试：拖动内容块');await setContent(page,'第一段\n\n第二段\n\n第三段');const paragraphs=page.locator('.rich-document > p');await paragraphs.filter({hasText:'第三段'}).hover();const grip=page.locator('.rich-block-handle [data-drag-handle]');await expect(grip).toBeVisible();await grip.dragTo(paragraphs.first(),{targetPosition:{x:20,y:3}});
 await expect.poll(()=>paragraphs.allTextContents()).not.toEqual(['第一段','第二段','第三段']);expect((await paragraphs.allTextContents()).filter(Boolean).sort()).toEqual(['第一段','第二段','第三段'].sort());await page.locator('.rich-document').click();await page.keyboard.press('Control+z');await expect.poll(()=>paragraphs.allTextContents()).toEqual(['第一段','第二段','第三段']);
});

test('global search highlights all terms in context and opens the exact document',async({page})=>{
 await login(page);await blank(page,'搜索上下文目标文档');await setContent(page,'这是一段可定位的检索上下文，应该出现在搜索结果中。');await save(page);const id=await page.evaluate(()=>state.current.id);await page.locator('#global-search-trigger').click();await page.locator('#global-search').fill('检索 上下文');await expect(page.locator('#search-results .search-result')).toHaveCount(1);await expect.poll(async()=>page.locator('#search-results .search-hit').count()).toBeGreaterThan(1);await expect(page.locator('#search-results .search-result p')).toContainText('检索上下文');await page.locator('#search-results .search-result').click();await expect(page.locator('#edit-title')).toHaveValue('搜索上下文目标文档');expect(await page.evaluate(()=>state.current.id)).toBe(id);
});



test('failed local draft storage is visible and cannot silently discard native edits',async({page})=>{
 await login(page);await blank(page,'浏览器测试：草稿容量');await page.locator('.rich-document').click();await page.keyboard.insertText('需要保留的正文');await page.evaluate(()=>{window.originalStorageSet=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException('Synthetic quota','QuotaExceededError')};});await page.waitForTimeout(1000);await expect(page.locator('#save-state')).toHaveText('未保存 · 草稿写入失败');await page.locator('[data-page="papers"]').click();await expect(page.locator('.rich-document')).toContainText('需要保留的正文');await expect(page.locator('#toast')).toContainText('请先保存文档');await page.evaluate(()=>{Storage.prototype.setItem=window.originalStorageSet});await save(page);
});

test('slash aliases support Chinese initials, English synonyms and compound queries',async({page})=>{
 await login(page);await blank(page,'浏览器测试：斜杠快捷检索');
 for(const [query,command,nodeType] of [['ddm','code','codeBlock'],['dmk','code','codeBlock'],['code block','code','codeBlock'],['yy','quote','blockquote'],['cite','quote','blockquote'],['yy cite','quote','blockquote'],['todo','task','taskList'],['db','task','taskList'],['待办 checkbox','task','taskList']]){
   await setContent(page,'');await page.locator('.rich-document').click();await page.keyboard.insertText('/'+query);const menu=page.locator('.rich-slash-menu');await expect(menu).toBeVisible();await expect(menu.locator('[role="option"]').first()).toHaveAttribute('data-command-id',command);await expect(menu.locator('[role="option"]').first().locator('kbd')).toBeVisible();await page.keyboard.press('Enter');await expect(menu).toBeHidden();expect((await native(page)).document.content.some(node=>node.type===nodeType)).toBeTruthy();expect(await page.evaluate(()=>state.editor.getText())).not.toContain('/'+query);
 }
 await setContent(page,'');await page.locator('.rich-document').click();await page.keyboard.insertText('/不存在的命令');await expect(page.locator('.rich-slash-menu')).toBeHidden();await page.keyboard.press('Enter');await expect(page.locator('.rich-document')).toContainText('/不存在的命令');
});

test('Chinese composition commits before slash selection and exact labels rank first',async({page})=>{
 await login(page);await blank(page,'浏览器测试：中文斜杠检索');await page.locator('.rich-document').click();await page.keyboard.insertText('/');
 await page.evaluate(()=>document.querySelector('.rich-document').dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''})));await page.keyboard.insertText('引用');await page.evaluate(()=>document.querySelector('.rich-document').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true})));expect((await native(page)).document.content.some(node=>node.type==='blockquote')).toBeFalsy();await page.evaluate(()=>document.querySelector('.rich-document').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'引用'})));
 const menu=page.locator('.rich-slash-menu');await expect(menu).toBeVisible();await expect(menu.locator('[role="option"]').first()).toHaveAttribute('data-command-id','quote');await page.keyboard.press('Enter');await expect(page.locator('.rich-document blockquote')).toHaveCount(1);
 await setContent(page,'');await page.locator('.rich-document').click();await page.keyboard.insertText('／ＤＤＭ');await expect(menu.locator('[role="option"]').first()).toHaveAttribute('data-command-id','code');await page.keyboard.press('Escape');await expect(menu).toBeHidden();await expect(page.locator('.rich-document')).toContainText('／ＤＤＭ');
});

test('code highlighting coalesces typing and reuses unchanged blocks without changing history',async({page})=>{
 await login(page);
 await blank(page,'浏览器测试：长代码连续输入');
 const source=Array.from({length:180},(_,i)=>'value_'+i+' = min(100, max(0, '+i+'))').join('\n');
 await page.evaluate(source=>{
  state.editor.tiptap.commands.setContent({type:'doc',content:[
   {type:'codeBlock',attrs:{language:'python'},content:[{type:'text',text:source}]},
   {type:'codeBlock',attrs:{language:'javascript'},content:[{type:'text',text:'const unchanged = 42;'}]},
   {type:'paragraph',content:[{type:'text',text:'笔记正文'}]},
  ]});
 },source);
 const blocks=page.locator('.native-code-block');
 await expect(blocks.nth(1).locator('.hljs-keyword')).toHaveText('const');
 await save(page);
 // Begin with a saved document so fixture insertion cannot join the typing undo group.
 await reopen(page,await page.evaluate(()=>state.current.id));
 await expect(blocks.nth(1).locator('.hljs-keyword')).toHaveText('const');
 const before=await page.evaluate(()=>({...state.editor.diagnostics.codeHighlighting}));
 await page.evaluate(()=>{
  const editor=state.editor.tiptap;
  editor.commands.setTextSelection(editor.state.doc.firstChild.content.size+1);
  editor.view.focus();
 });
 await page.keyboard.type(' # continuous typing stays responsive');
 await expect.poll(()=>page.evaluate(()=>state.editor.diagnostics.codeHighlighting.blocks)).toBe(before.blocks+1);
 await expect(blocks.first().locator('.hljs-comment')).toHaveText('# continuous typing stays responsive');
 const after=await page.evaluate(()=>({...state.editor.diagnostics.codeHighlighting}));
 expect(after.runs-before.runs).toBe(1);
 await page.keyboard.press('Control+z');
 await expect(blocks.first().locator('code')).toHaveText(source);
 await expect.poll(()=>page.evaluate(()=>state.editor.diagnostics.codeHighlighting.runs)).toBeGreaterThan(after.runs);
 await expect(blocks.first().locator('.hljs-comment')).toHaveCount(0);
 await expect(page.locator('#save-state')).toHaveText('已保存');
 const reused=await page.evaluate(()=>({...state.editor.diagnostics.codeHighlighting}));
 expect(reused.blocks-after.blocks).toBeLessThanOrEqual(1);
 await page.locator('.rich-document > p').last().click();
 await page.keyboard.insertText('继续记录');
 await expect.poll(()=>page.evaluate(()=>state.editor.diagnostics.codeHighlighting.runs)).toBeGreaterThan(reused.runs);
 expect(await page.evaluate(()=>state.editor.diagnostics.codeHighlighting.blocks)).toBe(reused.blocks);
});

test('deferred code colors follow language changes, composition and removal',async({page})=>{
 await login(page);
 await blank(page,'浏览器测试：代码着色与输入法');
 await setContent(page,'```python\nvalue = 1\n```\n\n正文');
 const block=page.locator('.native-code-block');
 await expect(block.locator('.hljs-number')).toHaveText('1');
 await page.evaluate(()=>{
  const editor=state.editor.tiptap;
  editor.commands.setTextSelection(editor.state.doc.firstChild.content.size+1);
  editor.view.focus();
 });
 const cdp=await page.context().newCDPSession(page);
 const highlighted=await page.evaluate(()=>state.editor.diagnostics.codeHighlighting.blocks);
 for(const text of ['qwe','qw','q']){
  await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  await expect(block.locator('code')).toHaveText('value = 1'+text);
 }
 // Keep composition active beyond the highlighting delay.
 await page.waitForTimeout(220);
 expect(await page.evaluate(()=>state.editor.diagnostics.codeHighlighting.blocks)).toBe(highlighted);
 await cdp.send('Input.insertText',{text:'去'});
 await expect(block.locator('code')).toHaveText('value = 1去');
 await expect.poll(()=>page.evaluate(()=>state.editor.diagnostics.codeHighlighting.blocks)).toBeGreaterThan(highlighted);
 await block.locator('select').selectOption('javascript');
 await expect(block.locator('select')).toHaveValue('javascript');
 const nativeBefore=await native(page);
 await expect.poll(()=>page.evaluate(()=>state.editor.diagnostics.codeHighlighting.blocks)).toBeGreaterThan(highlighted+1);
 expect(await native(page)).toEqual(nativeBefore);
 await page.evaluate(()=>state.editor.tiptap.commands.clearContent());
 await expect(page.locator('.native-code-block')).toHaveCount(0);
 await expect(page.locator('.rich-document [class*="hljs-"]')).toHaveCount(0);
 await setContent(page,'```sql\nSELECT 1;\n```');
 await page.locator('[data-mode="read"]').click();
 await expect(page.locator('.native-code-block .hljs-keyword')).toHaveText('SELECT');
 await page.evaluate(()=>openDocument(1,true));
 await expect(page.locator('#edit-title')).toHaveValue('关于稀疏注意力的一点想法');
});

test('code folding saves its state while copy, Markdown and caret retain the full script',async({page})=>{
 await login(page);await blank(page,'浏览器测试：代码折叠');
 const source=Array.from({length:120},(_,i)=>'print("line '+i+'")').join('\n');
 await setContent(page,'脚本说明\n\n```python\n'+source+'\n```\n\n后续分析');await save(page);
 const block=page.locator('.native-code-block');await expect(block.locator('.code-line-count')).toHaveText('120 行');
 await page.evaluate(()=>{let pos;state.editor.tiptap.state.doc.descendants((node,at)=>{if(node.type.name==='codeBlock')pos=at+6;});state.editor.tiptap.commands.setTextSelection(pos);state.editor.focus();});
 await block.locator('.code-fold').click();await expect(block.locator('pre')).toBeHidden();await expect(block.locator('.code-fold')).toHaveAttribute('aria-expanded','false');await expect(block.locator('.code-fold-preview')).toHaveText('print("line 0")');
 expect(await page.evaluate(()=>state.editor.tiptap.state.selection.$from.parent.type.name)).toBe('paragraph');await expect(page.locator('#save-state')).toHaveText('未保存 · 本机草稿');
 await page.keyboard.insertText('折叠后继续写。');await expect(page.locator('.rich-document > p').last()).toContainText('折叠后继续写。');expect((await native(page)).document.content.find(n=>n.type==='codeBlock').content[0].text).toBe(source);
 await page.keyboard.press('Control+z');await expect(block.locator('pre')).toBeHidden();await page.keyboard.press('Control+z');await expect(block.locator('pre')).toBeVisible();
 await block.locator('.code-fold').click();await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(block.locator('pre')).toBeHidden();expect(await page.evaluate(()=>state.editor.hasChanges())).toBeFalsy();
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedCode=text;}}}));await block.locator('.code-copy').click();expect(await page.evaluate(()=>window.copiedCode)).toBe(source);expect(await content(page)).toContain(source);
 const stored=(await (await page.request.get('/api/items/'+id)).json()).item;expect(stored.rich_content.document.content.find(n=>n.type==='codeBlock').attrs.collapsed).toBe(true);expect(stored.content).toContain(source);
 const exported=await (await page.request.get('/api/export')).json();expect(exported.items.find(item=>item.id===id).rich_content.document.content.find(n=>n.type==='codeBlock').attrs.collapsed).toBe(true);
 await page.evaluate(()=>state.editor.showFind());await page.locator('.rich-findbar input').fill('line 119');await expect(block.locator('.rich-find-current')).toBeInViewport();expect(await page.evaluate(()=>state.editor.hasChanges())).toBeFalsy();await page.locator('.rich-findbar [data-rich-command="find-close"]').click();
 await block.locator('code').click();await page.evaluate(()=>{let start;state.editor.tiptap.state.doc.descendants((node,pos)=>{if(node.type.name==='codeBlock')start=pos+1;});state.editor.tiptap.commands.setTextSelection(start);state.editor.focus();});await page.keyboard.type('# edited\n');await expect(block.locator('.code-line-count')).toHaveText('121 行');expect((await native(page)).document.content.find(n=>n.type==='codeBlock').content[0].text).toBe('# edited\n'+source);
});

test('reading folds, code themes and search are view preferences without document edits',async({page})=>{
 await login(page);await blank(page,'浏览器测试：代码阅读');await setContent(page,'查找示例\n\n```python\ndef attention(query):\n    # 只展开当前命中的代码\n    return hidden_match(query)\n```\n\n```json\n{"second": true}\n```');
 const blocks=page.locator('.native-code-block');await blocks.nth(0).locator('.code-fold').click();await blocks.nth(1).locator('.code-fold').click();await save(page);const baseline=await native(page);await page.locator('button[data-mode="read"]').click();
 await blocks.first().locator('.code-fold-preview').click();await expect(blocks.first().locator('pre')).toBeVisible();await blocks.first().locator('.code-fold').click();await expect(blocks.first().locator('pre')).toBeHidden();
 await blocks.first().locator('.code-theme').click();await expect(page.locator('html')).toHaveAttribute('data-code-theme','dark');await expect(blocks.nth(1).locator('.code-theme')).toHaveAttribute('aria-pressed','true');
 expect((await native(page)).document).toEqual(baseline.document);expect(await page.evaluate(()=>state.editor.hasChanges())).toBeFalsy();await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.evaluate(()=>state.editor.showFind());await page.locator('.rich-findbar input').fill('hidden_match');await expect(blocks.first().locator('pre')).toBeVisible();await expect(blocks.nth(1).locator('pre')).toBeHidden();await expect(blocks.first().locator('.rich-find-current')).toHaveText('hidden_match');await expect(blocks.first().locator('.rich-find-current')).toBeInViewport();
 expect((await native(page)).document).toEqual(baseline.document);expect(await page.evaluate(()=>state.editor.hasChanges())).toBeFalsy();
 const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('html')).toHaveAttribute('data-code-theme','dark');await expect(blocks.first().locator('pre')).toBeHidden();
 await page.locator('button[data-mode="write"]').click();await blocks.first().locator('.code-fold').focus();await page.keyboard.press('Enter');await expect(blocks.first().locator('pre')).toBeVisible();expect((await native(page)).document.content.find(n=>n.type==='codeBlock').attrs.collapsed).toBe(false);
});

test('code typography loads locally, remains readable in both themes and scrolls within narrow pages',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await login(page);await blank(page,'浏览器测试：代码排版');
 const source='def attention(query, key, value):\n    # 中文注释与英文代码一起阅读\n    weights = softmax(query @ key.T * 0.125)\n    return weights @ value\n\n'+Array.from({length:80},(_,i)=>'result_'+i+' = "'+('long_script_'.repeat(12))+'"').join('\n');
 await setContent(page,'## 注意力计算\n\n记录实现与实验结果。\n\n```python\n'+source+'\n```\n\n后续实验记录');
 const block=page.locator('.native-code-block');await page.evaluate(()=>document.fonts.ready);expect(await page.evaluate(()=>Array.from(document.fonts).some(f=>f.family==='Maple Mono'&&f.status==='loaded'))).toBeTruthy();
 expect(await block.locator('code').evaluate(el=>getComputedStyle(el).fontFamily)).toContain('Maple Mono');expect(await block.locator('code').evaluate(el=>getComputedStyle(el).fontVariantLigatures)).toBe('none');
 for(const theme of ['light','dark']){
  if(await page.locator('html').getAttribute('data-code-theme')!==theme)await block.locator('.code-theme').click();
  const contrast=await block.evaluate(el=>{
   const luminance=color=>{const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];};
   const bg=luminance(getComputedStyle(el).backgroundColor);return Array.from(el.querySelectorAll('code,code span,.code-line-count,select')).map(token=>{const fg=luminance(getComputedStyle(token).color);return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05);});
  });expect(Math.min(...contrast)).toBeGreaterThanOrEqual(4.5);
 }
 const scroll=await block.locator('pre').evaluate(el=>({height:el.clientHeight,total:el.scrollHeight,width:el.clientWidth,fullWidth:el.scrollWidth}));expect(scroll.height).toBeLessThanOrEqual(620);expect(scroll.total).toBeGreaterThan(scroll.height);expect(scroll.fullWidth).toBeGreaterThan(scroll.width);
 await block.locator('pre').evaluate(el=>{el.scrollTop=180;el.scrollLeft=100;});await block.locator('.code-fold').click();await block.locator('.code-fold').click();expect(await block.locator('pre').evaluate(el=>[el.scrollTop,el.scrollLeft])).toEqual([180,100]);
 for(const width of [390,320]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);const fit=await block.locator('.native-code-head').evaluate(el=>{const box=el.getBoundingClientRect();return Array.from(el.children).every(child=>child.getBoundingClientRect().right<=box.right);});expect(fit).toBeTruthy();}
 await page.screenshot({path:'artifacts/code-research/code-mobile.png'});expect(errors).toEqual([]);
});


async function rowTags(page,id){await page.locator('[data-row-key="'+id+'"] .row-tags-button').click();await expect(page.locator('.row-tag-dialog')).toBeVisible();}
async function addRowTag(page,tag){const dialog=page.locator('.row-tag-dialog'),input=dialog.getByRole('combobox');await input.fill(tag);await input.press('Enter');await expect(dialog.locator('.selected-tag').filter({hasText:tag.replace(/^#+/,'')})).toBeVisible();await expect(dialog.getByRole('button',{name:'完成',exact:true})).toBeEnabled();}
async function applyRowTags(page){const dialog=page.locator('.row-tag-dialog');await dialog.getByRole('button',{name:'完成',exact:true}).click();await expect(dialog).toHaveCount(0);}

test('catalog bookmarks are visible and their editor sits left of pin without opening a document',async({page})=>{
 await login(page);const row=page.locator('[data-row-key="1"]');await expect(row.locator('.catalog-tag')).toHaveCount(2);const tagButton=await row.locator('.row-tags-button').boundingBox(),pin=await row.locator('.pin-button').boundingBox();expect(tagButton.x+tagButton.width).toBeLessThanOrEqual(pin.x+1);expect(await page.evaluate(()=>state.current)).toBeNull();
 const original=(await (await page.request.get('/api/items/1')).json()).item;await rowTags(page,1);await page.getByRole('button',{name:'新建标签',exact:true}).click();await page.getByRole('textbox',{name:'新标签名称',exact:true}).fill('未提交的新标签');await page.locator('.tag-create-cancel').click();expect((await (await page.request.get('/api/items/1')).json()).item.tags).toBe(original.tags);
 await page.getByRole('button',{name:'新建标签',exact:true}).click();await page.getByRole('textbox',{name:'新标签名称',exact:true}).fill('目录书签');await page.getByRole('button',{name:'创建并添加',exact:true}).click();await expect(page.locator('.selected-tag').filter({hasText:'目录书签'})).toBeVisible();await applyRowTags(page);const after=(await (await page.request.get('/api/items/1')).json()).item;expect(after.tags).toContain('目录书签');expect(after.content).toBe(original.content);expect(await page.evaluate(()=>state.current)).toBeNull();await expect(row.locator('.catalog-tags-more')).toHaveText('+1');await row.locator('.catalog-tags-more').click();await expect(page.locator('.selected-tag')).toContainText(['idea','注意力','目录书签']);await page.keyboard.press('Escape');
 await row.locator('[data-open]').click();await expect(page.locator('.rich-document')).toBeVisible();await expect(page.locator('#document-tags')).toHaveCount(0);await expect(page.locator('.document-title-block .tag-add')).toHaveCount(0);
});

test('catalog label saves preserve an unsaved native body and rebase its local draft',async({page})=>{
 await login(page);await blank(page,'浏览器测试：目录标签与草稿');await setContent(page,'已保存正文');await save(page);const id=await page.evaluate(()=>state.current.id);await page.locator('.rich-document > p').last().click();await page.keyboard.press('End');await page.keyboard.insertText(' 未保存的推导');await page.evaluate(()=>writeDraft());const before=await native(page);await rowTags(page,id);await addRowTag(page,'独立标签');await applyRowTags(page);
 const stored=(await (await page.request.get('/api/items/'+id)).json()).item;expect(stored.tags).toBe('独立标签');expect(stored.content).not.toContain('未保存的推导');expect((await native(page)).document).toEqual(before.document);await expect(page.locator('#save-state')).toContainText('未保存');const draft=await page.evaluate(()=>readDraft(state.current));expect(draft.base_updated_at).toBe(stored.updated_at);expect(draft.content).toContain('未保存的推导');expect(draft.tags).toBe('独立标签');await save(page);expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('未保存的推导');
 await page.locator('button[data-mode="read"]').click();await rowTags(page,id);await page.getByRole('button',{name:'从此文档移除标签 独立标签',exact:true}).click();await applyRowTags(page);expect((await (await page.request.get('/api/items/'+id)).json()).item.tags).toBe('');await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');expect(await page.evaluate(()=>dirty())).toBeFalsy();
});

test('new document bookmark edits stay local until the document is saved',async({page})=>{
 await login(page);const total=(await (await page.request.get('/api/items?limit=1')).json()).total;await blank(page,'浏览器测试：新文档书签');await setContent(page,'新文档正文');await expect(page.locator('[data-row-key="draft"] .document-row-title')).toHaveText('浏览器测试：新文档书签');await rowTags(page,'draft');await addRowTag(page,'Research');await applyRowTags(page,true);await expect(page.locator('[data-row-key="draft"] .catalog-tag')).toHaveText('Research');expect((await (await page.request.get('/api/items?limit=1')).json()).total).toBe(total);expect(await page.evaluate(()=>state.current.tags)).toBe('Research');expect((await page.evaluate(()=>readDraft(state.current))).tags).toBe('Research');await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('[data-row-key="'+id+'"] .catalog-tag')).toHaveText('Research');expect(await page.evaluate(()=>dirty())).toBeFalsy();
});

test('paper bookmarks are built in, locked on papers and protected in the tag library',async({page})=>{
 await login(page);await rowTags(page,2);await expect(page.locator('.selected-tag').filter({hasText:'论文'}).locator('.tag-lock')).toBeVisible();await expect(page.getByRole('button',{name:'从此文档移除标签 论文',exact:true})).toHaveCount(0);await page.keyboard.press('Escape');await expect(page.locator('[data-row-key="2"] .catalog-tag').filter({hasText:'论文'})).toHaveAttribute('data-tag-color','blue');
 await page.locator('#tag-library-button').click();const library=page.locator('.tag-library-dialog');await library.locator('input').fill('论文');await expect(library.locator('.tag-library-row')).toHaveCount(1);await expect(library.locator('.tag-system-badge')).toHaveText('内置');await expect(library.locator('.tag-library-edit')).toHaveCount(0);await expect(library.locator('.tag-library-lock')).toBeVisible();await page.keyboard.press('Escape');
 const result=await page.request.post('/api/tags/preview',{data:{source:'论文',target:'remove'}});expect(result.status()).toBe(400);const paper=(await (await page.request.get('/api/items/2')).json()).item;const changed=await page.request.post('/api/items/2/tags',{data:{tags:'',base_updated_at:paper.updated_at}});expect((await changed.json()).item.tags).toBe('论文');
});

test('bookmark search, composition and stable colors work across the catalogue and library',async({page})=>{
 await login(page);await page.request.post('/api/items',{data:{kind:'note',title:'已有书签',tags:'Research',content:'Synthetic'}});await blank(page,'浏览器测试：书签配色');await rowTags(page,'draft');const input=page.locator('.row-tag-dialog').getByRole('combobox');await input.fill('research');await expect(page.locator('.tag-option').first()).toContainText('Research');await input.press('Enter');await input.fill('中文标签');await expect(page.locator('.tag-option').last()).toContainText('创建');await input.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true})));await expect(page.locator('.selected-tag')).toHaveCount(1);await input.press('Enter');await applyRowTags(page,true);await save(page);const id=await page.evaluate(()=>state.current.id),chip=page.locator('[data-row-key="'+id+'"] .catalog-tag').filter({hasText:'Research'}),color=await chip.getAttribute('data-tag-color');await reopen(page,id);await expect(chip).toHaveAttribute('data-tag-color',color);await page.locator('#tag-library-button').click();await page.locator('.tag-library-search input').fill('Research');await expect(page.locator('.tag-library-row')).toHaveCount(1);await expect(page.locator('.tag-library-pick .bookmark-tag')).toHaveAttribute('data-tag-color',color);await page.keyboard.press('Escape');
 const ratios=await page.evaluate(()=>{const luminance=color=>{const a=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*a[0]+.7152*a[1]+.0722*a[2];};return ['blue','teal','amber','violet','rose','slate','cyan','copper'].map(color=>{const el=document.createElement('span');el.className='bookmark-tag';el.dataset.tagColor=color;el.textContent='标签';document.body.append(el);const s=getComputedStyle(el),a=luminance(s.color),b=luminance(s.backgroundColor);el.remove();return(Math.max(a,b)+.05)/(Math.min(a,b)+.05);});});expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
});

test('stale catalogue tag updates cannot overwrite another window and an active body save blocks them',async({page})=>{
 await login(page);await blank(page,'浏览器测试：书签冲突');await setContent(page,'原始正文');await save(page);const original=await page.evaluate(()=>({...state.current}));await rowTags(page,original.id);await page.request.put('/api/items/'+original.id,{data:{...original,content:'远端正文',base_updated_at:original.updated_at}});await page.locator('.row-tag-dialog').getByRole('combobox').fill('stale-choice');await page.locator('.row-tag-dialog').getByRole('combobox').press('Enter');await expect(page.locator('.tag-picker-status')).toContainText('其他窗口更新');expect((await (await page.request.get('/api/items/'+original.id)).json()).item.tags).toBe('');await page.keyboard.press('Escape');await reopen(page,original.id);
 await setContent(page,'本次正文');let release;const blocked=new Promise(resolve=>release=resolve);await page.route('**/api/items/'+original.id,async route=>{if(route.request().method()==='PUT'){await blocked;await route.continue();}else await route.continue();});await page.locator('#save-content').click();await expect(page.locator('#save-state')).toHaveText('保存中…');await page.locator('[data-row-key="'+original.id+'"] .row-tags-button').click();await expect(page.locator('.row-tag-dialog')).toHaveCount(0);release();await expect(page.locator('#save-state')).toHaveText('已保存');await page.unroute('**/api/items/'+original.id);
});

test('catalog filters keep current drafts accessible and row tag controls fit phones',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await login(page);await page.locator('[data-open="1"]').click();await page.locator('.rich-document > p').last().click();await page.keyboard.insertText(' 继续思考');const before=await content(page);await page.locator('[data-row-key="2"] [data-filter-tag="论文"]').click();await expect(page.locator('#tag-filter')).toContainText('论文');await expect(page.locator('.catalog-context-row [data-open="1"]')).toBeVisible();expect(await content(page)).toBe(before);
 for(const width of [390,320]){await page.setViewportSize({width,height:844});await page.locator('#back-to-list').click();await rowTags(page,1);const box=await page.locator('.row-tag-dialog').boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);await expect(page.locator('.row-tag-footer')).toBeInViewport();await page.keyboard.press('Escape');await page.locator('[data-open="1"]').click();await expect(page.locator('.rich-document')).toBeVisible();expect(await content(page)).toBe(before);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
 expect(errors).toEqual([]);
});

test('tag library pagination and explicit merging remain available for custom bookmarks',async({page})=>{
 await login(page);const initial=(await (await page.request.get('/api/tags?limit=1')).json()).total;for(let i=0;i<35;i++)await page.request.post('/api/items',{data:{kind:'note',title:'目录分类 '+i,tags:'catalog-'+i,content:'Synthetic'}});await page.locator('#tag-library-button').click();const library=page.locator('.tag-library-dialog');await expect(library.locator('.tag-library-row')).toHaveCount(30);await library.getByRole('button',{name:'加载更多',exact:true}).click();await expect(library.locator('.tag-library-row')).toHaveCount(Math.min(60,initial+35));await library.locator('input').fill('catalog-34');await expect(library.locator('.tag-library-row')).toHaveCount(1);await library.getByRole('button',{name:'改名标签 catalog-34',exact:true}).click();await library.getByRole('textbox',{name:'新的标签名称',exact:true}).fill('catalog-33');await expect(library.locator('.tag-rename-preview')).toContainText('影响整个空间中的 1 份文档');await library.getByRole('button',{name:'确认合并',exact:true}).click();await expect(library.locator('.tag-library-status')).toContainText('已合并');await page.keyboard.press('Escape');
});


test('catalogue label updates preserve a matching draft that has not been restored',async({page})=>{
 await login(page);await blank(page,'浏览器测试：待恢复草稿标签');await setContent(page,'存档正文');await save(page);const id=await page.evaluate(()=>state.current.id);await setContent(page,'本机尚未恢复的正文');await page.evaluate(()=>writeDraft());await reopen(page,id);await expect(page.locator('#restore-draft')).toBeVisible();await expect(page.locator('.rich-document')).toContainText('存档正文');await rowTags(page,id);await addRowTag(page,'归档');await applyRowTags(page);const draft=await page.evaluate(()=>readDraft(state.current));expect(draft.content).toContain('本机尚未恢复的正文');expect(draft.tags).toBe('归档');expect(draft.base_updated_at).toBe(await page.evaluate(()=>state.current.updated_at));await page.locator('#restore-draft').click();await expect(page.locator('.rich-document')).toContainText('本机尚未恢复的正文');expect(await page.evaluate(()=>state.current.tags)).toBe('归档');await save(page);
});

test('the pin-side entry creates, renames and deletes shared labels without saving the body',async({page})=>{
 await login(page);await blank(page,'浏览器测试：完整标签维护');await setContent(page,'已保存的原文');await save(page);const id=await page.evaluate(()=>state.current.id);await setContent(page,'未保存的正文推导');const before=await native(page);await rowTags(page,id);const dialog=page.locator('.row-tag-dialog');
 await dialog.getByRole('button',{name:'新建标签',exact:true}).click();await dialog.getByRole('textbox',{name:'新标签名称',exact:true}).fill('完整维护');await dialog.getByRole('button',{name:'创建并添加',exact:true}).click();await expect(dialog.locator('.selected-tag')).toContainText('完整维护');await expect(dialog.getByRole('button',{name:'完成',exact:true})).toBeEnabled();expect((await (await page.request.get('/api/items/'+id)).json()).item.tags).toBe('完整维护');
 const other=(await (await page.request.post('/api/items',{data:{kind:'note',title:'另一个标签引用',tags:'完整维护',content:'其他正文'}})).json()).item;
 await dialog.getByRole('tab',{name:'管理标签',exact:true}).click();await dialog.getByRole('searchbox',{name:'搜索所有标签',exact:true}).fill('完整维护');await expect(dialog.locator('.tag-library-row')).toHaveCount(1);await dialog.getByRole('button',{name:'改名标签 完整维护',exact:true}).click();await dialog.getByRole('textbox',{name:'新的标签名称',exact:true}).fill('维护完成');await expect(dialog.locator('.tag-rename-preview')).toContainText('影响整个空间中的 2 份文档');await dialog.getByRole('button',{name:'确认改名',exact:true}).click();await expect(dialog.locator('.tag-library-status')).toContainText('已改名');expect((await (await page.request.get('/api/items/'+other.id)).json()).item.tags).toBe('维护完成');
 await dialog.getByRole('button',{name:'删除标签 维护完成',exact:true}).click();await expect(dialog.locator('.tag-rename-preview')).toContainText('2 份文档');expect((await (await page.request.get('/api/items/'+id)).json()).item.tags).toBe('维护完成');await dialog.getByRole('button',{name:'返回标签列表',exact:true}).click();await dialog.getByRole('button',{name:'删除标签 维护完成',exact:true}).click();await dialog.getByRole('button',{name:'确认删除标签',exact:true}).click();await expect(dialog.locator('.tag-library-status')).toContainText('标签已从 2 份文档中删除');
 await dialog.getByRole('tab',{name:'文档标签',exact:true}).click();await expect(dialog.locator('.selected-tag')).toHaveCount(0);await addRowTag(page,'继续创建');await applyRowTags(page);const stored=(await (await page.request.get('/api/items/'+id)).json()).item;expect(stored.content).toBe('已保存的原文');expect(stored.tags).toBe('继续创建');expect((await native(page)).document).toEqual(before.document);expect(await page.evaluate(()=>dirty())).toBeTruthy();expect((await page.evaluate(()=>readDraft(state.current))).base_updated_at).toBe(stored.updated_at);await save(page);
});

test('fast Enter creation ignores stale suggestions and the same entry protects the built-in label',async({page})=>{
 await login(page);await blank(page,'浏览器测试：快速新建标签');await save(page);const id=await page.evaluate(()=>state.current.id);await rowTags(page,id);const dialog=page.locator('.row-tag-dialog'),input=dialog.getByRole('combobox');let release;const blocked=new Promise(resolve=>release=resolve);await page.route('**/api/tags?**',async route=>{if(new URL(route.request().url()).searchParams.get('q')==='outdated'){await blocked;await route.continue();}else await route.continue();});const started=page.waitForRequest(r=>r.url().includes('/api/tags?')&&new URL(r.url()).searchParams.get('q')==='outdated');await input.fill('outdated');await started;await input.fill('立即创建');await input.press('Enter');await expect(dialog.locator('.selected-tag')).toContainText('立即创建');release();await expect(dialog.getByRole('button',{name:'完成',exact:true})).toBeEnabled();expect((await (await page.request.get('/api/items/'+id)).json()).item.tags).toBe('立即创建');await input.fill('立即');await expect(dialog.locator('.tag-option[aria-selected="true"]')).toContainText('创建「立即」并添加');await input.press('Enter');await expect(dialog.locator('.selected-tag')).toHaveCount(2);await expect(dialog.getByRole('button',{name:'完成',exact:true})).toBeEnabled();
 await dialog.getByRole('tab',{name:'管理标签',exact:true}).click();await dialog.getByRole('searchbox',{name:'搜索所有标签',exact:true}).fill('论文');await expect(dialog.locator('.tag-library-row')).toHaveCount(1);await expect(dialog.locator('.tag-system-badge')).toHaveText('内置');await expect(dialog.locator('.tag-library-edit')).toHaveCount(0);await expect(dialog.locator('.tag-library-delete')).toHaveCount(0);await applyRowTags(page);
});


function chosenPDF(label,extraText=''){
 const stream='BT /F1 12 Tf 30 740 Td ('+label+') Tj 0 -25 Td (Selected PDF evidence: research questions, methods, limitations and reproducible results.) Tj 0 -25 Td (This text is a synthetic fixture. It must remain the analysis source when a URL is also supplied.) Tj '+extraText+' ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream','<< /Title ('+label+') /Author (Synthetic PDF Author) >>'];
 let data='%PDF-1.4\n',offsets=[];objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(data));data+=(i+1)+' 0 obj\n'+object+'\nendobj\n';});const xref=Buffer.byteLength(data);data+='xref\n0 7\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(data);
}
async function paperEntry(page){await page.locator('#list-new').click();await expect(page.locator('.template-card')).toHaveCount(2);await page.locator('[data-template="paper"]').click();await expect(page.locator('.paper-import-dialog')).toBeVisible();}

test('creation exposes only blank documents and paper materials; ordinary tags stay editable',async({page})=>{
 await login(page);await page.locator('#new-document').click();await expect(page.locator('.template-card')).toHaveCount(2);expect(await page.locator('.template-card').evaluateAll(els=>els.map(el=>el.dataset.template))).toEqual(['blank','paper']);await expect(page.locator('.template-card').nth(1)).toContainText('论文资料');await expect(page.locator('[data-template="blog"],[data-template="plan"],[data-welcome]')).toHaveCount(0);await page.locator('[data-template="blank"]').click();await expect(page.locator('.rich-document')).toHaveText('');await page.locator('#edit-title').fill('普通文档的博客标签');await rowTags(page,'draft');await addRowTag(page,'博客');await applyRowTags(page);await save(page);expect(await page.evaluate(()=>state.current.kind)).toBe('note');await rowTags(page,await page.evaluate(()=>state.current.id));await expect(page.getByRole('button',{name:'从此文档移除标签 博客',exact:true})).toBeVisible();await applyRowTags(page);
});

test('the paper release pause hides analysis while uploaded PDFs can still be saved',async({page})=>{
 await login(page);
 await page.route('**/api/papers/timing',route=>route.fulfill({json:{available:false,message:'AI 论文分析暂未开放，可上传 PDF 并手动整理。'}}));
 await paperEntry(page);
 const dialog=page.locator('.paper-import-dialog');
 await dialog.locator('#paper-pdf-input').setInputFiles({name:'manual-only.pdf',mimeType:'application/pdf',buffer:chosenPDF('MANUAL_ONLY')});
 await dialog.locator('#paper-prepare').click();
 await expect(dialog.locator('.paper-text-status')).toContainText('暂未开放');
 await expect(dialog.locator('#paper-generate')).toBeHidden();
 await dialog.locator('#paper-use').click();
 await expect(page.locator('.native-pdf iframe')).toHaveCount(1);
 await save(page);
});

test('upload-only paper creation extracts the chosen PDF and preserves its exact bytes on save',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog'),bytes=chosenPDF('UPLOAD_ONLY_PAPER');await dialog.locator('#paper-pdf-input').setInputFiles({name:'my-paper.pdf',mimeType:'application/pdf',buffer:bytes});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-title')).toHaveValue('UPLOAD_ONLY_PAPER');await expect(dialog.locator('.paper-selected-info')).toContainText('使用你上传的 PDF');await expect(dialog.locator('#paper-generate')).toBeEnabled();const before=(await (await page.request.get('/api/items?kind=paper')).json()).total;
 let source;await page.route('**/api/papers/draft',async route=>{source=route.request().postDataJSON();await route.continue();});await dialog.locator('#paper-generate').click();await expect(dialog.locator('.paper-analysis-result')).toBeVisible();expect(source.text).toContain('UPLOAD_ONLY_PAPER');expect(source.pages_read).toBe(1);expect((await (await page.request.get('/api/items?kind=paper')).json()).total).toBe(before);await dialog.locator('#paper-use').click();await expect(page.locator('.native-pdf iframe')).toHaveCount(1);expect(await page.evaluate(()=>state.current.id)).toBeNull();await save(page);const id=await page.evaluate(()=>state.current.id),files=(await (await page.request.get('/api/files?item_id='+id)).json()).files;expect(files).toHaveLength(1);expect(await (await page.request.get('/files/'+files[0].id)).body()).toEqual(bytes);await reopen(page,id);await expect(page.locator('.native-pdf iframe')).toHaveCount(1);
});

test('paper profiles use a required upload and optional source, then carry reviewed field tags into the catalogue',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');expect(await dialog.locator('#paper-reference').getAttribute('required')).toBeNull();expect(await dialog.locator('#paper-pdf-input').evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('#paper-reference'))&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
 const evidence=['Synthetic Sequence Study','Example Author One and Example Author Two','Example University','Corresponding author: Example Author Two, Example Learning Lab.','Accepted at Example Conference 2026.','We study machine learning methods for time series forecasting and compare prediction errors.'];const extra=evidence.map((text,i)=>'1 0 0 1 30 '+(600-i*25)+' Tm ('+text+') Tj').join(' ');
 await dialog.locator('#paper-pdf-input').setInputFiles({name:'profile.pdf',mimeType:'application/pdf',buffer:chosenPDF('PROFILE_FIXTURE',extra)});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-generate')).toBeEnabled();const before=(await (await page.request.get('/api/items?kind=paper')).json()).total;await dialog.locator('#paper-generate').click();await expect(dialog.locator('.paper-analysis-result')).toBeVisible();await expect(dialog.locator('#paper-title')).toHaveValue('Synthetic Sequence Study');await expect(dialog.locator('#paper-author')).toHaveValue('Example Author One; Example Author Two');for(const text of ['已录用','Example Conference','研究方向','Contribution'])await expect(dialog.locator('.paper-analysis-preview')).toContainText(text);await expect(dialog.getByRole('checkbox',{name:'保存领域标签 机器学习',exact:true})).toBeChecked();await expect(dialog.getByRole('checkbox',{name:'保存领域标签 时间序列预测',exact:true})).toBeChecked();expect((await (await page.request.get('/api/items?kind=paper')).json()).total).toBe(before);
 await page.screenshot({path:'artifacts/rich/paper-profile-desktop.png'});await page.route('**/api/papers/draft',async route=>{if(route.request().postDataJSON().reviewed_analysis)await new Promise(resolve=>setTimeout(resolve,250));await route.continue();});await dialog.locator('#paper-title').fill('Reviewed sequence study');await dialog.locator('#paper-reference').fill('https://example.org/attribution');await expect(dialog.locator('.paper-analysis-result')).toBeVisible();await expect(dialog.locator('.paper-prepared')).toBeVisible();await dialog.getByRole('checkbox',{name:'保存领域标签 机器学习',exact:true}).uncheck();await dialog.locator('#paper-use').click();await expect(dialog).toHaveCount(0);await expect(page.locator('#edit-title')).toHaveValue('Reviewed sequence study');expect(await page.evaluate(()=>state.current.tags)).toBe('论文,时间序列预测');expect(await page.evaluate(()=>state.current.id)).toBeNull();await save(page);const id=await page.evaluate(()=>state.current.id);await expect(page.locator('#item-list')).toContainText('时间序列预测');await reopen(page,id);expect(await page.evaluate(()=>state.current.tags)).toBe('论文,时间序列预测');await expect(page.locator('#edit-title')).toHaveValue('Reviewed sequence study');expect(await content(page)).toContain('https://example.org/attribution');expect(await content(page)).toContain('Contribution');
});

test('paper reading reports follow the compact template without extra abstracts or review boilerplate',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');
 const lines=['Abstract','We present a mixture of temporal experts for time series forecasting.','A routing network selects experts from the current sequence state,','while an adaptive training weight balances short and long temporal patterns.','Shared representations connect the expert outputs to the forecast head.','1 Introduction'];
 const extra=lines.map((text,i)=>'1 0 0 1 30 '+(600-i*25)+' Tm ('+text+') Tj').join(' ');await dialog.locator('#paper-pdf-input').setInputFiles({name:'reading.pdf',mimeType:'application/pdf',buffer:chosenPDF('READING_FIXTURE',extra)});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-generate')).toBeEnabled();await dialog.locator('#paper-generate').click();await expect(dialog.locator('.paper-analysis-result')).toBeVisible();
 const preview=dialog.locator('.paper-analysis-preview');await expect(preview.locator('h2')).toHaveText(['阅读笔记']);await expect(preview).toContainText('Motivation');await expect(preview).toContainText('Contribution');await expect(preview).not.toContainText('English Abstract');for(const phrase of ['依据所提供','待核实','材料未明确','归类依据','关键证据与边界','阅读依据'])await expect(preview).not.toContainText(phrase);await expect(dialog.locator('.paper-field-tags')).toBeHidden();await page.screenshot({path:'artifacts/rich/paper-reading-preview.png'});
 await dialog.locator('#paper-use').click();await expect(dialog).toHaveCount(0);await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('.rich-document')).toContainText('时序专家混合方法');const stored=await content(page);expect(stored.match(/^## .+$/gm)).toEqual(['## 论文信息','## 阅读笔记','## 原文 PDF']);expect(stored).not.toContain('待核实');await expect(page.locator('.native-pdf iframe')).toHaveCount(1);
});

test('long PDF text stops at the evidence limit and still previews, analyzes and saves',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');
 // A large final chunk exercises cancellation after the worker has closed its sink.
 const words='Bounded synthetic paper evidence with methods and limitations. ';
 const extra=Array.from({length:61},()=> '/F1 0.1 Tf 1 0 0 1 30 600 Tm ('+words.repeat(17)+') Tj').join(' ');
 const bytes=chosenPDF('LONG_SYNTHETIC_PAPER',extra);
 await dialog.locator('#paper-pdf-input').setInputFiles({name:'long-paper.pdf',mimeType:'application/pdf',buffer:bytes});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-title')).toHaveValue('LONG_SYNTHETIC_PAPER');await expect(dialog.locator('.paper-import-error')).toBeEmpty();await expect(dialog.locator('.paper-text-status')).toContainText('部分文字');await expect(dialog.locator('.paper-transfer-progress')).toContainText('PDF 上传完成');await expect(dialog.locator('#paper-generate')).toBeEnabled();await expect(dialog.frameLocator('iframe').locator('.page canvas')).toBeVisible();
 const request=page.waitForRequest(r=>r.url().endsWith('/api/papers/draft'));await dialog.locator('#paper-generate').click();const payload=(await request).postDataJSON();expect(payload.truncated).toBe(true);expect(payload.text.length).toBeGreaterThan(59000);expect(payload.text.length).toBeLessThanOrEqual(60000);expect(payload.text).toContain('Bounded synthetic paper');await expect(dialog.locator('.paper-analysis-result')).toBeVisible();await dialog.locator('#paper-use').click();await save(page);const id=await page.evaluate(()=>state.current.id),files=(await (await page.request.get('/api/files?item_id='+id)).json()).files;expect(files).toHaveLength(1);expect(await (await page.request.get('/files/'+files[0].id)).body()).toEqual(bytes);
});

test('PDF extraction infrastructure errors retain upload success and do not blame the file',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');await page.route('**/pdf.worker.min.mjs*',route=>route.abort());await dialog.locator('#paper-pdf-input').setInputFiles({name:'readable.pdf',mimeType:'application/pdf',buffer:chosenPDF('READABLE_PDF')});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('.paper-import-error')).toContainText('文字读取失败');await expect(dialog.locator('.paper-import-error')).not.toContainText('更换有效');await expect(dialog.locator('.paper-transfer-progress')).toContainText('PDF 上传完成');await expect(dialog.locator('.paper-transfer-progress progress')).toHaveAttribute('value','100');await expect(dialog.locator('.paper-transfer-progress .is-failed')).toHaveCount(0);await expect(dialog.locator('#paper-generate')).toBeDisabled();await dialog.locator('.paper-close').click();
});

test('source links stay as attribution and replacing an uploaded PDF invalidates old analysis',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');await dialog.locator('#paper-reference').fill('https://example.org/blocked');await dialog.locator('#paper-pdf-input').setInputFiles({name:'preferred.pdf',mimeType:'application/pdf',buffer:chosenPDF('USER_PDF_PRIORITY')});const prepare=page.waitForRequest(r=>r.url().endsWith('/api/papers/prepare'));await dialog.locator('#paper-prepare').click();expect((await prepare).postDataJSON().file_id).toBeTruthy();await expect(dialog.locator('#paper-title')).toHaveValue('USER_PDF_PRIORITY');await expect(dialog.locator('.paper-selected-info')).toContainText('preferred.pdf');await dialog.locator('#paper-generate').click();await expect(dialog.locator('.paper-analysis-result')).toBeVisible();const previousURL=await dialog.locator('iframe').getAttribute('src'),previousId=new URL('http://localhost'+previousURL).searchParams.get('file').match(/[a-f0-9]{32}/)[0];await dialog.locator('#paper-pdf-input').setInputFiles({name:'replacement.pdf',mimeType:'application/pdf',buffer:chosenPDF('REPLACEMENT_PDF')});await expect(dialog.locator('.paper-prepared')).toBeHidden();await expect(dialog.locator('.paper-analysis-result')).toBeHidden();await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-title')).toHaveValue('REPLACEMENT_PDF');await dialog.locator('#paper-use').click();await save(page);const id=await page.evaluate(()=>state.current.id),stored=(await (await page.request.get('/api/items/'+id)).json()).item,files=(await (await page.request.get('/api/files?item_id='+id)).json()).files;expect(files).toHaveLength(1);expect(files[0].name).toBe('replacement.pdf');expect(stored.content).not.toContain(previousId);expect(stored.content).toContain('https://example.org/blocked');expect(stored.content).not.toContain('USER_PDF_PRIORITY');expect(await (await page.request.get('/files/'+files[0].id)).body()).toEqual(chosenPDF('REPLACEMENT_PDF'));expect((await page.request.get('/files/'+previousId)).status()).toBe(404);
});

test('a source URL never starts retrieval and manual uploads work on narrow screens',async({page})=>{
 await page.setViewportSize({width:390,height:844});await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog'),retrieval=[];page.on('request',r=>{if(/\/api\/papers\/(prepare|pdf|lookup|draft)$/.test(r.url())||r.url().startsWith('https://example.org/'))retrieval.push(r.url());});await dialog.locator('#paper-reference').fill('https://example.org/blocked');await expect(dialog.locator('#paper-prepare')).toBeDisabled();await expect(dialog.locator('.dialog-note')).toContainText('可选填来源链接');expect(retrieval).toEqual([]);await expect(dialog.locator('#paper-open-source')).toHaveAttribute('href','https://example.org/blocked');await expect(dialog.locator('#paper-use')).toBeDisabled();await expect(dialog.locator('#paper-generate')).toBeDisabled();await dialog.locator('#paper-pdf-input').setInputFiles({name:'manual.pdf',mimeType:'application/pdf',buffer:chosenPDF('MANUAL_FALLBACK')});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-title')).toHaveValue('MANUAL_FALLBACK');for(const width of [390,320]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();await expect(dialog.locator('#paper-use')).toBeInViewport();}await page.screenshot({path:'artifacts/rich/manual-paper-mobile.png'});await dialog.locator('#paper-use').click();await save(page);await expect(page.locator('.native-pdf iframe')).toHaveCount(1);
});

test('PDF insertion only uploads local files and legacy external PDF blocks never fetch their source',async({page})=>{
 await login(page);await blank(page,'浏览器测试：手动 PDF');const outbound=[];page.on('request',r=>{if(r.url().startsWith('https://example.org/')||r.url().endsWith('/api/papers/pdf'))outbound.push(r.url());});
 await setContent(page,'@[pdf](https://example.org/legacy.pdf)');await expect(page.locator('.native-pdf')).toContainText('上传本地文件');await expect(page.locator('.native-pdf a')).toHaveAttribute('href','https://example.org/legacy.pdf');await expect(page.locator('.native-pdf iframe')).toHaveCount(0);await expect(page.locator('.native-pdf-import button')).toHaveCount(0);await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await page.locator('[data-mode="read"]').click();await expect(page.locator('.native-pdf')).toContainText('上传本地文件');expect(outbound).toEqual([]);
 await page.locator('[data-mode="write"]').click();await insert(page,'pdf');await expect(page.locator('#media-dialog')).toBeVisible();await expect(page.locator('#media-form')).toBeHidden();await expect(page.locator('#media-link-divider')).toBeHidden();const chooser=page.waitForEvent('filechooser');await page.locator('#media-upload').click();await (await chooser).setFiles({name:'local.pdf',mimeType:'application/pdf',buffer:chosenPDF('MANUAL_BLOCK')});await expect(page.locator('.native-pdf iframe')).toHaveCount(1);await expect(page.frameLocator('.native-pdf iframe').locator('.textLayer')).toContainText('MANUAL_BLOCK');expect(outbound).toEqual([]);
 await insert(page,'image');await expect(page.locator('#media-form')).toBeVisible();await expect(page.locator('#media-link-divider')).toBeVisible();await page.route('https://example.org/fixture.png',route=>route.fulfill({contentType:'image/png',body:pixel}));await page.locator('#media-url').fill('https://example.org/fixture.png');await page.locator('#media-submit').click();await expect(page.locator('.rich-document img')).toHaveAttribute('src','https://example.org/fixture.png');
});

test('cancelled paper imports go to recoverable trash and invalid uploads create no attachment',async({page})=>{
 await login(page);const before=(await (await page.request.get('/api/items?kind=paper')).json()).total;await paperEntry(page);const dialog=page.locator('.paper-import-dialog');await dialog.locator('#paper-pdf-input').setInputFiles({name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('<html>Not a PDF</html>')});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('.paper-import-error')).toContainText('有效的 PDF');await expect(dialog.locator('#paper-use')).toBeDisabled();await dialog.locator('#paper-pdf-input').setInputFiles({name:'temporary.pdf',mimeType:'application/pdf',buffer:chosenPDF('CANCELLED_IMPORT')});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-title')).toHaveValue('CANCELLED_IMPORT');const src=await dialog.locator('iframe').getAttribute('src'),id=new URL('http://localhost'+src).searchParams.get('file').match(/[a-f0-9]{32}/)[0];await dialog.locator('.paper-close').click();await expect.poll(async()=>(await page.request.get('/files/'+id)).status()).toBe(404);const trash=(await (await page.request.get('/api/trash')).json()).files;expect(trash.some(file=>file.id===id)).toBeTruthy();expect((await (await page.request.get('/api/items?kind=paper')).json()).total).toBe(before);
});

test('failed paper analysis clears an older preview and still permits archiving the selected PDF',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');await dialog.locator('#paper-pdf-input').setInputFiles({name:'analysis.pdf',mimeType:'application/pdf',buffer:chosenPDF('ANALYSIS_RETRY')});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-generate')).toBeEnabled();await dialog.locator('#paper-generate').click();await expect(dialog.locator('.paper-analysis-result')).toBeVisible();await page.route('**/api/papers/draft',async route=>{if(route.request().postDataJSON().generate)await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'整理暂时超时，请重试'})});else await route.continue();});await dialog.locator('#paper-generate').click();await expect(dialog.locator('.paper-ai-progress').getByRole('alert')).toContainText('超时');await expect(dialog.locator('.paper-analysis-result')).toBeHidden();await dialog.locator('#paper-use').click();await expect(page.locator('.rich-document')).toContainText('阅读笔记');await expect(page.locator('.rich-document')).not.toContainText('如何把阅读与独立思考联系起来');await expect(page.locator('.native-pdf iframe')).toHaveCount(1);await save(page);
});

async function createShare(page,title='浏览器测试：分享的研究笔记',passwordRequired=true){
 if(page.viewportSize().width<800)await page.getByRole('button',{name:'打开导航'}).click();
 await blank(page,title);await setContent(page,'## 验证内容\n\n只有这个保存版本会公开。公式 $x^2$。\n\n```python\nprint("shared snapshot")\n```\n\n- [ ] 只读待办\n\n@[pdf](/files/'+('b'.repeat(32))+'?inline=1)');
 await page.locator('#asset-input').setInputFiles({name:'share-image.png',mimeType:'image/png',buffer:pixel});await expect(page.locator('.rich-document img')).toHaveCount(1);
 await page.locator('#share-document').click();await expect(page.getByRole('dialog',{name:'分享文档'})).toBeVisible();await expect(page.locator('#share-duration option')).toHaveText(['1 天','7 天','30 天','永久']);await expect(page.locator('#share-create')).toContainText('保存并');
 await expect(page.getByRole('switch',{name:'密码保护'})).toBeChecked();if(!passwordRequired)await page.getByRole('switch',{name:'密码保护'}).uncheck();
 await page.locator('#share-create').click();await expectShareLink(page);await expect(page.locator('#share-create')).toBeEnabled();if(passwordRequired)await expect(page.locator('#share-owner-password')).toHaveValue(/^[A-Za-z0-9]{16}$/);else await expect(page.locator('#share-password-field')).toBeHidden();
 return {url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue(),id:await page.evaluate(()=>state.current.id)};
}
async function unlockShare(guest,share){await guest.goto(share.url);const password=guest.locator('#share-password');await expect.poll(async()=>await password.isVisible()||await guest.locator('#share-article').isVisible(),{timeout:8000}).toBe(true);if(await password.isVisible()){await password.fill(share.password);await guest.locator('#share-unlock').click();}await expect(guest.locator('#share-article')).toBeVisible();}

test('sharing without a password opens rich content and PDF directly on mobile and copies only its link',async({page,browser})=>{
 await login(page);await page.setViewportSize({width:390,height:844});const share=await createShare(page,'浏览器测试：直接分享论文',false);
 await expect(page.locator('#share-copy-all')).toHaveText('复制链接');await expect(page.locator('#share-create')).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedShare=text;}}}));await page.locator('#share-copy-all').click();await expect.poll(()=>page.evaluate(()=>window.copiedShare)).toBe(share.url);
 await page.locator('.share-close').click();await page.locator('#share-document').click();await expect(page.locator('#share-link')).toHaveValue(share.url);await expect(page.getByRole('switch',{name:'密码保护'})).not.toBeChecked();await expect(page.locator('#share-password-field')).toBeHidden();await page.screenshot({path:'artifacts/rich/share-no-password-mobile.png'});
 const context=await browser.newContext({viewport:{width:390,height:844}}),guest=await context.newPage(),unlocks=[];guest.on('request',request=>{if(request.url().endsWith('/unlock'))unlocks.push(request.url())});
 try{await guest.goto(share.url);await expect(guest.locator('#share-article')).toBeVisible();await expect(guest.locator('#share-form')).toBeHidden();await expect(guest.locator('.rich-document')).toHaveAttribute('contenteditable','false');await expect(guest.locator('.katex')).toHaveCount(1);await expect.poll(()=>guest.locator('.rich-document img').evaluate(el=>el.naturalWidth)).toBe(1);await expect(guest.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();expect(unlocks).toEqual([]);expect(await context.cookies()).toEqual([]);await guest.screenshot({path:'artifacts/rich/share-no-password-reader.png',fullPage:true});await page.locator('#share-revoke').click();await expect(page.locator('.share-dialog-status')).toContainText('分享已停止');await guest.reload();await expect(guest.locator('#share-message')).toContainText('已停止');await expect(guest.locator('#share-form')).toBeHidden();await expect(guest.locator('#share-article')).toBeHidden();}finally{await context.close();}
});

test('sharing protection can be toggled on the same link and failed changes restore its saved state',async({page,browser})=>{
 await login(page);const share=await createShare(page,'浏览器测试：切换分享密码');const toggle=page.getByRole('switch',{name:'密码保护'}),context=await browser.newContext(),guest=await context.newPage();
 try{await unlockShare(guest,share);const file=await guest.locator('.rich-document img').getAttribute('src');
  await page.route('**/share/settings',route=>route.fulfill({status:503,json:{error:'模拟设置失败'}}),{times:1});await toggle.click();await expect(page.locator('.share-dialog-status')).toContainText('模拟设置失败');await expect(toggle).toBeChecked();await expect(page.locator('#share-owner-password')).toHaveValue(share.password);
  await toggle.uncheck();await expect(page.locator('.share-dialog-status')).toContainText('密码保护已关闭');await expect(page.locator('#share-link')).toHaveValue(share.url);await expect(page.locator('#share-password-field')).toBeHidden();await context.clearCookies();await guest.reload();await expect(guest.locator('#share-article')).toBeVisible();
  await toggle.check();await expect(page.locator('.share-dialog-status')).toContainText('密码保护已开启');await expect(page.locator('#share-link')).toHaveValue(share.url);const password=await page.locator('#share-owner-password').inputValue();expect(password).toMatch(/^[A-Za-z0-9]{16}$/);expect(password).not.toBe(share.password);
  expect((await context.request.get(share.url+'/document')).status()).toBe(401);expect((await context.request.get(shareOrigin()+file)).status()).toBe(401);await guest.reload();await expect(guest.locator('#share-form')).toBeVisible();await expect(guest.locator('#share-article')).toBeHidden();await unlockShare(guest,{...share,password});await expect(guest.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();
 }finally{await context.close();}
});

test('sharing saves a protected snapshot and renders read-only rich blocks, images and PDF',async({page,browser})=>{
 await login(page);const share=await createShare(page);const context=await browser.newContext(),guest=await context.newPage(),errors=[];guest.on('pageerror',e=>errors.push(e.message));
 try{
  await guest.goto(share.url);await expect(guest.locator('#share-gate')).toBeVisible();await expect(guest.locator('#share-article')).toBeHidden();expect(await guest.content()).not.toContain('只有这个保存版本会公开');expect((await context.request.get(share.url+'/document')).status()).toBe(401);
  await guest.locator('#share-password').fill('synthetic-wrong-password');await guest.locator('#share-unlock').click();await expect(guest.locator('#share-message')).toContainText('密码不正确');
  await unlockShare(guest,share);await expect(guest.locator('.rich-document')).toHaveAttribute('contenteditable','false');await expect(guest.locator('.katex')).toHaveCount(1);await expect(guest.locator('li[data-type="taskItem"] input')).toBeDisabled();await expect.poll(()=>guest.locator('.rich-document img').evaluate(el=>el.naturalWidth)).toBe(1);
  const block=guest.locator('.native-code-block');await expect(block.locator('.hljs-built_in')).toBeVisible();await block.locator('.code-fold').click();await expect(block.locator('pre')).toBeHidden();await block.locator('.code-fold').click();await expect(block.locator('pre')).toBeVisible();
  await expect(guest.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();await expect(guest.frameLocator('.native-pdf iframe').locator('.textLayer')).toContainText('Workmoire');
  expect((await context.request.get(shareOrigin()+'/api/items')).status()).toBe(404);expect((await context.request.get(shareOrigin()+'/static/app.js')).status()).toBe(404);
 await page.locator('.share-close').click();await setContent(page,'后续的已保存修改');await save(page);await expect.poll(async()=>JSON.stringify(await (await context.request.get(share.url+'/document')).json())).toContain('后续的已保存修改');await guest.reload();await expect(guest.locator('.rich-document')).toContainText('后续的已保存修改');await expect(guest.locator('.rich-document')).not.toContainText('只有这个保存版本会公开');
  await guest.screenshot({path:'artifacts/rich/share-reader-desktop.png',fullPage:true});expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('sharing password reset, expiry settings and revocation invalidate reader access',async({page,browser})=>{
 await login(page);const share=await createShare(page,'浏览器测试：分享权限');const context=await browser.newContext(),guest=await context.newPage();
 try{
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedShare=text;}}}));for(const duration of ['1','7','30','0']){await page.locator('#share-duration').selectOption(duration);await expect(page.locator('#share-copy-all')).toBeEnabled();await page.evaluate(()=>window.copiedShare=null);await page.locator('#share-copy-all').click();await expect.poll(()=>page.evaluate(()=>window.copiedShare)).toBe('文档分享：'+share.url+'\n访问密码：'+share.password);}await expect(page.locator('#share-expiry')).toBeHidden();await expect(page.getByRole('dialog',{name:'分享文档'})).not.toContainText('永久有效，可随时停止分享');await unlockShare(guest,share);
  const file=(await guest.locator('.rich-document img').getAttribute('src'));await page.locator('#share-reset-password').click();await expect(page.locator('.share-dialog-status')).toContainText('原密码和访问会话已失效');const replacement=await page.locator('#share-owner-password').inputValue();expect(replacement).not.toBe(share.password);expect(replacement).toMatch(/^[A-Za-z0-9]{16}$/);for(const pattern of [/[A-Z]/,/[a-z]/,/[0-9]/])expect(replacement).toMatch(pattern);
  expect((await context.request.get(share.url+'/document')).status()).toBe(401);expect((await context.request.get(shareOrigin()+file)).status()).toBe(401);
  await unlockShare(guest,{...share,password:replacement});await page.locator('#share-revoke').click();await expect(page.locator('.share-dialog-status')).toContainText('分享已停止');await guest.reload();await expect(guest.locator('#share-article')).toBeHidden();await expect(guest.locator('#share-message')).toContainText('已停止');expect((await context.request.get(shareOrigin()+file)).status()).toBe(404);
 }finally{await context.close();}
});

test('sharing controls and reader remain usable at phone widths',async({page,browser})=>{
 await login(page);await page.setViewportSize({width:390,height:844});const share=await createShare(page,'浏览器测试：手机分享');await expect(page.locator('#share-create')).toBeInViewport();await expect(page.locator('#share-copy-all')).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.screenshot({path:'artifacts/rich/share-dialog-mobile.png'});
 const context=await browser.newContext({viewport:{width:390,height:844}}),guest=await context.newPage();try{await unlockShare(guest,share);await expect(guest.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();expect(await guest.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await guest.screenshot({path:'artifacts/rich/share-reader-mobile.png',fullPage:true});}finally{await context.close();}
});

test('About and version links preserve the current draft and show honest release states',async({page})=>{
 await login(page);await expect(page.locator('#app-version')).toHaveText('v'+releaseVersion);await page.evaluate(()=>openDocument(1,true));await expect(page.locator('.rich-document .katex').first()).toBeVisible();await page.screenshot({path:'artifacts/rich/readme-desktop.png'});
 await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.insertText(' 本机草稿保留');
 const versionCheck='**/api/version?check=1';
 await page.route(versionCheck,async route=>{
  const response=await route.fetch();
  const release=await response.json();
  await route.fulfill({response,json:{...release,notes:'参阅[使用说明](docs/user-guide.md)。'}});
 });
 await page.locator('#settings-button').click();await page.locator('#about-button').click();await expect(page.getByRole('dialog',{name:'关于 Workmoire'})).toBeVisible();await expect(page.locator('#about-status')).toHaveText('已是 GitHub 最新发布版本');await expect(page.locator('#about-version')).toHaveText('v'+releaseVersion);await expect(page.locator('#about-notes a').filter({hasText:'使用说明'})).toHaveAttribute('href','https://github.com/ZAIQuQ/Workmoire/blob/main/docs/user-guide.md');await expect(page.locator('#about-github')).toHaveAttribute('href','https://github.com/ZAIQuQ/Workmoire');await expect(page.locator('#about-github .icon')).toHaveCount(2);await expect(page.locator('#about-changelog')).toHaveAttribute('href',/CHANGELOG.md$/);await page.screenshot({path:'artifacts/rich/about-desktop.png'});
 await page.locator('.about-close').click();await expect(page.locator('.rich-document')).toContainText('本机草稿保留');await expect(page.locator('#save-state')).toContainText('未保存');
 await page.unroute(versionCheck);
 const local=await (await page.request.get('/api/version')).json();
 await page.route('**/api/version?check=1',route=>route.fulfill({json:{...local,latest:{status:'unavailable'}}}));await page.locator('#app-version').click();await expect(page.locator('#about-status')).toContainText('暂时无法检查');await page.locator('.about-close').click();
 await page.unroute('**/api/version?check=1');await page.route('**/api/version?check=1',route=>route.fulfill({json:{...local,latest:{status:'available',version:'9.0.0',comparison:'newer',url:'https://github.com/ZAIQuQ/Workmoire/releases/tag/v9.0.0',notes:'## 新版本\n\n更新说明。'}}}));await page.setViewportSize({width:390,height:844});await page.locator('#mobile-menu').click();await page.locator('#app-version').click();await expect(page.locator('#about-status')).toHaveText('有新版本 v9.0.0');await expect(page.locator('#about-latest')).toHaveAttribute('href',/v9.0.0$/);await expect(page.locator('#about-github')).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.screenshot({path:'artifacts/rich/about-mobile.png'});await page.keyboard.press('Escape');await expect(page.locator('#about-dialog')).toHaveCount(0);await expect(page.locator('.rich-document')).toContainText('本机草稿保留');
});

test('the right document outline navigates both modes without changing content or the caret',async({page})=>{
 const errors=[];page.on('pageerror',error=>errors.push(error.message));await login(page);await blank(page,'浏览器测试：正文右侧目录');
 const body='# 研究问题\n\n'+('用于验证目录定位的正文。\n\n'.repeat(12))+'## 方法设计\n\n'+('这一节说明研究方法。\n\n'.repeat(12))+'### 重复标题\n\n'+('子章节正文。\n\n'.repeat(12))+'## 重复标题\n\n'+('另一章节正文。\n\n'.repeat(12))+'###### 补充细节\n\n结束。';await setContent(page,body);await save(page);
 // Load the saved fixture so its bulk insertion cannot join the heading edit's undo group.
 await reopen(page,await page.evaluate(()=>state.current.id));
 const rail=page.locator('#document-outline'),links=rail.locator('[data-outline-index]'),scroll=page.locator('#rich-editor .rich-editor-scroll');await expect(rail).toBeVisible();await expect(links).toHaveText(['研究问题','方法设计','重复标题','重复标题','补充细节']);await expect(links.nth(4)).toHaveAttribute('data-level','6');await expect(page.locator('#outline-toggle')).toBeHidden();
 const bounds=await page.evaluate(()=>({body:document.querySelector('#rich-editor').getBoundingClientRect().toJSON(),rail:document.querySelector('#document-outline').getBoundingClientRect().toJSON()}));expect(bounds.rail.x).toBeGreaterThanOrEqual(bounds.body.right-1);
 const before=await native(page),selection=await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON());await links.nth(3).click();await expect(links.nth(3)).toHaveAttribute('aria-current','location');await expect(page.locator('.rich-document h2').last()).toBeInViewport();expect(await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON())).toEqual(selection);expect(await native(page)).toEqual(before);await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.locator('[data-mode="read"]').click();await expect(rail).toBeVisible();await links.first().click();await expect(links.first()).toHaveAttribute('aria-current','location');await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');await scroll.evaluate(el=>{el.scrollTop=el.scrollHeight});await expect(links.last()).toHaveAttribute('aria-current','location');await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.locator('[data-mode="write"]').click();await page.evaluate(()=>{const e=state.editor.tiptap,h=state.editor.outline()[1];e.commands.insertContentAt({from:h.pos+1,to:h.pos+1+e.state.doc.nodeAt(h.pos).textContent.length},'实验方案');});await expect(links.nth(1)).toHaveText('实验方案');await page.evaluate(()=>state.editor.tiptap.commands.undo());await expect(links.nth(1)).toHaveText('方法设计');await page.evaluate(()=>{const e=state.editor.tiptap,h=state.editor.outline()[1];e.chain().setTextSelection(h.pos+1).setParagraph().run();});await expect(links).toHaveCount(4);await page.evaluate(()=>state.editor.tiptap.commands.undo());await expect(links).toHaveCount(5);
 await links.first().click();await page.screenshot({path:'artifacts/rich/outline-desktop.png'});await page.locator('#focus-mode').click();await expect(rail).toBeVisible();await expect(page.locator('.editor-footer')).toBeHidden();await expect(page.locator('#bug-report-trigger')).toBeHidden();await page.keyboard.press('Escape');await expect(page.locator('.editor-footer')).toBeVisible();await expect(page.locator('#bug-report-trigger')).toBeVisible();await page.locator('#focus-mode').click();await page.screenshot({path:'artifacts/rich/outline-focus.png'});await page.screenshot({path:'artifacts/rich/focus-overview.png',clip:{x:0,y:0,width:page.viewportSize().width,height:360}});expect(errors).toEqual([]);
});

test('focus mode concentrates writing and reading in one compact header while preserving draft, selection and PDF state',async({page})=>{
 await login(page);await blank(page,'浏览器测试：专注于正文');await setContent(page,'## 当前章节\n\n可继续编辑的正文。\n\n@[pdf](/files/'+('b'.repeat(32))+'?inline=1)');await expect(page.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();await page.frameLocator('.native-pdf iframe').locator('#pdf-zoom').selectOption('1.5');await save(page);await page.evaluate(()=>{window.focusPDF=document.querySelector('.native-pdf iframe');window.focusTitle=document.querySelector('#edit-title');state.editor.tiptap.commands.setTextSelection({from:2,to:4});state.editor.tiptap.view.focus();});
 await expect(page.locator('.rich-bubble-menu')).toBeVisible();const before=await native(page),selection=await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON()),normalTop=await page.locator('.document-body').evaluate(el=>el.getBoundingClientRect().top);
 await page.locator('#focus-mode').click();await expect(page.locator('body')).toHaveClass(/focus-mode/);await expect(page.locator('.document-title-block')).toBeHidden();await expect(page.locator('.editor-toolbar')).toBeHidden();await expect(page.locator('.editor-footer')).toBeHidden();await expect(page.locator('#focus-tools-toggle')).toBeVisible();await expect(page.locator('.focus-title-slot #edit-title')).toHaveValue('浏览器测试：专注于正文');expect(await page.evaluate(()=>window.focusTitle===document.querySelector('#edit-title'))).toBe(true);expect(await page.locator('.document-body').evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(normalTop-100);expect(await page.locator('.document-topline').evaluate(el=>el.getBoundingClientRect().height)).toBeLessThan(50);expect(await native(page)).toEqual(before);expect(await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON())).toEqual(selection);await expect.poll(()=>page.evaluate(()=>document.querySelector('.rich-bubble-menu').getBoundingClientRect().bottom<=state.editor.tiptap.view.coordsAtPos(state.editor.tiptap.state.selection.from).top+1)).toBe(true);
 await page.locator('#focus-tools-toggle').click();await expect(page.locator('.editor-toolbar')).toBeVisible();await page.locator('.block-insert-menu > summary').click();await expect(page.locator('.block-insert-menu [data-command="pdf"]')).toBeInViewport();await page.keyboard.press('Escape');await expect(page.locator('body')).toHaveClass(/focus-mode/);await expect(page.locator('.block-insert-menu')).not.toHaveAttribute('open','');await page.locator('#focus-tools-toggle').click();await expect(page.locator('.editor-toolbar')).toBeHidden();await page.locator('[data-mode="read"]').click();await expect(page.locator('#focus-tools-toggle')).toBeHidden();await expect(page.locator('#save-content')).toBeHidden();await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');expect(await page.evaluate(()=>window.focusPDF===document.querySelector('.native-pdf iframe'))).toBe(true);await expect(page.frameLocator('.native-pdf iframe').locator('#pdf-zoom')).toHaveValue('1.5');await page.screenshot({path:'artifacts/rich/focus-read.png'});
 await page.locator('[data-mode="write"]').click();await page.locator('#edit-title').fill('专注模式中修改的标题');await expect(page.locator('#save-state')).toHaveText('未保存');await page.locator('[data-mode="read"]').click();await expect(page.locator('#save-content')).toBeVisible();await save(page);await expect(page.locator('#save-content')).toBeHidden();await expect(page.locator('#toast')).toBeHidden();await page.locator('[data-mode="write"]').click();await page.screenshot({path:'artifacts/rich/focus-write.png'});await page.locator('#focus-mode').click();await expect(page.locator('.document-title-block #edit-title')).toHaveValue('专注模式中修改的标题');await expect(page.locator('.document-subline .view-modes')).toBeVisible();await expect(page.locator('.editor-toolbar')).toBeVisible();expect(await page.evaluate(()=>window.focusPDF===document.querySelector('.native-pdf iframe'))).toBe(true);expect((await native(page)).document).toEqual(before.document);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('#edit-title')).toHaveValue('专注模式中修改的标题');
});

test('wide focus layout and chapter search keep the document and selection intact',async({page})=>{
 await page.setViewportSize({width:2560,height:1100});
 await login(page);
 await blank(page,'宽栏阅读');
 const chapters=Array.from({length:14},(_,i)=>'## 方法 章节 '+i+'\n\n'+('这一段包含双语 mixed text。'.repeat(28)));
 await setContent(page,chapters.join('\n\n')+'\n\n@[pdf](/files/'+('b'.repeat(32))+'?inline=1)');
 await save(page);
 const width=page.locator('#document-width'),editor=page.locator('.rich-document');
 await expect(width).toHaveValue('standard');
 await page.locator('#focus-mode').click();
 await expect(width).toHaveValue('wide');
 const wide=(await editor.boundingBox()).width;
 expect(wide).toBeGreaterThan(1500);
 await page.evaluate(()=>{
  window.widthPDF=document.querySelector('.native-pdf iframe');
  state.editor.tiptap.commands.setTextSelection({from:2,to:5});
 });
 const selection=await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON());
 const before=await native(page);
 await width.selectOption('full');
 expect((await editor.boundingBox()).width).toBeGreaterThan(2000);
 expect(await page.evaluate(()=>window.widthPDF===document.querySelector('.native-pdf iframe'))).toBe(true);
 expect(await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON())).toEqual(selection);
 const search=page.getByRole('searchbox',{name:'搜索章节'});
 await search.fill('方法 13');
 const rail=page.locator('#document-outline');
 await expect(rail.locator('[data-outline-index]:visible')).toHaveCount(1);
 await search.press('Enter');
 await expect(editor.getByRole('heading',{name:'方法 章节 13',exact:true})).toBeInViewport();
 await search.fill('没有这一章');
 await expect(rail.getByRole('status')).toHaveText('没有匹配的章节。');
 await search.press('Escape');
 await expect(search).toHaveValue('');
 await expect(rail.locator('[data-outline-index]:visible')).toHaveCount(14);
 await page.locator('[data-mode="read"]').click();
 await expect(width).toHaveValue('full');
 await expect(editor).toHaveAttribute('contenteditable','false');
 await expect(page.locator('#save-state')).toHaveText('已保存');
 expect(await native(page)).toEqual(before);
 await page.locator('#focus-mode').click();
 await expect(width).toHaveValue('standard');
 await page.locator('#focus-mode').click();
 await expect(width).toHaveValue('full');
});

test('focus controls, menus and outline remain reachable on narrow screens and Escape restores the regular layout',async({page})=>{
 await login(page);await blank(page,'很长的文档标题用于确认专注模式顶栏不会挤占正文或横向溢出');await setContent(page,'## 开始\n\n'+('正文内容\n\n'.repeat(30))+'## 结尾');await page.locator('.rich-document > p').nth(12).evaluate(node=>{const scroll=document.querySelector('.rich-editor-scroll');scroll.scrollTop+=node.getBoundingClientRect().top-scroll.getBoundingClientRect().top-16;window.focusReadingAnchor=node;});await page.locator('#focus-mode').click();await expect.poll(()=>page.evaluate(()=>window.focusReadingAnchor.getBoundingClientRect().top-document.querySelector('.rich-editor-scroll').getBoundingClientRect().top)).toBeCloseTo(16,0);
 for(const width of [768,390,320]){await page.setViewportSize({width,height:844});await expect(page.locator('#focus-mode')).toBeInViewport();await expect(page.locator('#focus-tools-toggle')).toBeInViewport();await expect(page.locator('#save-content')).toBeInViewport();await expect(page.locator('.focus-view-controls [data-mode="read"]')).toBeInViewport();expect(await page.locator('.document-topline').evaluate(el=>el.getBoundingClientRect().height)).toBeLessThan(50);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
 await page.locator('#focus-tools-toggle').focus();await page.keyboard.press('Tab');await expect(page.locator('#save-content')).toBeFocused();await page.keyboard.press('Tab');await expect(page.locator('#focus-mode')).toBeFocused();await page.locator('#outline-toggle').click();await expect(page.locator('#document-outline')).toBeVisible();await page.keyboard.press('Escape');await expect(page.locator('#document-outline')).toBeHidden();await expect(page.locator('body')).toHaveClass(/focus-mode/);await page.locator('#focus-tools-toggle').click();await page.locator('.text-color-menu > summary').click();await expect(page.locator('.color-options')).toBeInViewport();await page.keyboard.press('Escape');await expect(page.locator('body')).toHaveClass(/focus-mode/);await page.locator('#focus-tools-toggle').click();await page.screenshot({path:'artifacts/rich/focus-mobile.png'});await page.keyboard.press('Escape');await expect(page.locator('body')).not.toHaveClass(/focus-mode/);await expect(page.locator('.document-title-block')).toBeVisible();await expect(page.locator('.editor-footer')).toBeVisible();await expect(page.locator('#edit-title')).toHaveValue('很长的文档标题用于确认专注模式顶栏不会挤占正文或横向溢出');
});

test('compact document outlines open by keyboard, close after navigation and do not crowd the text',async({page})=>{
 await login(page);await blank(page,'浏览器测试：手机目录');await setContent(page,'## 开始\n\n'+('用于检查手机目录的正文。\n\n'.repeat(20))+'### 细节\n\n'+('用于检查目录滚动。\n\n'.repeat(20))+'## 结尾\n\n完成。');await save(page);await page.setViewportSize({width:390,height:844});
 const toggle=page.locator('#outline-toggle'),rail=page.locator('#document-outline');await expect(rail).toBeHidden();await expect(toggle).toBeVisible();await toggle.focus();await page.keyboard.press('Enter');await expect(rail).toBeVisible();await expect(toggle).toHaveAttribute('aria-expanded','true');await rail.getByRole('button',{name:'细节',exact:true}).click();await expect(rail).toBeHidden();await expect(page.locator('.rich-document h3')).toBeInViewport();await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.locator('[data-mode="read"]').click();await toggle.click();await expect(rail.getByRole('button',{name:'细节',exact:true})).toHaveAttribute('aria-current','location');await page.screenshot({path:'artifacts/rich/outline-mobile.png'});await page.keyboard.press('Escape');await expect(rail).toBeHidden();await expect(toggle).toBeFocused();
 await toggle.click();await page.locator('#edit-title').click();await expect(rail).toBeHidden();for(const width of [320,768]){await page.setViewportSize({width,height:844});await expect(toggle).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
 await page.setViewportSize({width:1440,height:1000});await expect(rail).toBeVisible();await expect(toggle).toBeHidden();await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.locator('[data-mode="write"]').click();await setContent(page,Array.from({length:50},(_,i)=>'## 长文档章节 '+i+'\n\n章节内容。').join('\n\n'));await expect(rail.locator('[data-outline-index]')).toHaveCount(50);await page.setViewportSize({width:390,height:844});await page.locator('#rich-editor .rich-editor-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight});await toggle.click();await expect(rail.locator('[aria-current="location"]')).toHaveText('长文档章节 49');await expect(rail.locator('[aria-current="location"]')).toBeInViewport();
});

test('document outline state resets on document changes and follows content reflow',async({page})=>{
 await login(page);await blank(page,'浏览器测试：目录重新排版');await setContent(page,'## 原文\n\n@[pdf](/files/'+('b'.repeat(32))+'?inline=1)\n\n## 实现\n\n```python\n'+Array.from({length:70},(_,i)=>'print('+i+')').join('\n')+'\n```\n\n## 结论\n\n'+('正文。\n\n'.repeat(16)));await save(page);
 const rail=page.locator('#document-outline'),links=rail.locator('[data-outline-index]');await expect(links).toHaveCount(3);await expect(page.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();await page.evaluate(()=>window.outlinePDF=document.querySelector('.native-pdf iframe'));
 await page.locator('[data-mode="read"]').click();await links.nth(1).click();await page.locator('.native-code-block .code-fold').click();await links.last().click();await expect(page.locator('.rich-document h2').last()).toBeInViewport();expect(await page.evaluate(()=>window.outlinePDF===document.querySelector('.native-pdf iframe'))).toBeTruthy();await expect(page.locator('#save-state')).toHaveText('已保存');
 await blank(page,'浏览器测试：没有标题的文档');await expect(rail.locator('.outline-empty')).toBeVisible();await expect(rail.locator('[data-outline-index]')).toHaveCount(0);await setContent(page,'# 新文档标题\n\n新正文');await expect(rail.getByRole('button',{name:'新文档标题',exact:true})).toBeVisible();await expect(rail.locator('[data-outline-index]')).toHaveCount(1);
});

test('new body fonts load locally with Chinese fallback and survive saving and sharing',async({page,browser})=>{
 await login(page);
 await blank(page,'双语正文字体');
 await setContent(page,'中文阅读 English 1 l I');
 const content=page.locator('.rich-document > p').first();
 for(const [value,face,cjk] of [
  ['atkinson','Atkinson Hyperlegible Next','Noto Sans SC'],
  ['source-serif','Source Serif 4','Noto Serif SC']
 ]){
  await page.locator('#body-font').selectOption(value);
  await expect(content).toHaveCSS('font-family',new RegExp(face));
  await page.evaluate(()=>document.fonts.ready);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const {root}=await cdp.send('DOM.getDocument');
  const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.rich-document > p'});
  const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
  expect(fonts.some(font=>font.familyName.includes(face)&&font.isCustomFont&&font.glyphCount>0)).toBe(true);
  expect(fonts.some(font=>font.familyName.includes(cjk)&&font.isCustomFont&&font.glyphCount>0)).toBe(true);
  await cdp.detach();
 }
 await save(page);
 const id=await page.evaluate(()=>state.current.id);
 await reopen(page,id);
 await expect(page.locator('#body-font')).toHaveValue('source-serif');
 await page.locator('#share-document').click();
 await page.locator('#share-create').click();
 await expectShareLink(page);
 const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()};
 const context=await browser.newContext();
 try{
  const guest=await context.newPage();
  await unlockShare(guest,share);
  await expect(guest.locator('.rich-document')).toHaveAttribute('data-body-font','source-serif');
  expect(await guest.evaluate(async()=>Boolean((await document.fonts.load('16px "Source Serif 4 Variable"','English')).length))).toBe(true);
 }finally{await context.close();}
});

test('whole-document fonts persist through save, undo and protected sharing without replacing PDF nodes',async({page,browser})=>{
 await login(page);await blank(page,'浏览器测试：整篇正文字体');await setContent(page,'## 研究正文\n\n中文与 English，公式 $x^2$。\n\n```python\nprint("font")\n```\n\n@[pdf](/files/'+('b'.repeat(32))+'?inline=1)');await expect(page.frameLocator('.native-pdf iframe').locator('.page canvas').first()).toBeVisible();await page.evaluate(()=>window.fontPDF=document.querySelector('.native-pdf iframe'));
 await page.locator('#body-font').selectOption('serif');await expect(page.locator('.rich-document')).toHaveAttribute('data-body-font','serif');await expect(page.locator('.rich-document > p').first()).toHaveCSS('font-family',/Noto Serif SC Variable/);await page.evaluate(()=>document.fonts.load('16px "Noto Serif SC Variable"','研究正文'));expect(await page.evaluate(()=>Array.from(document.fonts).some(f=>f.family.includes('Noto Serif SC')&&f.status==='loaded'))).toBeTruthy();expect(await page.evaluate(()=>window.fontPDF===document.querySelector('.native-pdf iframe'))).toBeTruthy();await expect(page.locator('.native-code-block code')).toHaveCSS('font-family',/Maple Mono/);await expect(page.locator('.katex').first()).toHaveCSS('font-family',/KaTeX/);
 await save(page);const id=await page.evaluate(()=>state.current.id);await page.locator('#body-font').selectOption('mono');await expect(page.locator('.rich-document')).toHaveAttribute('data-body-font','mono');await page.locator('.editor-toolbar [data-command="undo"]').click();await expect(page.locator('#body-font')).toHaveValue('serif');await expect(page.locator('#save-state')).toHaveText('已保存');await page.locator('.editor-toolbar [data-command="redo"]').click();await expect(page.locator('#body-font')).toHaveValue('mono');await page.locator('.editor-toolbar [data-command="undo"]').click();await expect(page.locator('#body-font')).toHaveValue('serif');expect(await page.evaluate(()=>window.fontPDF===document.querySelector('.native-pdf iframe'))).toBeTruthy();await reopen(page,id);await expect(page.locator('#body-font')).toHaveValue('serif');await page.locator('[data-mode="read"]').click();await expect(page.locator('.rich-document')).toHaveAttribute('data-body-font','serif');await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');
 await page.locator('#share-document').click();await page.locator('#share-create').click();await expect(page.locator('#share-link')).toHaveValue(/\/s\/[A-Za-z0-9]{43}$/);const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()};const context=await browser.newContext(),guest=await context.newPage();try{await unlockShare(guest,share);await expect(guest.locator('.rich-document')).toHaveAttribute('data-body-font','serif');await guest.evaluate(()=>document.fonts.load('16px "Noto Serif SC Variable"','研究正文'));expect(await guest.evaluate(()=>Array.from(document.fonts).some(f=>f.family.includes('Noto Serif SC')&&f.status==='loaded'))).toBeTruthy();}finally{await context.close();}
});

test('line spacing applies to the whole document without selecting text',async({page})=>{
 await login(page);await blank(page,'浏览器测试：整篇行间距');await setContent(page,'# 开始\n\n第一段正文。\n\n## 方法\n\n第二段正文。');await page.locator('#line-height').selectOption('2');const blocks=page.locator('.rich-document > p, .rich-document > h1, .rich-document > h2');await expect(blocks).toHaveCount(4);expect(await blocks.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-line-height')))).toEqual(['2','2','2','2']);await expect(page.locator('#line-height')).toHaveValue('2');await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);expect(await page.locator('.rich-document > p, .rich-document > h1, .rich-document > h2').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-line-height')))).toEqual(['2','2','2','2']);await expect(page.locator('#line-height')).toHaveValue('2');
});

test('visible text-color controls style only the selection and common tools have hover descriptions',async({page})=>{
 await login(page);await blank(page,'浏览器测试：文字颜色与工具提示');await setContent(page,'彩色文字 普通文字');await page.evaluate(()=>state.editor.tiptap.chain().focus().setTextSelection({from:1,to:5}).run());await page.locator('.text-color-menu > summary').click();await page.getByRole('button',{name:'蓝色文字',exact:true}).click();await expect(page.locator('.rich-document span[style*="color"]')).toHaveText('彩色文字');await expect(page.locator('.rich-document span[style*="color"]')).toHaveCSS('color','rgb(49, 93, 182)');expect(await content(page)).toContain('普通文字');
 await page.evaluate(()=>state.editor.tiptap.chain().focus().setTextSelection({from:1,to:5}).run());await page.locator('.text-color-menu > summary').click();await page.locator('#text-color').fill('#7250a3');await expect(page.locator('.rich-document span[style*="color"]')).toHaveCSS('color','rgb(114, 80, 163)');await page.locator('.text-color-menu > summary').click();
 await page.locator('.editor-toolbar [data-command="highlight"]').click();await expect(page.locator('.rich-document mark')).toHaveText('彩色文字');await page.locator('.text-color-menu > summary').click();await page.locator('#reset-text-color').click();await expect(page.locator('.rich-document span[style*="color"]')).toHaveCount(0);await expect(page.locator('.rich-document mark')).toHaveText('彩色文字');await page.locator('.editor-toolbar [data-command="undo"]').click();await expect(page.locator('.rich-document span[style*="color"]')).toHaveText('彩色文字');await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(page.locator('.rich-document span[style*="color"]')).toHaveText('彩色文字');
 await page.evaluate(()=>state.editor.tiptap.chain().focus().setTextSelection({from:1,to:5}).run());await page.locator('#line-height').selectOption('1.75');await expect(page.locator('.rich-document > p').first()).toHaveAttribute('data-line-height','1.75');await expect(page.locator('#line-height')).toHaveValue('1.75');await page.locator('#body-font').selectOption('inter');await expect(page.locator('.rich-document')).toHaveAttribute('data-body-font','inter');await save(page);await reopen(page,id);await expect(page.locator('.rich-document > p').first()).toHaveAttribute('data-line-height','1.75');await expect(page.locator('#line-height')).toHaveValue('1.75');await expect(page.locator('#body-font')).toHaveValue('inter');
 const buttons=page.locator('.editor-toolbar [data-command]'),commands=await buttons.evaluateAll(nodes=>nodes.map(n=>n.dataset.command));expect(new Set(commands).size).toBe(commands.length);await expect(page.locator('.format-menu [data-command]')).toHaveCount(4);expect(await page.locator('.format-menu [data-command]').evaluateAll(nodes=>nodes.map(n=>n.dataset.command))).toEqual(['subscript','superscript','indent','outdent']);
 await page.locator('.editor-toolbar [data-command="bold"]').hover();await expect(page.getByRole('tooltip')).toContainText('加粗');await expect(page.getByRole('tooltip')).toContainText('Ctrl/⌘ B');await page.screenshot({path:'artifacts/rich/toolbar-desktop.png'});await page.locator('.text-color-menu > summary').click();await expect(page.getByRole('tooltip')).toBeHidden();await page.screenshot({path:'artifacts/rich/toolbar-colors.png'});await page.locator('.format-menu > summary').click();await expect(page.locator('.text-color-menu')).not.toHaveAttribute('open','');
});

test('toolbar controls remain reachable at narrow widths and font changes preserve a draft',async({page})=>{
 await login(page);await blank(page,'浏览器测试：窄屏工具栏');await setContent(page,'## 小节\n\n待保存的文字');await page.locator('#body-font').selectOption('mono');await page.waitForTimeout(900);page.once('dialog',d=>d.accept());await page.locator('[data-page="papers"]').click();await page.locator('[data-page="documents"]').click();await page.locator('#new-document').click();await page.locator('[data-template="blank"]').click();await page.locator('#restore-draft').click();await expect(page.locator('#body-font')).toHaveValue('mono');await expect(page.locator('.rich-document')).toContainText('待保存的文字');
 for(const width of [390,320,768]){await page.setViewportSize({width,height:844});for(const selector of ['#body-font','#heading-tool','.text-color-menu > summary','[data-command="bold"]','[data-command="highlight"]','[data-command="align-center"]','[data-command="undo"]','.format-menu > summary']){const control=page.locator('.editor-toolbar').locator(selector);await control.scrollIntoViewIfNeeded();await expect(control).toBeInViewport();}expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await page.locator('.text-color-menu > summary').click();const bounds=await page.locator('.color-options').boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);await page.locator('#reset-text-color').click();}
 for(const width of [1440,1920,390,320]){await page.setViewportSize({width,height:900});const layout=await page.locator('.editor-toolbar').evaluate(el=>{const controls=[...el.querySelectorAll('.toolbar-row > button,.toolbar-row > select,.toolbar-row > label,.toolbar-row > details')];return {ys:controls.map(control=>{const r=control.getBoundingClientRect();return r.y+r.height/2;}),height:el.getBoundingClientRect().height};});expect(Math.max(...layout.ys)-Math.min(...layout.ys)).toBeLessThan(3);expect(layout.height).toBeLessThan(55);}
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'artifacts/rich/toolbar-mobile.png'});await page.locator('#back-to-list').click();await expect(page.locator('#bug-report-trigger')).toBeVisible();expect(await page.locator('#bug-report-trigger').evaluate(el=>el.parentElement.id)).toBe('app-view');await page.locator('[data-open-draft]').click();await expect(page.locator('.editor-footer #bug-report-trigger')).toBeVisible();await page.setViewportSize({width:1920,height:1080});await page.locator('.editor-toolbar').evaluate(el=>el.scrollLeft=0);await page.screenshot({path:'artifacts/rich/toolbar-single-row.png'});
});

async function resizeTableColumn(page,cell,delta){const bounds=await cell.boundingBox();await page.mouse.move(bounds.x+bounds.width-1,bounds.y+12);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width+delta,bounds.y+12,{steps:8});await page.mouse.up();}
async function tableSize(table){return table.evaluate(el=>({width:el.getBoundingClientRect().width,viewport:el.parentElement.clientWidth,overflow:el.parentElement.scrollWidth,scrollLeft:el.parentElement.scrollLeft,columns:Array.from(el.querySelectorAll(':scope > colgroup > col'),col=>col.getBoundingClientRect().width)}));}

async function hoverTableBoundary(page,table,axis,index){
 const point=await table.evaluate((element,{axis,index})=>{
  const table=element.getBoundingClientRect();
  const viewport=element.parentElement.getBoundingClientRect();
  const grid=axis==='row'?element.rows:element.querySelectorAll(':scope > colgroup > col');
  const edge=grid[index===0?0:index-1].getBoundingClientRect();
  return axis==='row'
   ? {x:viewport.left-5,y:index===0?edge.top:edge.bottom}
   : {x:index===0?edge.left:edge.right,y:table.top-5};
 },{axis,index});
 await page.mouse.move(point.x,point.y);
 return page.getByRole('button',{name:axis==='row'?'插入一行':'插入一列',exact:true});
}

test('table edge insertion follows the hovered boundary and supports undo and save',async({page})=>{
 await login(page);
 await blank(page,'浏览器测试：直接在边界插入表格行列');
 await setContent(page,'| A | B | C |\n| --- | --- | --- |\n| D | E | F |\n| G | H | I |');
 const table=page.locator('.rich-document table');
 const initial=(await native(page)).document;

 const row=await hoverTableBoundary(page,table,'row',2);
 await expect(row).toBeVisible();
 expect((await native(page)).document).toEqual(initial);
 await row.click();
 await expect(table.locator('tr')).toHaveCount(4);
 await expect(table.locator('tr').nth(2)).toHaveText('');
 await expect(table.locator('tr').nth(3)).toContainText('G');
 await page.keyboard.insertText('新的一行');
 await expect(table.locator('tr').nth(2).locator('td').first()).toHaveText('新的一行');
 const withRow=(await native(page)).document;

 const column=await hoverTableBoundary(page,table,'column',1);
 await column.click();
 await expect(table.locator('tr').first().locator('th,td')).toHaveText(['A','','B','C']);
 await page.keyboard.press('Control+z');
 expect((await native(page)).document).toEqual(withRow);
 await page.keyboard.press('Control+Shift+z');
 await expect(table.locator('tr').first().locator('th,td')).toHaveText(['A','','B','C']);

 await (await hoverTableBoundary(page,table,'row',4)).click();
 await expect(table.locator('tr')).toHaveCount(5);
 await save(page);
 const id=await page.evaluate(()=>state.current.id);
 await page.reload();
 await expect(table.locator('tr')).toHaveCount(5);
 await expect(table.locator('tr').first().locator('th,td')).toHaveText(['A','','B','C']);
 await page.locator('[data-mode="read"]').click();
 await expect(await hoverTableBoundary(page,table,'column',2)).toHaveCount(0);
});

test('table edge insertion uses the scrolled grid and preserves merged cells',async({page})=>{
 await login(page);
 await blank(page,'浏览器测试：滚动表格与合并单元格的边界');
 await page.evaluate(()=>{
  const cell=(label,colwidth,colspan=1,rowspan=1)=>({type:'tableCell',attrs:{colwidth,colspan,rowspan},content:[{type:'paragraph',content:[{type:'text',text:label}]}]});
  state.editor.tiptap.commands.setContent({type:'doc',content:[
   {type:'table',attrs:{fixedWidth:false},content:[
    {type:'tableRow',content:[cell('跨两列',[290,300],2),cell('跨两行',[320],1,2)]},
    {type:'tableRow',content:[cell('甲',[290]),cell('乙',[300])]},
    {type:'tableRow',content:[cell('一',[290]),cell('二',[300]),cell('三',[320])]},
   ]},{type:'paragraph'},
  ]});
 });
 const table=page.locator('.rich-document table');
 await table.evaluate(el=>{el.parentElement.scrollLeft=180;});
 await expect.poll(async()=>(await tableSize(table)).scrollLeft).toBeGreaterThan(0);
 await (await hoverTableBoundary(page,table,'column',1)).click();
 await expect(table.getByText('跨两列')).toBeVisible();
 await expect(table.locator('td').first()).toHaveAttribute('colspan','3');
 await expect(table.locator('tbody tr').nth(1).locator('td')).toHaveText(['甲','','乙']);
 await (await hoverTableBoundary(page,table,'row',1)).click();
 await expect(table.locator('td').filter({hasText:'跨两行'})).toHaveAttribute('rowspan','3');
 await expect(table.locator('tbody tr').nth(2).locator('td')).toHaveText(['甲','','乙']);
 await save(page);
});

test('fixed tables stay within the body while column resizing and equal distribution support undo',async({page})=>{
 await login(page);await blank(page,'浏览器测试：固定表宽与等宽列');await insert(page,'table');const table=page.locator('.rich-document table'),first=table.locator('th').first();await first.click();await page.keyboard.insertText('LongResearchToken'.repeat(24));await expect(table).toHaveAttribute('data-fixed-width','true');const toggle=page.getByRole('switch',{name:'固定宽度',exact:true});await expect(toggle).toHaveAttribute('aria-checked','true');const initial=await tableSize(table);expect(initial.width).toBeLessThanOrEqual(initial.viewport+1);expect(initial.overflow).toBeLessThanOrEqual(initial.viewport+1);
 const original=await native(page),edge=await first.boundingBox();await page.mouse.move(edge.x+edge.width-1,edge.y+12);await page.mouse.down();await page.mouse.move(edge.x+edge.width+45,edge.y+12);await page.keyboard.press('Escape');await page.mouse.up();expect((await native(page)).document).toEqual(original.document);
 await resizeTableColumn(page,first,130);let sized=await tableSize(table);expect(sized.width).toBeCloseTo(initial.width,0);expect(sized.columns[0]).toBeGreaterThan(sized.columns[1]);expect(sized.overflow).toBeLessThanOrEqual(sized.viewport+1);const uneven=await native(page);
 await page.locator('[data-command="equal-columns"]').click();sized=await tableSize(table);expect(Math.max(...sized.columns)-Math.min(...sized.columns)).toBeLessThan(1);await page.locator('.editor-toolbar [data-command="undo"]').click();expect((await native(page)).document).toEqual(uneven.document);await page.locator('.editor-toolbar [data-command="redo"]').click();sized=await tableSize(table);expect(Math.max(...sized.columns)-Math.min(...sized.columns)).toBeLessThan(1);await save(page);await page.screenshot({path:'artifacts/rich/table-fixed-desktop.png'});
 await toggle.click();await expect(table).toHaveAttribute('data-fixed-width','false');await resizeTableColumn(page,table.locator('th').first(),400);sized=await tableSize(table);expect(sized.overflow).toBeGreaterThan(sized.viewport+200);await table.evaluate(el=>{el.parentElement.scrollLeft=180});expect((await tableSize(table)).scrollLeft).toBeGreaterThan(0);await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);await expect(table).toHaveAttribute('data-fixed-width','false');await page.locator('[data-mode="read"]').click();sized=await tableSize(table);expect(sized.overflow).toBeGreaterThan(sized.viewport);const scrollbar=page.getByRole('slider',{name:'表格横向滚动'});await expect(scrollbar).toBeVisible();await scrollbar.focus();await page.keyboard.press('End');await expect.poll(async()=>(await tableSize(table)).scrollLeft).toBeGreaterThan(0);await page.keyboard.press('Home');const bar=await scrollbar.boundingBox(),thumb=await scrollbar.evaluate(el=>parseFloat(getComputedStyle(el).getPropertyValue('--scroll-thumb-width')));await page.mouse.move(bar.x+thumb/2,bar.y+bar.height/2);await page.mouse.down();await page.mouse.move(bar.x+thumb/2+80,bar.y+bar.height/2,{steps:6});await page.mouse.up();expect((await tableSize(table)).scrollLeft).toBeGreaterThan(0);await expect(page.locator('#save-state')).toHaveText('已保存');await page.screenshot({path:'artifacts/rich/table-scroll-desktop.png'});
 await page.locator('[data-mode="write"]').click();await table.locator('th').first().click();await toggle.click();await expect(table).toHaveAttribute('data-fixed-width','true');sized=await tableSize(table);expect(sized.width).toBeLessThanOrEqual(sized.viewport+1);expect(sized.overflow).toBeLessThanOrEqual(sized.viewport+1);expect(sized.scrollLeft).toBe(0);
});

test('equal columns respect merged cells and fixed tables adapt to narrow screens without edits',async({page})=>{
 await login(page);await blank(page,'浏览器测试：合并单元格列宽');await page.evaluate(()=>{
  const cell=(label,colwidth,colspan=1,rowspan=1)=>({type:'tableCell',attrs:{colwidth,colspan,rowspan},content:[{type:'paragraph',content:[{type:'text',text:label,marks:[{type:'bold'}]}]}]});
  state.editor.tiptap.commands.setContent({type:'doc',content:[{type:'table',attrs:{fixedWidth:true},content:[{type:'tableRow',content:[cell('跨两列',[300,100],2),cell('跨两行',[120],1,2),cell('右侧',[200])]},{type:'tableRow',content:[cell('甲',[300]),cell('乙',[100]),cell('丙',[200])]},{type:'tableRow',content:[cell('一',[300]),cell('二',[100]),cell('三',[120]),cell('四',[200])]}]},{type:'paragraph'}]});
 });const table=page.locator('.rich-document table');await table.locator('td').first().click();await page.locator('[data-command="equal-columns"]').click();const doc=(await native(page)).document,grid=doc.content[0];const widths=grid.content.flatMap(row=>row.content.flatMap(cell=>cell.attrs.colwidth));expect(new Set(widths).size).toBe(1);expect(grid.content[0].content[0].attrs.colspan).toBe(2);expect(grid.content[0].content[1].attrs.rowspan).toBe(2);await expect(table.locator('strong')).toHaveCount(10);await save(page);
 for(const width of [390,320,1440]){await page.setViewportSize({width,height:844});const sized=await tableSize(table);expect(sized.width).toBeLessThanOrEqual(sized.viewport+1);expect(sized.overflow).toBeLessThanOrEqual(sized.viewport+1);expect((await native(page)).document).toEqual(doc);await expect(page.locator('#save-state')).toHaveText('已保存');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);}
 await setContent(page,'| '+Array.from({length:12},(_,i)=>'列 '+i).join(' | ')+' |\n| '+Array(12).fill('---').join(' | ')+' |\n| '+Array(12).fill('abcdefghijklmnopqrstuvwxyz0123456789').join(' | ')+' |');await save(page);await page.setViewportSize({width:320,height:844});let sized=await tableSize(table);expect(sized.overflow).toBeLessThanOrEqual(sized.viewport+1);await table.locator('th').first().click();await expect(page.getByRole('switch',{name:'固定宽度',exact:true})).toBeInViewport();await page.screenshot({path:'artifacts/rich/table-fixed-mobile.png'});await page.getByRole('switch',{name:'固定宽度',exact:true}).click();sized=await tableSize(table);expect(sized.overflow).toBeGreaterThan(sized.viewport+300);await table.evaluate(el=>{el.parentElement.scrollLeft=300});expect((await tableSize(table)).scrollLeft).toBeGreaterThan(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('table width modes are retained in protected read-only shares',async({page,browser})=>{
 await login(page);await blank(page,'浏览器测试：分享表格宽度');await insert(page,'table');const table=page.locator('.rich-document table');await table.locator('th').first().click();await page.getByRole('switch',{name:'固定宽度',exact:true}).click();await resizeTableColumn(page,table.locator('th').first(),400);await save(page);
 const context=await browser.newContext({viewport:{width:390,height:844}}),guest=await context.newPage();try{
  for(const isFixed of [false,true]){
   if(isFixed){await table.locator('th').first().click();await page.getByRole('switch',{name:'固定宽度',exact:true}).click();await save(page);}
   await page.locator('#share-document').click();await page.locator('#share-create').click();await expect(page.locator('#share-create')).toBeEnabled();const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()};await unlockShare(guest,share);const shared=guest.locator('.rich-document table');await expect(shared).toHaveAttribute('data-fixed-width',String(isFixed));const sized=await tableSize(shared);if(isFixed)expect(sized.overflow).toBeLessThanOrEqual(sized.viewport+1);else{expect(sized.overflow).toBeGreaterThan(sized.viewport);await shared.evaluate(el=>{el.parentElement.scrollLeft=150});expect((await tableSize(shared)).scrollLeft).toBeGreaterThan(0);}expect(await guest.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await expect(guest.locator('.rich-document')).toHaveAttribute('contenteditable','false');await page.locator('.share-close').click();
  }
 }finally{await context.close();}
});

test('native IME composition can shrink repeatedly without duplicating text or losing its text node',async({page})=>{
 await login(page);await blank(page,'浏览器测试：中文输入退格');const cdp=await page.context().newCDPSession(page);
 for(const kind of ['paragraph','heading','list','table','code']){
  await page.evaluate(kind=>{const p={type:'paragraph'},textblock=kind==='heading'?{type:'heading',attrs:{level:2}}:kind==='code'?{type:'codeBlock',attrs:{language:'python'}}:p;const block=kind==='list'?{type:'bulletList',content:[{type:'listItem',content:[p]}]}:kind==='table'?{type:'table',content:[{type:'tableRow',content:[{type:'tableCell',content:[p]}]}]}:textblock;state.editor.tiptap.commands.setContent({type:'doc',content:[block,{type:'heading',attrs:{level:2},content:[{type:'text',text:'下一节'}]},{type:'paragraph'}]});let first;state.editor.tiptap.state.doc.descendants((node,pos)=>{if(first===undefined&&node.isTextblock)first=pos+1;});state.editor.tiptap.commands.setTextSelection(first);state.editor.focus();},kind);
  await expect(page.locator('.rich-document')).toBeFocused();
  for(const text of ["q'we","q'w","q"]){await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});await expect.poll(()=>page.evaluate(()=>state.editor.getText().split('\n')[0])).toBe(text);await expect(page.locator('.rich-slash-menu')).toBeHidden();}
  await cdp.send('Input.insertText',{text:'去'});await expect.poll(()=>page.evaluate(()=>state.editor.getText().split('\n')[0])).toBe('去');await expect.poll(()=>page.evaluate(()=>state.editor.isComposing())).toBe(false);
 }
 await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);expect(await content(page)).not.toContain("q'w");await expect(page.locator('.rich-document')).toContainText('去');
 await setContent(page,'');await page.locator('.rich-document').click();for(const text of ['qwe','qw','q','']){await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});await expect.poll(()=>page.evaluate(()=>state.editor.getText().trim())).toBe(text);}
 await setContent(page,'abc');await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.press('Backspace');await expect.poll(()=>content(page)).toBe('ab');
});

test('bug reports open separately, accept screenshots and remain private and read-only after submission',async({page,browser})=>{
 await login(page);await blank(page,'浏览器测试：上报不打断文档');await setContent(page,'未保存的正文');await expect(page.locator('#editor-help')).toHaveCount(0);await expect(page.locator('.editor-footer > button, .editor-footer > a')).toHaveText(['链接文档','上报 Bug']);const footerLayout=await page.locator('.editor-footer').evaluate(el=>[...el.children].map(child=>{const r=child.getBoundingClientRect(),style=getComputedStyle(child);return {center:r.y+r.height/2,height:r.height,font:style.fontSize};}));expect(Math.abs(footerLayout[0].center-footerLayout[1].center)).toBeLessThan(1);expect(footerLayout[0].height).toBe(footerLayout[1].height);expect(footerLayout[0].font).toBe(footerLayout[1].font);const opening=page.waitForEvent('popup');await page.locator('#bug-report-trigger').click();const reporter=await opening;await expect(reporter.locator('#bug-title')).toBeVisible();await expect(page.locator('.rich-document')).toContainText('未保存的正文');await expect(page.locator('#save-state')).toContainText('未保存');
 await reporter.locator('#bug-title').fill('合成反馈：输入法连续退格');await reporter.locator('#bug-description').fill('1. 输入 qwe\n2. 连续退格两次\n预期：只剩 q\n实际：出现重复字母 <script>window.injected=1</script>');await reporter.locator('#bug-images').setInputFiles({name:'synthetic-screenshot.png',mimeType:'image/png',buffer:pixel});await expect(reporter.locator('.bug-preview img')).toHaveCount(1);await reporter.screenshot({path:'artifacts/rich/bug-report-form.png'});await reporter.locator('#bug-submit').click();await expect(reporter.getByRole('status')).toContainText('上报已保存');await expect(reporter.locator('.bug-description')).toContainText('<script>');expect(await reporter.evaluate(()=>window.injected)).toBeUndefined();await expect(reporter.locator('input,textarea,button')).toHaveCount(0);await expect.poll(()=>reporter.locator('.bug-screenshots img').evaluate(img=>img.naturalWidth)).toBe(1);
 const id=new URL(reporter.url()).searchParams.get('id');expect(id).toMatch(/^[a-f0-9]{32}$/);const imageURL=await reporter.locator('.bug-screenshots img').getAttribute('src');expect((await reporter.request.patch('/api/bug-reports/'+id,{data:{title:'Cannot edit'}})).status()).toBe(405);
 const guest=await browser.newContext();try{expect((await guest.request.get(workspaceOrigin()+'/api/bug-reports/'+id)).status()).toBe(401);expect((await guest.request.get(workspaceOrigin()+imageURL)).status()).toBe(401);expect((await guest.request.get(shareOrigin()+'/api/bug-reports/'+id)).status()).toBe(404);}finally{await guest.close();}
 await reporter.goto('/bugs');await expect(reporter.locator('.bug-record').filter({hasText:'合成反馈：输入法连续退格'})).toBeVisible();await reporter.locator('.bug-record').filter({hasText:'合成反馈：输入法连续退格'}).click();await reporter.setViewportSize({width:390,height:844});expect(await reporter.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await reporter.screenshot({path:'artifacts/rich/bug-report-detail-mobile.png'});await reporter.close();await expect(page.locator('.rich-document')).toContainText('未保存的正文');
});

test('bug report failures keep input and clipboard screenshots can be removed before submission',async({page})=>{
 await login(page);await page.goto('/bugs/new');await page.locator('#bug-title').fill('合成反馈：失败重试');await page.locator('#bug-description').fill('复现步骤和问题说明');await page.locator('#bug-description').focus();await page.evaluate(bytes=>{const data=new DataTransfer();data.items.add(new File([new Uint8Array(bytes)],'pasted-screenshot.png',{type:'image/png'}));document.querySelector('#bug-description').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));},Array.from(pixel));await expect(page.locator('.bug-preview img')).toHaveCount(1);await page.getByRole('button',{name:'移除截图：pasted-screenshot.png'}).click();await expect(page.locator('.bug-preview img')).toHaveCount(0);
 await page.route('**/api/bug-reports',route=>route.fulfill({status:503,json:{error:'合成服务故障'}}));await page.locator('#bug-submit').click();await expect(page.locator('#bug-error')).toHaveText('合成服务故障');await expect(page.locator('#bug-title')).toHaveValue('合成反馈：失败重试');await expect(page.locator('#bug-description')).toHaveValue('复现步骤和问题说明');await expect(page.locator('#bug-submit')).toBeEnabled();await page.unroute('**/api/bug-reports');await page.locator('#bug-submit').click();await expect(page.getByRole('status')).toContainText('上报已保存');
});

test('paper upload shows transport acknowledgement separately and extracts the selected local file in parallel',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');let release,received;const gate=new Promise(r=>release=r),started=new Promise(r=>received=r),mainDownloads=[];
 page.on('request',req=>{if(new URL(req.url()).pathname.startsWith('/files/')&&req.frame()===page.mainFrame())mainDownloads.push(req.url());});
 await page.route('**/api/files/upload',async route=>{const response=await route.fetch();received();await gate;await route.fulfill({response});});await dialog.locator('#paper-pdf-input').setInputFiles({name:'progress.pdf',mimeType:'application/pdf',buffer:chosenPDF('LOCAL_EXTRACTION')});await dialog.locator('#paper-prepare').click();await started;
 try{await expect(dialog.locator('.paper-transfer-progress .operation-progress')).toBeVisible();await expect(dialog.locator('.paper-extraction-progress progress')).toHaveAttribute('value','100');await expect(dialog.locator('#paper-use')).toBeDisabled();await expect(dialog.locator('.paper-transfer-progress')).not.toContainText('PDF 上传完成');await page.screenshot({path:'artifacts/rich/paper-upload-progress.png'});}finally{release();}
 await expect(dialog.locator('#paper-title')).toHaveValue('LOCAL_EXTRACTION');await expect(dialog.locator('.paper-transfer-progress')).toContainText('PDF 上传完成');await expect(dialog.locator('.paper-transfer-progress progress')).toHaveAttribute('value','100');expect(mainDownloads).toEqual([]);await expect(dialog.locator('#paper-generate')).toBeEnabled();
});

test('paper analysis displays estimated progress and handles overruns without claiming completion',async({page})=>{
 await login(page);await paperEntry(page);const dialog=page.locator('.paper-import-dialog');await dialog.locator('#paper-pdf-input').setInputFiles({name:'brief.pdf',mimeType:'application/pdf',buffer:chosenPDF('BRIEF_PROGRESS')});await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-generate')).toBeEnabled();let finished=false;
 const job={job_id:'f'.repeat(32),status:'running',stage:'analyzing',elapsed_seconds:3,estimate:{seconds:30,low:20,high:45,samples:4},progress:9,progress_kind:'estimated',over_estimate:false};
 await page.route('**/api/papers/draft',route=>route.fulfill({status:202,json:job}));await page.route('**/api/papers/jobs/*',route=>route.fulfill({json:finished?{...job,status:'completed',result:{title:'Brief',content:'## 一句话看懂\n\n核心机制和动机。'}}:{...job,stage:'verifying',elapsed_seconds:60,over_estimate:true}}));
 await dialog.locator('#paper-generate').click();await expect(dialog.locator('.paper-ai-progress')).toContainText('预估进度');await expect(dialog.locator('.paper-ai-progress .operation-progress')).toBeInViewport();await expect(dialog.locator('.paper-ai-progress')).toContainText('超过常见耗时');await expect(dialog.locator('.paper-ai-progress')).toContainText('核对报告质量');await expect(dialog.locator('.paper-ai-progress progress')).not.toHaveAttribute('value','100');await expect(dialog.locator('.paper-analysis-result')).toBeHidden();await page.screenshot({path:'artifacts/rich/paper-analysis-progress.png'});finished=true;await expect(dialog.locator('.paper-ai-progress progress')).toHaveAttribute('value','100');await expect(dialog.locator('.paper-analysis-result')).toContainText('核心机制和动机');
});

test('paper analysis failure stays visible with a copyable trace and keeps the uploaded PDF',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await page.setViewportSize({width:390,height:844});
 await login(page);await paperEntry(page);
 const dialog=page.locator('.paper-import-dialog'),id='a'.repeat(32);
 await dialog.locator('#paper-pdf-input').setInputFiles({name:'quality.pdf',mimeType:'application/pdf',buffer:chosenPDF('QUALITY_REJECTION')});
 await dialog.locator('#paper-prepare').click();await expect(dialog.locator('#paper-generate')).toBeEnabled();
 const job={job_id:id,trace_id:id,status:'running',stage:'revising',elapsed_seconds:10,estimate:{seconds:30,low:20,high:45,samples:4}};
 await page.route('**/api/papers/draft',route=>route.fulfill({status:202,json:job}));
 let finish;const reviewing=new Promise(resolve=>finish=resolve);
 await page.route('**/api/papers/jobs/*',async route=>{await reviewing;await route.fulfill({json:{...job,status:'failed',stage:'verifying',error:'质量未通过',failed_checks:['grounded','experiments']}});});
 await dialog.locator('#paper-generate').click();
 const panel=dialog.locator('.paper-ai-progress');
 try{await expect(panel).toContainText('正在修订报告');}finally{finish();}
 await expect(panel.getByRole('alert')).toHaveText('报告的事实依据、实验结果未通过质量核验。请重试分析。');
 const copy=panel.getByRole('button',{name:id});
 await expect(copy).toBeInViewport();await copy.click();
 await expect(copy).toContainText('已复制');
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(id);
 await expect(dialog.locator('.paper-analysis-result')).toBeHidden();
 await expect(dialog.locator('.paper-file-preview iframe')).toHaveAttribute('src',/inline/);
 await expect(dialog.locator('#paper-generate')).toBeEnabled();
 await expect(dialog.locator('#paper-use')).toBeEnabled();
});

async function readingDesk(page,title='浏览器测试：论文阅读台'){
 await login(page);await page.evaluate(title=>newDocument('paper',{title}),title);
 await setContent(page,'## 阅读笔记\n\n'+('这是个人理解，保留笔记的编辑和阅读位置。\n\n'.repeat(24))+'## 原文附件\n\n@[pdf](/files/'+('c'.repeat(32))+'?inline=1)\n');await save(page);const id=await page.evaluate(()=>state.current.id);await reopen(page,id);
 await page.locator('#paper-desk-toggle').click();const pdf=page.frameLocator('.paper-desk-pdf');await expect(pdf.locator('#pdf-total')).toHaveText('3');await expect(pdf.locator('.page canvas').first()).toBeVisible();return {id,pdf};
}
async function pdfPage(pdf,pageNumber){await pdf.locator('#pdf-page').fill(String(pageNumber));await pdf.locator('#pdf-page').press('Enter');await expect.poll(()=>pdf.locator('body').evaluate(()=>window.WorkmoirePDF.snapshot().page)).toBe(pageNumber);}
async function selectPdfEvidence(pdf,pageNumber){await pdfPage(pdf,pageNumber);const line=pdf.locator('.page[data-page-number="'+pageNumber+'"] .textLayer span').filter({hasText:'PAGE_'+pageNumber+'_EVIDENCE:'});await expect(line).toBeVisible();await line.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);});await expect(pdf.locator('#pdf-insert-quote')).toBeEnabled();return line.textContent();}

test('paper reading desk resizes and reopens without editing notes or reloading its PDF',async({page})=>{
 const {id,pdf}=await readingDesk(page);const before=await native(page);await pdfPage(pdf,2);await pdf.locator('#pdf-zoom').selectOption('1.25');await page.locator('.paper-desk-pdf').evaluate(frame=>{frame.contentWindow.deskIdentity='persistent';});
 const splitter=page.getByRole('separator',{name:'调整原文与笔记宽度'});await splitter.focus();await page.keyboard.press('ArrowLeft');await expect(splitter).toHaveAttribute('aria-valuenow','53');const box=await splitter.boundingBox();await page.mouse.move(box.x+3,box.y+200);await page.mouse.down();await page.mouse.move(box.x+90,box.y+200);await page.keyboard.press('Escape');await page.mouse.up();await expect(splitter).toHaveAttribute('aria-valuenow','53');
 expect(await native(page)).toEqual(before);await expect(page.locator('#save-state')).toHaveText('已保存');await page.locator('#paper-desk-toggle').click();await expect(page.locator('.paper-source-pane')).toBeHidden();await page.locator('#paper-desk-toggle').click();expect(await page.locator('.paper-desk-pdf').evaluate(f=>f.contentWindow.deskIdentity)).toBe('persistent');await expect(pdf.locator('#pdf-zoom')).toHaveValue('1.25');
 await page.locator('[data-mode="read"]').click();await page.locator('[data-mode="write"]').click();expect(await native(page)).toEqual(before);await page.locator('#rich-editor .rich-editor-scroll').evaluate(el=>{el.scrollTop=340});await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('workmoire:reading-desk:'+state.current.id)||'{}').notes?.pos||0)).toBeGreaterThan(0);
 await reopen(page,id);await expect(page.locator('.document-editor')).toHaveClass(/paper-desk/);const restored=page.frameLocator('.paper-desk-pdf');await expect(restored.locator('#pdf-total')).toHaveText('3');await expect.poll(()=>restored.locator('body').evaluate(()=>window.WorkmoirePDF?.snapshot().page)).toBe(2);await expect(restored.locator('#pdf-zoom')).toHaveValue('1.25');await expect(page.getByRole('separator')).toHaveAttribute('aria-valuenow','53');await expect.poll(()=>page.locator('#rich-editor .rich-editor-scroll').evaluate(el=>el.scrollTop)).toBeGreaterThan(100);await page.screenshot({path:'artifacts/rich/paper-reading-desk-desktop.png'});
});

test('PDF quotations stay unsaved, undo independently, and return to the saved source page',async({page})=>{
 const {id,pdf}=await readingDesk(page,'浏览器测试：原文引用');const before=await native(page),quote=await selectPdfEvidence(pdf,2);await pdf.locator('#pdf-insert-quote').click();await expect(page.locator('.rich-document blockquote')).toContainText(quote);await expect(page.locator('#save-state')).toContainText('未保存');const link=page.locator('.rich-document a[href*="#page=2"]');await expect(link).toHaveCount(1);
 const stored=await (await page.request.get('/api/items/'+id)).json();expect(stored.item.content).not.toContain('PAGE_2_EVIDENCE');await page.evaluate(()=>state.editor.undo());expect(await native(page)).toEqual(before);await page.evaluate(()=>state.editor.redo());await expect(link).toBeVisible();await save(page);await reopen(page,id);await expect(link).toBeVisible();const frame=page.frameLocator('.paper-desk-pdf');await expect(frame.locator('#pdf-total')).toHaveText('3');await pdfPage(frame,1);await link.click();await expect.poll(()=>frame.locator('body').evaluate(()=>window.WorkmoirePDF.snapshot().page)).toBe(2);await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.locator('#paper-desk-toggle').click();await page.locator('[data-mode="read"]').click();await link.click();await expect(page.locator('.document-editor')).toHaveClass(/paper-desk/);await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');await expect(page.frameLocator('.paper-desk-pdf').locator('#pdf-page')).toHaveValue('2');await page.screenshot({path:'artifacts/rich/paper-reading-desk-citation.png'});
});

test('mobile paper reading switches original and notes while preserving input and rejecting unrelated messages',async({page})=>{
 const {pdf}=await readingDesk(page,'浏览器测试：手机阅读台');await page.setViewportSize({width:390,height:844});const original=await native(page);await page.evaluate(()=>window.postMessage({type:'workmoire:pdf-quote',action:'insert',source:'/files/'+'c'.repeat(32),text:'FORGED_TEXT',page:1,endPage:1},location.origin));expect(await native(page)).toEqual(original);
 await pdfPage(pdf,3);await page.locator('.paper-desk-pdf').evaluate(f=>f.contentWindow.mobileIdentity='same');await page.locator('button[data-desk-tab="notes"]').click();await expect(page.locator('.rich-document')).toBeVisible();await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.insertText('手机写下的新想法');const selection=await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON());await page.locator('button[data-desk-tab="source"]').click();await expect(pdf.locator('#pdf-page')).toHaveValue('3');await page.locator('button[data-desk-tab="notes"]').click();await expect(page.locator('.rich-document')).toContainText('手机写下的新想法');expect(await page.evaluate(()=>state.editor.tiptap.state.selection.toJSON())).toEqual(selection);expect(await page.locator('.paper-desk-pdf').evaluate(f=>f.contentWindow.mobileIdentity)).toBe('same');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);await page.screenshot({path:'artifacts/rich/paper-reading-desk-mobile-notes.png'});
 await page.locator('button[data-desk-tab="source"]').click();await selectPdfEvidence(pdf,3);await pdf.locator('#pdf-insert-quote').click();await expect(page.locator('button[data-desk-tab="notes"]')).toHaveAttribute('aria-pressed','true');await expect(page.locator('.rich-document blockquote')).toContainText('PAGE_3_EVIDENCE');await expect(page.locator('#save-state')).toContainText('未保存');
});

test('copied PDF quotations can be pasted into an idea and shared with a scoped page citation',async({page,browser})=>{
 const {pdf}=await readingDesk(page,'浏览器测试：复制来源引用');await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.copiedCitation=text}}));await selectPdfEvidence(pdf,3);await pdf.locator('#pdf-copy-quote').click();await expect.poll(()=>page.evaluate(()=>window.copiedCitation||'')).toContain('#page=3');const quote=await page.evaluate(()=>window.copiedCitation);await page.locator('#paper-desk-toggle').click();await blank(page,'浏览器测试：idea 引用原文');
 await page.locator('.rich-document').evaluate((el,text)=>{const clipboardData=new DataTransfer();clipboardData.setData('text/plain',text);el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));},quote);await expect(page.locator('.rich-document blockquote')).toContainText('PAGE_3_EVIDENCE');await expect(page.locator('.rich-document a[href*="#page=3"]')).toHaveCount(1);await save(page);
 await page.locator('#share-document').click();await page.locator('#share-create').click();await expect(page.locator('#share-create')).toBeEnabled();const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()},context=await browser.newContext(),guest=await context.newPage();
 try{await unlockShare(guest,share);const citation=guest.locator('.rich-document a[href*="#page=3"]');await expect(citation).toHaveAttribute('href',/^\/s\/[A-Za-z0-9]{43}\/files\/[a-f0-9]{32}\?inline=1#page=3&rect=[0-9,;]+&fp=[a-f0-9]{32,64}$/);const popupPromise=context.waitForEvent('page');await citation.click();const popup=await popupPromise;await expect(popup.locator('#pdf-total')).toHaveText('3');await expect(popup.locator('#pdf-page')).toHaveValue('3');await expect(popup.locator('#pdf-insert-quote')).toHaveCount(0);}finally{await context.close();}
});

test('paper reading desk follows local PDF changes, preserves each source and cleans up on document navigation',async({page})=>{
 const {pdf}=await readingDesk(page,'浏览器测试：阅读台附件切换');await pdfPage(pdf,3);await page.evaluate(()=>state.editor.appendMarkdown('\n\n@[pdf](/files/'+('b'.repeat(32))+'?inline=1)'));
 const choose=page.getByRole('combobox',{name:'选择论文 PDF'});await expect(choose.locator('option')).toHaveCount(2);await choose.selectOption('/files/'+'b'.repeat(32));await expect(page.frameLocator('.paper-desk-pdf').locator('#pdf-total')).toHaveText('1');await choose.selectOption('/files/'+'c'.repeat(32));await expect(page.frameLocator('.paper-desk-pdf').locator('#pdf-total')).toHaveText('3');await expect(page.frameLocator('.paper-desk-pdf').locator('#pdf-page')).toHaveValue('3');
 await page.evaluate(()=>{const e=state.editor.tiptap,positions=[];e.state.doc.descendants((node,pos)=>{if(node.type.name==='pdf')positions.push([pos,node.nodeSize])});let tr=e.state.tr;for(const [pos,size] of positions.reverse())tr=tr.delete(pos,pos+size);e.view.dispatch(tr);});await expect(page.locator('.paper-source-empty')).toBeVisible();await expect(page.locator('.paper-desk-pdf')).toHaveCount(0);
 const online=[];page.on('request',r=>{if(r.url().startsWith('https://example.invalid/'))online.push(r.url())});await page.evaluate(()=>state.editor.appendMarkdown('\n\n@[pdf](https://example.invalid/manual-only.pdf)'));await expect(page.locator('.native-pdf-import')).toBeVisible();await expect(page.locator('.paper-desk-pdf')).toHaveCount(0);expect(online).toEqual([]);
 page.once('dialog',dialog=>dialog.accept());await page.evaluate(()=>openDocument(1));await expect(page.locator('.rich-document')).toContainText('注意力机制');await expect(page.locator('body')).not.toHaveClass(/paper-desk-mode/);await expect(page.locator('.document-editor')).not.toHaveClass(/paper-desk/);await expect(page.locator('.paper-desk-pdf')).toHaveCount(0);
});

async function enableAutosave(page){return true;}

test('reading desk keyboard shortcuts work from PDF focus and Escape closes the nearest layer',async({page})=>{
 const {pdf}=await readingDesk(page,'浏览器测试：阅读台快捷键');await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.insertText('需要从原文侧保存的笔记');await pdf.locator('#pdf-page').focus();await page.keyboard.press('Control+s');await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.keyboard.press('Control+f');await expect(pdf.locator('#pdf-find')).toBeFocused();await page.keyboard.press('Escape');await expect(pdf.locator('#pdf-search')).toBeHidden();expect(await page.evaluate(()=>state.reader.isActive())).toBe(true);
 await page.keyboard.press('Control+Shift+Enter');await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.press('Control+Shift+Enter');await expect(pdf.locator('#pdf-container')).toBeFocused();await pdf.locator('#pdf-crop-toggle').click();await page.keyboard.press('Escape');await expect(pdf.locator('#pdf-crop-toggle')).toBeVisible();expect(await page.evaluate(()=>state.reader.isActive())).toBe(true);await page.locator('[data-mode="read"]').click();await pdf.locator('#pdf-page').focus();await page.keyboard.press('Control+Shift+Enter');await expect(page.locator('.rich-editor-scroll')).toBeFocused();await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');await page.keyboard.press('Control+Shift+Enter');await expect(pdf.locator('#pdf-container')).toBeFocused();await page.keyboard.press('Escape');await expect(page.locator('body')).not.toHaveClass(/paper-desk-mode/);
});

test('precise PDF quotations highlight their saved selection and reject a mismatched source fingerprint',async({page})=>{
 const {id,pdf}=await readingDesk(page,'浏览器测试：精确引用定位');await selectPdfEvidence(pdf,2);await pdf.locator('#pdf-insert-quote').click();const cite=page.locator('.rich-document a[href*="#page=2&rect="]');await expect(cite).toHaveCount(1);const href=await cite.getAttribute('href');expect(href).toMatch(/&fp=[a-f0-9]{32,64}$/);await save(page);await reopen(page,id);const current=page.frameLocator('.paper-desk-pdf');await expect(current.locator('#pdf-total')).toHaveText('3');await pdfPage(current,1);await cite.click();const highlight=current.locator('.pdf-citation-highlight').first();await expect(highlight).toBeVisible();const sourceLine=current.locator('.page[data-page-number="2"] .textLayer span').filter({hasText:'PAGE_2_EVIDENCE'}),a=await highlight.boundingBox(),b=await sourceLine.boundingBox();expect(Math.abs(a.y-b.y)).toBeLessThan(4);expect(a.width).toBeGreaterThan(b.width-5);await expect(page.locator('#save-state')).toHaveText('已保存');
 await current.locator('body').evaluate(()=>window.WorkmoirePDF.navigate({page:2,rects:[[100,100,1000,1000]],fingerprint:'0'.repeat(32)}));await expect(current.locator('#pdf-citation-notice')).toContainText('版本与引用不一致');await expect(current.locator('.pdf-citation-highlight')).toHaveCount(0);await expect(page.locator('#save-state')).toHaveText('已保存');
});

async function cropPdf(page,pdf){await pdfPage(pdf,1);await pdf.locator('#pdf-crop-toggle').click();const r=await pdf.locator('.page[data-page-number="1"]').boundingBox();await page.mouse.move(r.x+40,r.y+60);await page.mouse.down();await page.mouse.move(r.x+Math.min(350,r.width-20),r.y+235,{steps:5});await page.mouse.up();await expect(pdf.locator('#pdf-crop-insert')).toBeEnabled();}

test('PDF image excerpts upload only after confirmation, preserve their source and undo as one edit',async({page,browser})=>{
 const {id,pdf}=await readingDesk(page,'浏览器测试：图表摘录');const before=await native(page),filesBefore=(await (await page.request.get('/api/files?limit=200')).json()).total;
 await cropPdf(page,pdf);await pdf.locator('#pdf-crop-cancel').click();expect((await (await page.request.get('/api/files?limit=200')).json()).total).toBe(filesBefore);expect(await native(page)).toEqual(before);
 await cropPdf(page,pdf);await pdf.locator('#pdf-crop-insert').click();const excerpt=page.locator('.rich-document img');await expect(excerpt).toBeVisible();await expect.poll(()=>excerpt.evaluate(i=>i.naturalWidth)).toBeGreaterThan(400);expect(await excerpt.evaluate(i=>i.naturalWidth/i.getBoundingClientRect().width)).toBeGreaterThan(1.4);await expect(page.locator('.rich-document a[href*="#page=1&rect="]')).toHaveCount(1);expect((await (await page.request.get('/api/items/'+id)).json()).item.content).not.toContain('excerpt.png');await expect(page.locator('#save-state')).toContainText('未保存');
 expect(await excerpt.evaluate(img=>{const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4!==3&&v<180)})).toBe(true);
 await page.evaluate(()=>state.editor.undo());expect(await native(page)).toEqual(before);await page.evaluate(()=>state.editor.redo());await expect(excerpt).toBeVisible();await save(page);await page.screenshot({path:'artifacts/rich/pdf-region-excerpt.png'});await page.locator('#paper-desk-toggle').click();await page.locator('#share-document').click();await page.locator('#share-create').click();await expect(page.locator('#share-create')).toBeEnabled();const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()},context=await browser.newContext(),guest=await context.newPage();
 try{await unlockShare(guest,share);const image=guest.locator('.rich-document img');await expect.poll(()=>image.evaluate(i=>i.naturalWidth)).toBeGreaterThan(400);await expect(image).toHaveAttribute('src',/^\/s\/[A-Za-z0-9]{43}\/files\/[a-f0-9]{32}/);const popupWait=context.waitForEvent('page');await guest.locator('.rich-document a[href*="#page=1&rect="]').click();const popup=await popupWait;await expect(popup.locator('.pdf-citation-highlight')).toHaveCount(1);await expect(popup.locator('#pdf-crop-toggle')).toHaveCount(0);}finally{await context.close();}
});

test('autosave automatically creates meaningful notes and records each changed save',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：可选自动保存');await enableAutosave(page);await page.locator('.rich-document').click();await page.keyboard.insertText('新文档自动保存');await expect.poll(()=>page.evaluate(()=>state.current.id)).not.toBeNull();await expect(page.locator('#save-state')).toHaveText('已保存');const id=await page.evaluate(()=>state.current.id);
 await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.insertText(' 自动保存第一处');await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:10000});expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('自动保存第一处');await page.keyboard.insertText(' 自动保存第二处');await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:10000});expect((await (await page.request.get('/api/items/'+id+'/revisions')).json()).revisions.length).toBeGreaterThanOrEqual(2);
 await page.screenshot({path:'artifacts/rich/autosave-settings.png'});
});

test('autosave retains edits made during a request and retries temporary failures without refreshing shares',{tag:'@background-autosave'},async({page,browser})=>{
 await login(page);const share=await createShare(page,'浏览器测试：自动保存和分享快照');await page.locator('.share-close').click();await enableAutosave(page);const id=share.id,original=(await (await page.request.get('/api/items/'+id)).json()).item.content;let release,started;const waiting=new Promise(r=>started=r),block=new Promise(r=>release=r);
 await page.route('**/api/items/'+id,async route=>{if(route.request().method()!=='PUT'){await route.continue();return;}started();await block;await route.continue();},{times:1});await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.insertText(' 请求开始前');await waiting;await page.keyboard.insertText(' 请求进行中');await page.keyboard.press('Control+s');release();await expect.poll(async()=>((await (await page.request.get('/api/items/'+id)).json()).item.content)).toContain('请求进行中');await expect(page.locator('#save-state')).toHaveText('已保存');
 await page.route('**/api/items/'+id,route=>route.fulfill({status:503,json:{error:'模拟临时故障'}}),{times:1});await page.keyboard.insertText(' 故障后重试');await expect(page.locator('#save-state')).toContainText('保存失败',{timeout:8000});await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:15000});expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('故障后重试');
 const context=await browser.newContext(),guest=await context.newPage();try{await unlockShare(guest,share);await expect.poll(async()=>JSON.stringify(await (await context.request.get(share.url+'/document')).json())).toContain('故障后重试');await guest.reload();await expect(guest.locator('.rich-document')).toContainText('请求开始前');await expect(guest.locator('.rich-document')).toContainText('请求进行中');await expect(guest.locator('.rich-document')).toContainText('故障后重试');}finally{await context.close();}expect(original).toContain('只有这个保存版本会公开');
});

test('autosave pauses on a conflicting tab and keeps local drafts instead of overwriting the newer document',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：自动保存冲突');await setContent(page,'原始正文');await save(page);await enableAutosave(page);const id=await page.evaluate(()=>state.current.id),stored=(await (await page.request.get('/api/items/'+id)).json()).item;
 await page.request.put('/api/items/'+id,{data:{...stored,content:'其他窗口的新版本',rich_content:null,base_updated_at:stored.updated_at}});await page.locator('.rich-document').click();await page.keyboard.press('Control+End');await page.keyboard.insertText(' 本窗口未保存的想法');await expect(page.locator('#conflict-notice')).toBeVisible();await expect(page.locator('#save-state')).toContainText('版本冲突');expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toBe('其他窗口的新版本');expect(await page.evaluate(()=>readDraft(state.current)?.content)).toContain('本窗口未保存的想法');let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/api/items/'+id))writes++});await page.keyboard.insertText(' 冲突后继续写');await page.waitForTimeout(2300);expect(writes).toBe(0);await expect(page.locator('#save-state')).toContainText('版本冲突');
});

test('autosave waits for native Chinese composition and resumes an offline draft after reconnecting',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：自动保存输入与离线');await setContent(page,'原始正文');await save(page);const id=await page.evaluate(()=>state.current.id);await enableAutosave(page);await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();const cdp=await page.context().newCDPSession(page);let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/api/items/'+id))writes++});
 await cdp.send('Input.imeSetComposition',{text:'qwe',selectionStart:3,selectionEnd:3});await expect.poll(()=>page.evaluate(()=>state.editor.isComposing())).toBe(true);await page.waitForTimeout(2300);expect(writes).toBe(0);await cdp.send('Input.insertText',{text:'输入完成'});await expect.poll(()=>page.evaluate(()=>state.editor.isComposing())).toBe(false);await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:10000});expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('输入完成');
 await page.context().setOffline(true);await page.keyboard.insertText(' 离线补充');await expect(page.locator('#save-state')).toContainText('离线',{timeout:8000});await expect.poll(()=>page.evaluate(()=>readDraft(state.current)?.content||'')).toContain('离线补充');await page.context().setOffline(false);await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:10000});expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('离线补充');
});

test('mobile PDF crop controls fit and cancelling a region does not modify the notebook',async({page})=>{
 const {pdf}=await readingDesk(page,'浏览器测试：手机图表框选');await page.setViewportSize({width:320,height:820});const before=await native(page);await cropPdf(page,pdf);await expect(pdf.locator('#pdf-crop-insert')).toBeInViewport();await expect(pdf.locator('#pdf-crop-cancel')).toBeInViewport();expect(await pdf.locator('body').evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);await page.screenshot({path:'artifacts/rich/pdf-region-mobile.png'});await pdf.locator('#pdf-crop-cancel').click();expect(await native(page)).toEqual(before);await expect(page.locator('#save-state')).toHaveText('已保存');
});

test('a confirmed PDF crop waits for in-progress Chinese input and keeps its mapped insertion position',async({page})=>{
 const {pdf}=await readingDesk(page,'浏览器测试：框选上传期间输入');let release,started;const waiting=new Promise(r=>started=r),blocked=new Promise(r=>release=r);await page.route('**/api/files/upload',async route=>{started();await blocked;await route.continue();},{times:1});
 await cropPdf(page,pdf);await pdf.locator('#pdf-crop-insert').click();await waiting;await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();const cdp=await page.context().newCDPSession(page);await cdp.send('Input.imeSetComposition',{text:'qwe',selectionStart:3,selectionEnd:3});await expect.poll(()=>page.evaluate(()=>state.editor.isComposing())).toBe(true);release();await expect(page.locator('.asset-transfer-card')).toContainText('请完成中文输入');await expect(page.locator('.rich-document img')).toHaveCount(0);await cdp.send('Input.insertText',{text:'上传时写下的想法'});await expect(page.locator('.rich-document img')).toBeVisible();await page.keyboard.insertText('继续写');await expect(page.locator('.rich-document')).toContainText('上传时写下的想法继续写');expect(await content(page)).not.toContain('qwe');await expect(page.locator('.rich-document a[href*="#page=1&rect="]')).toHaveCount(1);await save(page);
});

test('autosave persists explicitly inserted assistant text but leaves an untouched preview unsaved',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：AI 预览保存边界');await setContent(page,'原始正文');await save(page);const id=await page.evaluate(()=>state.current.id);await enableAutosave(page);let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/api/items/'+id))writes++});await page.locator('#assistant-content').click();await page.locator('#assistant-run').click();await expect(page.locator('#assistant-actions')).toBeVisible();await page.waitForTimeout(2300);expect(writes).toBe(0);expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toBe('原始正文');await page.locator('#assistant-append').click();await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:10000});expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('研究问题');
});

test('background autosave is enabled by default and saves meaningful new notes without creating empty placeholders',{tag:'@background-autosave'},async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('workmoire:autosave','false'));await login(page);const before=(await (await page.request.get('/api/items?limit=1')).json()).total;
 await blank(page,'');await page.waitForTimeout(2300);expect(await page.evaluate(()=>state.current.id)).toBeNull();expect((await (await page.request.get('/api/items?limit=1')).json()).total).toBe(before);
 await page.evaluate(()=>state.editor.focus());await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.insertText('新文档直接后台保存');await expect.poll(()=>page.evaluate(()=>state.current.id)).not.toBeNull();await expect(page.locator('#save-state')).toHaveText('已保存');const id=await page.evaluate(()=>state.current.id);
 expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toBe('新文档直接后台保存');expect((await (await page.request.get('/api/items?limit=1')).json()).total).toBe(before+1);await expect(page.locator('#sync-warning')).toBeHidden();
});

test('background autosave keeps offline warnings until the pending document is confirmed saved',{tag:'@background-autosave'},async({page})=>{
 await login(page);await page.evaluate(()=>openDocument(1,true));await expect(page.locator('.rich-document')).toBeVisible();await page.context().setOffline(true);const warning=page.locator('#sync-warning');await expect(warning).toBeVisible();await expect(warning).toContainText('建议暂时停止编辑');await expect(warning).toContainText('网络异常');
 await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();const serializations=await page.evaluate(()=>state.editor.diagnostics.markdownSerializations);await page.keyboard.type('offline-input-');expect(await page.evaluate(()=>state.editor.diagnostics.markdownSerializations)).toBe(serializations);await page.keyboard.insertText(' 离线时输入的草稿');await expect(warning).toContainText('自动保存失败');await expect(warning).toContainText('已保留为本机草稿');await page.keyboard.insertText(' 继续输入也不清除提醒');await expect(warning).toBeVisible();
 await page.locator('#focus-mode').click();await page.setViewportSize({width:320,height:820});await expect(warning).toBeInViewport();const box=await warning.boundingBox(),header=await page.locator('.document-topline').boundingBox();expect(box.y).toBeGreaterThanOrEqual(header.y+header.height);expect(box.x+box.width).toBeLessThanOrEqual(320);await page.screenshot({path:'artifacts/rich/sync-offline-mobile.png'});
 let release,started;const entered=new Promise(r=>started=r),held=new Promise(r=>release=r);await page.route('**/api/items/1',async route=>{if(route.request().method()!=='PUT'){await route.continue();return;}started();await held;await route.continue();},{times:1});await page.context().setOffline(false);await entered;await expect(warning).toBeVisible();await expect(warning).toContainText('正在重试');release();await expect(warning).toBeHidden();await expect(page.locator('#save-state')).toHaveText('已保存');expect((await (await page.request.get('/api/items/1')).json()).item.content).toContain('继续输入也不清除提醒');
});

test('background autosave keeps a server failure warning during typing and retries and clears only the latest saved content',{tag:'@background-autosave'},async({page})=>{
 await login(page);await page.evaluate(()=>openDocument(3,true));await expect(page.locator('.rich-document')).toBeVisible();let attempts=0,release,started;const held=new Promise(r=>release=r),entered=new Promise(r=>started=r);
 await page.route('**/api/items/3',async route=>{if(route.request().method()!=='PUT'){await route.continue();return;}attempts++;if(attempts===1){await route.fulfill({status:503,json:{error:'Synthetic service outage'}});return;}if(attempts===2){started();await held;}await route.continue();});const firstFailure=page.waitForRequest(request=>request.method()==='PUT'&&request.url().endsWith('/api/items/3'));
 await page.locator('.view-modes button[data-mode="write"]').click();await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.insertText(' 服务异常前的修改');await firstFailure;const warning=page.locator('#sync-warning');await expect(warning).toContainText('服务异常，自动保存失败');await expect(warning).toContainText('建议暂时停止编辑');await page.keyboard.insertText(' 警告持续');await expect(warning).toBeVisible();await entered;await page.keyboard.insertText(' 重试中继续写');await expect(warning).toBeVisible();await page.screenshot({path:'artifacts/rich/sync-server-warning.png'});release();
 await expect.poll(()=>page.evaluate(()=>state.baseline.content.includes('警告持续'))).toBe(true);await expect(warning).toBeVisible();await expect(warning).toBeHidden({timeout:12000});expect((await (await page.request.get('/api/items/3')).json()).item.content).toContain('重试中继续写');expect(attempts).toBeGreaterThanOrEqual(3);
});

test('background autosave recovers a lost creation response without duplicates or losing subsequent edits',{tag:'@background-autosave'},async({page})=>{
 await login(page);
 const before=(await (await page.request.get('/api/items?limit=1')).json()).total;
 await blank(page,'自动新建重试');
 let createdId;
 const keys=[];
 await page.route('**/api/items',async route=>{
  if(route.request().method()!=='POST'){await route.continue();return;}
  keys.push(route.request().postDataJSON().creation_key);
  if(keys.length>1){await route.continue();return;}
  const response=await route.fetch();
  createdId=(await response.json()).item.id;
  await route.abort('failed');
 });
 await setContent(page,'首个创建请求中的正文');
 const warning=page.locator('#sync-warning'),editor=page.locator('.rich-document');
 await expect(warning).toContainText('网络异常');
 // Tiptap focuses on the next animation frame. Wait for DOM focus before typing.
 await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));
 await expect(editor).toBeFocused();
 await page.keyboard.insertText(' 响应丢失后继续写');
 await expect(editor).toContainText('响应丢失后继续写');
 await expect.poll(async()=>{
  const response=await page.request.get('/api/items/'+createdId);
  return (await response.json()).item.content;
 },{timeout:12000}).toContain('响应丢失后继续写');
 await expect(warning).toBeHidden();
 await expect(page.locator('#save-state')).toHaveText('已保存');
 expect(await page.evaluate(()=>state.current.id)).toBe(createdId);
 expect(new Set(keys).size).toBe(1);
 expect(keys.length).toBeGreaterThanOrEqual(2);
 expect((await (await page.request.get('/api/items?limit=1')).json()).total).toBe(before+1);
});

test('background autosave distinguishes invalid content and expired login and does not hide failures on retry',{tag:'@background-autosave'},async({page})=>{
 await login(page);await page.evaluate(()=>openDocument(1,true));await expect(page.locator('.rich-document')).toBeVisible();await page.route('**/api/items/1',route=>route.fulfill({status:400,json:{error:'内容格式需要检查'}}),{times:1});const invalidSave=page.waitForRequest(request=>request.method()==='PUT'&&request.url().endsWith('/api/items/1'));await page.locator('.view-modes button[data-mode="write"]').click();await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.insertText(' 内容校验失败');await invalidSave;const warning=page.locator('#sync-warning');await expect(warning).toContainText('内容无法保存');await expect(warning).toContainText('内容格式需要检查');await expect(warning).toContainText('建议暂时停止编辑');await page.keyboard.insertText(' 修改后仍有提醒');await expect(warning).toBeVisible();await warning.locator('#sync-retry').click();await expect(warning).toBeHidden();
 await page.route('**/api/items/1',route=>route.fulfill({status:401,json:{error:'登录已失效'}}),{times:1});await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.insertText(' 登录失效前的草稿');await expect(page.locator('#auth-view')).toBeVisible();await expect(warning).toBeVisible();await expect(warning).toContainText('登录已失效');await expect(warning.locator('#sync-retry')).toHaveText('重新登录');expect(await page.evaluate(()=>readDraft(state.current)?.content)).toContain('登录失效前的草稿');
});

test('background autosave conflicts rather than overwriting edits made after an unacknowledged creation',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'创建响应丢失后的冲突');let created=null;await page.route('**/api/items',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}const response=await route.fetch();created=(await response.json()).item;await page.request.put('/api/items/'+created.id,{data:{...created,content:'另一个窗口的修改',rich_content:null,base_updated_at:created.updated_at}});await route.abort('failed');},{times:1});await setContent(page,'本窗口尚未同步的正文');await expect(page.locator('#sync-warning')).toContainText('网络异常');await expect(page.locator('#sync-warning')).toContainText('版本冲突',{timeout:10000});expect(await page.evaluate(()=>state.current.id)).toBe(created.id);expect((await (await page.request.get('/api/items/'+created.id)).json()).item.content).toBe('另一个窗口的修改');expect(await page.evaluate(()=>readDraft(state.current)?.content)).toBe('本窗口尚未同步的正文');await page.locator('#sync-retry').click();await expect(page.locator('.rich-document')).toHaveText('另一个窗口的修改');await expect(page.locator('#copy-stale-draft')).toBeVisible();
});

test('background autosave flushes ongoing typing without waiting indefinitely for an idle pause',{tag:'@background-autosave'},async({page})=>{
 await login(page);await page.evaluate(()=>openDocument(3,true));await expect(page.locator('.rich-document')).toBeVisible();await page.clock.install();let writes=0;page.on('request',request=>{if(request.method()==='PUT'&&request.url().endsWith('/api/items/3'))writes++});
 for(let i=0;i<11;i++){await page.evaluate(i=>state.editor.insertText('持续输入'+i),i);await page.clock.fastForward(1000);}
 await expect.poll(()=>writes).toBeGreaterThan(0);
});

test('background autosave does not claim a local draft exists when browser storage also fails',{tag:'@background-autosave'},async({page})=>{
 await login(page);await page.evaluate(()=>openDocument(3,true));await expect(page.locator('.rich-document')).toBeVisible();await page.evaluate(()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key.startsWith('workmoire:draft:'))throw new DOMException('Synthetic quota','QuotaExceededError');return window.originalSetItem.call(this,key,value)};Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.backupText=text}})});await page.context().setOffline(true);await page.evaluate(()=>state.editor.insertText('需要复制保护的未同步内容'));const warning=page.locator('#sync-warning');await expect(warning).toContainText('本机草稿也保存失败');await expect(warning).not.toContainText('已保留为本机草稿');await warning.locator('#sync-copy').click();expect(await page.evaluate(()=>window.backupText)).toContain('需要复制保护的未同步内容');await expect(warning).toBeVisible();await page.evaluate(()=>Storage.prototype.setItem=window.originalSetItem);await page.context().setOffline(false);await expect(warning).toBeHidden({timeout:10000});
});

test('background autosave warnings remain visible in the reading desk and verify recovery for an unchanged document',{tag:'@background-autosave'},async({page})=>{
 const {pdf}=await readingDesk(page,'同步提醒的阅读台');await expect(pdf.locator('.page canvas').first()).toBeVisible();await page.locator('[data-mode="read"]').click();await page.context().setOffline(true);const warning=page.locator('#sync-warning');await expect(warning).toBeVisible();await expect(warning).toContainText('当前没有未保存改动');await expect(warning).toContainText('建议暂时停止编辑');await page.screenshot({path:'artifacts/rich/sync-reading-desk.png'});
 let release,started;const entered=new Promise(r=>started=r),held=new Promise(r=>release=r);await page.route('**/api/session',async route=>{started();await held;await route.continue();},{times:1});await page.context().setOffline(false);await entered;await expect(warning).toBeVisible();release();await expect(warning).toBeHidden({timeout:10000});await expect(page.locator('.rich-document')).toHaveAttribute('contenteditable','false');
});

test('background autosave keeps text synchronized while an attachment is still uploading',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'上传期间继续同步');await setContent(page,'上传尚未完成时的正文');let release,started;const held=new Promise(r=>release=r),entered=new Promise(r=>started=r);await page.route('**/api/files/upload',async route=>{started();await held;await route.continue();},{times:1});await page.locator('#asset-input').setInputFiles({name:'upload-with-autosave.png',mimeType:'image/png',buffer:pixel});await entered;await expect.poll(()=>page.evaluate(()=>state.current.id)).not.toBeNull();await expect(page.locator('#save-state')).toHaveText('已保存');const id=await page.evaluate(()=>state.current.id);expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain('上传尚未完成时的正文');await expect(page.locator('.rich-document img')).toHaveCount(0);release();await expect(page.locator('.rich-document img')).toBeVisible();await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:10000});const files=(await (await page.request.get('/api/files?item_id='+id)).json()).files;expect(files).toHaveLength(1);expect((await (await page.request.get('/api/items/'+id)).json()).item.content).toContain(files[0].id);
});

test('mobile upload progress, typing and autosave stay inside the viewport',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'手机上传期间继续编辑');await page.setViewportSize({width:390,height:844});await setContent(page,'上传前的正文');let release,started;const held=new Promise(r=>release=r),entered=new Promise(r=>started=r);await page.route('**/api/files/upload',async route=>{started();await held;await route.continue();},{times:1});await page.locator('#asset-input').setInputFiles({name:'mobile-upload.png',mimeType:'image/png',buffer:pixel});await entered;await expect(page.locator('.asset-transfer-card')).toBeInViewport();await page.evaluate(()=>state.editor.tiptap.commands.focus('end'));await expect(page.locator('.rich-document')).toBeFocused();await page.keyboard.insertText(' 上传期间继续记录');await expect.poll(()=>page.evaluate(()=>readDraft(state.current)?.content||'')).toContain('上传期间继续记录');expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);release();await expect(page.locator('.rich-document img')).toBeVisible();await expect(page.locator('#save-state')).toHaveText('已保存',{timeout:10000});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('background autosave reconciles an uncertain creation even if its contents were cleared locally',{tag:'@background-autosave'},async({page})=>{
 await login(page);await blank(page,'稍后清空的文档');let createdId;await page.route('**/api/items',async route=>{if(route.request().method()!=='POST'){await route.continue();return;}const response=await route.fetch();createdId=(await response.json()).item.id;await route.abort('failed');},{times:1});await setContent(page,'请求丢失前的正文');await expect(page.locator('#sync-warning')).toContainText('网络异常');await setContent(page,'');await page.locator('#edit-title').fill('');await expect(page.locator('#sync-warning')).toBeVisible();await expect.poll(()=>page.evaluate(()=>state.current.id)).toBeTruthy();await expect(page.locator('#sync-warning')).toBeHidden({timeout:12000});expect(await page.evaluate(()=>state.current.id)).toBe(createdId);expect((await (await page.request.get('/api/items/'+createdId)).json()).item.content).toBe('');
});

test('slash latex blocks provide Overleaf-like Write and Preview modes with bounded source and character count',async({page})=>{
 await login(page);await blank(page,'浏览器测试：LaTeX 编辑块');await page.locator('.rich-document').click();await page.keyboard.type('/latex');await expect(page.locator('.rich-slash-menu')).toBeVisible();await page.keyboard.press('Enter');await expect(page.locator('.latex-block')).toBeVisible();await expect(page.locator('.latex-block-tabs button').first()).toHaveText('Write');await expect(page.locator('.latex-block-tabs button').nth(1)).toHaveText('Preview');
 const source='\\begin{aligned}\nF(x) &= \\int_0^1 x^2 \\,dx \\\\\n\\text{result} &= \\frac{1}{3}\n\\end{aligned}';await page.locator('.latex-source').fill(source);await expect(page.locator('.latex-char-count')).toHaveText(source.length+' 字符');await expect(page.locator('.latex-preview .katex')).toBeHidden();await page.locator('.latex-block-tabs button').nth(1).click();await expect(page.locator('.latex-preview .katex')).toBeVisible();await expect.poll(()=>page.locator('.latex-source').evaluate(el=>el.hidden)).toBe(true);await expect(page.locator('.latex-preview')).toBeVisible();await expect(page.locator('.latex-block-footer')).toContainText('TeX is supported');await save(page);const id=await page.evaluate(()=>state.current.id);const before=await native(page);await reopen(page,id);await expect(page.locator('.latex-block')).toBeVisible();await expect(page.locator('.latex-block')).toHaveAttribute('data-mode','write');expect(await native(page)).toEqual(before);await page.locator('[data-mode="read"]').click();await expect.poll(()=>page.locator('.latex-source').evaluate(el=>el.hidden)).toBe(true);await expect(page.locator('.latex-preview .katex')).toBeVisible();await page.screenshot({path:'artifacts/rich/latex-block-preview.png'});
});

test('focus outline widens and can collapse or reopen without changing the note',async({page})=>{
 await login(page);await blank(page,'浏览器测试：专注模式宽目录');await setContent(page,'# 这是一个很长的一级标题用于检查专注模式目录宽度\n\n## 这是一个很长的二级标题用于检查收起目录\n\n正文。\n\n## 第二个很长的标题');await save(page);const before=await native(page);await page.locator('#focus-mode').click();const focusControls=page.locator('.focus-left-controls');await expect(focusControls).toBeVisible();const focusLeft=(await focusControls.boundingBox()).x;expect(focusLeft).toBeLessThan(220);await page.locator('[data-mode="read"]').click();await expect(focusControls).toBeVisible();expect((await focusControls.boundingBox()).x).toBe(focusLeft);await page.locator('[data-mode="write"]').click();await expect(page.locator('.outline-rail')).toHaveCSS('width','280px');await expect(page.locator('#outline-toggle')).toBeVisible();const heading=page.locator('#document-outline [data-outline-index]').nth(1);await expect(heading).not.toHaveCSS('white-space','nowrap');await page.locator('#outline-toggle').click();await expect(page.locator('.outline-rail')).toBeHidden();await expect(page.locator('#outline-toggle')).toHaveAttribute('aria-label','展开文档目录');await page.locator('#outline-toggle').click();await expect(page.locator('.outline-rail')).toBeVisible();await heading.click();await expect(page.locator('.outline-rail')).toBeVisible();expect(await native(page)).toEqual(before);await page.keyboard.press('Escape');await expect(page.locator('body')).not.toHaveClass(/focus-mode/);
});

test('shared readers show a read-only right outline and mobile outline toggle',async({page,browser})=>{
 await login(page);await blank(page,'浏览器测试：分享目录');await setContent(page,'# 开始\n\n正文。\n\n## 方法设计\n\n正文。\n\n### 具体步骤\n\n正文。');await save(page);await page.locator('#share-document').click();await page.locator('#share-create').click();await expectShareLink(page);const updated={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()};const context=await browser.newContext({viewport:{width:1440,height:1000}}),guest=await context.newPage();try{await unlockShare(guest,updated);await expect(guest.locator('#share-outline')).toBeVisible();await expect(guest.locator('#share-outline button')).toHaveText(['开始','方法设计','具体步骤']);await expect(guest.locator('.share-article')).toHaveCSS('grid-template-columns',/./);await expect(guest.locator('.rich-document')).toHaveAttribute('contenteditable','false');await guest.setViewportSize({width:390,height:844});await expect(guest.locator('#share-outline-toggle')).toBeVisible();await guest.locator('#share-outline-toggle').click();await expect(guest.locator('.share-outline')).toBeHidden();await guest.locator('#share-outline-toggle').click();await expect(guest.locator('.share-outline')).toBeVisible();await guest.locator('#share-outline button').nth(2).click();await expect(guest.locator('.rich-document h3')).toBeInViewport();await guest.screenshot({path:'artifacts/rich/shared-outline-mobile.png'});}finally{await context.close();}
});

test('shared outline follows read-only code reflow before highlighting headings',async({page,browser})=>{
 await login(page);await blank(page,'浏览器测试：分享目录跟随代码重排');const source=Array.from({length:120},(_,index)=>'line_'+index+' = "'+('long_source_'.repeat(10))+'"').join('\n');await setContent(page,'# 开始\n\n```python\n'+source+'\n```\n\n## 方法设计\n\n正文。\n\n## 结果\n\n'+('结果正文，用于验证长文档滚动时目录高亮。\n\n'.repeat(40)));const block=page.locator('.native-code-block');await block.locator('.code-fold').click();await expect(block.locator('pre')).toBeHidden();await save(page);await page.locator('#share-document').click();await page.locator('#share-create').click();await expectShareLink(page);const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()},context=await browser.newContext({viewport:{width:1440,height:1000}}),guest=await context.newPage();try{await unlockShare(guest,share);await expect(guest.locator('#share-outline button')).toHaveText(['开始','方法设计','结果']);await guest.locator('.native-code-block .code-fold-preview').click();await expect(guest.locator('.native-code-block pre')).toBeVisible();await guest.evaluate(()=>{const heading=document.querySelector('.rich-document h2');window.scrollTo(0,heading.getBoundingClientRect().top+window.scrollY-24);});await expect(guest.locator('#share-outline button').nth(1)).toHaveAttribute('aria-current','location');}finally{await context.close();}
});

test('history panel shows line changes and restores a selected saved version',{tag:'@history-ui'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：历史改动面板');await setContent(page,'## 第一版\n\n旧正文');await page.locator('#save-content').click();await expect(page.locator('#save-state')).toHaveText('已保存');await setContent(page,'## 第二版\n\n新正文');await page.locator('#save-content').click();await expect(page.locator('#save-state')).toHaveText('已保存');const requests=[];
 page.on('request',request=>{const url=new URL(request.url());if(url.pathname.includes('/revisions'))requests.push(url.pathname+url.search);});
 await page.locator('#inspector-toggle').click();await page.locator('.inspector-details').filter({hasText:'历史版本'}).locator('summary').click();const rows=page.locator('.revision-row');await expect(rows).toHaveCount(1);
 expect(requests).toHaveLength(1);expect(requests[0]).toMatch(/\/revisions\?view=summary$/);
 await rows.first().click();await expect.poll(()=>requests.length).toBe(2);expect(requests[1]).toMatch(/\/revisions\/\d+$/);const dialog=page.locator('.revision-preview-dialog');await expect(dialog).toBeVisible();await expect(dialog.locator('.revision-diff-removed').filter({hasText:'第一版'})).toBeVisible();await expect(dialog.locator('.revision-diff-added').filter({hasText:'第二版'})).toBeVisible();page.once('dialog',dialog=>dialog.accept());await dialog.locator('#revision-restore').click();await expect(page.locator('.revision-preview-dialog')).toBeHidden();
});

test('history preview reports rich-format-only changes',{tag:'@history-ui'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：格式历史');await setContent(page,'## 格式历史\n\n正文格式');await save(page);await page.locator('.rich-document > p').last().click();await page.locator('#line-height').selectOption('1.75');await save(page);await page.locator('#inspector-toggle').click();await page.locator('.inspector-details').filter({hasText:'历史版本'}).locator('summary').click();const rows=page.locator('.revision-row');await expect(rows).toHaveCount(1);await rows.first().click();await expect(page.locator('.revision-format-note')).toContainText('行间距发生变化');
});

test('shared LaTeX blocks keep a read-only Write source and copy control',{tag:'@shared-latex'},async({page,browser})=>{
 await login(page);await blank(page,'浏览器测试：分享 LaTeX 源码');await page.locator('.rich-document').click();await page.keyboard.type('/latex');await page.keyboard.press('Enter');const source='\\begin{equation}\nE=mc^2\n\\end{equation}';await page.locator('.latex-source').fill(source);await page.locator('.latex-block-tabs button').nth(1).click();await save(page);await page.locator('#share-document').click();await page.locator('#share-create').click();await expectShareLink(page);const share={url:await page.locator('#share-link').inputValue(),password:await page.locator('#share-owner-password').inputValue()},context=await browser.newContext(),guest=await context.newPage();try{await unlockShare(guest,share);const block=guest.locator('.latex-block');await expect(block).toBeVisible();await expect(block.locator('.latex-block-tabs button')).toHaveText(['Write','Preview']);await block.locator('.latex-block-tabs button').first().click();await expect(block.locator('.latex-source')).toBeVisible();await expect(block.locator('.latex-source')).toHaveAttribute('readonly','');await expect(block.locator('.latex-copy')).toBeVisible();await guest.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.copiedLatex=text}}));await block.locator('.latex-copy').click();await expect.poll(()=>guest.evaluate(()=>window.copiedLatex)).toBe(source);await expect(block.locator('.latex-preview .katex')).toBeHidden();}finally{await context.close();}
});

test('LaTeX Preview tolerates OpenReview-style Markdown prose and fenced SQL text',{tag:'@latex-preview'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：LaTeX 兼容文本');await page.locator('.rich-document').click();await page.keyboard.type('/latex');await page.keyboard.press('Enter');const source='**Controls.** DetEvent uses event lookup.\n\n```sql\nSELECT rating, conf FROM reviews;\n```';await page.locator('.latex-source').fill(source);await page.locator('.latex-block-tabs button').nth(1).click();await expect(page.locator('.latex-preview[data-preview-kind="markdown"]')).toBeVisible();await expect(page.locator('.latex-preview')).toContainText('Controls.');await expect(page.locator('.latex-preview .code-block')).toContainText('SELECT rating');await expect(page.locator('.latex-preview .katex')).toHaveCount(0);await save(page);
});

test('LaTeX Preview treats plain English paragraphs as Markdown instead of math',{tag:'@latex-preview'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：LaTeX 纯文本段落');await page.locator('.rich-document').click();await page.keyboard.type('/latex');await page.keyboard.press('Enter');const source='Thank you for the comparability questions.\n\nDetEvent is deterministic lookup; Frozen Rule maps grounded type/severity/pressure to fixed categories; SIGNAL uses regional contracts/concession. For Table 2, both use the same grounded fields and verifier.';await page.locator('.latex-source').fill(source);await page.locator('.latex-block-tabs button').nth(1).click();await expect(page.locator('.latex-preview[data-preview-kind="markdown"]')).toBeVisible();await expect(page.locator('.latex-preview')).toContainText('Thank you for the comparability questions.');await expect(page.locator('.latex-preview')).toContainText('SIGNAL uses regional contracts/concession.');await expect(page.locator('.latex-preview .katex')).toHaveCount(0);
});

test('LaTeX Preview falls back for OpenReview prose with Markdown tables and inline math',{tag:'@latex-preview'},async({page})=>{
 await login(page);await blank(page,'浏览器测试：OpenReview 回复兼容');await page.locator('.rich-document').click();await page.keyboard.type('/latex');await page.keyboard.press('Enter');const source='Thank you. **Controls.** DetEvent uses deterministic event lookup.\n\n|Variant|Regional planning|ORR (%)|\n|---|---|---|\n|Frozen Rule|Fixed categories|57.8|\n|SIGNAL|Regional contracts + concession|63.5|\n\nSIGNAL improves by 5.7 points ($p_{\\mathrm{Holm}}<0.01$).';await page.locator('.latex-source').fill(source);await page.locator('.latex-block-tabs button').nth(1).click();await expect(page.locator('.latex-preview[data-preview-kind="markdown"]')).toBeVisible();await expect(page.locator('.latex-preview table')).toContainText('SIGNAL');await expect(page.locator('.latex-preview .katex')).toBeVisible();await expect(page.locator('.latex-preview')).toContainText('Controls.');await save(page);
});

test('returning to a paginated catalogue restores its filter, depth and visible row',async({page})=>{
 await login(page);
 const ids=[];
 for(let i=0;i<64;i++){
  const response=await page.request.post('/api/items',{data:{kind:'note',title:'Catalogue position '+String(i).padStart(2,'0')}});
  ids.push((await response.json()).item.id);
 }
 await page.locator('#list-sort').selectOption('title');
 await page.locator('#list-search').fill('Catalogue position');
 await expect(page.locator('#list-total')).toHaveText('64 份文档');
 await page.locator('#load-more').click();
 const link=page.locator('[data-open="'+ids[56]+'"]');
 await link.scrollIntoViewIfNeeded();
 await expect(link).toBeInViewport();
 await link.click();
 await expect(page).toHaveURL(new RegExp('/documents/'+ids[56]+'$'));
 await page.goBack();
 await expect(page).toHaveURL(/\/$/);
 await expect(page.locator('#list-search')).toHaveValue('Catalogue position');
 await expect(page.locator('#list-sort')).toHaveValue('title');
 await expect(page.locator('#item-list [data-result-row]')).toHaveCount(64);
 await expect(link).toBeInViewport();
});

test('global search loads later pages and keeps each document address usable',async({page})=>{
 await login(page);
 const ids=[];
 for(let i=0;i<53;i++){
  const response=await page.request.post('/api/items',{data:{kind:'note',title:'Paged search fixture '+i}});
  ids.push((await response.json()).item.id);
 }
 await page.locator('#global-search-trigger').click();
 await page.locator('#global-search').fill('Paged search fixture');
 const results=page.locator('#search-results .search-result');
 await expect(results).toHaveCount(50);
 const firstPage=await results.evaluateAll(rows=>rows.map(row=>row.dataset.searchId));
 await page.getByRole('button',{name:'加载更多结果'}).click();
 await expect(results).toHaveCount(53);
 expect(await results.evaluateAll(rows=>rows.slice(0,50).map(row=>row.dataset.searchId))).toEqual(firstPage);
 expect(new Set(await results.evaluateAll(rows=>rows.map(row=>row.dataset.searchId))).size).toBe(53);
 const oldest=page.locator('[data-search-id="'+ids[0]+'"]');
 await expect(oldest).toHaveAttribute('href','/documents/'+ids[0]);
 await oldest.click();
 await expect(page).toHaveURL(new RegExp('/documents/'+ids[0]+'$'));
 await expect(page.locator('#edit-title')).toHaveValue('Paged search fixture 0');
 await page.locator('#global-search-trigger').click();
 // Reopening refreshes the first page instead of keeping stale result metadata.
 await expect(results).toHaveCount(50);
 await expect(page.locator('#global-search')).toHaveValue('Paged search fixture');
});

test('a late global search cannot replace results for the current query',async({page})=>{
 await login(page);
 let release;
 const held=new Promise(resolve=>release=resolve);
 const old=page.waitForRequest(request=>new URL(request.url()).searchParams.get('q')==='obsolete phrase');
 await page.route('**/api/search?*',async route=>{
  if(new URL(route.request().url()).searchParams.get('q')==='obsolete phrase')await held;
  await route.continue().catch(()=>{});
 });
 await page.locator('#global-search-trigger').click();
 const search=page.locator('#global-search');
 try{
  await search.fill('obsolete phrase');
  await old;
  await search.fill('Attention Is All You Need');
  await expect(page.locator('#search-results [data-search-id="2"]')).toContainText('Attention Is All You Need');
 }finally{release();}
 await expect(page.locator('#search-results [data-search-id="2"]')).toContainText('Attention Is All You Need');
});


test('quick search starts with current documents and supports keyboard opening without interrupting composition',async({page})=>{
 await login(page);
 const item=(await (await page.request.get('/api/items/1')).json()).item;
 await page.request.post('/api/items/1/pin',{data:{pinned:true}});
 try{
  await page.locator('#global-search-trigger').click();
  await expect(page.getByRole('group',{name:'置顶',exact:true})).toContainText(item.title);
  const input=page.locator('#global-search'),results=page.locator('#search-results .search-result');
  await expect(results.first()).toHaveAttribute('aria-selected','true');
  await input.press('ArrowDown');
  await expect(results.nth(1)).toHaveAttribute('aria-selected','true');
  const target=await results.nth(1).getAttribute('href');
  await input.press('Enter');
  await expect(page).toHaveURL(new RegExp(target+'$'));
  await expect(page.locator('.rich-document')).toBeVisible();
  const before=await native(page);
  await page.locator('#global-search-trigger').click();
  await expect(results.first()).toBeVisible();
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'论文',selectionStart:2,selectionEnd:2});
  await input.dispatchEvent('keydown',{key:'Enter',isComposing:true});
  await expect(page.locator('#search-dialog')).toBeVisible();
  expect(await native(page)).toEqual(before);
  await cdp.send('Input.insertText',{text:'论文'});
  await input.fill('Attention Is All You Need');
  await expect(page.locator('#search-results [data-search-id="2"]')).toBeVisible();
  await input.press('Escape');
  await expect(page.locator('#global-search-trigger')).toBeFocused();
 }finally{await page.request.post('/api/items/1/pin',{data:{pinned:item.pinned}});}
});

test('catalogue layout resizes, collapses and compacts without replacing the draft or PDF',async({page})=>{
 await login(page);
 const created=await page.request.post('/api/items',{data:{kind:'note',title:'布局测试文档',tags:'布局检查',content:'## 第一节\n\n布局测试正文\n\n@[pdf](/files/'+'b'.repeat(32)+'?inline=1)'}});
 await reopen(page,(await created.json()).item.id);
 await page.locator('.native-pdf iframe').waitFor();
 await page.locator('#edit-title').fill('布局测试文档 · 未保存');
 await page.evaluate(()=>{window.layoutEditor=document.querySelector('.rich-document');window.layoutPDF=document.querySelector('.native-pdf iframe');});
 const before=await native(page),grip=page.locator('#catalogue-resize');
 await grip.focus();await grip.press('ArrowRight');
 await expect(grip).toHaveAttribute('aria-valuenow','316');
 const box=await grip.boundingBox();await page.mouse.move(box.x+4,box.y+100);await page.mouse.down();await page.mouse.move(box.x+64,box.y+100);await page.keyboard.press('Escape');await page.mouse.up();
 await expect(grip).toHaveAttribute('aria-valuenow','316');
 await page.locator('#catalogue-density').click();
 await expect(page.locator('#catalogue-density')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.document-row-summary').first()).toBeHidden();
 await expect(page.locator('.catalog-row-tags').filter({hasText:'布局检查'}).first()).toBeVisible();
 const originalWidth=(await page.locator('#editor').boundingBox()).width;
 await page.locator('#catalogue-collapse').click();
 await expect(page.locator('.document-list-panel')).toBeHidden();
 expect((await page.locator('#editor').boundingBox()).width).toBeGreaterThan(originalWidth+250);
 await page.locator('#focus-mode').click();await page.locator('#focus-mode').click();
 await expect(page.locator('.document-list-panel')).toBeHidden();
 await page.locator('#catalogue-reopen').click();
 await expect(page.locator('.document-list-panel')).toBeVisible();
 expect(await native(page)).toEqual(before);
 expect(await page.evaluate(()=>window.layoutEditor===document.querySelector('.rich-document')&&window.layoutPDF===document.querySelector('.native-pdf iframe'))).toBe(true);
 await save(page);await page.reload();
 await expect(page.locator('#catalogue-resize')).toHaveAttribute('aria-valuenow','316');
 await expect(page.locator('#catalogue-density')).toHaveAttribute('aria-pressed','true');
 await page.setViewportSize({width:390,height:844});
 await expect(grip).toBeHidden();await expect(page.locator('#catalogue-reopen')).toBeHidden();
 await page.locator('#back-to-list').click();
 await expect(page.locator('.document-list-panel')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
