// SPDX-License-Identifier: MIT
// Orthographic engineering sections. These are geometry diagnostics, never
// source frames, browser screenshots, or proxies for final shading.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {board,supports,aperture} from '../src/boarding.ts'
import {bindCar} from '../src/carview.ts'
import {Motor} from '../src/drive.ts'
import {rig} from '../src/hardpoints.ts'
import {makePose} from '../src/pose.ts'
const dir=resolve(process.env.NING_OUT||'local/v15/rebind')
globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:1,height:1,data:new Uint8ClampedArray(4),close(){}})
async function load(id){
  const b=readFileSync(resolve(dir,id+'.glb'))
  return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')).scene
}
const rigged=await load('ning'),character=[],parts=[]
rigged.traverse(o=>{if(o.isSkinnedMesh)character.push(o)})
const car=bindCar(await load('car'))
car.root.traverse(o=>{if(o.isMesh&&o.geometry.index&&o.name)parts.push(o)})
const cols=[22,36,40,43,46,60],H=744,W=612,w=W*cols.length,h=H*2,scale=344
const pixels=Buffer.alloc(w*h*3),depth=new Float32Array(w*h)
const palette={Jacket:[.32,.52,.69],Pants:[.35,.32,.38],Face:[.96,.73,.59],Hair:[.2,.12,.12],
  Ponytail:[.2,.12,.12],Scrunchie:[.8,.4,.3],Cabin:[.48,.51,.55]}
const Y=new Vector3(0,1,0),v=new Vector3(),n=new Vector3()
function paint(col,row,a,b,c,color){
  const minX=Math.max(col*W+4,Math.ceil(Math.min(a.x,b.x,c.x)))
  const minY=Math.max(row*H+4,Math.ceil(Math.min(a.y,b.y,c.y)))
  const maxX=Math.min((col+1)*W-5,Math.floor(Math.max(a.x,b.x,c.x)))
  const maxY=Math.min((row+1)*H-5,Math.floor(Math.max(a.y,b.y,c.y)))
  if(minX>maxX||minY>maxY)return
  const den=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y)
  if(Math.abs(den)<1e-7)return
  n.subVectors(b,a).cross(v.subVectors(c,a)).normalize()
  const shade=93+155*Math.max(0,(.39*n.x-.55*n.y+.74*n.z)*(n.z>0?1:-1))
  for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
    const l=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/den
    const m=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/den
    if(l<0||m<0||l+m>1)continue
    const z=l*a.z+m*b.z+(1-l-m)*c.z,k=y*w+x
    if(z<=depth[k])continue
    depth[k]=z
    for(let t=0;t<3;t++)pixels[3*k+t]=Math.min(255,color[t]*shade)
  }
}
function project(col,row,theta,actor,rear){
  const cs=Math.cos(theta),sn=Math.sin(theta)
  for(const mesh of [...character,...parts]){
    const isCar=parts.includes(mesh)
    if(row&&isCar&&!['Cabin','Rim'].includes(mesh.name))continue
    if(/^(Sunroof|Shield|RearGlass|Quarter|Pane[^l])/.test(mesh.name))continue
    const {attributes:a,index:idx}=mesh.geometry,pts=[]
    for(let i=0;i<a.position.count;i++){
      mesh.getVertexPosition(i,v)
      if(isCar)v.applyMatrix4(mesh.matrixWorld)
      else v.applyAxisAngle(Y,actor.yaw).add(actor)
      v.z+=rear?.84:.09
      v.x-=.84
      const x=v.x*cs+v.z*sn,z=-v.x*sn+v.z*cs
      pts.push(new Vector3((col+.5)*W+scale*(x-.065),(row+1)*H-60-scale*v.y,z*scale))
    }
    const rgb=palette[mesh.name]||(isCar?mesh.name.startsWith('Tyre')?[.09,.11,.13]:[.85,.55,.29]:[.89,.79,.72])
    for(let i=0;i<idx.count;i+=3)paint(col,row,pts[idx.getX(i)],pts[idx.getX(i+1)],pts[idx.getX(i+2)],rgb)
  }
}
const pose=makePose(rigged),c=new Motor(0,0,0,0)
for(const rear of [false,true]){
  pixels.fill(239);depth.fill(-1e4)
  const landing=new Vector3().fromArray(rig.seats[rear?2:0].exit)
  const start=rear?landing:{x:1.6,y:0,z:-.5}
  const actor={x:start.x,y:0,z:start.z,speed:0,travel:0,place(p){this.x=p.x;this.y=p.y;this.z=p.z}}
  for(let i=0;i<=60;i++){
    const t=i/60
    board(c,actor,t,1,start,landing,0,false,rear)
    const hold=supports(actor,c,1,t,landing,rear)
    pose({...hold,driving:true,passenger:rear,sit:actor.sit,travel:actor.travel,speed:rear||t>.31?0:actor.speed,
      side:1,rear,time:t,dt:1/60,turn:0,crouch:0,air:0,vy:0,vault:0,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0]})
    if(!cols.includes(i))continue
    const u=aperture(t)
    car.update({wheels:[0,0,0,0],spin:0,steer:0,door:rear?0:u,side:1,rearLeft:rear?u:0,
      rearRight:0,passengerDoor:0,first:false,lights:false,brake:false,speed:0})
    car.root.updateMatrixWorld(true)
    rigged.updateMatrixWorld(true)
    for(const mesh of character)mesh.skeleton.update()
    for(let j=0;j<2;j++)project(cols.indexOf(i),j,-Math.PI*(j?.392:.56),actor,rear)
  }
  execFileSync('ffmpeg',['-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-i','pipe:0',
    '-vf','scale=iw/2:ih/2:flags=lanczos','-frames:v','1',resolve(dir,rear?'section-rear.png':'section-front.png')],{input:pixels})
}
