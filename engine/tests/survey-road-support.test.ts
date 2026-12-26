// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {gradeHit,roadSupport} from '../scripts/inspection/sitefit/roadSupport'
import claims from '../scripts/inspection/library/terrain-owners.json'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {compileAtlas} from '../src/content/compileAtlas'
import {checkCourtBeds} from '../src/content/courtBeds'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

test('survey / preserve a grade replacement over its buried slab, not other levels',()=>{
  const slab={id:'surface.ground.0.0',y:0},roof={id:'surface.architecture-roof-1.0.0',y:6}
  const fill={id:'surface.garden-ridge.0.0',y:2},gallery={id:'surface.floor.0.0',y:3}
  assert.equal(gradeHit([],0),undefined)
  assert.equal(gradeHit([roof,slab,gallery],0),slab)
  assert.equal(gradeHit([slab,fill,roof],0),fill)
  assert.equal(gradeHit([slab,{...fill,y:-2}],0),slab)
  assert.equal(gradeHit([gallery,fill,roof],3),gallery)
})

test('survey / installed paths, span, shore and garage hole require distinct evidence',()=>{
  const s=surfaceFor(compile(loadSources('campus'),'campus'))!
  for(const [x,z] of [[107.661,441.464],[86.235,440]]){
    const ridge=roadSupport(s,x,z)
    assert.match(ridge.id!,/^surface\.garden-ridge\./)
    assert.ok(ridge.y-ridge.bed>.75)
  }
  const bridge=roadSupport(s,433.35,485.57)
  assert.match(bridge.id!,/deck|bridge/)
  assert.ok(bridge.y-bridge.bed>6.9)
  assert.equal(bridge.water,false)
  // The short over-water path must leave the water live at both sides.
  const site=roadSupport(s,-355.34,344.2)
  assert.equal(site.water,false)
  assert.equal(site.id,'surface.relief-walk-deck.-12.10')
  assert.equal(site.y,site.bed)
  assert.ok(Math.abs(site.y-s.height(-355.34,344.2)-.058)<.001)
  for(const z of [342,343,346,347])assert.equal(roadSupport(s,-355.5,z).water,true)
  // Pin the model edge and both finishes independently of the 2m bed.
  for(const [x,y,material,rise]of [[-841.2,-7.187,'apron',.456],[-840.9,-7.429,'bank',.422],[-840.2,-8.233,'bank',.08]] as const){
    const contact=roadSupport(s,x,169)
    assert.equal(contact.id,'surface.relief-'+material+'.-27.5')
    assert.ok(Math.abs(y-contact.y)<.002&&Math.abs(contact.y-contact.bed-rise)<.002)
    assert.equal(s.levels(x,169).length,1)
  }
  assert.equal(roadSupport(s,163.5,501.27).id,undefined)
})

