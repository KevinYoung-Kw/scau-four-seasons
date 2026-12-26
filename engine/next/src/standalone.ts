// SPDX-License-Identifier: MIT
import {createMovement} from './main'
import {el} from './controls'
createMovement().catch(e=>{console.error(e);el('#msg').textContent='装配失败 · '+e.message})
