// SPDX-License-Identifier: MIT
import {ico,esc,distance} from '../ui/icons'
import {dist} from '../kernel/math'
import type {Vec} from '../content/schema'
import {venues,stops,capacity,enrollment} from './venues'
import {RATE,type RoomFrame,type RoomActor} from './types'
import {btn,fill,pictogram,seal} from './labels'

export const who=(f:RoomFrame,id?:string)=>esc(f.actors.find(a=>a.id===id)?.name??'同学')

export function friends(f:RoomFrame,id:string,p:Vec){
 const rows=f.actors.filter(a=>!a.bot)
 return rows.map(a=>{
   const lost=f.missing?.includes(a.id)
   const host=a.id===f.lobby?.owner
   const state=lost?'重连中':a.team!=null?'比赛中':a.id===id?'在线':
     a.mode==='ride'?'骑行中':a.mode==='swim'?'游泳中':dist(a.p,p)<5?'在身旁':distance(dist(a.p,p))
   return '<div class="wl-person'+(lost?' wl-away':'')+'">'+seal(a.name)+'<strong>'+esc(a.name)+'</strong>'+
    (a.id===id?'<small>我</small>':'')+(host?'<span class="wl-owner" aria-label="房主">'+ico('crown')+'</span>':'')+
    '<small>'+state+'</small></div>'
 }).join('')
}

/** The field clock is authoritative for both the room sheet and a passing invitation. */
export function remaining(f:RoomFrame){
 const o=f.offer
 return o?Math.max(0,Math.ceil(((o.lockAt??o.ends)-f.tick)/RATE)):0
}
export function gathering(f:RoomFrame,id:string){
 const o=f.offer,g=f.game
 if(g)return '<div class="wl-op">'+pictogram(g.sport)+'<div><strong>'+venues[g.sport].title+'</strong><small>'+
  (g.phase==='over'?'终场':'比赛中')+'　'+g.score.join(' : ')+'</small></div>'+btn('watch','观战','wl-primary')+'</div>'
 if(!o)return ''
 const players=enrollment(o),joined=players.includes(id),seats=players.length,size=capacity(o)
 const until='<time class="wl-seconds"></time>'
 const open=seats<size&&remaining(f)>0
 const title=o.sport==='badminton'?(o.format==='doubles'?'羽毛球双打':o.format==='practice'?'羽毛球陪练':'羽毛球单打'):
   o.format==='together'?'五人制 · 同队':o.format==='practice'?'五人制 · 练习':'五人制 · 对阵'
 const line=joined?(o.lockAt&&open?seats+' 人已到 · '+until+' 秒后开场':
    o.guest||o.format==='practice'?(o.ready.includes(id)?'等同伴到场':'正在前往球场'):'等朋友应约 · '+until+' 秒'):
   open?who(f,o.host)+' 邀你去'+(o.sport==='football'?'六一运动场':'体育馆四楼')+' · '+until+' 秒':'场上已满，稍后可以观战'
 const actions=joined?btn('cancel','取消'):open?btn('accept','赴约','wl-primary')+btn('decline','稍后'):''
 return '<div class="wl-op">'+pictogram(o.sport)+'<div><strong>'+title+'</strong><small>'+line+'</small></div>'+actions+'</div>'
}
/** Update only the seconds, even while a finger is holding an action. */
export function presentGathering(el:HTMLElement,f:RoomFrame,id:string){
 const html=gathering(f,id)
 fill(el,html)
 if(html&&f.offer){
   const clock=el.querySelector('time')
   const value=String(remaining(f))
   if(clock&&clock.textContent!==value)clock.textContent=value
 }
 return !!html
}
export function handoff(f:RoomFrame,id:string,p:Vec){
 const a=f.parcel
 const at=(point:Vec,r=4)=>Math.abs(p[1]-point[1])<1.9&&dist(p,point)<=r
 if(!a)return at(stops.west.point)?'take':undefined
 if(a.delivered)return
 if(a.holder===id){
   if(a.accepted)return at(stops.steps.point)?'deliver':undefined
   if(f.actors.some(v=>v.id!==id&&!v.bot&&v.team==null&&at(v.p,3)))return a.offerUntil?'waiting':'offer'
 }else if(a.offerUntil&&f.actors.some(v=>v.id===a.holder&&at(v.p,3)))return 'receive'
}
export function parcelUI(f:RoomFrame,id:string,p:Vec){
 const a=f.parcel,local=handoff(f,id,p)
 let label='',action=''
 if(a?.delivered){label='阿禾收到饭了，趁热！'}
 else if(!a){
   action=local==='take'?btn('take','接过饭袋','wl-primary'):btn('west','去西园','wl-secondary')
 }else if(a.holder===id){
    if(!a.accepted){
      const near=local==='offer'||local==='waiting'
      label=a.offerUntil?'等身边的朋友接过饭袋':near?'把饭递给身边的朋友':'和朋友碰头，交给对方跑下一段'
      action=near&&!a.offerUntil?btn('offer','递饭袋','wl-primary'):''
    }else{
      const near=local==='deliver'
      label=near?'阿禾就在台阶旁边':'送到体育馆门口，交给阿禾'
      action=near?btn('deliver','交给阿禾','wl-primary'):btn('steps','去体育馆','wl-secondary')
    }
    action+=btn('return','退回')
 }else if(local==='receive'){
   label=who(f,a.holder)+' 正把饭递给你';action=btn('receive','接过来','wl-primary')
 }else{
   label=who(f,a.holder)+(a.accepted?' 正往体育馆送饭':' 拿着饭，去找同伴碰头')
   if(!a.accepted&&dist(p,stops.west.point)>4)action=btn('west','去西园')
 }
 return '<div class="wl-op">'+pictogram('parcel')+'<div>'+(a?'<strong>'+label+'</strong>':'<strong>顺路捎个饭</strong><small>西园 → 体育馆 · 双人接力</small>')+'</div>'+action+'</div>'
}
export function radar(canvas:HTMLCanvasElement,f:RoomFrame,me:RoomActor){
 const ctx=canvas.getContext('2d')
 if(!ctx||!f.game)return
 const s=me.team===0?1:-1
 const xy=(p:Vec)=>[114+s*(p[0]+284.728)*3,169+s*(p[2]+626.657)*3]
 ctx.clearRect(0,0,228,338);ctx.strokeStyle='#d2e8d19a';ctx.lineWidth=2.2
 ctx.strokeRect(13,17,202,304);ctx.beginPath();ctx.moveTo(13,169);ctx.lineTo(215,169);ctx.stroke()
 ctx.beginPath();ctx.arc(114,169,24,0,Math.PI*2);ctx.stroke()
 for(const y of [17,279])ctx.strokeRect(57,y,114,42)
 for(const a of f.actors){
   if(a.mode!=='football')continue
   const [x,y]=xy(a.p)
   ctx.fillStyle=a.team===0?'#73ffce':'#ffab6b'
   ctx.beginPath();ctx.arc(x,y,a.bot?6:8,0,Math.PI*2);ctx.fill()
   if(a.id===me.id){ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x,y,13,0,Math.PI*2);ctx.stroke()}
 }
 const [x,y]=xy(f.game.ball)
 ctx.fillStyle='white';ctx.beginPath();ctx.arc(x,y,5.5,0,Math.PI*2);ctx.fill()
}
