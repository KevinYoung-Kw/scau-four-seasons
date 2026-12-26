// SPDX-License-Identifier: MIT
import {measureFlicker} from '../flicker.mjs'
await measureFlicker(new URL('./views.json',import.meta.url),process.argv.slice(2))
