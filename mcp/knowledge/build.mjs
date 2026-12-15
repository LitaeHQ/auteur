import fs from 'node:fs'
import {crawl} from './crawl.mjs'
import {buildWiki,wikiInfo} from './wiki.mjs'
const args=process.argv.slice(2), all=!args.length||args.includes('--all')
const problems=[]
for(const dir of ['raw/','data/'])fs.mkdirSync(new URL(dir,import.meta.url),{recursive:true})
if(all||args.includes('--wiki')||args.includes('--wiki-limit')){
  const n=args.includes('--wiki-limit')?Number(args[args.indexOf('--wiki-limit')+1]):Infinity
  if(!(n>0))throw Error('Expected positive --wiki-limit N')
  try{await crawl(n)}catch(e){problems.push(e.message);process.exitCode=1}
  console.log('wiki',buildWiki())
}
if(all||args.includes('--natives')||args.includes('--facts')){
  const {buildNatives}=await import('./sources.mjs')
  console.log('natives named',await buildNatives(problems))
}
if(all||args.includes('--facts')){
  const {buildFacts}=await import('./facts.mjs')
  await buildFacts(problems)
}
console.log({wiki:wikiInfo(),problems})
