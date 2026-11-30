import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {createFeedbackView} from '../public/admin-feedback.js';
function ui(){
 const {document,window}=parseHTML('<html><body><div id="tabs"></div><div id="list"></div></body></html>');
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return [...this.querySelectorAll('option')].find(o=>o.hasAttribute('selected'))?.value||this.querySelector('option')?.value||'';},set(value){for(const option of this.querySelectorAll('option'))option.toggleAttribute('selected',option.value===value);}});
 let items=[{id:'a',status:'new',text:'Новий баг <script>unsafe</script>',kind:'Помилка / баг',display_name:'Автор',created_at:'2026-11-27T10:00:00Z'},{id:'b',status:'reviewed',text:'Робота',created_at:'2026-11-27T11:00:00Z'},{id:'c',status:'done',text:'Готово',created_at:'2026-11-27T12:00:00Z'},{id:'d',status:'reviewed',archived:true,text:'Архівний',created_at:'2026-11-27T13:00:00Z'}],fail=false;const errors=[],writes=[];
 const view=createFeedbackView({document,tabs:document.querySelector('#tabs'),list:document.querySelector('#list'),save:async patch=>{if(fail)throw Error('Мережа недоступна');writes.push(patch);items=items.map(item=>item.id===patch.id?{...item,...patch}:item);},refresh:async()=>view.render(items),onError:message=>errors.push(message)});view.render(items);
 const filter=key=>document.querySelector('[data-feedback-filter="'+key+'"]').click(),action=label=>[...document.querySelectorAll('#list button')].find(button=>button.textContent===label).click();
 return {document,view,filter,action,writes,errors,setFail:()=>fail=true};
}
const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
test('feedback groups filter reports and allow status changes, archiving and restoration without losing content',async()=>{
 const v=ui();assert.equal(v.document.querySelectorAll('#tabs button').length,4);assert.equal(v.document.querySelectorAll('#list article').length,1);assert.equal(v.document.querySelector('#list script'),null);assert.match(v.document.querySelector('#list p').textContent,/<script>/);
 const select=v.document.querySelector('#list select');select.value='reviewed';v.action('Зберегти стан');await flush();assert.equal(v.document.querySelector('#list article'),null);v.filter('reviewed');assert.equal(v.document.querySelectorAll('#list article').length,2);v.action('До архіву');await flush();assert.equal(v.document.querySelectorAll('#list article').length,1);v.filter('archive');assert.equal(v.document.querySelectorAll('#list article').length,2);v.action('Повернути з архіву');await flush();assert.equal(v.document.querySelectorAll('#list article').length,1);assert.equal(v.writes.at(-1).archived,false);v.filter('reviewed');assert.equal(v.document.querySelectorAll('#list article').length,2);v.filter('done');assert.equal(v.document.querySelector('#list p').textContent,'Готово');
});
test('failed feedback updates leave the report and active group available for retry',async()=>{
 const v=ui();v.setFail();v.action('До архіву');await flush();assert.deepEqual(v.errors,['Мережа недоступна']);assert.equal(v.document.querySelectorAll('#list article').length,1);assert.equal(v.document.querySelector('#list button').disabled,false);assert.equal(v.document.querySelector('[data-feedback-filter=new]').getAttribute('aria-pressed'),'true');
});
