import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../public/migration/index.html',import.meta.url),'utf8');
const fields=JSON.parse(readFileSync(new URL('../public/investigator-sheet-fields.json',import.meta.url),'utf8')).fields;
function sheet(data={}){
 const {document,window}=parseHTML('<html><body><main></main></body></html>'),body=document.querySelector('main');
 for(const f of fields){const el=document.createElement('input');el.dataset.sheetKey=f.name;el.value=data[f.name]??'';body.append(el);}
 const context=vm.createContext({document,body,fields,saved:structuredClone(data),CSS:{escape:x=>x},locale:{registerSkills(){}},persist(){},setField:(el,value)=>el.value=value,fitSheetText(){},window:{}});
 vm.runInContext(source.slice(source.indexOf('  const sheetSkills='),source.indexOf('  const combatPrintedFields=')),context);
 vm.runInContext(source.slice(source.indexOf('  const combatOverrideFields='),source.indexOf('  const wrappingSheetFields=')),context);
 vm.runInContext(source.slice(source.indexOf('    function calculate(f)'),source.indexOf('    window.applyInvestigatorSheetData=')),context);
 vm.runInContext(source.slice(source.indexOf('    body.oninput=e=>'),source.indexOf('    for(const key of combatOverrideFields)')),context);
 const recalc=()=>vm.runInContext('recalculate(false)',context),read=key=>body.querySelector('[data-sheet-key="'+key+'"]')?.value;
 const input=(key,value)=>{const el=body.querySelector('[data-sheet-key="'+key+'"]');el.value=value;body.oninput({target:el});};recalc();
 return {context,read,input,recalc,snapshot:()=>structuredClone(context.saved),editable:key=>{context.f=fields.find(f=>f.name===key);return vm.runInContext("!(f.readonly&&!combatOverrideFields.has(f.name))",context);}};
}
test('starting sanity is editable and drives current sanity and the threshold independently of POW',()=>{
 const ui=sheet({POW:'50',DEX:'61',CON:'50',SIZ:'55'});
 assert.equal(ui.editable('StartingSanity'),true);
 assert.equal(ui.read('StartingSanity'),'');
 assert.equal(ui.read('CurrentSanity'),'');
 assert.equal(ui.read('MaxSanity'),'99');
 ui.input('StartingSanity','60');
 assert.equal(ui.read('CurrentSanity'),'60');
 assert.equal(ui.read('InsaneSanity'),'12');
 ui.input('POW','65');
 assert.equal(ui.read('StartingSanity'),'60');
 assert.equal(ui.read('CurrentSanity'),'60');
 ui.input('Skill_22','9');
 assert.equal(ui.read('MaxSanity'),'90');
 const reloaded=sheet(ui.snapshot());
 reloaded.input('StartingSanity','61');
 assert.equal(reloaded.read('CurrentSanity'),'61');
 assert.equal(reloaded.read('InsaneSanity'),'12');
});
test('Dodge starts at half DEX, including hard, extreme and combat values',()=>{
 const ui=sheet({DEX:'61'});
 assert.equal(ui.read('Skill_54'),'30');
 assert.equal(ui.read('Skill_54_half'),'15');
 assert.equal(ui.read('Skill_54_fifth'),'6');
 assert.equal(ui.read('Dodge_Copy'),'30');
 ui.input('DEX','75');
 assert.equal(ui.read('Skill_54'),'37');
 assert.equal(ui.read('Skill_54_fifth'),'7');
 ui.input('Skill_54','60');
 ui.input('DEX','80');
 assert.equal(ui.read('Skill_54'),'60');
 assert.equal(ui.read('Dodge_Copy'),'60');
 assert.equal(ui.read('Skill_54_half'),'30');
});
test('starting and current HP/MP accept manual edits, persist on reopen and clearing a resource keeps it blank',()=>{
 const ui=sheet({POW:'50',DEX:'60',CON:'50',SIZ:'55'});for(const key of ['StartingHP','CurrentHP','StartingMagic','CurrentMagic'])assert.equal(ui.editable(key),true);
 ui.input('StartingHP','15');ui.input('StartingMagic','20');ui.input('CurrentHP','4');ui.input('CurrentMagic','0');ui.input('CON','70');ui.input('POW','80');assert.equal(ui.read('StartingHP'),'15');assert.equal(ui.read('StartingMagic'),'20');assert.equal(ui.read('CurrentHP'),'4');assert.equal(ui.read('CurrentMagic'),'0');
 const loaded=sheet(ui.snapshot());assert.equal(loaded.read('StartingHP'),'15');assert.equal(loaded.read('StartingMagic'),'20');assert.equal(loaded.read('CurrentHP'),'4');assert.equal(loaded.read('CurrentMagic'),'0');loaded.input('StartingHP','');loaded.input('StartingMagic','');assert.equal(loaded.read('StartingHP'),'');assert.equal(loaded.read('StartingMagic'),'');assert.equal(loaded.read('CurrentHP'),'4');assert.equal(loaded.read('CurrentMagic'),'0');
});
test('saved sanity, skill improvements and zero current resources survive automatic initialization and stat changes',()=>{
 const ui=sheet({POW:'70',DEX:'60',CON:'50',SIZ:'50',StartingSanity:'55',CurrentSanity:'0',Skill_54:'65',CurrentHP:'0',CurrentMagic:'0'});ui.input('POW','80');ui.input('DEX','80');assert.equal(ui.read('StartingSanity'),'55');assert.equal(ui.read('CurrentSanity'),'0');assert.equal(ui.read('Skill_54'),'65');assert.equal(ui.read('CurrentHP'),'0');assert.equal(ui.read('CurrentMagic'),'0');
 ui.input('Dodge_Copy','75');assert.equal(ui.read('Skill_54'),'75');ui.input('DEX','90');assert.equal(ui.read('Skill_54'),'75');
});

