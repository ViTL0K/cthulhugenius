/* Small room controls; values and read markers remain scoped to the current user/room. */
window.installSheetResourceControls=paper=>{
 for(const key of ['CurrentHP','CurrentMagic','CurrentLuck','CurrentSanity']){
  const input=paper.querySelector(`[data-sheet-key="${key}"]`);if(!input||input.readOnly||input.dataset.resourceCurrent)return;
  input.dataset.resourceCurrent='true';input.inputMode='numeric';
  const controls=document.createElement('span');controls.className='sheet-resource-steps';
  Object.assign(controls.style,{left:`calc(${input.style.left} + ${input.style.width} - 1.35%)`,top:input.style.top,width:'1.35%',height:input.style.height});
  for(const [step,label]of [[1,'▲'],[-1,'▼']]){
   const button=document.createElement('button');button.type='button';button.textContent=label;button.dataset.resourceStep=String(step);button.dataset.resourceName=key;button.setAttribute('aria-label',(step>0?'+1 · ':'−1 · ')+key);
   button.addEventListener('click',()=>{const value=input.value.trim()===''?0:Number(input.value);if(!Number.isFinite(value))return;input.value=String(Math.max(0,value+step));input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));});controls.append(button);
  }
  input.after(controls);
 }
};
window.createPrivateChatNotices=({state,storage,translate=x=>x,onOpen=()=>{}})=>{
 let scope='',read={},counts=new Map();
 const select=()=>document.querySelector('#privateRecipient');
 const box=()=>document.querySelector('.chatbox.private');
 function sync(){
  if(!state.cloud||!state.gameId||!state.userId)return;
  const key='cth-private-read:'+state.userId+':'+state.gameId;
  if(scope!==key){scope=key;counts=new Map();try{read=JSON.parse(storage.getItem(key)||'{}')||{};}catch{read={};}}
  const current=select()?.value,visible=!document.hidden&&!box()?.classList.contains('chat-collapsed')&&document.querySelector('#roomView')?.classList.contains('active');
  const incoming=state.messages.filter(row=>row.visibility!=='all'&&row.recipient_id===state.userId&&(!row.game_id||row.game_id===state.gameId));
  const marker=row=>Number(row.seq)||Date.parse(row.created_at)||0;
  if(visible&&current){for(const row of incoming)if(row.sender_id===current)read[current]=Math.max(Number(read[current])||0,marker(row));try{storage.setItem(key,JSON.stringify(read));}catch{}}
  counts=new Map();for(const row of incoming)if(marker(row)>(Number(read[row.sender_id])||0))counts.set(row.sender_id,(counts.get(row.sender_id)||0)+1);
  for(const option of select()?.options||[]){const member=state.members.find(m=>m.user_id===option.value);if(member)option.textContent=member.display_name+(counts.get(option.value)?' · '+counts.get(option.value):'');}
  let badge=document.querySelector('#privateUnread');
  if(!badge&&box()){badge=document.createElement('button');badge.type='button';badge.id='privateUnread';badge.className='private-unread';badge.setAttribute('aria-live','polite');box().querySelector('.chat-head').append(badge);badge.onclick=()=>{const peer=counts.keys().next().value;if(!peer)return;select().value=peer;select().dispatchEvent(new Event('change',{bubbles:true}));if(box().classList.contains('chat-collapsed'))box().querySelector('[data-chat-toggle]').click();onOpen();sync();};}
  if(badge){const count=[...counts.values()].reduce((a,b)=>a+b,0);badge.hidden=!count;badge.textContent='✉ '+count;badge.title=translate('Непрочитані повідомлення');badge.setAttribute('aria-label',badge.title+': '+count);}
 }
 document.addEventListener('visibilitychange',sync);window.addEventListener('focus',sync);
 return {sync};
};
