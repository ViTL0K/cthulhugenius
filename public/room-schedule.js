/* Shared next-session date, edited by the keeper and read by room members. */
(()=>{
 window.createRoomSchedule=({state,root,rpc,openModal,toast,isActive=()=>true,translate=key=>key,now=()=>Date.now()})=>{
  const t=key=>translate(key),make=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  let scope='',schedule=null,loadedAt=0,busy=false,paint='';
  const key=()=>state.gameId+':'+state.userId;
  const zone=()=>schedule?.time_zone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
  const dateKey=(time,tz)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(time);
  function render(){
   const keeper=state.role==='keeper',start=Date.parse(schedule?.starts_at),current=now(),lang=document.documentElement.lang||'uk';let text='',live=false;
   if(Number.isFinite(start)){
    const sameDay=dateKey(start,zone())===dateKey(current,zone());
    if(current>=start&&sameDay){text='✦ '+t('Гра сьогодні!');live=true;}
    else if(current<start){text=t('Наступна гра')+': '+new Intl.DateTimeFormat({uk:'uk-UA',ru:'ru-RU',en:'en-GB'}[lang]||'uk-UA',{dateStyle:'short',timeStyle:'short',timeZone:zone()}).format(start)+' · '+zone();}
   }
   if(!text&&keeper)text=t('Призначити наступну гру');
   const signature=JSON.stringify([text,keeper,live]);if(paint===signature)return;paint=signature;root.replaceChildren();root.hidden=!text;root.classList.toggle('game-today',live);
   if(!text)return;const label=make(keeper?'button':'span',text);label.className='next-game-label';if(keeper){label.type='button';label.title=t('Редагувати наступну гру');label.addEventListener('click',()=>void edit());}root.append(label);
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
   openModal(t('Наступна гра'),'<form id="nextGameForm" class="next-game-form"></form>');const form=document.querySelector('#nextGameForm');const input=make('input');input.type='datetime-local';input.required=true;input.setAttribute('aria-label',t('Дата та час гри'));
   const previous=Date.parse(row?.starts_at);if(Number.isFinite(previous)){const local=new Date(previous);local.setMinutes(local.getMinutes()-local.getTimezoneOffset());input.value=local.toISOString().slice(0,16);}
   const label=make('label',t('Дата та час гри'));label.append(input);const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';const hint=make('small',t('Часовий пояс')+': '+timezone),status=make('p','');status.setAttribute('role','status');const actions=make('div');actions.className='room-extras-actions';let saving=false;
   async function save(clear=false){
    if(saving||state.gameId!==game||state.userId!==user||state.role!=='keeper'||!isActive())return;const selected=Date.parse(input.value);if(!clear&&!Number.isFinite(selected)){status.textContent=t('Вкажи дату та час гри.');return;}saving=true;for(const b of actions.querySelectorAll('button'))b.disabled=true;
    try{const saved=await rpc('set_room_schedule',{target_game:game,starts_at:clear?null:new Date(selected).toISOString(),time_zone:timezone});if(state.gameId!==game||state.userId!==user)return;schedule=saved;scope=key();loadedAt=now();render();form.closest('dialog')?.close();}catch(error){status.textContent=error.message;}finally{saving=false;for(const b of actions.querySelectorAll('button'))b.disabled=false;}
   }
   const submit=make('button',t('Зберегти'));submit.type='submit';submit.className='btn primary';actions.append(submit);if(row?.starts_at){const clear=make('button',t('Скинути дату гри'));clear.type='button';clear.className='btn';clear.addEventListener('click',()=>void save(true));actions.append(clear);}form.append(label,hint,status,actions);form.addEventListener('submit',event=>{event.preventDefault();void save();});input.focus();
  }
  const timer=setInterval(()=>{void refresh();},10000);return {refresh,edit,dispose(){clearInterval(timer);root.replaceChildren();root.hidden=true;}};
 };
})();
