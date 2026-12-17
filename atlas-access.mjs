import {fail,json,id,string,integer,keys,body,changed,owner,now} from './atlas-core.mjs';
import {encodeCaps,decodeCaps,policy,CAP,placeProjection} from './atlas-policy.mjs';
import {routeRows} from './atlas-routes.mjs';
const entityTables={place:'world_places',map:'atlas_maps',object:'atlas_objects',material:'world_library_cards',route:'world_routes'};
export async function entity(ctx,access,type,key){
 id(key);if(type==='world'){if(key!==access.world.id)fail('Об’єкт іншого світу.',404);return access.world;}
 const table=entityTables[type];if(!table)fail('Невідомий тип об’єкта.');const row=await ctx.db.prepare('SELECT id FROM '+table+' WHERE world_id=? AND id=?').bind(access.world.id,key).first();if(!row)fail('Об’єкт недоступний.',404);return row;
}
export async function handleAccess(request,ctx,access,parts){
 if(!access.owner)fail('Налаштування доступу недоступні.',403);const db=ctx.db,w=access.world.id;
 if(!parts.length&&request.method==='GET')return json({grants:(await db.prepare('SELECT * FROM atlas_grants WHERE world_id=? ORDER BY updated_at,id LIMIT 2000').bind(w).all()).results.map(row=>({...row,capabilities:decodeCaps(row.mask)}))});
 owner(access);
 if(!parts.length&&request.method==='POST'){
  const a=await body(request);keys(a,['id','revision','entity_type','entity_id','game_id','subject_user_id','capabilities']);await entity(ctx,access,a.entity_type,a.entity_id);const game=a.game_id??null,user=a.subject_user_id??'';if(typeof user!=='string'||user.length>200)fail('Некоректний учасник.');if(game){id(game);if(!await db.prepare('SELECT game_id FROM game_worlds WHERE world_id=? AND game_id=?').bind(w,game).first())fail('Пригода не прив’язана до світу.');}
  if(user&&!await db.prepare('SELECT m.user_id FROM game_members m JOIN game_worlds g ON g.game_id=m.game_id WHERE g.world_id=? AND m.user_id=?'+(game?' AND m.game_id=?':'')+' LIMIT 1').bind(w,user,...(game?[game]:[])).first())fail('Учасник не належить цьому контексту.');
  const mask=encodeCaps(a.capabilities),stamp=now(),grantId=a.id?id(a.id):crypto.randomUUID();let saved;
  if(a.id)saved=await db.prepare('UPDATE atlas_grants SET mask=?,revision=revision+1,updated_at=? WHERE id=? AND world_id=? AND entity_type=? AND entity_id=? AND game_id IS ? AND subject_user_id=? AND revision=?').bind(mask,stamp,grantId,w,a.entity_type,a.entity_id,game,user,integer(a.revision,1,Number.MAX_SAFE_INTEGER)).run();
  else{if(a.revision!==0)fail('Для нового правила потрібна версія 0.');saved=await db.prepare('INSERT INTO atlas_grants(id,world_id,entity_type,entity_id,game_id,subject_user_id,mask,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(grantId,w,a.entity_type,a.entity_id,game,user,mask,stamp).run();}changed(saved);return json({grant:await db.prepare('SELECT * FROM atlas_grants WHERE id=?').bind(grantId).first()});
 }
 if(parts.length===1&&request.method==='DELETE'){const a=await body(request);keys(a,['revision']);const result=await db.prepare('DELETE FROM atlas_grants WHERE id=? AND world_id=? AND revision=?').bind(id(parts[0]),w,integer(a.revision,1,Number.MAX_SAFE_INTEGER)).run();changed(result);return json({ok:true});}
 fail('Метод недоступний.',405);
}
export async function handleNotes(request,ctx,access,parts){
 if(!access.owner||access.notes===false)fail('Нотатки ведучого недоступні.',404);if(parts.length!==2)fail('Невідомий об’єкт.',404);await entity(ctx,access,parts[0],parts[1]);const db=ctx.db,w=access.world.id;
 const row=await db.prepare('SELECT note,revision FROM world_private_notes WHERE world_id=? AND entity_type=? AND entity_id=?').bind(w,parts[0],parts[1]).first();
 if(request.method==='GET')return json({note:row?.note||'',revision:row?.revision||0});
 if(request.method==='PUT'){owner(access);const a=await body(request);keys(a,['note','revision']);const note=string(a.note,30000);integer(a.revision,0,Number.MAX_SAFE_INTEGER);let saved;if(!row&&a.revision===0)saved=await db.prepare('INSERT INTO world_private_notes(world_id,entity_type,entity_id,note,updated_at) VALUES(?,?,?,?,?)').bind(w,parts[0],parts[1],note,now()).run();else saved=await db.prepare('UPDATE world_private_notes SET note=?,revision=revision+1,updated_at=? WHERE world_id=? AND entity_type=? AND entity_id=? AND revision=?').bind(note,now(),w,parts[0],parts[1],a.revision).run();changed(saved);return json({revision:a.revision+1});}
 fail('Метод недоступний.',405);
}
export async function handleExploration(request,ctx,access,url){
 const game=url.searchParams.get('game_id');if(!game||!ctx.members.some(m=>m.game_id===game)||!await ctx.db.prepare('SELECT game_id FROM game_worlds WHERE world_id=? AND game_id=?').bind(access.world.id,id(game)).first())fail('Вкажи доступну прив’язану пригоду.',403);
 if(request.method==='GET'){const p=await policy(ctx,{...access,game}),rows=(await ctx.db.prepare('SELECT place_id,state,revision,updated_at FROM world_exploration WHERE world_id=? AND game_id=?').bind(access.world.id,game).all()).results;return json({context:{kind:'game',id:game},places:rows.filter(row=>p.place(row.place_id)&CAP.marker)});}
 if(request.method==='PUT'){if(!access.owner&&!ctx.members.some(m=>m.game_id===game&&m.role==='keeper'))fail('Стан дослідження змінює ведучий.',403);if(access.world.archived)fail('Світ архівований.',409);const a=await body(request);keys(a,['place_id','state','revision']);await entity(ctx,access,'place',a.place_id);if(!['unknown','discovered','visited'].includes(a.state))fail('Невідомий стан дослідження.');integer(a.revision,0,Number.MAX_SAFE_INTEGER);let result;if(a.revision===0)result=await ctx.db.prepare('INSERT INTO world_exploration(world_id,game_id,place_id,state,updated_at) VALUES(?,?,?,?,?)').bind(access.world.id,game,a.place_id,a.state,now()).run();else result=await ctx.db.prepare('UPDATE world_exploration SET state=?,revision=revision+1,updated_at=? WHERE world_id=? AND game_id=? AND place_id=? AND revision=?').bind(a.state,now(),access.world.id,game,a.place_id,a.revision).run();changed(result);return json({context:{kind:'game',id:game},revision:a.revision+1});}
 fail('Метод недоступний.',405);
}
export async function publicSearch(ctx,access,url){
 const q=string(url.searchParams.get('q')||'',150),p=await policy(ctx,access),places=(await ctx.db.prepare('SELECT id,world_id,parent_id,type,title,summary,substr(description,1,500) AS description,atmosphere,sort_order FROM world_places WHERE world_id=? ORDER BY id LIMIT 2000').bind(access.world.id).all()).results,result=[];
 for(const row of places){const mask=p.place(row.id);if(!(mask&CAP.marker))continue;const visible=(mask&CAP.name?row.title:'')+' '+(mask&CAP.description?row.summary+' '+row.description:'');if(visible.toLocaleLowerCase().includes(q.toLocaleLowerCase()))result.push({type:'place',...(await placeProjection(ctx,access,row))});if(result.length>=100)break;}
 const materials=(await ctx.db.prepare('SELECT id,title,substr(body,1,500) AS body,parent_id,audience,targets FROM world_library_cards WHERE world_id=? ORDER BY id LIMIT 2000').bind(access.world.id).all()).results;
 for(const row of materials){const mask=p.material(row.id);if(!(mask&CAP.material))continue;const visible=(mask&CAP.name?row.title:'')+' '+row.body;if(visible.toLocaleLowerCase().includes(q.toLocaleLowerCase()))result.push({type:'material',id:row.id,...(mask&CAP.name?{title:row.title}:{}),excerpt:row.body.slice(0,180)});if(result.length>=100)break;}return result.slice(0,100);
}
export async function publicExport(ctx,access,url){
 const p=await policy(ctx,access),page=integer(Number(url.searchParams.get('page')||0),0,10000),size=25;
 const ids=(await ctx.db.prepare('SELECT id FROM world_places WHERE world_id=? ORDER BY id').bind(access.world.id).all()).results.filter(row=>p.place(row.id)&CAP.marker),selected=ids.slice(page*size,(page+1)*size),places=[];
 const rows=selected.length?(await ctx.db.prepare('SELECT * FROM world_places WHERE world_id=? AND id IN (SELECT value FROM json_each(?)) ORDER BY id').bind(access.world.id,JSON.stringify(selected.map(r=>r.id))).all()).results:[];
 for(const row of rows){const projected=await placeProjection(ctx,access,row);delete projected.write_token;places.push(projected);}
 const mids=(await ctx.db.prepare('SELECT id FROM world_library_cards WHERE world_id=? ORDER BY id').bind(access.world.id).all()).results.filter(row=>p.material(row.id)&CAP.material),chosen=mids.slice(page*size,(page+1)*size),materials=[];
 for(const row of chosen.length?(await ctx.db.prepare('SELECT id,title,body,parent_id FROM world_library_cards WHERE world_id=? AND id IN (SELECT value FROM json_each(?)) ORDER BY id').bind(access.world.id,JSON.stringify(chosen.map(r=>r.id))).all()).results:[]){const mask=p.material(row.id);materials.push({id:row.id,parent_id:row.parent_id,...(mask&CAP.name?{title:row.title}:{}),body:row.body});}
 const routes=await routeRows(ctx,access,page,size);
 return {world:{id:access.world.id,...(p.root&CAP.name?{title:access.world.title}:{}),...(p.root&CAP.description?{summary:access.world.summary}: {})},context:access.game?{kind:'game',id:access.game}:null,places,materials,routes:routes.routes,page,hasMore:ids.length>(page+1)*size||mids.length>(page+1)*size||routes.hasMore};
}
