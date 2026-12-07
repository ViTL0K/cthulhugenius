/* Shared next-session date, edited by the keeper and read by room members. */
(()=>{
 window.createRoomSchedule=({state,root,rpc,openModal,toast,isActive=()=>true,translate=key=>key,now=()=>Date.now()})=>{
  const t=key=>translate(key),make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  let scope='',schedule=null,loadedAt=0,busy=false,paint='';
  const key=()=>state.gameId+':'+state.userId;
  const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
  const language=()=>document.documentElement.lang||'uk';
  const format=(time,tz=zone())=>new Intl.DateTimeFormat(language(),{dateStyle:'short',timeStyle:'short',timeZone:tz}).format(time);
  function wallTime(time,tz=zone()){
   const parts=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(time);
   const p=Object.fromEntries(parts.map(part=>[part.type,part.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }
  function fromWall(value,tz=zone()){
   if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return NaN;
   const target=Date.parse(value+'Z');if(!Number.isFinite(target))return NaN;
   // Match the selected wall clock using actual offsets on this date, including DST.
   const candidates=new Set();
   for(const delta of [-86400000,0,86400000]){
    const sample=target+delta,offset=Date.parse(wallTime(sample,tz)+'Z')-sample;
    const candidate=target-offset;if(wallTime(candidate,tz)===value)candidates.add(candidate);
   }
   // A nonexistent or repeated clock time needs an unambiguous choice by the keeper.
   return candidates.size===1?[...candidates][0]:NaN;
  }
  const dateKey=(time,tz)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(time);
  function render(){
   const keeper=state.role==='keeper',start=Date.parse(schedule?.starts_at),current=now(),lang=document.documentElement.lang||'uk';let text='',live=false;
   if(Number.isFinite(start)){
    const sameDay=dateKey(start,zone())===dateKey(current,zone());
    if(current>=start&&sameDay){text='✦ '+t('Гра сьогодні!');live=true;}
    else if(current<start){
     text=t('Наступна гра')+': '+format(start)+' · '+t('за вашим часом')+' ('+zone()+')';
    }
   }
   if(!text&&keeper)text=t('Призначити наступну гру');
   const signature=JSON.stringify([text,keeper,live]);if(paint===signature)return;paint=signature;root.replaceChildren();root.hidden=!text;root.classList.toggle('game-today',live);
   if(!text)return;const label=make(keeper?'button':'span',text);label.className='next-game-label';if(keeper){label.type='button';label.title=t('Налаштування часу');label.addEventListener('click',()=>void edit());}root.append(label);if(keeper){const menu=make('button',t('Часові пояси'));menu.type='button';menu.className='btn';menu.style.cssText='font-size:12px;padding:4px 8px;margin-left:6px';menu.onclick=()=>void edit();root.append(menu);}
  }
  async function refresh(force=false){
   if(!state.cloud||!state.gameId||!state.userId||!isActive()){root.hidden=true;paint='';return;}
   const currentKey=key();if(scope!==currentKey){scope=currentKey;schedule=null;loadedAt=0;paint='';root.replaceChildren();root.hidden=true;}
   render();if(busy||!force&&now()-loadedAt<15000)return;busy=true;const game=state.gameId,user=state.userId;
   try{const row=await rpc('get_room_schedule',{target_game:game});if(key()!==currentKey||!isActive())return;schedule=row;loadedAt=now();render();}catch{loadedAt=0;}finally{busy=false;}
  }
  async function edit(){
   if(state.role!=='keeper'||!state.gameId||!isActive())return;const game=state.gameId,user=state.userId;let row;
   try{row=await rpc('get_room_schedule',{target_game:game});}catch(error){toast(error.message);return;}if(state.gameId!==game||state.userId!==user||state.role!=='keeper'||!isActive())return;
   openModal(t('Налаштування часу'),'<form id="nextGameForm" class="next-game-form"></form>');const form=document.querySelector('#nextGameForm');const input=make('input');input.type='datetime-local';input.required=true;input.setAttribute('aria-label',t('Дата та час гри'));
   const previous=Date.parse(row?.starts_at);let timezone=row?.time_zone||'Europe/Kyiv';if(Number.isFinite(previous)){input.value=wallTime(previous,timezone);}
   const label=make('label',t('Дата та час гри'));label.append(input);
   const zones=[['Europe/Kyiv','Київ'],['Europe/Oslo','Осло'],['Europe/Warsaw','Варшава'],['Europe/Berlin','Берлін'],['Europe/Istanbul','Стамбул'],['Europe/London','Лондон'],['America/New_York','Нью-Йорк'],['UTC','UTC']];
   const browserZone=zone();for(const id of [browserZone,timezone])if(!zones.some(([value])=>value===id))zones.push([id,id]);
   const select=make('select');select.setAttribute('aria-label',t('Часовий пояс'));
   for(const [id,name] of zones){const option=make('option',t(name)+' · '+id);option.value=id;if(id===timezone)option.selected=true;select.append(option);}
   const zoneLabel=make('label',t('Часовий пояс'));zoneLabel.append(select);
   const system=make('p',t('Ваш системний час (Windows/браузер)')+': '+browserZone+' · '+format(now(),browserZone));system.className='schedule-system-time';
   const hint=make('p',''),preview=make('table');hint.className='schedule-local-preview';hint.setAttribute('aria-live','polite');preview.style.cssText='width:100%;margin:16px 0;text-align:left';preview.setAttribute('aria-live','polite');
   const status=make('p','');status.setAttribute('role','status');const actions=make('div');actions.className='room-extras-actions';let saving=false;
   function previewTimes(){
    preview.replaceChildren();const instant=fromWall(input.value,timezone);hint.textContent=Number.isFinite(instant)?t('За вашим часом')+': '+format(instant,browserZone)+' ('+browserZone+')':'';if(!Number.isFinite(instant))return;
    for(const [id,name] of zones){const tr=make('tr'),city=make('th',t(name)+' · '+id),time=make('td',format(instant,id));tr.append(city,time);preview.append(tr);}
   }
   input.addEventListener('input',previewTimes);
   select.onchange=()=>{const instant=fromWall(input.value,timezone);timezone=select.value;if(Number.isFinite(instant))input.value=wallTime(instant,timezone);previewTimes();};
   previewTimes();
   async function save(clear=false){
    if(saving||state.gameId!==game||state.userId!==user||state.role!=='keeper'||!isActive())return;const selected=fromWall(input.value,timezone);if(!clear&&!Number.isFinite(selected)){status.textContent=t('Вкажи однозначні дату та час у вибраному поясі.');return;}saving=true;for(const b of actions.querySelectorAll('button'))b.disabled=true;
    try{const saved=await rpc('set_room_schedule',{target_game:game,starts_at:clear?null:new Date(selected).toISOString(),time_zone:timezone});if(state.gameId!==game||state.userId!==user)return;schedule=saved;scope=key();loadedAt=now();render();form.closest('dialog')?.close();}catch(error){status.textContent=error.message;}finally{saving=false;for(const b of actions.querySelectorAll('button'))b.disabled=false;}
   }
   const submit=make('button',t('Зберегти'));submit.type='submit';submit.className='btn primary';actions.append(submit);if(row?.starts_at){const clear=make('button',t('Скинути дату гри'));clear.type='button';clear.className='btn';clear.addEventListener('click',()=>void save(true));actions.append(clear);}form.append(system,label,zoneLabel,hint,preview,status,actions);form.addEventListener('submit',event=>{event.preventDefault();void save();});input.focus();
  }
  const timer=setInterval(()=>{void refresh();},10000);return {refresh,edit,dispose(){clearInterval(timer);root.replaceChildren();root.hidden=true;}};
 };
})();
