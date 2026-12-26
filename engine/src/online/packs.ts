// SPDX-License-Identifier: MIT
/** Only active shared rules are sent. No paths, install lists or executable data. */
export type PackKey = readonly [id: string, version: string, sha256: string]
export type Rules = readonly PackKey[]
export const maxEntries = 8 // even the largest hello with two private tokens fits in 2048 bytes
export const isDigest = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
const validId = /^[a-z][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)*$/
export const isVersion = (s: unknown): s is string => typeof s === 'string' &&
  /^(0|[1-9]\d{0,5})[.](0|[1-9]\d{0,5})[.](0|[1-9]\d{0,5})$/.test(s)

export function packKey(v: unknown): v is PackKey {
  return Array.isArray(v) && v.length === 3 && typeof v[0] === 'string' && v[0].length <= 100 &&
    validId.test(v[0]) && !v[0].split('.').some(k=>['constructor','prototype','__proto__'].includes(k)) &&
    isVersion(v[1]) && isDigest(v[2])
}
export function validRules(v: unknown): v is Rules {
  if (!Array.isArray(v) || v.length > maxEntries) return false
  // 9..32 packs are committed by the build as one aggregate, never a truncated prefix.
  if (v.length === 1 && Array.isArray(v[0]) && v[0][0] === '@set')
    return v[0].length === 3 && typeof v[0][1] === 'string' && /^(9|[12]\d|3[0-2])$/.test(v[0][1]) && isDigest(v[0][2])
  return v.every((p, i) => packKey(p) && (!i || v[i - 1][0] < p[0]))
}
export type Difference = 'missing_pack' | 'extra_pack' | 'pack_version' | 'pack_hash' | 'pack_set'
export function difference(room: Rules, local: Rules): {code: Difference, pack?: string} | undefined {
  if (room[0]?.[0] === '@set' || local[0]?.[0] === '@set')
    return JSON.stringify(room) === JSON.stringify(local) ? undefined : {code:'pack_set'}
  for (const [pack, version, digest] of room) {
    const own = local.find(p => p[0] === pack)
    if (!own) return {code:'missing_pack', pack}
    if (own[1] !== version) return {code:'pack_version', pack}
    if (own[2] !== digest) return {code:'pack_hash', pack}
  }
  const extra = local.find(p => !room.some(r => r[0] === p[0]))
  if (extra) return {code:'extra_pack', pack:extra[0]}
}

export function helloFields(world: string, mods: Rules) {
  if (!validRules(mods)) throw Error('联机包清单有误，请重新构建游戏包。')
  return {v:2, world, mods}
}
export function packHint(reason: unknown, name: unknown) {
  const id = typeof name === 'string' && name.length <= 100 && validId.test(name) ? '「' + name + '」' : ''
  switch (reason) {
    case 'missing_pack':return '缺少房间启用的模组' + id + '，请与房主使用同一份游戏包。'
    case 'extra_pack':return '你多启用了模组' + id + '，请停用后重新加入。'
    case 'pack_version':return '模组' + id + '版本不同，请与房主对齐版本。'
    case 'pack_hash':return '模组' + id + '同版本内容不同，请核对游戏包来源。'
    case 'pack_set':return '双方的联机模组组合不同，请使用同一份游戏包。'
    case 'pack_invalid':return '联机包清单无法识别，请更新游戏包。'
  }
}
