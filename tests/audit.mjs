// Run from the project root with Node 22+ using node tests/audit.mjs --check.
// All page, extension, HTTP and storage boundaries are deterministic fixtures.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {setImmediate as tick} from 'node:timers/promises';
import assert from 'node:assert/strict';

const root = process.cwd();
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const modulePath = p => pathToFileURL(path.join(root,p)).href;
const out = {node:process.version, version:JSON.parse(read('manifest.json')).version};
const noop = () => {};
const fixture = (s,a,b) => {
  const start = s.indexOf(a), end = s.indexOf(b,start+1);
  assert(start>=0 && end>start, 'テスト用フィクスチャの版を確認してください');
  return s.slice(start,end);
};
const cs = read('tests/translation-regressions.test.mjs');
const content = vm.runInNewContext(fixture(cs,'function contentHarness(', "test('selection changed")+
  '\ncontentHarness', {read,noop,vm,performance});
const ps = read('tests/lolipop.test.mjs');
function popup(initial,respond) {
  const events = [];
  const factory = vm.runInNewContext(fixture(ps,'function storageHarness(', 'function backgroundHarness(')+
    fixture(ps,'function popupHarness(', "test('popup restores")+'\npopupHarness',
    {read,noop,vm,console,AbortController,event:()=>({addListener:f=>events.push(f)})});
  const h = factory(initial,respond ?? (()=>Response.json({data:[{id:'auto'}]})));
  // HTMLの静的optionと初期選択を反映する
  for(const [,id,inner] of read('popup/popup.html').matchAll(/<select id="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){
    const sel=h.nodes[id];
    sel.options=Array.from(inner.matchAll(/<option value="([^"]*)"/g),m=>({value:m[1]}));
    sel.value=inner.match(/<option value="([^"]*)" selected/)?.[1] || sel.options[0]?.value || '';
  }
  h.nodes['progress-fill'].style={};
  return {...h,events};
}
const event = () => {
  const listeners=[];
  return {addListener:f=>listeners.push(f), emit:(...args)=>listeners.map(f=>f(...args))};
};
function storage(data) {
  return {
    async get(keys) {
      const selected=keys==null? Object.keys(data):[keys].flat();
      const snap=structuredClone(Object.fromEntries(selected.filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]])));
      await tick();
      return snap;
    },
    async set(values){await tick();Object.assign(data,structuredClone(values))},
    async remove(keys){await tick();for(const k of [keys].flat())delete data[k]}
  };
}
let http;
globalThis.fetch=async(...args)=>{if(!http)throw Error('ネットワークは無効です');return http(...args)};
const settings={}, tabsSent=[], forwarded=[];
const local=storage(settings);
const chrome=globalThis.chrome={
  storage:{local,onChanged:event(),session:storage({})},
  runtime:{onMessage:event(),onInstalled:event(),sendMessage:async m=>forwarded.push(m)},
  tabs:{onUpdated:event(),onRemoved:event(),sendMessage:async(...args)=>tabsSent.push(args)},
  webNavigation:{onHistoryStateUpdated:event(),onCommitted:event()}
};
await import(modulePath('background/background.js'));
const configure=values=>{
  const changes={};
  for(const [k,v] of Object.entries(values)){
    changes[k]={oldValue:settings[k],newValue:v};settings[k]=v;
  }
  chrome.storage.onChanged.emit(changes,'local');
};
const sender=id=>({tab:{id,url:'https://docs.example/a'},documentId:'doc'+id,frameId:0});
const send=(m,origin=sender(1))=>new Promise((resolve,reject)=>{
  if(!chrome.runtime.onMessage.emit(m,origin,resolve).includes(true))reject(Error('応答なし '+m.type));
});
const translate=(texts,tab=1,extra={})=>send({type:'TRANSLATE',texts,host:'docs.example',sourcePageUrl:sender(tab).tab.url,
  targetLang:'日本語',previewRequestId:'test'+tab,...extra},sender(tab));
