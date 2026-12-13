/* Maintenance UI only. The atlas will consume the same IDs and endpoints later. */
(()=>{
 let active=null;
 window.cthLocale?.registerUI?.({
  'Мої світи':['Мои миры','My worlds'],'Новий світ':['Новый мир','New world'],
  'Активні світи':['Активные миры','Active worlds'],'Архівні світи':['Архивные миры','Archived worlds'],
  'Світів ще немає.':['Миров пока нет.','No worlds yet.'],'Назва світу':['Название мира','World name'],
  'Епоха (необов’язково)':['Эпоха (необязательно)','Era (optional)'],'Карта світу':['Карта мира','World map'],
  'Переглянути карту':['Посмотреть карту','View map'],'Без карти':['Без карты','No map'],
  'Завантажити карту або зображення (до 8 МБ)':['Загрузить карту или изображение (до 8 МБ)','Upload a map or image (up to 8 MB)'],
  'До світів':['К мирам','Back to worlds'],'Назва, опис і карта':['Название, описание и карта','Name, description and map'],
  'Прив’язані пригоди':['Связанные приключения','Linked adventures'],'Файли світу':['Файлы мира','World files'],
  'Світ':['Мир','World'],'Додати місце':['Добавить место','Add a place'],
  'Чернетка':['Черновик','Draft'],'Готове':['Готово','Ready'],
  'Готове · приховане':['Готово · скрыто','Ready · hidden'],'Готове · відкрите':['Готово · открыто','Ready · public'],
  'Дочірні місця':['Дочерние места','Child places'],'Опис і вкладення':['Описание и вложения','Description and attachments'],
  'Прив’язати до світу':['Привязать к миру','Link to world'],'Відв’язати':['Отвязать','Unlink'],
  'Замінити поточну прив’язку пригоди?':['Заменить текущую привязку приключения?','Replace the current adventure link?'],
  'Видалити файл':['Удалить файл','Delete file'],'Видалити невикористаний файл?':['Удалить неиспользуемый файл?','Delete this unused file?'],
  'Назва місця':['Название места','Place name'],'Батьківське місце':['Родительское место','Parent place'],
  'Світ (корінь)':['Мир (корень)','World (root)'],'Пошук батьківського місця':['Поиск родительского места','Search for a parent place'],
  'Знайти місце':['Найти место','Find a place'],'Повний опис':['Полное описание','Full description'],
  'Настрій / атмосфера':['Настроение / атмосфера','Mood / atmosphere'],'Карта (необов’язково)':['Карта (необязательно)','Map (optional)'],
  'Матеріали бібліотеки':['Материалы библиотеки','Library materials'],'Прив’язка зберігає чинні права доступу до матеріалу.':['Привязка сохраняет существующие права доступа к материалу.','Linking preserves the material’s existing permissions.'],
  'Лише власнику світу':['Только владельцу мира','World owner only'],'Гравцям прив’язаних пригод':['Игрокам связанных приключений','Players in linked adventures'],
  'Порядок':['Порядок','Order'],'Відкинути незбережені зміни?':['Отменить несохранённые изменения?','Discard unsaved changes?'],
  'Регіон':['Регион','Region'],'Країна':['Страна','Country'],'Місто':['Город','City'],
  'Локація':['Локация','Location'],'Приміщення':['Помещение','Interior'],'Інше':['Другое','Other']
 });
 const t=key=>window.cthLocale?.ui(key,document.documentElement.lang)||key;
 const el=(tag,value,cls)=>{const node=document.createElement(tag);if(value!==undefined)node.textContent=t(value);if(cls)node.className=cls;return node;};
 const authored=(tag,value)=>{const node=el(tag);node.textContent=value||'';node.setAttribute('translate','no');return node;};
 window.openWorldManager=async()=>{
  if(active?.isConnected){active.focus();return active;}
  const dialog=el('dialog',undefined,'world-manager'),head=el('header'),content=el('div',undefined,'world-manager-content'),notice=el('p'),close=el('button','Закрити','btn');
  active=dialog;notice.setAttribute('role','status');head.append(el('h2','Мої світи'),close);dialog.append(head,notice,content);document.body.append(dialog);dialog.showModal();
  let generation=0,busy=false,dirty=false,archived=false,userId='',controller=null;
  const valid=seq=>dialog.isConnected&&seq===generation;
  const message=error=>{notice.textContent=t(error?.message||String(error||''));};
  async function api(path='',method='GET',data){
   const response=await fetch(path.startsWith('/api/')?path:'/api/migration/worlds'+path,{method,cache:'no-store',headers:data===undefined?undefined:{'Content-Type':data instanceof File?data.type:'application/json'},body:data===undefined?undefined:data instanceof File?data:JSON.stringify(data),signal:method==='GET'&&controller?AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(20000)});
   const result=await response.json();if(!response.ok)throw Error(result.error?.message||result.error||t('Не вдалося виконати запит.'));return result;
  }
  async function run(fn){if(busy)return;busy=true;const controls=[...dialog.querySelectorAll('button,input,textarea,select')].map(node=>[node,node.disabled]);controls.forEach(([node])=>node.disabled=true);notice.textContent='';try{await fn();}catch(error){if(dialog.isConnected&&error.name!=='AbortError')message(error);}finally{busy=false;for(const [node,disabled]of controls)if(node.isConnected)node.disabled=disabled;}}
  function button(label,fn){const b=el('button',label,'btn');b.type='button';b.onclick=()=>void run(fn);return b;}
  function authoredButton(label,fn){const b=button('',fn);b.textContent=label;b.setAttribute('translate','no');return b;}
  function leave(fn){if(!dirty||window.confirm(t('Відкинути незбережені зміни?'))){dirty=false;return fn();}}
  function page(){controller?.abort();controller=new AbortController();generation++;content.replaceChildren();notice.textContent='';dirty=false;return generation;}
  close.onclick=()=>{if(!busy)leave(()=>dialog.close());};dialog.addEventListener('cancel',event=>{event.preventDefault();close.click();});
  dialog.addEventListener('close',()=>{generation++;controller?.abort();window.closeMaterialImage?.();dialog.remove();if(active===dialog)active=null;});
  const field=(label,input)=>{const row=el('label',undefined,'field');row.append(el('span',label),input);input.setAttribute('aria-label',t(label));return row;};
  function input(value='',max=150,multi=false){const node=el(multi?'textarea':'input');node.value=value;node.maxLength=max;if(multi)node.rows=max>1000?7:3;node.oninput=()=>{dirty=true;};return node;}
  function select(options,value,isAuthored=false){const node=el('select');for(const [id,label]of options){const option=isAuthored?authored('option',label):el('option',label);option.value=id;node.append(option);}node.value=value;node.onchange=()=>{dirty=true;};return node;}
  function preview(file){return button('Переглянути карту',()=>{if(window.openMaterialImage){void window.openMaterialImage({src:file.url,title:file.name});return;}window.open(file.url,'_blank','noopener');});}
  async function files(world){const found=[];for(let page=0;;page++){const data=await api('/'+world+'/files?page='+page);found.push(...data.files);if(!data.hasMore)return found;}}
  function mapField(assets,current){return select([['','Без карти'],...assets.map(file=>[file.id,file.name+' · '+file.width+'×'+file.height])],current||'',true);}
  async function uploadFile(world,file){if(!file)return null;if(file.size>8388608)throw Error(t('Зображення завелике: максимум 8 МБ.'));return (await api('/'+world+'/files?name='+encodeURIComponent(file.name),'POST',file)).file;}
  function uploadControl(world,onUpload){const file=el('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';file.addEventListener('change',()=>void run(async()=>{if(!file.files?.[0])return;const stored=await uploadFile(world,file.files[0]);await onUpload(stored);file.value='';}));return field('Завантажити карту або зображення (до 8 МБ)',file);}
  async function list(pageNumber=0){
   const seq=page(),data=await api('?archived='+(archived?'1':'0')+'&page='+pageNumber);if(!valid(seq))return;
   const tools=el('div',undefined,'row-actions');tools.append(button('Новий світ',()=>editWorld()),button(archived?'Активні світи':'Архівні світи',()=>{archived=!archived;return list();}));content.append(tools);
   const rows=el('div',undefined,'game-list');for(const world of data.worlds){const row=el('article',undefined,'game-row'),info=el('div'),actions=el('div',undefined,'row-actions');info.append(authored('strong',world.title),authored('p',world.summary));if(world.era)info.append(authored('small',world.era));actions.append(button('Відкрити',()=>browse(world.id)),button(world.archived?'Відновити':'До архіву',async()=>{await api('/'+world.id,'PUT',{revision:world.revision,archived:!world.archived});await list(pageNumber);}));row.append(info,actions);rows.append(row);}if(!data.worlds.length)rows.append(el('p','Світів ще немає.'));content.append(rows);const pages=el('div',undefined,'row-actions');if(pageNumber)pages.append(button('Назад',()=>list(pageNumber-1)));if(data.hasMore)pages.append(button('Далі',()=>list(pageNumber+1)));content.append(pages);
  }
  async function editWorld(worldId=null){
   const seq=page(),world=worldId?(await api('/'+worldId)).world:null,assets=worldId?await files(worldId):[];if(!valid(seq))return;
   const form=el('form'),title=input(world?.title||''),summary=input(world?.summary||'',1000,true),era=input(world?.era||'',100),map=mapField(assets,world?.map_file_id);title.required=true;
   form.append(field('Назва світу',title),field('Короткий опис',summary),field('Епоха (необов’язково)',era));if(world){form.append(field('Карта світу',map),uploadControl(world.id,file=>{assets.push(file);map.append(Object.assign(authored('option',file.name),{value:file.id}));map.value=file.id;dirty=true;}));}
   const save=el('button','Зберегти','btn primary');save.type='submit';form.append(button('Назад',()=>leave(()=>world?browse(world.id):list())),save);form.onsubmit=event=>{event.preventDefault();void run(async()=>{const data={title:title.value,summary:summary.value,era:era.value};if(world){data.revision=world.revision;data.map_file_id=map.value||null;}const saved=await api(world?'/'+world.id:'',world?'PUT':'POST',data);dirty=false;await browse(saved.world.id);});};content.append(form);
  }
  async function browse(worldId,trail=[],pageNumber=0){
   const seq=page(),data=await api('/'+worldId),world=data.world,parent=trail.at(-1),places=await api('/'+worldId+'/places?'+new URLSearchParams({parent_id:parent?.id||'',page:String(pageNumber)}));if(!valid(seq))return;
   const tools=el('div',undefined,'row-actions');tools.append(button('До світів',()=>list()),button('Назва, опис і карта',()=>editWorld(worldId)),button('Прив’язані пригоди',()=>games(worldId)),button('Файли світу',()=>assetList(worldId)),button('Постійні матеріали',()=>window.openWorldLibrary({worldId,userId})),button('Карти й маршрути',()=>window.openWorldAtlas({worldId,userId})),button('Історія й перенесення',()=>window.openWorldTools({worldId,userId})));content.append(tools,authored('h3',world.title));if(data.map&&!parent)content.append(preview(data.map));
   const crumbs=el('nav',undefined,'row-actions');crumbs.setAttribute('aria-label',t('Ієрархія місць'));crumbs.append(button('Світ',()=>browse(worldId)));for(const [index,place]of trail.entries())crumbs.append(authoredButton(place.title,()=>browse(worldId,trail.slice(0,index+1))));content.append(crumbs);
   if(!world.archived)content.append(button('Додати місце',()=>editPlace(worldId,null,trail)));
   const rows=el('div',undefined,'game-list');for(const place of places.places){const row=el('article',undefined,'game-row'),info=el('div'),actions=el('div',undefined,'row-actions');info.append(authored('strong',place.title),authored('p',place.summary),el('small',place.status==='draft'?'Чернетка':place.visibility==='hidden'?'Готове · приховане':'Готове · відкрите'));actions.append(button('Дочірні місця',()=>browse(worldId,[...trail,place])),button('Опис і вкладення',()=>editPlace(worldId,place.id,trail)),button(place.archived?'Відновити місце':'Архівувати місце',async()=>{if(!window.confirm(place.archived?'Відновити це місце?':'Приховати місце й дочірні об’єкти від гравців, зберігши історію?'))return;await api('/'+worldId+'/places/'+place.id+'/archive','POST',{revision:place.revision,archived:!place.archived});await browse(worldId,trail,pageNumber);}));row.append(info,actions);rows.append(row);}content.append(rows);const pages=el('div',undefined,'row-actions');if(pageNumber)pages.append(button('Назад',()=>browse(worldId,trail,pageNumber-1)));if(places.hasMore)pages.append(button('Далі',()=>browse(worldId,trail,pageNumber+1)));content.append(pages);
  }
  async function games(worldId){
   const seq=page(),data=await api('/'+worldId+'/games');if(!valid(seq))return;content.append(button('Назад',()=>browse(worldId)),el('h3','Прив’язані пригоди'));
   for(const game of data.games){const row=el('div',undefined,'game-row');row.append(authored('strong',game.title),button(game.world_id===worldId?'Відв’язати':'Прив’язати до світу',async()=>{if(game.world_id&&game.world_id!==worldId&&!window.confirm(t('Замінити поточну прив’язку пригоди?')))return;await api('/'+worldId+'/games/'+game.id,game.world_id===worldId?'DELETE':'PUT',{revision:game.revision});await games(worldId);}));content.append(row);}
  }
  async function assetList(worldId){
   const seq=page(),assets=await files(worldId);if(!valid(seq))return;content.append(button('Назад',()=>browse(worldId)),uploadControl(worldId,()=>assetList(worldId)));
   for(const file of assets){const row=el('div',undefined,'game-row');row.append(authored('strong',file.name),el('small',file.width+'×'+file.height+' · '+Math.round(file.size/1024)+' KB'),preview(file),button('Видалити файл',async()=>{if(!window.confirm(t('Видалити невикористаний файл?')))return;await api('/'+worldId+'/files/'+file.id,'DELETE');await assetList(worldId);}));content.append(row);}
  }
  async function editPlace(worldId,placeId,trail){
   const seq=page(),path='/'+worldId,place=placeId?(await api(path+'/places/'+placeId)).place:null,assets=await files(worldId),parents=(await api(path+'/places?all=1')).places,ownGames=(await api(path+'/games')).games;if(!valid(seq))return;
   const form=el('form'),title=input(place?.title||''),summary=input(place?.summary||'',1000,true),description=input(place?.description||'',30000,true),atmosphere=input(place?.atmosphere||'',500,true),type=select([['region','Регіон'],['country','Країна'],['city','Місто'],['location','Локація'],['interior','Приміщення'],['other','Інше']],place?.type||'location'),parent=select([['','Світ (корінь)'],...parents.filter(p=>p.id!==placeId).map(p=>[p.id,p.title])],place?.parent_id||trail.at(-1)?.id||'',true),map=mapField(assets,place?.map_file_id),status=select([['draft','Чернетка'],['ready','Готове']],place?.status||'draft'),visibility=select([['hidden','Лише власнику світу'],['public','Гравцям прив’язаних пригод']],place?.visibility||'hidden'),order=input(String(place?.sort_order||0));order.type='number';order.min='-1000000';order.max='1000000';title.required=true;
   const currentParent=place?.parent_id||trail.at(-1)?.id;if(currentParent&&!parents.some(p=>p.id===currentParent)){const p=(await api(path+'/places/'+currentParent)).place;if(!valid(seq))return;parent.append(Object.assign(authored('option',p.title),{value:p.id}));parent.value=p.id;}
   form.append(field('Назва місця',title),field('Тип',type),field('Батьківське місце',parent));const search=input('',150),searchResults=el('div');search.placeholder=t('Пошук батьківського місця');form.append(field('Пошук батьківського місця',search),button('Знайти місце',async()=>{const data=await api(path+'/places?all=1&q='+encodeURIComponent(search.value));if(!valid(seq))return;searchResults.replaceChildren();for(const p of data.places.filter(p=>p.id!==placeId))searchResults.append(authoredButton(p.title,()=>{if(![...parent.options].some(o=>o.value===p.id))parent.append(Object.assign(authored('option',p.title),{value:p.id}));parent.value=p.id;dirty=true;searchResults.replaceChildren();}));}),searchResults,field('Короткий опис',summary),field('Повний опис',description),field('Настрій / атмосфера',atmosphere),field('Карта (необов’язково)',map));
   const imageIds=new Set(place?.images.map(f=>f.id)||[]),materialIds=new Map(place?.materials.map(m=>[m.id,m])||[]),imageList=el('div',undefined,'world-image-choices'),materials=el('div',undefined,'row-actions');
   function imageChoice(file){const check=el('input');check.type='checkbox';check.checked=imageIds.has(file.id);check.onchange=()=>{if(check.checked)imageIds.add(file.id);else imageIds.delete(file.id);dirty=true;};const row=el('label');row.append(check,authored('span',file.name));imageList.append(row);}
   function paintMaterials(){materials.replaceChildren();for(const material of materialIds.values()){const row=el('span');row.append(authored('span',material.title),button('×',()=>{materialIds.delete(material.id);dirty=true;paintMaterials();}));materials.append(row);}}
   for(const file of assets)imageChoice(file);paintMaterials();form.append(uploadControl(worldId,file=>{assets.push(file);if(![...map.options].some(o=>o.value===file.id)){map.append(Object.assign(authored('option',file.name),{value:file.id}));imageChoice(file);}map.value=file.id;dirty=true;}),el('h4','Зображення'),imageList,el('h4','Матеріали бібліотеки'),materials);
   const addMaterial=button('Прив’язати матеріал із бібліотеки',()=>{window.pickSceneMaterial?.({state:{gameId:ownGames[0]?.id,userId,role:'keeper'},initialScope:'all',allowShare:false,isValid:()=>valid(seq),onSelect:async material=>{materialIds.set(material.id,material);dirty=true;paintMaterials();}});});addMaterial.disabled=!ownGames.length;form.append(addMaterial,el('p','Прив’язка зберігає чинні права доступу до матеріалу.'),field('Стан',status),field('Видимість',visibility),field('Порядок',order));
   const save=el('button','Зберегти','btn primary');save.type='submit';form.append(button('Назад',()=>leave(()=>browse(worldId,trail))),save);form.onsubmit=event=>{event.preventDefault();void run(async()=>{await api(path+'/places'+(place?'/'+place.id:''),place?'PUT':'POST',{...(place?{revision:place.revision}:{}),title:title.value,type:type.value,parent_id:parent.value||null,summary:summary.value,description:description.value,atmosphere:atmosphere.value,map_file_id:map.value||null,image_ids:[...imageIds],material_ids:[...materialIds.keys()],status:status.value,visibility:visibility.value,sort_order:Number(order.value)});dirty=false;await browse(worldId,trail);});};content.append(form);
  }
  await run(async()=>{const session=await api('/api/migration/auth/session');if(!session.user)throw Error(t('Спочатку увійди через Google.'));userId=session.user.id;await list();});return dialog;
 };
})();
