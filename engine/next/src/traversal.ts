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
  // On a vault to lower ground, to is the airborne release and landing
  // is the measured support below. Never glue a falling player to the lip.
  landing?:P;lateral?:number;cap?:number;over?:boolean;sheet?:number;airStart?:boolean;liftShins?:boolean
  // Late contact within knee reach is still the original jump. The
  // capsule clears in three pieces: lift, tuck across, release to gravity.
  takeoffY?:number
  tuck?:{vy:number,entry:number,exit:number,velocity:number}
  handline?:NonNullable<ReturnType<Ground['handline']>>
  forwardTicks?:number;queuedPull?:boolean
  lead?:number;seatFront?:number;narrow?:boolean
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
  const start=t&&(nearStep(t)||t.liftShins)&&Math.min(a.y,b.y)<t.from.y+.23&&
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
function feet(g:Ground,p:P,angle:number,narrow=false){
  if(!g.safe(p,1.58))return false
  for(const [x,z] of [[0,0],[.116,.122],[-.116,.122],[.116,-.112],[-.116,-.112]]){
    const y=floor(g,point(p,angle,x,narrow?z-.039:z,p.y+.125),.25)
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
    // A thin but continuous wall can bear a pull-over without a foot
    // ever standing on it. Check the wall itself, not imaginary flooring.
    const inset=t.over?Math.min(.063,(t.cap??0)*.5):.063
    for(const x of [-.29,0,.29]){
      if(t.over&&t.sheet!==undefined){
        const q=point(t.edge,t.angle,x,-.12,t.edge.y-.062)
        const h=g.world.castRayAndGetNormal(new R.Ray(q,dir),.22,true)
        if(!h||h.collider.handle!==t.sheet||Math.abs(h.timeOfImpact-.12)>.024)return false
        continue
      }
      const y=floor(g,point(t.edge,t.angle,x,inset,t.edge.y+.095),.17)
      if(y===undefined||Math.abs(y-t.edge.y)>.024)return false
    }
    for(const x of [.048,.178]){
      const foot=point(t.edge,t.angle,x,-.25,t.edge.y-1.25)
      const h=g.world.castRayAndGetNormal(new R.Ray(foot,dir),.29,true)
      if(!h||Math.abs(h.timeOfImpact-.25)>.027||Math.abs(h.normal.y)>.18)return false
    }
  }
  if(t.sheet!==undefined)return rim(g,t.edge,t.angle,t.sheet)
  for(const p of t.grips){
    const y=floor(g,{...p,y:p.y+.09},.16)
    if(y===undefined||Math.abs(y-p.y)>.024)return false
    const inset=(p.x-t.edge.x)*dir.x+(p.z-t.edge.z)*dir.z
    const front=point(p,t.angle,0,-.136,p.y-.018)
    const face=(y:number)=>{
      const h=g.world.castRayAndGetNormal(new R.Ray({...front,y},dir),.19,true)
      return h&&Math.abs(h.timeOfImpact-(.136-inset))<=.035&&dir.x*h.normal.x+dir.z*h.normal.z<=-.85
    }
    // On a bevel the first contact is sloped. Require a vertical face
    // just below that rounding, still under the same palm, on both sides.
    if(!face(front.y)&&!face(front.y-.035))return false
    if(!g.clear({...front,y:p.y+.055},{...p,y:p.y+.055},.035))return false
  }
  return true
}
// The low crossing uses one continuous stride. Fade back to the full
// hand-supported timing over the same height band as the pose solver.
const stepWeight=(rise:number)=>smooth((.77-rise)/.2)
// The two takes meet at the same hand-supported posture. Both geometry
// and skeleton use this clock during a pull-over on a narrow high wall.
export const transferStart=.562,transferEnd=.696
export const overTime=(u:number)=>clamp(.30+(u-.62)*(.70/.38))
function tuckArc(t:Traverse,u:number){
  const {entry,exit,vy}=t.tuck!,{front,edge,from,length,angle,to}=t
  const near=Math.max(0,front-.228),far=t.landing?front+(t.cap??0)+.226:length
  const top=edge.y+.062
  if(u<entry){
    const k=u/entry
    // Match incoming vertical speed and finish with a level foot path.
    // A bent knee can take up the remaining difference to the lip.
    const h=mix(from.y,top,smooth(k))+Math.max(0,vy)*entry*t.ticks/60*k*(1-k)**2
    return point(from,angle,0,near*k,h)
  }
  if(u<exit){
    const k=(u-entry)/(exit-entry)
    const h=top+.036*Math.sin(Math.PI*k)-(t.landing?0:.062*smooth(k))
    return point(from,angle,0,mix(near,far,k),h)
  }
  const k=clamp((u-exit)/(1-exit))
  return point(from,angle,0,mix(far,length,k),mix(top,to.y,k*k))
}
function at(t:Traverse,u:number){
  if(!t.lateral||u<=0||u>=1)return pathAt(t,u)
  const p=pathAt(t,u)
  // Finish the lateral adjustment after loading the hands. Both sweeps
  // and camera prediction use the same continuous arc as the motor.
  const release=t.over?.67:t.tuck?.24:.395
  return point(p,t.angle,t.lateral*smooth((u-release)/(1-release)),0,p.y)
}
function pathAt(t:Traverse,u:number,crossing=false):P{
  const {from,to,front,edge,length,angle}=t
  if(u<=0)return from
  if(u>=1)return to
  if(t.tuck)return tuckArc(t,u)
  const ledge=!crossing&&t.kind==='ledge',vault=crossing||t.kind==='vault'
  const brace=front-(ledge?.308:vault?.252:.273)
  const reach=ledge?hold:vault?.277:.32
  const cross=vault?.302:ledge?.658:.482
  const over=vault?.778:ledge?.964:.933
  let f=mix(0,brace,smooth(u/reach))+(length-brace)*smooth((u-cross)/(over-cross))
  if(t.seatFront!==undefined){
    // On the seat side of a bench, lift the shins in front of the
    // lower face before closing the gap to the higher hand support.
    const gather=Math.max(0,t.seatFront-.233)*smooth(u/.176)
    f=mix(gather,f,smooth((u-.235)/.108))
  }
  if(t.landing&&vault&&u>.432){
    // Hand contact ends before the centre of mass passes the cap. Keep
    // forward velocity through that point. The last thirteen ticks use
    // gravity rather than the recovery / standing part of the vault clip.
    const progress=clamp((u-.59)/.41)
    const crown=edge.y+.045+.046*Math.sin(Math.PI*smooth((u-cross)/(over-cross)))
    const flight=edge.y+.087-(edge.y+.087-to.y)*progress*progress
    const exit=length-Math.min(.522,(length-brace)*.388)*(1-(u-.59)/.41)
    return point(from,angle,0,mix(f,exit,smooth((u-.432)/.225)),mix(crown,flight,smooth((u-.475)/.115)))
  }
  const low=ledge?t.hangY??Math.max(from.y+.06,edge.y-1.66):from.y
  const y=ledge?mix(from.y,low,smooth(u/hold)):from.y
  // Gather on the planted foot before the hands take load. The capsule
  // must not lift a planted shoe just because the player pressed jump.
  const start=ledge?hold:vault&&!t.airStart?.087*(1-stepWeight(edge.y-from.y)):0
  const crest=edge.y+(vault?.045:.042)
  const rise=mix(y,crest,smooth((u-start)/(cross-start)))
  const high=vault?rise+.046*Math.sin(Math.PI*smooth((u-cross)/(over-cross))):rise
  const fall=vault?.752:ledge?.859:.765
  const height=mix(high,to.y,smooth((u-fall)/(1-fall)))
  if(t.over&&!crossing&&u>transferStart){
    const w=smooth((u-transferStart)/(transferEnd-transferStart))
    const out=pathAt(t,Math.max(.302,overTime(u)),true)
    return point(from,angle,0,mix(f,(out.x-from.x)*Math.sin(angle)+(out.z-from.z)*Math.cos(angle),w),mix(height,out.y,w))
  }
  const weight=t.landing||t.airStart?0:stepWeight(edge.y-from.y)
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

// Sample the same curve the motor already cleared. The camera can look
// ahead without mutating the route, or guessing a constant climb speed.
export function routeAhead(t:Traverse,frames:number){
  const frame=clamp(t.frame+(t.reversing?-frames:frames),0,t.ticks)
  const u=t.progress(frame)
  return {u,p:at(t,u)}
}

// Sweep the entire shin-to-reach interval. A horizontal tube can pass
// between every ray in a fixed-height stack, even when it stops the player.
const probe=new R.Capsule(1.04,.018)
const airProbe=new R.Capsule(1.094,.013)
const fan=[0,-.35,.35,-.70,.70]
function direction(angle:number){return {x:Math.sin(angle),y:0,z:Math.cos(angle)}}
// Some authored walls are vertical triangles. The edge, not a made-up
// horizontal platform, can support both palms. Verify the same physical
// face at two depths on both sides of the chest, and clear air above.
function rim(g:Ground,p:P,angle:number,handle:number){
  const d=direction(angle)
  for(const x of [-.165,0,.165]){
    for(const dy of [-.04,-.14,.055]){
      const q=point(p,angle,x,-.12,p.y+dy)
      const h=g.world.castRayAndGetNormal(new R.Ray(q,d),.225,true)
      if(dy>0){if(h)return false;continue}
      if(!h||h.collider.handle!==handle||Math.abs(h.timeOfImpact-.12)>.034||
        h.normal.x*d.x+h.normal.z*d.z>-.91)return false
    }
  }
  return true
}
const bead=new R.Ball(.024)
function rimTop(g:Ground,a:P,angle:number,front:number,handle:number){
  const p=point(a,angle,0,front,a.y+2.404)
  const h=g.world.castShape(p,id,down,bead,0,2.371,false)
  if(!h||h.collider.handle!==handle||h.normal1.y<.71)return
  const top=h.witness1.y
  if(top>a.y&&rim(g,{...p,y:top},angle,handle))return top
}
// Sweep the whole column from the shoes at release to the reserved floor.
// A clear vertical ray from the lip alone misses the horizontal drift that
// can carry a falling runner into the side of the next staircase.
function fallColumn(p:P,floorY:number){
  const half=Math.max(0,p.y-floorY)*.5
  return {origin:{x:p.x,y:floorY+half+.83,z:p.z},shape:new R.Capsule(.535+half,.235)}
}
export function controlDescent(g:Ground,a:Person){
  if(!a.descent)return
  const {floor:floorY,treadAxis}=a.descent
  if(treadAxis!==undefined){
    // A laterally fitted landing owns one stair tread. Preserve forward
    // steering along it without drifting sideways across the riser.
    const x=Math.sin(treadAxis),z=Math.cos(treadAxis)
    const speed=a.vx*x+a.vz*z
    a.vx=x*speed;a.vz=z*speed
  }
  if(a.grounded||a.y<floorY){a.descent=undefined;return}
  const vy=a.vy-15.3/120
  const time=(vy+Math.sqrt(vy*vy+30.6*(a.y-floorY)))/15.3+1/60
  if(time*Math.hypot(a.vx,a.vz)<.0001)return
  const {origin,shape}=fallColumn(a,floorY)
  const hit=g.world.castShape(origin,id,{x:a.vx,y:0,z:a.vz},shape,.002,time,true)
  if(!hit)return
  // Spread braking over the remaining flight, preserving steering.
  const ratio=clamp((hit.time_of_impact-.001)/time)
  a.vx*=ratio;a.vz*=ratio
}
// A straight exit can put the feet on two neighbouring stair treads.
// Only seek a nearby tread when the actual height samples show a riser.
// No sidestep around a blocked exit or over an unsupported void.
function alignTread(g:Ground,t:Traverse){
  const p=t.landing!
  const sample=(x:number)=>floor(g,point(p,t.angle,x,0,p.y+.29),.58)
  const l=sample(-.117),r=sample(.117)
  if(l===undefined||r===undefined||Math.abs(l-r)<.083||Math.abs(l-r)>.225)return false
  const sign=l<r?1:-1
  for(const side of [.132,.164,.198,.224,-.132,-.164,-.198,-.224]){
    const x=side*sign,y=sample(x)
    if(y===undefined||t.edge.y-y<.68||Math.min(Math.abs(l-y),Math.abs(r-y))>.035)continue
    const landing=point(p,t.angle,x,0,y)
    const to=point(t.to,t.angle,x,0,t.to.y)
    if(!feet(g,landing,t.angle))continue
    const {origin,shape}=fallColumn(to,y)
    if(g.world.intersectionWithShape(origin,id,shape))continue
    t.landing=landing;t.to=to;t.lateral=x
    return true
  }
  return false
}
function landingClear(g:Ground,t:Traverse){
  if(!t.landing)return feet(g,t.to,t.angle,t.narrow)
  const {origin,shape}=fallColumn(t.to,t.landing.y)
  return feet(g,t.landing,t.angle)&&!g.world.intersectionWithShape(origin,id,shape)
}

type Request='assist'|'jump'
// Look a little below a rising shoe as well as above it. A thin rail can
// disappear below the sole at the apex and still intercept the trail leg.
function belowSole(a:Person){
  return clamp(a.y-(a.takeoff??a.y)-.327,0,.419)
}
function lip(g:Ground,a:Person,moving:boolean,angle:number,front:number,handle:number,request:Request,seatFront?:number):Traverse|undefined{
  const from=a.point(),air=!a.grounded,explicit=request==='jump'
  const minHeight=air&&explicit?.027-belowSole(a):.235
  const above=(forward:number)=>floor(g,point(from,angle,0,forward,from.y+2.405),air?2.817:2.29)
  // A rounded or chamfered lip can reject the outermost downward ray.
  // Recheck just inside a palm, keeping the measured wall face for all
  // approach and grip tests. The inner hit alone never authorizes a climb.
  let face=above(front+.014)
  if(face===undefined)face=above(front+.034)??above(front+.061)
  const sheet=face===undefined||face<from.y+minHeight
  const top=sheet&&explicit?rimTop(g,from,angle,front,handle):face
  if(top===undefined)return
  const height=top-from.y
  if(height<minHeight||height>2.35||front<.215&&height>.57)return
  const edge=point(from,angle,0,front,top)
  const base=air?(a.takeoff??floor(g,{...from,y:from.y+.048},2.7)??a.last.y):from.y
  const rise=top-base
  // Never turn a jump that clears a low obstacle into a second windup.
  // On an understory wall, catch only if the upward arc would hit it.
  const scale=clamp((a.dimensions?.strideScale??1)*a.scale,.86,1.14)
  const overHead=rise>=1.649*scale
  const peak=Math.max(0,a.vy)**2/30.6
  if(air&&(height>(a.vy>0?2.06:1.92)||rise>2.931||
      (overHead?height<.66:!explicit||rise<.35)))return
  // A shin-high difference at the apex needs knee flexion, not a second
  // standing vault. A distant or descending near miss cannot gain height.
  const kneeReach=air&&!overHead&&height-peak<.374*scale
  if(kneeReach&&a.vy< -2.61)return
  // Stop measuring an island at its first rise OR drop. Another step
  // ahead must not disqualify the supported portion of the current one.
  let depth=.014,back=0,up=false
  if(sheet)back=.001
  else if(!overHead||explicit){
    let prev=top
    for(let i=1;i<=23;i++){
      const d=.014+.05*i,h=above(front+d)
      if(h!==undefined&&Math.abs(h-prev)<.048){prev=h;depth=d;continue}
      if(h!==undefined&&h>prev){up=true;break}
      let high=d
      for(let j=0;j<4;j++){
        const mid=(depth+high)/2,level=above(front+mid)
        if(level===undefined||Math.abs(level-prev)>.048)high=mid
        else depth=mid
      }
      back=depth
      break
    }
  }
  // With a shoulder-high, deep wall there is room to plant a shoe,
  // and no clean stride to the far edge. A rail at that height is still
  // a straight vault. Measure usable depth before deciding.
  const climb=overHead||!sheet&&rise>=1.435*scale&&depth>=.684
  const tuck=kneeReach&&!climb
  if(air&&height<peak-.042&&!overHead){
    // The head can clear a lip that the feet will hit on the way down.
    // Keep a free jump if the trail foot will have passed the far face
    // by touchdown. Use the same semi-implicit step as Game.walk.
    const vy=a.vy-15.3/120
    const time=(vy+Math.sqrt(Math.max(0,vy*vy-30.6*height)))/15.3
    const speed=a.vx*Math.sin(angle)+a.vz*Math.cos(angle)
    const ahead=speed*time
    // A sprint can carry the trailing shoe past the back and still drive
    // the leading shin into the front on the way up. Sample the approach,
    // too. Let gravity handle a jump that clears both ends unassisted.
    // On a low, thin rail only the ankle has to clear the near face.
    const toe=rise<=.57&&back&&back<.32?.065:.225
    const arrive=Math.max(0,front-toe*scale)/Math.max(.001,speed)
    const frontClear=vy*arrive-7.65*arrive*arrive>=height+.022
    if(!tuck||ahead<front-.095||frontClear&&ahead>front+(back||depth)+.225)return
  }
  if(overHead&&sheet&&!explicit)return
  function plan(kind:Traverse['kind'],length:number,y:number,landing?:P){
    const to=point(from,angle,0,length,y)
    const narrow=kind==='mount'&&height<=.57&&!!back&&back<.32
    if(!landing&&!feet(g,to,angle,narrow))return
    // Centre the palms on a narrow cap, then measure each hand separately
    // on a cambered surface. Both hands and the centre must have support.
    const inset=sheet?0:back?Math.min(.063,back*.5):.063
    function palm(side:number){
      if(sheet)return point(edge,angle,.165*side,0,edge.y)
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
    t.landing=landing;t.cap=back;t.over=kind==='ledge'&&!!landing
    t.sheet=sheet?handle:undefined
    if(t.over||kind==='vault'&&!tuck&&height>.77)t.handline=g.handline(handle,edge,angle)
    t.seatFront=seatFront;t.narrow=narrow
    if(height<=.57&&!air&&!landing)t.lead=a.nextFoot
    t.airStart=air
    if(air)t.takeoffY=base
    // A ramp can already touch the lower shin at rest. Start with the
    // same shin clearance as Ground.slide, only while pushing straight up
    // from real support. An upper-body overlap is never exempted.
    if(!air&&g.world.intersectionWithShape(center(from),id,body)){
      const ground=floor(g,{...from,y:from.y+.125},.25)
      if(ground===undefined||Math.abs(ground-from.y)>.078||g.world.intersectionWithShape(stepCenter(from),id,stepping))return
      t.liftShins=true
    }
    if(landing&&!landingClear(g,t)&&!alignTread(g,t))return
    if(height<.77&&!air&&!landing){
      const weight=stepWeight(height)
      const walkTicks=clamp(54+(front-.4)*13+(length-front-.72)*6-(timing.run?6:0),48,66)
      t.ticks=Math.round(mix(timing.ticks,walkTicks,weight))
      t.progress=frame=>{
        const u=clamp(frame/t.ticks)
        return mix(timing.progress(timing.ticks*u),u,weight)
      }
    }
    if(tuck){
      const velocity=clamp(speed,2.46,4.75)
      const first=Math.max(6,Math.ceil(Math.max((front-.228)/velocity,Math.max(0,a.vy)/15.3,Math.sqrt(Math.max(0,height))*.168)*60))
      const span=landing?back+.454:length-front+.228
      const inside=Math.max(8,Math.ceil(span*60/velocity)),release=landing?11:0
      t.ticks=first+inside+release
      t.tuck={vy:a.vy,entry:first/t.ticks,exit:(first+inside)/t.ticks,velocity}
      t.progress=frame=>clamp(frame/t.ticks)
    }else if(air&&kind==='ledge'){
      // A jumper is already in flight. Skip the ground windup and preserve
      // the recorded hang / pull timing after the hands close.
      const gripTicks=Math.max(15,Math.round(8+front*17))
      const skip=timing.gripTicks-gripTicks
      t.gripTicks=gripTicks;t.ticks-=skip
      t.progress=frame=>timing.progress(frame<gripTicks?frame*timing.gripTicks/gripTicks:frame+skip)
      t.hangY=Math.max(edge.y-1.66,base+.06)
    }else if(air){
      // A rising jumper already supplied the gathering step.
      const skip=kind==='vault'?13:10
      t.ticks-=skip
      t.progress=frame=>timing.progress(frame+skip*(1-(1-clamp(frame/12))**2))
    }
    if(landing&&!tuck){
      const source=t.progress
      let crest=1
      while(crest<t.ticks&&(t.over?overTime(source(crest)):source(crest))<.59)crest++
      const u=source(crest)
      t.ticks=crest+13
      t.progress=frame=>frame<=crest?source(frame):u+(1-u)*(frame-crest)/13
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
  if(explicit&&!air&&seatFront===undefined&&up&&height<=.57&&depth<=.52&&front+depth<1.14){
    // A seat and its raised back form one obstacle. Locate a second
    // real face just above the first and validate its own palms, far
    // landing and body sweep. A second flight of stairs is not a seat.
    const ray=new R.Ray(point(edge,angle,0,-.05,top+.158),direction(angle))
    const h=g.world.castRayAndGetNormal(ray,depth+.13,true)
    if(h&&Math.abs(h.normal.y)<.19&&Math.abs(h.timeOfImpact-.05-depth)<.065){
      const d=front+h.timeOfImpact-.05
      const upper=above(d+.014),far=above(d+.29)
      if(upper!==undefined&&upper-top>.17&&upper-top<.69&&(far===undefined||far<upper-.17)){
        const paired=lip(g,a,true,angle,d,h.collider.handle,request,front)
        if(paired?.kind==='vault')return paired
      }
    }
  }
  if(back&&!climb&&(moving||back<.49||sheet)){
    let footprint=back
    if(explicit&&back<.26&&height>.6&&!seatFront){
      // Approaching from the back, clear the seat below the far lip.
      // Do not treat its very edge as a full-width landing.
      const seat=above(front+back+.064)
      if(seat!==undefined&&seat>base+.235&&seat<top-.17){
        while(footprint<back+.56){
          const next=above(front+footprint+.032)
          if(next===undefined||Math.abs(next-seat)>.046)break
          footprint+=.04
        }
      }
    }
    const length=front+footprint+.402
    const y=floor(g,point(from,angle,0,length,top+.11),rise+.69)
    if(tuck&&back<.69){
      // The far shoe passes the rail while airborne. Reserve a clear
      // descent column even for a same-level landing on the other side.
      for(const space of [.78,.58]){
        const out=front+back+space
        const landing=floor(g,point(from,angle,0,out,top+.14),rise+8.45)
        if(landing===undefined||top-landing<.42||base-landing>8.25)continue
        const route=plan('vault',out,top-.19,point(from,angle,0,out,landing))
        if(route)return route
      }
      if(back<.32)return
    }else if(!tuck&&y!==undefined&&Math.abs(y-base)<=.49&&top-y>=.15){
      if(explicit&&top-y>1.21){
        // At chest height and above there is a real drop behind the
        // obstacle. Leave the support in a split stride and let gravity
        // take over instead of driving the feet straight down in a clip.
        for(const space of [.79,.57]){
          const out=front+back+space,h=floor(g,point(from,angle,0,out,top+.12),rise+.7)
          if(h===undefined||Math.abs(h-base)>.49||top-h<.86)continue
          const flight=plan('vault',out,top-.29,point(from,angle,0,out,h))
          if(flight)return flight
        }
      }
      const crossing=plan('vault',length,y)
      if(crossing)return crossing
    }else if(!tuck&&explicit&&rise>=.57){
      // No automatic leap into a void. A deliberate jump can clear a
      // rail to a lower floor when both the exit and descent are open.
      for(const space of [.84,.57]){
        const out=front+back+space
        const landing=floor(g,point(from,angle,0,out,top+.14),rise+8.45)
        if(landing!==undefined&&base-landing>.49&&base-landing<=8.25){
          const p=point(from,angle,0,out,landing)
          const crossing=plan('vault',out,top-.29,p)
          if(crossing)return crossing
        }
      }
    }
  }
  if(explicit&&overHead&&back&&back<.47){
    // No room to stand. Pull up using both hands and a toe, then tuck
    // across the cap and let go above a surveyed landing on the far side.
    for(const space of [.84,.57]){
      const out=front+back+space
      const landing=floor(g,point(from,angle,0,out,top+.12),rise+8.45)
      if(landing===undefined||top-landing<.85||base-landing>8.25)continue
      const t=plan('ledge',out,top-.29,point(from,angle,0,out,landing))
      if(t)return t
    }
  }
  if(explicit&&!tuck&&back&&back<.53&&rise>.8){
    // A vertical riser can be the first hit of a ray exactly at a seam.
    // Measure both sides independently before reserving a shifted landing.
    const out=front+back+.74
    const sample=(side:number)=>floor(g,point(from,angle,side,out,top+.12),rise+8.45)
    const l=sample(-.117),r=sample(.117)
    if(l!==undefined&&r!==undefined&&Math.abs(l-r)>=.083&&Math.abs(l-r)<=.225){
      const h=Math.max(l,r)
      if(base-Math.min(l,r)<=8.25&&top-h>=.68){
        const flight=plan(climb?'ledge':'vault',out,top-.29,point(from,angle,0,out,h))
        if(flight?.lateral)return flight
      }
    }
  }
  if(!sheet&&!climb&&!air&&height<=.57&&back>=.253&&back<.32){
    // Both heel and toe fit on a narrow seat. Bias the root to account
    // for where the shoe lies relative to the hips in standing stance.
    return plan('mount',front+back*.5+.039,top)
  }
  if(sheet||back&&back<.32)return
  // An occupied far side is not a reason to miss a foot-sized step
  // directly ahead. Each inset still needs both soles and a clear sweep.
  if(!climb&&height>.57&&(up||back&&moving&&!explicit))return
  for(const inset of height<=.57?[.349,.30,.26,.22]:[.349]){
    if(!climb&&inset+.09>depth)continue
    const length=front+inset,y=above(length)
    if(y===undefined||Math.abs(y-top)>.11)continue
    const onto=plan(climb?'ledge':'mount',length,y)
    if(onto)return onto
  }
}

export function detect(g:Ground,a:Person,moving:boolean,request:Request='assist'):Traverse|undefined{
  const air=!a.grounded
  if(air&&(!moving||a.vy< -6.8))return
  if(!g.safe(a,1.57,.211)&&(air||g.world.intersectionWithShape(stepCenter(a),id,stepping)))return
  const intent=Math.hypot(a.intent.vx,a.intent.vz)
  const heading=intent>.25?Math.atan2(a.intent.vx,a.intent.vz):a.yaw
  const mid=a.yaw+clamp(delta(heading-a.yaw),-.68,.68)*.5
  const reach=air?.59+Math.min(.316,Math.hypot(a.vx,a.vz)*.074):moving?1.015+Math.min(.218,a.speed*.057):.79
  const origin={x:a.x,y:a.y+(air?1.124-belowSole(a):1.266),z:a.z}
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
    const route=lip(g,a,moving,angle,front,hit.collider.handle,request)
    if(route)return route
  }
}

export type TraverseResult='active'|'hang'|'drop'|'done'|'cancel'|'airborne'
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
  const step=t.kind==='mount'&&t.lead!==undefined&&!t.narrow
  if(t.kind!=='vault'&&!step||t.landing||t.tuck||t.reversing||a.vault<.865)return
  const requested=clamp(a.intent.vx*Math.sin(t.angle)+a.intent.vz*Math.cos(t.angle),0,4.7)
  const speed=moving&&!t.stopping&&requested>.18?Math.min(step?1.68:3.18,Math.max(requested*.59,t.speed*.68),requested):0
  const v=speed*smooth((a.vault-.865)/.135)
  // Feet and headroom are rechecked before extending the landing. A tiny
  // platform still has the original fully tested stopping point available.
  const next=t.travel+v/60
  const at=(d:number)=>{
    const to=point(t.to,t.angle,0,d,t.to.y+.125)
    const y=floor(g,to,.25)
    if(y===undefined)return
    to.y=y
    if(feet(g,to,t.angle))return to
  }
  const ahead=v>0?at(next):undefined
  if(ahead&&sweep(g,a.point(),point(q,t.angle,0,next,q.y+ahead.y-t.to.y))){
    t.travel=next
    let target=next
    for(let i=t.frame+2;i<=t.ticks;i++)target+=speed*smooth((t.progress(i)-.865)/.135)/60
    if(at(target))t.strideEnd=target
    // The gait tracker starts from a planted contact on the completion
    // tick. Do not sample a full free-running gait while it is inactive.
    a.speed=a.vault>=1?v:Math.min(.27,v)
    a.travel+=v/60
    a.vx=Math.sin(t.angle)*v
    a.vz=Math.cos(t.angle)*v
  }
  if(!v)t.strideEnd=Math.max(t.travel,t.strideEnd-.026)
  q.x+=Math.sin(t.angle)*t.travel;q.z+=Math.cos(t.angle)*t.travel
  if(t.travel){
    const support=t.travel===next?ahead:at(t.travel)
    if(support)q.y+=support.y-t.to.y
  }
}
// Before take-off the planted foot can bring the player back. Once in
// flight, a disappearing hold or a newly blocked exit cannot rewind the
// body along the approach curve. Give the current velocity back to walk().
function loseSupport(g:Ground,a:Person,t:Traverse):TraverseResult{
  const prior=at(t,t.progress(Math.max(0,t.frame-1)))
  const velocity=t.frame?Math.hypot(a.x-prior.x,a.z-prior.z)*60:t.speed
  const vy=t.frame?(a.y-prior.y)*60:t.tuck?.vy??0
  const support=g.floor(a.x,a.z,a.y+.06,9)
  finish(a,'drop')
  a.air=1;a.falling=1;a.touch=0;a.canCatch=false
  a.vy=clamp(vy,-5.42,5.48)
  a.vx=Math.sin(t.angle)*clamp(velocity,0,4.75)
  a.vz=Math.cos(t.angle)*clamp(velocity,0,4.75)
  a.descent=Number.isFinite(support)?{floor:support}:undefined
  controlDescent(g,a)
  a.speed=Math.hypot(a.vx,a.vz)
  return 'drop'
}
export function stepTraverse(g:Ground,a:Person,cancel:boolean,pull:boolean,moving=false):TraverseResult{
  const t=a.climb
  if(!t)return 'cancel'
  a.speed=a.vx=a.vy=a.vz=a.turn=a.request=0
  a.grounded=false;a.air=0
  a.stride.reset()
  const ledge=t.kind==='ledge'
  if(t.phase==='release')return letGo(g,a,t)
  if(ledge&&t.phase==='approach'&&pull&&t.gripTicks-t.frame<=10)t.queuedPull=true
  if(ledge&&t.phase==='hang'){
    if(!contacts(g,t))return finish(a,'drop')
    if(cancel)return letGo(g,a,t)
    // Hold forward through the catch to climb in one action. Releasing
    // the stick preserves the hanging affordance. A slightly early second
    // jump belongs to this catch, never to the first step on the roof.
    const inward=a.intent.vx*Math.sin(t.angle)+a.intent.vz*Math.cos(t.angle)
    t.forwardTicks=moving&&inward>Math.max(.28,.61*Math.hypot(a.intent.vx,a.intent.vz))?(t.forwardTicks??0)+1:0
    if(!(pull||t.queuedPull||t.forwardTicks>=9)||!landingClear(g,t))return 'hang'
    t.phase='pull'
  }
  const committed=t.tuck||a.vault>(t.kind==='vault'?.41:t.kind==='mount'?.56:t.over?.62:.75)
  if(cancel){
    if(committed)t.stopping=true
    else if(t.airStart&&t.phase==='approach')return loseSupport(g,a,t)
    else t.reversing=true
  }
  if(!t.reversing){
    const supported=contacts(g,t)
    if(!supported||!landingClear(g,t)){
      if(committed||t.airStart||!supported&&ledge&&t.phase==='pull')return loseSupport(g,a,t)
      t.reversing=true
    }
  }
  const frame=Math.max(0,Math.min(t.ticks,t.frame+(t.reversing?-1:1)))
  const u=t.progress(frame)
  const next={...at(t,u)}
  a.vault=u
  if(t.tuck){
    a.air=1
    a.speed=t.tuck.velocity
    a.vy=(next.y-a.y)*60
  }
  carryThrough(g,a,t,next,moving)
  if(!sweep(g,a.point(),next,t)){
    a.vault=t.progress(t.frame)
    if(committed||t.airStart||t.reversing)return loseSupport(g,a,t)
    t.reversing=true
    return 'active'
  }
  t.frame=frame
  a.place(next)
  a.yaw=t.initial+delta(t.angle-t.initial)*smooth(u/.18)
  if(!frame){
    const floorY=nearStep(t)||t.liftShins?floor(g,{...a.point(),y:a.y+.125},.25):undefined
    const supported=floorY!==undefined&&Math.abs(floorY-a.y)<.078&&!g.world.intersectionWithShape(stepCenter(a),id,stepping)
    return finish(a,supported||feet(g,a,t.initial)?'cancel':'drop')
  }
  if(frame===t.ticks){
    if(t.landing){
      const prior=at(t,t.progress(t.ticks-1))
      const speed=t.stopping?0:clamp(Math.hypot(a.x-prior.x,a.z-prior.z)*60,.46,2.8)
      finish(a,'drop')
      a.descent={floor:t.landing.y,treadAxis:t.lateral?t.angle:undefined}
      a.falling=1;a.touch=0;a.speed=speed;a.air=1;a.vy=clamp((a.y-prior.y)*60,-4.3,-1.6)
      a.vx=Math.sin(t.angle)*speed;a.vz=Math.cos(t.angle)*speed
      controlDescent(g,a)
      a.speed=Math.hypot(a.vx,a.vz)
      return 'airborne'
    }
    if(t.tuck){
      a.speed=moving&&!t.stopping?t.tuck.velocity*.72:0
      a.vx=Math.sin(t.angle)*a.speed;a.vz=Math.cos(t.angle)*a.speed
    }
    return finish(a,t.stopping?'cancel':'done')
  }
  if(ledge&&frame===t.gripTicks){
    if(t.reversing)return letGo(g,a,t)
    t.phase='hang'
    return 'hang'
  }
  t.phase=u<(ledge?hold:.28)?'approach':t.kind==='vault'&&u>=.58?'descent':'pull'
  return 'active'
}
