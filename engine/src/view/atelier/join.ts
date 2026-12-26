// SPDX-License-Identifier: MIT
import {BufferGeometry,BufferAttribute,Vector3} from 'three'
import type {Cage} from './cage'
import {eyeLevel,frontOffset,ramp,softenContours} from './surface'
import {parts} from '../avatar/model'

type Rim={count:number;indices:number[]}
const seams=new WeakMap<BufferGeometry,Rim>()
function weldKey(p:ReturnType<BufferGeometry['getAttribute']>,i:number){
  return Math.round(p.getX(i)*1e5)+'/'+Math.round(p.getY(i)*1e5)+'/'+Math.round(p.getZ(i)*1e5)
}
/** Intersect the real sleeve/neck partition in the bind pose. Multiple UV
 * islands can refer to the same vertex, so weld by position. In particular
 * we must not attach a horizontal cylinder to the sloping shoulder seam. */
export function neckline(g:BufferGeometry):Rim{
  const hit=seams.get(g)
  if(hit)return hit
  const p=g.getAttribute('position'),I=g.index!
  const group=new Map<string,number>(),code=new Uint32Array(p.count)
  for(let i=0;i<p.count;i++){
    if(p.getY(i)<1.39)continue
    const q=weldKey(p,i)
    const j=group.get(q)
    if(j===undefined)group.set(q,i)
    code[i]=j??i
  }
  const lower=new Set<number>(),upper=new Set<number>()
  let count=0
  for(;count<I.count;count+=3){
    if(Math.max(p.getY(I.getX(count)),p.getY(I.getX(count+1)),p.getY(I.getX(count+2)))>=1.495)break
  }
  for(let i=0;i<I.count;i++){
    const j=I.getX(i)
    if(p.getY(j)>1.39)(i<count?lower:upper).add(code[j])
  }
  const boundary=new Set(Array.from(lower).filter(i=>upper.has(i)))
  const key=(a:number,b:number)=>a*p.count+b
  const edges=new Map<number,[number,number]>()
  for(let i=0;i<count;i+=3)for(let d=0;d<3;d++){
    const a=code[I.getX(i+d)],b=code[I.getX(i+(d+1)%3)]
    if(a!==b&&boundary.has(a)&&boundary.has(b)&&!edges.delete(key(b,a)))edges.set(key(a,b),[a,b])
  }
  const next=new Map(Array.from(edges.values()))
  const angle=(i:number)=>Math.atan2(-p.getX(i),.032-p.getZ(i))
  const start=Array.from(boundary).sort((a,b)=>Math.abs(angle(a))-Math.abs(angle(b)))[0]
  let k=start
  const indices:number[]=[]
  while(k!==undefined&&indices.length<boundary.size){
    indices.push(k)
    k=next.get(k)!
    if(k===start)break
  }
  if(indices.length<12||indices.length!==boundary.size||k!==start)throw Error('无法匹配角色的领口轮廓')
  if(angle(indices[1])<angle(indices[indices.length-1]))indices.splice(1,indices.length-1,...indices.slice(1).reverse())
  const seam={count,indices}
  seams.set(g,seam)
  return seam
}

const HEAD=parts.indexOf('head'),NECK=parts.indexOf('neck'),CHEST=parts.indexOf('thorax')
const rimSize=42,shoulderY=1.48125,neckShare=.42
// The old scan has almost the same sagittal diameter from seat to
// sternum. Recut the cloth around the spine before applying individual
// build and posture morphs. +Z is posterior. Preserve the crease below
// the glute, the arms, and the welded collar even on split UV islands.
function depthShift(x:number,y:number,z:number){
  const centre=ramp(Math.abs(x),.215,.117)
  const band=ramp(y,.716,.962)*ramp(y,1.48,1.382)
  const side=ramp(z,-.026,.091)
  const chest=ramp(y,1.041,1.305)
  const front=.295-.257*chest
  const back=.257-.033*chest
  return (.026-z)*band*centre*(front+(back-front)*side)
}

function recut(P:BufferAttribute,N:BufferAttribute){
  const n=new Vector3(),h=.0005
  for(let i=0;i<P.count;i++){
    const x=P.getX(i),y=P.getY(i),z=P.getZ(i)
    if(y<=.716||y>=1.48||Math.abs(x)>=.215)continue
    const dx=depthShift(x+h,y,z)-depthShift(x-h,y,z)
    const dy=depthShift(x,y+h,z)-depthShift(x,y-h,z)
    const dz=depthShift(x,y,z+h)-depthShift(x,y,z-h)
    // Inverse transpose of the local section, retaining authored seams.
    n.fromBufferAttribute(N,i)
    const k=n.z/(2*h+dz)
    n.set(n.x-k*dx,n.y-k*dy,n.z-k*dz).normalize()
    N.setXYZ(i,n.x,n.y,n.z)
    P.setZ(i,z+depthShift(x,y,z))
  }
}

