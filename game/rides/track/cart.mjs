// SPDX-License-Identifier: MIT
// The campus hand cart has no GLB. Build a wire basket on the ride's four
// caster pivots. The occupied mesh uses the same collision rig as the fleet.
import * as T from 'three'
import {mergeGeometries} from './examples/jsm/utils/BufferGeometryUtils.js'

export function wireCart(p){
  const root=new T.Group(),rods=[]
  const metal=new T.MeshStandardMaterial({color:0x303941,roughness:.43,metalness:.71})
  const sleeve=new T.MeshStandardMaterial({color:0x13715f,roughness:.43})
  const rubber=new T.MeshStandardMaterial({color:0x161d27,roughness:.8})
  function rod(a,b,r=.0065,handle=false){
    const v=new T.Vector3(...a),u=new T.Vector3(...b),d=u.clone().sub(v)
    const g=new T.CylinderGeometry(r,r,d.length(),8,Math.ceil(d.length()/.056))
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize()))
    g.translate(...v.add(u).multiplyScalar(.5).toArray())
    if(handle)root.add(new T.Mesh(g,sleeve))
    else rods.push(g)
  }
  for(const side of [-1,1]){
    const f=side*.142,b=side*.199
    rod([f,.119,-.277],[b,.119,.309],.014)
    rod([b,.119,.309],[f,.573,.034],.014)
    rod([b,.119,.309],[side*.145,.923,.402],.016)
    rod([f,.119,-.26],[side*.143,.56,-.254],.012)
    rod([b,.119,.302],[f,.571,-.127],.011)
    rod([f,.553,.11],[b,.542,.352],.011)
    for(let j=0;j<=14;j++){
      const t=j/14
      rod([side*.126,.55,-.317+.45*t],[side*.139,.779,-.337+.49*t],.0026)
    }
    for(let j=0;j<=8;j++){
      const t=j/8
      rod([side*.126*(1-2*t),.55,side*.225-.092],[side*.139*(1-2*t),.779,side*.245-.092],.0026)
    }
  }
  for(let j=0;j<=6;j++){
    const t=j/6,r=j===6?.009:j===0?.006:.0027
    const x=.126+.013*t,y=.55+.229*t,z=.225+.02*t
    for(const d of [-1,1]){
      rod([d*x,y,-z-.092],[d*x,y,z-.092],r)
      rod([-x,y,d*z-.092],[x,y,d*z-.092],r)
    }
  }
  for(let j=0;j<=10;j++)rod([-.126,.55,j*.045-.317],[.126,.55,j*.045-.317],.003)
  rod([-.14,.119,-.275],[.14,.119,-.275],.014)
  rod([-.197,.119,.307],[.197,.119,.307],.014)
  rod([-.162,.923,.402],[.162,.923,.402],.019,true)
  for(const [key,x,r,z,half] of p.wheels){
    const wheel=new T.Group()
    wheel.name=key
    wheel.position.set(x,r,z)
    const g=new T.CylinderGeometry(r,r,2*half,22).rotateZ(Math.PI/2)
    const rim=new T.CylinderGeometry(r*.59,r*.59,2*half+.003,22).rotateZ(Math.PI/2)
    wheel.add(new T.Mesh(g,rubber),new T.Mesh(rim,metal))
    root.add(wheel)
    for(const dx of [-.017,.017])rod([x+dx,r,z],[x,.111,z],.005)
  }
  root.add(new T.Mesh(mergeGeometries(rods),metal))
  for(const r of rods)r.dispose()
  return root
}
