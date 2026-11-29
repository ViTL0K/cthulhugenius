import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../public/migration/index.html',import.meta.url),'utf8');
test('room receiver handles seek, stale commands and paused restoration without replaying',async()=>{
 const source=html.slice(html.indexOf('  async function receiveRoomAudio('),html.indexOf("  $('#audioListenHere').onclick"));
 const calls=[],state={gameId:'room',userId:'alice',role:'player',members:[{user_id:'keeper',role:'keeper'}],audioTracks:[],audioPlaying:false,audioSharedTrack:{kind:'video',id:'ab_def-1234'},audioCommandAt:0};
 const ctx=vm.createContext({state,Date,audioTimeline:{seek:(position,share)=>calls.push(['seek',position,share])},refreshMemberNames:async()=>{},pauseRoomAudio:()=>{state.audioPlaying=false;},playTrackLocally:(track,position,share,playing=true)=>{calls.push(['load',position,playing]);state.audioPlaying=playing;},saveAudioTracks(){},renderAudioTrackList(){}});vm.runInContext(source,ctx);
 await ctx.receiveRoomAudio({action:'seek',user_id:'keeper',sent_at:Date.now(),command_id:'seek1',track:{kind:'video',id:'ab_def-1234',position:84},playing:false},'room');assert.deepEqual(calls[0],['seek',84,false]);
 const stamp=Date.now()+10;await ctx.receiveRoomAudio({action:'pause',user_id:'keeper',sent_at:stamp,command_id:'pause1',track:{kind:'video',id:'ab_def-1234',position:45}},'room');assert.deepEqual(calls.at(-1),['load',45,false]);const count=calls.length;
 await ctx.receiveRoomAudio({action:'seek',user_id:'keeper',sent_at:1,command_id:'old',track:{kind:'video',id:'ab_def-1234',position:2}},'room');assert.equal(calls.length,count);
 state.userId='keeper';state.audioCommandAt=0;state.audioLastCommand='';await ctx.receiveRoomAudio({action:'pause',user_id:'keeper',restore:true,sent_at:stamp,command_id:'restore',track:{kind:'video',id:'ab_def-1234',position:55}},'room');assert.deepEqual(calls.at(-1),['load',55,false]);
});
test('a paused YouTube snapshot cues at its saved time without starting playback',()=>{
 const source=html.slice(html.indexOf('  function cueYouTubeTrack('),html.indexOf('  function loadYTTrack(')),calls=[],nodes={};const state={audioPlayerReady:true,audioPlaying:false,audioPendingTrack:{kind:'video',id:'ab_def-1234',position:45,startedAt:0},audioPlayer:{cueVideoById:d=>calls.push(['cue',d]),loadVideoById:d=>calls.push(['play',d])}};
 const ctx=vm.createContext({state,Date,$:id=>nodes[id]??={replaceChildren(){}},applyAudioVolume(){},audioTimeline:{stopSpotify(){}}});vm.runInContext(source+';cueYouTubeTrack();',ctx);assert.equal(calls[0][0],'cue');assert.equal(calls[0][1].startSeconds,45);
});

test('room music permission is keeper-only, persists per room and blocks player audio commands',async()=>{
 const {setup,game,otherGame,origin}=await import('./library-helper.mjs');
 const {default:worker}=await import('../worker.mjs');
 const {env,tokens}=setup();
 async function bridge(user,body){
  const response=await worker.fetch(new Request(origin+'/api/migration/bridge',{
   method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+tokens[user],'Content-Type':'application/json'},
   body:JSON.stringify(body)
  }),env);
  return {status:response.status,...await response.json()};
 }
 const rpc=(user,name,args)=>bridge(user,{kind:'rpc',name,args:{target_game:game,...args}});
 const poll=(user,id=game)=>bridge(user,{kind:'realtime',game:id,tables:[]});
 const command=(user,action)=>bridge(user,{kind:'realtime',game,action:'send',event:'audio-state',
  payload:{action,track:{kind:'video',id:'ab_def-1234'}}});
 const set=(user,value)=>rpc(user,'set_room_music_policy',{player_music_allowed:value});
 assert.equal((await poll('alice')).data.playerMusicAllowed,true);
 assert.equal((await command('alice','add')).status,200);
 assert.equal((await set('alice',false)).status,403);
 assert.equal((await set('keeper',false)).data,false);
 assert.equal((await rpc('alice','get_room_music_policy')).data,false);
 for(const action of ['add','play','pause','seek','stop','remove']){
  assert.equal((await command('alice',action)).status,403);
 }
 assert.equal((await command('keeper','play')).status,200);
 const playerPoll=await poll('alice');
 assert.equal(playerPoll.data.playerMusicAllowed,false);
 assert.equal(playerPoll.data.audioState.user_id,'keeper');
 assert.equal((await poll('keeper',otherGame)).data.playerMusicAllowed,true);
 assert.equal((await set('keeper',true)).data,true);
 assert.equal((await command('alice','add')).status,200);
});
