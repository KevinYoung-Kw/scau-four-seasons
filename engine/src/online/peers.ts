// SPDX-License-Identifier: MIT
// Remote actors are a projection of room snapshots. They have no local
// physics bodies, commands, save slots, input listeners or camera ownership.
import * as T from 'three'
import football from '../../content/packs/campus.football.json' with {type:'json'}
import {attire,basePortrait,dyes,isPortraitPatch,looks,resolvePortrait,styles,type Portrait} from '../content/portrait'
import type {Vec} from '../content/schema'
import {clamp,look,wave} from '../kernel/math'
import {roomDelayMs} from './timeline'
import {HZ} from '../kernel/protocol'
import {racketGripRadius} from '../systems/racket'
import {createAvatar,type AvatarFrame} from '../view/avatar'
import {palmOffset} from '../view/avatar/palms'
import type {Cage} from '../view/atelier/cage'
import {ShapeQueue,type PortraitRequest} from '../view/atelier/shapeQueue'
import {proportion} from '../view/atelier/surface'
import {racket} from '../view/badmintonKit'
import {ParticipantView,type Participant} from '../view/participants'
import {contact} from '../view/props'
import {strikePose} from '../view/strikePose'
import type {RoomActor,Sport} from './types'

type Models={body:ArrayBuffer;atelier?:Cage}
type Stamp={at:number;actor:RoomActor}
type Motion={p:Vec;yaw:number;velocity:Vec;action?:RoomActor['action'];age:number}
const flat=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[2]-b[2])

/** Room presentation time interpolation. Never project a moving person through a wall
 * during packet loss. Reset the history on travel or on returning to a tab. */
export class PeerMotion {
  private samples:Stamp[]=[]
  private received=-Infinity
  private repeatedUntil=-Infinity
  private event?:{id?:number;action:RoomActor['action'];time:number}
  push(actor:RoomActor,now:number){
    const last=this.samples.at(-1)
    const gap=now-this.received
    if(gap<0)return
    const old=last?.actor
    let at=now
    const distance=old?flat(actor.p,old.p):0
    if(old&&old.mode!==actor.mode){
      this.event=undefined
      this.repeatedUntil=-Infinity
    }
    if(old&&(gap>600||distance>5||Math.abs(actor.p[1]-old.p[1])>3)){
      this.samples.length=0
      this.repeatedUntil=-Infinity
    }else if(last&&old&&gap>0&&gap<170&&actor.mode===old.mode&&
      (actor.mode==='foot'||actor.mode==='ride'||actor.mode==='swim')&&
      !actor.parcel&&!old.parcel&&actor.action===old.action&&actor.actionId===old.actionId&&
      actor.speed>.2&&Math.abs(old.speed-actor.speed)<.08*actor.speed){
      // Walkers send roughly 12 poses/s. A busy room can publish 20 frames/s,
      // including a previous pose when only a *different* walker moved.
      // Do not insert a false stop. Real stops, turns, hand-offs, idle
      // heartbeats and every court action keep their original timestamps.
      if(!distance&&old.p[1]===actor.p[1]&&old.yaw===actor.yaw&&actor.speed===old.speed){
        this.repeatedUntil=now+550
        last.actor={...actor,p:[...actor.p]}
        return
      }
      // For sustained motion estimate elapsed time from the actual stride.
      // Correct its phase gradually within the available buffer. Never
      // extrapolate: the segment endpoints are still received positions.
      const stride=2000*distance/(old.speed+actor.speed)
      if(stride>=36&&stride<=140&&Math.abs(stride-gap)<56&&Math.abs(wave(old.yaw-actor.yaw))<.3){
        const target=now+(now<this.repeatedUntil?26:0)
        const next=last.at+stride
        at=clamp(next+clamp((target-next)*.09,-2.5,2.5),now-24,now+48)
      }
    }
    if(last&&!gap)this.samples.pop()
    const previous=this.samples.at(-1)
    // A bunched pair may be closer than the stride correction. Keep the
    // ordered history invariant even on a stop or switch to a sport.
    if(previous&&at<=previous.at)at=previous.at+1
    this.received=now
    // The host can reuse both its rows and their position arrays.
    this.samples.push({at,actor:{...actor,p:[...actor.p]}})
    if(this.samples.length>16)this.samples.shift()
    if(actor.action&&(actor.actionId!==this.event?.id||actor.action!==this.event?.action)){
      this.event={id:actor.actionId,action:actor.action,time:now}
    }
  }
  get actor(){return this.samples.at(-1)!.actor}
  sample(now:number):Motion {
    const t=now-roomDelayMs
    const list=this.samples
    while(list.length>2&&list[1].at<=t)list.shift()
    const l=list[0],r=list[1]??l,a=l.actor,b=r.actor
    const f=clamp((t-l.at)/Math.max(1,r.at-l.at))
    const yaw=wave(a.yaw+wave(b.yaw-a.yaw)*f)
    const x=b.p[0]-a.p[0],z=b.p[2]-a.p[2],length=Math.hypot(x,z)
    const p:Vec=[a.p[0]+x*f,a.p[1]+(b.p[1]-a.p[1])*f,a.p[2]+z*f]
    const rate=1000/Math.max(1,r.at-l.at)
    const fade=clamp(1-Math.max(0,t-r.at)/140)
    const speed=fade*clamp(length>.001?length*rate:a.speed+f*(b.speed-a.speed),0,9)
    const velocity:Vec=[(length>.001?x/length:-Math.sin(yaw))*speed,
      fade*clamp((b.p[1]-a.p[1])*rate,-8,8),(length>.001?z/length:-Math.cos(yaw))*speed]
    const age=this.event?(t-this.event.time)/1000:Infinity
    const action=this.event?.action
    const active=action==='wave'?age>=0&&age<2.4:age<.5
    return {p,yaw,velocity,action:active?action:undefined,age}
  }
}

