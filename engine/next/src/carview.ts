// SPDX-License-Identifier: MIT
// Visual adapter for the original Wushan So7 mesh (see next/tools/car.mjs).
// Simulation coordinates are +Z forward and +X left. Everything is in metres.
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import {rig} from './hardpoints'

type XYZ = [number, number, number]
const point = (a:readonly [number,number,number]):XYZ=>[...a]
const driver=rig.seats[0], passenger=rig.seats[1], door=rig.doors[0]
export const spec = {
  track:rig.track, base:rig.base, radius:rig.radius, width:rig.width, length:rig.length, height:rig.height,
  ...rig.limits,
  seat:point(driver.hip), wheel:point(rig.controls.center), eye:point(driver.eye),
  exit:point(driver.exit), hinge:point(door.hinge), doorHandle:point(door.handle),
  wheelAxis:point(rig.controls.axis), grips:rig.controls.grips.map(point),
  foot:driver.feet.map(point), passengerSeat:point(passenger.hip), passengerEye:point(passenger.eye),
  passengerFeet:passenger.feet.map(point), passengerHands:passenger.hands.map(point),
  passengerExit:point(passenger.exit), sill:point(door.sill), innerHandle:point(door.innerHandle),
  rearLeftSeat:point(rig.seats[2].hip), rearRightSeat:point(rig.seats[3].hip),
  rearLeftExit:point(rig.seats[2].exit), rearRightExit:point(rig.seats[3].exit),
  rearLeftEye:point(rig.seats[2].eye), rearRightEye:point(rig.seats[3].eye),
  rearLeftFeet:rig.seats[2].feet.map(point), rearRightFeet:rig.seats[3].feet.map(point),
  pedal:rig.pedals.map(point), hubs:rig.wheels.map(w=>point(w.hub)), floor:rig.floor
}

export interface CarFrame {
  /** Wheel bottoms relative to the nominal body plane. FL, FR, RL, RR. */
  wheels: number[]
  axles?: {patches: {angle:number; rotation:number; contact:boolean}[]}
  steer: number
  spin: number
  door: number
  passengerDoor?: number
  rearLeft?: number
  rearRight?: number
  /** +1 driver door, -1 front passenger door */
  side?: number
  brake: boolean
  first: boolean
  lights: boolean
  speed?: number
}

type Part = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
const clamp = T.MathUtils.clamp

// The vertex finish channel in the GLB distinguishes paint, rubber, polished
// metal and cloth within one mesh. Retain those transitions in a single draw.
// In scenes without an environment map use a small analytic hemisphere term
// for glossy highlights. No additional scene or mirror passes are required.
function finish(mesh: Part) {
  const mat = mesh.material
  const glass = mat.transparent
  mesh.castShadow = !glass && mesh.name !== 'Cabin'
  mesh.receiveShadow = !glass
  if (glass) {
    mat.depthWrite = false
    mat.forceSinglePass = true
    mat.opacity = mesh.name === 'Sunroof' ? .49 : .29
  }
  if (!mesh.geometry.hasAttribute('_coat')) return
  mat.customProgramCacheKey = () => 'wushan-so7-v15'
  mat.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec2 _coat; varying vec2 coatRM;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ncoatRM = _coat;')
    shader.fragmentShader = 'varying vec2 coatRM;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(.13, coatRM.x);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = coatRM.y;')
      .replace('#include <opaque_fragment>', `
        #ifndef USE_ENVMAP
          vec3 ray = transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition), normal), viewMatrix);
          float horizon = smoothstep(-.04, .17, ray.y);
          float edge = pow(1. - clamp(dot(normal,normalize(vViewPosition)),0.,1.), 4.);
          float gloss = (1.-roughnessFactor)*(1.-roughnessFactor);
          vec3 dome = mix(vec3(.12,.17,.13), mix(vec3(.94,.98,1.),vec3(.32,.63,.92),max(0.,ray.y)),horizon);
          outgoingLight += gloss*dome*((.048 + edge*.46) + .63*metalnessFactor*diffuseColor.rgb);
        #endif
        #include <opaque_fragment>`)
  }
}

