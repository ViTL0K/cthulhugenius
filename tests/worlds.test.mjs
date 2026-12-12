import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {setup,game,otherGame,origin,tiny} from './library-helper.mjs';
import {worldDDL} from '../world-schema.mjs';
import {readFileSync} from 'node:fs';

function fixture(){
 const f=setup();
 async function call(user,path='',method='GET',data,headers={}){
  const raw=data instanceof Uint8Array;
  const response=await worker.fetch(new Request(origin+'/api/migration/worlds'+path,{method,headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],...(data===undefined?{}:{'Content-Type':raw?'image/png':'application/json'}),...headers},body:data===undefined?undefined:raw?data:JSON.stringify(data)}),f.env);
  if(response.headers.get('Content-Type')?.startsWith('image/'))return {status:response.status,bytes:new Uint8Array(await response.arrayBuffer()),headers:response.headers};
  return {status:response.status,...await response.json()};
 }
 const create=async(title='Світ')=>{const r=await call('keeper','','POST',{title,summary:'Вигаданий світ',era:''});assert.equal(r.status,201,JSON.stringify(r));return r.world;};
 const place=async(world,data={})=>{const r=await call('keeper','/'+world.id+'/places','POST',{type:'location',title:'Місце',...data});assert.equal(r.status,201,JSON.stringify(r));return r.place;};
 const upload=async world=>{const r=await call('keeper','/'+world.id+'/files?name=map.png','POST',Uint8Array.from(Buffer.from(tiny.split(',')[1],'base64')));assert.ok([200,201].includes(r.status),JSON.stringify(r));return r.file;};
 return {...f,library:f.call,createMaterial:f.create,call,create,place,upload};
}
test('worlds are independent, owner-only to edit, archived/restored with revisions, and legacy adventures need no world',async()=>{
 const f=fixture();assert.equal((await f.call('alice','','POST',{title:'No'})).status,403);assert.deepEqual((await f.call('keeper')).worlds,[]);
 const world=await f.create();assert.ok(world.id);assert.equal((await f.call('alice','/'+world.id)).status,404);assert.equal((await f.call('alice','/'+world.id,'PUT',{revision:1,title:'Attack'})).status,403);
 assert.equal((await f.call('keeper','/'+world.id,'PUT',{revision:1,title:'Назва',archived:true})).status,200);assert.equal((await f.call('keeper','/'+world.id,'PUT',{revision:1,title:'Stale'})).status,409);assert.equal((await f.call('keeper')).worlds.length,0);assert.equal((await f.call('keeper','?archived=1')).worlds.length,1);
 assert.equal((await f.call('keeper','/'+world.id+'/places','POST',{title:'Draft'})).status,409);assert.equal((await f.call('keeper','/'+world.id,'PUT',{revision:2,archived:false})).status,200);
 assert.equal((await f.call('alice','?game_id='+game)).world,null);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM games').get().n,2);f.DB.db.close();
});
test('multiple adventures bind to one world; membership does not carry between rooms; binding revisions survive unlink/relink',async()=>{
 const f=fixture(),world=await f.create();for(const room of [game,otherGame])assert.equal((await f.call('keeper','/'+world.id+'/games/'+room,'PUT',{revision:0})).status,200);
 assert.equal((await f.call('alice','?game_id='+game)).world.id,world.id);assert.equal((await f.call('outside','/'+world.id+'?game_id='+game)).status,404);assert.equal((await f.call('alice','?game_id='+otherGame)).status,403);
 assert.equal((await f.call('alice','/'+world.id+'/games/'+game,'DELETE',{revision:1})).status,403);
 assert.equal((await f.call('keeper','/'+world.id+'/games/'+game,'DELETE',{revision:1})).status,200);assert.equal((await f.call('alice','/'+world.id+'?game_id='+game)).status,404);
 assert.equal((await f.call('keeper','/'+world.id+'/games/'+game,'PUT',{revision:0})).status,409);assert.equal((await f.call('keeper','/'+world.id+'/games/'+game,'PUT',{revision:2})).status,200);assert.equal((await f.call('keeper','/'+world.id+'/games/'+game,'DELETE',{revision:1})).status,409);
 assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM game_members WHERE game_id=?').get(otherGame).n,1);f.DB.db.close();
});
test('hierarchy supports mapless places, blocks self/ancestor cycles, cross-world parents and stale saves, including direct SQL',async()=>{
 const f=fixture(),world=await f.create(),second=await f.create('Інший');const country=await f.place(world,{type:'country',title:'Країна'}),city=await f.place(world,{parent_id:country.id,type:'city'}),hospital=await f.place(world,{parent_id:city.id,description:'Лікарня без плану',atmosphere:'Тихо',sort_order:2});assert.equal(hospital.map,null);
 for(const parent_id of [country.id,city.id,hospital.id])assert.equal((await f.call('keeper','/'+world.id+'/places/'+country.id,'PUT',{revision:1,parent_id})).status,400);
 assert.equal((await f.call('keeper','/'+second.id+'/places','POST',{title:'Wrong',parent_id:city.id})).status,400);
 assert.throws(()=>f.DB.db.prepare('UPDATE world_places SET parent_id=? WHERE id=?').run(hospital.id,country.id),/WORLD_PLACE_CYCLE/);
 assert.throws(()=>f.DB.db.prepare('UPDATE world_places SET world_id=? WHERE id=?').run(second.id,hospital.id),/WORLD_IMMUTABLE/);
 const saved=await f.call('keeper','/'+world.id+'/places/'+hospital.id,'PUT',{revision:1,title:'Нова лікарня'});assert.equal(saved.status,200);assert.equal(saved.place.revision,2);assert.equal(saved.place.description,'Лікарня без плану');assert.equal('write_token' in saved.place,false);
 assert.equal((await f.call('keeper','/'+world.id+'/places/'+hospital.id,'PUT',{revision:1,description:'Lost'})).status,409);assert.equal((await f.call('keeper','/'+world.id+'/places?parent_id='+city.id)).places[0].id,hospital.id);f.DB.db.close();
});
test('players see only ready/public places through a linked room; a hidden ancestor closes descendants and images',async()=>{
 const f=fixture(),world=await f.create(),country=await f.place(world,{type:'country'}),city=await f.place(world,{parent_id:country.id,type:'city',status:'ready',visibility:'public'}),file=await f.upload(world);await f.call('keeper','/'+world.id+'/games/'+game,'PUT',{revision:0});
 await f.call('keeper','/'+world.id+'/places/'+city.id,'PUT',{revision:1,map_file_id:file.id,image_ids:[file.id]});
 const query='?game_id='+game;assert.equal((await f.call('alice','/'+world.id+'/places'+query)).places.length,0);assert.equal((await f.call('alice','/'+world.id+'/places/'+city.id+query)).status,404);assert.equal((await f.call('alice','/'+world.id+'/files/'+file.id+query)).status,404);
 await f.call('keeper','/'+world.id+'/places/'+country.id,'PUT',{revision:1,status:'ready',visibility:'public'});assert.equal((await f.call('alice','/'+world.id+'/places'+query)).places.length,1);const detail=await f.call('alice','/'+world.id+'/places/'+city.id+query);assert.equal(detail.status,200);assert.match(detail.place.map.url,/game_id=/);assert.equal((await f.call('alice',new URL(detail.place.map.url,origin).pathname.replace('/api/migration/worlds','')+query)).status,200);
 const current=(await f.call('keeper','/'+world.id)).world;await f.call('keeper','/'+world.id,'PUT',{revision:current.revision,archived:true});assert.equal((await f.call('alice','/'+world.id+'/files/'+file.id+query)).status,404);f.DB.db.close();
});
test('world maps use the existing chunk store, reject foreign assets, deduplicate and protect in-use files',async()=>{
 const f=fixture(),world=await f.create(),second=await f.create(),file=await f.upload(world),again=await f.upload(world);assert.equal(file.id,again.id);assert.equal(file.width,1);assert.equal(file.height,1);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM migration_file_chunks').get().n,1);
 assert.equal((await f.call('keeper','/'+second.id,'PUT',{revision:1,map_file_id:file.id})).status,400);assert.equal((await f.call('keeper','/'+world.id,'PUT',{revision:1,map_file_id:file.id})).status,200);
 assert.equal((await f.call('keeper','/'+world.id+'/files/'+file.id,'DELETE')).status,409);assert.equal((await f.call('keeper','/'+world.id+'/files/'+file.id)).bytes.length,Buffer.from(tiny.split(',')[1],'base64').length);
 await f.call('keeper','/'+world.id,'PUT',{revision:2,map_file_id:null});assert.equal((await f.call('keeper','/'+world.id+'/files/'+file.id,'DELETE')).status,200);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM migration_file_chunks').get().n,0);assert.equal(f.DB.db.prepare('SELECT used_bytes FROM world_storage_budget').get().used_bytes,0);
 assert.equal((await f.call('keeper','/'+world.id+'/files','POST',new Uint8Array([1,2,3]))).status,400);f.DB.db.close();
});
test('material associations reuse originals and preserve source room membership and ancestor visibility',async()=>{
 const f=fixture(),world=await f.create(),place=await f.place(world,{status:'ready',visibility:'public'}),folder=(await f.createMaterial({title:'Hidden folder',kind:'category',audience:'hidden'})).card;
 const material=(await f.createMaterial({title:'Clue',kind:'entry',audience:'all',parent_id:folder.id,body:'A clue'})).card,other=(await f.createMaterial({title:'Other game clue',kind:'entry',audience:'all'},otherGame)).card;
 await f.call('keeper','/'+world.id+'/games/'+game,'PUT',{revision:0});const updated=await f.call('keeper','/'+world.id+'/places/'+place.id,'PUT',{revision:1,material_ids:[material.id,other.id]});assert.equal(updated.status,200);assert.equal(updated.place.materials.length,2);
 const path='/'+world.id+'/places/'+place.id+'?game_id='+game;assert.equal((await f.call('alice',path)).place.materials.length,0);await f.edit(folder,{audience:'all'});const visible=(await f.call('alice',path)).place.materials;assert.equal(visible.length,1);assert.equal(visible[0].id,material.id);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM room_material_cards').get().n,3);
 await f.edit(material,{body:'Updated original'});assert.equal((await f.call('alice',path)).place.materials[0].excerpt,'Updated original');f.DB.db.close();
});
test('world storage cap and failed revisions cannot create orphan bytes or replace attachments',async()=>{
 const f=fixture(),world=await f.create(),file=await f.upload(world),place=await f.place(world,{image_ids:[file.id]});await f.call('keeper','/'+world.id+'/places/'+place.id,'PUT',{revision:1,title:'New'});
 assert.equal((await f.call('keeper','/'+world.id+'/places/'+place.id,'PUT',{revision:1,image_ids:[]})).status,409);assert.equal((await f.call('keeper','/'+world.id+'/places/'+place.id)).place.images.length,1);
 const second=await f.create();f.DB.db.prepare('UPDATE world_storage_budget SET limit_bytes=used_bytes').run();const data=Uint8Array.from(Buffer.from(tiny.split(',')[1],'base64'));assert.equal((await f.call('keeper','/'+second.id+'/files','POST',data)).status,409);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM world_files').get().n,1);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM migration_file_chunks').get().n,1);f.DB.db.close();
});
test('migration is additive and repeatable',async()=>{
 const f=fixture(),sql=readFileSync(new URL('../migrations/0141_worlds.sql',import.meta.url),'utf8');assert.equal(sql.slice(sql.indexOf('\n')+1),worldDDL.join(';\n\n')+';\n');f.DB.db.exec(sql);await f.create();await f.DB.batch(worldDDL.map(sql=>f.DB.prepare(sql)));assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM game_members').get().n,4);f.DB.db.close();
});
test('deleting an adventure keeps its independent world, places and image bytes',async()=>{
 const f=fixture(),world=await f.create(),place=await f.place(world),file=await f.upload(world);await f.call('keeper','/'+world.id+'/games/'+game,'PUT',{revision:0});
 const response=await worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens.keeper,'Content-Type':'application/json'},body:JSON.stringify({kind:'rpc',name:'keeper_delete_game',args:{target_game:game}})}),f.env);
 assert.equal(response.status,200,await response.text());assert.equal((await f.call('keeper','/'+world.id+'/places/'+place.id)).status,200);assert.equal((await f.call('keeper','/'+world.id+'/files/'+file.id)).status,200);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM game_worlds WHERE game_id=?').get(game).n,0);f.DB.db.close();
});
test('anonymous requests, forged fields, invalid paging and cross-world galleries are rejected',async()=>{
 const f=fixture(),world=await f.create(),second=await f.create(),file=await f.upload(world),place=await f.place(second);
 assert.equal((await worker.fetch(new Request(origin+'/api/migration/worlds'),f.env)).status,401);
 assert.equal((await f.call('keeper','/'+world.id,'PUT',{revision:1,owner_id:'alice'})).status,400);
 assert.equal((await f.call('keeper','/'+world.id+'/places?page=Infinity')).status,400);
 assert.equal((await f.call('keeper','/'+second.id+'/places/'+place.id,'PUT',{revision:1,image_ids:[file.id]})).status,400);
 assert.throws(()=>f.DB.db.prepare('INSERT INTO world_place_images(world_id,place_id,file_id) VALUES(?,?,?)').run(second.id,place.id,file.id),/FOREIGN KEY/);f.DB.db.close();
});
