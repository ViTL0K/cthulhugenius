import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../public/migration/index.html',import.meta.url),'utf8');
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
test('notes start collapsed and the top add button opens a form without removing categories or attachments',()=>{
 const {document,window}=parseHTML('<html><body><main></main></body></html>');Object.defineProperty(window.HTMLElement.prototype,'open',{configurable:true,get(){return this.hasAttribute('open');},set(value){this.toggleAttribute('open',value);}});
 const state={role:'keeper',userId:'keeper',gameId:'game',members:[{user_id:'keeper',role:'keeper'}],notes:[{id:'one',title:'Тема <script>unsafe</script>',text:'Текст нотатки',category:'Локації',attachment:{name:'file.pdf'}},{id:'two',title:'Друга',text:'Інше'}]};
 const context=vm.createContext({document,state,esc,$:selector=>document.querySelector(selector),uiText:x=>x,materialCategoryChoices:new Map(),noteFileTypes:['application/pdf'],openInterfaceModal:(title,html)=>document.querySelector('main').innerHTML=html});
 vm.runInContext(source.slice(source.indexOf('  function groupByCategory('),source.indexOf('  function clues(){')),context);
 vm.runInContext(source.slice(source.indexOf('  function canUseRoomNotes()'),source.indexOf('  function editPrivateNote(')),context);vm.runInContext('notes()',context);
 const toolbar=document.querySelector('.private-notes-toolbar'),list=document.querySelector('#noteList'),cards=[...list.querySelectorAll('.private-note-card')];assert.ok(toolbar);assert.equal(cards.length,2);assert.equal(cards.every(card=>!card.open),true);assert.ok(!cards[0].querySelector('summary').textContent.includes('Текст нотатки'));assert.equal(document.querySelector('script'),null);assert.ok(cards[0].querySelector('[data-action=download-note-file]'));cards[0].open=true;assert.match(cards[0].querySelector('.private-note-body').textContent,/Текст нотатки/);
 vm.runInContext('notes()',context);assert.equal(document.querySelector('[data-note-id=one]').open,true);document.querySelector('[data-new-note]').click();assert.equal(document.querySelector('#newPrivateNote').hidden,false);assert.equal(document.querySelector('#newPrivateNote').open,true);document.querySelector('[data-cancel-new-note]').click();assert.equal(document.querySelector('#newPrivateNote').hidden,true);
 state.role='player';document.querySelector('main').innerHTML='';vm.runInContext('notes()',context);assert.equal(document.querySelector('main').textContent,'');
});
test('admin brand opens the lobby without redirecting back to the cabinet or restoring the last room',async()=>{
 const admin=parseHTML(readFileSync(new URL('../public/migration/admin/index.html',import.meta.url),'utf8')).document;const url=new URL(admin.querySelector('.brand').getAttribute('href'),'https://portal.test');assert.equal(url.pathname,'/migration/');assert.equal(url.searchParams.get('home'),'1');
 const views=[],rooms=[],state={accountRole:'admin',role:'keeper',gameId:'last-room'};const c=vm.createContext({state,window:{},location:{search:url.search,replace:()=>assert.fail('Unexpected admin redirect')},URLSearchParams,show:view=>views.push(view),safeStore(){},loadAccountRole:async()=>{},updateName(){},loadQuotes:async()=>{},loadCloudGames:async room=>rooms.push(room),players(){},activeRoomKey:()=>'',sessionStorage:{getItem:()=> 'last-room'},adminEmbedded:false,$$:()=>[]});
 vm.runInContext(source.slice(source.indexOf('  async function enterWithSession('),source.indexOf('  async function authenticate(')),c);await vm.runInContext("enterWithSession({user:{id:'owner',user_metadata:{display_name:'Owner'}}},true)",c);assert.deepEqual(views,['portal']);assert.deepEqual(rooms,['']);
});
