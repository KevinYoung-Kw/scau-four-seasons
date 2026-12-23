// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {cpSync,existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'

// Use the same clean SDK for content-only and Blender creators. It includes
// the shared player, pose and sound banks. Campus inspection tools have their
// own source portraits and site surveys and are not part of an empty project.
const files=[
  'package.json','package-lock.json','tsconfig.json','src',
  'scripts/agent.ts','scripts/arrival.mjs','scripts/build.mjs','scripts/detail.mjs',
  'scripts/siteGzip.mjs','scripts/siteGzip.d.mts',
  'scripts/contactDelivery.mjs','scripts/serve.mjs','scripts/stage.mjs','scripts/chrome.mjs',
  'scripts/audio/pack.ts','scripts/avatar','scripts/workshop','scripts/blender','scripts/lighting',
  'scripts/art/inventory.mjs','scripts/art/inventory.d.mts','scripts/campus/model-regions.ts',
  'scripts/art/cast.mjs','scripts/art/cast.d.mts','scripts/art/texture-profile.mjs','scripts/art/inspect-pieces.mjs',
  'scripts/inspection/library/catalog.ts','scripts/inspection/library/glb.ts','scripts/inspection/huize/loader.ts',
  'public/models/player.bin.gz','content/audio','art/handset/apps.webp','art/takes/welcome.json','art/vehicles/campus-cart.json'
]
export function emptyProject(root,project,extra=[]){
  mkdirSync(project)
  for(const p of [...files,...extra])cpSync(join(root,p),join(project,p),{recursive:true})
  for(const p of ['content/campus','content/packs','content/venues','content/installs','content/generated',
    'public/campus','node_modules'])assert.ok(!existsSync(join(project,p)),p+' leaked into blank project')
}
