import {World} from '../kernel/world'
import {enterWorld} from './entry'
import {isSeason} from '../systems/weather'
import {vehicleDirectory,type VehicleFilter} from '../systems/vehicleDirectory'
import {eventCatalog} from '../kernel/catalog'
import {characterDirectory} from '../systems/characterDirectory'
import {attachAtelier} from './atelier'
import {attachAdmission,localStudent} from './admission'
import {studentPrint} from './studentPrint'
import {opening} from './admissionLook'
import {createAuthoring} from '../authoring/session'
import {ready} from '../kernel/physics'
import {Playback} from '../kernel/replay'
import {DT,type Cmd,type Recording} from '../kernel/protocol'
import {View} from '../view/scene'
import {assets,resources,params,route,manifest,inflate,mapId} from './assets'
import {Transit} from '../view/transit'
import {attachScreen} from './display'
import {status,handOver,coverOpening} from './arrival'
import {personalStyle,keepStyle} from './wardrobe'
import {Pacing} from './pacing'
import {pick} from '../view/pick'
import {Controls} from './input'
import {CampusRoom} from '../online/client'
import {HUD} from '../ui/hud'
import {loadJournal} from '../ui/stampArt'
import './style.css'
import '../ui/phone.css'
import '../ui/football.css'
import '../ui/worldMap.css'
import '../ui/studio.css'
import '../ui/device.css'
import '../ui/gear.css'
import '../ui/pocket.css'
import '../ui/tasks.css'
import '../ui/community.css'
import '../ui/phoneWalk.css'
import '../ui/launcher.css'
import '../ui/dressing.css'
import '../ui/mobility.css'
import '../ui/viewfinder.css'
import '../ui/footprints.css'
import '../ui/rhythm.css'

declare const __SPATIAL__:boolean,__MOVEMENT__:boolean

