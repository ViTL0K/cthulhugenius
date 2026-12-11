import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function board(){
 const {window,document}=parseHTML('<html><body><div id="tools"></div><div id="world"></div></body></html>'),calls=[],state={gameId:'room',userId:'alice'};
 window.HTMLElement.prototype.showModal=function(){this.open=true;};window.HTMLElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'));};
 const context=vm.createContext({window,document,fetch:async()=>({ok:true,json:async()=>({card:{title:'Матеріал',image:'data:image/png;base64,eA==',body:'Повний опис'}})}),confirm:()=>true,console});vm.runInContext(read('public/evidence-board.js'),context);
 const api=window.createEvidenceBoard({state,world:document.querySelector('#world'),toolbar:document.querySelector('#tools'),geometry:()=>({width:1000,height:700,zoom:.5}),mutate:async(name,args)=>{calls.push({name,args});return {};},rpc:async(name,args)=>{calls.push({name,args});return {image_revision:1,image:'data:image/png;base64,eA=='};},refresh:async()=>{},openMaterial:(id,objectId)=>calls.push({name:'open-material',id,objectId}),uploadFile:async file=>{calls.push({name:'file-upload',file});}});
 const objects=[{id:'one',created_by:'alice',title:'<script>Clue</script>',kind:'image',body:'First clue',has_image:1,image_revision:1,x:.1,y:.1,w:.2,h:.3,revision:1,z:0},{id:'two',created_by:'bob',title:'Note',kind:'note',body:'Second clue',has_image:0,x:.5,y:.1,w:.2,h:.3,revision:1,z:0}],links=[{id:'thread',from_id:'one',to_id:'two'}];
 api.render({objects,links},'scene',false);
 function fire(node,type,values={}){const event=new window.Event(type,{bubbles:true,cancelable:true});Object.assign(event,values);node.dispatchEvent(event);}
 return {api,window,document,calls,state,objects,links,fire};
}
test('evidence dragging and resizing use map coordinates and keep threads attached, while authorship protects edit controls',async()=>{
 const s=board();await flush();const cards=s.document.querySelectorAll('.evidence-card'),one=cards[0];assert.equal(one.querySelector('script'),null);assert.match(one.querySelector('img').src,/data:image/);assert.equal(cards[1].querySelector('[aria-label="Редагувати"]'),null);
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

test('dragging the note body moves the entire card and a simple click does not write or open an editor',async()=>{
 const s=board(),card=s.document.querySelector('.evidence-card'),body=card.querySelector('.evidence-note');s.fire(body,'pointerdown',{button:0,clientX:100,clientY:100});s.fire(card,'pointerup',{clientX:100,clientY:100});await flush();assert.equal(s.calls.filter(c=>c.name==='move_evidence_object').length,0);assert.equal(s.document.querySelector('dialog'),null);
 s.fire(body,'pointerdown',{button:0,clientX:100,clientY:100});s.fire(card,'pointermove',{clientX:160,clientY:120});s.fire(card,'pointerup',{clientX:160,clientY:120});await flush();assert.equal(s.calls.filter(c=>c.name==='move_evidence_object').length,1);s.fire(body,'dblclick');await flush();assert.ok(s.document.querySelector('.evidence-editor'));s.api.dispose();
});
test('paperclip selection uses the clicked point, hides attached child cards and opens a removable attachment preview',async()=>{
 const s=board(),cards=s.document.querySelectorAll('.evidence-card');cards[1].querySelector('[aria-label="Прикріпити до іншої картки"]').click();[...s.document.querySelectorAll('dialog button')].find(b=>b.textContent==='Прикріпити до іншої картки').click();cards[0].getBoundingClientRect=()=>({left:100,top:100,width:200,height:100});s.fire(cards[0], 'pointerdown',{button:0,clientX:250,clientY:125});await flush();const attached=s.calls.find(c=>c.name==='attach_evidence_object');assert.equal(attached.args.id,'two');assert.equal(attached.args.parent_id,'one');assert.equal(attached.args.x,.75);assert.equal(attached.args.y,.25);
 s.api.render({objects:s.objects,links:s.links,attachments:[{child_id:'two',parent_id:'one',x:.75,y:.25}]},'scene',false);assert.equal(s.document.querySelectorAll('.evidence-card').length,1);const clip=s.document.querySelector('.evidence-clip');assert.equal(clip.style.left,'75%');clip.click();await flush();assert.match(s.document.querySelector('.evidence-attachment-preview').textContent,/Second clue/);[...s.document.querySelectorAll('.evidence-attachment-preview button')].find(button=>button.textContent==='Відкріпити').click();await flush();assert.equal(s.calls.at(-1).name,'detach_evidence_object');s.api.dispose();
});


test('locked cards cannot be dragged and their appearance dialog saves a selected color and explicit unlock',async()=>{
 const s=board();s.objects[0].locked=true;s.objects[0].color='sand';s.api.render({objects:s.objects,links:s.links},'scene',false);const card=s.document.querySelector('.evidence-card');s.fire(card.querySelector('.evidence-note'),'pointerdown',{button:0,clientX:10,clientY:10});assert.equal(s.api.isDragging(),false);assert.equal(card.querySelector('.evidence-resize').hidden,true);assert.equal(card.dataset.color,'sand');[...card.querySelectorAll('button')].find(b=>b.textContent==='Вигляд і фіксація').click();const form=s.document.querySelector('dialog form'),color=form.querySelector('select');for(const option of color.options)option.toggleAttribute('selected',option.value==='blue');form.querySelector('input[type=checkbox]').checked=false;s.fire(form,'submit');await flush();assert.equal(s.calls.at(-1).name,'set_evidence_style');assert.equal(s.calls.at(-1).args.color,'blue');assert.equal(s.calls.at(-1).args.locked,false);s.api.dispose();
});
test('Add card accepts a document and uploads it without requiring a photograph',async()=>{
 const s=board();[...s.document.querySelectorAll('#tools button')].find(b=>b.textContent==='Додати картку').click();await flush();const form=s.document.querySelector('.evidence-editor form'),file=form.querySelector('input[type=file]'),pdf={name:'Case.pdf',type:'application/pdf',size:123};Object.defineProperty(file,'files',{value:[pdf],configurable:true});s.fire(file,'change');await flush();assert.equal(form.querySelector('input[aria-label="Назва"]').value,'Case.pdf');s.fire(form,'submit');await flush();assert.equal(s.calls.at(-1).name,'file-upload');assert.equal(s.calls.at(-1).file,pdf);s.api.dispose();
});


test('an open scene-file preview closes when its object is no longer visible',async()=>{
 const s=board();s.objects[0]={...s.objects[0],kind:'file',has_image:0,file_path:'room/case.pdf',file_type:'application/pdf',file_name:'Case.pdf'};s.api.render({objects:s.objects,links:[]},'scene',false);s.document.querySelector('.evidence-card [aria-label="Відкрити матеріал"]').click();await flush();assert.ok(s.document.querySelector('.evidence-file-preview'));assert.match(s.document.querySelector('.evidence-file-preview').src,/case.pdf/);s.api.render({objects:[],links:[]},'scene',false);assert.equal(s.document.querySelector('.evidence-file-preview'),null);s.api.dispose();
});

test('linked cards render material media, open by keyboard and rebind a manual card through the library picker',async()=>{
 const s=board();s.api.render({objects:[{...s.objects[0],kind:'material',title:'Шафа хлопчика',has_image:0,material_id:'source',material_revision:3}]},'scene',false);await flush();const card=s.document.querySelector('.evidence-card');assert.equal(card.querySelector('strong').textContent,'Шафа хлопчика');assert.match(card.querySelector('img').src,/data:image/);s.fire(card,'keydown',{key:'Enter'});assert.equal(s.calls.at(-1).name,'open-material');assert.equal(s.calls.at(-1).objectId,'one');let picker;s.window.pickSceneMaterial=options=>picker=options;s.api.render({objects:s.objects},'scene',false);s.document.querySelector('[data-evidence-id="one"] .evidence-card-menu').querySelectorAll('button')[2].click();assert.ok(picker);await picker.onSelect({id:'chosen',share_to_players:false});assert.equal(s.calls.at(-1).name,'bind_evidence_material');assert.equal(s.calls.at(-1).args.material_id,'chosen');assert.equal(s.calls.at(-1).args.id,'one');
});