const gate=()=>Promise.withResolvers();
async function drain(){for(let i=0;i<12;i++)await tick()}
const cached=()=>Object.values(settings['cache:docs.example']||{});
const model='plamo-3-translate-0.8b';
const localConfig={apiProvider:'lmstudio',lmstudioModel:model,lmstudioEndpoint:'http://127.0.0.1:8000'};
const openConfig={apiProvider:'openrouter',openrouterApiKey:'mock',openrouterModel:'fixture'};
const complete=(s='仮の訳文',reason='stop')=>Response.json({
  usage:{prompt_tokens:10,completion_tokens:5},
  choices:[{message:{content:s},text:s,finish_reason:reason}],
  candidates:[{finishReason:reason==='stop'?'STOP':'MAX_TOKENS',content:{parts:[{text:s}]}}],
  stop_reason:reason==='stop'?'end_turn':'max_tokens',content:[{type:'text',text:s}]
});
const list=()=>Response.json({data:[{id:model}]});
const translateCalls=h=>h.messages.filter(m=>m.type==='TRANSLATE');
const sample='Sample text for testing only';

{
  const h=content();
  const field=h.input('dummy');
  field.tagName='INPUT';field.type='password';
  await h.receive({type:'TRANSLATE_SELECTION',targetLang:'日本語'});
  const editors={};
  for(const flag of ['true','','plaintext-only']){
    const test=content(), n=test.node(sample);
    n.parentElement.setAttribute('contenteditable',flag);
    n.parentElement.isContentEditable=true;
    editors[flag||'(empty)']=test.isTranslatableTextNode(n);
  }
  out.editable={selectionMessages:translateCalls(h).length,editors};
}
{
  const h=content();
  const n=h.node('Hello world');
  h.startMutationObserver('日本語',3000);
  const obs=h.observers.at(-1);
  obs.callback([{type:'childList',addedNodes:[n]}]);
  n.parentElement.setAttribute('translate','no');
  const before=h.isTranslatableTextNode(n);
  await h.flushPendingMutations('日本語',3000);
  out.debounce={eligibleAtDispatch:before,requests:translateCalls(h).length,text:n.textContent};
}
{
  const h=content(), n=h.node('This paragraph should be translated into Japanese.');
  const other=h.node('こちらは参考用に送信しない日本語の文です。');
  n.parentElement.nextElementSibling=other.parentElement;
  h.state.contextAwareParallel=true;
  await h.translatePage('日本語');
  const m=translateCalls(h)[0];
  let inPrompt=false;
  const {translateBatch}=await import(modulePath('utils/openrouter.js'));
  await translateBatch(m.texts,'日本語','mock','fixture',null,{pageContext:m.pageContext,requestFetch:async (url,init)=>{
    inPrompt=JSON.parse(init.body).messages[0].content.includes(other.textContent);
    return complete();
  }});
  out.context={isTarget:m.texts.includes(other.textContent),inReference:m.pageContext.reference.includes(other.textContent),inPrompt};
}
{
  const h=content(), field=h.input('Hello world');
  field.selectionEnd=6;
  await h.translateSelection('日本語');
  const second=content(), f=second.input('Hello world'), wait=gate();
  second.setSend(()=>wait.promise);
  const task=second.translateSelection('日本語');
  f.selectionStart=6;f.selectionEnd=11;
  wait.resolve({success:true,translatedTexts:['訳文']});await task;
  out.input={trailingSpace:field.value,afterSelectionChanged:f.value};
}
{
  const h=content(), n=h.node('Original phrase');
  const r={startContainer:n,endContainer:n,startOffset:0,endOffset:n.textContent.length,
    toString:()=>n.textContent,cloneRange(){return {...this}},deleteContents(){n.textContent=''},
    insertNode(span){n.textContent=span.textContent}};
  h.setSelection({rangeCount:1,getRangeAt:()=>r});
  await h.translateSelection('日本語');
  out.selectionRestore={retained:h.state.originalTexts.size,reported:await h.receive({type:'GET_TRANSLATION_STATE'})};
}
{
  const h=content();
  h.startMutationObserver('日本語',3000);
  const obs=h.observers.at(-1);
  for(let i=0;i<300;i++){
    const n=h.node('Original '+i);
    h.applyTranslationToNode(n,'訳文 '+i);
    n.isConnected=false;n.parentElement.isConnected=false;
    obs.callback([{type:'childList',addedNodes:[],removedNodes:[n.parentElement]}]);
  }
  out.detached={texts:h.state.originalTexts.size,applied:h.state.appliedTexts.size,parents:h.state.translatedElements.size};
  h.restoreOriginal();
  out.detached.afterRestore=h.state.originalTexts.size;
}
{
  const h=content();
  const a=h.node(sample);
  let walks=0;
  const create=h.document.createTreeWalker;
  h.document.createTreeWalker=(r,t,f)=>{if(t===4 && r===h.document.body) walks++;return create(r,t,f)};
  h.setSend(async m=>{
    await h.receive({type:'TRANSLATION_ITEM',requestId:m.previewRequestId,entries:[{index:0,text:'確定訳'}]});
    return {success:true,translatedTexts:['確定訳']};
  });
  const outcome=await h.translatePage('日本語');
  for(const msg of h.messages.filter(m=>m.type==='LOG'))chrome.runtime.onMessage.emit(msg,sender(1),noop);
  await drain();
  await send({type:'GET_LOGS',limit:200});
  const persisted=JSON.stringify(settings.errorLogs||[]).includes(sample.slice(0,40));
  out.streaming={outcome:outcome.outcome,text:a.textContent,bodyTextWalks:walks,sourceInLog:persisted,
    falseWarnings:h.messages.filter(m=>m.logMessage?.includes('原文変化を検出')).length};
}
{
  const h=popup({apiProvider:'lolipop',lolipopApiKey:'mock',lolipopModel:'auto',lmstudioModel:model,
    model:'saved-gemini-model',openrouterModel:'saved-openrouter-model'});
  await h.loadSettings();await h.saveSettings();
  out.inactiveModels={gemini:h.data.model,openrouter:h.data.openrouterModel,local:h.data.lmstudioModel};
  h.setupEventListeners();
  h.nodes['translate-btn'].disabled=true;
  h.events[0]({type:'TRANSLATION_CANCELLED'},{tab:{id:99}});
  out.otherTab={buttonStillDisabled:h.nodes['translate-btn'].disabled};
  h.nodes['api-provider'].value='gemini';
  await h.nodes['api-provider'].listeners.change();
  out.providerBeforeSave=h.data.apiProvider;
}
const clients=['gemini','openrouter','sambanova','nvidia','cerebras','plamo','opencodego','opencodego:messages','lolipop','lmstudio','lmstudio:plamo'];
out.providers={};
for(const name of clients){
  const family=name.split(':')[0];
  const {translateBatch}=await import(modulePath('utils/'+family+'.js'));
  const run=(texts,requestFetch)=>{
    const chosen=name==='opencodego:messages'?'minimax-test':name==='lmstudio:plamo'?model:
      name==='lmstudio'?'mlx-community/Hy-MT2-1.8B-4bit':'test-model';
    const args=[texts,'日本語',family==='lmstudio'?localConfig.lmstudioEndpoint:'mock',chosen,null];
    if(family==='lmstudio')args.push('en');
    return translateBatch(...args,{requestFetch});
  };
  let count=0, trunc;
  const batch=Array.from({length:10},(_,i)=>'Example '+i);
  try {
    await run(batch,async()=>{count++;return Response.json({error:{message:'mock unauthorized'}},{status:401})});
  }catch(e){if(!/401|mock unauthorized/.test(e.message))throw e}
  try {trunc=(await run([sample],async()=>complete('途中で途切れた','length')))[0]}catch(e){trunc='rejected'}
  out.providers[name]={calls401:count,truncation:trunc};
}
{
  configure(openConfig);
  let calls=0;http=async()=>{calls++;return complete('途中で途切れた','length')};
  const first=await translate(['First text for a truncated reply']);
  const second=await translate(['First text for a truncated reply']);
  out.truncatedCache={success:first.success,second:second.translatedTexts?.[0],calls,
    stored:cached().some(e=>e.translated==='途中で途切れた')};
}
{
  let calls=0;http=async()=>{calls++;return Response.json({error:{message:'mock unauthorized'}},{status:401})};
  const h=content();
  for(let i=1;i<=10;i++)h.node('Source sample number '+i);
  h.setSend(m=>send({...m,sourcePageUrl:sender(1).tab.url}));
  let error;
  try{await h.translatePage('日本語')}catch(e){error=e.message}
  out.authPage={pageBatches:translateCalls(h).length,calls,error};
}
{
  const wait=gate(),started=gate();
  http=async()=>{started.resolve();await wait.promise;return complete()};
  const pending=translate(['Cache clearing example']);
  await started.promise;
  await send({type:'CLEAR_CACHE',host:'docs.example'});
  const entriesAfterClear=cached().length;
  wait.resolve();await pending;
  out.clearDuringFlight={entriesAfterClear,entriesAfterReply:cached().length};
}
{
  configure(localConfig);
  let lookups=0,completions=0;
  const wait=gate();
  http=async url=>{
    if(url.endsWith('/v1/models')){lookups++;await wait.promise;return list()}
    completions++;return complete();
  };
  const jobs=Array.from({length:3},(_,i)=>translate(['Cold request '+i],i+11));
  await drain();wait.resolve();await Promise.all(jobs);
  out.cold={lookups,completions};
  configure({lmstudioModel:'alias-with-same-server'});
  configure({lmstudioModel:model});
  http=async()=>Response.json({}, {status:503});
  const offline=await translate(['Cold request 0'],11);
  out.offline={entryExists:cached().some(e=>e.original==='Cold request 0'),success:offline.success,error:offline.error};
}
for (const scenario of ['parallel','cancel','navigation']) {
  await drain();
  const count=scenario==='parallel'?6:12;
  delete settings.apiUsage;
  const wait=gate();
  let calls=0;
  http=async url=>{
    if(url.endsWith('/v1/models'))return list();
    calls++;await wait.promise;return complete();
  };
  const texts=Array.from({length:count},(_,i)=>scenario+' item '+i);
  const work=translate(texts,5);
  for(let i=0;i<60&&calls<6;i++)await tick();
  const before=calls;
  if(scenario==='cancel')chrome.runtime.onMessage.emit({type:'TRANSLATION_CANCELLED'},sender(5),noop);
  if(scenario==='navigation')chrome.webNavigation.onCommitted.emit({frameId:0,tabId:5,url:'https://docs.example/b',documentId:'docB'});
  wait.resolve();const result=await work;await drain();
  out[scenario]={before,additional:calls-before,total:calls,returned:result.translatedTexts?.filter(Boolean).length};
  if(scenario==='parallel')out[scenario].usage=settings.apiUsage;
}
{
  const wait=gate();
  let started=0;
  http=async url=>{
    if(url.endsWith('/v1/models'))return list();
    started++;await wait.promise;return complete();
  };
  const old=translate(['Shared item',...Array.from({length:11},(_,i)=>'Old only '+i)],20);
  for(let i=0;i<60&&started<6;i++)await tick();
  const other=translate(['Shared item'],21);
  await drain();
  const before=started;
  chrome.webNavigation.onCommitted.emit({frameId:0,tabId:20,url:'https://docs.example/b',documentId:'doc20new'});
  wait.resolve();
  const [,shared]=await Promise.all([old,other]);
  out.shared={before,additional:started-before,sharedSuccess:shared.success};
}
{
  const h=content();
  const msg={type:'START_TRANSLATION',targetLang:'日本語',automatic:true,pageKey:'https://test.example/'};
  await h.receive(msg);await drain();
  h.node('Actual text which arrives after an empty loading state');
  const again=await h.receive(msg);await drain();
  out.emptyStart={error:h.messages.find(m=>m.type==='TRANSLATION_ERROR')?.error,observers:h.observers.length,again,requests:translateCalls(h).length};
}
{
  // 4件の実際のページ分割。最初の3件が待機している間に保存前のプロバイダー選択を反映。
  configure({...localConfig,apiKey:'mock',model:'gemini-test',googlePreviewEnabled:false});
  const h=content(), pop=popup({...localConfig,apiKey:'mock',model:'gemini-test'},url=>
    url.includes('generativelanguage.googleapis.com')
      ? Response.json({models:[{name:'models/gemini-test',supportedGenerationMethods:['generateContent']}]})
      : list());
  await pop.loadSettings();
  // 保存先データは各fixtureが独立。変更通知を同じキーだけワーカーへ中継する。
  const clients=[];
  for(let i=0;i<4;i++)h.node('Section '+i+' '+('abc '.repeat(220)));
  const wait=gate();
  http=async url=>{
    if(url.endsWith('/v1/models'))return list();
    const isCloud=url.includes('generativelanguage.googleapis.com');
    clients.push(isCloud?'Gemini':url.startsWith('http://127.0.0.1:8000/')?'local':'unknown');
    if(!isCloud)await wait.promise;
    return complete('翻訳済み');
  };
  h.setSend(m=>send({...m,sourcePageUrl:sender(30).tab.url},sender(30)));
  pop.setupEventListeners();
  const work=h.translatePage('日本語',1500);
  for(let i=0;i<100&&clients.length<3;i++)await tick();
  const started=clients.length;
  pop.nodes['api-provider'].value='gemini';
  await pop.nodes['api-provider'].listeners.change();
  configure({apiProvider:pop.data.apiProvider});
  wait.resolve();
  out.switched={started,outcome:(await work).outcome,clients};
}
{
  const h=content({hostname:'www.kaggleusercontent.com',pathname:'/kf/123/notebook/__results__.html',subframe:true});
  const msg={type:'START_NOTEBOOK_TRANSLATION',notebookSessionId:'s1',targetLang:'日本語'};
  const initial=await h.receive(msg);
  const n=h.node('The Markdown cell was loaded later.');
  n.parentElement.closest=sel=>sel==='.text_cell_render, .jp-MarkdownOutput'?n.parentElement:null;
  for(const obs of h.observers)obs.callback([{type:'childList',addedNodes:[n]}]);
  await h.flushPendingMutations('日本語',3000);
  const again=await h.receive(msg);
  out.lateMarkdown={initial:initial.outcome,observers:h.observers.length,again:again.outcome,requests:translateCalls(h).length};
}
{
  const h=content();
  const n=h.node('This is a sentence about the sample project.');
  n.parentElement.setAttribute('data-original-text','page-owned');
  h.applyTranslationToNode(n,'訳文');
  h.restoreOriginal();
  out.pageAttribute={before:'page-owned',after:n.parentElement.getAttribute('data-original-text')};
}
{
  const h=content();
  const original='This is the article body about an open project.';
  const n=h.node(original);
  h.document.body.innerText='これは日本語のページです。日本語のテストをしています。';
  n.isConnected=false;
  const skipped=await h.translatePage('日本語');
  n.isConnected=true;
  h.observers.at(-1)?.callback([{type:'childList',addedNodes:[n]}]);
  await h.flushPendingMutations('日本語',3000);
  out.dynamicRestore={first:skipped.outcome,text:n.textContent,reported:await h.receive({type:'GET_TRANSLATION_STATE'})};
}
{
  const {translateBatch}=await import(modulePath('utils/lmstudio.js'));
  const run=(source,target,result)=>translateBatch([source],target,localConfig.lmstudioEndpoint,
    'mlx-community/Hy-MT2-1.8B-4bit',null,'en',{requestFetch:async()=>complete(result)});
  out.literal={apology:(await run('We apologize for the delay.','日本語','遅れて申し訳ありません。'))[0],
    quotation:(await run('“Example”','日本語','「例」'))[0]};
}
{
  const results={};
  for(const name of ['gemini','openrouter','lolipop']){
    const {translateBatch}=await import(modulePath('utils/'+name+'.js'));
    let calls=0;
    const res=await translateBatch(['One','Two'],'日本語','mock','fixture',null,
      {requestFetch:async()=>++calls===1?complete('[1] 最初\n[1] 重複\n[2] 二番目'):complete('再訳')});
    results[name]={res,calls};
  }
  out.duplicateNumbers=results;
}
{
  const cache=await import(modulePath('utils/cache.js'));
  const host='volume.example', key='cache:'+host;
  const inputs=Array.from({length:5000},(_,i)=>'Sample input '+i);
  await cache.saveBatchToCache(inputs,'日本語',inputs.map(x=>'訳文 '+x),host,inputs.map(()=> 'a'.repeat(1000)));
  const before=Buffer.byteLength(JSON.stringify(settings[key]));
  const delta='translationDelta:'+host;
  const size=d=>Buffer.byteLength(JSON.stringify(d));
  let gets=0,sets=0,writeBytes=0,readBytes=0;
  const get=local.get, set=local.set;
  local.get=async keys=>{
    const data=await get(keys);
    if(data[key]||data[delta]) {gets++;readBytes+=size(data)}
    return data;
  };
  local.set=async data=>{
    if(data[key]||data[delta]) {sets++;writeBytes+=size(data)}
    return set(data);
  };
  await cache.saveBatchToCache(['New'],'日本語',['新規'],host);
  local.get=get;local.set=set;
  const restarted=await import(modulePath('utils/cache.js')+'?restart');
  const hit=await restarted.checkBatchCache(['New',inputs[0]],'日本語',host,['','a'.repeat(1000)]);
  const site=(await restarted.getCacheSiteList()).find(s=>s.host===host);
  out.siteWrite={before,gets,sets,readBytes,writeBytes,hits:hit.cached.size,count:site.count};
  await restarted.clearSiteCache(host);
  out.siteWrite.cleared=!settings[key]&&!settings[delta];
}
{
  configure({...openConfig,translationRevision:'revision-2'});
  let calls=0;
  http=async()=>{calls++;return complete('入力欄の訳')};
  const refused=await translate(['An old page batch'],32,{translationRevision:'revision-1'});
  out.revision={calls,refused:!refused.success&&refused.permanent};
  const text='Private editable field';
  const h=content();
  h.input(text);
  h.setSend(m=>translate(m.texts,33,{...m,sourcePageUrl:sender(33).tab.url,host:'docs.example'}));
  await h.translateSelection('日本語');
  // Repeating a private selection must not hit either cache.
  const again=await translate([text],33,{privateSelection:true});
  out.private={calls,flag:translateCalls(h)[0]?.privateSelection,success:again.success,
    stored:cached().some(entry=>entry.original===text)};
  const progress={type:'TRANSLATION_PROGRESS',operationId:'job',current:1,total:2};
  chrome.runtime.onMessage.emit(progress,sender(33),noop);
  out.forwarded=forwarded.at(-1);
}
{
  const h=content(), n=h.node('Do not overwrite an editor');
  const wait=gate();
  h.setSend(()=>wait.promise);
  const work=h.translatePage('日本語');
  n.parentElement.setAttribute('contenteditable','plaintext-only');
  wait.resolve({success:true,translatedTexts:['書換禁止']});
  await work;
  out.lateEditor=n.textContent;
}
{
  const host='group.example', cache=await import(modulePath('utils/cache.js'));
  const set=local.set;
  let writes=0;
  local.set=async data=>{if(data['cache:'+host]) writes++;return set(data)};
  await Promise.all(['A','B','C'].map(t=>cache.saveBatchToCache([t],'ja',['訳'+t],host)));
  const first=cache.saveBatchToCache(['D'],'ja',['訳D'],host);
  const clear=cache.clearSiteCache(host);
  const next=cache.saveBatchToCache(['E'],'ja',['訳E'],host);
  await Promise.all([first,clear,next]);
  local.set=set;
  out.group={writes,remaining:Object.values(settings['cache:'+host]).map(e=>e.original)};
}

