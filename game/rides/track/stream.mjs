// SPDX-License-Identifier: MIT
import {cars,dt} from './vehicle.mjs'
import {present,surfacePose,joinMarks,between} from './pose.mjs'
import {partitionSkin} from './project.mjs'

// The OS may expose fewer cores or omit its memory hint altogether.
// Bound the number of full-resolution model replicas. A coarse pointer
// also covers tablets that request a desktop user agent.
export function concurrency(cores,ram,mobile){
  // Leave room for the physics clock, GPU command submission and UI.
  // Never infer a large memory budget from core count alone.
  // Logical processors can include SMT siblings and efficiency cores.
  // A second full set of three panel jobs can starve contact integration
  // and GL submission even on a 16-thread desktop.
  const limit=mobile?(ram>=6||ram>=4&&cores>=8?2:1):
    ram<=2?1:ram<=4?2:cores>=20&&ram>=8?6:4
  return Math.max(1,Math.min(limit,Math.floor(((cores||4)-2)/2)))
}

// A distinct opponent needs its own material binding. Divide a single
// worker budget between both cars and send each binding only to the
// workers using it. Identical cars can reuse a single partition.
export function projectionPlan(skins,names,cores,ram,mobile){
  const count=concurrency(cores,ram,mobile)
  const parallel=mobile&&cores>=6&&(ram??4)>=4
  const mixed=names.length===2
  const desktop=!mobile&&count>=4
  const wide=mobile?cores>=12&&ram>=8:count>=6
  const plans=[]
  function add(id,lanes){
    const start=plans.length,info=skins[id]
    const split=lanes>1&&partitionSkin(info,lanes)
    if(split)for(const part of split.lanes)plans.push({[id]:part})
    else plans.push({[id]:info})
    return {start,size:plans.length-start,order:split?.order}
  }
  if(mixed){
    if(!parallel&&!desktop){
      const whole={start:0,size:1}
      return {plans:[skins],a:whole,b:whole,slots:count}
    }
    // Spend a spare core on the larger shell if there is room. Coupled
    // nose and foil constraints always stay in one piece.
    const vertices=id=>skins[id].parts.reduce((n,p)=>n+p.rest.length,0)
    const first=wide&&vertices(names[0])>=vertices(names[1])
    const a=add(names[0],first?2:1),b=add(names[1],wide&&!first?2:1)
    return {plans,a,b,slots:mobile?count:Math.floor(count/plans.length)}
  }
  // On wider desktop CPUs spend the same worker budget on independent
  // panels of each frame first. Six complete copies increase latency and
  // memory under pressure. Coupled surfaces stay whole and use at most
  // three independent poses, each with its own scratch workspace.
  // A four-core phone can split a heavy shell in two while keeping
  // just one copy. Small shells do not justify another worker.
  const split=desktop||mobile&&cores>=4&&(ram??4)>=2
  const lanes=split?(wide?3:2):1
  const a=add(names[0],lanes)
  const slots=mobile?(parallel&&skins[names[0]].wing?2:count):Math.min(3,Math.floor(count/a.size))
  return {plans,a,b:a,slots}
}

function bufferAt(spec,buffers,i){
  const k=i-spec.start
  if(k<0||k>=spec.size)return
  return spec.order?buffers?.[k]:buffers
}

function join(spec,results,id){
  const {start,size,order}=spec
  if(!order)return results[start][id]
  const group=results.slice(start,start+size)
  const starts=new Int32Array(order.length),indices=new Uint32Array(size)
  for(let i=0;i<order.length;i++){
    const k=order[i]
    starts[i]=group[k][id].starts[indices[k]++]
  }
  return {order,starts,result:group.map(r=>r[id].result),used:group.map(r=>r[id].used)}
}

