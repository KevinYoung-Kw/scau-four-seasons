// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import type {Vec} from '../src/content/schema'
import {Locator} from '../src/ui/locator'
import type {Atlas} from '../src/ui/map'

function canvas(){
  const log={draws:0,vehicles:0,lines:0}
  const pen=new Proxy({
    drawImage(){log.draws++},
    arc(_x:number,_y:number,r:number){if(r===3.5)log.vehicles++},
    lineTo(){log.lines++},
    createRadialGradient(){return {addColorStop(){}}}
  },{get:(target,key)=>Reflect.get(target,key)??(()=>{})})
  const element=Object.assign(new EventTarget(),{clientWidth:172,clientHeight:100,width:0,height:0,getContext:()=>pen})
  return {element,canvas:element as unknown as HTMLCanvasElement,log}
}

test('bearing map / reuse only identical paints, track subpixel moves, repaints by other modes and live vehicles',t=>{
  const restore=(key:string,value:unknown)=>{
    const before=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else Reflect.deleteProperty(globalThis,key)})
  }
  restore('document',{createElement:()=>canvas().canvas})
  restore('devicePixelRatio',1.5)
  const actor={p:[0,0,0] as Vec,yaw:0,facing:{yaw:0},riding:undefined as string|undefined}
  const ride={id:'bike',view:{asset:'yellow'},ride:{}}
  const bike={speed:0,yaw:0},q:Vec=[100,0,0]
  const w={actor,rides:[ride],defs:new Map([[ride.id,ride]]),state:{vehicles:{bike}},position:()=>q}
  const paper={underground:false}
  let tiles=0
  const atlas={w,paper,viewport:{small:false},inset(){tiles++},path:undefined as object|undefined,
    destination:undefined as string|undefined,mission:undefined as object|undefined}
  const locator=new Locator(atlas as unknown as Atlas)
  const screen=canvas()
  let now=0
  function paint(expected:boolean,guide=true){
    const count=screen.log.draws
    locator.draw(screen.canvas,now+=50,guide)
    assert.equal(screen.log.draws,count+Number(expected))
  }
  paint(true)
  for(let i=0;i<10;i++){actor.p[1]=i%2*.0000001;paint(false)}
  assert.equal(screen.log.vehicles,0)
  q[0]=50;paint(false)
  q[0]=45;paint(true) // The centre is outside, but the stroke overlaps.
  assert.equal(screen.log.vehicles,1)
  q[0]=14;paint(true);paint(false)
  q[0]+=.00001;paint(true)
  q[1]=4;paint(true);paint(false)
  q[1]=0;paint(true)
  atlas.destination='bike';paint(true);paint(false)
  paint(true,false);paint(true)
  actor.p[0]+=.00001;paint(true)
  actor.yaw+=.001;paint(true)
  actor.facing.yaw+=.001;paint(true)
  assert.equal(tiles,1)
  atlas.path={reachable:true,points:[[0,0,0],[1,0,0]],requested:[1,0,0]}
  paint(true);paint(false)
  const lines=screen.log.lines
  atlas.path={...atlas.path,points:[[0,0,0],[3,0,0],[5,0,0]]}
  paint(true)
  assert.equal(screen.log.lines-lines,6)
  atlas.mission={};paint(true);paint(false)
  locator.invalidate();paint(true);paint(false)
  screen.canvas.dispatchEvent(new Event('contextrestored'));paint(true)
  screen.canvas.width=0;paint(true)
  screen.element.clientWidth=0;paint(false)
  screen.element.clientWidth=187;paint(true);paint(true) // animated zoom
  now+=350;paint(true);paint(false)
  paper.underground=true;paint(true)
  assert.equal(tiles,2)
  actor.riding='bike';paint(true)
  bike.yaw=.5;paint(true)
  paper.underground=false;bike.speed=5;paint(true);paint(true)
  const second=canvas()
  locator.draw(second.canvas,now+=50,true)
  assert.equal(second.log.draws,1)
})
