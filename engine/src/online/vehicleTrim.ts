// SPDX-License-Identifier: MIT
import {CylinderGeometry,Quaternion,Vector3,type BufferGeometry,type Group,type Mesh,type MeshStandardMaterial,type Object3D} from 'three'
import type {Vec} from '../content/schema'
import {parts} from '../view/art/moulding'
import {vehicleId} from '../view/vehicleLighting'
import {seatsFor} from './vehicleSeats'

// A parked copy and its summonable counterpart share one frozen anchor.
// Centre and axis of each fixed rail in Frame, in millimetres: the blue
// grab bar, the yellow uprights and Pearl's crossbar clear of the lights.
const clamps=new Map<Vec,[Vec,'x'|'y']>([
  [seatsFor('fleet.blue')!.passengers[0],[[75,702,522.3],'x']],
  [seatsFor('fleet.yellow')!.passengers[0],[[52.8,651.5,446.6],'y']],
  [seatsFor('fleet.pearl')!.passengers[0],[[83,637,693],'x']]
])

/** The binding root already includes view.offset. Attach in vehicleFoot
 * space so the fixed mount follows the chassis while the wheel spins.
 * The moulding tools use millimetres and combine parts by finish. */
function pillion(seat:Vec,hub:Vector3){
  const {box,disc,patch,put,build}=parts()
  const y=seat[1]*1000,z=seat[2]*1000,ay=hub.y*1000,az=hub.z*1000
  const [[cx,cy,cz],axis]=clamps.get(seat)!
  const vinyl=0x292e37,rubber=0x171c24,steel=0x46525e,alloy=0xadb7bf
  const up=new Vector3(0,1,0)
  function tube(from:Vec,to:Vec,r:number){
    const start=new Vector3(...from),d=new Vector3(...to).sub(start)
    const mid=start.addScaledVector(d,.5)
    const g=new CylinderGeometry(r,r,d.length(),10,1,true)
    put(g.applyQuaternion(new Quaternion().setFromUnitVectors(up,d.normalize())).translate(mid.x,mid.y,mid.z),steel,'metal')
  }
  // Padded cover, recessed pan, rear reflector and a row of side stitches.
  box([0,y-30,z],[270,60,226],23,vinyl,'leather')
  box([0,y-57,z],[248,18,206],8,rubber)
  box([0,y-32,z+113],[104,21,6],2.5,rubber)
  box([0,y-32,z+116],[91,12,4],1.8,0xd63b26)
  for(const side of [-1,1]){
    const x=135.2*side
    for(let i=-8;i<=8;i++){
      const p=z+10*i
      patch([[x,y-28,p-3],[x,y-28,p+3],[x,y-26.5,p+3],[x,y-26.5,p-3]],[side,0,0],0xb5b5ad)
    }
    const axle:Vec=[side*96,ay,az]
    disc([side*73,ay,az],15,62,steel,'metal','x')
    disc([side*105,ay,az],10,6,alloy,'metal','x')
    disc([side*109,ay,az],5,3,rubber,'satin','x')
    // Twin stays carry the load to the spindle, clear of the mudguard.
    for(const end of [-1,1])tube(axle,[side*101,y-61,z+end*72],8)
    // Tie the stays to the frame so the rack cannot pivot about the axle.
    const collar:Vec=[side*cx,cy,cz]
    tube([side*101,y-61,z+(cz>z?72:-72)],collar,8)
    disc(collar,axis==='y'?16:12,20,steel,'metal',axis)
    const hinge:Vec=[side*117,194,390]
    tube(axle,hinge,10)
    tube(hinge,[side*98,ay+151,az+21],6)
    disc(hinge,15,36,steel,'metal','z')
    disc([hinge[0],194,409],8,4,alloy,'metal','z')
    // The shoe rests on the ribs at y=.211, matching the IK contact.
    box([side*168,193,390],[106,14,62],5,steel,'metal')
    box([side*168,202,390],[100,12,56],4,rubber)
    for(let i=-2;i<=2;i++)box([side*168,208.5,390+i*10],[90,5,5],1.7,0x323942)
    box([side*221,193,390],[3,7,38],1,0xf0a038)
  }
  const group=build()
  group.name='Room.Pillion'
  group.scale.setScalar(.001)
  return group
}

