import {ensureGeography} from './geography.mjs';
import {ensureViewer} from './world-viewer-schema.mjs';
import {presentation,readablePresentation} from './world-structure.mjs';
import {ensureStructure} from './world-structure-schema.mjs';
import {staffPermission,staffDTO,materialPermissions} from './collaboration-access.mjs';
import {ensurePreviews,previewAsset,placePreview} from './world-preview.mjs';
import {ensureEditor,LOCATION_KINDS} from './world-editor-schema.mjs';
import {ensureContinuity} from './world-continuity-schema.mjs';
import {ensureAtlas} from './atlas-schema.mjs';
import {handleAtlas} from './atlas.mjs';
import {policy,CAP,placeProjection,decodeCaps} from './atlas-policy.mjs';
import {handleWorldLibrary} from './world-library.mjs';
import {mapDTO} from './atlas-maps.mjs';
import {ensureWorldSchema} from './world-schema.mjs';
import {ensureMaterialLibrary,mayReadMaterial} from './material-library.mjs';
import {fileChunks,readChunkedFile} from './file-storage.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const id=value=>{if(typeof value!=='string'||!uuid.test(value))fail('Некоректний ідентифікатор.');return value;};
const now=()=>new Date().toISOString();
const pageNumber=url=>{const value=Number(url.searchParams.get('page')||0);if(!Number.isSafeInteger(value)||value<0||value>10000)fail('Некоректна сторінка.');return value;};
const revision=value=>{if(!Number.isSafeInteger(value)||value<1)fail('Потрібна актуальна версія запису.');return value;};
const text=(value,max,required=false)=>{if(typeof value!=='string'||value.length>max||required&&!value.trim())fail('Перевір назву або довжину опису.');return required?value.trim():value;};
const choices=(value,values)=>{if(!values.includes(value))fail('Невідоме значення поля.');return value;};
const ids=(value,max)=>{if(!Array.isArray(value)||value.length>max)fail('Забагато вкладень.');return [...new Set(value.map(id))];};
function keys(data,allowed){if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(key=>!allowed.includes(key)))fail('Некоректні поля запису.');}
async function body(request){const raw=await request.text();if(raw.length>65536)fail('Запис завеликий.',413);try{return JSON.parse(raw);}catch{fail('Некоректний JSON.');}}
function changed(result){if(!result?.meta?.changes)fail('Запис уже змінено. Онови його перед збереженням.',409);}

async function worldAccess(ctx,worldId,url,write=false){
 const world=await ctx.db.prepare('SELECT * FROM worlds WHERE id=?').bind(id(worldId)).first();if(!world)fail('Світ недоступний.',404);
 const actualOwner=world.owner_id===ctx.user.id,permission=await staffPermission(ctx,'world',world.id);let owner=actualOwner||permission.read,limited=false;if(!owner&&['keeper','admin'].includes(ctx.role)&&(/\/library(?:\/|$)/.test(url.pathname)||/\/(?:atlas\/assets|files)(?:\/|$)/.test(url.pathname))){const rights=await materialPermissions(ctx,'world_material',world.id);limited=[...rights.values()].some(p=>p.read);}
 if(write&&!permission.edit&&!limited)fail('Недостатньо прав редагування світу.',403);
 let game=null;
 if(!owner&&!limited){
  game=url.searchParams.get('game_id');if(!game||world.archived)fail('Світ недоступний.',404);id(game);
  if(!ctx.members.some(m=>m.game_id===game)||!await ctx.db.prepare('SELECT 1 AS ok FROM game_worlds WHERE game_id=? AND world_id=?').bind(game,world.id).first())fail('Світ недоступний.',404);
 }
 return {world,owner,actualOwner,canEdit:permission.edit||limited&&(!!ctx.responsePermission?.edit||ctx.uploadOnlyWorld===world.id),staff:!actualOwner&&owner,notes:limited?!!ctx.responsePermission?.notes:permission.notes,permission,limited,game};
}
function writable(access){if(access.canEdit===false)fail('Світ доступний лише для перегляду.',403);if(access.world.archived)fail('Спочатку віднови світ з архіву.',409);}
async function visiblePlace(db,access,place,ctx){
 if(!place||place.world_id!==access.world.id)fail('Місце недоступне.',404);
 if(!access.owner&&!(await policy(ctx,access)).place(place.id))fail('Місце недоступне.',404);
 return place;
}
const placeRow=(db,world,place)=>db.prepare('SELECT * FROM world_places WHERE world_id=? AND id=?').bind(world,id(place)).first();
function worldDTO(world,owner){const out={...world};out.archived=!!out.archived;if(!owner)delete out.owner_id;return out;}
function fileDTO(file,game=null){const {path,sha256,...out}=file;out.url='/api/migration/worlds/'+file.world_id+'/files/'+file.id+(game?'?game_id='+encodeURIComponent(game):'');return out;}

