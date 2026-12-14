// Optional presentation metadata: legacy objects and material references stay intact.
export const presentationDDL=[
 `CREATE TABLE IF NOT EXISTS campaign_object_display(object_id TEXT PRIMARY KEY REFERENCES campaign_objects(id) ON DELETE CASCADE,campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,display_role TEXT NOT NULL DEFAULT 'standard' CHECK(display_role IN('standard','center','accent')),clue_number INTEGER CHECK(clue_number BETWEEN 1 AND 15),UNIQUE(campaign_id,clue_number))`,
 `CREATE UNIQUE INDEX IF NOT EXISTS campaign_one_center ON campaign_object_display(campaign_id) WHERE display_role='center'`,
 `CREATE TRIGGER IF NOT EXISTS campaign_display_scope BEFORE INSERT ON campaign_object_display BEGIN SELECT RAISE(ABORT,'CAMPAIGN_DISPLAY_SCOPE') WHERE NOT EXISTS(SELECT 1 FROM campaign_objects WHERE id=NEW.object_id AND campaign_id=NEW.campaign_id); END`
];
const pending=new WeakMap();export function ensurePresentation(db){if(!pending.has(db))pending.set(db,db.batch(presentationDDL.map(sql=>db.prepare(sql))).catch(e=>{pending.delete(db);throw e;}));return pending.get(db);}
export const perimeter=[...Array.from({length:4},(_,i)=>({x:150+i*580,y:120})),...[600,1040,1480].map(y=>({x:2600,y})),...Array.from({length:4},(_,i)=>({x:1890-i*580,y:1850})),...[1600,1250,900,550].map(y=>({x:140,y}))];
export function templateStatements(db,campaign,user,count,stamp){
 const center=crypto.randomUUID(),statements=[],objects=[{id:center,kind:'conclusion',title:'Фінал / Ціль розслідування',x:1300,y:900,w:600,h:400,state:'open',role:'center',number:null}];
 for(let i=0;i<count;i++){const p=perimeter[Math.floor(i*15/count)];objects.push({id:crypto.randomUUID(),kind:'slot',title:'Зачіпка '+(i+1),...p,w:460,h:250,state:'hidden',role:'standard',number:i+1});}
 for(const o of objects){statements.push(db.prepare('INSERT INTO campaign_objects(id,campaign_id,kind,title,x,y,w,h,state,created_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(o.id,campaign,o.kind,o.title,o.x,o.y,o.w,o.h,o.state,user,stamp),db.prepare('INSERT INTO campaign_object_display(object_id,campaign_id,display_role,clue_number) VALUES(?,?,?,?)').bind(o.id,campaign,o.role,o.number));if(o.kind==='slot')statements.push(db.prepare("INSERT INTO campaign_links(id,campaign_id,from_id,to_id,color,visible,label_visible,origin,created_by) VALUES(?,?,?,?,'#b91c1c',1,1,'prepared',?)").bind(crypto.randomUUID(),campaign,o.id,center,user));}
 return statements;
}
