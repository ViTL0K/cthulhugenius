import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../public/material-image-viewer.js',import.meta.url),'utf8');
function screen(fail=false){
 const {window,document}=parseHTML('<html><body></body></html>');let width=800,observerCallback;const events=new Map();
 const fakeWindow={addEventListener:(type,fn)=>events.set(type,fn),removeEventListener:(type,fn)=>{if(events.get(type)===fn)events.delete(type);}};
 window.HTMLElement.prototype.showModal=function(){this.open=true;this.setAttribute('open','');};window.HTMLElement.prototype.close=function(){if(!this.open)return;this.open=false;this.removeAttribute('open');this.dispatchEvent(new window.Event('close'));};
 const create=document.createElement.bind(document);document.createElement=tag=>{const node=create(tag);if(tag==='div'){Object.defineProperty(node,'clientWidth',{get:()=>width});Object.defineProperty(node,'clientHeight',{get:()=>600});node.scrollLeft=node.scrollTop=0;node.getBoundingClientRect=()=>({left:0,top:0});}return node;};
 class Image{constructor(){this.naturalWidth=1600;this.naturalHeight=1200;}async decode(){if(fail)throw Error('bad image');}}
 class ResizeObserver{constructor(callback){observerCallback=callback;}observe(){}disconnect(){observerCallback=null;}}
 vm.runInNewContext(source,{window:fakeWindow,document,Image,ResizeObserver});
 const event=(target,name,fields={})=>{const e=Object.assign(new window.Event(name,{cancelable:true}),fields);target.dispatchEvent(e);return e;};
 return {document,window:fakeWindow,events,event,notifyResize:()=>observerCallback?.(),resize:next=>{width=next;events.get('resize')?.();}};
}
test('image viewer supports fit, real-size zoom, wheel anchoring, panning and complete cleanup',async()=>{
 const ui=screen(),viewer=await ui.window.openMaterialImage({src:'data:image/png;base64,fixture',title:'Мапа'});assert.equal(viewer.open,true);assert.equal(viewer.getAttribute('aria-label'),'Зображення: Мапа');
 const byLabel=label=>viewer.querySelector('[aria-label="'+label+'"]'),viewport=viewer.querySelector('.material-image-viewport'),picture=viewer.querySelector('img');assert.equal(viewer.querySelector('output').textContent,'47%');assert.equal(picture.getAttribute('src'),'data:image/png;base64,fixture');
 byLabel('Масштаб 100%').click();assert.equal(viewer.querySelector('output').textContent,'100%');assert.equal(viewport.scrollLeft,400);assert.equal(viewport.scrollTop,300);
 const wheel=ui.event(viewport,'wheel',{deltaY:-100,clientX:200,clientY:150});assert.equal(wheel.defaultPrevented,true);assert.equal(viewer.querySelector('output').textContent,'122%');const left=viewport.scrollLeft,top=viewport.scrollTop;ui.event(viewport,'pointerdown',{button:0,clientX:10,clientY:20,pointerId:1});ui.event(viewport,'pointermove',{clientX:60,clientY:60});assert.equal(viewport.scrollLeft,left-50);assert.equal(viewport.scrollTop,top-40);ui.event(viewport,'pointerup');assert.equal(viewport.classList.contains('dragging'),false);
 const slider=byLabel('Масштаб зображення');slider.value='800';ui.event(slider,'input');assert.equal(byLabel('Збільшити').disabled,true);slider.value='5';ui.event(slider,'input');assert.equal(byLabel('Зменшити').disabled,true);byLabel('Вписати зображення').click();ui.resize(400);assert.equal(viewer.querySelector('output').textContent,'23%');
 ui.event(viewer,'keydown',{key:'Escape'});assert.equal(ui.document.querySelector('.material-image-viewer'),null);assert.equal(ui.events.size,0);assert.equal(picture.getAttribute('src'),'data:image/png;base64,fixture');
});
test('opening another image replaces the previous viewer and failed loads stay closable',async()=>{
 const ui=screen(),first=await ui.window.openMaterialImage({src:'first',title:'Перша'}),second=await ui.window.openMaterialImage({src:'second',title:'Друга'});assert.equal(first.open,false);assert.equal(second.open,true);assert.equal(ui.document.querySelectorAll('.material-image-viewer').length,1);ui.window.closeMaterialImage();assert.equal(ui.document.querySelector('.material-image-viewer'),null);
 const bad=screen(true),viewer=await bad.window.openMaterialImage({src:'bad',title:'Фото'});assert.match(viewer.querySelector('.material-image-status').textContent,/Не вдалося/);assert.equal(viewer.querySelector('[aria-label="Збільшити"]').disabled,true);viewer.querySelector('[aria-label="Закрити зображення"]').click();assert.equal(bad.document.querySelector('.material-image-viewer'),null);
});