async function materialLinks(ctx,access,place){
 const rows=(await ctx.db.prepare('SELECT c.id,c.game_id,c.title,substr(c.body,1,180) AS body,c.audience,c.targets,c.parent_id FROM world_place_materials l JOIN room_material_cards c ON c.id=l.card_id WHERE l.place_id=? ORDER BY l.sort_order,c.id').bind(place.id).all()).results;
 const result=[],maps=new Map();
 for(const row of rows){
  const membership=ctx.members.find(m=>m.game_id===row.game_id);if(!membership||!access.owner&&row.game_id!==access.game)continue;
  if(!maps.has(row.game_id))maps.set(row.game_id,new Map((await ctx.db.prepare('SELECT id,parent_id,audience,targets FROM room_material_cards WHERE game_id=?').bind(row.game_id).all()).results.map(card=>[card.id,card])));
  if(membership.shared)maps.get(row.game_id).staffPermissions=await materialPermissions(ctx,'room_material',row.game_id);if(!mayReadMaterial(maps.get(row.game_id),row,ctx.user.id,membership.role==='keeper'))continue;
  result.push({id:row.id,game_id:row.game_id,title:row.title,excerpt:row.body.slice(0,180),url:'/api/migration/library/'+row.game_id+'/cards/'+row.id});
 }return result;
}
async function currentMap(ctx,access,placeId,legacyFileId,mask){
 const claimed=await ctx.db.prepare('SELECT * FROM atlas_maps WHERE world_id=? AND place_id IS ?').bind(access.world.id,placeId).first();
 if(claimed){const atlas=await mapDTO(ctx,access,claimed);return {map:atlas?.version?(atlas.version.preview||atlas.version.source):null,atlas_map:atlas};}
 const file=mask&CAP.map&&legacyFileId?await ctx.db.prepare('SELECT * FROM world_files WHERE id=? AND world_id=?').bind(legacyFileId,access.world.id).first():null;
 const map=file?fileDTO(file,access.game):null;if(map&&!(mask&CAP.name))delete map.name;return {map};
}
async function detail(ctx,access,place){
 await visiblePlace(ctx.db,access,place,ctx);const p=await policy(ctx,access),mask=p.place(place.id);
 const images=mask&CAP.description?(await ctx.db.prepare('SELECT f.* FROM world_place_images l JOIN world_files f ON f.id=l.file_id WHERE l.place_id=? ORDER BY l.sort_order,f.id').bind(place.id).all()).results:[];
 const extraImages=mask&CAP.description?(await ctx.db.prepare('SELECT a.* FROM world_place_asset_images g JOIN atlas_assets a ON a.id=g.asset_id WHERE g.place_id=? ORDER BY g.sort_order,a.id').bind(place.id).all()).results:[];
 const {write_token,...fields}=await placeProjection(ctx,access,place),maps=await currentMap(ctx,access,place.id,place.map_file_id,mask);
 const materials=mask&CAP.material?await materialLinks(ctx,access,place):[];
 if(mask&CAP.material){const docs=(await ctx.db.prepare('SELECT c.id,c.title,substr(c.body,1,180) AS body FROM world_place_documents d JOIN world_library_cards c ON c.id=d.material_id WHERE d.place_id=? ORDER BY d.sort_order,c.id').bind(place.id).all()).results;for(const doc of docs){const m=p.material(doc.id);if(m&CAP.material)materials.push({id:doc.id,scope:'world',...(m&CAP.name?{title:doc.title}:{}),excerpt:doc.body.slice(0,180),url:'/api/migration/worlds/'+access.world.id+'/library/cards/'+doc.id+(access.game?'?game_id='+access.game:'')});}}
 if(!access.owner){if(!maps.map)delete fields.map_file_id;else fields.map_file_id=maps.map.id;}
 return {...fields,structure:await presentation(ctx,access,place.id),preview_image:await previewAsset(ctx,access,place.id,mask),location_kind:(mask&CAP.marker)?(await ctx.db.prepare('SELECT location_kind FROM world_place_details WHERE place_id=?').bind(place.id).first())?.location_kind||'other':undefined,archived:!!(await ctx.db.prepare('SELECT archived FROM world_place_archives WHERE place_id=?').bind(place.id).first())?.archived,...maps,images:[...extraImages.map(file=>({id:file.id,storage:'asset',created_at:file.created_at,width:file.width,height:file.height,url:'/api/migration/worlds/'+access.world.id+'/atlas/assets/'+file.id+(access.game?'?game_id='+access.game:''),...(mask&CAP.name?{name:file.name}:{})})),...images.map(file=>{const dto={...fileDTO(file,access.game),storage:'legacy'};if(!(mask&CAP.name))delete dto.name;return dto;})],materials};
}
async function publicWorld(ctx,access){if(access.owner)return {...worldDTO(access.world,true),staff_access:staffDTO(access.permission||await staffPermission(ctx,'world',access.world.id))};const p=await policy(ctx,access),result={id:access.world.id,capabilities:decodeCaps(p.root)};if(p.root&CAP.name)result.title=access.world.title;if(p.root&CAP.description){result.summary=access.world.summary;result.era=access.world.era;}return result;}

