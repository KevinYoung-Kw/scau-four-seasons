// SPDX-License-Identifier: MIT
import type {Vec} from '../../src/content/schema'
import type {World} from '../../src/kernel/world'
import type {View} from '../../src/view/scene'
import type {Round} from './match'
import type {Drop,Network} from './lanes'
import {availability,inGarage,times,type Port} from './rules'
import {clamp,plane} from '../../src/kernel/math'

export const arenaBounds=[78,452,132,132]
const court='<g stroke="#a0baa3" stroke-width=".42" fill="none"><rect x="139" y="537" width="34" height="19"/><path d="M156 537v19 M139 543h6v7h-6 M173 543h-6v7h6"/><circle cx="156" cy="546.5" r="3.8"/></g>'
const streets='<path d="M75 472H212M107 449v29m64-29v33M89 461l45 1 9-12m36 5h38M75 496h53m68 0h25M88 500v65m118-82v105M86 576h129" stroke="#607c70" stroke-width="4" fill="none"/>'
const ramp='<path d="M167.45 490V523" stroke="#b9c5a4" stroke-width="5"/><path d="M167.45 490V522" stroke="#537565" stroke-width=".65" stroke-dasharray="1.7 1.5"/><path d="M165.8 496l1.65 2 1.65-2" stroke="#233a31" fill="none"/><path d="M159.6 499v13" stroke="#bfceb6" stroke-width="2.6" stroke-dasharray="1 .25"/>'
const hall='<path fill="#466c5e" stroke="#89a590" stroke-width=".5" d="M115 514L129 501h26v12h17v-11h12l12 13v43l-13 12H121l-9-15z"/><path d="M146.5 491v42" stroke="#d7d4ac" stroke-width="4.2"/><path fill="#678a79" d="M124 514h16v13h-16zm30 1h22v12h-22zm-34 16h16v27h-16zm57 0h11v27h-11zm-38-1h34v30h-34z"/>'+court
const parking='<rect x="88" y="492" width="110.5" height="85" fill="#304c51" stroke="#9abbb1" stroke-width=".5"/>'+
  [495.65,510.25,516.25,530.65,536.65,551.05,557.05,573.85].map(z=>'<path stroke="#50706f" stroke-width="5.6" stroke-dasharray="2.54 .31" d="M90 '+z+'H195"/>').join('')
const marker=(p:Vec,r:number)=>' cx="'+p[0]+'" cy="'+p[2]+'" r="'+r+'"'

type Layer='campus'|'near'|'lower'
export type Target={p:Vec;title:string;code?:string;vehicle?:string}
type Mode={round?:Round;drop?:Drop;layer?:Layer;pin?:Target;mini?:boolean;poster?:boolean}
type Overview=NonNullable<Awaited<ReturnType<NonNullable<View['transit']>['overview']>>>
const text=(x:number,z:number,t:string,size:number,color='#e7f3db')=>
  '<text x="'+x+'" y="'+z+'" text-anchor="middle" fill="'+color+'" font-size="'+size+'" font-weight="700" paint-order="stroke" stroke="#0c2e2a" stroke-width="'+size*.21+'" stroke-linejoin="round">'+t+'</text>'