function seed(id:string){
  let hash=0
  for(let i=0;i<id.length;i++)hash=(Math.imul(hash,31)+id.charCodeAt(i))>>>0
  return hash
}
// Resolve authored players locally by stable entity ID. The network only
// carries their motion, never an asset URL, texture or model definition.
const roster=new Map(football.entities.map(e=>[e.id,e.footballer]))
export function peerPortrait(row:RoomActor){
  const design=row.bot&&row.mode==='football'?roster.get(row.id)?.appearance:undefined
  if(isPortraitPatch(design))return resolvePortrait(design)
  const key=seed(row.id)
  const p=basePortrait(looks.find(n=>n===row.look)??looks[key%looks.length])
  if(row.bot){
    const styles:Portrait['style'][]=p.bodyFrame>.5?['crop','fringe','quiff','fade','part','sweep']:['bob','tail','braid','knot']
    p.style=styles[key%styles.length]
  }
  p.style=styles.find(h=>h===row.hair)??p.style
  p.dye=dyes.find(d=>d===row.dye)??p.dye
  p.attire=attire.find(a=>a===row.attire)??p.attire
  if(row.height!==undefined&&isPortraitPatch({height:row.height}))p.height=row.height
  return p
}

// One small, depth-tested sprite per visible name. Draw text only once,
// never turn an alias into markup, never expose the connection identifier.
function label(actor:RoomActor){
  if(typeof document==='undefined')return
  const name=Array.from(actor.name).slice(0,12).join('').trim()
  if(!name)return
  const sheet=document.createElement('canvas')
  const ctx=sheet.getContext('2d')
  if(!ctx)return
  const font='600 38px system-ui, sans-serif'
  ctx.font=font
  sheet.width=Math.min(600,Math.ceil(ctx.measureText(name).width+62))
  sheet.height=68
  ctx.font=font
  ctx.fillStyle='rgba(10,24,31,.74)'
  ctx.beginPath()
  ctx.roundRect(2,2,sheet.width-4,64,29)
  ctx.fill()
  ctx.fillStyle=actor.team===0?'#4dedb6':actor.team===1?'#ffa16e':'#f7dc8c'
  ctx.beginPath()
  ctx.arc(25,34,8,0,2*Math.PI)
  ctx.fill()
  ctx.fillStyle='#fafbfb'
  ctx.textBaseline='middle'
  ctx.fillText(name,43,35,sheet.width-57)
  const map=new T.CanvasTexture(sheet)
  map.colorSpace=T.SRGBColorSpace
  const sprite=new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthWrite:false,depthTest:true,toneMapped:false}))
  sprite.name='room-name'
  sprite.raycast=()=>{}
  const sport=actor.mode==='football'||actor.mode==='badminton'
  return {sprite,place(p:Vec,d:number,h:number){
    const height=sport?clamp(d*.026,.075,.51):clamp(d*.033,.09,.65)
    sprite.visible=d>1&&d<34
    sprite.position.set(p[0],p[1]+h+.12+height*.5,p[2])
    sprite.scale.set(height*sheet.width/sheet.height,height,1)
    sprite.material.opacity=clamp((34-d)/10)*(sport?.89:1)
  },dispose(){sprite.removeFromParent();sprite.material.dispose();map.dispose()}}
}

