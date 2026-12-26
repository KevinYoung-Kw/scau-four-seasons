// SPDX-License-Identifier: MIT
// Original campus tabby and gate for the game pass. One small, inline vector
// print. Switching names only changes the ink; never create a WebGL context.
export const badgeIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="15" rx="2"/><path d="M15 10h4m-4 4h3M5.5 16c.6-3.4 5.4-3.4 6 0"/><circle cx="8.5" cy="10.4" r="2"/></svg>'

const photo=`<svg class="wl-tabby" aria-hidden="true" viewBox="0 0 160 188" fill="none">
  <rect width="160" height="188" fill="#a8d5d2"/>
  <circle cx="117" cy="46" r="33" fill="#ffedb8"/>
  <path fill="#e6f1df" d="M-6 33Q8 22 19 26C23 11 48 14 48 27Q61 23 66 33zM90 68Q97 58 114 58C114 48 139 41 143 57Q167 51 169 68z"/>
  <path fill="#609d8c" d="M0 113q35-30 74-8 50-27 87-10v64H0z"/>
  <path fill="#397765" d="M0 117q12-35 30 5t78 9q31-23 52-12v70H0"/>
  <path fill="#1c4e45" d="M24 191Q20 147 47 140c20-9 46-10 65-1q26 7 25 52"/>
  <path fill="#467867" d="M22 190q3-38 32-38l1 37M137 190q-2-38-30-38l-1 37"/>
  <path fill="#fdf0d5" d="m53 132 27 52 27-52"/>
  <path fill="#dd763f" d="m74 145 6-6 7 6-4 7 5 17-8 17-8-17 5-17z"/>
  <path fill="#123e37" d="m38 150 19-17 23 51 24-51 18 17-9 6 5 5-21 28H64l-22-28 5-5z"/>
  <path stroke="#efc577" stroke-width="2" d="m44 150 10-8 24 47m39-39-10-8-24 47"/>
  <path fill="#eac883" d="M20 189q-1-32 12-40l9 3-7 37zm120 0q1-32-12-40l-9 3 7 37z"/>
  <path fill="var(--coat)" stroke="#5f3928" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
    d="M27 69Q21 46 27 21c2-9 9-5 15-1l21 17q16-4 34 0l23-17c9-7 13-5 14 4q4 23-1 46 10 14 7 28l5 8-7 1c-8 25-36 35-58 35s-51-10-58-35l-7-1 5-8q-4-17 7-29Z"/>
  <path fill="#e88675" d="M33 57q-3-14 0-30l20 15zM127 57q3-14 0-30l-20 15z"/>
  <g fill="var(--stripe)"><path d="M61 38q3-1 8-2l-1 20q-1 8-4 1zM75 35h10l-3 29q-2 6-4 0zM91 36l9 2-5 20q-3 6-4-1z"/>
    <path d="m22 78 16 4q5 3-1 5l-17-1zm-2 15 17-1q7 2 0 6l-18 4zM138 78l-16 4q-5 3 1 5l17-1zm2 15-17-1q-7 2 0 6l18 4z"/></g>
  <path fill="#fff2d4" d="M23 106Q67 111 77 77q3-9 6 0 10 34 54 29-5 24-43 33H67q-37-8-44-33Z"/>
  <g fill="#302823"><ellipse cx="52" cy="84" rx="8" ry="10"/><ellipse cx="108" cy="84" rx="8" ry="10"/></g>
  <g fill="#fff9e6"><circle cx="50" cy="81" r="2.5"/><circle cx="106" cy="81" r="2.5"/></g>
  <g fill="#ec967d" opacity=".8"><ellipse cx="49" cy="100" rx="10" ry="4"/><ellipse cx="111" cy="100" rx="10" ry="4"/></g>
  <g stroke="#4b3023" stroke-linecap="round" stroke-width="2.2"><path d="M80 101v3m-11 3q5 6 11-3 6 9 11 3"/>
    <path stroke-width="1.6" d="m39 103-30-5m31 10-32 6m113-11 30-5m-31 10 32 6"/></g>
  <path fill="#ad5844" d="M74 97q6-4 12 0-6 10-12 0Z"/>
  <g transform="translate(101 172)" fill="#ffdc88"><path d="m0-7 2 4 5 1-4 4 1 5-4-3-4 3 1-5-4-4 5-1Z"/></g>
</svg>`

const scenery=`<svg class="wl-engrave" aria-hidden="true" viewBox="0 0 600 132" fill="none" stroke="currentColor" stroke-width="1.35">
  <path d="M-6 87Q132-9 282 79T618 37M-6 96Q139 3 280 86T618 47M-6 106Q132 12 279 92T618 57"/>
  <path d="M-9 93q108-42 218 0t201-5Q521 29 609 79M-9 98q108-42 218 0t201-5Q521 34 609 84"/>
  <g transform="translate(325 17)" fill="#faf5d9">
   <path d="M-72 107V63H-6v44m129 0V63h67v44M-80 54H0v9h-80zM120 54h78v9h-78z"/>
   <path d="M-69 70h58m140 0h58M-70 98h60m140 0h60M-55 78h6v18h-6zm18 0h6v18h-6zm185 0h6v18h-6zm19 0h6v18h-6z"/>
   <path d="M-7 107V34h131v73zm9 0V44h113v63zM-15 27h147v9H-15zM44 107V61q15-21 30 0v46zM9 107V70q13-18 26 0v37zM83 107V70q13-18 26 0v37z"/>
   <path d="M-16 26q35-6 42-17h64q9 12 43 17zM20 9l4-4h69l4 4zM-28 109h172m-188 5h217M31 14h56"/>
  </g>
</svg>`

export const campusPass=`<div class="wl-pass-wrap" aria-hidden="true">
  <div class="wl-pass" id="wl-pass">
    ${scenery}
    <div class="wl-pass-head"><b>游历五山</b><span>学生证</span></div>
    ${photo}
    <div class="wl-pass-copy"><span>联机昵称</span><b id="wl-print"></b></div>
    <div class="wl-ink"><span>五山</span><b>同 行</b></div>
    <div class="wl-pass-foot"><span>五山校区</span><span>游戏纪念</span></div>
  </div>
</div>`