// The four street shells have an open trunk inside the cabin. Their
// parking copies share the same frozen seat anchors. The series cars
// already have an enclosed deck, so leave those interiors untouched.
type Sill={front:number;deck:number;glass:number;corner:Vec;wing:Vec}
const sills=new Map<Vec,Sill>()
function street(key:string,sill:Sill){
  sills.set(seatsFor('fleet.street.teaching-'+key)!.passengers[0],sill)
}
// Glass lower edge, quarter panel and side returns in millimetres.
street('sedan',   {front:1250,deck:754,glass:1595,corner:[814,950,1548],wing:[850,887,1430]})
street('fastback',{front:1180,deck:736,glass:1759,corner:[804,956,1755],wing:[846,887,1605]})
street('hatch',   {front:1180,deck:844,glass:2145,corner:[777,977,2137],wing:[845,939,1980]})
street('wagon',   {front:1250,deck:963,glass:2278,corner:[805,1034,2270],wing:[876,1028,2110]})

function shelf({front,deck,corner,wing}:Sill,glass:BufferGeometry){
  const {patch,build}=parts()
  const felt=0x343639,edge=0x282c31,welt=0x46494c,ink=0x171a1e
  const up:Vec=[0,1,0],forward:Vec=[0,0,-1]
  // Use the actual lower window seam, down to the last vertex. Even
  // a 2 mm gap here exposes a line of red when turning in the rear seat.
  const window:Vec[]=[],positions=glass.getAttribute('position'),rear=glass.boundingBox!.max.z
  for(let i=0;i<positions.count;i++)if(Math.abs(positions.getZ(i)-rear)<1e-5)
    window.push([positions.getX(i)*1000,positions.getY(i)*1000,rear*1000])
  window.sort((a,b)=>a[0]-b[0])
  const [wx,wy]=wing
  const side:Vec[]=[corner,wing,[wx,wy,front]]
  const rim:Vec[]=[...side.map(([x,y,z]):Vec=>[-x,y,z]).reverse(),...window,...side]
  // Turn up under the glass and wrap the two lamp returns. A small
  // piping strip follows the moulding. Only the inside faces are drawn.
  function fold([x,y,z]:Vec,t:number):Vec{
    return [x*(1-.06*t),y+(deck-y)*t,z-(z-front)*.12*t]
  }
  for(let i=1;i<rim.length;i++){
    const a=rim[i-1],b=rim[i],p=fold(a,1),q=fold(b,1)
    patch([a,b,fold(b,.12),fold(a,.12)],up,edge)
    patch([fold(a,.12),fold(b,.12),fold(b,.16),fold(a,.16)],up,welt)
    patch([fold(a,.16),fold(b,.16),q,p],up,edge)
    if(p[0]!==q[0])patch([p,q,[q[0],deck,front],[p[0],deck,front]],up,felt)
  }
  // A narrow lower bulkhead fits between the rear wheel arches.
  const w=wx*.94,arch=Math.min(deck-84,765)
  patch([[-w,deck,front],[w,deck,front],[w,arch,front],[-w,arch,front]],forward,edge)
  patch([[-610,arch,front],[610,arch,front],[610,315,front],[-610,315,front]],forward,edge)
  patch([[-w,deck,front-1],[w,deck,front-1],[w,deck-6,front-1],[-w,deck-6,front-1]],forward,welt)
  // Twin flush speaker grilles set into the carpet behind the headrests.
  for(const side of [-1,1])for(let j=-4;j<=4;j++){
    const x=side*523,z=front+121+j*11,r=97*Math.sqrt(1-(j/5)**2)
    patch([[x-r,deck+1,z-3],[x+r,deck+1,z-3],[x+r,deck+1,z+3],[x-r,deck+1,z+3]],up,ink)
  }
  const group=build()
  group.name='Room.Shelf'
  group.scale.setScalar(.001)
  group.children[0].castShadow=false
  return group
}