// Both physical displays use one texture, updated only on displayed changes.
// The steering column and dashboard sit in front of the screen in the depth
// buffer, so the driver sees the readouts through the steering wheel.
function driverDisplay(car: T.Group) {
  if (typeof document === 'undefined') return () => {}
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 352
  const ctx = c.getContext('2d')!
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const mat = new T.MeshBasicMaterial({ map, toneMapped: false })
  const display = new T.Group()
  display.name = 'So7 displays'
  car.add(display)
  function panel(id: 0|1, lo: number, hi: number) {
    const {center,normal,size:[width,height]}=rig.panels[id]
    const geo = new T.PlaneGeometry(width, height)
    const uv = geo.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, (lo + uv.getY(i) * (hi - lo)) / c.height)
    const face = new T.Mesh(geo, mat)
    face.position.fromArray(center)
    face.rotation.set(-Math.atan2(normal[1],-normal[2]),Math.PI,0,'YXZ')
    display.add(face)
  }
  panel(0,240,352)
  panel(1,0,220)
  const write = (s: string, x: number, y: number, size: number, rgb: string) => {
    ctx.font = '600 ' + size + 'px system-ui, sans-serif'
    ctx.fillStyle = rgb
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(s, x, y)
  }
  let last = ''
  return (f: CarFrame) => {
    display.visible = f.first
    if (!f.first) return
    const speed = f.speed ?? 0, km = Math.round(Math.abs(speed) * 3.6)
    const gear = speed < -.08 ? 'R' : 'D'
    const degree = Math.round(f.steer * 180 / Math.PI)
    const key = [km, gear, degree, f.lights, f.brake].join('/')
    if (last === key) return
    last = key
    const mint = '#6fe8d3', white = '#f4fbff', grey = '#9fbdc9'
    ctx.fillStyle = '#061219'
    ctx.fillRect(0, 0, 512, 352)
    write(gear, 52, 57, 55, gear === 'R' ? '#ffc574' : mint)
    write(String(km), 226, 57, 88, white)
    write('km/h', 390, 60, 34, grey)
    write('W U S H A N', 133, 170, 30, mint)
    write('So 7', 433, 170, 32, white)
    ctx.fillStyle = '#29424d'
    ctx.fillRect(34, 228, 444, 6)
    ctx.fillStyle = mint
    ctx.fillRect(256, 228, -clamp(degree / 35, -1, 1) * 222, 6)
    ctx.fillStyle = white
    ctx.fillRect(252, 218, 8, 26)
    write(f.lights ? 'LIGHTS' : 'DAY', 104, 297, 30, f.lights ? mint : grey)
    write(Math.abs(degree) + '°', 256, 297, 38, white)
    write(f.brake ? 'BRAKE' : 'EV', 407, 297, 30, f.brake ? '#ff805c' : mint)
    map.needsUpdate = true
  }
}

// A compact contact lobe follows each tyre independently of chassis bounce.
function contactMaterial() {
  const a = new Uint8Array(32 * 32 * 4)
  for (let i = 0; i < 1024; i++) {
    const r = ((i % 32 - 15.5) ** 2 + ((i >> 5) - 15.5) ** 2) / 256
    a.set([15, 18, 27, Math.round(158 * Math.max(0, 1 - r) ** 3)], i * 4)
  }
  const map = new T.DataTexture(a, 32, 32)
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
}

export async function carView() {
  const { scene: car } = await new GLTFLoader().loadAsync('./car.glb')
  return bindCar(car)
}

