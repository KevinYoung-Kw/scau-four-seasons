// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {ShuttleMatch} from '../src/online/shuttles'
import type {RoomActor,Say,Stroke} from '../src/online/types'
import {court} from '../src/online/venues'

const [X,Y,Z]=court
function room(n=4){
  const players:RoomActor[]=['a','b','c','d'].slice(0,n).map(id=>({id,name:id,p:[0,0,0],yaw:0,speed:0,mode:'foot'}))
  const events:Parameters<Say>[]=[]
  const match=new ShuttleMatch(players,(...e)=>events.push(e),true)
  const g=match.game
  const actor=(id:string)=>match.actors.find(a=>a.id===id)!
  const swings=()=>events.filter(e=>e[0]==='swing')
  const key=(id:string,key?:Stroke,power?:number,z=0,x=0)=>match.play(id,{op:'play',key,power,x,z,fast:false})
  const run=(ticks:number)=>{for(let i=0;i<ticks;i++)match.step()}
  const falling=(h:number)=>{
    for(let n=0;n<240&&g.phase==='live';n++){
      if(g.velocity[1]<0&&g.ball[1]-Y<=h)return
      match.step()
    }
    assert.fail('expected a falling return')
  }
  const serve=(k:Stroke='primary',power?:number)=>{
    key(g.owner!,k,power);match.step()
    assert.equal(g.hits,1)
  }
  return {match,g,events,actor,swings,key,run,falling,serve}
}

test('room / warm-up, early, late and wrong-box swings animate without sound, hits or possession changes',()=>{
  const {g,actor,key,swings,serve,run,falling}=room()
  const ready=structuredClone(g)
  key('b','short')
  assert.equal(actor('b').action,'drop')
  assert.deepEqual(g,ready)
  assert.equal(swings().length,0)
  serve()
  key('c','power')
  run(15)
  assert.equal(actor('c').actionId,undefined)
  run(1)
  assert.equal(actor('c').action,'smash')
  const early=actor('c').actionId!
  assert.ok(early>actor('a').actionId!)
  assert.equal(g.hits,1)
  assert.equal(g.receiver,'c')
  falling(.66)
  // Put the wrong receiver on the cork. The legal receiver is too far
  // away and the point will end before that racket's buffer expires.
  actor('d').p=[g.ball[0]-.4,Y,g.ball[2]]
  actor('c').p=[X-2,Y,Z-2]
  key('d','primary')
  key('c','short')
  run(12)
  assert.equal(actor('d').action,'clear')
  assert.ok(actor('c').actionId!>early)
  assert.equal(actor('c').action,'drop')
  assert.deepEqual(swings().map(e=>e[3]),['a'])
  assert.equal(g.hits,1)
  assert.deepEqual(g.score,[1,0])
})

test('room / all J releases serve long, R short, and a buffered reply keeps the original aim and force',()=>{
  for(const p of [undefined,0,.11,.95,1]){
    const {g,serve}=room()
    serve('primary',p)
    assert.ok(g.target&&X-g.target[0]>5.3&&X-g.target[0]<5.94&&g.target[2]>Z)
  }
  const low=room()
  low.serve('short')
  assert.ok(low.g.target&&X-low.g.target[0]>1.98&&X-low.g.target[0]<3)
  const depths:number[]=[]
  for(const [power,name] of [[.1,'小挑球'],[.5,'深挑'],[.8,'高远球'],[1,'极限高远']] as const){
    const {g,swings,key,serve,run,falling}=room()
    serve();falling(3.12)
    key('c','primary',power,-.78)
    key('c') // neutral input packet while the racket is still waiting
    run(16)
    assert.equal(g.hits,2)
    assert.equal(swings().at(-1)?.[1],name)
    assert.ok(g.target&&g.target[2]<Z-1.95)
    depths.push(g.target[0]-X)
  }
  assert.ok(depths[0]<3&&depths[3]>6&&depths.every((d,i)=>!i||d>depths[i-1]+.6))
})

test('room / K returns a real long serve through high, former cutoff, drive and block windows',()=>{
  for(const [h,label] of [[2.65,'扣杀'],[2.1,'扣杀'],[1.7,'平抽'],[1.1,'挡网']] as const){
    const {g,swings,key,serve,run,falling}=room()
    serve();falling(h)
    if(h===2.1)assert.ok(g.ball[1]-Y<2.08)
    key('c','power');run(1)
    assert.equal(swings().at(-1)?.[1],label)
    assert.ok(g.target&&g.target[0]>X)
    const target=structuredClone(g.target)
    run(100)
    assert.deepEqual(g.ball,target)
    assert.deepEqual(g.score,[0,1])
  }
})

test('room / both humans call one return in either packet order, only the nominated racket plays it',()=>{
  for(const reverse of [false,true]){
    const {g,actor,swings,key,serve,run,falling}=room()
    serve();falling(2.25);key('c','primary',.8);run(1)
    assert.equal(g.hits,2)
    falling(2.22)
    const owner=g.receiver!,mate=owner==='a'?'b':'a'
    assert.ok(owner==='a'||owner==='b')
    const old=actor(mate).actionId
    actor(owner).p=[g.ball[0]+.52,Y,g.ball[2]-.43]
    actor(mate).p=[g.ball[0]+.52,Y,g.ball[2]+.43]
    for(const id of reverse?[mate,owner]:[owner,mate])key(id,id===owner?'power':'short')
    run(1)
    key(mate,'short') // delayed duplicate from the other client
    run(20)
    assert.equal(g.hits,3)
    assert.deepEqual(swings().map(e=>e[3]),['a','c',owner])
    assert.equal(actor(mate).actionId,old)
    assert.equal(actor(owner).action,'smash')
  }
})

test('room / releasing controls discards pending force and aim without replaying a missed stroke',()=>{
  const {match,g,key,actor,swings,serve,run,falling}=room()
  serve();falling(3.1)
  key('c','primary',1,0,-1)
  match.releaseInputs()
  run(50)
  assert.equal(actor('c').actionId,undefined)
  assert.equal(swings().length,1)
  assert.deepEqual(g.score,[1,0])
})

test('room / bots punish loose lifts, leave obvious outs and can be beaten by a high cross-court kill',()=>{
  for(const kind of ['loose','long','kill']){
    const {match,g,swings,key,serve}=room(2)
    serve()
    let played=0
    for(let i=0;i<3600&&g.phase==='live';i++){
      if(g.receiver&&(g.receiver==='a'||g.receiver==='b')&&played!==g.hits&&
        g.velocity[1]<0&&g.ball[1]-Y<(kind==='kill'?2.69:2.4)){
        played=g.hits
        if(kind==='kill')key(g.receiver,'power',undefined,g.ball[2]>Z?-1:1)
        else key(g.receiver,'primary',kind==='loose'?.12:1,0,kind==='long'?1:0)
        key(g.receiver)
      }
      match.step()
    }
    assert.equal(g.phase,'point',kind)
    assert.equal(g.hits,swings().length)
    if(kind==='long'){
      assert.match(g.hint,/出界/)
      assert.deepEqual(g.score,[0,1])
    }else{
      assert.equal(swings().at(-1)?.[1],'扣杀')
      assert.match(g.hint,/落地/)
      assert.deepEqual(g.score,kind==='kill'?[1,0]:[0,1])
    }
  }
})
