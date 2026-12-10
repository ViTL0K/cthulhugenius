/* Shared evidence on an active room scene; image bytes are fetched separately. */
const schemas=new WeakMap(),fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export async function ensureEvidence(db){
 if(!schemas.has(db))schemas.set(db,db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS evidence_objects(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',image TEXT NOT NULL DEFAULT '',image_revision INTEGER NOT NULL DEFAULT 1,x REAL NOT NULL,y REAL NOT NULL,w REAL NOT NULL,h REAL NOT NULL,z INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL)"),
  db.prepare('CREATE INDEX IF NOT EXISTS evidence_scene ON evidence_objects(game_id,scene_id)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_links(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,from_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,to_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,created_by TEXT NOT NULL,UNIQUE(game_id,scene_id,from_id,to_id))')
 ]).catch(error=>{schemas.delete(db);throw error;}));await schemas.get(db);
}
const columns="id,scene_id,kind,title,body,image_revision,CASE WHEN image<>'' THEN 1 ELSE 0 END AS has_image,x,y,w,h,z,revision,created_by";
export async function evidenceSnapshot(db,game,scene){
 const objects=(await db.prepare('SELECT '+columns+' FROM evidence_objects WHERE game_id=? AND scene_id=? ORDER BY z,id').bind(game,scene).all()).results;
 const links=(await db.prepare('SELECT id,from_id,to_id FROM evidence_links WHERE game_id=? AND scene_id=? ORDER BY id').bind(game,scene).all()).results;return {objects,links};
}
export const evidenceSceneCleanup=(db,game,scene)=>db.prepare('DELETE FROM evidence_objects WHERE game_id=? AND scene_id=? AND NOT EXISTS(SELECT 1 FROM tabletop_scenes WHERE game_id=? AND id=?)').bind(game,scene,game,scene);
function geometry(a){if(![a.x,a.y,a.w,a.h].every(v=>typeof v==='number'&&Number.isFinite(v))||a.x<0||a.y<0||a.w<.06||a.h<.05||a.w>1||a.h>1||a.x+a.w>1.000001||a.y+a.h>1.000001)fail('Перевір розміри та позицію доказу.');if(!Number.isSafeInteger(a.z??0)||(a.z??0)<0)fail('Перевір порядок карток.');}
function content(a){if(!['image','note'].includes(a.kind)||typeof a.title!=='string'||!a.title.trim()||a.title.length>100||typeof a.body!=='string'||a.body.length>12000||typeof a.image!=='string'||a.image.length>550000||a.image&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(a.image))fail('Перевір назву, текст і зображення доказу.');if(a.kind==='image'&&!a.image)fail('Додай зображення доказу.');}
export async function evidenceRpc(ctx,name,a,room,keeper){
 const db=ctx.db,game=a.target_game,scene=a.scene_id;if(scene!==room.active_scene)fail('Сцена змінилася. Онови стіл.',409);
 const row=a.id?await db.prepare('SELECT * FROM evidence_objects WHERE game_id=? AND scene_id=? AND id=?').bind(game,scene,a.id).first():null;
 if(name==='get_evidence_image'){if(!row)fail('Доказ не знайдено.',404);return {image:row.image,image_revision:row.image_revision};}
 if(name==='add_evidence_object'){
  geometry(a);content(a);const count=await db.prepare('SELECT COUNT(*) AS n FROM evidence_objects WHERE game_id=? AND scene_id=?').bind(game,scene).first();if(count.n>=40)fail('На сцені вже є 40 доказів.');
  const id=crypto.randomUUID();await db.prepare('INSERT INTO evidence_objects(id,game_id,scene_id,kind,title,body,image,x,y,w,h,z,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,game,scene,a.kind,a.title.trim(),a.body,a.kind==='note'?'':a.image,a.x,a.y,a.w,a.h,a.z??0,ctx.user.id).run();return {id};
 }
 if(name==='add_evidence_link'){
  if(typeof a.from_id!=='string'||typeof a.to_id!=='string'||a.from_id===a.to_id)fail('Обери два різні докази.');const ids=[a.from_id,a.to_id].sort();
  const count=await db.prepare('SELECT COUNT(*) AS n FROM evidence_objects WHERE game_id=? AND scene_id=? AND id IN (?,?)').bind(game,scene,...ids).first();if(count.n!==2)fail('Доказ не знайдено.',404);
  const previous=await db.prepare('SELECT id FROM evidence_links WHERE game_id=? AND scene_id=? AND from_id=? AND to_id=?').bind(game,scene,...ids).first();if(previous)return {id:previous.id};
  const id=crypto.randomUUID();await db.prepare('INSERT INTO evidence_links(id,game_id,scene_id,from_id,to_id,created_by) VALUES(?,?,?,?,?,?) ON CONFLICT(game_id,scene_id,from_id,to_id) DO NOTHING').bind(id,game,scene,...ids,ctx.user.id).run();return {id};
 }
 if(name==='remove_evidence_link'){const result=await db.prepare('DELETE FROM evidence_links WHERE game_id=? AND scene_id=? AND id=?').bind(game,scene,a.id||'').run();if(!result.meta.changes)fail('Зв’язок уже видалено.',404);return {ok:true};}
 if(!row)fail('Доказ не знайдено.',404);if(!Number.isSafeInteger(a.revision)||row.revision!==a.revision)fail('Доказ уже змінено. Онови дошку.',409);
 let result;
 if(name==='move_evidence_object'){geometry(a);result=await db.prepare('UPDATE evidence_objects SET x=?,y=?,w=?,h=?,z=?,revision=revision+1 WHERE id=? AND game_id=? AND scene_id=? AND revision=?').bind(a.x,a.y,a.w,a.h,a.z??row.z,row.id,game,scene,a.revision).run();}
 else{
  if(!keeper&&row.created_by!==ctx.user.id)fail('Редагувати або видаляти доказ може його автор чи ведучий.',403);
  if(name==='remove_evidence_object')result=await db.prepare('DELETE FROM evidence_objects WHERE id=? AND game_id=? AND scene_id=? AND revision=?').bind(row.id,game,scene,a.revision).run();
  else if(name==='edit_evidence_object'){content(a);result=await db.prepare('UPDATE evidence_objects SET kind=?,title=?,body=?,image=?,image_revision=image_revision+1,revision=revision+1 WHERE id=? AND game_id=? AND scene_id=? AND revision=?').bind(a.kind,a.title.trim(),a.body,a.kind==='note'?'':a.image,row.id,game,scene,a.revision).run();}
  else fail('Невідома дія з доказом.');
 }
 if(!result.meta.changes)fail('Доказ уже змінено. Онови дошку.',409);return {ok:true};
}
