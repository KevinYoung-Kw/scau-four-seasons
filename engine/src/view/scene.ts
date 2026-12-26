import {ArcadeView} from './rhythm/arcade'
import {serviceRange} from '../systems/shuttleCall'
import {services} from '../systems/shuttleLines'
import {liftReachTicks,liftTicks} from '../systems/collection'
import {binDrop} from '../systems/binRide'
import {binPose} from './vehicle/binPose'
import {RideDriver} from './vehicle/rideDriver'
import {insideCabin,roofLift} from './vehicle/chase'
import {TowView} from './vehicle/tow'
import {ShuttleCrew} from './vehicle/shuttleCrew'
import {phoneFrame,type PhoneLens} from './phoneLens'
import {DeliveryView} from './parcel'
import {TravelShot} from './travelShot'
import {PitchView} from './pitch'
import {fieldLens,fieldPan} from './fieldLens'
import {kickoffLoad,playerStrike} from './strikePose'
import {screenWidth,screenHeight} from '../app/display'
import * as T from 'three'
import {Wardrobe} from '../app/wardrobe'
import {Cast} from './art/cast'
import {envelope} from '../content/lathe'
import type {Assets} from '../app/assets'
import {pigment,type Cage} from './atelier/cage'
import type {World} from '../kernel/world'
import type {Entity,Vec} from '../content/schema'
import {clamp,wave,forward,right,vadd,delta,dot,dist,plane,zero,mul} from '../kernel/math'
import {G,HZ,type TravelState} from '../kernel/protocol'
import {landingBrace} from './landing'
import {Journey} from './journey'
import type {Transit} from './transit'
import {frameHandset} from './handsetFrame'
import {Presentation} from './presentation'
import {profileDraws} from './drawProfile'
import {mountLayer,type Layer} from './layers'
import {createAvatar} from './avatar'
import {studentPattern,studentPrograms} from './playerPortrait'
import {EquipmentDraw} from './equipmentDraw'
import {equipmentOffer,OfferEye,receiveOffer} from './equipmentOffer'
import {barShape} from './avatar/bars'
import {Footing} from './avatar/ground'
import {Spring} from './avatar/spring'
import {NearFocus,lensTravel,slideCamera} from './nearFocus'
import {ReachEye} from './reachEye'
import {CrouchRoom} from './crouchRoom'
import {Filament} from './tether'
import {wrist,spare,type Wrist,type Cable} from '../systems/tether'
import {pedalPose,forkPoint} from '../systems/riding'
import {radiusOf} from '../content/loads'
import {actionTarget} from '../systems/itemActions'
import {eachHand,exchange,handover} from '../systems/hands'
import {bindTool} from './art/loaded'
import {CameraRoll} from './cameraRoll'
import type {Keepsakes} from './keepsakes'
import {devicePhase,remaining,optic,reading,releasePoint} from '../systems/handheld'
import {palmSockets} from '../systems/palmSockets'
import {liftPhase} from '../systems/rightBike'
import {rightingPose} from './avatar/righting'
import {attachStand,hingeStand,SIDE_STAND_ANGLE,helmetOffset} from './vehicle'
import {Practicals} from './lighting/practicals'
import {VehicleBeam} from './vehicleBeam'
import {contact,prop} from './props'
import {crouchDepth} from '../systems/stance'
import {actorSample} from '../systems/actor'
import {seated,transferSample} from '../systems/transfer'
import {deskRest} from '../systems/chairStep'
import {detailDriver} from './detail'
import {FleetViews,parkedBikes} from './vehicle/fleet'
import {VehicleDetails} from './vehicle/proximity'
import {chassis} from './vehicle/models'
import {mountCoach} from './vehicle/coach'
import {cartContact,mountCart} from './vehicle/cart'
import {WingMirror} from './vehicle/wingMirror'
import {rimHandoff,steeringTurn, pilotLocal} from '../systems/cabin'
import {entryFrame} from './avatar/boarding'
import {cabinRim} from './avatar/rim'
import {mountRig} from './vehicle/rig'
import {VertexLight} from './vertexLight'
import {Partitions} from './partitions'
import {Precipitation} from './precipitation'
import {Finish} from './finish'
import {cornerScale} from './projection'
import {Sky} from './sky'
import {createWater} from './water'
import {BadmintonCamera} from './badmintonCamera'
import {Neighbours} from './community'
import {warmParticipantShadows} from './participants'
import {ConversationFocus} from './communityFocus'
import {BadmintonView} from './badminton'
import {badmintonPose} from './avatar/badminton'
import {racketSize} from '../systems/racket'
import {dribblePose} from '../systems/dribble'
import {baskets} from './basket'
import {NearbyParts} from '../../scripts/inspection/huize/loader'

