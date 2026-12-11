import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {setup,game,otherGame,origin,tiny} from './library-helper.mjs';
function screen(){const f=setup();return {...f,rpc:async(user,name,args={})=>{const response=await worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:JSON.stringify({kind:'rpc',name,args:{target_game:game,...args}})}),f.env);return {status:response.status,...await response.json()};}};}
test('universal desks do not preload room maps and keep scene editing/activation keeper-only',async()=>{
 const f=screen();await f.rpc('keeper','set_room_map',{title:'Місто',image:tiny});
 const initial=await f.rpc('alice','get_tabletop_state');assert.equal(initial.data.scene.title,'Ігровий стіл');assert.equal(initial.data.scene.image,'');assert.equal(initial.data.canEdit,false);assert.equal((await f.rpc('keeper','get_room_map')).data.image,tiny);
 assert.equal((await f.rpc('outside','get_tabletop_state')).status,403);assert.equal((await f.rpc('alice','save_tabletop_scene',{title:'Fake',image:tiny})).status,403);
 const created=await f.rpc('keeper','save_tabletop_scene',{title:'Будинок',image:tiny});assert.equal(created.status,200);const id=created.data.id;
 const active=(await f.rpc('bob','get_tabletop_state')).data;assert.equal(active.scene.id,id);assert.equal(active.scenes.length,1);assert.equal(active.scene.image,'');
 assert.equal((await f.rpc('alice','activate_tabletop_scene',{scene_id:'room-map'})).status,403);
 await f.rpc('keeper','activate_tabletop_scene',{scene_id:'room-map'});assert.equal((await f.rpc('bob','get_tabletop_state')).data.scene.title,'Ігровий стіл');
 assert.ok(!(await f.rpc('keeper','get_tabletop_state',{target_game:otherGame})).data.scenes.some(scene=>scene.id===id));
 assert.equal((await f.rpc('keeper','activate_tabletop_scene',{target_game:otherGame,scene_id:id})).status,404);
});
test('unchanged map images are omitted while live token positions and stats still refresh',async()=>{
 const f=screen();const made=await f.rpc('keeper','save_tabletop_scene',{title:'Plan',image:tiny});const first=(await f.rpc('alice','get_tabletop_state')).data;
 const next=(await f.rpc('alice','get_tabletop_state',{known_scene:made.data.id,known_revision:first.scene.revision})).data;assert.equal(next.scene.image,undefined);assert.ok(Array.isArray(next.participants));
});
test('scene revisions reject stale edits and deleting the active scene restores the original room map',async()=>{
 const f=screen(),id=(await f.rpc('keeper','save_tabletop_scene',{title:'One',image:tiny})).data.id;
 assert.equal((await f.rpc('keeper','save_tabletop_scene',{scene_id:id,revision:1,title:'Two',image:tiny})).status,200);
 assert.equal((await f.rpc('keeper','save_tabletop_scene',{scene_id:id,revision:1,title:'Lost update',image:tiny})).status,409);
 assert.equal((await f.rpc('keeper','delete_tabletop_scene',{scene_id:id,revision:1})).status,409);
 assert.equal((await f.rpc('keeper','delete_tabletop_scene',{scene_id:id,revision:2})).status,200);assert.equal((await f.rpc('bob','get_tabletop_state')).data.scene.id,'room-map');
 for(const args of [{title:'',image:tiny},{title:'Bad',image:'javascript:alert(1)'},{title:'Bad',image:'x'.repeat(950001)}])assert.equal((await f.rpc('keeper','save_tabletop_scene',args)).status,400);
});
test('players move only their own tokens, keeper moves all; stale/out-of-range/cross-room moves are rejected',async()=>{
 const f=screen(),move={scene_id:'room-map',user_id:'alice',x:.25,y:.5,revision:0};
 assert.equal((await f.rpc('alice','move_tabletop_token',move)).status,200);
 assert.equal((await f.rpc('bob','move_tabletop_token',{...move,revision:1})).status,403);
 assert.equal((await f.rpc('alice','move_tabletop_token',move)).status,409);
 assert.equal((await f.rpc('keeper','move_tabletop_token',{...move,x:.75,revision:1})).status,200);
 const row=(await f.rpc('bob','get_tabletop_state')).data.tokens[0];assert.equal(row.x,.75);assert.equal(row.revision,2);
 assert.equal((await f.rpc('keeper','move_tabletop_token',{...move,user_id:'outside'})).status,404);
 for(const point of [{x:-2.01},{y:3.01},{x:'0.2'},{x:null}])assert.equal((await f.rpc('alice','move_tabletop_token',{...move,...point,revision:2})).status,400);
 assert.equal((await f.rpc('alice','move_tabletop_token',{...move,target_game:otherGame})).status,403);
 assert.equal((await f.rpc('bob','remove_tabletop_token',{...move,revision:2})).status,403);
 assert.equal((await f.rpc('alice','remove_tabletop_token',{...move,revision:2})).status,200);assert.deepEqual((await f.rpc('keeper','get_tabletop_state')).data.tokens,[]);
});
test('tokens stay in their scene and new active scenes cannot be manipulated through an old scene id',async()=>{
 const f=screen(),first=(await f.rpc('keeper','save_tabletop_scene',{title:'A',image:tiny})).data.id;
 await f.rpc('alice','move_tabletop_token',{scene_id:first,x:.1,y:.2,revision:0});
 const second=(await f.rpc('keeper','save_tabletop_scene',{title:'B',image:tiny})).data.id;assert.deepEqual((await f.rpc('alice','get_tabletop_state')).data.tokens,[]);
 assert.equal((await f.rpc('alice','move_tabletop_token',{scene_id:first,x:.3,y:.4,revision:1})).status,409);
 await f.rpc('keeper','activate_tabletop_scene',{scene_id:first});assert.equal((await f.rpc('bob','get_tabletop_state')).data.tokens[0].user_id,'alice');
 assert.equal((await f.rpc('keeper','get_tabletop_state',{target_game:otherGame})).data.tokens.length,0);
 assert.notEqual(first,second);
});
test('participant summaries preserve zero and blank resources and never include private sheet text',async()=>{
 const f=screen();await f.rpc('keeper','get_tabletop_state');
 f.DB.db.prepare("INSERT INTO migration_records(table_name,record_id,game_id,data) VALUES('investigator_sheets','alice-sheet',?,?)").run(game,JSON.stringify({user_id:'alice',sheet:{Investigators_Name:'Detective',CurrentHP:'0',StartingHP:'12',CurrentSanity:'',Backstory:'PRIVATE'}}));
 const result=(await f.rpc('bob','get_tabletop_state')).data,alice=result.participants.find(member=>member.user_id==='alice');assert.equal(alice.hp,0);assert.equal(alice.max_hp,12);assert.equal(alice.sanity,null);assert.equal(alice.character_name,'Detective');assert.ok(!JSON.stringify(result).includes('PRIVATE'));
});
test('tabletop markers reject invalid positions and use the authenticated sender rather than supplied identity',async()=>{
 const f=screen(),send=async payload=>{const response=await worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens.alice,'Content-Type':'application/json'},body:JSON.stringify({kind:'realtime',action:'send',game,event:'tabletop-marker',payload})}),f.env);return response;};
 assert.equal((await send({scene_id:'room-map',x:2,y:0})).status,400);assert.equal((await send({scene_id:'room-map',x:.2,y:.3,name:'Fake',user_id:'keeper'})).status,200);
 const record=f.DB.db.prepare("SELECT data FROM migration_records WHERE table_name='broadcasts'").get();const payload=JSON.parse(record.data).payload;assert.equal(payload.user_id,'alice');assert.equal(payload.name,'alice');
});

test('removing a member or room also removes the associated persistent VTT state',async()=>{
 const f=screen(),id=(await f.rpc('keeper','save_tabletop_scene',{title:'Plan',image:tiny})).data.id;
 await f.rpc('alice','move_tabletop_token',{scene_id:id,x:.2,y:.3,revision:0});
 f.DB.db.prepare('DELETE FROM game_members WHERE game_id=? AND user_id=?').run(game,'alice');assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM tabletop_tokens').get().n,0);
 f.DB.db.prepare('DELETE FROM games WHERE id=?').run(game);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM tabletop_scenes').get().n,0);assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM tabletop_rooms').get().n,0);
});
