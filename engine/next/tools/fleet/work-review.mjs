// SPDX-License-Identifier: MIT
// Offscreen Chrome camera checks. No dev server, proxy meshes or synthetic
// UVs. Each frame is rendered from the rider and mount geometry in WebGL.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {build} from 'esbuild'

const path='local/v15/rebind/'
const out=path+'fleet-review/'
mkdirSync(out,{recursive:true})
const read=n=>readFileSync(path+n)
const binary=n=>read(n+'.glb').toString('base64')
const entry=`
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {transfer} from './next/tools/fleet/work-transfer.mjs'
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(540,475)
renderer.setPixelRatio(1)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=1.05
const parse=async b=>(await new GLTFLoader().parseAsync(Uint8Array.from(atob(b),v=>v.charCodeAt(0)).buffer,'')).scene
window.review=async ({m,rig,b})=>{
  const {step,count,exitCount,lock,anchor,root}=transfer(m,await parse(rig),await parse(b))
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(31,540/475,.007,100)
  scene.background=new T.Color(0xe2ecf6)
  const sun=new T.DirectionalLight(0xfff6e9,2.4)
  sun.position.set(3,6,2)
  const rim=new T.DirectionalLight(0xe2efff,1.4)
  rim.position.set(-4,2,-5)
  const floor=new T.Mesh(new T.PlaneGeometry(16,16),new T.MeshStandardMaterial({color:0x99b1b4}))
  floor.rotation.x=-Math.PI/2;floor.position.y=-.005
  scene.add(anchor,root,sun,rim,new T.HemisphereLight(0xfffdff,0xabb5c6,1.88),floor)
  function snap(centre,delta){
    camera.position.copy(centre).add(new T.Vector3(...delta))
    camera.lookAt(centre)
    camera.updateMatrixWorld()
    renderer.render(scene,camera)
    return renderer.domElement.toDataURL('image/jpeg',.96).split(',')[1]
  }
  const images={},p=new T.Vector3(0,1,m.seats[0].hip[2]+.16)
  const handle=i=>root.getObjectByName('Grip'+i).getWorldPosition(new T.Vector3())
  const portrait=(name,dir)=>images[name]=snap(p,dir)
  for(let j=0;j<=Math.ceil(count);j++){
    step(Math.min(1,j/count))
    for(const t of [.43,.62,.77])if(Math.round(count*t)===j)portrait('up'+t*100,[2.9,.77,1.68])
  }
  portrait('rider',[3.4,.55,.52])
  images.hand=snap(handle(0),[.31,.22,.09])
  images.side=snap(handle(1),[-.295,.035,.062])
  images.above=snap(handle(0),[.03,.39,-.05])
  for(let j=1;j<=80;j++){
    step(1,lock*Math.sin(j*Math.PI/40))
    if(j===20||j===60){
       const i=j===20?1:0,s=i?-1:1
       const post=m.id==='f76Post'
       const target=handle(i).add(new T.Vector3(0,post?.025:0,post?.022:0))
       images['turn'+i]=snap(target,post?[-s*.211,.273,.098]:[s*.295,.14,.14])
       portrait('rider'+i,[s*2.7,1.1,2.36])
    }
  }
  for(let j=0;j<=Math.ceil(exitCount);j++){
    step(Math.max(0,1-j/exitCount),0,true)
    for(const t of [.84,.66,.5])if(Math.round(exitCount*(1-t))===j)portrait('down'+t*100,[2.85,.95,-1.24])
  }
  return images
}
`
const result=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,format:'iife',platform:'browser',write:false,logLevel:'warning'})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error(e.message.slice(0,300)))
  page.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(0,300))})
  await page.addScriptTag({content:result.outputFiles[0].text})
  for(const id of (process.argv.length>2?process.argv.slice(2):['f76Orchard','f76Post','hsCanopyTrike'])){
    const frames=await page.evaluate(args=>window.review(args),{m:JSON.parse(read('fleet/'+id+'.json')),b:binary('fleet/'+id),rig:binary('ning')})
    for(const [key,data] of Object.entries(frames))writeFileSync(out+id+'-'+key+'.jpg',Buffer.from(data,'base64'))
    console.log(id,Object.keys(frames))
  }
}finally{await browser.close()}
