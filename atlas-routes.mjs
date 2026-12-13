import {fail,json,id,string,integer,keys,body,changed,owner,now} from './atlas-core.mjs';
import {policy,CAP} from './atlas-policy.mjs';
export function routeDTO(row,mask,isOwner=false){
 const result={id:row.id,from_id:row.from_id,to_id:row.to_id,direction:row.direction,available:!!row.available,revision:row.revision};
 if(isOwner)result.visibility=row.visibility;
 if(mask&CAP.name)Object.assign(result,{title:row.title,transport:row.transport});
 if(mask&CAP.description)Object.assign(result,{description:row.description,price:row.price_minor===null?null:(row.price_minor/100).toFixed(2),currency:row.currency,duration_minutes:row.duration_minutes,schedule:row.schedule,notes:row.notes});return result;
}
export async function routeRows(ctx,access,page=0,size=50){
 const p=await policy(ctx,access),ids=(await ctx.db.prepare('SELECT id,from_id,to_id,visibility FROM world_routes WHERE world_id=? ORDER BY id').bind(access.world.id).all()).results.filter(row=>p.route(row)&CAP.marker),chosen=ids.slice(page*size,(page+1)*size);
 const rows=chosen.length?(await ctx.db.prepare('SELECT id,from_id,to_id,direction,available,revision,visibility,title,transport,price_minor,currency,duration_minutes FROM world_routes WHERE world_id=? AND id IN (SELECT value FROM json_each(?)) ORDER BY id').bind(access.world.id,JSON.stringify(chosen.map(r=>r.id))).all()).results:[];return {routes:rows.map(row=>routeDTO(row,p.route(row),access.owner)),page,hasMore:ids.length>(page+1)*size};
}
export async function handleRoutes(request,ctx,access,parts,url){
 const db=ctx.db,w=access.world.id;
 if(!parts.length&&request.method==='GET')return json(await routeRows(ctx,access,integer(Number(url.searchParams.get('page')||0),0,10000)));
 const current=parts[0]?await db.prepare('SELECT * FROM world_routes WHERE world_id=? AND id=?').bind(w,id(parts[0])).first():null;if(parts[0]&&!current)fail('Маршрут недоступний.',404);
 if(parts.length===1&&request.method==='GET'){const p=await policy(ctx,access),mask=p.route(current);if(!(mask&CAP.marker))fail('Маршрут недоступний.',404);return json({route:routeDTO(current,mask,access.owner)});}
 if((!parts.length&&request.method==='POST')||(parts.length===1&&request.method==='PUT')){
  owner(access);const a=await body(request);keys(a,['revision','from_id','to_id','transport','title','description','price','currency','duration_minutes','direction','schedule','available','visibility','notes']);
  const row={title:'',transport:'',description:'',price:null,currency:'',duration_minutes:null,direction:'both',schedule:'',available:true,visibility:'hidden',notes:'',...(current?{...current,available:!!current.available,price:current.price_minor===null?null:(current.price_minor/100).toFixed(2)}:{}),...a};
  id(row.from_id);id(row.to_id);if(row.from_id===row.to_id)fail('Обери різні початок і кінець.');const endpoints=(await db.prepare('SELECT id FROM world_places WHERE world_id=? AND id IN (?,?)').bind(w,row.from_id,row.to_id).all()).results;if(endpoints.length!==2)fail('Обидва місця мають належати цьому світу.');
  for(const [key,max,required]of [['title',150,true],['transport',60,true],['description',30000,false],['currency',24,false],['schedule',2000,false],['notes',8000,false]])row[key]=string(row[key],max,required);
  if(row.price!==null&&(typeof row.price!=='string'||!/^\d{1,9}(?:\.\d{1,2})?$/.test(row.price)))fail('Ціну введи десятковим рядком, наприклад 12.50.');if(row.price!==null&&!row.currency)fail('Вкажи валюту.');row.price_minor=row.price===null?null:Number(row.price.split('.')[0])*100+Number((row.price.split('.')[1]||'').padEnd(2,'0'));
  if(row.duration_minutes!==null)integer(row.duration_minutes,0,52560000);if(!['one','both'].includes(row.direction)||!['hidden','public'].includes(row.visibility)||typeof row.available!=='boolean')fail('Перевір напрямок, доступність і видимість.');
  const fields=['from_id','to_id','transport','title','description','price_minor','currency','duration_minutes','direction','schedule','available','visibility','notes'],values=fields.map(key=>key==='available'?Number(row.available):row[key]),stamp=now(),routeId=current?.id||crypto.randomUUID();
  const active='EXISTS(SELECT 1 FROM worlds WHERE id=? AND owner_id=? AND archived=0)';
  const saved=current?await db.prepare('UPDATE world_routes SET '+fields.map(k=>k+'=?').join(',')+',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND '+active).bind(...values,stamp,routeId,integer(a.revision,1,Number.MAX_SAFE_INTEGER),w,ctx.user.id).run():await db.prepare('INSERT INTO world_routes(id,world_id,'+fields.join(',')+',created_at,updated_at) SELECT '+Array(fields.length+4).fill('?').join(',')+' WHERE '+active).bind(routeId,w,...values,stamp,stamp,w,ctx.user.id).run();changed(saved);return json({route:routeDTO(await db.prepare('SELECT * FROM world_routes WHERE id=?').bind(routeId).first(),31,true)},current?200:201);
 }
 if(parts.length===1&&request.method==='DELETE'){owner(access);const a=await body(request);keys(a,['revision']);const saved=await db.prepare('DELETE FROM world_routes WHERE id=? AND world_id=? AND revision=?').bind(current.id,w,integer(a.revision,1,Number.MAX_SAFE_INTEGER)).run();changed(saved);return json({ok:true});}
 fail('Метод недоступний.',405);
}
