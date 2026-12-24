// SPDX-License-Identifier: MIT
import type {ContactPage,SurfaceData} from '../content/surface'
import type {Entity} from '../content/schema'

// The one metre road lattice predates some signed contact layers. Intersect
// solid walls with a knee-height plane above each candidate cell, in the
// actual street or bridge frame. A ground footprint would close archways
// and an absolute height would miss a retaining wall halfway up a slope.
const reach=.52 // half a street cell plus centimetre contact quantisation
const knee=.48  // above a walking step, below a waist-high guard wall

function crosses(v:Float32Array,i:number,x:number,y:number,z:number){
  let ax=0,az=0,found=false
  for(let a=i;a<i+9;a+=3){
    const b=a===i+6?i:a+3
    if((v[a+1]<y)===(v[b+1]<y))continue
    const t=(y-v[a+1])/(v[b+1]-v[a+1])
    const u=v[a]+(v[b]-v[a])*t,w=v[a+2]+(v[b+2]-v[a+2])*t
    if(!found){ax=u;az=w;found=true;continue}
    const dx=u-ax,dz=w-az,m=dx*dx+dz*dz
    const f=m?Math.min(1,Math.max(0,((x-ax)*dx+(z-az)*dz)/m)):0
    return (x-ax-f*dx)**2+(z-az-f*dz)**2<=reach*reach
  }
  return false
}

export class StreetWalls{
  private seen=new Set<number>()
  private groves=new Set<number>()
  private scanned=new WeakSet<ContactPage>()
  constructor(private data:SurfaceData,private close:(k:number)=>void,private blockWalk:(k:number)=>void){}
  inspect(x:number,z:number){
    const tile=this.data.cell(x,z)
    if(this.seen.has(tile))return
    this.seen.add(tile)
    // A wall may be on the far side of a tile seam. Scan neighbouring
    // references once per archive. No physics paging during a map preview.
    for(let u=-1;u<=1;u++)for(let v=-1;v<=1;v++){
      const key=tile+u*65536+v,rows=this.data.pages.get(key)
      if(!this.groves.has(key)){
        this.groves.add(key)
        const s=this.data,g=s.roads!,a=s.trees
        for(const i of s.forest.get(key)??[]){
          const radius=Math.min(.32,Math.max(.067,a[i+3]*.045))+.58
          for(let x=Math.ceil(a[i]-radius);x<=a[i]+radius;x++)for(let z=Math.ceil(a[i+2]-radius);z<=a[i+2]+radius;z++){
            if((x-a[i])**2+(z-a[i+2])**2>radius*radius)continue
            const k=g.cell(x,z)
            if(k<0||!(g.cost[k]&63))continue
            const y=g.upper(x,z)??s.roadHeight(x,z)
            if(a[i+1]<y+1.74&&a[i+1]+a[i+4]*.69>y+.24)this.blockWalk(k)
          }
        }
      }
      if(!rows)continue
      for(const row of rows)if(row.layer&&!this.scanned.has(row)){
        this.scanned.add(row)
        if(row.support)this.raised(this.data.triangles(row))
        else this.project(this.data.triangles(row))
      }
    }
  }
  // The street lattice may run below a more recent stair landing. Leave
  // the climb to its approach instead of cutting sideways through the lip.
  private raised(v:Float32Array){
    const s=this.data,g=s.roads!
    for(let i=0;i<v.length;i+=9){
      const ax=v[i],az=v[i+2],bx=v[i+3],bz=v[i+5],cx=v[i+6],cz=v[i+8]
      const area=(bx-ax)*(cz-az)-(cx-ax)*(bz-az)
      if(Math.abs(area)<1e-7)continue
      const x0=Math.ceil(Math.min(ax,bx,cx)),x1=Math.max(ax,bx,cx)
      const z0=Math.ceil(Math.min(az,bz,cz)),z1=Math.max(az,bz,cz)
      for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
        const k=g.cell(x,z)
        if(k<0||!(g.cost[k]&63))continue
        const u=((x-ax)*(cz-az)-(z-az)*(cx-ax))/area
        const t=((z-az)*(bx-ax)-(x-ax)*(bz-az))/area
        if(u<0||t<0||t+u>1)continue
        const height=(1-u-t)*v[i+1]+u*v[i+4]+t*v[i+7]-(g.upper(x,z)??s.roadHeight(x,z))
        if(height>.235&&height<1.76)this.blockWalk(k)
      }
    }
  }
  private project(v:Float32Array){
    const s=this.data,g=s.roads!
    for(let i=0;i<v.length;i+=9){
      const ay=v[i+1],by=v[i+4],cy=v[i+7],lo=Math.min(ay,by,cy),hi=Math.max(ay,by,cy)
      if(hi-lo<.55)continue // ignore trims and individual stair risers
      const ax=v[i],az=v[i+2],bx=v[i+3],bz=v[i+5],cx=v[i+6],cz=v[i+8]
      const nx=(by-ay)*(cz-az)-(bz-az)*(cy-ay)
      const ny=(bz-az)*(cx-ax)-(bx-ax)*(cz-az)
      const nz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
      if(ny*ny>.25*(nx*nx+nz*nz))continue // at least 2:1 rise
      const x0=Math.ceil(Math.min(ax,bx,cx)-reach),x1=Math.max(ax,bx,cx)+reach
      // A signed narrow walkway may sit half a cell off the lattice.
      const shifted=g.nearDeck(ax,az)||g.nearDeck(bx,bz)||g.nearDeck(cx,cz)
      const margin=shifted?reach+.5:reach
      const z0=Math.ceil(Math.min(az,bz,cz)-margin),z1=Math.max(az,bz,cz)+margin
      for(let x=x0;x<=x1;x++)for(let j=z0;j<=z1;j++){
        const k=g.cell(x,j)
        if(k<0||!(g.cost[k]&63))continue
        const z=shifted?g.sampleZ(k):j
        const y=(g.upper(x,z)??s.roadHeight(x,z))+knee
        if(y>lo&&y<=hi&&crosses(v,i,x,y,z)){this.close(k);continue}
        // An inclined stair stringer can clear the knee and still cut
        // straight through a walker's torso. Keep the old road costs intact.
        for(let h=y-.21;h<=y+1.16;h+=.34){
          if(h>lo&&h<=hi&&crosses(v,i,x,h,z)){this.blockWalk(k);break}
        }
      }
    }
  }
}

