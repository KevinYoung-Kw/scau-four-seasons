import {build} from 'esbuild'
import {arrival} from './arrival.mjs'
import {createHash} from 'node:crypto'
import {createWriteStream,mkdirSync,readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {once} from 'node:events'
import {dirname} from 'node:path'
import {siteGzip} from './siteGzip.mjs'
import {register} from 'tsx/esm/api'
register()
const {compile,hash,packSchema}=await import('../src/content/compiler.ts')
const {readSpatialAsset}=await import('../src/content/compileAtlas.ts')
const {activeModels}=await import('../src/content/modelRefs.ts')
const {loadSources}=await import('../src/content/load.ts')
const dev=process.argv.includes('--dev')
const movement=process.argv.includes('--movement')
if(movement&&!dev)throw Error('Movement preview requires an HTTP development build')
const only=process.argv.find(arg=>arg.startsWith('--map='))?.slice(6)
if(only&&!/^[a-z][a-z0-9_.-]{0,63}$/i.test(only))throw Error('Invalid map id')
const disabled=process.argv.filter(arg=>arg.startsWith('--without=')).flatMap(arg=>arg.slice(10).split(','))
const {communityRules}=await import('./rooms/rules.ts')
const sourced=loadSources(only)
if((!only||only==='campus')&&process.argv.includes('--community')){
  const {communityInputs}=await import('../src/content/community.ts')
  const examples=process.argv.filter(a=>a.startsWith('--example-pack=')).map(a=>a.slice('--example-pack='.length))
  sourced.push(...communityInputs('..',examples))
}
const maps=Array.from(new Set(sourced.map(input=>input.data.map))).sort()
const offline={},manifest={schema:1,maps:{},player:'',files:{}},artifacts={}
if(!maps.length)throw Error('No matching maps')
const out=only?'dist/worlds/'+only+'/':'dist/'
function emit(path,data,compress=false){
  const dest=out+path
  const bytes=Buffer.isBuffer(data)?data:Buffer.from(data)
  const ref={bytes:bytes.byteLength,sha256:hash(bytes)}
  if(artifacts[path]&&artifacts[path].sha256!==ref.sha256)throw Error('Conflicting output '+path)
  artifacts[path]=ref
  // Repair even an equal-length corrupt cache entry. Never reuse by name alone.
  if(!existsSync(dest)||!readFileSync(dest).equals(bytes)){
    mkdirSync(dirname(dest),{recursive:true})
    writeFileSync(dest+'.tmp',bytes)
    renameSync(dest+'.tmp',dest)
  }
  if(compress)emit(path+'.gz',siteGzip(bytes,{level:dev?2:9}))
  return ref
}
function payload(key,data,page=false){
  const ref=emit(key,data)
  // Geometry pages already carry a byte length and digest in the compiled
  // definition. Avoid embedding a second 4,000-entry directory in index.html.
  if(!page)manifest.files[key]=ref
  if(!dev)offline[key]=data.toString('base64')
  return key
}
function campus(atlas,raw){
  let offset=4+raw.readUInt32LE()
  for(const row of atlas.pages){
    const key='campus/pages/'+row[11]+'.gz'
    const bytes=raw.subarray(offset,offset+row[10])
    payload(key,bytes,true);offset+=row[10]
  }
  if(offset!==raw.byteLength)throw Error('Render archive size mismatch')
  for(const file of atlas.textures)media(file.path,file)
  console.log('Campus',atlas.pages.length,'render pages',atlas.triangles,'contact faces')
  return {contact:media(atlas.contact.path,atlas.contact),navigation:atlas.navigation&&media(atlas.navigation.path,atlas.navigation),
    cover:atlas.cover&&media(atlas.cover.path,atlas.cover),finishes:atlas.finishes&&media(atlas.finishes.path,atlas.finishes),
    layers:atlas.layers?.map(f=>media(f.path,f))}
}
const sent=new Map()
function media(path,expected){
  if(!sent.has(path)){
    const data=readFileSync('public/'+path)
    const key=path.replace('.gz','.'+hash(data).slice(0,12)+'.gz')
    sent.set(path,payload(key,data))
  }
  const key=sent.get(path),ref=manifest.files[key]
  if(expected&&(expected.sha256!==ref.sha256||expected.bytes!==ref.bytes))
    throw Error('Asset changed during compilation '+path)
  return key
}
manifest.player=media('models/player.bin.gz')
// Optional player models are independent of the resident atlas below.
if(maps.includes('campus')&&!disabled.includes('campus.people')&&!process.argv.includes('--no-cast'))
  manifest.characters=(await import('./art/cast.mjs')).shipCast(media)
// Optional positional audio streams after the critical world and
// character. The same fingerprints and payloads are used in the HTML.
manifest.audio={}
const {banks:audioFiles}= (await import('./audio/pack.ts')).gameAudio()
for(const [bank,bytes] of audioFiles){
  const key='models/foley-'+bank+'.bin.'+hash(bytes).slice(0,12)+'.gz'
  manifest.audio[bank]=payload(key,bytes)
}
let vehicleRig=false
for(const map of maps){
  const def=compile(sourced.filter(s=>s.data.map===map),map,{disabled})
  // On-demand media. The game and the self-contained HTML use the same
  // hash-checked bytes. Do not ship any of it in a world with no cabinet.
  for(const {rhythm} of def.entities){
    if(!rhythm)continue
    const records=manifest.records??={}
    for(const song of ['jackets',...rhythm.songs]){
      if(records[song])continue
      const bytes=readFileSync('art/ripple/'+song+(song==='jackets'?'.webp':'.mp3'))
      const key='models/ripple-'+song+'.'+hash(bytes).slice(0,12)+'.bin'
      records[song]=payload(key,bytes)
    }
  }
  const portraits=def.entities.some(e=>e.resident)
  const {shipCharacterFiles}=await import('./avatar/registry.ts')
  const guestBodies=shipCharacterFiles(def,payload,process.argv.includes('--builtin-avatars'))
  if(portraits)manifest.atelier=media('models/atelier.bin.gz')
  const raw=def.atlas&&readSpatialAsset(def.atlas.geometry)
  const paths={},details={},presentation={},practicals={},surface=def.atlas&&campus(def.atlas,raw)
  const profile='content/authoring/campus-art.json'
  const cards=map==='campus'&&existsSync(profile)?JSON.parse(readFileSync(profile,'utf8')):{}
  const vehicleDetails=[...new Set(def.entities.flatMap(e=>e.view?.detailAsset?[e.view.detailAsset]:[]))]
  const fine=def.models.huizeDetail
  if(fine&&def.models.huize)media(fine.path,fine)
  for(const [key,value] of activeModels(def)){
    paths[key]=media(value.path,value)
    if(existsSync('content/lighting/'+key+'.json')){
      const {fixtureFile}=await import('./lighting/practicals.ts')
      const lights=fixtureFile(key,value,payload)
      if(lights)practicals[key]=lights
    }
    const card=cards[key]
    if(card?.model===value.sha256&&card.path==='campus/art/'+key+'.json.gz')
      presentation[key]=media(card.path,card)
    const bike=def.entities.find(e=>e.ride&&e.view?.asset===key)
    if(bike){
      // Generated rigs carry authored normals, materials and semantic nodes.
      // Vertex-colour index reduction would damage UVs and split hinges.
      if(/^models\/ws_[a-f0-9]{24}\.glb\.gz$/.test(value.path)||bike.view.detailAsset||bike.ride.cabin||bike.tags?.includes('commuter')){vehicleRig=true;continue}
      const {detail}=await import('./detail.mjs')
      const data=await detail(value,bike.ride.stand)
      details[key]=payload('models/'+key+'.lod.'+hash(data).slice(0,12)+'.gz',data)
    }
  }
  if(map==='campus'&&def.atlas&&existsSync('content/vehicles/stock.json')){
    const {projectStock}=await import('./campus/stock-render.ts')
    const catalogue={geometry:def.atlas.geometry.sha256,units:[]}
    for(const file of ['stock','commuter','coach-parked','street-parked']){
      const path='content/vehicles/'+file+'.json'
      if(!existsSync(path))continue
      const collection=JSON.parse(readFileSync(path,'utf8'))
      if(collection.geometry!==catalogue.geometry)throw Error('Rebuild vehicle page masks for '+file)
      catalogue.units.push(...collection.units)
    }
    const stock=projectStock(catalogue,
      def.atlas,new Set(def.entities.filter(e=>e.ride).map(e=>e.id)))
    if(stock)def.atlas={...def.atlas,stock}
  }
  const visual=def.atlas?.stock?'.'+hash(JSON.stringify(def.atlas.stock)).slice(0,12):''
  const path='maps/'+map+'.'+def.version.slice(0,12)+visual+'.json'
  manifest.files[path]=emit(path,JSON.stringify(def),true)
  if(!dev)offline[path]=def
  const regions=map==='campus'&&def.atlas?.layers?.length&&!process.argv.includes('--eager-sites')?
    (await import('./campus/model-regions.ts')).modelRegions(def)?.filter(r=>r.asset!=='huize'||!fine):undefined
  const mods=communityRules(sourced,map,disabled)
  manifest.maps[map]={roomProtocol:2,...mods.length&&{mods},title:def.title,version:def.version,paths,details,path,surface,regions,...Object.keys(practicals).length&&{practicals},...Object.keys(presentation).length&&{presentation},
    ...maps.length>1&&{portraits},...guestBodies&&{guestBodies},...vehicleDetails.length&&{vehicleDetails}}
  if(map==='campus'&&def.atlas?.cover){
    // Optional presentation only. Never put aerial art in the physics or save key.
    const receipt='content/authoring/overflight.json'
    if(existsSync(receipt)&&!disabled.length){
      const card=JSON.parse(readFileSync(receipt,'utf8'))
      if(card.schema!==1||card.geometry!==def.atlas.geometry.sha256||card.contact!==def.atlas.contact.sha256)
        throw Error('Re-export the relief plate after replacing the source terrain')
      const aerial=readFileSync('public/campus/overflight.bin.gz')
      if(aerial.length!==card.bytes||hash(aerial)!==card.sha256)throw Error('Corrupt relief plate')
      manifest.maps[map].overflight=payload('campus/overflight.'+card.sha256.slice(0,12)+'.bin.gz',aerial)
      const sectors='content/authoring/flight-regions.json'
      if(existsSync(sectors)){
        const catalog=JSON.parse(readFileSync(sectors,'utf8'))
        if(catalog.schema!==1||catalog.source.geometry!==card.geometry||catalog.source.contact!==card.contact)
          throw Error('Aerial regions do not match the terrain')
        manifest.maps[map].sectors=catalog.tiles.map(({box,file,bytes,sha256})=>{
          if(!/^sector-[-0-9]+-[-0-9]+\.bin\.gz$/.test(file))throw Error('Invalid aerial sector')
          const data=readFileSync('public/campus/flight/'+file)
          if(data.length!==bytes||hash(data)!==sha256)throw Error('Corrupt aerial sector '+file)
          return {box,path:payload('campus/flight/'+sha256.slice(0,16)+'.bin.gz',data)}
        })
      }
    }
    const {bakeFields}=await import('./lighting/bake.ts')
    manifest.maps[map].lighting=bakeFields(def.atlas,raw,payload)
  }
  console.log(map,def.version.slice(0,12),def.entities.length+' entities',def.rules.length+' rules')
}
emit('schema/pack.schema.json',JSON.stringify(packSchema(),null,2),true)
const all=Object.values(manifest.maps)
const spatial=all.some(m=>m.surface),models=all.some(m=>Object.keys(m.paths).length)
const inert=value=>JSON.stringify(value).replaceAll('<','\\u003c')
// A review copy can open on a particular actor and station. Only the
// double-clickable file receives the defaults. Shared builds stay neutral.
const previewActor=process.argv.find(arg=>arg.startsWith('--offline-cast='))?.split('=')[1]
const previewStation=process.argv.find(arg=>arg.startsWith('--offline-location='))?.split('=')[1]
if((previewActor||previewStation)&&(dev||only!=='campus'||
   previewActor&&!manifest.characters?.some(a=>a.id===previewActor||a.clothes.some(o=>o.id===previewActor))||
   previewStation&&!/^[a-z][a-z0-9_.-]{0,79}$/.test(previewStation)))throw Error('Invalid offline campus preview')
const preview=previewActor||previewStation?{character:previewActor,arrival:previewStation}:undefined
const directory=(extra)=>'<script type="application/json" id="wushan-build">'+inert(extra?{...manifest,preview:extra}:manifest)+'</script>'
const compact=process.argv.includes('--contact-wire')
// The launcher belongs to the phone. The larger journal is a single
// verified, non-blocking resource shared by the online and offline builds.
const tile=maps.includes('campus')?'data:image/webp;base64,'+readFileSync('art/footprints/app.webp','base64'):''
if(tile){
  const ids=['bridge','secret','medal','garage','car','walk','ball','timer','badminton',
    'bike','bus','hand','up','ride','goal','golden','box','pavilion','pass','lake',
    'parking','lobby','court','hall','station','pitch','canteen','garden']
  const photos=Object.fromEntries(ids.map(id=>[id,readFileSync('art/footprints/'+id+'.webp','base64')]))
  const data=siteGzip(JSON.stringify(photos),{level:9})
  manifest.prints=payload('campus/prints.'+hash(data).slice(0,12)+'.gz',data)
}
// Freeze the standalone manifest after every shared asset has been registered.
// The HTTP transfer codec below then augments its own directory only.
const nativeDirectory=compact||preview?directory(preview):''
const worker=compact?await (await import('./contactDelivery.mjs')).contactDelivery(manifest,emit,out,hash):''
// The same typed-array placement routine is included in the standalone
// and web clients. File hosts without workers use the cooperative path.
const partitionWorker=spatial&&models?(await build({
  entryPoints:['src/view/partitionWorker.ts'],bundle:true,platform:'browser',
  format:'iife',write:false,minify:!dev,target:['es2022','safari17','chrome118']
})).outputFiles[0].text:''
// Use Three's geometry exports only. The background sculptor does not own
// a renderer, shader programs or a second WebGL context.
const portraitWorker=maps.includes('campus')&&models?(await build({
  entryPoints:['src/view/atelier/shapesWorker.ts'],bundle:true,platform:'browser',
  format:'iife',write:false,minify:!dev,target:['es2022','safari17','chrome118'],
  alias:{three:'three/src/Three.Core.js'}
})).outputFiles[0].text:''
const client=(decoder='')=>build({
  inject:maps.includes('campus')?['src/adapters/campusView.ts']:[],
  entryPoints:['src/app/index.ts'],bundle:true,platform:'browser',format:'iife',outdir:'dist',write:false,
  target:['es2022','safari17','chrome118'],minify:!dev,charset:'utf8',legalComments:'external',metafile:true,
  define:{__MOVEMENT__:String(movement),__PORTRAIT_WORKER__:JSON.stringify(portraitWorker),__PARTITION_WORKER__:JSON.stringify(partitionWorker),__FOOTPRINT_TILE__:JSON.stringify(tile),__HANDSET_ICONS__:JSON.stringify('data:image/webp;base64,'+readFileSync('art/handset/apps.webp','base64')),__CONTACT_DECODER__:JSON.stringify(decoder),__BUILTIN_AVATARS__:String(process.argv.includes('--builtin-avatars')),__HAS_CAST__:String(!!manifest.characters?.length),__VEHICLE_RIG__:String(vehicleRig),__SPATIAL__:String(spatial),__GLB__:String(models)},loader:{'.woff2':'dataurl'}
})
const {outputFiles,metafile}=await client(worker)
const js=outputFiles.find(f=>f.path.endsWith('.js')).text
const css=outputFiles.find(f=>f.path.endsWith('.css'))?.text??''
const legal=[...outputFiles.filter(f=>f.path.endsWith('.LEGAL.txt')).map(f=>f.text),...[
  ...(maps.includes('campus')?['content/campus/CREDITS.md','content/campus/LICENSE-MIT','content/campus/LICENSE']:[]),
  ...(manifest.characters?.length||maps.includes('campus')?['art/NOTICE.md']:[]),
  ...(manifest.records?['art/ripple/NOTICE.md']:[]),
  ...(manifest.atelier?['art/atelier/NOTICE.md','art/atelier/upstream/LICENSE.ASSETS.md']:[]),
  // The trolley is rebuilt in the client. Both the file and HTTP edition
  // also carry its editable, unminified dimensions and component list.
  ...(maps.includes('campus')?['art/vehicles/campus-cart.json','art/vehicles/zijing-shuttle.json']:[]),
  'node_modules/uqr/LICENSE','node_modules/lucide/LICENSE','node_modules/three/LICENSE','node_modules/fflate/LICENSE','node_modules/meshoptimizer/LICENSE.md',...(maps.includes('campus')?['content/campus/Apache-2.0.txt']:[])
].map(path=>readFileSync(path,'utf8'))].join('\n\n')
const script='engine.'+hash(js).slice(0,12)+'.js'
// A content-only change replaces a small data block and the changed map.
// The client remains byte-identical unless one of its actual inputs changes.
const webDirectory=directory()
const opening=arrival(emit)
const intro=readFileSync('src/app/arrival/start.js','utf8')
// The campus signature is part of this map's paper props. Keep independent
// SDK projects free of all university artwork, including the offline shell.
const signature=maps.includes('campus')?'<img hidden alt="" id="campus-signature" src="data:image/svg+xml;base64,'+
  readFileSync('content/campus/scau-logo-green.svg').toString('base64')+'">':''
function shell(offline){
  return readFileSync('src/app/index.html','utf8').replace('/*CSS*/',()=>css+'\n'+opening.css)
    .replace('<!--ARRIVAL-->',()=>signature+opening.page(offline)+'<script>'+intro+'</script>')
}
const ref=emit(script,js,true)
const integrity='sha256-'+Buffer.from(ref.sha256,'hex').toString('base64')
const hints=new Set([manifest.player])
if(all.length===1){
  // Do not speculate on which map a multi-world query string will select.
  const m=all[0]
  if(manifest.atelier)hints.add(manifest.atelier)
  const deferred=new Set(m.regions?.map(r=>r.asset))
  for(const key of m.vehicleDetails??[])deferred.add(key)
  const first=Object.entries(m.paths).filter(([k])=>!deferred.has(k)).slice(0,2).map(([,p])=>p)
  for(const p of [m.path,...Object.values(m.surface??{}).flat(),...first])if(p)hints.add(p)
}
const contactHints=worker?(await import('./contactDelivery.mjs')).wireHints(hints,manifest):''
const links=contactHints+[...hints].filter(p=>!manifest.transfer?.[p]).map(p=>'<link rel="preload" as="fetch" crossorigin="anonymous" href="./'+p+'">').join('')
const fail="document.getElementById('boot').classList.add('failed');document.querySelector('#boot span').textContent='引擎脚本加载失败，请刷新页面或重新获取完整版本'"
const start='<script src="./'+script+'" integrity="'+integrity+'" onerror="'+fail+'"></script>'
emit('NOTICE.txt',legal)
if(!dev){
  const name='五山引擎.html',target=out+name
  const f=createWriteStream(target+'.tmp'),checksum=createHash('sha256')
  const write=async s=>{checksum.update(s);if(!f.write(s))await once(f,'drain')}
  const [top,bottom]=shell(true).split('<!--JS-->')
  // Keep the standalone byte-identical whether or not HTTP transport is enabled.
  const packedJS=worker?(await client()).outputFiles.find(f=>f.path.endsWith('.js')).text:js
  await write(top+(nativeDirectory||webDirectory))
  await write('<script type="text/plain" id="wushan-notice">'+legal.replace(/<\/script/ig,'<\\/script')+'</script>')
  let i=0
  for(const key of Object.keys(offline)){
    const payload=offline[key]
    if(typeof payload==='string'){
      const id='payload-'+i++
      await write('<script type="application/octet-stream" id="'+id+'">'+payload+'</script>\n')
      offline[key]='#'+id
    }
  }
  await write('<script>window.__packed='+inert(offline)+';</script><script>'+packedJS.replace(/<\/script/ig,'<\\/script')+'</script>'+bottom)
  f.end()
  await once(f,'close')
  renameSync(target+'.tmp',target)
  artifacts[name]={bytes:f.bytesWritten,sha256:checksum.digest('hex')}
  console.log('Standalone',(f.bytesWritten/1048576).toFixed(2)+' MiB')
}
emit('index.html',shell(false).replace('</head>',links+'</head>').replace('<!--JS-->',()=>webDirectory+start),true)
const inputs=Object.values(metafile.outputs).find(o=>o.entryPoint)?.inputs??{}
const emitted=Object.fromEntries(Object.entries(inputs).filter(([,v])=>v.bytesInOutput).map(([k,v])=>[k,v.bytesInOutput]))
if(movement)await (await import('../next/tools/project.mjs')).stage(out,artifacts)
emit('meta.json',JSON.stringify({schema:1,dev,script,manifest,artifacts,arrival:opening.files,inputs:emitted}))
console.log('Client', Buffer.byteLength(js),'bytes', (siteGzip(js).length/1048576).toFixed(2)+' MiB gzip')
