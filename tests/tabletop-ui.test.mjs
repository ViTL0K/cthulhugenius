import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
function screen(){
 const {document,window}=parseHTML(read('public/migration/index.html'));document.querySelector('#roomView').classList.add('active');
 const data=new Map(),calls=[],timers=[],errors=[];const state={gameId:'room',userId:'alice',role:'player',name:'Alice',members:[{user_id:'keeper',role:'keeper',display_name:'Keeper'},{user_id:'alice',role:'player',display_name:'Alice'}],games:[{id:'room',code:'CTH-TEST'}],roomSub:{send:async()=>{}}};
 const snapshot={scene:{id:'room-map',title:'Map',image:'',revision:'initial'},scenes:[{id:'room-map',title:'Map',revision:'initial'}],tokens:[],participants:state.members.map(member=>({...member,character_name:member.role==='player'?'Detective':'',hp:0,max_hp:12,sanity:47})),canEdit:false};
 let responder=()=>structuredClone(snapshot);
 const context=vm.createContext({window,document,localStorage:{getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)},Event:window.Event,setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval(){},setTimeout:()=>1,requestAnimationFrame:fn=>fn(),confirm:()=>true});
 vm.runInContext(read('public/tabletop.js'),context);
 const table=window.createTabletop({state,rpc:async(name,args)=>{calls.push({name,args});return responder();},toast:error=>errors.push(error),avatar:()=>'<span>A</span>',online:()=>new Set(['alice'])});
 return {document,window,state,snapshot,table,calls,timers,errors,storage:data,setResponse:fn=>responder=fn};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
test('table layout moves the live nodes and restores them with drafts, controls and event handlers intact',async()=>{
 const s=screen(),chat=s.document.querySelector('.room-chat'),dice=s.document.querySelector('#dicePanel'),box=s.document.querySelector('#privateComposer input'),count=s.document.querySelector('#diceCount'),roster=s.document.querySelector('.roster');box.value='Unsent message';count.value='4';let changes=0;box.addEventListener('input',()=>changes++);
 s.table.setEnabled(true);await flush();assert.equal(s.document.querySelector('.vtt-right .room-chat'),chat);assert.equal(s.document.querySelector('.vtt-quick-dock #dicePanel'),dice);assert.equal(s.document.querySelector('.vtt-roster-bar .roster'),roster);assert.equal(box.value,'Unsent message');assert.equal(count.value,'4');assert.equal(s.document.querySelector('.room').classList.contains('vtt-mode'),true);
 assert.equal(s.document.querySelectorAll('#privateLog').length,1);assert.equal(s.document.querySelectorAll('#audioVolume').length,1);assert.equal(s.document.querySelectorAll('#diceCount').length,1);
 assert.match(s.document.querySelector('.vtt-stats').textContent,/HP 0\/12 · SAN 47/);assert.equal(s.document.querySelector('.vtt-scene-tools').hidden,true);
 s.table.setEnabled(false);assert.equal(s.document.querySelector('.room>.room-chat'),chat);assert.equal(s.document.querySelector('.toolbox>#dicePanel'),dice);assert.equal(s.document.querySelector('.room>.roster'),roster);assert.equal(box.value,'Unsent message');box.dispatchEvent(new s.window.Event('input'));assert.equal(changes,1);assert.equal(s.document.querySelector('#structuredMaterialsMount').hidden,false);assert.equal(s.document.querySelector('.vtt-workspace').hidden,true);
 s.table.dispose();
});
test('audio shortcut controls proxy the original player without cloning or reloading it',async()=>{
 const s=screen(),toolbox=s.document.querySelector('.toolbox'),home=toolbox.parentElement,original=s.document.querySelector('#audioToggle'),volume=s.document.querySelector('#audioVolume');let play=0,levels=0;original.addEventListener('click',()=>play++);volume.addEventListener('input',()=>levels++);s.table.setEnabled(true);await flush();
 assert.equal(toolbox.parentElement,home);const mini=s.document.querySelector('.vtt-mini-audio');mini.querySelectorAll('button')[1].click();assert.equal(play,1);const range=mini.querySelector('input');range.value='23';range.dispatchEvent(new s.window.Event('input'));assert.equal(volume.value,'23');assert.equal(levels,1);s.table.dispose();
});
test('disabled/background tables do not poll and delayed snapshots from another room are discarded',async()=>{
 const s=screen();await s.table.refresh();assert.equal(s.calls.length,0);s.table.setEnabled(true);await flush();assert.equal(s.calls.length,1);s.table.setEnabled(false);s.timers.forEach(fn=>fn());assert.equal(s.calls.length,1);s.table.dispose();
});
test('the new layout adds no external imagery, hard-coded palette or font-family overrides',()=>{
 const css=read('public/tabletop.css');assert.doesNotMatch(css,/#[0-9a-f]{3,8}\b|font-family:|url\(/i);assert.match(css,/#roomView \.room\.vtt-mode/);assert.match(css,/@media\(max-width:800px\)/);assert.match(css,/vtt-rail:hover/);assert.match(css,/prefers-reduced-motion/);
});

test('a delayed snapshot from the previous room cannot replace the active table',async()=>{
 const s=screen();let finish;s.setResponse(()=>new Promise(resolve=>finish=resolve));s.table.setEnabled(true);s.state.gameId='another-room';const next=structuredClone(s.snapshot);next.participants[1].display_name='New room player';s.setResponse(()=>next);await s.table.refresh(true);finish(s.snapshot);await flush();assert.match(s.document.querySelector('.vtt-stats').textContent,/New room player/);assert.ok(!s.document.querySelector('.vtt-stats').textContent.includes('Alice'));s.table.dispose();
});
