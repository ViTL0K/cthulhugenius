import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../public/migration/index.html',import.meta.url),'utf8');
test('shared avatars crop in circles and failed images fall back to initials',()=>{
 const ctx=vm.createContext({avatarProfile:()=>({portrait:'https://example.com/photo.png'}),esc:s=>s});
 vm.runInContext(source.slice(source.indexOf('  function participantAvatar('),source.indexOf('  function receiveParticipant(')),ctx);
 const html=vm.runInContext('participantAvatar({user_id:"p",display_name:"Андрій"})',ctx);
 const {document}=parseHTML('<div>'+html+'</div>');const img=document.querySelector('img');
 assert.match(img.getAttribute('style'),/object-fit:cover;border-radius:50%/);
 vm.runInNewContext('(function(){'+img.getAttribute('onerror')+'}).call(image)',{document,image:img});
 assert.equal(document.querySelector('div').textContent,'А');assert.equal(document.querySelector('img'),null);
});
test('character sheet headings have no fixed historical era in any interface language',()=>{
 assert.ok(!source.includes('1920'));const locale=readFileSync(new URL('../public/locale.js',import.meta.url),'utf8');assert.ok(!locale.includes('1920'));
 const labels=readFileSync(new URL('../public/sheet-print-labels.js',import.meta.url),'utf8');assert.ok(!labels.includes('1920'));
});

test('public backstory reads people and locations from their actual printed sheet rows in both projections',()=>{
 const context=vm.createContext({});vm.runInContext(source.slice(source.indexOf('const publicBioFields='),source.indexOf('  async function sharePublicBio('))+';globalThis.fields=publicBioFields;',context);
 assert.deepEqual([...context.fields],['Backstory','Текстовое поле 271','Текстовое поле 277','Текстовое поле 279']);
 const projection=vm.runInContext('bioProjection()',context);assert.match(projection,/bio2:sheet->>"Текстовое поле 277"/);assert.match(projection,/bio3:sheet->>"Текстовое поле 279"/);assert.ok(!projection.includes('Текстовое поле 275'));
 const backend=readFileSync(new URL('../migration-store.mjs',import.meta.url),'utf8');assert.ok(backend.includes("const fields=['Backstory','Текстовое поле 271','Текстовое поле 277','Текстовое поле 279']"));
 // Printed people/location headings are at 40.6%/49.0%; their inputs follow those rows.
 vm.runInContext(source.slice(source.indexOf('    const writingLines='),source.indexOf('    const ruleStep='))+';globalThis.lines=writingLines;',context);assert.equal(context.lines[277][0],597);assert.equal(context.lines[279][0],710);
 const bio=vm.runInContext("publicBio({bio2:'Майстер, який керує практикою',bio3:'Власна майстерня'})",context);assert.equal(bio[2],'Майстер, який керує практикою');assert.equal(bio[3],'Власна майстерня');
});
