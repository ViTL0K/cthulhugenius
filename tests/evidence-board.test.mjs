import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {setup,game,otherGame,origin,tiny} from './library-helper.mjs';
function scene(){const f=setup();const call=async(user,name,args={})=>{const response=await worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:JSON.stringify({kind:'rpc',name,args:{target_game:game,scene_id:'room-map',...args}})}),f.env);return {status:response.status,...await response.json()};};const object=(changes={})=>({kind:'image',title:'Photo',body:'Clue',image:tiny,x:.1,y:.1,w:.2,h:.3,z:0,...changes});return {...f,call,object};}
test('members add evidence and share geometry while image bytes are retrieved only when needed',async()=>{
 const f=scene(),created=await f.call('alice','add_evidence_object',f.object());assert.equal(created.status,200);const id=created.data.id;
 const snapshot=(await f.call('bob','get_tabletop_state')).data;assert.equal(snapshot.evidence.objects[0].created_by,'alice');assert.equal(snapshot.evidence.objects[0].image,undefined);assert.equal(snapshot.evidence.objects[0].has_image,1);
 assert.equal((await f.call('bob','get_evidence_image',{id})).data.image,tiny);
 assert.equal((await f.call('bob','move_evidence_object',{id,revision:1,x:.4,y:.4,w:.25,h:.3,z:10})).status,200);
 const next=(await f.call('alice','get_tabletop_state')).data.evidence.objects[0];assert.equal(next.x,.4);assert.equal(next.revision,2);assert.equal(next.image_revision,1);
 assert.equal((await f.call('alice','move_evidence_object',{id,revision:1,x:.1,y:.1,w:.2,h:.3})).status,409);
 assert.equal((await f.call('bob','edit_evidence_object',{...f.object(),id,revision:2})).status,403);
 assert.equal((await f.call('keeper','edit_evidence_object',{...f.object({title:'Updated'}),id,revision:2})).status,200);
 assert.equal((await f.call('alice','get_evidence_image',{id})).data.image_revision,2);
 assert.equal((await f.call('outside','get_evidence_image',{id})).status,403);
 assert.equal((await f.call('keeper','get_evidence_image',{target_game:otherGame,id})).status,404);
});
test('threads connect only two evidence objects in the same active scene, deduplicate either direction and cascade on deletion',async()=>{
 const f=scene(),a=(await f.call('alice','add_evidence_object',f.object())).data.id,b=(await f.call('bob','add_evidence_object',f.object({kind:'note',image:'',title:'Note'}))).data.id;
 const link=await f.call('bob','add_evidence_link',{from_id:a,to_id:b});assert.equal(link.status,200);assert.equal((await f.call('alice','add_evidence_link',{from_id:b,to_id:a})).data.id,link.data.id);
 assert.equal((await f.call('alice','add_evidence_link',{from_id:a,to_id:a})).status,400);assert.equal((await f.call('keeper','add_evidence_link',{target_game:otherGame,from_id:a,to_id:b})).status,404);
 assert.equal((await f.call('alice','remove_evidence_object',{id:b,revision:1})).status,403);
 assert.equal((await f.call('bob','remove_evidence_object',{id:b,revision:1})).status,200);assert.deepEqual((await f.call('alice','get_tabletop_state')).data.evidence.links,[]);
});
test('invalid geometry/content is rejected and evidence stays scoped to its active scene',async()=>{
 const f=scene();for(const patch of [{x:-2.01},{w:0},{x:2.9,w:.2},{h:'0.2'},{image:'https://invalid.test/photo'},{image:'x'.repeat(550001)},{body:'x'.repeat(12001)}])assert.equal((await f.call('alice','add_evidence_object',f.object(patch))).status,400);
 const board=(await f.call('keeper','save_tabletop_scene',{scene_id:undefined,title:'Evidence',image:''})).data.id;
 assert.equal((await f.call('alice','add_evidence_object',f.object())).status,409);
 const id=(await f.call('alice','add_evidence_object',{...f.object(),scene_id:board})).data.id;
 await f.call('keeper','activate_tabletop_scene',{scene_id:'room-map'});assert.equal((await f.call('alice','get_evidence_image',{id,scene_id:board})).status,409);assert.deepEqual((await f.call('alice','get_tabletop_state')).data.evidence.objects,[]);
 await f.call('keeper','delete_tabletop_scene',{scene_id:board,revision:1});assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM evidence_objects WHERE id=?').get(id).n,0);
});