// The packaged GLB is completely flat. Only these groups are animated, and
// every pivot is derived from world-space surfaces by next/tools/rebind.mjs.
// Wheel travel, heading and axle rotation live on separate local transforms;
// brake pads follow the knuckle while the rim spins independently.
export function bindCar(shell: T.Group) {
  const root = new T.Group()
  root.name = '粟米 So七'
  const parts=new Map<string,Part>()
  for(const child of [...shell.children]){
    const mesh=child as Part
    if(!mesh.isMesh || !mesh.material.isMeshStandardMaterial || !mesh.geometry.hasAttribute('_coat')
        || mesh.position.lengthSq()!==0 || mesh.quaternion.w!==1 || !mesh.scale.equals(new T.Vector3(1,1,1)))
      throw Error('Expected the flat car.glb from next/tools/car.mjs')
    finish(mesh)
    parts.set(mesh.name,mesh)
    root.add(mesh)
  }
  function part(name:string) {
    const mesh=parts.get(name)
    if(!mesh) throw Error('Missing measured vehicle surface '+name)
    return mesh
  }
  type Point=readonly [number,number,number]
  const zero:Point=[0,0,0]
  function group(parent:T.Group,name:string,p:Point=zero,origin:Point=zero){
    const o=new T.Group()
    o.name=name
    o.position.set(p[0]-origin[0],p[1]-origin[1],p[2]-origin[2])
    parent.add(o)
    return o
  }
  // Offset the mesh transform, never its vertex data. Static geometry can be
  // shared by several cars without applying the pivot twice.
  function mount(parent:T.Group,origin:Point,...names:string[]){
    for(const name of names){
      const m=part(name)
      parent.add(m)
      m.position.set(-origin[0],-origin[1],-origin[2])
    }
  }
  const display=driverDisplay(root)
  const shadow=new T.PlaneGeometry(rig.wheels[0].width*2.18,spec.radius*2).rotateX(-Math.PI/2)
  const shade=contactMaterial()
  const wheels=rig.wheels.map(w=>{
    const strut=group(root,'Spring'+w.id,w.hub)
    const knuckle=group(strut,'Knuckle'+w.id)
    const axle=group(knuckle,'Axle'+w.id)
    mount(axle,w.hub,'Tyre'+w.id)
    mount(knuckle,w.hub,'Pad'+w.id)
    group(knuckle,'Caliper'+w.id,w.caliper,w.hub)
    const contact=new T.Mesh(shadow,shade)
    contact.position.y=.009-w.hub[1]
    knuckle.add(contact)
    return {w,strut,knuckle,axle,contact,spin:0,
      pin:new T.Vector3(...w.steeringAxis),rod:new T.Vector3(...w.axle)}
  })
  const steering=group(root,'Column',rig.controls.center)
  const axis=new T.Vector3(...rig.controls.axis).normalize()
  mount(steering,rig.controls.center,'Rim')
  rig.controls.grips.forEach((p,i)=>group(steering,'Grip'+i,p,rig.controls.center))
  const doors=rig.doors.map((d,i)=>{
    const suffix=d.glassSide
    const hinge=group(root,'Hinge'+suffix,d.hinge)
    mount(hinge,d.hinge,'Panel'+suffix,'Pane'+suffix)
    const handle=group(hinge,'Handle'+suffix,d.handle,d.hinge)
    mount(handle,d.handle,'Pull'+suffix)
    group(hinge,'Release'+suffix,d.innerHandle,d.hinge)
    group(hinge,'Latch'+suffix,d.latch,d.hinge)
    const s=rig.seats[i]
    group(root,'Hip'+suffix,s.hip)
    group(root,'Eye'+suffix,s.eye)
    group(root,'Exit'+suffix,s.exit)
    s.feet.forEach((p,j)=>group(root,'Foot'+suffix+j,p))
    s.hands.forEach((p,j)=>group(root,'Rest'+suffix+j,p))
    return {hinge,handle,d,side:i%2?-1:1,axis:new T.Vector3(...d.axis)}
  })
  const brake=part('Stop').material,head=part('LowBeam').material,front=part('Shield').material
  brake.emissive.setHex(0xff1611)
  head.emissive.setHex(0xe6faff)
  part('Lens').material.opacity=.16
  let previous=0
  function update(f:CarFrame) {
    const delta=f.spin-previous
    previous=f.spin
    const curvature=Math.tan(f.steer)/spec.base
    for(let i=0;i<4;i++){
      const unit=wheels[i], patch=f.axles?.patches[i]
      const {w,strut,knuckle,axle,contact}=unit
      const arc=1-w.hub[0]*curvature
      const lateral=w.steerable?spec.base*curvature:0
      const yaw=patch?.angle??Math.atan2(lateral,arc)
      unit.spin=(patch?.rotation??unit.spin+delta*Math.hypot(arc,lateral))%(2*Math.PI)
      strut.position.y=w.hub[1]+clamp(f.wheels[i],-spec.droop,spec.bump)
      knuckle.quaternion.setFromAxisAngle(unit.pin,clamp(yaw,-spec.lock,spec.lock))
      axle.quaternion.setFromAxisAngle(unit.rod,unit.spin)
      contact.visible=patch?.contact??true
    }
    for(const {hinge,handle,d,side,axis} of doors){
      const request=d.glassSide==='RL'?f.rearLeft:d.glassSide==='RR'?f.rearRight:
        (f.side??1)===side?f.door:side<0?f.passengerDoor:0
      const u=clamp(request??0,0,1)
      hinge.quaternion.setFromAxisAngle(axis,-side*spec.doorAngle*u)
      // The retractable handle lifts briefly as the latch releases.
      handle.position.x=d.handle[0]-d.hinge[0]+side*.014*Math.sin(Math.PI*clamp(u*5,0,1))
    }
    steering.quaternion.setFromAxisAngle(axis,f.steer*spec.handwheelRatio)
    front.opacity=f.first?.034:.23
    brake.emissiveIntensity=f.brake?3.2:f.lights?.42:.075
    head.emissiveIntensity=f.lights?2.6:.09
    display(f)
  }
  return {root,update}
}
