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
  edge:P;hangY?:number;front:number;length:number;angle:number;initial:number
  speed:number;frame:number;travel:number;release:number;strideEnd:number;stopping?:boolean
  ticks:number;gripTicks:number;run:boolean;progress:(frame:number)=>number
}
const id=rot(0),down={x:0,y:-1,z:0},hold=.32
const body=new R.Capsule(.56,.216)
// Ground.slide lets the shins clear the lowest 268 mm. At a low step
// the leading foot can therefore be closer than a full torso radius.
const stepping=new R.Capsule(.446,.216)
const stepCenter=(p:P)=>({...p,y:p.y+.930})
const nearStep=(t:Traverse)=>t.front<.231&&t.edge.y-t.from.y<=.57
const smooth=(t:number)=>clamp(t)**2*(3-2*clamp(t))
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const point=(p:P,angle:number,side:number,forward:number,y:number):P=>({...off(p,angle,side,forward),y})
const center=(p:P)=>({...p,y:p.y+.816})
function sweep(g:Ground,a:P,b:P,t?:Traverse){
  const start=t&&nearStep(t)&&Math.min(a.y,b.y)<t.from.y+.23&&
    Math.max(Math.hypot(a.x-t.from.x,a.z-t.from.z),Math.hypot(b.x-t.from.x,b.z-t.from.z))<.055
  const shape=start?stepping:body,position=start?stepCenter:center
  if(g.world.intersectionWithShape(position(b),id,shape))return false
  const d={x:b.x-a.x,y:b.y-a.y,z:b.z-a.z}
  return Math.hypot(d.x,d.y,d.z)<.00001||!g.world.castShape(position(a),id,d,shape,.001,1,false)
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
// Check the two sides of the top. These become palm contacts when the
// crossing needs hands. On a low step they define the usable width.
function contacts(g:Ground,t:Traverse){
  const dir=direction(t.angle)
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
    const inset=(p.x-t.edge.x)*dir.x+(p.z-t.edge.z)*dir.z
    const front=point(p,t.angle,0,-.136,p.y-.018)
    const hit=g.world.castRayAndGetNormal(new R.Ray(front,dir),.19,true)
    if(!hit||Math.abs(hit.timeOfImpact-(.136-inset))>.035||dir.x*hit.normal.x+dir.z*hit.normal.z>-.85)return false
    if(!g.clear({...front,y:p.y+.055},{...p,y:p.y+.055},.035))return false
  }
  return true
}
// The low crossing uses one continuous stride. Fade back to the full
// hand-supported timing over the same height band as the pose solver.
const stepWeight=(rise:number)=>smooth((.77-rise)/.2)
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
  const low=ledge?t.hangY??Math.max(from.y+.06,edge.y-1.66):from.y
  const y=ledge?mix(from.y,low,smooth(u/hold)):from.y
  const start=ledge?hold:0
  const crest=edge.y+(vault?.045:.042)
  const rise=mix(y,crest,smooth((u-start)/(cross-start)))
  const high=vault?rise+.046*Math.sin(Math.PI*smooth((u-cross)/(over-cross))):rise
  const fall=vault?.752:ledge?.859:.765
  const height=mix(high,to.y,smooth((u-fall)/(1-fall)))
  const weight=stepWeight(edge.y-from.y)
  if(weight===0)return point(from,angle,0,f,height)
  // Keep the pelvis moving through the lip. The root is the conservative
  // bottom of the collision capsule, independent of the two solved soles.
  const near=Math.max(0,front-.232)
  const liftOff=nearStep(t)?.322:.264
  const forward=near*smooth(u/.378)+(length-near)*smooth((u-liftOff)/(.979-liftOff))
  const descend=.702+.078*clamp((length-front-.402)/1.05)
  const crown=Math.max(to.y,edge.y)+.012
  const lift=mix(from.y,crown,smooth(u/.338))
  const step=mix(lift,to.y,smooth((u-descend)/(1-descend)))
  return point(from,angle,0,mix(f,forward,weight),mix(height,step,weight))
}

