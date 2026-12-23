// SPDX-License-Identifier: MIT
// node tools/gamekit/walk_truck.cjs PORT  (real parked vehicle, no teleport or summon)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { prepareVehicleQA } = require('./vehicle_qa.cjs')
const port = Number(process.argv[2] || 4187)
const id = 'fleet.parcel42'
const title = '蓝色厢式轻卡'
const distance = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2])

async function check() {
  const out = prepareVehicleQA(port)
  console.log(out)
  const { launch } = require('./walk_surface.cjs')
  const browser = await launch()
  const errors = [], log = {}
  let stage = 'loading', last
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 864 } })
    await context.addInitScript(() => Object.defineProperty(Element.prototype, 'requestPointerLock', { value: undefined, configurable: true }))
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message.slice(0, 240)))
    page.on('response', r => {
      if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) errors.push(r.status() + ' ' + r.url().slice(0, 160))
    })
    await page.goto(`http://127.0.0.1:${port}/play.html?capture#huashan.driver`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !!window.wushan?.renderSteps, null, { timeout: 240000 })
    assert.ok(await page.evaluate(() => !Element.prototype.requestPointerLock))
    const step = async (ticks, label) => {
      if (label) stage = label
      last = await page.evaluate(([id, ticks]) => {
        const g = window.wushan
        const frame = g.renderSteps(ticks)
        const { actor, vehicles } = g.data().state
        const { yaw, speed, odometer, steer, corners, pitch, roll, springs } = vehicles[id] || {}
        const { kind, host, side, index, duration } = actor.transition || {}
        return {
          tick: frame.tick, p: actor.p, facing: actor.yaw, riding: actor.riding, kind,
          host, side, index, duration, yaw, speed, odometer, steer, pitch, roll, corners, springs,
          truck: g.fleet().items.find(x => x.id === id)?.position, eye: frame.camera.eye,
          first: document.querySelector('#quick [data-action="camera"]')?.title === '切换第三人称'
        }
      }, [id, ticks])
      if (label) log[label] = last
      return last
    }
    // Local shot coordinates are [right, up from road, rearward]. Changing
    // the witness camera never repositions the actor or moves the vehicle.
    const photo = async (file, eye, target, fov = 51) => {
      const at = ([x, y, z]) => {
        const { truck: [a, b, c], yaw } = last
        return [a + x * Math.cos(yaw) + z * Math.sin(yaw), b - 1.7 + y,
          c - x * Math.sin(yaw) + z * Math.cos(yaw)]
      }
      const view = eye ? { eye: at(eye), target: at(target), fov } : null
      const image = await page.evaluate(async view => {
        const g = window.wushan
        g.frameFrom(view)
        try {
          g.renderSteps(0)
          await g.warm()
          return g.renderSteps(0, true).image
        } finally {
          g.frameFrom(null)
        }
      }, view)
      fs.writeFileSync(path.join(out, file + '.jpg'), Buffer.from(image.split(',')[1], 'base64'))
    }
    const camera = async first => {
      if (last.first !== first) await page.keyboard.press('c')
      assert.equal((await step(12)).first, first)
    }

    const landing = await step(20, 'landing')
    await page.evaluate(() => window.wushan.warm().then(() => true))
    const matches = await page.evaluate(title => window.wushan.fleet({ text: title }).items.map(
      ({ id, name, kind }) => ({ id, name, kind })), title)
    assert.deepEqual(matches, [{ id, name: title, kind: 'car' }])
    assert.ok(landing.truck && distance(landing.p, landing.truck) < 4.2, 'Unexpected landing')
    await photo('01-landing')
    await photo('02-profile', [8.4, 2.08, 0], [0, 1.65, 0], 32)
    await photo('03-front', [5.5, 2.28, -6.9], [0, 1.59, -.14], 38)
    await photo('04-rear', [-3.12, 2.33, 3.85], [0, 1.75, 2.60], 52)
    await photo('04-dock', [3.05, 1.21, 2.955], [0, 1.15, 2.92], 49)
    assert.ok(Math.abs(landing.truck[1] - 1.932) < .003, 'Truck floating at dock')
    assert.ok(Math.abs(landing.yaw) < .001, 'Truck is not square to dock')
    await page.keyboard.press('e')
    const entering = await step(42, 'boarding')
    assert.equal(entering.host, id)
    assert.equal(entering.kind, 'mount')
    await photo('05-door', [4.3 * entering.side, 1.49, -2.6], [0, 1.15, -1.96], 47)
    const seated = await step(entering.duration - entering.index + 20, 'seated')
    assert.equal(seated.riding, id)
    await camera(true)
    await step(14, 'driver')
    await photo('06-driver')
    await camera(false)
    await step(18, 'chase')
    await photo('07-chase')
    assert.ok(Math.abs(last.eye[0] - last.truck[0]) > 1.06 ||
      last.eye[1] > last.truck[1] + 1.7 || Math.abs(last.eye[2] - last.truck[2]) > 3,
      'Chase camera inside cargo body')
    await camera(true)
    assert.ok(Math.abs(last.facing - last.yaw) < .04, 'Driver camera still facing sideways')

    // Pull away, reverse until the solid dock stops the truck, then leave
    // again. The wall and the cab must both remain in their original places.
    await page.keyboard.down('w')
    for (let i = 0; i < 30 && last.odometer < seated.odometer + 2.1; i++) await step(10)
    await page.keyboard.up('w')
    await page.keyboard.down('Space')
    const clear = await step(100, 'clear')
    await page.keyboard.up('Space')
    assert.ok(distance(seated.truck, clear.truck) > 2, 'Unable to clear dock')
    await page.keyboard.down('s')
    await step(250, 'reverse')
    await page.keyboard.up('s')
    await page.keyboard.down('Space')
    const docked = await step(70, 'docked')
    await page.keyboard.up('Space')
    const rear = -docked.truck[2] - 5.995 / 2
    assert.ok(Math.abs(rear - 284.028) < .015, 'Truck missed dock face')
    assert.ok(Math.abs(docked.truck[1] - 1.932) < .004, 'Truck climbed dock')
    await photo('07-docked', [3, 1.26, 2.89], [-.6, 1.2, 2.95], 51)

    // Throttle and brake with real controls. Change course only after the
    // front axle has cleared the parked bikes. End the run on the lane.
    stage = 'depart'
    await page.keyboard.down('w')
    for (let i = 0; i < 20 && last.odometer < docked.odometer + 1.55; i++) await step(12)
    const moving = await step(0, 'moving')
    assert.ok(moving.speed > .4 && moving.odometer > docked.odometer + 1, 'Unable to pull away')
    await page.keyboard.down('d')
    for (let i = 0; i < 14 && last.odometer < docked.odometer + 3.12; i++) await step(6)
    const turn = await step(0, 'turn')
    await photo('08-steering')
    await photo('09-turn', [5.5, 2.16, -5.9], [0, 1.5, -.58], 40)
    await page.keyboard.up('d')
    await page.keyboard.up('w')
    await page.keyboard.down('Space')
    await step(6, 'braking')
    await photo('10-brake', [3.8, 2.28, 6.61], [0, 1.61, .41], 44)
    await step(95)
    await page.keyboard.up('Space')
    const stopped = await step(15, 'stopped')
    assert.equal(stopped.riding, id)
    assert.ok(Math.abs(stopped.speed) < .08, 'Truck still moving')
    assert.ok(distance(seated.truck, stopped.truck) > 3, 'No departure')
    assert.ok(turn.steer < -.01 && Math.sin(turn.yaw - seated.yaw) < -.01, 'Right steering failed')
    assert.ok(turn.corners?.length === 4 && turn.corners.every((n, j) =>
      n > (docked.corners?.[j] ?? 0) + 1), 'Wheel travel missing')
    await page.keyboard.press('e')
    const exit = await step(36, 'exit')
    assert.equal(exit.kind, 'dismount')
    await step(exit.duration - exit.index + 20, 'onFoot')
    assert.ok(!last.riding && !last.kind, 'Failed to leave cab')
    const foot = last
    // Choose a walking key pointing away from whichever side the game used.
    const angle = foot.facing - foot.yaw
    const scores = [-Math.sin(angle), Math.cos(angle), Math.sin(angle), -Math.cos(angle)].map(x => x * exit.side)
    const key = ['w', 'd', 's', 'a'][scores.indexOf(Math.max(...scores))]
    await page.keyboard.down(key)
    await step(42)
    await page.keyboard.up(key)
    const away = await step(8, 'away')
    await photo('11-parked', [7.8, 2.8, 3.4], [0, 1.34, -.25], 39)
    assert.ok(distance(foot.p, away.p) > .24 && !away.riding, 'Unable to walk away')
    assert.ok(distance(foot.truck, away.truck) < .12, 'Vehicle moved after dismount')
    assert.deepEqual(errors.slice(0, 3), [])
    console.log(JSON.stringify({
      ok: true, metres: distance(seated.truck, stopped.truck), rotation: turn.yaw - seated.yaw,
      odometer: stopped.odometer - docked.odometer, exit: exit.side, walk: distance(foot.p, away.p)
    }))
  } catch (error) {
    console.error(JSON.stringify({ stage, error: error.message.slice(0, 260), last, errors: errors.slice(0, 3) }))
    process.exitCode = 1
  } finally {
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ stage, log, errors }, null, 2))
    await browser.close()
  }
}

check().catch(error => { console.error(error.message.slice(0, 480)); process.exitCode = 1 })
