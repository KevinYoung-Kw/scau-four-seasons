// SPDX-License-Identifier: MIT
import {arc,contour,dot,halo,ink,paper,plate,ramp,sparkle,tau} from './ink'

export function speaker(){
  const c=paper(256)
  const g=c.createRadialGradient(128,128,0,128,128,128)
  ;['#415979','#172839','#0a1528','#51627a','#151e34','#203248','#0a182a'].forEach((v,i)=>g.addColorStop(i/6,v))
  dot(c,128,128,128,g)
  for(let j=0;j<32;j++)for(let i=0;i<31;i++){
    const x=9*i+4*(j%2),y=8*j
    dot(c,x,y+1.4,3.1,'#bfdada44');dot(c,x,y,3.1,'#010917')
  }
  return c.canvas
}
export function hardware(){
  const c=paper(256,256)
  c.fillStyle=ramp(c,0,0,0,256,'#0a2034','#112e40','#21374e')
  c.fillRect(0,0,256,256)
  for(let i=0;i<9;i++){
    plate(c,128,22+i*14,184,9,4,'#334b5b')
    plate(c,128,20+i*14,184,7,3,'#060d1b')
  }
  plate(c,128,196,207,80,12,'#cdcfd3')
  ink(c,126,181,'RPL – 01   /   TS 18',19,'#102338')
  for(let i=0;i<40;i++)plate(c,47+i*4.15,210,1+i%3,26,0,'#182c38')
  return c.canvas
}
export function lacquer(){
  const c=paper(256)
  c.fillStyle=ramp(c,0,0,0,256,'#ccdffd','#fffefa','#ebeffb','#ced9eb','#b8c0d4','#657292')
  c.fillRect(0,0,256,256)
  c.save();c.globalAlpha=.68
  for(let i=-1;i<=1;i+=2){
    c.save();c.translate(128,128);c.scale(i,1)
    contour(c,[103,-64,75,-88,38,-94],19,'#ffffff')
    contour(c,[101,43,115,26,119,4],8,'#fef6e4')
    contour(c,[77,57,85,40,86,31],5,'#c7e1ff')
    contour(c,[126,-14,119,-59],10,'#7da8c8')
    c.restore()
  }
  c.restore()
  halo(c,120,52,54,'#dfffff',.21);halo(c,58,130,26,'#7ef4fc',.16)
  return c.canvas
}
export function glowTexture(kind:'pool'|'shade'|'halo'){
  const c=paper(256)
  if(kind==='halo'){
    const g=c.createRadialGradient(128,128,0,128,128,128)
    for(const [i,v] of ['#58e7ff00','#58e7ff00','#58e7ff28','#e2ffffbf','#64fbff00'].entries())
      g.addColorStop([0,.55,.72,.795,1][i],v)
    dot(c,128,128,128,g)
  }else{
    c.shadowColor='#000';c.shadowBlur=19
    if(kind==='shade')plate(c,128,128,222,184,24,'#040912')
    else{
      c.scale(1,.7)
      halo(c,63,195,98,'#0dfff3');halo(c,193,195,98,'#ff9660')
    }
  }
  return c.canvas
}

import {sleeve,type Ink} from './ink'
import {songs,tunes,type Song} from '../../systems/rhythm/songs'

