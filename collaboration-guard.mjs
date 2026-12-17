import {ensureCollaboration} from './collaboration-schema.mjs';
import {resource,staffPermission,materialPermissions,requireStaff,stripSecrets,auditStatement} from './collaboration-access.mjs';
import {fail} from './atlas-core.mjs';
import {assetAccess} from './worlds.mjs';
import {assetRow,mayReadAsset} from './atlas-assets.mjs';
export async function collaborationContext(ctx,request,env){
 await ensureCollaboration(ctx.db);ctx.env=env;ctx.adminEdit=request.headers.get('X-Portal-Edit')==='1';ctx.nativeMembers=[...ctx.members];ctx.staffGames=new Map();ctx.request=request;
 if(['keeper','admin'].includes(ctx.role)){
  let rows;
  if(ctx.role==='admin'){
   const url=new URL(request.url),path=url.pathname.split('/').filter(Boolean),scopes=new Set(ctx.members.map(m=>m.game_id));let input={};try{if(request.method==='POST'&&path[2]==='bridge')input=await request.clone().json();}catch{}
   for(const key of [input.args?.target_game,input.game,input.values?.game_id,path[2]==='library'?path[3]:null,path[1]==='direct-messages'?path[2]:null])if(key)scopes.add(key);
   for(const f of input.filters||[])if(f[1]==='game_id'){if(f[0]==='eq')scopes.add(f[2]);else if(f[0]==='in'&&Array.isArray(f[2]))for(const id of f[2])scopes.add(id);}
   if(path[2]==='files'){const game=(url.searchParams.get('path')||'').split('/')[0];if(game)scopes.add(game);}
   const record=input.args?.target_sheet||input.filters?.find(f=>f[0]==='eq'&&f[1]==='id')?.[2];if(record){const row=await ctx.db.prepare('SELECT game_id FROM migration_records WHERE record_id=? LIMIT 1').bind(record).first();if(row?.game_id)scopes.add(row.game_id);}
   let world=path[2]==='worlds'?path[3]:null;if(path[2]==='campaigns'&&path[3]&&await ctx.db.prepare("SELECT 1 FROM sqlite_master WHERE name='campaigns'").first())world=(await ctx.db.prepare('SELECT world_id FROM campaigns WHERE id=?').bind(path[3]).first())?.world_id;if(world&&await ctx.db.prepare("SELECT 1 FROM sqlite_master WHERE name='game_worlds'").first())for(const row of (await ctx.db.prepare('SELECT game_id AS id FROM game_worlds WHERE world_id=?').bind(world).all()).results)scopes.add(row.id);
   rows=scopes.size?(await ctx.db.prepare('SELECT g.id,g.title,g.keeper_id AS owner_id,g.created_at AS updated_at,COALESCE(l.archived,0) AS archived FROM games g LEFT JOIN game_lifecycle l ON l.game_id=g.id WHERE g.id IN(SELECT value FROM json_each(?))').bind(JSON.stringify([...scopes])).all()).results:[];
  }else rows=(await ctx.db.prepare("SELECT g.id,g.title,g.keeper_id AS owner_id,g.created_at AS updated_at,COALESCE(l.archived,0) AS archived,s.role,s.notes FROM staff_grants s JOIN games g ON g.id=s.object_id LEFT JOIN game_lifecycle l ON l.game_id=g.id WHERE s.kind='game' AND s.user_id=?").bind(ctx.user.id).all()).results;
  for(const row of rows){const owner=row.owner_id===ctx.user.id,admin=ctx.role==='admin',role=owner?'owner':admin?(ctx.adminEdit?'cohost':'viewer'):row.role,p={role,read:true,edit:owner||admin&&ctx.adminEdit||!admin&&['editor','cohost'].includes(role),show:owner||admin&&ctx.adminEdit||!admin&&role==='cohost',manage:owner||admin,notes:owner||admin||!!row.notes,owner,admin:admin&&!owner,resource:{id:row.id,title:row.title,owner_id:row.owner_id,updated_at:row.updated_at,archived:row.archived,revision:1,resource_kind:'game'}};if(!ctx.staffPermissions)ctx.staffPermissions=new Map();ctx.staffPermissions.set('game:'+row.id,Promise.resolve(p));if(!p.read)continue;ctx.staffGames.set(row.id,p);const member=ctx.members.find(m=>m.game_id===row.id);if(p.owner)continue;const replacement={...(member||{}),game_id:row.id,user_id:ctx.user.id,display_name:ctx.user.display_name,role:'keeper',staff:p,shared:true};if(member)ctx.members=ctx.members.filter(m=>m.game_id!==row.id);ctx.members.push(replacement);}
 }
 return ctx;
}
const visibilityKeys=['audience','targets','visibility','revealed_at','target_user_id','players_visible','state','visible','label_visible'];
function changesVisibility(patch,current){return visibilityKeys.some(k=>Object.hasOwn(patch,k)&&JSON.stringify(patch[k])!==JSON.stringify(current?.[k]??(k==='audience'?'hidden':k==='visibility'||k==='state'?'hidden':k==='targets'?[]:null)));}
async function payload(request){if(['GET','HEAD','DELETE'].includes(request.method)&&!request.headers.get('Content-Type')?.includes('json'))return {};try{return await request.clone().json();}catch{return {};}}
async function guardMaterialSubtree(ctx,kind,container,target,request,parts,b,rights,permission){
 if(permission.owner||permission.admin||request.method==='GET')return;const table=kind==='world_material'?'world_library_cards':'room_material_cards',field=kind==='world_material'?'world_id':'game_id';let nodes=[];
 if(request.method==='DELETE'&&target)nodes=(await ctx.db.prepare('WITH RECURSIVE children(id) AS(SELECT id FROM '+table+' WHERE id=? AND '+field+'=? UNION SELECT c.id FROM '+table+' c JOIN children p ON c.parent_id=p.id WHERE c.'+field+'=?) SELECT id FROM children').bind(target,container,container).all()).results;
 if(parts.includes('move')||parts.includes('reorder'))nodes=(await ctx.db.prepare('SELECT id FROM '+table+' WHERE '+field+'=? AND parent_id IS ?').bind(container,b.parent_id||null).all()).results;
 if(nodes.some(n=>!rights.get(n.id)?.edit))fail('Операція зачіпає матеріал з окремими правами. Зверніться до власника.',403);
}
export async function guardMaterialWrite(ctx,p,b,current=null){
 if(!p.edit)fail('Матеріал доступний лише для перегляду.',403);if(!p.show&&changesVisibility(b,current))fail('Показом гравцям керує співведучий або власник.',403);if(!p.notes&&Object.hasOwn(b,'gm_note')&&b.gm_note!==current?.gm_note&&b.gm_note!=='')fail('Немає доступу до нотаток ведучого.',403);
 if(!p.notes)ctx.dropGMNote=true;
}
export async function guardStaffRequest(ctx,request,url){
 if(!['keeper','admin'].includes(ctx.role))return null;const parts=url.pathname.split('/').filter(Boolean),b=await payload(request),write=!['GET','HEAD'].includes(request.method);let p=null,kind=null,key=null;
 if(parts[2]==='worlds'&&parts[3]){
  kind='world';key=parts[3];p=await staffPermission(ctx,kind,key);
  if(!p.read&&parts[4]==='library'){const permissions=await materialPermissions(ctx,'world_material',key);if([...permissions.values()].some(v=>v.read)){ctx.limitedWorld=key;p={read:true,edit:[...permissions.values()].some(v=>v.edit),show:false,notes:false,resource:await resource(ctx,'world',key),limited:true};}}
  if(!p.read&&parts[4]==='atlas'&&parts[5]==='assets'){
   const rights=await materialPermissions(ctx,'world_material',key);if([...rights.values()].some(r=>r.edit)){
    const own=parts[6]?await ctx.db.prepare("SELECT 1 AS ok FROM staff_uploads WHERE kind='world_asset' AND object_id=? AND user_id=? AND container_id=?").bind(parts[6],ctx.user.id,key).first():null;
    if(!parts[6]&&request.method==='POST'||own){ctx.uploadOnlyWorld=key;p={...p,read:true,edit:true,limited:true,notes:false};ctx.responsePermission=p;}
   }
  }
  if(p.read&&!p.owner){
    if(write&&p.resource?.archived&&!p.manage)fail('Пригода або світ архівовані.',409);
    if(parts[4]==='atlas'&&['backup','history'].includes(parts[5]))await requireStaff(ctx,'world',key,'manage');
    if(parts[4]==='atlas'&&parts[5]==='material-uses'&&parts[6]&&!(await materialPermissions(ctx,'world_material',key)).get(parts[6])?.read)fail('Матеріал недоступний.',404);
    if(write&&!p.notes){
     const ids=[...(['source_id','preview_id','hover_asset_id'].map(k=>b[k]).filter(Boolean)),...(b.asset_image_ids||[])];if(typeof b.file_path==='string'&&b.file_path.startsWith('atlas/'))ids.push(b.file_path.split('/').at(-1));
     const access={world:await ctx.db.prepare('SELECT * FROM worlds WHERE id=?').bind(key).first(),owner:true,staff:true,actualOwner:false,notes:false,permission:p,limited:!!p.limited};
     for(const id of [...(b.image_ids||[]),...(b.map_file_id?[b.map_file_id]:[])])await assetAccess(ctx.db,access,id,ctx);
     if(parts[4]==='atlas'&&parts[5]==='assets'&&parts[6])ids.push(parts[6]);
     for(const id of ids){const owned=await ctx.db.prepare("SELECT 1 FROM staff_uploads WHERE kind='world_asset' AND object_id=? AND user_id=? AND container_id=?").bind(id,ctx.user.id,key).first();if(!owned){const asset=await assetRow(ctx,access,id);if(!await mayReadAsset(ctx,access,asset))fail('Файл недоступний для прив’язки.',403);}}
    }
   if(parts[4]==='library'){
    const permissions=await materialPermissions(ctx,'world_material',key),target=parts[5]==='cards'?parts[6]:b.id||b.parent_id||url.searchParams.get('parent');const material=target?permissions.get(target):null;
    if(write)await guardMaterialSubtree(ctx,'world_material',key,target,request,parts,b,permissions,p);
    if(write){const right=material||(p.limited?{read:false,edit:false}:p);if(!right.edit)fail('Матеріал доступний лише для перегляду.',403);if(parts[5]==='cards'&&target){const current=await ctx.db.prepare('SELECT audience,targets FROM world_library_cards WHERE id=? AND world_id=?').bind(target,key).first();if(current)current.targets=JSON.parse(current.targets);await guardMaterialWrite(ctx,right,b,current);}else await guardMaterialWrite(ctx,right,b);}
    if(target&&material)ctx.responsePermission=material;
   }else{
    if(write){if(!p.edit)fail('Світ доступний лише для перегляду.',403);if(parts.length===4&&Object.hasOwn(b,'archived')&&b.archived!==!!p.resource.archived||parts[4]==='games'||request.method==='DELETE'&&parts.length===4)await requireStaff(ctx,kind,key,'manage');
     if(!p.show&&parts[4]==='atlas'&&['access','exploration'].includes(parts[5]))fail('Доступом гравців керує співведучий.',403);
     if(!p.show&&Object.hasOwn(b,'visibility')){let current=null;if(parts[4]==='places'&&parts[5])current=await ctx.db.prepare('SELECT visibility FROM world_places WHERE id=? AND world_id=?').bind(parts[5],key).first();if(parts[4]==='atlas'&&parts[5]==='maps'&&parts[7]==='objects'&&parts[8])current=await ctx.db.prepare('SELECT visibility FROM atlas_objects WHERE id=? AND world_id=?').bind(parts[8],key).first();if(parts[4]==='atlas'&&parts[5]==='routes'&&parts[6])current=await ctx.db.prepare('SELECT visibility FROM world_routes WHERE id=? AND world_id=?').bind(parts[6],key).first();if(parts[4]==='atlas'&&parts[5]==='structure'&&parts[6]==='links'&&parts[7])current=await ctx.db.prepare('SELECT visibility FROM world_navigation_links WHERE world_id=? AND id=?').bind(key,parts[7]).first();if(changesVisibility(b,current))fail('Показом гравцям керує співведучий.',403);}
    }
    if(!p.notes&&(parts[4]==='atlas'&&['notes','backup','import'].includes(parts[5])||['backup','import','history'].includes(parts[4])))fail('Немає доступу до нотаток ведучого.',403);
   }
  }
 }else if(parts[2]==='campaigns'&&parts[3]){
  const initialized=await ctx.db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='campaigns'").first(),c=initialized?await ctx.db.prepare('SELECT world_id FROM campaigns WHERE id=?').bind(parts[3]).first():null;if(c){kind='world';key=c.world_id;p=await staffPermission(ctx,kind,key);if(p.read&&!p.owner&&write){if(!p.edit)fail('Дошка доступна лише для перегляду.',403);if(parts.length===4&&request.method==='DELETE')await requireStaff(ctx,kind,key,'manage');if(parts.length===4&&request.method==='PUT'&&!p.show)fail('Налаштуванням кампанії керує співведучий.',403);if(!p.notes&&Object.hasOwn(b,'secret'))fail('Таємна відповідь недоступна.',403);if(!p.show&&visibilityKeys.some(k=>Object.hasOwn(b,k))){let current=null;if(parts[4]==='objects'&&parts[5])current=await ctx.db.prepare('SELECT state FROM campaign_objects WHERE id=? AND campaign_id=?').bind(parts[5],parts[3]).first();if(changesVisibility(b,current))fail('Відкриттям доказів керує співведучий.',403);}}}
 }else if(parts[2]==='library'&&parts[3]){kind='game';key=parts[3];p=await staffPermission(ctx,kind,key);const rights=await materialPermissions(ctx,'room_material',key),target=parts[4]==='cards'?parts[5]:b.parent_id||url.searchParams.get('parent'),right=target?rights.get(target):p;
  if(write)await guardMaterialSubtree(ctx,'room_material',key,target,request,parts,b,rights,p);
  if(write&&!p.owner&&!right?.edit)fail('Недостатньо прав редагування матеріалу.',403);if(write&&!p.owner&&right?.read){const current=target?await ctx.db.prepare('SELECT audience,targets FROM room_material_cards WHERE id=? AND game_id=?').bind(target,key).first():null;if(current)current.targets=JSON.parse(current.targets);await guardMaterialWrite(ctx,right,b,current);}
  if(!p.read&&[...rights.values()].some(v=>v.read)){ctx.limitedGame=key;p={...p,read:true,edit:[...rights.values()].some(v=>v.edit),limited:true};}if(right?.read)ctx.responsePermission=right;
 }

 if(parts[2]==='bridge'){
  const game=b.args?.target_game||b.game||b.values?.game_id||b.filters?.find(f=>f[0]==='eq'&&f[1]==='game_id')?.[2],member=ctx.members.find(m=>m.game_id===game),right=member?.staff;
  if(right){kind='game';key=game;p=right;const rpc=b.kind==='rpc',read=rpc?['get_tabletop_state','get_evidence_background','get_evidence_image','get_room_schedule','get_room_map','get_room_profiles','get_room_announcement','get_room_state','keeper_room_account_names'].includes(b.name):b.kind==='realtime'?(!b.action||b.action==='track'):!b.op||b.op==='select';
   const personal=b.kind==='realtime'&&['track','send'].includes(b.action)||['send_room_message','record_dice_roll','set_my_display_name','set_my_room_portrait'].includes(b.name)||['room_messages','dice_rolls'].includes(b.table)&&b.op==='insert';
   ctx.bridgeIsMutation=!read&&!personal;
   if(!read&&!personal){if(!right.edit)fail('Пригода доступна лише для перегляду.',403);if(!right.show&&rpc&&!['set_game_cover','create_hidden_material'].includes(b.name))fail('Керування грою доступне співведучому.',403);if(!right.show&&b.table==='hidden_materials'&&b.values&&['revealed_at','audience','target_user_id'].some(k=>b.values[k]!==undefined&&b.values[k]!==null&&b.values[k]!=='hidden'))fail('Показом доказів керує співведучий.',403);}
   if(!right.notes&&(b.table==='private_notes'||b.name==='get_evidence_image'&&b.args?.secret))fail('Нотатки ведучого недоступні.',403);
  }
 }
 if(p?.read&&!p.owner){ctx.responsePermission=ctx.responsePermission||p;ctx.staffScope={kind,key,permission:p};ctx.staffMutation=parts[2]==='bridge'?!!ctx.bridgeIsMutation:write;if(p.admin&&ctx.staffMutation){if(!ctx.adminEdit)fail('Спочатку ввімкніть редагування адміністратора.',403);await auditStatement(ctx.db,ctx.user.id,'admin_edit_started',kind,key,{method:request.method,path:url.pathname}).run();}}
 return ctx.staffScope;
}
export async function collaborationResponse(ctx,response){
 const p=ctx.responsePermission;if(!p||!response.headers.get('Content-Type')?.includes('json'))return response;const data=await response.json();let out=p.notes?data:stripSecrets(data);
 function capabilities(v){if(Array.isArray(v))return v.map(capabilities);if(!v||typeof v!=='object')return v;const o={};for(const [k,value]of Object.entries(v))o[k]=k==='canEdit'?!!p.edit:k==='canCreate'?!!p.edit:capabilities(value);return o;}
 out=capabilities(out);out.staff_access={role:p.role||'viewer',canEdit:!!p.edit,canShow:!!p.show,canReadNotes:!!p.notes,canManage:!!p.manage};
 const headers=new Headers(response.headers);headers.set('Cache-Control','private, no-store');headers.delete('ETag');if(ctx.staffScope?.permission.admin&&ctx.adminEdit&&ctx.staffMutation)await auditStatement(ctx.db,ctx.user.id,'admin_edit_finished',ctx.staffScope.kind,ctx.staffScope.key,{method:ctx.request.method,path:new URL(ctx.request.url).pathname,status:response.status}).run();return Response.json(out,{status:response.status,headers});
}
