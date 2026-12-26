// SPDX-License-Identifier: MIT
// A route is chosen by three independent contacts at the lip, then cleared
// over the whole body sweep. Input and pose sampling never move the body.
import R from '@dimforge/rapier3d-compat'
import {off,rot,delta,clamp,type Ground,type P} from './ground'
import type {Person} from './sim'
import {traversalTiming} from './parkour'

export type Traverse={
  kind:'mount'|'vault'|'ledge'
  phase:'approach'|'hang'|'pull'|'descent'|'release'
  from:P;to:P;grips:[P,P];reversing?:boolean
  edge:P;front:number;length:number;angle:number;initial:number
  speed:number;frame:number;travel:number;release:number;strideEnd:number;stopping?:boolean
  ticks:number;gripTicks:number;run:boolean;progress:(frame:number)=>number
}
const id=rot(0),down={x:0,y:-1,z:0},hold=.32
const body=new R.Capsule(.56,.216)
const smooth=(t:number)=>clamp(t)**2*(3-2*clamp(t))
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const point=(p:P,angle:number,side:number,forward:number,y:number):P=>({...off(p,angle,side,forward),y})
const center=(p:P)=>({...p,y:p.y+.816})
function sweep(g:Ground,a:P,b:P){
  const q=center(b)
  if(g.world.intersectionWithShape(q,id,body))return false
  const d={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z}
  return Math.hypot(d.x,d.y,d.z)<.00001||!g.world.castShape(center(a),id,d,body,.001,1,false)
}
function floor(g:Ground,p:P,distance:number){
  const hit=g.world.castRayAndGetNormal(new R.Ray(p,down),distance,true)
  if(!hit||hit.normal.y<.85||hit.timeOfImpact<.001)return
  return p.y-hit.timeOfImpact
}
function feet(g:Ground,p:P,angle:number){
  if(!g.safe(p,1.58))return false
  for(const [x,z] of [[0,0],[.116,.122],[-.116,.122],[.116,-.112],[-.116,-.112]]){
    const y=floor(g,point(p,angle,x,z,p.y+.125),.25)
    if(y===undefined||Math.abs(y-p.y)>.078)return false
  }
  return true
}
// Both palm centres need a shelf and a nearby vertical face, not a floating
// point, a single pole, an overhanging ceiling or a gap between railings.
function contacts(g:Ground,t:Traverse){
  const dir={x:Math.sin(t.angle),y:0,z:Math.cos(t.angle)}
  if(t.kind==='ledge'){
    // A finger-width strip can pass the hand rays but cannot support a
    // climbing shoe. Require a continuous shelf beyond both shoulders and
    // an actual vertical face at the braced toe.
    for(const x of [-.29,0,.29]){
      const y=floor(g,point(t.edge,t.angle,x,.063,t.edge.y+.095),.17)
      if(y===undefined||Math.abs(y-t.edge.y)>.024)return false
    }
    for(const x of [.048,.178]){
      const foot=point(t.edge,t.angle,x,-.25,t.edge.y-1.25)
      const h=g.world.castRayAndGetNormal(new R.Ray(foot,dir),.29,true)
      if(!h||Math.abs(h.timeOfImpact-.25)>.027||Math.abs(h.normal.y)>.18)return false
    }
  }
  for(const p of t.grips){
    const y=floor(g,{...p,y:p.y+.09},.16)
    if(y===undefined||Math.abs(y-p.y)>.024)return false
    const front=point(p,t.angle,0,-.182,p.y-.064)
    const hit=g.world.castRayAndGetNormal(new R.Ray(front,dir),.19,true)
    if(!hit||Math.abs(hit.timeOfImpact-.119)>.044||dir.x*hit.normal.x+dir.z*hit.normal.z>-.85)return false
    if(!g.clear({...front,y:p.y+.055},{...p,y:p.y+.055},.035))return false
  }
  return true
}
function at(t:Traverse,u:number){
  const {from,to,front,edge,length,angle}=t
  if(u<=0)return from
  if(u>=1)return to
  const ledge=t.kind==='ledge',vault=t.kind==='vault'
  const brace=front-(ledge?.308:.252)
  const reach=ledge?hold:vault?.277:.32
  const cross=vault?.302:ledge?.658:.482
  const over=vault?.778:ledge?.964:.933
  const f=mix(0,brace,smooth(u/reach))+(length-brace)*smooth((u-cross)/(over-cross))
  const low=ledge?Math.max(from.y+.06,edge.y-1.66):from.y
  const y=ledge?mix(from.y,low,smooth(u/hold)):from.y
  const start=ledge?hold:0
  const crest=edge.y+(vault?.045:.042)
  const rise=mix(y,crest,smooth((u-start)/(cross-start)))
  const high=vault?rise+.046*Math.sin(Math.PI*smooth((u-cross)/(over-cross))):rise
  const fall=vault?.752:ledge?.859:.765
  return point(from,angle,0,f,mix(high,to.y,smooth((u-fall)/(1-fall))))
}