test('unentered skills stay completely blank and clearing a selected skill removes its hard/extreme values',()=>{
 const ui=sheet({POW:'50',DEX:'60',Skill_1_half:'0',Skill_1_fifth:'0',Skill_3_half:'12',Skill_3_fifth:'5',Skill_39:'40'});
 for(const key of ['Skill_1','Skill_3','Skill_22']){assert.equal(ui.read(key),'');assert.equal(ui.read(key+'_half'),'');assert.equal(ui.read(key+'_fifth'),'');}
 assert.equal(ui.read('Skill_39_half'),'20');assert.equal(ui.read('Skill_39_fifth'),'8');ui.input('Skill_39','');assert.equal(ui.read('Skill_39_half'),'');assert.equal(ui.read('Skill_39_fifth'),'');
 ui.input('Skill_1','0');assert.equal(ui.read('Skill_1_half'),'0');assert.equal(ui.read('Skill_1_fifth'),'0');
});
test('older sheets preserve their starting and current sanity when POW changes',()=>{
 const ui=sheet({POW:'65',DEX:'60',StartingSanity:'50',CurrentSanity:'31',StartingHP:'19',CurrentHP:'7',StartingMagic:'13',CurrentMagic:'4',combatOverrides:{StartingHP:'10',StartingMagic:'10'}});assert.equal(ui.read('StartingSanity'),'50');assert.equal(ui.read('CurrentSanity'),'31');
 ui.input('POW','75');assert.equal(ui.read('StartingSanity'),'50');ui.input('StartingSanity','73');assert.equal(ui.read('StartingSanity'),'73');assert.equal(ui.read('CurrentSanity'),'31');for(const [key,value]of [['StartingHP','19'],['CurrentHP','7'],['StartingMagic','13'],['CurrentMagic','4']])assert.equal(ui.read(key),value);
 ui.input('CurrentSanity','0');ui.input('POW','80');assert.equal(ui.read('CurrentSanity'),'0');const loaded=sheet(ui.snapshot());assert.equal(loaded.read('StartingHP'),'19');assert.equal(loaded.read('CurrentSanity'),'0');
});

