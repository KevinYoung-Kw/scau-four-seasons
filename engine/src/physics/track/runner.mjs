// SPDX-License-Identifier: MIT
// The physics clock and input queue must keep running while WebGL paints.
// Only one presentation request may be pending. Never queue up a movie
// of stale frames when a tab is backgrounded, paused or resized.
import {cars,dt,walls} from './vehicle.mjs'
import {bodyPlanes} from './contact.mjs'
import {useTruss} from './truss.mjs'
import {warmSupports} from './envelope.mjs'
import {parked,snapshot,newMarks} from './pose.mjs'
import {Run} from './run.mjs'

let run,epoch,control,goal,waiting=false,active=false,dirty=false
// Bound unseen simulation time when the renderer or tab stalls. A delayed
// frame must not make a whole impact run to completion behind a frozen
// image. The next request resumes at the exact next fixed step. Explicit
// replay seeks have their own goal and do not use this live limit.
// In real time a late render can skip poses but cannot cap elapsed time.
const lead=Math.round(.1/dt)
let ceiling=lead,advance=0,coastEnd
let trailA,trailB,replayInput,warm=false
let then=0,credit=0,timer,queued=false,lastSent=0,spacing=0
const channel=new MessageChannel()
function wake(ms=0){
  if(queued)return
  if(timer!==undefined){clearTimeout(timer);timer=undefined}
  if(ms>0){timer=setTimeout(()=>{timer=undefined;wake()},ms);return}
  queued=true
  channel.port2.postMessage(0)
}
function needsSkin(c){
  if(c.version||c.damage||c.foil||c.p.generic&&(!warm||!c.lite||c.fall||c.steer))return true
  // While manually approaching the obstacle, request no pristine mesh
  // that could occupy the only worker at the instant of first contact.
  if(c.realtime&&!control.auto&&!c.wing&&!c.p.generic&&!c.events.length)return false
  const p=bodyPlanes(c,c.walls??walls,c.nearby)
  return !!(p.faces.length||p.solids?.length)
}
function send(){
  const {car,other,stats,history}=run
  const a=snapshot(car,control.beams),b=other&&snapshot(other,control.beams)
  trailA=newMarks(a,trailA)
  if(b)trailB=newMarks(b,trailB)
  const buffers=[a.data.buffer]
  if(b)buffers.push(b.data.buffer)
  const project=needsSkin(car)||!!other&&needsSkin(other)
  postMessage({epoch,a,b,stats,history:control.beams?history:null,step:car.steps,project,resting:run.resting,rigid:(warm||car.realtime)&&car.lite&&!project},buffers)
  lastSent=performance.now()
  ceiling=run.config.realtime?Infinity:car.steps+lead*(car.lite?3:1)
  waiting=dirty=false
}
function pump(){
  queued=false
  if(!run||!active)return
  if(warm&&!waiting)return
  const now=performance.now()
  if(goal==null&&run.resting&&parked(run,control)){
    if(waiting&&dirty)send()
    return
  }
  if(goal==null&&run.car.steps>=ceiling){
    credit=0;then=now
    if(!waiting)return
    send()
  }
  // Realtime keeps elapsed time even across an expensive solver batch.
  // Catch up in short interruptible batches. The fixed step is always
  // 1/360 s. Back pressure never changes a constraint's integration dt.
  if(goal==null&&!control.paused){
    const seconds=(now-then)*.001
    credit=run.config.realtime?credit+seconds:Math.min(.1,credit+seconds*(control.slow?.1:1))
  }
  then=now
  const until=now+7
  while(goal!=null?run.car.steps<goal:credit>=dt&&!control.paused){
    run.step(replayInput??control)
    dirty=true
    if(warm&&run.stats.firstHit===run.car.steps)goal=run.car.steps
    if(goal==null){
      credit-=dt
      if(run.stats.firstHit===run.car.steps&&waiting){
        send()
        break
      }
      if(parked(run,control)||run.car.steps>=ceiling){credit=0;break}
    }
    if(performance.now()>=until)break
  }
  if(goal!=null){
    if(run.car.steps<goal){wake();return}
    goal=null;replayInput=null;then=performance.now();dirty=true
    // Retained coasting time counts toward the live window. Do not
    // increase input latency by buffering it a second time.
    const held=coastEnd==null?0:Math.max(0,(coastEnd-performance.timeOrigin-then)*.001)
    credit=control.paused?0:Math.max(0,advance-held)
    advance=0;coastEnd=undefined
  }
  // An idle lane need not consume a full deformed mesh for each
  // successive 2.78 ms step. Phase the requests within a worker group.
  // Contact resolution and all damage events still run every step.
  if(waiting&&dirty&&(warm||control.paused||control.beams||
     run.resting||run.car.steps>=ceiling||performance.now()-lastSent>=spacing))send()
  if(!warm&&!run.resting&&!control.paused&&run.car.steps<ceiling)wake(credit>=dt?0:Math.min(8,(dt-credit)*(control.slow?10000:1000)))
}
channel.port1.onmessage=pump