type Zone={x:number;y:number;w:number;h:number}
function zone(pos:T.Vector3,w:number,h:number,camera:T.Camera):Zone|undefined{
  const v=pos.clone().applyMatrix4(camera.matrixWorldInverse)
  const projection=camera.projectionMatrix,e=projection.elements
  const d=e[15]===1?2:-2*v.z
  if(d<=0)return
  v.applyMatrix4(projection)
  if(Math.abs(v.x)>1||Math.abs(v.y)>1||Math.abs(v.z)>1)return
  return {x:v.x,y:v.y,w:w*e[0]/d+.014,h:h*e[5]/d+.012}
}
function placeNames(names:T.Sprite[],camera:T.Camera,ball?:Vec){
  if(!names.length)return
  const taken:Zone[]=[]
  const play=ball&&zone(new T.Vector3(...ball),.51,.51,camera)
  if(play)taken.push(play)
  for(const label of names){
    const rect=zone(label.position,label.scale.x,label.scale.y,camera)
    if(!rect||taken.some(b=>Math.abs(rect.x-b.x)<rect.w+b.w&&Math.abs(rect.y-b.y)<rect.h+b.h)){
      label.visible=false
    }else taken.push(rect)
  }
}

// The relay publishes an impact, not a button press. Fit the backswing
// into the interpolation buffer so the foot/racket meets the moving ball
// at the displayed event time, then play the full follow-through.
function swingTick(age:number,at:number){
  return age<0?at*clamp(1+age*1000/roomDelayMs):at+age*HZ
}
function kick(m:Motion){
  if(m.action!=='kick')return
  return strikePose({at:12,kind:'shot',force:.86,right:true,yaw:m.yaw},swingTick(m.age,12),m.yaw)
}
// Match the campus takeaway grip. The stage owns the one visible bag.
const supper={round:false,takeaway:true,id:'room.supper',mass:.78,halfWidth:.098,halfHeight:.092,halfDepth:.07}
const hold:Vec=[0,1.06,-.43],offer:Vec=[0,1.06,-.56]
function parcel(row:RoomActor){
  return row.mode==='foot'&&row.parcel?(row.parcel==='offer'?offer:hold):null
}
function pose(m:Motion,row:RoomActor,time:number,dt:number):AvatarFrame{
  const {yaw,velocity:[vx,vy,vz],action,age}=m
  const c=Math.cos(yaw),s=Math.sin(yaw)
  const sit=row.mode==='sit',ride=row.mode==='ride',swim=row.mode==='swim',carry=parcel(row)
  const stroke=action==='smash'||action==='clear'||action==='drop'?action:undefined
  const at=stroke==='drop'?11:16,tick=stroke?swingTick(age,at):0
  return {time,dt,yaw,speed:-vx*s-vz*c,strafe:vx*c-vz*s,vertical:vy,grounded:!swim,
    action:ride?'ride':sit?'sit':carry?'carry':'free',contact:1,charge:0,release:0,steer:0,pitch:0,
    carry,held:carry?supper:null,hailAge:action==='wave'&&!carry?age:undefined,strike:kick(m),
    sitting:sit?{height:.46,depth:.44,yaw:0}:undefined,
    water:swim?{id:'room',swimming:true,level:m.p[1]+1.19,depth:1.19}:undefined,
    ride:ride?{seat:[0,.79,.04],leftGrip:[-.28,1.09,-.47],rightGrip:[.28,1.09,-.47],
      leftRest:[-.14,.24,-.25],rightRest:[.14,.24,-.25]}:null,
    badminton:row.mode==='badminton'?{tick,serving:false,
      stroke:stroke&&tick<at+36?{start:0,at,shot:stroke,serve:false,aim:0,done:tick>=at,
        local:stroke==='drop'?[.46,1.37,-.72]:stroke==='smash'?[.39,2.19,-.51]:[.47,1.95,-.55]}:undefined}:undefined}
}

