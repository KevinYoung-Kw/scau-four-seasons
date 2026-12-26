// SPDX-License-Identifier: MIT
// Shelves can be as high as the lower ceiling in a shop. Retain its
// actual upper and lower triangles, including the step between rooms.
import {Model} from '../../scripts/inspection/library/glb'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {strict as assert} from 'node:assert'
import {Vector3,Matrix4} from 'three'

export function storeCeilings(){
  const pack=JSON.parse(readFileSync('content/packs/ts13.json','utf8'))
  const store=pack.entities.find((e:{id:string})=>e.id==='ts13.shell')
  assert(store&&!store.rotation&&!store.yaw&&!store.scale&&store.p.every((n:number)=>!n))
  const path='public/'+pack.models[store.view.asset],model=readFileSync(path)
  const m=new Model(gunzipSync(model)),faces:number[][]=[]
  const base=pack.entities.find((e:{id:string})=>e.id==='ts13.floor')
  const floor=base.p[1]+base.body.size[1]/2
  for(const entry of m.occurrences()){
    if(!entry.node.startsWith('ts13_store_'))continue
    const matrix=new Matrix4().fromArray(entry.matrix)
    for(const p of m.g.meshes[entry.mesh].primitives){
      const a=p.attributes.POSITION
      assert(p.indices!==undefined&&m.g.accessors[a].componentType===5126)
      const data=m.payload(a),indices=m.payload(p.indices)
      const stride=m.g.accessors[p.indices].componentType===5123?2:4
      const read=(i:number,v:Vector3)=>{
        const j=indices.readUIntLE(i*stride,stride)*12
        return v.set(data.readFloatLE(j),data.readFloatLE(j+4),data.readFloatLE(j+8)).applyMatrix4(matrix)
      }
      const a1=new Vector3(),b=new Vector3(),c=new Vector3()
      for(let i=0;i<indices.length/stride;i+=3){
        read(i,a1)
        if(a1.y-floor<2.15||a1.y-floor>4.18)continue
        read(i+1,b);read(i+2,c)
        if(Math.max(Math.abs(a1.y-b.y),Math.abs(a1.y-c.y))>.015)continue
        if(Math.abs((b.x-a1.x)*(c.z-a1.z)-(c.x-a1.x)*(b.z-a1.z))<.18)continue
        faces.push([...a1,...b,...c].map(n=>Math.round(n*1000)/1000))
      }
    }
  }
  assert(faces.length>=8,'Store ceiling geometry changed')
  return {faces,source:{path,sha256:createHash('sha256').update(model).digest('hex'),terms:'LICENSING.md',count:faces.length}}
}
