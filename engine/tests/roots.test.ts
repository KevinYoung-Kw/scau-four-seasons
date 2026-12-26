// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {World} from '../src/kernel/world'
import {ready} from '../src/kernel/physics'

test('survey and planter trunks meet their own ground and block at shin height',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'))
  try{
    const p=w.physics,s=p.stream!.data,a=s.trees
    // Beds in the actual Blender models sit above the old terrain. Only
    // their declared, transplanted trunks may use this alternate support.
    const beds=new Map<number,string>()
    for(const id of [1438,5489,5490,5491,13217])beds.set(id,'surface.districts-ruyuan-terrace.')
    for(const id of [1603,16075,16468])beds.set(id,'surface.districts-poyang-court.')
    beds.set(13462,'surface.central-zhuyuan-floor.')
    beds.set(7504,'surface.tsexpress-bed.')
    beds.set(15335,'surface.tsexpress-tent.')
    const east=[2969,2970,2991,2992,3033,7034,7059,7060,7061,7089,14677,14714,14715,14716,
      14717,14718,14748,14750,14815,14816,14817,14818,14862,14863,14864]
    for(const id of east)beds.set(id,'surface.eastapproach-bank.')
    const relocated=new Set(s.layers!.cuts!.sites.flatMap(site=>site.trees?.map(t=>t[0])??[]))
    // Lock each signed transplant by owner. A count alone let a missing
    // row and a duplicate cancel out, and broke on every new contributor.
    const expected:Record<string,number[]>={
      eastapproach:east,huijinggate:[3263,3264,15083],
      tsexpress:[3492,7504,7592,15335,15336,15337,15338],
      maker18:[3444,3445,7499,7551,11127],poyang:[1601,1603,9470,16075,16468],
      ruyuan:[1438,5489,5490,5491,9306,13134,13217,16442,16445,16446,16447],
      tianjiabing:[6048,9810],zhuyuan:[13462],
      qilin31:[7374,10972],qilin32:[10971,10974],qilin35:[3346,10978],
      qilin36:[3288,10849,15045],qilin37:[10801,10805],qilin40:[15055],
    }
    const sites=s.layers!.cuts!.sites
    for(const [owner,ids] of Object.entries(expected)){
      const moves=sites.find(site=>site.asset===owner)?.trees
      assert.deepEqual(moves?.map(([id])=>id).sort((x,y)=>x-y),ids,owner)
    }
    assert.equal(relocated.size,sites.reduce((n,e)=>n+(e.trees?.length??0),0))
    const road=s.layers!.relief!.spec.transplants!
    assert.deepEqual(road.map(r=>[r.tree,r.asset,r.before,r.target]),[
      [8533,'hsyard',[-112200,-140,-39750],[-112050,-39850]],
      [15976,'hslane',[-110326,-248,-38005],[-110205,-38121]]
    ])
    for(const site of sites)for(const [id,,,,x,y,z] of site.trees??[]){
      const landed=Array.from(a.subarray(id*6,id*6+3),n=>Math.round(100*n))
      const move=road.find(r=>r.tree===id)
      if(move){
        assert.equal(site.asset,move.asset)
        assert.deepEqual([x,y,z],move.before)
        assert.deepEqual(landed,[move.target[0],Math.round(s.height(a[id*6],a[id*6+2])*100),move.target[1]])
      }else assert.deepEqual(landed,[x,y,z],site.asset+' / '+id)
    }
    for(const {tree} of road)relocated.add(tree)
    assert.equal(s.shape.trees,16537)
    assert.equal(a.length,6*(s.shape.trees+sites.reduce((n,e)=>n+(e.saplings?.length??0),0)))
    for(const [i,source] of s.saplings.entries()){
      const record=sites.find(site=>site.site===source.site)!
      const [x,y,z,w,h,code,wash]=record.saplings![source.row]
      assert.deepEqual(Array.from(a.subarray((s.shape.trees+i)*6,(s.shape.trees+i+1)*6),n=>Math.round(n*100)),
        [x,y,z,w,h,100*code],source.site+' / '+source.row)
      assert.equal(source.wash,wash/100)
    }
    for(let i=0;i<a.length;i+=6){
      const id=i/6,x=a[i],y=a[i+1],z=a[i+2],bed=beds.get(id)
      if(id>=s.shape.trees){
        assert.ok(s.levels(x,z).some(l=>Math.abs(l.y-y)<=.1),'new planting '+JSON.stringify(s.saplings[id-s.shape.trees]))
      }else if(bed){
        assert(relocated.has(id))
        assert(s.levels(x,z).some(l=>l.id.startsWith(bed)&&Math.abs(l.y-y)<.006),'planter '+id)
      }else assert.ok(Math.abs(y-s.height(x,z))<=.1,'survey tree '+id)
    }
    for(const id of [10208,13964,14150,6048,9306,13134]){
      const [x,y,z]=a.subarray(id*6,id*6+3)
      const ground=s.height(x,z)
      assert.ok(Math.abs(y-ground)<.006)
      if(id===13134)assert(!s.levels(x,z).some(l=>l.id.startsWith('surface.districts-ruyuan-bridge.')))
    }
    for(const id of [10208,13964,14150,...relocated]){
      const [x,y,z]=a.subarray(id*6,id*6+3)
      const ground=beds.has(id)?y:s.height(x,z)
      p.ensure([x,ground,z])
      const hit=p.cast([x-.48,ground+.54,z],[x+.23,ground+.54,z],.026,[],true)
      assert.ok(hit?.id.startsWith('surface.trunk.')&&hit.distance<.45,JSON.stringify({id,hit}))
    }
  }finally{w.dispose()}
})
