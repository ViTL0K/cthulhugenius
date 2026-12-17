import {ensureCollaboration} from './collaboration-schema.mjs';
import {materialPermissions,staffPermission} from './collaboration-access.mjs';
import {ensureMaterialLibrary,mayReadMaterial,getCard} from './material-library.mjs';
/* Shared evidence on an active room scene; image bytes are fetched separately. */
const schemas=new WeakMap(),fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export async function ensureEvidence(db){
 await ensureMaterialLibrary(db);
 if(!schemas.has(db))schemas.set(db,db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS evidence_objects(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',image TEXT NOT NULL DEFAULT '',image_revision INTEGER NOT NULL DEFAULT 1,x REAL NOT NULL,y REAL NOT NULL,w REAL NOT NULL,h REAL NOT NULL,z INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL)"),
  db.prepare('CREATE INDEX IF NOT EXISTS evidence_scene ON evidence_objects(game_id,scene_id)'),
  db.prepare("CREATE TABLE IF NOT EXISTS evidence_style(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,locked INTEGER NOT NULL DEFAULT 0,color TEXT NOT NULL DEFAULT 'default')"),
  db.prepare("CREATE TABLE IF NOT EXISTS evidence_card_media(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,image TEXT NOT NULL DEFAULT '',darkness REAL NOT NULL DEFAULT .45,mode TEXT NOT NULL DEFAULT 'background',revision INTEGER NOT NULL DEFAULT 1)"),
  db.prepare("CREATE TABLE IF NOT EXISTS evidence_link_style(link_id TEXT PRIMARY KEY REFERENCES evidence_links(id) ON DELETE CASCADE,color TEXT NOT NULL DEFAULT '#b95466',model TEXT NOT NULL DEFAULT 'bezier',dashed INTEGER NOT NULL DEFAULT 0,arrows TEXT NOT NULL DEFAULT 'none',label TEXT NOT NULL DEFAULT '',reverse INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1)"),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_files(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,path TEXT NOT NULL,name TEXT NOT NULL,type TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_attachments(child_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,parent_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,x REAL NOT NULL,y REAL NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_materials(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,card_id TEXT NOT NULL REFERENCES room_material_cards(id) ON DELETE CASCADE)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_material_shares(object_id TEXT PRIMARY KEY REFERENCES evidence_objects(id) ON DELETE CASCADE,visible INTEGER NOT NULL DEFAULT 0)'),
  db.prepare('CREATE TABLE IF NOT EXISTS evidence_links(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,from_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,to_id TEXT NOT NULL REFERENCES evidence_objects(id) ON DELETE CASCADE,created_by TEXT NOT NULL,UNIQUE(game_id,scene_id,from_id,to_id))')
 ]).catch(error=>{schemas.delete(db);throw error;}));await schemas.get(db);
}
const columns="id,scene_id,kind,title,body,image_revision,CASE WHEN image<>'' THEN 1 ELSE 0 END AS has_image,x,y,w,h,z,revision,created_by";
async function materialAccess(ctx,game,keeper){const rows=(await ctx.db.prepare('SELECT id,parent_id,kind,title,audience,targets FROM room_material_cards WHERE game_id=?').bind(game).all()).results;const map=new Map(rows.map(row=>[row.id,row]));const membership=ctx.members?.find(m=>m.game_id===game);if(membership?.shared||ctx.role==='admin'&&!(ctx.nativeMembers||ctx.members)?.some(m=>m.game_id===game&&m.role==='keeper'))map.staffPermissions=await materialPermissions(ctx,'room_material',game);return id=>map.has(id)&&mayReadMaterial(map,map.get(id),ctx.user.id,keeper);}
export async function evidenceSnapshot(ctx,game,scene,keeper){
 await ensureCollaboration(ctx.db);const db=ctx.db,allowed=await materialAccess(ctx,game,keeper);
 const objects=(await db.prepare('SELECT '+columns+' FROM evidence_objects WHERE game_id=? AND scene_id=? ORDER BY z,id').bind(game,scene).all()).results;
 const materials=(await db.prepare('SELECT m.object_id,m.card_id,c.game_id AS source_game,c.title AS material_title,c.body AS material_body,c.revision AS material_revision,c.cover_thumb,s.visible,o.created_by,gm.user_id AS source_keeper,ps.source_game AS preserved_source FROM evidence_materials m JOIN room_material_cards c ON c.id=m.card_id JOIN evidence_objects o ON o.id=m.object_id LEFT JOIN evidence_material_shares s ON s.object_id=o.id LEFT JOIN game_members gm ON gm.game_id=c.game_id AND gm.user_id=o.created_by AND gm.role=\'keeper\' LEFT JOIN staff_evidence_sources ps ON ps.object_id=o.id AND ps.source_game=c.game_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;
 const permitted=new Map();for(const m of materials){const sourceKeeper=m.source_game===game||!!m.source_keeper||!!m.preserved_source;let permittedSource=true;if(m.source_game!==game&&ctx.members?.some(x=>x.game_id===game&&x.shared)){const sourceRights=await materialPermissions(ctx,'room_material',m.source_game);permittedSource=!!sourceRights.get(m.card_id)?.read;}if(m.source_game===game?allowed(m.card_id):sourceKeeper&&permittedSource&&(keeper||m.visible===1))permitted.set(m.object_id,m);}
 const visible=objects.filter(row=>row.kind!=='material'||permitted.has(row.id)).map(row=>{const m=permitted.get(row.id);return {...row,...(m?{material_id:m.card_id,title:m.material_title,body:m.material_body.slice(0,240),material_thumb:m.cover_thumb,has_image:0,material_revision:m.material_revision,material_shared:m.visible===1}:{} )};});
 const attachments=(await db.prepare('SELECT a.child_id,a.parent_id,a.x,a.y FROM evidence_attachments a JOIN evidence_objects o ON o.id=a.child_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;const readable=new Set(visible.map(row=>row.id));for(const attachment of attachments)if(!readable.has(attachment.parent_id))readable.delete(attachment.child_id);const filtered=visible.filter(row=>readable.has(row.id));
 const style=(await db.prepare('SELECT s.object_id,s.locked,s.color FROM evidence_style s JOIN evidence_objects o ON o.id=s.object_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;const files=(await db.prepare('SELECT f.object_id,f.path,f.name,f.type FROM evidence_files f JOIN evidence_objects o ON o.id=f.object_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;for(const object of filtered){const look=style.find(s=>s.object_id===object.id);object.locked=look?.locked===1;object.color=look?.color||'default';const file=files.find(f=>f.object_id===object.id);if(file){object.file_path=file.path;object.file_name=file.name;object.file_type=file.type;}}
 const media=(await db.prepare('SELECT m.object_id,m.darkness,m.mode,m.revision,CASE WHEN m.image<>\'\' THEN 1 ELSE 0 END AS has_background FROM evidence_card_media m JOIN evidence_objects o ON o.id=m.object_id WHERE o.game_id=? AND o.scene_id=?').bind(game,scene).all()).results;for(const o of filtered){const m=media.find(m=>m.object_id===o.id);if(m){o.has_background=m.has_background;o.background_revision=m.revision;o.background_darkness=m.darkness;o.background_mode=m.mode;}}
 const ids=new Set(filtered.map(row=>row.id));const links=(await db.prepare('SELECT l.id,l.from_id,l.to_id,COALESCE(s.color,\'#b95466\') AS color,COALESCE(s.model,\'bezier\') AS model,COALESCE(s.dashed,0) AS dashed,COALESCE(s.arrows,\'none\') AS arrows,COALESCE(s.label,\'\') AS label,COALESCE(s.reverse,0) AS reverse,COALESCE(s.revision,0) AS revision FROM evidence_links l LEFT JOIN evidence_link_style s ON s.link_id=l.id WHERE l.game_id=? AND l.scene_id=? ORDER BY l.id').bind(game,scene).all()).results.filter(link=>ids.has(link.from_id)&&ids.has(link.to_id));return {objects:filtered,links,attachments:attachments.filter(a=>ids.has(a.child_id)&&ids.has(a.parent_id))};
}
export const evidenceSceneCleanup=(db,game,scene)=>db.prepare('DELETE FROM evidence_objects WHERE game_id=? AND scene_id=? AND NOT EXISTS(SELECT 1 FROM tabletop_scenes WHERE game_id=? AND id=?)').bind(game,scene,game,scene);
function geometry(a,min=-1,max=2){if(![a.x,a.y,a.w,a.h].every(v=>typeof v==='number'&&Number.isFinite(v))||a.x<min||a.y<min||a.w<.06||a.h<.05||a.w>max-min||a.h>max-min||a.x+a.w>max+.000001||a.y+a.h>max+.000001)fail('Перевір розміри та позицію доказу.');if(!Number.isSafeInteger(a.z??0)||(a.z??0)<0)fail('Перевір порядок карток.');}
function content(a){if(!['image','note','card','sector'].includes(a.kind)||typeof a.title!=='string'||!a.title.trim()||a.title.length>100||typeof a.body!=='string'||a.body.length>12000||typeof a.image!=='string'||a.image.length>550000||a.image&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(a.image))fail('Перевір назву, текст і зображення доказу.');if(a.kind==='image'&&!a.image)fail('Додай зображення доказу.');}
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
 if(name==='get_evidence_background'){if(!row)fail('Картка недоступна.',404);const look=await db.prepare('SELECT image,revision FROM evidence_card_media WHERE object_id=?').bind(row.id).first();return {image:look?.image||'',revision:look?.revision||0};}
 if(name==='move_evidence_sector')return moveSector(ctx,a,row,game,scene,keeper,min,max);
 if(name==='set_evidence_background'){
  if(!row||!keeper&&row.created_by!==ctx.user.id)fail('Картка недоступна.',403);if(typeof a.image!=='string'||a.image.length>550000||a.image&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(a.image)||typeof a.darkness!=='number'||!Number.isFinite(a.darkness)||a.darkness<0||a.darkness>.85||!['background','photo'].includes(a.mode))fail('Перевір фон картки.');
  await db.prepare('INSERT INTO evidence_card_media(object_id,image,darkness,mode) VALUES(?,?,?,?) ON CONFLICT(object_id) DO UPDATE SET image=excluded.image,darkness=excluded.darkness,mode=excluded.mode,revision=evidence_card_media.revision+1').bind(row.id,a.image,a.darkness,a.mode).run();return {ok:true};
 }
 if(name==='get_evidence_image'){if(!row)fail('Доказ не знайдено.',404);return {image:row.image,image_revision:row.image_revision};}
 if(name==='add_evidence_object'){
  geometry(a,min,max);let material=null;if(a.kind==='file'){const record=await db.prepare("SELECT data FROM migration_records WHERE table_name='files' AND record_id=? AND game_id=?").bind(a.file_path||'',game).first();const file=record&&JSON.parse(record.data);if(!file||file.scene_id!==scene||!keeper&&file.uploaded_by!==ctx.user.id)fail('Файл недоступний.',404);material={title:file.name||'Файл',file};}else if(a.kind==='material'){material=await pinTarget(ctx,game,a.material_id,keeper,allowed);}else content(a);const count=await db.prepare('SELECT COUNT(*) AS n FROM evidence_objects WHERE game_id=? AND scene_id=?').bind(game,scene).first();if(count.n>=40)fail('На сцені вже є 40 доказів.');
  const id=crypto.randomUUID();const insert=db.prepare('INSERT INTO evidence_objects(id,game_id,scene_id,kind,title,body,image,x,y,w,h,z,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,game,scene,a.kind,material?.title||a.title.trim(),material?'':a.body,a.kind==='image'?a.image:'',a.x,a.y,a.w,a.h,a.z??0,ctx.user.id);await db.batch([insert,...(material?.file?[db.prepare('INSERT INTO evidence_files(object_id,path,name,type) VALUES(?,?,?,?)').bind(id,a.file_path,material.file.name,material.file.type)]:material?[db.prepare('INSERT INTO evidence_materials(object_id,card_id) VALUES(?,?)').bind(id,material.id),db.prepare('INSERT INTO evidence_material_shares(object_id,visible) VALUES(?,?)').bind(id,keeper&&a.share_to_players===true?1:0)]:[])]);return {id};
 }
 if(name==='add_evidence_link'){
  if(typeof a.from_id!=='string'||typeof a.to_id!=='string'||a.from_id===a.to_id)fail('Обери два різні докази.');const ids=[a.from_id,a.to_id].sort();
  const count=await db.prepare('SELECT COUNT(*) AS n FROM evidence_objects WHERE game_id=? AND scene_id=? AND id IN (?,?)').bind(game,scene,...ids).first();if(count.n!==2)fail('Доказ не знайдено.',404);const snapshot=await evidenceSnapshot(ctx,game,scene,keeper);if(!ids.every(id=>snapshot.objects.some(o=>o.id===id)))fail('Доказ не знайдено.',404);
  const previous=await db.prepare('SELECT id FROM evidence_links WHERE game_id=? AND scene_id=? AND from_id=? AND to_id=?').bind(game,scene,...ids).first();if(previous)return {id:previous.id};
  const id=crypto.randomUUID();await db.batch([db.prepare('INSERT INTO evidence_links(id,game_id,scene_id,from_id,to_id,created_by) VALUES(?,?,?,?,?,?) ON CONFLICT(game_id,scene_id,from_id,to_id) DO NOTHING').bind(id,game,scene,...ids,ctx.user.id),db.prepare('INSERT INTO evidence_link_style(link_id,reverse) SELECT ?,? WHERE EXISTS(SELECT 1 FROM evidence_links WHERE id=?)').bind(id,Number(a.from_id!==ids[0]),id)]);return {id};
 }
 if(name==='set_evidence_link_style'){
  const snapshot=await evidenceSnapshot(ctx,game,scene,keeper),link=snapshot.links.find(l=>l.id===a.id);if(!link)fail('Зв’язок недоступний.',404);
  if(!/^#[0-9a-f]{6}$/i.test(a.color||'')||!['bezier','orthogonal','straight'].includes(a.model)||typeof a.dashed!=='boolean'||!['none','forward','both'].includes(a.arrows)||typeof a.label!=='string'||a.label.length>30||typeof a.reverse!=='boolean')fail('Перевір налаштування зв’язку.');if(a.revision!==link.revision)fail('Зв’язок уже змінено.',409);
  const result=await db.prepare('INSERT INTO evidence_link_style(link_id,color,model,dashed,arrows,label,reverse,revision) VALUES(?,?,?,?,?,?,?,1) ON CONFLICT(link_id) DO UPDATE SET color=excluded.color,model=excluded.model,dashed=excluded.dashed,arrows=excluded.arrows,label=excluded.label,reverse=excluded.reverse,revision=evidence_link_style.revision+1 WHERE evidence_link_style.revision=?').bind(a.id,a.color,a.model,Number(a.dashed),a.arrows,a.label,Number(a.reverse),a.revision).run();if(!result.meta.changes)fail('Зв’язок уже змінено.',409);return {revision:link.revision+1};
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
  else if(name==='edit_evidence_object'){content(a);result=await db.prepare('UPDATE evidence_objects SET kind=?,title=?,body=?,image=?,image_revision=image_revision+1,revision=revision+1 WHERE id=? AND game_id=? AND scene_id=? AND revision=?').bind(a.kind,a.title.trim(),a.body,a.kind==='image'?a.image:'',row.id,game,scene,a.revision).run();}
  else fail('Невідома дія з доказом.');
 }
 if(!result.meta.changes)fail('Доказ уже змінено. Онови дошку.',409);return {ok:true};
}

async function pinTarget(ctx,game,id,keeper,allowed){
 const material=await ctx.db.prepare('SELECT id,game_id,title FROM room_material_cards WHERE id=?').bind(id||'').first();if(!material)fail('Матеріал недоступний.',404);
 if(material.game_id===game){if(!allowed(id))fail('Матеріал недоступний.',404);}
 else {if(!keeper||!ctx.members.some(m=>m.game_id===material.game_id&&m.role==='keeper'))fail('Матеріал іншої пригоди недоступний.',403);const membership=ctx.members.find(m=>m.game_id===material.game_id);if(membership.shared&&!(await materialPermissions(ctx,'room_material',material.game_id)).get(id)?.read)fail('Матеріал недоступний.',404);}
 return material;
}
export async function readEvidenceMaterial(ctx,game,id,keeper){
 await ensureEvidence(ctx.db);const row=await ctx.db.prepare('SELECT o.scene_id,m.card_id,c.game_id AS source_game FROM evidence_objects o JOIN evidence_materials m ON m.object_id=o.id JOIN room_material_cards c ON c.id=m.card_id WHERE o.game_id=? AND o.id=?').bind(game,id).first();
 if(!row)fail('Матеріал недоступний.',404);const active=await ctx.db.prepare('SELECT active_scene FROM tabletop_rooms WHERE game_id=?').bind(game).first();if((active?.active_scene||'room-map')!==row.scene_id)fail('Сцена змінилася.',404);
 const snapshot=await evidenceSnapshot(ctx,game,row.scene_id,keeper);if(!snapshot.objects.some(o=>o.id===id))fail('Матеріал недоступний.',404);return getCard(ctx.db,row.source_game,row.card_id);
}

async function moveSector(ctx,a,row,game,scene,keeper,min,max){
 if(!row||row.kind!=='sector')fail('Сектор не знайдено.',404);if(![a.dx,a.dy].every(n=>typeof n==='number'&&Number.isFinite(n)))fail('Перевір переміщення сектора.');
 const snapshot=await evidenceSnapshot(ctx,game,scene,keeper),sector=snapshot.objects.find(o=>o.id===row.id);if(!sector||sector.locked)fail('Сектор зафіксовано.',409);
 const members=snapshot.objects.filter(o=>o.id===row.id||o.kind!=='sector'&&!o.locked&&o.x>=row.x-1e-9&&o.y>=row.y-1e-9&&o.x+o.w<=row.x+row.w+1e-9&&o.y+o.h<=row.y+row.h+1e-9);
 if(!Array.isArray(a.members)||a.members.length!==members.length||!members.every(m=>a.members.some(r=>r.id===m.id&&r.revision===m.revision)))fail('Склад сектора змінився. Повтори переміщення.',409);
 for(const m of members)geometry({...m,x:m.x+a.dx,y:m.y+a.dy},min,max);
 const membersJson=JSON.stringify(members.map(m=>({id:m.id,revision:m.revision}))),ids='SELECT json_extract(value,\'$.id\') FROM json_each(?)';
 const result=await ctx.db.prepare('UPDATE evidence_objects SET x=x+?,y=y+?,revision=revision+1 WHERE game_id=? AND scene_id=? AND id IN ('+ids+') AND (SELECT COUNT(*) FROM evidence_objects o JOIN json_each(?) j ON o.id=json_extract(j.value,\'$.id\') AND o.revision=json_extract(j.value,\'$.revision\'))=? AND NOT EXISTS(SELECT 1 FROM evidence_style WHERE locked=1 AND object_id IN ('+ids+'))').bind(a.dx,a.dy,game,scene,membersJson,membersJson,members.length,membersJson).run();if(result.meta.changes!==members.length)fail('Сектор уже змінено.',409);return {ok:true,moved:members.length};

}
