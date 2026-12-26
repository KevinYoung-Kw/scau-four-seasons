// SPDX-License-Identifier: MIT
import * as T from 'three'
import {inflate,pathFor,manifest,mapId,params} from '../app/assets'
import {setRangeFog,terrainReach} from './lighting/rangeFog'
import {Indirect} from './lighting/indirect'
import type {Skyline} from './lighting/skyline'
import {ResourceError} from '../app/resources'
import {RegionIndex,RegionQueue} from '../app/regions'
import {LandingPages} from './landingPages'
import {WorkQueue} from '../app/work'
import {checkLayout,decodeFragment,regionBounds,type Fragment} from './pageGeometry'
import {unpack,type Atlas,type Page,type SurfaceData} from '../content/surface'
import type {Entity,Vec} from '../content/schema'
import type {Sky} from './sky'
import {addCrossings} from './crossings'
import {alignJoints} from './joints'
import {Meadow} from './botany/meadow'
import {courseDetail,laneBatch} from './grounds/lanes'
import {soilFans} from './grounds/soilFans'
import {crossing,spanReserve} from './grounds/terrainSpan'
import {fitPitch} from './grounds/pitchFit'
import {curbReserve,trackCurb} from './grounds/curb'
import {vergeNormals} from './grounds/verge'
import {lawnHeight,openGarageApron} from './grounds/terrain'
import {bendReserve,trackBed} from './botany/trackBed'
import {pavingUnder} from './botany/paving'
import {backdropReserve,groundBackdrop} from './groundBackdrop'
import {drape,allowance} from './botany/ground'
import {Forest,type TreeRoot} from './forest'
import {spraysFor,type Sprays} from '../adapters/siteSprays'
import {plantingFor,type SitePlantings} from '../adapters/sitePlantings'
import type {Precipitation} from './precipitation'
import {ApronStream} from './aprons'
import {surfaceLibrary} from './sitePaint'
import {vertex,fragment} from './campusMaterials'
import {drawPriority} from './stability'
import type {StreetLights} from './lighting/street'
import {roadLamps} from './lighting/streetSources'
import {StockMask} from './stockMask'
import {FixtureShadows,fixtures} from './fixtureShadows'
import type {RoadOverlay} from './roadOverlay'
import {roadSurfaces} from './roads'
import {GateFit} from './gateFit'
import {FixtureDistance} from './fixtureDistance'
import {inscriptions,InscriptionRange,type Inscription,type InscriptionPlan} from './lettering'
import {Structures,type StructurePlan,type StructurePage} from './structure'
import {SurfaceLayers,type SurfaceLayerPlan} from './surfaceLayers'
import {RoadWear} from './roadWear'
import {shellCorners,type ShellPlan} from './shellPlan'
import {paneCorners} from './glazing'
import {SiteStream,type RegionalSource} from './siteStream'
import {SiteBudget} from './siteBudget'
import {Partitions} from './partitions'
import {Lintels} from './lintel'

type Chunk={mesh:T.Mesh;course?:boolean;box:T.Box3;count:number;distance:number;level:number;shown?:boolean;
  material:number;bytes:number;uploaded?:boolean;foot?:T.BufferGeometry;span?:T.BufferGeometry;approach?:FixtureDistance;title?:InscriptionRange;fixtures?:ReturnType<typeof fixtures>}
type Entry={row:Page;course?:number[];approach?:boolean;labels?:Inscription[];structure?:StructurePage[];ordinal:number;reserved:number;actual?:number;box:T.Box3;distance:number;
  resident?:Chunk[];last:number;failures:number;retry:number}
type Failure={url:string;message:string;blocked:boolean;attempts:number}
type Label={pending?:Promise<void>;ready:boolean;retry:number;failures:number}

