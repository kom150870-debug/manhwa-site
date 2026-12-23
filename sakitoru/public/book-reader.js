/* Fullscreen-like independent book view; only uses pages already authorized by the existing reader. */
(function(){
'use strict';
let session=null;
const $b=(s)=>session?.dialog.querySelector(s);
const en=()=>document.documentElement.lang==='en';
const label=(mn,eng)=>en()?eng:mn;
// Book opens with one right-hand first page; following spreads pair pages in order.
function spreadAt(index,count,two){
  if(count<1)return [];
  const n=Math.max(0,Math.min(count-1,Math.trunc(Number(index)||0)));
  if(!two||n===0)return [n];
  const first=n%2?n:n-1;
  return first+1<count?[first,first+1]:[first];
}
function stepAt(index,count,two,direction){
  const spread=spreadAt(index,count,two);
  if(!spread.length)return 0;
  if(direction>0)return Math.min(count-1,spread.at(-1)+1);
  return Math.max(0,spread[0]-1);
}
function open(){
  if(session||!document.body.classList.contains('is-reading')||document.querySelector('#vip-reader-lock'))return;
  const original=[...document.querySelectorAll('.reader-panel')];
  if(!original.length)return;
  const [,sid,cid]=location.hash.split('/');
  captureReaderPosition();
  const start=Number(document.querySelector('#reader-page')?.value)||0;
  pageObserver?.disconnect();finishObserver?.disconnect();++readerSession;
  const dialog=document.createElement('dialog');
  dialog.id='mur-book-reader';dialog.setAttribute('aria-label',label('Номоор унших','Book reader'));
  dialog.innerHTML=`
    <div class="book-top">
      <div class="book-heading"><strong></strong><small>${label('Номын горим','Book mode')}</small></div>
      <button type="button" data-action="single" aria-pressed="false">${label('1 нүүр','1 page')}</button>
      <button type="button" data-action="double" aria-pressed="false">${label('2 нүүр','2 pages')}</button>
      <button type="button" data-action="close" class="book-close">${label('Хаах','Close')} ✕</button>
    </div>
    <div class="book-orientation">${label('Утсаа хөндлөн эргүүлбэл номын хоёр нүүр зэрэг харагдана.','Rotate your phone to see both pages.')}</div>
    <div class="book-viewport" tabindex="0" aria-label="${label('Номын хуудас','Book pages')}">
      <div class="book-spread"></div>
    </div>
    <div class="book-bottom">
      <button type="button" data-action="prev" aria-label="${label('Өмнөх хуудас','Previous page')}">‹</button>
      <label class="book-page-label">${label('Хуудас','Page')} <input id="book-page-number" type="number" min="1" max="${original.length}" inputmode="numeric" aria-label="${label('Хуудасны дугаар','Page number')}"></label>
      <span class="book-count" role="status" aria-live="polite"></span>
      <button type="button" data-action="next" aria-label="${label('Дараагийн хуудас','Next page')}">›</button>
      <button type="button" data-action="zoom-out" aria-label="${label('Жижигрүүлэх','Zoom out')}">−</button>
      <button type="button" data-action="fit" aria-label="${label('Хэмжээнд тааруулах','Fit to screen')}">100%</button>
      <button type="button" data-action="zoom-in" aria-label="${label('Томруулах','Zoom in')}">+</button>
      <button type="button" data-action="full" aria-label="${label('Бүтэн дэлгэц','Fullscreen')}">⛶</button>
      <button type="button" data-action="finish" class="book-finish" hidden>${label('Дуусгах','Finish')}</button>
    </div>`;
  session={dialog,original,sid,cid,index:start,mode:'auto',zoom:1,previousOverflow:document.body.style.overflow,resize:null,swipe:null};
  document.body.append(dialog);
  document.body.style.overflow='hidden';
  dialog.querySelector('.book-heading strong').textContent=document.querySelector('.reader-title')?.textContent||label('Манга','Manga');
  dialog.showModal();
  if(!document.fullscreenEnabled)$b('[data-action=full]').hidden=true;
  // The whole document is inert while dialog is open; original reader remains intact.
  session.resize=new ResizeObserver(()=>{if(!session)return;const two=wantTwo(),was=session.two;if(was!==two)draw();else sizePages()});
  session.resize.observe($b('.book-viewport'));
  dialog.addEventListener('cancel',e=>{e.preventDefault();close(true)});
  dialog.addEventListener('click',onClick);
  dialog.addEventListener('change',e=>{if(e.target.id==='book-page-number'){session.index=Math.max(0,Math.min(original.length-1,(Number(e.target.value)||1)-1));draw()}});
  dialog.addEventListener('keydown',onKey);
  const viewport=$b('.book-viewport');
  viewport.addEventListener('touchstart',e=>{if(session?.zoom===1&&e.touches.length===1)session.swipe={x:e.touches[0].clientX,y:e.touches[0].clientY};else if(session)session.swipe=null},{passive:true});
  viewport.addEventListener('touchend',e=>{if(!session?.swipe||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-session.swipe.x,dy=e.changedTouches[0].clientY-session.swipe.y;session.swipe=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.4)turn(dx<0?1:-1)},{passive:true});
  viewport.addEventListener('touchcancel',()=>{if(session)session.swipe=null},{passive:true});
  draw();
}
function wantTwo(){
  if(!session)return false;
  const v=$b('.book-viewport');
  // Even if two-page mode was selected, use one page in portrait on a narrow phone.
  return session.mode!=='single'&&v.clientWidth>=Math.max(520,v.clientHeight*1.05);
}
function draw(direction=0){
  if(!session)return;
  const s=session, two=wantTwo(), indexes=spreadAt(s.index,s.original.length,two);
  if(!indexes.length)return;
  s.two=two;s.index=indexes[0];
  const spread=$b('.book-spread');spread.replaceChildren();
  spread.classList.toggle('book-two',two);
  spread.classList.toggle('book-cover',two&&s.index===0);
  spread.classList.remove('turn-next','turn-prev');
  if(direction)spread.classList.add(direction>0?'turn-next':'turn-prev');
  if(two&&s.index===0){const blank=document.createElement('div');blank.className='book-blank';blank.setAttribute('aria-hidden','true');spread.append(blank)}
  for(const n of indexes){
    const box=document.createElement('div');box.className='book-sheet';box.dataset.page=n;
    const clone=s.original[n].querySelector('img').cloneNode(true);
    clone.loading='eager';clone.draggable=false;clone.removeAttribute('width');clone.removeAttribute('height');
    box.append(clone);
    s.original[n].querySelectorAll('.region-overlay').forEach(r=>box.append(r.cloneNode(true)));
    spread.append(box);
    clone.addEventListener('load',()=>{if(session===s){sizePages();syncControls()}},{once:true});
  }
  if(two&&indexes.length===1&&s.index!==0){const blank=document.createElement('div');blank.className='book-blank';blank.setAttribute('aria-hidden','true');spread.append(blank)}
  $b('.book-viewport').scrollTo({top:0,left:0});
  sizePages();syncControls();setReaderPosition(s.index,true);
}
function sizePages(){
  if(!session)return;
  const s=session,v=$b('.book-viewport'),spread=$b('.book-spread');
  const maxW=Math.max(40,(v.clientWidth-24)/(s.two?2:1)), maxH=Math.max(40,v.clientHeight-20);
  let pages=[...spread.querySelectorAll('.book-sheet')];
  // Use each source image's true aspect ratio, not cropped or forced into a template.
  let widths=[];
  for(const sheet of pages){
    const img=sheet.querySelector('img'),trim=Number(img.dataset.trimTop)||0,srcW=Number(img.dataset.pageWidth)||img.naturalWidth,srcH=Number(img.dataset.pageHeight)||img.naturalHeight,validTrim=trim>0&&srcW>0&&srcH>trim;
    const r=validTrim?srcW/(srcH-trim):(img.naturalWidth&&img.naturalHeight?img.naturalWidth/img.naturalHeight:.66);
    if(validTrim){img.style.height='auto';img.style.marginTop=-(trim/srcW*100)+'%';img.style.objectFit='initial'}
    const w=Math.max(1,Math.floor(Math.min(maxW,maxH*r)*s.zoom));sheet.style.width=w+'px';
    sheet.style.height=Math.floor(w/r)+'px';widths.push(w);
  }
  for(const blank of spread.querySelectorAll('.book-blank')){blank.style.width=(widths[0]||Math.min(maxW,maxH*.66))+'px';blank.style.height=pages[0]?.style.height||'auto'}
  spread.style.minWidth= v.clientWidth+'px';
  $b('[data-action=fit]').textContent=Math.round(s.zoom*100)+'%';
  spread.classList.toggle('is-zoomed',s.zoom>1);
  v.classList.toggle('is-zoomed',s.zoom>1);
}
function syncControls(){
  if(!session)return;
  const s=session, indexes=spreadAt(s.index,s.original.length,s.two),atEnd=indexes.at(-1)===s.original.length-1;
  $b('#book-page-number').value=s.index+1;
  $b('.book-count').textContent=(indexes.length>1?(indexes[0]+1)+'–'+(indexes.at(-1)+1):indexes[0]+1)+' / '+s.original.length;
  $b('[data-action=prev]').disabled=s.index===0;
  $b('[data-action=next]').disabled=atEnd;
  $b('[data-action=single]').setAttribute('aria-pressed',String(!s.two));
  $b('[data-action=double]').setAttribute('aria-pressed',String(s.two));
  $b('[data-action=double]').disabled=$b('.book-viewport').clientWidth<Math.max(520,$b('.book-viewport').clientHeight*1.05);
  $b('[data-action=zoom-out]').disabled=s.zoom<=1;
  $b('[data-action=zoom-in]').disabled=s.zoom>=3;
  const finish=$b('[data-action=finish]');finish.hidden=!atEnd;
  finish.disabled=!atEnd||![...$b('.book-spread').querySelectorAll('.book-sheet img')].every(i=>i.complete&&i.naturalWidth>0);
}
function turn(direction){
  if(!session)return;const s=session,n=stepAt(s.index,s.original.length,s.two,direction);
  if(n===s.index||spreadAt(n,s.original.length,s.two)[0]===s.index)return;
  s.index=n;draw(direction);
}
function onClick(e){
  const button=e.target.closest('button[data-action]');if(!button||button.disabled||!session)return;
  switch(button.dataset.action){
    case 'prev':turn(-1);break;case 'next':turn(1);break;
    case 'single':session.mode='single';draw();break;
    case 'double':session.mode='double';draw();break;
    case 'zoom-in':session.zoom=Math.min(3,session.zoom+.5);sizePages();syncControls();break;
    case 'zoom-out':session.zoom=Math.max(1,session.zoom-.5);sizePages();syncControls();break;
    case 'fit':session.zoom=1;$b('.book-viewport').scrollTo({top:0,left:0});sizePages();syncControls();break;
    case 'full':if(document.fullscreenElement){document.exitFullscreen?.().catch(()=>{})}else{session.dialog.requestFullscreen?.().catch(()=>{})}break;
    case 'close':close(true);break;
    case 'finish':setReaderPosition(session.original.length-1,true,true);session.index=session.original.length-1;close(true);requestAnimationFrame(()=>document.querySelector('#reader-finish')?.scrollIntoView({block:'start'}));break;
  }
}
function onKey(e){if(e.target.matches('input'))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();turn(e.key==='ArrowLeft'?-1:1)}}
function close(restore=true){
  if(!session)return;
  const s=session;session=null;s.resize?.disconnect();
  if(document.fullscreenElement===s.dialog)document.exitFullscreen?.().catch(()=>{});
  s.dialog.close();s.dialog.remove();document.body.style.overflow=s.previousOverflow;
  if(restore&&location.hash==='#read/'+s.sid+'/'+s.cid){
    setReaderPosition(s.index,true);document.querySelector('#reader-page-'+s.index)?.scrollIntoView({block:'start',behavior:'instant'});setupReader(s.sid,s.cid);document.querySelector('#open-book-reader')?.focus({preventScroll:true});
  }
}
window.MurBook={open,close,active:()=>Boolean(session),spreadAt,stepAt};
document.addEventListener('click',e=>{if(e.target.closest('#open-book-reader'))open()});
})();
