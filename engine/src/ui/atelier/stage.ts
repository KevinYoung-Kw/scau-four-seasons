// SPDX-License-Identifier: MIT
import {duration,motionFrame,timed,type Motion} from './rehearsal'
import {fixtures} from './fixture'
import type {ModelSource} from '../../app/bodyLibrary'
import {GuestSkin} from '../../view/avatar/guest'
import {PerspectiveCamera,OrthographicCamera,Scene,WebGLRenderer,DirectionalLight,HemisphereLight,Group,Mesh,SkinnedMesh,Vector3} from 'three'
import {createAvatar,type AvatarOutfit,type AvatarFrame} from '../../view/avatar'
import {bindHead,eyelids} from '../../view/atelier/model'
import {regions} from '../../content/portraitVariation'
import {torso} from '../../view/atelier/torso'
import {frameRig} from '../../view/atelier/frameRig'
import {proportion,faceSurface} from '../../view/atelier/surface'
import {complexion,fibre} from '../../view/atelier/fibre'
import {coiffure} from '../../view/atelier/hair'
import {pigment,type Cage} from '../../view/atelier/cage'
import type {Portrait} from '../../content/portrait'

const clamp=(x:number,l:number,h:number)=>Math.max(l,Math.min(h,x))
const rad=Math.PI/180
const hidden=new Set(['team-cap','court-band','storm-hood','reading-glasses'])
const pigments=new Set<keyof Portrait>([...regions.iris,...regions.skin,'lipColor','lipEdge','lipShine','irisColor','browColor','browPeak','browTail','browDensity','lidFold','foldHeight','lash',
  'hairColor','tipColor','dye','rootShade','tint','sheen'])
const localShapes=new Set<keyof Portrait>([...regions.eye,...regions.brow,...regions.mouth,...regions.nose])
const turns=(angle:number)=>(angle%360+540)%360-180
export type {Motion} from './rehearsal'
export type Framing='face'|'bust'|'whole'|'neck'
interface Stamp{canvas:HTMLCanvasElement,model:Portrait,kind:'look'|'hair'|'upper'|'nose'|'lower'|'eye'|'mouth'|'outline'}
export type Views={clay:boolean,hair:boolean,spin:boolean,light:number,motion:Motion,framing:Framing}

function fixation(time:number){
  const v=time%11
  const rest=(start:number,duration:number)=>clamp(Math.min(v-start,start+duration-v)/.09,0,1)
  return .82*rest(2.49,.81)-.67*rest(7.18,1.33)
}
export function lights(scene:Scene,front:number){
  const sun=new DirectionalLight(0xffefd9,1.94)
  sun.position.set(-1.4*front,1.46,1.65*front)
  const rim=new DirectionalLight(0xffe2bd,2.9)
  rim.position.set(1.45*front,1.19,-1.45*front)
  const fill=new HemisphereLight(0xf6f9ff,0xffe9db,1.78)
  scene.add(sun,rim,fill)
  return {sun,rim,fill}
}

// The room pass uses the same rig, lights and fixed print lens as the desk.
export function studioLight({sun,rim,fill}:ReturnType<typeof lights>,clay=false,mode=0){
  sun.color.setHex(clay?0xfafafa:mode===1?0xc2dfff:0xffedda)
  rim.color.setHex(clay?0xffffff:mode===1?0xaccfff:0xffdbab)
  fill.color.setHex(clay?0xffffff:mode===1?0xe4efff:0xf8faff)
  fill.groundColor.setHex(clay?0xfcfcff:mode===1?0xf6dccd:0xffe9da)
  sun.intensity=clay?2.46:mode===1?1.54:1.93
  fill.intensity=clay?1.23:mode===1?1.58:1.88
  rim.intensity=clay?2.4:mode===1?3.6:2.85
  sun.position.set(clay?.83:1.44,1.62,-1.91)
}
export function portraitLens(centre:Vector3,ratio:number,aspect:number){
  const point=centre.clone()
  const lens=new PerspectiveCamera(18,aspect,.008,25)
  point.y-=.029*ratio
  lens.position.copy(point)
  lens.position.z-=.575*ratio/(2*Math.tan(lens.fov*rad/2))
  lens.lookAt(point)
  return lens
}

/** The desk uses the world skeleton and meshes. The only scene-specific
 * objects are a camera, studio lighting, and the short-lived pickers.
 * Thumbnails share the renderer and the immutable map of the cast. */
