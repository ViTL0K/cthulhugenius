import {ensureCollaboration} from './collaboration-schema.mjs';
import {fail} from './atlas-core.mjs';
export const roles={viewer:1,editor:2,cohost:3,owner:4};
export const kinds=['world','game','world_material','room_material'];
async function exists(ctx,name){if(!ctx.staffTables)ctx.staffTables=new Map();if(!ctx.staffTables.has(name))ctx.staffTables.set(name,ctx.db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?").bind(name).first().then(Boolean));return ctx.staffTables.get(name);}
export async function resource(ctx,kind,key){
 if(!kinds.includes(kind)||typeof key!=='string'||key.length>80)fail('Невідомий об’єкт.');const db=ctx.db;let r;
 if(kind==='world'&&await exists(ctx,'worlds'))r=await db.prepare('SELECT id,title,owner_id,revision,archived,updated_at FROM worlds WHERE id=?').bind(key).first();
 if(kind==='game'){r=await db.prepare("SELECT g.id,g.title,g.keeper_id AS owner_id,g.created_at AS updated_at,COALESCE(l.archived,0) AS archived FROM games g LEFT JOIN game_lifecycle l ON l.game_id=g.id WHERE g.id=?").bind(key).first();if(r)r.revision=1;}
 if(['world_material','room_material'].includes(kind)){const table=kind==='world_material'?'world_library_cards':'room_material_cards';if(await exists(ctx,table)){r=await db.prepare('SELECT id,parent_id,title,kind AS material_kind,'+(kind==='world_material'?'world_id':'game_id')+' AS container_id,revision,updated_at FROM '+table+' WHERE id=?').bind(key).first();if(r){const p=await resource(ctx,kind==='world_material'?'world':'game',r.container_id);r.owner_id=p.owner_id;r.archived=p.archived;}}}
 if(!r)fail('Об’єкт недоступний.',404);return {...r,resource_kind:kind};
}
export async function staffPermission(ctx,kind,key){
 await ensureCollaboration(ctx.db);if(!ctx.staffPermissions)ctx.staffPermissions=new Map();const cache=kind+':'+key;if(ctx.staffPermissions.has(cache))return ctx.staffPermissions.get(cache);
 const task=(async()=>{const r=await resource(ctx,kind,key),owner=r.owner_id===ctx.user.id;if(owner)return {role:'owner',read:true,edit:true,show:true,manage:true,notes:true,owner:true,resource:r};
 const admin=ctx.role==='admin';if(admin)return {role:ctx.adminEdit?'cohost':'viewer',read:true,edit:!!ctx.adminEdit,show:!!ctx.adminEdit,manage:true,notes:true,owner:false,admin:true,resource:r};
 if(!['keeper','admin'].includes(ctx.role))return {read:false,edit:false,show:false,manage:false,notes:false,owner:false,resource:r};
 const own=await ctx.db.prepare('SELECT role,notes,revision FROM staff_grants WHERE kind=? AND object_id=? AND user_id=?').bind(kind,key,ctx.user.id).first();
 let grant=own,inherited=false;
 if(!grant&&['world_material','room_material'].includes(kind)){
  const setting=await ctx.db.prepare('SELECT enabled FROM staff_inheritance WHERE kind=? AND object_id=?').bind(kind,key).first();
  if(setting?.enabled!==0){const parent=await staffPermission(ctx,r.parent_id?kind:kind==='world_material'?'world':'game',r.parent_id||r.container_id);if(parent.read){grant={role:parent.role,notes:parent.notes};inherited=true;}}
 }
 return {role:grant?.role||null,read:!!grant,edit:roles[grant?.role]>=2,show:roles[grant?.role]>=3,manage:false,notes:!!grant?.notes,owner:false,inherited,resource:r};})();ctx.staffPermissions.set(cache,task);return task;
}
export async function requireStaff(ctx,kind,key,action='read'){const p=await staffPermission(ctx,kind,key);if(!p[action])fail(action==='read'?'Об’єкт недоступний.':'Недостатньо прав для цієї дії.',action==='read'?404:403);return p;}
export function auditStatement(db,user,action,kind,key,details={}){return db.prepare('INSERT INTO staff_audit(actor_id,action,kind,object_id,details,created_at) VALUES(?,?,?,?,?,?)').bind(user,action,kind,key,JSON.stringify(details),new Date().toISOString());}
export function staffDTO(p){return {role:p.role||null,canEdit:!!p.edit,canShow:!!p.show,canManage:!!p.manage,canReadNotes:!!p.notes,owner_id:p.resource?.owner_id,inherited:!!p.inherited,admin:!!p.admin};}
export function stripSecrets(value){if(Array.isArray(value))return value.map(stripSecrets);if(!value||typeof value!=='object')return value;const out={};for(const [key,v]of Object.entries(value))if(!['gm_note','gm_notes','private_note','private_notes','secret','answer','secret_answer'].includes(key))out[key]=stripSecrets(v);return out;}
export async function materialPermissions(ctx,kind,container){
 if(!ctx.materialPermissions)ctx.materialPermissions=new Map();const key=kind+':'+container;if(ctx.materialPermissions.has(key))return ctx.materialPermissions.get(key);
 const task=(async()=>{const table=kind==='world_material'?'world_library_cards':'room_material_cards',field=kind==='world_material'?'world_id':'game_id',root=await staffPermission(ctx,kind==='world_material'?'world':'game',container);if(!await exists(ctx,table))return new Map();
 const [cards,grants,settings]=await ctx.db.batch([ctx.db.prepare('SELECT id,parent_id FROM '+table+' WHERE '+field+'=?').bind(container),ctx.db.prepare('SELECT g.* FROM staff_grants g JOIN '+table+' c ON c.id=g.object_id WHERE g.kind=? AND g.user_id=? AND c.'+field+'=?').bind(kind,ctx.user.id,container),ctx.db.prepare('SELECT i.* FROM staff_inheritance i JOIN '+table+' c ON c.id=i.object_id WHERE i.kind=? AND c.'+field+'=?').bind(kind,container)]);
 const rows=new Map(cards.results.map(c=>[c.id,c])),direct=new Map(grants.results.map(g=>[g.object_id,g])),settingsMap=new Map(settings.results.map(i=>[i.object_id,i.enabled])),out=new Map();
 function resolve(id,seen=new Set()){if(out.has(id))return out.get(id);if(seen.has(id)||!rows.has(id))return {read:false};seen.add(id);let p;if(root.owner||root.admin)p=root;else{const g=direct.get(id);p=g?{role:g.role,read:true,edit:roles[g.role]>=2,show:roles[g.role]>=3,notes:!!g.notes,manage:false}:settingsMap.get(id)===0?{read:false}:rows.get(id).parent_id?resolve(rows.get(id).parent_id,seen):root;}
 out.set(id,p);return p;}for(const id of rows.keys())resolve(id);return out;
 })();ctx.materialPermissions.set(key,task);return task;
}
export async function aclSignature(permissions){if(!permissions)return '';const data=[...permissions].map(([id,p])=>[id,p.role,!!p.read,!!p.edit,!!p.show,!!p.notes]).sort((a,b)=>a[0].localeCompare(b[0]));const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data)));return Array.from(new Uint8Array(bytes).slice(0,12),n=>n.toString(16).padStart(2,'0')).join('');}
