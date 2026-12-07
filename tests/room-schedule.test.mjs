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
function screen(role='player',timezone='Europe/Kyiv'){
 const {document,window}=parseHTML('<html lang="uk"><body><div id="widget"></div><dialog><main></main></dialog></body></html>'),root=document.querySelector('#widget'),dialog=document.querySelector('dialog');dialog.close=()=>dialog.open=false;
 let current=Date.parse('2026-12-05T18:00:00Z'),row={starts_at:'2026-12-05T18:30:00.000Z',time_zone:'Europe/Kyiv'},pending=null;const calls=[],errors=[],state={cloud:true,gameId:'room',userId:role,role};const host={};
 const browserIntl=timezone?{DateTimeFormat:function(locale,options){return new Intl.DateTimeFormat(locale,{...options,timeZone:options?.timeZone||timezone});}}:Intl;
 vm.runInNewContext(source,{window:host,document,Intl:browserIntl,setInterval:()=>1,clearInterval(){}});
 const view=host.createRoomSchedule({state,root,now:()=>current,isActive:()=>true,toast:message=>errors.push(message),openModal:(title,html)=>{dialog.open=true;document.querySelector('main').innerHTML=html;},rpc:async(name,args)=>{calls.push({name,args});if(name==='get_room_schedule')return pending?pending:row;row={...args};return row;}});
 const click=text=>[...document.querySelectorAll('button')].find(el=>el.textContent===text).click();return {document,window,view,state,root,dialog,calls,errors,click,setTime:time=>current=Date.parse(time),setRow:value=>row=value,setPending:value=>pending=value};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
test('schedule changes to Game today at its start and hides old dates the next day in the room time zone',async()=>{
 const s=screen();await s.view.refresh(true);assert.match(s.root.textContent,/Наступна гра/);assert.equal(s.root.querySelector('button'),null);s.setTime('2026-12-05T18:30:00Z');await s.view.refresh(true);assert.match(s.root.textContent,/Гра сьогодні/);s.setTime('2026-12-05T23:01:00Z');await s.view.refresh(true);assert.equal(s.root.hidden,true);s.view.dispose();
});
test('keeper saves and clears a date; a player and a stale room editor cannot change it',async()=>{
 const s=screen('keeper');await s.view.refresh(true);s.root.querySelector('button').click();await flush();const form=s.document.querySelector('#nextGameForm'),input=form.querySelector('input');input.value='2026-12-07T19:00';form.dispatchEvent(new s.window.Event('submit',{cancelable:true}));await flush();assert.equal(s.calls.at(-1).name,'set_room_schedule');assert.equal(s.calls.at(-1).args.starts_at,'2026-12-07T17:00:00.000Z');assert.equal(s.dialog.open,false);
 await s.view.edit();s.click('Скинути дату гри');await flush();assert.equal(s.calls.at(-1).args.starts_at,null);assert.match(s.root.textContent,/Призначити/);await s.view.edit();s.document.querySelector('input').value='2026-12-09T19:00';s.state.gameId='another';const count=s.calls.length;s.document.querySelector('form').dispatchEvent(new s.window.Event('submit',{cancelable:true}));await flush();assert.equal(s.calls.length,count);s.state.role='player';await s.view.edit();assert.equal(s.calls.length,count);s.view.dispose();
});
test('a delayed schedule response from the previous room is discarded',async()=>{
 const s=screen();let finish;s.setPending(new Promise(resolve=>finish=resolve));const first=s.view.refresh(true);s.state.gameId='new-room';finish({starts_at:'2026-12-06T12:00:00Z',time_zone:'UTC'});await first;assert.ok(!s.root.textContent.includes('06'));s.setPending(null);s.setRow(null);await s.view.refresh(true);assert.equal(s.root.hidden,true);s.view.dispose();
});

test('Kyiv editor uses winter/summer offsets and rejects DST gaps and repeated times',async()=>{
 const s=screen('keeper');await s.view.edit();
 const save=async value=>{s.document.querySelector('input').value=value;s.document.querySelector('form').dispatchEvent(new s.window.Event('submit',{cancelable:true}));await flush();};
 await save('2027-07-07T19:00');assert.equal(s.calls.at(-1).args.starts_at,'2027-07-07T16:00:00.000Z');assert.equal(s.calls.at(-1).args.time_zone,'Europe/Kyiv');
 await s.view.edit();assert.equal(s.document.querySelector('input').value,'2027-07-07T19:00');
 for(const value of ['2027-03-28T03:30','2027-10-31T03:30']){const count=s.calls.length;await save(value);assert.equal(s.calls.length,count);assert.ok(s.document.querySelector('[role=status]').textContent);}
 s.view.dispose();
});
test('one UTC appointment displays in each browser system zone, regardless of the keeper zone',async()=>{
 for(const [timezone,expected] of [['Europe/Kyiv','19:20'],['Europe/Oslo','18:20'],['Europe/Istanbul','20:20'],['America/New_York','12:20']]){
  const s=screen('player',timezone);s.setRow({starts_at:'2026-12-07T17:20:00.000Z',time_zone:'Europe/Kyiv'});await s.view.refresh(true);
  assert.ok(s.root.textContent.includes(expected));assert.ok(s.root.textContent.includes(new Intl.DateTimeFormat('uk',{timeZone:timezone}).resolvedOptions().timeZone));assert.match(s.root.textContent,/за вашим часом/);s.view.dispose();
 }
});
test('Game today expires at midnight in the viewer system zone',async()=>{
 const s=screen('player','Europe/Oslo');s.setRow({starts_at:'2026-12-05T18:30:00.000Z',time_zone:'Europe/Kyiv'});
 s.setTime('2026-12-05T22:30:00Z');await s.view.refresh(true);assert.match(s.root.textContent,/Гра сьогодні/);
 s.setTime('2026-12-05T23:01:00Z');await s.view.refresh(true);assert.equal(s.root.hidden,true);s.view.dispose();
});
test('editor restores the keeper zone and previews the appointment in the browser zone',async()=>{
 const s=screen('keeper','Europe/Oslo');s.setRow({starts_at:'2026-12-07T17:20:00.000Z',time_zone:'Europe/Kyiv'});await s.view.edit();
 assert.equal(s.document.querySelector('input').value,'2026-12-07T19:20');
 assert.match(s.document.querySelector('.schedule-system-time').textContent,/Europe\/Oslo/);
 assert.match(s.document.querySelector('.schedule-local-preview').textContent,/18:20/);
 s.document.querySelector('form').dispatchEvent(new s.window.Event('submit',{cancelable:true}));await flush();
 assert.equal(s.calls.at(-1).args.starts_at,'2026-12-07T17:20:00.000Z');
 s.setRow({starts_at:'2026-12-07T17:20:00.000Z',time_zone:'America/Chicago'});await s.view.edit();
 assert.equal(s.document.querySelector('input').value,'2026-12-07T11:20');
 assert.ok(s.document.querySelector('select [value="America/Chicago"]'));s.view.dispose();
});

test('explicit session times in other zones are preserved without date-specific overrides',async()=>{
 const f=setup();await bridge(f,'keeper','set_room_schedule',{target_game:game,starts_at:'2026-12-08T16:00:00.000Z',time_zone:'Europe/Oslo'});
 for(const user of ['alice','bob','keeper']){
  const row=(await(await bridge(f,user,'get_room_schedule',{target_game:game})).json()).data;
  assert.equal(row.starts_at,'2026-12-08T16:00:00.000Z');assert.equal(row.time_zone,'Europe/Oslo');
 }
});

test('time menu converts the same instant between zones and saves an edited time as UTC',async()=>{
 const s=screen('keeper');await s.view.edit();const input=s.document.querySelector('input'),select=s.document.querySelector('select');
 assert.equal(input.value,'2026-12-05T20:30');
 for(const option of select.querySelectorAll('option'))option.removeAttribute('selected');select.querySelector('[value="Europe/Oslo"]').setAttribute('selected','');select.onchange();
 assert.equal(input.value,'2026-12-05T19:30');
 input.value='2026-12-08T17:00';input.dispatchEvent(new s.window.Event('input'));assert.match(s.document.querySelector('table').textContent,/18:00/);
 s.document.querySelector('form').dispatchEvent(new s.window.Event('submit',{cancelable:true}));await flush();
 assert.equal(s.calls.at(-1).args.starts_at,'2026-12-08T16:00:00.000Z');assert.equal(s.calls.at(-1).args.time_zone,'Europe/Oslo');s.view.dispose();
});
