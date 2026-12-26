// SPDX-License-Identifier: MIT
// Reproduce the active, opaque WSP layers used by the client. Multi-floor support
// samples separately include attached GLBs, and never assume the highest roof is a road.
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'
import {flightInputs} from '../../../src/adapters/artSources'
import {spraysFor} from '../../../src/adapters/siteSprays'
import {plantingFor} from '../../../src/adapters/sitePlantings'
import {openGarageApron} from '../../../src/view/grounds/terrain'
import {fitPitch} from '../../../src/view/grounds/pitchFit'
import {trackBed} from '../../../src/view/botany/trackBed'
import {soilFans} from '../../../src/view/grounds/soilFans'
import {gradeOffsets} from './gradeOffsets'
import {trackCurb} from '../../../src/view/grounds/curb'
import {groundBackdrop} from '../../../src/view/groundBackdrop'
import {alignJoints} from '../../../src/view/joints'
import {drape,allowance} from '../../../src/view/botany/ground'
import {roadSurfaces} from '../../../src/view/roads'
import {pavingUnder} from '../../../src/view/botany/paving'
import {openSync,writeFileSync,writeSync,closeSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const [out,...args]=process.argv.slice(2)
const [x0,z0,x1,z1,step=.5]=args.map(Number)
// Local authoring samples also apply the client's final road and athletics
// adjustments. Preserve the original pre-fit inputs for the campus compiler.
const author=args.includes('--authoring')
const plan=author&&args.includes('--relief-plan')
if(author)assert(!args.includes('--source-road')&&!args.includes('--trial'))
const w=Math.ceil((x1-x0)/step),h=Math.ceil((z1-z0)/step)
assert.ok(out&&x1>x0&&z1>z0&&step>=.05&&w*h<3000000)
const d=compile(loadSources('campus'),'campus'),s=surfaceFor(d)!,atlas=d.atlas!
const overlay=args.includes('--source-road')?undefined:roadSurfaces(atlas)
// A mounted packet addresses the exact client ordinals, after the road,
// track and curb passes. Keep the pre-fit source tape unmodified.
const rendered=author||!!(overlay&&s.layers?.relief)
const pages=new SpatialPages(atlas,'.'),grove=plantingFor(atlas),boughs=grove&&spraysFor(atlas)
const plane=new Float32Array(w*h*5),tile=new Set<number>()
for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++){
  const x=x0+(i+.5)*step,z=z0+(j+.5)*step
  const info=s.describe([x,0,z])
  plane[k++]=s.height(x,z)
  plane[k++]=s.roadHeight(x,z)
  plane[k++]=+info.wet
  plane[k++]=info.roadCost??0
  plane[k++]=+(!!info.levels.some(l=>l.id.startsWith('surface.ground.')))
  tile.add(s.cell(x,z))
}
mkdirSync(out,{recursive:!author})
const {x,z,width,height,tile:stride,step:cell}=s.shape
const trial=args.includes('--trial')
assert(!trial||overlay,'A trial needs the assembled road projection')
const aerial=overlay&&(trial||x0===x&&z0===z&&x1===x+width&&z1===z+height)?flightInputs(d):undefined
if(aerial){
  writeFileSync(join(out,'fronts.bin'),aerial.cells)
  writeFileSync(join(out,'plantings.f32'),aerial.trees)
}
const meta={authoringWorld:author?d.version:undefined,projection:trial?undefined:aerial?.signature,trialProjection:trial?aerial?.signature:undefined,treeCount:aerial?.count,frame:{x,z,width,height,stride,cell,cols:s.cols,rows:s.rows},navigation:atlas.navigation?.sha256,geometry:atlas.geometry.sha256,source:atlas.source,contact:atlas.contact.sha256,layers:atlas.layers,
  rect:[x0,z0,x1,z1],step,w,h,format:1}
writeFileSync(join(out,'capture.json'),JSON.stringify(meta,null,2))
writeFileSync(join(out,'grid.f32'),new Uint8Array(plane.buffer))
if(author)writeFileSync(join(out,'road-grade.json'),JSON.stringify(gradeOffsets(s))+'\n',{flag:'wx'})
for(const [file,values] of [['survey.i16',s.grid],['forest.f32',s.trees],['water.u8',s.wet],['gaps.u8',s.gaps]] as const)
  writeFileSync(join(out,file),new Uint8Array(values.buffer,values.byteOffset,values.byteLength))