export function detect(g:Ground,a:Person,moving:boolean):Traverse|undefined{
  const from=a.point()
  if(!a.grounded||!g.safe(from,1.57,.211))return
  const forward={x:Math.sin(a.yaw),y:0,z:Math.cos(a.yaw)}
  const limit=moving?.94:.79
  let hit:R.RayColliderIntersection|undefined
  for(const dy of [.317,.71,1.14,1.57,2.04]){
    const h=g.world.castRayAndGetNormal(new R.Ray({...from,y:from.y+dy},forward),limit,true)
    if(h&&(!hit||h.timeOfImpact<hit.timeOfImpact))hit=h
  }
  if(!hit||Math.abs(hit.normal.y)>.25)return
  const angle=Math.atan2(-hit.normal.x,-hit.normal.z)
  const turn=delta(angle-a.yaw)
  // Do not pull a sideways dodge or a retreat back onto the obstacle.
  const intent=Math.hypot(a.intent.vx,a.intent.vz)
  if(moving&&intent>.25&&(a.intent.vx*Math.sin(angle)+a.intent.vz*Math.cos(angle))<intent*.47)return
  const front=hit.timeOfImpact*Math.cos(turn)
  if(Math.abs(turn)>.65||front<.218)return
  const heightAt=(d:number)=>floor(g,point(from,angle,0,d,from.y+2.405),2.11)
  const top=heightAt(front+.063)
  if(top===undefined||top-from.y<.325||top-from.y>2.35)return
  const edge=point(from,angle,0,front,top)
  const half=top-from.y>=1.35?.138:.195
  const grips:[P,P]=[point(edge,angle,half,.063,top),point(edge,angle,-half,.063,top)]
  let kind:Traverse['kind']=top-from.y>=1.35?'ledge':'mount'
  let length=front+.349,y=top
  if(moving&&kind==='mount'){
    // Stop on the first far edge. Never search past a blocked landing.
    for(let i=2;i<=24;i++){
      const d=front+.05*i,h=heightAt(d)
      if(h!==undefined&&Math.abs(h-top)<.051)continue
      if(h!==undefined&&h>top)return
      kind='vault'
      length=d+.388
      const land=floor(g,point(from,angle,0,length,top+.105),top-from.y+.73)
      if(land===undefined||Math.abs(land-from.y)>.48||top-land<.25)return
      y=land
      break
    }
  }
  const to=point(from,angle,0,length,y)
  const speed=Math.max(0,a.vx*Math.sin(angle)+a.vz*Math.cos(angle))
  const t:Traverse={kind,phase:'approach',from,to,edge,grips,angle,front,length,initial:a.yaw,
    speed,frame:0,travel:0,release:0,strideEnd:0,...traversalTiming(kind,speed,front)}
  if(!contacts(g,t)||!feet(g,to,angle))return
  // Check the actual root trajectory, including the approach to the lip
  // and descent behind it. Sweeps catch obstructions between sample times.
  let last=from
  for(let i=1;i<=24;i++){
    const p=at(t,i/24)
    if(!sweep(g,last,p))return
    last=p
  }
  return t
}

