import fs from 'node:fs'
import {api,revisions} from './network.mjs'
import {gzipSync,gunzipSync} from 'node:zlib'
export const dir=new URL('raw/wiki/',import.meta.url)
export function* batches(){
  if(!fs.existsSync(dir)) return
  for(const name of fs.readdirSync(dir).sort()){
    if(name.endsWith('.gz')) yield JSON.parse(gunzipSync(fs.readFileSync(new URL(name,dir))))
  }
}
export async function crawl(limit=Infinity){
  fs.mkdirSync(dir,{recursive:true})
  let last, index=0, count=0
  for(const batch of batches()){last=batch; index++; count+=batch.pages.length}
  while((!last||last.cursor)&&count<limit){
    const r=await api({...revisions,generator:'allpages',gapnamespace:0,gapfilterredir:'nonredirects',
      gaplimit:Math.min(50,limit-count),meta:'siteinfo',siprop:'statistics',...last?.cursor},6)
    const pages=(r.query.pages??[]).map(({pageid,title,revisions})=>({pageid,title,raw:revisions[0].slots.main.content}))
    last={pages,total:r.query.statistics?.articles??last.total,at:new Date().toISOString(),cursor:r.continue}
    const file=new URL(String(index++).padStart(6,'0')+'.gz',dir), tmp=new URL('pending',dir)
    fs.writeFileSync(tmp,gzipSync(JSON.stringify(last),{level:2}))
    fs.renameSync(tmp,file)
    count+=pages.length
    if(index%10===1||!last.cursor) console.log(count,last.total,pages.at(-1)?.title)
  }
}