// Sweep the entire shin-to-reach interval. A horizontal tube can pass
// between every ray in a fixed-height stack, even when it stops the player.
const probe=new R.Capsule(1.04,.018)
const airProbe=new R.Capsule(.59,.018)
const fan=[0,-.35,.35,-.70,.70]
function direction(angle:number){return {x:Math.sin(angle),y:0,z:Math.cos(angle)}}
function lip(g:Ground,a:Person,moving:boolean,angle:number,front:number){
  const from=a.point(),air=!a.grounded
  const above=(forward:number)=>floor(g,point(from,angle,0,forward,from.y+2.405),2.29)
  const top=above(front+.014)
  if(top===undefined)return
  const height=top-from.y
  if(height<.235||height>2.35||front<.215&&height>.57)return
  const edge=point(from,angle,0,front,top)
  const base=air?floor(g,{...from,y:from.y+.048},2.7):from.y
  // Reaching the same wall near the apex of a jump reduces its apparent
  // height. Keep the actual takeoff surface distinct from airborne feet.
  if(air&&(height<.93||height>(a.vy>0?2.06:1.92)||top-(base??a.last.y)<1.35))return
  let kind:Traverse['kind']=air||height>=1.35?'ledge':'mount'
  let length=front+.349
  let back=0
  if(kind==='mount'){
    // Follow a graded top to its first drop. A long island is a platform,
    // not a request to find a distant exit on its opposite side.
    let prev=top,depth=.014
    for(let i=1;i<=23;i++){
      const d=.014+.05*i,h=above(front+d)
      if(h!==undefined&&Math.abs(h-prev)<.048){prev=h;depth=d;continue}
      if(h!==undefined&&h>prev)return
      let high=d
      for(let j=0;j<4;j++){
        const mid=(depth+high)/2,level=above(front+mid)
        if(level===undefined||Math.abs(level-prev)>.048)high=mid
        else depth=mid
      }
      back=depth
      break
    }
    if(back&&(moving||back<.49)){
      kind='vault'
      length=front+back+.402
    }
  }
  const y=kind==='vault'?floor(g,point(from,angle,0,length,top+.11),height+.68):above(length)
  if(y===undefined)return
  if(kind==='vault'?(Math.abs(y-from.y)>.49||top-y<.15):Math.abs(y-top)>.11)return
  const to=point(from,angle,0,length,y)
  if(!feet(g,to,angle))return
  // Centre the palms on a narrow cap, then measure each hand separately
  // on a cambered surface. Both hands and the centre must have support.
  const inset=back?Math.min(.063,back*.5):.063
  function palm(side:number){
    // Near the end of a narrow island a hand may need to come slightly
    // inboard. Keep the shoulder and toe tests strict on hanging climbs.
    for(const half of kind==='ledge'?[.138]:[.195,.153,.119]){
      const p=point(edge,angle,side*half,inset,edge.y+.087)
      const y=floor(g,p,.174)
      if(y!==undefined&&Math.abs(y-edge.y)<.056)return {...p,y}
    }
  }
  const left=palm(1),right=palm(-1)
  if(!left||!right)return
  const grips:[P,P]=[left,right]
  const speed=Math.max(0,a.vx*Math.sin(angle)+a.vz*Math.cos(angle))
  const timing=traversalTiming(kind,speed,front)
  const t:Traverse={kind,phase:'approach',from,to,edge,grips,angle,front,length,initial:a.yaw,
    speed,frame:0,travel:0,release:0,strideEnd:0,...timing}
  if(height<.77){
    const weight=stepWeight(height)
    const walkTicks=clamp(54+(front-.4)*13+(length-front-.72)*6-(timing.run?6:0),48,66)
    t.ticks=Math.round(mix(timing.ticks,walkTicks,weight))
    t.progress=frame=>{
      const u=clamp(frame/t.ticks)
      return mix(timing.progress(timing.ticks*u),u,weight)
    }
  }
  if(air){
    // A jumper is already in flight. Skip the ground windup and preserve
    // the recorded hang / pull timing after the hands close.
    const gripTicks=Math.max(12,Math.round(front*31))
    const skip=timing.gripTicks-gripTicks
    t.gripTicks=gripTicks;t.ticks-=skip
    t.progress=frame=>timing.progress(frame<gripTicks?frame*timing.gripTicks/gripTicks:frame+skip)
    t.hangY=Math.max(top-1.66,(base??top-1.8)+.06)
  }
  if(!contacts(g,t))return
  // Sweep the actual curved route. The landing test alone cannot protect
  // the head from a beam or the chest from a post above the near edge.
  let last=from
  for(let i=1;i<=24;i++){
    const p=at(t,i/24)
    if(!sweep(g,last,p,t))return
    last=p
  }
  return t
}

