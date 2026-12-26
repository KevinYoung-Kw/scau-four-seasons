// SPDX-License-Identifier: MIT
// Plain typed arrays so the placement math can also run off the render
// thread. Preserve the Blender triangle order, even for mirrored nodes.
export type Indices=Uint16Array|Uint32Array
export type Shape={
  positions:Float32Array|Float64Array
  index:Indices
  matrix:readonly number[]
  continuous:boolean
}
export type BinTable={records:Float64Array;elements:Indices}
const cuts=[0,.00047,.00235,.013,.066,.275]
export const levels=cuts.length

type Bin={id:number;x0:number;y0:number;z0:number;x1:number;y1:number;z1:number;counts:number[]}

// Map each triangle once, count exact index lengths, then scatter into
// one buffer. Adjacent identical levels reference the same range. Avoid
// unbounded JS push arrays and 3 matrix transforms per triangle.
export function* binTriangles(shape:Shape):Generator<void,BinTable>{
  const {positions:p,index,matrix:e,continuous}=shape
  const n=continuous?1:levels
  const world=new Float64Array(p.length)
  for(let i=0;i<p.length;i+=3){
    if(i&&i%49152===0)yield
    const x=p[i],y=p[i+1],z=p[i+2]
    const w=1/(e[3]*x+e[7]*y+e[11]*z+e[15])
    world[i]=(e[0]*x+e[4]*y+e[8]*z+e[12])*w
    world[i+1]=(e[1]*x+e[5]*y+e[9]*z+e[13])*w
    world[i+2]=(e[2]*x+e[6]*y+e[10]*z+e[14])*w
  }
  const bins=new Map<number,Bin>(),faces=new Uint32Array(index.length/3)
  for(let i=0,f=0;i<index.length;i+=3,f++){
    if(i&&i%12288===0)yield
    const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
    const ax=world[a],ay=world[a+1],az=world[a+2]
    const bx=world[b],by=world[b+1],bz=world[b+2]
    const cx=world[c],cy=world[c+1],cz=world[c+2]
    const key=Math.floor((ax+bx+cx)/21)*1048576+Math.floor((az+bz+cz)/21)*1024+Math.floor((ay+by+cy)/13.5)
    let bin=bins.get(key)
    if(!bin){
      bin={id:bins.size,x0:Infinity,y0:Infinity,z0:Infinity,x1:-Infinity,y1:-Infinity,z1:-Infinity,counts:Array(n).fill(0)}
      bins.set(key,bin)
    }
    bin.x0=Math.min(bin.x0,ax,bx,cx);bin.x1=Math.max(bin.x1,ax,bx,cx)
    bin.y0=Math.min(bin.y0,ay,by,cy);bin.y1=Math.max(bin.y1,ay,by,cy)
    bin.z0=Math.min(bin.z0,az,bz,cz);bin.z1=Math.max(bin.z1,az,bz,cz)
    let j=1
    bin.counts[0]+=3
    if(!continuous){
      const x=bx-ax,y=by-ay,z=bz-az,u=cx-ax,v=cy-ay,w=cz-az
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
      const area=Math.sqrt(nx*nx+ny*ny+nz*nz)*.5
      for(;j<n&&area>=cuts[j];j++)bin.counts[j]+=3
    }
    faces[f]=bin.id*8+j
  }
  const records=new Float64Array(bins.size*(6+n)),write=new Int32Array(bins.size*n)
  let count=0,row=0
  for(const b of bins.values()){
    records[row++]=b.x0;records[row++]=b.y0;records[row++]=b.z0
    records[row++]=b.x1;records[row++]=b.y1;records[row++]=b.z1
    for(let j=0;j<n;j++){
      const size=records[row++]=b.counts[j]
      if(j&&size===b.counts[j-1])write[b.id*n+j]=-1
      else{write[b.id*n+j]=count;count+=size}
    }
  }
  const elements=index instanceof Uint32Array?new Uint32Array(count):new Uint16Array(count)
  for(let i=0,f=0;i<index.length;i+=3,f++){
    if(i&&i%24576===0)yield
    const key=faces[f],start=(key>>>3)*n,end=start+(key&7)
    for(let j=start;j<end;j++){
      const offset=write[j]
      if(offset<0)continue
      elements[offset]=index[i];elements[offset+1]=index[i+1];elements[offset+2]=index[i+2]
      write[j]=offset+3
    }
  }
  return {records,elements}
}
