import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {setup,game,origin} from './library-helper.mjs';
function scene(){const f=setup();const request=async(user,input,path='/api/migration/bridge',method='POST')=>{const response=await worker.fetch(new Request(origin+path,{method,headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:method==='GET'?undefined:JSON.stringify(input)}),f.env);return {status:response.status,...await response.json()};};return {...f,request,rpc:(user,name,args)=>request(user,{kind:'rpc',name,args}),query:(user,op,values,filters=[])=>request(user,{table:'game_character_sheets',op,values,filters})};}
test('hiding a prepared sheet preserves assignment but prevents player reads and writes until reopened',async()=>{
 const f=scene(),id=(await f.query('keeper','insert',{game_id:game,sheet:{Investigators_Name:'Hidden hero',CurrentHP:'7',Backstory:'PRIVATE'},players_visible:false})).data[0].id;
 await f.rpc('keeper','assign_game_character_sheet',{target_sheet:id,target_user:'alice'});
 assert.deepEqual((await f.query('alice','select')).data,[]);
 assert.equal((await f.rpc('alice','set_prepared_sheet_visibility',{target_sheet:id,visible:true})).status,403);
 assert.equal((await f.rpc('keeper','set_prepared_sheet_visibility',{target_sheet:id,visible:true})).status,200);assert.equal((await f.query('alice','select')).data[0].id,id);assert.deepEqual((await f.query('bob','select')).data,[]);
 await f.rpc('keeper','set_prepared_sheet_visibility',{target_sheet:id,visible:false});assert.deepEqual((await f.query('alice','update',{sheet:{Investigators_Name:'Bypass'}},[['eq','id',id]])).data,[]);
 const stored=(await f.query('keeper','select')).data[0];assert.equal(stored.assigned_user_id,'alice');assert.equal(stored.sheet.Investigators_Name,'Hidden hero');
 const snapshot=(await f.rpc('bob','get_tabletop_state',{target_game:game})).data;assert.equal(snapshot.participants.find(row=>row.user_id==='alice').character_name,'');assert.ok(!JSON.stringify(snapshot).includes('PRIVATE'));
});
test('retired keeper reference is absent, while character creation is empty and can be filled later',async()=>{
 const f=scene();await f.rpc('keeper','get_tabletop_state',{target_game:game});
 f.DB.db.prepare("INSERT INTO migration_records(table_name,record_id,data) VALUES('rules','keeper-haunting',?)").run(JSON.stringify({id:'keeper-haunting',title:'Old',body:'Old private reference',visibility:'keeper',examples:[]}));
 const cards=(await f.request('keeper',null,'/api/portal-rules','GET')).cards;assert.ok(!cards.some(card=>card.id==='keeper-haunting'));assert.equal(cards.find(card=>card.id==='character-creation').body,'');
 const result=await f.request('keeper',{title:'Створення свого героя',body:'Future guide',visibility:'all',examples:[]},'/api/portal-rules/character-creation','PUT');assert.equal(result.status,200);assert.equal((await f.request('alice',null,'/api/portal-rules','GET')).cards.find(card=>card.id==='character-creation').body,'Future guide');
});
