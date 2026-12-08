import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../public/room-feedback.js',import.meta.url),'utf8');
function screen(html){const {window,document}=parseHTML('<html><body>'+html+'</body></html>');vm.runInNewContext(source,{window,document,Event:window.Event});return {window,document};}
test('each current resource has usable plus/minus controls which trigger the normal save event',()=>{
 const keys=['CurrentHP','CurrentMagic','CurrentLuck','CurrentSanity'];const {window,document}=screen('<main>'+keys.map(key=>`<input data-sheet-key="${key}" value="5" style="left:60%;top:20%;width:4%;height:2%">`).join('')+'<input data-sheet-key="StartingHP" value="12"></main>');
 const paper=document.querySelector('main');let edits=0;paper.addEventListener('input',()=>edits++);window.installSheetResourceControls(paper);window.installSheetResourceControls(paper);assert.equal(paper.querySelectorAll('button').length,8);
 for(const key of keys){const input=paper.querySelector(`[data-sheet-key=${key}]`),controls=input.nextElementSibling;controls.firstElementChild.click();assert.equal(input.value,'6');controls.lastElementChild.click();assert.equal(input.value,'5');input.value='0';controls.lastElementChild.click();assert.equal(input.value,'0');input.value='';controls.firstElementChild.click();assert.equal(input.value,'1');}
 assert.equal(edits,16);assert.equal(paper.querySelector('[data-sheet-key=StartingHP]').value,'12');
});
test('private chat badges show unseen senders, survive refresh, and clear only the opened conversation',()=>{
 const {window,document}=screen('<section id="roomView" class="active"><div class="chatbox private"><div class="chat-head"></div><select id="privateRecipient"><option value="bob">Bob</option><option value="charlie">Charlie</option></select><button data-chat-toggle="private"></button></div></section>');
 const select=document.querySelector('select');Object.defineProperty(select,'value',{configurable:true,get(){return this.querySelector('[selected]')?.value;},set(value){for(const option of this.options)option.toggleAttribute('selected',option.value===value);}});select.value='bob';const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 const state={cloud:true,gameId:'game',userId:'alice',members:[{user_id:'bob',display_name:'Bob'},{user_id:'charlie',display_name:'Charlie'}],messages:[{id:'1',seq:1,visibility:'private',sender_id:'bob',recipient_id:'alice',game_id:'game'},{id:'2',seq:2,visibility:'private',sender_id:'charlie',recipient_id:'alice',game_id:'game'},{id:'3',seq:3,visibility:'private',sender_id:'outside',recipient_id:'else',game_id:'game'}]};
 const notices=window.createPrivateChatNotices({state,storage});notices.sync();assert.equal(document.querySelector('#privateUnread').textContent,'✉ 1');assert.match(select.querySelector('[value=charlie]').textContent,/1/);
 select.value='charlie';notices.sync();assert.equal(document.querySelector('#privateUnread').hidden,true);
 document.querySelector('.chatbox').classList.add('chat-collapsed');state.messages.push({id:'4',seq:4,visibility:'private',sender_id:'charlie',recipient_id:'alice',game_id:'game'});notices.sync();assert.equal(document.querySelector('#privateUnread').hidden,false);
 document.querySelector('.chatbox').classList.remove('chat-collapsed');notices.sync();assert.equal(document.querySelector('#privateUnread').hidden,true);
 window.createPrivateChatNotices({state,storage}).sync();assert.equal(document.querySelector('#privateUnread').hidden,true);
});
