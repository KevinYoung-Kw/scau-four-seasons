// SPDX-License-Identifier: MIT
// Canvas primitives and fallback illustrations while the local atlas streams.
// No font fetches, cross-origin images or artwork from commercial games.
import type {Song} from '../../systems/rhythm/songs'
export type Ink=CanvasRenderingContext2D
export const tau=Math.PI*2
export function paper(w:number,h=w){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  return c.getContext('2d')!
}
export function ink(c:Ink,x:number,y:number,str:string,size:number,color:string,weight=800,
    align:CanvasTextAlign='center',style=''){
  c.fillStyle=color
  c.font=style+' '+weight+' '+size+'px "Avenir Next","Helvetica Neue",Arial,"PingFang SC","Microsoft YaHei",sans-serif'
  c.textAlign=align;c.textBaseline='middle'
  c.fillText(str,x,y)
}
export function plate(c:Ink,x:number,y:number,w:number,h:number,r:number,color:string|CanvasGradient){
  c.beginPath();c.roundRect(x-w/2,y-h/2,w,h,r);c.fillStyle=color;c.fill()
}
export function dot(c:Ink,x:number,y:number,r:number,color:string|CanvasGradient){
  c.beginPath();c.arc(x,y,r,0,tau);c.fillStyle=color;c.fill()
}
export function arc(c:Ink,x:number,y:number,r:number,a:number,b:number,w:number,color:string|CanvasGradient){
  c.beginPath();c.arc(x,y,r,a,b);c.lineWidth=w;c.strokeStyle=color;c.stroke()
}
export function ramp(c:Ink,x:number,y:number,a:number,b:number,...colors:string[]){
  const g=c.createLinearGradient(x,y,a,b)
  colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s))
  return g
}
export function halo(c:Ink,x:number,y:number,r:number,color:string,alpha=.75){
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,color)
  g.addColorStop(1,color+(color.length===4?'0':'00'))
  c.save();c.globalAlpha*=alpha;c.globalCompositeOperation='lighter';dot(c,x,y,r,g);c.restore()
}
export function sparkle(c:Ink,x:number,y:number,r:number,col:string){
  c.save();c.translate(x,y);c.scale(r,r)
  c.fillStyle=col;c.fill(new Path2D('M0 -1 Q.1 -.1 .83 0 Q.1 .1 0 1 Q-.1 .1 -.83 0 Q-.1 -.1 0 -1'))
  c.restore()
}
export function contour(c:Ink,pts:number[],weight:number,col:string|CanvasGradient){
  c.beginPath();for(let i=0;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1])
  c.strokeStyle=col;c.lineWidth=weight;c.stroke()
}
const bird='M-116 -29 Q-34 -32 -3 9 Q43 -45 114 -53 Q35 -22 7 28 L-5 31 Q-50 -8 -116 -29'
function gull(c:Ink,x:number,y:number,size:number,rot:number){
  c.save();c.translate(x,y);c.rotate(rot);c.scale(size,size)
  c.fillStyle='#fffce1';c.fill(new Path2D(bird))
  c.fillStyle='#73e9ff';c.fill(new Path2D('M-81 -18 L-6 31 L-1 25 Q-29 3 -81 -18'));c.restore()
}
function flare(c:Ink,x:number,y:number,size:number,col:string,spacing=15){
  c.save();c.translate(x,y);c.beginPath();c.arc(0,0,size,0,tau);c.clip()
  c.fillStyle=col;c.fillRect(-size,-size,size*2,size)
  for(let i=0;i<size;i+=spacing)c.fillRect(-size,i,size*2,spacing*(1-i*.8/size))
  c.restore()
}
function waves(c:Ink,y:number,depth:number,k:number,fill:string|CanvasGradient){
  c.beginPath()
  for(let x=-410;x<=410;x+=4)c.lineTo(x,y+depth*(Math.sin(k+x*.009)+.55*Math.sin(k*3+x*.016)))
  c.lineTo(420,411);c.lineTo(-410,411);c.closePath()
  c.fillStyle=fill;c.fill()
}
function lake(c:Ink,night:boolean){
  const warm=night?'#ff719f':'#ffac70',aqua=night?'#ceadff':'#78ffe3'
  const bridge=night?'#442279':'#154776'
  halo(c,57,-140,248,warm,.63)
  flare(c,55,-138,109,'#fff3ba',10)
  for(const [x,y,r] of [[-173,-195,56],[178,-122,79],[-59,-89,50],[91,-214,80],[-295,-127,89]]){
    plate(c,x,y,r*2,4,4,'#fff8ed8c');plate(c,x+15,y+9,r*1.45,2,2,'#fff8ed80')
  }
  waves(c,-79,14,.2,night?'#a868bd':'#5ca6b2')
  waves(c,-61,15,2.6,night?'#6c43aa':'#2c7896')
  // Silhouette of the campus library and its reflection across the lake.
  for(const [x,y,w,h] of [[-107,-91,127,48],[-108,-119,44,13],[-36,-80,71,31],[-180,-79,64,38],
    [-242,-70,93,24],[216,-66,65,58],[278,-80,33,32],[315,-63,55,60]]){
    plate(c,x,y,w,h,1,bridge)
    for(let i=0;i<Math.floor(w/9);i++)plate(c,x-w/2+5+i*9,y-3,3,h*.42,0,i%5===3?warm:aqua+'9c')
    plate(c,x,y-h/2,w+7,3,0,'#ffe3b0')
  }
  waves(c,-45,5,4,ramp(c,0,-48,0,288,night?'#b692ed':'#4aefce',night?'#352576':'#087389','#142653'))
  for(let i=0;i<112;i++){
    const z=(i*.382)%1,x=((i*.731)%1-.5)*664
    plate(c,x,-38+196*z,17+93*((i*.193)%1),1+3*z,2,(Math.abs(x)<93?'#fff3be':'#93ffff')+(i%4?'66':'af'))
  }
  // Bridge arches cut into the skyline rather than compositing a photograph.
  c.fillStyle=night?'#231356':'#10365d'
  c.fill(new Path2D('M-410 28 Q-340 48 -224 18 Q-182 -13 -85 3 Q40 18 228 -30 L420 -24 L420 89 L231 57 Q141 -53 77 60 L51 65 Q-22 -25 -82 68 L-114 70 Q-153 22 -217 80 L-410 110Z'))
  contour(c,[-290,39,-206,8,-139,-1,-48,6,87,-3,224,-33,351,-28],3,'#ffe1ae')
  waves(c,110,22,1.5,night?'#593798':'#0a8390')
  waves(c,127,30,1.5,aqua)
  waves(c,134,30,1.5,night?'#38285e':'#163460')
  for(let i=0;i<9;i++)gull(c,-68+Math.sin(i)*135,-227+i*12,.047+i*.007,i*.36-.9)
  gull(c,-16,-102,.69,-.12);gull(c,85,-69,.225,.22)
  if(night){
    c.save();c.translate(48,-153);c.rotate(-.36)
    for(const r of [117,137,142]){
      c.beginPath();c.ellipse(0,0,r+34,r*.36,0,0,tau)
      c.strokeStyle=r===137?'#ffb4ab':'#ffe5ab8c';c.lineWidth=r===137?3:1;c.stroke()
    }
    dot(c,163,9,10,'#79fcff')
    c.restore()
  }
}
function blossom(c:Ink){
  for(const [x,y,r,rot] of [[-175,-145,101,.3],[173,-112,91,-.27],[3,-189,111,-.75],[-262,-48,52,.7],[258,-186,49,.14],[-50,3,99,.82]]){
    c.save();c.translate(x,y);c.rotate(rot);c.scale(r/100,r/100)
    for(let i=0;i<5;i++){
      c.rotate(tau/5)
      c.fillStyle=ramp(c,0,-108,0,-6,'#ffe8b2','#ff7a59','#dc254e')
      c.fill(new Path2D('M 0 8 Q-55 -64 -21 -98 Q-2 -113 13 -105 Q57 -78 0 8'))
      contour(c,[0,0,5,-67],2,'#ffeca4')
    }
    dot(c,0,0,27,'#ffca45')
    for(let i=0;i<16;i++){c.rotate(tau/16);dot(c,0,26+Math.sin(5*i)*11,3,'#63305c')}
    c.restore()
  }
  for(let i=0;i<15;i++){
    const x=Math.sin(27*i)*278,y=-60-157*Math.cos(4*i),r=5+i%7*3
    dot(c,x,y,r,'#fffbde3a');arc(c,x,y,r,2.5,5.2,2,'#fff1ce')
  }
  waves(c,75,37,.8,'#f35358');waves(c,85,36,.8,'#ffcca3');waves(c,97,35,.8,'#722451')
}
export function sleeve(id:Song,res=840){
  const c=paper(res),night=id==='orbit'
  c.translate(res/2,res/2);c.scale(res/760,res/760)
  c.fillStyle=ramp(c,0,-380,0,122,...(night?['#171042','#673cac','#fb8ca4']:
    id==='lagoon'?['#105da9','#0ad3dd','#ffebc1']:['#ff515a','#ff9c63','#4affd1']))
  c.fillRect(-380,-380,760,760)
  if(id==='soda')blossom(c);else lake(c,night)
  for(let i=0;i<35;i++)sparkle(c,Math.sin(i*71)*328,-150+Math.sin(i*28)*177,i%6===1?13:5,'#fffdeb')
  c.fillStyle=ramp(c,0,-92,0,302,'#03133000',night?'#160f47e8':id==='soda'?'#541942ee':'#022747e6','#071631')
  c.fillRect(-380,-92,760,480)
  return c.canvas
}
