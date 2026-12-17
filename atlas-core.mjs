export const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
export const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export const now=()=>new Date().toISOString();
export function id(value){if(typeof value!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value))fail('Некоректний ідентифікатор.');return value;}
export function string(value,max,required=false){if(typeof value!=='string'||value.length>max||required&&!value.trim())fail('Перевір назву або довжину тексту.');return value.trim();}
export function integer(value,min,max){if(!Number.isSafeInteger(value)||value<min||value>max)fail('Некоректне число.');return value;}
export function keys(data,list){if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).some(k=>!list.includes(k)))fail('Некоректні поля запису.');}
export async function body(request,max=65536){const raw=await request.text();if(raw.length>max)fail('Запис завеликий.',413);try{return JSON.parse(raw);}catch{fail('Некоректний JSON.');}}
export function changed(result){if(!result?.meta?.changes)fail('Запис уже змінено. Онови його перед збереженням.',409);}
export function owner(access){if(!(access.canEdit??access.owner))fail('Недостатньо прав редагування світу.',403);if(access.world.archived)fail('Спочатку віднови світ.',409);}
export function ownerGuard(db,access){return db.prepare('SELECT id FROM worlds WHERE id=? AND owner_id=? AND archived=0').bind(access.world.id,access.world.owner_id);}
