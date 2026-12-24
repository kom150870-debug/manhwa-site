import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {database} from '../scripts/local-d1.mjs';
import {mirrorRelease} from '../worker/mirror-release.mjs';
import {handle} from '../worker/cloudflare.mjs';
import config from '../worker/mirror-release.json' with {type:'json'};
test('fixed mirror batch cannot overwrite or publish before every exact asset is present',async()=>{
 const DB=database(),base='https://mirror.test', token='a'.repeat(64),bytes=new Uint8Array([255,216,255,1,2,3]),sha256=createHash('sha256').update(bytes).digest('hex');
 const id='11111111-1111-4111-8111-111111111121',cover='11111111-1111-4111-8111-111111111122',m=new Map();
 const MEDIA={head:async k=>m.get(k),get:async k=>m.get(k),put:async(k,b,opts)=>{assert.equal(opts.onlyIf.etagDoesNotMatch,'*');if(m.has(k))return null;const o={body:b,size:b.length,...opts};m.set(k,o);return o}};
 const existing={id:'original',mn:'Original',cover:'art/original.svg',genres:[],chapters:[{id:'original-chapter',pages:[]}]};
 await DB.prepare('INSERT INTO site_content(id,value,revision) VALUES(1,?,1)').bind(JSON.stringify({series:[existing],videos:[{id:'preserved'}]})).run();
 const cfg={tokenHash:createHash('sha256').update(token).digest('hex'),expires:Date.now()/1000+10,assets:{[id]:{bytes:bytes.length,sha256},[cover]:{bytes:bytes.length,sha256}},series:[{id:'approved-vip',mn:'VIP',genres:['fantasy'],vipOnly:true,mature:false,cover:'/api/media/'+cover,openLicense:{authors:'Author',code:'CC BY 4.0',url:'https://creativecommons.org/licenses/by/4.0/',source:'https://example.test'},chapters:[{id:'new-chapter',number:1,pages:[{url:'/api/media/'+id}]}]}]};
 const env={DB,MEDIA};const call=(action,body,auth=token)=>mirrorRelease(new Request(base+'/api/mirror-release/'+action,{method:'POST',headers:{origin:base,authorization:'Bearer '+auth},body}),env,action,cfg);
 assert.equal((await call('finalize')).status,409);assert.equal((await call(id,bytes,'b'.repeat(64))).status,404);assert.equal((await call('invalid',bytes)).status,404);
 assert.equal((await call(id,new Uint8Array([255,216,255,2,2,3]))).status,400);assert.equal(m.size,0);
 assert.equal((await call(id,bytes)).status,201);assert.equal((await call('finalize')).status,409);assert.equal((await call(cover,bytes)).status,201);
 assert.equal((await call('finalize')).status,200);assert.equal((await (await call('finalize')).json()).added,0);
 const row=await DB.prepare('SELECT value,revision FROM site_content WHERE id=1').first();const data=JSON.parse(row.value);assert.equal(row.revision,2);assert.deepEqual(data.series[0],existing);assert.deepEqual(data.videos,[{id:'preserved'}]);
 const signedOut=await(await handle(new Request(base+'/api/content'),env)).json();assert.equal(signedOut.series[1].chapterCount,1);assert.equal(signedOut.series[1].chapters.length,0);
 assert.equal((await handle(new Request(base+'/api/media/'+id),env)).status,404);assert.equal((await handle(new Request(base+'/api/media/'+cover),env)).status,200);
 DB.sql.close();
});

test('production Dec 24 VIP batch includes six complete chapters, 21 exact pages, two new covers',()=>{
 assert.equal(config.series.length,6);
 assert.equal(Object.keys(config.assets).length,23);assert.match(config.tokenHash,/^[a-f0-9]{64}$/);assert.equal(config.token,undefined);
 assert.deepEqual(config.series.map(s=>s.chapters[0].pages.length),[8,5,3,3,1,1]);
 const ids=new Set();
 for(const s of config.series){assert.equal(s.vipOnly,true);assert.equal(s.mature,false);assert.equal(s.chapters.length,1);const c=s.chapters[0];assert.ok(c.openLicense.authors&&c.openLicense.source&&c.openLicense.url);assert.ok(s.openLicense);if(c.number===1){assert.ok(config.assets[s.cover.split('/').at(-1)]);ids.add(s.cover.split('/').at(-1))}else assert.equal(config.assets[s.cover.split('/').at(-1)],undefined);for(const p of c.pages){const id=p.url.split('/').at(-1);assert.ok(config.assets[id]);ids.add(id)}}
 assert.equal(ids.size,23);
});