self.onmessage=({data:m})=>{
  if(m.type==='boot'){
    if(m.module)useTruss(m.module)
    postMessage({ready:true})
    return
  }
  if(m.type==='reset'){
    for(const id of m.drop)delete cars[id].fittings
    for(const p of Object.values(m.profiles))warmSupports(p.fittings)
    Object.assign(cars,m.profiles)
    trailA=trailB=null
    replayInput=null;warm=false;advance=0;coastEnd=undefined
    run=new Run(m.config)
    ceiling=m.config.realtime?Infinity:lead
    epoch=m.epoch;control=m.control
    goal=null;credit=0;then=performance.now();active=false;dirty=waiting=false
    postMessage({epoch,loaded:true})
    return
  }
  if(m.type==='seek'){
    if(!run||m.epoch<epoch)return
    trailA=trailB=null
    epoch=m.epoch
    if(m.goal<run.car.steps)run=new Run(run.config)
    run.resting=false
    run.restPose=null
    replayInput=m.previous;warm=false
    goal=m.goal
    advance=m.advance??0;coastEnd=m.coastEnd
    control=m.control
    credit=0;active=waiting=true
  }
  if(!run||m.epoch!==epoch)return
  if(m.type==='play'&&warm&&run.config.realtime){
    // Start the live solver when the first buffered image is displayed.
    // Waiting for a free mesh slot first would throw away the head start.
    warm=false
    then=performance.now()
    credit=0
    ceiling=run.car.steps+3*lead
  }
  if(m.type==='next'){
    spacing=m.spacing||0
    if(warm&&!m.warm){credit=0;then=performance.now()}
    warm=!!m.warm&&goal==null&&control.auto&&!control.paused
    if(warm){
      // Advance every fixed step and save selected poses while the
      // loading screen is still up. Stop exactly on initial contact.
      const age=run.car.steps-(run.stats.firstHit??Infinity)
      const stride=run.config.lite?(age<0?10:age<10?12:32):6
      goal=run.car.steps+(run.car.steps?stride:1)
    }
    if(!active){active=true;then=performance.now()}
    waiting=true
  }
  if(m.type==='control'||m.type==='single'){
    if(warm){warm=false;goal=null;credit=0;then=performance.now()}
    if(run.resting||control.paused!==m.control.paused||control.slow!==m.control.slow){
      credit=0;then=performance.now()
    }
    if(goal!=null&&control.auto&&!m.control.auto){
      goal=null;dirty=true
      ceiling=run.config.realtime?Infinity:run.car.steps+lead
    }
    if(control.beams!==m.control.beams)dirty=true
    control=m.control
    run.car.wet=control.wet
    if(run.other)run.other.wet=control.wet
    if(m.type==='single'){
      run.resting=false
      run.restPose=null
      goal=(goal??run.car.steps)+1
    }
  }
  wake()
}
