// SPDX-License-Identifier: MIT
import test, {before} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {garage,holes} from '../src/adapters/arenaGarage'
import {campusInputs} from '../src/adapters/campus'
import type {Pack} from '../src/content/schema'
import {furniture} from '../src/view/grounds/furniture'
import {foyerStairs} from '../src/view/arena/stairs'
import {terrainGeometry} from '../src/view/grounds/terrain'
import type {XYZ} from '../src/view/grounds/shape'
import grounds from '../content/venues/grounds.json'
import arena from '../content/venues/arena.json'

const boxes=grounds.boxes
const box=(id:string)=>{const body=boxes.find(b=>b.id===id);assert.ok(body,id);return body}
const top=(q:typeof boxes[number])=>q.center[1]+q.size[1]/2
const objects=new Map<string,T.Mesh[]>()
let hall:T.Group
const ground=new T.Mesh(terrainGeometry(),new T.MeshBasicMaterial({side:T.DoubleSide}))
const ray=new T.Raycaster()
before(async()=>{
  // Read the published, quantized mesh with the same loader used in the browser.
  // Substitute two-sided untextured materials only. Node has no ImageBitmap API.
  const bytes=gunzipSync(readFileSync('public/models/arena.glb.gz'))
  const loader=new GLTFLoader().register(parser=>({
    name:'WS_geometry_test',
    loadMaterial:async(i:number)=>new T.MeshBasicMaterial({side:T.DoubleSide,name:parser.json.materials[i].name}),
  }))
  const {scene}=await loader.parseAsync(Uint8Array.from(bytes).buffer,'')
  scene.updateMatrixWorld(true)
  hall=scene
  scene.traverse(m=>{
    if(!(m instanceof T.Mesh))return
    const group=m.parent!.name
    if(!objects.has(group))objects.set(group,[])
    objects.get(group)!.push(m)
  })
  for(const key of ['foyer','facade','plaza'])assert.ok(objects.has(key),key)
  const art=new T.Group()
  furniture(art,boxes)
  art.updateMatrixWorld(true)
  const rails=art.getObjectByName('NQ · promenade')
  assert.ok(rails instanceof T.Mesh)
  objects.set('rails',[rails])
  objects.set('terrain',[ground])
})

function hits(group:string,origin:XYZ,direction:XYZ,range:number){
  ray.set(new T.Vector3(...origin),new T.Vector3(...direction))
  ray.far=range
  return ray.intersectObjects(objects.get(group)!,false)
}
function sample(group:string,p:XYZ,d:XYZ,tolerance:number,label:string){
  const start=p.map((v,i)=>v-d[i]*tolerance) as XYZ
  const result=hits(group,start,d,tolerance*2)
  assert.ok(result.length,label+' at '+p.join(',')+' has no visible '+group+' within '+tolerance+' m')
}

test('Foyer switchbacks meet once and each run has proud nosings on its downhill edge',()=>{
  const copy=hall.clone()
  copy.updateMatrixWorld(true)
  const foyer=copy.getObjectByName('foyer')!
  assert.deepEqual(foyerStairs(copy),{treads:48,sides:2})
  assert.equal(foyerStairs(copy),undefined)
  for(const x of [136.01,172.99]){
    for(const [y,z] of [[3.04,526.39],[2.48,526.13],[3.43,526.13]]){
      const eye:XYZ=[x-.011,y,z]
      ray.set(new T.Vector3(...eye),new T.Vector3(1,0,0))
      ray.far=.022
      const source=ray.intersectObject(hall.getObjectByName('foyer')!)
      const joined=ray.intersectObject(foyer)
      assert.equal(source.length,y===3.04?2:1)
      assert.equal(joined.length,1)
    }
  }
  for(const [lower,upper] of [[136.86,134.75],[171.75,173.86]]){
    for(let i=0;i<24;i++){
      const z=522.8254+(i<12?i:23-i)*.317+(i<12?.018:.301)
      const x=i<12?lower:upper
      ray.set(new T.Vector3(x,.101+(i+1)*.201+.045,z),new T.Vector3(0,-1,0))
      ray.far=.09
      const hits=ray.intersectObject(foyer)
      assert(hits.length>=2)
      assert.equal((hits[0].object as T.Mesh<T.BufferGeometry,T.Material>).material.name,'gym-metal')
      const rise=hits[1].distance-hits[0].distance
      assert(rise>.004&&rise<.009,'exposed nosing '+x+'/'+i)
    }
  }
})