test('room map is a closable non-modal overlay inside the central stage and leaves materials intact',async()=>{
 const ui=screen(),stage=ui.document.createElement('section'),materials=ui.document.createElement('div'),sidebar=ui.document.createElement('button');materials.textContent='Відкрита підкартка';stage.append(materials);ui.document.body.append(stage,sidebar);
 const viewer=await ui.window.openMaterialImage({src:'city-map',title:'Бостон',container:stage});assert.equal(viewer.parentElement,stage);assert.equal(viewer.tagName,'SECTION');assert.ok(viewer.classList.contains('material-image-embedded'));assert.equal(viewer.querySelector('[aria-label="Повний екран"]').hidden,true);assert.equal(ui.document.querySelector('dialog'),null);assert.equal(materials.textContent,'Відкрита підкартка');assert.equal(sidebar.hasAttribute('inert'),false);
 viewer.querySelector('[aria-label="Збільшити"]').click();assert.equal(viewer.querySelector('output').textContent,'59%');viewer.querySelector('[aria-label="Закрити зображення"]').click();assert.equal(stage.children.length,1);assert.equal(stage.firstElementChild,materials);assert.equal(ui.events.size,0);
 const reopened=await ui.window.openMaterialImage({src:'city-map',container:stage});ui.event(reopened,'keydown',{key:'Escape'});assert.equal(stage.children.length,1);assert.equal(reopened.open,false);
});

test('map editing action is optional and calls its keeper callback',async()=>{
 const ui=screen();let edits=0;const viewer=await ui.window.openMaterialImage({src:'map',onEdit:()=>edits++});viewer.querySelector('[aria-label="Редагувати карту"]').click();assert.equal(edits,1);viewer.close();const player=await ui.window.openMaterialImage({src:'map'});assert.equal(player.querySelector('[aria-label="Редагувати карту"]'),null);player.close();
});

test('resize notifications from scrollbars do not recenter a zoomed and panned photo',async()=>{
 const ui=screen(),viewer=await ui.window.openMaterialImage({src:'fixture'}),viewport=viewer.querySelector('.material-image-viewport');
 Object.defineProperty(viewport,'offsetWidth',{value:800});Object.defineProperty(viewport,'offsetHeight',{value:600});
 viewer.querySelector('[aria-label="Масштаб 100%"]') .click();
 viewport.scrollLeft=137;viewport.scrollTop=92;const picture=viewer.querySelector('img'),width=picture.style.width;
 for(let i=0;i<20;i++){ui.resize(i%2?800:785);ui.notifyResize();}
 assert.equal(viewport.scrollLeft,137);assert.equal(viewport.scrollTop,92);assert.equal(picture.style.width,width);assert.equal(viewer.querySelector('output').textContent,'100%');viewer.close();
});
test('material galleries switch with buttons and keyboard inside the same viewer and refit each photo',async()=>{const ui=screen(),viewer=await ui.window.openMaterialImage({src:'second',title:'Матеріал',images:[{src:'first'},{src:'second'},{src:'third'}],index:1}),button=label=>viewer.querySelector('[aria-label="'+label+'"]'),flush=()=>new Promise(r=>setTimeout(r,0));assert.equal(viewer.querySelector('.material-image-counter').textContent,'2 із 3');assert.equal(viewer.querySelector('img').src,'second');button('Масштаб 100%').click();button('Наступне фото').click();await flush();assert.equal(viewer.querySelector('img').src,'third');assert.equal(button('Наступне фото').disabled,true);assert.equal(viewer.querySelector('output').textContent,'47%');ui.event(viewer,'keydown',{key:'ArrowLeft'});await flush();assert.equal(viewer.querySelector('img').src,'second');ui.event(viewer,'keydown',{key:'ArrowLeft'});await flush();assert.equal(viewer.querySelector('img').src,'first');assert.equal(button('Попереднє фото').disabled,true);assert.equal(ui.document.querySelectorAll('.material-image-viewer').length,1);ui.window.closeMaterialImage();});
