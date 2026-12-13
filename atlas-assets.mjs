import {fail,json,id,string,integer,keys,body,changed,owner,now} from './atlas-core.mjs';
import {CAP,policy} from './atlas-policy.mjs';
import {imageMetadata,checkImageLimits} from './public/image-metadata.mjs';
const PART=262144;
async function readPart(request,max){const reader=request.body?.getReader();if(!reader)return new Uint8Array();const parts=[];let length=0;try{for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){await reader.cancel();fail('Частина завелика.',413);}parts.push(value);}}finally{reader.releaseLock();}const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}return bytes;}

const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
export function assetDTO(row,game,showName=true){return {id:row.id,...(showName?{name:row.name}:{}),type:row.type,size:row.size,width:row.width,height:row.height,aspect_ratio:row.height?row.width/row.height:null,kind:row.kind,state:row.state,created_at:row.created_at,validation:'container',url:'/api/migration/worlds/'+row.world_id+'/atlas/assets/'+row.id+(game?'?game_id='+encodeURIComponent(game):'')};}
export async function assetRow(ctx,access,assetId){
 let row=await ctx.db.prepare('SELECT * FROM atlas_assets WHERE world_id=? AND id=?').bind(access.world.id,id(assetId)).first();
 if(!row&&access.owner){const old=await ctx.db.prepare('SELECT * FROM world_files WHERE world_id=? AND id=?').bind(access.world.id,assetId).first();if(old){await ctx.db.prepare("INSERT OR IGNORE INTO atlas_assets(id,world_id,legacy_file_id,path,name,type,size,width,height,kind,state,created_at) VALUES(?,?,?,?,?,?,?,?,?,'source','ready',?)").bind(old.id,old.world_id,old.id,old.path,old.name,old.type,old.size,old.width,old.height,old.created_at).run();row=await ctx.db.prepare('SELECT * FROM atlas_assets WHERE id=?').bind(old.id).first();}}
 if(!row)fail('Файл недоступний.',404);return row;
}
export async function mayReadMap(ctx,access,map){if(access.owner)return true;const p=await policy(ctx,access);return !!(p.map(map)&CAP.map);}
export async function mayReadAsset(ctx,access,asset){
 if(access.owner)return true;if(asset.state!=='ready')return false;
 const maps=(await ctx.db.prepare('SELECT DISTINCT m.* FROM atlas_maps m JOIN atlas_map_versions v ON v.id=m.current_version_id LEFT JOIN atlas_tiles t ON t.version_id=v.id WHERE m.world_id=? AND (v.source_id=? OR v.preview_id=? OR t.asset_id=?)').bind(access.world.id,asset.id,asset.id,asset.id).all()).results;
 for(const map of maps)if(await mayReadMap(ctx,access,map))return true;const p=await policy(ctx,access);const galleries=(await ctx.db.prepare('SELECT place_id FROM world_place_asset_images WHERE world_id=? AND asset_id=?').bind(access.world.id,asset.id).all()).results;if(galleries.some(g=>p.place(g.place_id)&CAP.description))return true;const cards=(await ctx.db.prepare('SELECT id FROM world_library_cards WHERE world_id=? AND file_path=?').bind(access.world.id,asset.path).all()).results;return cards.some(card=>p.material(card.id)&CAP.material);
}
async function streamAsset(ctx,row,request){
 let start=0,end=row.size-1,status=200;const range=request.headers.get('Range');
 if(range){const found=/^bytes=(\d*)-(\d*)$/.exec(range);if(!found||!found[1]&&!found[2])return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+row.size}});if(!found[1])start=Math.max(0,row.size-Number(found[2]));else{start=Number(found[1]);if(found[2])end=Math.min(end,Number(found[2]));}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=row.size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+row.size}});status=206;}
 const headers={'Content-Type':row.type,'Content-Length':String(end-start+1),'Accept-Ranges':'bytes','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"};if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${row.size}`;
 let part=Math.floor(start/PART),cancelled=false;
 const stream=new ReadableStream({async pull(controller){try{const last=Math.min(Math.floor(end/PART),part+15),rows=(await ctx.db.prepare('SELECT part,bytes FROM migration_file_chunks WHERE path=? AND part>=? AND part<=? ORDER BY part').bind(row.path,part,last).all()).results;if(cancelled)return;if(rows.length!==last-part+1)throw Error('Файл неповний.');for(const chunk of rows){const bytes=new Uint8Array(chunk.bytes),lo=Math.max(0,start-chunk.part*PART),hi=Math.min(bytes.length,end-chunk.part*PART+1);if(hi>lo)controller.enqueue(bytes.slice(lo,hi));}part=last+1;if(part>Math.floor(end/PART))controller.close();}catch(error){if(!cancelled)controller.error(error);}},cancel(){cancelled=true;}});
 return new Response(stream,{status,headers});
}
export async function handleAssets(request,ctx,access,parts,url){
 const db=ctx.db,w=access.world.id;
 if(!parts.length&&request.method==='GET'){if(!access.owner)fail('Файли недоступні.',404);return json({assets:(await db.prepare('SELECT * FROM atlas_assets WHERE world_id=? ORDER BY created_at DESC LIMIT 200').bind(w).all()).results.map(r=>assetDTO(r))});}
 if(!parts.length&&request.method==='POST'){
  owner(access);const a=await body(request);keys(a,['name','type','size','width','height','kind']);try{if(a.kind==='document'){integer(a.size,1,26214400);if(a.width!==0||a.height!==0||!['application/pdf','text/plain'].includes(a.type))fail('Підтримуються PDF і текстові документи.');}else checkImageLimits(a.size,a.width,a.height,a.kind);}catch(error){fail(error.message,413);}if(a.kind!=='document'&&!['image/png','image/jpeg','image/webp'].includes(a.type))fail('Підтримуються PNG, JPEG і WebP.');
  const assetId=crypto.randomUUID(),path='atlas/'+w+'/'+assetId;const result=await db.prepare("INSERT INTO atlas_assets(id,world_id,path,name,type,size,width,height,kind,state,created_at) SELECT ?,?,?,?,?,?,?,?,?,'uploading',? WHERE EXISTS(SELECT 1 FROM worlds WHERE id=? AND owner_id=? AND archived=0)").bind(assetId,w,path,string(a.name,200,true),a.type,a.size,a.width,a.height,a.kind,now(),w,ctx.user.id).run();changed(result);return json({asset:assetDTO(await assetRow(ctx,access,assetId)),part_size:PART},201);
 }
 const row=await assetRow(ctx,access,parts[0]);
 if(parts.length===1&&request.method==='GET'){
  if(url.searchParams.has('status')){if(!access.owner)fail('Файл недоступний.',404);return json({asset:assetDTO(row),parts:(await db.prepare('SELECT part,size,sha256 FROM atlas_asset_parts WHERE asset_id=? ORDER BY part').bind(row.id).all()).results,part_size:PART});}
  if(row.state!=='ready'||!await mayReadAsset(ctx,access,row))fail('Файл недоступний.',404);const etag='"'+(row.manifest_hash||row.id)+'"',headers={'ETag':etag,'Cache-Control':'private, no-cache'};if(request.headers.get('If-None-Match')===etag&&!request.headers.has('Range'))return new Response(null,{status:304,headers});const response=await streamAsset(ctx,row,request);for(const [key,value]of Object.entries(headers))response.headers.set(key,value);return response;
 }
 owner(access);
 if(parts.length===3&&parts[1]==='parts'&&request.method==='PUT'){
  if(row.state!=='uploading')fail('Завершений файл незмінний.',409);const n=integer(Number(parts[2]),0,Math.ceil(row.size/PART)-1),expected=Math.min(PART,row.size-n*PART);if(Number(request.headers.get('Content-Length'))>PART)fail('Частина завелика.',413);const bytes=await readPart(request,PART);if(bytes.byteLength!==expected)fail('Неповна або завелика частина файлу.');const sha=await hash(bytes),old=await db.prepare('SELECT sha256 FROM atlas_asset_parts WHERE asset_id=? AND part=?').bind(row.id,n).first();if(old){if(old.sha256!==sha)fail('Ця частина вже містить інші дані.',409);return json({ok:true,part:n});}
  const gate="EXISTS(SELECT 1 FROM atlas_assets a JOIN worlds w ON w.id=a.world_id WHERE a.id=? AND a.state='uploading' AND w.archived=0 AND w.owner_id=?)";
  const result=await db.batch([db.prepare('INSERT INTO migration_file_chunks(path,part,bytes) SELECT ?,?,? WHERE '+gate).bind(row.path,n,bytes,row.id,ctx.user.id),db.prepare('INSERT INTO atlas_asset_parts(asset_id,part,size,sha256) SELECT ?,?,?,? WHERE '+gate).bind(row.id,n,expected,sha,row.id,ctx.user.id)]);changed(result[0]);return json({ok:true,part:n});
 }
 if(parts.length===2&&parts[1]==='complete'&&request.method==='POST'){
  if(row.state==='ready')return json({asset:assetDTO(row)});const stats=await db.prepare('SELECT COUNT(*) AS n,SUM(size) AS bytes,MIN(part) AS first,MAX(part) AS last FROM atlas_asset_parts WHERE asset_id=?').bind(row.id).first(),count=Math.ceil(row.size/PART);if(stats.n!==count||stats.bytes!==row.size||stats.first!==0||stats.last!==count-1)fail('Завантаження ще не завершене.',409);
  const pieces=(await db.prepare('SELECT part,bytes FROM migration_file_chunks WHERE path=? AND (part<2 OR part=?) ORDER BY part').bind(row.path,count-1).all()).results,first=pieces.filter(p=>p.part<2).map(p=>new Uint8Array(p.bytes)),prefix=new Uint8Array(first.reduce((n,b)=>n+b.length,0));let at=0;for(const p of first){prefix.set(p,at);at+=p.length;}const tail=pieces.find(p=>p.part===count-1)?.bytes;
  let metadata;try{if(row.kind==='document'){if(row.type==='application/pdf'&&(new TextDecoder().decode(prefix.slice(0,5))!=='%PDF-'||!new TextDecoder().decode(new Uint8Array(tail).slice(-1024)).includes('%%EOF')))throw Error('Пошкоджений PDF.');if(row.type==='text/plain'){if(prefix.includes(0))throw Error('Непідтримуваний текстовий файл.');new TextDecoder('utf-8',{fatal:true}).decode(prefix,{stream:true});}metadata={width:0,height:0};}else{metadata=imageMetadata(prefix,row.type,row.size,tail);checkImageLimits(row.size,metadata.width,metadata.height,row.kind);}}catch(error){fail(error.message);}if(metadata.width!==row.width||metadata.height!==row.height)fail('Розміри джерела не збігаються із заявленими.');
  const manifest=(await db.prepare('SELECT part,sha256 FROM atlas_asset_parts WHERE asset_id=? ORDER BY part').bind(row.id).all()).results;const result=await db.prepare("UPDATE atlas_assets SET state='ready',manifest_hash=? WHERE id=? AND state='uploading' AND EXISTS(SELECT 1 FROM worlds WHERE id=? AND archived=0 AND owner_id=?)").bind(await hash(new TextEncoder().encode(JSON.stringify(manifest))),row.id,w,ctx.user.id).run();changed(result);row.state='ready';return json({asset:assetDTO(row)});
 }
 if(parts.length===1&&request.method==='DELETE'){
  if(await db.prepare('SELECT id FROM world_library_cards WHERE world_id=? AND file_path=? LIMIT 1').bind(w,row.path).first())fail('Файл використовується матеріалом. Спочатку зміни вкладення.',409);
  const result=await db.batch([db.prepare('DELETE FROM atlas_assets WHERE id=? AND world_id=? AND EXISTS(SELECT 1 FROM worlds WHERE id=? AND archived=0 AND owner_id=?)').bind(row.id,w,w,ctx.user.id),...(!row.legacy_file_id?[db.prepare('DELETE FROM migration_file_chunks WHERE path=? AND NOT EXISTS(SELECT 1 FROM atlas_assets WHERE id=?)').bind(row.path,row.id)]:[])]);changed(result[0]);return json({ok:true});
 }fail('Метод недоступний.',405);
}
