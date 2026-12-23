// SPDX-License-Identifier: MIT
// Run against preview_huashan.py. The first 19 paths use world XZ metres.
const assert = require('node:assert/strict')
const { launch, roadsAt } = require('./walk_surface.cjs')
const { walksEN } = require('../../game/roads/huashan-parcel.json')

const courtyard = [
  ["stair", [-1031, -355.5], [-1001.1, -355.5]],
  ["north", [-1026, -355.84], [-1004, -355.84]],
  ["south", [-1026, -355.16], [-1004, -355.16]],
  ["promenade", [-1078.3, -355.5], [-1024.4, -355.5]],
  ["bytree", [-1052, -363.29], [-1048, -363.29]],
  ["across11",[-1053.12, -343.95],[-1053.12, -347.81]],
  ["tree12",[-1042.05, -356.6],[-1042.05, -361.44]],
  ["edge12", [-1075, -362.87], [-1044.4, -362.87]],
  ["wall11", [-1059.1, -344.2], [-1027.13, -344.2]],
  ["shore", [-1068.1, -355.32], [-1068.1, -362.96]],
  ["westlink", [-1047.53, -344.1], [-1047.53, -365.29]],
  ["garden", [-1029.06, -345.5], [-1029.06, -355.5]],
  ["turn", [-1029.06, -345.5], [-1026.978, -342.84]],
  ["verge", [-1040.9, -346.12], [-1040.9, -362.24]],
  ["pit", [-1027, -357.22], [-1027, -365.09]],
  ["oldstair", [-1028.3, -349], [-1026.9, -349]],
  ["blind", [-1002.3, -354.2], [-1004.4, -364]],
  ["top", [-1002, -355.5], [-999.1, -353.58]],
  ["courtyard", [-1094, -384.5], [-1080, -384.5]]
]

async function check() {
  const port = Number(process.argv[2] || 4187)
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535)
  const browser = await launch()
  try {
    const page = await browser.newPage({ viewport: { width: 980, height: 680 } })
    await page.addInitScript(() => Object.defineProperty(Element.prototype, 'requestPointerLock', { value: undefined, configurable: true }))
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(`http://127.0.0.1:${port}/play.html?capture#huashan.shedwalk`, { waitUntil: 'domcontentloaded' })
    const roads = await roadsAt(page)
    for (const [name, points] of Object.entries(walksEN)) {
      const road = roads.find(r => r[0] === 'hs.walk.' + name)
      assert.deepEqual(road?.[4], points.map(([x,y]) => [x,-y]))
    }
    await page.waitForFunction(() => !!window.wushan?.renderSteps, null, { timeout: 210000 })
    const report = await page.evaluate(async ({ courtyard, walksEN }) => {
      const g = window.wushan
      g.renderSteps(14)
      g.frameFrom(null)
      const terrain = (x,z) => g.space.describe([x,0,z], 'walk').surface.terrain
      const paths = courtyard.map(([name,...line]) => [name, line.map(([x,z]) => [x,terrain(x,z),z])])
      for (const [name,line] of Object.entries(walksEN)) {
        paths.push([name, line.map(([x,y]) => {
          // Spawn on the locker platform or the lower forecourt, not under a raised tile.
          const h = x >= -1018.46 && y <= 284.02
            ? x < -999.48 ? .895 : x < -999.12 ? 1.12 : 1.345
            : terrain(x,-y)
          return [x,h,-y]
        })])
      }
      paths.push(['RR', [[-995.1,1.345,-281.1],[-997.92,1.345,-281.1]]])
      for (const x of [-976.08,-972.17,-968.28]) {
        paths.push(['shelf ' + x, [[x,1.345,-283.5],[x,1.345,-280.53]]])
      }
      paths.push(['parking9', [
        [-978.77,1.345,-283.53],[-970.93,1.345,-283.53],[-967.49,1.345,-283.53],
        [-966.59,1.345,-284.25],[-962.1,3.36,-284.25],[-958.42,4.41,-284.25],
        [-956.52,4.41,-284.25]
      ]])
      const dist = (a,b) => Math.hypot(a[0]-b[0],a[2]-b[2])
      const walk = down => document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup',
        { key: 'w', code: 'KeyW', bubbles: true, cancelable: true }))
      const failures = []
      let count = 0, maxStep = 0, miss = 0
      for (const [name, path] of paths) {
        const court = courtyard.some(row => row[0] === name)
        for (let i = 1; i < path.length; i++) {
          for (const [a,b] of [[path[i-1],path[i]],[path[i],path[i-1]]]) {
            const yaw = Math.atan2(a[0]-b[0], a[2]-b[2])
            g.command({ type: 'visit', p: [a[0],a[1]+(court ? .31 : .19),a[2]], yaw, pitch: 0 })
            g.renderSteps(4)
            await g.warm()
            const start = g.renderSteps(court ? 30 : 16).fixed
            let pos = start, step = 0, stalled = 0
            walk(true)
            for (let j = 0; j < 510 && dist(pos,b) > .2 && stalled < 8; j++) {
              if ((b[0]-pos[0])*(b[0]-a[0])+(b[2]-pos[2])*(b[2]-a[2]) < 0) break
              const last = pos
              pos = g.renderSteps(court ? dist(pos,b) > 1 ? 12 : 4 : 7).fixed
              step = Math.max(step, Math.abs(last[1]-pos[1]))
              stalled = dist(pos,last) < .00015 ? stalled + 1 : 0
            }
            walk(false)
            g.renderSteps(court ? 22 : 5)
            count++
            maxStep = Math.max(maxStep,step)
            miss = Math.max(miss,dist(pos,b))
            if (dist(start,a) > .2 || dist(pos,b) > .34 || step > (court ? .28 : .24)
              || (!court && Math.abs(pos[1]-b[1]) > .23)) {
              failures.push({ name, a, b, start, pos, step })
            }
            if (count % 10 === 0) console.log('walked',count,name)
          }
        }
      }
      // Walk into each new guard from the paved side. Require free approach,
      // then a stop within one body radius of the rail (world XZ metres).
      const guards = []
      for (const [name,x,z,axis,edge] of [
        ['south return', -1004.75,-342.96,2,-342.08],
        ['infill', -1006.88,-359.03,0,-1007.945],
        ['parking curve', -1007.66,-371.62,0,-1008.945]
      ]) {
        const yaw = axis === 2 ? Math.PI : Math.PI / 2
        g.command({ type: 'visit', p: [x,terrain(x,z)+.31,z], yaw, pitch: 0 })
        g.renderSteps(4)
        await g.warm()
        const start = g.renderSteps(30).fixed
        walk(true)
        const pos = g.renderSteps(90).fixed
        walk(false)
        g.renderSteps(22)
        const gap = (axis === 2 ? -1 : 1) * (pos[axis]-edge)
        guards.push({ name, gap })
        if (gap < 0 || gap > .45 || dist(start,pos) < .35 || Math.abs(start[1]-pos[1]) > .25) {
          failures.push({ name, start, pos, gap })
        }
      }
      return { count, maxStep, miss, guards, failures }
    }, { courtyard, walksEN })
    console.log(JSON.stringify(report))
    assert.deepEqual(errors, [])
    assert.deepEqual(report.failures, [])
  } finally {
    await browser.close()
  }
}
check().catch(error => { console.error(error); process.exitCode = 1 })
