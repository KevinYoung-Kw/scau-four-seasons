// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {previewJPEG} from './upstream.mjs'
import {createHash} from 'node:crypto'
import {mkdir,readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {launch,cleanShot} from '../../chrome.mjs'

const [shelf,output,feature]=process.argv.slice(2)
if(!shelf||!output)throw Error('shelf-check.mjs <export folder> <new QA output>')
const catalogue=JSON.parse(await readFile(join(shelf,'美术资源索引.json'),'utf8'))
const files=JSON.parse(await readFile(join(shelf,'全项目文件表.json'),'utf8'))
const projectData=await readFile(join(shelf,'共建工程索引.json'),'utf8').then(JSON.parse).catch(e=>{
  if(e.code!=='ENOENT'||feature==='--districts')throw e
  return null
})
const file=pathToFileURL(resolve(shelf,'五山校园美术库.html')).href
assert.deepEqual(catalogue.issues,[],'Stale catalogue dependencies')
const standalone=files.assets.filter(a=>a.refs.some(ref=>ref.preview))
const expected=catalogue.rows.filter(r=>['model','tree','cover','finish','apron','flight'].includes(r.kind)&&r.id!=='floor.authored')
  .concat(standalone).map(r=>r.id).sort()
const digest=body=>createHash('sha256').update(body).digest('hex')
await mkdir(output,{recursive:false})
const browser=await launch()
try{
  for(const [mode,width,height] of [['desktop',1460,930],['mobile',390,844]]){
    const phone=mode==='mobile'
    const page=await browser.newPage({viewport:{width,height},hasTouch:phone,isMobile:phone,
      serviceWorkers:'block',offline:true,acceptDownloads:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('External '+r.url())})
    page.setDefaultTimeout(6000)
    const click=selector=>phone?page.locator(selector).tap():page.locator(selector).click()
    const shot=async name=>{
      await page.evaluate(()=>Promise.all([...document.images].filter(im=>im.getBoundingClientRect().top<innerHeight).map(im=>im.decode())))
      await cleanShot(page,join(output,mode+'-'+name+'.png'))
    }
    const select=async key=>phone?page.selectOption('#mobile',key):click('nav button:has-text("'+key+'")')
    await page.goto(file)
    // Two revisions can have the same counts but different drawings and files.
    const bundle=await page.evaluate(()=>[JSON.stringify(data),JSON.stringify(files),Object.keys(photos).sort()])
    assert.equal(digest(bundle[0]),digest(JSON.stringify(catalogue)),'HTML and campus index differ')
    assert.equal(digest(bundle[1]),digest(JSON.stringify(files)),'HTML and file inventory differ')
    assert.deepEqual(bundle[2],expected,'Missing or unexpected previews')
    assert.equal(digest(await page.evaluate(()=>JSON.stringify(sources?.register??null))),
      digest(JSON.stringify(projectData)),'HTML and district index differ')
    const results=page.locator('#grid button[data-id]')
    assert.equal(await results.count(),catalogue.rows.length)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    await shot('home')
    await page.fill('#search','启林南 37')
    await click('#grid [data-id="model.qilin37"]')
    assert.match(await page.textContent('#detail'),/qilin_south_37_miniscene\.blend/)
    await shot('model')
    await click('#detail [data-id="apron.q37"]')
    await click('#detail [data-id="path.stone"]')
    assert.match(await page.textContent('#detail'),/landscape-kit\.json/)
    await click('#back')
    assert.equal(await page.innerText('#detail .id'),'apron.q37')
    await click('.remove')
    await page.fill('#search','不存在的素材~')
    await click('#empty button:last-child')
    await select(phone?'tree':'树木')
    assert.equal(await results.count(),catalogue.counts.tree)
    await page.selectOption('#sort','usage')
    await shot('trees')
    await click('#export')
    const [download]=await Promise.all([page.waitForEvent('download'),click('#detail .solid')])
    const selected=JSON.parse(await readFile(await download.path(),'utf8'))
    assert.equal(selected.rows.length,catalogue.counts.tree)
    assert.ok(selected.rows.every(row=>row.kind==='tree'))
    await page.keyboard.press('Escape')
    await select(phone?'file':'全项目文件')
    assert.equal(await results.count(),files.assets.length)
    await page.selectOption('#sort','library')
    for(const a of standalone){
      const thumb=page.locator('#grid [data-id="'+a.id+'"] img')
      assert.ok(await thumb.evaluate(async i=>{await i.decode();return i.naturalWidth>0}),a.file)
    }
    for(const [query,pack,notice] of [['训练包','campus.carry','art/carry/NOTICE.md'],
      ['双发通勤飞机','optional.breakout','optional/art/NOTICE.md']]){
      const art=files.assets.find(a=>a.refs.some(ref=>ref.name===query&&ref.pack===pack))
      assert.ok(art,query)
      await page.fill('#search',query)
      await click('#grid [data-id="'+art.id+'"]')
      const detail=await page.textContent('#detail')
      for(const value of [query,pack,notice,art.file])assert.ok(detail.includes(value),value)
      await page.locator('#detail figure img').evaluate(i=>i.decode())
      if(pack==='campus.carry')await shot('carry')
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,
        value:{writeText:async value=>{window.copiedFile=value}}}))
      await click('#detail button:has-text("复制文件路径")')
      assert.equal(await page.evaluate(()=>window.copiedFile),art.file)
      assert.ok(await page.locator('#detail').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
      await click('.remove')
    }
    const id=catalogue.rows.find(r=>r.id==='model.qilin37').files[0].id
    await page.fill('#search',id)
    assert.equal(await results.count(),1)
    await click('#grid [data-id]')
    await click('#detail [data-id="model.qilin37"]')
    await click('.remove')
    await page.fill('#search','blender/south-linfeng.json.gz')
    assert.equal(await results.count(),1)
    await click('#grid [data-id]')
    await click('#detail [data-id="model.linfeng"]')
    assert.match(await page.textContent('#detail'),/同源 Blender 调查/)
    assert.match(await page.textContent('#detail'),/districts\/south-linfeng\.json\.gz/)
    await shot('sources')
    await click('.remove')
    await click('#brand')
    if(projectData){
      assert.equal(projectData.version,catalogue.version)
      assert.equal(digest(JSON.stringify(projectData.projects)),projectData.fingerprint)
      const embedded=await page.evaluate(()=>sources.images)
      const allFiles=new Map(projectData.projects.flatMap(p=>p.files.map(f=>[f.path,f])))
      assert.equal(allFiles.size,projectData.counts.files)
      assert.equal(Object.keys(embedded).length,projectData.counts.previews)
      for(const [path,url] of Object.entries(embedded)){
        const bytes=Buffer.from(url.split(',')[1],'base64'),source=allFiles.get(path)
        const expected=source.preview??source
        assert.equal(previewJPEG(bytes),bytes,'Nonportable Blender stamp in '+path)
        assert.equal(bytes.length,expected.bytes,path)
        assert.equal(digest(bytes),expected.sha256,path)
      }
      const source=projectData.projects.find(p=>p.directory==='src/districts/yanshan/tianhe_archives')
      if(source){
        await page.fill('#search','天河区国家档案馆')
        await click('#other')
        await click('#grid [data-id="project.yanshan.tianhe_archives"]')
        assert.match(await page.textContent('#title'),/天河区国家档案馆/)
        assert.equal(await page.locator('#detail [data-id="model.archives"]').count(),0)
        await shot('independent')
        await click('.remove')
        await page.fill('#search','')
      }else await select(phone?'project':'共建工程')
      assert.equal(await results.count(),projectData.projects.length)
      await shot('projects')
      assert(await page.evaluate(()=>{
        const cards=Array.from(document.querySelectorAll('#grid .card.project'))
        const rects=cards.map(c=>c.getBoundingClientRect())
        return cards.every((el,i)=>el.scrollWidth<=el.clientWidth+1&&(!i||
          rects[i].y>rects[i-1].y||rects[i].left-rects[i-1].right>=8))
      }),'Project cards must have breathing room')
      await page.selectOption('#sort','name')
      assert.equal(await results.count(),projectData.projects.length)
      await page.selectOption('#sort','library')
      const invalid=await page.evaluate(async()=>{
        const failed=[]
        for(const b of document.querySelectorAll('#grid [data-id]')){
          b.click()
          const d=document.querySelector('#detail')
          const img=d.querySelector('figure img')
          if(img)await img.decode()
          if(!d.querySelector('#title')||d.scrollWidth>d.clientWidth+1||Boolean(diagrams[b.dataset.id])!==!!img)
            failed.push(b.dataset.id)
          document.querySelector('.remove').click()
        }
        return failed
      })
      assert.deepEqual(invalid,[])
      const recipe=projectData.projects.find(p=>p.matches.some(m=>m.via==='export'))
      if(recipe){
        const assets=recipe.matches.filter(m=>m.via==='export')
        for(const ref of assets){
          await click('#grid [data-id="'+recipe.id+'"]')
          assert((await page.textContent('#detail')).includes(ref.parts[0].split('/').pop()))
          await click('#detail [data-id="'+ref.id+'"]')
          assert.equal(await page.innerText('#detail .id'),ref.id)
          await click('#detail [data-id="'+recipe.id+'"]')
          assert((await page.textContent('#detail')).includes(recipe.directory))
          await click('.remove')
        }
        await click('#grid [data-id="'+recipe.id+'"]')
        await shot('exports')
        await click('.remove')
      }
      const joined=projectData.projects.find(p=>p.matches.some(m=>m.id==='model.liuyi'))??
        projectData.projects.find(p=>p.matches.length>0)
      if(joined){
        const asset=joined.matches[0].id
        await click('#grid [data-id="'+joined.id+'"]')
        await click('#detail [data-id="'+asset+'"]')
        assert.equal(await page.innerText('#detail .id'),asset)
        await click('#detail [data-id="'+joined.id+'"]')
        assert((await page.textContent('#detail')).includes(joined.directory))
        await click('.remove')
      }
      await click('#brand')
    }
    // Render every detail at both sizes. Check decoded previews and
    // overflowing metadata even for layers that have no thumbnail.
    const bad=await page.evaluate(async()=>{
      const failed=[]
      for(const b of document.querySelectorAll('#grid [data-id]')){
        b.click()
        const d=document.querySelector('#detail')
        const im=d.querySelector('figure img')
        if(photos[b.dataset.id]&&!im)failed.push(b.dataset.id)
        if(im)await im.decode()
        if(!d.querySelector('#title')||d.scrollWidth>d.clientWidth+1)failed.push(b.dataset.id)
        document.querySelector('.remove').click()
      }
      return failed
    })
    assert.deepEqual(bad,[])
    assert.deepEqual(errors,[])
    console.log(mode,catalogue.rows.length,'details, search, usage links, file ID and JSON download OK')
    await page.close()
  }
}finally{await browser.close()}