export type TraverseResult='active'|'hang'|'drop'|'done'|'cancel'
function finish(a:Person,state:'done'|'cancel'|'drop'){
  a.climb=undefined
  a.vault=0;a.request=0;a.vy=state==='drop'?-1.31:0;a.air=state==='drop'?.62:0;a.edge=0
  a.grounded=state!=='drop'
  a.stride.reset()
  if(a.grounded)a.last=a.point()
  return state
}
// Let go of the edge before leaving the route. A missing wall still
// releases immediately. An intentional drop extends the elbow first.
function letGo(g:Ground,a:Person,t:Traverse):TraverseResult{
  t.phase='release'
  const p=t.release=clamp(t.release+1/16+1e-10)
  const base=at(t,hold)
  const q=point(base,t.angle,0,-.041*smooth(p),Math.max(t.from.y+.025,base.y-.141*p*p))
  if(!sweep(g,a.point(),q))return finish(a,'drop')
  a.place(q)
  a.vault=hold*(1-smooth(p))
  a.air=p*.62
  if(p===1)return finish(a,'drop')
  return 'active'
}

function carryThrough(g:Ground,a:Person,t:Traverse,q:P,moving:boolean){
  if(t.kind!=='vault'||t.reversing||a.vault<.865)return
  const requested=clamp(a.intent.vx*Math.sin(t.angle)+a.intent.vz*Math.cos(t.angle),0,4.7)
  const speed=moving&&!t.stopping&&requested>.18?Math.min(3.18,Math.max(requested*.59,t.speed*.68),requested):0
  const v=speed*smooth((a.vault-.865)/.135)
  // Feet and headroom are rechecked before extending the landing. A tiny
  // platform still has the original fully tested stopping point available.
  const next=t.travel+v/60
  if(v>0&&feet(g,point(t.to,t.angle,0,next,t.to.y),t.angle)
      &&sweep(g,a.point(),point(q,t.angle,0,next,q.y))){
    t.travel=next
    let target=next
    for(let i=t.frame+2;i<=t.ticks;i++)target+=speed*smooth((t.progress(i)-.865)/.135)/60
    if(feet(g,point(t.to,t.angle,0,target,t.to.y),t.angle))t.strideEnd=target
    // The gait tracker starts from a planted contact on the completion
    // tick. Do not sample a full free-running gait while it is inactive.
    a.speed=a.vault>=1?v:Math.min(.27,v)
    a.travel+=v/60
    a.vx=Math.sin(t.angle)*v
    a.vz=Math.cos(t.angle)*v
  }
  if(!v)t.strideEnd=Math.max(t.travel,t.strideEnd-.026)
  q.x+=Math.sin(t.angle)*t.travel;q.z+=Math.cos(t.angle)*t.travel
}
export function stepTraverse(g:Ground,a:Person,cancel:boolean,pull:boolean,moving=false):TraverseResult{
  const t=a.climb
  if(!t)return 'cancel'
  a.speed=a.vx=a.vy=a.vz=a.turn=a.request=0
  a.grounded=false;a.air=0
  a.stride.reset()
  const ledge=t.kind==='ledge'
  if(t.phase==='release')return letGo(g,a,t)
  if(ledge&&t.phase==='hang'){
    if(!contacts(g,t))return finish(a,'drop')
    if(cancel)return letGo(g,a,t)
    if(!pull||!feet(g,t.to,t.angle))return 'hang'
    t.phase='pull'
  }
  if(cancel){
    // After take-off a turn backwards through the air would be a rewind.
    // Set down at the validated landing and discard onward momentum.
    if(t.kind==='vault'&&a.vault>.41)t.stopping=true
    else t.reversing=true
  }
  if(!t.reversing&&(!contacts(g,t)||!feet(g,t.to,t.angle)))t.reversing=true
  const frame=Math.max(0,Math.min(t.ticks,t.frame+(t.reversing?-1:1)))
  const u=t.progress(frame)
  const next={...at(t,u)}
  a.vault=u
  carryThrough(g,a,t,next,moving)
  if(!sweep(g,a.point(),next)){
    a.vault=t.progress(t.frame)
    if(t.reversing)return finish(a,'drop')
    t.reversing=true
    return 'active'
  }
  t.frame=frame
  a.place(next)
  a.yaw=t.initial+delta(t.angle-t.initial)*smooth(u/.18)
  if(!frame)return finish(a,feet(g,a,t.initial)?'cancel':'drop')
  if(frame===t.ticks)return finish(a,t.stopping?'cancel':'done')
  if(ledge&&frame===t.gripTicks){
    if(t.reversing)return letGo(g,a,t)
    t.phase='hang'
    return 'hang'
  }
  t.phase=u<(ledge?hold:.28)?'approach':t.kind==='vault'&&u>=.58?'descent':'pull'
  return 'active'
}
