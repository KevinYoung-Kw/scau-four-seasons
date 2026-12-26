// SPDX-License-Identifier: MIT
import type {SurfaceData} from '../../content/surface'

const sites=new WeakMap<SurfaceData,Set<number>>()
function atSite(data:SurfaceData,x:number,z:number){
  let keep=sites.get(data)
  if(!keep){
    keep=new Set()
    // Original imported interiors carry their own terrain and floor cuts.
    // Keep that geometry and a one-page apron unchanged until its own
    // ground contact has been verified independently.
    for(const [k,rows] of data.pages)if(rows.some(row=>row.kind==='floor'))
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)keep.add(k+65536*i+j)
    sites.set(data,keep)
  }
  return keep.has(data.cell(x,z))
}

/** Match the same triangular support field used by a planted trunk and
 * the player's feet. Keep original banks, road decks, cutouts, water and
 * authored elevated beds. No mutation of the survey or collision table. */
export function soilHeight(data:SurfaceData,x:number,z:number){
  if(!data.inBounds(x,z,.01)||atSite(data,x,z))return
  const h=data.shape,i=Math.floor((x-h.x)/h.step),j=Math.floor((z-h.z)/h.step)
  if(data.omitted(j*(data.cols-1)+i)||data.isWet(x,z)||data.roads?.bridge(x,z)||data.roads?.nearDeck(x,z))return
  return data.height(x,z)
}
export function earth(data:SurfaceData,x:number,y:number,z:number){
  const ground=soilHeight(data,x,z)
  if(ground===undefined||Math.abs(ground-y)>2.4)return
  return ground
}

// A packed Int16 triple fits exactly in an integer Number (48 bits).
const key=(p:Int16Array,k:number)=>(p[k]*65536+p[k+1])*65536+p[k+2]
type Candidate={value:number;uses:number[];next:number[];prev:number[]}

/** Only move vertices enclosed by a complete soil fan in this one render
 * chunk. Every half-edge needs its unique, oppositely wound neighbour. All
 * material seams, open cuts, fragment borders and page borders therefore
 * keep their original coordinates regardless of streaming order. */
function fitInterior(data:SurfaceData,p:Int16Array,ink:Uint8Array,x:number,y:number,z:number,step:number,covered?:readonly number[]){
  const fixed=new Map<number,Candidate|0|1>(),heights=new Map<number,number>()
  const valid=new Uint8Array(p.length/9)
  for(let k=0,i=3;k<p.length;k+=9,i+=12){
    if(ink[i]!==4&&ink[i]!==7)continue
    let complete=1
    for(let j=k;j<k+9;j+=3){
      const code=key(p,j)
      let v=fixed.get(code)
      if(v===undefined){
        const footprint=p[j]*65536+p[j+2]
        const other=heights.get(footprint)
        heights.set(footprint,other===undefined||other===p[j+1]?p[j+1]:NaN)
        const old=y+p[j+1]*step
        const ground=earth(data,x+p[j]*step,old,z+p[j+2]*step)
        if(ground===undefined)v=0
        else{
          const value=Math.round((ground-.005-y)/step)
          v=Math.abs(value)>=32766?0:Math.abs(ground-old)<=.012?1:{value,uses:[],next:[],prev:[]}
        }
        fixed.set(code,v)
      }
      if(!v)complete=0
      else if(v!==1){
        v.uses.push(j+1)
        v.next.push(key(p,j<k+6?j+3:k))
        v.prev.push(key(p,j>k?j-3:k+6))
      }
    }
    valid[k/9]=complete
  }
  // Fine road surfaces and parking overlays can live on different pages.
  // Freeze upward moves of the entire shared fan at each protected corner.
  // Root insertion and downward corrections remain independent.
  if(covered)for(const face of covered){
    for(let k=9*face;k<9*face+9;k+=3){
      const v=fixed.get(key(p,k))
      if(v&&v!==1&&v.value>p[k+1])fixed.delete(key(p,k))
    }
  }
  if(!fixed.size)return valid
  // A slab, curb or wall can touch only the tip of an otherwise complete
  // fan. Keep that endpoint too, even without a shared full edge.
  for(let k=0,i=3;k<p.length;k+=9,i+=12){
    if(ink[i]===4||ink[i]===7)continue
    for(let j=k;j<k+9;j+=3)fixed.delete(key(p,j))
  }
  for(const [code,v] of fixed){
    if(!v||v===1||v.uses.length<3||v.uses.length>48)continue
    // Distinct elevations at the same XZ must not merge into a new
    // non-manifold edge, even for a one-millimetre authored seam.
    const k=v.uses[0]
    if(heights.get(p[k-1]*65536+p[k+1])!==p[k])continue
    if(v.next.some((id,j)=>id===code||v.next.indexOf(id)!==j||!v.prev.includes(id)))continue
    for(const at of v.uses)p[at]=v.value
  }
  return valid
}

