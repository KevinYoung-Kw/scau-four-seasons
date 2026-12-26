// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test,{after} from 'node:test'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {ready} from '../../src/kernel/physics'
import {World} from '../../src/kernel/world'
import {look,plane} from '../../src/kernel/math'
import {enterWorld} from '../../src/app/entry'
import {Game} from '../src/sim'
import {encounters,traffic} from '../src/encounters'
import {fixture} from './fixture'

await ready()
const ground=await fixture()
const campus=compile(loadSources('campus'),'campus')
after(()=>ground.world.free())

test('A visible hand receives one response from the existing campus resident, without an offer or a new actor',t=>{
 const w=new World(campus),s=new Game(ground,undefined,undefined,false)
 t.after(()=>w.dispose())
 enterWorld(w,'here_995_-4686_123_0_600')
 const m=w.state.social!.people['town.he'],reply=encounters(w)
 w.advance(20)
 assert.equal(s.others.length,0)
 const facing=w.actor.facing!
 facing.yaw=look(w.actor.p,m.p)+Math.PI
 s.p.wave=.22;reply(s)
 assert.equal(m.wave,undefined)
 facing.yaw=look(w.actor.p,m.p)
 s.p.wave=0;reply(s)
 const yaw=m.yaw
 m.yaw=look(m.p,w.actor.p)+Math.PI
 s.p.wave=.22;reply(s)
 assert.equal(m.wave,undefined)
 m.yaw=yaw;s.p.wave=0;reply(s)
 s.p.wave=.22;reply(s)
 const tick=w.state.tick
 assert.equal(m.wave,tick)
 w.advance(30);reply(s)
 s.p.wave=0;reply(s)
 s.p.wave=.22;reply(s)
 assert.equal(m.wave,tick)
 assert.equal(m.chats,0)
 assert.equal(w.state.social!.reply,undefined)
})

test('The existing pedestrian steps out of the path of a moving car, then returns to the original route',t=>{
 const w=new World(campus),s=new Game(ground,undefined,undefined,false)
 t.after(()=>w.dispose())
 enterWorld(w,'here_995_-4686_123_0_600')
 const id='town.he',m=w.state.social!.people[id],home=w.defs.get(id)!.p
 const c=s.car
 Object.assign(c,{x:home[0]-.16,y:home[1],z:home[2]-6.9,yaw:0,speed:-4.6})
 w.movement={vehicle:()=>undefined,traffic:()=>traffic(s),riding:()=>({phase:'riding',speed:c.speed}),tick:()=>[0,0,0]}
 w.advance(24)
 assert.equal(m.retreat,undefined,'receding car')
 c.speed=4.6
 let peak=0,reason=''
 const before=m.step
 for(let i=0;i<90;i++){
   c.z+=c.speed/90
   w.step()
   if(m.retreat)reason=m.reason
   peak=Math.max(peak,plane(m.p,home))
 }
 assert.equal(reason,'crossing')
 assert(peak>1.08,'clearance '+peak)
 assert.equal(m.step,before)
 c.speed=0
 w.advance(395)
 assert.equal(m.retreat,undefined)
 assert(plane(m.p,home)<.16,'return '+plane(m.p,home))
 t.diagnostic(JSON.stringify({id,peak,returned:plane(m.p,home)}))
})
