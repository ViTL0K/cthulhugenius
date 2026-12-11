import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import worker from '../worker.mjs';
import {setup,game,otherGame,origin} from './library-helper.mjs';
const bridge=async(f,user,input)=>{const r=await worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:JSON.stringify(input)}),f.env);return {status:r.status,...await r.json()};};
test('realtime reads bounded room history once and only later events after its cursor, preserving stored history',async()=>{
 const f=setup();await bridge(f,'alice',{kind:'realtime',game,tables:[]});const insert=f.DB.db.prepare('INSERT INTO migration_records(table_name,record_id,game_id,data) VALUES(?,?,?,?)');
 for(let n=0;n<350;n++)insert.run('game_events','event-'+n,game,JSON.stringify({id:'event-'+n,game_id:game,event_type:'test'}));for(let n=0;n<400;n++)insert.run('game_events','other-'+n,otherGame,JSON.stringify({id:'other-'+n,game_id:otherGame,event_type:'private'}));
 const first=await bridge(f,'alice',{kind:'realtime',game,tables:['game_events']});assert.equal(first.data.game_events.length,200);assert.equal(first.data.game_events[0].id,'event-150');assert.equal(first.data.game_events.at(-1).id,'event-349');
 assert.equal((await bridge(f,'alice',{kind:'realtime',game,tables:['game_events'],cursors:first.data.cursors})).data.game_events.length,0);insert.run('game_events','new',game,JSON.stringify({id:'new',game_id:game,event_type:'new'}));const next=await bridge(f,'alice',{kind:'realtime',game,tables:['game_events'],cursors:first.data.cursors});assert.deepEqual(next.data.game_events.map(row=>row.id),['new']);assert.equal(f.DB.db.prepare("SELECT COUNT(*) AS n FROM migration_records WHERE table_name='game_events'").get().n,751);
 assert.equal((await bridge(f,'outside',{kind:'realtime',game,tables:['game_events']})).status,403);assert.equal((await bridge(f,'alice',{kind:'realtime',game,tables:['game_events'],cursors:{game_events:-1}})).status,400);
});
test('cursor progression skips private messages without revealing them or repeatedly re-reading them',async()=>{
 const f=setup();await bridge(f,'alice',{kind:'realtime',game,tables:[]});const insert=f.DB.db.prepare('INSERT INTO migration_records(table_name,record_id,game_id,data) VALUES(?,?,?,?)');
 insert.run('room_messages','public',game,JSON.stringify({id:'public',game_id:game,visibility:'all',sender_id:'bob',body:'Видно'}));const first=await bridge(f,'alice',{kind:'realtime',game,tables:['room_messages']});
 insert.run('room_messages','private',game,JSON.stringify({id:'private',game_id:game,visibility:'private',sender_id:'bob',recipient_id:'keeper',body:'Секрет'}));const next=await bridge(f,'alice',{kind:'realtime',game,tables:['room_messages'],cursors:first.data.cursors});assert.deepEqual(next.data.room_messages,[]);assert.ok(next.data.cursors.room_messages>first.data.cursors.room_messages);assert.ok(!JSON.stringify(next.data).includes('Секрет'));
});
test('client requests carry cursors, deliver only new events and pause database calls until a daily limit resets',async()=>{
 const source=readFileSync(new URL('../public/migration-client.js',import.meta.url),'utf8');let poll,current={data:{game_events:[{id:'old',seq:1}],cursors:{game_events:1},broadcasts:[],presence:[]},error:null};const sent=[],received=[],window={location:{origin:'https://portal.test'}};
 vm.runInNewContext(source,{AbortController,AbortSignal,window,document:{hidden:false},setInterval:fn=>{poll=fn;return 1;},clearInterval(){},fetch:async(url,args)=>{sent.push(JSON.parse(args.body));return {ok:!current.error,json:async()=>current};}});
 const client=window.__cthMigrationClient||window.supabase;assert.ok(client);const channel=client.channel('room-'+game).on('postgres_changes',{table:'game_events',event:'INSERT'},message=>received.push(message.new));channel.subscribe();await new Promise(r=>setTimeout(r,0));assert.equal(received.length,0);
 current={data:{game_events:[{id:'new',seq:2}],cursors:{game_events:2},broadcasts:[],presence:[]},error:null};await channel.poll();assert.equal(sent.at(-1).cursors.game_events,1);assert.equal(received[0].id,'new');
 current={data:null,error:{code:'DATABASE_DAILY_READ_LIMIT',retry_at:new Date(Date.now()+3600000).toISOString(),message:'limit'}};await channel.poll();const count=sent.length;await channel.poll();await channel.poll();assert.equal(sent.length,count);await channel.unsubscribe();
});

test('an established zero cursor catches a burst in ordered pages without dropping history',async()=>{
 const f=setup();const initial=await bridge(f,'alice',{kind:'realtime',game,tables:['game_events']});assert.equal(initial.data.cursors.game_events,0);const insert=f.DB.db.prepare('INSERT INTO migration_records(table_name,record_id,game_id,data) VALUES(?,?,?,?)');
 for(let n=0;n<250;n++)insert.run('game_events','burst-'+n,game,JSON.stringify({id:'burst-'+n,game_id:game,event_type:'test'}));
 const first=await bridge(f,'alice',{kind:'realtime',game,tables:['game_events'],cursors:initial.data.cursors});assert.equal(first.data.game_events.length,200);assert.equal(first.data.game_events[0].id,'burst-0');const second=await bridge(f,'alice',{kind:'realtime',game,tables:['game_events'],cursors:first.data.cursors});assert.equal(second.data.game_events.length,50);assert.equal(second.data.game_events.at(-1).id,'burst-249');
});
