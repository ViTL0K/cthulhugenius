import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import worker from '../worker.mjs';
import {siteRelease} from '../site-release.mjs';
const source=readFileSync(new URL('../public/site-update.js',import.meta.url),'utf8');
test('update notice stays hidden until deployment changes and remains visible above an open modal',async()=>{
 const {document,window}=parseHTML('<html lang="uk"><body><dialog id="modal"></dialog><button id="siteUpdateNotice" hidden><strong data-update-quote></strong><span data-update-message></span><small data-update-source></small><span data-update-action></span></button></body></html>');
 let version='first',poll,observe;const notice=document.getElementById('siteUpdateNotice');notice.focus=()=>{};
 vm.runInNewContext(source,{document,window,AbortSignal,MutationObserver:class{constructor(fn){observe=fn;}observe(){}},setInterval:fn=>poll=fn,fetch:async()=>({ok:true,json:async()=>({version})})});
 await new Promise(resolve=>setTimeout(resolve,0));assert.equal(notice.hidden,true);await poll();assert.equal(notice.hidden,true);
 version='second';await poll();assert.equal(notice.hidden,false);assert.equal(notice.querySelector('strong').textContent,'Доступне оновлення');
 const modal=document.getElementById('modal');modal.open=true;observe();assert.equal(notice.parentElement,modal);modal.open=false;observe();assert.equal(notice.parentElement,document.body);
});
test('version endpoint uses the deployment id and disallows cached version responses',async()=>{
 const response=await worker.fetch(new Request('https://example.com/api/site-version'),{CF_VERSION_METADATA:{id:'new-deployment'}});
 assert.deepEqual(await response.json(),{version:'new-deployment',...siteRelease});assert.equal(response.headers.get('Cache-Control'),'no-store');
});

function releaseScreen({opened=160,release=160,offline=false,admin=false}={}){
 const {document,window}=parseHTML('<html lang="uk" data-site-release="'+opened+'" data-site-updated="2026-12-14"><body>'+(admin?'':'<dialog id="modal"></dialog>')+'</body></html>');let poll,observe,version='deployment-a',reloaded=0;
 window.location={reload:()=>reloaded++};const settings={release,offline};
 vm.runInNewContext(source,{document,window,AbortSignal,MutationObserver:class{constructor(fn){observe=fn;}observe(){}},setInterval:fn=>poll=fn,fetch:async()=>{if(settings.offline)throw Error('offline');return {ok:true,json:async()=>({version,release:settings.release})};}});
 return {document,window,settings,poll:()=>poll(),observe:()=>observe(),reloaded:()=>reloaded,setVersion:v=>version=v};
}
test('release badge keeps opened number, detects stale cached HTML on the first request and shows both release numbers',async()=>{
 const s=releaseScreen({opened:159,release:160});await new Promise(r=>setTimeout(r,0));assert.equal(s.document.querySelector('.site-release-badge').textContent,'Оновлення №159 · Доступне №160');const notice=s.document.getElementById('siteUpdateNotice');assert.equal(notice.hidden,false);assert.equal(notice.querySelector('[data-update-source]').textContent,'Відкрито №159 → Доступне №160');assert.equal(s.reloaded(),0);s.document.documentElement.lang='en';s.observe();assert.equal(notice.querySelector('strong').textContent,'Update available №160');assert.ok(s.document.querySelector('.site-release-badge').textContent.startsWith('Update №159'));
});
test('current and offline pages show embedded release without false alerts; administrator notice refreshes only by explicit click',async()=>{
 const s=releaseScreen({offline:true,admin:true});await new Promise(r=>setTimeout(r,0));const badge=s.document.querySelector('.site-release-badge'),notice=s.document.getElementById('siteUpdateNotice');assert.equal(badge.textContent,'Оновлення №160');assert.equal(notice.hidden,true);s.settings.offline=false;await s.poll();assert.equal(notice.hidden,true);s.settings.release=161;await s.poll();assert.equal(notice.hidden,false);assert.equal(s.reloaded(),0);notice.click();assert.equal(s.reloaded(),1);
 const frame=s.document.createElement('section');s.document.body.append(frame);s.document.fullscreenElement=frame;s.document.dispatchEvent(new s.window.Event('fullscreenchange'));assert.equal(badge.parentElement,frame);assert.equal(notice.parentElement,frame);
});
test('both entry pages embed the shared release and use versioned update assets',async()=>{
 for(const name of ['index.html','admin/index.html']){const html=readFileSync(new URL('../public/migration/'+name,import.meta.url),'utf8');assert.ok(html.includes('data-site-release="'+siteRelease.release+'"'));assert.ok(html.includes('data-site-updated="'+siteRelease.updated_at+'"'));assert.ok(html.includes('/site-update.js?v='+siteRelease.release));assert.ok(html.includes('/site-update.css?v='+siteRelease.release));}
 const response=await worker.fetch(new Request('https://example.com/api/site-version'),{});assert.deepEqual(await response.json(),{version:'release-'+siteRelease.release,...siteRelease});
});