type Belt={open:Object3D;closed:Object3D;rest?:{open:boolean;closed:boolean;scale:Vector3}}
function beltsFor(root:Object3D,seats:readonly Vec[]){
  const nodes=new Map<string,Object3D>()
  root.traverse(node=>{
    const key=node.userData.ws_part??node.name
    if(/^Belt\d\d(Open|Closed)$/.test(key))nodes.set(key,node)
  })
  // Match the original seat origins. Index -1 drives. Room passengers
  // skip seats reserved for relief crew and NPCs and fill windows first.
  const belts=new Map<number,Belt>(),position=new Vector3()
  for(const [key,open] of nodes){
    if(!key.endsWith('Open'))continue
    const closed=nodes.get(key.slice(0,-4)+'Closed')
    if(!closed)continue
    const i=seats.findIndex(p=>open.position.distanceToSquared(position.fromArray(p))<1e-6)
    if(i>=0)belts.set(i-1,{open,closed})
  }
  return belts
}
function buckle(b:Belt,occupied:boolean){
  const {open,closed}=b
  if(occupied){
    // Raw GLBs start with a 1/16384 closed belt. A mounted coach has
    // already normalised the scale and uses visibility for both poses.
    b.rest??={open:open.visible,closed:closed.visible,scale:closed.scale.clone()}
    open.visible=false
    closed.visible=true
    closed.scale.setScalar(1)
  }else if(b.rest){
    open.visible=b.rest.open
    closed.visible=b.rest.closed
    closed.scale.copy(b.rest.scale)
    b.rest=undefined
  }
}

type Mount={root:Object3D;insert?:Group;belts?:Map<number,Belt>}
export class VehicleTrim{
  private active=new Map<string,Mount>()
  private owner=new WeakMap<Object3D,string>()
  private templates=new Map<Vec,Group>()

  /** Call after the vehicle rig. A local driver keeps the original
   * mount/dismount animation even if a room frame arrives late. */
  update(id:string,mesh:Object3D,passengers:readonly string[],remoteDriver=true):void{
    const assigned=vehicleId(mesh,id),previous=this.owner.get(mesh)
    // FleetViews can give the very same articulated root to a different
    // parking ID. Late cleanup of the old ID must leave the new pads alone.
    if(previous&&previous!==assigned)this.reset(previous)
    if(assigned!==id)return
    let mount=this.active.get(id)
    if(mount&&mount.root!==mesh){
      this.reset(id)
      mount=undefined
    }
    const layout=seatsFor(id),anchor=layout?.passengers[0]
    const sill=anchor&&sills.get(anchor)
    if(anchor&&(sill?passengers.some(Boolean):layout?.accessory==='pillion'&&passengers[0])){
      if(mount)return
      let template=this.templates.get(anchor)
      if(sill){
        const glass=mesh.getObjectByName('glassSide') as Mesh<BufferGeometry>|undefined
        const z=glass?.geometry?.boundingBox?.max.z
        if(!glass||z===undefined||Math.abs(z*1000-sill.glass)>1)return
        template??=shelf(sill,glass.geometry)
      }else{
        const hub=mesh.getObjectByName('RearWheel')
        if(!hub)return
        template??=pillion(anchor,hub.position)
      }
      this.templates.set(anchor,template)
      const insert=template.clone()
      mesh.add(insert)
      mount={root:mesh,insert}
    }else if(layout&&id==='fleet.zijing'){
      mount??={root:mesh,belts:beltsFor(mesh,[layout.driver,...layout.passengers])}
      for(const [i,b] of mount.belts!){
        // passengerKit has already applied the local driver's exact
        // state. Do not restore an earlier remote pose over its handoff.
        if(i===-1&&!remoteDriver)b.rest=undefined
        else buckle(b,i===-1||!!passengers[i])
      }
    }else{
      this.reset(id)
      return
    }
    this.owner.set(mesh,id)
    this.active.set(id,mount)
  }

  reset(id:string):void{
    const mount=this.active.get(id)
    if(!mount)return
    mount.insert?.removeFromParent()
    if(mount.belts)for(const b of mount.belts.values())buckle(b,false)
    this.owner.delete(mount.root)
    this.active.delete(id)
  }

  dispose():void{
    for(const id of this.active.keys())this.reset(id)
    // All clones of a design share the immutable buffers and textures.
    for(const template of this.templates.values())for(const part of template.children){
      const {geometry,material}=part as Mesh<BufferGeometry,MeshStandardMaterial>
      geometry.dispose()
      material.map?.dispose()
      material.dispose()
    }
    this.templates.clear()
  }
}