async function validatePlace(ctx,access,data,current=null){
 keys(data,['revision','parent_id','type','title','summary','description','atmosphere','map_file_id','sort_order','status','visibility','image_ids','material_ids','asset_image_ids','location_kind','hover_asset_id']);
 const row={...(current||{parent_id:null,type:'location',title:'',summary:'',description:'',atmosphere:'',map_file_id:null,sort_order:0,status:'draft',visibility:'hidden'}),...data};
 row.title=text(row.title,150,true);for(const [key,max]of [['summary',1000],['description',30000],['atmosphere',500]])row[key]=text(row[key],max);
 choices(row.type,['region','country','city','location','interior','other']);choices(row.status,['draft','ready']);choices(row.visibility,['hidden','public']);
 if(!Number.isSafeInteger(row.sort_order)||Math.abs(row.sort_order)>1000000)fail('Перевір порядок відображення.');
 if(row.parent_id!==null){id(row.parent_id);if(!await placeRow(ctx.db,access.world.id,row.parent_id))fail('Батьківське місце належить іншому світу або недоступне.');}
 if(row.map_file_id!==null){id(row.map_file_id);if(!await ctx.db.prepare('SELECT id FROM world_files WHERE world_id=? AND id=?').bind(access.world.id,row.map_file_id).first())fail('Карта має належати цьому світу.');}
 if(data.hover_asset_id!==undefined&&data.hover_asset_id!==null){id(data.hover_asset_id);const a=await ctx.db.prepare("SELECT id FROM atlas_assets WHERE id=? AND world_id=? AND state='ready' AND kind='preview' AND size<=131072 AND width<=640 AND height<=640").bind(data.hover_asset_id,access.world.id).first();if(!a)fail('Обери мініатюру до 128 КБ та 640×640 пікселів.');}
 if(data.location_kind!==undefined&&!LOCATION_KINDS.includes(data.location_kind))fail('Невідомий тип локації.');
 if(data.asset_image_ids!==undefined){row.asset_image_ids=ids(data.asset_image_ids,12);const found=(await ctx.db.prepare("SELECT id FROM atlas_assets WHERE world_id=? AND state='ready' AND type IN ('image/png','image/jpeg','image/webp') AND id IN (SELECT value FROM json_each(?))").bind(access.world.id,JSON.stringify(row.asset_image_ids)).all()).results;if(found.length!==row.asset_image_ids.length)fail('Зображення іншого світу недоступне.');}
 if(data.image_ids!==undefined){row.image_ids=ids(data.image_ids,12);if(row.image_ids.length){const found=(await ctx.db.prepare('SELECT id FROM world_files WHERE world_id=? AND id IN ('+row.image_ids.map(()=>'?').join(',')+')').bind(access.world.id,...row.image_ids).all()).results;if(found.length!==row.image_ids.length)fail('Зображення має належати цьому світу.');}}
 if(data.material_ids!==undefined){row.material_ids=ids(data.material_ids,30);if(row.material_ids.length){const found=(await ctx.db.prepare('SELECT id,game_id FROM room_material_cards WHERE id IN ('+row.material_ids.map(()=>'?').join(',')+')').bind(...row.material_ids).all()).results;if(found.length!==row.material_ids.length||found.some(card=>!ctx.members.some(m=>m.game_id===card.game_id&&m.role==='keeper')))fail('Обери матеріали з бібліотеки своїх пригод.',403);}}
 return row;
}
async function savePlace(ctx,access,request,placeId){
 writable(access);const db=ctx.db,data=await body(request),current=placeId?await placeRow(db,access.world.id,placeId):null;
 if(placeId&&!current)fail('Місце недоступне.',404);
 if(current&&data.map_file_id!==undefined&&data.map_file_id!==current.map_file_id&&await db.prepare('SELECT id FROM atlas_maps WHERE world_id=? AND place_id=?').bind(access.world.id,current.id).first())fail('Карта має історію версій. Змінюй її через «Карти й маршрути».',409);
 const row=await validatePlace(ctx,access,data,current),stamp=now(),token=crypto.randomUUID(),newId=current?.id||crypto.randomUUID();
 const fields=['parent_id','type','title','summary','description','atmosphere','map_file_id','sort_order','status','visibility'];
 const exists='EXISTS(SELECT 1 FROM worlds WHERE id=? AND owner_id=? AND archived=0)';
 const args=fields.map(key=>row[key]);let first;
 if(current){const expected=revision(data.revision);first=db.prepare('UPDATE world_places SET '+fields.map(key=>key+'=?').join(',')+',revision=revision+1,updated_at=?,write_token=? WHERE id=? AND world_id=? AND revision=? AND '+exists).bind(...args,stamp,token,newId,access.world.id,expected,access.world.id,access.world.owner_id);}
 else{first=db.prepare('INSERT INTO world_places(id,world_id,'+fields.join(',')+',created_at,updated_at,write_token) SELECT '+Array(fields.length+5).fill('?').join(',')+' WHERE '+exists).bind(newId,access.world.id,...args,stamp,stamp,token,access.world.id,access.world.owner_id);}
 const guard='EXISTS(SELECT 1 FROM world_places WHERE id=? AND write_token=?)',guardArgs=[newId,token],statements=[first];
 for(const [key,table,column]of [['image_ids','world_place_images','file_id'],['material_ids','world_place_materials','card_id'],['asset_image_ids','world_place_asset_images','asset_id']])if(row[key]!==undefined){
  statements.push(db.prepare('DELETE FROM '+table+' WHERE place_id=? AND '+guard).bind(newId,...guardArgs));
  for(const [i,linked]of row[key].entries())statements.push(db.prepare('INSERT INTO '+table+'(world_id,place_id,'+column+',sort_order) SELECT ?,?,?,? WHERE '+guard).bind(access.world.id,newId,linked,i,...guardArgs));
 }
 if(data.hover_asset_id!==undefined){statements.push(db.prepare('DELETE FROM world_place_previews WHERE place_id=? AND '+guard).bind(newId,...guardArgs));if(data.hover_asset_id)statements.push(db.prepare('INSERT INTO world_place_previews(world_id,place_id,asset_id,updated_at) SELECT ?,?,?,? WHERE '+guard).bind(access.world.id,newId,data.hover_asset_id,stamp,...guardArgs));}
 if(data.location_kind!==undefined)statements.push(db.prepare('INSERT INTO world_place_details(world_id,place_id,location_kind,updated_at) SELECT ?,?,?,? WHERE '+guard+' ON CONFLICT(place_id) DO UPDATE SET location_kind=excluded.location_kind,updated_at=excluded.updated_at').bind(access.world.id,newId,data.location_kind,stamp,...guardArgs));
 statements.push(db.prepare('UPDATE worlds SET revision=revision+1,updated_at=? WHERE id=? AND '+guard).bind(stamp,access.world.id,...guardArgs));const results=await db.batch(statements);changed(results[0]);
 return json({place:await detail(ctx,access,await placeRow(db,access.world.id,newId))},current?200:201);
}

