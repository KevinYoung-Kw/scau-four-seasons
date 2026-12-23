// SPDX-License-Identifier: MIT
import {readFileSync} from 'node:fs'
import {siteGzip} from '../siteGzip.mjs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
import {audioPacks,readClips,type AudioPack} from '../../src/content/audioBank'

function residuals(data:Int16Array,order:number){
  const n=data.length,dst=Buffer.alloc(n*2)
  let prev=0,prev2=0
  for(let i=0;i<n;i++){
    const diff=data[i]-(order===2?2*prev-prev2:order===1?prev:0)
    dst[i]=diff;dst[n+i]=diff>>8
    prev2=prev;prev=data[i]
  }
  return dst
}
export function gameAudio(folder='content/audio'){
  const manifest=JSON.parse(readFileSync(folder+'/index.json','utf8'))
  assert(manifest.schema===1&&manifest.rate===44100&&manifest.clips.length>0)
  const banks=new Map<AudioPack,Buffer>(),keys=new Set<string>(),families=new Map<string,AudioPack>()
  for(const bank of audioPacks){
    const rows=[],body=[],originals=new Map<string,Buffer>()
    for(const clip of manifest.clips){
      const {id,group,frames,source,sha256}=clip
      if(clip.bank!==bank)continue
      assert(/^[a-z][a-z0-9-]{0,39}$/.test(id)&&!keys.has(id),id)
      assert(!families.has(group)||families.get(group)===bank,group)
      keys.add(id);families.set(group,bank)
      assert(manifest.takes[source]?.frames>=clip.stop&&clip.start>=0&&clip.stop-clip.start-clip.crossfade===frames,id)
      const data=readFileSync(folder+'/'+id+'.wav')
      assert.equal(createHash('sha256').update(data).digest('hex'),sha256,id)
      assert(data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,16)==='WAVEfmt '&&
        data.readUInt16LE(20)===1&&data.readUInt16LE(22)===1&&data.readUInt32LE(24)===manifest.rate&&
        data.readUInt16LE(34)===16&&data.toString('ascii',36,40)==='data'&&
        data.readUInt32LE(40)===frames*2&&data.length===44+frames*2,id)
      const pcm=new Int16Array(frames)
      for(let i=0;i<frames;i++)pcm[i]=data.readInt16LE(44+i*2)
      originals.set(id,data.subarray(44))
      const options=[0,1,2].map(order=>{
        const bytes=residuals(pcm,order)
        return {order,bytes,size:siteGzip(bytes,{level:1}).byteLength}
      })
      const best=options.sort((a,b)=>a.size-b.size)[0]
      rows.push([id,group,frames,best.order]);body.push(best.bytes)
    }
    const table=Buffer.from(JSON.stringify({rate:manifest.rate,clips:rows}))
    const header=Buffer.from([87,65,70,49,0,0,0,0])
    header.writeUInt32LE(table.byteLength,4)
    const raw=Buffer.concat([header,table,...body])
    const decoded=readClips(Uint8Array.from(raw).buffer)
    assert.equal(decoded.length,rows.length)
    for(const c of decoded){
      const expected=originals.get(c.id)!
      assert.equal(c.pcm.length*2,expected.length)
      for(let i=0;i<c.pcm.length;i++)if(c.pcm[i]!==expected.readInt16LE(i*2))throw Error('PCM mismatch: '+c.id)
    }
    banks.set(bank,siteGzip(raw,{level:9}))
  }
  assert.equal(keys.size,manifest.clips.length)
  return {banks,families}
}
