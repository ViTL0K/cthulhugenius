import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {setup,game,otherGame,tiny,origin} from './library-helper.mjs';
function bridge(f,user,name,args){return worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:JSON.stringify({kind:'rpc',name,args})}),f.env);}
test('keeper publishes a room map; only room members may view it and only keeper may replace it',async()=>{
 const f=setup(),args={target_game:game,title:'Бостон',image:tiny};assert.equal((await bridge(f,'alice','set_room_map',args)).status,403);assert.equal((await bridge(f,'outside','get_room_map',{target_game:game})).status,403);
 assert.equal((await bridge(f,'keeper','set_room_map',args)).status,200);const row=(await(await bridge(f,'alice','get_room_map',{target_game:game})).json()).data;assert.equal(row.image,tiny);assert.equal(row.title,'Бостон');assert.equal((await(await bridge(f,'keeper','get_room_map',{target_game:otherGame})).json()).data,null);
 assert.equal((await bridge(f,'keeper','set_room_map',{...args,image:'https://unsafe.example/image.png'})).status,400);assert.equal((await(await bridge(f,'bob','get_room_map',{target_game:game})).json()).data.image,tiny);
 assert.equal((await bridge(f,'keeper','set_room_map',{...args,image:''})).status,200);assert.equal((await(await bridge(f,'alice','get_room_map',{target_game:game})).json()).data.image,'');
});
test('keeper portrait is persistent, shared only within its room and cannot target another account',async()=>{
 const f=setup(),args={target_game:game,portrait:tiny,zoom:2,x:20,y:-10,user_id:'alice'};
 assert.equal((await bridge(f,'alice','set_my_room_portrait',args)).status,403);assert.equal((await bridge(f,'keeper','set_my_room_portrait',args)).status,200);
 const rows=(await(await bridge(f,'alice','get_room_profiles',{target_game:game})).json()).data;assert.equal(rows.length,1);assert.equal(rows[0].user_id,'keeper');assert.equal(rows[0].portrait,tiny);assert.equal(rows[0].zoom,2);assert.equal((await bridge(f,'outside','get_room_profiles',{target_game:game})).status,403);
 assert.equal((await bridge(f,'keeper','set_my_room_portrait',{...args,zoom:4})).status,400);assert.equal((await(await bridge(f,'keeper','get_room_profiles',{target_game:otherGame})).json()).data.length,0);
 assert.equal((await bridge(f,'keeper','set_my_room_portrait',{...args,portrait:''})).status,200);assert.equal((await(await bridge(f,'bob','get_room_profiles',{target_game:game})).json()).data[0].portrait,'');
});
test('saved character portraits and four public story blocks are available while owner is offline, without sharing private sheets',async()=>{
 const f=setup();
 async function query(user,table,op,values,filters=[]){return worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:JSON.stringify({table,op,values,filters})}),f.env);}
 const sheet={Portrait:tiny,PortraitZoom:1.5,PortraitX:8,Backstory:'Моя історія','Текстовое поле 271':'Зовнішність','Текстовое поле 275':'Приватні переконання','Текстовое поле 277':'Люди','Текстовое поле 279':'Місця','Текстовое поле 276':'Приватна фобія',CurrentSanity:'27'};
 const saved=await query('alice','investigator_sheets','insert',{game_id:game,user_id:'alice',sheet});assert.equal(saved.status,200);
 const id=(await saved.json()).data[0].id;
 const profiles=async user=>(await(await bridge(f,user,'get_room_profiles',{target_game:game})).json()).data;
 let profile=(await profiles('bob')).find(p=>p.user_id==='alice');assert.equal(profile.portrait,tiny);assert.equal(profile.zoom,1.5);assert.deepEqual(profile.bio,['Моя історія','Зовнішність','Люди','Місця']);assert.ok(!JSON.stringify(profile).includes('Приватна фобія'));assert.ok(!JSON.stringify(profile).includes('Приватні переконання'));assert.equal(f.DB.db.prepare("SELECT data FROM migration_records WHERE table_name='investigator_sheets' AND record_id=?").get(id).data.includes('Приватні переконання'),true);assert.equal(profile.sheet,undefined);
 await query('bob','investigator_sheets','update',{sheet:{Portrait:''}},[['eq','id',id]]);assert.equal((await profiles('bob')).find(p=>p.user_id==='alice').portrait,tiny);
 await query('alice','investigator_sheets','update',{sheet:{...sheet,Portrait:'',Backstory:'Нова історія'}},[['eq','id',id]]);profile=(await profiles('bob')).find(p=>p.user_id==='alice');assert.equal(profile.portrait,'');assert.equal(profile.bio[0],'Нова історія');
 assert.equal((await bridge(f,'outside','get_room_profiles',{target_game:game})).status,403);
 const other=(await(await bridge(f,'keeper','get_room_profiles',{target_game:otherGame})).json()).data;assert.ok(!other.some(p=>p.user_id==='alice'));
 await query('keeper','game_character_sheets','insert',{game_id:game,assigned_user_id:'alice',sheet:{...sheet,Backstory:'Призначена історія'}});profile=(await profiles('bob')).find(p=>p.user_id==='alice');assert.equal(profile.bio[0],'Призначена історія');assert.equal(profile.portrait,tiny);
});