const rows=[...new Set([...tile].flatMap(x=>s.pages.get(x)??[]))]
const blocks:unknown[]=[]
const records=openSync(join(out,'active.bin'),'w')
for(const row of rows){
  const p=s.triangles(row)
  blocks.push([row.key,p.length/9,row.kind,!!row.support])
  writeSync(records,new Uint8Array(p.buffer,p.byteOffset,p.byteLength))
}
closeSync(records)
writeFileSync(join(out,'active.json'),JSON.stringify(blocks))
const colours=author?openSync(join(out,'corners.bin'),'wx'):undefined
const ordinal=plan?openSync(join(out,'ordinals.u32'),'wx'):undefined
const target=openSync(join(out,'visible.bin'),'w')
const catalogue:unknown[]=[],frames:unknown[]=[]
for(const ref of pages.near((x0+x1)/2,(z0+z1)/2,Math.max(x1-x0,z1-z0)/2)){
  const band=ref.bounds[0],key=ref.page
  let budget=allowance(ref.bounds[3])
  for(const b of pages.blocks(ref)){
    const {chunk,fragment,part}=b,[size,ox,oy,oz,q,material]=part
    if(material!==0||!(b.ink instanceof Uint8Array))continue
    let position:Int16Array=b.position.slice(),ink:Uint8Array=b.ink.slice()
    openGarageApron(key,chunk,part,position)
    s.layers?.elevation?.adjust(key,fragment,position)
    s.layers?.cuts?.render(key,chunk,fragment,position)
    s.layers?.roadbed?.render(key,chunk,fragment,position)
    alignJoints(s.shape.joins,position,ox,oy,oz,q)
    s.layers?.fit?.render(key,chunk,fragment,position,ink)
    fitPitch(key,chunk,part,position,ink)
    let parents:Uint32Array|undefined
    if(band===0){
      overlay?.stitch(key,chunk,part,position)
      if(rendered)s.alignRoad?.(position,ox,oy,oz,q)
      const relief=s.layers?.relief,box=ref.bounds
      if(relief?.touches(box[4],box[6],box[7],box[9]))relief.render(s,position,ink,ox,oy,oz,q)
      const backdrop=groundBackdrop(key,chunk,part,position,ink)
      const covered=pavingUnder(atlas,key,chunk)
      const fit=backdrop??drape(s,position,ink,ox,oy,oz,q,budget,s.layers?.roadbed?.protect(key,chunk,covered)??covered)
      if(!backdrop)budget-=fit.added
      if(rendered){
        const final=trackBed(key,chunk,part,fit)
        position=final.position;ink=final.ink;parents=final.parents
      }else if(fit.added){
        position=fit.position.slice()
        ink=fit.ink.slice()
        parents=fit.parents
      }else position.set(fit.position.subarray(0,position.length))
    }
    if(rendered){
      const rim=trackCurb(key,chunk,part,position,ink,parents)
      if(rim){position=rim.position;ink=rim.ink;parents=rim.parents}
    }
    const panels=overlay?.fit(key,chunk,part,position,ink,parents)
    if(panels){position=panels.position;ink=panels.ink;parents=panels.parents}
    if(rendered&&!plan&&band<=1){
      const fine=soilFans(s,key,chunk,fragment,part,position,ink,parents)
      if(fine){position=fine.position;ink=fine.ink;parents=fine.parents}
    }
    const n=position.length/9,index=grove?.indices(key,chunk,size,n-size)
    // The second-stage planting index is applied later in the renderer.
    // Do not silently export a page the browser would refuse to mount.
    if(rendered&&!plan&&parents&&(index||boughs?.mask.indices(key,chunk,size,n-size)))
      throw Error('Overlapping site detail and planting masks '+key+'/'+chunk)
    const data=Buffer.allocUnsafe(n*44),paint=author?Buffer.allocUnsafe(n*12):undefined
    const ids=plan?Buffer.allocUnsafe(n*4):undefined
    let cursor=0
    for(let j=0;j<(index?index.length/3:n);j++){
      const i=index?index[j*3]/3:j
      const p=position.subarray(9*i,9*i+9)
      if(ox+Math.min(p[0],p[3],p[6])*q>x1||ox+Math.max(p[0],p[3],p[6])*q<x0||
         oz+Math.min(p[2],p[5],p[8])*q>z1||oz+Math.max(p[2],p[5],p[8])*q<z0)continue
      if(p[0]===p[3]&&p[1]===p[4]&&p[2]===p[5])continue
      const source=i<size?i:parents![Math.floor((i-size)/2)]
      ids?.writeUInt32LE(i,cursor/11)
      data.writeUInt32LE(source,cursor);data.set(ink.subarray(i*12,i*12+4),cursor+4)
      for(let a=0;a<9;a++)data.writeFloatLE(p[a]*q+part[1+a%3],cursor+8+4*a)
      paint?.set(ink.subarray(i*12,i*12+12),cursor/44*12)
      cursor+=44
    }
    if(!cursor)continue
    catalogue.push([key,chunk,band,fragment,size,cursor/44])
    frames.push(plan?[size,ox,oy,oz,q,n,!!index]:[size,ox,oy,oz,q])
    if(ordinal!==undefined&&ids)writeFileSync(ordinal,ids.subarray(0,cursor/11))
    if(paint&&colours!==undefined)writeFileSync(colours,paint.subarray(0,cursor/44*12))
    writeFileSync(target,data.subarray(0,cursor))
  }
}
closeSync(target)
if(ordinal!==undefined)closeSync(ordinal)
if(colours!==undefined)closeSync(colours)
writeFileSync(join(out,'visible.json'),JSON.stringify(catalogue))
writeFileSync(join(out,'fragment-frames.json'),JSON.stringify({geometry:atlas.geometry.sha256,native:!overlay,frames}))
console.log(w,h,'samples;',rows.length,'physics blocks;',catalogue.length,'scene blocks')
