// SPDX-License-Identifier: MIT
// Isolated sharing view using the production DOM, QR and CSS. Both origins
// are fulfilled in-process. No LAN request, live ticket or browser clipboard.
import {launch} from '../chrome.mjs'
import {mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import assert from 'node:assert/strict'

const dir=resolve(process.env.QA_OUT||'local/shared-qa/qr')
mkdirSync(dir,{recursive:true})
const script=await build({stdin:{contents:`
import {buildDom} from './src/online/shell'
import {RoomPanel} from './src/online/panel'
import {CampusLink} from './src/online/link'
const root=buildDom(),link=new CampusLink('offline.sample'),panel=new RoomPanel(root,link,()=>panel.hide())
root.classList.toggle('touch',matchMedia('(pointer:coarse)').matches)
panel.open()
if(location.protocol==='http:'){
  link.state='online'
  link.id='p1'
  link.invite='c'.repeat(32)
  link.endpoint='ws://'+location.host+'/room'
  panel.change('room')
  panel.handle('share')
}
root.addEventListener('click',e=>{
  const action=e.target.closest('[data-wl]')?.dataset.wl
  if(action)panel.handle(action)
})
document.execCommand=()=>false
Object.defineProperty(navigator,"clipboard",{value:undefined})
`,resolveDir:process.cwd()},bundle:true,write:false})
const style=['src/app/style.css','src/online/rooms.css','src/online/hall.css','src/online/student.css'].map(n=>readFileSync(n,'utf-8')).join('\n')
const doc='<!DOCTYPE html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+style+'</style><body><script>'+script.outputFiles[0].text+'</script>'
const browser=await launch()
const ip='http://192.168.42.21:4188/',errors=[]
try{
 for(const [width,height] of [[1380,812],[932,430],[568,320],[320,568],[390,844]]){
  const desktop=width>1000
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:!desktop,hasTouch:!desktop})
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(6000)
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:doc}):r.abort())
  await p.emulateMedia({reducedMotion:'reduce'})
  await p.goto(ip)
  const qr=p.locator('#wl-qr')
  const rect=await qr.boundingBox()
  assert.ok(rect&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=height,'QR must be entirely in view')
  await p.mouse.move(-5,-5);await p.evaluate(()=>document.activeElement?.blur())
  await qr.screenshot({path:dir+'/code-'+width+'.png',animations:'disabled'})
  const press=k=>p.locator('[data-wl="'+k+'"]:visible').first().click()
  await press('copy')
  assert.equal(await p.locator('#wl-copy').inputValue(),ip+'#room='+'c'.repeat(32))
  assert.equal(await p.evaluate(()=>{const e=document.querySelector('#wl-copy');return e.selectionStart===0&&e.selectionEnd===e.value.length}),true)
  await press('back')
  assert.equal(await p.locator('#wl-copy').inputValue(),'')
  assert.equal(await p.locator('#wl-qr svg').count(),0)
  await p.goto('https://test.github.io/campus/')
  await press('create')
  assert.equal(await p.locator('#wl-start').isVisible(),true)
  await press('custom')
  await p.locator('#wl-address').fill('ws://127.0.0.1:4188')
  await press('save-address')
  assert.match(await p.locator('#wl-error').innerText(),/wss:/)
  await press('reset-address');assert.equal(await p.locator('#wl-start').isVisible(),true)
  await p.close()
  console.log(width,height,'QR, manual fallback, clear, static guidance OK')
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