function dimensions(bytes,type){
 const b=new Uint8Array(bytes),v=new DataView(bytes);let width,height;
 if(type==='image/png'&&b.length>=24&&[137,80,78,71,13,10,26,10].every((n,i)=>b[i]===n)){width=v.getUint32(16);height=v.getUint32(20);}
 if(type==='image/jpeg'&&b[0]===255&&b[1]===216){for(let offset=2;offset+9<b.length;){if(b[offset]!==255)break;const marker=b[offset+1];if(marker===217||marker===218)break;if(marker===216||marker===1||marker>=208&&marker<=215){offset+=2;continue;}const length=v.getUint16(offset+2);if(length<2)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){height=v.getUint16(offset+5);width=v.getUint16(offset+7);break;}offset+=2+length;}}
 if(type==='image/webp'&&b.length>=30&&String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP'){
  const tag=String.fromCharCode(...b.slice(12,16));if(tag==='VP8X'){width=1+b[24]+(b[25]<<8)+(b[26]<<16);height=1+b[27]+(b[28]<<8)+(b[29]<<16);}
  else if(tag==='VP8 '&&b[23]===157&&b[24]===1&&b[25]===42){width=v.getUint16(26,true)&16383;height=v.getUint16(28,true)&16383;}
  else if(tag==='VP8L'&&b[20]===47){const n=v.getUint32(21,true);width=1+(n&16383);height=1+((n>>>14)&16383);}
 }
 if(!width||!height||width>16000||height>16000||width*height>40000000)fail('Обери PNG, JPEG або WebP до 40 мегапікселів.');
 return {width,height};
}
async function upload(ctx,access,request,url){
 writable(access);const length=Number(request.headers.get('Content-Length'));if(length>8388608)fail('Зображення завелике: максимум 8 МБ.',413);
 const bytes=await request.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>8388608)fail('Зображення завелике: максимум 8 МБ.',413);
 const type=request.headers.get('Content-Type'),size=dimensions(bytes,type),digest=await crypto.subtle.digest('SHA-256',bytes),sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 const old=await ctx.db.prepare('SELECT * FROM world_files WHERE world_id=? AND sha256=?').bind(access.world.id,sha256).first();if(old)return json({file:fileDTO(old)});
 const fileId=crypto.randomUUID(),path='world/'+access.world.id+'/'+fileId,name=text(url.searchParams.get('name')||'Зображення',200,true);
 const statement=ctx.db.prepare('INSERT INTO world_files(id,world_id,path,name,type,size,width,height,sha256,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM worlds WHERE id=? AND owner_id=? AND archived=0)').bind(fileId,access.world.id,path,name,type,bytes.byteLength,size.width,size.height,sha256,now(),access.world.id,access.world.owner_id);
 const stored=await ctx.db.batch([statement,...fileChunks(ctx.db,path,bytes,true)]);changed(stored[0]);if(!access.actualOwner)await ctx.db.prepare("INSERT OR IGNORE INTO staff_uploads(kind,object_id,user_id,container_id,created_at) VALUES('world_file',?,?,?,?)").bind(fileId,ctx.user.id,access.world.id,now()).run();
 return json({file:fileDTO(await ctx.db.prepare('SELECT * FROM world_files WHERE id=?').bind(fileId).first())},201);
}
export async function assetAccess(db,access,fileId,ctx){
 const file=await db.prepare('SELECT * FROM world_files WHERE world_id=? AND id=?').bind(access.world.id,id(fileId)).first();if(!file)fail('Файл недоступний.',404);
 if(ctx&&await db.prepare("SELECT 1 FROM staff_uploads WHERE kind='world_file' AND object_id=? AND user_id=? AND container_id=?").bind(fileId,ctx.user.id,access.world.id).first())return file;
 if(!access.owner||access.notes===false){const p=await policy(ctx,access),claimed=(await db.prepare('SELECT m.*,a.legacy_file_id FROM atlas_maps m LEFT JOIN atlas_map_versions v ON v.id=m.current_version_id LEFT JOIN atlas_assets a ON a.id=v.source_id WHERE m.world_id=?').bind(access.world.id).all()).results,byPlace=new Map(claimed.map(m=>[m.place_id,m]));let allowed=false;
 const root=byPlace.get(null);if(file.id===access.world.map_file_id&&!root&&p.root&CAP.map)allowed=true;
 for(const map of claimed)if(map.legacy_file_id===file.id&&p.map(map)&CAP.map)allowed=true;
 const places=(await db.prepare('SELECT id,map_file_id FROM world_places WHERE world_id=? AND map_file_id=?').bind(access.world.id,file.id).all()).results;for(const place of places)if(!byPlace.has(place.id)&&p.place(place.id)&CAP.map)allowed=true;
 const images=(await db.prepare('SELECT place_id FROM world_place_images WHERE world_id=? AND file_id=?').bind(access.world.id,file.id).all()).results;if(images.some(image=>p.place(image.place_id)&CAP.description))allowed=true;if(!allowed)fail('Файл недоступний.',404);
 }return file;
}

