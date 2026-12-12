import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../public/migration/index.html',import.meta.url),'utf8');
const esc=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
test('roster preserves saved room names over stale scene names on entry and refresh',()=>{
 const {document}=parseHTML('<div><div class="avatar"></div><div id="keeperName"></div><i id="keeperStatus"></i></div><div id="playersList"></div><div id="playerCount"></div><div id="noteCount"></div>');
 const state={cloud:true,gameId:'room',name:'Ведучий',members:[{user_id:'p',role:'player',display_name:'Андрій'}],notes:[],scenes:[{participants:{p:{name:'Surdmaure'}}}]};
 const ctx=vm.createContext({state,document,$:s=>document.querySelector(s),esc,roomSchedule:{refresh(){}},roomExtras:{refreshProfiles(){}},refreshSheetAvatars(){},onlineIds:()=>new Set(),participantAvatar:()=>'',rosterCharacterLabel:()=>'<small>Едвард Уитмор</small>',renderRecipient(){},renderRoomRole(){},renderRollHistory(){},readJSON:()=>({})});
 const start=source.indexOf('function players(){');vm.runInContext(source.slice(start,source.indexOf('\n',start)),ctx);
 for(const name of ['Андрій','Олег']){
  state.members[0].display_name=name;vm.runInContext('players()',ctx);
  assert.equal(document.querySelector('.participant-name').textContent,name);
  assert.equal(state.members[0].display_name,name);
  assert.equal(document.querySelector('small').textContent,'Едвард Уитмор');
 }
});
test('settings retain room name after asynchronous character details load',async()=>{
 const {document}=parseHTML('<section><div data-settings-player="p"><strong data-character-name></strong><span data-account-name>Surdmaure</span></div></section>');
 const state={gameId:'room',role:'keeper',members:[{user_id:'p',display_name:'Андрій'}]};
 const query={select(){return this;},eq(){return this;},not(){return this;},then(resolve){return Promise.resolve({data:[]}).then(resolve);}};
 const ctx=vm.createContext({state,modal:{open:true},characterNameProjection:'char_name',supabase:{from:()=>query,rpc(){throw Error('Account nicknames must not replace room names');}},playerCharacterName:()=> 'Едвард Уитмор',uiText:s=>s});
 vm.runInContext(source.slice(source.indexOf('  async function loadRoomSettingsNames('),source.indexOf('  async function saveRoomCover(')),ctx);
 ctx.list=document.querySelector('section');await vm.runInContext('loadRoomSettingsNames("room",list)',ctx);
 assert.equal(document.querySelector('[data-account-name]').textContent,'Андрій');
 assert.equal(document.querySelector('[data-character-name]').textContent,'Едвард Уитмор');
});
