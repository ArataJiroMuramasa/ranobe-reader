const cacheName='shiori-ranobe-reader-v16'
const files=['./morning.gif','./evening.gif','./journal.css','./index.html','./app.js','./books.js','./style.css','./fflate.js','./dawn.webp',
 './amber-sea.jpg','./stage.css','./icon180.png','./icon192.png','./icon512.png','./manifest.webmanifest',
 './lora-cyrillic.woff2','./lora-latin.woff2','./manrope-cyrillic.woff2','./manrope-latin.woff2']
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 // Cache only a coherent release, even if CDN nodes are updating at different times.
 const expected={"./index.html":"ff6f25b9bff80f9074cbe5b0829f58f38d6aaa5c265139b844c0b2819b1874c4","./app.js":"3bdcc66a97f098b28b1f08ec25ef6aed5ab26436c7124fb48f3e6bf4180fde96","./journal.css":"59833ce9172d85f48f9c9fdc5770c5c71bc4f34d168a70716f5b27cac6924f4b"}
 const jobs=files.map(async file=>{
  const response=await fetch(file+'?release=16',{cache:'no-store'})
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
