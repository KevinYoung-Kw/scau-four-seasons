// SPDX-License-Identifier: MIT
// Closed material fragments. Positions here are also the support points
// of the tumbling solid; a visible corner cannot be below its own contact
// plane. Coordinates are in units of half-length, thickness and width.
const {sin,cos,min,max,PI}=Math
export const variants=6
const cache=new Map()
const lens=[
  [[-1,-.21],[.23,-.83],[.92,.52],[-.5,.71]],
  [[-.97,.28],[-.78,-.23],[.8,-.97],[.99,-.38],[.62,.62],[.19,.87]],
  [[-.89,-.71],[1,-.14],[-.01,.98]],
  [[-.99,-.4],[-.47,-.77],[.9,-.39],[.88,.01],[.36,.83],[-.12,.79]],
  [[-.98,-.16],[-.36,-.98],[.97,.2],[.44,.92],[-.3,.73]],
  [[-.83,-.86],[.81,-.3],[.95,.11],[-.6,.96]]
]
const strips=[
  [[-.97,-.74],[.74,-1],[.42,-.49],[.99,-.27],[.94,.64],[-.82,.94],[-.66,.31],[-.98,.16]],
  [[-.88,-.28],[-.73,-.92],[.37,-.6],[.97,.06],[.46,.22],[.53,.76],[-.36,.93],[-.99,.73]],
  [[-.96,-.51],[-.52,-.81],[.84,-.96],[.71,-.43],[.99,.16],[.68,.8],[-.37,.92],[-.65,.47]],
  [[-.97,-.51],[-.86,-.99],[.34,-.7],[.93,-.51],[.77,.76],[-.58,.96],[-.74,.34],[-.5,.17]],
  [[-.98,-.88],[.79,-.58],[.99,-.12],[.67,.19],[.78,.78],[-.81,.72],[-.53,.34]],
  [[-.92,-.23],[-.58,-.84],[.93,-.81],[.69,.67],[.31,.83],[-.053,.36],[-.24,.91],[-.96,.43]]
]
function build(key,id){
  const glass=key==='lens'||key==='glass'
  const metal=key==='steel',bolt=metal&&(id===1||id===4)
  const points=[],faces=[]
  function vert(x,y,z){points.push([x,y,z]);return points.length-1}
  function tri(i,j,k,shade){faces.push([i,j,k,shade])}
  function join(lo,hi,shade){
    for(let i=0;i<lo.length;i++){
      const j=(i+1)%lo.length
      tri(lo[i],hi[i],lo[j],shade)
      tri(lo[j],hi[i],hi[j],shade)
    }
  }
  function cap(ids,m,top,shade){
    for(let i=0;i<ids.length;i++){
      const a=ids[i],b=ids[(i+1)%ids.length]
      tri(m,top?b:a,top?a:b,shade)
    }
  }
  if(bolt){
    // A sheared stud with a hex head and a washer seat.
    const ring=(r,y)=>Array.from({length:6},(_,i)=>vert(r*cos(i*PI/3),y,r*sin(i*PI/3)))
    const a=ring(.46,-1),b=ring(.46,.14),c=ring(1,.14),d=ring(1,.83),e=ring(.83,1)
    cap(a,vert(0,-1,0),false,.66)
    join(a,b,.72);join(b,c,.5);join(c,d,.93);join(d,e,1.8)
    cap(e,vert(0,1,0),true,1.31)
  }else{
    const ring=(glass?lens:strips)[id]
    const fold=(x,z)=>{
      if(glass)return 0
      if(key==='carbon')return .4*x*x+.19*x*z
      if(key==='paint')return 1.15*x*x+.38*z*z
      if(key==='rubber')return .21*x*z
      return id%2?.88*max(0,x+.39)-.49*z:2.8*max(0,z-.31)+.31*x*z
    }
    const bevel=glass?.065:key==='rubber'?.16:.025
    const skin=glass?.76:key==='rubber'?.84:.54
    const layer=(scale,level)=>ring.map(([x,z])=>vert(x*scale,level+fold(x,z),z*scale))
    const lo=layer(1-bevel,-skin),rim=layer(1,skin*.41),hi=layer(1-bevel,skin)
    cap(lo,vert(0,fold(0,0)-skin,0),false,glass?.91:key==='paint'?.26:.57)
    join(lo,rim,glass?1.44:key==='carbon'?1.18:1.45)
    join(rim,hi,glass?1.95:key==='rubber'?1.03:1.91)
    cap(hi,vert(0,fold(0,0)+skin,0),true,1)
  }
  // Signed volume of a closed triangular mesh. Scale once, in the
  // particle's material frame, when assigning its mass and launch.
  let volume=0
  for(const [i,j,k] of faces){
    const [x,y,z]=points[i],[a,b,c]=points[j],[u,v,w]=points[k]
    volume+=x*(b*w-c*v)+y*(c*u-a*w)+z*(a*v-b*u)
  }
  return {points,faces,bolt,volume:volume/6}
}
export function chipSolid(key,id){
  const k=key+id
  if(!cache.has(k))cache.set(k,build(key,id))
  return cache.get(k)
}
export function chipBounds(p){
  let bottom=Infinity,top=-Infinity,r=0
  const solid=chipSolid(p.key,p.variant)
  p.support=solid.points
  for(const [u,v,w] of solid.points){
    const x=u*p.size,y=v*p.h,z=w*p.breadth
    bottom=min(bottom,y);top=max(top,y)
    r=max(r,x*x+y*y+z*z)
  }
  p.mass=max(.0000016,p.size*p.breadth*p.h*solid.volume*p.density)
  p.radius=Math.sqrt(r)
  p.flat=-bottom;p.back=top
}
// Material supports are allocated lazily for the few chips that become
// trapped between a tyre and the road. Use the same Y-X-Z orientation
// as the instance matrix, including which face has settled on the road.
export function chipPose(p,plane){
  if(!p.solid){
    const cloud=[],size=[0,0,0]
    for(const [u,v,w] of p.support){
      const x=u*p.size,y=v*p.h,z=w*p.breadth
      cloud.push(x,y,z)
      size[0]=max(size[0],2*Math.abs(x))
      size[1]=max(size[1],2*Math.abs(y))
      size[2]=max(size[2],2*Math.abs(z))
    }
    p.solid={shape:{cloud,size,radius:p.radius},r:[]}
  }
  const f=p.solid,r=f.r
  if(f.yaw!==p.yaw||f.pitch!==p.pitch||f.roll!==p.roll){
    const a=cos(p.yaw),b=sin(p.yaw),c=cos(p.pitch),d=sin(p.pitch),e=cos(p.roll),g=sin(p.roll)
    r[0]=a*e+b*d*g;r[1]=-a*g+b*d*e;r[2]=b*c
    r[3]=c*g;r[4]=c*e;r[5]=-d
    r[6]=-b*e+a*d*g;r[7]=b*g+a*d*e;r[8]=a*c
    f.yaw=p.yaw;f.pitch=p.pitch;f.roll=p.roll
  }
  f.x=p.x;f.y=p.y;f.z=p.z;f.plane=plane
  return f
}
// Local vertical of the Y-X-Z rotation used by the instance renderer.
export function chipFoot(p){
  if(p.grounded)return p.roll===0?p.flat:p.back
  const ca=cos(p.pitch)
  const a=ca*sin(p.roll)*p.size,b=ca*cos(p.roll)*p.h,c=-sin(p.pitch)*p.breadth
  let minY=Infinity
  const v=p.support
  for(let i=0;i<v.length;i++){
    const q=v[i]
    minY=min(minY,a*q[0]+b*q[1]+c*q[2])
  }
  return -minY
}
