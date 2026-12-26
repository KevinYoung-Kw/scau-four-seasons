// SPDX-License-Identifier: MIT
import { randomBytes, randomInt } from 'node:crypto'
import type { Listing, Lobby, Topic } from '../../src/online/types'

const campus = ['紫荆径', '榕树下', '宁荫湖', '林风亭', '竹园', '六一场', '洪泽湖', '树木园'] as const
const controlKeys = ['op', 'kind', 'topic']

export function isTopic(v: unknown): v is Topic {
  return v === 'walk' || v === 'badminton' || v === 'football' || v === 'parcel'
}

// Per-process caps: reconnecting a socket must not reset discovery / creation budgets.
// No background timers. Existing joins, reconnections and input have separate paths.
export function allowance(burst: number, perSecond: number) {
  let credits = burst, last = performance.now()
  return () => {
    const now = performance.now()
    credits = Math.min(burst, credits + (now - last) * perSecond / 1000)
    last = now
    if (credits < 1) return false
    credits--
    return true
  }
}

export class RoomLobby {
  readonly title: string
  private topic: Topic
  private owner = ''
  private publicId?: string
  private activity: Listing['activity'] = 'idle'
  locked = false

  constructor(titles: Set<string>, make?: Topic, private readonly capacity=6) {
    // An unguessable public join handle and a human label, both unrelated to private tickets.
    let n = randomInt(1000 * campus.length)
    do {
      this.title = campus[n % campus.length] + ' · ' + String(Math.floor(n / campus.length)).padStart(3,'0')
      n++
    } while (titles.has(this.title))
    this.topic = make ?? 'walk'
    if (make) this.publish()
  }
  private publish() {
    this.publicId ??= randomBytes(12).toString('base64url')
  }
  matches(id: string) { return this.publicId === id }
  entered(id: string) {
    if (!this.owner) this.owner = id
  }
  retired(id: string, firstOnline?: string) {
    if (id === this.owner) this.owner = firstOnline ?? ''
  }
  control(id: string, command: Record<string, unknown>): boolean {
    const {kind,topic} = command
    if (Object.keys(command).some(k => !controlKeys.includes(k)) ||
        (kind !== 'publish' && kind !== 'hide' && kind !== 'lock' && kind !== 'unlock') ||
        (topic !== undefined && !isTopic(topic))) return false
    // A stale UI after a hand-off must not kick a player or mutate the new owner's room.
    if (id !== this.owner) return true
    if (kind === 'publish') {
      if (topic) this.topic = topic
      this.publish()
    } else if (kind === 'hide') this.publicId = undefined
    else this.locked = kind === 'lock'
    return true
  }
  // Discovery reads the last broadcast; it never drives game.frame() or simulation work.
  frame(raw: unknown) {
    const state = raw as {game?: {sport?: unknown}, offer?: unknown}
    const sport = state.game?.sport
    this.activity = sport === 'badminton' || sport === 'football' ? sport : state.offer ? 'offer' : 'idle'
    const lobby: Lobby = {
      ...(this.capacity!==6 && {capacity:this.capacity}),
      title: this.title, topic: this.topic, open: !!this.publicId, owner: this.owner, locked: this.locked
    }
    return {...state, lobby}
  }
  listing(seats: number, online: number): Listing | undefined {
    if (!this.publicId || !online) return
    // Explicit public projection only. Do not spread the frame, client state or private room here.
    return {...(this.capacity!==6 && {capacity:this.capacity}), id: this.publicId, title: this.title, topic: this.topic, seats, online,
      activity: this.activity, locked: this.locked}
  }
}
