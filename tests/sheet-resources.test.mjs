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
test('sanity starts at POW and Dodge starts at half DEX with hard/extreme values and combat copy',()=>{
 const ui=sheet({POW:'50',DEX:'61',CON:'50',SIZ:'55'});assert.equal(ui.read('StartingSanity'),'50');assert.equal(ui.read('CurrentSanity'),'50');assert.equal(ui.read('Skill_54'),'30');assert.equal(ui.read('Skill_54_half'),'15');assert.equal(ui.read('Skill_54_fifth'),'6');assert.equal(ui.read('Dodge_Copy'),'30');assert.equal(ui.read('CurrentHP'),'10');assert.equal(ui.read('CurrentMagic'),'10');
 ui.input('POW','65');ui.input('DEX','75');assert.equal(ui.read('StartingSanity'),'65');assert.equal(ui.read('CurrentSanity'),'50');assert.equal(ui.read('Skill_54'),'37');assert.equal(ui.read('Skill_54_fifth'),'7');
 ui.input('Skill_54','60');ui.input('DEX','80');assert.equal(ui.read('Skill_54'),'60');assert.equal(ui.read('Dodge_Copy'),'60');assert.equal(ui.read('Skill_54_half'),'30');
});
test('starting and current HP/MP accept manual edits, persist on reopen and clearing a maximum restores calculation',()=>{
 const ui=sheet({POW:'50',DEX:'60',CON:'50',SIZ:'55'});for(const key of ['StartingHP','CurrentHP','StartingMagic','CurrentMagic'])assert.equal(ui.editable(key),true);
 ui.input('StartingHP','15');ui.input('StartingMagic','20');ui.input('CurrentHP','4');ui.input('CurrentMagic','0');ui.input('CON','70');ui.input('POW','80');assert.equal(ui.read('StartingHP'),'15');assert.equal(ui.read('StartingMagic'),'20');assert.equal(ui.read('CurrentHP'),'4');assert.equal(ui.read('CurrentMagic'),'0');
 const loaded=sheet(ui.snapshot());assert.equal(loaded.read('StartingHP'),'15');assert.equal(loaded.read('StartingMagic'),'20');assert.equal(loaded.read('CurrentHP'),'4');assert.equal(loaded.read('CurrentMagic'),'0');loaded.input('StartingHP','');loaded.input('StartingMagic','');assert.equal(loaded.read('StartingHP'),'12');assert.equal(loaded.read('StartingMagic'),'16');assert.equal(loaded.read('CurrentHP'),'4');assert.equal(loaded.read('CurrentMagic'),'0');
});
test('saved sanity, skill improvements and zero current resources survive automatic initialization and stat changes',()=>{
 const ui=sheet({POW:'70',DEX:'60',CON:'50',SIZ:'50',StartingSanity:'55',CurrentSanity:'0',Skill_54:'65',CurrentHP:'0',CurrentMagic:'0'});ui.input('POW','80');ui.input('DEX','80');assert.equal(ui.read('StartingSanity'),'55');assert.equal(ui.read('CurrentSanity'),'0');assert.equal(ui.read('Skill_54'),'65');assert.equal(ui.read('CurrentHP'),'0');assert.equal(ui.read('CurrentMagic'),'0');
 ui.input('Dodge_Copy','75');assert.equal(ui.read('Skill_54'),'75');ui.input('DEX','90');assert.equal(ui.read('Skill_54'),'75');
});
