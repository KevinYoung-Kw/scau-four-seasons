// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {previousPreviews,previewEntry} from './preview-cache.mjs'

test('only verified published previews of the same render inputs can be reused',t=>{
  const home=mkdtempSync(join(tmpdir(),'wushan-art-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const base=join(home,'preview')
  mkdirSync(base)
  const bytes=Buffer.from('RIFF....WEBPpreview fixture')
  const photo={id:'test',image:'data:image/webp;base64,'+bytes.toString('base64'),metres:[1,2,3]}
  const entry=previewEntry(photo),key='a'.repeat(64)
  const path=join(base,entry.sha256.slice(0,24)+'.webp')
  const index=join(base,'inputs.json')
  writeFileSync(index,JSON.stringify({schema:1,items:{[key]:entry}}))
  writeFileSync(path,bytes)
  const reuse=previousPreviews(home)
  assert.deepEqual(reuse(key,'test'),photo)
  assert.equal(reuse(key,'other'),undefined)
  assert.equal(reuse('b'.repeat(64),'test'),undefined)
  assert.equal(previousPreviews()(key,'test'),undefined)
  writeFileSync(path,Buffer.from('RIFF....WEBPdifferent render'))
  assert.equal(reuse(key,'test'),undefined)
  rmSync(path)
  assert.equal(reuse(key,'test'),undefined)
  if(process.platform!=='win32'){
    writeFileSync(join(home,'out.webp'),bytes)
    symlinkSync(join(home,'out.webp'),path)
    assert.equal(reuse(key,'test'),undefined)
  }
  assert.throws(()=>previewEntry({...photo,metres:[NaN,1,2]}))
})
