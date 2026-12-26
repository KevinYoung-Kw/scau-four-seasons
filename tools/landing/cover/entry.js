// SPDX-License-Identifier: MIT
// A bare entry keeps the engine's default plaza. A postcard explicitly
// chooses a landmark and season. The static cover never loads the game.
let selected=false,quality='auto';
const tiers=[byId('qualityLow'),byId('qualityHigh')];
function setQuality(i){
  quality=i?'clear':'auto';
  go.href=destination(false).href;
  byId('explore').href='./explore.html'+(i?'?quality=clear':'');
  tiers.forEach((button,n)=>button.setAttribute('aria-pressed',String(i===n)));
}
tiers.forEach((button,i)=>button.onclick=()=>setQuality(i));
setQuality(new URLSearchParams(location.search).get('quality')==='clear'?1:0);
function select(i,initial=false){
  const {name,story}=choices[i].dataset;
  selected=!initial;
  stopFilm();choice=i;
  go.href=destination(false).href;
  choices.forEach((btn,j)=>{
    btn.setAttribute('aria-pressed',String(i===j));
    shots[j].classList.toggle('printed',i===j);
    shots[j].setAttribute('aria-hidden',String(i!==j));
  });
  byId('startPlace').textContent='从'+(initial?'体育馆广场':name)+'出发';
  byId('shotName').textContent=story;
  if(!paused)autoplayTimer=setTimeout(play,initial?480:120);
}
function destination(map){
  const dest=new URL('./play.html',location.href);
  if(selected){
    dest.hash=choices[choice].dataset.place;
    dest.searchParams.set('season',choices[choice].dataset.film);
  }
  if(map)dest.searchParams.set('open','map');
  if(quality==='clear')dest.searchParams.set('quality',quality);
  return dest;
}
go.onclick=e=>{
  if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  if(starting){e.preventDefault();return}
  starting=true;
  suspend();
};
goMap.onclick=()=>{
  if(starting)return;
  starting=true;
  suspend();
  location.assign(destination(true).href);
};
window.addEventListener('pageshow',e=>{
  if(e.persisted){starting=false;continueFilm()}
});
select(0,true);
    if(location.hash==='#album')byId('viewAlbum').click();
    choices.forEach((btn,i)=>{
      btn.onclick=()=>select(i);
      btn.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        e.preventDefault();
        const j=e.key==='Home'?0:e.key==='End'?choices.length-1:(i+(e.key==='ArrowLeft'?-1:1)+choices.length)%choices.length;
        select(j);choices[j].focus({preventScroll:true});
      };
    });
    swipe(byId('scenery'),d=>select((choice+d+choices.length)%choices.length));
    function quickStart(e){
      if(letter.hidden||starting||e.repeat||e.metaKey||e.altKey||e.ctrlKey)return;
      if(journal.open||photo.open)return;
      if(!prefs.hidden){if(e.key==='Escape')options(false,true);return}
      if(e.key.toLowerCase()==='w'){e.preventDefault();go.click()}
      if(e.key.toLowerCase()==='m'){e.preventDefault();goMap.click()}
    }
    document.addEventListener('keydown',quickStart);
