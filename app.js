import {parseBook} from './books.js'
const $=id=>document.getElementById(id)
const dom=(tag,text,cls)=>{
 const el=document.createElement(tag)
 if(text!=null)el.textContent=text
 if(cls)el.className=cls
 return el
}
const button=(text,click,cls)=>{const b=dom('button',text,cls);b.onclick=click;return b}
const clamp=(n,a,b)=>Math.min(b,Math.max(a,Number(n)||0))
const themeList=[
 ['paper','Бумага','#fbfaf6','#282721'],['tea','Чай','#f4e5c9','#492f21'],
 ['forest','Лес','#e9f0e9','#1a3830'],['night','Ночь','#172033','#e2e9f9'],['ink','Тушь','#080808','#eee']
]
const defaults={theme:'paper',size:21,height:1.7,width:730}
let prefs=defaults,db,library=[],filter='all',current,book,section,toastTimer,saveTimer,busy=false
function toast(msg,time=3800){
 clearTimeout(toastTimer);$('toast').hidden=false;$('toast').textContent=msg
 if(time)toastTimer=setTimeout(()=>$('toast').hidden=true,time)
}
function error(e){
 console.error(e)
 toast(e.name==='QuotaExceededError'?'Недостаточно места на устройстве':e.message||'Не удалось выполнить действие',6500)
}
function dialog(title,...items){
 $('heading').textContent=title
 $('panel').replaceChildren(...items)
 if(!$('modal').open)$('modal').showModal()
 $('modal').scrollTop=0
}
const close=()=> $('modal').close()
$('closeBtn').onclick=close
$('modal').onclick=e=>{if(e.target===$('modal')&&!e.target.matches(':hover'))close()}
function request(req){
 return new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
}
const get=(store,key)=>request(db.transaction(store).objectStore(store).get(key))
function write(changes){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction([...new Set(changes.map(c=>c[0]))],'readwrite')
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Запись прервана'))
  for(const [store,key,val] of changes){
   const table=tx.objectStore(store)
   if(val===undefined)table.delete(key)
   else table.put(val,key)
  }
 })
}
const persist=()=>navigator.storage?.persist?.().catch(()=>{})
async function load(){
 const open=indexedDB.open('shiori-reader-v1',1)
 open.onupgradeneeded=()=>['files','books','state'].forEach(s=>open.result.createObjectStore(s))
 db=await request(open)
 prefs=validated(await get('state','prefs'))
 apply()
 await refresh()
}
async function refresh(){
 library=await request(db.transaction('books').objectStore('books').getAll())
 render()
}
function render(){
 $('tabs').querySelector('small').textContent=library.length
 for(const tab of $('tabs').children)tab.classList.toggle('selected',tab.dataset.filter===filter)
 const q=$('query').value.toLowerCase().trim()
 const visible=library.filter(b=>(filter==='all'||(filter==='reading'?b.started&&b.progress<100:b.progress===100))&&(b.title+' '+b.author).toLowerCase().includes(q))
 const sort=$('sortBy').value
 visible.sort((a,b)=>sort==='recent'?b.time-a.time:sort==='progress'?b.progress-a.progress:a[sort].localeCompare(b[sort],'ru'))
 $('empty').hidden=!!library.length;$('none').hidden=!library.length||!!visible.length
 $('shelf').replaceChildren(...visible.map(b=>{
  const card=dom('div',null,'card')
  const open=button('',()=>openBook(b),'open')
  const art=dom(b.cover?'img':'div',b.cover?null:b.title,'cover')
  if(b.cover){art.src=b.cover;art.alt='';art.loading='lazy'}
  else art.style.filter='hue-rotate('+parseInt(b.id.slice(0,2),16)+'deg)'
  const progress=dom('div',null,'track'),fill=dom('i')
  fill.style.width=b.progress+'%';progress.append(fill)
  open.append(art,dom('b',b.title),dom('span',b.author||b.format),progress,dom('span',b.progress===100?'Прочитано':b.started?b.progress+'% · '+b.format:'Новая · '+b.format))
  const more=button('•••',()=>options(b),'more');more.ariaLabel='Действия с книгой '+b.title
  card.append(open,more)
  return card
 }))
}
function options(b){
 dialog(b.title,dom('p',b.author||b.format),button('Читать с начала',()=>{close();openBook(b,true)}),
 button('Убрать из библиотеки',()=>dialog('Убрать книгу?',dom('p','Книга «'+b.title+'» и её прогресс исчезнут из читалки. Исходный файл останется на устройстве.'),
 button('Отмена',close),button('Убрать',async()=>{close();try{await write([['books',b.id],['files',b.id]]);await refresh()}catch(e){error(e)}},'primary'))))
}
$('tabs').onclick=e=>{const t=e.target.closest('button');if(t){filter=t.dataset.filter;render()}}
$('query').oninput=$('sortBy').onchange=render
async function prepare(name,bytes,pos={}){
 const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
 const {title,author,cover,chapters}=parseBook(name,bytes)
 const chapter=Math.floor(clamp(pos.chapter,0,chapters.length-1))
 return {id,name,title,author,cover,format:name.split('.').pop().toUpperCase(),time:Number(pos.time)||Date.now(),
 chapter,block:Math.floor(clamp(pos.block,0,chapters[chapter].blocks.length)),fraction:clamp(pos.fraction,0,1),
 started:!!pos.started,progress:Math.round(clamp(pos.progress,0,100))}
}
function resetList(){
 filter='all';$('query').value='';$('sortBy').value='recent'
}
async function importFiles(files){
 if(!files.length||busy||current||!db)return
 busy=true;persist()
 let added=0,skipped=0,issues=[]
 for(const file of files){
  toast('Открываю «'+file.name+'»…',0)
  try{
   const bytes=new Uint8Array(await file.arrayBuffer())
   const b=await prepare(file.name,bytes)
   if(await get('books',b.id)){skipped++;continue}
   await write([['books',b.id,b],['files',b.id,bytes]])
   added++
  }catch(e){issues.push(file.name+' — '+e.message)}
 }
 busy=false;resetList();await refresh()
 toast('Добавлено книг — '+added+(skipped?' · Уже есть — '+skipped:''))
 if(issues.length)dialog('Не удалось добавить',...issues.map(t=>dom('p',t)))
}
$('choose').onclick=$('add').onclick=()=>$('books').click()
// iOS Files can grey out FB2 documents if their type is unknown.
if(navigator.maxTouchPoints>0)$('books').removeAttribute('accept')
$('books').onchange=e=>{const files=[...e.target.files];e.target.value='';importFiles(files).catch(error)}
document.ondragover=e=>{e.preventDefault();if(!current)document.body.classList.add('drag')}
document.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('drag')}
document.ondrop=e=>{e.preventDefault();document.body.classList.remove('drag');importFiles([...e.dataTransfer.files]).catch(error)}
function validated(s){
 return {theme:themeList.some(t=>t[0]===s?.theme)?s.theme:'paper',size:clamp(s?.size??21,14,36),height:clamp(s?.height??1.7,1.1,2.5),width:clamp(s?.width??730,240,1050)}
}
function apply(){
 const root=document.documentElement
 root.dataset.theme=prefs.theme
 for(const k of ['size','height','width'])root.style.setProperty('--'+k,prefs[k]+(k==='height'?'':'px'))
 document.querySelector('meta[name=theme-color]').content=themeList.find(t=>t[0]===prefs.theme)[2]
}
function settings(){
 const themes=dom('div',null,'themes')
 for(const [key,title,bg,ink] of themeList){
  const el=button(title,()=>{prefs.theme=key;update()})
  el.prepend(dom('b','Аа'));el.style.background=bg;el.style.color=ink;el.dataset.theme=key;themes.append(el)
 }
 const controls=[]
 function update(){
  const pos=current&&position()
  apply()
  if(pos)restorePosition(pos)
  for(const el of themes.children)el.style.boxShadow=el.dataset.theme===prefs.theme?'0 0 0 2px var(--red)':''
  write([['state','prefs',prefs]]).catch(error)
 }
 for(const [key,label,min,max,step] of [['size','Размер шрифта',14,36,1],['height','Интервал',1.1,2.5,.1],['width','Ширина текста',240,1050,10]]){
  const wrap=dom('label'),line=dom('div',label,'option'),out=dom('b'),input=dom('input')
  Object.assign(input,{type:'range',min,max,step,value:prefs[key],id:key})
  const show=()=>out.textContent=prefs[key]+(key==='height'?'':' px')
  input.oninput=()=>{prefs[key]=+input.value;show();update()}
  show();line.append(out);wrap.append(line,input);controls.push(wrap)
 }
 dialog('Оформление',themes,dom('p','За окном тихо падал снег.','sample'),...controls,button('По умолчанию',()=>{prefs={...defaults};update();settings()}),button('Готово',close,'primary'))
}
document.querySelectorAll('.settings').forEach(b=>b.onclick=settings)
history.scrollRestoration='manual'
let libraryY=0
async function openBook(b,restart=false){
 if(current||busy)return
 busy=true
 try{
  book=parseBook(b.name,await get('files',b.id))
  current=b;libraryY=scrollY
  if(restart)Object.assign(b,{chapter:0,block:0,fraction:0,progress:0})
  b.started=true;b.time=Date.now()
  $('library').hidden=true;$('reader').hidden=false;$('bookTitle').textContent=b.title
  document.title=b.title+' · Сиори'
  history.pushState({reading:true},'','#read')
  drawChapter(b.chapter,{...b})
 }catch(e){error(e)}finally{busy=false}
}
if(location.hash)history.replaceState(null,'',location.pathname)
function drawChapter(n,pos){
 clearTimeout(saveTimer)
 section=book.chapters[n]
 current.chapter=n
 const page=$('page')
 page.replaceChildren(dom('h2',section.title),...section.blocks.map(({kind,t})=>{
  if(kind!=='img')return dom(kind,t)
  const img=dom('img');img.alt='Иллюстрация';img.src=t
  return img
 }))
 $('prev').disabled=n===0
 $('next').textContent=n===book.chapters.length-1?'Завершить ✓':'Далее →'
 const target=pos||{block:0,fraction:0}
 restorePosition(target)
 const imgs=[...page.querySelectorAll('img')]
 const initialY=scrollY,active=section
 if(imgs.length)Promise.allSettled(imgs.map(i=>i.decode())).then(()=>{
  if(section===active&&Math.abs(initialY-scrollY)<5){restorePosition(target);save()}
 })
 save()
}
const topLine=()=>$('reader').querySelector('header').getBoundingClientRect().bottom+4
function position(){
 const els=$('page').children,top=topLine()
 let lo=0,hi=els.length-1
 while(lo<hi){
  const mid=Math.floor((lo+hi+1)/2)
  if(els[mid].getBoundingClientRect().top<=top)lo=mid
  else hi=mid-1
 }
 const rect=els[lo].getBoundingClientRect()
 return {block:lo,fraction:clamp((top-rect.top)/rect.height,0,1)}
}
function restorePosition(pos){
 const el=$('page').children[pos.block]
 if(!el||(!pos.block&&!pos.fraction)){scrollTo(0,0);return}
 const r=el.getBoundingClientRect()
 scrollTo(0,scrollY+r.top-topLine()+r.height*pos.fraction)
}
function measure(){
 const pos=position()
 const last=current.chapter===book.chapters.length-1
 const end=scrollY>0&&scrollY+innerHeight>=document.documentElement.scrollHeight-3
 const progress=(last&&end)||(current.progress===100&&last&&scrollY===0&&document.documentElement.scrollHeight<=innerHeight+2)?100:Math.min(99,Math.floor(100*(section.offset+pos.block+pos.fraction)/book.total))
 Object.assign(current,pos,{progress})
 $('bar').style.width=progress+'%'
 $('percent').textContent=(current.chapter+1)+' / '+book.chapters.length+' · '+progress+'%'
}
function save(){
 clearTimeout(saveTimer)
 if(!current)return
 measure();current.time=Date.now()
 write([['books',current.id,current]]).catch(error)
}
window.addEventListener('scroll',()=>{
 if(!current)return
 measure();clearTimeout(saveTimer);saveTimer=setTimeout(save,160)
},{passive:true})
window.addEventListener('pagehide',save)
document.addEventListener('visibilitychange',()=>{if(document.hidden)save()})
function leave(){
 if(!current)return
 save();current=book=section=null
 $('page').replaceChildren();$('reader').hidden=true;$('library').hidden=false
 document.title='Сиори · Библиотека';render();scrollTo(0,libraryY)
}
window.onpopstate=leave
$('home').onclick=()=>{leave();history.back()}
$('prev').onclick=()=>drawChapter(current.chapter-1)
$('next').onclick=()=>{
 if(current.chapter<book.chapters.length-1)drawChapter(current.chapter+1)
 else{scrollTo(0,document.documentElement.scrollHeight);current.progress=100;$('home').click()}
}
$('contents').onclick=()=>{
 dialog('Оглавление',...book.chapters.map((c,i)=>button(c.title,()=>{close();drawChapter(i)},'entry'+(i===current.chapter?' current':''))))
 $('panel').querySelector('.current').scrollIntoView({block:'center'})
}
document.onkeydown=e=>{
 if(!current||$('modal').open)return
 if(e.key==='ArrowRight')$('next').click()
 if(e.key==='ArrowLeft')$('prev').click()
 if(e.key==='Escape')$('home').click()
}
$('backup').onclick=()=>{
 const out=button('Сохранить копию',exportZip,'primary')
 out.disabled=!library.length
 dialog('Резервная копия',dom('p','В ZIP-архив войдут книги, места чтения и оформление. Для переноса на другое устройство откройте на нём эту же читалку и выберите «Загрузить копию».'),out,
 button('Загрузить копию',()=>$('restore').click()),dom('p','В архиве нет пароля. Храните его в надёжном месте.'))
}
async function exportZip(){
 close()
 try{
  toast('Собираю архив…',0)
  const parts={},books=[]
  for(const b of library){
   const {id,name,chapter,block,fraction,progress,started,time}=b
   const path=id+'.'+b.format.toLowerCase()
   parts[path]=await get('files',id)
   books.push({path,name,chapter,block,fraction,progress,started,time})
  }
  parts['shiori.json']=fflate.strToU8(JSON.stringify({version:1,books,prefs}))
  const blob=new Blob([fflate.zipSync(parts,{level:0})],{type:'application/zip'})
  const a=dom('a')
  a.download='Shiori-'+new Date().toISOString().slice(0,10)+'.zip'
  a.href=URL.createObjectURL(blob);document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),90000)
  toast('Копия готова · '+library.length+' кн.')
 }catch(e){error(e)}
}
$('restore').onchange=async e=>{
 const file=e.target.files[0];e.target.value=''
 if(!file)return
 close()
 try{
  toast('Проверяю копию…',0)
  const entries=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>f.compression===0&&(f.name==='shiori.json'||/^[a-f0-9]{64}\.(epub|fb2|txt)$/.test(f.name))})
  if(!entries['shiori.json'])throw Error('Выберите ZIP-архив из Сиори')
  const data=JSON.parse(fflate.strFromU8(entries['shiori.json']))
  if(data.version!==1||!Array.isArray(data.books))throw Error('Неизвестный формат копии')
  const changes=[]
  for(const pos of data.books){
   const bytes=entries[pos.path]
   if(!(bytes instanceof Uint8Array)||typeof pos.name!=='string')throw Error('Неполная копия')
   const b=await prepare(pos.name,bytes,pos)
   if(!pos.path.startsWith(b.id+'.'))throw Error('Копия повреждена')
   changes.push(['files',b.id,bytes],['books',b.id,b])
  }
  const next=validated(data.prefs)
  changes.push(['state','prefs',next])
  $('toast').hidden=true
  dialog('Загрузить копию?',dom('p','Книг в архиве — '+data.books.length+'. Для совпадающих книг заменится прогресс. Применятся настройки из копии. Остальные книги сохранятся.'),
  button('Отмена',close),button('Восстановить',async()=>{
   close()
   try{
    await write(changes);prefs=next;apply();resetList();await refresh();persist()
    toast('Копия восстановлена')
   }catch(e){error(e)}
  },'primary'))
 }catch(e){dialog('Ошибка копии',dom('p','Проверьте ZIP-архив. Библиотека не изменена.'));$('toast').hidden=true}
}
async function offline(){
 const status=$('offline')
 try{
  const registration=await navigator.serviceWorker.register('./sw.js')
  const worker=registration.installing
  if(worker)worker.addEventListener('statechange',()=>{if(worker.state==='redundant'&&!registration.active)status.textContent='Нет офлайна'})
  await navigator.serviceWorker.ready
  status.textContent='Доступно офлайн';status.classList.add('ready')
 }catch{status.textContent='Нет офлайна'}
}
offline()
load().catch(error)