// Continue the sternum into the throat without a ridge where the scan
// ends. The front is a shallow transverse parabola. The longitudinal
// profile flattens at the weld, where the jaw takes over. Work in metres
// and leave the lower edge of the shirt and posterior trapezius alone.
function throatBase(x:number,y:number){
  const t=Math.max(0,shoulderY-y)
  return -.0196+9.1*x*x-2.1*t*t+.0049*ramp(Math.abs(x),.012,.04)*ramp(y,1.446,1.498)
}
function frontField(x:number,z:number){
  return ramp(Math.abs(x),.056,.026)*ramp(z,.022,.002)
}

// The original body includes the underside of its own chin down to
// 1.45 m. Refit that patch to the sternum BEFORE stitching the new jaw.
// Keep the shirt opening and the full legacy player geometry untouched.
// A pool needs just one copy, independent of the number of portraits.
const fitted=['position','normal','skinIndex','skinWeight'] as const
// Only the campus student's identical, post-grip clones supply a template.
// Never retain a live owner's geometry: later tailoring changes its buffers.
const cuts=new WeakMap<BufferGeometry,{rim:Rim;attributes:BufferAttribute[]}>()
export function prepareBody(body:BufferGeometry,template?:BufferGeometry){
  const g=new BufferGeometry().setIndex(body.index)
  for(const [k,v] of Object.entries(body.attributes))g.setAttribute(k,v)
  const cut=template&&cuts.get(template)
  if(cut){
    fitted.forEach((name,i)=>g.setAttribute(name,cut.attributes[i].clone()))
    seams.set(g,{count:cut.rim.count,indices:cut.rim.indices.slice()})
    return g
  }
  const P=body.getAttribute('position').clone(),N=body.getAttribute('normal').clone()
  g.setAttribute('position',P);g.setAttribute('normal',N)
  // The original rim zig-zags across the shirt by as much as 59 mm
  // at the nape. Bring its welded copies onto one unpainted neck ring.
  const rim=neckline(body)
  const J=g.getAttribute('skinIndex').clone(),W=g.getAttribute('skinWeight').clone()
  g.setAttribute('skinIndex',J);g.setAttribute('skinWeight',W)
  const ids=new Map<string,number>()
  rim.indices.forEach((i,j)=>ids.set(weldKey(P,i),j))
  const n=new Vector3(),target=new Vector3()
  for(let i=0;i<P.count;i++){
    const x=P.getX(i),y=P.getY(i),z=P.getZ(i)
    if(y<1.418||y>1.495||Math.abs(x)>.157)continue
    const r=Math.hypot(x,z-.026)
    const at=ids.get(weldKey(P,i))
    const w=at!==undefined?1:ramp(y,1.418,1.48)*ramp(r,.161,.103)
    if(!w)continue
    const angle=Math.atan2(-x,.026-z)
    // Regularise angular spacing without turning the non-uniform rim
    // inside out. Duplicate UV islands must follow the very same arc.
    const phase=at===undefined?0:at*Math.PI*2/rim.indices.length-angle
    const theta=angle+.4*Math.atan2(Math.sin(phase),Math.cos(phase))
    const s=-Math.sin(theta),c=Math.cos(theta)
    const back=(1-c)*.5
    const extra=.34*(r-(.065+.034*back*back))
    // Keep all seam vertices between the garment (<1.480 m) and
    // collar layer (>1.482 m) displacement bands. Those vertex shaders
    // only run on the body, so a shared edge outside this gap can tear.
    const height=at!==undefined
      ?shoulderY-.00016*c+.055*(y-1.486)
      :y-.413*Math.max(0,y-1.462)*ramp(r,.178,.121)
    const width=.049+.0105*ramp(back,.08,.53)
    // Blend the side of the neck into the clavicle as well. Otherwise
    // the silhouette still changes slope in a three-quarter view.
    const side=ramp(height,1.456,1.506)*ramp(Math.abs(x),.012,.042)*ramp(z,.085,.005)
    const px=(x+(s*(width+extra)-x)*w)*(1-.207*side)
    const pz=z+(.0185+.022*back*back-(.043+extra)*c-z)*w
    const throat=frontField(px,pz)*ramp(height,1.441,1.456)
    P.setXYZ(i,px,height,pz+(throatBase(px,height)-pz)*throat)
    n.fromBufferAttribute(N,i)
    target.set(s,.145+.83*s*s+.19*back,-c).normalize()
    n.lerp(target,w).normalize()
    if(throat){
      const h=.0005
      const dx=throatBase(px+h,height)-throatBase(px-h,height)
      const dy=throatBase(px,height+h)-throatBase(px,height-h)
      n.lerp(target.set(dx,dy,-2*h).normalize(),throat).normalize()
    }
    N.setXYZ(i,n.x,n.y,n.z)
    if(y>1.445){
      const neck=at!==undefined?neckShare:ramp(height,1.445,1.527)
      J.setXYZW(i,NECK,CHEST,0,0)
      W.setXYZW(i,neck,1-neck,0,0)
    }
  }
  recut(P,N)
  seams.set(g,rim)
  if(template)cuts.set(template,{
    rim:{count:rim.count,indices:rim.indices.slice()},
    attributes:fitted.map(key=>g.getAttribute(key).clone())
  })
  return g
}

