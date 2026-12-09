const CACHE='aksesi-offline-v6';
const MEDIA_CACHE='aksesi-media-v1';
const MEDIA_MAX_BYTES=300*1024*1024;
const CORE=['/','/index.html','/player.html','/aksesi-icon.svg','/favicon.png'];

async function trimMediaCache(cache){
 const keys=await cache.keys(),entries=[];
 let total=0;
 for(const key of keys){
  const response=await cache.match(key);
  const size=Number(response&&response.headers.get('content-length'))||0;
  total+=size;entries.push({key,size});
 }
 while(entries.length>1&&(total>MEDIA_MAX_BYTES||entries.length>40)){
  const oldest=entries.shift();await cache.delete(oldest.key);total=Math.max(0,total-oldest.size);
 }
}

async function serveMedia(req){
 const cache=await caches.open(MEDIA_CACHE);
 const key=new Request(req.url,{method:'GET'});
 let full=await cache.match(key);
 if(!full){
  const headers=new Headers(req.headers);
  headers.delete('range');headers.delete('if-range');
  let response;
  try{
   const fullRequest=new Request(req.url,{method:'GET',headers,mode:'cors',credentials:'omit',cache:'default'});
   response=await fetch(fullRequest);
  }catch(error){return fetch(req)}
  if(!response.ok||response.status!==200)return response;
  try{await cache.put(key,response.clone());await trimMediaCache(cache)}catch(cacheError){}
  full=response;
 }
 const range=req.headers.get('range');
 if(!range)return full;
 const match=/^bytes=(\d*)-(\d*)$/i.exec(range);
 if(!match)return full;
 let blob;
 try{blob=await full.blob()}catch(error){return full}
 const total=blob.size;
 if(!total)return full;
 let start=match[1]?Number(match[1]):0;
 let end=match[2]?Number(match[2]):total-1;
 if(!match[1]&&match[2]){const suffix=Number(match[2]);start=Math.max(0,total-suffix);end=total-1}
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||start>=total||start>end){
  return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+total}});
 }
 end=Math.min(end,total-1);
 const responseHeaders=new Headers(full.headers);
 responseHeaders.set('Accept-Ranges','bytes');
 responseHeaders.set('Content-Range','bytes '+start+'-'+end+'/'+total);
 responseHeaders.set('Content-Length',String(end-start+1));
 return new Response(blob.slice(start,end+1),{status:206,headers:responseHeaders});
}

self.addEventListener('install',event=>{event.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(CORE);self.skipWaiting()})())});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('aksesi-offline-')&&k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim()})())});
self.addEventListener('fetch',event=>{
 const req=event.request;if(req.method!=='GET')return;
 const u=new URL(req.url);
 if(u.pathname.includes('/functions/v1/')||u.pathname.includes('/auth/v1/'))return;
 const aksesiMedia=u.hostname.endsWith('.supabase.co')&&u.pathname.includes('/storage/v1/object/public/aksesi-media/');
 if(aksesiMedia){event.respondWith(serveMedia(req));return;}
 const media=['image','video'].includes(req.destination);
 const staticAsset=u.origin===self.location.origin||u.hostname==='cdn.jsdelivr.net'||u.hostname==='unpkg.com';
 if(!media&&!staticAsset)return;
 if(req.mode==='navigate'){event.respondWith((async()=>{const cacheKey=u.pathname==='/index.html'?'/':(u.pathname||'/');try{const fresh=await fetch(req);if(fresh.ok){const c=await caches.open(CACHE);await c.put(cacheKey,fresh.clone())}return fresh}catch(e){const c=await caches.open(CACHE);return (await c.match(cacheKey))||(await c.match('/'))||Response.error()}})());return}
 event.respondWith((async()=>{const c=await caches.open(CACHE),cached=await c.match(req);if(cached)return cached;try{const res=await fetch(req);if((res.ok||res.type==='opaque')&&res.status!==206){try{await c.put(req,res.clone())}catch(cacheError){}}return res}catch(e){return cached||Response.error()}})());
});
