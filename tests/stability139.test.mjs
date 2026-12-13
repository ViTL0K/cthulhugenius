import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const source=read('public/migration/index.html');
const flush=()=>new Promise(r=>setImmediate(r));
function adventures(){
 const {window,document}=parseHTML('<html><body><dialog id="modal"><header class="modal-head"><button data-action="close-modal"></button><h2 id="modalTitle"></h2></header><main id="modalBody"></main><footer id="modalFoot"></footer></dialog></body></html>');
 const modal=document.querySelector('dialog');let opens=0,respond;modal.showModal=()=>{modal.open=true;opens++;};modal.close=()=>{modal.open=false;};
 const state={userId:'keeper',accountRole:'keeper',games:[]},ctx=vm.createContext({state,document,AbortSignal,modal,interfaceLanguage:'uk',$:s=>document.querySelector(s),uiText:x=>x,esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),persistGames(){},updateName(){},settingsFooter:()=>'<button data-action="close-modal">Закрити</button>',supabase:{rpc:()=>({abortSignal:signal=>new Promise(resolve=>{assert.equal(signal.aborted,false);respond=resolve;})})}});
 vm.runInContext(source.slice(source.indexOf('  function openInterfaceModal('),source.indexOf('  function settingsFooter('))+source.slice(source.indexOf('  function openModal('),source.indexOf('  function dicePanel('))+source.slice(source.indexOf('  async function projects('),source.indexOf('  function editAdventure(')),ctx);
 return {document,state,run:code=>vm.runInContext(code,ctx),respond:data=>respond(data),opens:()=>opens};
}
const rows=[{id:'a',title:'<House>',room_code:'CTH-1111',role:'keeper',archived:0},{id:'b',title:'Archive',room_code:'CTH-2222',role:'keeper',archived:1}];
test('real adventure modal replaces loading in place; only the manager exposes create/edit/archive/restore',async()=>{
 const s=adventures();let work=s.run('projects()');assert.ok(s.document.querySelector('[data-adventures-loading]'));s.respond({data:rows});await work;assert.equal(s.opens(),1);assert.equal(s.document.querySelector('[data-adventures-loading]'),null);assert.equal(s.document.querySelector('.game-row strong').textContent,'<House>');for(const action of ['new-game','edit-adventure','archive-adventure','archived-games'])assert.ok(s.document.querySelector('[data-action="'+action+'"]'));
 work=s.run("projects('archived')");s.respond({data:rows});await work;assert.equal(s.document.querySelector('[data-action=archive-adventure]').textContent,'Відновити');assert.equal(s.document.querySelector('[data-action=select-game]').dataset.gameId,'b');
 work=s.run("projects('active',true)");s.respond({data:rows});await work;assert.equal(s.document.querySelectorAll('.game-row').length,1);assert.equal(s.document.querySelector('[data-action=enter-game]').dataset.gameId,'a');for(const action of ['new-game','edit-adventure','archive-adventure','archived-games','games','join-dialog'])assert.equal(s.document.querySelector('[data-action="'+action+'"]'),null);
});
test('adventure read failures expose retry, and a late read cannot overwrite a newer dialog',async()=>{
 const s=adventures();let work=s.run('projects()');s.respond({error:{message:'Connection interrupted'}});await work;assert.match(s.document.querySelector('[role=status]').textContent,/Connection interrupted/);assert.equal(s.document.querySelector('#modalBody button').textContent,'Оновити');work=s.run('projects()');s.document.querySelector('#modalBody').innerHTML='<p>Different dialog</p>';s.respond({data:rows});await work;assert.equal(s.document.querySelector('#modalBody').textContent,'Different dialog');
});
test('room channel subscribes once, aborts pending reads on exit and never publishes callbacks after disposal',async()=>{
 const window={},timers=new Set(),calls=[],statuses=[];let resolve;
 vm.runInNewContext(read('public/migration-client.js'),{window,document:{hidden:false},AbortController,AbortSignal,setInterval:fn=>{timers.add(fn);return fn;},clearInterval:id=>timers.delete(id),fetch:async(url,args)=>{calls.push(args);return new Promise(r=>resolve=r);}});
 const channel=window.supabase.channel('game:11111111-1111-1111-1111-111111111111');channel.subscribe(s=>statuses.push(s));channel.subscribe(s=>statuses.push(s));assert.equal(timers.size,1);assert.equal(calls.length,1);await channel.unsubscribe();assert.equal(timers.size,0);assert.equal(calls[0].signal.aborted,true);resolve({ok:true,json:async()=>({data:{presence:[]}})});await flush();assert.equal(statuses.length,0);await channel.poll();assert.equal(calls.length,1);
});
test('one loaded room is reused across repeated navigation and a pending load is shared',async()=>{
 let loads=0;const state={userId:'alice',gameId:'room',roomSub:{}},ctx=vm.createContext({state,loadedRoomId:'room',loadedRoomUserId:'alice',roomLoadTask:null,loadCloudRoomData:async()=>{loads++;}});
 vm.runInContext(source.slice(source.indexOf('  function loadCloudRoom('),source.indexOf('  async function loadCloudRoomData(')),ctx);await vm.runInContext("loadCloudRoom('room')",ctx);await vm.runInContext("loadCloudRoom('room')",ctx);assert.equal(loads,0);state.roomSub=null;await Promise.all([vm.runInContext("loadCloudRoom('room')",ctx),vm.runInContext("loadCloudRoom('room')",ctx)]);assert.equal(loads,1);
});
test('landing cards have single destinations and room actions remain available in their matching sections',()=>{
 const {document}=parseHTML(source);assert.equal(document.querySelector('.bureau-shortcuts'),null);assert.equal(document.querySelectorAll('.bureau-rules [data-action]').length,0);assert.equal(document.querySelector('.bureau-rules').dataset.action,'rules');assert.equal(document.querySelectorAll('.bureau-games button').length,0);
 const settings=source.slice(source.indexOf('  function roomSettings('),source.indexOf('  async function loadRoomSettingsNames('));for(const action of ['notes','adventure-pdfs','show-room-announcement','game-info','edit-tabletop-background'])assert.match(settings,new RegExp('data-action="'+action+'"'));
});


test('leaving the room invalidates pending reads and removes room channels once',()=>{
 let suspended=0;const removed=[],ctx=vm.createContext({tabletop:{suspendWorld:()=>suspended++},roomLoadOrder:1,roomLoadTask:{gameId:'room'},loadedRoomId:'room',roomRealtimeReady:true,boardReadOrder:1,boardRefreshTimer:7,clearTimeout(){},state:{roomSub:{id:'room'},preparedSheetSub:null,markerChannel:null},supabase:{removeChannel:channel=>removed.push(channel.id)},pauseRoomAudio(){}});
 vm.runInContext(source.slice(source.indexOf('  function suspendRoom('),source.indexOf('  function resumeRoom(')),ctx);vm.runInContext('suspendRoom();suspendRoom()',ctx);assert.deepEqual(removed,['room']);assert.equal(suspended,2);assert.equal(ctx.roomLoadOrder,3);assert.equal(ctx.state.roomSub,null);assert.equal(ctx.loadedRoomId,'');assert.equal(ctx.roomLoadTask,null);
});
