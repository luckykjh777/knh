import assert from 'node:assert/strict';
import {specialistAsk,wikiSearch,arxivSearch} from '../worker/engines.js';
import {omniAsk,chunksFor,rankHybrid} from '../worker/omni.js';
const db={prepare:()=>({all:async()=>({results:[{question:'연결 점검',answer:'연결은 관리 화면에서 확인합니다.'}]})})};
const calls=[];const google=async(path,key,body)=>{calls.push({path,body});if(path.includes('batchEmbed'))return {embeddings:body.requests.map(()=>({values:[1,0]}))};if(path.includes('embedContent'))return {embedding:{values:[1,0]}};return {candidates:[{content:{parts:[{text:'검증 답변 [문서 1]'}]}}]};};
for(const engine of ['casper','melchior','balthasar']){const r=await specialistAsk({question:'연결 점검',input:{engine,web:'OFF'},context:'',key:'test',google},db);assert.equal(r.engine,engine);assert.equal(r.pipeline,'LangGraph');assert.equal(r.model,'gemini-3.5-flash');assert.ok(calls.at(-1).body.systemInstruction.parts[0].text.includes(engine.toUpperCase()));assert.ok(r.hits.some(h=>h.source.includes('질문 DB')));}
const fallback=await omniAsk({question:'연결',input:{document:'연결 설정 안내',web:'OFF'},context:'',key:'test',model:'test',google:async(p,k,b)=>{if(!p.includes('generateContent'))throw Error('timeout');return google(p,k,b);}});assert.equal(fallback.retrieval.mode,'keyword');assert.ok(fallback.warnings.length);assert.ok(fallback.hits.some(h=>h.source==='직접 첨부한 문서'));
const hits=rankHybrid('알고리즘의 복잡도는',[{source:'a',text:'알고리즘은 시간 복잡도를 설명한다.'},{source:'b',text:'경제와 시장'}],[[0,1],[0,1]],[1,0],3);assert.equal(hits[0].source,'a');
const long='문장 단위 테스트입니다. '.repeat(300);const chunks=chunksFor('test',long);assert.ok(chunks.length>1);assert.ok(chunks.every(c=>c.text.length<=1100));assert.equal(chunks.at(-1).text.endsWith('테스트입니다.'),true);
const wiki=await wikiSearch('수학',async()=>Response.json({query:{pages:{1:{title:'수학',extract:'수학의 설명',fullurl:'https://ko.wikipedia.org/wiki/수학'}}}}));assert.equal(wiki.length,1);assert.ok(wiki[0].license.includes('CC BY-SA'));
await assert.rejects(()=>omniAsk({question:'test',input:{image:{mimeType:'text/html',data:'YWJj'}},context:'',google}),e=>e.status===400);
console.log('Three LangChain engines, Q&A retrieval, Korean matching, embedding fallback, chunk bounds, Wikipedia parsing and attachment validation passed.');

const papers=await arxivSearch('transformers',async()=>new Response('<feed><entry><id>http://arxiv.org/abs/1706.03762</id><title> Attention Is All You Need </title><summary> Transformer model. </summary></entry></feed>'));assert.equal(papers.length,1);assert.equal(papers[0].url,'https://arxiv.org/abs/1706.03762');assert.ok(papers[0].text.includes('동료 심사'));
