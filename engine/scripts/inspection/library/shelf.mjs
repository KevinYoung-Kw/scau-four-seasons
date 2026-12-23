// SPDX-License-Identifier: MIT
// Run with node --import tsx. All inputs are local. The exported catalogue
// contains reduced previews and provenance, never the full geometry.
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {launch} from '../../chrome.mjs'
import {partBook,partShelf,entry} from './part-shelf.mjs'
import {districtSources,previewJPEG} from './upstream.mjs'
import {previousPreviews,previewEntry} from './preview-cache.mjs'
import {loadSources} from '../../../src/content/load'
import {compile} from '../../../src/content/compiler'
import {surfaceFor} from '../../../src/content/surface'
import {inventory} from '../../art/inventory.mjs'
import {artDirectory} from '../../../src/adapters/mapArt'
import {plateHeader} from '../../../src/view/flightPlate'

const online=process.argv.includes('--web')
const components=process.argv.slice(2).find(s=>s.startsWith('--components='))?.slice(13)
const grove=process.argv.slice(2).find(s=>s.startsWith('--grove='))?.slice(8)
const reuse=process.argv.slice(2).find(s=>s.startsWith('--reuse-web='))?.slice('--reuse-web='.length)
const inputs=process.argv.slice(2).filter(s=>s!=='--web'&&!(components&&s==='--components='+components)&&
  !(grove&&s==='--grove='+grove)&&!(reuse&&s==='--reuse-web='+reuse))
const repo=inputs.find(a=>a.startsWith('--districts='))?.slice('--districts='.length)
const [dest,cacheFolder,...scope]=inputs.filter(a=>!a.startsWith('--districts='))
if(!dest||grove&&!components||components&&!repo||online&&!repo||inputs.some(a=>a.startsWith('--')&&(!a.startsWith('--districts=')||!repo))||repo&&scope.length)
  throw Error('shelf.mjs <new export dir> [cache dir] [--reuse-web=<published art dir>] [--districts=<community repo> [--web] [--components=<approved kit> [--grove=<approved variants>]] | kind or id ...]')
const output=resolve(dest),cache=resolve(cacheFolder??join(output,'cache'))
const library=fileURLToPath(new URL('.',import.meta.url))
const world=compile(loadSources('campus'),'campus')
const {rows,...audit}=artDirectory(world,'.',true)
if(audit.issues.length){
  console.error(audit.issues)
  throw Error('Resolve missing, stale or unexpected dependencies before rendering the catalogue')
}
const fit=surfaceFor(world).layers.fit
const [filename,nav,list]=['五山校园美术库.html','美术资源索引.json','全项目文件表.json'].map(n=>join(output,n))
const data={schema:1,map:world.id,version:world.version,...audit,rows}
const sources=repo?districtSources(repo,data):null
const parts=components?partBook(components,data,grove):[]
const count=parts.length
const engineering=join(output,'共建工程索引.json')
const {outputFiles}=await build({entryPoints:[join(library,'shelf-render.mjs')],write:false,
  bundle:true,platform:'browser',format:'iife',minify:true,target:'es2022'})
