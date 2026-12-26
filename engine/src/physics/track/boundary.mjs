// SPDX-License-Identifier: MIT
// Plan view in metres, yaw turns +s towards +x. Face normals point into
// free space. An isolated segment can also be a one-sided retaining wall.
const {sin,cos,hypot,abs}=Math
export function barrier(x,s,nx,ns,length,top=Infinity){
  const l=hypot(nx,ns)
  if(![x,s,nx,ns,length].every(Number.isFinite)||l<1e-9||length<=0||
    !(Number.isFinite(top)||top===Infinity)||top<=0)throw Error('无效墙面')
  return {x,s,nx:nx/l,ns:ns/l,half:length/2,top}
}

// Keep the four faces of a thin box together, even for arbitrarily wide
// objects. Intersect their half spaces only with those of the SAME box.
export function box(x,s,width,depth,yaw=0,top=Infinity){
  const c=cos(yaw),d=sin(yaw)
  const solid={x,s,width,depth,yaw,top}
  function side(nx,ns,thickness,length,ends=false){
    return {...barrier(x+nx*thickness/2,s+ns*thickness/2,nx,ns,length,top),solid,ends}
  }
  return [side(-d,-c,depth,width,true),side(d,c,depth,width,true),
    side(-c,d,width,depth),side(c,-d,width,depth)]
}

export function scene(walls=[],height=()=>0){
  if(!Array.isArray(walls)||typeof height!=='function')throw Error('场景需要碰撞面和地面采样器')
  const groups=new Map()
  for(const w of walls){
    if(!w||![w.x,w.s,w.nx,w.ns,w.half].every(Number.isFinite)||w.half<=0||
      abs(hypot(w.nx,w.ns)-1)>.00001||w.top!=null&&!(w.top>0))throw Error('碰撞面需要单位法向量')
    if(w.solid)groups.set(w.solid,(groups.get(w.solid)||0)+1)
  }
  if(Array.from(groups.values()).some(n=>n!==4))throw Error('箱体碰撞面不完整')
  return {walls,height}
}
