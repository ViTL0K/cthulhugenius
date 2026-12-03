import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import worker from '../worker.mjs';
import {setup,game,otherGame,origin} from './library-helper.mjs';
const source=readFileSync(new URL('../public/room-schedule.js',import.meta.url),'utf8');
function bridge(f,user,name,args){return worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+f.tokens[user],'Content-Type':'application/json'},body:JSON.stringify({kind:'rpc',name,args})}),f.env);}
test('schedule persists per room, is read by members and changed only by the keeper',async()=>{
 const f=setup(),args={target_game:game,starts_at:'2026-12-05T18:30:00.000Z',time_zone:'Europe/Oslo'};
 assert.equal((await bridge(f,'alice','set_room_schedule',args)).status,403);assert.equal((await bridge(f,'outside','get_room_schedule',args)).status,403);assert.equal((await bridge(f,'keeper','set_room_schedule',args)).status,200);const row=(await(await bridge(f,'alice','get_room_schedule',{target_game:game})).json()).data;assert.equal(row.starts_at,args.starts_at);assert.equal(row.time_zone,'Europe/Oslo');assert.equal((await(await bridge(f,'keeper','get_room_schedule',{target_game:otherGame})).json()).data,null);
 for(const patch of [{starts_at:'bad'},{starts_at:'2026-02-31T18:30:00.000Z'},{starts_at:8},{time_zone:'bad/zone'}])assert.equal((await bridge(f,'keeper','set_room_schedule',{...args,...patch})).status,400);
 assert.equal((await bridge(f,'keeper','set_room_schedule',{...args,starts_at:null})).status,200);assert.equal((await(await bridge(f,'bob','get_room_schedule',{target_game:game})).json()).data.starts_at,null);
});
function screen(role='player'){
 const {document,window}=parseHTML('<html lang="uk"><body><div id="widget"></div><dialog><main></main></dialog></body></html>'),root=document.querySelector('#widget'),dialog=document.querySelector('dialog');dialog.close=()=>dialog.open=false;
 let current=Date.parse('2026-12-05T18:00:00Z'),row={starts_at:'2026-12-05T18:30:00.000Z',time_zone:'Europe/Oslo'},pending=null;const calls=[],errors=[],state={cloud:true,gameId:'room',userId:role,role};const host={};
 vm.runInNewContext(source,{window:host,document,Intl,setInterval:()=>1,clearInterval(){}});
 const view=host.createRoomSchedule({state,root,now:()=>current,isActive:()=>true,toast:message=>errors.push(message),openModal:(title,html)=>{dialog.open=true;document.querySelector('main').innerHTML=html;},rpc:async(name,args)=>{calls.push({name,args});if(name==='get_room_schedule')return pending?pending:row;row={...args};return row;}});
 const click=text=>[...document.querySelectorAll('button')].find(el=>el.textContent===text).click();return {document,window,view,state,root,dialog,calls,errors,click,setTime:time=>current=Date.parse(time),setRow:value=>row=value,setPending:value=>pending=value};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
test('schedule changes to Game today at its start and hides old dates the next day in the room time zone',async()=>{
 const s=screen();await s.view.refresh(true);assert.match(s.root.textContent,/Наступна гра/);assert.equal(s.root.querySelector('button'),null);s.setTime('2026-12-05T18:30:00Z');await s.view.refresh(true);assert.match(s.root.textContent,/Гра сьогодні/);s.setTime('2026-12-05T23:01:00Z');await s.view.refresh(true);assert.equal(s.root.hidden,true);s.view.dispose();
});
test('keeper saves and clears a date; a player and a stale room editor cannot change it',async()=>{
 const s=screen('keeper');await s.view.refresh(true);s.root.querySelector('button').click();await flush();const form=s.document.querySelector('#nextGameForm'),input=form.querySelector('input');input.value='2026-12-07T19:00';form.dispatchEvent(new s.window.Event('submit',{cancelable:true}));await flush();assert.equal(s.calls.at(-1).name,'set_room_schedule');assert.equal(s.calls.at(-1).args.starts_at,new Date('2026-12-07T19:00').toISOString());assert.equal(s.dialog.open,false);
 await s.view.edit();s.click('Скинути дату гри');await flush();assert.equal(s.calls.at(-1).args.starts_at,null);assert.match(s.root.textContent,/Призначити/);await s.view.edit();s.document.querySelector('input').value='2026-12-09T19:00';s.state.gameId='another';const count=s.calls.length;s.document.querySelector('form').dispatchEvent(new s.window.Event('submit',{cancelable:true}));await flush();assert.equal(s.calls.length,count);s.state.role='player';await s.view.edit();assert.equal(s.calls.length,count);s.view.dispose();
});
test('a delayed schedule response from the previous room is discarded',async()=>{
 const s=screen();let finish;s.setPending(new Promise(resolve=>finish=resolve));const first=s.view.refresh(true);s.state.gameId='new-room';finish({starts_at:'2026-12-06T12:00:00Z',time_zone:'UTC'});await first;assert.ok(!s.root.textContent.includes('06'));s.setPending(null);s.setRow(null);await s.view.refresh(true);assert.equal(s.root.hidden,true);s.view.dispose();
});