test('actual cloud save and reload retain manual HP/MP including cleared fields for personal and prepared sheets',async()=>{
 const {setup,game,origin}=await import('./library-helper.mjs'),{default:worker}=await import('../worker.mjs');
 for(const prepared of [false,true]){
  const fixture=setup(),actor=prepared?'keeper':'alice',id='prepared-resource-test';
  async function bridge(payload){const response=await worker.fetch(new Request(origin+'/api/migration/bridge',{method:'POST',headers:{Origin:origin,Cookie:'__Host-poklik-session='+fixture.tokens[actor],'Content-Type':'application/json'},body:JSON.stringify(payload)}),fixture.env);const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result;}
  if(prepared)await bridge({table:'game_character_sheets',op:'insert',values:{id,game_id:game,character_name:'Тест',sheet:{}}});
  const ui=sheet({POW:'50',DEX:'60',CON:'50',SIZ:'50',StartingHP:'10',CurrentHP:'10',StartingMagic:'10',CurrentMagic:'10'});
  const cache=new Map(),c=ui.context;Object.assign(c,{state:{cloud:true,userId:actor},userId:actor,gameId:game,sheetOwnerId:actor,preparedSheetId:prepared?id:'',isPrepared:prepared,isOwnSheet:!prepared,sheetKey:'cache',saveStatus:{isConnected:false},settingsDirty:false,setSaveStatus(){},safeStore:(k,v)=>cache.set(k,v),localStorage:{getItem:k=>cache.get(k),removeItem:k=>cache.delete(k)},setTimeout:()=>1,clearTimeout(){},AbortSignal,toast:error=>assert.fail(error)});
  c.supabase={from(table){let op,values;const filters=[];const builder={upsert(v){op='upsert';values=v;return builder;},update(v){op='update';values=v;return builder;},eq(k,v){filters.push(['eq',k,v]);return builder;},select(){return builder;},abortSignal(){return builder;},async maybeSingle(){const result=await bridge({table,op,values,filters});return {data:result.data?.[0]||null,error:result.error};}};return builder;}};
  vm.runInContext('let saveTimer,pendingSave,saving=false,saveQueue=Promise.resolve(),saveRevision=0;',c);
  vm.runInContext(source.slice(source.indexOf('    function flushSave(){'),source.indexOf('    flushOpenSheet=')),c);
  vm.runInContext(source.slice(source.indexOf('    function persist(){'),source.indexOf('    function setField(')),c);
  for(const [key,value]of [['StartingHP','17'],['CurrentHP','3'],['StartingMagic',''],['CurrentMagic','0']])ui.input(key,value);
  assert.equal(await vm.runInContext('flushSave()',c),true);
  const table=prepared?'game_character_sheets':'investigator_sheets';const result=await bridge({table,op:'select',filters:[['eq','game_id',game]]});assert.equal(result.data.length,1);const loaded=sheet(result.data[0].sheet);
  loaded.input('POW','80');loaded.input('CON','70');assert.equal(loaded.read('StartingHP'),'17');assert.equal(loaded.read('CurrentHP'),'3');assert.equal(loaded.read('StartingMagic'),'');assert.equal(loaded.read('CurrentMagic'),'0');
 }
});

test('attack rolls use the saved weapon percentage and keep the weapon name in translated chat',async()=>{
 const ui=sheet({Weapon_Regular1:'40%','Текстовое поле 18':'Пістолет'});
 assert.equal(ui.read('Weapon_Hard1'),'20');
 assert.equal(ui.read('Weapon_Extreme1'),'8');
 const status={textContent:'',dataset:{}};
 const context=ui.context;
 let recorded;
 Object.assign(context,{
  $:selector=>selector==='#sheetRollStatus'?status:selector==='#sheetSettingsToggle'?null:context.body.querySelector(selector),
  uiText:value=>value,activeSheetLanguage:()=> 'en',state:{role:'keeper'},modal:{open:true},
  flushOpenSheet:async()=>true,rollDie:()=>17,performRoll:async roll=>{recorded=roll;return true;},
 });
 vm.runInContext(readFileSync(new URL('../public/locale.js',import.meta.url),'utf8'),context);
 context.locale=context.window.cthLocale;
 vm.runInContext(source.slice(source.indexOf('  function sheetRollLabel('),source.indexOf('  function sheetShortcutName(')),context);
 vm.runInContext(source.slice(source.indexOf('  function classifyRoll('),source.indexOf('  function rollCheck(')),context);
 await context.rollSheetCheck({dataset:{sheetRoll:'Weapon_Regular1'}});
 assert.equal(recorded.check.target,40);
 assert.equal(recorded.check.outcomeId,'hard');
 assert.equal(recorded.check.literal,'Пістолет');
 assert.equal(recorded.visibility,'all');
 assert.match(status.textContent,/Attack roll · Пістолет/);
 await context.rollSheetCheck({dataset:{sheetRoll:'Weapon_Regular2'}});
 assert.match(status.textContent,/Впиши відсоток атаки/);
});
