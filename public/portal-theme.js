/* Loaded synchronously in <head>: one palette for every route, before first paint. */
(()=>{
 const presets=[
 ['arkham','Аркхемське Золото','#121714','#1E2822','#E5B85C'],
 ['neon','Оксамитовий Неон','#17181D','#292D35','#FF3EA5'],
 ['cosmic','Космічна Туманність','#141426','#24213C','#B49AFF'],
 ['cobalt','Кобальтова Безодня','#121C30','#223451','#9FCBFF'],
 ['teal','Бірюзова Безодня','#101C21','#20383E','#36D3BD'],
 ['crimson','Кривавий Ритуал','#161214','#282024','#EF6571'],
 ['orange','Опівнічний Помаранч','#14181F','#253043','#FF9A4D'],
 ['forest','Лісовий Мох','#141E18','#27382C','#AFC394'],
 ['rose','Трояндовий Серпанок','#241B24','#382B38','#DBA5C0'],
 ['amber','Бурштиновий Ліхтар','#211B16','#352C24','#D5AD7E']
 ].map(([id,name,background,surface,accent])=>({id,name,background,surface,accent}));
 const patterns=[['mythos-runes','Древні руни та печатки'],['mythos-tentacles','Щупальця з безодні'],['mythos-depths','Морська безодня Р’льєха'],['grid','Креслярська сітка / Точки'],['none','Без візерунка']];
 const fonts=[['classic','Класичний'],['irpin','Irpin Type'],['neucha','Neucha'],['balsamiq','Balsamiq Sans'],['didact','Didact Gothic'],['jura','Jura'],['bellota','Bellota']];
 const read=k=>{try{return localStorage.getItem(k);}catch{return null;}},write=(k,v)=>{try{v===null?localStorage.removeItem(k):localStorage.setItem(k,v);}catch{}};
 const valid=v=>/^#[0-9a-f]{6}$/i.test(v||''),rgb=h=>h.slice(1).match(/../g).map(x=>parseInt(x,16));
 const mix=(a,b,t)=>'#'+rgb(a).map((v,i)=>Math.round(v*(1-t)+rgb(b)[i]*t).toString(16).padStart(2,'0')).join('');
 const ink=h=>rgb(h).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)>.179?'#101613':'#F4F1E7';
 const legacy={night:'arkham',sand:'amber',sky:'teal',blue:'cobalt',walnut:'amber'};
 function load(){let custom=null;try{const c=JSON.parse(read('cth-portal-colors'));if(c&&['background','surface','accent'].every(k=>valid(c[k])))custom=c;}catch{}
  const old=read('cth-palette'),preset=presets.some(p=>p.id===old)?old:legacy[old]||'arkham',storedPattern=read('cth-theme');
  return {preset,custom,pattern:patterns.some(([id])=>id===storedPattern)?storedPattern:storedPattern?'none':'grid',font:fonts.some(([id])=>id===read('cth-portal-font'))?read('cth-portal-font'):'classic',motion:read('cth-live-background')!=='off'};
 }
 function colors(settings){return settings.custom||presets.find(p=>p.id===settings.preset)||presets[0];}
 function variables(c){const text=ink(c.surface),base=ink(c.background);return {'--bg-main':c.background,'--bg-card':c.surface,'--accent':c.accent,'--text-primary':text,'--text-muted':mix(c.surface,text,.68),'--border-subtle':mix(c.surface,text,.16),'--bg-elevated':mix(c.surface,text,.045),'--accent-ink':ink(c.accent),'--base-ink':base,'--bg':c.background,'--panel':c.surface,'--panel2':mix(c.surface,text,.045),'--gold':c.accent,'--gold2':mix(c.accent,text,.2),'--ink':text,'--muted':mix(c.surface,text,.68),'--line':mix(c.surface,text,.16),'--surface-dark':c.background,'--surface-light':mix(c.background,c.surface,.6),'--wash-light':mix(c.background,c.surface,.6)+'bb','--wash-dark':c.background+'dd'};}
 function style(host,settings){for(const [key,value]of Object.entries(variables(colors(settings))))host.style.setProperty(key,value);host.dataset.theme=settings.pattern;host.dataset.palette=settings.preset;host.dataset.liveBackground=settings.motion?'on':'off';host.dataset.portalFont=settings.font;if(settings.custom)host.dataset.customColors='true';else delete host.dataset.customColors;const family={classic:"Georgia,'Times New Roman',serif",irpin:"PortalIrpin,Georgia,serif",neucha:"PortalNeucha,'Segoe UI',sans-serif",balsamiq:"PortalBalsamiq,'Segoe UI',sans-serif",didact:"PortalDidact,'Segoe UI',sans-serif",jura:"PortalJura,'Segoe UI',sans-serif",bellota:"PortalBellota,'Segoe UI',sans-serif"}[settings.font];host.style.setProperty('--portal-body-font',family);host.style.setProperty('--portal-heading-font',family);}
 let current=load();
 function apply(settings=current,persist=false){current=settings;style(document.documentElement,current);if(document.body)style(document.body,current);if(persist){write('cth-palette',current.preset);write('cth-theme',current.pattern);write('cth-portal-colors',current.custom?JSON.stringify(current.custom):null);write('cth-portal-font',current.font);write('cth-live-background',current.motion?'on':'off');}return current;}
 window.portalTheme={presets,patterns,fonts,load,colors,variables,style,apply,get current(){return current;}};
 apply();document.addEventListener('DOMContentLoaded',()=>apply());window.addEventListener('storage',e=>{if(e.key===null||['cth-palette','cth-theme','cth-portal-colors','cth-portal-font','cth-live-background'].includes(e.key))apply(load());});
})();
