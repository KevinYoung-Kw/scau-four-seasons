// SPDX-License-Identifier: MIT
// Keep source/attribution resolution outside the geometry and pose path.
import {mkdirSync,readFileSync,existsSync,writeFileSync,readdirSync} from 'node:fs'
import {dirname} from 'node:path'
import assert from 'node:assert/strict'

const coach='d6991615be2ba2b407329827e34f15ae2f6de513'
function drawing(id){
 const art=JSON.parse(readFileSync('art/vehicles/'+id+'.json','utf8'))
 assert.equal(art.license,'GPL-3.0-only')
 assert(art.source&&art.author)
 return art
}
export function archive(out){
 const destination=out+'licenses/shuttle/'
 const save=(name,bytes)=>{
   mkdirSync(dirname(destination+name),{recursive:true})
   writeFileSync(destination+name,bytes)
 }
 // Always ship the exact compressed geometry, drawings and transformation
 // code. Include the earlier Blender scripts too when this is a full tree.
 const include=path=>{
   const body=readFileSync('../'+path)
   if(path.endsWith('.py'))assert.match(body.toString('utf8').slice(0,200),/SPDX-License-Identifier: (GPL-3.0-only|MIT)/,path)
   save('upstream/'+path,body)
 }
 for(const name of ['src/seasons/street.py','src/seasons/studio.py','src/campus/avenue24.py','src/campus/bus24.py',
   'src/campus/arena/gym.py','src/campus/journey24/busmotion.py'])if(existsSync('../'+name))include(name)
 for(const path of ['models/zijing_shuttle','models/campus_cart']){
   if(!existsSync('../'+path))continue
   for(const file of readdirSync('../'+path))if(file.endsWith('.py')||file==='README.md')include(path+'/'+file)
 }
 const project='https://github.com/KevinYoung-Kw/scau-four-seasons/tree/'
 const zijing=drawing('zijing-shuttle'),cart=drawing('campus-cart')
 const sources=['LICENSE-MIT','package.json','package-lock.json',
  'art/vehicles/campus-cart.json','art/vehicles/zijing-shuttle.json','art/vehicles/GPL-3.0-only.txt',
  'public/models/coach.glb.gz','public/models/s76zijing.glb.gz','src/view/art/pipework.ts',
  'next/src/fleet/schema.ts','next/src/fleet/shuttle.ts','next/tests/shuttle.test.ts',
  'next/tools/fleet/shuttle.mjs','next/tools/fleet/shuttle-sources.mjs','next/tools/fleet/shuttle-geometry.mjs',
  'next/tools/fleet/shuttle-pack.mjs','next/tools/fleet/shuttle-probe.mjs','next/docs/shuttle.md']
 for(const file of sources)save('engine/'+file,readFileSync(file))
 save('LICENSE-GPL-3.0-only.txt',readFileSync('art/vehicles/GPL-3.0-only.txt'))
 save('LICENSE-MIT',readFileSync('LICENSE-MIT'))
 save('README.md',[
   '# 五山号、紫荆 04 与校园购物车的来源和修改记录','',
   '2026-12-26。KevinYoung-Kw/scau-four-seasons，输入版本 85d014351d53dea1a240a956aa665e10528a3f5e。',
   '三套模型、修改后的模型和相应几何测量数据保留 GPL-3.0-only。几何工具和运动代码适用各文件的 MIT 标识。两份许可证原文附在此目录。',
   '保留上游作者署名。校方标识及校名字样归各自权利人。','',
   '本次输入随包提供，见 engine/public/models/coach.glb.gz、s76zijing.glb.gz 与 engine/art/vehicles/ 下的两份可编辑图纸。',
   '完整仓库导出还会附上 upstream/ 下的原始建模脚本。历史来源如下。','',
   '- 五山号由《游历五山》贡献者制作。车身见 src/seasons/street.py，校园改装与南向校巴见 src/campus/。'+project+coach+'/src',
   '- 紫荆 04 由 '+zijing.author+' 制作。PR 35。'+zijing.source,
   '- 校园购物车由 '+cart.author+' 制作。PR 26。'+cart.source,'',
   '从项目保存的压缩 GLB 或毫米图纸重新展平、分件、对正脚轮，测量轮胎、踏板、座位和操控点，重新生成可中止的上下车路线。保留紫荆开放状态腰带。购物车分离三片网板。没有重用原车辆控制器。',
   '复建这三份 GLB 与 JSON 时，进入附带的 engine 目录，运行 npm ci，再运行 node next/tools/fleet/shuttle.mjs。几何重建不需要原 Blender 场景。',
   '在完整项目的 engine 下运行 node --import tsx --test next/tests/shuttle.test.ts 验证运行时。此目录附的是独立几何复建材料，渲染、动画和物理依赖见完整项目。',
   '项目地址 https://github.com/KevinYoung-Kw/scau-four-seasons',''
 ].join('\n'))
}
