// SPDX-License-Identifier: MIT
import * as T from 'three'
import survey from '../../content/venues/grounds.json'
import {type GroundsBox} from './grounds/shape'
import {markings} from './grounds/markings'
import type {Precipitation} from './precipitation'
import {terrain} from './grounds/terrain'
import {trees} from './grounds/trees'
import {furniture} from './grounds/furniture'

/** Map-specific adapter. The original trial floor (gym-paving) is disabled
 * by the GLB mount, leaving one continuous walk surface under both entries. */
export function createGrounds(scene:T.Scene,compact:boolean,fixtures:GroundsBox[]=survey.boxes,weather?:Precipitation){
  const root=new T.Group()
  root.name='NQ · promenade and campus horizon'
  const materials=new Set<T.Material>(),geometries=new Set<T.BufferGeometry>()
  const boxes=fixtures.map(b=>({...b,id:b.id.replace(/^grounds\./,'')}))
  const textures=terrain(root,boxes,compact,weather)
  const cover=trees(root,boxes,compact)
  const [mineral,contact]=textures
  textures.push(cover.map,markings(root,compact,mineral,contact))
  furniture(root,boxes,mineral)
  root.traverse(node=>{
    if(!(node instanceof T.Mesh))return
    geometries.add(node.geometry)
    for(const m of Array.isArray(node.material)?node.material:[node.material])materials.add(m)
  })
  scene.add(root)
  return {
    root,grove:cover.roots,noise:textures[0],
    update(time:number,eye:T.Vector3,tint?:T.Color,inRange=Math.abs(eye.x-142)<209&&Math.abs(eye.z-515)<212){
      cover.breeze.value=time
      if(tint)cover.leaves.color.copy(tint)
      // The opaque competition shell fully occludes the landscape beyond this point.
      root.visible=inRange&&(eye.z<538 || eye.z>566 || eye.x<122 || eye.x>187)
    },
    dispose(){
      root.removeFromParent()
      for(const g of geometries)g.dispose()
      for(const m of materials)m.dispose()
      for(const t of textures)t.dispose()
    },
  }
}