async function start(){
  const [data]=await Promise.all([assets(),ready()])
  status(82,'准备场地')
  const w=new World(data.def,params.has('debug'))
  const movement=__MOVEMENT__&&params.get('movement')==='1'&&w.def.id==='campus'
  const capture=params.has('capture'),initial=capture?w.save():undefined
  let playback:Playback|undefined
  const student=capture||!data.atelier||w.def.id!=='campus'?{}:localStudent()
  const preferred=personalStyle(data.art?.list)
  const chosen=params.get('character')??(capture||!preferred?manifest.preview?.character:undefined)
  const lead=chosen&&data.art?.list.flatMap(row=>row.clothes).find(o=>o.id===chosen||o.id===chosen+'-home')
  if(student.portrait)w.request({type:'portrait',id:'player',appearance:student.portrait,replace:true})
  if(lead)w.run({type:'appearance',model:'custom',asset:lead.asset})
  else if(preferred&&!capture)w.request({type:'appearance',...preferred})
  w.events.subscribe(batch=>{
    if(!capture&&w.state.appearance&&batch.some(e=>e.type==='appearance.changed'&&e.origin==='player'))
      keepStyle(w.state.appearance)
  })
  enterWorld(w,route)
  const season=params.get('season')
  if(!route.startsWith('here_')&&isSeason(season))w.run({type:'season',value:season})
  status(86,'绘制街景')
  attachScreen()
  const compact=matchMedia('(pointer: coarse)').matches||innerWidth<700
  const layer=__MOVEMENT__&&movement?await import('../../next/src/project'):undefined
  const atLink=route.startsWith('here_')
  if(!atLink)layer?.startAtCourtyard(w)
  const view=new View(w,document.querySelector('canvas')!,data,compact)
  const [control]=await Promise.all([layer?.connect(w,view,data,atLink),view.player.ready,view.landscape?.prime(w.actor.p),view.warmCast()])
  status(95,'绘制街景')
  addEventListener('resize',()=>view.resize())
  const openingView=!capture&&view.landscape
  if(openingView){
    // Resolve the real chase camera, lights and viewshed behind the boot
    // layer. Do not start input, network clocks or simulation between draws.
    view.frame(.018)
    status(97,'载入周边')
    await coverOpening(cover=>Promise.all([openingView.prepareOpening(cover),view.wardrobe.cast?.settle(),control&&view.warmApproach()]))
    status(99,'准备出发')
  }
  const input=new Controls(w,view)
  const hud=new HUD(w,view,input,capture,()=>!!playback)
  control?.attach(hud,input)
  const plate=manifest.maps[mapId].overflight
  if(__SPATIAL__&&plate&&(!capture||params.has('flight'))){
    const canvas=view.renderer.domElement
    view.transit=new Transit(w,plate,manifest.maps[mapId].sectors??[],inflate,compact,view.renderer,(busy,failed)=>{
      document.body.toggleAttribute('data-flight',busy)
      input.active=!busy
      input.reset()
      if(failed)hud.notice('目的地暂时无法加载，已留在原地','info',2600)
    },at=>view.landscape?.preloadLanding(at))
    canvas.addEventListener('pointerdown',e=>{
      if(view.transit?.active){e.preventDefault();e.stopImmediatePropagation();view.transit.skip()}
    },true)
  }
  const portraits=attachAtelier(w,data,hud,()=>!!playback)
  const admission=attachAdmission(w,data,hud,student,route,capture,()=>!!playback)
  const room=w.def.id==='campus'&&!capture&&!movement?new CampusRoom(w,view,hud,data,manifest.maps[mapId].version,manifest.maps[mapId].mods,studentPrint(student,view)):undefined
  const audioReady=hud.sound.prepare(manifest.audio,resources.read)
  if(manifest.records&&w.rhythm.cabinets.length){
    hud.sound.library.records.attach(manifest.records,resources.read)
    view.arcade.jackets=()=>resources.read(manifest.records!.jackets).then(data=>
      createImageBitmap(new Blob([data],{type:'image/webp'})))
  }
  if(params.get('quality')==='clear'){hud.phone.automatic=false;view.scale=1;view.resize()}
  const pacing=new Pacing(view,w)
  // Captures normally keep the world on manual ticks. Drive just the
  // presentational gesture for interactive inspection. Film tests can
  // request a fully manual clock and step the same HUD themselves.
  if(capture&&!params.has('manualPhone')){
    let painting=false
    hud.phone.onMotion=()=>{
      if(painting||!hud.phone.animating)return
      painting=true
      let last=performance.now()
      function sample(now:number){
        const dt=Math.max(0,Math.min(.117,(now-last)*.001));last=now
        hud.phone.advance(dt);view.frame(dt);hud.projectGuides()
        if(hud.phone.animating)requestAnimationFrame(sample)
        else painting=false
      }
      requestAnimationFrame(sample)
    }
  }
  let previousFraction=1
  function renderSteps(n=1,image=false,orbit?:View['orbit'],fraction=1){
    const duration=n+fraction-previousFraction
    if(!Number.isSafeInteger(n)||n<0||n>900||!Number.isFinite(fraction)||fraction<0||fraction>1||duration<0)
      throw Error('Invalid capture interval')
    if(playback){
      if(n&&fraction<1){playback.advance(n-1);view.remember();playback.advance(1)}
      else playback.advance(n)
    }else for(let i=0;i<n&&!hud.paused&&!view.transit?.hold;i++){
      if(fraction<1&&i===n-1)view.remember()
      if(!movement)input.tick(DT);w.step();hud.afterStep()
    }
    previousFraction=fraction
    const dt=Math.min(duration*DT,.117)
    if(orbit!==undefined)view.orbit=orbit
    hud.update(dt,true);view.frame(dt,fraction);hud.projectGuides()
    const rig=view.player.rig,root=view.player.root
    const id=w.actor.riding||w.actor.transition?.host
    const mesh=id&&view.bindings.get(id)?.mesh
    const screen:Record<string,number[]>={},bearing:Record<string,number>={}
    const joints=Object.fromEntries(Object.entries(rig).filter(([k])=>/^(hip|head|neck|thorax|spine|helmet|phone|hand|foot|knee|elbow)/.test(k)).map(([k,b])=>{
      const v=root.localToWorld(b.position.clone())
      screen[k]=v.clone().project(view.camera).toArray()
      if(k==='hip'||k==='thorax'||k==='head'||k.startsWith('foot')){
        const d=b.getWorldDirection(v.clone())
        bearing[k]=Math.atan2(d.x,d.z)
      }
      return [k,mesh?mesh.worldToLocal(v).toArray():v.toArray()]
    }))
    // The head joint is below the crown. A clear joint alone does not
    // prove the scalp clears a low car roof during the entry sequence.
    if(mesh&&id&&w.defs.get(id)?.ride?.cabin){
      const crown=rig.head.localToWorld(root.position.clone().set(0,.21,-.044))
      screen.crown=crown.clone().project(view.camera).toArray()
      joints.crown=mesh.worldToLocal(crown).toArray()
    }
    // Diagnostic cameras sample the live model transforms, including
    // interpolation and world slope. Avoid deriving contacts from a second
    // copy of the drive equations, which would miss a detached mesh.
    const pedals=mesh&&id&&w.defs.get(id)?.ride?.pedals
    const cranks=pedals&&mesh?(['Left','Right'] as const).map(side=>{
      const foot=side==='Left'?rig.footL:rig.footR
      const spindle=mesh.getObjectByName('Pedal'+side)
      if(!spindle)return null
      const at=mesh.worldToLocal(spindle.localToWorld(foot.position.clone().set(0,pedals.shoeOffset,0)))
      const sole=mesh.worldToLocal(foot.localToWorld(foot.position.clone().set(0,-.108,-.076)))
      const axis=mesh.worldToLocal(spindle.localToWorld(foot.position.clone().set(0,.1+pedals.shoeOffset,0))).sub(at)
      return {at:at.toArray(),sole:sole.toArray(),flat:axis.y*10,gap:sole.distanceTo(at)}
    }):undefined
    if(w.actor.held){
      const o=view.bindings.get(w.actor.held)?.mesh
      if(o)screen.held=o.position.clone().project(view.camera).toArray()
    }
    return {fixed:[...w.actor.p],root:root.position.toArray(),soles:view.player.soles.map(c=>({...c})),joints,cranks,bearing,screen,camera:{shot:view.cinemaShot,eye:view.camera.position.toArray(),q:view.camera.quaternion.toArray(),fov:view.camera.fov},tick:w.state.tick,metrics:view.metrics,paused:hud.paused,handset:view.handset,tap:view.handsetTap&&{...view.handsetTap},device:rig.phone.visible,
      image:image?view.renderer.domElement.toDataURL('image/jpeg',.925):undefined}
  }
  const api={
    ...(capture?{renderSteps,deviceImage:()=>view.player.display.snapshot(),
      devicePending:()=>hud.phone.displayPending,frameFrom:view.frameFrom.bind(view),audio:{ready:()=>audioReady,inspect:()=>hud.sound.inspect(),begin:()=>hud.sound.begin(),finish:()=>hud.sound.finish()},
      review:(record:Recording)=>{
      if(!input.active)throw Error('dismiss-phone')
      playback=new Playback(w,record,initial)
      return {ticks:playback.remaining,base:w.state.tick}
    },shading:(on:boolean)=>{view.detail=on===true},profile:()=>view.profile(),warm:()=>Promise.all([view.landscape?.settle(),view.wardrobe.cast?.settle()]),record:()=>structuredClone(w.recording)}:{}),
    pick:(u:number,v:number)=>pick(view,u,v),
    route:(id:string)=>w.space.route({id}),
    space:{
      describe:(...args:Parameters<typeof w.space.describe>)=>structuredClone(w.space.describe(...args)),
      trace:(...args:Parameters<typeof w.space.trace>)=>structuredClone(w.space.trace(...args)),
      route:(...args:Parameters<typeof w.space.route>)=>structuredClone(w.space.route(...args)),
      resolve:(...args:Parameters<typeof w.space.resolve>)=>structuredClone(w.space.resolve(...args)),
      progress:(...args:Parameters<typeof w.space.progress>)=>structuredClone(w.space.progress(...args))
    },
    equipment:()=>w.equipment(),
    cargo:(id:string,vehicle?:string)=>w.cargo(id,vehicle),
    fleet:(filter?:VehicleFilter)=>vehicleDirectory(w)(filter),
    data:()=>w.save(),nearby:(m?:number)=>w.nearby(m),
    events:(...args:Parameters<typeof w.events.since>)=>w.events.since(...args),trace:(id:number)=>w.events.trace(id),
    room:()=>room?.inspect(),
    rhythm:()=>w.rhythm.inspect(w),
    football:()=>structuredClone({context:w.football.context(),match:w.state.football}),
    lineTarget:()=>w.lineTarget()??null,residents:()=>w.society.inspect(),
    subtitle:()=>hud.subtitle,
    footprints:()=>hud.phone.stamps?.describe()??[],
    missions:()=>{
      const rows=hud.atlas.missions(true)
      return {items:structuredClone(rows),leads:w.society.stories.leads(),tracking:w.state.mission??null,target:hud.atlas.destination,
        personal:w.personalDestination}
    },
    actor:()=>w.describeActor({view:view.first?'first':'third',phone:view.phone}),
    apps:()=>w.apps.list(w.state),body:()=>view.wardrobe.inspect(),
    portraits,admission:admission.open,models:view.wardrobe.api,
    characters:()=>characterDirectory(view.wardrobe.cast?.list,w.def.entities),
    costumes:()=>view.wardrobe.cast?.inspect(),
    overlay:()=>admission.active()?'admission':w.rhythm.active?'rhythm':hud.editing?'atelier':hud.worldMap.open?'map':hud.phone.page,
    environment:()=>w.conditions,catalog:()=>eventCatalog(w.def),
    author:createAuthoring(w,()=>!playback&&(hud.paused||capture)),
    metrics:()=>({...view.metrics,timing:pacing.metrics,resources:resources.metrics}),inspect:(id:string)=>w.explain(id),
    command:(cmd:Cmd)=>w.request(cmd,'agent'),...(w.debug?{debug:(cmd:Cmd)=>w.request(cmd,'debug')}:{})
  }
  let then=performance.now(),sim=then,acc=0,paintedPhone=false,lastWidth=0,lastHeight=0,lastLift=-1,lastDisplay=-1,lastTap=-1
  // CPU WebGL can hold a compositor frame much longer than an input tick.
  // Catch up on the same fixed-step clock between animation callbacks.
  function advance(displayTime?:number){
    const now=performance.now()
    // Sample the display timeline. A long callback or delayed event must
    // not turn two evenly spaced refreshes into one long and one short step.
    const at=displayTime===undefined?now:Math.max(sim,displayTime)
    const seconds=Math.min(.12,(at-sim)*.001)
    sim=at
    if(hud.paused||document.hidden||view.journey.waiting||view.transit?.hold)return
    const tick=w.state.tick
    acc+=seconds
    while(acc>=DT){
      if(acc<2*DT)view.remember()
      if(!movement)input.tick(DT);w.step();hud.afterStep();acc-=DT
      if(hud.paused||view.transit?.hold){acc=0;break}
    }
    pacing.recordSim(performance.now()-now,w.state.tick-tick)
  }
  function frame(t:number){
    const dt=Math.min(.12,Math.max(0,(t-then)*.001))
    then=t
    input.pollPad(dt)
    if(hud.editing){sim=t;requestAnimationFrame(frame);return}
    advance(movement&&!view.software?t:undefined)
    room?.update()
    hud.update(dt)
    control?.overlays()
    // Only a paused panel may reuse a settled frame. A live phone still
    // needs the player's walk, streamed landscape and camera every frame.
    const canvas=view.renderer.domElement
    const tap=view.handsetTap?.phase??-1
    if(!hud.paused||view.journey.pending||!paintedPhone||view.handset!==lastLift||tap!==lastTap||
      view.player.display.revision!==lastDisplay||canvas.width!==lastWidth||canvas.height!==lastHeight){
      paintedPhone=pacing.draw(t,dt,hud.paused,acc/DT)&&hud.paused
      hud.projectGuides()
      if(paintedPhone){lastLift=view.handset;lastTap=tap;lastDisplay=view.player.display.revision}
      lastWidth=canvas.width;lastHeight=canvas.height
    }
    requestAnimationFrame(frame)
  }
  document.addEventListener('visibilitychange',()=>{sim=then=performance.now();acc=0})
  if(capture)view.frame(.018);else pacing.draw(performance.now(),openingView?0:.018,false)
  sim=then=performance.now()
  if(view.software&&!capture)setInterval(advance,24)
  Object.assign(window,{wushan:api})
  if(route==='atelier')hud.onAtelier?.()
  else if(params.get('open')==='map')hud.enterMap()
  else if(!movement&&opening(route,params,!!student.seen,!!manifest.preview))admission.start()
  handOver(capture)
  if(manifest.prints&&hud.phone.stamps){
    void loadJournal(inflate(manifest.prints)).then(ok=>{if(ok)hud.refreshPrints()})
  }
  if(!capture){if(!movement&&!hud.editing)hud.introduceLook();requestAnimationFrame(frame)}
}
start().catch(e=>{
  status(1,e?.message??String(e))
  console.error(e)
})