export class Landscape{
  private readonly stock:StockMask
  private landing?:LandingPages
  private models?:SiteStream
  private sites?:SiteBudget
  installModels(registry:RegionalSource,scene:T.Scene,compact:boolean,software:boolean,
    prepare:(entity:Entity,root:T.Group)=>(eye:T.Vector3,camera:T.PerspectiveCamera)=>void,prime?:(root:T.Group)=>Promise<unknown>){
    if(this.models)throw Error('Repeated model registration')
    const budget=this.sites=new SiteBudget(scene,this.jobs,this.uploadBudget,prime)
    this.models=new SiteStream(registry,scene,async(entity,root,signal)=>{
      root.position.fromArray(entity.p)
      root.rotation.y=entity.yaw??0
      if(entity.body?.rotation)root.rotation.set(...entity.body.rotation)
      const show=prepare(entity,root)
      // A covered arrival drains SiteBudget, bypassing its normal compile
      // pass. The pitch can still link its stand materials while partitioning.
      if(this.pitchWarm&&entity.view?.asset==='liuyiprops'&&!signal.aborted)this.pitchWarm(root)
      // Private batches die with the model. Leave the original in place
      // until both partitioning and first vertex uploads have finished.
      const local=new Partitions(software,compact)
      const tables=await local.prepare(root,signal)
      signal.throwIfAborted()
      await budget.prepare(root,local.stage(root,tables),signal)
      return camera=>{show(camera.position,camera);local.update(camera)}
    },compact||software,()=>this.groundRevision++,
      {stage:this.stage,material:this.paints[0],reach:Math.min(this.range[0],this.woods.reach)})
  }
  setStockHidden(id:string,hidden:boolean){
    const before=this.stock.revision
    const known=this.stock.setHidden(id,hidden)
    if(before!==this.stock.revision)this.groundRevision++
    return known
  }
  private readonly stage=new T.Group()
  private readonly index:RegionIndex<Entry>
  private readonly requests:RegionQueue<Entry>
  private readonly jobs:WorkQueue
  private readonly uploadBudget:number
  private readonly loaded=new Set<Entry>()
  private readonly reading=new Set<Entry>()
  private readonly shapes=params.get('fixtureShadows')!=='0'?new FixtureShadows():undefined
  private readonly gate?:GateFit
  private readonly approach?:ReturnType<GateFit['distances']>
  private readonly reach:number
  private focal=0
  private readonly shells?:ShellPlan
  private readonly layers?:SurfaceLayers
  private readonly structures?:Structures
  private readonly overlay?:RoadOverlay
  private readonly wear:RoadWear
  private readonly woods:Forest
  private aprons?:ApronStream
  readonly finishes?:ReturnType<typeof surfaceLibrary>
  private readonly planting?:SitePlantings
  private readonly boughs:Sprays
  private readonly meadow?:Meadow
  private readonly lighting=new Indirect(manifest.maps[mapId].lighting??[],inflate,(url,error)=>{
    const f={failures:this.faults.get(url)?.attempts??0,retry:0}
    this.failure(f,url,error)
    return f.retry===Infinity
  },url=>this.faults.delete(url))
  focus(p:[number,number,number],radius:number){
    this.woods.focus.set(p[0],p[1],p[2],radius)
  }
  get grove(){return this.woods.grove}
  get horizon(){return this.colors.veil}
  lampAt(p:Vec){return this.lighting.lampAt(p[0],p[1]+1.2,p[2])}
  readonly lintels=new Lintels()
  reflection=(camera:T.PerspectiveCamera)=>this.woods.reflection(camera)
  readonly windowLight:Record<string,T.IUniform>
  private readonly colors={sunDir:{value:new T.Vector3()},lightColor:{value:new T.Color()},
    day:{value:1},veil:{value:new T.Vector4()},sunPower:{value:1},cloud:{value:0}}
  private readonly paints:T.ShaderMaterial[]=[]
  private lanes?:T.ShaderMaterial
  private pitchWarm?:(root:T.Object3D)=>void
  private readonly textures=new Map<number,Label>()
  private readonly near=new T.Vector3()
  private readonly aim=new T.Vector3()
  private readonly frustum=new T.Frustum()
  private readonly clip=new T.Matrix4()
  private readonly range:number[]
  private readonly budget:number
  private readonly skyline?:Skyline
  private readonly shadows:number
  private readonly limit:number
  private clock=0
  private loadingLabels=0
  private staged=0
  private peakStaged=0
  private bytes=0
  private peakBytes=0
  private uploaded=0
  private peakUploaded=0
  private uploads=0
  private deferred=0
  private fullFrame=false
  private plans=0
  private candidates=0
  private plansMs=0
  private longestPlan=0
  private evictions=0
  private discarded=0
  private vertices=0
  private groundRevision=0
  private wanted=new Set<Entry>()
  private planned=0
  private lastView=new T.Quaternion()
  private lastVisible=0
  private peak=0
  private faults=new Map<string,Failure>()
  constructor(private atlas:Atlas,private contacts:SurfaceData,scene:T.Scene,grove:TreeRoot[],private sky:Sky,compact:boolean,software:boolean,weather:Precipitation,noise:T.Texture,private street:StreetLights,entities:Entity[],
    private detail?:{lettering?:InscriptionPlan;structures?:StructurePlan;layers?:SurfaceLayerPlan;shells?:ShellPlan;screen:Pick<HTMLCanvasElement,'height'>}){
    const writing=detail?.lettering&&params.get('inscriptions')!=='0'?inscriptions(atlas.geometry.sha256,detail.lettering):undefined
    if(detail?.shells?.geometry===atlas.geometry.sha256&&params.get('skylineBays')!=='0')this.shells=detail.shells
    if(detail?.layers&&params.get('surfaceLayers')!=='0')this.layers=new SurfaceLayers(atlas.geometry.sha256,detail.layers)
    this.overlay=roadSurfaces(atlas,params.get('gateApron')!=='0')
    if(params.get('gateFit')!=='0')this.gate=new GateFit(atlas.geometry.sha256,atlas,params.get('latheShading')==='0'?undefined:entities)
    if(params.get('fixtureDistance')!=='0')this.approach=this.gate?.distances(atlas,entities)
    this.stock=new StockMask(atlas.stock,atlas.geometry.sha256)
    this.shadows=software?0:compact?13:21
    const far=terrainReach(compact,software)
    this.range=software?[far,49,16]:compact?[far,64,21]:[far,90,31]
    if(detail?.structures&&params.get('structures')!=='0')
      this.structures=new Structures(atlas.geometry.sha256,detail.structures,this.range[0])
    this.reach=this.range[0]*.68
    this.budget=software?175000:compact?410000:980000
    this.limit=software?980000:compact?1480000:2700000
    if(contacts.roads)addCrossings(contacts.roads,scene)
    this.wear=new RoadWear(contacts.roads?.meta.roads??[],compact||software)
    this.planting=params.get('sitePlanting')==='0'?undefined:plantingFor(atlas)
    this.boughs=this.planting&&spraysFor(atlas)
    this.woods=new Forest(contacts,scene,grove,compact||software,weather,noise,this.colors.veil,this.planting?.trees,this.boughs?.trees)
    this.jobs=new WorkQueue(software?1.7:compact?2:3)
    this.uploadBudget=(software?1.5:compact?2:4)*1048576
    this.requests=new RegionQueue(software?2:4,(e,signal)=>this.ensure(e,signal),
      (e,error)=>this.failure(e,this.url(e),error))
    const elevation=contacts.layers?.elevation
    const relief=contacts.layers?.relief
    this.index=new RegionIndex(atlas.pages.map((row,ordinal)=>({
      ordinal,course:courseDetail(row[11]),approach:this.approach?.has(row[11]),labels:writing?.get(row[11]),structure:this.structures?.pages.get(row[11]),
      row,reserved:row[3]+(relief?.reserve(row[11])??0)+spanReserve(row[11],relief?.spec.span)+curbReserve(row[11])+bendReserve(row[11])+backdropReserve(row[11])+(this.gate?.reserve(row[11])??0)+(this.overlay?.reserve(row[11])??0)+
        (row[0]===0?allowance(row[3]):0),
      box:this.stock.bounds(row[11],new T.Box3(new T.Vector3(row[4],elevation?.height(row[11])?.[0]??row[5],row[6]),
        new T.Vector3(row[7],elevation?.height(row[11])?.[1]??row[8],row[9])).expandByVector(
          new T.Vector3(elevation?.margin(row[11])??0,
            row[0]===0&&relief?.touches(row[4],row[6],row[7],row[9])?3:0,elevation?.margin(row[11])??0))),
      distance:1e8,last:0,failures:0,retry:0})))
    this.stage.name='五山 · 地形与分区'
    scene.add(this.stage)
    this.skyline=street.skyline
    const palette=contacts.layers?.fit?.palette
    if(palette)this.finishes=surfaceLibrary(palette,this.woods.shade.uniforms.turf.value)
    const uniforms={...this.finishes,...this.colors,...sky.reflectedClouds,...this.wear.uniforms,...this.shapes?.uniforms,...this.lighting.uniforms,...this.skyline?.uniforms,...street.uniforms,...this.woods.shade.uniforms,...weather.uniforms,surfaceNoise:{value:noise}}
    this.windowLight={...sky.reflectedClouds,windowDay:this.colors.day,windowCloud:this.colors.cloud,
      skyTint:weather.uniforms.skyTint,treeShade:this.woods.shade.uniforms.treeShade,treeCentre:this.woods.shade.uniforms.treeCentre}
    if(!software)this.meadow=new Meadow(contacts,this.stage,compact,uniforms,lawnHeight)
    for(let i=0;i<4;i++){
      const label=i>=2
      const mat=new T.ShaderMaterial({lights:true,uniforms:{...T.UniformsUtils.clone(T.UniformsLib.lights),
        ...uniforms,label:{value:null}},
        defines:{...(label?{LABEL:1}:{}),...(!label&&this.finishes?{SITE_FINISH:1}:{}),...(!label&&this.shapes?{FIXTURE_SHADOWS:1}:{}),...(this.skyline?{SKYLINE:1}:{})},vertexShader:vertex,fragmentShader:fragment,side:T.DoubleSide,
        transparent:i===1,depthWrite:i!==1,polygonOffset:label,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
      Object.assign(mat.defaultAttributeValues,{paneCorner:[0]})
      if(i===1)mat.forceSinglePass=true
      // The campus owns the atlas. Unloading a room cannot release it.
      if(i===0&&this.finishes)mat.addEventListener('dispose',()=>this.finishes!.siteFinish.value.dispose())
      this.paints.push(mat)
    }
    const records=contacts.layers?.fit?.frontages
    if(records?.length)this.aprons=new ApronStream(records,this.stage,this.paints[0],compact||software)
  }
  private url(e:Entry){return 'campus/pages/'+e.row[11]+'.gz'}
  private failure(e:Pick<Entry,'failures'|'retry'>,url:string,error:unknown){
    const blocked=error instanceof ResourceError&&error.permanent
    e.failures++
    // A missing immutable resource has already passed through one mandatory
    // fresh fetch. A second tile sharing its texture must not start a retry
    // loop while the user is standing still or playing from a local file.
    e.retry=blocked?Infinity:performance.now()+Math.min(60000,450*2**Math.min(e.failures-1,8))
    const problem={url,message:String(error).slice(0,400),attempts:e.failures,blocked}
    if(!this.faults.has(url))console.warn('可选资源未加载',url,problem.message)
    this.faults.set(url,problem)
  }
  private texture(mat:number){
    const state:Label=this.textures.get(mat)??{ready:false,retry:0,failures:0}
    if(state.ready||state.pending||state.retry>performance.now())return
    this.textures.set(mat,state)
    this.loadingLabels++
    const url=pathFor(this.atlas.textures[mat-2])
    const load=async()=>{
      const image=await createImageBitmap(new Blob([await inflate(url)],{type:'image/webp'}))
      const map=new T.Texture(image);map.flipY=false;map.needsUpdate=true;map.anisotropy=2
      this.paints[mat].uniforms.label.value=map
      this.faults.delete(url)
      state.ready=true
    }
    state.pending=load().catch(error=>this.failure(state,url,error)).finally(()=>{
      state.pending=undefined
      this.loadingLabels--
    })
  }
  private *assemble(e:Entry,header:Fragment[],data:Uint8Array){
    let at=0,n=0,added=0,bytes=0,plantRoom=allowance(e.row[3])
    const chunks:Chunk[]=[]
    for(const part of header){
      const [count,x,y,z,step,material]=part
      const out=yield* decodeFragment(data,at,part)
      at=out.at
      let split:Uint32Array|undefined
      let position:Int16Array=out.position,ink:Uint8Array|Float32Array=out.ink,extra=0
      openGarageApron(e.row[11],chunks.length,part,position)
      this.contacts.layers?.elevation?.adjust(e.row[11],n,position)
      this.contacts.layers?.cuts?.render(e.row[11],chunks.length,n,position,this.models?.retains(e.row[11],chunks.length))
      this.contacts.layers?.roadbed?.render(e.row[11],chunks.length,n,position)
      const foot=this.gate?.fit(e.row[11],chunks.length,part,position,this.paints[material])
      if(e.row[0]===1&&material===0&&ink instanceof Uint8Array)
        roadLamps(position,ink,x,y,z,step,'scene.wsp#1/'+e.row[1]+'/'+e.row[2]+'@'+e.row[11],n,this.street.add)
      if(material===0)alignJoints(this.contacts.shape.joins,position,x,y,z,step)
      if(material===0&&ink instanceof Uint8Array)this.contacts.layers?.fit?.render(e.row[11],chunks.length,n,position,ink)
      if(material===0&&ink instanceof Uint8Array)fitPitch(e.row[11],chunks.length,part,position,ink)
      if(e.row[0]===0&&material===0&&ink instanceof Uint8Array){
        this.overlay?.stitch(e.row[11],chunks.length,part,position)
        this.contacts.alignRoad?.(position,x,y,z,step)
        const relief=this.contacts.layers?.relief,b=e.row
        if(relief?.touches(b[4],b[6],b[7],b[9]))relief.render(this.contacts,position,ink,x,y,z,step)
        const background=groundBackdrop(e.row[11],chunks.length,part,position,ink)
        const covered=pavingUnder(this.atlas,e.row[11],chunks.length)
        const fitted=background??drape(this.contacts,position,ink,x,y,z,step,plantRoom,
          params.get('roadCover')==='0'?undefined:this.contacts.layers?.roadbed?.protect(e.row[11],chunks.length,covered)??covered)
        if(!background)plantRoom-=fitted.added
        const soil=trackBed(e.row[11],chunks.length,part,fitted)
        split=soil.parents
        extra=soil.added;added+=extra
        position=soil.position;ink=soil.ink
      }
      if(material===0&&ink instanceof Uint8Array){
        const rim=trackCurb(e.row[11],chunks.length,part,position,ink,split)
        if(rim){
          position=rim.position;ink=rim.ink;split=rim.parents
          extra+=rim.extra;added+=rim.extra
        }
      }
      if(this.overlay&&ink instanceof Uint8Array){
        const fit=this.overlay.fit(e.row[11],chunks.length,part,position,ink,split)
        if(fit){
          position=fit.position;ink=fit.ink;split=fit.parents
          extra+=fit.extra;added+=fit.extra
        }
      }
      if(material===0&&ink instanceof Uint8Array&&e.row[0]<=1){
        const fine=soilFans(this.contacts,e.row[11],chunks.length,n,part,position,ink,split)
        if(fine){
          position=fine.position;ink=fine.ink;split=fine.parents
          extra+=fine.extra;added+=fine.extra
        }
      }
      const g=new T.BufferGeometry()
      const panes=ink instanceof Uint8Array?paneCorners(position,ink,x,y,z,step):undefined
      let corners:Uint8Array|Uint16Array|Float32Array|undefined=ink instanceof Uint8Array?this.layers?.encode(e.row[11],chunks.length,count,ink,panes)??panes:undefined
      if(this.shells&&e.row[0]===0&&material===0&&ink instanceof Uint8Array)
        corners=shellCorners(this.shells,e.row[11],chunks.length,ink,corners)
      if(corners)g.setAttribute('paneCorner',new T.BufferAttribute(corners,1))
      const parked=this.stock.align(e.row[11],chunks.length,position,x,y,z,step)
      const bounds=yield* regionBounds(parked)
      g.boundingBox=bounds.box;g.boundingSphere=bounds.sphere
      const vertices=new T.BufferAttribute(parked,3)
      if(material===0&&ink instanceof Uint8Array&&this.contacts.layers?.fit?.palette)
        vergeNormals(this.contacts,parked,ink,x,y,z,step)
      g.setAttribute('position',vertices)
      g.setAttribute('ink',new T.BufferAttribute(ink,4,ink instanceof Uint8Array))
      let paint=this.paints[material],newLanes=false
      if(material===0&&laneBatch(e.row[11],chunks.length)){
        if(!this.lanes){
          newLanes=true
          this.lanes=new T.ShaderMaterial({lights:true,uniforms:paint.uniforms,side:paint.side,
            defines:{...paint.defines,LIUYI_LANES:1},vertexShader:vertex,fragmentShader:fragment})
          this.lanes.defaultAttributeValues=paint.defaultAttributeValues
          paint.addEventListener('dispose',()=>this.lanes?.dispose())
        }
        paint=this.lanes
      }
      const mesh=new T.Mesh(g,paint)
      mesh.position.set(x,y,z);mesh.scale.setScalar(step);mesh.updateMatrix()
      mesh.matrixAutoUpdate=false;mesh.visible=false;mesh.frustumCulled=true
      mesh.receiveShadow=true
      mesh.name='campus.'+e.row.slice(0,3).join('.')+'.'+n
      // Use the first actual batch. An empty mesh has a different program
      // key in Three and would compile the same line shader twice.
      if(newLanes)this.pitchWarm?.(mesh)
      // The historic suffix is the first face offset, not a chunk ordinal.
      // Preserve it for old bookmarks and expose both to authoring tools.
      mesh.userData.chunk=chunks.length
      if(split){mesh.userData.parents=split;mesh.userData.originalCount=count}
      const box=bounds.box.clone().applyMatrix4(mesh.matrix)
      const item:Chunk={mesh,box,course:e.course?.includes(chunks.length),count:count+extra,distance:0,level:e.row[0],material,
        bytes:parked.byteLength+ink.byteLength+(corners?.byteLength??0)}
      if(foot){
        mesh.add(foot.mesh)
        item.foot=foot.mesh.geometry
        box.union(item.foot.boundingBox!.clone().applyMatrix4(mesh.matrix))
        item.count+=foot.count;added+=foot.count;item.bytes+=foot.bytes
      }
      const walk=crossing(this.contacts,e.row[11],chunks.length,n,part,paint)
      if(walk){
        mesh.add(walk.mesh)
        item.span=walk.mesh.geometry
        box.union(item.span.boundingBox!.clone().applyMatrix4(mesh.matrix))
        item.count+=walk.count;added+=walk.count;item.bytes+=walk.bytes
      }
      if(this.shapes&&item.level===2&&material===0&&ink instanceof Uint8Array)
        item.fixtures=fixtures(position,ink,x,y,z,step)
      vertices.onUpload(()=>{
        if(item.uploaded)return
        item.uploaded=true
        this.uploads++
        this.uploaded+=item.bytes
        this.peakUploaded=Math.max(this.peakUploaded,this.uploaded)
      })
      chunks.push(item)
      bytes+=item.bytes
      n+=count
      yield
    }
    if(this.gate?.finish)bytes+=yield* this.gate.finish.prepare(e.row[11],chunks)
    const projected=this.approach?.get(e.row[11])
    if(projected)for(const [i,spans] of projected){
      const item=chunks[i]
      const view=item.approach=new FixtureDistance(item.mesh,spans,item.foot)
      bytes+=view.bytes
      view.index.onUpload(()=>{
        if(view.uploaded)return
        view.uploaded=true
        this.uploaded+=view.bytes
        this.peakUploaded=Math.max(this.peakUploaded,this.uploaded)
      })
      yield
    }
    if(e.labels)for(const group of e.labels)for(const [i,total,first,n] of group.data.spans){
      const c=chunks[i]
      if(!c||c.approach||c.level!==2)throw Error('Unsupported inscription chunk')
      const title=c.title=new InscriptionRange(c.mesh.geometry,total,first,n)
      c.bytes+=title.bytes
      bytes+=title.bytes
    }
    // Retain the original stream and every referenced corner. The filtered
    // index excludes only the trees now provided by shared forest batches.
    if(this.planting)for(const [i,item] of chunks.entries()){
      const g=item.mesh.geometry
      const total=g.getAttribute('position').count/3
      const count=header[i][0]
      const index=this.planting.indices(e.row[11],i,count,total-count)??this.boughs?.mask.indices(e.row[11],i,count,total-count)
      if(!index)continue
      if(g.index||item.approach||item.title||item.foot||item.mesh.userData.parents)
        throw Error('Overlapping site detail and planting masks')
      g.setIndex(new T.BufferAttribute(index,1))
      g.userData.sourceCorners=true
      item.count-=total-index.length/3
      added-=total-index.length/3
      item.bytes+=index.byteLength
      bytes+=index.byteLength
    }
    return {chunks,triangles:n+added,bytes}
  }
  private async ensure(e:Entry,signal:AbortSignal){
    const url=this.url(e)
    const bytes=this.landing?.take(url)??await inflate(url,signal)
    signal.throwIfAborted()
    this.staged+=bytes.byteLength
    this.peakStaged=Math.max(this.peakStaged,this.staged)
    try{
      const {header,data}=unpack<Fragment[]>(new Uint8Array(bytes))
      checkLayout(header,data.length,e.row[3],Math.min(this.paints.length,2+this.atlas.textures.length))
      // Only label fragments need a decoded image. Walls and floors from
      // this page can be published while a texture is missing or slow.
      for(const mat of new Set(header.map(r=>r[5])))if(mat>=2)this.texture(mat)
      const {chunks,triangles,bytes:amount}=await this.jobs.run(this.assemble(e,header,data),signal)
      signal.throwIfAborted()
      if(!this.wanted.has(e)||e.resident)return
      if(triangles>e.reserved)throw Error('Region exceeded its reserved geometry')
      this.stock.attach(e.row[11],i=>chunks[i]?.mesh.geometry.getAttribute('position') as T.BufferAttribute)
      try{
        this.models?.attach(e.row[11],chunks)
        this.structures?.attach(e.row[11],chunks)
      }catch(error){
        this.models?.detach(e.row[11]);this.stock.detach(e.row[11]);throw error
      }
      for(const chunk of chunks)this.stage.add(chunk.mesh)
      e.actual=triangles
      this.vertices+=triangles
      this.peak=Math.max(this.peak,this.vertices)
      this.bytes+=amount
      this.peakBytes=Math.max(this.peakBytes,this.bytes)
      this.groundRevision++
      this.loaded.add(e);e.resident=chunks;e.last=this.clock
      if(e.labels)this.reading.add(e)
      this.faults.delete(url)
      e.failures=0;e.retry=0
    }finally{this.staged-=bytes.byteLength}
  }
  // Reserve capacity for in-flight pages as well as resident ones. A camera
  // heading change must not repeatedly download an immediately evicted page.
  private plan(at:T.Vector3,frustum?:T.Frustum){
    const options:Entry[]=[]
    const now=performance.now()
    this.near.copy(at)
    const candidates=this.index.near(at,this.aim,Math.max(...this.range)+9)
    this.candidates=candidates.length
    this.plans++
    for(const e of candidates){
      const band=e.row[0],d=e.box.distanceToPoint(at)
      const next=Math.min(d,e.box.distanceToPoint(this.aim)+3)
      if(next>(e.approach?this.reach:this.range[band])+(e.resident?9:5)){
        if(!frustum)continue
        const promoted=e.course&&next<this.range[0]+5&&frustum.intersectsBox(e.box)||e.structure?.some(p=>p.level===1&&p.root.visible(at,frustum,this.focal,true))
        if(!promoted&&!e.labels?.some(t=>t.readable(t.pixels(at,frustum,this.focal),true)))continue
      }
      const rear=frustum&&!frustum.intersectsBox(e.box)
      const behind=rear?Math.min(46,Math.max(0,d-3)*2):0
      const cost=band===0?next*.75:band===1?next+15:next*1.52+31
      e.distance=cost+behind-(e.resident?2:0)
      options.push(e)
    }
    const selected=new Set<Entry>(),needs:Entry[]=[]
    let reserved=0
    this.discarded=0
    for(const e of options.sort((a,b)=>a.distance-b.distance||a.ordinal-b.ordinal)){
      if(reserved+e.reserved>this.limit){this.discarded++;continue}
      reserved+=e.reserved
      selected.add(e)
      if(e.resident)e.last=this.clock
      else if(e.retry<=now||this.landing?.has(this.url(e)))needs.push(e)
    }
    const planned=reserved
    for(const e of [...this.loaded].sort((a,b)=>b.last-a.last)){
      if(selected.has(e))continue
      if(reserved+e.reserved>this.limit||this.clock-e.last>150)this.unload(e)
      else reserved+=e.reserved
    }
    this.wanted=selected
    this.planned=planned
    // Give the actual landing surface the first assembly slots. A bounding
    // box spanning the campus can otherwise put scenery ahead of the floor.
    const landing=this.landing
    if(landing?.state==='ready')needs.sort((a,b)=>Number(landing.has(this.url(b)))-Number(landing.has(this.url(a))))
    this.requests.replace(needs)
    for(const [mat,status] of this.textures)if(!status.ready&&status.retry<=now)this.texture(mat)
    const elapsed=performance.now()-now
    this.plansMs+=elapsed
    this.longestPlan=Math.max(this.longestPlan,elapsed)
  }
  private critical(e:Entry,at:T.Vector3){
    return e.row[0]<=1&&e.box.distanceToPoint(at)<=(e.row[0]===0?23:14)
  }
  // Read only the endpoint. No changes to the current plan, masks, scene,
  // or physics until the command is accepted. Local single-file games
  // already have the entire inventory and do not need a second cache.
  preloadLanding(at:Vec){
    this.landing?.release()
    this.landing=undefined
    if(window.__packed)return
    const p=new T.Vector3(...at)
    const rows=this.index.near(p,p,23).filter(e=>!e.resident&&this.critical(e,p))
    if(!rows.length)return
    rows.sort((a,b)=>a.row[0]-b.row[0]||a.box.distanceToPoint(p)-b.box.distanceToPoint(p)||a.ordinal-b.ordinal)
    return this.landing=new LandingPages(rows.slice(0,16).map(e=>this.url(e)),inflate)
  }
  private neighbourhood(cover:AbortSignal){
    // plan() has reserved a bounded set already. Do not include subsequent
    // plans or increase the live streaming radius. No renderer frame is
    // available to advance the site upload gate behind the flight plate.
    const regions=this.requests.waiting?this.requests.drain(this.wanted):undefined
    const sites=this.models?.waiting?this.sites!.drain(this.models.settle(cover),cover):undefined
    if(regions||sites)return Promise.all([regions,sites])
  }
  prepareArrival(at:Vec,cover:AbortSignal,pitch?:(root:T.Object3D)=>void){
    const warm=this.pitchWarm=pitch&&!cover.aborted?(root:T.Object3D)=>{
      try{pitch(root)}catch{/* First draw still owns the normal compile path. */}
    }:undefined
    this.aim.fromArray(at)
    this.models?.focus(at[0],at[2])
    this.lighting.update(this.aim)
    this.plan(this.aim)
    const pending=this.neighbourhood(cover)
    if(warm){
      // A superseded journey must never clear its successor's warm-up.
      const clear=()=>{
        cover.removeEventListener('abort',clear)
        if(this.pitchWarm===warm)this.pitchWarm=undefined
      }
      if(pending&&!cover.aborted){
        cover.addEventListener('abort',clear,{once:true})
        pending.then(clear,clear)
      }
      else clear()
    }
    return pending
  }
  async prepareOpening(cover:AbortSignal){
    await Promise.all([this.neighbourhood(cover),this.lighting.settle()])
    if(cover.aborted)return
    await Promise.all(Array.from(this.textures.values(),label=>label.pending))
    // Only the second covered draw can exceed the moving upload budget.
    // A late response must never perform a full upload during play.
    if(!cover.aborted&&this.stage.visible)this.fullFrame=true
  }
  async prime(at:Vec){
    this.aim.fromArray(at)
    this.models?.focus(at[0],at[2])
    this.lighting.update(this.aim)
    this.plan(this.aim)
    const first=[...this.wanted].filter(e=>e.distance<45).slice(0,8)
    await Promise.all([this.requests.drain(new Set(first)),this.models&&this.sites!.drain(this.models.settle())])
  }
  async settle(){
    await Promise.all([this.requests.drain(),this.lighting.settle(),this.models&&this.sites!.drain(this.models.settle())])
    await Promise.all(Array.from(this.textures.values(),label=>label.pending))
    this.fullFrame=true
    this.deferred=0
  }
  private unload(e:Entry){
    if(!e.resident)return
    if(e.labels){
      this.reading.delete(e)
      for(const panel of e.labels)panel.shown=false
    }
    this.models?.detach(e.row[11])
    this.structures?.detach(e.row[11])
    this.stock.detach(e.row[11])
    for(const c of e.resident){
      this.stage.remove(c.mesh)
      if(c.approach){
        c.approach.dispose()
        this.bytes-=c.approach.bytes
        if(c.approach.uploaded)this.uploaded-=c.approach.bytes
      }else c.mesh.geometry.dispose()
      c.foot?.dispose()
      c.span?.dispose()
      this.bytes-=c.bytes
      if(c.uploaded)this.uploaded-=c.bytes
    }
    this.evictions++
    this.groundRevision++
    this.loaded.delete(e);this.vertices-=e.actual!;e.resident=undefined;e.actual=undefined
  }
  update(eye:T.PerspectiveCamera,velocity:Vec,time:number,indoors:boolean){
    this.clock++
    this.models?.update(eye)
    this.aprons?.update(eye.position)
    this.lighting.update(eye.position)
    const c=this.colors
    c.sunDir.value.subVectors(this.sky.sun.position,this.sky.sun.target.position).normalize()
    c.lightColor.value.copy(this.sky.sun.color)
    c.day.value=this.sky.day
    c.sunPower.value=this.sky.outdoorSun*.344
    c.cloud.value=this.sky.overcast
    setRangeFog(c.veil.value,this.sky.outdoorFog,this.range[0],this.woods.reach)
    const wasVisible=this.stage.visible
    this.stage.visible=!indoors
    if(indoors&&wasVisible){
      this.requests.replace([])
      this.deferred=0
    }
    if(!indoors)this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse))
    this.woods.update(eye,this.frustum,indoors,time,this.sky)
    this.lintels.reset()
    if(indoors){this.sites?.frame(eye,0);return}
    if(this.detail)this.focal=.5*this.detail.screen.height*eye.projectionMatrix.elements[5]
    this.wear.update(eye.position)
    this.aim.fromArray(velocity).multiplyScalar(1.7).add(eye.position)
    if(!wasVisible||this.clock%8===1||this.near.distanceToSquared(eye.position)>6||this.lastView.angleTo(eye.quaternion)>.29){
      this.lastView.copy(eye.quaternion)
      this.plan(eye.position,this.frustum)
    }
    const show:Chunk[]=[]
    for(const e of this.loaded)for(const item of e.resident!){
      if(!item.count)continue
      if(item.material>=2&&!this.textures.get(item.material)?.ready)continue
      // A facade just beyond the viewport can shade the player. Keep
      // coarse local casters available to the shadow frustum, even if the
      // main camera has turned away. Fine signage and glass never cast.
      const d=item.box.distanceToPoint(eye.position)
      if(item.level===1&&item.material===0&&d<8)this.lintels.include(item.mesh)
      const cast=item.level===0&&d<this.shadows+(item.mesh.castShadow?2:0)&&(item.mesh.material===this.paints[0]||item.mesh.material===this.lanes)
      if(item.fixtures&&d<25&&item.uploaded)this.shapes!.include(item.fixtures)
      item.mesh.castShadow=cast
      item.mesh.visible=cast
      item.approach?.select(d,this.range[item.level],!!item.shown)
      item.distance=drawPriority(d,item.level,item.approach?this.reach:this.range[item.course?0:item.level],!!item.shown)
      item.shown=false
      if(item.distance===Infinity||!this.frustum.intersectsBox(item.box))continue
      show.push(item)
    }
    this.shapes?.update(this.contacts)
    let faces=0,bytes=0
    this.deferred=0
    // A name may straddle a chunk boundary. Admit its source spans as
    // one group before spending the rest on fine trim or partial uploads.
    for(const e of this.reading)for(const title of e.labels!){
      const visible=title.readable(title.pixels(eye.position,this.frustum,this.focal))
      let ready=visible&&faces+title.count<=this.budget,charge=0
      const chunks=e.resident!
      if(ready)for(const [i] of title.data.spans){
        const c=chunks[i]
        if(c.material>=2&&!this.textures.get(c.material)?.ready)ready=false
        if(!c.uploaded)charge+=c.bytes
      }
      if(ready&&!this.fullFrame&&bytes&&bytes+charge>this.uploadBudget){
        ready=false
        this.deferred++
      }
      title.shown=ready
      if(ready){faces+=title.count;bytes+=charge}
      for(const [i] of title.data.spans){
        const c=chunks[i]
        c.title!.reserve(ready)
        c.mesh.visible=ready
      }
    }
    for(const item of show.sort((a,b)=>a.distance-b.distance)){
      const view=item.approach
      const count=view?.active?view.count:item.count-(item.title?.count??0)
      if(!count)continue
      if(item.level>0&&faces+count>this.budget&&item.distance>18)continue
      const charge=(item.uploaded||item.title?.active?0:item.bytes)+(view?.active&&!view.uploaded?view.bytes:0)
      if(charge){
        // Preserve all coarse surfaces, close contacts and already drawn
        // detail. Spread only first uploads of optional distant fragments.
        if(!this.fullFrame&&item.level>0&&item.distance>18&&bytes&&bytes+charge>this.uploadBudget){
          this.deferred++
          continue
        }
        bytes+=charge
      }
      item.title?.includeBody()
      item.shown=item.mesh.visible=true;faces+=count
    }
    if(this.structures){
      const extra=this.structures.draw(eye.position,this.frustum,this.focal,this.budget-faces,
        this.fullFrame?Infinity:this.uploadBudget-bytes)
      faces+=extra.triangles
      this.deferred+=extra.deferred
    }
    this.meadow?.update(eye,this.frustum,this.loaded,this.groundRevision,this.clock)
    this.sites?.frame(eye,bytes)
    this.fullFrame=false
    this.lastVisible=faces
  }
  sunlight(renderer:T.WebGLRenderer,position:T.Vector3){
    this.skyline?.update(renderer,position,this.colors.sunDir.value,
      this.stage.visible?this.colors.sunPower.value:0,this.sky.day,this.groundRevision+this.uploads,this.loaded)
  }
  get metrics(){
    return {loaded:this.loaded.size,requests:this.requests.requests,waiting:this.requests.waiting+this.loadingLabels+this.deferred+(this.models?.waiting??0),triangles:this.vertices,capacity:this.limit,planned:this.planned,
      visible:this.stage.visible?this.lastVisible:0,peak:this.peak,trees:this.woods.visible,tufts:this.stage.visible?this.meadow?.count??0:0,errors:[...this.faults.keys()],
      stream:{sites:this.models?.metrics,siteBudget:this.sites?.metrics,structures:this.stage.visible?this.structures?.metrics:undefined,fixtureShadows:this.shapes?.uniforms.fixtureCount.value,lighting:this.lighting.metrics,skyline:this.skyline?.metrics,street:this.street.metrics,queue:this.requests.metrics,decode:this.jobs.metrics,
        plans:this.plans,planMs:this.plansMs,maxPlanMs:this.longestPlan,candidates:this.candidates,
        selected:this.wanted.size,overBudget:this.discarded,evictions:this.evictions,
        residentBytes:this.bytes,peakResidentBytes:this.peakBytes,stagedBytes:this.staged,peakStagedBytes:this.peakStaged,
        uploadedBytes:this.uploaded,peakUploadedBytes:this.peakUploaded,uploads:this.uploads,
        uploadBudget:this.uploadBudget,deferred:this.deferred,failures:Array.from(this.faults.values(),e=>({...e}))}}
  }
}
