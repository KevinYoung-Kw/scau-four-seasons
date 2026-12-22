// SPDX-License-Identifier: MIT
// Keep optional renderers on the same three.js instance as the canvas.
export {Group,Vector3,Vector4,Mesh,MeshBasicMaterial,MeshStandardMaterial,CylinderGeometry,BoxGeometry,
  SphereGeometry,RingGeometry,PlaneGeometry,ShaderMaterial,LineBasicMaterial,BufferGeometry,Float32BufferAttribute,
  LineSegments,DoubleSide,CanvasTexture,Sprite,SpriteMaterial,SRGBColorSpace} from 'three'

export {decodeCarryModel,materialMap,fabricMaps,textileUV} from '../view/art/carryMaterials'
