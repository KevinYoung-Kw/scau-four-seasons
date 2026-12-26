// SPDX-License-Identifier: MIT
// Run from engine/ with node --import tsx next/tools/ground.ts.
// A small, resident contact layer from the assembled WSP. No network or renderer.
// Preserve the map attribution and licence in content/campus when packaging.
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {compileAtlas} from '../../src/content/compileAtlas'
import {SpatialPages} from '../../src/adapters/mapGeometryPages'
import {alignJoints} from '../../src/view/joints'

type Triangle = [number,number,number,number,number,number,number,number,number]
const {meta,surface}=compileAtlas('content/campus/atlas.json')
const pages=new SpatialPages(meta,'.')
const round=(v:number)=>Math.round(v*1000)/1000
const strips:Triangle[]=[],walks:Triangle[]=[],treads:Triangle[]=[]
// Do not raycast for the highest face. The recesses, planter tops, railings
// and the building beside the yard all occupy the same projection.
for(const ref of pages.near(726,587,104)){
  if(ref.level!==0)continue
  for(const b of pages.blocks(ref)){
    const [,x,y,z,step,material]=b.part
    if(material!==0||!(b.ink instanceof Uint8Array))continue
    const vertices=b.position.slice(),ink=b.ink.slice(),layers=surface.layers
    layers?.elevation?.adjust(ref.page,b.fragment,vertices)
    layers?.cuts?.render(ref.page,b.chunk,b.fragment,vertices)
    layers?.roadbed?.render(ref.page,b.chunk,b.fragment,vertices)
    alignJoints(surface.shape.joins,vertices,x,y,z,step)
    layers?.fit?.render(ref.page,b.chunk,b.fragment,vertices,ink)
    surface.alignRoad?.(vertices,x,y,z,step)
    for(let i=0,j=0;i<vertices.length;i+=9,j+=12){
      if(ink[j+3]!==0)continue
      const colour=(ink[j]<<16)|(ink[j+1]<<8)|ink[j+2]
      // TS-006's alternating paving panels and the broad stone substrate
      // under the staircase. Exclude duplicated joint strips and grout.
      const paving=colour===0xaaa7a0||colour===0x9c978e
      if(!paving&&colour!==0x747770)continue
      const p:Triangle=[
        round(x+vertices[i]*step),round(y+vertices[i+1]*step),round(z+vertices[i+2]*step),
        round(x+vertices[i+3]*step),round(y+vertices[i+4]*step),round(z+vertices[i+5]*step),
        round(x+vertices[i+6]*step),round(y+vertices[i+7]*step),round(z+vertices[i+8]*step)]
      const [ax,h,az,bx,hy,bz,cx,cy,cz]=p
      if(h!==hy||h!==cy||(bx-ax)*(cz-az)-(bz-az)*(cx-ax)>=-.05)continue
      const west=Math.min(ax,bx,cx),east=Math.max(ax,bx,cx),north=Math.min(az,bz,cz),south=Math.max(az,bz,cz)
      if(paving){
        if(h===2.024&&west>=629&&east<=793.32&&north===547&&south<=606)strips.push(p)
      }else if(west>=731.576&&east<=822.98&&north>=547&&south<=626.466){
        if(h===2.010||h===-.850)walks.push(p)
        else if(west>=797.77&&east<=806.562&&h>=-.712&&h<=2.006&&
          ((north===550.16&&south===572.28)||(north===603.88&&south===622.84)))treads.push(p)
      }
    }
  }
}
// The two flights flank a different building. Bridge only radial seams
// between successive treads of one flight, never the void between flights.
// Each group is a pair of triangles with identical x bounds.
function stairBand(north:number){
  const bands=new Map<number,{left:number;right:number;faces:Triangle[]}>()
  for(const p of treads){
    if(Math.min(p[2],p[5],p[8])!==north)continue
    const left=Math.min(p[0],p[3],p[6]),right=Math.max(p[0],p[3],p[6])
    const band=bands.get(left)??{left,right,faces:[]}
    assert.equal(band.right,right)
    band.faces.push(p)
    bands.set(left,band)
  }
  const steps=Array.from(bands.values()).sort((a,b)=>a.left-b.left)
  assert.equal(steps.length,20,'Check east steps after campus revision')
  steps.forEach(({left,right,faces},i)=>{
    assert.equal(faces.length,2)
    const next=steps[i+1]?.left??806.58
    assert.ok(next>=right&&next-right<.021)
    assert.ok(right-left>=.25)
    // Continue the upper lip across the 12–18 mm joint. There is no
    // visible or physical trench here. Preserve all surveyed tread heights.
    for(const p of faces)for(const j of [0,3,6] as const)if(p[j]===right)p[j]=next
  })
}
stairBand(550.16)
stairBand(603.88)
assert.equal(strips.length,104,'Unexpected paving extent; re-inspect WSP')
const triangles=[...strips,...walks,...treads]
function surfaceY(x:number,z:number){
  let best=-Infinity
  for(const [ax,h,az,bx,,bz,cx,,cz] of triangles){
    const det=(bx-ax)*(cz-az)-(cx-ax)*(bz-az)
    const u=((x-ax)*(cz-az)-(z-az)*(cx-ax))/det,v=((bx-ax)*(z-az)-(bz-az)*(x-ax))/det
    if(u>=-1e-8&&v>=-1e-8&&u+v<=1+1e-8)best=Math.max(h,best)
  }
  return best
}
for(const z of [550.38,552.8,554.21345,556.4,557.47,558.54,560,565]){
  for(let i=0;i<=3286;i++)assert.equal(surfaceY(629+i*.05,z),2.024,'Broken paving at '+[629+i*.05,z])
}
for(const z of [557.47,610]){
  let h=2.01
  for(let i=0;i<=2670;i++){
    const y=surfaceY(793.4+i*.01,z)
    assert.ok(h>=y&&h-y<.16,'Broken east steps at '+[793.4+i*.01,z])
    h=y
  }
  assert.equal(h,-.85)
}
assert.equal(surfaceY(802,590),-Infinity)
assert.equal(surfaceY(770.06605,544.11362),-Infinity)
const out='local/v15/web'
mkdirSync(out,{recursive:true})
writeFileSync(out+'/apron.json',JSON.stringify(triangles)+'\n')
console.log({geometry:meta.geometry.sha256,panels:strips.length,walks:walks.length,treads:treads.length,total:triangles.length})
