// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync,gunzipSync} from 'node:zlib'
import {siteGzip} from './siteGzip.mjs'

test('fresh site gzip has the published OS tag without changing the payload or deflate stream',()=>{
  const input=Buffer.from('五山校园 '.repeat(143))
  for(const level of [1,6,7,8,9]){
    const native=gzipSync(input,{level})
    const built=siteGzip(input,{level})
    assert.equal(built[9],19)
    native[9]=19
    assert.deepEqual(native,built)
    assert.deepEqual(gunzipSync(built),input)
  }
})
