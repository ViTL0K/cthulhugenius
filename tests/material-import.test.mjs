import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseMaterialImport} from '../material-library.mjs';
import {setup} from './library-helper.mjs';
const packet=()=>({version:1,type:'cth-materials',packageId:'test-v1',cards:[{key:'root',kind:'category',title:'Root',body:'Intro',children:[{key:'room',kind:'entry',title:'Room',body:'Text',category:'Rooms'}]}]});
test('material JSON validates tree and rejects public audience, duplicates and entry children',()=>{
 assert.equal(parseMaterialImport(packet()).length,2);
 for(const change of [p=>p.cards[0].audience='all',p=>p.cards[0].children[0].key='root',p=>p.cards[0].children[0].children=[],p=>p.cards[0].children[0].body=4]){const p=packet();change(p);assert.throws(()=>parseMaterialImport(p));}
});
test('nested import is hidden, keeps hierarchy and categories, repeat preserves edits',async()=>{
 const {call,DB,edit}=setup();const p=packet();let result=await call('keeper','/import-json','POST',p);assert.equal(result.status,200);assert.equal(result.added,2);
 const root=(await call('keeper')).cards.find(c=>c.title==='Root');assert.equal(root.audience,'hidden');const child=(await call('keeper','?parent='+root.id)).cards[0];assert.equal(child.audience,'hidden');assert.equal(child.category,'Rooms');
 assert.equal((await call('alice')).cards.length,0);assert.equal((await call('alice','/cards/'+child.id)).status,404);
 const full=(await call('keeper','/cards/'+child.id)).card;await edit(full,{title:'Edited',body:'My text'});
 result=await call('keeper','/import-json','POST',p);assert.equal(result.added,0);assert.equal(result.skipped,2);assert.equal((await call('keeper','/cards/'+child.id)).card.title,'Edited');
 assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM room_material_cards').get().n,2);
});
test('only keeper imports; invalid later node leaves no partial root',async()=>{
 const {call,DB}=setup();assert.equal((await call('alice','/import-json','POST',packet())).status,403);
 const p=packet();p.cards[0].children[0].title='';assert.equal((await call('keeper','/import-json','POST',p)).status,400);assert.equal(DB.db.prepare('SELECT COUNT(*) AS n FROM room_material_cards').get().n,0);
});
