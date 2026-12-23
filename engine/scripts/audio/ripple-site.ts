// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'

/** Only the cuts selected by actual cabinets, and their shared album art,
 * are allowed out of the build. MP3 and WebP are already compressed. */
export function siteRecords(
  entities:{rhythm?:{songs:string[]}}[],records:Record<string,string>|undefined,
  files:Record<string,{sha256:string}>,check:(path:string)=>Buffer
){
  const names=new Set(entities.flatMap(e=>e.rhythm?.songs??[]))
  if(names.size)names.add('jackets')
  assert.deepEqual(Object.keys(records??{}).sort(),[...names].sort(),'Unmatched cabinet media')
  const paths=new Set<string>()
  for(const key of names){
    assert.match(key,/^[a-z][a-z0-9_-]*$/)
    const path=records![key]
    assert(Object.hasOwn(files,path),key)
    assert.equal(path,'models/ripple-'+key+'.'+files[path].sha256.slice(0,12)+'.bin')
    const data=check(path)
    if(key==='jackets'){
      assert.equal(data.toString('ascii',0,4),'RIFF')
      assert.equal(data.toString('ascii',8,12),'WEBP')
    }else assert.equal(data.toString('ascii',0,3),'ID3')
    paths.add(path)
  }
  return paths
}
