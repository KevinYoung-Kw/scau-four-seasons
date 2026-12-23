// SPDX-License-Identifier: MIT
// Local supplements for a site's static support pages. In particular the
// arena slabs are scene entities and the submerged bed is carved separately.
import {writeFileSync} from 'node:fs'
import R from '@dimforge/rapier3d-compat'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {surfaceFor} from '../../../src/content/surface'
import {World} from '../../../src/kernel/world'
import {ready} from '../../../src/kernel/physics'

const dest=process.argv[2]
if(!dest)throw Error('siteBodies.ts <new file.json>')
const game=compile(loadSources('campus'),'campus'),s=surfaceFor(game)!
await ready()
const w=new World(game,true)
try{
  const field=w.physics.water,bed=field.floor??s.grid
  const grid:number[][]=[]
  for(let j=0;j<bed.length;j++)if(bed[j]!==s.grid[j])grid.push([j,s.grid[j],bed[j]])
  const objects:{id:string,p:number[],q:number[],vertices?:number[],triangles?:number[],half?:number[]}[]=[]
  w.physics.world.forEachCollider(c=>{
    const id=w.physics.id(c)
    if(!/^(?:arena\.(?:deck\.|floor$|garage\.)|grounds\.|surface\.hump\.)/.test(id))return
    if(c.isSensor()||c.parent()&&!c.parent()!.isFixed())return
    const {x,y,z}=c.translation(),u=c.rotation(),row={id,p:[x,y,z],q:[u.x,u.y,u.z,u.w]}
    if(c.shapeType()===R.ShapeType.Cuboid){
      const r=c.halfExtents()
      objects.push({...row,half:[r.x,r.y,r.z]})
    }else if(c.shapeType()===R.ShapeType.TriMesh){
      objects.push({...row,vertices:Array.from(c.vertices()),triangles:Array.from(c.indices()!)})
    }else throw Error('New site shape: '+id)
  })
  const water=field.bodies.map(b=>({id:b.id,carve:b.carve,faces:b.faces}))
  console.log({carved:grid.length,objects:objects.length,basins:water.length})
  writeFileSync(dest,JSON.stringify({world:game.version,grid,objects,water})+'\n',{flag:'wx'})
}finally{w.dispose()}
