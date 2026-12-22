// SPDX-License-Identifier: MIT
// Run after the standard production build, without loading the optional module.
import {readFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'

const root='dist/worlds/campus/'
const meta=JSON.parse(readFileSync(root+'meta.json','utf8'))
const pack=readFileSync('local/outing/五山突围.wspack')
const digest=b=>createHash('sha256').update(b).digest('hex')
const hash=digest(pack)
const base='local/market/v1/'
const catalog=JSON.parse(readFileSync(base+'catalog.json','utf8'))
assert.equal(catalog.format,'wushan.market.1')
const game=catalog.apps.find(item=>item.id==='wushan.breakout')
assert.equal(game.hash,hash)
assert.equal(game.bytes,pack.length)
assert.equal(game.world,meta.manifest.maps.campus.version,'Rebuild routes for the current campus')
const remote=base+game.id+'.'+game.hash+'.wspack'
assert.equal(digest(readFileSync(remote)),hash)
assert.equal(digest(gunzipSync(readFileSync(remote+'.gz'))),hash)
assert.equal(digest(readFileSync(base+game.id+'.'+game.cover+'.svg')),game.cover)
assert.equal(meta.dev,false,'Expected a standalone campus build')
const files=Object.keys(meta.artifacts)
const standalone='五山引擎.html'
assert.equal(meta.artifacts[standalone].bytes,statSync(root+standalone).size)
const inputs=Object.keys(meta.inputs)
assert.ok(inputs.includes('src/app/backpack.ts')&&inputs.includes('src/systems/campusBag.ts'))
for(const file of [...files,...inputs]){
  assert.doesNotMatch(file.replaceAll('\\','/'),/(^|\/)(optional|market|local\/(?:market|outing))\/|\.wspack$/i)
}
const js=readFileSync(root+meta.script,'utf8')
for(const keep of [hash,digest(JSON.stringify(game)),'应用市场','wushan.campus.bag.1','校园物资点'])assert.ok(js.includes(keep),'Missing '+keep)
assert.ok(readFileSync(root+'NOTICE.txt','utf8').includes('Denim Fabric 06'))
assert.ok(JSON.parse(pack.toString()).notice.includes('Metal Plate 02'))
for(const model of ['hiking.glb','duffel.glb']){
  assert.ok(js.includes(readFileSync('art/carry/'+model,'base64')))
}
const model=readFileSync('optional/art/commuter.glb')
const aircraft=gzipSync(model,{level:9}).toString('base64')
assert.ok(pack.includes(aircraft)&&!js.includes(aircraft)&&!js.includes(model.toString('base64')),'Aircraft must remain optional')
const skyline=readFileSync('local/outing/skyline.bin.gz')
const faces=gunzipSync(skyline).length/28
assert.ok(Number.isInteger(faces)&&faces>0)
assert.ok(pack.includes(skyline.toString('base64'))&&!js.includes(skyline.toString('base64')),'Far buildings must remain optional')
for(const marker of ['五山突围','wushan.outing.profile.1','联赛金章','.wo-lobby']){
  assert.ok(pack.includes(marker),'Update the optional marker '+marker)
  assert.ok(!js.includes(marker),'Optional content bundled into campus '+marker)
}
console.log('Campus standalone',meta.artifacts[standalone].bytes,'bytes, optional pack',pack.length,'bytes, builds separated')
