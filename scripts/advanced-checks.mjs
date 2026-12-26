import assert from 'node:assert/strict';
import {generateLong} from '../dist/server/ai.js';
import {specialistAsk} from '../dist/server/engines.js';
const response=(text,finishReason)=>({candidates:[{finishReason,content:{parts:[{text}]}}]});
let calls=0;
const body={contents:[{role:'user',parts:[{text:'Java'}]}]};
const result=await generateLong(async payload=>{
 assert.ok(payload.generationConfig.maxOutputTokens>=8192);
 if(!calls++)return response('BufferedImage','MAX_TOKENS');
 assert.equal(payload.contents.at(-2).parts[0].text,'BufferedImage');
 return response(' frame;','STOP');
},body);
assert.equal(result.candidates[0].content.parts[0].text,'BufferedImage frame;');
calls=0;
const partial=await generateLong(async()=>{if(calls++)throw Error('network');return response('retained','MAX_TOKENS')},body);
assert.equal(partial.candidates[0].finishReason,'MAX_TOKENS');
assert.equal(partial.candidates[0].content.parts[0].text,'retained');
const input={engine:'magi-advanced',document:'class VoxelRenderer {}',image:{mimeType:'image/png',data:'YWJj'},web:'OFF'};
let generated=false;
const output=await specialistAsk({question:'Java rendering',input,context:'',key:'mock',google:async(path,key,payload)=>{
 if(!path.endsWith(':generateContent'))throw Error('simulate embedding outage');
 assert.equal(payload.generationConfig.maxOutputTokens,16384);
 assert.match(payload.contents.at(-1).parts[0].text,/class VoxelRenderer/);
 assert.equal(payload.contents.at(-1).parts[1].inlineData.mimeType,'image/png');
 assert.match(payload.systemInstruction.parts[0].text,/MAGI-ADVANCED/);
 generated=true;return response('done','STOP');
}},{prepare:()=>({all:async()=>({results:[{question:'Java',answer:'render'}]})})});
assert.ok(generated);assert.equal(output.pipeline,'LangGraph');assert.equal(output.answer,'done');assert.equal(output.retrieval.mode,'keyword');
console.log('Long answer resume, interrupted retry, LangChain + LangGraph, RAG fallback, code and multimodal payload passed (mock Gemini).');
