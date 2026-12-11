import {ensureMaterialLibrary,mayReadMaterial,getCard} from './material-library.mjs';
/* Shared evidence on an active room scene; image bytes are fetched separately. */
const schemas=new WeakMap(),fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export async function ensureEvidence(db){
 await ensureMaterialLibrary(db);
 if(!schemas.has(db))schemas.set(db,db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS evidence_objects(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',image TEXT NOT NULL DEFAULT '',image_revision INTEGER NOT NULL DEFAULT 1,x REAL NOT NULL,y REAL NOT NULL,w REAL NOT NULL,h REAL NOT NULL,z INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL)"),
  db.prepare('CREATE INDEX IF NOT EXISTS evidence_scene ON evidence_objects(game_id,scene_id)'),
  db.prepare("CREATE TABLE IF NOT EXISTS evidence_style(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,locked INTEGER NOT NULL DEFAULT 0,color TEXT NOT NULL DEFAULT 'default')"),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_files(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,path TEXT NOT NULL,name TEXT NOT NULL,type TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_attachments(child_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,parent_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,x REAL NOT NULL,y REAL NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_materials(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,card_id TEXT NOT NULL REFERENCES room_material_cards(id) ON DELETE CASCADE)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_material_shares(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,visible INTEGER NOT NULL DEFAULT 0)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_links(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,from_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,to_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,created_by TEXT NOT NULL,UNIQUE(game_id,scene_id,from_id,to_id))')
 ]).catch(error=>{schemas.delete(db);throw error;}));await schemas.get(db);
}
const columns="id,scene_id,kind,title,body,image_revision,CASE WHEN image<>'' THEN 1 ELSE 0 END AS has_image,x,y,w,h,z,revision,created_by";
async function materialAccess(ctx,game,keeper){const rows=(await ctx.db.prepare('SELECT id,parent_id,kind,title,audience,targets FROM room_material_cards WHERE game_id=?').bind(game).all()).results;const map=new Map(rows.map(row=>[row.id,row]));return id=>map.has(id)&&mayReadMaterial(map,map.get(id),ctx.user.id,keeper);}
export async function evidenceSnapshot(ctx,game,scene,keeper){
 const db=ctx.db,allowed=await materialAccess(ctx,game,keeper);
 const objects=(await db.prepare('SELECT '+columns+' FROM evidence_objects WHERE game_id=? AND scene_id=? ORDER BY z,id').bind(game,scene).all()).results;
 const materials=(await db.prepare('SELECT m.object_id,m.card_id,c.game_id AS source_game,c.title AS material_title,c.body AS material_body,c.revision AS material_revision,c.cover_thumb,s.visible,o.created_by,gm.user_id AS source_keeper FROM evidence_materials m JOIN room_material_cards c ON c.id=m.card_id JOIN evidence_objects o ON o.id=m.object_id LEFT JOIN evidence_material_shares s ON s.object_id=o.id LEFT JOIN game_members gm ON gm.game_id=c.game_id AND gm.user_id=o.created_by AND gm.role=\'keeper\' WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;
 const permitted=new Map();for(const m of materials){const sourceKeeper=m.source_game===game||!!m.source_keeper;if(m.source_game===game?allowed(m.card_id):sourceKeeper&&(keeper||m.visible===1))permitted.set(m.object_id,m);}
 const visible=objects.filter(row=>row.kind!=='material'||permitted.has(row.id)).map(row=>{const m=permitted.get(row.id);return {...row,...(m?{material_id:m.card_id,title:m.material_title,body:m.material_body.slice(0,240),material_thumb:m.cover_thumb,has_image:0,material_revision:m.material_revision,material_shared:m.visible===1}:{} )};});
 const attachments=(await db.prepare('SELECT a.child_id,a.parent_id,a.x,a.y FROM evidence_attachments a JOIN evidence_objects o ON o.id=a.child_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;const readable=new Set(visible.map(row=>row.id));for(const attachment of attachments)if(!readable.has(attachment.parent_id))readable.delete(attachment.child_id);const filtered=visible.filter(row=>readable.has(row.id));
 const style=(await db.prepare('SELECT s.object_id,s.locked,s.color FROM evidence_style s JOIN evidence_objects o ON o.id=s.object_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;const files=(await db.prepare('SELECT f.object_id,f.path,f.name,f.type FROM evidence_files f JOIN evidence_objects o ON o.id=f.object_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;for(const object of filtered){const look=style.find(s=>s.object_id===object.id);object.locked=look?.locked===1;object.color=look?.color||'default';const file=files.find(f=>f.object_id===object.id);if(file){object.file_path=file.path;object.file_name=file.name;object.file_type=file.type;}}
 const ids=new Set(filtered.map(row=>row.id));const links=(await db.prepare('SELECT id,from_id,to_id FROM evidence_links WHERE game_id=? AND scene_id=? ORDER BY id').bind(game,scene).all()).results.filter(link=>ids.has(link.from_id)&&ids.has(link.to_id));return {objects:filtered,links,attachments:attachments.filter(a=>ids.has(a.child_id)&&ids.has(a.parent_id))};
}
export const evidenceSceneCleanup=(db,game,scene)=>db.prepare('DELETE FROM evidence_objects WHERE game_id=? AND scene_id=? AND NOT EXISTS(SELECT 1 FROM tabletop_scenes WHERE game_id=? AND id=?)').bind(game,scene,game,scene);
function geometry(a,min=-1,max=2){if(![a.x,a.y,a.w,a.h].every(v=>typeof v==='number'&&Number.isFinite(v))||a.x<min||a.y<min||a.w<.06||a.h<.05||a.w>max-min||a.h>max-min||a.x+a.w>max+.000001||a.y+a.h>max+.000001)fail('Перевір розміри та позицію доказу.');if(!Number.isSafeInteger(a.z??0)||(a.z??0)<0)fail('Перевір порядок карток.');}
function content(a){if(!['image','note'].includes(a.kind)||typeof a.title!=='string'||!a.title.trim()||a.title.length>100||typeof a.body!=='string'||a.body.length>12000||typeof a.image!=='string'||a.image.length>550000||a.image&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(a.image))fail('Перевір назву, текст і зображення доказу.');if(a.kind==='image'&&!a.image)fail('Додай зображення доказу.');}
export async function evidenceRpc(ctx,name,a,room,keeper){
 const db=ctx.db,game=a.target_game,scene=a.scene_id;if(scene!==room.active_scene)fail('Сцена змінилася. Онови стіл.',409);
 const scale=(await db.prepare('SELECT scale FROM tabletop_canvas WHERE game_id=? AND scene_id=?').bind(game,scene).first())?.scale||5,min=(1-scale)/2,max=1-min,allowed=await materialAccess(ctx,game,keeper);
 const row=a.id?await db.prepare('SELECT * FROM evidence_objects WHERE game_id=? AND scene_id=? AND id=?').bind(game,scene,a.id).first():null;
 if(row?.kind==='material'){const snapshot=await evidenceSnapshot(ctx,game,scene,keeper);if(!snapshot.objects.some(o=>o.id===row.id))fail('Матеріал недоступний.',404);}
 if(name==='bind_evidence_material'){
  if(!row||!keeper&&row.created_by!==ctx.user.id)fail('Картка недоступна.',403);if(row.revision!==a.revision)fail('Картка змінилася.',409);
  const material=await pinTarget(ctx,game,a.material_id,keeper,allowed),guard='EXISTS(SELECT 1 FROM evidence_objects WHERE id=? AND revision=?)';
  const results=await db.batch([db.prepare('DELETE FROM evidence_files WHERE object_id=? AND '+guard).bind(row.id,row.id,a.revision),db.prepare('INSERT INTO evidence_materials(object_id,card_id) SELECT ?,? WHERE '+guard+' ON CONFLICT(object_id) DO UPDATE SET card_id=excluded.card_id').bind(row.id,material.id,row.id,a.revision),db.prepare('INSERT INTO evidence_material_shares(object_id,visible) SELECT ?,? WHERE '+guard+' ON CONFLICT(object_id) DO UPDATE SET visible=excluded.visible').bind(row.id,keeper&&a.share_to_players===true?1:0,row.id,a.revision),db.prepare("UPDATE evidence_objects SET kind='material',title=?,body='',image='',revision=revision+1 WHERE id=? AND revision=?").bind(material.title,row.id,a.revision)]);if(!results.at(-1).meta.changes)fail('Картка змінилася.',409);return {ok:true};

 }
 if(name==='attach_evidence_object'||name==='detach_evidence_object'){
  const visible=await evidenceSnapshot(ctx,game,scene,keeper);if(!row||!visible.objects.some(item=>item.id===row.id))fail('Доказ не знайдено.',404);
  if(name==='detach_evidence_object'){const attachment=await db.prepare('SELECT a.x,a.y,p.x AS px,p.y AS py,p.w,p.h FROM evidence_attachments a JOIN evidence_objects p ON p.id=a.parent_id WHERE a.child_id=?').bind(row.id).first();if(attachment)await db.batch([db.prepare('UPDATE evidence_objects SET x=?,y=?,revision=revision+1 WHERE id=?').bind(Math.max(min,Math.min(max-row.w,attachment.px+attachment.x*attachment.w)),Math.max(min,Math.min(max-row.h,attachment.py+attachment.y*attachment.h)),row.id),db.prepare('DELETE FROM evidence_attachments WHERE child_id=?').bind(row.id)]);return {ok:true};}
  if(row.id===a.parent_id||!visible.objects.some(item=>item.id===a.parent_id))fail('Обери іншу картку для прикріплення.');
  if(![a.x,a.y].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1))fail('Перевір місце прикріплення.');
  if(await db.prepare('SELECT child_id FROM evidence_attachments WHERE child_id=? OR parent_id=? LIMIT 1').bind(a.parent_id,row.id).first())fail('Вкладені прикріплення недоступні.');
  await db.prepare('INSERT INTO evidence_attachments(child_id,parent_id,x,y) VALUES(?,?,?,?) ON CONFLICT(child_id) DO UPDATE SET parent_id=excluded.parent_id,x=excluded.x,y=excluded.y').bind(row.id,a.parent_id,a.x,a.y).run();return {ok:true};
 }
 if(row&&await db.prepare('SELECT child_id FROM evidence_attachments WHERE child_id=?').bind(row.id).first()){const snapshot=await evidenceSnapshot(ctx,game,scene,keeper);if(!snapshot.objects.some(item=>item.id===row.id))fail('Доказ не знайдено.',404);}
 if(name==='get_evidence_image'){if(!row)fail('Доказ не знайдено.',404);return {image:row.image,image_revision:row.image_revision};}
 if(name==='add_evidence_object'){
  geometry(a,min,max);let material=null;if(a.kind==='file'){const record=await db.prepare("SELECT data FROM migration_records WHERE table_name='files' AND record_id=? AND game_id=?").bind(a.file_path||'',game).first();const file=record&&JSON.parse(record.data);if(!file||file.scene_id!==scene||!keeper&&file.uploaded_by!==ctx.user.id)fail('Файл недоступний.',404);material={title:file.name||'Файл',file};}else if(a.kind==='material'){material=await pinTarget(ctx,game,a.material_id,keeper,allowed);}else content(a);const count=await db.prepare('SELECT COUNT(*) AS n FROM evidence_objects WHERE game_id=? AND scene_id=?').bind(game,scene).first();if(count.n>=40)fail('На сцені вже є 40 доказів.');
  const id=crypto.randomUUID();const insert=db.prepare('INSERT INTO evidence_objects(id,game_id,scene_id,kind,title,body,image,x,y,w,h,z,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,game,scene,a.kind,material?.title||a.title.trim(),material?'':a.body,a.kind==='image'?a.image:'',a.x,a.y,a.w,a.h,a.z??0,ctx.user.id);await db.batch([insert,...(material?.file?[db.prepare('INSERT INTO evidence_files(object_id,path,name,type) VALUES(?,?,?,?)').bind(id,a.file_path,material.file.name,material.file.type)]:material?[db.prepare('INSERT INTO evidence_materials(object_id,card_id) VALUES(?,?)').bind(id,material.id),db.prepare('INSERT INTO evidence_material_shares(object_id,visible) VALUES(?,?)').bind(id,keeper&&a.share_to_players===true?1:0)]:[])]);return {id};
 }
 if(name==='add_evidence_link'){
  if(typeof a.from_id!=='string'||typeof a.to_id!=='string'||a.from_id===a.to_id)fail('Обери два різні докази.');const ids=[a.from_id,a.to_id].sort();
  const count=await db.prepare('SELECT COUNT(*) AS n FROM evidence_objects WHERE game_id=? AND scene_id=? AND id IN (?,?)').bind(game,scene,...ids).first();if(count.n!==2)fail('Доказ не знайдено.',404);const snapshot=await evidenceSnapshot(ctx,game,scene,keeper);if(!ids.every(id=>snapshot.objects.some(o=>o.id===id)))fail('Доказ не знайдено.',404);
  const previous=await db.prepare('SELECT id FROM evidence_links WHERE game_id=? AND scene_id=? AND from_id=? AND to_id=?').bind(game,scene,...ids).first();if(previous)return {id:previous.id};
  const id=crypto.randomUUID();await db.prepare('INSERT INTO evidence_links(id,game_id,scene_id,from_id,to_id,created_by) VALUES(?,?,?,?,?,?) ON CONFLICT(game_id,scene_id,from_id,to_id) DO NOTHING').bind(id,game,scene,...ids,ctx.user.id).run();return {id};
 }
 if(name==='remove_evidence_link'){const visible=await evidenceSnapshot(ctx,game,scene,keeper);if(!visible.links.some(link=>link.id===a.id))fail('Зв’язок уже видалено.',404);const result=await db.prepare('DELETE FROM evidence_links WHERE game_id=? AND scene_id=? AND id=?').bind(game,scene,a.id||'').run();if(!result.meta.changes)fail('Зв’язок уже видалено.',404);return {ok:true};}
 if(name==='set_evidence_style'){
  if(!row)fail('Доказ не знайдено.',404);if(!keeper&&row.created_by!==ctx.user.id)fail('Редагувати або видаляти доказ може його автор чи ведучий.',403);if(typeof a.locked!=='boolean'||!['default','sand','green','blue','red'].includes(a.color))fail('Перевір вигляд картки.');
  await db.prepare('INSERT INTO evidence_style(object_id,locked,color) VALUES(?,?,?) ON CONFLICT(object_id) DO UPDATE SET locked=excluded.locked,color=excluded.color').bind(row.id,Number(a.locked),a.color).run();return {ok:true};
 }
 if(!row)fail('Доказ не знайдено.',404);if(!Number.isSafeInteger(a.revision)||row.revision!==a.revision)fail('Доказ уже змінено. Онови дошку.',409);
 let result;
 if(name==='move_evidence_object'){if((await db.prepare('SELECT locked FROM evidence_style WHERE object_id=?').bind(row.id).first())?.locked)fail('Картку зафіксовано. Спочатку зніми фіксацію.',409);geometry(a,min,max);result=await db.prepare('UPDATE evidence_objects SET x=?,y=?,w=?,h=?,z=?,revision=revision+1 WHERE id=? AND game_id=? AND scene_id=? AND revision=?').bind(a.x,a.y,a.w,a.h,a.z??row.z,row.id,game,scene,a.revision).run();}
 else{
  if(!keeper&&row.created_by!==ctx.user.id)fail('Редагувати або видаляти доказ може його автор чи ведучий.',403);
  if(name==='remove_evidence_object')result=await db.prepare('DELETE FROM evidence_objects WHERE id=? AND game_id=? AND scene_id=? AND revision=?').bind(row.id,game,scene,a.revision).run();
  else if(name==='edit_evidence_object'){content(a);result=await db.prepare('UPDATE evidence_objects SET kind=?,title=?,body=?,image=?,image_revision=image_revision+1,revision=revision+1 WHERE id=? AND game_id=? AND scene_id=? AND revision=?').bind(a.kind,a.title.trim(),a.body,a.kind==='note'?'':a.image,row.id,game,scene,a.revision).run();}
  else fail('Невідома дія з доказом.');
 }
 if(!result.meta.changes)fail('Доказ уже змінено. Онови дошку.',409);return {ok:true};
}

async function pinTarget(ctx,game,id,keeper,allowed){
 const material=await ctx.db.prepare('SELECT id,game_id,title FROM room_material_cards WHERE id=?').bind(id||'').first();if(!material)fail('Матеріал недоступний.',404);
 if(material.game_id===game){if(!allowed(id))fail('Матеріал недоступний.',404);}
 else if(!keeper||!ctx.members.some(m=>m.game_id===material.game_id&&m.role==='keeper'))fail('Матеріал іншої пригоди недоступний.',403);
 return material;
}
export async function readEvidenceMaterial(ctx,game,id,keeper){
 await ensureEvidence(ctx.db);const row=await ctx.db.prepare('SELECT o.scene_id,m.card_id,c.game_id AS source_game FROM evidence_objects o JOIN evidence_materials m ON m.object_id=o.id JOIN room_material_cards c ON c.id=m.card_id WHERE o.game_id=? AND o.id=?').bind(game,id).first();
 if(!row)fail('Матеріал недоступний.',404);const active=await ctx.db.prepare('SELECT active_scene FROM tabletop_rooms WHERE game_id=?').bind(game).first();if((active?.active_scene||'room-map')!==row.scene_id)fail('Сцена змінилася.',404);
 const snapshot=await evidenceSnapshot(ctx,game,row.scene_id,keeper);if(!snapshot.objects.some(o=>o.id===id))fail('Матеріал недоступний.',404);return getCard(ctx.db,row.source_game,row.card_id);
}
