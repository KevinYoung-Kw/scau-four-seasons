// SPDX-License-Identifier: MIT
// Re-cut the three legally attributed game edits from the composer's
// downloads. Run manually from engine/ with the originals in a folder.
import {readFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'

const input=process.argv[2],out=process.argv[3]||'art/ripple'
if(!input)throw Error('usage: node scripts/audio/press-ripple.mjs originals [output]')
const sides=[
  ['Stargazer','lagoon',148,.5,76,49,-6,'6c907597d33405b0b637d1ae16d089e831614eb8521f53694635ebe92885324e'],
  ['Toothache_Volt','soda',192,.5,128,58,-7,'4500c47257bfd2994973fc0318e5eb6c8bc1d26b090e8dec455c7567fd6e68cb'],
  ['Aces','orbit',174,0,156,56,-6.25,'d4a6b46c300ce4d757430c508645998e192429da5adca6c1b29b33558836e8f5']
]
mkdirSync(out,{recursive:true})
for(const [file,id,bpm,phase,start,bars,trim,sha] of sides){
  const src=resolve(input,file+'.mp3')
  if(createHash('sha256').update(readFileSync(src)).digest('hex')!==sha)throw Error('Wrong record '+file)
  // Keep the last complete chorus, its musical resolution, a count-in and
  // the natural instrumental tail. Sample-domain trim avoids time-base / VBR seek drift.
  const beat=60/bpm,head=phase+(start-1)*4*beat,length=(bars*4+11)*beat
  const filter=['aresample=44100','atrim=start_sample='+Math.round(44100*head)+':end_sample='+Math.round(44100*(head+length)),
    'asetpts=N/SR/TB','volume='+trim+'dB','afade=t=in:st=0:d='+(.94*beat),
    'afade=t=out:st='+(length-beat*2)+':d='+(2*beat)].join(',')
  const dest=resolve(out,id+'.mp3')
  execFileSync('ffmpeg',['-loglevel','error','-n','-i',src,'-vn','-af',filter,'-map_metadata','-1','-ar','44100',
    '-ac','2','-c:a','libmp3lame','-b:a','160k','-write_xing','1','-metadata','artist=BarkTunes','-metadata',
    'title='+file.replaceAll('_',' '),'-metadata',
    'copyright=CC BY 4.0 | https://barktunes.jp/ | Excerpt, faded and gain adjusted',dest])
  console.log(file,bpm,head,length,readFileSync(dest).length)
}