export function studio(canvas:HTMLCanvasElement,player:ArrayBuffer,cage:Cage,
  update:(angle:number)=>void,fail:(reason:string)=>void,models?:ModelSource,
  onModel?:(label:string,error:boolean)=>void){
  const renderer=new WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'})
  renderer.setClearColor(0x000000,0)
  const camera=new PerspectiveCamera(18,1,.008,25),scene=new Scene()
  const lamps=lights(scene,-1)
  const body=createAvatar(player.slice(0))
  scene.add(body.root)
  const rigCheck=fixtures(body.root,body.rig)
  let frameIndex=-1,playhead=0,playing=true,side:-1|1=-1,lines=false
  let report:(i:number,running:boolean,side:number,lines:boolean)=>void=()=>{}
  let posed:AvatarFrame|undefined
  const skin=body.rig.hip.parent as SkinnedMesh,original=skin.geometry
  const guest=models&&new GuestSkin(models,body.root,body.rig,(title,error)=>{
    dirty=true;onModel?.(title,error)
  })
  const crop=torso(original),frameBody=frameRig(skin)
  const stamps:Stamp[]=[]
  const box=new Scene(),group=new Group()
  const stampLens=new OrthographicCamera(-165,165,165,-165,.2,2000)
  const library=new Map<string,HTMLCanvasElement>()
  lights(box,1)
  box.add(group)
  function thumbnail({model:p,canvas:tile,kind}:Stamp){
    if(!tile.isConnected)return
    const ctx=tile.getContext('2d')
    if(!ctx)return
    const key=kind+'-'+JSON.stringify(p)
    const cached=library.get(key)
    const edge=Math.min(194,canvas.width,canvas.height)
    tile.width=edge;tile.height=edge
    if(cached){ctx.drawImage(cached,0,0,edge,edge);return}
    const mat=fibre(p,pigment(cage))
    const face=new Mesh(faceSurface(cage,p),mat.material)
    const hair=kind==='look'||kind==='hair'?new Mesh(coiffure(p,false,cage),mat.material):null
    group.add(face)
    if(hair)group.add(hair)
    const yaw=({hair:-22,look:-10,outline:0,eye:0,mouth:0,upper:0,lower:-12,nose:57}[kind])*rad
    const half={hair:169,look:145,outline:113,eye:30,mouth:38,upper:65,lower:67,nose:55}[kind]
    const y={hair:6,look:2,outline:-20,eye:4,mouth:-64,upper:6,lower:-60,nose:-25}[kind]
    group.position.z=0;group.rotation.y=yaw
    group.position.x=kind==='eye'?-32:Math.sin(yaw)*(kind==='nose'?-11:kind==='lower'?3:63)
    stampLens.position.set(0,y,840)
    stampLens.left= -half;stampLens.right=half;stampLens.top=half;stampLens.bottom= -half
    stampLens.updateProjectionMatrix()
    renderer.setViewport(0,0,edge,edge)
    renderer.setScissor(0,0,edge,edge)
    renderer.setScissorTest(true)
    renderer.render(box,stampLens)
    ctx.drawImage(canvas,0,canvas.height-edge,edge,edge,0,0,edge,edge)
    renderer.setScissorTest(false);renderer.setViewport(0,0,canvas.width,canvas.height)
    group.clear();face.geometry.dispose();hair?.geometry.dispose();mat.material.dispose()
    if(library.size>=32)library.delete(library.keys().next().value!)
    library.set(key,tile)
  }
  let print:HTMLCanvasElement|undefined
  let onPrint:((ok:boolean)=>void)|undefined
  let alive=true,ready=false,ticket=0,model:ReturnType<typeof bindHead>|undefined
  let subject:Portrait,pending:Portrait|undefined,kit:string|undefined,worn=''
  let yaw=-16,pitch=.013,autoAngle=yaw,tilt=pitch,distance=1,zoom=1,pan=0,focus=0
  let framingPrint=false,composition=0
  let time=1.51,age=0,first=true,dirty=true,last=0,ticks=0,settle=1,resetPose=true
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
  const view:Views={clay:false,hair:true,spin:false,light:0,motion:reduce?'pose':'idle',framing:'face'}
  const frame:AvatarFrame={action:'free',dt:1/60,time:1.5,speed:0,strafe:0,vertical:0,grounded:true,
    charge:0,release:0,steer:0,pitch:0,looking:0,carry:null,ride:null,held:null}
  const point=new Vector3(),anchor=new Vector3(),porcelain=new Vector3(.866,.866,.866)
  const aim=new Vector3()
  const resize=()=>{
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight)
    const r=Math.min(devicePixelRatio||1,2,Math.sqrt(2020000/(w*h)))
    renderer.setSize(Math.round(w*r),Math.round(h*r),false)
    camera.aspect=w/h;camera.updateProjectionMatrix()
    dirty=true
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  function apply(){
    const previous=subject
    const p=subject=pending!
    pending=undefined
    const top=p.attire!=='authored'?p.attire:kit||(p.bodyFrame>.5?'relay':'sprig')
    body.root.scale.set(p.build,proportion(p).bodyY,p.build)
    crop.fit(skin,p)
    frameBody.fit(p.bodyFrame,0,p)
    guest?.select(p.model)
    if(model&&previous&&top===worn&&(Object.keys(p) as (keyof Portrait)[])
      .every(k=>previous[k]===p[k]||k==='shoulders'||k==='scapula'||k==='shoulderSlope'||k==='strength'||k==='chestDepth'||k==='waist'||k==='posture'||k==='bodyFrame')){
      dirty=true;return
    }
    if(top!==worn){body.setOutfit(top as AvatarOutfit);worn=top}
    body.setComplexion(view.clay?porcelain:complexion(p))
    if(previous&&model&&top===(previous.attire!=='authored'?previous.attire:kit||(previous.bodyFrame>.5?'relay':'sprig'))){
      const changed=(Object.keys(p) as (keyof Portrait)[]).filter(k=>previous[k]!==p[k])
      if(changed.every(k=>pigments.has(k)||localShapes.has(k))){
        model.refit(p,changed.some(k=>!pigments.has(k)))
        dirty=true
        return
      }
    }
    model?.dispose()
    model=bindHead(cage,p,body.rig,skin,true,true)
    if(guest){
      const native:Mesh[]=[]
      for(const node of body.root.children)if(node!==rigCheck.root&&!guest.owns(node))node.traverse(o=>{
        if(o instanceof Mesh)native.push(o)
      })
      guest.cover(native)
    }
    dirty=true
  }
  function render(now:number){
    if(!alive||!ready)return
    ticket=requestAnimationFrame(render)
    if(document.hidden)return
    const moved=composition!==Number(framingPrint)||view.spin||Math.abs(autoAngle-yaw)>.03||Math.abs(pitch-tilt)>.001||Math.abs(distance-zoom)>.001||Math.abs(focus-pan)>.001
    const editing=!!pending
    const rehearsal=timed(view.motion)
    const live=view.motion!=='pose'&&(!rehearsal||playing)
    if(!editing&&!moved&&!dirty&&!stamps.length&&(!live||now-last<31))return
    const dt=last?clamp((now-last)*.001,0,.052):1/60
    last=now
    if(pending)apply()
    if(!model)return
    if(!editing&&stamps.length)thumbnail(stamps.shift()!)
    const a=reduce?1:1-Math.exp(-dt*16)
    if(view.spin)autoAngle+=dt*23
    yaw+=(autoAngle-yaw)*a;pitch+=(tilt-pitch)*a
    distance+=(zoom-distance)*a;focus+=(pan-focus)*a
    if(!moved){yaw=autoAngle;pitch=tilt;distance=zoom;focus=pan}
    if(live)time+=dt
    age+=dt
    const chat=view.motion==='speak'
    frame.speed=view.motion==='walk'?1.46:0
    frame.dt=dt
    frame.time=time
    frame.looking=chat?.29*Math.sin(age*1.73):0
    frame.pitch=chat?.11*Math.cos(age*3.8):0
    if(rehearsal){
      if(playing&&!resetPose)playhead=(playhead+dt*60)%duration
      const to=Math.floor(playhead)
      if(resetPose||to<frameIndex||to>frameIndex+4){
        // Rebuild a little motion history after a seek. No negative
        // simulation deltas, no dependence on a monitor's refresh rate.
        frameIndex=Math.max(-1,to-30)
        const firstFrame=motionFrame(view.motion,frameIndex+1,side)
        for(let j=0;j<10;j++)body.update(firstFrame)
      }
      while(frameIndex<to){
        posed=motionFrame(view.motion,++frameIndex,side)
        body.root.rotation.y=posed.yaw??0
        body.update(posed)
      }
      report(to,playing,side,lines)
    }else if(first||resetPose||chat){
      body.root.rotation.y=0
      if(!chat){frame.time=1.39;frame.dt=1/60}
      for(let i=first||resetPose?15:1;i>0;i--)body.update(frame)
      posed=frame
    }
    resetPose=false
    const pinned=posed?.ride||posed?.carry||posed?.action==='phone'?1:0
    frameBody.pose(pinned,pinned)
    rigCheck.pose(view.motion,posed??frame,lines)
    // Keep the anatomical axes steady while sculpting. Walking and
    // speech deliberately use the entire motion, including head turns.
    if(!chat&&!rehearsal){
      body.rig.head.quaternion.identity()
      body.rig.head.updateMatrixWorld(true)
    }
    skin.geometry.setDrawRange(0,model.cut)
    body.root.traverse(o=>{if(hidden.has(o.name))o.visible=false})
    const blink=view.motion==='blink'?1:live&&!framingPrint?eyelids(time-1.62,.05):0
    const speech=chat?.33+.22*Math.sin(age*15.53)+.21*Math.sin(age*18.72):0
    // Small fixation changes separated by rests. Stills and shape
    // comparisons keep the eyes perfectly centred.
    const glance=live&&!framingPrint&&view.motion==='idle'?fixation(time):0
    const turning=view.motion==='turn'
    const x=chat?1.49*Math.cos(age*2.3):turning?(posed?.looking??0)*1.75:glance
    const y=chat?.44*Math.cos(age*2):turning?(posed?.pitch??0)*1.65:-.27*Math.abs(glance)
    if(guest?.mounted)guest.expression({blink,speak:speech,lookX:x/4.5,lookY:y/2.15,smile:chat?.54:.123})
    else model.pose(x,y,blink,speech,chat?.54:view.clay?0:.123,time)
    model.hair.visible=view.hair
    model.sculpt(view.clay)
    studioLight(lamps,view.clay,view.light)
    body.rig.head.getWorldPosition(point)
    const {framing}=view,h=subject.height*.01,ratio=proportion(subject).ratio*subject.build*subject.headSize
    const full=framing==='whole',half=framing==='bust',neck=framing==='neck'
    const small=canvas.clientHeight<480,flight=view.motion==='flight'
    if(full)aim.set(0,h*(rehearsal?(flight?.574:.49)-(small?.146:.037):.49),0)
    else if(neck)aim.set(point.x,point.y-(small&&rehearsal?.079:.045)*ratio,point.z-.012)
    else aim.set(half?point.x*.46:point.x,point.y+(half?-.124:.037)*ratio,point.z-.01)
    // A paused take may receive no more animation ticks. Snap the full
    // figure into its safe area even on the first frame after a bust edit.
    if(first||reduce||rehearsal&&(full||!playing)||!chat&&!frame.speed&&settle<=0)anchor.copy(aim)
    else anchor.lerp(aim,1-Math.exp(-dt*(frame.speed?3:15)))
    settle-=dt
    const span=flight?1.75:rehearsal?1.5:1.42
    const cropHeight=neck?(small?.414:.355):half?.864:canvas.clientHeight<525?.55:.482
    const cropWidth=neck?.328:half?.57:.36
    const radius=full?h*span*(small&&rehearsal?1.25:1):Math.max(cropHeight,cropWidth/camera.aspect)*ratio
    // Move the live lens to the same shoulders and eye line as the
    // final print. Keep the editor's original orbit distance for retakes.
    const goal=Number(framingPrint)
    composition=Math.abs(goal-composition)<.003?goal:composition+(goal-composition)*a
    const printHeight=Math.max(.575,.4/camera.aspect)*ratio
    const z=(radius*distance*(1-composition)+printHeight*composition)/(2*Math.tan(camera.fov*rad/2))
    const heading=yaw*rad,depth=z*Math.cos(pitch)
    if(composition){
      point.y-=.029*ratio
      point.lerp(anchor,1-composition)
    }else point.copy(anchor)
    point.y+=focus*radius
    if(canvas.clientHeight<530&&canvas.clientWidth<550&&!full)point.x+=.016*(1-composition)
    camera.position.set(point.x-depth*Math.sin(heading),point.y+z*Math.sin(pitch),point.z-depth*Math.cos(heading))
    camera.lookAt(point)
    // Photograph the same posed mesh in a fixed lens, independent of the
    // viewport, orbit and DPR. Copy before WebGL releases the frame. No
    // preserveDrawingBuffer on the game or the live preview.
    if(print&&onPrint){
      const sheet=print,finish=onPrint,w=canvas.width,h=canvas.height
      print=onPrint=undefined
      let ok=false
      try{
        const ctx=sheet.getContext('2d')
        if(ctx&&!renderer.getContext().isContextLost()){
          const lens=portraitLens(body.rig.head.getWorldPosition(point),ratio,sheet.width/sheet.height)
          renderer.setSize(sheet.width,sheet.height,false)
          renderer.render(scene,lens)
          ctx.clearRect(0,0,sheet.width,sheet.height)
          ctx.drawImage(canvas,0,0)
          ok=true
        }
      }catch{/* A failed readback leaves the editor available for another try. */}
      finally{renderer.setSize(w,h,false);finish(ok)}
    }
    renderer.render(scene,camera)
    if(ticks++%2===0||!moved||first)update(Math.round(turns(yaw)))
    if(first){first=false;canvas.dataset.ready='true'}
    dirty=anchor.distanceTo(aim)>.00018&&!frame.speed
  }
  body.ready.then(()=>{
    if(!alive)return
    ready=true;resize();ticket=requestAnimationFrame(render)
  }).catch(e=>fail(e instanceof Error?e.message:'人物没有载入'))
  function set(v:Partial<Views>){
    if(v.motion!==undefined){
      age=0;resetPose=true;frameIndex=-1;playhead=0;playing=true;lines=false
      if(timed(v.motion))v.framing=v.motion==='turn'?'neck':'whole'
    }
    if(v.clay!==undefined&&subject)body.setComplexion(v.clay?porcelain:complexion(subject))
    if(v.framing){distance=zoom=1;focus=pan=0;settle=.46}
    Object.assign(view,v);dirty=true
  }
  function face(deg:number){
    set({spin:false})
    autoAngle=yaw+turns(deg-yaw);tilt=0;pan=0
  }
  return {
    view,face,set,
    compose(on:boolean){framingPrint=on;dirty=true;if(on)face(0)},
    monitor(fn:typeof report){report=fn},
    seek(n:number){
      playing=false
      playhead=clamp(Math.round(n),0,duration-1)
      dirty=true
    },
    playback(action:'play'|'next'|'previous'|'flip'|'bones'){
      if(action==='play')playing=!playing
      else if(action==='flip'){side=side===1?-1:1;resetPose=true}
      else if(action==='bones')lines=!lines
      else{
        playing=false
        playhead=(Math.floor(playhead)+duration+(action==='next'?1:-1))%duration
      }
      dirty=true
    },
    photograph(sheet:HTMLCanvasElement,done:(ok:boolean)=>void){
      if(!alive||!ready||onPrint)return false
      set({motion:'pose',spin:false})
      print=sheet;onPrint=done
      return true
    },
    detail(pane:number){
      set({framing:'face'})
      face(pane===2?-34:pane===3?-8:0)
      // Close enough to read the actual lid in the main view. The face
      // camera button always restores the complete head and shoulders.
      zoom=pane===4?.37:pane<=1?.48:.54
      pan=pane===3?-.052:pane===2?.012:.093
    },
    fit(p:Portrait,outfit?:string){kit=outfit;pending=p},
    stamps(items:Stamp[]){stamps.splice(0,stamps.length,...items)},
    orbit(x:number,y:number,shift=false){
      set({spin:false});yaw=autoAngle=yaw+150*x
      if(shift)focus=pan=clamp(pan+y*distance,-.46,.48)
      else pitch=tilt=clamp(tilt+y*2.46,-1.06,1.12)
    },
    scale(factor:number){zoom=clamp(zoom*factor,.32,1.65);dirty=true},
    dispose(){
      if(!alive)return
      alive=false;cancelAnimationFrame(ticket);observer.disconnect()
      print=onPrint=undefined;library.clear();stamps.length=0
      guest?.dispose();model?.dispose();frameBody.dispose();crop.fit(skin);crop.dispose()
      rigCheck.dispose();body.dispose();scene.clear();renderer.dispose();renderer.forceContextLoss()
    }
  }
}
