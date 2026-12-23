// SPDX-License-Identifier: MIT
// Stage one validated web map in a fresh directory. This command neither
// publishes nor reads credentials. A separate operation owns the public ref.
import {createHash} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,writeFileSync} from 'node:fs'
import {dirname,resolve,relative,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {tsImport} from 'tsx/esm/api'
const {siteRecords}=await tsImport('./audio/ripple-site.ts',import.meta.url)
const {siteLights}=await tsImport('./lighting/delivery.ts',import.meta.url)
const repo=fileURLToPath(new URL('../',import.meta.url))
const root=realpathSync(resolve(repo,'dist/worlds/campus'))
const {schema,dev,artifacts,manifest,script,arrival}=JSON.parse(readFileSync(resolve(root,'meta.json'),'utf8'))
assert(schema===1&&!dev&&manifest.schema===1&&artifacts['五山引擎.html'],'Build a production map first')
assert.deepEqual(Object.keys(manifest.maps),['campus'])
assert.match(script,/^engine\.[a-f0-9]{12}\.js$/)
const sha=buffer=>createHash('sha256').update(buffer).digest('hex')
// The page addresses the player, world and opening art. A credit-only
// update or a change to the static shell must also get a fresh staging
// directory. Repeated builds still verify every byte of the saved output.
const build=sha([artifacts['index.html'].sha256,artifacts['NOTICE.txt'].sha256,
  sha(readFileSync(new URL(import.meta.url)))].join('\n')).slice(0,16)
assert.match(build,/^[a-f0-9]{16}$/)
const out=resolve(repo,'local/site/'+build)
const temp=out+'.'+randomUUID()
const saved=existsSync(out),written=new Set()
let bytes=0
function check(path){
  const ref=artifacts[path],full=resolve(root,path)
  assert(lstatSync(full).isFile()&&realpathSync(full)===full&&relative(root,full).split(sep).join('/')===path,path)
  const data=readFileSync(full)
  assert(ref&&ref.bytes===data.length&&ref.sha256===sha(data),'Changed artifact '+path)
  return data
}
function emit(path,data){
  const dst=resolve(saved?out:temp,path)
  assert(!written.has(path.toLowerCase())&&data.length<100*1048576,'Duplicate or oversized public artifact '+path)
  written.add(path.toLowerCase())
  if(!saved){
    mkdirSync(dirname(dst),{recursive:true})
    writeFileSync(dst,data,{flag:'wx'})
  }
  assert(lstatSync(dst).isFile()&&readFileSync(dst).equals(data),'Verify '+path)
  bytes+=data.length
}
// Follow the map's own references. No directory walk over the build tree:
// offline HTML, schema, source maps, metadata, debug files and old outputs
// cannot hitch a ride, even if another map was just built.
const cards=new Set()
for(const [key,path] of Object.entries(manifest.maps.campus.presentation??{})){
  assert(/^[a-zA-Z0-9_-]+$/.test(key)&&Object.hasOwn(manifest.maps.campus.paths,key))
  assert(Object.hasOwn(manifest.files,path)&&path==='campus/art/'+key+'.json.'+manifest.files[path].sha256.slice(0,12)+'.gz')
  cards.add(path)
}
// The overflight plate and its optional sectors are content-addressed
// before the .bin.gz suffix. Only publish the map's exact references.
const flight=new Set(),mapInfo=manifest.maps.campus
function flightAsset(path,stem,length){
  assert(Object.hasOwn(manifest.files,path),path)
  const ref=manifest.files[path]
  assert.equal(path,stem+ref.sha256.slice(0,length)+'.bin.gz')
  flight.add(path)
}
if(mapInfo.overflight)flightAsset(mapInfo.overflight,'campus/overflight.',12)
for(const {path,box} of mapInfo.sectors??[]){
  assert(mapInfo.overflight&&Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&box[0]<box[2]&&box[1]<box[3],path)
  flightAsset(path,'campus/flight/',16)
}
const campus=manifest.maps.campus
assert(Object.hasOwn(manifest.files,campus.path)&&Object.hasOwn(manifest.files,manifest.player))
const map=JSON.parse(check(campus.path))
assert(map.id==='campus'&&map.version===campus.version&&map.atlas.pages.length)
const records=siteRecords(map.entities,manifest.records,manifest.files,check)
const lights=siteLights(mapInfo,manifest.files,check)
for(const [path,ref] of Object.entries(manifest.files)){
  assert(records.has(path)||flight.has(path)||lights.has(path)||cards.has(path)||/^(?:(?:models\/[A-Za-z0-9_-]+|campus\/[a-z0-9_-]+)(?:\.[a-z0-9_-]+)?\.[a-f0-9]{12}(?:[a-f0-9]{4})?\.gz|maps\/campus\.[a-f0-9]{12}(?:\.[a-f0-9]{12})?\.json)$/.test(path),path)
  assert.deepEqual(artifacts[path],ref)
  if(path.endsWith('.gz')&&!flight.has(path)&&!lights.has(path))assert(ref.sha256.startsWith(path.split('.').at(-2)))
  emit(path,check(path))
}
for(const row of map.atlas.pages){
  const name=row[11]
  assert.match(name,/^[a-f0-9]{16}$/)
  const path='campus/pages/'+name+'.gz',ref=artifacts[path]
  assert(ref.bytes===row[10]&&ref.sha256.startsWith(name),path)
  if(!written.has(path))emit(path,check(path))
}
const js=check(script)
assert(script==='engine.'+sha(js).slice(0,12)+'.js')
const content=check('index.html').toString()
assert(content.includes('src="./'+script+'" integrity="sha256-'+Buffer.from(sha(js),'hex').toString('base64')+'"'))
assert(!content.includes('window.__packed='))
for(const m of content.matchAll(/rel="preload"[^>]+href="\.\/([^"]+)"/g))assert(Object.hasOwn(manifest.files,m[1])&&written.has(m[1].toLowerCase()),m[1])
assert.deepEqual(Object.keys(arrival).sort(),['avenue','branch','brush','court','hall','lake','photo','player','rider','team'])
for(const [name,path] of Object.entries(arrival)){
  const bytes=check(path)
  assert.equal(path,'arrival/'+name+'.'+sha(bytes).slice(0,12)+'.webp')
  assert.equal(bytes.toString('ascii',8,12),'WEBP')
  assert(content.includes('"./'+path+'"'))
  emit(path,bytes)
}
const app=content.replace('<link rel="icon" href="data:,">',
  '<link rel="icon" href="./favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="./apple-touch-icon.png"><link rel="manifest" href="./site.webmanifest">')
assert.notEqual(app,content)
for(const src of [js.toString(),app,JSON.stringify(map)]){
  assert(!/(?:\/Users\/|\/home\/|[A-Z]:\\\\Users\\\\|sourceMappingURL\s*=|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9_]{32,}|github_pat_\w{30,})/.test(src),'Local path or secret-like text in payload')
}
emit(script,js)
emit('NOTICE.txt',check('NOTICE.txt'))
emit('credits.txt',check('NOTICE.txt'))
emit('.nojekyll',Buffer.alloc(0))
emit('site.webmanifest',Buffer.from(JSON.stringify({
  id:'./',lang:'zh-CN',name:'游历五山 · 华南农业大学数字校园',short_name:'游历五山',
  start_url:'./',scope:'./',display:'standalone',theme_color:'#112a25',background_color:'#112a25',
  icons:[192,512].map(n=>({src:'./wushan-'+n+'.png',sizes:n+'x'+n,type:'image/png',purpose:n===512?'any maskable':'any'}))
},null,2)+'\n'))
for(const path of ['archive/b150ec5/','archive/d6991615be2b/']){
  emit(path+'index.html',Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>游历五山</title>'+
    '<script>location.replace("../../"+location.hash)</script><meta http-equiv="refresh" content="0;url=../../">'+
    '<a href="../../">回到游历五山</a></html>\n'))
}
// The root and its films belong to the public project. Updating the
// engine must never overwrite the homepage or its contribution links.
emit('play.html',Buffer.from(app))
assert(!written.has('index.html'))
if(!saved)renameSync(temp,out)
console.log(JSON.stringify({build,script,version:map.version,bytes,files:written.size,pages:map.atlas.pages.length,
  game:sha(Buffer.from(app)),out}))
