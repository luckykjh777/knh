import {RunnableLambda} from '@langchain/core/runnables';
import {Annotation, StateGraph, START, END} from '@langchain/langgraph';
import {XMLParser} from 'fast-xml-parser';
import {omniAsk} from './omni.js';
import {textValue} from './api-util.js';
export const specialists={'magi-advanced':'MAGI-ADVANCED BETA: 소프트웨어 개발 전문. 사용자의 언어·버전·빌드 도구를 보존하고 제공된 코드와 오류 로그를 근거로 원인을 분석한다. 구현은 파일 경로별로 완전한 코드 또는 적용 가능한 diff를 먼저 제공하고 필요한 의존성, 실행 명령과 경계값 회귀 테스트를 포함한다. 생략 기호나 빈 구현을 넣지 않는다. 리뷰는 재현 조건과 영향 순으로, 디버깅은 원인과 최소 수정 순으로 제시한다. 답변 전 타입, import, 자원 해제, 동시성, 예외와 보안을 점검한다. 실행하지 않은 테스트는 통과했다고 말하지 않는다. 분량이 크면 작동하는 최소 단위부터 완성하고 코드 블록을 닫는다.',casper:'CASPER: 언어·번역·글쓰기 전문. 문맥, 어조와 원문 의미를 보존하고 번역과 창작을 구분한다.',melchior:'MELCHIOR: 코딩·알고리즘·수학 전문. 가정, 풀이, 시간·공간 복잡도, 반례와 테스트를 설명한다.',balthasar:'BALTHASAR: 자료 분석·커뮤니티 운영 전문. 근거를 비교하고 불확실성을 표시한다. 제재는 검토 제안만 하며 직접 집행하거나 사용자를 유죄로 단정하지 않는다.'};
export async function wikiSearch(q,fetcher=fetch){
 const language=/[가-힣]/.test(q)?'ko':'en';
 const url=new URL(`https://${language}.wikipedia.org/w/api.php`);
 url.search=new URLSearchParams({action:'query',format:'json',generator:'search',gsrsearch:q.slice(0,250),gsrlimit:'3',prop:'extracts|info',explaintext:'1',exintro:'1',exchars:'2500',inprop:'url'});
 const r=await fetcher(url,{headers:{'User-Agent':'KNHCommunity/1.0 (knowledge retrieval)'},signal:AbortSignal.timeout(7000)});
 if(!r.ok)throw Error('Wikipedia unavailable');
 const j=await r.json();if(j.error)throw Error('Wikipedia query failed');
 return Object.values(j.query?.pages||{}).filter(p=>p.extract).map(p=>({source:'Wikipedia · '+p.title,text:p.extract.slice(0,2500),url:p.fullurl,license:'CC BY-SA · Wikipedia'}));
}

export async function arxivSearch(q,fetcher=fetch){
 const url=new URL('https://export.arxiv.org/api/query');url.search=new URLSearchParams({search_query:'all:'+q.trim().slice(0,160),start:'0',max_results:'4',sortBy:'relevance'});
 const r=await fetcher(url,{headers:{'User-Agent':'KNHCommunity/1.0 research search'},signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('arXiv unavailable');
 const data=new XMLParser({ignoreAttributes:false}).parse(await r.text());let entries=data.feed?.entry||[];if(!Array.isArray(entries))entries=[entries];
 return entries.filter(x=>typeof x.id==='string'&&/^https?:\/\/arxiv\.org\/abs\//.test(x.id)).map(x=>({source:'arXiv · '+String(x.title||'').replace(/\s+/g,' ').trim(),text:'논문 초록 (동료 심사 여부 미확인): '+String(x.summary||'').replace(/\s+/g,' ').trim().slice(0,3000),url:x.id.replace(/^http:/,'https:'),license:'arXiv 원문 및 초록'}));
}
const SearchState=Annotation.Root({docs:Annotation(),warnings:Annotation(),result:Annotation()});
export async function specialistAsk(args,db){
 const advanced=args.input.engine==='magi-advanced';
 const prepare=RunnableLambda.from(async input=>{
  const query=textValue(input.search_query).trim()||args.question;
  const symbols=[...textValue(input.document).matchAll(/(?:class|interface|function|def|enum|struct|fn)\s+([A-Za-z_][\w]*)/g)].slice(0,40).map(m=>m[1]);
  return {query:query.slice(0,250),symbols};
 });
 const {query,symbols}=await prepare.invoke(args.input);
 if(advanced){args.input.search_query=[query,...symbols].join(' ');if(!args.input.depth||args.input.depth==='AUTO')args.input.depth='DEEP';}

 const graph=new StateGraph(SearchState).addNode('retrieve',async()=>{
  const tasks=[db.prepare('SELECT question,answer FROM knh_questions ORDER BY updated_at DESC LIMIT 150').all()];
  if(args.input.wikipedia===true)tasks.push(wikiSearch(query));
  if(args.input.arxiv===true)tasks.push(arxivSearch(query));
  const results=await Promise.allSettled(tasks),docs=[],warnings=[];
  if(results[0].status==='fulfilled')for(const q of results[0].value.results||[])docs.push({source:'질문 DB · '+q.question,text:q.question+'\n'+q.answer});else warnings.push('질문 DB를 불러오지 못했습니다.');
  let i=1;for(const [enabled,label] of [[args.input.wikipedia===true,'Wikipedia'],[args.input.arxiv===true,'arXiv']])if(enabled){const item=results[i++];if(item.status==='fulfilled')docs.push(...item.value);else warnings.push(label+' 검색 지연: 나머지 자료로 답변합니다.');}
  return {docs,warnings};
 }).addNode('answer',async state=>({result:await omniAsk({...args,model:'gemini-3.5-flash',retrieved:state.docs,specialty:specialists[args.input.engine]+' arXiv 자료는 동료 심사 여부를 확인할 수 없으며 초록과 검증된 사실을 구별하라.'})})).addEdge(START,'retrieve').addEdge('retrieve','answer').addEdge('answer',END).compile();
 const state=await graph.invoke({});return {...state.result,engine:args.input.engine,engineName:args.input.engine.toUpperCase(),pipeline:'LangGraph',warnings:[...(state.result.warnings||[]),...state.warnings]};
}
