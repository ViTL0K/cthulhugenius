/* Opens the existing material UI in a world scope; no second rich-content editor. */
(()=>{
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 window.openWorldLibrary=({worldId,userId,gameId=null,canEdit=true,host=null})=>{
  const dialog=el(host?'section':'dialog'),head=el('header'),mount=el('div'),close=el('button','Закрити');dialog.className='library-browser world-library';head.className='library-browser-head';const atlas=el('button','Карти й маршрути');atlas.onclick=()=>window.openWorldAtlas?.({worldId,userId,gameId,canEdit});head.append(el('h2','Матеріали світу'),atlas,close);mount.className='world-library-mount';dialog.append(head,mount);(host||document.body).append(dialog);if(host){dialog.classList.add('world-embedded-tool');dialog.close=()=>dialog.dispatchEvent(new window.Event('close'));}
  const library=window.createRoomMaterialLibrary({mount,scopeType:'world',contextGame:gameId,onError:message=>window.alert(message),isActive:()=>false,onHistory:card=>window.openWorldTools?.({worldId,userId,initial:'history',material:card}),onUses:card=>window.openWorldAtlas?.({worldId,userId,initial:'uses',material:card})});library.activate({gameId:worldId,userId,role:canEdit?'keeper':'player'});close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{library.dispose();dialog.remove();});dialog.dispose=()=>{library.dispose();dialog.remove();};if(!host)dialog.showModal();return dialog;
 };
})();