export function detect(g:Ground,a:Person,moving:boolean):Traverse|undefined{
  const air=!a.grounded
  if(air&&(!moving||a.vy< -6.8))return
  if(!g.safe(a,1.57,.211)&&(air||g.world.intersectionWithShape(stepCenter(a),id,stepping)))return
  const intent=Math.hypot(a.intent.vx,a.intent.vz)
  const heading=intent>.25?Math.atan2(a.intent.vx,a.intent.vz):a.yaw
  const mid=a.yaw+clamp(delta(heading-a.yaw),-.68,.68)*.5
  const reach=air?.59:moving?1.015+Math.min(.218,a.speed*.057):.79
  const origin={x:a.x,y:a.y+(air?1.54:1.266),z:a.z}
  const checked:{angle:number,front:number}[]=[]
  for(const offset of fan){
    const d=direction(mid+offset)
    const hit=g.world.castShape(origin,id,d,air?airProbe:probe,.001,reach,false)
    if(!hit||Math.abs(hit.normal1.y)>.26)continue
    const angle=Math.atan2(-hit.normal1.x,-hit.normal1.z)
    // Face the actual wall normal, even on a diagonal approach. Do not
    // turn an intentional strafe, retreat or near miss into a climb.
    if(Math.abs(delta(angle-a.yaw))>1.09||moving&&intent>.25&&Math.cos(angle-heading)<.47)continue
    const front=(hit.witness1.x-a.x)*Math.sin(angle)+(hit.witness1.z-a.z)*Math.cos(angle)
    if(front<.075||front>reach||checked.some(c=>Math.abs(delta(c.angle-angle))<.025&&Math.abs(c.front-front)<.02))continue
    checked.push({angle,front})
    const route=lip(g,a,moving,angle,front)
    if(route)return route
  }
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
  const down=base.y-.141*p*p
  const q=point(base,t.angle,0,-.041*smooth(p),t.hangY===undefined?Math.max(t.from.y+.025,down):down)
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
  if(!sweep(g,a.point(),next,t)){
    a.vault=t.progress(t.frame)
    if(t.reversing)return finish(a,'drop')
    t.reversing=true
    return 'active'
  }
  t.frame=frame
  a.place(next)
  a.yaw=t.initial+delta(t.angle-t.initial)*smooth(u/.18)
  if(!frame){
    const floorY=nearStep(t)?floor(g,{...a.point(),y:a.y+.125},.25):undefined
    const supported=floorY!==undefined&&Math.abs(floorY-a.y)<.078&&!g.world.intersectionWithShape(stepCenter(a),id,stepping)
    return finish(a,supported||feet(g,a,t.initial)?'cancel':'drop')
  }
  if(frame===t.ticks)return finish(a,t.stopping?'cancel':'done')
  if(ledge&&frame===t.gripTicks){
    if(t.reversing)return letGo(g,a,t)
    t.phase='hang'
    return 'hang'
  }
  t.phase=u<(ledge?hold:.28)?'approach':t.kind==='vault'&&u>=.58?'descent':'pull'
  return 'active'
}
