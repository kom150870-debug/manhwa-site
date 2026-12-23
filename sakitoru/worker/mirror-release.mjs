// One exact, expiring owner-authorized editorial batch. No generic write access.
import config from './mirror-release.json' with {type:'json'};
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
export async function mirrorRelease(req,env,action,cfg=config){
 if(!env.MEDIA || !env.DB || Date.now()/1000>cfg.expires)return json({error:'not_found'},404);
 const auth=req.headers.get('authorization')||'';
 if(!/^Bearer [a-f0-9]{64}$/.test(auth)||await digest(new TextEncoder().encode(auth.slice(7)))!==cfg.tokenHash)return json({error:'not_found'},404);
 if(action==='finalize'){
  // No metadata appears in production until every approved byte is present.
  for(const [id,entry] of Object.entries(cfg.assets)){const obj=await env.MEDIA.head(id);if(!obj||obj.size!==entry.bytes||obj.customMetadata?.sha256!==entry.sha256)return json({error:'incomplete_batch'},409)}
  const row=await env.DB.prepare('SELECT value,revision FROM site_content WHERE id=1').first();if(!row)return json({error:'catalog_missing'},409);
  const value=JSON.parse(row.value);if(!Array.isArray(value.series)||!Array.isArray(value.videos))return json({error:'invalid_catalog'},409);
  let added=0;
  for(const incoming of cfg.series){
   const old=value.series.find(s=>s.id===incoming.id);
   if(!old){value.series.push(incoming);added+=incoming.chapters.length;continue}
   // Do not overwrite editors' changes, existing titles, or an access designation.
   if(Boolean(old.vipOnly)!==Boolean(incoming.vipOnly) || Boolean(old.mature)!==Boolean(incoming.mature))return json({error:'access_conflict'},409);
   for(const chapter of incoming.chapters){if(old.chapters.some(c=>c.id===chapter.id))continue;if(old.chapters.some(c=>c.number===chapter.number))return json({error:'chapter_conflict'},409);old.chapters.push(chapter);added++}
  }
  if(!added)return json({published:true,added:0,revision:row.revision});
  const out=await env.DB.prepare('UPDATE site_content SET value=?,revision=revision+1 WHERE id=1 AND revision=? RETURNING revision').bind(JSON.stringify(value),row.revision).first();
  return out?json({published:true,added,revision:out.revision}):json({error:'revision_conflict'},409);
 }
 if(action==='check'){
  let complete=0;for(const [id,entry] of Object.entries(cfg.assets)){const obj=await env.MEDIA.head(id);if(obj?.size===entry.bytes&&obj.customMetadata?.sha256===entry.sha256)complete++}
  return json({complete,expected:Object.keys(cfg.assets).length})
 }
 const entry=cfg.assets[action];if(!entry)return json({error:'not_found'},404);
 const old=await env.MEDIA.head(action);if(old)return old.size===entry.bytes&&old.customMetadata?.sha256===entry.sha256?json({saved:true,alreadyExists:true}):json({error:'content_conflict'},409);
 const len=Number(req.headers.get('content-length')||0);if(len&&len!==entry.bytes)return json({error:'size_mismatch'},400);
 const reader=req.body?.getReader();if(!reader)return json({error:'body_required'},400);
 const bytes=new Uint8Array(entry.bytes);let pos=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(pos+value.length>entry.bytes){await reader.cancel();return json({error:'size_mismatch'},400)}bytes.set(value,pos);pos+=value.length}}finally{reader.releaseLock()}
 if(pos!==entry.bytes||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||await digest(bytes)!==entry.sha256)return json({error:'content_mismatch'},400);
 const out=await env.MEDIA.put(action,bytes,{httpMetadata:{contentType:'image/jpeg'},customMetadata:{sha256:entry.sha256},onlyIf:{etagDoesNotMatch:'*'}});
 return out?json({saved:true},201):json({error:'content_conflict'},409)
}