// Keep the campus cloth, seam detail, chest crest and WUSHAN print.
// Only the panels and the ink rectangle occupied by 07 change. Shared
// textures are untouched and both teams use the same shader program.
function shuttleShirt(avatar:Template['avatar']){
  const skin=avatar.rig.hip.parent as T.SkinnedMesh
  const material=skin.material as T.MeshStandardMaterial
  const tailor=material.onBeforeCompile
  const side=new T.Vector2()
  material.customProgramCacheKey=()=>'room-shuttle-shirt'
  material.onBeforeCompile=(shader,renderer)=>{
    tailor.call(material,shader,renderer)
    shader.uniforms.roomShirt={value:side}
    shader.fragmentShader='uniform vec2 roomShirt;\n'+shader.fragmentShader
      .replace('cloth=vec3(.018,.154,.124);',`
        cloth=vec3(.018,.154,.124);
        if(roomShirt.x!=0.){
          bool jade=roomShirt.x>0.,first=roomShirt.y<1.5;
          cloth=jade?vec3(.008,.32,.207):vec3(.92,.19,.025);
          green=cloth*(first?.58:.76);
          // One broad sash or a close pair, readable from the front.
          float cut=p.y-1.27+(first?-.41:.41)*p.x;
          float stripe=first?abs(cut):abs(abs(cut)-.025);
          float line=1.-smoothstep(.009,.015+texel,stripe*(first?.49:1.));
          cloth=mix(cloth,vec3(1.,.91,.7),line*(1.-smoothstep(-.05,.02,p.z))*.88);
        }`)
      .replace('vec4 decal=texture2D(printed,t);',`
        vec4 decal=texture2D(printed,t);
        if(roomShirt.x!=0.&&t.y>.148){
          // Block numbers 01/02 for jade, 11/12 for amber.
          vec2 g=(t-vec2(.5,.385))*vec2(4.,2.22);
          bool left=g.x<0.;
          g.x+=left?.54:-.54;
          vec2 a=abs(g);
          float digit=left?(roomShirt.x>0.?0.:1.):roomShirt.y;
          float ink;
          if(digit<.5){
            float ring=max(max(a.x-.35,a.y-.415),a.x+a.y-.667);
            ink=abs(ring)-.066;
          }else if(digit<1.5){
            float stem=max(a.x-.08,a.y-.48);
            float flag=max(abs(g.y+.401+.48*g.x)-.074,abs(g.x+.131)-.126);
            ink=min(min(stem,flag),max(a.x-.24,abs(g.y-.417)-.062));
          }else{
            float bars=max(a.x-.4,min(a.y,abs(a.y-.414))-.062);
            float steps=max(abs(g.x+(g.y<0.?-.33:.33))-.071,a.y-.44);
            ink=min(bars,steps);
          }
          float edge=clamp(fwidth(ink),.01,.12);
          decal=vec4(mix(vec3(.008,.035,.04),vec3(1.,.96,.81),1.-smoothstep(-edge,edge,ink)),
            1.-smoothstep(.024-edge,.024+edge,ink));
        }`)
  }
  material.needsUpdate=true
  return side
}

// The JPEG in player.bin is decoded asynchronously in browsers. Reuse its
// decode window to spread rig creation and tailoring over separate frames.
function template(models:Models){
  const avatar=createAvatar(models.body)
  let ready=typeof Image==='undefined'
  avatar.ready.then(()=>{ready=true},err=>console.warn('联机人物材质加载失败',err))
  return {avatar,get ready(){return ready}}
}
type Template=ReturnType<typeof template>

// The local driver keeps their grips and eyes at fixed world anchors.
// A remote walker scales the whole skeleton. Keep head diameter in metres.
function fitting(who:Portrait,queue:ShapeQueue,compact:boolean){
  const rest={...who,height:176}
  rest.headSize*=proportion(who).ratio/(proportion(rest).ratio*(who.height/176))
  const work:PortraitRequest|undefined=queue.request(rest,!compact)
  return {rest,work}
}

