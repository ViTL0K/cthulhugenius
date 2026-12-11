import {test} from 'node:test';import assert from 'node:assert/strict';import worker from '../worker.mjs';import {setup,game,otherGame,origin,tiny} from './library-helper.mjs';
function fixture(){const f=setup();async function rpc(user,name,args={}){const r=await worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:JSON.stringify({kind:'rpc',name,args:{target_game:game,scene_id:'room-map',...args}})}),f.env);return {status:r.status,...await r.json()};}return {...f,rpc};}
const position={kind:'material',title:'Ignore this',body:'Ignore body',image:'',x:.1,y:.1,w:.3,h:.4};
test('linked material cards show authoritative title, body and thumbnail and refresh when original changes',async()=>{
 const f=fixture(),card=(await f.create({kind:'entry',title:'Шафа хлопчика',body:'Дверцята прочинені',cover_source:tiny,cover_thumb:tiny,audience:'all'})).card;
 const pin=await f.rpc('alice','add_evidence_object',{...position,material_id:card.id});assert.equal(pin.status,200);
 let state=(await f.rpc('alice','get_tabletop_state')).data;assert.equal(state.evidence.objects[0].title,card.title);assert.equal(state.evidence.objects[0].body,card.body);assert.equal(state.evidence.objects[0].material_thumb,tiny);
 const preview=await f.call('alice','/scene-material/'+pin.data.id);assert.equal(preview.card.title,card.title);assert.equal(preview.card.created_by,undefined);assert.equal(preview.card.targets,undefined);
 await f.edit(card,{title:'Оновлена шафа',body:'Новий опис'});state=(await f.rpc('alice','get_tabletop_state')).data;assert.equal(state.evidence.objects[0].title,'Оновлена шафа');assert.equal(state.evidence.objects[0].body,'Новий опис');
 f.DB.db.close();
});
test('global catalog is Keeper-only, references share explicitly, players cannot bypass local or source access',async()=>{
 const f=fixture(),card=(await f.create({kind:'entry',title:'Інша пригода',body:'Підказка',image:tiny,audience:'hidden'},otherGame)).card;
 assert.equal((await f.call('alice','/catalog?scope=all')).status,403);assert.equal((await f.call('outside','/catalog?scope=all')).status,403);
 assert.ok((await f.call('keeper','/catalog?scope=all')).cards.some(c=>c.id===card.id));assert.equal((await f.call('keeper','/catalog')).cards.some(c=>c.id===card.id),false);
 assert.equal((await f.rpc('alice','add_evidence_object',{...position,material_id:card.id,share_to_players:true})).status,403);
 const pin=await f.rpc('keeper','add_evidence_object',{...position,material_id:card.id});assert.equal(pin.status,200);assert.equal((await f.call('alice','/scene-material/'+pin.data.id)).status,404);
 assert.equal((await f.rpc('alice','get_tabletop_state')).data.evidence.objects.length,0);
 await f.rpc('keeper','bind_evidence_material',{id:pin.data.id,revision:1,material_id:card.id,share_to_players:true});assert.equal((await f.call('alice','/scene-material/'+pin.data.id)).card.image,tiny);
 assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM room_material_cards WHERE game_id=?').get(game).n,0);
 assert.equal((await f.call('alice','/cards/'+card.id)).status,404);
 f.DB.db.prepare("DELETE FROM game_members WHERE game_id=? AND user_id='keeper'").run(otherGame);assert.equal((await f.call('alice','/scene-material/'+pin.data.id)).status,404);assert.equal((await f.rpc('alice','get_tabletop_state')).data.evidence.objects.length,0);f.DB.db.close();
});
test('rebinding a manual card keeps geometry and checks authorship, visibility and revision',async()=>{
 const f=fixture(),material=(await f.create({title:'Доказ',kind:'entry',body:'Текст',audience:'all'})).card;
 const note=await f.rpc('alice','add_evidence_object',{...position,kind:'note',title:'Нотатка',body:'Draft'});
 assert.equal((await f.rpc('bob','bind_evidence_material',{id:note.data.id,revision:1,material_id:material.id})).status,403);
 assert.equal((await f.rpc('alice','bind_evidence_material',{id:note.data.id,revision:2,material_id:material.id})).status,409);
 assert.equal((await f.rpc('alice','bind_evidence_material',{id:note.data.id,revision:1,material_id:material.id})).status,200);
 const object=(await f.rpc('alice','get_tabletop_state')).data.evidence.objects[0];assert.equal(object.kind,'material');assert.equal(object.title,'Доказ');assert.equal(object.x,.1);assert.equal(object.w,.3);assert.equal(object.body,'Текст');f.DB.db.close();
});
test('cross-room file reads require the exact shared material and active scene, and revoke with its visibility',async()=>{
 const f=fixture(),path=otherGame+'/clue.pdf';let result=await worker.fetch(new Request(origin+'/api/migration/files?path='+path,{method:'PUT',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens.keeper,'Content-Type':'application/pdf'},body:new Uint8Array([37,80,68,70])}),f.env);assert.equal(result.status,200);
 const card=(await f.create({kind:'entry',title:'Документ',file_path:path,audience:'hidden'},otherGame)).card;
 const pin=await f.rpc('keeper','add_evidence_object',{...position,material_id:card.id,share_to_players:true});const preview=await f.call('alice','/scene-material/'+pin.data.id);assert.ok(preview.card.file_url.includes('material_object='));
 const get=async url=>worker.fetch(new Request(origin+url,{headers:{Cookie:'__Host-poklik-session='+f.tokens.alice}}),f.env);
 assert.equal((await get(preview.card.file_url)).status,200);assert.equal((await get('/api/migration/files?path='+path)).status,403);assert.equal((await get(preview.card.file_url.replace('clue.pdf','other.pdf'))).status,404);
 await f.rpc('keeper','bind_evidence_material',{id:pin.data.id,revision:1,material_id:card.id,share_to_players:false});assert.equal((await get(preview.card.file_url)).status,404);f.DB.db.close();
});
