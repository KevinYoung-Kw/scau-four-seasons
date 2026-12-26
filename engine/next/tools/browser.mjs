// SPDX-License-Identifier: MIT
// Chrome on the development host. No remote services or production pages.
import {chromium} from 'playwright-core'
export const launch=()=>chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--use-angle=metal','--ignore-gpu-blocklist','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
