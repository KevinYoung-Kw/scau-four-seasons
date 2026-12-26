// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {WebSocket} from 'ws'
import {startServer} from '../scripts/rooms/server'
import {inspectLocal} from '../scripts/rooms/inspect'
import {communityRules,inspectActivity,packDigest,sharedRules} from '../scripts/rooms/rules'
import {difference,helloFields,packHint,validRules,type Rules} from '../src/online/packs'
import {communityInputs} from '../src/content/community'
import {CampusLink} from '../src/online/link'

const world='d'.repeat(64)
const abc='a'.repeat(64)
const mods:Rules=[['garden.tools','1.0.0',abc]]
const key='b'.repeat(64)

test('room manifest includes active packs only, independent of input order, whitespace and float presentation',()=>{
  const p={id:'campus.demo',schema:1,map:'campus',entities:[]}
  const input={file:'game/packs/garden.json',data:p}
  const expected=communityRules([input],'campus',[])
  assert.equal(expected[0][0],p.id)
  assert.deepEqual(communityRules([input],'other',[]),[])
  assert.deepEqual(communityRules([input],'campus',[p.id]),[])
  assert.deepEqual(communityRules([{...input,file:'content/packs/example.json'}],'campus',[]),[])
  assert.equal(packDigest({a:1,b:['雪',0]}),packDigest({b:['雪',-0],a:1.0}))
  assert.notEqual(packDigest(1),packDigest('#3ff0000000000000'))
  assert.notEqual(packDigest(p),packDigest({...p,entities:[{id:'chair'}]}))
  assert.throws(()=>packDigest({x:Infinity}))
  if(existsSync('../game/examples/plaza-rest.json')){
    const actual=communityInputs('..',['game/examples/plaza-rest.json']).filter(x=>x.file.startsWith('game/examples/'))
    assert.deepEqual(communityRules(actual,'campus',[]),[
      ['plaza.rest','1.0.0','be1698e1c6550e543107d3e0b9142479134dd154f269e2285e55003b61bc8d3c']])
  }
  const rows=Array.from({length:10},(_,i)=>({file:'game/packs/'+i+'.json',
    data:{id:'a.'+i,schema:1,map:'campus',entities:['广场',1,-0,1e-6,false]}}))
  const set=communityRules(rows,'campus',[])
  assert.ok(validRules(set))
  assert.deepEqual(set,communityRules(rows.reverse(),'campus',[]))
  assert.equal(set[0][1],'10')
  const pairs=rows.map(({data:{map,...p}})=>[p.id,'1.0.0',packDigest(p)] as const)
  assert.deepEqual(sharedRules(pairs),[['@set','10','d635dca11d74fb88a553cccf1c68cc4704c7abcffd4bc4b978566872c3fba3bc']])
})

test('bounded greeting with 8 maximum-length names, never truncated; duplicate and malformed inputs fail closed',()=>{
  const entries=Array.from({length:8},(_,i)=>['a'.repeat(99)+i,'999999.999999.999999',key] as const)
  const msg={type:'hello',...helloFields('x'.repeat(100),entries),invite:'a'.repeat(32),resume:'b'.repeat(32)}
  assert.ok(Buffer.byteLength(JSON.stringify(msg))<=2048)
  for(const bad of [null,'',{},[1],[[1,2,3]],[['a','1.0',abc]],[['__proto__','1.0.0',abc]],
    [['a.constructor','1.0.0',abc]],[['@set','2',abc]],[...mods,...mods],[...entries].reverse(),[...entries,...mods]])
    assert.ok(!validRules(bad))
  assert.throws(()=>sharedRules([...mods,...mods]))
  assert.ok(!packHint('missing_pack','<x>')?.includes('<'))
  assert.equal(difference(mods,mods),undefined)
})