// 複数のテストは同一原因の別条件。件数は独立バグ数を意味しない。
const checks = [
  ['A1','翻訳途中にローカルから外部へ変更しない',out.switched.started===3&&!out.switched.clients.includes('Gemini')],
  ['A2','パスワード欄の選択を翻訳しない',out.editable.selectionMessages===0],
  ['A3','編集可能な本文をページ翻訳から除外',Object.values(out.editable.editors).every(x=>!x)],
  ['A4','待機中に翻訳対象外になった要素を送らない',out.debounce.requests===0&&out.debounce.text==='Hello world'],
  ['A5','文脈中の日本語も対象外とする',!out.context.inReference && !out.context.isTarget && !out.context.inPrompt],
  ['A6','確定訳を重ねて適用せず通常ログに原文を残さない',out.streaming.falseWarnings===0&&!out.streaming.sourceInLog],
  ['B1','打ち切り応答を成功扱いせず保存しない',!out.truncatedCache.stored&&!out.truncatedCache.success&&Object.values(out.providers).every(p=>p.truncation!=='途中で途切れた')],
  ['B2','認証エラーでは個別再送と再スキャン送信をしない',out.authPage.calls===1&&!!out.authPage.error],
  ['B3','手動キャンセル後に新たな通信を開始しない',out.cancel.before===6&&out.cancel.additional===0],
  ['B4','他タブが共有していない旧ページの個別通信を停止',out.shared.before===6&&out.shared.additional===0&&out.shared.sharedSuccess],
  ['B5','同時完了した利用量を全件加算',out.parallel.usage?.totalRequests===6&&out.parallel.usage?.totalInputTokens===60&&out.parallel.usage?.totalOutputTokens===30],
  ['B6','未選択プロバイダーの保存済みモデルを保持',out.inactiveModels.local===model&&out.inactiveModels.gemini==='saved-gemini-model'&&out.inactiveModels.openrouter==='saved-openrouter-model'],
  ['B7','入力欄は末尾の空白を保持し選択変更後は置換しない',out.input.trailingSpace==='訳文 world'&&out.input.afterSelectionChanged==='Hello world'],
  ['B8','正しい謝罪の訳を拒否扱いせず原文の引用符を維持',out.literal.apology==='遅れて申し訳ありません。'&&out.literal.quotation==='「例」'],
  ['B9','番号が重複する訳を後勝ちで確定しない',Object.values(out.duplicateNumbers).every(x=>x.res[0]!=='重複')],
  ['C1','空ページからの遅延ロードに追従',out.emptyStart.observers>0||out.emptyStart.requests>0],
  ['C2','Kaggleの遅れて追加される最初のセルを処理',out.lateMarkdown.requests>0],
  ['C3','選択・動的翻訳でも復元可能な状態を通知',out.selectionRestore.reported.isTranslated&&out.dynamicRestore.reported.isTranslated],
  ['C4','別タブの通知で進行中の状態を変更しない',out.otherTab.buttonStillDisabled],
  ['C5','サイト所有の既存属性を壊さない',out.pageAttribute.after===out.pageAttribute.before],
  ['D1','同じサーバーのモデル一覧取得を共有',out.cold.lookups===1&&out.cold.completions===3],
  ['D2','同一設定でモデル一覧が一時停止中も保存済み訳を返す',out.offline.success],
  ['D3','消去より前の応答で消去済みキャッシュを復活させない',out.clearDuringFlight.entriesAfterReply===0],
  ['K1','比較用・単独のページ遷移は未送信分を停止',out.navigation.before===6&&out.navigation.additional===0],
  ['K2','比較用・PLaMo 3の6並列処理が完了',out.parallel.total===6&&out.parallel.returned===6],
  ['K3','比較用・確定した訳文を表示',out.streaming.outcome==='completed'&&out.streaming.text==='確定訳'],
  ['K4','比較用・原文復元による参照の破棄',out.detached.afterRestore===0],
  ['E1','削除ノード300件の参照を解放',Object.values(out.detached).every(v=>v===0)],
  ['E2','初回本文走査の重複を排除',out.streaming.bodyTextWalks>0&&out.streaming.bodyTextWalks<=3],
  ['E3','大容量サイトへの追記は差分のみ',out.siteWrite.before>6000000&&out.siteWrite.readBytes===0&&out.siteWrite.sets===1&&out.siteWrite.writeBytes<1024],
  ['E4','再起動後も差分と以前の訳を参照・消去',out.siteWrite.hits===2&&out.siteWrite.count===5001&&out.siteWrite.cleared],
  ['E5','11経路で401の再送なし',Object.values(out.providers).every(p=>p.calls401===1)],
  ['E6','保存で設定版が変わった場合は未送信のバッチを拒否',out.revision.refused&&out.revision.calls===0],
  ['E7','入力欄の選択をキャッシュしない',out.private.flag&&out.private.calls===2&&out.private.success&&!out.private.stored],
  ['E8','進捗転送にタブ・文書・操作IDを付与',out.forwarded.tabId===33&&out.forwarded.documentId==='doc33'&&out.forwarded.operationId==='job'],
  ['E9','通信中に編集可能になった要素を保護',out.lateEditor==='Do not overwrite an editor'],
  ['E10','書込の合流と消去順序を両立',out.group.writes===3&&out.group.remaining.join()==='E']
];
if(process.argv.includes('--check')){
  for(const [id,label,ok] of checks)console.log(ok?'PASS':'FAIL',id,label);
  const failed=checks.filter(x=>!x[2]).length;
  console.log('条件数',checks.length,'未達',failed);
  if(failed)process.exitCode=1;
}else console.log(JSON.stringify(out,null,2));