test('Promenade planters have a single exposed rim on all four sides',()=>{
  const planters=boxes.filter(b=>b.id.startsWith('basin-'))
  assert(planters.length)
  for(const {center:[x,,z],size:[w,,d],id} of planters){
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const face:XYZ=[x+dx*(w/2+.1),.439,z+dz*(d/2+.1)]
      const ray:XYZ=[-dx,0,-dz]
      const rim=hits('rails',face,ray,.108)
      assert.equal(rim.length,1,id+' shares a face with its pedestal')
      assert(Math.abs(rim[0].distance-.1)<.001,id)
    }
  }
})

test('Campus adapter actually removes the superseded barriers and mounts every replacement',()=>{
  const raw=campusInputs().find(i=>(i.data as Pack).id==='arena')?.data as Pack
  const installed=new Map(raw.entities.map(e=>[e.id,e]))
  assert.equal(new Set(grounds.replaces).size,grounds.replaces.length)
  assert.equal(new Set(boxes.map(q=>q.id)).size,boxes.length)
  for(const id of grounds.replaces){
    assert.ok(arena.boxes.some(b=>b.id===id),'missing original '+id)
    assert.ok(!installed.has('arena.'+id),'obsolete '+id)
  }
  for(const q of boxes){
    const e=installed.get('grounds.'+q.id)
    assert.ok(e?.body?.shape==='box',q.id)
    assert.deepEqual(e.p,q.center)
    assert.deepEqual(e.body.size,q.size)
    assert.equal(e.yaw??0,q.yaw??0)
  }
})

test('Both inclined glass runs, jambs, east return and individual posts coincide with GLB faces',()=>{
  for(const id of ['glass-west','glass-east']){
    const {center:[x,,z],yaw,size:[width]}=box(id)
    assert.ok(yaw)
    for(const t of [-.48,-.2,0,.24,.48]){
      sample('facade',[x+t*width,1.108,z-t*width*Math.tan(yaw)],[0,0,1],.006,id)
    }
  }
  for(const q of boxes.filter(b=>b.id.startsWith('glass-frame-'))){
    sample('facade',[q.center[0],1.18,q.center[2]-q.size[2]/2],[0,0,1],.005,q.id)
  }
  for(const q of boxes.filter(b=>b.id.startsWith('foyer-'))){
    const [x,,z]=q.center
    sample('foyer',[x,1.2,z-q.size[2]/2],[0,0,1],.006,q.id)
  }
  for(const id of ['east-corridor-front','east-corridor-return','east-corridor-end']){
    const {center:[x,,z],size:[w,,d]}=box(id)
    if(w>d)sample('foyer',[x,.82,z-d/2],[0,0,1],.01,id)
    else sample('foyer',[x-w/2,.82,z],[1,0,0],.01,id)
  }
  for(const q of [...boxes,...arena.boxes].filter(q=>/^(glass-post|gallery-post|porch-column)-/.test(q.id))){
    const [x,,z]=q.center
    const h=q.id.startsWith('gallery')?5.96:1.15
    sample('facade',[x,h,z-q.size[2]/2],[0,0,1],.018,q.id)
  }
  for(const q of boxes.filter(q=>/^walkway-(lamp|sign)-/.test(q.id))){
    sample('plaza',[q.center[0],1.5,q.center[2]-q.size[2]/2],[0,0,1],.007,q.id)
  }
})

test('The exterior doors and west gallery are cut through at standing height',()=>{
  for(const y of [.35,1.16,1.87]){
    for(const x of [145.11,146.5,147.88]){
      assert.equal(hits('facade',[x,y,511.13],[0,0,1],.61).length,0)
      assert.equal(hits('foyer',[x,y,515.64],[0,0,1],.61).length,0)
    }
    for(const z of [504.48,506.22,507.96]){
      assert.equal(hits('foyer',[120.07,y,z],[1,0,0],.78).length,0)
      assert.equal(hits('facade',[120.07,y,z],[1,0,0],.78).length,0)
    }
  }
  // Prove the ray reached both jambs as well as the empty space between.
  for(const z of [504.07,508.37])sample('facade',[120.245,1.58,z],[1,0,0],.012,'west reveal')
})

