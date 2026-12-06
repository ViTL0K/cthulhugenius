import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import worker from '../worker.mjs';
const source=readFileSync(new URL('../public/site-update.js',import.meta.url),'utf8');
test('update notice stays hidden until deployment changes and remains visible above an open modal',async()=>{
 const {document,window}=parseHTML('<html lang="uk"><body><dialog id="modal"></dialog><button id="siteUpdateNotice" hidden><strong data-update-quote></strong><span data-update-message></span><small data-update-source></small><span data-update-action></span></button></body></html>');
 let version='first',poll,observe;const notice=document.getElementById('siteUpdateNotice');notice.focus=()=>{};
 vm.runInNewContext(source,{document,window,AbortSignal,MutationObserver:class{constructor(fn){observe=fn;}observe(){}},setInterval:fn=>poll=fn,fetch:async()=>({ok:true,json:async()=>({version})})});
 await new Promise(resolve=>setTimeout(resolve,0));assert.equal(notice.hidden,true);await poll();assert.equal(notice.hidden,true);
 version='second';await poll();assert.equal(notice.hidden,false);assert.equal(notice.querySelector('strong').textContent,'ОНОВИ СТОРІНКУ!!!');
 const modal=document.getElementById('modal');modal.open=true;observe();assert.equal(notice.parentElement,modal);modal.open=false;observe();assert.equal(notice.parentElement,document.body);
});
test('version endpoint uses the deployment id and disallows cached version responses',async()=>{
 const response=await worker.fetch(new Request('https://example.com/api/site-version'),{CF_VERSION_METADATA:{id:'new-deployment'}});
 assert.deepEqual(await response.json(),{version:'new-deployment'});assert.equal(response.headers.get('Cache-Control'),'no-store');
});