declare const __VEHICLE_RIG__:boolean, __HAS_CAST__:boolean, __GLB__:boolean, __SPATIAL__:boolean
type Binding={e:Entity;mesh:T.Object3D;cart?:ReturnType<typeof mountCart>;tool?:ReturnType<typeof bindTool>;shadow?:ReturnType<typeof contact>;front?:T.Object3D;rear?:T.Object3D;fork?:T.Object3D;axis?:T.Vector3;detail?:ReturnType<typeof detailDriver>;helmet?:T.Group;pedals?:{arm:T.Object3D;spindles:T.Object3D[]};stand?:ReturnType<typeof attachStand>;rig?:ReturnType<typeof mountRig>}
const up=new T.Vector3(0,1,0)
const vector=(p:Vec)=>new T.Vector3(...p)
function prepare(group:T.Object3D){
  group.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return
    const m=obj.material as T.MeshStandardMaterial
    if(m.map)m.map.anisotropy=4
    if(m.transparent){m.depthWrite=false;m.forceSinglePass=true}
    obj.receiveShadow=true
    obj.castShadow=!m.transparent
  })
}
export class View{
  private readonly practicals=new Practicals()
  private near?:NearbyParts
  renderer:T.WebGLRenderer
  readonly arcade:ArcadeView
  camera=new T.PerspectiveCamera(54,1,.055,330)
  scene=new T.Scene()
  sky:Sky
  readonly weather:Precipitation
  readonly water:ReturnType<typeof createWater>
  private layer?:Layer
  private singlesLens=new BadmintonCamera()
  private neighbours:Neighbours
  private tow?:TowView
  private towZoom=new Spring()
  private shuttle:ShuttleCrew
  private pitch:PitchView
  footballWind=0
  private draw=new EquipmentDraw()
  private conversation=new ConversationFocus()
  private badminton:BadmintonView
  readonly wardrobe:Wardrobe
  player:ReturnType<typeof createAvatar>
  private readonly footing:Footing
  private shared?:FleetViews<Binding>
  private vehicleDetails?:VehicleDetails
  private mirror?:WingMirror
  private fleetTemplates=new Map<string,T.Object3D>()
  private previews=new Map<string,T.Object3D>()
  /** One high-resolution display model per asset. Never inherit a streamed
   * distance level, helmet swap or a steering angle from the live vehicle. */
  previewVehicle(id:string,refresh?:()=>void){
    const e=this.w.defs.get(id),asset=e?.view?.asset??(e?.ride?id:undefined)
    if(!e?.ride||!asset)return
    const source=this.fleetTemplates.get(asset)
    if(!source)return
    if(!this.previews.has(asset)){
      const model=chassis(source)
      this.layer?.showcase?.(e,model)
      this.previews.set(asset,model)
    }
    const copy=this.previews.get(asset)!.clone()
    if(e.view?.detailAsset)this.vehicleDetails?.preview(copy,e.view.detailAsset,refresh)
    return copy
  }
  private rideDriver:RideDriver
  bindings=new Map<string,Binding>()
  aim:ReturnType<typeof baskets>
  phone=false
  suspended=false
  readonly journey=new Journey()
  transit?:Transit
  handset=0
  handsetEdge?:number
  // A suspended two-handed action cannot reach for a handset.
  airMenu=false
  handsetTap?:import('./handsetTouch').HandsetTap
  reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches
  get eyeView(){return this.first||this.nearWall}
  first=false
  lookBehind=false
  cinema=false
  private roadShot=new TravelShot()
  get cinemaShot(){return this.cinema?this.roadShot.shot:undefined}
  holding=false
  assist=true
  debug=false
  zoom=5.25
  scale=1
  readonly software:boolean
  private lastSpeed=0
  private acceleration=0
  private camD=5.4
  private roofLift=0
  private nearWall=false
  private ahead=0
  private carryView=new Spring()
  private offerEye=new OfferEye()
  private aimView=new Spring()
  private courtView=new Spring()
  private courtSide=new Spring()
  private aimSide=new Spring()
  private playView=new Spring()
  private singlesView=new Spring()
  private footballView=new Spring()
  private ballSide=new Spring()
  private ballDepth=new Spring()
  private pitchWidth=new Spring()
  private placeView=new Spring()
  private cartView=new Spring()
  private nearFocus=new NearFocus()
  private reachEye=new ReachEye()
  private crouchRoom=new CrouchRoom()
  private bikeView=new Spring()
  private bikeAngle=new Spring()
  private diveView=new Spring()
  private lineView=new Spring()
  private fallView=new Spring()
  private chaseView=new Spring()
  private cables:Partial<Record<Wrist,Filament>>={}
  private handHeight=new Spring()
  private handCentre=new Spring()
  private bounceView=new Spring()
  private bounceSide=new Spring()
  private cargoCentre=new Spring()
  reticle=50
  private doorView=new Spring()
  private doorYaw=new Spring()
  private camSlope=0
  private camRoll=0
  private boomHeight=1.42
  private prev:Vec=zero()
  private readonly presentation:Presentation
  private shown=-1
  private followY=-100
  private roof=0
  private lamplight=0
  private lintelDrop=0
  private delivery?:DeliveryView
  private shade=contact()
  private shoeShades=[contact(),contact()]
  private shoePlane=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2)
  private wires?:T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>
  private drawFrame=0
  // A fixed witness camera can be replayed against a new build or a new
  // assembly. Only exposed during capture. It never teleports the player.
  private witness?:{eye:Vec;target:Vec;fov:number}
  // Use the real lights, colour space and program cache. No hidden scene
  // draw, temporary framebuffer or per-program wait in the game loop.
  private warmPrograms(objects:T.Object3D,textures=true){
    const renderer=this.renderer,previous=renderer.getRenderTarget()
    const face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel()
    try{
      renderer.setRenderTarget(this.finish?.target??null)
      const ready=renderer.compileAsync(objects,this.camera,this.scene).catch(()=>{/* First draw can still compile normally. */})
      if(textures)objects.traverse(node=>{
        if(node instanceof T.Mesh||node instanceof T.Sprite){
          const map=node.material.map
          if(map instanceof T.Texture&&map.image)renderer.initTexture(map)
        }
      })
      return ready
    }finally{
      renderer.setRenderTarget(previous,face,level)
    }
  }
  // Start nearby performances behind the arrival screen. Club equipment
  // and the shared base skin need no external character assets.
  warmApproach(){
    const jobs:Promise<unknown>[]=[]
    if(this.shared)jobs.push(this.shared.prepareApproach(mesh=>this.warmPrograms(mesh,false)))
    // The chase camera sees water on boarding and fades the existing
    // queue on departure. Use the same render target before handing over.
    const prepare=(mesh:T.Object3D)=>{jobs.push(this.warmPrograms(mesh,false))}
    if(this.water?.surface)prepare(this.water.surface)
    this.shuttle.prepareApproach(prepare)
    return Promise.all(jobs)
  }
  warmCast(){
    // Start the shared depth probe behind the loading screen. Its first
    // in-view query can otherwise stall a flight into a lakeside district.
    if(this.water?.receiver)void this.warmPrograms(this.water.receiver,false)
    const cast=this.wardrobe.cast
    if(!cast&&!this.neighbours.atelier)return
    this.dressPlayer(this.w.state)
    this.neighbours.update(this.w.state,0)
    const team=this.player.ready.then(()=>this.neighbours.warm((objects,map,loan)=>{
      const renderer=this.renderer,previous=renderer.getRenderTarget()
      const linear=new T.WebGLRenderTarget(1,1,{depthBuffer:false})
      try{
        // Both quality levels use the same scene-linear material programs.
        if(this.finish)renderer.setRenderTarget(linear)
        const student=studentPrograms(objects,this.player.rig)
        renderer.compile(objects,this.camera,this.scene)
        const tool=loan&&this.bindings.get(loan)?.mesh
        if(tool)renderer.compile(tool,this.camera,this.scene)
        // The lead can be a separate imported model. Prepare the shared
        // resident skin before the first runner appears.
        renderer.initTexture(map)
        const atlas=this.neighbours.atelier&&objects.getObjectByName('atelier-face')&&pigment(this.neighbours.atelier)
        if(atlas)renderer.initTexture(atlas)
        if(renderer.shadowMap.enabled)warmParticipantShadows(objects,map,this.scene,pass=>{
          renderer.setRenderTarget(linear)
          renderer.compile(pass,this.camera)
        },student)
      }finally{
        renderer.setRenderTarget(previous);linear.dispose()
      }
    }))
    return Promise.all([cast?.settle(),team])
  }
  frameFrom(pose:{eye:Vec;target:Vec;fov?:number}|null){
    if(pose===null){this.witness=undefined;return}
    const {eye,target,fov=51}=pose
    const vector=(v:Vec)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
    if(!vector(eye)||!vector(target)||!Number.isFinite(fov)||fov<1||fov>=179||dist(eye,target)<.001)
      throw Error('invalid-camera')
    this.witness={eye:[...eye],target:[...target],fov}
  }
  // Optional camera orbit for action review. It never changes the simulation.
  orbit?:{angle:number;radius:number;height:number;focus?:'head'|'thorax'|'handL'|'handR'|'footL'|'footR'}
  get landscape(){return this.layer?.stream}
  private lowPower?:VertexLight
  private finish?:Finish
  detail=true
  private partitions:Partitions
  readonly album:CameraRoll
  keepsakes?:Keepsakes
  looking=false
  phoneLens?:PhoneLens
  private photoFrame?:ReturnType<typeof phoneFrame>
  takePhonePhoto(){
    if(!this.phoneLens||this.transit?.active)return
    this.photoFrame=undefined
    this.frame(0)
    if(this.photoFrame)return this.album.phone(this.renderer.domElement,this.photoFrame,this.phoneLens.side)
  }
  private readonly beam:VehicleBeam
  constructor(readonly w:World,canvas:HTMLCanvasElement,data:Assets&{atelier?:Cage},readonly compact:boolean){
    this.album=new CameraRoll(w)
    this.presentation=new Presentation(w)
    const gl=canvas.getContext('webgl2',{antialias:!compact,alpha:false,powerPreference:'high-performance'})
    if(!gl)throw Error('浏览器未提供 WebGL 2，请启用硬件加速')
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    this.software=!!info&&/swiftshader|llvmpipe|software rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
    const renderer=this.renderer=new T.WebGLRenderer({canvas,context:gl,alpha:false,powerPreference:'high-performance'})
    this.scale=this.software?.72:1
    renderer.shadowMap.enabled=!this.software;renderer.shadowMap.type=T.PCFShadowMap
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.10
    if(this.software)this.lowPower=new VertexLight(!!w.def.atlas&&!!w.physics.stream)
    else if(!compact)this.finish=Finish.supported(gl)
    if(data.readVehicle)this.vehicleDetails=new VehicleDetails(data.readVehicle,compact||this.software)
    this.partitions=new Partitions(this.software,compact)
    this.beam=new VehicleBeam(this.scene,compact,this.software)
    this.sky=new Sky(this.scene,compact)
    this.weather=new Precipitation(this.scene,w,compact||this.software)
    this.water=createWater(this.scene,w,this.sky,this.weather,compact,this.software)
    this.layer=mountLayer({world:w,renderer,weather:this.weather,scene:this.scene,sky:this.sky,compact,software:this.software,
      primeRegion:objects=>this.warmPrograms(objects,false),
      regional:data.regional,prepareRegion:(group,asset)=>{prepare(group)
        if(!this.software)this.practicals.install(group,asset)
        this.lowPower?.add(group)},
      partition:group=>{this.lowPower?.add(group);this.partitions.add(group)}})
    const scheduled=new Set(data.regional?.entries.map(r=>r.entity))
    if(scheduled.size&&!this.landscape)throw Error('Missing regional presentation adapter')
    this.arcade=new ArcadeView(this.scene,w,compact)
    const stock=new Set(w.def.atlas?.stock?.units.map(row=>row[0]))
    const bays=this.landscape?parkedBikes(w,stock):new Map<string,Entity>()
    for(const e of w.def.entities){
      const view=e.view
      if(!view||view.kind==='node'||e.rhythm||scheduled.has(e.id))continue
      const source=view.asset?data.models[view.asset]:prop(e)
      if(!source)throw Error('未能装配 '+e.id)
      if(e.ride)this.fleetTemplates.set(view.asset??e.id,source)
      if(stock.has(e.id)||bays.has(e.id))continue
      const mesh=e.ride?chassis(source):source
      mesh.position.fromArray(e.p);mesh.rotation.y=e.yaw??0
      if(e.body?.rotation)mesh.rotation.set(...e.body.rotation)
      const tool=e.grip?.tool?bindTool(e,mesh):undefined
      prepare(mesh)
      this.layer?.attach(e,mesh)
      if(__GLB__&&view.asset&&!this.software)this.practicals.install(mesh,view.asset)
      this.scene.add(mesh)
      if(__GLB__&&__SPATIAL__&&view.asset==='huize'&&w.def.models.huizeDetail)
        this.near=new NearbyParts(mesh,'huizeDetail',w.def.models.huizeDetail,prepare)
      if(!e.body||e.body.mode==='fixed')continue
      const b:Binding={e,mesh,tool,shadow:contact()}
      if(view.detailAsset)this.vehicleDetails?.bind(mesh,view.detailAsset)
      if(e.ride)this.attachRide(b,data.details)
      this.bindings.set(e.id,b);this.scene.add(b.shadow!)
    }
    for(const e of w.def.entities)if(e.view?.kind==='node'){
      const mesh=data.models[e.view.asset!].getObjectByName(e.view.node!)
      if(!mesh)throw Error('缺少 '+e.view.node)
      this.bindings.set(e.id,{e,mesh})
    }
    this.aim=baskets(w,this.scene)
    this.badminton=new BadmintonView(this.scene,data.body,compact,
      this.w.singlesHost?.court?.center,this.w.singlesSeat,objects=>this.warmPrograms(objects))
    this.player=createAvatar(data.body)
    this.rideDriver=new RideDriver(this.scene,this.player.root)
    if(w.state.collection)this.tow=new TowView(this.scene,data.body,data.atelier,Object.keys(w.state.collection.bins).length)
    this.shuttle=new ShuttleCrew(this.scene,data.body,data.atelier)
    const cast=(typeof __HAS_CAST__==='undefined'||__HAS_CAST__)&&data.art?new Cast(data.art.list,data.art.read,(compact?9:16)*1024**2):undefined
    this.wardrobe=new Wardrobe(this.player,data.body,cast,data.readBody)
    this.pitch=new PitchView(w,this.scene)
    this.neighbours=new Neighbours(w,this.scene,studentPattern(this.player),compact||this.software,data.atelier,this.wardrobe)
    this.neighbours.warmSight=objects=>this.warmPrograms(objects,false)
    this.footing=new Footing(w)
    this.scene.add(this.player.root,this.shade)
    this.player.root.add(...this.shoeShades)
    // A parked helmet and the wearable one share geometry and material. Only
    // one is visible per vehicle. Transfer ownership at the same transform.
    for(const b of this.bindings.values())if(b.e.ride)this.helmet(b)
    if(stock.size||bays.size){
      const stream=this.landscape
      if(!stream)throw Error('Missing stock page adapter')
      const details=data.details
      this.shared=new FleetViews(w,this.bindings,this.scene,this.fleetTemplates,details,this.software||compact?4:7,
        (id,hidden)=>stream.setStockHidden(id,hidden),e=>{
          const mesh=chassis(this.fleetTemplates.get(e.view!.asset!)!)
          prepare(mesh);this.layer!.attach(e,mesh)
          const b={e,mesh,shadow:contact()}
          this.scene.add(mesh,b.shadow)
          this.attachRide(b,details)
          this.helmet(b)
          return b
        },bays,(e,mesh)=>{
          this.helmet({e,mesh})
          const shade=contact(),[x,,z]=envelope(e.body!)
          shade.position.y=.011;shade.scale.set(1.76*x,1.63*z,1)
          shade.name='TyreContact'
          mesh.add(shade)
        },this.software?41:102)
    }
    this.resize()
  }
  private attachRide(b:Binding,details:Assets['details']){
    const {e,mesh}=b,r=e.ride!,asset=e.view!.asset
    if(r.cart){b.cart=mountCart(mesh,r,contact());return}
    if(__VEHICLE_RIG__)b.rig=r.cabin?mountCoach(mesh,e.id,r):mountRig(mesh,e.id,r.grip)
    this.beam.attach(e.id,mesh)
    const leg=mesh.getObjectByName('SideStand')
    if(r.stand)b.stand=attachStand(mesh,r.stand)
    else if(leg)b.stand=hingeStand(leg,SIDE_STAND_ANGLE)
    const arm=r.pedals&&mesh.getObjectByName('Crank')
    if(arm)b.pedals={arm,spindles:arm.children.filter(n=>n.name==='PedalLeft'||n.name==='PedalRight')}
    const file=asset&&details[asset]
    if(file)b.detail=detailDriver(mesh,file,this.w.def.models[asset!].sha256,this.software,this.compact)
    b.front=mesh.getObjectByName('FrontWheel');b.rear=mesh.getObjectByName('RearWheel')
    b.fork=mesh.getObjectByName('Steering');b.axis=vector(r.steeringAxis).normalize()
  }
  private helmet(b:Binding){
    if(b.e.ride?.cabin||b.e.ride?.cart)return
    const h=b.helmet=new T.Group()
    h.name='SaddleHelmet'
    const s=b.e.ride!
    // A standing scooter has no saddle. Park the helmet on the deck.
    h.position.fromArray(s.deck?[0,s.foot[1],.058]:s.seat).add(vector(helmetOffset))
    const copy=this.player.saddleHelmet()
    copy.morphTargetInfluences![0]=1
    h.add(copy)
    b.mesh.add(h)
  }
  resize(){
    const width=Math.max(1,screenWidth()),height=Math.max(1,screenHeight())
    // Apply the budget before the adaptive scale so its first step is effective
    // even on a large HiDPI panel. The HUD keeps native CSS resolution.
    const budget=this.software?1_200_000:this.compact?1_650_000:2_950_000
    const ratio=Math.min(devicePixelRatio,this.compact?1.55:1.85,Math.sqrt(budget/(width*height)))
    this.renderer.setDrawingBufferSize(width,height,ratio*this.scale)
    this.camera.filmOffset=0
    this.camera.aspect=width/height;this.camera.updateProjectionMatrix()
  }
  private contactShadow(shadow:ReturnType<typeof contact>,pos:Vec,id:string,width:number,depth:number,offset:number,yaw:number){
    const top=vadd(pos,[0,.17,0])
    const hit=this.w.physics.cast(top,vadd(top,[0,-5,0]),.022,[id,'player'],true)
    shadow.visible=!!hit
    if(!hit)return
    const height=Math.max(0,hit.distance-.15-offset)
    const scale=1+Math.min(2,height)*.66
    shadow.position.set(pos[0],top[1]-hit.distance-.022+.011,pos[2])
    shadow.rotation.set(-Math.PI/2,yaw,0,'YXZ')
    shadow.scale.set(width*scale,depth*scale,1)
    shadow.material.opacity=(.58-this.roof*.04)/(1+height*1.85)
  }
  remember(){this.presentation.remember(this.bindings.keys())}
  // The preview and live avatar have separate skeletons. Both take their
  // face, complexion, frame and hair from the same committed student.
  fitStudent(model:Pick<View['player'],'setPortrait'>,p:TravelState['playerPortrait']){
    model.setPortrait(this.neighbours.atelier,p,!this.compact)
  }
  private dressPlayer(s:TravelState){
    const p=s.playerPortrait
    this.wardrobe.sync(s.appearance??(p&&p.attire!=='authored'?{model:'human',outfit:p.attire,reel:false}:undefined))
    this.fitStudent(this.player,p)
  }
  private placeBinding(id:string,{mesh,e}:Binding,s:TravelState){
    const p=this.w.physics,remote=this.w.guestFleet?.ids.has(id)||p.remoteBins.has(id)||p.occupiedBin===id||
      e.view?.kind==='wheelieBin'&&this.w.binRide.shared?.occupied(id)
    const pos=remote?p.p(id):this.presentation.position(id,p.p(id)),v=s.vehicles[id]
    mesh.visible=id!==this.w.movement?.vehicle()&&!p.stored.has(id)&&(remote?dist(s.actor.p,pos)<(this.software?63:116):v?.service||v?.curb?.relief?plane(s.actor.p,pos)<serviceRange:
      dist(s.actor.p,pos)<(e.ride?(this.software?41:102):160))
    if(mesh.visible){
      mesh.position.fromArray(pos);mesh.quaternion.fromArray(remote?p.q(id):this.presentation.rotation(id,p.q(id)))
      if(e.view?.offset)mesh.position.add(vector(e.view.offset).applyQuaternion(mesh.quaternion))
    }
    return pos
  }
  private updatePose(dt:number,s:TravelState,pitchCamera=false){
    this.dressPlayer(s)
    const w=this.w,a=s.actor,p=w.physics
    const actual=delta(a.p,this.prev)
    const elapsed=(s.tick-this.shown)/HZ
    this.shown=s.tick
    const velocity=dist(this.prev,a.p)<.68&&elapsed>.0001?actual.map(x=>x/elapsed) as Vec:zero()
    // At eye level the interactive screen already is the player's phone.
    // Keep the complete hand in its underlying pose, including held props.
    // A delivery bag, ball or two-handed tool keeps its real grip even
    // when viewed from outside. Never take an occupied hand off a load.
    const physical=!a.held&&(!this.eyeView||!!(this.witness||this.orbit))
    const sample=actorSample(s,{velocity,phone:physical&&this.phone})
    const t=a.transition,{pose,vehicleId,engage,contact}=sample
    const angle=this.sharedRoom?.exchangeYaw??sample.bodyYaw
    let stroke:[ReturnType<typeof pedalPose>,ReturnType<typeof pedalPose>]|undefined
    this.shared?.update(s,this.witness?.eye??this.camera.position.toArray())
    let hailAge:number|undefined
    for(const [id,b] of this.bindings){
      const {mesh,e}=b,pos=this.placeBinding(id,b,s),body=e.body!
      if(!mesh.visible){if(b.shadow)b.shadow.visible=false;continue}
      const bin=s.collection?.bins[id]
      if(bin){
        mesh.position.y-=binDrop(bin)
      }
      const vehicle=s.vehicles[id]
      const hail=vehicle?.service?.hail
      if(hail&&!this.first&&!this.phone&&!a.held&&!a.seated&&!a.transition&&!a.riding)hailAge=(s.tick-hail.tick)/HZ
      b.tool?.(s)
      if(vehicle&&e.ride){
        b.cart?.(vehicle,vehicleId===id?sample.stage:0)
        const guest=w.guestFleet?.ids.has(id)
        b.stand?.(a,id,!!(guest||vehicle.coast||vehicle.fall))
        if(b.helmet)b.helmet.visible=!guest&&!e.ride.deck&&a.helmet!==id&&(vehicleId!==id||!engage)
        const spin=-vehicle.wheelTravel/e.ride.wheelRadius
        if(b.front)b.front.rotation.x=-vehicle.frontTravel/(e.ride.frontRadius??e.ride.wheelRadius)
        if(b.rear)b.rear.rotation.x=spin
        if(b.pedals){
          const phase=vehicle.crank??0
          b.pedals.arm.rotation.x=phase
          if(vehicleId===id&&engage&&e.ride.pedals){
            const amount=contact*(1-vehicle.support)
            stroke=[pedalPose(e.ride.pedals,-1,phase,amount),pedalPose(e.ride.pedals,1,phase,amount)]
          }
          for(const pedal of b.pedals.spindles){
            const toe=id===vehicleId&&stroke?stroke[pedal.name==='PedalLeft'?0:1].pitch:0
            pedal.rotation.x=toe-phase
          }
        }
        if(b.fork)b.fork.quaternion.setFromAxisAngle(b.axis!,vehicle.steer)
      }
      if(b.shadow){
        const [x,y,z]=envelope(body)
        const turn=vehicle?.fall?Math.abs(Math.sin(vehicle.roll)):0
        this.contactShadow(b.shadow,pos,id,(x+(y-x)*turn)*1.76,z*1.63,(y+(x*.56-y)*turn)/2,vehicle?.yaw??new T.Euler().setFromQuaternion(mesh.quaternion,'YXZ').y)
      }
    }
    if(this.movement||pitchCamera){
      // The room masks the campus body for the duration of a match.
      // Leave its visibility intact so exit and reconnection restore it.
      if(this.movement)this.player.root.visible=this.shade.visible=false
      this.neighbours.update(s,dt,equipmentOffer(s,this.bindings),this.sharedRoom)
      this.shuttle.update(s,dt,this.bindings)
      this.tow?.update(s,dt,this.bindings,this.sharedRoom?.rides?.bins?.trains)
      this.pitch.update(s)
      this.prev=[...a.p]
      return
    }
    this.rideDriver.update(s,sample,vehicleId?this.bindings.get(vehicleId):undefined,stroke)
    const vehicle=vehicleId?s.vehicles[vehicleId]:null
    const trolley=vehicleId&&this.bindings.get(vehicleId)
    const cartBody=trolley&&trolley.cart?trolley:undefined
    const pushing=vehicle?.cartSeat?undefined:cartBody
    // Once clear of a rolling basket, plant the feet under the operator
    // and let the normal stride handle the lateral landing.
    const seatedCart=cartBody&&vehicle?.cartSeat&&sample.stage>(t?.rolling!==undefined?.48:0)?cartBody:undefined
    const seat=a.seated??(t&&seated(t)?w.seats.resolve(t.id):null)
    const held=a.held?w.defs.get(a.held)!:null
    const size=held?.body?.shape==='box'?held.body.size:null
    const radius=held?.body?.shape==='ball'?held.body.radius:0
    const onlineTray=this.sharedRoom?.carry
    const carry=a.held?vector(this.presentation.position(a.held,w.position(a.held))).sub(vector(a.p)).applyAxisAngle(up,-angle).toArray() as Vec:onlineTray??null
    const root=this.player.root
    root.position.fromArray(a.p)
    const tilt=cartBody&&!seatedCart?0:contact
    root.rotation.set((vehicle?.pitch??0)*tilt,angle,(vehicle?.roll??0)*tilt,'YXZ')
    const inverse=root.quaternion.clone().invert()
    const local=(p:Vec)=>vector(p).sub(root.position).applyQuaternion(inverse).toArray() as Vec
    // Contacts follow both displayed rigid bodies, including interpolation,
    // not an ideal pose computed one frame before a collision.
    const second=a.device?.offhand,other=second&&this.bindings.get(second.id)
    const offhand=other&&other.e.body?.shape==='box'&&a.device?{
      p:local(other.mesh.position.toArray()),q:inverse.clone().multiply(other.mesh.quaternion).toArray(),
      socket:palmSockets(a.device.kind,other.e.body.size,other.e.grip?.sockets).right,
      phase:devicePhase(s,other.e.id)}:undefined
    const pass=handover(s),loading=a.device?.feed&&w.defs.get(a.device.feed.id)
    let ride=null
    const cart=pushing&&engage?cartContact(pushing.mesh,root,pushing.e.ride!.grip,contact):undefined
    if(!cartBody&&vehicleId&&vehicle&&engage){
      const b=this.bindings.get(vehicleId)!,spec=b.e.ride!,pivot=b.fork?.position??new T.Vector3()
      const cab=spec.cabin
      if(cab&&!cab.trike)pivot.fromArray(spec.steeringPivot!)
      const mirror=([x,y,z]:Vec):Vec=>[(cab?2*spec.seat[0]:0)-x,y,z]
      const onBike=(v:T.Vector3)=>v.applyQuaternion(b.mesh.quaternion).add(b.mesh.position).sub(root.position).applyQuaternion(inverse).toArray() as Vec
      const rim=cab&&!cab.trike?cabinRim(b.mesh,inverse,b.axis!,onBike(pivot.clone()),vector(spec.grip).distanceTo(pivot),steeringTurn(spec,vehicle),cab.yoke):undefined
      const grip=(p:Vec)=>{
        const pose=rim?rimHandoff(rim.turn,p[0]<spec.seat[0]?-1:1,rim.yoke):undefined
        const g=vector(p).sub(pivot).applyAxisAngle(b.axis!,pose?.turn??vehicle.steer).add(pivot)
        return onBike(g)
      }
      const foot=(side:-1|1)=>onBike(vector(stroke?stroke[side<0?0:1].point:side<0?mirror(spec.foot):spec.deck?.rear??spec.foot))
      const cabin=cab?{rim,trike:!!cab.trike,yoke:!!cab.yoke,lowSeat:!!cab.door&&cab.steps.length<2,steps:cab.steps.map(([x,y,z])=>onBike(new T.Vector3(x*(t?.side??1),y,z))),
        door:t?entryFrame(b.mesh,inverse,spec.seat,cab.steps,t.side,onBike,cab.door):undefined}:undefined
      const seatPos:Vec=cab?[0,spec.seat[1],0]:spec.seat
      ride={seat:seatPos,cabin,deck:spec.deck,air:vehicle.axles?.air??0,
        bar:cab&&!cab.trike?undefined:barShape(b.fork,spec.grip),
        brake:(!cab||!!cab.trike)&&a.riding===vehicleId&&(a.motion.brake||vehicle.speed*a.motion.forward<-.035),
        stroke:stroke?{up:stroke[1].up,aft:stroke[1].aft,left:stroke[0].pitch,right:stroke[1].pitch,
          powered:!t&&vehicle.speed>0&&a.motion.forward>0&&!a.motion.brake&&!((vehicle.axles?.air??0)&2)}:undefined,
        hat:b.helmet?{p:onBike(b.helmet.position.clone()),q:inverse.clone().multiply(b.mesh.quaternion).toArray()}:undefined,
        leftGrip:grip(mirror(spec.grip)),rightGrip:grip(spec.grip),leftRest:foot(-1),rightRest:foot(1)}
    }
    const speed=vehicle?.speed??0
    this.acceleration+=(clamp((speed-this.lastSpeed)/Math.max(.001,dt),-8,5)-this.acceleration)*(1-Math.exp(-dt*8))
    this.lastSpeed=speed
    this.prev=[...a.p]
    let righting
    if(a.righting){
      const r=a.righting,host=w.defs.get(r.id)!,spec=host.ride!,m=this.bindings.get(r.id)?.mesh
      if(m){
        const map=(local:Vec)=>vector(local).applyQuaternion(m.quaternion).add(m.position)
          .sub(root.position).applyAxisAngle(up,-angle).toArray() as Vec
        const handle=(side:number)=>map(forkPoint(spec,[side*Math.abs(spec.grip[0]),spec.grip[1],spec.grip[2]],s.vehicles[r.id].steer))
        const axis=vector([0,0,-1]).applyQuaternion(m.quaternion).applyAxisAngle(up,-angle).toArray() as Vec
        const {contact,progress}=liftPhase(r)
        righting=rightingPose(handle(r.side),map(spec.seat),axis,r.side,contact,progress,handle(-r.side))
      }
    }
    const lifting=s.collection?.lifting
    if(lifting){
      const bin=this.bindings.get(lifting.id)!.mesh,age=s.tick-lifting.start
      const contact=clamp(Math.min(age/liftReachTicks,(liftTicks-age)/16))
      const progress=1-Math.abs(s.collection!.bins[lifting.id].roll)/(Math.PI/2)
      // Reach toward the near lip, following its rise in the player's frame.
      const [x,y,z]=local(bin.position.toArray())
      const reach=Math.min(-.31,z+.51-.19*progress)
      righting=rightingPose([x+.17,y+.24+.18*progress,reach],[x-.17,y+.21+.18*progress,reach],
        [0,0,-1],1,contact,progress)
    }
    let flight
    if(a.flight&&!a.grounded){
      const x=a.motion.right,yaw=wave(a.yaw-angle)
      const brace=landingBrace(w.physics,a.p,a.v)
      flight={bank:clamp(.84*x-.89*yaw-.21*(a.facing?.rate??0),-1,1),brace,seconds:(s.tick-a.flight.start)/HZ}
    }
    const activeLine=a.tether,secondLine=activeLine?.other??activeLine?.next
    const strand=(t:Cable,hand:Wrist)=>({aim:local(t.point),elapsed:(s.tick-t.start)/HZ,tension:t.tension,hand})
    const underShoe=seatedCart?(x:number,z:number)=>{
      const at=vector([x,0,z]).applyQuaternion(root.quaternion).add(root.position)
      const floor=p.support(at.toArray(),.205,.176,['player',seatedCart.e.id])
      if(floor)return (floor.y+.003-at.y)/(Math.cos(root.rotation.x)*Math.cos(root.rotation.z))
    }:undefined
    const kickoff=this.first?0:kickoffLoad(s.football,s.tick)
    const offer=equipmentOffer(s,this.bindings),acquisition=this.draw.begin(s,w.events,offer?.e.id)
    const playerFrame=receiveOffer(offer,root,{dt,time:s.tick/HZ,action:onlineTray?'carry':seatedCart?'sit':cartBody?'free':sample.action,cart,
      callForPass:!this.first&&s.football?.phase==='play'&&s.football.called!==undefined
        ?(s.tick-s.football.called)/HZ:undefined,
      kickoff,strike:!a.held&&!ride&&!a.seated&&!a.transition?playerStrike(w,s,angle,this.footballWind,kickoff):undefined,
      basketSeat:seatedCart?{origin:local(seatedCart.mesh.position.toArray()),stroke:vehicle!.cartSeat!,height:underShoe,air:vehicle!.axles?.air===3}:undefined,
      suspended:this.suspended,handset:physical?this.handset:0,righting,flight,acquisition,
      ...physical&&this.handsetTap&&{handsetTap:this.handsetTap},crouch:crouchDepth(a),
      crouchRoom:this.crouchRoom.sample(p,a,angle,s.tick,w.events.epoch),
      tool:a.device&&held&&size&&carry?{kind:a.device.kind,phase:devicePhase(s,held.id),progress:a.device.lift,
        p:local(this.bindings.get(held.id)!.mesh.position.toArray()),
        q:inverse.clone().multiply(this.bindings.get(held.id)!.mesh.quaternion).toArray(),
        primarySide:a.device.side,offhand,handoff:pass&&{...pass,half:mul(size,.5)},
        reload:loading&&exchange(loading,s),...palmSockets(a.device.kind,size,held.grip?.sockets)}:undefined,
      propGrip:s.badminton?.entry&&!a.racket?{right:1,clearance:racketSize[0]/2}:undefined,
      badminton:badmintonPose(s.badminton,'player',s.tick,a.racket,
        held?.grip?.tool==='racket'&&size&&carry?{p:carry,height:size[1],
          q:new T.Quaternion().setFromAxisAngle(up,-angle).multiply(this.bindings.get(held.id)!.mesh.quaternion).toArray()}:undefined),
      line:activeLine?{...strand(activeLine,wrist(activeLine)),
        ...(secondLine?{other:strand(secondLine,spare(activeLine))}:{})}:undefined,
      dribble:dribblePose(a),pickup:sample.pickup,
      ground:sample.grounded&&!seatedCart&&(!t||!!cartBody)&&!ride&&!seat&&!a.water?.swimming?this.footing.frame(a.p,angle,actual):undefined,
      contact,side:sample.side,still:ride?.cabin?0:sample.still,yaw:angle,rain:sample.rain,water:a.water,
      transfer:t&&engage&&(!cartBody||!!seatedCart)?{via:local(t.via),dock:local(t.dock),stage:pose!.stage,gear:pose!.gear,
        rolling:t.rolling,equipped:t.equipped||this.player.personalHelmet()}:undefined,
      acceleration:this.acceleration,looking:s.badminton?.entry&&!s.badminton.entry.manualLook&&
        !a.motion.forward&&!a.motion.right?0:sample.looking,hailAge,
      ...{turnRate:sample.turnRate,turnPhase:sample.turnPhase,pivotWeight:sample.pivotWeight},
      sitting:seatedCart?{height:seatedCart.e.ride!.basket!.floor[1],depth:.45,yaw:sample.looking}:seat&&engage?{height:seat.height,depth:seat.depth,yaw:wave(a.yaw-seat.yaw),
        passengerTurn:t?.passenger?wave(t.yaw-angle):undefined,
        desk:deskRest(w.physics,seat.host,t?.dock??a.p,seat.yaw)}:undefined,
      speed:cartBody&&!seatedCart?dot(velocity,forward(angle)):sample.speed,strafe:cartBody&&!seatedCart?dot(velocity,right(angle)):sample.strafe,
      grounded:sample.grounded,vertical:sample.vertical,stridePhase:a.stride,
      charge:sample.charge,release:sample.release,steer:sample.steer,pitch:sample.pitch,carry,ride,
      held:onlineTray?{round:false,takeaway:true,id:'room.supper',mass:.78,halfWidth:.098,halfHeight:.092,halfDepth:.07}:held?{...{id:held.id,mass:held.body?.mass},takeaway:held.view?.kind==='takeaway',round:!size,halfWidth:size?size[0]/2:radius,
        halfHeight:size?size[1]/2:radius,halfDepth:size?size[2]/2:radius,
        turn:new T.Euler().setFromQuaternion(this.bindings.get(held.id)!.mesh.quaternion,'YXZ').y-angle}:null})
    const binId=w.binRide.seat?.id
    const guest=binId?binPose(playerFrame,p.p(binId),s.collection!.bins[binId],a.yaw,binId):this.sharedRoom?.rides?.local(playerFrame)
    if(guest){
      root.position.fromArray(guest.p)
      root.rotation.set(guest.pitch,guest.yaw,guest.roll,'YXZ')
    }
    this.player.update(playerFrame)
    this.badminton.update(s.badminton,a,s.tick,dt,root,s.benchReturn)
    this.neighbours.update(s,dt,offer,this.sharedRoom)
    this.shuttle.update(s,dt,this.bindings,this.transit)
    this.tow?.update(s,dt,this.bindings,this.sharedRoom?.rides?.bins?.trains)
    this.pitch.update(s)
    const rig=this.player.rig
    this.draw.follow(acquisition,s,this.bindings,root,rig)
    const centreX=carry?(size?rig.handL.position.x+rig.handR.position.x:carry[0])*.5:0
    this.cargoCentre.move(clamp(centreX,-.12,.12),23,dt)
    if(a.helmet&&!ride&&!cartBody&&!this.player.personalHelmet())this.player.rig.helmet.visible=true
    if(!guest&&!a.water?.swimming&&(!vehicle||pushing||contact<.7)){
      this.contactShadow(this.shade,a.p,'player',1.12,.89,0,angle)
      if(this.player.soles.some(c=>c.valid))this.shade.material.opacity*=.72
    }else this.shade.visible=false
    // Draw the loaded patch on the same support used by leg IK, including
    // an unsupported heel above a tread. No extra queries or shadow maps.
    for(let i=0;i<2;i++){
      const shade=this.shoeShades[i],c=this.player.soles[i]
      shade.visible=c.valid&&c.clearance<.214
      if(!shade.visible)continue
      const spread=1+2.4*c.clearance
      shade.position.set(c.x,c.y+.006,c.z)
      shade.rotation.set(c.pitch,c.heading,c.roll,'YXZ')
      shade.quaternion.multiply(this.shoePlane)
      shade.scale.set(.282*spread,.41*spread,1)
      shade.material.opacity=.69*(1-clamp(c.clearance/.214))**2
    }
  }
  private updateCamera(dt:number,s:TravelState){
    const w=this.w,a=s.actor,cam=this.camera
    const portrait=cam.aspect<.95,t=a.transition
    const sample=t?transferSample(t):null,phase=sample?.dock??1
    const seat=a.seated??(t&&seated(t)?w.seats.resolve(t.id):null)
    const id=t&&!seated(t)?t.host:a.riding
    const vehicle=id?s.vehicles[id]:undefined
    const mount=vehicle?w.defs.get(id!)!.ride:undefined
    // Push from one side of the follow boom so the operator does not hide
    // the narrow basket. Keep the release smooth even when contact ends
    // immediately. A manual orbit and the first-person eye stay independent.
    this.cartView.move(mount?.cart?phase:0,14,dt,!!(vehicle&&!mount?.cart)||!!seat)
    const cart=this.cartView.x,ride=vehicle&&!mount?.cart?phase:cart,sit=seat?phase:0
    const factor=1-Math.exp(-dt*14)
    const speed=vehicle?.speed??0
    // Look a short way into a bend. Deliberate free-look always wins.
    const cabin=mount?.cabin
    const turning=vehicle?clamp(speed*Math.tan(vehicle.steer)/mount!.wheelbase,-1.38,1.38):0
    const centre=vehicle?clamp(1-Math.abs(wave(a.yaw-vehicle.yaw))/.87):0
    this.ahead+=((this.first?.037:.134)*turning*centre*ride-this.ahead)*(1-Math.exp(-9*dt))
    this.camSlope+=((vehicle?.pitch??0)*ride*centre-this.camSlope)*(1-Math.exp(-7*dt))
    this.camRoll+=((vehicle?.roll??0)*ride*centre-this.camRoll)*(1-Math.exp(-8*dt))
    const ease=(t:number)=>t*t*(3-2*t)
    if(!this.handset&&!this.phone)this.airMenu=false
    else if(a.tether||a.flight)this.airMenu=true
    // The phone is a hand gesture. Keep the normal aim, boom, clearance
    // and lens throughout opening, walking, turning and putting it away.
    const basePitch=a.pitch+this.camSlope*(this.first?1:.63)
    // During a transfer keep the lens on the open side of the body. A
    // long rear overhang otherwise conceals the steps and the driver.
    // Blend into (or back from) the chase boom only once the door closes.
    const doorway=t?.cabin&&!this.first&&!!vehicle
    const envelope=doorway?ease(clamp(Math.min(t.index, t.duration-t.index)/(t.duration*.176))):0
    const profile=doorway?wave(vehicle.yaw+t.side*1.456-a.yaw):0
    this.doorView.move(envelope,doorway?27:12,dt,this.first)
    this.doorYaw.move(profile*envelope,doorway?22:9,dt,this.first)
    const door=this.doorView.x
    // A close drop otherwise goes entirely behind the player's back.
    // Open a sight line beside the shoulder only on a deliberate downward
    // glance at a reachable load. Steering, aim and first person stay literal.
    const lookDown=!this.first&&!this.reducedMotion&&!t&&!seat&&!vehicle&&a.pitch<-.125&&!a.tether&&!a.water?.swimming
    const placement=lookDown&&a.held?w.storageFocus():undefined
    const handoff=lookDown&&(a.held?placement&&w.defs.get(placement.id)?.ride?.basket:w.basketFocus())
    const nearby=handoff?ease(clamp((-a.pitch-.125)/.3)):0
    this.placeView.move(nearby,nearby?10:7,dt,this.first||this.reducedMotion)
    const place=this.placeView.x*(1-ride)*(1-sit)*(1-door)
    // Clear the hands and the low edge of the saddle during recovery.
    // Leave a player's first-person line of sight and zoom choice alone.
    const lifting=a.righting,skipLift=this.first||this.reducedMotion
    const grasp=lifting&&!skipLift?ease(clamp((lifting.index-lifting.approach+12)/45)):0
    this.bikeView.move(grasp,grasp?13:8,dt,skipLift)
    this.bikeAngle.move((lifting?.side??0)*grasp*1.076,grasp?12:8,dt,skipLift)
    const frame=this.bikeView.x
    const flank=cart*(this.first||this.reducedMotion?0:1)
    // A long roof hides a passenger from a short rear boom. Follow from
    // the boarding side while preserving manual orbit and the literal eye.
    const row=seat?w.seats.byKey.get(seat.slot)?.slot:undefined
    const windowSide=row?.entry&&!this.first?Math.sign(row.entry[0]*Math.cos(row.yaw??0)):0
    const profileSeat=windowSide?ease(clamp((sample?.stage??1)/.52)):0
    // A held rear view must not turn the actor, steering or aim.
    const rearView=this.lookBehind&&!t&&!seat&&!a.held&&!a.tether&&!a.flight&&!this.phone&&!this.cinema
    const yaw=rearView?(vehicle?.yaw??a.yaw)+Math.PI:a.yaw+this.ahead+this.doorYaw.x+place*.855+this.bikeAngle.x+flank*(vehicle?.cartSeat?.726:.562)+windowSide*1.26*profileSeat
    const pitch=basePitch+door*(-.055-basePitch)+frame*(-.224-basePitch)
    const f=forward(yaw,pitch),side=right(yaw)
    // The offset, pitch and field of view describe a single camera move.
    // Preserve lens velocity if the player throws, drops or immediately
    // picks up something else, including in the third-person shoulder view.
    this.carryView.move(a.held?1:0,a.held?17:14,dt)
    this.playView.move(a.dribble&&!a.water?.swimming?1:0,11,dt)
    // Follow the swimmer through the surface rather than looking at an
    // opaque sheet from above. Preserve orbit controls and wall clearance.
    const depth=a.water?.swimming?a.water.depth:vehicle&&a.water?a.water.depth:0
    this.diveView.move(clamp((depth-1.43)/.72),15,dt,!a.water)
    const dive=this.diveView.x
    const swing=!vehicle&&!seat&&!a.water?.swimming
    const airborne=swing&&!!a.flight&&!a.grounded&&!this.reducedMotion
    this.lineView.move(swing&&(a.tether?.point||airborne)?1:0,9,dt,!swing)
    // A look input is still the targeting ray. Lift the third-person boom
    // over a descent and widen slightly with speed, without rolling the
    // horizon or pulling a first-person player's eyes away from a ledge.
    const bias=1-clamp(Math.abs(a.pitch)/.71)
    this.fallView.move(airborne&&!this.first?clamp((1.4-a.v[1])/12)*bias:0,9,dt,!swing||this.first||this.reducedMotion)
    this.chaseView.move(airborne?clamp((Math.hypot(...a.v)-7)/15):0,10,dt,!swing||this.reducedMotion)
    const narrow=clamp((.94-cam.aspect)/.51)
    // A deliberate focus moves the boom over the active shoulder. A
    // one-tap activation briefly lifts the hands, not the entire camera.
    const toy=a.device?.kind==='blaster'?a.device:undefined
    const sight=!!(toy?.raised&&!this.first&&!this.reducedMotion&&!a.water?.swimming&&!place)
    this.aimView.move(sight?1:0,sight?18:12,dt,this.first||this.reducedMotion)
    const focus=this.aimView.x*(1-ride)*(1-sit)
    // Keep the two remote approaches in the same view through the
    // colonnade. Move inside the near pair of posts, on the player's
    // shoulder, without steering their look or moving them off cover.
    const social=s.social,stage=social?.intro?.id??social?.match?.id
    const court=stage?w.society.games.get(stage)?.scrimmage:undefined
    const free=this.first||this.reducedMotion||!toy||!!(vehicle||a.tether||a.flight||a.water?.swimming)
    const game=!!court?.entrance&&!!(social?.match||social?.intro?.cover!==undefined)&&!free
    const between=game?clamp((5.6-plane(a.p,court.nodes[court.spawns[0]]))/3.2):0
    this.courtView.move(game?.62+.38*between:0,game?7.1:5.4,dt,this.first||this.reducedMotion)
    const tight=this.courtView.x*(1-place)*(1-ride)
    const left=toy?.side==='left'&&!toy.offhand
    this.aimSide.move(left?-1:1,16,dt,focus<.01)
    const normalShift=(.24*(1-frame)+.23*this.carryView.x+.117*dive-.25*narrow*this.playView.x)*(1-ride)*(1-sit*.65)*(1-.36*place)
    // At paired cover stay over the shoulder facing the open aisle.
    // Do not lean through the post behind the other shoulder.
    const lane=court?.entrance?.meet
    const distance=lane&&game?plane(a.p,court.nodes[lane[0]])-plane(a.p,court.nodes[lane[1]]):0
    const biasSide=distance>.245?-1:distance<-.245?1:this.aimSide.x
    this.courtSide.move(game&&between>.76?biasSide:this.aimSide.x,11,dt,tight<.01)
    const opening=normalShift+tight*((.69-.13*narrow)*this.courtSide.x-normalShift)
    const focusSide=this.aimSide.x+tight*(this.courtSide.x-this.aimSide.x)
    const football=s.football,liveFootball=!!football?.players.length&&
      !['gather','huddle','lineup','leave'].includes(football.phase)
    const pitchMode=!this.first&&(liveFootball||s.training&&!football)
    this.footballView.move(pitchMode?(liveFootball?1:.68):0,7.3,dt,this.first||this.reducedMotion)
    const matchFrame=this.footballView.x
    const activeCourt=s.badminton&&s.badminton.phase!=='invite'&&(!s.badminton.entry||a.p[0]<s.badminton.center[0])
    const watching=clamp((-Math.sin(a.yaw)-.55)/.42)*clamp((.91-Math.abs(a.pitch+.13))/.59)
    this.singlesView.move(activeCourt&&!this.first?watching:0,8.5,dt,this.reducedMotion)
    const singlesFrame=this.singlesView.x
    // Follow a pass without steering the player. Keep the attack axis
    // fixed for the arrow keys. Centre between nearby runners, with a
    // smaller lateral budget on narrow screens and at intentional zoom.
    const pitchBall=liveFootball&&!this.first?w.football.current?.field.pitch.ball:undefined
    const rel=pitchBall?delta(w.position(pitchBall),a.p):undefined
    const lateral=rel?dot(rel,side):0,alongBall=rel?dot(rel,forward(yaw)):0
    const drift=pitchBall?w.physics.velocity(pitchBall):undefined
    const framingBall=fieldLens(lateral,alongBall,drift?dot(drift,side):0,drift?dot(drift,forward(yaw)):0,cam.aspect,this.zoom)
    // A practice restart reuses the very same ball. Keep the taker and
    // goal in frame instead of chasing a rebound then whipping back.
    if(football?.drill){
      framingBall.depth=clamp(framingBall.depth,-.55,1.25)
      framingBall.pull=Math.min(framingBall.pull,.75)
      framingBall.side=clamp(framingBall.side,-.9,.9)
    }
    const snapBall=this.reducedMotion||!pitchBall||matchFrame<.02
    // The same lag can lose the first lateral pass on a narrow display.
    this.ballSide.move(framingBall.side,10.8+5.6*narrow,dt,snapBall)
    this.ballDepth.move(framingBall.depth,10,dt,snapBall)
    this.pitchWidth.move(framingBall.pull,framingBall.pull>this.pitchWidth.x?9.5:5.2,dt,snapBall)
    const wideBall=clamp(this.pitchWidth.x/6.8)*matchFrame
    const shift=opening+matchFrame*(portrait?.76:1.15)+focus*((.738-.232*narrow)*focusSide-opening)
    // Blend crouch, sit and saddle height through the transfer. Use the
    // animated head for near views, damp only small footstep motion.
    const head=vector(this.player.rig.head.position.toArray()).applyQuaternion(this.player.root.quaternion)
    const eyeHeight=head.y+.054
    const lowPose=crouchDepth(a)
    const basket=vehicle?.cartSeat?cart:0
    const targetHeight=1.42-.55*lowPose+this.crouchRoom.lift-.258*basket-.28*dive+ride*(cabin?Math.max(.04,mount!.offset[1]-.91):.032)+sit*((seat?.height??0)+.686-1.42)
    const guestSeat=w.passengerSeat
    const shoulder=guestSeat?guestSeat.eye[1]-a.p[1]:targetHeight+(eyeHeight-1.604)*(t?.48*(1-phase):0)
    this.boomHeight+=(shoulder-this.boomHeight)*factor
    // The feet swing towards the next bin as the towing rope lifts the
    // mouth. Start the chase sweep above the rim, clear of the next shell.
    const pivot=w.binRide.seat?vadd(w.position(w.binRide.seat.id),[0,.77,0]):vadd(a.p,[0,this.boomHeight,0])
    // In a cabin, the headrest blocks a rearward eye. Borrow the collision-
    // checked exterior boom until release, preserving the chosen view.
    const cockpit=this.first&&!(rearView&&cabin)
    if(cabin&&vehicle&&!cockpit){
      const center=vector(pilotLocal(mount!)).applyQuaternion(this.player.root.quaternion)
      pivot[0]-=center.x*ride*.91*(1-door);pivot[2]-=center.z*ride*.91*(1-door)
      pivot[1]+=(a.p[1]+1.29-pivot[1])*door
    }
    if(seat){
      const step=forward(seat.yaw)
      pivot[0]+=.24*step[0]*sit*(1-profileSeat);pivot[2]+=.24*step[2]*sit*(1-profileSeat)
    }
    if(Math.abs(this.followY-pivot[1])>.6||!a.grounded)this.followY=pivot[1]
    else this.followY+=(pivot[1]-this.followY)*factor
    pivot[1]=this.followY-.315*place-.43*frame-.306*flank-.087*basket
    if(flank>.001){
      const step=forward(a.yaw),lead=.36*flank-.474*basket
      pivot[0]+=lead*step[0];pivot[2]+=lead*step[2]
    }
    if(frame>.001){
      const reach=forward(a.yaw)
      pivot[0]+=.38*frame*reach[0];pivot[2]+=.38*frame*reach[2]
    }
    // Bring the dribbler and their feet into the same readable silhouette
    // at normal follow distance. Never push in over an intentional close-up.
    if(matchFrame>.001){
      const ahead=forward(a.yaw)
      const lead=1.05+this.ballDepth.x-.64*wideBall
      const pan=fieldPan(this.ballSide.x,this.camD,lead,cam.aspect,shift)
      pivot[0]+=matchFrame*(ahead[0]*lead+side[0]*pan)
      pivot[2]+=matchFrame*(ahead[2]*lead+side[2]*pan)
      pivot[1]-=matchFrame*.18
    }
    const framing=this.playView.x*clamp((this.zoom-3)/2)*(portrait?.185:.096)
    this.towZoom.move(a.riding&&!this.first?(s.collection?.train.length??0):0,6,dt,this.reducedMotion)
    if(this.towZoom.x>.01){
      const back=forward(yaw)
      pivot[0]-=back[0]*this.towZoom.x*.52
      pivot[2]-=back[2]*this.towZoom.x*.52
    }
    const boom=(this.zoom+this.towZoom.x*.85+singlesFrame*(portrait?.92:.67)+this.pitchWidth.x*matchFrame+matchFrame*(portrait?2.82:2.44)+(cabin?ride*mount!.wheelbase*1.22:0))*(portrait?1.13:1)*(1+.24*ride-.28*sit-.584*flank-.059*basket)*(1-.44*dive)*(1-framing)*(1+this.lineView.x*.14+this.chaseView.x*.072)
    const baseBoom=boom+frame*(Math.min(boom,2.82+.66*Number(portrait))-boom)+place*(Math.min(boom,2.46+.44*Number(portrait))-boom)+door*(Math.min(boom,4.45)-boom)
    const shoulderD=baseBoom-tight*Math.max(0,baseBoom-(1.65+.082*narrow)*clamp(this.zoom/5.25,.76,1.49))
    const horizontal=shoulderD+focus*(Math.min(shoulderD,2.13+.76*narrow)-shoulderD)
    const armPitch=pitch-.205-Math.min(.23,this.towZoom.x*.065)-.037*singlesFrame-.24*matchFrame-.11*wideBall+.188*profileSeat-.128*flank+.084*focus+.177*dive+.124*this.lineView.x-.286*this.fallView.x+(cabin?.094*ride:0)
    const goal=vadd(vadd(pivot,side,shift),forward(yaw,armPitch),-horizontal)
    goal[1]+=.425*tight*(1-.55*focus)
    let orbitPitch=armPitch,orbitYaw=0
    // Camera-only overheads apply continuously while walking, mounting
    // and driving. They have no mass or contact response for the player.
    if(!cockpit&&this.layer?.chaseCeiling){
      const ceiling=this.layer.chaseCeiling(pivot,goal)
      if(ceiling!==undefined&&goal[1]>ceiling){
        goal[1]=ceiling
        orbitPitch=Math.atan2(pivot[1]-goal[1],horizontal*Math.cos(armPitch))
      }
    }
    // Ease an ordinary walking boom under suspended panels, then pass
    // the adjusted goal through the same body and structural sweeps.
    if(!this.first&&swing&&!game&&!a.tether&&!a.flight&&a.grounded&&focus<.01){
      const drop=this.landscape?.lintels.lower(pivot,goal)??0
      this.lintelDrop=Math.max(drop,this.lintelDrop*(1-factor))
      if(this.lintelDrop>.001){
        goal[1]-=Math.min(this.lintelDrop,Math.max(0,goal[1]-pivot[1]))
        orbitPitch=Math.atan2(pivot[1]-goal[1],horizontal*Math.cos(armPitch))
      }
    }else this.lintelDrop=0
    if(dive>0&&a.water){
      goal[1]-=dive*Math.max(0,goal[1]-a.water.level+.18)
      orbitPitch=Math.atan2(pivot[1]-goal[1],horizontal*Math.cos(armPitch))
    }
    let offset=delta(goal,pivot),d=dist(goal,pivot)
    const skip=['player',a.held||'',a.device?.offhand?.id||'',a.riding||guestSeat?.id||'',t?.host||'',a.seated?.host||'']
    // The rear pad crosses the boom's pivot just before grip ownership
    // changes. Keep the same clearance from it on both sides of that tick.
    if(s.social?.intro?.handoff)skip.push(s.social.intro.handoff.item)
    // The orbit points between the rider and the frame. As the bars
    // rise they cross that *target*, never the lens. An initial overlap
    // would switch to first person exactly at the top of the lift.
    if(lifting||frame>.004&&a.preferred)skip.push(lifting?.id??a.preferred!)
    if(pitchBall)skip.push(pitchBall)
    const hit=w.physics.castCamera(pivot,goal,.185,skip,true)
    const panel=w.physics.stream?.data.cover?.cast(pivot,goal)
    let max=Math.max(0,Math.min(hit?hit.distance-.055:d,panel?panel.distance-.21:d))
    const hull=cabin&&vehicle&&!cockpit&&door<.34&&ride>.88?w.defs.get(id!)!.body:undefined
    const center=hull?.shape==='box'?w.position(id!):undefined
    this.roofLift=center&&hull?.shape==='box'?
      roofLift(hull.size,center[1]+hull.size[1]*.5-pivot[1],max,orbitPitch,this.roofLift,dt):0
    if(this.roofLift){
      const angle=orbitPitch-this.roofLift
      const flankAngle=Math.sign(cabin!.eye[0])*Math.min(.61,1.36*this.roofLift)*centre
      const raised=vadd(pivot,forward(yaw+flankAngle,angle),-d)
      const cap=this.layer?.chaseCeiling?.(pivot,raised)
      // Both sweeps, including thin canopy panels, must clear the new ray.
      if(cap===undefined||raised[1]<=cap){
        // Stay in front of the original occluder plane as the raised ray
        // clears a lip. Otherwise the lens can briefly fly behind the
        // fascia and snap forward again on the very next frame.
        const plane=max*Math.cos(orbitPitch)/(Math.cos(angle)*Math.cos(flankAngle))
        const room=Math.min(plane,d*lensTravel(w.physics,skip,pivot,raised))
        if(room>=max*.86){
          offset=delta(raised,pivot);max=room
          orbitPitch=angle+.29*this.roofLift
          orbitYaw=flankAngle*.78
        }
      }
    }
    // Turning to face a partner can put a narrow post directly behind
    // the player. Try a shorter, wider shoulder before changing views.
    // Both alternatives use the standard lens reserve and collision mask.
    if(game&&max<1.21){
      const arm=forward(yaw,armPitch),lean=Math.sign(biasSide)
      for(const width of [lean*.62,lean*.29,-lean*.505]){
        const near=vadd(vadd(pivot,arm,-1.3),side,width)
        near[1]+=.36*tight
        if(lensTravel(w.physics,skip,pivot,near)<1)continue
        offset=delta(near,pivot);max=d=dist(near,pivot)
        break
      }
    }
    // Keep a small reserve inside the swept distance. A seam can vary by a
    // centimetre between two adjoining slabs. Smooth that noise equally in
    // both directions while a real obstacle still shortens the arm at once.
    const target=Math.max(0,max-.024*clamp((d-max)/.16))
    this.camD=Math.min(max,this.camD+(target-this.camD)*factor)
    const filming=this.cinema&&!this.first&&!t&&!this.phone&&!this.suspended&&!this.transit?.active&&!this.witness&&!this.orbit
    this.nearWall=!filming&&this.camD<(this.nearWall?1.13:.82)
    const obscured=center&&vehicle&&hull?.shape==='box'&&
      (this.camD<mount!.wheelbase*.82||insideCabin(vadd(pivot,offset,this.camD/d),center,hull.size,vehicle))
    const first=cockpit||this.nearWall||!filming&&!!obscured
    // Allow both wrists to enter the lower part of the frame. Use the
    // saddle frame for the offset, so looking sideways turns the head
    // without orbiting the player's eye around the handlebars.
    // Keep the eye's blend clock running behind the third-person view.
    // A manual view switch mid-pass should open on the very same grip.
    const prepared=this.offerEye.frame(s,dt,!this.reducedMotion&&!this.phone&&!vehicle&&!seat)
    const accepting=first?prepared:0
    const carry=(this.carryView.x+(1-this.carryView.x)*accepting)*(1-ride)*(1-sit)
    // A downward look must be from above the hands, not behind the hips.
    // Withdraw framing smoothly as wrists enter the optical field naturally.
    // Descending rotates the entire cockpit. Treating the bank as a
    // manual downward glance would pull the eye in front of short grips.
    const tilt=clamp((-a.pitch-.12)/1.13),low=tilt*(.84+.16*tilt*(3-2*tilt))
    const hands=this.player.rig
    const dribble=a.dribble,cycle=dribble?.cycle
    // Frame the occupied side and the whole rebound. The ball's changing
    // height must never drive the lens once a run is underway.
    const tracking=1-ease(clamp((a.pitch-.25)/.56))
    this.bounceView.move(cycle?1:0,cycle?18:21,dt)
    // A requested crossover can start only after the return is cushioned.
    // Lead by the last few milliseconds of that catch, never by the keypress.
    let palm=cycle?.side??0
    if(cycle&&dribble.mode==='auto'&&!dribble.pending)
      palm+=(dribble.side-palm)*ease(clamp((cycle.phase-.92)/.08))
    this.bounceSide.move(palm,this.reducedMotion?11:15,dt)
    const bounce=this.bounceView.x*(1-this.player.swimming)*tracking
    const liftHeight=(hands.handL.position.y+hands.handR.position.y)*.5+.57*lowPose
    this.handHeight.move(clamp((liftHeight-1.18)/.49),33,dt)
    const elevation=this.handHeight.x
    this.handCentre.move(clamp((hands.handL.position.x+hands.handR.position.x)*.33,-.136,.136),24,dt)
    const armBias=this.handCentre.x
    const swim=this.player.swimming
    // Water raises the occupied hands to the surface. A shorter downward
    // glance keeps a carried object below the horizon and the lift in view.
    const cradle=.128+(.271+.035*(1-narrow)+.081*narrow*(1-lowPose))*(1-elevation)
    // Long toys now rest nose down below the support hand. Keep the low
    // grip clear of the lower HUD, giving the full sightline back on aim.
    const long=first&&(toy?w.defs.get(toy.id)?.grip?.handling?.stance==='long':accepting>0)
    const restPitch=long?.398:.18
    // A higher eye still has to see the physical grip. Follow the tool a
    // little with the lens only. The sight projects the real ballistic path.
    const handPitch=toy?restPitch*(1-toy.lift)+.46*this.crouchRoom.lift:cradle*(1-swim)+(.016+.049*(1-elevation))*swim+bounce*(.795-.03*narrow-.042*lowPose-cradle)
    const slope=clamp(-this.camSlope/.315)
    // The same downward grade hides bars that sit close to the saddle
    // sooner. Account for the actual cockpit triangle at the eye.
    const nearGrip=mount?Math.atan2(Math.max(0,.5*mount.wheelbase+mount.grip[2]-mount.seat[2]),
      Math.max(.2,eyeHeight-mount.grip[1])):0
    // A fork tips down before the damped horizon after a jump. Give the
    // shorter cockpit enough space for both wrists during that lag.
    const descent=vehicle?clamp((this.camSlope-vehicle.pitch*ride*centre)/.155):0
    const climb=clamp(this.camSlope/.435)
    const bars=.427-.043*narrow+.080*cart*(1-narrow)+Math.min(.106,.52*nearGrip)*(slope+.78*descent)+(.119+.115*narrow)*climb
    const cradlePitch=handPitch*carry+(!a.held?(restPitch-handPitch)*accepting:0)
    const lower=(ride*(cabin?.125:bars)+.044*sit+cradlePitch+.137*swim*(1-carry))*(1-low)
    const angle=first?Math.max(-1.49,pitch-lower):orbitPitch+.064-.044*dive-(cabin?.043*ride:0)
    const wet=first?this.player.diving*carry*narrow:0
    let fov=(portrait?67:54)+(first?13+ride*(14+10.8*narrow+4*slope+(4.7+2.8*narrow)*climb)+carry*(20+4*narrow)+2*(1-ride)*(1-carry):2)+Math.abs(speed)*ride*.58
    fov+=6.5*matchFrame
    if(first)fov+=9*cart*(1-narrow)
    fov+=this.lineView.x*(first?6:5.3)+this.chaseView.x*(first?2.4:5.2)
    if(cabin)fov+=first?(83+19*narrow+Math.abs(speed)*.24-fov)*ride:3.8*ride
    if(first&&guestSeat)fov=82+15*narrow
    if(first){
      const loose=1-elevation
      const playing=this.playView.x*loose*(1-bounce)
      fov+=(playing*(12-9*narrow)+bounce*(23-12*narrow))*carry*(1-low)
    }
    // Reserve horizontal room on a narrow handset when a loaded
    // swimmer pitches forward and brings both wrists near the lens.
    if(wet>.001)fov+=wet*clamp(360/Math.PI*Math.atan(.852/cam.aspect)-fov,0,19)
    // A small, damped push follows the actual hand that released the ball.
    // Neither the player's aim nor the physics ray receives camera motion.
    let pitchKick=0,rollKick=0
    if(toy&&!this.reducedMotion&&this.handset<.01){
      for(const key of eachHand(toy)){
        const t=clamp(devicePhase(s,key)/.196)
        if(t>=1)continue
        const beat=Math.sin(t*Math.PI)*Math.exp(-t*2.9)
        const strength=w.defs.get(key)?.grip?.handling?.stance==='long'?1:.72
        pitchKick+=.013*beat*strength
        rollKick+=.007*beat*(key===toy.id?1:-1)*(toy.side==='left'?-1:1)
      }
    }
    const inward=first?0:.133*narrow*tight*this.courtSide.x
    cam.rotation.set(angle+pitchKick,yaw+inward+(first?0:orbitYaw),this.camRoll*(first?.22:.065)+rollKick,'YXZ')
    const pos=first?vadd(pivot,f,.056*(1-ride)):vadd(pivot,offset,this.camD/d)
    // Only a deliberate downward look at a reachable, resting item opens
    // the shoulder. No tracking of a thrown ball, a runner or a moving bike.
    const disabled=first||this.reducedMotion||!!(vehicle||a.tether||a.flight||a.righting||a.water?.swimming||s.badminton)
    const intent=lookDown&&!disabled&&!handoff&&!a.held&&a.grounded?
      ease(clamp((-a.pitch-.17)/.31))*ease(clamp((1.78-Math.hypot(a.v[0],a.v[2]))/1.21)):0
    const item=intent?w.focus():undefined
    const resting=item?.grip&&Math.hypot(...w.physics.velocity(item.id))<.32?
      {id:item.id,position:this.presentation.position(item.id,w.position(item.id))}:undefined
    const rear=seat&&!windowSide&&!disabled?sit*ease(clamp((Math.cos(yaw-seat.yaw)-.28)/.63)):0
    const space=resting?(x:number)=>lensTravel(w.physics,skip,pos,vadd(pos,side,x)):undefined
    const correction=this.nearFocus.frame(dt,{pivot,eye:pos,side,yaw,pitch:armPitch,length:d,fov,aspect:cam.aspect,space},
      rear,resting,intent,disabled)
    if(correction){
      slideCamera(w.physics,skip,pivot,pos,correction.offset)
      fov+=correction.widening
    }
    const inspect=first&&!guestSeat&&!vehicle&&!seat&&!a.water?.swimming&&!a.flight&&!a.tether
    if(!inspect)this.reachEye.reset()
    if(first){
      // Follow the physical support, not the existence of a transition.
      // At handoff the head is still absorbing the previous step. Switching
      // straight to the walking weight there jerks the eye back up.
      const supported=clamp((ride+sit+this.player.swimming)*1.58)
      const follow=.24+.67*Math.max(lowPose,supported*supported*(3-2*supported))
      const back=(.207+.115*narrow)*ride+(.254+.014*narrow)*carry
      const heading=forward(vehicle?.yaw??yaw)
      const horizontal=1-ride*.71
      // In portrait the shooting arm otherwise falls outside the narrow
      // horizontal field. Bring the eye under the pair of raised wrists,
      // retaining a clear aiming line between the forearms.
      const shoulderPad=long?.071*(left?-1:1)*(1-(toy?.lift??0))*(1-.61*narrow):0
      const resting=(.034-shoulderPad+armBias*narrow-(.102-.118*narrow)*elevation+
        narrow*(1-swim)*(.058*(1-lowPose)*(1-elevation)-.057*lowPose*elevation)+
        swim*(armBias*(.84-.51*narrow)-.03*elevation*narrow))*carry
      const rock=(head.x*side[0]+head.z*side[2])*follow*horizontal
      const lateral=resting*(1-bounce)+this.bounceSide.x*(.065+.259*narrow)*carry*tracking-rock*bounce
      pos[0]+=head.x*follow*horizontal-heading[0]*back+side[0]*lateral
      pos[2]+=head.z*follow*horizontal-heading[2]*back+side[2]*lateral
      // Most of the lift is already in the animated head. Raise only the
      // damped reference share, leaving grip and sight projection intact.
      pos[1]+=1.608-this.boomHeight+(eyeHeight-1.608)*follow+(this.crouchRoom.lift-.57*lowPose)*(1-follow)+.019*ride-.046*carry*narrow*elevation
      let seatUp:T.Vector3|undefined
      if(vehicle&&vehicle.pitch>0){
        // The bars, saddle and eye rise together. Damping the world-space
        // horizontal head offset pushes the eye through the cockpit as the
        // nose lifts. Rotate the seated eye frame first, then damp only the
        // rider's local motion relative to the seat.
        const rise=clamp(vehicle.pitch/.2)
        const share=rise*rise*(3-2*rise)*ride
        seatUp=up.clone().applyQuaternion(this.player.root.quaternion)
        seatUp.lerp(up,1-share*(1-low)).normalize()
        const anchor=hands.head.position.clone()
        anchor.x*=follow*horizontal
        anchor.z=anchor.z*follow*horizontal+back
        anchor.y=1.608+(anchor.y+.054-1.608)*follow+.019*ride
        anchor.applyQuaternion(this.player.root.quaternion)
        pos[0]+=(a.p[0]+anchor.x-pos[0])*share
        pos[2]+=(a.p[2]+anchor.z-pos[2])*share
        pos[1]+=(a.p[1]+anchor.y-pos[1])*share
      }
      if(sit&&seat){
        const step=forward(seat.yaw)
        pos[0]-=.24*step[0]*sit;pos[2]-=.24*step[2]*sit
      }
      // Looking down puts the eye in front of the sternum and above
      // the knees. Preserve a short head turn, not an orbit of the seat.
      const body=this.player.root.rotation.y,transverse=right(body)
      const look=forward(yaw)
      const away=(1-Math.cos(yaw-body))*.5
      // Lean over a lowered two-handed item before the collar reaches
      // the near plane. The regular camera sweep still limits wall travel.
      const over=inspect&&toy?carry*(1-lowPose)*(.049+.283*(1-low))*(1-.9*toy.lift):0
      const reach=.198-.056*carry-.052*ride+.19*away*away+over
      const sway=(transverse[0]*head.x+transverse[2]*head.z)*(.23+.39*ride)
      const eye=[a.p[0]+head.x*.84+look[0]*reach-transverse[0]*sway,
        a.p[1]+eyeHeight+.024,
        a.p[2]+head.z*.84+look[2]*reach-transverse[2]*sway]
      for(let k=0;k<3;k++)pos[k]+=(eye[k]-pos[k])*low
      if(inspect){
        const height=a.held&&a.reach?w.position(a.held)[1]-a.p[1]:1
        const adjustment=this.reachEye.advance(dt,dot(delta(pos,a.p),look),head.x*look[0]+head.z*look[2],a.reach,height)
        pos[0]+=look[0]*adjustment;pos[2]+=look[2]*adjustment
      }
      if(a.water?.swimming&&!vehicle&&!seat){
        // Keep the waterline clear of the near plane for a surface
        // stroke. Transfer height to the articulated head as the torso
        // rolls over into a dive, including when carrying an object.
        const floating=Math.max(pos[1],Math.min(a.water.level+.102,a.p[1]+1.61))
        const swimming=a.p[1]+eyeHeight+.007+.017*low
        pos[1]=floating+this.player.diving*(swimming-floating)+wet*(.054-.076*elevation)
        // Track the supported grip, excluding a paddling arm from framing
        // so a sweeping hand cannot move the camera across the face.
        const lateral=(pos[0]-a.p[0])*transverse[0]+(pos[2]-a.p[2])*transverse[2]
        const offset=wet*(1-away)*(this.cargoCentre.x-lateral)
        pos[0]+=transverse[0]*offset
        pos[2]+=transverse[2]*offset
      }
      if(cabin&&vehicle&&ride){
        const seated=vector(delta(cabin.eye,pilotLocal(mount!))).applyQuaternion(this.player.root.quaternion)
        // Keep the lens on the driver's own side of the windscreen,
        // including while checking a side window on a banked surface.
        const reach=.029*low
        const eye=vadd(vadd(a.p,seated.toArray() as Vec),forward(yaw),reach)
        for(let k=0;k<3;k++)pos[k]+=(eye[k]-pos[k])*ride
      }
      if(guestSeat){
        // Start at the cushion, then let the same animated collar and wall
        // sweeps as the driver's view correct the eye. A rear rider peeks
        // past one shoulder instead of staring into the driver's helmet.
        const bike=!w.binRide.seat&&!w.defs.get(guestSeat.id)?.ride?.cabin
        const look=wave(yaw-guestSeat.yaw),ahead=Math.max(0,Math.cos(look))
        // A bin passenger holds the crossbar and keeps their eyes level as
        // the shell tips. Follow the animated head through the weight shift.
        const anchor=w.binRide.seat?this.player.rig.head.localToWorld(new T.Vector3(0,.079,-.097)):vector(guestSeat.eye)
        if(bike){
          const lean=.275*ahead*ahead-.161*Math.sin(look)
          anchor.add(vector([lean,.105+.023*ahead,.054-.088*Math.sin(look)**2])
            .applyQuaternion(this.player.root.quaternion))
        }
        seatUp=w.binRide.seat?up:up.clone().applyQuaternion(this.player.root.quaternion)
        anchor.toArray(pos)
      }
      // The fitted jacket has a taller open collar than the base rig.
      // Reserve space below the frame during the two-handed approach.
      // This only moves the eye forward. The projection and ray stay put.
      const rim=inspect?(long?.341:.246)*Math.sqrt(clamp(toy?carry*(1-toy.lift):accepting)):0
      this.player.fitEye(vector(pos),cam.quaternion,fov*Math.PI/360+rim,seatUp).toArray(pos)
      // Retain a safe eye point when the player looks around a pillar.
      const clip=w.physics.castCamera(pivot,pos,.115,skip)
      if(clip){
        const u=clamp((clip.distance-.03)/(dist(pos,pivot)||1))
        for(let k=0;k<3;k++)pos[k]=pivot[k]+(pos[k]-pivot[k])*u
      }
    }
    cam.position.fromArray(pos)
    const framingRadius=cabin?Math.max(1.52,mount!.cabin!.track*.92):.59+.41*ride
    this.landscape?.focus(pivot,(first||this.witness||this.orbit)?0:framingRadius)
    if(this.witness){
      const {eye,target,fov}=this.witness
      cam.position.fromArray(eye);cam.lookAt(...target)
      cam.fov=fov;cam.updateProjectionMatrix()
      this.player.firstPerson(false);cam.updateMatrixWorld()
      return
    }
    if(this.orbit){
      const {angle,radius,height,focus}=this.orbit
      const yaw=(t?.yaw??(a.riding?s.vehicles[a.riding].yaw:a.seated?.yaw)??a.yaw)+angle
      const around=t?vadd(a.p,delta(t.dock,a.p),.38):a.p
      const landmark=focus&&/^(head|thorax|hand[LR]|foot[LR])$/.test(focus)?this.player.rig[focus]:null
      const aim=landmark?this.player.root.localToWorld(landmark.position.clone()).toArray() as Vec:
        vadd(around,[0,.952-.192*sit,0])
      const behind=vadd(vadd(aim,forward(yaw),-radius),[0,height,0])
      // A close parked bike is part of the subject in review mode.
      const obstruction=w.physics.cast(aim,behind,focus?.startsWith('foot')?.065:.115,[...skip,...w.physics.fleet.near(aim,2.1).map(e=>e.id)])
      cam.position.fromArray(obstruction?vadd(aim,delta(behind,aim),Math.max(0,obstruction.distance-.03)/dist(aim,behind)):behind)
      cam.lookAt(...aim)
      cam.fov=46;cam.updateProjectionMatrix()
      this.player.firstPerson(false);cam.updateMatrixWorld()
      return
    }
    if(filming){
      const scale=cabin?clamp(mount!.wheelbase*.49,1.31,2.55):id?1.13:.89
      const center:Vec=[pivot[0],pivot[1]-(cabin?.48:id?.3:.36),pivot[2]]
      this.roadShot.frame(w,cam,center,vehicle?.yaw??a.yaw,id||'player',scale,
        vehicle?.speed??Math.hypot(a.v[0],a.v[2]),skip,dt,this.reducedMotion,turning)
      this.player.firstPerson(false);return
    }else this.roadShot.reset()
    fov=this.singlesLens.frame(cam,fov,s.badminton,a,first,dt)
    if(toy)fov-=first?12*toy.lift:(this.reducedMotion?0:8.6*focus+tight*(1-focus)*(4.15-16.1*narrow))
    this.reticle=first?50-50*Math.tan(pitch-angle)/Math.tan(fov*Math.PI/360):50
    if(Math.abs(fov-cam.fov)>.08){cam.fov=fov;cam.updateProjectionMatrix()}
    // A collision can shorten the boom after the pose was sampled.
    // Never flash a second display for one frame on entering a doorway.
    if(first)this.player.rig.phone.visible=false
    this.player.firstPerson(first)
    cam.updateMatrixWorld()
  }
  private diagnostics(){
    if(!this.debug){if(this.wires)this.wires.visible=false;return}
    if(!this.wires){
      this.wires=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.86,depthTest:false}))
      this.wires.renderOrder=100;this.wires.frustumCulled=false;this.scene.add(this.wires)
    }
    this.wires.visible=true
    const {vertices,colors}=this.w.physics.world.debugRender()
    const g=this.wires.geometry
    if(g.attributes.position?.array.length===vertices.length){
      g.attributes.position.array.set(vertices);g.attributes.position.needsUpdate=true
      g.attributes.color.array.set(colors);g.attributes.color.needsUpdate=true
    }else{
      g.dispose()
      g.setAttribute('position',new T.BufferAttribute(vertices,3))
      g.setAttribute('color',new T.BufferAttribute(colors,4))
    }
  }
  private get contactShading(){
    return !this.water?.throughWater&&this.detail&&this.scale>.74&&!!this.finish
  }
  sharedRoom?:Pick<import('../online/stage').RoomStage,'draw'|'mask'|'carry'|'resident'|'onPitch'|'pitchCamera'|'moving'|'exchangeYaw'|'rides'>
  private renderScene(){
    const visible=this.player.root.visible
    if(this.arcade.hidePlayer)this.player.root.visible=false
    const restore=this.sharedRoom?.mask([this.player.root,this.shade,...this.shoeShades])
    const auto=this.scene.matrixWorldAutoUpdate
    try{
      this.shuttle.cover(this.w.state,this.bindings)
      // Three normally descends through every hidden parking slot,
      // off-camera resident and inactive rig. Visible roots still update
      // their complete skeleton before any pass, including all bones.
      // Keep the same transform snapshot through reflections, both when
      // driving and on foot. The underwater pass owns its own scene draw.
      if(auto&&!this.water?.throughWater){
        this.scene.updateWorldMatrix(false,false)
        for(const child of this.scene.children)if(child.visible)child.updateMatrixWorld(true)
        this.scene.matrixWorldAutoUpdate=false
      }
      if(this.water?.throughWater)this.water.render(this.renderer,this.camera)
      else if(this.finish)this.finish.render(this.renderer,this.scene,this.camera,this.contactShading,this.sky)
      else this.renderer.render(this.scene,this.camera)
    }finally{this.scene.matrixWorldAutoUpdate=auto;this.shuttle.restore();restore?.();this.player.root.visible=visible}
  }
  /** Project the physical launch axis after gravity, at a maximum of
   * 350 ms. An intervening wall shortens this reference, never the shot. */
  bead(){
    const w=this.w,d=w.actor.device
    if(!d||d.kind!=='blaster'||d.lift<.62||this.phone)return
    const target=actionTarget(w.defs,w.state)
    const id=target.id??d.next??d.id,e=w.defs.get(id)!,p=w.physics
    if((d.offhand?.id===id?d.offhand:d).brace)return
    const r=releasePoint(p,e,reading(w.state,id).spent??0)
    if(!r.start)return
    let last=r.start
    const skip=[...eachHand(d),'player']
    for(let i=1;i<=5;i++){
      const t=.07*i,at=vadd(r.start,r.velocity,t)
      at[1]-=.5*G*t*t
      const hit=p.cast(last,at,radiusOf(e),skip)
      if(hit){
        last=vadd(last,delta(at,last),hit.distance/dist(at,last));break
      }
      last=at
    }
    const spot=vector(last).project(this.camera)
    if(spot.z<-1||spot.z>1||Math.abs(spot.x)>.99||Math.abs(spot.y)>.99)return
    return {x:(spot.x+1)*50,y:(1-spot.y)*50,left:remaining(e,w.state)}
  }
  movement?:(dt:number,fraction:number)=>void
  frame(dt:number,fraction=1){
    const w=this.w,s=this.presentation.at(fraction)
    const staging=this.journey.sample(w.actor.p,(at,cover)=>{
      const pitch=this.sharedRoom?.onPitch&&w.football.nearby()
      return this.landscape?.prepareArrival(at,cover,pitch?objects=>this.warmPrograms(objects,false):undefined)
    })
    const canvas=this.renderer.domElement
    if(staging!==canvas.hasAttribute('aria-busy')){
      if(staging)canvas.setAttribute('aria-busy','true')
      else canvas.removeAttribute('aria-busy')
    }
    const flight=this.transit
    if(flight?.active){
      const covered=flight.advance(dt,staging)
      if(!covered&&flight.stagingCrew){
        // Sample only the real destination's shuttle bindings once. The
        // camera must not focus a new region or advance the journey here.
        for(const id of services.keys()){
          const bus=this.bindings.get(id)
          if(bus)this.placeBinding(id,bus,s)
        }
        this.shuttle.update(s,0,this.bindings,flight)
      }
      if(covered||flight.stagingCrew){
        flight.draw(this.renderer,this.sky,this.camera)
        this.drawFrame++
        return
      }
    }
    const pitchCamera=this.sharedRoom?.pitchCamera&&!staging&&!flight?.active&&!this.witness&&!this.orbit&&
      !s.actor.held&&!s.actor.device&&!s.actor.transition&&!s.actor.riding&&!this.phone&&!this.album.pending
    this.updatePose(dt,s,pitchCamera)
    if(this.movement)this.movement(dt,fraction)
    else if(pitchCamera)this.landscape?.focus(s.actor.p,0)
    else this.updateCamera(dt,s)
    if(s.parcel&&!this.delivery)this.scene.add((this.delivery=new DeliveryView()).root)
    this.delivery?.frame(s,dt)
    this.conversation.frame(w,s,this.camera,dt,
      !this.first&&!this.nearWall&&!this.phone&&!this.witness&&!this.orbit&&!this.reducedMotion&&!staging)
    if(staging){frameHandset(this.camera,0,0);return}
    const pending=this.album.pending,device=w.actor.device
    const mobile=this.phoneLens&&!pending&&!flight?.active?phoneFrame(w,this.phoneLens,
      this.player.rig.head.getWorldPosition(new T.Vector3()).toArray() as Vec,this.player.root.rotation.y,this.camera.aspect):undefined
    const selfie=!!mobile&&this.phoneLens?.side==='selfie'
    if(selfie)this.player.firstPerson(false)
    const lens=flight?.active?undefined:pending??mobile??(device?.kind==='camera'&&device.lift>.87&&device.raised&&!this.phone&&!this.witness&&!this.orbit?
      optic(w.physics,w.defs.get(device.id)!,reading(w.state,device.id).zoom):undefined)
    this.looking=!!lens
    if(lens){
      // A handheld lens is in front of the player. Keeping the chase
      // pivot behind the lens would fade the entire forest in the photo.
      this.landscape?.focus(lens.p,0)
      const c=this.camera
      c.position.fromArray(lens.p);c.quaternion.fromArray(lens.q)
      c.fov=lens.fov;c.updateProjectionMatrix();c.updateMatrixWorld()
    }
    const aiming=!this.phone&&(this.holding||s.actor.device?.raised)
    this.arcade.frame(this.camera,dt,this.reducedMotion,!!(this.witness||this.orbit||flight?.active||lens))
    flight?.steer(this.camera)
    this.sharedRoom?.draw(dt)
    const compose=!flight?.active&&this.handset&&!aiming&&!this.witness&&!this.orbit&&!lens&&!this.suspended
    frameHandset(this.camera,compose?screenWidth():0,this.handset,this.eyeView?undefined:s.actor.p,this.handsetEdge)
    // Each strand belongs to a physical arm, even if both launch on the
    // same tick. The released tip recoils into its own sleeve independently.
    const primary=s.actor.tether,second=primary?.other??primary?.next
    if(primary||this.cables.left||this.cables.right)for(const hand of ['left','right'] as const){
      const cable=primary&&wrist(primary)===hand?primary:second
      let line=this.cables[hand]
      if(cable&&!line){
        const sleeve=hand==='left'?this.player.rig.sleeveL:this.player.rig.sleeveR
        line=this.cables[hand]=new Filament(sleeve.getObjectByName('line-outlet')!)
        line.root.userData.hand=hand
        this.scene.add(line.root)
      }
      line?.frame(s,this.camera,this.renderer.domElement.height,cable)
    }
    // Improve the precision of distant faces in follow view. Keep the
    // entire near rectangle inside the .185 m camera sweep. Close poses,
    // hands and cockpit views retain the original clipping plane.
    const cam=this.camera,tan=Math.tan(cam.fov*Math.PI/360)
    const near=this.looking?.035:(this.first||this.nearWall||this.orbit||this.witness) ? .055 :
      Math.max(.055,Math.min(.122,.174/cornerScale(cam)))
    if(Math.abs(cam.near-near)>.002){cam.near=near;cam.updateProjectionMatrix()}
    const eye=this.camera.position
    const interior=w.state.weather.covered?1:0
    this.roof+=(interior-this.roof)*(1-Math.exp(-dt*3))
    // A turn of the chase camera should never take the subject out of a lamp pool.
    const lamp=interior?Math.max(this.landscape?.lampAt(s.actor.p)??0,.47*this.practicals.at(s.actor.p)):0
    this.lamplight+=(lamp-this.lamplight)*(1-Math.exp(-dt*8))
    const enclosure=this.weather.enclosure(eye,cam.quaternion)
    this.sky.update(s.tick/HZ,s.hour,eye,this.roof,s.weather,w.def.sky,this.lamplight,enclosure)
    this.practicals.update(this.sky.day)
    this.beam.update(s)
    this.weather.update(this.sky.fog.color)
    this.lowPower?.update(this.sky)
    this.layer?.draw(this.camera,s.tick/HZ)
    this.water?.update(this.camera,this.renderer.domElement.height)
    for(const b of this.bindings.values())if(b.mesh.visible){
      if(__VEHICLE_RIG__)b.rig?.(s,eye)
      if(b.detail)b.detail(eye.distanceTo(b.mesh.position))
    }
    this.sharedRoom?.rides?.afterRig()
    this.vehicleDetails?.update(eye,tan)
    this.near?.update(this.camera.position)
    if(__VEHICLE_RIG__&&!this.software&&!this.compact){
      const seat=this.first&&s.actor.riding&&!s.actor.transition&&!this.witness&&!this.orbit&&!lens&&
        !this.phone&&this.scale>=.82?this.bindings.get(s.actor.riding):undefined
      if(seat?.e.ride?.cabin&&seat.mesh.visible)(this.mirror??=new WingMirror()).update(seat.mesh,cam,s.tick)
      else if(this.mirror){this.mirror.dispose();this.mirror=undefined}
    }
    this.shared?.project(this.camera)
    this.partitions.update(this.camera)
    this.aim(dt,this.holding,this.assist)
    this.diagnostics()
    if(lens){
      const subject=this.player.root,visible=subject.visible,id=pending?.device??device?.id
      const body=id?this.bindings.get(id)?.mesh:undefined,shown=body?.visible
      const off=mobile&&device?.offhand?this.bindings.get(device.offhand.id)?.mesh:undefined,other=off?.visible
      subject.visible=selfie
      if(body&&!selfie)body.visible=false
      if(off&&!selfie)off.visible=false
      try{
        this.renderScene()
        this.photoFrame=mobile
        if(pending)this.album.capture(this.renderer.domElement,body?.getObjectByName('PhotoLCD'))
      }finally{
        subject.visible=visible
        if(body)body.visible=!!shown
        if(off)off.visible=!!other
      }
    }else if(!flight?.prime(this.renderer,this.scene,this.camera,!!this.finish)){
      if(this.witness||this.orbit||flight?.active||this.arcade.framing)this.renderScene()
      else try{
        this.neighbours.protect(s,eye,dt,this.first)
        this.renderScene()
      }finally{this.neighbours.restore()}
    }
    if(this.keepsakes?.pending){
      // Same GL pass as the game. Never read the surrounding document,
      // a creator camera, a loading transition or a phone screen.
      if(flight?.active||staging||this.phone||this.handset>.05||this.witness||this.orbit||document.hidden)
        this.keepsakes.request([])
      else this.keepsakes.capture(canvas)
    }
    flight?.draw(this.renderer,this.sky,this.camera)
    this.drawFrame++
  }
  /** Opt-in only. Count actual draw submissions including instancing, then
   * synchronise the GPU when measuring a test frame, never during play. */
  profile(){
    return {...profileDraws(this.renderer,this.scene,this.camera,()=>this.renderScene()),metrics:this.metrics}
  }
  get metrics(){
    const {render,memory}=this.renderer.info
    return {driver:this.rideDriver.metrics,practicals:this.practicals.metrics,journey:this.journey.metrics,transit:this.transit?.metrics,fleet:this.shared?.metrics,beam:this.beam.metrics,campus:this.landscape?.metrics,physics:this.w.physics.stream?.stats,software:this.software,contactShading:this.contactShading,frame:this.drawFrame,weather:this.weather.metrics,water:this.water?.metrics,draws:render.calls,triangles:render.triangles,geometries:memory.geometries,textures:memory.textures,scale:this.scale}
  }
}
