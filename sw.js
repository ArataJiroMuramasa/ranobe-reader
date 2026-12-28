const cacheName='shiori-ranobe-reader-v12'
const files=['./morning.gif','./evening.gif','./journal.css','./','./index.html','./app.js','./books.js','./style.css','./fflate.js','./dawn.webp',
 './amber-sea.jpg','./stage.css','./icon180.png','./icon192.png','./icon512.png','./manifest.webmanifest',
 './lora-cyrillic.woff2','./lora-latin.woff2','./manrope-cyrillic.woff2','./manrope-latin.woff2']
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.addAll(files.map(file=>new Request(file,{cache:'reload'})))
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
