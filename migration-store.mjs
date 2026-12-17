import {handleCollaboration} from './collaboration.mjs';
import {collaborationContext,guardStaffRequest,collaborationResponse} from './collaboration-guard.mjs';
import {staffPermission,materialPermissions,auditStatement} from './collaboration-access.mjs';
import {handleCampaigns} from './campaigns.mjs';
import {assertCampaignLaunch} from './campaign-gate.mjs';
import {heroRpc,syncPersonalHero} from './personal-heroes.mjs';
import {handleWorlds,mayOpenWorldCommand} from './worlds.mjs';
import {fileChunks,readChunkedFile} from './file-storage.mjs';
import {databaseErrorCode,databaseRecovery,safeDatabaseDetail} from './database-errors.mjs';
import { saveAccountName } from './account-profile.mjs';
import { normalizeAudioCommand } from './room-audio-state.mjs';
import { handleMaterialLibrary, libraryFileAccess, ensureMaterialLibrary } from './material-library.mjs';
import { accountRole } from './site-account.mjs';
import { sessionUser } from './google-auth.mjs';
import { ensureRoomSchema,handleRooms } from './rooms.mjs';
import { readEvidenceMaterial } from './evidence-board.mjs';
import { tabletopRpc } from './tabletop.mjs';
import { initialCards } from './rule-seed.mjs';

