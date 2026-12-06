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
test('only Corbitt sheets display the 1920s era',()=>{
 const state={games:[{id:'a',title:'Шурхіт за стіною'},{id:'b',title:'Будинок Корбіта'},{id:'c',title:'Нова гра'}]};
 const ctx=vm.createContext({state});vm.runInContext(source.slice(source.indexOf('  function sheetEraLabel('),source.indexOf('  async function sheet(')),ctx);
 assert.equal(vm.runInContext('sheetEraLabel("a")',ctx),'');assert.equal(vm.runInContext('sheetEraLabel("b")',ctx),' · 1920-ті');assert.equal(vm.runInContext('sheetEraLabel("c")',ctx),'');
});
