// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {facesFor,firstPrint,nickname,opening,issuedNumber,printNumber,shufflePrint,tryFace} from '../src/app/admissionLook'
import {isPlayerPortrait} from '../src/systems/playerPortrait'
import {genderOf} from '../src/content/portraitPresets'
import {portraitShutter} from '../src/systems/acoustics'

test('arrival / book on first visit, map, inspection, creator and story links remain direct',()=>{
  const at=(route:string,query='',known=false,preview=false)=>opening(route,new URLSearchParams(query),known,preview)
  assert(at(''));assert(at('campus'));assert(at('gate','season=autumn'))
  for(const route of ['supper','dorm','stairs','sketch','lesson','portrait','gate','here_1_1_1_0_500','atelier'])assert(!at(route))
  for(const query of ['capture','open=map','character=custom','debug'])assert(!at('',query))
  assert(!at('','',true));assert(!at('','',false,true))
  assert(at('admission','',true));assert(!at('admission','open=map'))
  assert(at('admission','capture',true))
})

test('arrival / each face is one editable preset on the same student, independent of outfit and hair',()=>{
  for(const gender of ['male','female'] as const){
    const p=firstPrint(gender)
    const current={...p.model,style:'twists',dye:'moss',hairColor:'#513221',attire:'varsity',tone:.67,shoulders:-.18} as const
    const ids=new Set<string>()
    for(const entry of facesFor(gender)){
      const {model,preset}=tryFace(current,entry.id)
      assert(isPlayerPortrait(model))
      assert.equal(genderOf(model),gender)
      assert.equal(model.bridge,entry.model.bridge)
      assert.equal(model.faceWidth,entry.model.faceWidth)
      for(const k of ['style','dye','hairColor','attire','tone','shoulders'] as const)assert.equal(model[k],current[k])
      assert.equal(preset,entry.id)
      assert.equal(firstPrint(gender,model).preset,entry.id)
      ids.add(printNumber(model))
    }
    assert(ids.size>=9)
    assert.throws(()=>tryFace(current,'not-a-face'))
    for(let i=12;i<45;i++){
      const next=shufflePrint(p,i)
      assert.equal(genderOf(next.model),gender)
      assert(isPlayerPortrait(next.model))
      assert.deepEqual(next,shufflePrint(p,i))
    }
  }
})

test('arrival / renewing keeps the original souvenir number, even across a version 15 portrait',()=>{
  const old=firstPrint('female').model,newLook=firstPrint('male').model
  const id=issuedNumber(undefined,old)
  assert.equal(id,printNumber(old))
  assert.notEqual(id,printNumber(newLook))
  assert.equal(issuedNumber(id,newLook),id)
  assert.equal(issuedNumber('WS·000027'), 'WS·000027')
  for(const bad of [null,{},17,'WS·000027.jpg','WS·12345','WS·7654321','WS·abcdef']){
    assert.equal(issuedNumber(bad),undefined)
    assert.equal(issuedNumber(bad,old),id)
  }
})

test('arrival / a memento is local, legible and uses the unmodified school mark',()=>{
  assert.equal(nickname('阿榕  \n'), '阿榕')
  assert.equal(nickname('\u202e\t\u202c '),'五山同学')
  assert.equal(nickname('12345678901'),'1234567890')
  assert.equal(nickname('校巴上的小鹿🦌'),'校巴上的小鹿🦌')
  assert.equal(portraitShutter().label,'studio')
  const file='content/campus/scau-logo-green.svg'
  const mark=readFileSync(file)
  assert.equal(createHash('sha256').update(mark).digest('hex'),'a8d18485d00b09c3f0531d28bb284ca2c493b75fb44717e195f0a8ec48a22141')
  assert(!/<script|<image|<foreignObject|href=/i.test(mark.toString()))
})
