/* Full-window image viewer; no changes to the stored material or its image. */
(()=>{
 let active=null;
 window.closeMaterialImage=()=>active?.close();
 window.openMaterialImage=async({src,title='',container=null,onEdit=null,images=[],index=0})=>{
  active?.close();
  const photos=images.length?images.filter(p=>p&&typeof p.src==='string'&&p.src):[{src,title}];if(!photos.length)return;let selected=Math.max(0,Math.min(photos.length-1,Number.isInteger(index)?index:0)),loadSequence=0;
  const make=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
  const viewer=make(container?'section':'dialog',undefined,'material-image-viewer');active=viewer;
  const previousFocus=document.activeElement;if(container){viewer.classList.add('material-image-embedded');viewer.setAttribute('role','region');viewer.tabIndex=-1;viewer.open=true;viewer.close=()=>{if(!viewer.open)return;viewer.open=false;cleanup();};}
  viewer.setAttribute('aria-label',title?'Зображення: '+title:'Перегляд зображення');
  const toolbar=make('header',undefined,'material-image-toolbar'),name=make('strong',title),tools=make('div',undefined,'material-image-controls');
  const control=(label,action,text=label)=>{const button=make('button',text,'btn');button.type='button';button.setAttribute('aria-label',label);button.addEventListener('click',action);return button;};
  const viewport=make('div',undefined,'material-image-viewport'),surface=make('div',undefined,'material-image-surface'),picture=make('img');picture.alt=title;picture.draggable=false;
  viewport.tabIndex=0;viewport.setAttribute('aria-label','Зображення. Колесо миші змінює масштаб; перетягування переміщує зображення.');
  const message=make('p','Завантажуємо зображення…','material-image-status');message.setAttribute('role','status');
  const amount=make('output','100%'),slider=make('input');slider.type='range';slider.min='5';slider.max='800';slider.step='1';slider.value='100';slider.setAttribute('aria-label','Масштаб зображення');
  let naturalWidth=0,naturalHeight=0,scale=1,fitMode=true,drag=null;
  function zoom(next,point){
   if(!naturalWidth||!viewer.open)return;
   const bounds=viewport.getBoundingClientRect(),vw=viewport.clientWidth||1,vh=viewport.clientHeight||1;
   const x=point?point.x-bounds.left:vw/2,y=point?point.y-bounds.top:vh/2;
   const oldWidth=naturalWidth*scale,oldHeight=naturalHeight*scale;
   const imageX=(viewport.scrollLeft+x-Math.max(0,(vw-oldWidth)/2))/scale;
   const imageY=(viewport.scrollTop+y-Math.max(0,(vh-oldHeight)/2))/scale;
   scale=Math.min(8,Math.max(.05,next));fitMode=false;
   const width=naturalWidth*scale,height=naturalHeight*scale;
   surface.style.width=Math.max(vw,width)+'px';surface.style.height=Math.max(vh,height)+'px';picture.style.width=width+'px';picture.style.height=height+'px';
   viewport.scrollLeft=Math.max(0,imageX*scale+Math.max(0,(vw-width)/2)-x);
   viewport.scrollTop=Math.max(0,imageY*scale+Math.max(0,(vh-height)/2)-y);
   const percent=Math.round(scale*100);amount.textContent=percent+'%';slider.value=String(percent);slider.setAttribute('aria-valuetext',percent+'%');minus.disabled=scale<=.05;plus.disabled=scale>=8;
  }
  function fit(){if(!naturalWidth)return;zoom(Math.min(1,Math.max(1,viewport.clientWidth-32)/naturalWidth,Math.max(1,viewport.clientHeight-32)/naturalHeight));viewport.scrollLeft=viewport.scrollTop=0;fitMode=true;}
  const minus=control('Зменшити',()=>zoom(scale/1.25),'−'),plus=control('Збільшити',()=>zoom(scale*1.25),'+');
  const fitButton=control('Вписати зображення',fit,'Вписати'),original=control('Масштаб 100%',()=>zoom(1),'100%');
  const full=control('Повний екран',async()=>{try{if(document.fullscreenElement===viewer)await document.exitFullscreen?.();else await viewer.requestFullscreen?.();}catch{message.textContent='Повноекранний режим браузера недоступний.';}} ,'⛶');
  full.hidden=!!container||typeof viewer.requestFullscreen!=='function';
  const previous=control('Попереднє фото',()=>void loadPhoto(selected-1),'←'),next=control('Наступне фото',()=>void loadPhoto(selected+1),'→'),counter=make('span',undefined,'material-image-counter');counter.setAttribute('aria-live','polite');previous.hidden=next.hidden=counter.hidden=photos.length<2;
  const close=control('Закрити зображення',()=>viewer.close(),'×');close.classList.add('material-image-close');
  if(onEdit)tools.append(control('Редагувати карту',onEdit));tools.append(previous,counter,next,minus,amount,plus,slider,fitButton,original,full,close);toolbar.append(name,tools);surface.append(picture);viewport.append(surface);viewer.append(toolbar,viewport,message);(container||document.body).append(viewer);if(!container)viewer.showModal();viewer.focus();
  slider.addEventListener('input',()=>zoom(Number(slider.value)/100));
  viewport.addEventListener('wheel',event=>{if(!naturalWidth)return;event.preventDefault();zoom(scale*Math.exp(-Math.max(-200,Math.min(200,event.deltaY))*.002),{x:event.clientX,y:event.clientY});},{passive:false});
  viewport.addEventListener('pointerdown',event=>{if(event.button!==0||!naturalWidth)return;event.preventDefault();drag={x:event.clientX,y:event.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};viewport.setPointerCapture?.(event.pointerId);viewport.classList.add('dragging');});
  viewport.addEventListener('pointermove',event=>{if(!drag)return;viewport.scrollLeft=Math.max(0,drag.left-(event.clientX-drag.x));viewport.scrollTop=Math.max(0,drag.top-(event.clientY-drag.y));});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(event,()=>{drag=null;viewport.classList.remove('dragging');});
  viewer.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();viewer.close();}else if((event.key==='ArrowLeft'||event.key==='ArrowRight')&&!['INPUT','TEXTAREA','SELECT'].includes(event.target?.tagName)){event.preventDefault();void loadPhoto(selected+(event.key==='ArrowRight'?1:-1));}else if(event.key==='+'||event.key==='='){event.preventDefault();zoom(scale*1.25);}else if(event.key==='-'){event.preventDefault();zoom(scale/1.25);}else if(event.key==='0'){event.preventDefault();fit();}});
  // Scrollbars can resize the content box during zoom. Only a real viewport
  // border-box resize should refit/recenter; otherwise pan/zoom must stay still.
  let lastWidth=viewport.offsetWidth||viewport.clientWidth,lastHeight=viewport.offsetHeight||viewport.clientHeight;
  const resize=()=>{const width=viewport.offsetWidth||viewport.clientWidth,height=viewport.offsetHeight||viewport.clientHeight;if(width===lastWidth&&height===lastHeight)return;lastWidth=width;lastHeight=height;if(fitMode)fit();else zoom(scale);};window.addEventListener?.('resize',resize);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;observer?.observe(viewport);
  function cleanup(){window.removeEventListener?.('resize',resize);observer?.disconnect();if(document.fullscreenElement===viewer)void document.exitFullscreen?.().catch(()=>{});viewer.remove();if(active===viewer)active=null;if(previousFocus?.isConnected)previousFocus.focus();}
  viewer.addEventListener('close',cleanup);
  async function loadPhoto(position){if(position<0||position>=photos.length)return;selected=position;const photo=photos[selected],token=++loadSequence;naturalWidth=naturalHeight=0;drag=null;viewport.classList.remove('dragging');picture.removeAttribute('src');picture.style.width=picture.style.height='';surface.style.width=surface.style.height='';viewport.scrollLeft=viewport.scrollTop=0;name.textContent=photo.title||title;picture.alt=photo.title||title;counter.textContent=(selected+1)+' із '+photos.length;previous.disabled=selected===0;next.disabled=selected===photos.length-1;message.textContent='Завантажуємо зображення…';minus.disabled=plus.disabled=slider.disabled=fitButton.disabled=original.disabled=true;
   try{const source=new Image();source.src=photo.src;await source.decode();if(active!==viewer||!viewer.open||token!==loadSequence)return;naturalWidth=source.naturalWidth;naturalHeight=source.naturalHeight;if(!naturalWidth||!naturalHeight)throw Error('image');picture.src=photo.src;message.textContent='';minus.disabled=plus.disabled=slider.disabled=fitButton.disabled=original.disabled=false;fit();}
   catch{if(active===viewer&&token===loadSequence)message.textContent='Не вдалося відкрити зображення.';}
  }
  await loadPhoto(selected);
  return viewer;
 };
})();
