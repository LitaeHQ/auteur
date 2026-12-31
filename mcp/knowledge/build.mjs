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
// --refresh: what was fetched before is fetched again. A file that can't be had, or that is not whole, stays as it was.
if(args.includes('--refresh')){
  const {refreshSources}=await import('./sources.mjs')
  for(const r of await refreshSources(problems))console.log('source',r.file,r.state)
}
// The game's own asset files (interiors, doors, floors, model materials), read out of the installed game into
// raw/game/ by tools/data/extract-assets.mjs. Not part of --all: a first run takes about 45 minutes; later runs read only
// what their cache lacks. --facts lays whatever raw/game/ holds over the records.
if(args.includes('--assets')){
  const {spawnSync}=await import('node:child_process')
  const r=spawnSync(process.execPath,[new URL('../../tools/data/extract-assets.mjs',import.meta.url).pathname.replace(/^\/(\w:)/,'$1'),'all'],{stdio:'inherit'})
  if(r.status)problems.push('tools/data/extract-assets.mjs ended with '+r.status+': the asset fields are what raw/game/ already held')
}
if(all||args.includes('--natives')||args.includes('--facts')||args.includes('--assets')||args.includes('--refresh')){
  const {buildNatives}=await import('./sources.mjs')
  console.log('natives named',await buildNatives(problems))
}
if(all||args.includes('--facts')||args.includes('--assets')||args.includes('--refresh')){
  const {buildFacts}=await import('./facts.mjs')
  await buildFacts(problems)
  // Which way things face, from the shapes and rooms in raw/game/.
  const {buildFronts}=await import('./fronts.mjs')
  console.log('fronts',JSON.stringify(buildFronts(problems)))
}
console.log({wiki:wikiInfo(),problems})
