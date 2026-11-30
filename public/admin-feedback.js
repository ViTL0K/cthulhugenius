/* Admin feedback groups and reversible archiving; report text stays authored. */
export function createFeedbackView({document,tabs,list,save,refresh,onError=()=>{},translate=key=>key}){
 let items=[],filter='new';const t=key=>translate(key);
 const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
 const groups=[['new','Нові'],['reviewed','Вирішується'],['done','Зроблені'],['archive','Архів']];
 const group=item=>item.archived===true?'archive':['new','reviewed','done'].includes(item.status)?item.status:'new';
 function button(label,action){const el=node('button',t(label));el.type='button';el.addEventListener('click',action);return el;}
 async function update(row,patch){const buttons=[...row.querySelectorAll('button,select')];buttons.forEach(el=>el.disabled=true);try{await save(patch);await refresh();}catch(error){onError(error.message);}finally{buttons.forEach(el=>el.disabled=false);}}
 function render(){
  tabs.replaceChildren();for(const [value,label]of groups){const tab=button(label,()=>{filter=value;render();});tab.className='feedback-tab';tab.dataset.feedbackFilter=value;tab.setAttribute('aria-pressed',String(value===filter));tab.append(node('span',String(items.filter(item=>group(item)===value).length),'feedback-tab-count'));tabs.append(tab);}
  list.replaceChildren();const visible=items.filter(item=>group(item)===filter).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  if(!visible.length){list.append(node('div',t(filter==='archive'?'Архів порожній.':'У цьому розділі немає звернень.'),'empty'));return;}
  for(const item of visible){
   const row=node('article',undefined,'feedback-card');row.dataset.feedbackId=item.id;row.append(node('h3',t(item.kind||'Повідомлення')),node('small',(item.display_name||t('Користувач'))+' · '+new Date(item.created_at).toLocaleString('uk-UA')),node('p',item.text));
   const actions=node('div',undefined,'feedback-actions'),select=node('select');select.setAttribute('aria-label',t('Стан повідомлення'));for(const [value,label]of [['new','Нове'],['reviewed','Вирішується'],['done','Зроблено']]){const option=node('option',t(label));option.value=value;select.append(option);}select.value=item.status||'new';
   actions.append(select,button('Зберегти стан',()=>update(row,{id:item.id,status:select.value})),button(item.archived?'Повернути з архіву':'До архіву',()=>update(row,{id:item.id,archived:!item.archived})));row.append(actions);list.append(row);
  }
 }
 return {render(next){items=next||[];render();}};
}
