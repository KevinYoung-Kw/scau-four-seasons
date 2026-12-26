// SPDX-License-Identifier: MIT
// An obstacle used to keep walkers out is not necessarily a surface to
// stand on. Split the arena's compound furniture at its actual top faces.
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {Matrix4,Vector3} from 'three'
import {Model} from '../../scripts/inspection/library/glb'
import type {Box} from '../src/ground'

type Face={x:number,z:number,w:number,d:number,y:number}
const round=(n:number)=>Math.round(n*10000)/10000
function rectangles(m:Model){
  const faces:Face[]=[],banisters:number[][]=[]
  for(const {node,mesh,matrix} of m.occurrences()){
    if(node!=='bowl'&&node!=='foyer'&&node!=='facade')continue
    const placement=new Matrix4().fromArray(matrix)
    for(const p of m.g.meshes[mesh].primitives){
      const a=p.attributes.POSITION,f=m.g.accessors[a]
      assert(p.indices!==undefined&&f.componentType===5122&&f.normalized&&f.type==='VEC3')
      const xyz=m.payload(a),index=m.payload(p.indices)
      const width=m.g.accessors[p.indices].componentType===5123?2:4
      const v=(i:number)=>{
        const j=index.readUIntLE(i*width,width)*6
        return new Vector3(xyz.readInt16LE(j),xyz.readInt16LE(j+2),xyz.readInt16LE(j+4))
          .divideScalar(32767).applyMatrix4(placement)
      }
      const n=index.length/width
      if(node==='facade'){
        if(m.g.materials?.[p.material!]?.name!=='gym-metal')continue
        // Long, rising square tubes on the three stair flights. The
        // upward face has a short side along Z and rises along X.
        // Extract its centre line, leaving the solid chases untouched.
        for(let i=0;i+2<n;i+=3){
          const tri=[v(i),v(i+1),v(i+2)]
          const [a,b,c]=tri
          if(b.clone().sub(a).cross(c.clone().sub(a)).y<=0)continue
          const [l,r,u]=tri.sort((a,b)=>a.y-b.y)
          const dz=Math.abs(l.z-r.z)
          if(l.x!==r.x||l.y!==r.y||dz<.074||dz>.093||u.y-l.y<3||Math.abs(u.x-l.x)<8)continue
          if(u.z!==l.z&&u.z!==r.z)continue
          banisters.push([l.x,l.y,u.x,u.y,(l.z+r.z)/2,dz/2].map(round))
        }
        continue
      }
      // Two triangles sharing the diagonal, four distinct vertices and
      // a horizontal, axis-aligned top. Ignore lettering and chair slats.
      for(let i=0;i+5<n;i+=3){
        const p=[v(i),v(i+1),v(i+2)]
        const y=p[0].y
        if(y<.8||y>2.35||p.some(q=>q.y!==y))continue
        const xs=[...new Set(p.map(q=>q.x))],zs=[...new Set(p.map(q=>q.z))]
        if(xs.length!==2||zs.length!==2)continue
        const w=Math.abs(xs[1]-xs[0]),d=Math.abs(zs[1]-zs[0])
        if(w<.33||d<.033)continue
        const q=[v(i+3),v(i+4),v(i+5)]
        if(q.some(a=>a.y!==y||!xs.includes(a.x)||!zs.includes(a.z)))continue
        const shared=p.filter(a=>q.some(b=>b.equals(a)))
        if(shared.length!==2||shared[0].x===shared[1].x||shared[0].z===shared[1].z)continue
        if(p.some(a=>q.every(b=>!a.equals(b)))&&q.some(a=>p.every(b=>!a.equals(b)))){
          faces.push({x:(xs[0]+xs[1])/2,z:(zs[0]+zs[1])/2,w,d,y})
          i+=3
        }
      }
    }
  }
  assert.equal(banisters.length,6,'Check the arena stair rail profiles')
  return {faces,banisters}
}
export function venueParts(){
  const path='public/models/arena.glb.gz',buffer=gunzipSync(readFileSync(path))
  const venue=JSON.parse(readFileSync('content/venues/arena.json','utf8'))
  const hash=createHash('sha256').update(buffer).digest('hex')
  assert.equal(hash,venue.asset.sha256,'Arena collider and model revisions differ')
  const {faces,banisters}=rectangles(new Model(buffer))
  const fittings:Record<string,Box[]>={}
  for(const name of ['activity','main-bench-west','main-bench-east']){
    const {center:[x,,z],size:[w,,d]}=venue.boxes.find((b:{id:string})=>b.id===name)
    const within=faces.filter(f=>Math.abs(f.x-x)+f.w/2<w/2+.016&&Math.abs(f.z-z)+f.d/2<d/2+.024)
    const key='arena.'+name,parts:Box[]=fittings[key]=[]
    function add(id:string,f:Face,y0:number){
      assert(f.y>y0)
      parts.push([key+'.'+id,round(f.x),round((y0+f.y)/2),round(f.z),round(f.w),round(f.y-y0),round(f.d),0])
    }
    if(name==='activity'){
      const layers=within.filter(f=>f.w>4).sort((l,r)=>r.y-l.y)
      const base=layers.find(f=>f.d>.45)!
      assert(base&&layers[0].d<.22&&layers[0].y-base.y>1)
      add('counter',base,venue.floor)
      add('board',layers[0],base.y)
      add('panel',layers[1],layers.find(f=>f.z===layers[1].z&&f.y<layers[1].y)!.y)
      for(const f of within)if(f.w<.52&&f.y>base.y)add('holder'+parts.length,f,base.y)
    }else{
      const desks=within.filter(f=>f.w>1.95&&f.d>.55)
      assert.equal(desks.length,name.endsWith('west')?3:6)
      for(const [i,f] of desks.entries()){
        const front=within.find(b=>Math.abs(b.x-f.x)<.01&&b.w>1.95&&b.d<.064)!
        const display=within.filter(b=>Math.abs(b.x-f.x)<.01&&b.w<.7&&b.y>f.y)
          .sort((a,b)=>b.y-a.y)[0]
        assert(display&&front&&display.y>f.y+.2)
        add('desk'+i,f,venue.floor)
        add('front'+i,front,venue.floor)
        add('display'+i,display,f.y)
      }
    }
  }
  return {venue:{path,sha256:hash,terms:'LICENSING.md'},fittings,banisters}
}
