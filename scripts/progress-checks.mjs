import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const src=readFileSync('ui/ai.js','utf8');
let now=0,tick,finish,clear=false;
const run=vm.runInNewContext('('+src.slice(src.indexOf('async function timedAsk'),src.indexOf('function prose(')).trim()+')',{
 performance:{now:()=>now},setInterval:fn=>{tick=fn;return 1},clearInterval:()=>{clear=true},api:()=>new Promise(resolve=>finish=resolve),setTimeout:fn=>fn()
});
const el={};const waiting=run(el,'MAGI-ADVANCED',{});
for(const [ms,dots,seconds] of [[0,'.',0],[333,'..',0],[666,'...',0],[1000,'.',1],[2000,'.',2],[6500,'..',6]]){
 now=ms;tick();assert.ok(el.textContent.includes('중'+dots+'  '+seconds+' sec'),el.textContent);
}
finish({answer:'ok'});assert.equal((await waiting).elapsed,6);assert.ok(clear);console.log('Progress animation cycles, integer seconds and timer cleanup verified.');


const context={esc:s=>s.replaceAll('<','&lt;'),actions:{},Blob,URL:{createObjectURL:b=>{context.file=b;return 'blob:'}},document:{createElement:()=>({click(){}})},setTimeout:()=>{}};
vm.runInNewContext(src.slice(src.indexOf('function mathText('),src.indexOf('async function timedAsk'))+src.slice(src.indexOf('function prose('),src.indexOf('function showLong(')),context);
const markup=context.archiveBody('#### (1) 의존성 환경\n**강조**\n'+String.fromCharCode(96).repeat(3)+'java\n#### literal **code** <tag>'+String.fromCharCode(96).repeat(3));
assert.match(markup,/<h4[^>]*>\(1\) 의존성 환경<\/h4>/);assert.match(markup,/<strong>강조<\/strong>/);assert.match(markup,/#### literal \*\*code\*\* &lt;tag>/);
context.downloadChat([{engine:'MAGI',question:'질문 내용',answer:'**원문**'}]);
assert.match(await context.file.text(),/질문 내용[\s\S]*\*\*원문\*\*/);
console.log('Markdown heading, emphasis, literal code and conversation export passed.');