test('All 64 individual stair treads, both landings and eight balcony guards have visible support',()=>{
  const steps=boxes.filter(q=>q.id.includes('-step-'))
  const rails=boxes.filter(q=>q.id.startsWith('gallery-rail-'))
  assert.equal(steps.length,64)
  assert.equal(rails.length,8)
  for(const q of [...steps,...rails,box('gallery-deck'),box('gallery-east-landing')]){
    const [x,,z]=q.center
    sample('facade',[x,top(q),z],[0,-1,0],rails.includes(q)?.06:.005,q.id)
  }
})

test('Every exterior stop is a visible low fence, with no 12 m perimeter collider',()=>{
  const limits=boxes.filter(q=>q.id.startsWith('fence-')||/^walkway-(front|return|rear)$/.test(q.id))
  assert.equal(limits.length,10)
  for(const x of [83.86,200.25])for(const z of [475,480,485,489]){
    assert.equal(hits('rails',[x,2,z],[0,-1,0],2).length,0)
    assert(!limits.some(q=>Math.abs(q.center[0]-x)<q.size[0]/2&&Math.abs(q.center[2]-z)<q.size[2]/2))
  }
  for(const q of limits){
    assert.ok(top(q)<=1.7)
    const [x,,z]=q.center,[w,,d]=q.size
    for(const t of [-.49,-.35,-.11,.21,.4,.49]){
      const u=x+(w>d?w*t:0),v=z+(w>d?0:d*t)
      sample('rails',[u,top(q),v],[0,-1,0],.003,q.id)
    }
  }
})

test('Plaza, passage, lobby approach and doorway support stay within 3 cm of collision height',()=>{
  const floor=arena.boxes.find(b=>b.id==='floor')!
  const y0=top(floor)
  const apron=(x:number,z:number)=>{
    if(holes.some(h=>x>h.left&&x<h.right&&z>h.start&&z<garage.cover)){
      assert.equal(hits('terrain',[x,y0+.03,z],[0,-1,0],.06).length,0,'paving over a garage opening')
    }else sample('terrain',[x,y0,z],[0,-1,0],.03,'outdoor floor')
  }
  for(let x=84.5;x<200;x+=3.7)for(let z=449.1;z<496.3;z+=2.25)apron(x,z)
  for(let x=121.2;x<181;x+=3.3)for(let z=496.7;z<510.2;z+=1.4)apron(x,z)
  for(const {left,right,start} of holes){
    const x=(left+right)/2
    for(const z of [start-.1,start+.1,garage.cover-.1,garage.cover+.1]){
      for(const u of [left-.05,left+.05,x,right-.05,right+.05])apron(u,z)
    }
  }
  for(const z of [496.75,497.88,499.04,500.2,501.27]){
    for(const x of [85.61,100.27,118.2]){
      sample('plaza',[x,top(box('walkway-deck')),z],[0,-1,0],.03,'raised floor')
      assert.equal(hits('terrain',[x,.16,z],[0,-1,0],.09).length,0)
    }
  }
  for(const z of [501.6,505,506.22,516.8,519.12]){
    sample('foyer',[118.2,y0,z],[0,-1,0],.03,'west floor')
    assert.equal(hits('terrain',[118.2,.16,z],[0,-1,0],.09).length,0)
  }
  for(const x of [121.05,127.65,181.67]){
    for(const z of [515.95,516.5,517.23])sample('terrain',[x,y0,z],[0,-1,0],.03,'glass recess')
  }
  for(const z of [515.94,516.32,520.1,527.99]){
    sample('foyer',[146.5,y0,z],[0,-1,0],.03,'lobby floor')
    assert.equal(hits('terrain',[146.5,.16,z],[0,-1,0],.09).length,0)
  }
  assert.equal(hits('terrain',[150,.16,547.9],[0,-1,0],.09).length,0)
})
