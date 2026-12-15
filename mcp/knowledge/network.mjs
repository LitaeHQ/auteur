import {setTimeout as wait} from 'node:timers/promises'
export const headers = {'User-Agent':'Auteur-wiki-indexer/0.1 (local personal index)'}
let queue = Promise.resolve(), next = 0
export function api(params, attempts = 3) {
  const run = queue.then(async () => {
    for(let i=0;;i++){
      await wait(Math.max(0,next-Date.now()))
      next = Date.now()+270
      let retry
      try {
        const url = new URL('https://gta.wiki/api.php')
        url.search = new URLSearchParams({action:'query',format:'json',formatversion:2,maxlag:5,...params})
        const r = await fetch(url,{headers,signal:AbortSignal.timeout(30000),redirect:'error'})
        retry = r.headers.get('retry-after')
        if(!r.ok) throw Error('wiki HTTP '+r.status)
        const data = await r.json()
        if(data.error) throw Error(data.error.code+' '+data.error.info)
        return data
      } catch(e) {
        next = Date.now()+Math.max(5000*2**i,Number(retry)*1000||Date.parse(retry)-Date.now()||0)
        if(i+1>=attempts) throw e
      }
    }
  })
  queue=run.catch(()=>{})
  return run
}
export const revisions={prop:'revisions',rvprop:'content',rvslots:'main'}
export const urlFor=title=>'https://gta.wiki/w/'+encodeURIComponent(title.replaceAll(' ','_')).replaceAll('%2F','/')
