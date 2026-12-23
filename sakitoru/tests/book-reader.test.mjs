import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../public/book-reader.js',import.meta.url),'utf8');
const w={};vm.runInNewContext(src,{window:w,document:{addEventListener(){}}});
const {spreadAt,stepAt}=w.MurBook;
const spreads=(n,two)=>{let cursor=0,out=[];while(true){let a=Array.from(spreadAt(cursor,n,two));if(!a.length)break;out.push(a);let next=stepAt(cursor,n,two,1);if(spreadAt(next,n,two)[0]===a[0])break;cursor=next;}return out;};
test('book cover starts alone, spreads never duplicate or omit pages; single mode preserves all pages',()=>{
 for(let n=1;n<70;n++)for(const two of [true,false])assert.deepEqual(spreads(n,two).flat(),Array.from({length:n},(_,i)=>i));
 assert.deepEqual(spreads(5,true),[[0],[1,2],[3,4]]);
 assert.deepEqual(spreads(6,true),[[0],[1,2],[3,4],[5]]);
 assert.deepEqual(spreads(3,false),[[0],[1],[2]]);
});
test('jump and previous/next stay on canonical spreads, including final leaf',()=>{
 assert.deepEqual(Array.from(spreadAt(2,6,true)),[1,2]);
 assert.equal(stepAt(3,6,true,-1),2);
 assert.deepEqual(Array.from(spreadAt(stepAt(3,6,true,-1),6,true)),[1,2]);
 assert.equal(stepAt(5,6,true,1),5);
 assert.equal(stepAt(0,6,true,-1),0);
});
test('book mode uses authorized visible reader panels and marks completion only via loaded last sheet explicitly',()=>{
 assert.match(src,/querySelector\('#vip-reader-lock'\)/);
 assert.match(src,/original=\[\.\.\.document\.querySelectorAll\('\.reader-panel'\)\]/);
 assert.match(src,/finish\.disabled=.*naturalWidth>0/);
 assert.match(src,/case 'finish':setReaderPosition\(session\.original\.length-1,true,true\)/);
 assert.match(src,/s\.resize\?\.disconnect\(\)/);
});
