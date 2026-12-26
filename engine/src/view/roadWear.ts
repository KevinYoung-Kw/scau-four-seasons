// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Way} from '../content/roads'

// Project subtle differences in road wear, not markings or new paths.
// Only existing asphalt samples these channels. The colour grammar in
// groundPaint rejects built surfaces, trim and pedestrian-only segments.
const span=96
const vehicleWays=new Set(['service','living_street','residential','unclassified','tertiary','secondary','primary'])
type Segment={x:number;z:number;dx:number;dz:number;radius:number;inverse:number}

export class RoadWear{
  readonly uniforms
  private centre=new T.Vector2(Infinity,Infinity)
  private spans:Segment[]=[]
  private bytes:Uint8Array
  private size:number
  constructor(ways:readonly Way[],compact:boolean){
    for(const [,,width,kind,points] of ways){
      if(!vehicleWays.has(kind)||width<3||width>16)continue
      for(let i=1;i<points.length;i++){
        const [x,z]=points[i-1],dx=points[i][0]-x,dz=points[i][1]-z
        const length=dx*dx+dz*dz
        if(length>.0001)this.spans.push({x,z,dx,dz,radius:width*.5,inverse:1/length})
      }
    }
    const n=this.size=this.spans.length?(compact?192:288):1
    const map=new T.DataTexture(this.bytes=new Uint8Array(n*n*2),n,n,T.RGFormat)
    map.name='Road wear · running surface and shoulder'
    map.magFilter=map.minFilter=T.LinearFilter
    this.uniforms={roadWear:{value:map},wearOrigin:{value:this.centre},wearSpan:{value:span}}
    if(!this.spans.length){
      this.centre.set(0,0)
      map.needsUpdate=true
    }
  }
  update(eye:T.Vector3){
    const c=this.centre
    if(!this.spans.length||Math.abs(eye.x-c.x)<9&&Math.abs(eye.z-c.y)<9)return
    // Recentring by an integer texel count keeps the same values under
    // a moving camera. New texels appear only outside the visible fade.
    const n=this.size,b=this.bytes,density=n/span
    const x1=Math.round(eye.x/16)*16,z1=Math.round(eye.z/16)*16
    const sx=(x1-c.x)*density,sz=(z1-c.y)*density
    c.set(x1,z1)
    const x0=c.x*density-n*.5+.5,z0=c.y*density-n*.5+.5
    // The quantised road field is static. Shift the unchanged rectangle
    // in place and draw just the exposed edges. Move rows in source order
    // so a diagonal move never reads a row already overwritten.
    const keep=Math.abs(sx)<n&&Math.abs(sz)<n
    const first=keep?Math.max(0,-sz):0,last=keep?Math.min(n,n-sz):0
    const left=Math.max(0,-sx),right=Math.min(n,n-sx)
    if(keep){
      if(sx===0){
        b.copyWithin(2*first*n,2*(first+sz)*n,2*(last+sz)*n)
      }else{
        for(let j=first;j<last;j++){
          const row=(sz<0?last-1-(j-first):j)*n
          const source=row+sz*n+sx
          b.copyWithin(2*(row+left),2*(source+left),2*(source+right))
          b.fill(0,2*row,2*(row+left))
          b.fill(0,2*(row+right),2*(row+n))
        }
      }
      b.fill(0,0,2*first*n);b.fill(0,2*last*n)
    }else b.fill(0)
    for(const s of this.spans){
      const {x,z,dx,dz,radius,inverse}=s,margin=radius+1.5
      const ax=Math.max(0,Math.ceil((Math.min(x,x+dx)-margin)*density-x0))
      const bx=Math.min(n-1,Math.floor((Math.max(x,x+dx)+margin)*density-x0))
      if(ax>bx)continue
      const az=Math.max(0,Math.ceil((Math.min(z,z+dz)-margin)*density-z0))
      const bz=Math.min(n-1,Math.floor((Math.max(z,z+dz)+margin)*density-z0))
      if(az>bz)continue
      // A broad shared carriageway has a pair of polished strips in
      // each direction. On narrow service roads the two uses overlap.
      const wide=radius>3,centre=wide?radius*.47:0
      const track=wide?.82:radius*.42
      if(az>=first&&bz<last&&ax>=left&&bx<right)continue
      for(let j=az;j<=bz;j++){
        const shared=j>=first&&j<last
        const start=shared&&sx>=0?Math.max(ax,right):ax
        const end=shared&&sx<0?Math.min(bx,left-1):bx
        const v=(z0+j)/density-z
        for(let i=start;i<=end;i++){
          const u=(x0+i)/density-x
          const q=(u*dx+v*dz)*inverse,t=Math.min(1,Math.max(0,q))
          const a=u-dx*t,h=v-dz*t
          const lateral=Math.sqrt(a*a+h*h)
          const edge=radius-lateral
          if(edge< -1.5)continue
          const k=2*(j*n+i)
          // Take the union before deriving a shoulder, so dirt cannot
          // run across the middle of a crossing or a junction.
          b[k+1]=Math.max(b[k+1],Math.min(255,Math.round((edge+1.5)*85)))
          const ends=(q-t)**2/inverse
          if(ends>1.69||edge<.03)continue
          const delta=(Math.abs(lateral-centre)-track)/.82
          const wear=Math.max(0,1-delta*delta)*(1-ends/1.69)
          b[k]=Math.max(b[k],Math.round(255*wear))
        }
      }
    }
    this.uniforms.roadWear.value.needsUpdate=true
  }
}
