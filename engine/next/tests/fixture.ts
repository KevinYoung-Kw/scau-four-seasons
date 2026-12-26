// SPDX-License-Identifier: MIT
import {init as initNav} from 'recast-navigation'
import R from '@dimforge/rapier3d-compat'
import {compileAtlas} from '../../src/content/compileAtlas'
import {readFileSync} from 'node:fs'
import {Ground,type Box} from '../src/ground'
export async function fixture(boxes:Box[]=[]){
 await Promise.all([R.init(),initNav()])
 const {surface}=compileAtlas('content/campus/atlas.json')
 const get=(s:string)=>JSON.parse(readFileSync('local/v15/web/'+s+'.json','utf8'))
 return new Ground(surface,get('east').concat(boxes),get('apron'),true,get('clearance'))
}
