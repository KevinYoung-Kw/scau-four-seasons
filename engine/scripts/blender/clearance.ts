// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gunzipSync} from 'node:zlib'
import {Mesh,MeshBasicMaterial,Vector3,type Object3D} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import type {Entity} from '../../src/content/schema'
import {attachStand,foldStand,SIDE_STAND_ANGLE} from '../../src/view/vehicle'

type Spec=NonNullable<Entity['ride']>
type Profile=NonNullable<Spec['clearance']>
type Rig=Pick<Spec,'deck'|'wheelRadius'|'rearHub'|'seat'|'stand'>

/** Measure the lower half of an upright, moving vehicle. Include a whole
 * triangle in every band it touches. This deliberately overestimates width
 * at seams. Spinning a rear tyre around X cannot increase its half-width. */
export async function clearance(raw:ArrayBuffer,rig:Rig):Promise<Profile>{
  const loader=new GLTFLoader().register(()=>({name:'WS_clearance',loadMaterial:async()=>new MeshBasicMaterial()}))
  return measureClearance((await loader.parseAsync(raw,'')).scene,rig)
}

/** Measure a freshly built procedural rig in the same frame as a loaded GLB. */
export function measureClearance(scene:Object3D,rig:Rig):Profile{
  if(rig.stand){
    attachStand(scene,rig.stand)
    scene.getObjectByName('CentreStand')!.rotation.x=rig.stand.angle
  }
  const leg=scene.getObjectByName('SideStand'),crank=scene.getObjectByName('Crank')
  if(leg)foldStand(leg,SIDE_STAND_ANGLE)
  scene.updateMatrixWorld()
  const axle=rig.rearHub![2],r=rig.wheelRadius
  const mm=(x:number)=>Math.ceil(x*1000)/1000
  // Tiny scooter wheels end well below the narrow steering column.
  // Never give the whole lower column handlebar width at kerb height.
  const below=mm(Math.min(rig.seat[1]*.85,Math.max(3.2*r,rig.deck?.52:0)))
  const bands:Profile['bands']=[0,mm(axle-.80*r),mm(axle+.32*r)].map(z=>[z,0])
  const point=new Vector3()
  let front=0
  scene.traverse(o=>{
    if(!(o instanceof Mesh))return
    const g=o.geometry,attr=g.getAttribute('position')
    const index=g.index,count=index?.count??attr.count
    const rear=o.name==='RearWheel'||o.userData.ws_part==='rear'
    for(let i=0;i<count;i+=3){
      let from=Infinity,to=-Infinity,bottom=Infinity,width=0
      for(let k=i;k<i+3;k++){
        point.fromBufferAttribute(attr,index?index.getX(k):k).applyMatrix4(o.matrixWorld)
        from=Math.min(from,point.z);to=Math.max(to,point.z)
        bottom=Math.min(bottom,point.y);width=Math.max(width,Math.abs(point.x))
      }
      if(crank&&(o===crank||o.parent===crank)){
        // Include the entire circular sweep, also for level platforms.
        const radius=o===crank?Math.max(...[0,1,2].map(j=>{
          point.fromBufferAttribute(attr,index?index.getX(i+j):i+j)
          return Math.hypot(point.y,point.z)
        })):Math.hypot(o.position.y,o.position.z)+Math.max(Math.abs(from-o.position.z-crank.position.z),Math.abs(to-o.position.z-crank.position.z))
        from=crank.position.z-radius;to=crank.position.z+radius
        bottom=Math.min(bottom,crank.position.y-radius)
      }
      if(bottom>below)continue
      if(from<=bands[0][0])front=Math.max(front,width)
      bands.forEach((band,j)=>{
        if(rear||to>=band[0]&&from<=(bands[j+1]?.[0]??Infinity))band[1]=Math.max(band[1],width)
      })
    }
  })
  for(const band of bands)band[1]=mm(band[1]+.009)
  // A wider fork or forward-swinging pedal must survive export even
  // when narrower rear bands would miss it. Keep the same seam allowance.
  const frontHalfWidth=Math.max(mm(front+.009),...bands.map(([,half])=>half))
  return {below,bands,frontHalfWidth}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const file='content/vehicles/parking.json'
  const data=JSON.parse(readFileSync(file,'utf8')),write=process.argv.includes('--write')
  for(const entry of data.vehicles){
    const rig=JSON.parse(readFileSync('content/vehicles/'+entry.asset+'.json','utf8'))
    const raw=Uint8Array.from(gunzipSync(readFileSync('public/models/'+entry.asset+'.glb.gz'))).buffer
    const profile=await clearance(raw,rig)
    if(write)entry.clearance=profile
    else assert.deepEqual(entry.clearance,profile,entry.asset+' clearance differs from GLB')
    console.log(entry.asset,JSON.stringify(profile))
  }
  if(write){
    const rows=data.vehicles.map((item:unknown)=>'    '+JSON.stringify(item)).join(',\n')
    writeFileSync(file,'{\n  "vehicles":[\n'+rows+'\n  ],\n  "parking":'+JSON.stringify(data.parking)+',\n  "noRide":'+JSON.stringify(data.noRide)+'\n}\n')
  }
}
