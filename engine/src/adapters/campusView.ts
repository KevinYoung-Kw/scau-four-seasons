// SPDX-License-Identifier: MIT
// Presentation policy for this export only. No scene-specific coordinates,
// hidden surfaces or Blender names enter the generic player or simulator.
import * as T from 'three'
import {gradeParts} from '../view/grounds/gradedParts'
import {humpMesh} from '../content/speedHumps'
import {registerLayer} from '../view/layers'
import {arenaGarage} from '../view/arena/garage'
import {garageClearance} from '../view/arena/garageCamera'
import {createGrounds} from '../view/grounds'
import {SiteHorizon,siteVisibility} from '../view/lighting/siteHorizon'
import {displayRegions} from './regionEnvelopes'
import shells from './skylineBays.json'
import exhibits from './exhibits.json'
import {dressExhibit} from '../view/surfaceExhibits'
import {dressTrees} from '../view/botany/treeStyles'
import {gardenFoliage} from '../view/botany/garden'
import {dressWindows} from '../view/surfaceWindows'
import windows from './apertures.json'
import {dressDecks} from '../view/surfaceDecks'
import stationDecks from './surfaceDecks.json'
import commons from './commonsDecks.json'
import {orderSurfaces} from '../view/surfaceOrder'
import {Landscape} from '../view/campus'
import gateInscription from '../view/gateInscription.json'
import gateLayers from '../view/gateLayers.json'
import gateStructure from '../view/gateStructure.json'
import {StreetLights} from '../view/lighting/street'
import {Skyline} from '../view/lighting/skyline'
import {facade,indirectGeometry} from '../view/arena/facade'
import {arenaBoard} from '../view/arenaBoard'
import {interiorFinish} from '../view/arena/interior'
import {foyerStairs} from '../view/arena/stairs'
import {lockerView} from '../view/arena/lockers'
import {seatFinish} from '../view/arena/seating'
import {finishCourt} from '../view/arena/court'
import {arenaSource} from './arenaSource'
import {prepareCommuter} from '../view/vehicle/commuter'
import {tileFinish} from '../view/ceramic'
import {campusTiles} from './campusTiles'
import {campusInterior} from './campusInterior'
import {siteIndices} from '../view/siteIndices'
import dorm9Indices from './dorm9Indices.json'
import {campusMotor} from './campusFleet'

const decks={...stationDecks,...commons}

