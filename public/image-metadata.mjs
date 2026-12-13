// Bounded container checks shared by browser upload and Worker. Pixel decoding stays in the browser.
export const IMAGE_LIMITS={source:{bytes:33554432,pixels:64000000,side:20000},preview:{bytes:1048576,pixels:4194304,side:2048},tile:{bytes:2097152,pixels:1048576,side:1024}};
export function imageMetadata(prefix,type,total,tail){
 const b=new Uint8Array(prefix),v=new DataView(b.buffer,b.byteOffset,b.byteLength),end=new Uint8Array(tail||prefix);let width=0,height=0;
 const tag=(start,n)=>String.fromCharCode(...b.slice(start,start+n));
 if(type==='image/png'&&b.length>=33&&[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x)&&v.getUint32(8)===13&&tag(12,4)==='IHDR'){
  width=v.getUint32(16);height=v.getUint32(20);
  const footer=Array.from(end.slice(-12));if(footer.join(',')!=='0,0,0,0,73,69,78,68,174,66,96,130')throw Error('Пошкоджений або незавершений PNG.');
  if(![0,2,3,4,6].includes(b[25])||![1,2,4,8,16].includes(b[24]))throw Error('Непідтримуваний PNG.');
  let at=8,found=false,steps=0;while(at+12<=b.length&&steps++<4096){const length=v.getUint32(at);if(at+length+12>total)throw Error('Пошкоджена структура PNG.');if(tag(at+4,4)==='IDAT'){if(!length)throw Error('Порожні дані PNG.');found=true;break;}at+=length+12;}if(!found)throw Error('Завеликий або пошкоджений заголовок PNG.');
 }else if(type==='image/jpeg'&&b[0]===255&&b[1]===216){
  if(end[end.length-2]!==255||end[end.length-1]!==217)throw Error('Пошкоджений або незавершений JPEG.');
  for(let at=2,steps=0;at+9<b.length&&steps++<4096;){if(b[at]!==255)break;const marker=b[at+1];if(marker===218||marker===217)break;if(marker===216||marker===1||marker>=208&&marker<=215){at+=2;continue;}const len=v.getUint16(at+2);if(len<2||at+len+2>total)throw Error('Пошкоджений JPEG.');if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){height=v.getUint16(at+5);width=v.getUint16(at+7);break;}at+=len+2;}
 }else if(type==='image/webp'&&b.length>=30&&tag(0,4)==='RIFF'&&tag(8,4)==='WEBP'){
  if(v.getUint32(4,true)+8!==total||v.getUint32(16,true)+20>total)throw Error('Пошкоджений або незавершений WebP.');
  const kind=tag(12,4);if(kind==='VP8X'){width=1+b[24]+(b[25]<<8)+(b[26]<<16);height=1+b[27]+(b[28]<<8)+(b[29]<<16);}
  else if(kind==='VP8 '&&b[23]===157&&b[24]===1&&b[25]===42){width=v.getUint16(26,true)&16383;height=v.getUint16(28,true)&16383;}
  else if(kind==='VP8L'&&b[20]===47){const n=v.getUint32(21,true);width=1+(n&16383);height=1+((n>>>14)&16383);}
 }
 if(!width||!height)throw Error('Обери непошкоджений PNG, JPEG або WebP.');return {width,height,aspect_ratio:width/height};
}
export function checkImageLimits(size,width,height,kind='source'){
 const limit=IMAGE_LIMITS[kind];if(!limit||!Number.isSafeInteger(size)||size<1||size>limit.bytes||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>limit.side||height>limit.side||width*height>limit.pixels)throw Error('Зображення перевищує обмеження розміру або кількості пікселів.');
}
