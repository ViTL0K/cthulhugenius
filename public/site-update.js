(() => {
  const messages = {
    uk: {heading:'Доступне оновлення',message:'Опубліковано нову версію сайту.',action:'Оновити сторінку',release:'Оновлення',opened:'Відкрито',available:'Доступне',date:'Дата оновлення'},
    ru: {heading:'Доступно обновление',message:'Опубликована новая версия сайта.',action:'Обновить страницу',release:'Обновление',opened:'Открыто',available:'Доступно',date:'Дата обновления'},
    en: {heading:'Update available',message:'A new version of the site is available.',action:'Refresh page',release:'Update',opened:'Opened',available:'Available',date:'Updated'},
  };
  const language=()=>Object.hasOwn(messages,document.documentElement.lang)?document.documentElement.lang:'uk';
  const parsed=Number(document.documentElement.getAttribute('data-site-release'));
  const openedRelease=Number.isSafeInteger(parsed)&&parsed>0?parsed:null;
  const openedDate=document.documentElement.getAttribute('data-site-updated')||'';
  let notice=document.getElementById('siteUpdateNotice');
  if(!notice){
    notice=document.createElement('button');notice.id='siteUpdateNotice';notice.type='button';notice.className='site-update-notice';notice.hidden=true;
    for(const [tag,key]of [['strong','quote'],['span','message'],['small','source'],['span','action']]){const n=document.createElement(tag);n.setAttribute('data-update-'+key,'');notice.append(n);}
    notice.addEventListener('click',()=>window.location.reload());document.body.append(notice);
  }
  const badge=document.createElement('small');badge.className='site-release-badge';badge.setAttribute('aria-label','');document.body.append(badge);
  const modal=document.getElementById('modal');
  let loadedVersion='',latestRelease=null,checking=false,updateAvailable=false;
  function paintBadge(){
    const m=messages[language()],current=openedRelease||latestRelease;
    badge.hidden=!current;badge.textContent=current?m.release+' №'+current+(updateAvailable&&latestRelease&&latestRelease!==current?' · '+m.available+' №'+latestRelease:''):'';
    badge.dataset.outdated=String(updateAvailable);badge.title=openedDate?m.date+': '+openedDate:'';badge.setAttribute('aria-label',badge.textContent);
    const parent=document.fullscreenElement||document.body;if(badge.parentElement!==parent)parent.append(badge);
  }
  function showNotice(){
    const m=messages[language()];notice.querySelector('[data-update-quote]').textContent=m.heading+(latestRelease?' №'+latestRelease:'');notice.querySelector('[data-update-message]').textContent=m.message;
    notice.querySelector('[data-update-source]').textContent=openedRelease?m.opened+' №'+openedRelease+(latestRelease?' → '+m.available+' №'+latestRelease:''):'';
    notice.querySelector('[data-update-action]').textContent=m.action;notice.lang=language();
    const parent=document.fullscreenElement||(modal?.open?modal:document.body);if(notice.parentElement!==parent)parent.append(notice);
    const first=notice.hidden;notice.hidden=false;if(first)notice.focus();paintBadge();
  }
  async function checkForUpdate(){
    if(checking||updateAvailable||document.hidden)return;checking=true;
    try{
      const response=await fetch('/api/site-version',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!response.ok)return;
      const {version,release}=await response.json();if(typeof version!=='string'||!version)return;
      if(Number.isSafeInteger(release)&&release>0)latestRelease=release;
      // Embedded release identifies cached HTML even if its first check happens after deployment.
      if(openedRelease&&latestRelease&&openedRelease!==latestRelease||loadedVersion&&version!==loadedVersion){updateAvailable=true;showNotice();}
      else if(!loadedVersion)loadedVersion=version;
      paintBadge();
    }catch{/* Keep the opened number when offline; retry after reconnecting. */}finally{checking=false;}
  }
  const observer=new MutationObserver(()=>{paintBadge();if(updateAvailable)showNotice();});if(modal)observer.observe(modal,{attributeFilter:['open']});observer.observe(document.documentElement,{attributeFilter:['lang']});
  document.addEventListener('fullscreenchange',()=>{paintBadge();if(updateAvailable)showNotice();});document.addEventListener('visibilitychange',checkForUpdate);window.addEventListener('online',checkForUpdate);window.addEventListener('pageshow',checkForUpdate);
  paintBadge();setInterval(checkForUpdate,30000);void checkForUpdate();
})();
