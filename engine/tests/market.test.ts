// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {GameMarket,type MarketServices} from '../src/app/market'
import {identifyExtra,limitedBytes} from '../src/app/extraInstall'
import {appFile,catalogFormat,compareVersions,compatible,maxApps,packageFormat,readCatalog,
  sizeLimit,type AppInfo,type Registry} from '../src/app/marketSpec'

const world='a'.repeat(64)
const encode=(text:string)=>new TextEncoder().encode(text).buffer
function build(version='1.0.0'){
  const info={id:'campus.demo',name:'测试',title:'本机示例',world,version,
    controls:'键鼠',summary:'仅供测试',features:['单机']}
  const data=encode(JSON.stringify({info,format:packageFormat,module:'export const value=2',style:'',notice:''}))
  const hash=createHash('sha256').update(new Uint8Array(data)).digest('hex')
  const item:AppInfo={...info,bytes:data.byteLength,hash}
  const pins:Registry={[hash]:{world,id:item.id,version,bytes:item.bytes,listing:''}}
  return {item,data,pins}
}
const first=build(),next=build('1.10.0'),id=first.item.id

test('market / catalog accepts safe identifiers and exact map revisions only',()=>{
  const list=(...apps:unknown[])=>readCatalog({format:catalogFormat,apps})
  assert.deepEqual(list(first.item),[first.item])
  assert.equal(appFile(first.item),'campus.demo.'+first.item.hash+'.wspack')
  assert.ok(compatible(first.item,world,first.pins))
  assert.ok(!compatible(first.item,'b'.repeat(64),first.pins))
  assert.ok(!compatible({...first.item,id:'campus.copy'},world,first.pins))
  assert.throws(()=>list(first.item,next.item))
  assert.throws(()=>list(...Array(maxApps+1).fill(first.item)))
  assert.throws(()=>readCatalog({format:'future',apps:[]}))
  for(const fields of [{url:'https://invalid.example'},{module:'unexpected'},{id:'../x'},{id:'//host/file'},{id:'foo%2fbar'},{id:'a.'},{hash:'Z'.repeat(64)},
    {version:'1.0.00'},{bytes:sizeLimit+1},{bytes:0},{bytes:1.1},{cover:'/x'},{features:['<img>']},{name:'a\nb'}])
    assert.throws(()=>list({...first.item,...fields}))
  assert.ok(compareVersions('1.10.0','1.2.0')>0)
})

test('market / both manual and network installs require release-approved bytes and metadata',async()=>{
  const {data,item,pins}=first
  assert.deepEqual((await identifyExtra(data,world,pins)).item,item)
  assert.deepEqual((await identifyExtra(data,world,pins,item)).item,item)
  const changed=encode(new TextDecoder().decode(data).replace('=2','=3'))
  await assert.rejects(identifyExtra(changed,world,pins))
  await assert.rejects(identifyExtra(data,world,{}))
  await assert.rejects(identifyExtra(data,world,pins,next.item),/校验/)
  await assert.rejects(identifyExtra(data,world,pins,{...item,version:'2.1.0'}),/安装记录/)
  await assert.rejects(identifyExtra(data,'0'.repeat(64),pins),/地图/)
  await assert.rejects(identifyExtra(new ArrayBuffer(0),world))
  await assert.rejects(identifyExtra(new ArrayBuffer(sizeLimit+1),world))
})

test('market / stop on oversized decoded streams even if transport was compressed',async()=>{
  const sizes:number[]=[]
  const stream=()=>new ReadableStream<Uint8Array>({start(controller){
    controller.enqueue(new Uint8Array(9));controller.enqueue(new Uint8Array(33));controller.close()
  }})
  assert.equal((await limitedBytes(new Response(stream()),42,n=>sizes.push(n))).byteLength,42)
  assert.deepEqual(sizes,[9,42])
  await assert.rejects(limitedBytes(new Response(stream(),{headers:{'Content-Encoding':'gzip','Content-Length':'30'}}),40))
  await assert.rejects(limitedBytes(new Response('a',{headers:{'Content-Length':'55'}}),10))
  await assert.rejects(limitedBytes(new Response('oops',{status:404}),1024),/HTTP 404/)
})

function mock(online=true){
  let saved:AppInfo|undefined,bytes:ArrayBuffer|undefined
  let downloads=0,visits=0
  const api:MarketServices={
    registry:{...first.pins,...next.pins},
    catalog:async()=>{visits++;return [first.item]},
    cover:async()=>'',payload:async()=>{downloads++;return first.data},
    db:{
      async list(){return saved?[saved]:[]},
      async read(){if(!bytes)throw Error('文件不完整');return bytes},
      async change(item,expected,buffer){
        assert.equal(expected,saved?.hash)
        saved=buffer?item:undefined;bytes=buffer
      }
    }
  }
  const market=new GameMarket(world,online,api)
  return {market,api,counts:()=>[visits,downloads]}
}

test('market / only explicit install requests payload, launch and uninstall read local state',async()=>{
  const {market,counts}=mock()
  await market.sync()
  assert.deepEqual(counts(),[0,0])
  await market.refresh()
  assert.deepEqual(counts(),[1,0])
  assert.equal(market.ready.length,0)
  await market.get(id)
  assert.deepEqual(counts(),[1,1])
  assert.equal(market.installedBytes,first.data.byteLength)
  let opened=false
  market.onLaunch=async(app,data)=>{assert.deepEqual(app,first.item);assert.deepEqual(data,first.data);opened=true}
  await market.launch(id)
  assert.ok(opened)
  await market.remove(id)
  assert.equal(market.ready.length,1)
  await market.remove(id)
  assert.equal(market.installedBytes,0)
  assert.deepEqual(counts(),[1,1])
})

test('market / cancellation, damaged update and quota errors keep the last working copy',async()=>{
  const {market,api}=mock()
  await market.sync()
  await market.refresh()
  await market.get(id)
  market.offers=[next.item]
  api.payload=async(item,world,signal,progress)=>{
    progress(30)
    return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)))
  }
  const updating=market.get(id)
  assert.ok(market.job?.percent)
  market.cancel()
  await updating
  assert.match(market.statusText,/取消/)
  assert.deepEqual(market.ready,[first.item])
  api.payload=async()=>first.data
  await market.get(id)
  assert.match(market.error,/校验失败/)
  assert.deepEqual(market.ready,[first.item])
  const write=api.db.change
  api.payload=async()=>next.data
  api.db.change=async()=>{throw new DOMException('quota','QuotaExceededError')}
  await market.get(id)
  assert.match(market.error,/空间不足/)
  assert.deepEqual(market.ready,[first.item])
  api.db.change=write
  await market.get(id)
  assert.deepEqual(market.ready,[next.item])
  market.offers=[first.item]
  api.payload=async()=>first.data
  await market.get(id)
  assert.deepEqual(market.ready,[next.item])
  api.catalog=async()=>{throw TypeError('network')}
  await market.refresh()
  assert.match(market.networkError,/连不上/)
  assert.deepEqual(market.ready,[next.item])
})

test('market / offline mode does not contact the server, corrupt files are not launched twice',async()=>{
  const {market,api,counts}=mock(false)
  await market.sync()
  await market.refresh()
  market.offers=[first.item]
  await market.get(id)
  assert.deepEqual(counts(),[0,0])
  await api.db.change(first.item,undefined,first.data)
  await market.sync()
  api.db.read=async()=>{throw Error('文件不完整')}
  await market.launch(id)
  assert.deepEqual(market.ready,[])
  assert.ok(market.broken(first.item))
  assert.equal(market.installed.length,1)
})