function path(points:Vec[],color:string,width:number,dash=''){
  return '<path d="M'+points.map(p=>p[0]+','+p[2]).join('L')+'" stroke="'+color+'" stroke-width="'+width+
    '" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="'+dash+'"/>'
}
function tag(at:Vec,size:number,color:string){
  return '<circle'+marker(at,size)+' fill="'+color+'" stroke="#0e2923" stroke-width="'+size*.22+'"/>'
}
export class CampusChart{
  private image=''
  private done=false
  private route?:{pin:Target;start:number;path:Vec[]}
  constructor(private w:World,private net:Network,view:View,refresh:()=>void){
    const paint=(photo?:Overview)=>{
      if(this.done)return
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!
      const [x,z,width,height]=net.data.area
      canvas.width=width;canvas.height=height
      ctx.translate(-x,-z)
      ctx.fillStyle='#1e3c35';ctx.fillRect(x,z,width,height)
      const data=w.space.navigation.outdoor!.roads.meta
      function polygon(points:number[][],colour:string,edge?:string){
        ctx.beginPath()
        for(const [u,v] of points)ctx.lineTo(u,v)
        ctx.closePath();ctx.fillStyle=colour;ctx.fill()
        if(edge){ctx.lineWidth=4;ctx.strokeStyle=edge;ctx.stroke()}
      }
      for(const line of data.boundary)polygon(line,'#3d6353','#83a58a')
      if(photo){
        const [u,v,U,V]=photo.bounds
        ctx.globalAlpha=.68
        ctx.drawImage(photo.colour.image as ImageBitmap,u,v,U-u,V-v)
        ctx.globalAlpha=1
        ctx.fillStyle='#032d2b3b';ctx.fillRect(x,z,width,height)
      }
      for(const line of data.water)polygon(line,'#246585','#7eb3b7')
      for(const line of data.plazas)polygon(line,'#b4b4986b')
      for(const line of data.sport)polygon(line,'#be815496','#e0ab70a6')
      ctx.lineJoin=ctx.lineCap='round'
      for(const [,,span,kind,points] of data.roads){
        const walk=['steps','path','footway'].includes(kind)
        ctx.strokeStyle=walk?'#d3e3ae88':'#eee6bcb5'
        ctx.lineWidth=walk?Math.max(span,2):Math.max(span,4)
        ctx.beginPath()
        for(const [u,v] of points)ctx.lineTo(u,v)
        ctx.stroke()
      }
      ctx.lineWidth=1.65;ctx.strokeStyle='#def3de3d'
      for(let u=x;u<=x+width;u+=200){ctx.beginPath();ctx.moveTo(u,z);ctx.lineTo(u,z+height);ctx.stroke()}
      for(let v=z;v<=z+height;v+=200){ctx.beginPath();ctx.moveTo(x,v);ctx.lineTo(x+width,v);ctx.stroke()}
      canvas.toBlob(blob=>{
        if(!blob||this.done)return
        if(this.image)URL.revokeObjectURL(this.image)
        this.image=URL.createObjectURL(blob)
        refresh()
      },'image/webp',.9)
    }
    if(view.transit)void view.transit.overview().then(paint,()=>paint())
    else paint()
  }
  dispose(){
    this.done=true
    if(this.image)URL.revokeObjectURL(this.image)
  }
  directions(pin:Target,p:Vec){
    const net=this.net,from=net.closest(p)
    if(this.route?.pin===pin&&this.route.start===from)return this.route.path
    const goal=net.closest(pin.p)
    const path=[net.points[from],...net.route(from,goal).map(i=>net.points[i]),pin.p]
    this.route={pin,start:from,path}
    return path
  }
  draw({round:m,drop,layer='campus',pin,mini=false,poster=false}:Mode){
    const p=m?.you.p,r=m?.ring,[x,z,width,height]=this.net.data.area
    const air=!!m&&(m.waiting||m.airborne)
    const below=layer==='lower',local=mini||layer==='near',focus=p??drop?.p
    const span=air?m.waiting?1400:Math.max(200,m.altitude*3.4):mini?m?.w.actor.riding?252:126:395
    const box=below&&!mini?arenaBounds:local&&focus?[
      clamp(focus[0]-span/2,x,x+width-span),clamp(focus[2]-span/2,z,z+height-span),span,span
    ]:this.net.data.area
    const common=box[2]/(mini?171:poster?510:730)
    const large=!local&&!below
    const on=(point:Vec,pad=0)=>point[0]>box[0]-pad&&point[2]>box[1]-pad&&point[0]<box[0]+box[2]+pad&&point[2]<box[1]+box[3]+pad
    let base='<rect x="'+box[0]+'" y="'+box[1]+'" width="'+box[2]+'" height="'+box[3]+'" fill="#183f34"/>'
    if(this.image&&!below)base+='<image x="'+x+'" y="'+z+'" width="'+width+'" height="'+height+'" href="'+this.image+'" preserveAspectRatio="none"/>'
    if(below)base+=streets+parking+ramp+text(125,540,'体育馆地下车库',4.7)
    else if(local&&on([147,0,520],75))base+=hall+ramp
    if(!large&&on([147,0,492],70)){
      base+=text(142,480,'北广场',4.2)+text(178,503,'坡道',3.3)+text(156,496,'楼梯',3)
      if(!below)base+=text(145,520,'北门厅',3.1)+text(156,565,'主球场',4)
    }
    if(m&&r&&p){
      const ringEdge='M'+(r.p[0]-r.r)+' '+r.p[2]+'a'+r.r+' '+r.r+' 0 1 0 '+(r.r*2)+' 0a'+r.r+' '+r.r+' 0 1 0 '+(-2*r.r)+' 0'
      base+='<path d="M-5000 -5000h10000v10000h-10000z '+ringEdge+'" fill="#5674ed" fill-opacity=".36" fill-rule="evenodd"/>'+
        '<circle'+marker(r.p,r.r)+' stroke="#80cbff" stroke-width="'+common*2+'" fill="none"/>'+
        '<circle'+marker(r.next,Math.max(.65,r.target))+' stroke="#fcffe9" stroke-dasharray="'+common*5+' '+common*2+'" stroke-width="'+common*1.48+'" fill="none"/>'
      if(air)base+=path([m.line.from,m.line.to],'#fbd68a',2*common,common*7+' '+common*4)
      if(pin&&!air){
        const course=this.directions(pin,p)
        base+=path([p,...course],'#ffe07f',common*2.4)
        base+='<circle'+marker(pin.p,common*14)+' fill="none" stroke="#ffec8b" stroke-width="'+common*2+'"/>'
      }
      for(const c of m.boxes){
        if(!on(c.p)||below!==inGarage(c.p)||!Object.keys(c.items).length||large&&plane(c.p,p)>440)continue
        const color=c.loot?'#aecbff':'#ffbf68'
        base+=tag(c.p,common*(large?3.4:4.2),color)
      }
      if((local||below)&&!air)for(const ride of this.w.rides){
        if(!m.rideable(ride))continue
        const at=this.w.position(ride.id)
        if(!on(at)||below!==inGarage(at))continue
        const half=common*(mini?2.8:below?4:6)
        const click=mini?'':' data-bag="vehicle:'+encodeURIComponent(ride.id)+'"'
        base+='<rect'+click+' x="'+(at[0]-half)+'" y="'+(at[2]-half)+'" width="'+half*2+'" height="'+half*2+'" rx="'+common+'" fill="#8de4ff" stroke="#162f32" stroke-width="'+common+'"/>'
      }
      if(!air)for(const e of m.ports){
        if(!on(e.p)||below!==e.permit)continue
        const state=availability(e,m.age,!!m.items.permit)
        if(state==='closed'&&mini)continue
        const tone=state==='closed'?'#80938b':state==='open'?'#8df6bc':'#ffcf7e'
        base+='<g data-bag="pin:'+e.code+'">'+tag(e.p,common*10,tone)+
          '<text x="'+e.p[0]+'" y="'+(e.p[2]+common*4)+'" text-anchor="middle" font-size="'+common*12+'" font-weight="900" fill="#11302b">'+e.code+'</text></g>'
      }
    }
    if(large){
      const districts=this.w.space.navigation.outdoor!.roads.meta.districts
      for(const [id,name,u,v] of districts){
        const move=id==='taishan'?[0,123]:id==='qilin_south'?[-230,-100]:id==='qilin_north'?[121,-8]:
          id==='center'?[0,-10]:id==='huashan'?[0,-60]:id==='south'?[-110,-68]:[0,0]
        base+=text(u+move[0],v+move[1],name,common*(poster?13.5:14))
      }
      base+=text(155,648,'体育馆',common*13)
      base+=text(x+width-120,z+146,'N',common*14,'#fff6c3')+path([[x+width-120,0,z+251],[x+width-120,0,z+180]],'#fff6c3',common*3)
      base+=path([[x+108,0,z+height-100],[x+608,0,z+height-100]],'#eaffd8',common*3)+text(x+358,z+height-134,'500 m',common*11)
    }
    if(!m&&!below)for(const d of this.net.drops){
      if(!on(d.p))continue
      base+='<g data-bag="drop:'+d.key+'"><title>'+d.label+'</title>'+tag(d.p,common*7,d.key===drop?.key?'#ffcb59':'#d3fac0')+'</g>'
    }
    const special=m?air?m.drop.p:pin?.p:drop?.p
    if(special&&on(special)&&!below){
      const [u,,v]=special
      base+='<g pointer-events="none" transform="translate('+u+' '+v+') scale('+common+')"><circle r="16" fill="#ffd15f33" stroke="#ffdd74" stroke-width="2"/><path d="M0 -6 L-10 -24 A11 11 0 1 1 10 -24Z" fill="#ffdc6e" stroke="#312a19" stroke-width="2"/><circle cy="-28" r="4" fill="#473d28"/></g>'
    }
    if(p&&m&&on(p)){
      const angle=-(m.waiting?m.line.yaw:m.w.actor.yaw)*180/Math.PI
      base+='<g transform="translate('+p[0]+' '+p[2]+') rotate('+angle+') scale('+common+')"><path d="M0 0l-19-38h38z" fill="#fff8ac" opacity=".22"/><path d="M0 -11L7 8 0 5 -7 8Z" fill="#fffdd1" stroke="#142822" stroke-width="2"/></g>'
    }
    return '<svg class="wo-map" viewBox="'+box.join(' ')+'" role="img" aria-label="'+(below?'体育馆地库':large?'全校战术地图':'周边路网')+'">'+base+'</svg>'
  }
}

export function departures(ports:Port[],m?:Round,pin?:Target){
  return [...ports].sort((a,b)=>m?plane(m.you.p,a.p)-plane(m.you.p,b.p):0).map(e=>
    '<button class="wo-stop'+(e===pin?' chosen':'')+'" data-bag="pin:'+e.code+'"><strong>'+e.code+'</strong><span><b>'+e.title+'</b><small>'+
    (m?m.portHint(e):times(e.opens)+' – '+times(e.closes)+(e.permit?'　凭券':''))+'</small></span><em>'+(m?Math.round(plane(m.you.p,e.p))+' m':e.seconds+' 秒')+'</em></button>').join('')
}
