// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {Color,LineSegments,Scene} from 'three'
import type {Vec} from '../src/content/schema'
import type {World} from '../src/kernel/world'
import {Precipitation} from '../src/view/precipitation'

function fixture(compact:boolean){
  const scene=new Scene(),tint=new Color(),actor={p:[0,0,0] as Vec},weather={rain:1,wet:0}
  const samples:Vec[]=[],roofs:Vec[]=[]
  const physics={
    support(p:Vec,above:number,below:number){
      assert.equal(above,1.36)
      assert.equal(below,6)
      samples.push([...p])
      if(p[0]!==-.5)return {y:p[1]}
    },
    stream:{data:{height:()=>-2.125}},
    roof(p:Vec){roofs.push([...p]);return p[2]<0}
  }
  const zones=[{p:[0,0,0],tags:['interior'],zone:{size:[3,4,3]}}]
  const view=new Precipitation(scene,{actor,state:{actor,weather,tick:0},physics,zones} as unknown as World,compact)
  const texture=view.uniforms.exposureMap.value
  function frame(x=0,y=0,z=0){
    actor.p=[x,y,z]
    samples.length=roofs.length=0
    view.update(tint)
    assert.equal(view.metrics.coverageQueries,samples.length)
    return samples
  }
  return {frame,view,texture,weather,roofs,rain:scene.children[0] as LineSegments}
}

// Enumerate absolute world coordinates independently of the wrapped texture.
function square(x:number,y:number,z:number){
  const cells:Vec[]=[]
  for(let v=z-16;v<z+16;v++)for(let u=x-16;u<x+16;u++)cells.push([u+.5,y,v+.5])
  const distance=([u,,v]:Vec)=>(u-.5-x)**2+(v-.5-z)**2
  return cells.sort((a,b)=>distance(a)-distance(b))
}

for(const compact of [true,false]){
  const limit=compact?88:150,mode=compact?'compact':'desktop'
  test('precipitation / '+mode+' keeps centre-first sampling across all eight wrapped edges',()=>{
    const {view,frame,texture,rain}=fixture(compact)
    const n=compact?2304:5376,position=rain.geometry.getAttribute('position'),tip=rain.geometry.getAttribute('tip')
    assert.equal(position.count,n*2)
    assert.equal(tip.count,n*2)
    for(let i=0;i<n*2;i+=2){
      assert.equal(position.getX(i),position.getX(i+1))
      assert.equal(position.getY(i),position.getY(i+1))
      assert.equal(position.getZ(i),position.getZ(i+1))
      assert.equal(tip.getX(i),0)
      assert.equal(tip.getX(i+1),1)
      assert.equal(tip.getY(i),tip.getY(i+1))
    }
    const all=square(-32,0,-1)
    for(let start=0;start<all.length;start+=limit){
      assert.deepEqual(frame(-31.7,0,-.2),all.slice(start,start+limit))
      assert.equal(view.pending,Math.max(0,1024-start-limit))
    }
    const version=texture.version
    assert.equal(frame(-31.9,0,-.3).length,0)
    assert.equal(texture.version,version)
    for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
      if(!dx&&!dz)continue
      const expected=square(-32+dx,0,-1+dz).filter(([u,,v])=>u< -48||u>=-16||v< -17||v>=15)
      assert.deepEqual(frame(-32+dx,0,-1+dz),expected)
      assert.equal(view.pending,0)
      assert.equal(frame(-32,0,-1).length,dx&&dz?63:32)
    }
  })

  test('precipitation / '+mode+' preserves partial coverage and samples the current floor',()=>{
    const {frame,view,texture,roofs,weather,rain}=fixture(compact)
    const first=frame().slice()
    assert.equal(first.length,limit)
    assert.equal(view.metrics.sky,0)
    assert(!roofs.some(([x,,z])=>x===.5&&z===.5))
    assert(roofs.some(([x,,z])=>x===1.5&&z===.5))
    assert(roofs.some(([x,y])=>x===-.5&&y===-2.125))
    const next=square(-2,.25,3).filter(([u,,v])=>!first.some(([x,,z])=>u===x&&v===z))
    assert.deepEqual(frame(-2,.25,3),next.slice(0,limit))
    assert.equal(view.pending,next.length-limit)
    const version=texture.version
    weather.rain=0
    assert.equal(frame(-2,.25,3).length,0)
    assert.equal(view.pending,0)
    assert.equal(texture.version,version)
    weather.wet=.25
    assert.deepEqual(frame(-2,.25,3),next.slice(limit,2*limit))
    assert.equal(rain.visible,false)
    weather.rain=.7
    assert.deepEqual(frame(-2,1.5,3),square(-2,1.5,3).slice(0,limit))
    assert.equal(rain.visible,true)
    assert.equal(view.pending,1024-limit)
    const cells=texture.image.data
    assert(cells instanceof Float32Array)
    let cold=0
    for(let i=0;i<cells.length;i+=2)if(cells[i]===-1)cold++
    assert.equal(cold,view.pending)
    for(let n=0;n<12;n++)frame(-2,1.5,3)
    assert.equal(view.pending,0)
    assert.equal(view.metrics.sky,1)
    assert.equal(view.metrics.level,1.5)
    assert.deepEqual(frame(30,1.5,3),square(30,1.5,3).slice(0,limit))
  })
}
