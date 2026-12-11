(()=>{
 const t=key=>window.cthLocale?.portalText(key,document.documentElement.lang)||key;
 const options=[['classic','Класичний'],['irpin','Irpin Type'],['neucha','Neucha'],['balsamiq','Balsamiq Sans'],['didact','Didact Gothic'],['jura','Jura'],['bellota','Bellota']];
 const key='cth-portal-font';let value='classic';try{const saved=localStorage.getItem(key);if(options.some(([id])=>id===saved))value=saved;}catch{}
 function apply(next){value=next;if(window.portalTheme)window.portalTheme.apply({...window.portalTheme.current,font:next},true);document.body.dataset.portalFont=value;try{localStorage.setItem(key,value);}catch{}for(const select of document.querySelectorAll('[data-portal-font-picker]'))select.value=value;}
 function picker(host){if(host.querySelector('[data-portal-font-picker]'))return;const label=document.createElement('label');label.className='portal-font-control';const text=document.createElement('span');text.textContent=t('Шрифт');const select=document.createElement('select');select.dataset.portalFontPicker='true';select.setAttribute('aria-label',t('Шрифт інтерфейсу'));for(const [id,name]of options){const o=document.createElement('option');o.value=id;o.textContent=t(name);select.append(o);}select.value=window.portalTheme?.current.font||value;select.addEventListener('change',()=>apply(select.value));label.append(text,select);host.append(label);}
 apply(value);const entry=document.querySelector('#joinForm .theme-select-card');if(entry)picker(entry);
 const toolbar=document.querySelector('#font-settings');if(toolbar)picker(toolbar);
 const modal=document.querySelector('#modalBody');if(modal)new MutationObserver(()=>{if(modal.querySelector('#interfaceLanguage')&&!modal.querySelector('[data-portal-font-picker]'))picker(modal);}).observe(modal,{childList:true});
})();
