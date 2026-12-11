import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const read=f=>readFileSync(new URL('../public/'+f,import.meta.url),'utf8');
function screen(storage=new Map(),lang='uk',headOnly=false){
 const {document,window:nativeWindow}=parseHTML(`<html lang="${lang}"><head></head>${headOnly?'':'<body><div id="modalBody"></div></body>'}</html>`);let observe;const handlers={},window={Event:nativeWindow.Event,CustomEvent:nativeWindow.CustomEvent,addEventListener:(k,fn)=>handlers[k]=fn};
 const create=document.createElement.bind(document);document.createElement=tag=>{const n=create(tag);if(tag==='select'){let current='';Object.defineProperty(n,'value',{get(){return current;},set(v){current=v;}});}return n;};
 const ctx=vm.createContext({document,window,CustomEvent:window.CustomEvent,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},MutationObserver:class{constructor(fn){observe=fn;}observe(){}}});
 vm.runInContext(read('portal-theme.js'),ctx);vm.runInContext(read('locale.js'),ctx);vm.runInContext(read('portal-appearance.js'),ctx);
 function form(){document.querySelector('#modalBody').innerHTML='<form id="appearanceSettings"></form>';observe();return document.querySelector('form');}
 return {document,window,form,api:window.portalTheme,handlers};
}
const submit=(ui,f)=>f.dispatchEvent(new ui.window.Event('submit',{cancelable:true}));
test('canonical theme and font restore before body exists; both HTML routes load bootstrap ahead of styles',()=>{
 const storage=new Map([['cth-palette','neon'],['cth-portal-font','bellota']]),ui=screen(storage,'uk',true);
 assert.equal(ui.document.documentElement.style.getPropertyValue('--accent'),'#FF3EA5');assert.equal(ui.document.documentElement.dataset.portalFont,'bellota');
 for(const page of ['migration/index.html','migration/admin/index.html']){const html=read(page);assert.ok(html.indexOf('/portal-theme.js?v=136')<html.indexOf('<style')||!html.includes('<style'));assert.ok(html.indexOf('/portal-theme.js?v=136')<html.indexOf('rel="stylesheet"'));assert.ok(html.includes('window.portalTheme.apply();'));}
});
test('ten presets use the same canonical values across reloads and legacy aliases',()=>{
 const ui=screen(),form=ui.form();assert.equal(form.querySelectorAll('.portal-palette-preset').length,10);assert.equal(form.querySelectorAll('.palette-strips>span').length,30);
 for(const p of ui.api.presets){form.querySelector(`[data-preset=${p.id}]`).click();assert.equal(form.querySelector('[data-custom-enabled]').checked,false);submit(ui,form);assert.equal(ui.document.body.style.getPropertyValue('--accent'),p.accent);assert.equal(ui.document.body.style.getPropertyValue('--gold'),p.accent);assert.equal(ui.document.documentElement.style.getPropertyValue('--bg-main'),p.background);}
});
test('preset selection is a draft, preserves custom swatches and disables custom override',()=>{
 const saved={background:'#102030',surface:'#334455',accent:'#ff00aa'},storage=new Map([['cth-portal-colors',JSON.stringify(saved)]]),ui=screen(storage),form=ui.form();form.querySelector('[data-preset=teal]').click();
 assert.equal(ui.document.body.style.getPropertyValue('--accent'),saved.accent);assert.equal(form.querySelector('#appearancePreview').style.getPropertyValue('--accent'),'#36D3BD');assert.equal(form.querySelectorAll('input[type=color]')[2].value,saved.accent);
 assert.equal(storage.get('cth-portal-colors'),JSON.stringify(saved));submit(ui,form);assert.equal(storage.has('cth-portal-colors'),false);assert.equal(screen(storage).api.current.preset,'teal');
});
test('custom colors, wallpaper, font and motion apply together, persist and can switch back to preset',()=>{
 const storage=new Map(),ui=screen(storage),form=ui.form(),fields=form.querySelectorAll('input[type=color]');fields[0].value='#faf4df';fields[1].value='#183b2d';fields[2].value='#ff7a1a';fields[0].dispatchEvent(new ui.window.Event('input'));form.querySelector('[aria-label="Фоновий візерунок"]').value='mythos-runes';form.querySelector('[data-appearance-font]').value='bellota';form.querySelector('[aria-label="Живе переливання фону"]').checked=false;submit(ui,form);
 const next=screen(storage);assert.equal(next.api.current.custom.background,'#faf4df');assert.equal(next.document.body.dataset.theme,'mythos-runes');assert.equal(next.document.body.dataset.portalFont,'bellota');assert.equal(next.document.body.dataset.liveBackground,'off');assert.equal(next.document.body.style.getPropertyValue('--accent-ink'),'#101613');
 const f=next.form();f.querySelector('[data-custom-enabled]').checked=false;submit(next,f);assert.equal(next.document.body.dataset.customColors,undefined);assert.equal(next.document.body.style.getPropertyValue('--accent'),next.api.presets[0].accent);
});
test('storage updates synchronize open pages, reset works and malformed colors cannot become CSS',()=>{
 const storage=new Map([['cth-portal-colors','{"background":"url(evil)","surface":"#000000","accent":"#ffffff"}']]),ui=screen(storage);assert.equal(ui.api.current.custom,null);storage.set('cth-palette','rose');ui.handlers.storage({key:'cth-palette'});assert.equal(ui.document.body.style.getPropertyValue('--accent'),'#DBA5C0');storage.clear();ui.handlers.storage({key:null});assert.equal(ui.api.current.preset,'arkham');
});
test('old palette names migrate and construction textures are retired without losing custom colors',()=>{
 for(const old of ['stone','02_aged_paper','04_old_plaster','05_brick_wall','09_walnut_table','10_oak_table']){const ui=screen(new Map([['cth-theme',old],['cth-palette','night']]));assert.equal(ui.api.current.pattern,'none');assert.equal(ui.api.current.preset,'arkham');}
 const form=screen().form();assert.equal(form.querySelector('[aria-label="Фоновий візерунок"]').querySelectorAll('option').length,5);assert.doesNotMatch(read('portal-appearance.css'),/site-themes|\.webp/);
});
test('configurator labels localize while all draft controls retain their stable IDs',()=>{
 for(const lang of ['uk','ru','en']){const ui=screen(new Map(),lang),form=ui.form();const p=form.querySelector('[data-preset=cosmic]');assert.equal(p.getAttribute('aria-label'),ui.window.cthLocale.portalText('Космічна Туманність',lang));p.click();assert.equal(p.getAttribute('aria-pressed'),'true');assert.equal(form.querySelector('#appearancePreview').dataset.palette,'cosmic');assert.ok(form.querySelector('[data-appearance-font]'));}
});
test('Bureau inherits global colors and typeface; card polish and detailed architectural SVG stay responsive',()=>{
 const css=read('bureau-dashboard.css'),{document}=parseHTML(read('migration/index.html'));assert.doesNotMatch(css,/--(?:bg|panel|gold|ink):|#0f191c|#162328|#eae6df|#c6a87c/i);for(const token of ['--bg-main','--bg-card','--accent','--text-primary','--text-muted','--border-subtle'])assert.ok(css.includes(`var(${token})`));assert.match(css,/max-width:1380px/);assert.match(css,/inset 0 1px 0/);assert.match(css,/600 19px/);assert.match(css,/@media\(max-width:760px\)/);assert.equal(document.querySelectorAll('.preview-die').length,3);assert.ok(document.querySelector('.preview-plan svg').querySelectorAll('path').length>=5);
});

test('expanded font picker searches and groups 49 Cyrillic families, previews glyphs and persists a remote selection',()=>{
 const storage=new Map(),ui=screen(storage),form=ui.form();assert.equal(ui.api.fonts.length,49);const search=form.querySelector('.portal-font-chooser input'),group=form.querySelector('[aria-label="Група шрифтів"]');search.value='JetBrains';search.oninput();assert.equal(form.querySelectorAll('.portal-font-option').length,1);assert.match(form.querySelector('.portal-font-option').textContent,/Їжак Ґанок Єдність/);form.querySelector('.portal-font-option').click();assert.equal(form.querySelector('#appearancePreview').dataset.portalFont,'jetbrains-mono');assert.equal(ui.api.current.font,'classic');submit(ui,form);assert.equal(screen(storage).api.current.font,'jetbrains-mono');assert.ok(ui.document.head.querySelector('link[data-font-family="jetbrains-mono"]'));search.value='';group.value='Книжковий';group.onchange();assert.equal(form.querySelectorAll('.portal-font-option').length,13);assert.ok(form.querySelector('.appearance-mini-room'));assert.equal(form.querySelector('.mini-room'),null);
});
