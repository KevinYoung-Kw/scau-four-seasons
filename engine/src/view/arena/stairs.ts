// SPDX-License-Identifier: MIT
import * as T from 'three'

type Position=T.BufferAttribute|T.InterleavedBufferAttribute
type Step={i:number;x:number;end:number;y:number;z:number;back:number}

/** The foyer exporter emits a box as six unshared quads. Identify complete
 * boxes by their dimensions and corners, never by the order of the flights. */
function boxes(p:Position,scale:number,trim:boolean){
  const steps:Step[]=[]
  for(let i=0;i+23<p.count;i++){
    const x=p.getX(i),end=p.getX(i+2),width=(end-x)*scale
    if(width<2.25||width>2.29)continue
    const z=p.getZ(i),back=p.getZ(i+2),base=p.getY(i),y=p.getY(i+4)
    if(Math.abs((back-z)*scale-(trim?.04:.32))>.004||Math.abs((y-base)*scale-(trim?.025:.246))>.004)continue
    let j=i
    for(;j<i+24;j++){
      if(p.getX(j)!==x&&p.getX(j)!==end||p.getY(j)!==base&&p.getY(j)!==y||
        p.getZ(j)!==z&&p.getZ(j)!==back)break
    }
    if(j===i+24){steps.push({i,x,end,y,z,back});i+=23}
  }
  return steps
}

/** The return stringer and the rising one share a vertical edge. Cut the
 * bottom corner of the upper panel back to the intersection of the slopes.
 * Both original outer edges, triangle IDs and flat normals survive. */
function mitres(wall:Position,metal:Position,scale:number){
  const sides=(p:Position,up:number)=>{
    const list:number[]=[]
    for(let i=0;i+3<p.count;i++){
      if(p.getX(i)!==p.getX(i+1)||p.getX(i)!==p.getX(i+2)||p.getX(i)!==p.getX(i+3)||
        p.getZ(i)!==p.getZ(i+3)||p.getZ(i+1)!==p.getZ(i+2))continue
      if(Math.abs((p.getZ(i+1)-p.getZ(i))*scale-3.93)<.01&&
        Math.abs((p.getY(i+1)-p.getY(i))*scale*up-2.41)<.01)list.push(i)
    }
    return list
  }
  const lower=sides(metal,1),cuts=[]
  for(const i of sides(wall,-1)){
    const j=lower.find(k=>wall.getX(i)===metal.getX(k)&&wall.getZ(i)===metal.getZ(k)&&
      wall.getZ(i+1)===metal.getZ(k+1)&&wall.getY(i+1)===metal.getY(k+1)&&wall.getY(i+2)===metal.getY(k+2))
    if(j===undefined)continue
    const gap=wall.getY(i)-metal.getY(j+3),overlap=wall.getY(i+2)-wall.getY(i+1)
    if(gap<=0||overlap<=0)continue
    const t=gap/(gap+overlap)
    cuts.push({i:i+1,y:T.MathUtils.lerp(wall.getY(i),wall.getY(i+1),t),z:T.MathUtils.lerp(wall.getZ(i),wall.getZ(i+1),t)})
  }
  return cuts
}

/** Fit the two switchbacks once, before partitioning. Leave the source
 * geometry and instance index alone. A re-export with different topology
 * or already separated trim must not inherit the old adjustment. */
export function foyerStairs(root:T.Object3D){
  const foyer=root.getObjectByName('foyer')
  if(!foyer)return
  const find=(name:string)=>foyer.children.find((o):o is T.Mesh=>
    o instanceof T.Mesh&&!(o instanceof T.InstancedMesh)&&o.material.name===name)
  const trim=find('gym-metal'),stone=find('gym-wall')
  if(!trim||!stone||!trim.matrix.equals(stone.matrix))return
  const scale=trim.getWorldScale(new T.Vector3()).x
  const p=trim.geometry.getAttribute('position'),s=stone.geometry.getAttribute('position')
  const steps=boxes(s,scale,false),edges=boxes(p,scale,true),cuts=mitres(s,p,scale)
  const fittings=[]
  for(const edge of edges){
    const step=steps.find(t=>t.x===edge.x&&t.end===edge.end&&t.y===edge.y)
    if(!step)continue
    const neighbour=steps.find(t=>t.x===step.x&&Math.abs(Math.abs(t.z-step.z)*scale-.317)<.005)
    if(!neighbour)continue
    // A run which climbs toward +Z has its exposed lip at the -Z edge.
    const rising=(neighbour.z-step.z)*(neighbour.y-step.y)>0
    const dz=rising?step.z-edge.z-.006/scale:step.back-edge.back+.006/scale
    fittings.push({edge,dz})
  }
  if(fittings.length!==48||cuts.length!==2)return
  const a=trim.geometry=trim.geometry.clone(),b=stone.geometry=stone.geometry.clone()
  const metal=a.getAttribute('position'),wall=b.getAttribute('position')
  for(const {edge,dz} of fittings)for(let j=edge.i;j<edge.i+24;j++){
    const dx=(p.getX(j)===edge.x?.008:-.008)/scale
    metal.setXYZ(j,p.getX(j)+dx,p.getY(j)+.006/scale,p.getZ(j)+dz)
  }
  for(const {i,y,z} of cuts)wall.setXYZ(i,s.getX(i),y,z)
  return {treads:fittings.length,sides:cuts.length}
}