// All non-football poses use the campus avatar's own two-bone solvers.
// Attach the racket in palm space, so interpolation never leaves it behind.
function visitor(models:Models,compact:boolean,id:string){
  const source=template(models)
  const {avatar}=source
  const {root,rig}=avatar
  root.name='room:'+id
  const shade=typeof document==='undefined'?undefined:contact()
  if(shade){
    shade.position.set(0,.008,.02);shade.scale.set(.78,.61,1)
    root.add(shade)
  }
  let tool:ReturnType<typeof racket>|undefined
  let kit='',last=-Infinity,shirt:T.Vector2|undefined,fitted:Portrait|undefined
  const normal=new T.Vector3(),inverse=new T.Quaternion()
  let cut=false
  return {root,rightHand:rig.handR,get ready(){return source.ready},get identity(){return fitted},
  prepare(job:ReturnType<typeof fitting>){
    if(!cut&&job.work&&models.atelier){
      avatar.setPortrait(models.atelier,job.rest,!compact,'torso')
      cut=true
      return false
    }
    return true
  },
  fit(who:Portrait,job:ReturnType<typeof fitting>){
    root.scale.setScalar(who.height/176)
    if(models.atelier)avatar.setPortrait(models.atelier,job.rest,!compact,job.work?.parts)
    root.userData.stature=who.height
    fitted=who
  },
  update(m:Motion,row:RoomActor,now:number,d:number,slot:number){
    const who=fitted!
    root.position.fromArray(m.p)
    root.rotation.y=m.yaw
    const sports=row.mode==='badminton'
    const next=sports?'court':who.attire==='authored'?'home':who.attire
    if(sports)shirt??=shuttleShirt(avatar)
    if(shirt)shirt.set(!sports?0:row.team===1?-1:1,slot)
    if(kit!==next){avatar.setOutfit(next);kit=next;last=-Infinity}
    if(sports&&!tool){
      tool=racket(0x35c1e2,compact)
      palmOffset(racketGripRadius,1,'wrap',tool.position)
      // The source handle points up +Y. The player's grip points -Y.
      tool.rotation.x=Math.PI
      rig.handR.add(tool)
    }
    if(tool){
      tool.visible=sports
      tool.scale.setScalar(1/root.scale.y)
    }
    if(shade)shade.visible=row.mode!=='swim'
    const delta=now-last
    if(!m.action&&!row.parcel&&d>17&&delta<(d>32?110:50))return
    avatar.update(pose(m,row,now/1000,delta>600?0:Math.max(0,delta*.001)))
    if(tool&&sports){
      // Keep the string bed facing the net, independently of wrist roll.
      // In palm space the handle lies on -Y and the strings face -Z.
      normal.set(0,.13,-1).applyQuaternion(inverse.copy(rig.handR.quaternion).invert())
      if(normal.x**2+normal.z**2>.001)tool.rotation.set(Math.PI,Math.atan2(-normal.x,-normal.z),0,'YXZ')
    }
    last=now
  },dispose(retain=false){
    root.removeFromParent()
    if(tool){tool.removeFromParent();tool.geometry.dispose();tool.material.dispose()}
    if(shade){shade.removeFromParent();shade.geometry.dispose();shade.material.dispose()}
    if(retain){avatar.setPortrait(undefined);return source}
    avatar.dispose()
  }}
}

type Peer={
  track:PeerMotion
  who:Portrait
  title?:ReturnType<typeof label>
  body?:ReturnType<typeof visitor>
  admitted:boolean
  pending?:ReturnType<typeof fitting>
  slot:number
}
function player(id:string,peer:Peer,m:Motion,ball?:Vec):Participant{
  const row=peer.track.actor
  const shirt=row.bot?roster.get(id):undefined
  const number=shirt?.number??24+seed(id)%76,keeper=shirt?.role==='keeper'
  const gap=ball?flat(m.p,ball):Infinity
  const low=keeper?clamp(1-gap/18):0
  const pitch=ball?clamp((ball[1]-m.p[1]-1.6)/Math.max(1,gap),-.36,.25):-.04
  const headYaw=ball&&gap>.12?clamp(wave(look(m.p,ball)-m.yaw),-.85,.85):0
  return {id:'room:'+id,p:m.p,yaw:m.yaw,velocity:m.velocity,pitch,headYaw,
    appearance:peer.who,face:shirt?.face,crouch:low*.225,
    team:row.team===1?'amber':'jade',outfit:'court',gesture:'invite',
    wave:m.action==='wave'?m.age:undefined,
    sport:{number,low,keeper,lunge:0,celebrate:false,leg:kick(m)}}
}

