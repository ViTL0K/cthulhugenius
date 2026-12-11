import {ensureEvidence,evidenceSnapshot,evidenceRpc,evidenceSceneCleanup} from './evidence-board.mjs';
/* Separate VTT state; existing room, sheet, material and audio storage stays intact. */
const schemas=new WeakMap();
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
async function ensure(db){
 if(!schemas.has(db))schemas.set(db,db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS tabletop_scenes(id TEXT PRIMARY KEY,game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,title TEXT NOT NULL,image TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS tabletop_background(game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,image TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(game_id,scene_id))'),
  db.prepare('CREATE TABLE IF NOT EXISTS tabletop_canvas(game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,scale INTEGER NOT NULL DEFAULT 5,PRIMARY KEY(game_id,scene_id))'),
  db.prepare('CREATE INDEX IF NOT EXISTS tabletop_scene_room ON tabletop_scenes(game_id,created_at)'),
  db.prepare("CREATE TABLE IF NOT EXISTS tabletop_rooms(game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,active_scene TEXT NOT NULL DEFAULT 'room-map',revision INTEGER NOT NULL DEFAULT 1)"),
  db.prepare('CREATE TABLE IF NOT EXISTS tabletop_tokens(game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,scene_id TEXT NOT NULL,user_id TEXT NOT NULL,x REAL NOT NULL,y REAL NOT NULL,revision INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(game_id,scene_id,user_id),FOREIGN KEY(game_id,user_id) REFERENCES game_members(game_id,user_id) ON DELETE CASCADE)')
 ]).catch(error=>{schemas.delete(db);throw error;}));await schemas.get(db);
}
const table=async(db,game)=>(await db.prepare('SELECT * FROM tabletop_rooms WHERE game_id=?').bind(game).first())||{active_scene:'room-map',revision:0};
const bump=(db,game,active,changedOnly=false)=>db.prepare("INSERT INTO tabletop_rooms(game_id,active_scene) "+(changedOnly?'SELECT ?,? WHERE changes()>0':'VALUES(?,?)')+" ON CONFLICT(game_id) DO UPDATE SET active_scene=excluded.active_scene,revision=tabletop_rooms.revision+1").bind(game,active);
const rowData=async(db,type,game)=>{const row=await db.prepare('SELECT data FROM migration_records WHERE table_name=? AND game_id=? ORDER BY seq LIMIT 1').bind(type,game).first();return row?JSON.parse(row.data):null;};
async function scene(db,game,id){
 if(id==='room-map')return {id,title:'Ігровий стіл',image:'',revision:'workspace'};
 return db.prepare("SELECT id,title,'' AS image,revision FROM tabletop_scenes WHERE game_id=? AND id=?").bind(game,id).first();
}
async function participants(db,game){
 const members=(await db.prepare('SELECT user_id,display_name,role FROM game_members WHERE game_id=? ORDER BY joined_at,user_id').bind(game).all()).results;
 const sheets=(await db.prepare(`SELECT record_id,table_name,json_extract(data,'$.user_id') AS owner,json_extract(data,'$.assigned_user_id') AS assignee,
  COALESCE(json_extract(data,'$.sheet.Investigators_Name'),json_extract(data,'$.sheet.char_name'),json_extract(data,'$.character_name')) AS character_name,
  json_extract(data,'$.sheet.CurrentHP') AS hp,json_extract(data,'$.sheet.StartingHP') AS max_hp,
  json_extract(data,'$.sheet.CurrentSanity') AS sanity FROM migration_records
  WHERE game_id=? AND table_name IN ('game_character_sheets','investigator_sheets') AND (table_name<>'game_character_sheets' OR COALESCE(json_extract(data,'$.players_visible'),1)<>0)`).bind(game).all()).results;
 const value=v=>v===null||v===undefined||String(v).trim()===''?null:Number.isFinite(Number(v))?Number(v):null;
 return members.map(member=>{const sheet=sheets.find(s=>s.assignee===member.user_id)||sheets.find(s=>s.table_name==='investigator_sheets'&&s.owner===member.user_id);return {...member,prepared_sheet_id:sheet?.table_name==='game_character_sheets'?sheet.record_id:null,character_name:String(sheet?.character_name||'').slice(0,200),hp:value(sheet?.hp),max_hp:value(sheet?.max_hp),sanity:value(sheet?.sanity)};});
}
export async function tabletopRpc(ctx,name,args){
 const game=args.target_game,member=ctx.members.find(m=>m.game_id===game);if(!member)fail('Кімната недоступна.',403);
 const db=ctx.db,keeper=member.role==='keeper';await ensure(db);await ensureEvidence(db);const room=await table(db,game);
 if(['set_evidence_background','get_evidence_background','move_evidence_sector','set_evidence_link_style','bind_evidence_material','set_evidence_style','attach_evidence_object','detach_evidence_object','add_evidence_object','edit_evidence_object','move_evidence_object','remove_evidence_object','get_evidence_image','add_evidence_link','remove_evidence_link'].includes(name))return evidenceRpc(ctx,name,args,room,keeper);
 if(name==='set_tabletop_background'){
  if(!keeper)fail('Сценами керує ведучий.',403);if(!await scene(db,game,args.scene_id))fail('Сцену не знайдено.',404);if(typeof args.image!=='string'||args.image.length>950000||args.image&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(args.image))fail('Перевір зображення фону.');
  await db.prepare('INSERT INTO tabletop_background(game_id,scene_id,image) VALUES(?,?,?) ON CONFLICT(game_id,scene_id) DO UPDATE SET image=excluded.image,revision=tabletop_background.revision+1').bind(game,args.scene_id,args.image).run();return {ok:true};
 }
 if(name==='set_tabletop_canvas'){
  if(!keeper)fail('Сценами керує ведучий.',403);if(!await scene(db,game,args.scene_id))fail('Сцену не знайдено.',404);if(!Number.isInteger(args.scale)||args.scale<1||args.scale>10)fail('Розмір полотна: від 1 до 10.');
  await db.prepare('INSERT INTO tabletop_canvas(game_id,scene_id,scale) VALUES(?,?,?) ON CONFLICT(game_id,scene_id) DO UPDATE SET scale=excluded.scale').bind(game,args.scene_id,args.scale).run();return {ok:true};
 }
 if(name==='get_tabletop_state'){
  const active=await scene(db,game,room.active_scene)||await scene(db,game,'room-map');
  active.image='';active.canvas_scale=(await db.prepare('SELECT scale FROM tabletop_canvas WHERE game_id=? AND scene_id=?').bind(game,active.id).first())?.scale||5;
  const same=args.known_scene===active.id&&String(args.known_revision)===String(active.revision);if(same)delete active.image;
  const scenes=keeper?[{id:'room-map',title:'Ігровий стіл',revision:null},...(await db.prepare('SELECT id,title,revision FROM tabletop_scenes WHERE game_id=? ORDER BY created_at,id').bind(game).all()).results]:[{id:active.id,title:active.title,revision:active.revision}];
  const tokens=(await db.prepare('SELECT t.user_id,t.x,t.y,t.revision FROM tabletop_tokens t JOIN game_members m ON m.game_id=t.game_id AND m.user_id=t.user_id WHERE t.game_id=? AND t.scene_id=? ORDER BY t.user_id').bind(game,active.id).all()).results;
  const background=await db.prepare('SELECT image,revision FROM tabletop_background WHERE game_id=? AND scene_id=?').bind(game,active.id).first()||{image:'',revision:0};if(args.known_scene===active.id&&args.known_background===background.revision)delete background.image;
  return {scene:active,background,scenes,tokens,evidence:await evidenceSnapshot(ctx,game,active.id,keeper),participants:await participants(db,game),canEdit:keeper,revision:room.revision};
 }
 if(['save_tabletop_scene','activate_tabletop_scene','delete_tabletop_scene'].includes(name)){
  if(!keeper)fail('Сценами керує ведучий.',403);
  if(name==='activate_tabletop_scene'){
   if(!await scene(db,game,args.scene_id))fail('Сцену не знайдено.',404);await bump(db,game,args.scene_id).run();return {ok:true};
  }
  const id=args.scene_id,previous=id?await db.prepare('SELECT id,revision FROM tabletop_scenes WHERE game_id=? AND id=?').bind(game,id).first():null;
  if(id&&!previous)fail('Сцену не знайдено.',404);if(previous&&args.revision!==previous.revision)fail('Сцену вже змінено. Відкрий редактор знову.',409);
  if(name==='delete_tabletop_scene'){
   if(!previous)fail('Сцену не знайдено.',404);
   const changes=await db.batch([db.prepare('DELETE FROM tabletop_tokens WHERE game_id=? AND scene_id=? AND EXISTS(SELECT 1 FROM tabletop_scenes WHERE game_id=? AND id=? AND revision=?)').bind(game,id,game,id,args.revision),db.prepare('DELETE FROM tabletop_scenes WHERE game_id=? AND id=? AND revision=?').bind(game,id,args.revision),bump(db,game,room.active_scene===id?'room-map':room.active_scene,true),evidenceSceneCleanup(db,game,id)]);
   if(!changes[1].meta.changes)fail('Сцену вже змінено.',409);return {ok:true};
  }
  const title=String(args.title||'').trim(),image=args.image;
  if(!title||title.length>100||typeof image!=='string'||image.length>950000||image&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image))fail('Перевір назву та зображення сцени.');
  const next=id||crypto.randomUUID();
  if(!id){const count=await db.prepare('SELECT COUNT(*) AS n FROM tabletop_scenes WHERE game_id=?').bind(game).first();if(count.n>=30)fail('У кімнаті вже є 30 сцен.');}
  const save=previous?db.prepare('UPDATE tabletop_scenes SET title=?,image=?,revision=revision+1 WHERE game_id=? AND id=? AND revision=?').bind(title,image,game,id,args.revision):db.prepare('INSERT INTO tabletop_scenes(id,game_id,title,image,created_at) VALUES(?,?,?,?,?)').bind(next,game,title,image,new Date().toISOString());
  const changes=await db.batch([save,bump(db,game,args.activate===false?room.active_scene:next,true)]);if(!changes[0].meta.changes)fail('Сцену вже змінено.',409);return {id:next};
 }
 if(['move_tabletop_token','remove_tabletop_token'].includes(name)){
  const user=args.user_id||ctx.user.id;if(!keeper&&user!==ctx.user.id)fail('Можна рухати лише свою фішку.',403);
  if(!await db.prepare('SELECT user_id FROM game_members WHERE game_id=? AND user_id=?').bind(game,user).first())fail('Учасника не знайдено.',404);
  if(args.scene_id!==room.active_scene||!await scene(db,game,args.scene_id))fail('Сцена змінилася. Онови стіл.',409);
  if(!Number.isSafeInteger(args.revision)||args.revision<0)fail('Перевір версію фішки.');
  if(name==='remove_tabletop_token'){
   const result=await db.prepare('DELETE FROM tabletop_tokens WHERE game_id=? AND scene_id=? AND user_id=? AND revision=?').bind(game,args.scene_id,user,args.revision).run();if(!result.meta.changes)fail('Фішку вже змінено.',409);return {ok:true};
  }
  const scale=(await db.prepare('SELECT scale FROM tabletop_canvas WHERE game_id=? AND scene_id=?').bind(game,args.scene_id).first())?.scale||5,min=(1-scale)/2,max=1-min;
  if(![args.x,args.y].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max))fail('Перевір позицію фішки.');
  const previous=await db.prepare('SELECT revision FROM tabletop_tokens WHERE game_id=? AND scene_id=? AND user_id=?').bind(game,args.scene_id,user).first();if((previous?.revision||0)!==args.revision)fail('Фішку вже пересунуто.',409);
  const result=await db.prepare('INSERT INTO tabletop_tokens(game_id,scene_id,user_id,x,y) VALUES(?,?,?,?,?) ON CONFLICT(game_id,scene_id,user_id) DO UPDATE SET x=excluded.x,y=excluded.y,revision=tabletop_tokens.revision+1 WHERE tabletop_tokens.revision=?').bind(game,args.scene_id,user,args.x,args.y,args.revision).run();if(!result.meta.changes)fail('Фішку вже пересунуто.',409);return {ok:true};
 }
 fail('Невідома дія ігрового столу.');
}
