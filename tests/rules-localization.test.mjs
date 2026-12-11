import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import {initialCards} from '../rule-seed.mjs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function screen(lang='en',cards=initialCards){
 const {window,document}=parseHTML(`<html lang="${lang}"><body><dialog open></dialog></body></html>`),modal=document.querySelector('dialog');modal.open=true;
 const requests=[],sheetLanguages=[];
 const context=vm.createContext({window,document,console,crypto:{randomUUID:()=> 'new-card'},fetch:async(path,options)=>{requests.push({path,options});return {ok:true,json:async()=>({cards,canEdit:true})};}});
 vm.runInContext(read('public/locale.js'),context);vm.runInContext(read('public/rules-locales.js'),context);
 const createElement=document.createElement.bind(document);
 document.createElement=(tag,...args)=>{const element=createElement(tag,...args);if(tag==='canvas')element.getContext=()=>({measureText:text=>({width:text.length*50})});return element;};
 vm.runInContext(read('public/sheet-print-labels.js'),context);vm.runInContext(read('public/localized-sheet.js'),context);
 const createSheet=window.createLocalizedSheet;window.createLocalizedSheet=paper=>{const sheet=createSheet(paper);return {render:language=>{sheetLanguages.push(language);sheet.render(language);}};};
 const view=vm.runInContext(read('public/portal-rules.js')+';createPortalRules',context)({modal,supabase:{auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}},escape:esc,openModal:(title,body,footer)=>{
  modal.innerHTML=`<header>${esc(title)}</header><main>${body}</main><footer>${footer}</footer>`;
  const form=modal.querySelector('form');if(form)Object.defineProperty(form,'elements',{value:{title:form.querySelector('[name=title]'),body:form.querySelector('[name=body]')}});
 }});
 return {document,modal,view,requests,sheetLanguages,locale:window.cthLocale,click:(action,id)=>modal.querySelector(`[data-rule-action="${action}"]${id?`[data-id="${id}"]`:''}`).click()};
}
test('every built-in rule title and paragraph has English and Russian translations',()=>{
 const s=screen();
 for(const lang of ['ru','en'])for(const card of initialCards){
  for(const line of [card.title,...card.body.split('\n')].filter(Boolean)){
   const text=line.replace(/^(## |- )/,'');assert.notEqual(s.locale.ui(text,lang),text,`${lang}: ${text}`);
  }
 }
});
test('English rules translate card previews, full text, examples and sheet guidance',async()=>{
 const s=screen();await s.view.open();assert.match(s.modal.textContent,/Your first game and investigator sheet/);assert.match(s.modal.textContent,/The Keeper describes/);
 assert.doesNotMatch(s.modal.textContent,/[А-Яа-яІіЇїЄє]/);
 for(const card of initialCards){
  s.click('open',card.id);
  assert.doesNotMatch(s.modal.textContent,/[А-Яа-яІіЇїЄє]/,card.id);
  if(card.id==='first-game'){
   assert.match(s.modal.textContent,/Filling in the investigator sheet/);assert.match(s.modal.textContent,/Personal details and portrait/);assert.deepEqual(s.sheetLanguages,['en']);assert.ok(s.modal.querySelector('.sheet-print-overlay'));assert.match(s.modal.querySelector('.sheet-print-overlay').textContent,/INVESTIGATOR/);
   s.click('sheet-area');assert.ok(s.modal.querySelector('[data-guide-region="0"][data-active="true"]'));
  }
  const roll=s.modal.querySelector('[data-rule-action=roll]');if(roll){roll.click();assert.match(s.modal.querySelector('output').textContent,/Rolled \d+ · /);assert.doesNotMatch(s.modal.querySelector('output').textContent,/[А-Яа-я]/);}
  s.click('back');
 }
});
test('Russian and Ukrainian standard rules retain their selected language',async()=>{
 for(const [lang,title,heading] of [['ru','Первая игра и лист исследователя','Что заполнять в листе исследователя'],['uk','Перша гра та лист дослідника','Що заповнювати в листі дослідника']]){
  const s=screen(lang);await s.view.open();assert.ok(s.modal.textContent.includes(title));s.click('open','first-game');assert.ok(s.modal.textContent.includes(heading));assert.equal(s.sheetLanguages.at(-1),lang);
 }
});
test('editing retains the original authored text and user changes are not replaced by seed translations',async()=>{
 const original=structuredClone(initialCards);const custom={...original[0],title:'Мої власні правила',body:'## Нова домовленість\nМій текст <script>unsafe</script>',examples:[]};
 const s=screen('en',[custom,...original.slice(1)]);await s.view.open();s.click('open','first-game');assert.match(s.modal.textContent,/Мій текст <script>unsafe<\/script>/);assert.equal(s.modal.querySelector('script'),null);
 s.click('edit','first-game');assert.equal(s.modal.querySelector('[name=title]').value,custom.title);assert.equal(s.modal.querySelector('[name=body]').value,custom.body);
 assert.match(s.modal.querySelector('label[for=ruleBody]').textContent,/Rule text/);
 assert.equal(s.requests.length,1,'reading and editing must never rewrite the database');assert.deepEqual(initialCards,original);
 const built=screen('en');await built.view.open();built.click('edit','first-game');assert.equal(built.modal.querySelector('[name=title]').value,initialCards[0].title);assert.equal(built.modal.querySelector('[name=body]').value,initialCards[0].body);
 built.click('add-example');assert.match(built.modal.textContent,/Check/);assert.doesNotMatch(built.modal.querySelector('[data-rule-examples]').textContent,/[А-Яа-яІіЇїЄє]/);
});

test('direct rule shortcuts and hero/tabletop guides respect the selected language',async()=>{
 const s=screen('en');await s.view.open('dice-and-investigation','opposed');assert.match(s.modal.textContent,/Opposed|opposed/);s.view.guide('hero');assert.match(s.modal.textContent,/Creating an investigator/);assert.doesNotMatch(s.modal.textContent,/[А-Яа-яІіЇїЄє]/);s.view.guide('tools');assert.match(s.modal.textContent,/Tabletop tools/);assert.match(s.modal.textContent,/sector/);await s.view.open(['dice-and-investigation','sanity-and-combat']);assert.ok(s.modal.querySelectorAll('[data-rule-action=open]').length>=2);
});