/** Full-roster snapshots are keyed by server id, never by array order.
 * Parent must be an untransformed layer in campus world coordinates. */
export class PeerView{
  private readonly layer=new T.Scene()
  private readonly peers=new Map<string,Peer>()
  private readonly eye=new T.Vector3()
  private readonly frustum=new T.Frustum()
  private readonly projection=new T.Matrix4()
  private readonly bounds=new T.Sphere(new T.Vector3(),3)
  private readonly queue:ShapeQueue
  private squad?:ParticipantView
  private pattern?:Template
  private last=-Infinity
  private closed=false
  constructor(parent:T.Object3D,private models:Models,private compact=false){
    this.queue=new ShapeQueue(models.atelier)
    this.layer.name='room-visitors'
    parent.add(this.layer)
  }
  push(players:readonly RoomActor[],nowMs:number){
    if(this.closed)return
    const seen=new Set<string>()
    for(const row of players){
      // A practice match can have ten players plus five other room members.
      if(seen.has(row.id)||seen.size>=16||!Array.isArray(row.p)||row.p.length!==3||!row.p.every(Number.isFinite)||
        !Number.isFinite(row.yaw)||!Number.isFinite(row.speed))continue
      seen.add(row.id)
      let peer=this.peers.get(row.id)
      if(peer){
        const prior=peer.track.actor
        if(row.name!==prior.name||row.team!==prior.team||row.mode!==prior.mode){
          peer.title?.dispose()
          peer.title=undefined
        }
        const switching=(row.mode==='football')!==(prior.mode==='football')
        if(switching||row.look!==prior.look||row.bot!==prior.bot||row.hair!==prior.hair||
          row.height!==prior.height||row.dye!==prior.dye||row.attire!==prior.attire){
          peer.pending?.work?.cancel()
          peer.pending=undefined
          peer.who=peerPortrait(row)
        }
        if(switching){
          if(peer.title)peer.title.sprite.visible=false
          // A friend joining a team can donate their now unmounted rig as
          // a template. Release the portrait before taking the garment cut.
          if(!this.pattern&&row.mode==='football'&&peer.body)this.pattern=peer.body.dispose(true)
          else peer.body?.dispose()
          peer.body=undefined
          peer.admitted=false
        }
      }else{
        peer={track:new PeerMotion(),who:peerPortrait(row),admitted:false,slot:1}
        this.peers.set(row.id,peer)
      }
      peer.track.push(row,nowMs)
      if(row.mode==='badminton'){
        // Deterministic across roster reordering, occlusion and clients.
        peer.slot=players.some(a=>a.mode==='badminton'&&a.team===row.team&&a.id<row.id)?2:1
      }
    }
    for(const [id,peer] of this.peers){
      if(seen.has(id))continue
      peer.pending?.work?.cancel()
      peer.body?.dispose()
      peer.title?.dispose()
      this.peers.delete(id)
    }
    if(this.pattern&&![...this.peers.values()].some(p=>p.track.actor.mode==='football'))this.clearPitch()
  }
  update(nowMs:number,camera:T.Camera,ball?:Vec,localId?:string,hiddenSport?:Sport){
    if(this.closed||!this.peers.size)return
    const eye=camera.getWorldPosition(this.eye)
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const dt=clamp((nowMs-this.last)*.001,0,.1)
    const tick=Math.floor(nowMs*HZ/1000)
    this.last=nowMs
    const rows:Participant[]=[]
    const friends:T.Sprite[]=[],guests:T.Sprite[]=[]
    let spare=true
    const visible=[]
    for(const [id,peer] of this.peers){
      const m=peer.track.sample(nowMs),row=peer.track.actor
      const d=Math.hypot(m.p[0]-eye.x,m.p[1]+1.3-eye.y,m.p[2]-eye.z)
      const football=row.mode==='football'
      const range=football?132:this.compact?39:65
      const absent=row.mode===hiddenSport||d>range+(peer.admitted?4:0)||d<.38
      // Keep nearby shadow casters, both sports and hand-off sockets active.
      // A broad margin warms arrivals just before they cross the screen edge.
      this.bounds.center.set(m.p[0],m.p[1]+1.1,m.p[2])
      const behind=!football&&row.mode!=='badminton'&&!row.parcel&&d>4&&
        !this.frustum.intersectsSphere(this.bounds)
      if(absent||behind){
        if(peer.title)peer.title.sprite.visible=false
        if(peer.body){
          peer.body.root.visible=false
          // Three still walks invisible skeletons for updateMatrixWorld.
          peer.body.root.removeFromParent()
        }
        // A nearby friend can finish an initial fit in spare frames. Their
        // rig is retained and can be reattached on the first frame of a turn.
        if(absent||peer.admitted||d>17)continue
      }
      visible.push({id,peer,m,row,d,football,behind})
    }
    // Expensive skeleton/face setup is staggered. A crowd arriving in the
    // same packet never asks the browser to fit ten heads in one frame.
    visible.sort((a,b)=>Number(a.behind)-Number(b.behind)||a.d-b.d)
    for(const {peer,football} of visible){
      if(!football&&peer.body?.identity!==peer.who)
        peer.pending??=fitting(peer.who,this.queue,this.compact)
    }
    for(const {id,peer,m,row,d,football,behind} of visible){
      if(!peer.admitted&&!spare)continue
      if(football){
        if(!this.pattern){this.pattern=template(this.models);spare=false}
        if(!this.pattern.ready)continue
        // The full pool holds ten shirts, including both keepers, even
        // when the local player is spectating on a smaller device.
        this.squad??=new ParticipantView(this.layer,this.pattern.avatar,false,this.models.atelier)
        rows.push(player(id,peer,m,ball))
      }else{
        const canFit=spare
        if(!peer.body){peer.body=visitor(this.models,this.compact,id);spare=false}
        if(!peer.body.ready)continue
        if(peer.pending&&canFit){
          if(!peer.body.prepare(peer.pending)){spare=false;continue}
          if(!peer.pending.work||peer.pending.work.done){
            // Keep first-time material upload and label creation out of the
            // same frame as the asynchronous face, hair and wardrobe fit.
            const first=!!peer.pending.work&&!peer.admitted
            peer.body.fit(peer.who,peer.pending)
            peer.pending=undefined
            spare=false
            if(first)continue
          }
        }
        if(!peer.body.identity)continue
        if(!behind){
          if(!peer.body.root.parent)this.layer.add(peer.body.root)
          peer.body.root.visible=true
          peer.body.update(m,row,nowMs,d,peer.slot)
        }
      }
      if(!peer.admitted){spare=false;peer.admitted=true}
      if(peer.title)peer.title.sprite.visible=false
      if(behind||row.id===localId||!row.name||d<1||d>=34)continue
      if(football){
        if(d<2.4||d>29)continue
        // Let the team shirts do most of the work. Retain just the
        // nearest involved bot, and give people first pick of space.
        if(row.bot&&(guests.length||d>23||!(m.action==='wave'||m.action==='kick'||ball&&flat(m.p,ball)<1.35)))continue
      }
      if(!peer.title){
        peer.title=label(row)
        if(peer.title)this.layer.add(peer.title.sprite)
      }
      if(peer.title){
        const posture=row.mode==='sit'?.75:row.mode==='swim'?.86:row.mode==='ride'?.98:1
        peer.title.place(m.p,d,peer.who.height*.01*posture)
        if(row.bot)guests.push(peer.title.sprite)
        else friends.push(peer.title.sprite)
      }
    }
    placeNames(friends.concat(guests),camera,ball)
    this.squad?.update(eye.toArray(),tick,dt,rows)
  }
  /** Read the animated grip after update(), even before rendering a frame. */
  palm(id:string,out:T.Vector3):boolean{
    const body=this.peers.get(id)?.body
    if(!body?.root.visible||!body.root.parent)return false
    body.rightHand.localToWorld(palmOffset(.012,1,'wrap',out))
    return true
  }
  parcelPoint(id:string,out:T.Vector3):boolean{
    const peer=this.peers.get(id),root=peer?.body?.root
    if(!root?.visible||!root.parent||!peer)return false
    const point=parcel(peer.track.actor)
    if(!point)return false
    root.localToWorld(out.fromArray(point))
    return true
  }
  private clearPitch(){
    this.squad?.dispose()
    this.squad=undefined
    this.pattern?.avatar.dispose()
    this.pattern=undefined
  }
  dispose(){
    if(this.closed)return
    this.push([],0)
    this.queue.dispose()
    this.layer.removeFromParent()
    this.closed=true
  }
}