test('different worlds, missing, extra, changed and mixed v1 packs are blocked before allocating a seat; discovery is scoped',{timeout:7000},async t=>{
  const relay=await startServer({port:0,seatsPerRoom:2})
  t.after(()=>relay.close())
  async function exchange(props:Record<string,unknown>={}){
    const w=new WebSocket('ws://127.0.0.1:'+relay.port+'/room')
    await once(w,'open')
    const pending=once(w,'message')
    w.send(JSON.stringify({type:'hello',v:2,world,mods,...props}))
    const r=JSON.parse((await pending)[0].toString())
    return {w,r}
  }
  const host=await exchange({make:'walk'})
  const {invite}=host.r
  assert.equal(host.r.type,'welcome')
  const listings=await exchange({type:'list'})
  assert.equal(listings.r.rooms.length,1)
  assert.ok(!JSON.stringify(listings.r.rooms).includes(abc))
  const listing=listings.r.rooms[0].id
  assert.deepEqual((await exchange({type:'list',mods:[]})).r.rooms,[])
  assert.equal((await exchange({listing,mods:[]})).r.code,'gone')
  assert.equal((await exchange({invite,mods:[],world:key})).r.code,'missing_pack')
  assert.equal((await exchange({invite,v:1,mods:undefined})).r.code,'missing_pack')
  assert.equal((await exchange({invite,world:key})).r.code,'world')
  assert.equal((await exchange({invite,mods:[...mods,['other.local','1.0.0',key]]})).r.code,'extra_pack')
  assert.equal((await exchange({invite,mods:[['garden.tools','1.0.1',abc]]})).r.code,'pack_version')
  assert.deepEqual((await exchange({invite,mods:[['garden.tools','1.0.0',key]]})).r,
    {type:'error',code:'pack_hash',pack:'garden.tools'})
  assert.equal((await exchange({invite,mods:[['@set','10',abc]]})).r.code,'pack_set')
  assert.equal((await exchange({invite,mods:[...mods,...mods]})).r.code,'pack_invalid')
  const accepted=await exchange({listing})
  assert.equal(accepted.r.type,'welcome')
  const {id,resume}=accepted.r
  accepted.w.terminate()
  await once(accepted.w,'close')
  assert.equal((await exchange({invite,resume,mods:[]})).r.code,'missing_pack')
  assert.equal((await exchange({invite,resume})).r.id,id)
})

test('read #54 pinned UTF-8 envelopes without importing TS, module, style, notice, files or URLs',t=>{
  const folder=mkdtempSync(join(tmpdir(),'rooms-mod-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const info={id:'campus.local',version:'1.2.3',world,name:'小憩',title:'广场小憩',controls:'轻触',
    summary:'本地单人活动',features:['示例']}
  const envelope={format:'wushan.activity.1',info,module:'throw Error("must never run")',style:'body{}',notice:'MIT'}
  const data=Buffer.from(JSON.stringify(envelope))
  const hash=createHash('sha256').update(data).digest('hex')
  const pins={[hash]:{id:info.id,version:info.version,world,bytes:data.length,listing:key}}
  const activity={id:info.id,version:info.version,mode:'solo',hash}
  assert.deepEqual(inspectActivity(data,world,pins),activity)
  assert.throws(()=>inspectActivity(data,key,pins))
  assert.throws(()=>inspectActivity(data,world,{}))
  assert.throws(()=>inspectActivity(Buffer.concat([data,Buffer.from(' ')]),world,pins))
  for(const change of [{format:'bad'},{module:''},{info:{...info,world:key}},{info:{...info,features:[3]}},{shared:true}]){
    const changed=Buffer.from(JSON.stringify({...envelope,...change}))
    const next=createHash('sha256').update(changed).digest('hex')
    assert.throws(()=>inspectActivity(changed,world,{[next]:{...pins[hash],bytes:changed.byteLength}}))
  }
  const ts=join(folder,'knownExtras.ts'),file=join(folder,'campus.wspack')
  writeFileSync(file,data)
  writeFileSync(ts,'throw Error("no execution")\nexport const approvedExtras:Registry='+JSON.stringify(pins,null,2)+'\n')
  assert.deepEqual(inspectLocal(['--activity',file,ts,world]),{activity,shared:false})
  const host=join(folder,'host.html'),peer=join(folder,'peer.html')
  const html=(items:Rules,roomProtocol=2)=>'<script type="application/json" id="wushan-build">'+
    JSON.stringify({schema:1,maps:{campus:{roomProtocol,version:world,mods:items}}})+'</script>'
  writeFileSync(host,html(mods));writeFileSync(peer,html([]))
  assert.deepEqual(inspectLocal([host]),{world,protocol:2,mods})
  assert.deepEqual(inspectLocal([host,host]),{compatible:true,world,protocol:2,mods})
  assert.ok(JSON.stringify(inspectLocal([host,peer])).includes('missing_pack'))
  writeFileSync(peer,html(mods,1))
  assert.ok(JSON.stringify(inspectLocal([host,peer])).includes('version'))
})

test('installed solo extras are never advertised and failed launch always releases the local session',async()=>{
  const link=new CampusLink(world,mods)
  let called=false
  for(const state of ['dial','online','retry'] as const){
    link.state=state
    await assert.rejects(link.withLocalActivity(async()=>{called=true}),/先离开/)
  }
  assert.equal(called,false)
  link.state='offline'
  await assert.rejects(link.withLocalActivity(async()=>{
    assert.ok(link.localActivity)
    assert.throws(()=>link.connect('ws://127.0.0.1:4188/room'),/单人/)
    await assert.rejects(link.withLocalActivity(async()=>0),/已有/)
    throw Error('interrupted')
  }),/interrupted/)
  assert.equal(link.localActivity,false)
  assert.equal(await link.withLocalActivity(async()=>42),42)
  assert.deepEqual(helloFields(world,link.mods),{v:2,world,mods})
})