// Hold a short window of completed poses. Epochs make a model switch,
// reset or a second drag of the replay slider supersede outstanding work.
export async function stream(module,describe,onFailure,notify=()=>{}){
  if(typeof Worker!=='function')return null
  let thread
  try{
    thread=new Worker(new URL('./runner.mjs',import.meta.url),{type:'module'})
    await new Promise((resolve,reject)=>{
      thread.onmessage=({data})=>{if(data.ready)resolve()}
      thread.onerror=reject
      thread.postMessage({type:'boot',module})
    })
  }catch(error){
    thread?.terminate()
    console.warn('试车场切换至单线程模式',error)
    return null
  }
  let trailA,trailB
  let epoch=0,ready=false,waiting=false,next,last
  const installed=new Map()
  const post=(type,args)=>thread.postMessage({type,epoch,...args})
  const mobile=!!navigator.userAgentData?.mobile||matchMedia('(pointer: coarse)').matches
  let group=[],key,loaded,resolve,seq=0,shown=0,selected
  // Chassis, wheels and detached bodies all use the same display tick.
  // During manual real-time collisions, keep the heavy shell samples
  // separately so an occupied mesh worker cannot block the physics feed.
  const frames=[],storageA={},storageB={}
  let shownTime,latency=0,cursor,lastDraw,interval=0,playing=false
  let lead=0,liveLead=0,priming=false,lite=false,realtime=false,coasting=false,resume
  // Only the automatic launch page may buffer physics during WebGL
  // compilation. Manual restarts and throttle input never wait here.
  function prepared(){
    return !priming||!group.length||frames.length>=60||
      frames.at(-3)?.a.events.length||frames.at(-1)?.step*dt>=1.15||
      frames.length>=5&&frames[frames.length-5].slot
  }
  function prime(){
    if(last.slow||!priming||prepared())return
    return new Promise(resolve=>{
      const timer=setTimeout(()=>resume?.(),realtime?2900:1200)
      resume=()=>{clearTimeout(timer);resume=null;resolve()}
    })
  }
  function setDelay(input){
    // Buffer the approach to a scripted barrier. A takeover goes to
    // the solver immediately, with only a short display lead. Normal
    // free driving and exact replay stepping have no pre-roll.
    latency=input.paused||input.beams?0:
      input.auto&&!input.drive&&!input.brake&&!input.steer?lead:liveLead
  }
  // Only the normal display modes can stretch the gap between two poses.
  // In real time the display follows elapsed time, even through contact.
  let startStep,startTime,buffered=false,resting=false
  const panels=[]
  const realtimeDrive=()=>realtime&&!last.auto&&!last.beams&&!last.paused
  function samplePanels(packet){
    return realtimeDrive()&&packet.project&&packet.stats.firstHit!=null&&
      !packet.a.wing&&!packet.b?.wing&&packet.step>=packet.stats.firstHit
  }
  function driveStep(){
    const now=performance.now()
    if(startTime==null){
      startTime=now+(realtimeDrive()&&!buffered?liveLead:0)
      buffered=false
      startStep=Math.max(shownTime??0,frames[0].step)
    }
    const rate=(!realtime&&last.slow?.1:1)/(dt*1000)
    const desired=startStep+(now-startTime)*rate
    const firstHit=!lite&&frames.at(-1).a.events.length&&frames.find(p=>p.a.events.length)
    if(lite&&!realtime&&desired>frames.at(-1).step+rate*20){
      // Never pay back a stalled display by racing through a later turn.
      startTime=now
      startStep=frames.at(-1).step
    }
    return Math.max(frames[0].step,Math.min(desired,firstHit?firstHit.step:frames.at(-1).step))
  }
  function clock(now,exact){
    if(!frames.length||exact)return Infinity
    const start=frames[0],end=frames.at(-1)
    const gap=lastDraw==null?0:Math.min(50,Math.max(0,now-lastDraw))
    lastDraw=now
    cursor??=start.at
    if(end===start)return cursor
    // Keep roughly one additional completed interval in reserve once
    // the costly first contact is past. A long initial lead must not
    // block a group of fast workers or bunch samples into bursts.
    // The first lightly loaded projection underestimates the cold cost
    // of the first fracture. Don't consume the approach reserve before
    // any loaded panel has been solved.
    const hit=end.a.events[0]?.step
    const impact=hit!=null&&end.step-hit<38
    const reserve=end.slot&&hit!=null&&!impact?Math.min(latency,interval*(group.length+1.4)):latency
    const want=now-reserve
    // Render against sample time, not the order in which workers finish.
    // Absorb a late panel over the following draws instead of skipping
    // straight to the impact. A short reserve covers an in-flight pose.
    const room=end.at-cursor
    if(!playing&&want<=cursor)return cursor
    playing=true
    // Change rate gradually if the workers' latency changes. Never
    // stop an in-progress motion to rebuild the queue.
    let advance=gap*Math.max(.72,Math.min(1.3,1+(want-cursor-gap)/210))
    if(end.slot&&room>0&&(frames.length===2||room<=gap*1.5)){
      // The first loaded solve can be much slower than subsequent
      // ones. Include the running jobs in the estimated completion time.
      if(end.limit==null){
        let first=Infinity,loaded=impact
        for(const {job} of group)if(job?.epoch===epoch&&job.seq>end.seq){
          first=Math.min(first,job.at)
          // A first fracture can already be in flight while the last
          // completed pose is still an unloaded approach.
          if(hit==null&&job.a.events.length)loaded=true
        }
        const busy=Number.isFinite(first)?Math.max(0,first+interval*group.length-now):interval
        const span=Math.min(1800,Math.max(interval*(loaded?2.65:1.75),busy)+Math.min(64,interval*.5))
        end.limit=Math.max(end.at+reserve,now+span)
      }
      const remaining=Math.max(1,end.limit-now+gap)
      if(remaining>gap)advance=Math.min(advance,room*gap/remaining)
    }
    cursor=Math.min(end.at,cursor+Math.max(0,advance))
    return cursor
  }
  function drain(){
    for(const p of panels)recycle(p)
    resting=buffered=false
    panels.length=0
    for(const p of frames)recycle(p)
    frames.length=0
    startTime=shownTime=cursor=lastDraw=undefined
    interval=0;playing=false
  }
  function accept(packet){
    if(packet.epoch!==epoch){recycle(packet);return}
    if(packet.panel){
      packet.left.sampled=true
      if(packet.right)packet.right.sampled=true
      let i=panels.length
      while(i&&panels[i-1].step>packet.step)i--
      panels.splice(i,0,packet)
      if(panels.length>5)recycle(panels.shift())
      notify()
      return
    }
    if(packet.seq<=shown){recycle(packet);return}
    if((priming||realtimeDrive()&&group.length)&&!packet.slot){
      // Retain rigid poses in the short interpolation window too.
      frames.push(packet)
      if(!priming)notify()
      request()
      return
    }
    if(!packet.slot||last.paused||last.beams){
      if(!next||packet.seq>next.seq){recycle(next);next=packet;notify()}
      else recycle(packet)
      return
    }
    const cost=(performance.now()-packet.at)/Math.max(1,group.length)
    interval=Math.max(cost,.91*interval)
    let i=frames.length
    while(i&&frames[i-1].seq>packet.seq)i--
    frames.splice(i,0,packet)
    notify()
  }
  function discard(){
    for(const slot of group)for(const w of slot.workers)w.terminate()
    group=[]
    resolve?.()
  }
  function fallback(e){
    console.warn('车身投影切换至前台',e)
    // Keep the newest unpainted pose, particularly when a paused seek
    // is the only packet the solver will send. Rebuild it in draw().
    for(const packet of [selected,...group.map(s=>s.job)]){
      if(packet?.epoch===epoch&&packet.seq>shown&&(!next||packet.seq>next.seq))next=packet
    }
    selected=null
    discard()
    key=null
    notify()
  }
  function project(packet){
    packet.seq=++seq
    if(!packet.project||!group.length){accept(packet);return}
    const slot=group.find(q=>q.ready&&!q.job)
    // The F1 wing carries separate world-space pieces with a changing
    // vertex layout. Keep those pieces in the same job as the chassis.
    if(samplePanels(packet)){
      frames.push({...packet,moving:true})
      notify()
      packet.panel=true
      if(!slot){request();return}
    }else if(!slot){selected=packet;return}
    slot.job=packet
    const a=surfacePose(packet.a),b=packet.b&&surfacePose(packet.b)
    slot.results=[]
    const spare=slot.free.pop()
    slot.pending=slot.workers.length
    for(let i=0;i<slot.workers.length;i++){
      const left=bufferAt(slot.a,spare?.left,i)
      const right=b&&bufferAt(slot.b,spare?.right,i)
      const transfer=[]
      if(left)transfer.push(left.buffer)
      if(right)transfer.push(right.buffer)
      slot.workers[i].postMessage({epoch,a,b,left,right},transfer)
    }
    // Once a pose owns its buffer, fill a different idle slot immediately.
    // Waiting for the next draw here serialises the whole pipeline when
    // the simulation takes longer than the display refresh interval.
    if(!last.paused&&!next)request()
  }
  function recycle(frame){
    const slot=frame?.slot
    // A refill can reach the worker before the display consumes the
    // previous result. Retain both returned buffers in that case.
    if(!slot||slot.free.length>=2)return
    slot.free.push({left:frame.left.result,right:frame.right?.result})
  }
  function request(){
    if(resume&&prepared())resume()
    if(!ready||waiting||selected||frames.length>=64)return
    if(priming&&prepared())return
    if(frames.length>=5&&frames[frames.length-5].slot)return
    if(!priming&&group.length&&!group.some(s=>s.ready&&!s.job)&&
        !(realtimeDrive()&&(frames.at(-1)?.moving||group.some(s=>s.job&&samplePanels(s.job)))))return
    // On arrival at the barrier the first material request has no
    // timing history. Space it and its successor by up to four physics
    // ticks so they don't consume every slot with adjacent 360 Hz poses.
    // The renderer is capped at one draw per 13 ms. Single steps, seeks
    // and the solver itself never use this presentation spacing.
    const projecting=frames.at(-1)?.slot||group.some(s=>s.job)
    const minSpacing=projecting&&!last.paused&&!last.beams?1000/90:0
    const spacing=priming?15:realtimeDrive()?18:Math.max(minSpacing,Math.min(24,.47*interval))
    post('next',{warm:priming&&!last.slow,spacing})
    waiting=true
  }
  function done(slot,index,data){
    if(!group.includes(slot))return
    if(data.error&&(data.epoch===epoch||!slot.ready&&data.epoch===slot.epoch)){
      fallback(data.error);return
    }
    if(data.ready){
      if(data.epoch!==slot.epoch||++slot.loaded!==slot.workers.length)return
      slot.ready=true
      if(group.every(s=>s.ready))resolve()
      notify()
    }else{
      const packet=slot.job
      if(!packet||packet.epoch!==data.epoch)return
      slot.results[index]=data
      if(--slot.pending)return
      slot.job=null
      const {results}=slot
      slot.results=null
      if(!results.some(r=>r.error)){
        // Wait for all panels and both vehicles of this exact pose.
        packet.left=join(slot.a,results,'a')
        if(packet.b)packet.right=join(slot.b,results,'b')
        packet.slot=slot
        packet.left.id=packet.seq
        if(packet.right)packet.right.id=packet.seq
        accept(packet)
      }
    }
    if(selected&&slot.ready){
      const packet=selected
      selected=null
      project(packet)
    }
    // Refill after an expensive projection without waiting for another
    // UI refresh. No timers or input polling are needed on the main thread.
    if((next?.project||frames.length)&&!last.paused)request()
  }
  function setup(config){
    const names=[config.model]
    if(config.test===3&&config.target&&config.target!==config.model)names.push(config.target)
    const id=names.join(':')
    const fresh=key!==id
    let plans,profiles
    if(fresh){
      discard()
      key=id
      const skins=Object.fromEntries(names.map(n=>[n,describe(n)]))
      profiles=Object.fromEntries(names.map(n=>[n,cars[n]]))
      const layout=projectionPlan(skins,names,navigator.hardwareConcurrency,navigator.deviceMemory,mobile)
      plans=layout.plans
      for(let n=0;n<layout.slots;n++){
        const slot={workers:[],free:[],a:layout.a,b:layout.b}
        group.push(slot)
        for(let i=0;i<plans.length;i++){
          const worker=new Worker(new URL('./painter.mjs',import.meta.url),{type:'module'})
          worker.onmessage=e=>done(slot,i,e.data)
          worker.onerror=e=>{if(group.includes(slot))fallback(e)}
          slot.workers.push(worker)
        }
      }
    }
    if(!group.length)return
    resolve?.()
    loaded=new Promise(r=>resolve=r)
    for(const slot of group){
      slot.ready=false;slot.epoch=epoch;slot.loaded=0;slot.job=null;slot.results=null
      slot.workers.forEach((w,i)=>w.postMessage({epoch,config,module:fresh?module:null,skins:plans?.[i],profiles}))
    }
  }
  thread.onmessage=({data})=>{
    if(data.epoch!==epoch)return
    if(data.loaded){ready=true;if(priming)request();notify()}
    else{
      data.at=performance.now()
      if(realtime&&resting&&!data.resting)startTime=undefined
      resting=data.resting
      trailA=joinMarks(data.a,trailA)
      if(data.b)trailB=joinMarks(data.b,trailB)
      waiting=false
      // A rewind echoes the last retained pose. Keep it visible until
      // the first later physics tick, even if the echoed mesh is busy.
      const tail=frames.at(-1)
      if(realtimeDrive()&&tail?.step===data.step&&tail.epoch!==epoch){request();return}
      project(data)
    }
  }
  thread.onerror=e=>{
    thread.terminate()
    discard()
    onFailure(new Error(`${e.filename}:${e.lineno} ${e.message}`))
  }
  function seek(goal,input,previous){
    // A P takeover before contact has the same coasting controls as
    // the demo. Keep only that identical short prefix during the rewind.
    // Never reuse a predicted impact, a towed run or a pedal/steer input.
    const prefix=[]
    const start=shownTime,time=startTime,origin=startStep
    if(previous&&coasting&&!input.paused&&!input.beams&&!input.drive&&!input.steer&&!input.brake&&
        !previous.paused&&!previous.beams&&previous.wet===input.wet&&time!=null){
      for(const p of frames){
        if(p.project||p.slot||p.stats.firstHit!=null||p.step>start+liveLead/(1000*dt))break
        prefix.push(p)
      }
    }
    epoch++
    recycle(next)
    trailA=trailB=null
    drain()
    priming=false
    setDelay(input)
    next=selected=null;ready=waiting=true;last=input
    // Restore the short interpolation window during a demo takeover.
    // Its first tick is recomputed with the new controls, never borrowed
    // from a predicted crash past the driver's point of intervention.
    const advance=previous&&realtimeDrive()?liveLead*.001:0
    let coastEnd
    if(prefix.length>=3){
      frames.push(...prefix)
      shownTime=start;startTime=time;startStep=origin
      goal=prefix.at(-1).step
      coastEnd=performance.timeOrigin+time+(goal-origin)*dt*1000
      notify()
    }else buffered=!!advance
    post('seek',{goal,control:input,previous,advance,coastEnd})
  }
  function control(input,single=false){
    if(!single&&last&&Object.keys(input).every(k=>input[k]===last[k]))return
    if(last?.auto&&!input.auto&&lead&&shownTime!=null&&frames[0]&&!frames[0].a.events.length){
      // The demo can be ahead of the visible driver. Drop speculative
      // impacts and apply the driver's input at the displayed tick.
      return seek(Math.ceil(shownTime),input,last)
    }
    if(!last||last.paused!==input.paused||last.slow!==input.slow||last.beams!==input.beams||single)
      startTime=undefined
    priming=false
    setDelay(input)
    last=input
    post(single?'single':'control',{control:input})
  }
  return {
    control,ready:()=>loaded,prime,
    reset(config,input){
      epoch++
      recycle(next)
      drain()
      realtime=!!config.realtime
      coasting=realtime&&config.test===3&&!config.gate
      lite=!!config.lite||realtime
      lead=config.test===3?(config.target?390:245):0
      liveLead=config.test===3?64:0
      if(realtime){
        const impactLead=config.target?(mobile?138:83):(mobile?96:63)
        liveLead=config.test===3?impactLead:22
      }
      setDelay(input)
      priming=!!(input.auto&&latency&&!input.paused)
      trailA=trailB=null
      ready=waiting=false;next=selected=null;last=input
      const profiles={},drop=[]
      const names=[config.model,config.test===3&&config.target]
      for(const id of installed.keys())if(!names.includes(id)){
        installed.delete(id)
        drop.push(id)
      }
      for(const id of names){
        if(!id||installed.get(id)===cars[id].fittings&&installed.has(id))continue
        profiles[id]=cars[id]
        installed.set(id,cars[id].fittings)
      }
      post('reset',{profiles,drop,config,control:input})
      try{setup(config)}catch(e){fallback(e)}
    },
    seek,
    read(car,other,input,now){
      if(priming&&realtime&&!last.slow)post('play')
      priming=false
      control(input)
      const exact=input.paused||input.beams||now==null||!group.length
      if(next){
        const packet=next
        next=null
        if(exact||!packet.project&&!latency){
          for(let i=frames.length-1;i>=0;i--)if(frames[i].seq<packet.seq)recycle(frames.splice(i,1)[0])
        }
        let i=frames.length
        while(i&&frames[i-1].seq>packet.seq)i--
        frames.splice(i,0,packet)
      }
      const first=frames[0]
      const driving=!exact&&first&&(lite||!first.a.events.length&&!first.b?.events.length&&first.stats?.firstHit==null)
      let target=driving?driveStep():clock(now,exact)
      if(driving&&frames.at(-1)?.moving&&!panels.length){
        // Don't draw an intact nose on the far side of a wall while
        // the very first crushed skin is in flight. Never rebase the clock.
        const firstPanel=frames.find(p=>p.moving)
        if(firstPanel&&firstPanel!==first)target=Math.min(target,firstPanel.step-.01)
      }
      while(frames.length>=2&&(exact||(driving?frames[1].step:frames[1].at)<=target))recycle(frames.shift())
      request()
      const [packet,b]=frames
      if(!packet)return
      const key=driving?'step':'at'
      const t=b?Math.max(0,Math.min(1,(target-packet[key])/Math.max(.01,b[key]-packet[key]))):0
      if(driving){
        lastDraw=now
        cursor=t?packet.at+t*(b.at-packet.at):packet.at
        playing=true
      }
      if(b)notify()
      if(!b)cursor=packet.at
      const time=t?packet.step+(b.step-packet.step)*t:packet.step
      const seq=t?b.seq:packet.seq
      if(seq<=shown&&time===shownTime)return
      shown=seq;shownTime=time
      while(panels.length>=2&&panels[1].step<=time)recycle(panels.shift())
      const upcoming=!packet.slot&&frames.find(p=>p.slot)
      // A cracked pane has an exact impact origin as soon as the
      // solver sends the pose. Prepare the branches while the full
      // shells are projected, without showing a later damage state.
      let newest=frames.at(-1)
      for(const {job} of group)if(job?.epoch===epoch&&job.seq>newest.seq)newest=job
      function show(c,peer,key,side,storage){
        const a=packet[key]
        const sample=panels[0]
        const frame=packet.moving?sample?.[side]:packet[side]
        const later=b?.moving?sample?.[side]:b?.[side]
        present(c,t?between(c,a,b[key],t,storage):a,peer)
        c.projected=t&&frame&&later&&frame!==later?{...frame,next:later,t}:frame
        c.approachSkin=!frame&&(packet.moving||!!(t&&later)||!!(lite&&packet.rigid))
        c.upcomingSkin=upcoming?.[side]
        c.upcomingJoints=newest!==packet?newest[key]?.joints:null
        c.inspected=a.inspect
        c.poseTime=time
        c.displayMix=t||1
      }
      show(car,other,'a','left',storageA)
      if(packet.b)show(other,car,'b','right',storageB)
      return packet
    }
  }
}