async function handleWorldsInner(request,ctx,url){
 await ensureMaterialLibrary(ctx.db);await ensureWorldSchema(ctx.db);await ensureAtlas(ctx.db);await ensureContinuity(ctx.db);await ensureEditor(ctx.db);await ensurePreviews(ctx.db);await ensureStructure(ctx.db);await ensureViewer(ctx.db);await ensureGeography(ctx.db);
 try{
  const parts=url.pathname.slice('/api/migration/worlds'.length).split('/').filter(Boolean),db=ctx.db;
  if(!parts.length){
   if(request.method==='GET'){
    const game=url.searchParams.get('game_id');if(game){id(game);if(!ctx.members.some(m=>m.game_id===game))fail('Кімната недоступна.',403);const world=await db.prepare('SELECT w.* FROM worlds w JOIN game_worlds g ON g.world_id=w.id WHERE g.game_id=? AND w.archived=0').bind(game).first();return json({world:world?await publicWorld(ctx,await worldAccess(ctx,world.id,url)):null});}
    const page=pageNumber(url),archived=url.searchParams.get('archived')==='1'?1:0;
    const rows=(await db.prepare('SELECT * FROM worlds WHERE owner_id=? AND archived=? ORDER BY updated_at DESC,id LIMIT 51 OFFSET ?').bind(ctx.user.id,archived,page*50).all()).results;
    return json({worlds:rows.slice(0,50).map(w=>worldDTO(w,true)),hasMore:rows.length>50,page});
   }
   if(request.method==='POST'){
    if(!['keeper','admin'].includes(ctx.role))fail('Створювати світи може ведучий.',403);const data=await body(request);keys(data,['title','summary','era']);
    const worldId=crypto.randomUUID(),stamp=now();const created=await db.prepare("INSERT INTO worlds(id,owner_id,title,summary,era,created_at,updated_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM account_roles WHERE user_id=? AND role IN ('admin','keeper'))").bind(worldId,ctx.user.id,text(data.title,150,true),text(data.summary??'',1000),text(data.era??'',100),stamp,stamp,ctx.user.id).run();if(!created.meta.changes)fail('Створювати світи може ведучий.',403);return json({world:worldDTO(await db.prepare('SELECT * FROM worlds WHERE id=?').bind(worldId).first(),true)},201);
   }fail('Метод недоступний.',405);
  }
  const access=await worldAccess(ctx,parts[0],url,!['GET','HEAD'].includes(request.method)&&!(parts[1]==='atlas'&&parts[2]==='exploration')),worldId=access.world.id;
  if(parts[1]==='atlas')return await handleAtlas(request,ctx,access,parts.slice(2),url);
  if(parts[1]==='library')return await handleWorldLibrary(request,ctx,access,parts.slice(2),url);
  if(parts.length===1){
   if(request.method==='GET')return json({world:await publicWorld(ctx,access),...await currentMap(ctx,access,null,access.world.map_file_id,(await policy(ctx,access)).root)});
   if(request.method==='PUT'){
    const data=await body(request);keys(data,['revision','title','summary','era','archived','map_file_id']);const row={...access.world,...data};if(data.archived!==undefined&&typeof data.archived!=='boolean')fail('Некоректний стан архіву.');
    if(data.map_file_id!==undefined&&data.map_file_id!==access.world.map_file_id&&await db.prepare('SELECT id FROM atlas_maps WHERE world_id=? AND place_id IS NULL').bind(worldId).first())fail('Карта має історію версій. Змінюй її через «Карти й маршрути».',409);
    if(row.map_file_id!==null&&!await db.prepare('SELECT id FROM world_files WHERE world_id=? AND id=?').bind(worldId,id(row.map_file_id)).first())fail('Карта має належати цьому світу.');
    const saved=await db.prepare('UPDATE worlds SET title=?,summary=?,era=?,archived=?,map_file_id=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=?').bind(text(row.title,150,true),text(row.summary,1000),text(row.era,100),row.archived?1:0,row.map_file_id,now(),worldId,access.world.owner_id,revision(data.revision)).run();changed(saved);return json({world:worldDTO(await db.prepare('SELECT * FROM worlds WHERE id=?').bind(worldId).first(),true)});
   }fail('Метод недоступний.',405);
  }
  if(parts[1]==='games'){
   if(!access.actualOwner&&ctx.role!=='admin')fail('Керування прив’язками доступне власнику світу.',403);
   if(parts.length===2&&request.method==='GET')return json({games:(await db.prepare(`SELECT g.id,g.title,gw.world_id,COALESCE(gw.revision,0) AS revision FROM games g JOIN game_members m ON m.game_id=g.id LEFT JOIN game_worlds gw ON gw.game_id=g.id WHERE m.user_id=? AND m.role='keeper' ORDER BY g.title,g.id`).bind(ctx.user.id).all()).results});
   if(parts.length===3&&['PUT','DELETE'].includes(request.method)){
    writable(access);const game=id(parts[2]);if(!ctx.members.some(m=>m.game_id===game&&m.role==='keeper'))fail('Потрібні права ведучого цієї пригоди.',403);
    const data=await body(request);keys(data,['revision']);if(!Number.isSafeInteger(data.revision)||data.revision<0)fail('Потрібна актуальна версія прив’язки.');let saved;
    if(request.method==='PUT')saved=await db.prepare(`INSERT INTO game_worlds(game_id,world_id,revision,updated_at) SELECT ?,?,1,? WHERE ?=0 AND EXISTS(SELECT 1 FROM worlds WHERE id=? AND owner_id=? AND archived=0) AND EXISTS(SELECT 1 FROM game_members WHERE game_id=? AND user_id=? AND role='keeper') ON CONFLICT(game_id) DO NOTHING`).bind(game,worldId,now(),data.revision,worldId,ctx.user.id,game,ctx.user.id).run();
    if(request.method==='PUT'&&data.revision>0)saved=await db.prepare(`UPDATE game_worlds SET world_id=?,revision=revision+1,updated_at=? WHERE game_id=? AND revision=? AND EXISTS(SELECT 1 FROM worlds WHERE id=? AND owner_id=? AND archived=0) AND EXISTS(SELECT 1 FROM game_members WHERE game_id=? AND user_id=? AND role='keeper')`).bind(worldId,now(),game,data.revision,worldId,ctx.user.id,game,ctx.user.id).run();
    if(request.method==='DELETE')saved=await db.prepare('UPDATE game_worlds SET world_id=NULL,revision=revision+1,updated_at=? WHERE game_id=? AND world_id=? AND revision=?').bind(now(),game,worldId,data.revision).run();
    changed(saved);return json({ok:true});
   }fail('Метод недоступний.',405);
  }
  if(parts[1]==='places'){
   if(parts.length===2&&request.method==='GET'){
    const page=pageNumber(url),parent=url.searchParams.get('parent_id'),all=access.owner&&url.searchParams.get('all')==='1';if(parent)await visiblePlace(db,access,await placeRow(db,worldId,parent),ctx);
    const cols=`p.id,p.world_id,p.parent_id,p.type,p.title,p.summary,p.atmosphere,p.map_file_id,p.sort_order,p.status,p.visibility,p.revision,p.created_at,p.updated_at,COALESCE((SELECT archived FROM world_place_archives a WHERE a.place_id=p.id),0) AS archived,COALESCE((SELECT location_kind FROM world_place_details d WHERE d.place_id=p.id),'other') AS location_kind`;
    const query=(url.searchParams.get('q')||'').toLocaleLowerCase().slice(0,150),p=await policy(ctx,access);
    const rows=(await db.prepare('SELECT '+cols+' FROM world_places p WHERE world_id=? '+(all?'':'AND parent_id IS ? ')+'ORDER BY sort_order,title,id LIMIT 5000').bind(worldId,...(all?[]:[parent||null])).all()).results,visible=[];
    for(const row of rows){const mask=p.place(row.id);if(!(mask&CAP.marker))continue;const projected=await placeProjection(ctx,access,row);delete projected.description;delete projected.write_token;if(query&&!((projected.title||'')+' '+(projected.summary||'')).toLocaleLowerCase().includes(query))continue;visible.push(projected);}
    return json({places:visible.slice(page*100,page*100+100),hasMore:visible.length>(page+1)*100,page,version:access.world.revision});
   }
   if(parts.length===2&&request.method==='POST')return await savePlace(ctx,access,request);
   if(parts.length===4&&parts[3]==='preview'&&request.method==='GET')return placePreview(ctx,access,await placeRow(db,worldId,parts[2]),url);
   if(parts.length===3&&request.method==='GET'){const place=await detail(ctx,access,await placeRow(db,worldId,parts[2]));if(url.searchParams.get('navigation')!=='1')return json({place});const permissions=await policy(ctx,access),ancestors=(await db.prepare('WITH RECURSIVE trail(id,parent_id,type,title,depth) AS(SELECT id,parent_id,type,title,0 FROM world_places WHERE id=? AND world_id=? UNION ALL SELECT p.id,p.parent_id,p.type,p.title,t.depth+1 FROM world_places p JOIN trail t ON t.parent_id=p.id WHERE p.world_id=? AND t.depth<29) SELECT id,type,title FROM trail ORDER BY depth DESC').bind(place.id,worldId,worldId).all()).results;return json({place,path:ancestors.filter(p=>permissions.place(p.id)&CAP.marker).map(p=>({id:p.id,type:p.type,...(permissions.place(p.id)&CAP.name?{title:p.title}:{title:'Місце'})}))});}
   if(parts.length===3&&request.method==='PUT')return await savePlace(ctx,access,request,parts[2]);
   if(parts.length===4&&parts[3]==='archive'&&request.method==='POST'){
    writable(access);const a=await body(request);keys(a,['revision','archived']);if(typeof a.archived!=='boolean')fail('Некоректний стан архіву.');const key=id(parts[2]),stamp=now(),expected=revision(a.revision),token=crypto.randomUUID();const result=await db.batch([db.prepare('UPDATE world_places SET revision=revision+1,updated_at=?,write_token=? WHERE world_id=? AND id=? AND revision=?').bind(stamp,token,worldId,key,expected),db.prepare('INSERT INTO world_place_archives(world_id,place_id,archived,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM world_places WHERE id=? AND write_token=?) ON CONFLICT(place_id) DO UPDATE SET archived=excluded.archived,updated_at=excluded.updated_at').bind(worldId,key,Number(a.archived),stamp,key,token),db.prepare('UPDATE worlds SET revision=revision+1,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM world_places WHERE id=? AND write_token=?)').bind(stamp,worldId,key,token)]);changed(result[0]);return json({ok:true,revision:expected+1});
   }
   if(parts.length===3&&request.method==='DELETE'){writable(access);const a=await body(request);keys(a,['revision','children']);if(a.children!=='reject')fail('Для видалення явно оберіть children=reject. Дочірні дані автоматично не видаляються.');const child=await db.prepare('SELECT COUNT(*) AS n FROM world_places WHERE world_id=? AND parent_id=?').bind(worldId,parts[2]).first();if(child.n)fail('Місце містить '+child.n+' дочірніх об’єктів. Перемістіть їх або архівуйте батьківське місце; дані збережено.',409);const result=await db.prepare('DELETE FROM world_places WHERE world_id=? AND id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM world_places child WHERE child.parent_id=world_places.id)').bind(worldId,id(parts[2]),revision(a.revision)).run();changed(result);return json({ok:true});}
   fail('Метод недоступний.',405);
  }
  if(parts[1]==='files'){
   if(parts.length===2&&request.method==='GET'&&access.owner){const rows=(await db.prepare('SELECT * FROM world_files WHERE world_id=? ORDER BY created_at DESC,id LIMIT 101 OFFSET ?').bind(worldId,pageNumber(url)*100).all()).results;const visible=[];for(const file of rows.slice(0,100)){try{await assetAccess(db,access,file.id,ctx);visible.push(fileDTO(file));}catch(e){if(e.status!==404)throw e;}}return json({files:visible,hasMore:rows.length>100});}
   if(parts.length===2&&request.method==='POST')return await upload(ctx,access,request,url);
   if(parts.length===3&&request.method==='GET'){const file=await assetAccess(db,access,parts[2],ctx);return readChunkedFile(db,file.path,file.type);}
   if(parts.length===3&&request.method==='DELETE'){
    writable(access);const file=await assetAccess(db,access,parts[2],ctx);const deleted=await db.batch([db.prepare('DELETE FROM world_files WHERE id=? AND world_id=? AND EXISTS(SELECT 1 FROM worlds WHERE id=? AND owner_id=? AND archived=0)').bind(file.id,worldId,worldId,access.world.owner_id),db.prepare('DELETE FROM migration_file_chunks WHERE path=? AND NOT EXISTS(SELECT 1 FROM world_files WHERE path=?)').bind(file.path,file.path)]);changed(deleted[0]);return json({ok:true});
   }fail('Метод недоступний.',405);
  }
  fail('Розділ не знайдено.',404);
 }catch(error){
  const diagnostic=[error.message,error.cause?.message].join(' ');
  if(/WORLD_PLACE_CYCLE/.test(diagnostic))fail('Місце не може бути власним предком.');
  if(/WORLD_STORAGE_LIMIT/.test(diagnostic))fail('Досягнуто ліміту сховища карт світу (96 МБ). Видали невикористані файли.',409);
  if(/FOREIGN KEY constraint/.test(diagnostic))fail('Файл або місце використовується чи належить іншому світу.',409);
  if(/UNIQUE constraint/.test(diagnostic))fail('Запис уже існує. Онови список.',409);
  throw error;
 }
}

