import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
const html=readFileSync(new URL('../public/migration/index.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('  let privateNotesImportBusy='),html.indexOf('  function editPrivateNote('));
function setup(rows=[],failAt=0){
 let count=0;const notices=[];const state={gameId:'g',userId:'u',notes:[]};
 const ctx=vm.createContext({state,crypto:webcrypto,TextEncoder,Uint8Array,canUseRoomNotes:()=>true,document:{querySelector:()=>null},noteBody:n=>JSON.stringify(n),noteFromRow:r=>({...JSON.parse(r.body),id:r.id,title:r.title}),$:()=>({textContent:''}),notes(){},toast:t=>notices.push(t),supabase:{from:()=>{const q={select(){return q},eq(){return q},single(){return q},insert(row){q.row=row;return q},then(resolve){if(q.row){count++;if(count===failAt)return Promise.resolve({error:{message:'offline'}}).then(resolve);if(rows.some(r=>r.id===q.row.id))return Promise.resolve({error:{message:'duplicate'}}).then(resolve);rows.push(q.row);return Promise.resolve({data:q.row}).then(resolve)}return Promise.resolve({data:rows}).then(resolve)}};return q}}});
 vm.runInContext(source,ctx);return {ctx,state,rows,notices};
}
test('validates schema, trims fields, rejects duplicate input and invalid fields',()=>{
 const {ctx}=setup();assert.equal(vm.runInContext(`validatePrivateNotesImport({version:1,notes:[{title:' A ',text:' B ',category:' C '}]})[0].category`,ctx),'C');
 for(const value of ['{}','[]','[{title:"",text:"a"}]','[{title:"a",text:"b",category:3}]','[{title:"a",text:"b"},{title:"a",text:"c"}]'])assert.throws(()=>vm.runInContext('validatePrivateNotesImport('+value+')',ctx));
});
test('preserves existing notes and categories, verifies saves, repeat import skips duplicates',async()=>{
 const old={id:'old',title:'A',body:JSON.stringify({category:'C',text:'Original'})};const {ctx,rows,state}=setup([old]);
 ctx.input=[{title:'A',category:'C',text:'Changed'},{title:'B',category:'D',text:'New'}];ctx.button={isConnected:false};
 await vm.runInContext('importPrivateNotes(input,"g","u",button)',ctx);assert.equal(rows.length,2);assert.equal(JSON.parse(rows[0].body).text,'Original');assert.equal(state.notes.length,2);
 await vm.runInContext('importPrivateNotes(input,"g","u",button)',ctx);assert.equal(rows.length,2);
});
test('interrupted import resumes without duplicates and wrong room cannot save',async()=>{
 const {ctx,rows}=setup([],2);ctx.input=[{title:'A',text:'a',category:''},{title:'B',text:'b',category:''}];ctx.button={isConnected:false};
 await vm.runInContext('importPrivateNotes(input,"g","u",button)',ctx);assert.equal(rows.length,1);
 await vm.runInContext('importPrivateNotes(input,"g","u",button)',ctx);assert.equal(rows.length,2);
 await vm.runInContext('importPrivateNotes([{title:"C",text:"c",category:""}],"wrong","u",button)',ctx);assert.equal(rows.length,2);
});
