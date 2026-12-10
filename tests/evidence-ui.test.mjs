import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function board(){
 const {window,document}=parseHTML('<html><body><div id="tools"></div><div id="world"></div></body></html>'),calls=[],state={gameId:'room',userId:'alice'};
 const context=vm.createContext({window,document,confirm:()=>true,console});vm.runInContext(read('public/evidence-board.js'),context);
 const api=window.createEvidenceBoard({state,world:document.querySelector('#world'),toolbar:document.querySelector('#tools'),geometry:()=>({width:1000,height:700,zoom:.5}),mutate:async(name,args)=>{calls.push({name,args});return {};},rpc:async(name,args)=>{calls.push({name,args});return {image_revision:1,image:'data:image/png;base64,eA=='};},refresh:async()=>{}});
 const objects=[{id:'one',created_by:'alice',title:'<script>Clue</script>',kind:'image',body:'First clue',has_image:1,image_revision:1,x:.1,y:.1,w:.2,h:.3,revision:1,z:0},{id:'two',created_by:'bob',title:'Note',kind:'note',body:'Second clue',has_image:0,x:.5,y:.1,w:.2,h:.3,revision:1,z:0}],links=[{id:'thread',from_id:'one',to_id:'two'}];
 api.render({objects,links},'scene',false);
 function fire(node,type,values={}){const event=new window.Event(type,{bubbles:true,cancelable:true});Object.assign(event,values);node.dispatchEvent(event);}
 return {api,window,document,calls,state,objects,links,fire};
}
test('evidence dragging and resizing use map coordinates and keep threads attached, while authorship protects edit controls',async()=>{
 const s=board();await flush();const cards=s.document.querySelectorAll('.evidence-card'),one=cards[0];assert.equal(one.querySelector('script'),null);assert.match(one.querySelector('img').src,/data:image/);assert.equal(cards[1].querySelector('button'),null);
 const line=s.document.querySelector('line');assert.equal(Number(line.getAttribute('x1')),.2);
 s.fire(one.querySelector('header'),'pointerdown',{button:0,clientX:100,clientY:100,pointerId:1});assert.equal(s.api.isDragging(),true);
 s.fire(one,'pointermove',{clientX:150,clientY:135});assert.equal(one.style.left,'20%');assert.ok(Math.abs(Number(s.document.querySelector('line').getAttribute('x1'))-.3)<1e-9);
 s.fire(one,'pointerup');await flush();const moved=s.calls.find(c=>c.name==='move_evidence_object');assert.equal(moved.args.x,.2);assert.equal(moved.args.scene_id,'scene');assert.equal(s.api.isDragging(),false);
 s.fire(one.querySelector('.evidence-resize'),'keydown',{key:'ArrowRight'});await flush();assert.ok(Math.abs(s.calls.at(-1).args.w-.22)<1e-9);s.api.dispose();assert.equal(s.document.querySelector('.evidence-layer'),null);
});
test('connection tool selects two objects, removes a thread and clears selection when scenes change',async()=>{
 const s=board(),tool=[...s.document.querySelectorAll('#tools button')].find(b=>b.textContent==='Додати зв’язок');tool.click();assert.match(s.document.querySelector('.evidence-hint').textContent,/Крок 1/);assert.match(tool.title,/ниткою/);let cards=s.document.querySelectorAll('.evidence-card');s.fire(cards[0],'pointerdown',{button:0});assert.equal(cards[0].classList.contains('evidence-selected'),true);assert.match(s.document.querySelector('.evidence-hint').textContent,/Крок 2/);
 s.fire(cards[1],'pointerdown',{button:0});await flush();const added=s.calls.find(c=>c.name==='add_evidence_link');assert.equal(added.args.from_id,'one');assert.equal(added.args.to_id,'two');assert.equal(tool.getAttribute('aria-pressed'),'false');
 s.fire(s.document.querySelector('line'),'keydown',{key:'Delete'});await flush();assert.equal(s.calls.at(-1).name,'remove_evidence_link');
 tool.click();s.fire(cards[0],'pointerdown',{button:0});s.api.render({objects:[],links:[]},'next-scene',false);assert.equal(tool.getAttribute('aria-pressed'),'false');assert.equal(s.document.querySelector('line'),null);s.api.dispose();
});
test('prepared sheet cards initially expose only scenario and hero names; access toggles persist through the server',async()=>{
 const source=read('public/migration/index.html'),start=source.indexOf('  async function editMemberSheets(){'),end=source.indexOf('  async function createPreparedSheet(){',start),{window,document}=parseHTML('<html><body><div id="modalBody"></div></body></html>'),calls=[];
 const rows={game_members:[{user_id:'alice',display_name:'Alice'}],game_character_sheets:[{id:'sheet',character_name:'Hero',sheet:{},players_visible:false,assigned_user_id:'alice'}]};
 const supabase={from(table){const q={select(){return q;},eq(){return q;},order:async()=>({data:rows[table]})};return q;},rpc:async(name,args)=>{calls.push({name,args});return {};}};
 const context=vm.createContext({supabase,state:{role:'keeper',userId:'keeper',gameId:'room',games:[{id:'room',title:'Scenario'}]},uiText:x=>x,esc:x=>x,$$:selector=>[...document.querySelectorAll(selector)],toast(){},refreshSheetAvatars(){},openInterfaceModal(title,html){document.querySelector('#modalBody').innerHTML=html;}});
 vm.runInContext(source.slice(start,end)+'\neditMemberSheets();',context);await flush();const card=document.querySelector('details');assert.equal(card.hasAttribute('open'),false);assert.match(card.querySelector('summary').textContent,/Scenario.*Hero.*Alice/);assert.ok(!document.body.textContent.includes('Власні листи'));
 const toggle=card.querySelector('[data-prepared-visible]');toggle.checked=true;toggle.dispatchEvent(new window.Event('change'));await flush();assert.equal(calls[0].name,'set_prepared_sheet_visibility');assert.equal(calls[0].args.visible,true);assert.equal(calls[0].args.target_sheet,'sheet');card.setAttribute('open','');await vm.runInContext('editMemberSheets()',context);assert.equal(document.querySelector('details').hasAttribute('open'),true);
});
