// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {PerspectiveCamera,Scene,Vector3,ShaderLib,type Object3D,type Mesh,type MeshStandardMaterial,type WebGLRenderer} from 'three'
import {PeerView,PeerMotion,peerPortrait} from '../src/online/peers'
import {RoomStage} from '../src/online/stage'
import {RoomGame} from '../src/online/room'
import {venues} from '../src/online/venues'
import type {View} from '../src/view/scene'
import type {Assets} from '../src/app/assets'
import type {RoomActor} from '../src/online/types'
import {readCage} from '../src/view/atelier/cage'
import {ShapeQueue} from '../src/view/atelier/shapeQueue'

const actor=(id:string,opt:Partial<RoomActor>={}):RoomActor=>({id,name:'同学',p:[0,0,-4],yaw:0,speed:0,mode:'foot',...opt})
const read=(file:string)=>Uint8Array.from(gunzipSync(readFileSync('public/models/'+file+'.bin.gz'))).buffer
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`)

test('room / shortest yaw, backward and lateral strides, teleport and idle hold',()=>{
  const track=new PeerMotion(),p=actor('one',{yaw:Math.PI-.1})
  track.push(p,0)
  p.p[0]=.3
  p.yaw=-Math.PI+.1
  track.push(p,100)
  const m=track.sample(140)
  close(m.p[0],.15)
  close(Math.abs(m.yaw),Math.PI)
  close(m.velocity[0],3)
  track.push(actor('one',{p:[3,0,4]}),90)
  close(track.sample(300).p[0],.3)
  close(track.sample(490).velocity[0],0)
  track.push(actor('one',{p:[500,0,8]}),505)
  close(track.sample(506).p[0],500)
  track.push(actor('one',{p:[500,0,8.4]}),605)
  close(track.sample(645).velocity[2],4)
})
test('room / repeated action packets do not restart the swing',()=>{
  const track=new PeerMotion()
  const player=actor('a',{mode:'badminton',action:'smash',actionId:4})
  track.push(player,200)
  assert.equal(track.sample(201).action,'smash')
  assert.ok(track.sample(201).age<0)
  close(track.sample(290).age,0)
  for(let t=240;t<450;t+=50)track.push(player,t)
  close(track.sample(480).age,.19)
  track.push({...player,actionId:5},500)
  close(track.sample(650).age,.06)
  assert.equal(track.sample(3100).action,undefined)
})

function stage(){
  const scene=new Scene(),camera=new PerspectiveCamera()
  camera.position.set(0,1.62,0)
  const view=new PeerView(scene,{body:read('player'),atelier:readCage(read('atelier'))},true)
  const draw=(t:number,ball?:RoomActor['p'],me?:string)=>{
    view.update(t,camera,ball,me)
    scene.updateMatrixWorld(true)
    scene.traverseVisible(o=>assert.ok(o.matrixWorld.elements.every(Number.isFinite),o.name))
  }
  const joint=(root:Object3D,n:string)=>root.getObjectByName(n)!.getWorldPosition(new Vector3())
  return {scene,camera,view,draw,joint}
}
test('room / separate an asynchronous fitting from its first draw and retire a visitor who leaves between them',t=>{
  // Simulate a completed worker job, including the local sculptor fallback.
  const jobs=t.mock.method(ShapeQueue.prototype,'request',()=>({done:true,cancel(){}}))
  const {scene,view,draw}=stage()
  const a=actor('a',{look:'ning'}),b=actor('b',{look:'jun'})
  const visible=(id:string)=>!!scene.getObjectByName('room:'+id)
  try{
    view.push([a],0)
    draw(0)
    draw(17)
    assert.equal(visible('a'),false)
    view.push([b],24)
    draw(34)
    draw(51)
    assert.equal(visible('b'),false)
    draw(68)
    assert.equal(visible('a'),false)
    assert.equal(visible('b'),true)
    assert.equal(jobs.mock.callCount(),2)
    // An existing player must not blink out when changing clothes.
    view.push([{...b,attire:'relay'}],76)
    draw(85)
    assert.equal(visible('b'),true)
    assert.equal(jobs.mock.callCount(),3)
  }finally{view.dispose()}
})

test('room / one rig survives first/third person, gestures, racket and a departed teammate',()=>{
  const {view,scene,draw,camera,joint}=stage()
  const a=actor('human',{look:'ning'}),b=actor('second',{p:[-2,0,-5]})
  try{
    view.push([a,b],0)
    draw(0)
    const rig=scene.getObjectByName('room:human')!
    assert.ok(rig)
    assert.equal(scene.getObjectByName('room:second'),undefined)
    draw(20)
    assert.ok(scene.getObjectByName('room:second'))
    camera.position.set(0,3,4)
    view.push([{...a,mode:'badminton',action:'smash',actionId:1}],100)
    draw(104)
    assert.equal(scene.getObjectByName('room:second'),undefined)
    assert.equal(scene.getObjectByName('room:human'),rig)
    const start=joint(rig,'singles-racket')
    for(let t=120;t<=380;t+=20)draw(t)
    assert.ok(start.distanceTo(joint(rig,'singles-racket'))>.24)
    assert.ok(joint(rig,'handR').distanceTo(joint(rig,'singles-racket'))<.13)
    let now=400
    const hips:number[]=[]
    for(const mode of ['sit','swim','ride','foot'] as const){
      view.push([{...a,mode}],now)
      for(let k=0;k<40;k++)draw(now+=16)
      hips.push(joint(rig,'hip').y)
      assert.equal(rig.getObjectByName('singles-racket')!.visible,false)
    }
    assert.ok(hips[0]<hips[3]-.15,hips.join(','))
    const hand=joint(rig,'handR'),palm=new Vector3()
    assert.equal(view.palm('human',palm),true)
    assert.ok(palm.distanceTo(hand)<.09)
    const relaxed=palm.clone()
    view.push([{...a,action:'wave',actionId:2}],now)
    for(let k=0;k<45;k++)draw(now+=16)
    assert.ok(hand.distanceTo(joint(rig,'handR'))>.25)
    assert.equal(view.palm('human',palm),true)
    assert.ok(palm.distanceTo(relaxed)>.25)
    view.push([],now+20)
    assert.equal(view.palm('human',palm),false)
    assert.equal(scene.getObjectByName('room:human'),undefined)
  }finally{view.dispose();view.dispose()}
  assert.equal(scene.children.length,0)
})
test('room / bot and friend use independent live football poses, release at match end',()=>{
  const {view,scene,draw,joint}=stage()
  const a=actor('a',{mode:'football',team:0,bot:true,action:'kick',actionId:1})
  const b=actor('b',{mode:'football',team:1,p:[0,0,-9]})
  try{
    view.push([a,b],0)
    draw(0)
    draw(16)
    const one=scene.getObjectByName('participant:room:a')!
    const two=scene.getObjectByName('participant:room:b')!
    assert.ok(one&&two&&one!==two)
    const foot=joint(one,'footR')
    for(let t=32;t<=390;t+=16)draw(t)
    assert.ok(joint(one,'footR').distanceTo(foot)>.19)
    assert.ok(joint(two,'footR').y<.2)
    view.push([b],400)
    draw(401)
    assert.equal(scene.getObjectByName('participant:room:a'),undefined)
    view.push([],500)
    assert.equal(scene.getObjectByName('participant:room:b'),undefined)
  }finally{view.dispose()}
})

test('room / entering a full game reuses the visitor rig and only admits one new fit per frame',()=>{
  const {view,scene,draw,camera}=stage()
  const team=Array.from({length:10},(_,i)=>actor(String(i),{mode:'football',team:i%2?0:1,bot:i>0,p:[i*2,0,-8]}))
  team[2].id='liuyi.team.pan'
  const fans=Array.from({length:5},(_,i)=>actor('watch'+i,{p:[i*2,0,-25]}))
  function count(){
    let players=0,friends=0
    scene.traverseVisible(o=>{
      if(o.name.startsWith('participant:room:'))players++
      if(o.name.startsWith('room:'))friends++
    })
    return [players,friends]
  }
  try{
    view.push([actor('0')],0)
    draw(0)
    assert.deepEqual(count(),[0,1])
    view.push([...fans,...team],100)
    for(let i=1;i<=team.length+fans.length;i++){
      draw(100+i*16)
      assert.deepEqual(count(),[Math.min(i,10),Math.max(i-10,0)])
    }
    const pan=scene.getObjectByName('participant:room:liuyi.team.pan')!
    assert.equal(pan.userData.stature,187)
    const y=pan.getObjectByName('hip')!.position.y
    for(let t=340;t<720;t+=16)draw(t,[4,.11,-9])
    assert.ok(pan.getObjectByName('hip')!.position.y<y-.02)
    camera.position.z=155
    draw(760)
    assert.deepEqual(count(),[0,0])
    camera.position.z=0
    draw(780)
    assert.deepEqual(count(),[10,5])
    view.push(fans,800)
    draw(810)
    assert.deepEqual(count(),[0,5])
    view.push([],820)
    assert.deepEqual(count(),[0,0])
  }finally{view.dispose()}
})

test('room / another match cannot hide solo play at the same venue',()=>{
  for(const sport of ['football','badminton'] as const){
    const game=new RoomGame(),scene=new Scene(),camera=new PerspectiveCamera()
    const at=venues[sport].point
    for(const id of ['p1','p2']){
      game.add(id)
      game.input(id,{op:'pose',p:at,yaw:0,mode:'foot',speed:0})
    }
    game.input('p1',{op:'ask',sport,format:'practice'})
    game.input('p1',{op:'ready'})
    const solo=new Scene()
    solo.name=sport==='football'?'liuyi.ball':'badminton'
    scene.add(solo)
    const w={actor:{},state:{[sport]:{phase:'invite'}}}
    const view={scene,camera,w,bindings:new Map([[solo.name,{mesh:solo}]])} as unknown as View
    const stage=new RoomStage(view,{body:read('player')} as Assets)
    try{
      camera.position.fromArray(at);camera.position.y+=6
      stage.push(game.frame(),'p2',performance.now())
      stage.draw(.016)
      const restore=stage.mask([])
      assert.equal(stage.onPitch,false)
      assert.equal(solo.visible,true)
      assert.equal(scene.getObjectByName('shared-sports')!.visible,false)
      assert.equal(scene.getObjectByName(sport==='football'?'participant:room:p1':'room:p1'),undefined)
      restore?.()
      delete w.state[sport]
      stage.draw(.016)
      assert.equal(stage.onPitch,sport==='football')
      const unmask=stage.mask([])
      assert.equal(solo.visible,false)
      assert.equal(scene.getObjectByName('shared-sports')!.visible,true)
      unmask?.()
      assert.equal(solo.visible,true)
    }finally{stage.dispose()}
    assert.deepEqual(scene.children,[solo])
  }
})

test('room / appearance is limited to workshop choices and measurements',()=>{
  const a=actor('one',{look:'ning',height:173,dye:'copper',hair:'hime',attire:'mist'})
  const p=peerPortrait(a)
  assert.deepEqual([p.look,p.height,p.dye,p.style,p.attire],['ning',173,'copper','hime','mist'])
  const invalid=peerPortrait({...a,hair:'missing',height:800,attire:'prototype',dye:'url'})
  assert.deepEqual(invalid,peerPortrait(actor('one',{look:'ning'})))
})

function cloth(root:Object3D){
  const m=(root.getObjectByName('player-skin') as Mesh).material as MeshStandardMaterial
  const shader={...ShaderLib.standard,uniforms:{}} as Parameters<typeof m.onBeforeCompile>[0]
  m.onBeforeCompile(shader,{} as WebGLRenderer)
  assert.match(shader.fragmentShader,/uniform vec2 roomShirt/)
  assert.match(shader.fragmentShader,/Block numbers/)
  assert.match(shader.fragmentShader,/roomShirt\.y<1\.5/)
  return shader.uniforms
}
test('room / doubles kits are stable across packet order and revert to personal clothing',()=>{
  const {view,scene,draw,joint}=stage()
  const a=['a','b','c','d'].map((id,i)=>actor(id,{team:i<2?0:1,mode:'badminton',p:[i,0,-5]}))
  try{
    view.push(a,0)
    for(let i=0;i<4;i++)draw(i*20)
    const roots=a.map(p=>scene.getObjectByName('room:'+p.id)!)
    const shaders=roots.map(cloth)
    const teams=()=>shaders.map(v=>v.roomShirt.value.toArray())
    assert.deepEqual(teams(),[[1,1],[1,2],[-1,1],[-1,2]])
    const before=joint(roots[3],'singles-racket')
    view.push([...a].reverse().map(p=>({...p,action:'clear',actionId:5})),100)
    for(let i=0;i<=9;i++)draw(100+i*10)
    assert.deepEqual(teams(),[[1,1],[1,2],[-1,1],[-1,2]])
    assert.ok(before.distanceTo(joint(roots[3],'singles-racket'))>.2)
    const b=actor('d',{look:'ning',hair:'tail',dye:'moss',attire:'pine',height:157})
    view.push([b],220)
    draw(240)
    const rig=roots[3],outfit=shaders[3]
    assert.equal(scene.getObjectByName('room:d'),rig)
    assert.equal(outfit.roomShirt.value.x,0)
    assert.equal(outfit.collection.value,10)
    assert.equal(rig.userData.stature,157)
    const hand=joint(rig,'handR')
    for(let i=0;i<40;i++){
      const t=260+i*16
      if(i%4===0)view.push([{...b,hair:'bob',height:175,attire:'mist',action:'wave',actionId:6}],t)
      draw(t)
    }
    assert.equal(scene.getObjectByName('room:d'),rig)
    assert.equal(outfit.collection.value,7)
    assert.equal(rig.userData.stature,175)
    assert.ok(hand.distanceTo(joint(rig,'handR'))>.25)
  }finally{view.dispose()}
})

test('room / pitch labels favour people, spare the ball and omit the local marker',()=>{
  const {view,scene,draw}=stage()
  const four=['peer','me','bot1','bot2'].map((id,i)=>actor(id,{mode:'football',bot:i>1,p:[i-1,0,-8]}))
  const names=()=>scene.getObjectsByProperty('name','room-name').filter(x=>x.visible).map(x=>x.position.x).sort()
  try{
    view.push(four,0)
    for(let i=0;i<4;i++)draw(i*20)
    // Labels only need a canvas. Keep real Three.js sprites, depth and camera projection.
    const context={measureText:()=>({width:94}),beginPath(){},roundRect(){},fill(){},arc(){},fillText(){}}
    const saved=Object.getOwnPropertyDescriptor(globalThis,'document')
    Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>context})}})
    try{
      draw(110,[-2,.1,-8],'me')
      assert.deepEqual(names(),[-1])
      draw(130,[1,.1,-8],'me')
      assert.deepEqual(names(),[-1,1])
      draw(150,[-1,2,-8],'me')
      assert.deepEqual(names(),[])
    }finally{
      if(saved)Object.defineProperty(globalThis,'document',saved)
      else Reflect.deleteProperty(globalThis,'document')
    }
  }finally{view.dispose()}
})

test('room / height moves the hip and shoulders without stretching the neck or racket',()=>{
  const {view,scene,draw,joint}=stage()
  const people=[150,164,176,192].map((height,i)=>actor('athlete'+i,{
    mode:'badminton',team:i<2?0:1,height,look:'lin',p:[i,0,-5]
  }))
  try{
    view.push(people,0)
    for(let i=0;i<4;i++)draw(i*16)
    let hip=0
    for(const p of people){
      const root=scene.getObjectByName('room:'+p.id)!
      const h=joint(root,'hip').y
      assert.ok(h>hip+.04)
      hip=h
      const neck=joint(root,'atelier-hair').y-joint(root,'neck').y
      assert.ok(neck>.09&&neck<.29,String(neck))
      const racket=root.getObjectByName('singles-racket')!
      close(racket.getWorldScale(new Vector3()).y,1)
    }
  }finally{view.dispose()}
})

test('room / a single supper socket follows the carrier height, yaw, reach and release',()=>{
  const {view,draw,scene,joint}=stage()
  const a=actor('carrier',{p:[4,2,-5],height:165,yaw:Math.PI/2,parcel:'hold'})
  const p=new Vector3(),scale=165/176
  try{
    view.push([a],0)
    assert.equal(view.parcelPoint(a.id,p),false)
    draw(0)
    const rig=scene.getObjectByName('room:carrier')!
    assert.equal(view.parcelPoint(a.id,p),true)
    close(p.x,4-.43*scale)
    close(p.y,2+1.06*scale)
    close(p.z,-5)
    const grip=joint(rig,'handR')
    view.push([{...a,parcel:'offer'}],100)
    for(let k=0;k<16;k++)draw(100+k*16)
    assert.equal(view.parcelPoint(a.id,p),true)
    close(p.x,4-.56*scale)
    assert.ok(grip.distanceTo(joint(rig,'handR'))>.07)
    assert.ok(joint(rig,'handR').distanceTo(p)<.23)
    assert.ok(joint(rig,'handL').distanceTo(p)<.23)
    view.push([{...a,mode:'ride'}],400)
    draw(410)
    assert.equal(view.parcelPoint(a.id,p),false)
    view.push([{...a,parcel:undefined}],500)
    draw(510)
    assert.equal(view.parcelPoint(a.id,p),false)
    view.push([],600)
    assert.equal(view.parcelPoint(a.id,p),false)
  }finally{view.dispose()}
})

test('room / rear walkers leave the render graph, keep their identities and return on the next frame',()=>{
  const {view,scene,draw,camera}=stage()
  const back=actor('rear',{p:[0,0,9]}),ahead=actor('front',{p:[0,0,-11]}),far=actor('far',{p:[0,0,24]})
  try{
    view.push([back,ahead,far],0)
    draw(0)
    const front=scene.getObjectByName('room:front')!
    assert.ok(front,'on-screen first, even when another walker is closer')
    draw(17)
    assert.equal(scene.getObjectByName('room:rear'),undefined)
    assert.equal(scene.getObjectByName('room:far'),undefined)
    camera.rotation.y=Math.PI
    draw(34)
    const rear=scene.getObjectByName('room:rear')
    assert.ok(rear)
    assert.equal(front.parent,null)
    assert.equal(view.palm('front',new Vector3()),false)
    view.push([{...ahead,p:[.8,0,-11]},back],50)
    camera.rotation.y=0
    draw(180)
    assert.equal(scene.getObjectByName('room:front'),front)
    close(front.position.x,.8)
    assert.equal(rear.parent,null)
    view.push([ahead],200)
    camera.rotation.y=Math.PI
    draw(240)
    assert.equal(scene.getObjectByName('room:rear'),undefined)
  }finally{view.dispose()}
})
