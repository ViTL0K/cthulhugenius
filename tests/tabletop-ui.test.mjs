import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
function screen(options={}){
 const {document,window}=parseHTML(read('public/migration/index.html'));document.querySelector('#roomView').classList.add('active');
 const data=new Map(),calls=[],timers=[],errors=[],actions=[];const state={gameId:'room',userId:'alice',role:'player',name:'Alice',members:[{user_id:'keeper',role:'keeper',display_name:'Keeper'},{user_id:'alice',role:'player',display_name:'Alice'}],games:[{id:'room',code:'CTH-TEST'}],roomSub:{send:async()=>{}}};
 const snapshot={scene:{id:'room-map',title:'Map',image:'',revision:'initial'},scenes:[{id:'room-map',title:'Map',revision:'initial'}],tokens:[],participants:state.members.map(member=>({...member,character_name:member.role==='player'?'Detective':'',hp:0,max_hp:12,sanity:47})),canEdit:false};
 let responder=()=>structuredClone(snapshot);
 const context=vm.createContext({window,document,localStorage:{getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)},AbortController,URLSearchParams,fetch:async()=>Response.json({world:null}),clearTimeout(){},Event:window.Event,setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval(){},setTimeout:()=>1,requestAnimationFrame:fn=>fn(),confirm:()=>true});
 if(options.worldWorkspace){vm.runInContext(read('public/atlas-interactions.js'),context);vm.runInContext(read('public/world-workspace.js'),context);}vm.runInContext(read('public/tabletop.js'),context);if(options.evidenceFactory)window.createEvidenceBoard=options.evidenceFactory;
 const table=window.createTabletop({state,rpc:async(name,args)=>{calls.push({name,args});return responder();},toast:error=>errors.push(error),avatar:()=>'<span>A</span>',openMaterials:()=>actions.push('materials'),openSheet:()=>actions.push('sheets'),roomSettings:()=>actions.push('settings'),createHero:async()=>actions.push('new-hero'),openRules:()=>actions.push('rules')});
 return {document,window,state,snapshot,table,calls,timers,errors,actions,storage:data,setResponse:fn=>responder=fn};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
