// SPDX-License-Identifier: MIT
import {createHash} from 'node:crypto'
import {isDigest, maxEntries, packKey, type PackKey, type Rules} from '../../src/online/packs'
import type {Input} from '../../src/content/compiler'

const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')
export function sharedRules(rows: Rules): Rules {
  if (rows.length > 32 || !rows.every(packKey)) throw Error('Invalid shared room rules')
  const keys = [...rows].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  if (keys.some(([k], i) => i > 0 && keys[i - 1][0] === k)) throw Error('Duplicate shared room pack')
  return keys.length <= maxEntries ? keys : [['@set', String(keys.length), digest(JSON.stringify(keys))]]
}

// The fixed Python previewer and the TypeScript compiler read the same JSON.
// Encode finite numbers as binary64 so 1.0 / 1 and exponent formatting agree.
// Number tags live outside JSON syntax and cannot collide with user strings.
export function packDigest(data:unknown) {
  function render(x:unknown):string {
    if(typeof x==='number') {
      if(!Number.isFinite(x))throw Error('Invalid pack number')
      const f=Buffer.allocUnsafe(8)
      f.writeDoubleBE(x===0?0:x)
      return '#'+f.toString('hex')
    }
    if(x===null||typeof x==='boolean'||typeof x==='string')return JSON.stringify(x)
    if(Array.isArray(x))return '['+x.map(render).join(',')+']'
    if(typeof x==='object')return '{'+Object.keys(x).sort().map(k=>
      JSON.stringify(k)+':'+render((x as Record<string,unknown>)[k])).join(',')+'}'
    throw Error('Invalid pack value')
  }
  return digest(render(data))
}

/** Called after compile. Use the exact in-memory inputs of this build, including examples.
 * JSON has a schema version, but no release number. The digest distinguishes edits. */
export function communityRules(inputs: Input[], map: string, disabled: string[]): Rules {
  const keys: PackKey[] = []
  for (const {file, data} of inputs) {
    if (!/^game\/(?:packs|examples)\//.test(file)) continue
    const p = data as {map:string, id:string, schema:number}
    if (p.map !== map || disabled.includes(p.id)) continue
    keys.push([p.id, p.schema + '.0.0', packDigest(data)])
  }
  return sharedRules(keys)
}

/** Read-only, off-line bridge to wushan.activity.1 (#54). Approval comes from
 * the local audited build, never from a catalogue, the package or a room peer.
 * Even approved executable solo activities cannot declare themselves shared. */
export type Approval = {id:string, version:string, world:string, bytes:number}
export const activityLimit = 64 * 1024 * 1024
export function inspectActivity(bytes:Uint8Array, world:string, registry:Readonly<Record<string, Approval>>) {
  if (!isDigest(world) || !bytes.length || bytes.length > activityLimit) throw Error('Invalid activity size or world')
  const hash = digest(bytes)
  if (!Object.hasOwn(registry, hash)) throw Error('Activity build not approved')
  const build = registry[hash]
  if (build.bytes !== bytes.length || world !== build.world || !packKey([build.id,build.version,hash]) ||
      build.id.length > 64 || !/^[a-z][a-z0-9-]*(?:[.][a-z][a-z0-9-]*)+$/.test(build.id))
    throw Error('Incompatible activity build')
  const payload = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  const info=payload?.info
  const line=(v:unknown,max:number)=>typeof v==='string'&&v.length>0&&v.length<=max&&
    v.trim()===v&&!/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)
  if (payload?.format !== 'wushan.activity.1' || payload.info?.id !== build.id ||
      payload.info.version !== build.version || payload.info.world !== world ||
      !line(info.name,12)||!line(info.title,50)||!line(info.summary,112)||!line(info.controls,22)||
      !Array.isArray(info.features)||info.features.length>3||!info.features.every((s:unknown)=>line(s,16))||
      Object.keys(info).some(k=>!['id','version','world','name','title','controls','features','summary'].includes(k))||
      Object.keys(payload).some(k => !['format','info','module','style','notice'].includes(k)) ||
      ![payload.module,payload.style,payload.notice].every(s => typeof s === 'string' && s.length))
    throw Error('Invalid activity envelope')
  return {id:build.id, version:build.version, hash, mode:'solo' as const}
}
