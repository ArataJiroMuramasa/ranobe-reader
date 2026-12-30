const cacheName='shiori-ranobe-reader-v17'
const files=['./morning.gif','./evening.gif','./journal.css','./index.html','./app.js','./books.js','./style.css','./fflate.js','./dawn.webp',
 './amber-sea.jpg','./stage.css','./icon180.png','./icon192.png','./icon512.png','./manifest.webmanifest',
 './lora-cyrillic.woff2','./lora-latin.woff2','./manrope-cyrillic.woff2','./manrope-latin.woff2']
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 // Cache only a coherent release, even if CDN nodes are updating at different times.
 const expected={"./index.html":"ff6f25b9bff80f9074cbe5b0829f58f38d6aaa5c265139b844c0b2819b1874c4","./app.js":"240f49c72082f1184c02c98fd9935350ba6ac583431dce76927305d146fa18b6","./journal.css":"28501ec5b517c4038ea63e0ebca809f533ef98ce6f70c8575a5336f26b106e42"}
 const jobs=files.map(async file=>{
  const response=await fetch(file+'?release=17',{cache:'no-store'})
  if(!response.ok)throw Error(file)
  if(expected[file]){
   const hash=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer())
   const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
   if(hex!==expected[file])throw Error('Incomplete release: '+file)
  }
  if(file==='./index.html')await cache.put('./',response.clone())
  await cache.put(file,response)
 })
 await Promise.all(jobs)
 await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys()){
  if(key.startsWith('shiori-ranobe-reader-')&&key!==cacheName)await caches.delete(key)
 }
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const req=e.request
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return
 e.respondWith((async()=>{
  const cache=await caches.open(cacheName)
  return await cache.match(req,{ignoreSearch:true})||await fetch(req)
 })())
})
