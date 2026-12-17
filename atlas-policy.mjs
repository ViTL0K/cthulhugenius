import {materialPermissions} from './collaboration-access.mjs';
import {fail} from './atlas-core.mjs';
export const CAP={marker:1,name:2,description:4,map:8,material:16};
export function encodeCaps(value){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(CAP,k))||Object.values(value).some(v=>typeof v!=='boolean'))fail('Перевір дозволи.');return Object.entries(CAP).reduce((mask,[key,bit])=>mask|(value[key]?bit:0),0);}
export function decodeCaps(mask){return Object.fromEntries(Object.entries(CAP).map(([key,bit])=>[key,!!(mask&bit)]));}
export async function policy(ctx,access){
 if(!ctx.atlasPolicies)ctx.atlasPolicies=new Map();const key=access.world.id+':'+(access.game||'')+':'+access.owner;
 if(ctx.atlasPolicies.has(key))return ctx.atlasPolicies.get(key);
 const task=(async()=>{
  const db=ctx.db,w=access.world.id;
  const [places,grants,materials]=await db.batch([
   db.prepare('SELECT p.id,p.parent_id,p.type,p.status,p.visibility,COALESCE(a.archived,0) AS archived FROM world_places p LEFT JOIN world_place_archives a ON a.place_id=p.id WHERE p.world_id=?').bind(w),
   db.prepare("SELECT entity_type,entity_id,game_id,subject_user_id,mask FROM atlas_grants WHERE world_id=? AND (game_id IS NULL OR game_id=?) AND (subject_user_id='' OR subject_user_id=?)").bind(w,access.game||'',ctx.user.id),
   db.prepare('SELECT id,parent_id,audience,targets FROM world_library_cards WHERE world_id=?').bind(w)
  ]);
  const staffMaterials=['keeper','admin'].includes(ctx.role)?await materialPermissions(ctx,'world_material',w):null;
  const placeRows=new Map(places.results.map(p=>[p.id,p])),materialRows=new Map(materials.results.map(p=>[p.id,p])),rules=new Map();
  for(const g of grants.results){const key=g.entity_type+':'+g.entity_id,priority=(g.game_id?1:0)+(g.subject_user_id?2:0),old=rules.get(key);if(!old||priority>old.priority)rules.set(key,{priority,mask:g.mask});}
  function raw(kind,row,fallback){return access.owner?31:rules.get(kind+':'+row.id)?.mask??fallback;}
  const root=raw('world',access.world,31),placeCache=new Map(),materialCache=new Map();
  function place(placeId){if(access.limited)return 0;if(access.owner)return 31;if(placeCache.has(placeId))return placeCache.get(placeId);let mask=root,current=placeRows.get(placeId);const seen=new Set();if(!current)return 0;while(current){if(seen.has(current.id)||current.status!=='ready'||current.archived)return 0;seen.add(current.id);mask&=raw('place',current,current.visibility==='public'?31:0);if(!current.parent_id)break;current=placeRows.get(current.parent_id);if(!current)return 0;}placeCache.set(placeId,mask);return mask;}
  function material(materialId){if((access.staff||access.limited)&&staffMaterials)return staffMaterials.get(materialId)?.read?31:0;if(access.owner)return 31;if(materialCache.has(materialId))return materialCache.get(materialId);let mask=root,current=materialRows.get(materialId);const seen=new Set();if(!current)return 0;while(current){if(seen.has(current.id))return 0;seen.add(current.id);let targets=[];try{targets=JSON.parse(current.targets);}catch{}mask&=raw('material',current,current.audience==='all'||current.audience==='selected'&&targets.includes(ctx.user.id)?31:0);if(!current.parent_id)break;current=materialRows.get(current.parent_id);if(!current)return 0;}materialCache.set(materialId,mask);return mask;}
  function map(row){if(access.limited)return 0;return access.owner?31:root&raw('map',row,31)&(row.place_id?place(row.place_id):31);}
  function route(row){if(access.limited)return 0;if(access.owner)return 31;if(!(place(row.from_id)&CAP.marker)||!(place(row.to_id)&CAP.marker))return 0;return root&raw('route',row,row.visibility==='public'?31:0);}
  function object(row,mapRow,routeRow){let mask=access.owner?31:map(mapRow)&raw('object',row,row.visibility==='public'?31:0);if(row.place_id)mask&=place(row.place_id);if(row.material_id)mask&=material(row.material_id);if(row.route_id)mask&=routeRow?route(routeRow):0;return mask;}
  return {root,raw,place,material,map,route,object,places:placeRows};
 })();ctx.atlasPolicies.set(key,task);return task;
}
export async function placeProjection(ctx,access,row){
 const p=await policy(ctx,access),mask=p.place(row.id);if(!mask)fail('Місце недоступне.',404);if(access.owner)return {...row,capabilities:decodeCaps(mask)};
 const result={id:row.id,parent_id:row.parent_id,world_id:row.world_id,capabilities:decodeCaps(mask)};
 if(mask&CAP.marker)Object.assign(result,{type:row.type,sort_order:row.sort_order,location_kind:row.location_kind||'other'});
 if(mask&CAP.name)result.title=row.title;
 if(mask&CAP.description)Object.assign(result,{summary:row.summary,description:row.description,atmosphere:row.atmosphere});
 if(mask&CAP.map)result.map_file_id=row.map_file_id;
 return result;
}
