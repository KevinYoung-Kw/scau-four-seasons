// SPDX-License-Identifier: MIT
// Capture the assembled map, with its installed layer order, for local modelling.
// No game inputs are modified. Run from engine/ with node --import tsx.
import {createHash} from 'node:crypto'
import {closeSync,mkdirSync,openSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {roadSupport} from './roadSupport'

const dest=process.argv[2]
if(!dest)throw Error('terrainSnapshot.ts <new local directory>')
if(new Uint8Array(new Uint16Array([1]).buffer)[0]!==1)throw Error('Requires little endian')
const world=compile(loadSources('campus'),'campus'),s=surfaceFor(world)!
const {x,z,width,height,step,tile}=s.shape,roads=s.roads!.meta.roads
const atlas=readFileSync('content/campus/atlas.json')
const digest=(a:Uint8Array)=>createHash('sha256').update(a).digest('hex')
mkdirSync(dest)
const m=createHash('sha256'),fd=openSync(join(dest,'surface.dat'),'wx')
const items:{id:string,format:string,at:number,bytes:number}[]=[]
let at=0
function put(id:string,format:string,buf:Uint8Array|Int16Array|Float32Array){
  const b=new Uint8Array(buf.buffer,buf.byteOffset,buf.byteLength)
  items.push({id,format,at,bytes:b.length})
  m.update(b);writeFileSync(fd,b);at+=b.length
}
const resolved=new Set<string>()
const profiles=[]
try{
  put('grid','cm',s.grid)
  put('holes','bits',s.gaps)
  put('wet','bits',s.wet)
  put('trees','xyzrhi',s.trees)
  // Include the sparse 0.5 m grade samples shared by flat ground and physics.
  const sub:number[]=[]
  const refine=s.layers?.roadbed?.grade
  if(refine)for(let j=0;j<s.rows-1;j++)for(let i=0;i<s.cols-1;i++){
    const key=j*s.cols+i
    for(let row=0;row<=4;row++)for(let col=0;col<=4;col++){
      const dh=refine.offset(key,col/4,row/4)
      if(dh)sub.push(key,col,row,dh)
    }
  }
  put('grade','kijdh',new Float32Array(sub))
  for(const group of s.pages.values())for(const p of group){
    if(resolved.has(p.key))continue
    resolved.add(p.key)
    if(p.support||['land','floor','footing','deck'].includes(p.kind))put(p.key,'tri',s.triangles(p))
  }
  for(const [id,name,w,kind,line] of roads){
    let d=0
    const samples:(number|string|null)[][]=[]
    for(let k=1;k<line.length;k++){
      const [a,b]=line[k-1],dx=line[k][0]-a,dz=line[k][1]-b,L=Math.hypot(dx,dz)
      if(L<1e-6)continue
      const n=Math.ceil(L)
      for(let t=0;t<(k===line.length-1?n+1:n);t++){
        const u=a+dx*t/n,v=b+dz*t/n
        if(!s.inBounds(u,v))continue
        const hit=roadSupport(s,u,v)
        samples.push([d+L*t/n,u,v,hit.y,hit.id??null,hit.bed,hit.water?1:0])
      }
      d+=L
    }
    profiles.push([id,name,w,kind,line,samples])
  }
}finally{closeSync(fd)}
const doc={schema:1,world:world.version,atlas:digest(atlas),archive:m.digest('hex'),
  x,z,width,height,step,tile,cols:s.cols,rows:s.rows,items,profiles}
writeFileSync(join(dest,'snapshot.json'),JSON.stringify(doc)+'\n',{flag:'wx'})
console.log({bytes:at,fields:items.length,roads:profiles.length,world:world.version})