test('survey / removing the optional packet restores the original hydrography and signed heights',()=>{
  const temp=mkdtempSync(join(tmpdir(),'wushan-grade-'))
  try{
    const file='content/campus/atlas.json',source=JSON.parse(readFileSync(file,'utf8'))
    assert.equal(source.layers.pop().path,'campus/relief.bin.gz')
    const before=join(temp,'atlas.json')
    writeFileSync(before,JSON.stringify(source))
    const a=compileAtlas(before).surface,b=compileAtlas(file).surface
    assert(a.layers?.viaduct&&b.layers?.viaduct)
    assert.deepEqual(a.layers.viaduct,b.layers.viaduct)
    // A replacement bridge can leave the base contact, WSP and navigation
    // digests unchanged. A borrowed packet must not mount on the older bank.
    const swapped=JSON.parse(readFileSync(file,'utf8'))
    const index=swapped.layers.findIndex((r:{path:string})=>r.path==='campus/zijing.bin.gz')
    assert.ok(index>=0)
    // Moving the relief before a parent is also a wrong bake, even
    // when the set and relative order of all other files are identical.
    const late=join(temp,'late-bridge.json')
    const packet=swapped.layers.pop()
    swapped.layers.splice(index,0,packet)
    writeFileSync(late,JSON.stringify(swapped))
    assert.throws(()=>compileAtlas(late),/Relief must be the final layer/)
    swapped.layers.splice(index,1)
    swapped.layers.push(packet)
    swapped.layers.splice(index,1)
    const oldBridge=join(temp,'old-bridge.json')
    writeFileSync(oldBridge,JSON.stringify(swapped))
    assert.throws(()=>compileAtlas(oldBridge),/Rebake relief for changed sources/)
    assert.equal(a.layers?.relief,undefined)
    assert.equal(roadSupport(a,-355.34,344.2).water,true)
    assert.equal(roadSupport(a,163.5,501.27).id,undefined)
    assert.equal(a.trees.length,b.trees.length)
    const reserved=b.layers?.relief?.spec.reservedRows
    // The original 92 protected roots and every later district's plants
    // must survive independently. A global total can hide conflicting edits.
    const expected=new Set<number>(),byOwner:Record<string,number>={}
    for(const {owner,bounds:[x0,z0,x1,z1],treeRows} of claims){
      const rows=new Set(treeRows)
      for(let i=0;i<a.trees.length;i+=6){
        const x=a.trees[i],z=a.trees[i+2]
        if(x>=x0&&x<=x1&&z>=z0&&z<=z1)rows.add(i/6)
      }
      for(const row of rows)expected.add(row)
      byOwner[owner]=rows.size
    }
    assert.deepEqual(byOwner,{tsexpress:16,huijinggate:76,northfield:28,eastapproach:230,hsdepot:9,'arena.garage':0})
    assert.ok(reserved&&reserved.length===359)
    assert.deepEqual(reserved,[...expected].sort((x,y)=>x-y))
    for(const index of a.saplings.keys())assert.ok(expected.has(a.shape.trees+index))
    // One east-approach tree stands at X=556.47, beyond the model's 557 m edge.
    assert.ok(reserved.includes(16627))
    for(const k of reserved)assert.deepEqual(a.trees.slice(k*6,k*6+6),b.trees.slice(k*6,k*6+6))
    for(const id of [3492,7504,7592,15335,15336,15337,15338])assert.ok(reserved.includes(id))
    const layer=b.layers!.relief!,street=layer.spec.street!
    const ways=new Map(street.coarse.map(([k,x,y])=>[k,[x,y]]))
    assert.equal(ways.size,149)
    const beds=layer.spec.terraces!
    assert.equal(beds.geometry,source.geometry.sha256)
    assert.equal(beds.fine.length,3880)
    const courts=new Map(beds.coarse.map(([k,x,y])=>[k,[x,y]]))
    assert.equal(courts.size,694)
    assert.throws(()=>checkCourtBeds(b,{...beds,coarse:[[0,1,2]]}),/outside measured/)
    assert.throws(()=>checkCourtBeds(b,{...beds,fine:[[beds.fine[0][0],1,2]]}),/Unbound court/)
    // Use the authored painted rectangles, not the bounding boxes of the grass
    // beneath them. Include the downhill corners of both western playing areas.
    const layout=JSON.parse(readFileSync('../tools/terrain_survey/course_beds.json','utf8'))
    let pitches=0
    for(const {pitches:outlines,cm} of layout.areas)for(const [sw,nw,ne,se] of outlines){
      pitches++
      for(let j=0;j<=30;j++)for(let k=0;k<=24;k++){
        const u=j/30,v=k/24
        const sample=(i:number)=>((sw[i]*(1-u)+nw[i]*u)*(1-v)+(se[i]*(1-u)+ne[i]*u)*v)*.001
        const x=sample(0),z=sample(1),level=b.height(x,z)
        assert.ok(Math.abs(level-cm*.01)<=.0051,'pitch '+[x,z])
        assert.ok(Math.abs(level-a.height(x,z)-layer.at(x,z,'terraces'))<.00001)
        assert.ok(!b.isWet(x,z))
      }
    }
    assert.equal(pitches,6)
    assert.equal(layer.at(-1100,-379,'terraces'),0)
    const bank=new Map([[629440,[-220,-577]],[629441,[-248,-495]],[629442,[-276,-421]]])
    const replanted=new Map(layer.spec.transplants!.map(r=>[r.tree,r]))
    assert.deepEqual([...replanted.keys()],[8533,15976])
    let moved=0,roots=0
    for(let i=0;i<b.grid.length;i++){
      if(a.grid[i]===b.grid[i])continue
      moved++
      assert.equal(a.wet[i>>3]&(1<<(i&7)),0)
      const signed=bank.get(i)??ways.get(i)??courts.get(i)
      if(signed){
        assert.deepEqual([a.grid[i],b.grid[i]],signed)
        bank.delete(i);ways.delete(i);courts.delete(i)
        moved--
      }else assert.ok(Math.abs(a.grid[i]-b.grid[i])<=300)
    }
    assert.equal(bank.size,0)
    assert.equal(ways.size,0)
    assert.equal(courts.size,0)
    assert.equal(moved,59638)
    for(let i=0;i<b.trees.length;i+=6){
      const [x,y,z]=a.trees.subarray(i,i+3)
      const plant=replanted.get(i/6)
      if(plant){
        assert.deepEqual([x,y,z].map(n=>Math.round(100*n)),plant.before)
        const [u,h,v]=b.trees.subarray(i,i+3)
        assert.deepEqual([u,v].map(n=>Math.round(100*n)),plant.target)
        assert.ok(Math.abs(b.height(u,v)-h)<.0001)
        replanted.delete(i/6)
        continue
      }
      if(Math.abs(y-b.trees[i+1])<.00001)continue
      if(i===4490*6)assert.ok(Math.abs(b.trees[i+1]+4.4745)<.001)
      else roots++
      assert.deepEqual([x,z],[b.trees[i],b.trees[i+2]])
      const change=b.height(x,z)-a.height(x,z)
      assert.ok(Math.abs(y+change-b.trees[i+1])<.0001)
    }
    assert.equal(replanted.size,0)
    assert.equal(roots,1260)
    assert.equal(a.roads?.meta.roads.length,637)
    assert.deepEqual(a.roads?.meta.roads,b.roads?.meta.roads)
  }finally{rmSync(temp,{recursive:true,force:true})}
})
