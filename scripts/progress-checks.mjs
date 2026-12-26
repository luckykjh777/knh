import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const src=readFileSync('ui/ai.js','utf8');
let now=0,tick,finish,clear=false;
const run=vm.runInNewContext('('+src.slice(src.indexOf('async function timedAsk'),src.indexOf('function showLong')).trim()+')',{
 performance:{now:()=>now},setInterval:fn=>{tick=fn;return 1},clearInterval:()=>{clear=true},api:()=>new Promise(resolve=>finish=resolve),setTimeout:fn=>fn()
});
const el={};const waiting=run(el,'MAGI-ADVANCED',{});
for(const [ms,dots,seconds] of [[0,'.',0],[333,'..',0],[666,'...',0],[1000,'.',1],[2000,'.',2],[6500,'..',6]]){
 now=ms;tick();assert.ok(el.textContent.includes('중'+dots+'  '+seconds+' sec'),el.textContent);
}
finish({answer:'ok'});assert.equal((await waiting).elapsed,6);assert.ok(clear);console.log('Progress animation cycles, integer seconds and timer cleanup verified.');
