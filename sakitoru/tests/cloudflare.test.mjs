import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {handle} from '../worker/cloudflare.mjs';
import {database} from '../scripts/local-d1.mjs';

test('Cloudflare: independent login, owner permissions, manual VIP, content, recovery',async()=>{
 const env={DB:database(),ADMIN_USER_ID:'',ASSETS:{fetch:()=>new Response('asset')}},base='https://mur.test';let cookie='';
 async function call(path,data,extra={}){const headers={...(cookie?{cookie}:{}),...(data?{'Content-Type':'application/json',origin:base}:{}),...extra};const res=await handle(new Request(base+path,{method:data?'POST':'GET',headers,...(data?{body:JSON.stringify(data)}:{})}),env);const body=await res.json();const c=res.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return {status:res.status,body}}
 assert.equal((await call('/api/account',null,{'oai-authenticated-user-id':'fake','oai-authenticated-user-email':'owner@mur.internal'})).status,401);
 assert.equal((await call('/api/auth/register',{username:'owner',password:'a-long-test-password'},{origin:'https://evil.test'})).status,403);
 const registration=await call('/api/auth/register',{username:'owner',password:'a-long-test-password'});assert.equal(registration.status,201);const ownerCookie=cookie;env.ADMIN_USER_ID=registration.body.userId;
 assert.equal((await call('/api/account')).body.isAdmin,true);
 assert.equal((await call('/api/account/register',{displayName:'Owner',birthDate:'1995-01-01',accepted:true})).status,201);
 assert.equal((await call('/api/admin/vip/plan',{price:5000,days:30,bank:'TEST BANK',account:'TEST-ONLY',accountName:'TEST'})).status,200);
 const catalog={revision:0,series:[{id:'test',mn:'Story',genres:['fantasy'],cover:'art/cover-0.svg',chapters:[]}],videos:[]};assert.equal((await call('/api/admin/content',catalog)).status,200);assert.equal((await call('/api/admin/content',catalog)).status,409);
 const member=await call('/api/auth/register',{username:'reader',password:'another-long-password'});assert.equal(member.status,201);const memberCookie=cookie;assert.equal((await call('/api/account')).body.isAdmin,false);
 assert.equal((await call('/api/admin/vip/plan',{price:1,days:30,bank:'bad',account:'bad',accountName:'bad'},{'oai-authenticated-user-email':'owner@mur.internal'})).status,403);
 assert.equal((await call('/api/account/register',{displayName:'Reader',birthDate:'1998-01-01',accepted:true})).status,201);
 assert.equal((await call('/api/vip/request',{price:1,months:1})).status,409);
 const request=await call('/api/vip/request',{price:5000,months:1});assert.equal(request.status,201);assert.equal((await call('/api/account')).body.vip.active,false);
 cookie=ownerCookie;assert.equal((await call('/api/admin/vip/review',{id:request.body.id,action:'approve'})).status,400);
 assert.equal((await call('/api/admin/vip/review',{id:request.body.id,action:'approve',paymentConfirmed:true})).status,200);
 assert.equal((await call('/api/admin/vip/review',{id:request.body.id,action:'approve',paymentConfirmed:true})).status,409);
 cookie=memberCookie;assert.equal((await call('/api/account')).body.vip.active,true);
 assert.equal((await call('/api/auth/recover',{username:'reader',password:'replacement-password',recoveryCode:'wrong'})).status,401);
 assert.equal((await call('/api/auth/recover',{username:'reader',password:'replacement-password',recoveryCode:member.body.recoveryCode})).status,200);
 cookie=memberCookie;assert.equal((await call('/api/account')).status,401);
 assert.equal((await call('/api/auth/login',{username:'reader',password:'replacement-password'})).status,200);
 cookie=ownerCookie;assert.equal((await call('/api/admin/users',{id:member.body.userId,suspended:true})).status,200);
 assert.equal((await call('/api/auth/login',{username:'reader',password:'replacement-password'})).status,401);
 env.DB.sql.close();
});
test('private chapter metadata and media stay inaccessible without VIP',async()=>{
 const id='11111111-1111-4111-8111-111111111111',url='/api/media/'+id,DB=database();
 const env={DB,ADMIN_USER_ID:'owner',MEDIA:{get:async()=>({body:new Uint8Array([1]),httpMetadata:{contentType:'image/png'}})}};
 await DB.prepare('INSERT INTO site_content(id,value,revision) VALUES(1,?,1)').bind(JSON.stringify({series:[{id:'secret',mn:'Private',cover:'art/cover-0.svg',mature:true,chapters:[{id:'one',pages:[{url}]}]}],videos:[]})).run();
 const response=await handle(new Request('https://mur.test/api/content'),env);assert.equal((await response.json()).series[0].chapters.length,0);
 assert.equal((await handle(new Request('https://mur.test'+url),env)).status,404);
 assert.equal((await handle(new Request('https://mur.test/api/admin/upload',{method:'POST',headers:{origin:'https://mur.test','Content-Type':'image/png'},body:'not-image'}),env)).status,403);
 DB.sql.close();
});
test('ordinary VIP titles disclose only count and cover; media requires active VIP',async()=>{
 const DB=database(),base='https://mur.test',id='11111111-1111-4111-8111-111111111112',url='/api/media/'+id;
 const env={DB,ADMIN_USER_ID:'owner',MEDIA:{get:async()=>({body:new Uint8Array([255,216,255]),httpMetadata:{contentType:'image/jpeg'}})}};
 const series=[{id:'vip-title',mn:'VIP Title',genres:['fantasy'],cover:'art/cover-0.svg',mature:false,vipOnly:true,chapters:[{id:'one',name:'Chapter 1',pages:[{url,mn:'private translation'}]}]}];
 await DB.prepare('INSERT INTO site_content(id,value,revision) VALUES(1,?,1)').bind(JSON.stringify({series,videos:[]})).run();
 const response=await handle(new Request(base+'/api/content'),env);const published=(await response.json()).series[0];
 assert.equal(published.chapterCount,1);assert.deepEqual(published.chapters,[]);assert.equal(published.vipOnly,true);
 assert.equal((await handle(new Request(base+url),env)).status,404);
 const auth=await handle(new Request(base+'/api/auth/register',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({username:'vip_test',password:'long-test-password'})}),env);assert.equal(auth.status,201);const user=await auth.json();const cookie=auth.headers.get('set-cookie').split(';')[0];
 await DB.prepare('INSERT INTO profiles(user_id,display_name,birth_date,created_at) VALUES(?,?,?,?)').bind(user.userId,'VIP Test','1990-01-01',1).run();
 await DB.prepare('INSERT INTO vip_memberships(user_id,expires_at,updated_at) VALUES(?,?,?)').bind(user.userId,Math.floor(Date.now()/1000)+3600,1).run();
 const member=await handle(new Request(base+'/api/content',{headers:{cookie}}),env);assert.equal((await member.json()).series[0].chapters[0].pages[0].mn,'private translation');
 assert.equal((await handle(new Request(base+url,{headers:{cookie}}),env)).status,200);
 await DB.prepare('UPDATE vip_memberships SET expires_at=1 WHERE user_id=?').bind(user.userId).run();
 assert.equal((await handle(new Request(base+url,{headers:{cookie}}),env)).status,404);
 DB.sql.close();
});
test('hashed owner identity grants only designated authenticated account and prevents self suspension',async()=>{
 const {createHash}=await import('node:crypto'),DB=database(),base='https://mur.test',env={DB,ASSETS:{fetch:()=>new Response('ok')}};
 const sign=async name=>{let r=await handle(new Request(base+'/api/auth/register',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({username:name,password:'secure-local-test-password'})}),env);assert.equal(r.status,201);return {id:(await r.json()).userId,cookie:r.headers.get('set-cookie').split(';')[0]}};
 const owner=await sign('the_owner'),reader=await sign('the_reader');
 env.ADMIN_USER_ID_SHA256=createHash('sha256').update('sakitoru-owner:'+owner.id).digest('hex');
 const call=(path,user,data)=>handle(new Request(base+path,{method:data?'POST':'GET',headers:{cookie:user.cookie,...(data?{origin:base,'content-type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})}),env);
 assert.equal((await (await call('/api/account',owner)).json()).isAdmin,true);
 assert.equal((await (await call('/api/account',reader)).json()).isAdmin,false);
 assert.equal((await call('/api/admin/users',owner)).status,200);
 assert.equal((await call('/api/admin/users',reader)).status,403);
 assert.equal((await call('/api/admin/users',owner,{id:owner.id,suspended:true})).status,400);
 assert.equal((await call('/api/admin/users',owner,{id:reader.id,suspended:true})).status,200);
 DB.sql.close();
});
test('editorial release migration inserts the four reviewed chapters without replacing existing works',async()=>{
 const {EDITORIAL_MEDIA}=await import('../worker/editorial-media.mjs');
 const DB=database(),sql=readFileSync('migrations/0003_mur_free_chapters.sql','utf8');
 const unrelated={series:[{id:'existing',mn:'Existing',cover:'art/existing.jpg',genres:[],chapters:[]}],videos:[{id:'video'}]};
 await DB.prepare('INSERT INTO site_content(id,value,revision) VALUES(1,?,7)').bind(JSON.stringify(unrelated)).run();
 DB.sql.exec(sql);DB.sql.exec(sql);
 const result=await DB.prepare('SELECT * FROM site_content WHERE id=1').first(),data=JSON.parse(result.value),seed=data.series[1];
 assert.equal(result.revision,8);assert.deepEqual(data.series[0],unrelated.series[0]);assert.deepEqual(data.videos,unrelated.videos);
 assert.equal(seed.vipOnly,false);assert.equal(seed.mature,false);assert.deepEqual(seed.chapters.map(c=>c.pages.length),[5,3,3,10]);
 assert.equal(Object.keys(EDITORIAL_MEDIA).length,22);
 for(const c of seed.chapters) for(const [i,p] of c.pages.entries()){assert.equal(Boolean(p.trimTop),i>0);assert.ok(EDITORIAL_MEDIA[p.url.split('/').pop()]);}
 DB.sql.close();
});
test('editorial media uses fixed allowlist and verifies bytes before writing R2',async()=>{
 const {EDITORIAL_MEDIA,restoreEditorialMedia}=await import('../worker/editorial-media.mjs');
 let writes=0;const env={MEDIA:{put:async()=>{writes++}}};
 assert.equal(await restoreEditorialMedia(env,'unknown',()=>{throw Error('not allowed')}),null);
 const id=Object.keys(EDITORIAL_MEDIA)[0];await assert.rejects(restoreEditorialMedia(env,id,async()=>new Response(new Uint8Array([255,216,255]),{headers:{'content-type':'image/jpeg'}})),/mismatch/);assert.equal(writes,0);
});
test('editorial origin fallback is exactly an approved public source after R2 import fails',async()=>{
 const {EDITORIAL_MEDIA}=await import('../worker/editorial-media.mjs');
 const DB=database(':memory:',{editorial:true});const env={DB,MEDIA:{get:async()=>null,put:async()=>{throw Error('storage unavailable')}}};
 const series=(await (await handle(new Request('https://mur.test/api/content'),env)).json()).series[0],id=series.cover.split('/').pop();
 // Make the upstream fail without actually contacting it.
 const original=globalThis.fetch;try{
 globalThis.fetch=async()=>new Response('unavailable',{status:503});
 const r=await handle(new Request('https://mur.test'+series.cover),env);assert.equal(r.status,302);assert.equal(r.headers.get('location'),EDITORIAL_MEDIA[id].source);
 const unknown=await handle(new Request('https://mur.test/api/media/11111111-1111-4111-8111-111111111111'),env);
 assert.equal(unknown.status,404);
 }finally{globalThis.fetch=original;DB.sql.close()}
});
test('editorial transfer rejects anonymous and arbitrary IDs without touching R2',async()=>{
 const DB=database(),env={DB,MEDIA:{head:()=>{throw Error('must not access')}}};
 for(const path of ['/api/editorial-transfer/unknown','/api/editorial-transfer/11111111-1111-4111-8111-111111111111']){
 const r=await handle(new Request('https://mur.test'+path,{method:'POST',headers:{origin:'https://mur.test',authorization:'Bearer '+'0'.repeat(64)},body:'not-approved'}),env);
 assert.equal(r.status,404)
 }DB.sql.close()
});