test('materials and tabletop retain the same live session nodes, drafts and event handlers',async()=>{
 const s=screen(),chat=s.document.querySelector('.room-chat'),dice=s.document.querySelector('#dicePanel'),box=s.document.querySelector('#privateComposer input'),count=s.document.querySelector('#diceCount'),roster=s.document.querySelector('.roster');box.value='Unsent message';count.value='4';let changes=0;box.addEventListener('input',()=>changes++);
 s.table.setEnabled(true);await flush();assert.equal(s.document.querySelector('.vtt-right .room-chat')===chat,true);assert.equal(s.document.querySelector('.vtt-parked').hidden,true);assert.equal(s.document.querySelector('.vtt-right #dicePanel')===dice,true);assert.equal(s.document.querySelector('.vtt-roster-bar .roster'),roster);assert.equal(box.value,'Unsent message');assert.equal(count.value,'4');assert.equal(s.document.querySelector('.room').classList.contains('vtt-mode'),true);
 assert.equal(s.document.querySelectorAll('#privateLog').length,1);assert.equal(s.document.querySelectorAll('#audioVolume').length,1);assert.equal(s.document.querySelectorAll('#diceCount').length,1);
 assert.equal(s.document.querySelector('.vtt-stats'),null);assert.equal(s.document.querySelector('.vtt-quick-dock'),null);assert.equal(s.document.querySelector('.vtt-copy'),null);assert.equal(s.document.querySelector('.vtt-scene-tools').hidden,true);
 s.table.setEnabled(false);assert.equal(s.document.querySelector('.vtt-right .room-chat')===chat,true);assert.equal(s.document.querySelector('.vtt-right #dicePanel')===dice,true);assert.equal(s.document.querySelector('.vtt-roster-bar .roster')===roster,true);assert.equal(box.value,'Unsent message');box.dispatchEvent(new s.window.Event('input'));assert.equal(changes,1);assert.equal(s.document.querySelector('#structuredMaterialsMount').hidden,false);assert.equal(s.document.querySelector('.vtt-workspace').hidden,false);
 s.table.dispose();
});
test('audio shortcut controls proxy the original player without cloning or reloading it',async()=>{
 const s=screen(),toolbox=s.document.querySelector('.toolbox'),home=toolbox.parentElement,original=s.document.querySelector('#audioToggle'),volume=s.document.querySelector('#audioVolume');let play=0,levels=0;original.addEventListener('click',()=>play++);volume.addEventListener('input',()=>levels++);s.table.setEnabled(true);await flush();
 assert.equal(toolbox.parentElement,home);const mini=s.document.querySelector('.vtt-mini-audio');mini.querySelector('button').click();assert.equal(play,1);const range=mini.querySelector('input[aria-label="Гучність музики"]');range.value='23';range.dispatchEvent(new s.window.Event('input'));assert.equal(volume.value,'23');assert.equal(levels,1);s.table.dispose();
});
test('disabled/background tables do not poll and delayed snapshots from another room are discarded',async()=>{
 const s=screen();await s.table.refresh();assert.equal(s.calls.length,0);s.table.setEnabled(true);await flush();assert.equal(s.calls.length,1);s.table.setEnabled(false);s.timers.forEach(fn=>fn());assert.equal(s.calls.length,1);s.table.dispose();
});
test('the new layout adds no external imagery, hard-coded palette or font-family overrides',()=>{
 const css=read('public/tabletop.css'),themeLayout=css.replace(/\.evidence-card\[data-color=[^\]]+\]\{[^}]*\}/g,'');assert.doesNotMatch(themeLayout,/#[0-9a-f]{3,8}\b|font-family:|url\(/i);assert.match(css,/#roomView \.room\.vtt-mode/);assert.match(css,/@media\(max-width:800px\)/);assert.doesNotMatch(css,/vtt-rail:hover|vtt-rail:focus-within/);assert.match(css,/vtt-rail-open/);assert.match(css,/prefers-reduced-motion/);
});

test('a delayed snapshot from the previous room cannot replace the active table',async()=>{
 const s=screen();let finish;s.setResponse(()=>new Promise(resolve=>finish=resolve));s.table.setEnabled(true);s.state.gameId='another-room';const next=structuredClone(s.snapshot);next.scene.title='New room map';s.setResponse(()=>next);await s.table.refresh(true);finish(s.snapshot);await flush();assert.equal(s.document.querySelector('.vtt-map-world').dataset.sceneTitle,'New room map');s.table.dispose();
});

