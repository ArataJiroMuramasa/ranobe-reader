// Book files are data only. Never insert their markup into the page.
const all=(root,name)=>Array.from(root?.getElementsByTagNameNS('*',name)||[])
const first=(root,name)=>root?.getElementsByTagNameNS('*',name)[0]
const attr=(el,key)=>el?.getAttribute(key)||''
const clean=s=>(s||'').replace(/\s+/g,' ').trim()
const value=(el,name)=>clean(first(el,name)?.textContent)
const ref=el=>attr(el,'href')||Array.from(el?.attributes||[]).find(a=>a.localName==='href')?.value||''
const fail=msg=>{throw Error(msg)}
function decode(bytes,xml=false){
 let code=bytes[0]===255 && bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':''
 if(!code&&xml)code=new TextDecoder().decode(bytes.slice(0,150)).match(/<\?xml[^>]*encoding=["']([^"']+)/i)?.[1]
 try{return new TextDecoder(code||'utf-8',{fatal:true}).decode(bytes)}
 catch{return new TextDecoder('windows-1251').decode(bytes)}
}
function parseXML(buf){
 if(!buf)fail('Не найден раздел книги')
 const raw=decode(buf,true).replace(/&nbsp;/g,'&#160;').replace(/&mdash;/g,'—').replace(/&hellip;/g,'…').replace(/&laquo;/g,'«').replace(/&raquo;/g,'»').replace(/&ndash;/g,'–')
 if(/<!ENTITY/i.test(raw))fail('XML с объявлениями сущностей не поддерживается')
 const doc=new DOMParser().parseFromString(raw,'application/xml')
 if(first(doc,'parsererror'))fail('Ошибка в структуре XML')
 return doc
}
function imageData(bytes){
 if(!bytes?.length||bytes.length>24000000)return ''
 const mime=bytes[0]===255?'jpeg':bytes[0]===137?'png':bytes[0]===71?'gif':bytes[0]===82?'webp':null
 if(!mime)return ''
 let s=''
 for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384))
 return 'data:image/'+mime+';base64,'+btoa(s)
}
function bookBuilder(name){
 const book={title:name.replace(/\.[^.]+$/,''),author:'',cover:'',chapters:[]}
 let chapter
 function start(title=''){
  chapter={title:clean(title),blocks:[]}
  book.chapters.push(chapter)
 }
 function add(t,kind='p'){
  if(!chapter)start()
  if(!t)return
  if(kind==='img'){chapter.blocks.push({kind,t});return}
  t=clean(t)
  while(t.length>1600){
   let n=t.lastIndexOf(' ',1600)
   if(n<800)n=1600
   chapter.blocks.push({kind,t:t.slice(0,n)})
   t=t.slice(n).trim()
  }
  if(t)chapter.blocks.push({kind,t})
 }
 function finish(){
  book.chapters=book.chapters.filter(c=>c.blocks.length||c.title)
  if(!book.chapters.length)fail('Нет доступного текста. Нужна книга без DRM')
  let n=0
  for(const [i,c] of book.chapters.entries()){
   c.title||=book.chapters.length===1?book.title:'Раздел '+(i+1)
   c.offset=n
   n+=1+c.blocks.length
  }
  book.total=n
  return book
 }
 return {book,start,add,finish}
}
function txt(name,bytes){
 const {start,add,finish}=bookBuilder(name)
 let count=0
 for(let t of decode(bytes).split(/\r\n?|\n/)){
  t=t.trim()
  if(!t)continue
  if(t.length<151 && /^(?:#{1,4}\s+|(?:глава|часть|том|арка|пролог|эпилог|интерлюдия|послесловие|chapter|volume|prologue|epilogue)(?:\s|[.:№–—-]|$)|第.{1,8}[章話])/iu.test(t)){
   start(t.replace(/^#+\s+/,''));count=0
  }else{
   if(count>=40000){start();count=0}
   add(t);count+=t.length
  }
 }
 return finish()
}
function fb2(name,bytes){
 const {book,start,add,finish}=bookBuilder(name),doc=parseXML(bytes)
 const info=first(doc,'title-info')
 book.title=value(info,'book-title')||book.title
 book.author=all(info,'author').map(a=>['first-name','middle-name','last-name'].map(k=>value(a,k)).filter(Boolean).join(' ')||value(a,'nickname')).filter(Boolean).join(', ')
 const binary=new Map(all(doc,'binary').map(e=>[attr(e,'id'),e]))
 function picture(el){
  const file=binary.get(ref(el).replace(/^#/,''))
  if(!file)return ''
  try{return imageData(Uint8Array.from(atob(file.textContent.replace(/\s/g,'')),c=>c.charCodeAt(0)))}catch{return ''}
 }
 book.cover=picture(first(first(info,'coverpage'),'image'))
 function visit(el){
  const tag=el.localName
  if(tag==='title')return
  if(tag==='image'){add(picture(el),'img');return}
  if(tag==='section'||tag==='body'){
   const title=Array.from(el.children).find(c=>c.localName==='title')
   if(title)start(all(title,'p').map(p=>p.textContent).join(' ')||title.textContent)
   else if(tag==='section'&&Array.from(el.children).some(c=>c.localName==='p'))start()
  }
  if(['p','v','subtitle','text-author','date'].includes(tag)){
   add(el.textContent,tag==='subtitle'?'h3':'p')
   for(const img of all(el,'image'))add(picture(img),'img')
  }else for(const child of el.children)visit(child)
 }
 all(doc,'body').forEach(visit)
 return finish()
}
function resolvePath(base,link){
 if(!link||/^(?:[a-z]+:|\/\/)/i.test(link))return ''
 try{
  const url=new URL(link,'https://book.invalid/'+base)
  return decodeURIComponent(url.pathname.slice(1)+url.hash)
 }catch{return ''}
}
function epub(name,bytes){
 const {book,start,add,finish}=bookBuilder(name)
 let size=0
 const entries=fflate.unzipSync(bytes,{filter:f=>{
  size+=f.originalSize
  if(size>320*1024*1024)fail('Распакованная книга больше 320 МБ')
  return !f.name.endsWith('/')&&!/\.(otf|ttf|woff2?|mp[34]|css)$/i.test(f.name)
 }})
 const read=k=>Object.hasOwn(entries,k)?entries[k]:null
 const root=attr(first(parseXML(read('META-INF/container.xml')),'rootfile'),'full-path')
 const pkg=parseXML(read(root)),meta=first(pkg,'metadata')
 book.title=value(meta,'title')||book.title
 book.author=all(meta,'creator').map(a=>clean(a.textContent)).join(', ')
 const items=new Map()
 let nav,ncx,cover
 for(const item of all(pkg,'item')){
  const key=attr(item,'id'),file=resolvePath(root,ref(item)),props=attr(item,'properties').split(/\s+/)
  items.set(key,file)
  if(props.includes('nav'))nav=file
  if(props.includes('cover-image'))cover=file
  if(attr(item,'media-type').includes('ncx'))ncx=file
 }
 cover||=items.get(attr(all(meta,'meta').find(m=>attr(m,'name')==='cover'),'content'))||items.get('cover-image')
 const images=new Map()
 function picture(path){
  if(!images.has(path))images.set(path,imageData(read(path)))
  return images.get(path)
 }
 book.cover=picture(cover)
 const toc=new Map()
 for(const path of [ncx,nav]){
  if(!read(path))continue
  try{
   const d=parseXML(read(path))
   const scope=all(d,'nav').find(n=>attr(n,'epub:type')==='toc')||first(d,'nav')||d
   for(const link of all(scope,path===nav?'a':'navPoint')){
    const dest=resolvePath(path,path===nav?ref(link):attr(first(link,'content'),'src'))
    const title=path===nav?clean(link.textContent):value(link,'navLabel')
    if(dest&&title)toc.set(dest,title)
   }
  }catch{}
 }
 for(const spine of all(pkg,'itemref')){
  const path=items.get(attr(spine,'idref'))
  if(!read(path)||path===nav)continue
  const d=parseXML(read(path)),body=first(d,'body')||d.documentElement
  let active=false,title='',pending=''
  function split(s){
   if(!active||book.chapters.at(-1).blocks.length||title!==s)start(s)
   active=true;title=s
  }
  function emit(t,kind){
   if(!t)return
   if(!active)split(toc.get(path)||value(body,'h1')||value(body,'h2')||value(d,'title'))
   add(t,kind)
  }
  function flush(){
   if(clean(pending))emit(clean(pending),'p')
   pending=''
  }
  function visit(el){
   if(el.nodeType===3||el.nodeType===4){pending+=el.textContent;return}
   if(el.nodeType!==1)return
   const tag=el.localName.toLowerCase()
   if(['script','style','noscript','iframe','object','nav','head'].includes(tag)||el.hasAttribute('hidden'))return
   const id=attr(el,'id'),label=id&&toc.get(path+'#'+id)
   if(label){flush();split(label)}
   if(tag==='img'||tag==='image'){
    flush()
    const img=picture(resolvePath(path,attr(el,'src')||ref(el)).split('#')[0])
    if(!book.cover&&img&&(!book.chapters.length||/cover/i.test(path)))book.cover=img
    emit(img,'img');return
   }
   if(/^h[1-6]$/.test(tag)){
    flush()
    const heading=clean(el.textContent)
    if(!active||(['h1','h2'].includes(tag)&&book.chapters.at(-1).blocks.length))split(heading)
    else if(heading!==title)emit(heading,'h3')
    return
   }
   const block=/^(p|section|article|li|div|tr|blockquote|br|pre|hr|body|figcaption)$/.test(tag)
   if(block)flush()
   for(const child of el.childNodes)visit(child)
   if(block)flush()
  }
  visit(body);flush()
 }
 return finish()
}
export function parseBook(name,bytes){
 const format=name.split('.').pop().toLowerCase()
 if(format==='epub')return epub(name,bytes)
 if(format==='fb2')return fb2(name,bytes)
 if(format==='txt')return txt(name,bytes)
 fail('Поддерживаются EPUB, FB2 и TXT')
}
