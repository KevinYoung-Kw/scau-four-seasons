// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import type {World} from '../../src/kernel/world'

// Restore the actual vehicle roster at each cut. Half-registrations
// remain invalid in both legacy saves and current checkpoints.
export function preDepot(data:ReturnType<World['save']>){
  const units=Object.keys(data.state.vehicles).filter(id=>id.startsWith('fleet.depot.'))
  assert.equal(units.length,29)
  for(const id of units){
    assert(data.objects[id])
    delete data.objects[id]
    delete data.state.vehicles[id]
  }
  return data
}
export function preParcel(data:ReturnType<World['save']>){
  preDepot(data)
  assert(data.objects['fleet.parcel42']&&data.state.vehicles['fleet.parcel42'])
  delete data.objects['fleet.parcel42']
  delete data.state.vehicles['fleet.parcel42']
  return data
}

// These fixtures represent streets that predate the 14 garage vehicles.
// Reject a duplicate vehicle during upgrade, just as we do in live saves.
export function preGarage(w:World,from:string){
  const data=preParcel(w.save())
  assert(w.def.upgrades?.some(rule=>rule.from.includes(from)))
  data.version=data.compatibility=from
  const later=w.def.entities.filter(e=>e.tags?.includes('garage.parked'))
  assert.equal(later.length,14)
  for(const {id} of later){delete data.state.vehicles[id];delete data.objects[id]}
  return data
}
