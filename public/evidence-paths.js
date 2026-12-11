/* Rectangular edge anchors and board-normalized paths; no image-dependent bounds. */
(()=>{
 const ports=o=>[{x:o.x+o.w/2,y:o.y,side:'top'},{x:o.x+o.w,y:o.y+o.h/2,side:'right'},{x:o.x+o.w/2,y:o.y+o.h,side:'bottom'},{x:o.x,y:o.y+o.h/2,side:'left'}];
 const normal={top:[0,-1],right:[1,0],bottom:[0,1],left:[-1,0]};
 function route(from,to,model='bezier'){
  const dx=(to.x+to.w/2)-(from.x+from.w/2),dy=(to.y+to.h/2)-(from.y+from.h/2),side=(dx,dy,o)=>Math.abs(dx/o.w)>Math.abs(dy/o.h)?dx>=0?'right':'left':dy>=0?'bottom':'top';
  const start=ports(from).find(p=>p.side===side(dx,dy,from)),end=ports(to).find(p=>p.side===side(-dx,-dy,to)),n=normal[start.side],m=normal[end.side],distance=Math.max(.03,Math.hypot(end.x-start.x,end.y-start.y)*.35),a={x:start.x+n[0]*distance,y:start.y+n[1]*distance},b={x:end.x+m[0]*distance,y:end.y+m[1]*distance};let d,center,fromDirection=n,toDirection=m;
  if(model==='straight'){d=`M${start.x} ${start.y}L${end.x} ${end.y}`;center={x:(start.x+end.x)/2,y:(start.y+end.y)/2};const length=Math.hypot(end.x-start.x,end.y-start.y)||1;fromDirection=[(end.x-start.x)/length,(end.y-start.y)/length];toDirection=fromDirection.map(v=>-v);}
  else if(model==='orthogonal'){
   const horizontal=['left','right'].includes(start.side),endHorizontal=['left','right'].includes(end.side),points=horizontal&&endHorizontal?[start,{x:(start.x+end.x)/2,y:start.y},{x:(start.x+end.x)/2,y:end.y},end]:!horizontal&&!endHorizontal?[start,{x:start.x,y:(start.y+end.y)/2},{x:end.x,y:(start.y+end.y)/2},end]:horizontal?[start,{x:end.x,y:start.y},end]:[start,{x:start.x,y:end.y},end];d=`M${start.x} ${start.y}`;
   for(let i=1;i<points.length-1;i++){const prev=points[i-1],p=points[i],next=points[i+1],l1=Math.hypot(p.x-prev.x,p.y-prev.y),l2=Math.hypot(next.x-p.x,next.y-p.y),r=Math.min(.025,l1/2,l2/2);if(!l1||!l2){d+=`L${p.x} ${p.y}`;continue;}const u={x:p.x-(p.x-prev.x)/l1*r,y:p.y-(p.y-prev.y)/l1*r},v={x:p.x+(next.x-p.x)/l2*r,y:p.y+(next.y-p.y)/l2*r};d+=`L${u.x} ${u.y}Q${p.x} ${p.y} ${v.x} ${v.y}`;}d+=`L${end.x} ${end.y}`;const lengths=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.y-points[i].y));let remaining=lengths.reduce((a,b)=>a+b,0)/2;center={x:start.x,y:start.y};for(let i=0;i<lengths.length;i++){if(remaining<=lengths[i]||i===lengths.length-1){const f=lengths[i]?remaining/lengths[i]:0;center={x:points[i].x+(points[i+1].x-points[i].x)*f,y:points[i].y+(points[i+1].y-points[i].y)*f};break;}remaining-=lengths[i];}
  }else{d=`M${start.x} ${start.y}C${a.x} ${a.y} ${b.x} ${b.y} ${end.x} ${end.y}`;center={x:(start.x+3*a.x+3*b.x+end.x)/8,y:(start.y+3*a.y+3*b.y+end.y)/8};}
  return {d,start,end,center,fromDirection,toDirection};
 }
 window.evidencePaths={route,ports};
})();
