/* Resumable binary upload. Original bytes never pass through the photograph editor. */
(()=>{
 const metadata=()=>import('/image-metadata.mjs?v=142');
 async function api(path,method='GET',data,signal){const response=await fetch(path,{method,cache:'no-store',headers:data===undefined?undefined:{'Content-Type':data instanceof ArrayBuffer?'application/octet-stream':'application/json'},body:data===undefined?undefined:data instanceof ArrayBuffer?data:JSON.stringify(data),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)}),result=await response.json();if(!response.ok)throw Error(result.error?.message||result.error||'Не вдалося завантажити файл.');return result;}
 window.uploadAtlasAsset=async({worldId,file,kind='source',onProgress=()=>{},signal})=>{
  const module=await metadata();let dimensions={width:0,height:0};
  if(kind!=='document'){
   const prefix=await file.slice(0,524288).arrayBuffer(),tail=await file.slice(Math.max(0,file.size-262144)).arrayBuffer();const parsed=module.imageMetadata(prefix,file.type,file.size,tail);dimensions={width:parsed.width,height:parsed.height};module.checkImageLimits(file.size,dimensions.width,dimensions.height,kind);
   // Native decoding catches corrupt compressed pixels; the Worker only checks the container.
   const source=URL.createObjectURL(file);try{const image=new Image();image.src=source;await image.decode();if(image.naturalWidth!==dimensions.width||image.naturalHeight!==dimensions.height)throw Error('Непідтримувані розміри зображення.');}catch{throw Error('Пошкоджене або непідтримуване зображення.');}finally{URL.revokeObjectURL(source);}
  }else if(!['application/pdf','text/plain'].includes(file.type)||file.size>26214400)throw Error('Обери PDF або UTF-8 текст до 25 МБ.');
  const base='/api/migration/worlds/'+worldId+'/atlas/assets',key='cth-atlas-upload:'+worldId+':'+kind+':'+file.name+':'+file.size+':'+file.lastModified;let saved=null;
  try{const old=localStorage.getItem(key);if(old)saved=await api(base+'/'+old+'?status=1','GET',undefined,signal);}catch{}
  if(saved&&(saved.asset.size!==file.size||saved.asset.width!==dimensions.width||saved.asset.height!==dimensions.height||saved.asset.type!==file.type))saved=null;
  if(!saved){saved=await api(base,'POST',{name:file.name,type:file.type,size:file.size,...dimensions,kind},signal);try{localStorage.setItem(key,saved.asset.id);}catch{}}
  const parts=new Map((saved.parts||[]).map(part=>[part.part,part]));
  for(let part=0;part<Math.ceil(file.size/262144);part++){
   signal?.throwIfAborted();const bytes=await file.slice(part*262144,(part+1)*262144).arrayBuffer();
   if(parts.has(part)){const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');if(sha!==parts.get(part).sha256)throw Error('Файл змінився. Видали незавершене завантаження і почни знову.');}
   else await api(base+'/'+saved.asset.id+'/parts/'+part,'PUT',bytes,signal);
   onProgress(Math.min(1,(part+1)*262144/file.size));
  }
  const completed=await api(base+'/'+saved.asset.id+'/complete','POST',{},signal);return completed.asset;
 };
 window.uploadAtlasMap=async({worldId,file,onProgress,signal})=>{
  // Generate only the lightweight sibling. Never replace or rewrite the original File.
  const module=await metadata(),prefix=await file.slice(0,524288).arrayBuffer(),tail=await file.slice(Math.max(0,file.size-262144)).arrayBuffer(),size=module.imageMetadata(prefix,file.type,file.size,tail);module.checkImageLimits(file.size,size.width,size.height,'source');
  const url=URL.createObjectURL(file);let preview;
  try{const image=new Image();image.src=url;await image.decode();const ratio=Math.min(1,1536/Math.max(image.naturalWidth,image.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.82));if(!blob||blob.size>1048576)throw Error('Не вдалося підготувати легкий перегляд.');preview=new File([blob],file.name+'.preview.webp',{type:'image/webp',lastModified:file.lastModified});}finally{URL.revokeObjectURL(url);}
  const source=await window.uploadAtlasAsset({worldId,file,kind:'source',onProgress,signal}),light=await window.uploadAtlasAsset({worldId,file:preview,kind:'preview',signal});return {source,preview:light};
 };
})();