registerLayer('campus',({world:w,scene,renderer,sky,weather,compact,software,partition,regional,prepareRegion,primeRegion})=>{
  const fixtures=w.def.entities.flatMap(e=>e.id.startsWith('grounds.')&&e.body?.shape==='box'?
    [{id:e.id,center:e.p,size:e.body.size}]:[])
  const firstOutdoor=scene.children.length
  const grounds=createGrounds(scene,compact||software,fixtures,weather)
  const skyline=!software&&!compact&&w.def.atlas&&w.physics.stream?new Skyline():undefined
  const street=new StreetLights(scene,compact,software,skyline)
  // Keep these outside the arena-only grounds group. Draw the contact mesh
  // itself, with a paint offset at the tapered ends where it meets the road.
  const humps=w.physics.speedHumps.filter(h=>!h.existingArt)
  if(humps.length){
    const paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.91,
      polygonOffset:true,polygonOffsetFactor:-.45,polygonOffsetUnits:-1})
    for(const hump of humps){
      const {vertices,indices,colors}=humpMesh(hump)
      const geometry=new T.BufferGeometry()
      geometry.setAttribute('position',new T.BufferAttribute(vertices,3))
      geometry.setAttribute('color',new T.BufferAttribute(colors,3))
      geometry.setIndex(new T.BufferAttribute(indices,1))
      geometry.computeVertexNormals()
      const mesh=new T.Mesh(geometry,paint)
      mesh.name=hump.id
      mesh.receiveShadow=true
      street.bind(mesh)
      scene.add(mesh)
    }
  }
  street.model(grounds.root)
  street.bind(grounds.root)
  if(!compact&&!software)indirectGeometry(grounds.root)
  const stream=w.def.atlas&&w.physics.stream?
    new Landscape(w.def.atlas,w.physics.stream.data,scene,grounds.grove,sky,compact,software,weather,grounds.noise,street,w.def.entities,
      {lettering:gateInscription,structures:gateStructure,layers:gateLayers,shells,screen:renderer.domElement}):undefined
  const horizon=stream&&new SiteHorizon(stream.horizon,sky.fog.color,compact,software)
  const promenade=horizon&&siteVisibility(grounds.root,horizon.reach)
  horizon?.bind(grounds.root)
  partition(grounds.root)
  // Signed material layers use authored vertex indices. Bind lights after
  // these material clones and before any change of the mesh topology.
  function building(root:T.Object3D,asset:string){
    const hash=w.def.models[asset].sha256
    if(asset==='eastapproach'){
      street.model(root)
      root.traverse(o=>{
        if(o instanceof T.Mesh&&o.material.name==='eastapproach_paint'){
          o.castShadow=false
          Object.assign(o.material,{polygonOffset:true,polygonOffsetFactor:-.45,polygonOffsetUnits:-1})
        }
      })
    }
    const graded=w.physics.stream?.data.layers?.relief?.spec.graded
    const finish=campusTiles[hash]
    if(finish&&!software)tileFinish(root,finish,grounds.noise)
    dressDecks(root,asset,hash,decks,stream?.finishes,grounds.noise)
    if(graded)gradeParts(root,asset,hash,graded)
    orderSurfaces(root,asset,hash)
    if(stream)dressTrees(root,asset,hash,stream.grove)
    if(!software){
      if(stream)dressWindows(root,asset,hash,windows,stream.windowLight,compact,grounds.noise)
      gardenFoliage(root,weather,compact)
    }
    prepareRegion?.(root,asset)
    if(!software)dressExhibit(root,exhibits[asset as keyof typeof exhibits],hash,compact)
  }
  if(regional&&stream)stream.installModels(displayRegions(regional),scene,compact,software,(entity,root)=>{
    if(entity.view?.asset)building(root,entity.view.asset)
    else prepareRegion?.(root,entity.id)
    const update=campusInterior(root,compact||software,undefined,()=>w.state.flags)
    street.bind(root)
    horizon?.bind(root)
    const asset=entity.view?.asset
    const indices=asset===dorm9Indices.asset&&siteIndices(root,asset,w.def.models[asset].sha256,dorm9Indices,renderer.domElement)
    return indices?(eye,camera)=>{update(eye);indices(camera)}:update
  },primeRegion)
  const outdoor=new Set(scene.children.slice(firstOutdoor))
  const garage=arenaGarage(scene,w.def.entities,compact||software)
  const interior:T.Object3D[]=[]
  const enclosed:T.Box3[]=[]
  const rooms:ReturnType<typeof campusInterior>[]=[]
  const installed=new Set(w.physics.stream?.data.layers?.cuts?.sites.map(s=>s.asset))
  const motors:NonNullable<ReturnType<typeof campusMotor>>[]=[]
  let board:ReturnType<typeof arenaBoard>
  let exterior:ReturnType<typeof facade>,lockers:ReturnType<typeof lockerView>
  let hallVisible:ReturnType<typeof siteVisibility>|undefined
  let hall:T.Object3D|undefined,court:ReturnType<typeof finishCourt>|undefined
  return {
    stream,chaseCeiling:garageClearance,
    showcase(entity,mesh){
      if(entity.tags?.includes('commuter')||entity.ride?.cabin)prepareCommuter(mesh)
      if(entity.ride&&entity.view?.asset)campusMotor(mesh,w.def.models[entity.view.asset].sha256,entity.id,4,true)
    },
    attach(entity,mesh){
      if(entity.tags?.includes('sport.indoor')){
        const bounds=new T.Box3().setFromObject(mesh)
        enclosed.push(bounds)
        const surfaces:T.Object3D[]=[]
        mesh.traverse(node=>{if(node.userData.courtId)surfaces.push(node)})
        rooms.push(eye=>{
          mesh.visible=bounds.containsPoint(eye)
          if(mesh.visible)for(const court of surfaces)
            court.visible=w.state.badminton?.phase==='invite'||court.userData.courtId!==w.state.badminton?.venue
        })
        return
      }
      if(entity.view?.asset&&installed.has(entity.view.asset)){
        building(mesh,entity.view.asset)
        rooms.push(campusInterior(mesh,compact||software,partition,()=>w.state.flags))
      }
      if(entity.ride&&entity.view?.asset){
        if(entity.tags?.includes('commuter'))prepareCommuter(mesh)
        street.casters.vehicle(mesh,entity.ride)
        const motor=campusMotor(mesh,w.def.models[entity.view.asset].sha256,entity.id,software?0:compact?2.25:3.35,false,w.defs)
        if(motor)motors.push(motor)
      }
      if(entity.view?.asset!=='arena'){
        street.bind(mesh)
        if(entity.view?.asset&&installed.has(entity.view.asset))horizon?.bind(mesh)
        return
      }
      hall=mesh
      foyerStairs(mesh)
      street.model(mesh)
      arenaSource(mesh)
      mesh.traverse(node=>{
        if(/^(instance-seat|instance-light|instance-basket|bowl$|court$|stands$)/.test(node.name))interior.push(node)
        const m=(node as T.Mesh).material as T.Material|undefined
        if(!m)return
        if(m.name==='gym-paving'){node.visible=false;node.castShadow=false}
        if(['gym-seat','gym-led','gym-wood','gym-court','gym-digits','gym-terrazzo'].includes(m.name))node.castShadow=false
      })
      exterior=facade(mesh,sky,grounds.noise,outdoor,grounds.root,compact,software,stream?.reflection,scene)
      seatFinish(mesh,compact,software)
      lockers=lockerView(mesh,w)
      court=finishCourt(mesh,w.def.entities,grounds.noise,outdoor,compact,software)
      const lights=interiorFinish(mesh,court,grounds.noise,software)
      if(lights)interior.push(lights)
      board=arenaBoard(mesh,w,compact||software)
      street.bind(mesh,true)
      if(skyline)mesh.traverse(node=>{
        if(node instanceof T.Mesh&&node.castShadow&&['facade','foyer','plaza'].includes(node.parent?.name??'')&&
          ['gym-metal','gym-wall','gym-terrazzo'].includes(node.material.name))skyline.structure(node)
      })
      horizon?.bind(mesh)
      if(horizon)hallVisible=siteVisibility(mesh,horizon.reach)
      partition(mesh)
    },
    draw(camera,seconds){
      const eye=camera.position
      for(const room of rooms)room(eye)
      street.update(eye,sky.day)
      exterior?.(camera)
      lockers?.(eye)
      court?.update(eye,sky)
      for(const motor of motors)motor(w.state,eye)
      const near=Math.abs(eye.x-149)<74&&Math.abs(eye.z-545)<54
      // Use the same indoor culling as the arena. The outdoor campus tile
      // contains a façade railing that otherwise cuts through the room.
      const inRoom=enclosed.some(room=>room.containsPoint(eye))
      if(hall)hall.visible=!inRoom&&(hallVisible?hallVisible(eye):Math.abs(eye.x-149)<273&&Math.abs(eye.z-545)<263)
      for(const node of interior)node.visible=near&&eye.z>509
      board?.(camera)
      grounds.update(seconds,eye,sky.leafTint,promenade?.(eye))
      garage(eye)
      stream?.update(camera,w.actor.v,seconds,inRoom||near&&eye.x>123&&eye.x<186&&eye.z>534&&eye.z<564)
      stream?.sunlight(renderer,eye)
    }
  }
})