test('rail closes on repeat toggle, selecting a section and an outside click without hover/focus reopening it',async()=>{
 const s=screen();s.table.setEnabled(true);await flush();const rail=s.document.querySelector('.vtt-rail'),toggle=rail.firstElementChild;
 toggle.click();assert.equal(rail.classList.contains('vtt-rail-open'),true);toggle.click();assert.equal(rail.classList.contains('vtt-rail-open'),false);assert.equal(toggle.getAttribute('aria-expanded'),'false');
 rail.dispatchEvent(new s.window.Event('pointerenter'));assert.equal(rail.classList.contains('vtt-rail-open'),false);rail.dispatchEvent(new s.window.Event('pointerleave'));rail.dispatchEvent(new s.window.Event('pointerenter'));assert.equal(rail.classList.contains('vtt-rail-open'),true);
 toggle.click();assert.equal(rail.classList.contains('vtt-rail-open'),false);toggle.click();s.document.querySelector('.vtt-map-viewport').click();assert.equal(rail.classList.contains('vtt-rail-open'),false);
 toggle.click();const sheets=[...rail.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')==='Листи героїв');sheets.click();assert.equal(rail.classList.contains('vtt-rail-open'),false);assert.equal(s.document.querySelector('.vtt-hero-hub').hidden,false);s.document.querySelector('.vtt-hero-hub').querySelectorAll('button')[1].click();assert.deepEqual(s.actions,['sheets']);
 const map=rail.querySelector('[aria-label="Ігровий стіл"]');assert.equal(map.disabled,false);map.click();
 rail.querySelector('[aria-label="Матеріали"]').click();assert.deepEqual(s.actions,['sheets']);assert.equal(s.document.querySelector('.vtt-board').hidden,true);assert.equal(s.document.querySelector('#structuredMaterialsMount').hidden,false);
 assert.equal(rail.querySelector('[aria-label="Кидки кубиків"]'),null);assert.equal(rail.querySelector('[aria-label="Аудіомікшер"]'),null);s.table.dispose();
});
test('the right journal merges public and authorized private rolls, excludes chats and deduplicates echoes',async()=>{
 const s=screen(),publicLog=s.document.querySelector('#publicLog'),privateRolls=s.document.querySelector('#keeperRollLog');
 publicLog.innerHTML='<div class="message">Ordinary chat text</div><div class="message diceroll"><strong>Alice</strong><time datetime="2026-12-10T10:00:00Z">10:00</time><span>42 / 60</span></div>';
 privateRolls.innerHTML='<div class="message"><strong>Keeper · Private</strong><time datetime="2026-12-10T10:01:00Z">10:01</time><span>31 / 70</span></div>';
 s.table.setEnabled(true);await flush();const log=s.document.querySelector('.vtt-roll-log');assert.equal(log.querySelectorAll('.message').length,2);assert.match(log.textContent,/42 \/ 60/);assert.match(log.textContent,/31 \/ 70/);assert.ok(!log.textContent.includes('Ordinary chat text'));assert.equal(s.document.querySelector('.vtt-right #privateLog'),null);
 publicLog.append(publicLog.querySelector('.diceroll').cloneNode(true));s.table.refreshRolls();assert.equal(log.querySelectorAll('.message').length,2);
 publicLog.replaceChildren();privateRolls.replaceChildren();s.table.refreshRolls();assert.match(log.textContent,/Кидків ще немає/);s.table.dispose();
});
test('scene and full-screen controls remain above the universal desk; mouse panning/zoom still work',async()=>{
 const s=screen();s.table.setEnabled(true);await flush();const toolbar=s.document.querySelector('.vtt-map-toolbar'),labels=[...toolbar.querySelectorAll('button')].map(b=>b.textContent);
 for(const unwanted of ['За розміром','Рухати мапу','Мітка','+','−','Сітка'])assert.ok(!labels.includes(unwanted),unwanted);
 assert.ok(labels.includes('Повний екран'));assert.ok(!labels.includes('Додати фішку'));assert.ok(!labels.includes('Прибрати фішку'));assert.ok(!labels.includes('+ Дошка доказів'));assert.ok(labels.includes('+ Сцена'));assert.equal(s.document.querySelectorAll('#dicePanel').length,1);assert.equal(s.document.querySelector('.vtt-main #dicePanel'),null);
 const viewport=s.document.querySelector('.vtt-map-viewport'),world=s.document.querySelector('.vtt-map-world');viewport.getBoundingClientRect=()=>({left:0,top:0,width:800,height:500});
 const fire=(name,values)=>{const event=new s.window.Event(name,{bubbles:true,cancelable:true});Object.assign(event,values);viewport.dispatchEvent(event);};
 const initial=world.style.transform;fire('pointerdown',{button:0,clientX:100,clientY:100,pointerId:1});fire('pointermove',{clientX:140,clientY:130});fire('pointerup',{});assert.notEqual(world.style.transform,initial);
 const panned=world.style.transform;fire('wheel',{deltaY:-100,clientX:400,clientY:250});assert.notEqual(world.style.transform,panned);assert.equal(s.calls.some(call=>call.name==='move_tabletop_token'),false);s.table.dispose();
});
test('legacy tokens do not render and the active scene selector lives inside scene management',async()=>{
 const s=screen();s.snapshot.tokens=[{user_id:'alice',x:.2,y:.3,revision:2}];s.table.setEnabled(true);await flush();assert.equal(s.document.querySelector('.vtt-token'),null);assert.equal(s.document.querySelector('[aria-label="Фішка персонажа"]'),null);assert.ok(s.document.querySelector('.vtt-scene-actions [aria-label="Активна сцена"]'));assert.equal(s.document.querySelector('.vtt-scene-background').hidden,true);s.table.dispose();
});

test('one bottom player shows its starter, proxies seeking and opens the mixer popup',async()=>{
 const s=screen();s.state.audioSharedTrack={label:'Rain'};s.state.audioStartedBy='alice';s.state.audioController='keeper';const seek=s.document.querySelector('#audioSeek');seek.max='240';seek.value='30';seek.disabled=false;s.document.querySelector('#audioTime').textContent='0:30 / 4:00';let sought=0;seek.addEventListener('change',()=>sought++);
 s.table.setEnabled(true);await flush();assert.equal(s.document.querySelectorAll('.vtt-mini-audio').length,1);assert.ok(s.document.querySelector('.vtt-footer .vtt-mini-audio'));assert.equal(s.document.querySelector('.vtt-header-tools .vtt-mini-audio'),null);
 const player=s.document.querySelector('.vtt-now-playing');assert.match(player.textContent,/Rain/);assert.match(player.textContent,/Alice/);assert.match(player.textContent,/0:30 \/ 4:00/);const progress=player.querySelector('[aria-label="Позиція аудіотреку"]');progress.value='70';progress.dispatchEvent(new s.window.Event('change'));assert.equal(seek.value,'70');assert.equal(sought,1);
 const button=s.document.querySelector('[aria-controls="roomAudioPopup"]');button.click();assert.equal(button.getAttribute('aria-expanded'),'true');assert.equal(s.document.querySelector('.vtt-audio-popup').hidden,false);assert.ok(s.document.querySelector('.vtt-audio-popup #audioTrackForm'));assert.ok(s.document.querySelector('.vtt-audio-popup #audioTrackList'));button.click();assert.equal(s.document.querySelector('.vtt-audio-popup').hidden,true);s.table.dispose();
});


test('room code is on the right, legacy tools are absent and the latest roll is last and scrolled into view',async()=>{
 const s=screen();s.table.setEnabled(true);await flush();assert.ok(s.document.querySelector('.room-controls .room-id'));assert.equal(s.document.querySelector('.room-title .room-id'),null);assert.equal(s.document.querySelector('[data-panel-toggle="right"]'),null);assert.equal(s.document.querySelector('.toolbox .tool-btn'),null);assert.equal(s.document.querySelector('.vtt-drawer'),null);
 const log=s.document.querySelector('.vtt-roll-log');Object.defineProperty(log,'scrollHeight',{value:400,configurable:true});log.scrollTop=0;s.document.querySelector('#publicLog').innerHTML='<div class="message diceroll"><time datetime="2026-12-10T12:02:00Z"></time><span>Newest</span></div><div class="message diceroll"><time datetime="2026-12-10T12:01:00Z"></time><span>Older</span></div>';s.table.refreshRolls();assert.match(log.lastElementChild.textContent,/Newest/);assert.equal(log.scrollTop,400);
 const button=s.document.querySelector('[aria-controls="roomAudioPopup"]');button.click();s.document.querySelector('.vtt-map-viewport').click();assert.equal(s.document.querySelector('.vtt-audio-popup').hidden,true);button.click();s.document.querySelector('#audioTrackName').dispatchEvent(new s.window.Event('keydown',{bubbles:true}));s.table.dispose();
});


test('scene administration is grouped, closes outside and stays restricted to the Keeper; empty audio has no misleading playback controls',async()=>{
 const s=screen();s.table.setEnabled(true);await flush();const group=s.document.querySelector('.vtt-scene-tools');assert.equal(group.tagName,'DETAILS');assert.equal(group.hasAttribute('open'),false);assert.equal(group.hidden,true);assert.equal(group.querySelector('summary').textContent,'Керування сценою');
 const player=s.document.querySelector('.vtt-now-playing');assert.equal(player.classList.contains('is-idle'),true);assert.equal(player.querySelector('button').disabled,true);assert.equal(player.querySelector('[aria-label="Позиція аудіотреку"]').hidden,true);assert.match(player.textContent,/Немає активного треку/);
 const data=structuredClone(s.snapshot);data.canEdit=true;s.setResponse(()=>data);await s.table.refresh(true);assert.equal(group.hidden,false);group.open=true;s.document.querySelector('.vtt-map-viewport').click();assert.equal(group.open,false);
 s.state.audioSharedTrack={label:'A very long track title'};await s.table.refresh(true);assert.equal(player.classList.contains('is-idle'),false);assert.equal(player.querySelector('button').disabled,false);assert.equal(player.querySelector('.vtt-track-name').title,'A very long track title');assert.equal(player.querySelector('[aria-label="Позиція аудіотреку"]').hidden,false);
 const form=s.document.querySelector('#audioTrackForm');assert.equal(form.querySelectorAll('label').length,2);assert.ok(form.querySelector('label #audioTrackName'));assert.ok(form.querySelector('label #audioTrackUrl'));s.table.dispose();
});


test('dice and sheet checks have independent ID-based journals and scroll to their latest results on entry and updates',async()=>{
 const s=screen();s.document.querySelector('#publicLog').replaceChildren();const source=s.document.querySelector('#keeperRollLog');source.innerHTML='<div class="message" data-roll-id="one" data-roll-kind="dice"><time datetime="2026-12-10T10:00:00Z"></time>46</div><div class="message" data-roll-id="one" data-roll-kind="dice"><time datetime="2026-12-10T10:00:01Z"></time>46</div><div class="message" data-roll-id="two" data-roll-kind="dice"><time datetime="2026-12-10T10:00:02Z"></time>46</div><div class="message" data-roll-id="three" data-roll-kind="check"><time datetime="2026-12-10T10:00:03Z"></time>INT 53</div>';
 s.table.setEnabled(true);await flush();const normal=s.document.querySelector('.vtt-roll-log:not(.vtt-check-log)'),checks=s.document.querySelector('.vtt-check-log');assert.equal(normal.querySelectorAll('.message').length,2);assert.equal(checks.querySelectorAll('.message').length,1);assert.match(checks.textContent,/INT 53/);for(const log of [normal,checks]){Object.defineProperty(log,'scrollHeight',{value:300,configurable:true});log.scrollTop=0;}
 s.table.setEnabled(false);s.table.setEnabled(true);await flush();assert.equal(normal.scrollTop,300);assert.equal(checks.scrollTop,300);const mixer=s.document.querySelector('[aria-controls=roomAudioPopup]');assert.equal(mixer.textContent,'♫');assert.equal(mixer.getAttribute('aria-label'),'Аудіомікшер');s.state.audioSharedTrack={label:'Music'};s.state.audioPlaying=true;await s.table.refresh(true);assert.equal(s.document.querySelector('.vtt-track-controls button').textContent,'⏸');s.table.dispose();
});


test('room and desk tabs repeatedly restore the right surface without a duplicate management menu',async()=>{
 const s=screen(),tabs=s.document.querySelector('.room-head .vtt-view-tabs'),roomTab=tabs.querySelectorAll('button')[0],deskTab=tabs.querySelectorAll('button')[1];for(let n=0;n<3;n++){deskTab.click();await flush();assert.equal(s.document.querySelector('.vtt-board').hidden,false);assert.equal(s.document.querySelector('#structuredMaterialsMount').hidden,true);assert.equal(s.document.querySelector('.room-dice-sidebar').hidden,true);roomTab.click();assert.equal(s.document.querySelector('#structuredMaterialsMount').hidden,false);assert.equal(s.document.querySelector('.room-dice-sidebar').hidden,true);assert.equal(s.document.querySelector('.vtt-workspace').hidden,false);}assert.equal(s.document.querySelector('.vtt-room-management'),null);assert.equal(s.document.querySelector('.classic-room-tools'),null);assert.equal(s.document.querySelectorAll('#dicePanel').length,1);deskTab.click();await flush();s.document.querySelector('.vtt-board').hidden=true;s.table.setEnabled(true);assert.equal(s.document.querySelector('.vtt-board').hidden,false);s.table.dispose();
});
test('new rolls receive a temporary highlight without re-highlighting loaded or unchanged history',async()=>{
 const s=screen();s.document.querySelector('#publicLog').replaceChildren();s.document.querySelector('#keeperRollLog').replaceChildren();s.table.setEnabled(true);await flush();s.document.querySelector('#keeperRollLog').innerHTML='<div class="message" data-roll-id="arrival" data-roll-kind="check"><time datetime="2026-12-11T10:00:00Z"></time><span class="roll-message-text">INT: 53 (70/35/14)\nSuccess</span></div>';s.table.refreshRolls();const row=s.document.querySelector('.vtt-check-log .message');assert.equal(row.classList.contains('vtt-new-roll'),true);s.table.refreshRolls();assert.equal(s.document.querySelector('.vtt-check-log .message'),row);assert.match(read('public/tabletop.css'),/vttRollArrival 2\.8s/);s.table.dispose();
});

test('both room modes keep five navigation sections, one roster/dice/audio instance and a dedicated hero creation action',async()=>{
 const s=screen();s.table.setEnabled(false);const roster=s.document.querySelector('.vtt-roster-bar .roster'),audio=s.document.querySelector('.vtt-footer');assert.equal(s.document.querySelector('.vtt-rail').querySelectorAll('button').length,6);s.table.showSheets();assert.equal(s.document.querySelector('.vtt-hero-hub').hidden,false);s.document.querySelector('.vtt-hero-hub button').click();await flush();assert.deepEqual(s.actions,['new-hero']);s.table.setEnabled(true);await flush();assert.equal(s.document.querySelector('.vtt-roster-bar .roster')===roster,true);assert.equal(s.document.querySelector('.vtt-footer')===audio,true);s.table.setEnabled(false);assert.equal(s.document.querySelector('.vtt-workspace').hidden,false);assert.equal(s.document.querySelector('.vtt-board').hidden,true);assert.equal(s.document.querySelectorAll('#dicePanel').length,1);s.table.dispose();
});
test('forced live refresh defers a snapshot while evidence is being dragged rather than replacing its revision',async()=>{
 let dragging=false;const s=screen({evidenceFactory:()=>({render(){},scale(){},cancelLink(){},dispose(){},isDragging:()=>dragging})});s.table.setEnabled(true);await flush();const world=s.document.querySelector('.vtt-map-world');assert.equal(world.dataset.sceneTitle,'Map');dragging=true;s.snapshot.scene.title='Remote update';await s.table.refresh(true);assert.equal(world.dataset.sceneTitle,'Map');dragging=false;await s.table.refresh(true);assert.equal(world.dataset.sceneTitle,'Remote update');s.table.dispose();
});

test('pinned world views keep the board, roster, dice and audio nodes mounted and stop tabletop polling while reading atlas',async()=>{
 const s=screen({worldWorkspace:true});s.table.setEnabled(true);await flush();const board=s.document.querySelector('.vtt-board'),canvas=s.document.querySelector('.vtt-map-world'),roster=s.document.querySelector('.roster'),dice=s.document.querySelector('#dicePanel'),audio=s.document.querySelector('#audioTrackForm');const controls=s.document.querySelector('.world-workspace-tabs');assert.equal(controls.querySelectorAll('button').length,5);[...controls.querySelectorAll('button')].find(b=>b.textContent==='Карта світу').click();await flush();assert.equal(board.hidden,true);assert.equal(s.document.querySelector('.world-workspace').hidden,false);const reads=s.calls.length;s.timers.forEach(fn=>fn());await flush();assert.equal(s.calls.length,reads);[...controls.querySelectorAll('button')].find(b=>b.textContent==='Дошка').click();await flush();assert.equal(board.hidden,false);assert.equal(s.document.querySelector('.vtt-map-world'),canvas);assert.equal(s.document.querySelector('.roster'),roster);assert.equal(s.document.querySelector('#dicePanel'),dice);assert.equal(s.document.querySelector('#audioTrackForm'),audio);assert.equal(s.document.querySelector('.world-workspace').hidden,true);s.table.dispose();
});
