// SPDX-License-Identifier: MIT
// Set WUSHAN_QA_DIR to an absolute path to choose a different output root.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function prepareVehicleQA(port) {
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid local port')
  const windows = process.platform === 'win32'
  const root = process.env.WUSHAN_QA_DIR || os.tmpdir()
  assert.ok(path.isAbsolute(root), 'WUSHAN_QA_DIR must be an absolute path')
  const parent = path.join(root, 'hs-truck', String(port))
  // Check each existing ancestor before creating its child. A stale Windows
  // junction must not silently send screenshots or browser profiles to C:.
  const volume = path.parse(parent).root
  let dir = volume
  for (const part of path.relative(volume, parent).split(path.sep).filter(Boolean)) {
    dir = path.join(dir, part)
    if (!fs.existsSync(dir)) fs.mkdirSync(dir)
    if (windows) {
      const actual = path.parse(fs.realpathSync.native(dir)).root
      assert.equal(actual.toLowerCase(), volume.toLowerCase(), 'QA path changes volume')
    }
  }
  const out = fs.mkdtempSync(path.join(parent, 'run-'))
  const tmp = path.join(out, 'temp')
  fs.mkdirSync(tmp)
  for (const key of ['TMP', 'TEMP', 'TMPDIR', 'PLAYWRIGHT_ARTIFACTS_DIR']) process.env[key] = tmp
  return out
}

module.exports = { prepareVehicleQA }
