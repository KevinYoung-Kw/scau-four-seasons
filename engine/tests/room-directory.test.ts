// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {canJoin,chooseRooms,isLobby,parseListings} from '../src/online/directory'
import {serverOptions} from '../scripts/rooms/game'
import type {Listing} from '../src/online/types'

function listing(serial:number,changes:Partial<Listing>={}):Listing {
  return {id:'R'+String(serial).padStart(15,'0'),title:'林风亭 · '+serial,topic:'walk',seats:2,online:2,activity:'idle',locked:false,...changes}
}
test('public board rejects malformed responses and discards fields outside its public schema',()=>{
  const r=listing(21)
  for(const bad of [null,{id:''},{...r,id:'A'.repeat(32)},{...r,seats:8},{...r,seats:1},{...r,online:0},
    {...r,topic:'other'},{...r,activity:'not-open'},{...r,title:'\u0000'}])assert.equal(parseListings([bad]),undefined)
  assert.equal(parseListings([r,r]),undefined)
  assert.deepEqual(parseListings([{...r,invite:'private',profile:{name:'private'}}]),[r])
  assert.equal(isLobby({title:r.title,topic:'parcel',open:true,locked:true,owner:'p2'}),true)
  assert.equal(isLobby({title:r.title,topic:'parcel',open:true,locked:false,owner:'!'}),false)
})
test('quick join prefers recruiting rooms, shows live play under its actual sport and counts reserved seats',()=>{
  const full=listing(1,{seats:6,online:5})
  const active=listing(2,{activity:'football',topic:'badminton'})
  const open=listing(3),seeking=listing(4,{activity:'offer'})
  const locked=listing(5,{locked:true}),fresh=listing(6)
  const rows=[full,active,open,seeking,locked,fresh]
  assert.deepEqual(chooseRooms(rows,'all'),[seeking,open,fresh,active,full,locked])
  assert.deepEqual(chooseRooms(rows,'football'),[active])
  assert.deepEqual(chooseRooms(rows,'badminton'),[])
  assert.deepEqual(rows.filter(canJoin),[active,open,seeking,fresh])
})
test('both LAN entry points detect a silent seat within the client timeout without altering hosted rooms',()=>{
  for(const mode of ['--files','--game']){
    const probe=serverOptions([mode],{}).heartbeatMs!
    assert.ok(probe>=3000&&probe*2<=8000)
  }
  assert.equal(serverOptions([],{}).heartbeatMs,undefined)
})
test('downloaded clients can select data-only hosting without exposing the HTML file',()=>{
  assert.deepEqual(serverOptions(['--files'],{}),{host:'127.0.0.1',port:4188,origins:['null'],heartbeatMs:4000})
  assert.throws(()=>serverOptions(['--files','--game'],{}))
  assert.throws(()=>serverOptions(['--files'],{ROOM_HOST:'192.168.1.4'}))
  assert.throws(()=>serverOptions(['--files','--lan'],{ROOM_HOST:'0.0.0.0'},()=>({})))
  const options=serverOptions(['--files','--lan'],{ROOM_ORIGINS:'*'},()=>({
    wifi:[{family:'IPv4',address:'10.0.1.3',netmask:'255.255.255.0',mac:'',internal:false,cidr:null}]}))
  assert.deepEqual(options,{host:'10.0.1.3',port:4188,origins:['null'],heartbeatMs:4000})
})