type Source=ImageBitmap|HTMLImageElement
export type Covers=Record<Song|'birds',HTMLCanvasElement>
export function jackets(source?:Source){
  const records={} as Covers
  for(const [i,k] of [...songs,'birds' as const].entries()){
    if(!source){records[k]=sleeve(k==='birds'?'lagoon':k,512);continue}
    // Exclude 3 pixels along each atlas seam so mip levels don't bleed.
    const w=source.width/2,h=source.height/2,ctx=paper(624)
    ctx.drawImage(source,(i%2)*w+3,Math.floor(i/2)*h+3,w-6,h-6,0,0,624,624)
    records[k]=ctx.canvas
  }
  return records
}
const pop=['#ff3854','#ff9520','#fff240','#33eea8','#0bcdfa','#a655fa']
function bars(c:Ink,x:number,y:number,w:number,h:number){
  for(let i=0;i<6;i++){
    c.fillStyle=pop[i]
    c.fillRect(x,y+i*h/6,w,Math.ceil(h/6+.5))
  }
}
function label(c:Ink,x:number,y:number,s:number){
  c.save();c.translate(x,y);c.scale(s,s);c.rotate(-.066)
  c.lineJoin='round';c.lineCap='round';c.textAlign='center';c.textBaseline='middle'
  c.font='900 italic 112px "Avenir Next",Arial,sans-serif'
  for(const [j,ch] of [...'RIPPLE!'].entries()){
    const px=(j-3)*71+(j===1?7:0)+(j===0?18:0),py=Math.sin(j*.83)*9
    c.save();c.translate(px,py);c.rotate(j===0?-.105:j===6?.125:0)
    for(const [w,k,dy] of [[31,'#292249',6],[25,'#fff',0],[9,'#20204e',0]] as const){
      c.lineWidth=w;c.strokeStyle=k;c.strokeText(ch,0,dy)
    }
    c.fillStyle=ramp(c,0,-40,0,35,'#fffde1',pop[[0,1,2,3,4,5,0][j]])
    c.fillText(ch,0,0)
    c.restore()
  }
  plate(c,0,65,318,45,24,'#171a41')
  ink(c,0,64,'星  湖  回  响',29,'#ffffff',900)
  c.restore()
}
export function marquee(art:Covers){
  const c=paper(1280,448)
  c.fillStyle=ramp(c,0,0,0,448,'#069def','#25daff','#cdfcff')
  c.fillRect(0,0,1280,448)
  for(let j=0;j<6;j++)arc(c,575,570,500-24*j,3.2,6.1,26,pop[j])
  for(let j=0;j<36;j++)sparkle(c,j*161%1280,34+j*41%370,7+j%3*5,'#fffffe')
  for(let i=0;i<12;i++)dot(c,10+i*111,431,75+25*Math.sin(i*3),'#fff')
  c.save()
  c.beginPath();c.arc(1010,228,244,0,tau);c.clip()
  c.drawImage(art.birds,744,-8,541,541)
  c.restore()
  label(c,429,206,1.33)
  plate(c,410,367,493,50,25,'#fff')
  ink(c,410,368,'C A M P U S    S O U N D   ★   C L U B',23,'#31214c',900)
  return c.canvas
}
export function carpet(){
  const c=paper(1800,554)
  c.fillStyle='#c4173a';c.fillRect(0,0,1800,554)
  for(let j=0;j<60;j++){
    const x=900+((j*61)%440-220),r1=3.07+j*.059
    c.beginPath();c.moveTo(x,520);c.lineTo(900+Math.cos(r1)*1200,520+Math.sin(r1)*1200)
    c.lineTo(900+Math.cos(r1+.023)*1200,520+Math.sin(r1+.023)*1200);c.fillStyle='#e62042';c.fill()
  }
  for(let j=0;j<6;j++)arc(c,900,-328,786-53*j,0,Math.PI,54,pop[j])
  for(let i=0;i<2;i++){
    const x=i?1371:429
    for(let j=-2;j<=2;j++)dot(c,x+j*61,310,64-6*j*j,'#fff7f9')
    ink(c,x,314,(i+1)+'P',96,'#272052',900,'center','italic')
  }
  for(let j=0;j<62;j++)sparkle(c,j*239%1764,47+j*107%456,6+j%4*6,'#fffbdc')
  label(c,900,249,1.32)
  c.setLineDash([6,5]);c.strokeStyle='#ffc6c7';c.lineWidth=2;c.strokeRect(10,10,1780,534)
  return c.canvas
}
export function surround(){
  const c=paper(960,1280)
  c.fillStyle=ramp(c,0,0,960,1340,'#cad9e5','#f6fbff','#fff','#e2edf3')
  c.fillRect(0,0,960,1280)
  for(let i=0;i<6;i++)arc(c,480,539,492+13*i,0,tau,14,pop[i])
  for(let i=0;i<4;i++)arc(c,480,539,442+i*12,0,tau,4,'#b0d4de')
  for(let j=0;j<40;j++){
    const x=j*173%918+12,y=j*113%1240+15
    if(Math.hypot(x-480,y-539)>590)sparkle(c,x,y,8+j%13,pop[j%6])
  }
  halo(c,298,21,231,'#ffffff',.9)
  // Smooth ambient occlusion around the drum, more shadow at its lip.
  for(let j=0;j<16;j++)arc(c,480,568,419+j*4,0,tau,18,'#0620460b')
  for(let i=0;i<5;i++)for(let x=0;x<2;x++)plate(c,90+x*778,1077+i*14,96,5,2,'#8aabbd')
  ink(c,476,1204,'R I P P L E     /     O C T A     S E R I E S',19,'#527690')
  return c.canvas
}
export function spine(){
  const c=paper(332,1504)
  c.fillStyle=ramp(c,0,0,332,0,'#9ab1c2','#eff4fc','#fff','#ebf5fa','#a9bed4');c.fillRect(0,0,332,1504)
  bars(c,0,0,332,126);label(c,167,153,.537)
  for(let i=0;i<2;i++){
    const x=i?230:102,k=i?'#fb435d':'#068dd7'
    plate(c,x,565,114,50,10,k);ink(c,x,565,(i+1)+'P',40,'white',900,'center','italic')
  }
  ink(c,166,769,'SELECT',28,'#132a4d',900)
  plate(c,166,982,241,329,22,'#17243a')
  plate(c,166,982,228,314,21,'#283c54')
  ink(c,166,861,'TOUCH',36,'white',900)
  for(let j=0;j<4;j++)arc(c,118,963,31+j*24,-.81,.81,10,'#65ffff')
  plate(c,166,1094,171,23,8,'#58ffb7')
  ink(c,166,1278,'FREE PLAY',38,'#172642',900)
  ink(c,166,1355,'校园畅玩',34,'#1b3871')
  return c.canvas
}
export function coin(){
  const c=paper(304,544)
  c.fillStyle=ramp(c,0,0,304,0,'#3d4856','#263246','#38425b');c.fillRect(0,0,304,544)
  ink(c,152,53,'CREDIT',38,'white',900)
  plate(c,152,152,232,109,12,'#080f23')
  ink(c,152,149,'FREE',59,'#ff5c47')
  plate(c,152,288,185,41,10,'#090d20');plate(c,152,274,188,9,5,'#84949a')
  ink(c,152,378,'▼',61,'#f4cb1d')
  ink(c,152,469,'RETURN',37,'#ebe8f1')
  return c.canvas
}
export function bassGrille(){
  const c=paper(1536,384)
  c.fillStyle=ramp(c,0,0,0,384,'#385062','#1d2535','#202f42','#172a3e');c.fillRect(0,0,1536,384)
  for(let i=0;i<2;i++){
    const x=386+i*764
    dot(c,x,184,174,'#0c1526');arc(c,x,184,147,0,tau,19,'#516273')
    dot(c,x,184,125,'#27364b');dot(c,x,184,69,'#0d1425')
    arc(c,x,184,129,0,tau,5,'#637691')
  }
  for(let j=0;j<47;j++)for(let i=0;i<169;i++){
    const x=10+i*9+(j%2)*4.5,y=7+j*8
    dot(c,x,y+1,3.46,'#516880')
    dot(c,x,y,3.27,'#040b17')
  }
  return c.canvas
}
export function hull(){
  const c=paper(464,1792)
  c.fillStyle=ramp(c,0,0,0,1792,'#0e192a','#344058','#172235','#131f31')
  c.fillRect(0,0,464,1792)
  for(let j=1;j<7;j++)arc(c,-483,1332,760+j*40,3.7,6.68,31,pop[j-1])
  for(let i=0;i<8;i++)for(let j=0;j<14;j++)dot(c,40+52*i,347+18*j,4,'#101b30')
  c.save();c.translate(229,830);c.rotate(-Math.PI/2)
  plate(c,0,6,918,296,97,'#111838ee')
  ink(c,0,-20,'RIPPLE!',203,'white',900,'center','italic')
  ink(c,0,117,'W U S H A N   /   R H Y T H M   C L U B',26,'#ffca32')
  c.restore()
  for(let j=0;j<5;j++)plate(c,122,1534+22*j,167,9,4,'#030d21')
  return c.canvas
}
export function dial(side:number){
  const c=paper(336)
  dot(c,168,168,168,'#ffda34')
  dot(c,168,168,151,'#1c2550');dot(c,168,168,140,'#fff')
  for(let i=0;i<6;i++)arc(c,168,168,124,.2+i*1.046,1.12+i*1.046,15,pop[i])
  ink(c,168,165,(side+1)+'P',113,'#212849',900,'center','italic')
  return c.canvas
}
export function songBanner(ctx:Ink,art:HTMLCanvasElement,id:Song,score?:number,progress=0){
  const {title,color}=tunes[id]
  ctx.drawImage(art,0,0,384,384)
  ctx.fillStyle=ramp(ctx,379,0,1180,0,'#081636','#192057','#281950')
  ctx.fillRect(384,0,768,384)
  for(let i=0;i<16;i++)sparkle(ctx,398+69*i%700,21+61*i%338,7+i%3*5,color+'66')
  bars(ctx,384,0,768,21)
  const titleSize=title.length>12?71:93
  ctx.save();ctx.lineWidth=18;ctx.strokeStyle='#1c123a'
  ink(ctx,758,99,title,titleSize,'white',900,'center','italic')
  ink(ctx,758,188,'BarkTunes',47,color,800)
  ink(ctx,758,278,score===undefined?'星  湖  回  响':String(score).padStart(6,'0'),74,'#fff680',900)
  ctx.restore()
  plate(ctx,764,351,652,10,5,'#627794')
  if(progress)plate(ctx,438+326*progress,351,652*progress,10,5,color)
}