const script=outputFiles[0].text
const stamp=createHash('sha256').update(script).digest('hex')
const hash=s=>createHash('sha256').update(s).digest('hex')
const photos={}
const previous=previousPreviews(reuse),inputsByKey={}
let reused=0
const scenes=JSON.parse(readFileSync(join(library,'plates/index.json'),'utf8'))
mkdirSync(cache,{recursive:true})
function sample(row){
  const {id,kind,files,detail}=row
  if(scope.length&&!scope.includes(kind)&&!scope.includes(id))return
  // An installed light, print or window assembly has no repeat pitch.
  // Its sample is a real game view with a recorded camera and light state.
  const shot=scenes[id]
  if(kind==='finish'&&shot){
    if(!/^[a-zA-Z0-9_-]+$/.test(shot.key))throw Error('Invalid scene key '+id)
    const bytes=readFileSync(join(library,'plates',shot.key+'.jpg'))
    if(hash(bytes)!==shot.sha256||bytes[0]!==255||bytes[1]!==216)throw Error('Wrong scene plate '+id)
    photos[id]={id,scene:shot,image:'data:image/jpeg;base64,'+previewJPEG(bytes).toString('base64')}
    return
  }
  const item={id,kind,spec:detail.spec}
  if(kind==='flight'){
    const bytes=gunzipSync(readFileSync(files[0].path))
    const h=plateHeader(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
    item.data=bytes.subarray(h.start,h.split).toString('base64')
    item.mime=h.mime
  }else if(kind==='model')item.data=readFileSync(files[0].path).toString('base64')
  else if(kind==='apron'){
    const record=fit.frontages.find(a=>'apron.'+a.spec.id===id)
    item.spec=record.spec
    item.data=Buffer.from(record.data).toString('base64')
  }else if(kind==='finish'&&id!=='floor.authored'){
    if(!Array.isArray(item.spec?.pitch))throw Error('Provide a pitch or a recorded scene for '+id)
    item.size=fit.palette.size
    item.data=item.spec.channel?Buffer.from(fit.palette.data).toString('base64'):''
  }else if(!['tree','cover'].includes(kind))return
  return item
}
const browser=await launch()
try{
  const page=await browser.newPage({offline:true,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  await page.addScriptTag({content:script})
  for(const row of rows){
    const task=sample(row)
    if(!task)continue
    const key=hash(stamp+JSON.stringify(task))
    // Give a verified public image precedence over a local, GPU-specific rerender.
    const prior=previous(key,row.id)
    const path=join(cache,key+'.json')
    if(!prior&&!existsSync(path)){
      console.log('Render',row.id)
      const photo=await page.evaluate(args=>window.paintSample(args),task)
      if(errors.length)throw Error(errors.join('\n').slice(0,1024))
      if(!/^data:image\/webp;base64,/.test(photo.image)||photo.image.length<850)throw Error('Empty sample '+row.id)
      writeFileSync(path,JSON.stringify({id:row.id,...photo}),{flag:'wx'})
    }
    const photo=prior??JSON.parse(readFileSync(path,'utf8'))
    if(photo.id!==row.id||!/^data:image\/webp;base64,[a-zA-Z0-9+/=]+$/.test(photo.image))throw Error('Invalid cache '+row.id)
    if(prior)reused++
    if(online)inputsByKey[key]=previewEntry(photo)
    photos[row.id]=photo
  }
}finally{await browser.close()}
console.log(Object.keys(photos).length,'previews',rows.length,'entries')
if(reuse)console.log('Verified published previews reused',reused)
if(!scope.length){
  const files=await inventory(resolve('.'),{withSources:true})
  const registered=new Map(files.assets.map(f=>[f.id,f]))
  const found=new Set()
  for(const r of rows){
    for(const ref of [...r.files,...(r.detail.volumes||[]).flatMap(v=>v.files)]){
      const f=registered.get(ref.id)
      if(!f||ref.path!==f.file||ref.bytes!==f.bytes||ref.sha256&&ref.sha256!==f.sha256)
        throw Error('Rebuild or register the actual file before export '+ref.path)
      found.add(ref.id)
    }
  }
  if(found.size!==data.files||registered.size!==files.assets.length)throw Error('Incomplete file registry')
  const names=Object.fromEntries(world.entities.filter(r=>r.name).map(r=>[r.id,r.name]))
  const used=new Set(rows.flatMap(row=>[...row.hosts,...row.uses.map(v=>v.id)]))
  const labels=Object.fromEntries(Object.entries(names).filter(([id])=>used.has(id)))
  const template=readFileSync(join(library,'shelf.html'),'utf8')
  const render=(html,content)=>html.replace('/*CATALOGUE*/',()=>JSON.stringify(content).replaceAll('<','\\u003c'))
  const page=render(count?entry(template,false,count):template,{data,photos,labels,files,sources})
  const web=join(output,'web')
  if([filename,nav,list,engineering,...(online?[web]:[])].some(p=>existsSync(p)))throw Error('Choose an empty export directory')
  mkdirSync(output,{recursive:true})
  writeFileSync(list,JSON.stringify(files,null,2)+'\n',{flag:'wx'})
  writeFileSync(nav,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
  if(sources){
    const {counts}=sources.register
    writeFileSync(engineering,JSON.stringify(sources.register,null,2)+'\n',{flag:'wx'})
    console.log('District sources',counts)
    for(const p of sources.register.projects)for(const link of p.matches)if(link.via==='revision')
      console.warn('Review changed source',JSON.stringify([link.id,...(link.changed?.length?link.changed:[link.path])]))
  }
  writeFileSync(filename,page,{flag:'wx'})
  if(online){
    // Same snapshot, same media bytes. Only this edition requests nearby
    // thumbnails on demand. No model, cache or user work directory is copied.
    const previews=join(web,'preview')
    mkdirSync(previews,{recursive:true})
    writeFileSync(join(previews,'inputs.json'),JSON.stringify({schema:1,items:inputsByKey}),{flag:'wx'})
    const written=new Set()
    function thumbnail(uri){
      const match=/^data:image\/(webp|jpeg);base64,([a-zA-Z0-9+/=]+)$/.exec(uri)
      if(!match)throw Error('Unrecognized preview type')
      const bytes=Buffer.from(match[2],'base64')
      const file=hash(bytes).slice(0,24)+(match[1]==='webp'?'.webp':'.jpg')
      if(!written.has(file))writeFileSync(join(previews,file),bytes,{flag:'wx'})
      written.add(file)
      return './preview/'+file
    }
    const shots=Object.fromEntries(Object.entries(photos).map(([key,p])=>[key,{...p,image:thumbnail(p.image)}]))
    const images=Object.fromEntries(Object.entries(sources.images).map(([path,uri])=>[path,thumbnail(uri)]))
    const favicon=join(repo,'tools/landing/icons/favicon.svg')
    let shell=template.replace('img-src data:',"img-src 'self'")
    if(existsSync(favicon)){
      writeFileSync(join(web,'favicon.svg'),readFileSync(favicon),{flag:'wx'})
      shell=shell.replace('<title>','<link rel="icon" href="favicon.svg" type="image/svg+xml">\n<title>')
    }
    const onlinePage=render(count?entry(shell,true,count):shell,{
      data,photos:shots,labels,files,sources:{register:sources.register,images}})
    if(onlinePage.includes('data:image/'))throw Error('Unresolved inline preview')
    for(const [name,path] of [['campus',nav],['files',list],['projects',engineering]])
      writeFileSync(join(web,name+'.json'),readFileSync(path),{flag:'wx'})
    writeFileSync(join(web,'index.html'),onlinePage,{flag:'wx'})
    console.log('Web',written.size,'previews',Buffer.byteLength(onlinePage),'bytes of HTML')
  }
  if(components)await partShelf(parts,data,output,online)
  console.log(filename,Buffer.byteLength(page),'bytes')
}