// The stream reserves a fixed upper bound before any asynchronous work.
export const allowance=(n:number)=>2*Math.floor(n/48)

/** Runs on the decoded page's local copy once, never at frame rate. Adjust
 * soil vertices only. Where the old authored triangle spans a bend in the
 * contact field, add its measured interior root as a vertex. No edge splits,
 * so neighbouring pages can stream independently. */
export function drape(data:SurfaceData,p:Int16Array,ink:Uint8Array,x:number,y:number,z:number,step:number,limit:number,covered?:readonly number[]){
  const tile=data.shape.tile,trees=data.trees,extra:number[]=[],colour:number[]=[],parents:number[]=[]
  const valid=fitInterior(data,p,ink,x,y,z,step,covered)
  for(let k=0,i=3;k<p.length&&extra.length+18<=limit*9;k+=9,i+=12){
    if(!valid[k/9])continue
    const x0=x+p[k]*step,x1=x+p[k+3]*step,x2=x+p[k+6]*step
    const z0=z+p[k+2]*step,z1=z+p[k+5]*step,z2=z+p[k+8]*step
    const u=x1-x0,v=z1-z0,r=x2-x0,s=z2-z0,det=u*s-r*v
    if(Math.abs(det)<.024)continue
    const xs=Math.floor(Math.min(x0,x1,x2)/tile),xe=Math.floor(Math.max(x0,x1,x2)/tile)
    const zs=Math.floor(Math.min(z0,z1,z2)/tile),ze=Math.floor(Math.max(z0,z1,z2)/tile)
    if(xe-xs>2||ze-zs>2)continue
    placed:for(let ti=xs;ti<=xe;ti++)for(let tj=zs;tj<=ze;tj++){
      const ids=data.forest.get(ti*65536+tj)
      if(!ids)continue
      for(const j of ids){
        const a=trees[j],b=trees[j+2],dx=a-x0,dz=b-z0
        const m=(dx*s-dz*r)/det,h=(u*dz-v*dx)/det
        if(Math.min(m,h,1-m-h)<.005)continue
        const old=y+step*(p[k+1]*(1-m-h)+p[k+4]*m+p[k+7]*h)
        const ground=earth(data,a,old,b)
        if(ground===undefined||Math.abs(ground-trees[j+1])>.05)continue
        const dy=Math.abs(ground-old)
        if(dy<.018||dy>.48)continue
        const px=Math.round((a-x)/step),py=Math.round((ground-y-.005)/step),pz=Math.round((b-z)/step)
        if(Math.abs(py)>=32766)continue
        // The two appended triangles belong to the same original face.
        parents.push(k/9)
        extra.push(p[k+3],p[k+4],p[k+5],p[k+6],p[k+7],p[k+8],px,py,pz,
          p[k+6],p[k+7],p[k+8],p[k],p[k+1],p[k+2],px,py,pz)
        p[k+6]=px;p[k+7]=py;p[k+8]=pz
        for(let j=0;j<6;j++)colour.push(ink[i-3],ink[i-2],ink[i-1],ink[i])
        break placed
      }
    }
  }
  if(!extra.length)return {position:p,ink,added:0}
  const position=new Int16Array(p.length+extra.length),paints=new Uint8Array(ink.length+colour.length)
  position.set(p);position.set(extra,p.length)
  paints.set(ink);paints.set(colour,ink.length)
  return {position,ink:paints,added:extra.length/9,parents:Uint32Array.from(parents)}
}