// Revalidate metadata only after the complete authorization path. Never cache secrets or binary bodies here.
export async function handleWorlds(request,ctx,url){
 const response=await handleWorldsInner(request,ctx,url);
 if(request.method!=='GET'||response.status!==200||!/\/worlds(?:\/[a-f0-9-]+)?(?:\/places(?:\/[a-f0-9-]+)?|\/atlas\/(?:maps(?:\/[a-f0-9-]+)?|routes))?$/.test(url.pathname))return response;
 const bytes=await response.clone().arrayBuffer();if(bytes.byteLength>262144)return response;
 const tag='"'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')+'"',headers=new Headers(response.headers);headers.set('ETag',tag);headers.set('Cache-Control','private, no-cache');headers.set('Vary','Cookie');if(request.headers.get('If-None-Match')===tag)return new Response(null,{status:304,headers});return new Response(response.body,{status:response.status,headers});
}

export async function mayOpenWorldCommand(ctx,command,game){try{if(!command||typeof command!=='object'||!ctx.members.some(m=>m.game_id===game))return false;id(command.world_id);id(command.place_id);if(command.view_id!==null&&command.view_id!==undefined)id(command.view_id);if(!await ctx.db.prepare('SELECT 1 FROM game_worlds WHERE world_id=? AND game_id=?').bind(command.world_id,game).first())return false;await ensureWorldSchema(ctx.db);await ensureAtlas(ctx.db);await ensureStructure(ctx.db);await ensureViewer(ctx.db);await ensureGeography(ctx.db);if(!await ctx.db.prepare('SELECT 1 FROM world_places WHERE world_id=? AND id=?').bind(command.world_id,command.place_id).first())return false;const access=await worldAccess(ctx,command.world_id,new URL('https://portal/?game_id='+encodeURIComponent(game))),p=await policy(ctx,access),mask=p.place(command.place_id);return !!(mask&CAP.marker)&&!!(mask&(command.view_id?CAP.map|CAP.description:CAP.description))&&await readablePresentation(ctx,access,command.place_id,command.view_id);}catch(e){if(e.status===400||e.status===403||e.status===404)return false;throw e;}}