const schemas = new WeakMap();
const tables = new Set(['homepage_quotes','hidden_materials','private_notes','investigator_sheets','game_character_sheets','dice_rolls','room_messages','keeper_access_requests','game_events','covers','boards','files','broadcasts','presence','rules','feedback']);
const json = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail = (message,status=400) => { throw Object.assign(new Error(message),{status}); };
const now = () => new Date().toISOString();
async function ensure(db) {
  if(!schemas.has(db)) schemas.set(db,(async()=>{
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS migration_records (seq INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL, record_id TEXT NOT NULL, game_id TEXT, owner_id TEXT, data TEXT NOT NULL, UNIQUE(table_name,record_id))`),
      db.prepare('CREATE INDEX IF NOT EXISTS migration_records_game ON migration_records(table_name,game_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS migration_records_room_seq ON migration_records(table_name,game_id,seq)'),
      db.prepare('CREATE TABLE IF NOT EXISTS migration_file_chunks (path TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(path,part))')
    ]);
  })().catch(e=>{schemas.delete(db);throw e}));
  return schemas.get(db);
}
export async function context(request,env) {
  const user=await sessionUser(request,env.DB);if(!user)fail('Спочатку увійди через Google.',401);
  await ensure(env.DB);await ensureRoomSchema(env.DB);
  const role=await accountRole(env.DB,user.id,env);
  const {results:members}=await env.DB.prepare('SELECT * FROM game_members WHERE user_id=?').bind(user.id).all();
  return {db:env.DB,user,role,members,env};
}
const member=(ctx,game) => ctx.members.find(m=>m.game_id===game);
function access(ctx,game,keeper=false) {const m=member(ctx,game);if(!m||keeper&&(m.role!=='keeper'||m.shared&&!m.staff.edit))fail('Кімната недоступна.',403);return m;}
const admin=ctx=>{if(ctx.role!=='admin')fail('Потрібні права адміністратора.',403)};
async function raw(ctx,table,game) {
  const q=game===undefined?'SELECT seq,data FROM migration_records WHERE table_name=? ORDER BY seq':'SELECT seq,data FROM migration_records WHERE table_name=? AND game_id=? ORDER BY seq';
  const {results}=await ctx.db.prepare(q).bind(...(game===undefined?[table]:[table,game])).all();
  return results.map(r=>({...JSON.parse(r.data),seq:r.seq}));
}
async function put(ctx,table,row,id=row.id||crypto.randomUUID()) {
  const administrative=ctx.role==='admin'&&ctx.members.find(m=>m.game_id===row.game_id)?.staff?.admin;if(administrative)await auditStatement(ctx.db,ctx.user.id,'admin_record_edit_started','game',row.game_id,{table,id}).run();
  const data={...row,id};delete data.seq;
  await ctx.db.prepare('INSERT INTO migration_records(table_name,record_id,game_id,owner_id,data) VALUES(?,?,?,?,?) ON CONFLICT(table_name,record_id) DO UPDATE SET game_id=excluded.game_id,owner_id=excluded.owner_id,data=excluded.data')
    .bind(table,id,data.game_id||null,data.user_id||data.created_by||null,JSON.stringify(data)).run();
  if(administrative)await auditStatement(ctx.db,ctx.user.id,'admin_record_edited','game',row.game_id,{table,id}).run();
  if(table==='investigator_sheets')await syncPersonalHero(ctx,data);
  return data;
}
async function remove(ctx,table,id){await ctx.db.prepare('DELETE FROM migration_records WHERE table_name=? AND record_id=?').bind(table,id).run();}
async function event(ctx,game,event_type){await put(ctx,'game_events',{game_id:game,event_type,created_at:now()});}
function visible(ctx,table,row){
  const m=member(ctx,row.game_id);
  if(['homepage_quotes'].includes(table))return true;
  if(table==='feedback')return ctx.role==='admin'||row.user_id===ctx.user.id;
  if(table==='keeper_access_requests')return ctx.role==='admin'||row.user_id===ctx.user.id;
  if(!m)return false;
  if(table==='private_notes')return m.role==='keeper'&&(m.shared?m.staff.notes:row.user_id===ctx.user.id);
  if(table==='investigator_sheets')return m.role==='keeper'||row.user_id===ctx.user.id;
  if(table==='game_character_sheets')return m.role==='keeper'||row.assigned_user_id===ctx.user.id&&row.players_visible!==false;
  if(table==='hidden_materials')return m.role==='keeper'||Boolean(row.revealed_at&&(row.audience==='all'||row.target_user_id===ctx.user.id));
  if(table==='room_messages'||table==='dice_rolls')return row.visibility==='all'||row.sender_id===ctx.user.id||row.actor_id===ctx.user.id||row.recipient_id===ctx.user.id;
  if(table==='broadcasts')return Date.parse(row.created_at)>Date.now()-45000;
  if(table==='presence')return Date.parse(row.created_at)>Date.now()-70000;
  return true;
}
function matches(row,filters=[]) {return filters.every(([op,key,value])=>{
  if(op==='eq')return row[key]===value;if(op==='neq')return row[key]!==value;if(op==='in')return Array.isArray(value)&&value.includes(row[key]);
  if(op==='gt')return row[key]>value;if(op==='gte')return row[key]>=value;if(op==='lt')return row[key]<value;
  if(op==='is')return value===null?row[key]==null:row[key]===value;
  if(op==='not')return value===null?row[key]!=null:row[key]!==value;
  fail('Непідтримуваний фільтр.');
});}
async function rows(ctx,table,gameScope) {
  if(table==='account_roles'){admin(ctx);return (await ctx.db.prepare('SELECT * FROM account_roles').all()).results.map(r=>({...r,role:r.user_id===ctx.user.id?'admin':r.role==='admin'?'keeper':r.role}));}
  if(table==='games'){
    const {results}=await ctx.db.prepare('SELECT g.* FROM games g WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ctx.members.map(m=>m.game_id))).all();
    const covers=await raw(ctx,'covers');return results.map(g=>({...g,cover_data:covers.find(c=>c.game_id===g.id)?.cover_data||''}));
  }
  if(table==='game_members'){const list=(await ctx.db.prepare('SELECT m.* FROM game_members m WHERE game_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ctx.members.map(m=>m.game_id))).all()).results;for(const m of ctx.members.filter(m=>m.shared)){const own=list.find(r=>r.user_id===ctx.user.id&&r.game_id===m.game_id);if(own)own.role=m.staff.edit?'keeper':'player';else list.push({...m,role:m.staff.edit?'keeper':'player'});}return list;}
  if(!tables.has(table)||['boards','covers','files','rules'].includes(table))fail('Невідомий розділ.',404);
  const data=(await raw(ctx,table,gameScope)).filter(r=>visible(ctx,table,r));
  if(table==='broadcasts')return (await Promise.all(data.map(async row=>row.event!=='world-view'||await mayOpenWorldCommand(ctx,row.payload,row.game_id)?row:null))).filter(Boolean);
  if(table==='room_messages'){
    // The existing table is retained: old public and direct chat remains readable.
    const found=await ctx.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='migration_room_messages'").first();
    if(found){const {results}=await ctx.db.prepare('SELECT msg.* FROM migration_room_messages msg JOIN game_members own ON own.game_id=msg.game_id WHERE own.user_id=? AND (msg.recipient_id IS NULL OR msg.recipient_id=? OR msg.sender_id=?)'+(gameScope===undefined?'':' AND msg.game_id=?')).bind(ctx.user.id,ctx.user.id,ctx.user.id,...(gameScope===undefined?[]:[gameScope])).all();
      data.unshift(...results.map(r=>({...r,id:'legacy:'+r.id,seq:-r.id,visibility:r.recipient_id?'private':'all',created_at:'2026-11-01T00:00:00.000Z'})));}
  }
  return data;
}
function canWrite(ctx,table,row,op){
  if(table==='broadcasts'&&row.event==='world-view')fail('Команду відкриття надсилайте через канал кімнати.',403);
  if(table==='feedback'){if(ctx.role==='admin')return;if(op!=='insert'||row.user_id!==ctx.user.id)fail('Запит недоступний.',403);return;}
  if(table==='homepage_quotes'){if(!['admin','keeper'].includes(ctx.role))fail('Потрібні права ведучого.',403);return;}
  if(table==='keeper_access_requests'){if(ctx.role==='admin')return;if(op!=='insert'||row.user_id!==ctx.user.id)fail('Запит недоступний.',403);return;}
  const m=access(ctx,row.game_id);if(m.shared&&!['room_messages','dice_rolls'].includes(table)&&(!m.staff.edit||['investigator_sheets','game_character_sheets'].includes(table)&&!m.staff.show))fail('Недостатньо прав редагування.',403);
  if(table==='private_notes'){if(m.role!=='keeper'||(m.shared?!m.staff.notes:row.user_id!==ctx.user.id))fail('Нотатка недоступна.',403);return;}
  if(table==='investigator_sheets'){if(m.role!=='keeper'&&row.user_id!==ctx.user.id)fail('Лист недоступний.',403);return;}
  if(table==='game_character_sheets'){if(m.role==='keeper')return;if(op!=='update'||row.assigned_user_id!==ctx.user.id||row.players_visible===false)fail('Лист недоступний.',403);return;}
  if(table==='room_messages'||table==='dice_rolls'){if(op!=='insert')fail('Дія недоступна.',403);return;}
  if(table==='hidden_materials'){access(ctx,row.game_id,true);return;}
  fail('Дія недоступна.',403);
}
async function query(ctx,q){
  const {table,op='select',filters=[],order=[],offset=0,limit=1000}=q;
  if(!Array.isArray(filters)||filters.length>20)fail('Некоректний запит.');
  if(op==='select'){
    const gameFilter=filters.find(f=>Array.isArray(f)&&f[0]==='eq'&&f[1]==='game_id'&&typeof f[2]==='string');
    let data=(await rows(ctx,table,gameFilter?.[2])).filter(r=>matches(r,filters));
    for(const [key,asc] of [...order].reverse())data.sort((a,b)=>a[key]===b[key]?0:(a[key]>b[key]?1:-1)*(asc?1:-1));
    data=data.slice(Math.max(0,offset),Math.max(0,offset)+Math.min(1000,Math.max(0,limit)));
    return data;
  }
  if(table==='account_roles'){
    admin(ctx);if(op!=='upsert'||q.values?.role!=='keeper'||q.values?.user_id===ctx.user.id)fail('Некоректна роль.');
    await ctx.db.prepare('INSERT INTO account_roles(user_id,role,assigned_by) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,assigned_by=excluded.assigned_by').bind(q.values.user_id,q.values.role,ctx.user.id).run();return [q.values];
  }
  if(!tables.has(table))fail('Невідомий розділ.',404);
  const incoming=Array.isArray(q.values)?q.values:[q.values];
  if(incoming.length>100)fail('Забагато записів.');
  if(op==='insert'||op==='upsert'){
    const result=[];
    for(let row of incoming){
      if(!row||typeof row!=='object'||Array.isArray(row))fail('Некоректні дані.');
      row={...row,created_at:row.created_at||now()};
      if(['room_messages','dice_rolls'].includes(table)){
        row=await validateMessage(ctx,table,row);
      }
      canWrite(ctx,table,row,'insert');
      let id=row.id;
      if(table==='investigator_sheets')id=row.game_id+':'+row.user_id;
      if(table==='keeper_access_requests')id=row.user_id;
      const existing=id?(await raw(ctx,table)).find(r=>r.id===id):null;
      if(existing){if(op!=='upsert')fail('Запис уже існує.',409);canWrite(ctx,table,existing,'update');row={...existing,...row};}
      result.push(await put(ctx,table,row,id));
      if(row.game_id)await event(ctx,row.game_id,table==='hidden_materials'?'materials-updated':'record-updated');
    }return result;
  }
  if(!['update','delete'].includes(op)||!filters.length)fail('Вкажи запис для зміни.');
  const selected=(await rows(ctx,table)).filter(r=>matches(r,filters));const result=[];
  for(const row of selected){
    canWrite(ctx,table,row,op);
    if(op==='delete'){await remove(ctx,table,row.id);result.push(row);}
    else{
      const patch={...q.values};
      for(const key of ['id','game_id','user_id','created_by','actor_id','sender_id'])if(key in patch&&patch[key]!==row[key])fail('Не можна змінити власника запису.',403);
      if(table==='game_character_sheets'&&member(ctx,row.game_id).role!=='keeper')for(const key of Object.keys(patch))if(!['sheet','updated_at'].includes(key))fail('Можна редагувати лише власний лист.',403);
      result.push(await put(ctx,table,{...row,...patch},row.id));
    }
    if(row.game_id)await event(ctx,row.game_id,table==='hidden_materials'?'materials-updated':'record-updated');
  }return result;
}
async function validateMessage(ctx,table,row){
  const m=access(ctx,row.game_id);
  const visibility=row.visibility||'all';if(!['all','keeper','self','private'].includes(visibility))fail('Некоректна видимість.');
  let recipient=row.recipient_id||null;
  if(visibility==='keeper')recipient=(await ctx.db.prepare("SELECT user_id FROM game_members WHERE game_id=? AND role='keeper'").bind(row.game_id).first())?.user_id;
  if(visibility==='self')recipient=ctx.user.id;
  if(visibility==='all')recipient=null;
  if(recipient&&!await ctx.db.prepare('SELECT 1 FROM game_members WHERE game_id=? AND user_id=?').bind(row.game_id,recipient).first())fail('Одержувача не знайдено.');
  if(table==='room_messages'&&(!String(row.body||'').trim()||String(row.body).length>2000))fail('Повідомлення має містити до 2000 символів.');
  if(table==='dice_rolls'&&(!row.roll||JSON.stringify(row.roll).length>8000))fail('Некоректний кидок.');
  return {...row,visibility,recipient_id:recipient,[table==='dice_rolls'?'actor_id':'sender_id']:ctx.user.id};
}
async function roomCall(ctx,request,env,path,data){
  const response=await handleRooms(new Request(new URL('/api/migration/rooms'+path,request.url),{method:data?'POST':'GET',headers:{Cookie:request.headers.get('Cookie')||'',Origin:new URL(request.url).origin,'Content-Type':'application/json',...(ctx.adminEdit?{'X-Portal-Edit':'1'}:{})},body:data?JSON.stringify(data):undefined}),env.DB,new URL('/api/migration/rooms'+path,request.url),env);
  const result=await response.json();if(!response.ok)fail(result.error,response.status);return result;
}
async function rpc(ctx,name,a,request,env){
  if(name==='update_account_name'){
    const display_name=await saveAccountName(ctx.db,ctx.user.id,a.display_name);
    for(const m of ctx.members)await event(ctx,m.game_id,'member-updated');
    return {display_name};
  }
  if(name==='my_account_role')return ctx.role;
  if(name==='submit_feedback'){const text=String(a.text||'').trim();if(!text||text.length>4000)fail('Вкажи опис до 4000 символів.');return put(ctx,'feedback',{user_id:ctx.user.id,display_name:ctx.user.display_name,kind:String(a.kind||'Повідомлення').slice(0,100),text,status:'new',created_at:now()});}
  if(['list_personal_heroes','create_personal_hero','get_personal_hero','save_personal_hero','archive_personal_hero','assign_personal_hero'].includes(name)){await ensureRoomSchema(ctx.db);return heroRpc(ctx,name,a);}
  if(name==='list_my_games'){const r=await roomCall(ctx,request,env,'');if(ctx.role==='admin'&&a.target_game&&!r.rooms.some(g=>g.id===a.target_game)){const g=await ctx.db.prepare('SELECT id,title,description,room_code AS code,COALESCE((SELECT archived FROM game_lifecycle WHERE game_id=games.id),0) AS archived FROM games WHERE id=?').bind(a.target_game).first();if(g)r.rooms.push({...g,shared:true,role:ctx.adminEdit?'keeper':'player'});}return r.rooms.map(g=>({...g,room_code:g.code}));}
  if(name==='create_game')return roomCall(ctx,request,env,'',{title:a.game_title,description:a.game_description});
  if(name==='join_game')return roomCall(ctx,request,env,'/join',{code:a.code_to_join,player_name:a.player_name});
  if(name==='assign_game_character_sheet'){
    const sheet=(await raw(ctx,'game_character_sheets')).find(r=>r.id===a.target_sheet);if(!sheet)fail('Лист не знайдено.',404);access(ctx,sheet.game_id,true);
    if(a.target_user&&!await ctx.db.prepare("SELECT 1 FROM game_members WHERE game_id=? AND user_id=? AND role='player'").bind(sheet.game_id,a.target_user).first())fail('Гравця не знайдено.');
    if(a.target_user){const assigned=(await raw(ctx,'game_character_sheets',sheet.game_id)).filter(r=>r.assigned_user_id===a.target_user);for(const r of assigned)await put(ctx,'game_character_sheets',{...r,assigned_user_id:null});}
    await put(ctx,'game_character_sheets',{...sheet,assigned_user_id:a.target_user||null});await event(ctx,sheet.game_id,'character-sheet-assigned');return null;
  }
  if(name==='set_prepared_sheet_visibility'){
    const row=(await raw(ctx,'game_character_sheets')).find(r=>r.id===a.target_sheet);if(!row)fail('Лист не знайдено.',404);access(ctx,row.game_id,true);if(typeof a.visible!=='boolean')fail('Перевір доступ до листа.');
    const result=await put(ctx,'game_character_sheets',{...row,players_visible:a.visible,updated_at:now()});await event(ctx,row.game_id,'character-sheet-access-updated');return {id:result.id,players_visible:result.players_visible};
  }
  const game=a.target_game;const m=access(ctx,game);
  if(['get_tabletop_state','set_tabletop_background','set_tabletop_canvas','save_tabletop_scene','activate_tabletop_scene','delete_tabletop_scene','move_tabletop_token','remove_tabletop_token','set_evidence_background','get_evidence_background','move_evidence_sector','set_evidence_link_style','bind_evidence_material','set_evidence_style','attach_evidence_object','detach_evidence_object','add_evidence_object','edit_evidence_object','move_evidence_object','remove_evidence_object','get_evidence_image','add_evidence_link','remove_evidence_link'].includes(name)){await assertCampaignLaunch(ctx.db,ctx.user.id,game);return tabletopRpc(ctx,name,a);}
  if(['set_game_archived','update_game_details'].includes(name)){
    const owner=await ctx.db.prepare('SELECT keeper_id FROM games WHERE id=?').bind(game).first();if(m.role!=='keeper'||ctx.role!=='admin'&&owner?.keeper_id!==ctx.user.id&&!(name==='update_game_details'&&m.staff?.show))fail('Пригодою керує її власник.',403);
    if(name==='set_game_archived'){if(typeof a.archived!=='boolean')fail('Перевір стан архіву.');await ensureRoomSchema(ctx.db);await ctx.db.prepare('INSERT INTO game_lifecycle(game_id,archived) VALUES(?,?) ON CONFLICT(game_id) DO UPDATE SET archived=excluded.archived').bind(game,Number(a.archived)).run();}
    else{const title=typeof a.title==='string'?a.title.trim():'',description=typeof a.description==='string'?a.description.trim():'';if(!title||title.length>100||description.length>1000)fail('Перевір назву та опис пригоди.');await ctx.db.prepare('UPDATE games SET title=?,description=? WHERE id=?').bind(title,description,game).run();}
    await event(ctx,game,'room-updated');return {ok:true};
  }
  if(name==='get_room_schedule')return (await raw(ctx,'room_schedule',game))[0]||null;
  if(name==='set_room_schedule'){
    access(ctx,game,true);const start=a.starts_at,tz=a.time_zone??'Europe/Kyiv';
    if(start!==null&&(typeof start!=='string'||start.length>40||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(start)||!Number.isFinite(Date.parse(start))))fail('Вкажи дату та час гри.');
    if(start!==null&&new Date(start).toISOString().slice(0,19)!==start.slice(0,19))fail('Вкажи дату та час гри.');
    if(typeof tz!=='string'||tz.length>80)fail('Перевір часовий пояс.');
    try{new Intl.DateTimeFormat('uk-UA',{timeZone:tz}).format();}catch{fail('Перевір часовий пояс.');}
    const result=await put(ctx,'room_schedule',{game_id:game,starts_at:start===null?null:new Date(start).toISOString(),time_zone:tz,updated_at:now()},game);await event(ctx,game,'schedule-updated');return result;
  }
  if(name==='get_room_map')return (await raw(ctx,'room_map',game))[0]||null;
  if(name==='set_room_map'){
    access(ctx,game,true);const image=typeof a.image==='string'?a.image:'';const title=String(a.title||'Карта').trim();
    if(title.length>100||image.length>950000||image&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image))fail('Перевір назву та зображення карти.');
    const result=await put(ctx,'room_map',{game_id:game,title,image,updated_at:now()},game);await event(ctx,game,'room-map-updated');return result;
  }
  if(name==='get_room_profiles'){
    const profiles=await raw(ctx,'room_profiles',game);
    const members=(await ctx.db.prepare('SELECT user_id,role FROM game_members WHERE game_id=?').bind(game).all()).results;
    const prepared=(await raw(ctx,'game_character_sheets',game)).filter(row=>row.players_visible!==false),personal=await raw(ctx,'investigator_sheets',game);
    const fields=['Backstory','Текстовое поле 271','Текстовое поле 277','Текстовое поле 279'];
    return members.flatMap(member=>{
      const profile=profiles.find(row=>row.user_id===member.user_id);
      if(member.role!=='player')return profile?[profile]:[];
      const assigned=prepared.find(row=>row.assigned_user_id===member.user_id)?.sheet;
      const own=personal.find(row=>row.user_id===member.user_id)?.sheet;
      if(!assigned&&!own)return profile?[profile]:[];
      const sheet=assigned||own;
      const photo=sheet.Portrait;
      const portrait=typeof photo==='string'&&(/^(data:image\/(png|jpeg|webp);base64,|https:\/\/)/.test(photo))?photo:'';
      return [{user_id:member.user_id,portrait,zoom:Number(sheet.PortraitZoom)||1,x:Number(sheet.PortraitX)||0,y:Number(sheet.PortraitY)||0,
        bio:fields.map(key=>String(assigned?.[key]||own?.[key]||'').trim().slice(0,12000))}];
    });
  }
  if(name==='set_my_room_portrait'){
    access(ctx,game,true);const portrait=a.portrait;
    if(typeof portrait!=='string'||portrait.length>300000||portrait&&!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(portrait))fail('Перевір зображення профілю.');
    const zoom=Number(a.zoom??1),x=Number(a.x??0),y=Number(a.y??0);
    if(!Number.isFinite(zoom)||zoom<1||zoom>3||![x,y].every(v=>Number.isFinite(v)&&v>=-50&&v<=50))fail('Перевір кадрування профілю.');
    const result=await put(ctx,'room_profiles',{game_id:game,user_id:ctx.user.id,portrait,zoom,x,y,updated_at:now()},game+':'+ctx.user.id);await event(ctx,game,'profile-updated');return result;
  }
  if(name==='get_room_announcement')return (await raw(ctx,'room_announcement',game))[0]||null;
  if(name==='set_room_announcement'){
    access(ctx,game,true);
    const title=String(a.title||'').trim(),body=String(a.body||'').trim();
    if(title.length>120||body.length>8000||(!a.hidden&&!body))fail('Вкажи текст до 8000 символів і заголовок до 120.');
    return put(ctx,'room_announcement',{game_id:game,title,body,hidden:!!a.hidden,revision:crypto.randomUUID()},game);
  }
  if(name==='get_room_state'){
    const stored=(await raw(ctx,'boards',game))[0];let scenes=stored?.scenes;
    if(!scenes){const found=await ctx.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='migration_room_boards'").first();
      const old=found?await ctx.db.prepare('SELECT map FROM migration_room_boards WHERE game_id=?').bind(game).first():null;
      scenes=[{name:'Дошка',cards:old?.map?[{id:'existing-map',title:'Карта пригоди',type:'image/webp',url:'data:image/webp;base64,'+old.map,x:10,y:10,w:700,h:500,zoom:1,rotation:0,targets:['all']}]:[]}];
    }
    if(m.role==='keeper')return scenes;
    const revealed=(await raw(ctx,'hidden_materials',game)).filter(r=>visible(ctx,'hidden_materials',r));
    return scenes.map(s=>({...s,cards:(s.cards||[]).filter(c=>(!c.sourceClueId||revealed.some(r=>r.id===c.sourceClueId))&&(!c.targets||c.targets.includes('all')||c.targets.includes(ctx.user.id)||c.targets.includes(m.display_name)))}));
  }
  if(name==='save_room_state'){access(ctx,game,true);if(!Array.isArray(a.next_scenes)||JSON.stringify(a.next_scenes).length>1900000)fail('Дошка завелика для збереження.');await put(ctx,'boards',{game_id:game,scenes:a.next_scenes},game);await event(ctx,game,'scenes-updated');return null;}
  if(name==='record_dice_roll'&&a.event_id){if(!/^[a-f0-9-]{36}$/.test(a.event_id))fail('Некоректний номер кидка.');const previous=await ctx.db.prepare("SELECT data FROM migration_records WHERE table_name='dice_rolls' AND record_id=?").bind(a.event_id).first();if(previous){const row=JSON.parse(previous.data);if(row.game_id!==game||row.actor_id!==ctx.user.id)fail('Кидок недоступний.',403);return row.id;}}
  if(name==='send_room_message'||name==='record_dice_roll'){const row=(await query(ctx,{table:name==='send_room_message'?'room_messages':'dice_rolls',op:'insert',values:{...(name==='record_dice_roll'&&a.event_id?{id:a.event_id}:{}),game_id:game,recipient_id:a.target_recipient,visibility:a.target_visibility,body:a.message_body,roll:a.roll_data}}))[0];return name==='record_dice_roll'?row.id:row;}
  if(name==='set_my_display_name'||name==='keeper_rename_player'){
    if(name==='keeper_rename_player')access(ctx,game,true);const target=name==='set_my_display_name'?ctx.user.id:a.target_player;
    const n=String(a.new_name||'').trim();if(!n||Array.from(n).length>24)fail('Вкажи ім’я до 24 символів.');
    await ctx.db.prepare("UPDATE game_members SET display_name=? WHERE game_id=? AND user_id=? AND (user_id=? OR role='player')").bind(n,game,target,ctx.user.id).run();await event(ctx,game,'member-updated');return null;
  }
  if(name==='keeper_room_account_names'){access(ctx,game,true);return (await ctx.db.prepare('SELECT m.user_id,u.display_name AS account_name FROM game_members m JOIN site_users u ON u.id=m.user_id WHERE m.game_id=?').bind(game).all()).results;}
  access(ctx,game,true);
  if(name==='set_game_cover'){if(typeof a.cover_data!=='string'||a.cover_data.length>550000||!a.cover_data.startsWith('data:image/'))fail('Некоректна обкладинка.');await put(ctx,'covers',{game_id:game,cover_data:a.cover_data},game);await event(ctx,game,'cover-updated');return null;}
  if(name==='create_hidden_material')return (await query(ctx,{table:'hidden_materials',op:'insert',values:{...a.material_data,game_id:game,created_by:ctx.user.id,revealed_at:null}}))[0];
  if(name==='keeper_kick_player'){
    await ctx.db.prepare("DELETE FROM game_members WHERE game_id=? AND user_id=? AND role='player'").bind(game,a.target_user).run();await event(ctx,game,'member-removed');return null;
  }
  if(name==='keeper_clear_room_messages'||name==='keeper_clear_dice_rolls'){
    const table=name==='keeper_clear_room_messages'?'room_messages':'dice_rolls';await ctx.db.prepare('DELETE FROM migration_records WHERE table_name=? AND game_id=?').bind(table,game).run();
    if(table==='room_messages'){const found=await ctx.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='migration_room_messages'").first();if(found)await ctx.db.prepare('DELETE FROM migration_room_messages WHERE game_id=?').bind(game).run();}
    await event(ctx,game,table==='room_messages'?'messages-cleared':'rolls-cleared');return null;
  }
  if(name==='keeper_delete_game'){
    const owner=await ctx.db.prepare('SELECT keeper_id FROM games WHERE id=?').bind(game).first();if(ctx.role!=='admin'&&owner?.keeper_id!==ctx.user.id)fail('Видаляти пригоду може її власник або адміністратор.',403);
    await ctx.db.batch([ctx.db.prepare('DELETE FROM migration_file_chunks WHERE path IN (SELECT record_id FROM migration_records WHERE table_name=\'files\' AND game_id=?)').bind(game),ctx.db.prepare('DELETE FROM migration_records WHERE game_id=?').bind(game),ctx.db.prepare('DELETE FROM game_members WHERE game_id=?').bind(game),ctx.db.prepare("DELETE FROM games WHERE id=? AND (keeper_id=? OR ?='admin')").bind(game,ctx.user.id,ctx.role)]);return null;
  }
  fail('Невідома дія.',404);
}
async function fileApi(ctx,request,url) {
  const path=url.searchParams.get('path')||'';const game=path.split('/')[0];
  if(request.method==='GET'&&!member(ctx,game)&&['keeper','admin'].includes(ctx.role)&&!url.searchParams.has('list')){const rights=await materialPermissions(ctx,'room_material',game),cards=(await ctx.db.prepare('SELECT id FROM room_material_cards WHERE game_id=? AND file_path=?').bind(game,path).all()).results;if(cards.some(c=>rights.get(c.id)?.read))ctx.members.push({game_id:game,user_id:ctx.user.id,role:'player',materialOnly:true});}
  let pinnedAccess=false;if(request.method==='GET'&&url.searchParams.has('material_object')&&!url.searchParams.has('list')){const target=url.searchParams.get('target_game'),membership=member(ctx,target);if(!membership)fail('Кімната недоступна.',403);const material=await readEvidenceMaterial(ctx,target,url.searchParams.get('material_object'),membership.role==='keeper');if(material.file_path!==path)fail('Файл недоступний.',404);pinnedAccess=true;}
  const sceneUpload=request.method==='PUT'&&url.searchParams.has('scene');if(!pinnedAccess)access(ctx,game,!sceneUpload&&(url.searchParams.has('list')||request.method!=='GET'));if(sceneUpload){const current=await tabletopRpc(ctx,'get_tabletop_state',{target_game:game});if(current.scene.id!==url.searchParams.get('scene'))fail('Сцена змінилася. Онови стіл.',409);}
  if(request.method==='GET'&&url.searchParams.has('list'))return json({data:(await raw(ctx,'files',game)).map(f=>({id:f.id,name:f.id.slice(game.length+1),created_at:f.created_at,metadata:{mimetype:f.type}}))});
  const existing=(await raw(ctx,'files',game)).find(r=>r.id===path);
  if(request.method==='GET'&&!pinnedAccess&&(member(ctx,game).role!=='keeper'||member(ctx,game).shared&&!member(ctx,game).staff.notes)){
    let allowed=await libraryFileAccess(ctx.db,game,path,ctx.user.id);if(member(ctx,game).shared||member(ctx,game).materialOnly){const rights=await materialPermissions(ctx,'room_material',game),cards=(await ctx.db.prepare('SELECT id FROM room_material_cards WHERE game_id=? AND file_path=?').bind(game,path).all()).results;allowed=cards.some(c=>rights.get(c.id)?.read)||existing?.uploaded_by===ctx.user.id;}
    const activeLibrary=await ctx.db.prepare('SELECT 1 AS active FROM room_material_versions WHERE game_id=?').bind(game).first();
    let sceneAllowed=false;if(existing?.scene_id){const current=await tabletopRpc(ctx,'get_tabletop_state',{target_game:game});sceneAllowed=current.evidence.objects.some(o=>o.file_path===path);}if(!sceneAllowed&&(existing?.scene_id||allowed===false||(allowed===null&&activeLibrary)))fail('Файл недоступний.',404);
  }
  if(request.method==='GET'){
    if(!existing)fail('Файл не знайдено.',404);
    return readChunkedFile(ctx.db,path,existing.type);
  }
  if(!/^[a-f0-9-]{36}\/[A-Za-z0-9_.-]+$/.test(path))fail('Некоректний шлях.');
  if(request.method==='DELETE'){
    await ctx.db.prepare('DELETE FROM migration_file_chunks WHERE path=?').bind(path).run();await remove(ctx,'files',path);return json({data:[]});
  }
  if(request.method!=='PUT')fail('Метод недоступний.',405);
  if(existing)fail('Файл уже існує.',409);
  const bytes=await request.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>26214400)fail('Максимальний розмір файлу — 25 МБ.');
  const type=request.headers.get('Content-Type')||'application/octet-stream';
  if(!['application/pdf','image/png','image/jpeg','image/webp','image/gif','image/avif','image/heic','image/heif','image/bmp',...(sceneUpload?['text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']:[])].includes(type))fail('Дозволені зображення та PDF.');
  const chunkStatements=fileChunks(ctx.db,path,bytes);
  for(let i=0;i<chunkStatements.length;i+=20)await ctx.db.batch(chunkStatements.slice(i,i+20));
  await put(ctx,'files',{game_id:game,type,size:bytes.byteLength,created_at:now(),uploaded_by:ctx.user.id,...(sceneUpload?{scene_id:url.searchParams.get('scene'),name:(url.searchParams.get('name')||'Файл').slice(0,200),uploaded_by:ctx.user.id}:{})},path);return json({data:{path}});
}
const transientSweeps=new WeakMap();
async function realtime(ctx,request,input){
  const game=input.game;access(ctx,game);
  if(input.action==='send'){
    if(!input.event||typeof input.event!=='string'||JSON.stringify(input.payload).length>900000)fail('Некоректна подія.');
    if(input.event==='world-view'){const p=input.payload,m=member(ctx,game),worldRight=p?.world_id?await staffPermission(ctx,'world',p.world_id):null;if(!(worldRight?.show||(m.shared?m.staff?.show:m.role==='keeper')))fail('Показувати об’єкт усім може ведучий.',403);if(!await mayOpenWorldCommand(ctx,p,game))fail('Об’єкт недоступний у цій пригоді.',404);input.payload={world_id:p.world_id,place_id:p.place_id,view_id:p.view_id||null,command_id:crypto.randomUUID()};}
    if(input.event==='scene-marker')access(ctx,game,true);
    if(input.event==='participant-photo'&&input.payload?.user_id!==ctx.user.id)access(ctx,game,true);
    let payload=input.payload;
    if(input.event==='tabletop-marker'){const p=input.payload;if(!p||typeof p.scene_id!=='string'||p.scene_id.length>80||![p.x,p.y].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1))fail('Перевір позицію мітки.');payload={scene_id:p.scene_id,x:p.x,y:p.y,user_id:ctx.user.id,name:member(ctx,game).display_name};}
    if(input.event==='audio-state'){
      const current=(await raw(ctx,'room_audio',game))[0]?.payload;
      try{payload=normalizeAudioCommand(input.payload,ctx.user.id,Math.max(Date.now(),(current?.sent_at||0)+1));}catch(error){fail(error.message);}
      if(!payload.recipient&&['add','remove'].includes(payload.action)){
        const trackKey=game+':'+payload.track.kind+':'+(payload.track.spotifyType||'')+':'+payload.track.id;
        await put(ctx,'room_audio_tracks',{game_id:game,track:payload.track,removed:payload.action==='remove',command_id:payload.command_id,sent_at:payload.sent_at},trackKey);
      }
      if(payload.recipient){const target=await ctx.db.prepare('SELECT user_id FROM game_members WHERE game_id=? AND user_id=?').bind(game,payload.recipient).first();if(!target)fail('Одержувача немає в кімнаті.');}
      payload.started_by=payload.action==='play'&&!payload.recipient?ctx.user.id:current?.started_by||current?.user_id||ctx.user.id;
      if(!payload.recipient&&['play','pause','seek','stop'].includes(payload.action))await put(ctx,'room_audio',{game_id:game,payload,created_at:now()},game);
      if(!payload.recipient&&payload.action==='remove'&&current?.track?.id===payload.track.id&&current?.track?.kind===payload.track.kind)await put(ctx,'room_audio',{game_id:game,payload,created_at:now()},game);
    }
    await put(ctx,'broadcasts',{game_id:game,event:input.event,payload,created_at:now(),sender_id:ctx.user.id});return {status:'ok'};
  }
  if(input.action==='track'){
    await put(ctx,'presence',{game_id:game,payload:{...input.payload,user_id:ctx.user.id},created_at:now()},game+':'+ctx.user.id);return {status:'ok'};
  }
  const result={};
  result.cursors={};
  for(const table of input.tables||[])if(tables.has(table)){
    if(['game_events','room_messages','dice_rolls'].includes(table)){
      const hasCursor=Object.hasOwn(input.cursors||{},table),after=input.cursors?.[table]??0;if(!Number.isSafeInteger(after)||after<0)fail('Некоректний курсор.');
      const {results}=await ctx.db.prepare('SELECT seq,data FROM migration_records WHERE table_name=? AND game_id=? AND seq>? ORDER BY seq '+(hasCursor?'ASC':'DESC')+' LIMIT 200').bind(table,game,after).all();
      const records=results.map(r=>({...JSON.parse(r.data),seq:r.seq}));
      result[table]=(hasCursor?records:records.reverse()).filter(r=>visible(ctx,table,r));
      result.cursors[table]=Math.max(after,...records.map(r=>r.seq));
    }else result[table]=(await rows(ctx,table,game)).filter(r=>r.game_id===game);
  }
  result.audioCatalog=await raw(ctx,'room_audio_tracks',game);
  result.audioState=(await raw(ctx,'room_audio',game))[0]?.payload||null;
  result.broadcasts=[];for(const row of (await raw(ctx,'broadcasts',game)).filter(r=>visible(ctx,'broadcasts',r)))if(row.event!=='world-view'||await mayOpenWorldCommand(ctx,row.payload,game))result.broadcasts.push(row);
  result.presence=(await raw(ctx,'presence',game)).filter(r=>visible(ctx,'presence',r));
  // Bound transient storage; persistent game history is untouched.
  let sweeps=transientSweeps.get(ctx.db);if(!sweeps){sweeps=new Map();transientSweeps.set(ctx.db,sweeps);}
  if(Date.now()-(sweeps.get(game)||0)>60000){
    await ctx.db.prepare("DELETE FROM migration_records WHERE table_name IN ('broadcasts','presence') AND game_id=? AND json_extract(data,'$.created_at') < ?").bind(game,new Date(Date.now()-120000).toISOString()).run();sweeps.set(game,Date.now());
  }
  return result;
}
async function rulesApi(ctx,request,url){
  const canEdit=['admin','keeper'].includes(ctx.role);
  const stored=(await raw(ctx,'rules')).filter(card=>card.id!=='keeper-haunting');const map=new Map(initialCards.map((c,i)=>[c.id,{...c,sort_order:i}]));for(const c of stored)map.set(c.id,c);
  if(request.method==='GET')return json({cards:[...map.values()].filter(c=>canEdit||c.visibility==='all').sort((a,b)=>(a.sort_order||0)-(b.sort_order||0)),canEdit});
  if(request.method!=='PUT')fail('Метод недоступний.',405);if(!canEdit)fail('Правила редагує ведучий.',403);
  const id=decodeURIComponent(url.pathname.slice('/api/portal-rules/'.length));if(id==='keeper-haunting')fail('Розділ видалено.',404);const data=await request.json();
  if(!/^[\w-]{1,100}$/.test(id)||!data.title?.trim()||data.title.length>200||typeof data.body!=='string'||data.body.length>40000||!['all','keeper'].includes(data.visibility))fail('Перевір назву, текст і видимість.');
  if(!Array.isArray(data.examples)||data.examples.length>10||data.examples.some(e=>!Number.isFinite(Number(e.value))||Number(e.value)<1||Number(e.value)>99))fail('Перевір приклади кидків.');
  const card=await put(ctx,'rules',{...map.get(id),title:data.title.trim(),body:data.body,visibility:data.visibility,examples:data.examples,updated_at:now()},id);return json({card});
}
async function adminApi(ctx,request,url,env){
  admin(ctx);await ensureMaterialLibrary(ctx.db);
  const tail=url.pathname.slice('/api/migration/admin/'.length);
  if(request.method==='GET'&&tail==='overview'){
    const [games,users,totals]=await ctx.db.batch([
      ctx.db.prepare(`SELECT g.*,u.display_name AS keeper_name,
        (SELECT COUNT(*) FROM game_members m WHERE m.game_id=g.id) AS member_count,
        (SELECT COUNT(*) FROM migration_records r WHERE r.game_id=g.id AND r.table_name IN ('investigator_sheets','game_character_sheets')) AS sheet_count,
        CASE WHEN EXISTS(SELECT 1 FROM room_material_versions v WHERE v.game_id=g.id) THEN (SELECT COUNT(*) FROM room_material_cards c WHERE c.game_id=g.id) ELSE (SELECT COUNT(*) FROM migration_records r WHERE r.game_id=g.id AND r.table_name='hidden_materials') END AS material_count,
        (SELECT COUNT(*) FROM migration_records r WHERE r.game_id=g.id AND r.table_name='files') AS file_count
        FROM games g JOIN site_users u ON u.id=g.keeper_id ORDER BY g.created_at DESC LIMIT 500`),
      ctx.db.prepare("SELECT u.id,u.display_name,u.email,u.created_at,COALESCE(r.role,'player') AS role FROM site_users u LEFT JOIN account_roles r ON r.user_id=u.id ORDER BY u.created_at DESC LIMIT 500"),
      ctx.db.prepare('SELECT table_name,COUNT(*) AS count FROM migration_records GROUP BY table_name')
    ]);
    const accounts=users.results.map(u=>({...u,role:u.id===ctx.user.id?'admin':u.role==='admin'?'keeper':u.role}));
    const [personal,prepared,requests,feedback]=await Promise.all(['investigator_sheets','game_character_sheets','keeper_access_requests','feedback'].map(t=>raw(ctx,t)));
    const sheets=[...personal.map(s=>({...s,kind:'personal'})),...prepared.map(s=>({...s,kind:'prepared'}))].map(s=>({id:s.id,game_id:s.game_id,user_id:s.user_id||s.assigned_user_id||null,kind:s.kind,name:s.sheet?.Investigators_Name||s.sheet?.char_name||s.character_name||'Персонаж без імені',updated_at:s.updated_at||s.created_at}));
    return json({user:ctx.user,rooms:games.results,accounts,sheets,requests,feedback,counts:{...Object.fromEntries(totals.results.map(t=>[t.table_name,t.count])),material_library_total:games.results.reduce((sum,g)=>sum+g.material_count,0)}});
  }
  if(request.method!=='POST')fail('Метод недоступний.',405);
  const data=await request.json().catch(()=>null);if(!data||typeof data!=='object')fail('Некоректний запит.');
  if(tail==='roles'){
    const target=typeof data.user_id==='string'?data.user_id:'';
    if(target===ctx.user.id)fail('Роль власника сайту захищена.',403);
    if(!['player','keeper'].includes(data.role))fail('Можна призначити гравця або ведучого.');
    if(!await ctx.db.prepare('SELECT id FROM site_users WHERE id=?').bind(target).first())fail('Акаунт не знайдено.',404);
    if(data.role==='player')await ctx.db.prepare('DELETE FROM account_roles WHERE user_id=?').bind(target).run();
    else await ctx.db.prepare("INSERT INTO account_roles(user_id,role,assigned_by) VALUES(?,'keeper',?) ON CONFLICT(user_id) DO UPDATE SET role='keeper',assigned_by=excluded.assigned_by").bind(target,ctx.user.id).run();
    return json({ok:true});
  }
  if(tail==='requests'){
    const item=(await raw(ctx,'keeper_access_requests')).find(r=>r.id===data.id);
    if(!item)fail('Запит не знайдено.',404);
    if(!['approve','reject'].includes(data.action))fail('Невідома дія.');
    if(item.user_id===ctx.user.id)fail('Права адміністратора вже надані.');
    if(data.action==='approve')await ctx.db.prepare("INSERT INTO account_roles(user_id,role,assigned_by) VALUES(?,'keeper',?) ON CONFLICT(user_id) DO UPDATE SET role='keeper',assigned_by=excluded.assigned_by").bind(item.user_id,ctx.user.id).run();
    await remove(ctx,'keeper_access_requests',item.id);return json({ok:true});
  }
  if(tail==='feedback'){
    const item=(await raw(ctx,'feedback')).find(r=>r.id===data.id);if(!item)fail('Повідомлення не знайдено.',404);
    if(data.status===undefined&&data.archived===undefined)fail('Вкажи стан або архівування.');
    if(data.status!==undefined&&!['new','reviewed','done'].includes(data.status))fail('Некоректний стан.');
    if(data.archived!==undefined&&typeof data.archived!=='boolean')fail('Некоректне архівування.');
    const next={...item};if(data.status!==undefined)next.status=data.status;
    if(data.archived!==undefined){next.archived=data.archived;next.archived_at=data.archived?now():null;}
    await put(ctx,'feedback',next,item.id);return json({ok:true});
  }
  if(tail==='rooms')return json({room:await rpc(ctx,'create_game',{game_title:data.title,game_description:data.description||''},request,env)});
  const room=/^rooms\/([a-f0-9-]{36})\/(open|update)$/.exec(tail);
  if(room){
    const game=await ctx.db.prepare('SELECT * FROM games WHERE id=?').bind(room[1]).first();if(!game)fail('Кімнату не знайдено.',404);
    if(room[2]==='open'){
      await auditStatement(ctx.db,ctx.user.id,'admin_opened','game',game.id,{mode:data.edit?'edit':'view'}).run();return json({url:'/migration/?workspace=1&room='+game.id+(data.edit?'&staff_edit=1':'')});
    }
    const title=typeof data.title==='string'?data.title.trim():'';const description=typeof data.description==='string'?data.description.trim():'';
    if(!title||title.length>100||description.length>1000)fail('Вкажи назву до 100 символів і опис до 1000 символів.');
    await ctx.db.prepare('UPDATE games SET title=?,description=? WHERE id=?').bind(title,description,game.id).run();
    await event(ctx,game.id,'room-updated');return json({ok:true});
  }
  fail('Сторінку не знайдено.',404);
}

export async function handleMigration(request,env){
  try{
    const url=new URL(request.url);
    if(!['GET','HEAD'].includes(request.method)&&request.headers.get('Origin')!==url.origin)fail('Запит відхилено.',403);
    if(Number(request.headers.get('Content-Length'))>27000000)fail('Файл завеликий.',413);
    if(url.pathname==='/api/migration/entry'&&request.method==='GET'){
      await ensure(env.DB);
      const {results}=await env.DB.prepare("SELECT data FROM migration_records WHERE table_name='homepage_quotes' ORDER BY seq LIMIT 100").all();
      return json({quotes:results.map(r=>JSON.parse(r.data)).map(r=>({id:r.id,text:r.quote_text,author:r.author||'',date:r.quote_date||''}))});
    }
    const ctx=await collaborationContext(await context(request,env),request,env);
    if(url.pathname.startsWith('/api/migration/collaboration/'))return await handleCollaboration(request,ctx,url);
    await guardStaffRequest(ctx,request,url);
    if(ctx.dropGMNote){const data=await request.clone().json();delete data.gm_note;request=new Request(request,{body:JSON.stringify(data)});}
    if(ctx.staffScope&&request.headers.has('If-None-Match')){const headers=new Headers(request.headers);headers.delete('If-None-Match');request=new Request(request,{headers});}
    const finish=response=>collaborationResponse(ctx,response);
    if(url.pathname==='/api/migration/campaigns'||url.pathname.startsWith('/api/migration/campaigns/'))return await finish(await handleCampaigns(request,ctx,url));
    if(url.pathname==='/api/migration/worlds'||url.pathname.startsWith('/api/migration/worlds/'))return await finish(await handleWorlds(request,ctx,url));
    if(url.pathname.startsWith('/api/migration/library/'))return await finish(await handleMaterialLibrary(request,ctx,url));
    if(url.pathname.startsWith('/api/migration/admin/')){const result=await adminApi(ctx,request,url,env);if(request.method!=='GET'&&result.ok){const game=/\/rooms\/([a-f0-9-]{36})/.exec(url.pathname)?.[1];await auditStatement(ctx.db,ctx.user.id,'admin_action',game?'game':'site',game||'portal',{path:url.pathname,method:request.method}).run();}return result;}
    if(url.pathname==='/api/migration/files')return await fileApi(ctx,request,url);
    if(url.pathname.startsWith('/api/portal-rules'))return await rulesApi(ctx,request,url);
    if(url.pathname==='/api/migration/bridge'&&request.method==='POST'){
      const input=await request.json();if(JSON.stringify(input).length>2000000)fail('Запис завеликий.',413);
      const data=input.kind==='rpc'?await rpc(ctx,input.name,input.args||{},request,env):input.kind==='realtime'?await realtime(ctx,request,input):await query(ctx,input);
      return await finish(json({data,error:null}));
    }
    if(url.pathname.startsWith('/api/direct-messages/')){
      const game=url.pathname.slice('/api/direct-messages/'.length);access(ctx,game);
      if(request.method==='DELETE'){access(ctx,game,true);return json({ok:true});}
      if(request.method==='POST'){const a=await request.json();const row=(await query(ctx,{table:'room_messages',op:'insert',values:{...a,game_id:game,visibility:'private'}}))[0];return json({row});}
      const after=Number(url.searchParams.get('after')||0);const data=(await rows(ctx,'room_messages')).filter(r=>r.game_id===game&&r.visibility!=='all'&&r.seq>after).sort((a,b)=>a.seq-b.seq).slice(0,250);return json({rows:data});
    }
    if(url.pathname==='/api/migration/source-download'){admin(ctx);return Response.redirect('https://github.com/ViTL0K/cthulhugenius/archive/refs/heads/main.zip',302);}
    return json({error:'Сторінку не знайдено.'},404);
  }catch(e){const path=new URL(request.url).pathname,message=e.status?e.message:'Не вдалося виконати запит. Спробуй ще раз.';const code=databaseErrorCode(e)||'DATABASE_ERROR';const diagnostic=path==='/api/migration/entry'?{code,...databaseRecovery(code),...(code==='DATABASE_ERROR'?{detail:safeDatabaseDetail(e)}:{})}:{};return json({data:null,error:path==='/api/migration/bridge'?{message,...(databaseErrorCode(e)?{code,...databaseRecovery(code)}:{})}:message,...diagnostic},e.status||503);}
}
