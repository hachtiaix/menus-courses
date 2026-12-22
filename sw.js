const V="v298",FILES=["./","eveil.mp4","index.html","style.css","qty.js","rayons.js","data.js","app.js","qr.js","config.js","manifest.webmanifest","icon-180.png","icon-512.png","icons/auchan.svg","icons/lidl.svg","icons/ferme.svg","icons/saucisse.svg","icons/saumon-fume.svg","icons/truite-fumee.svg"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(FILES.map(f=>fetch(f,{cache:"reload"}).then(r=>c.put(f,r))))));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))));self.clients.claim()});
// Cache d'abord : l'app s'ouvre tout de suite, même avec un réseau faible (une page blanche venait d'une réponse qui n'arrivait jamais).
// En arrière-plan on vérifie s'il y a mieux ; une nouvelle version s'installe via sw.js (voir app.js).
// Vidéo (eveil.mp4, qui garde l'écran allumé) : Safari la demande par morceaux (« Range ») et refuse de la lire si on lui
// renvoie le fichier entier. On découpe donc le morceau demandé dans la copie gardée (réponse 206), même sans réseau.
async function partial(req){
  let full=await caches.match(req.url,{ignoreSearch:true});
  if(!full){full=await fetch(req.url,{cache:"reload"});if(!full.ok)return full;caches.open(V).then(c=>c.put(req.url,full.clone()))}
  const buf=await full.clone().arrayBuffer(),size=buf.byteLength,m=/bytes=(\d*)-(\d*)/.exec(req.headers.get("range")||"");
  let a=m&&m[1]!==""?+m[1]:0,b=m&&m[2]!==""?+m[2]:size-1;
  if(m&&m[1]===""&&m[2]!==""){a=Math.max(0,size-+m[2]);b=size-1}
  b=Math.min(b,size-1);
  if(a>b||a>=size)return new Response(null,{status:416,headers:{"Content-Range":`bytes */${size}`}});
  return new Response(buf.slice(a,b+1),{status:206,headers:{"Content-Type":full.headers.get("Content-Type")||"video/mp4",
    "Content-Range":`bytes ${a}-${b}/${size}`,"Content-Length":String(b-a+1),"Accept-Ranges":"bytes"}});
}
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.origin!==location.origin||u.pathname.endsWith("/sw.js")||u.pathname.endsWith("/nouveautes.json"))return; // sw.js : toujours le réseau (détection des nouvelles versions)
  if(e.request.headers.has("range")){e.respondWith(partial(e.request));return}
  const fresh=fetch(e.request,{cache:"no-cache"}).then(r=>{if(r.ok){const c=r.clone();caches.open(V).then(x=>x.put(e.request,c))}return r}).catch(()=>null);
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||fresh.then(r=>r||Response.error())));
  e.waitUntil(fresh);
});
