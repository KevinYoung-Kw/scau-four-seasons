// SPDX-License-Identifier: MIT
import {gzipSync} from 'node:zlib'

// zlib writes the build host's OS tag at byte 9. Keep the tag from the
// published campus so an identical bake on another OS retains its URL.
// Only use on a new, single-member buffer. Never rewrite signed inputs.
export function siteGzip(input,options){
  const out=gzipSync(input,options)
  if(out[0]!==31||out[1]!==139||out[2]!==8||out[3]!==0)throw Error('Unexpected gzip header')
  out[9]=19
  return out
}
