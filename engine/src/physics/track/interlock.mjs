// SPDX-License-Identifier: MIT
// Fine contact with the material that remains on the car. Only the
// unsupported sheet may crease in this pass. Each detached cell keeps its
// fixed-step pose, its dimensions and its spin. No render-time feedback.
import {supports,gap} from './envelope.mjs'
import {againstWheel} from './owner.mjs'
import {base,local} from './loads.mjs'
const {min,max,abs}=Math
function material(frame,f,cell,p,list,tyres){
  if(!cell||!f?.r)return
  const {x,y,z}=local(frame,f),[u,v,w]=cell.size,r=f.r,b=frame.r
  const radius=cell.radius??=.5*Math.hypot(u,v,w)
  if(abs(x)-radius>p.width+.23||z-radius>p.tail+.24||z+radius< -p.nose-.24||
    y-radius>(p.height??1.51)+.14||y+radius< (p.bottom??-.17))return
  // Q = transpose(R_body) * R_fragment. Both rotations are orthonormal.
  const m=[]
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)
    m.push(b[i]*r[j]+b[i+3]*r[j+3]+b[i+6]*r[j+6])
  const half=i=>.5*(abs(m[i])*u+abs(m[i+1])*v+abs(m[i+2])*w)+.009
  const dx=half(0),dy=half(3),dz=half(6)
  const planes=[]
  for(const {x:i,y:j,z:k,h} of supports(cell)){
    const a=m[0]*i+m[1]*j+m[2]*k,l=m[3]*i+m[4]*j+m[5]*k,c=m[6]*i+m[7]*j+m[8]*k
    planes.push({a,b:l,c,h:h+.004+a*x+l*y+c*z})
  }
  // A finite set of material normals overestimates a sloping lens by
  // several centimetres. Include the actual contact tangent at a hub:
  // the liner can now stay between the loose part and the tyre.
  if(tyres){
    const pose={x,y,z,r:m},hit={}
    for(const w of tyres)if(againstWheel(pose,cell,[w],.106,hit)){
      const {a,b,c}=hit
      const d=-a*x-b*y-c*z
      planes.push({a:-a,b:-b,c:-c,h:.003+d-gap(pose,cell,a,b,c,d)})
    }
  }
  list.push({x0:x-dx,x1:x+dx,y0:y-dy,y1:y+dy,z0:z-dz,z1:z+dz,planes,first:0})
}

const unit=[1,0,0,0,1,0,0,0,1]
const wingReach={width:.92,nose:.92,tail:.92,height:.92,bottom:-.92}
// Detached wings have their own world centre and no chassis rotation.
export function fittingContacts(car,center,tyres){
  const frame=center?{x:center.x,y:center.y,z:center.z,r:unit}:base(car)
  const list=[],bounds=center?wingReach:car.p
  const sources=[car.joints]
  for(const body of car.nearby??[])if(body.fittings)sources.push(body.fittings)
  for(const source of sources)for(const j of source){
    if(!j.failed||j.spec.material==='laminate')continue
    if(j.cohesion){
      for(const f of j.cohesion.bodies)material(frame,f,f.shape,bounds,list,tyres)
    }else if(j.pieces){
      for(const [i,q] of j.pieces.entries())material(frame,q,j.spec.cells[i],bounds,list,tyres)
    }else if(j.body)material(frame,j.body,j.spec,bounds,list,tyres)
  }
  return list
}

// Build a narrow band on the current pose, including triangles spanning a
// joint. Updating the welded vertex ring keeps UV and normal seams closed.
export function patchBand(surface,p,list){
  if(!list.length)return
  const id=surface.index
  const band=[]
  for(let from=0;from<id.length;from+=144){
    const end=min(id.length,from+144)
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,z0=Infinity,z1=-Infinity
    for(let j=from;j<end;j++){
      const k=id[j]*3,x=p[k],y=p[k+1],z=p[k+2]
      x0=min(x0,x);x1=max(x1,x);y0=min(y0,y);y1=max(y1,y);z0=min(z0,z);z1=max(z1,z)
    }
    for(const q of list){
      if(q.x0>x1+.04||q.x1<x0-.04||q.y0>y1+.04||q.y1<y0-.04||q.z0>z1+.04||q.z1<z0-.04)continue
      for(let t=from;t<end;t+=3){
        const a=3*id[t],b=3*id[t+1],c=3*id[t+2]
        if(min(p[a],p[b],p[c])>q.x1+.036||max(p[a],p[b],p[c])<q.x0-.036||
           min(p[a+1],p[b+1],p[c+1])>q.y1+.036||max(p[a+1],p[b+1],p[c+1])<q.y0-.036||
           min(p[a+2],p[b+2],p[c+2])>q.z1+.036||max(p[a+2],p[b+2],p[c+2])<q.z0-.036)continue
        band.push(t,q)
      }
    }
  }
  return band
}

export function press(surface,p,band,finish=false){
  const id=surface.index
  let changed=0
  next:for(let j=0;j<band.length;j+=2){
    const t=band[j],q=band[j+1],i=id[t]*3,l=id[t+1]*3,k=id[t+2]*3
    const mode=finish?0:surface.backing||0
    const roof=mode===2||mode===3&&min(p[i+1],p[l+1],p[k+1])>.52
    const lower=mode===5||mode===4&&max(p[i+1],p[l+1],p[k+1])<.54
    const axis=roof?2:lower?-Math.sign(p[i+2]+p[l+2]+p[k+2]):mode>=3?0:mode
    let cost=Infinity,best=-1,index=q.first
    for(let m=0;m<q.planes.length;m++){
      const {a,b,c,h}=q.planes[index]
      const u=max(0,h-a*p[i]-b*p[i+1]-c*p[i+2])
      const v=max(0,h-a*p[l]-b*p[l+1]-c*p[l+2])
      const w=max(0,h-a*p[k]-b*p[k+1]-c*p[k+2])
      const e=u*u+v*v+w*w
      if(e<1e-12){q.first=index;continue next}
      const dot=axis===2?b:c*axis
      if(!axis){
        if(e<cost){cost=e;best=index}
      }else if(dot>.15&&e<cost*dot*dot){cost=e/(dot*dot);best=index}
      if(++index===q.planes.length)index=0
    }
    if(best<0)continue
    const {a,b,c,h}=q.planes[best]
    q.first=best
    for(let r=t;r<t+3;r++){
      const f=3*id[r],d=h-a*p[f]-b*p[f+1]-c*p[f+2]
      if(d<=0)continue
      if(axis===2)surface.move(p,id[r],0,min(.042,d/b),0)
      else if(axis)surface.move(p,id[r],0,0,axis*min(.059,d/(axis*c)))
      else surface.move(p,id[r],d*a,d*b,d*c)
    }
    changed++
  }
  return changed
}