// Authored rails, seats and signs are fixed boxes in the world definition,
// outside the tiled wall archive. Keep this mask local to that definition.
export function streetFurniture(s:SurfaceData,entities:readonly Entity[]){
  const g=s.roads!,mask=new Set<number>()
  for(const e of entities){
    const b=e.body
    if(b?.shape!=='box'||b.mode!=='fixed'||e.stair)continue
    const [pitch,yaw,roll]=b.rotation??[0,e.yaw??0,0]
    if(Math.abs(pitch)>.12||Math.abs(roll)>.12)continue
    const [u,y,v]=e.p,[w,h,d]=b.size
    if(Math.min(w,d)>2.5&&h<.35)continue
    const c=Math.cos(yaw),t=Math.sin(yaw)
    const dx=(Math.abs(c)*w+Math.abs(t)*d)/2+reach,dz=(Math.abs(t)*w+Math.abs(c)*d)/2+reach
    for(let x=Math.ceil(u-dx);x<=u+dx;x++)for(let z=Math.ceil(v-dz);z<=v+dz;z++){
      const k=g.cell(x,z)
      if(k<0||!(g.cost[k]&63))continue
      const a=(x-u)*c-(z-v)*t,r=(x-u)*t+(z-v)*c
      if(Math.abs(a)>w/2+reach||Math.abs(r)>d/2+reach)continue
      const grade=g.upper(x,z)??s.roadHeight(x,z),mid=y+a*roll-r*pitch
      if(mid+h/2>grade+.235&&mid-h/2<grade+1.76)mask.add(k)
    }
  }
  return mask
}