// Room footballers use a common, fixed-size collar. Only its ordered seam
// crosses the worker boundary. Never copy a live player's entire mesh.
// Keep the same precision as getComponent on the normalised source
// normals. Rounding them before blending changes the sewn edge.
export type NeckRing=Record<typeof fitted[number],Float64Array>
export function neckRing(body:BufferGeometry):NeckRing{
  const {indices}=neckline(body)
  const ring={} as NeckRing
  for(const name of fitted){
    const attr=body.getAttribute(name),size=attr.itemSize
    const values=ring[name]=new Float64Array(size*indices.length)
    for(let i=0;i<indices.length;i++)for(let j=0;j<size;j++)values[i*size+j]=attr.getComponent(indices[i],j)
  }
  return ring
}
export function fitNeck(g:BufferGeometry,c:Cage,ring:NeckRing,ratio:number,vertical:number,lift:number){
  const body=new BufferGeometry()
  for(const name of fitted)body.setAttribute(name,new BufferAttribute(ring[name],name==='position'||name==='normal'?3:4))
  seams.set(body,{count:0,indices:Array.from({length:ring.position.length/3},(_,i)=>i)})
  return attachNeck(g,c,body,ratio,vertical,lift)
}

export function attachNeck(g:BufferGeometry,c:Cage,body:BufferGeometry,ratio:number,vertical=1,lift=0,rise=0){
  const {indices:rim}=neckline(body)
  const bodyP=body.getAttribute('position'),bodyN=body.getAttribute('normal')
  const bodyJ=body.getAttribute('skinIndex'),bodyW=body.getAttribute('skinWeight')
  const size=c.tag.length,total=size+rim.length
  const p=new Float32Array(3*total),J=new Uint16Array(4*total),W=new Float32Array(4*total)
  const paint=new Float32Array(2*total),chart=new Float32Array(4*total)
  const cavity=new Float32Array(total)
  cavity.set(g.getAttribute('cavity').array)
  g.setAttribute('cavity',new BufferAttribute(cavity,1))
  paint.set(g.getAttribute('uv').array)
  chart.set(g.getAttribute('chart').array)
  const v=new Vector3(),a=new Vector3(),b=new Vector3()
  const faces=Array.from(g.index!.array)
  for(let i=0;i<size;i++){
    v.fromBufferAttribute(g.getAttribute('position'),i)
    const y=eyeLevel+lift+v.y*.001*vertical
    v.set(-v.x*.001*ratio,y,-frontOffset-(v.z+74)*.001*ratio+.074)
    v.toArray(p,i*3)
    J.set([HEAD,NECK,CHEST,0],i*4)
  }
  for(let i=0;i<rim.length;i++){
    const r=rim[i],k=size+i
    v.fromBufferAttribute(bodyP,r)
    v.y+=rise
    v.toArray(p,k*3)
    chart.set([0,-144,-96,0],4*k)
    for(let j=0;j<4;j++){
      J[k*4+j]=bodyJ.getComponent(r,j)
      W[k*4+j]=bodyW.getComponent(r,j)
    }
  }
  // The chin follows the head. The sides gradually share the rotation
  // with the same neck/chest blend as the body, even between cage tags.
  function weight(i:number,h:number){
    W[4*i]=h
    W[4*i+1]=(1-h)*neckShare
    W[4*i+2]=(1-h)*(1-neckShare)
  }
  for(let i=0;i<size;i++){
    const y=p[3*i+1]-rise,z=.023+(p[3*i+2]-.023)/Math.max(1,ratio)
    const h=Math.min(1,Math.max(0,(y-shoulderY)/(.065+.13*z)))
    weight(i,h+(1-h)*ramp(z,-.022,-.052)*ramp(y,1.488,1.526))
  }
  // Find the adjacent jaw by topology. A fixed height relative to
  // the eyes breaks on a longer chin or an unusually large head.
  const upper=new Map<number,number>()
  for(let k=0;k<c.quads.length;k++){
    const id=c.quads[k]
    if(c.tag[id]!==40)continue
    const q=k-k%4
    for(let d=1;d<=3;d+=2){
      const n=c.quads[q+(k+d)%4]
      if(c.tag[n]!==0)continue
      const here=upper.get(id)
      if(here===undefined||p[here*3+1]>p[n*3+1])upper.set(id,n)
    }
  }
  // Project onto the fitted shoulder ellipse. Arc lengths alone
  // bunch several throat strips together on this asymmetric seam.
  const fraction=rim.map((i,k)=>{
    if(!k)return 0
    const angle=Math.atan2(-bodyP.getX(i)/.064,(.0295-bodyP.getZ(i))/.054)
    return angle/(Math.PI*2)+(angle<0?1:0)
  })
  fraction.push(1)
  const top=size-rimSize
  const rows=Array.from({length:7},()=>[] as number[])
  for(let i=0;i<size;i++)if(c.tag[i]>=40)rows[c.tag[i]-40].push(i)
  const angle=(i:number)=>{
    const t=Math.atan2(-p[3*i],.007-p[3*i+2])
    return t<-.02?t+Math.PI*2:t
  }
  for(const row of rows){
    if(row.length!==rimSize)throw Error('人物颈部环线缺少连接点')
    row.sort((a,b)=>angle(a)-angle(b))
  }
  const mid=new Vector3()
  for(let j=0;j<rimSize;j++){
    const t=j/rimSize,r=fraction.findIndex(n=>n>t)-1
    const blend=(t-fraction[r])/(fraction[r+1]-fraction[r])
    b.fromBufferAttribute(bodyP,rim[r]).lerp(a.fromBufferAttribute(bodyP,rim[(r+1)%rim.length]),blend)
    b.y+=rise
    const first=rows[0][j]
    a.fromArray(p,first*3)
    const next=upper.get(first)
    if(next!==undefined){
      const jaw=v.fromArray(p,next*3)
      a.x+=.65*(jaw.x*.975-a.x)
      a.z+=.65*(jaw.z+.048*(.024-jaw.z)-a.z)
      // A broad neck beneath a small head can project outside the
      // mastoid. Keep the first strip inside that turning contour.
      const inset=ramp(a.z,-.002,.024)*ramp(Math.abs(jaw.x),.014,.026)
      a.x+=inset*Math.sign(a.x)*Math.min(0,Math.abs(jaw.x)*.948-Math.abs(a.x))
      a.y=Math.min(a.y,jaw.y-.0048)
      a.toArray(p,3*first)
      // Correct the rotation after changing height. A lowered ring must
      // never lead the jaw above it when turning a large head.
      const drop=(jaw.y-a.y)/Math.max(.02,jaw.y-b.y)
      weight(first,W[4*next]*(1-.36*drop))
    }
    // A narrow quadratic arc joins jaw to trapezius. A very short
    // throat needs room to compress when nodding: tuck the middle
    // inward by up to 8 mm and leave more room between its rings.
    mid.fromArray(p,rows[2][j]*3)
    // Let the nape travel forwards from the yoke towards the ear.
    // The front curve is shallower to keep the throat below the jaw.
    const rear=ramp(mid.z,-.012,.064)
    mid.x*=.728
    mid.z=.018+(mid.z-.026)*(.82-.225*rear)
    const height=a.y-b.y,short=ramp(height,.057,.024)
    mid.lerp(v.lerpVectors(a,b,.5),short)
    mid.z+=short*.016
    // Use the same tangent on either side of the front weld. The
    // quadratic used for the nape would pinch short throats above this
    // point. A cubic eases out under the jaw, with no forward overshoot.
    const throat=ramp(Math.abs(b.x),.042,.016)*ramp(b.z,.014,-.006)
    const arc=Math.max(0,b.z-a.z)
    const tangent=Math.min(arc*2.5,.86*height)
    // A short throat has less travel for a nod. Fade head rotation
    // earlier along those strips, keeping the jaw and seam weights fixed.
    const slack=ramp(height,.03,.014)
    for(let i=1;i<=6;i++){
      const k=rows[i][j],t=i/7,f=1-t
      v.copy(a).multiplyScalar(f*f).addScaledVector(mid,2*t*f).addScaledVector(b,t*t)
      v.y=a.y*f+b.y*t+height*t*f*(1-2*t)*short*.28
      if(throat){
        const z=b.z+(a.z-b.z)*f*f*(1+2*t)+tangent*t*f*f
        v.z+=(z-v.z)*throat
      }
      v.toArray(p,3*k)
      weight(k,f*(1+.36*t-slack*throat*t*.64)*W[4*first])
    }
  }
  // Rim winds in +X toward anatomical right in author space, upper edge
  // direction runs from j+1 back to j. Zipper different vertex counts.
  for(let j=0,k=0;j<rimSize||k<rim.length;){
    const v0=top+j%rimSize,v1=size+k%rim.length
    if(j<rimSize&&(k===rim.length||(j+1)/rimSize<=fraction[k+1])){
      faces.push(v0,v1,top+(++j)%rimSize)
    }else faces.push(v0,v1,size+(++k)%rim.length)
  }
  for(let i=0;i<g.morphAttributes.position!.length;i++){
    const delta=g.morphAttributes.position![i],transformed=new Float32Array(3*total)
    for(let j=0;j<size;j++){
      transformed[j*3]=-delta.getX(j)*ratio*.001
      transformed[j*3+1]=delta.getY(j)*vertical*.001
      transformed[j*3+2]=-delta.getZ(j)*ratio*.001
    }
    // Opening the mouth lowers the jaw by about 4 mm. Carry that
    // delta down its own throat strip and fade it to zero at the shirt.
    for(let j=0;j<rimSize;j++){
      const jaw=upper.get(rows[0][j])
      if(jaw===undefined)continue
      v.fromArray(transformed,jaw*3)
      if(v.lengthSq()===0)continue
      for(let k=0;k<rows.length;k++){
        a.copy(v).multiplyScalar(1-k/rows.length).toArray(transformed,rows[k][j]*3)
      }
    }
    g.morphAttributes.position![i]=new BufferAttribute(transformed,3)
  }
  g.setIndex(faces)
  g.setAttribute('position',new BufferAttribute(p,3))
  g.setAttribute('chart',new BufferAttribute(chart,4))
  g.setAttribute('uv',new BufferAttribute(paint,2))
  g.setAttribute('skinIndex',new BufferAttribute(J,4))
  g.setAttribute('skinWeight',new BufferAttribute(W,4))
  g.deleteAttribute('normal')
  g.computeVertexNormals()
  softenContours(g,true)
  // The sharp normals of the open lash line must not remain as a
  // painted crease in a closed lid. Bake the light response once per
  // head, in the same space as the final skinned expression.
  const closed=g.getAttribute('position').clone(),shift=g.morphAttributes.position![0]
  const patch=new BufferGeometry()
  for(let i=0;i<size;i++)if(shift.getY(i)||shift.getZ(i)){
    closed.setXYZ(i,p[3*i],p[3*i+1]+shift.getY(i),p[3*i+2]+shift.getZ(i))
  }
  patch.setAttribute('position',closed)
  patch.setIndex(g.index!)
  patch.computeVertexNormals()
  const offset=new BufferAttribute(new Float32Array(3*total),3)
  const steady=new BufferAttribute(new Float32Array(3*total),3)
  const open=g.getAttribute('normal'),sealed=patch.getAttribute('normal')
  for(let i=0;i<size;i++){
    if(chart[4*i+3]!==0||(!shift.getY(i)&&!shift.getZ(i)))continue
    v.fromBufferAttribute(sealed,i)
    a.fromBufferAttribute(open,i)
    if(v.z>-.02)continue
    v.sub(a).multiplyScalar(.84)
    offset.setXYZ(i,v.x,v.y,v.z)
  }
  patch.dispose()
  g.morphAttributes.normal=[offset,steady,steady]
  for(let i=0;i<rim.length;i++){
    v.fromBufferAttribute(bodyN,rim[i])
    g.getAttribute('normal').setXYZ(size+i,v.x,v.y,v.z)
  }
  for(let j=0;j<rimSize;j++){
    const t=j/rimSize,r=fraction.findIndex(n=>n>t)-1
    const blend=(t-fraction[r])/(fraction[r+1]-fraction[r])
    b.fromBufferAttribute(bodyN,rim[r]).lerp(a.fromBufferAttribute(bodyN,rim[(r+1)%rim.length]),blend).normalize()
    const normals=g.getAttribute('normal')
    for(let i=0;i<=4;i++){
      const k=rows[6-i][j]
      v.fromBufferAttribute(normals,k).lerp(b,[.91,.68,.46,.24,.07][i]).normalize()
      normals.setXYZ(k,v.x,v.y,v.z)
    }
  }
  return g
}
