import {DatabaseSync} from 'node:sqlite'
import {existsSync,renameSync,unlinkSync} from 'node:fs'
import {batches} from './crawl.mjs'
import {api,urlFor,revisions} from './network.mjs'
const file=new URL('data/wiki.sqlite',import.meta.url)
export const norm=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\d]+/gu,' ').trim()
const game=/^(?:I{1,3}|IV|V|VI|VC|SA|LCS|VCS|CW|CTW|TLAD|TBOGT|EFLC|O|Online|A|2|1)$/i
function template(_,body){
  const [name,...args]=body.split('|').map(s=>s.trim())
  if(game.test(name))return 'GTA '+(name==='O'?'Online':name.toUpperCase())
  if(/^VO$/i.test(name))return 'GTA V and GTA Online'
  if(/^games$/i.test(name))return args.filter(x=>!/=($|n$)/i.test(x)).map(x=>x.split('=')[0]).join(', ')
  if(/^(?:infobox|navbox|gallery|released|images|stub|citation|ref|see also|cleanup|spoiler$)/i.test(name))return ''
  if(/^location$/i.test(name))return (args[0]??'').replace(/^vi-/i,'').replaceAll('_',' ')
  if(/^(?:wp|url|wikipedia)$/i.test(name))return args.at(-1)??''
  if(/^n?dash|^nd$/i.test(name))return '–'
  return args.filter(x=>!x.includes('=')).join(' · ')
}
export function plain(s){
  s=s.replace(/<!--[\s\S]*?-->|<(ref|gallery|references|math|timeline)\b(?![^>]*\/>)[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<br\s*\/?>/gi,'\n').replace(/<[^>\n]*>|'{2,}/g,'')
    .replace(/\[\[(?:category|file|image):[^\n]*?\]\](?=\s*$)/gim,'')
  for(let i=0;i<12&&(/\{\{|\[\[/.test(s));i++){
    const prev=s
    s=s.replace(/\[\[([^\[\]]+)\]\]/g,(_,body)=>/^(file|image|category):/i.test(body)?'':body.split('|').at(-1))
      .replace(/\{\{([^{}]*)\}\}/g,template)
    if(s===prev)break
  }
  return s.replace(/\[https?:\/\/\S+? (.*?)\]/g,'$1').replace(/^(?:\{\||\|[-}]).*$/gm,'')
    .replace(/^[!|]\s*(?:[^|\n]*?=[^|\n]*\|(?!\|))?/gm,'').replace(/!!|\|\|/g,' | ')
    .replace(/&(amp|quot|nbsp|ndash|mdash|apos);/g,(_,x)=>({amp:'&',quot:'"',nbsp:' ',ndash:'–',mdash:'—',apos:"'"})[x])
    .replace(/[ \t]+/g,' ').replace(/^ +| +$/gm,'').replace(/\n{3,}/g,'\n\n').trim()
}
// Split only at outer template delimiters. Nested templates and piped links stay intact.
function box(s){
  const start=s.search(/\{\{\s*infobox\b/i)
  const fields={}, parts=[]
  if(start<0)return {fields,body:s}
  let from=start+2,depth=1
  for(let i=from;i<s.length;i++){
    const pair=s.slice(i,i+2)
    if(pair==='{{'||pair==='[['){depth++;i++;continue}
    if(pair==='}}'||pair===']]'){
      if(--depth===0){
        parts.push(s.slice(from,i))
        const type=parts.shift().trim().toLowerCase()
        for(const part of parts){
          const k=part.indexOf('=')
          if(k<1)continue
          const v=plain(part.slice(k+1))
          if(v)fields[part.slice(0,k).trim().toLowerCase().replaceAll(' ','_')]=v
        }
        return {fields,type,body:s.slice(0,start)+s.slice(i+2)}
      }
      i++
    } else if(depth===1&&s[i]==='|'){parts.push(s.slice(from,i));from=i+1}
  }
  return {fields,body:s}
}
export function render({title,pageid,raw}){
  const clean=raw.replace(/<!--[\s\S]*?-->/g,'')
  const {fields:infobox,type,body}=box(clean)
  const categories=[...clean.matchAll(/\[\[Category:([^|\]\n]+)/gi)].map(m=>m[1].trim())
  const games=new Set()
  for(const match of clean.matchAll(/\{\{(?:games|game)\s*\|([^\n]*)/gi)){
    for(const entry of match[1].split('|')){
      const m=entry.match(/^\s*(\w+)\s*=\s*(?:y\b|yes\b|\{\{)/i)
      if(m&&game.test(m[1]))games.add(/^o(nline)?$/i.test(m[1])?'Online':m[1].toUpperCase())
    }
  }
  for(let g of (infobox.games??'').split(/[, ]+/)){
    if(game.test(g))games.add(/^o(nline)?$/i.test(g)?'Online':g.toUpperCase())
  }
  for(const m of [...categories,title].join('\n').matchAll(/(?:GTA|Grand Theft Auto) (VI|IV|V|Online|San Andreas|Vice City|III|2|SA|VC)\b/gi))games.add(m[1])
  if(/\{\{(?:VI[|}]|released\s*\|\s*game\s*=\s*VI\b)/i.test(clean))games.add('VI')
  return {title,pageid,url:urlFor(title),categories,games:[...games],infobox,type,text:plain(body)}
}
let db,ranked,rankedVI,about,passages
function open(){
  if(!db&&existsSync(file))db=new DatabaseSync(file,{readOnly:true})
  return db
}
export function buildWiki(){
  const tmp=new URL('data/wiki.tmp',import.meta.url)
  if(existsSync(tmp))unlinkSync(tmp)
  const out=new DatabaseSync(tmp)
  out.exec("PRAGMA journal_mode=OFF; BEGIN; CREATE TABLE pages(id INTEGER PRIMARY KEY,title TEXT COLLATE NOCASE, meta TEXT, vi INTEGER); CREATE INDEX titles ON pages(title); CREATE VIRTUAL TABLE docs USING fts5(title, body, tokenize='unicode61 remove_diacritics 2');")
  const add=out.prepare('INSERT OR REPLACE INTO pages VALUES(?,?,?,?)'),index=out.prepare('INSERT OR REPLACE INTO docs(rowid,title,body) VALUES(?,?,?)')
  let last
  for(const batch of batches()){
    last=batch
    for(const page of batch.pages){
      const {text,...meta}=render(page)
      add.run(page.pageid,page.title,JSON.stringify(meta),+meta.games.includes('VI'))
      index.run(page.pageid,page.title,text+'\n'+Object.values(meta.infobox).join('\n'))
    }
  }
  const mirrored=out.prepare('SELECT count(*) n FROM pages').get().n
  const info={mirrored,total:last?.total??0,at:last?.at??null,complete:!!last&&!last.cursor}
  out.exec('CREATE TABLE info(json TEXT); COMMIT')
  out.prepare('INSERT INTO info VALUES(?)').run(JSON.stringify(info))
  out.close()
  renameSync(tmp,file)
  return info
}
export function wikiInfo(){return JSON.parse(open()?.prepare('SELECT json FROM info').get().json??'null')}
export function* candidates(){
  if(!open())return
  for(const row of db.prepare('SELECT meta,id FROM pages WHERE vi=1').iterate()){
    const meta=JSON.parse(row.meta)
    if(meta.type)yield {...meta,text:db.prepare('SELECT body FROM docs WHERE rowid=?').get(row.id).body}
  }
}
// One page of the copy on this computer by its title, never from the network.
export function localPage(title){
  const row=open()?.prepare('SELECT meta,id FROM pages WHERE title=? ORDER BY vi DESC').get(title)
  return row?{...JSON.parse(row.meta),text:db.prepare('SELECT body FROM docs WHERE rowid=?').get(row.id).body}:null
}
export function localSearch(query,{limit=8,game='VI'}={}){
  const q=norm(query)
  if(!q||limit<=0||!open())return []
  const match=q.split(' ').slice(0,16).map(x=>'"'+x+'"').join(' AND ')
  // Ranked by their numbers alone; the passage of a page is read when somebody looks at it. With both in one query it
  // was made for every page that matched, most of the time a search took.
  // The pages about the game of today are listed once: that mark stands behind the longest text of a page, and reading it
  // for every page that matched was again most of the time.
  if(game==='VI'&&!rankedVI){
    db.exec('CREATE TEMP TABLE vi_pages(id INTEGER PRIMARY KEY); INSERT INTO vi_pages SELECT id FROM pages WHERE vi=1')
    rankedVI=db.prepare('SELECT docs.rowid id FROM docs WHERE docs MATCH ? ORDER BY docs.rowid IN (SELECT id FROM pages WHERE title=?) DESC,docs.rowid IN (SELECT id FROM vi_pages) DESC,bm25(docs,15,1) LIMIT ?')
    about=db.prepare('SELECT id,meta FROM pages WHERE id=?')
  }
  const rows=game==='VI'?rankedVI.all(match,query,limit).map(r=>about.get(r.id)):(ranked??=db.prepare("SELECT pages.id id,meta FROM docs JOIN pages ON pages.id=docs.rowid WHERE docs MATCH ? ORDER BY pages.title=? DESC, CASE WHEN ?='VI' THEN vi ELSE instr(meta,?)>0 END DESC,bm25(docs,15,1) LIMIT ?"))
    .all(match,query,game,JSON.stringify(game),limit)
  passages??=db.prepare("SELECT snippet(docs,1,'','','…',24) text FROM docs WHERE docs MATCH ? AND rowid=?")
  return rows.map(({id,meta})=>{
    const {title,url,games}=JSON.parse(meta)
    let text
    // BigInt: a plain number is handed over as a real, which the text index does not take as a row, and answers its first one.
    return {title,url,games,get snippet(){return text??=passages.get(match,BigInt(id))?.text??''}}
  })
}
export async function wikiSearch(q,opts={}){
  const hits=localSearch(q,opts)
  if(hits.length||!norm(q)||wikiInfo()?.complete||opts.limit===0)return hits
  try{
    const r=await api({generator:'search',gsrnamespace:0,gsrsearch:q,gsrlimit:Math.min(50,opts.limit??8),...revisions},1)
    return (r.query?.pages??[]).sort((a,b)=>a.index-b.index).map(p=>{
      const {title,url,games,text}=render({...p,raw:p.revisions[0].slots.main.content})
      return {title,url,games,snippet:text.slice(0,300)}
    }).sort((a,b)=>b.games.includes(opts.game??'VI')-a.games.includes(opts.game??'VI'))
  }catch{return []}
}
export async function wikiPage(title,{section,maxChars=6000}={}){
  title=String(title).replaceAll('_',' ').trim()
  if(!title||title.includes('|')||/^(?:bucket|forum|file|image|category|special|template|user|talk):/i.test(title))return null
  const lookup=open()?.prepare('SELECT meta,body FROM pages JOIN docs ON docs.rowid=pages.id WHERE pages.title=?')
  let hit=lookup?.get(title)
  if(!hit&&db){
    const alias=db.prepare("SELECT title FROM pages WHERE vi=1 AND json_extract(meta,'$.infobox.name')=? COLLATE NOCASE LIMIT 2").all(title)
    if(alias.length===1)hit=lookup.get(alias[0].title)
  }
  let page
  if(hit){
    const meta=JSON.parse(hit.meta)
    page={...meta,text:hit.body.slice(0,-(1+Object.values(meta.infobox).join('\n').length)),source:'mirror'}
  }else try{
    const p=(await api({...revisions,titles:title,redirects:1},1)).query?.pages?.[0]
    if(!p?.revisions||p.ns!==0)return null
    page={...render({...p,raw:p.revisions[0].slots.main.content}),source:'live'}
  }catch{return null}
  const hs=[...page.text.matchAll(/^(={2,6})\s*(.*?)\s*\1$/gm)]
  page.sections=hs.map(m=>m[2])
  if(section){
    const i=hs.findIndex(m=>norm(m[2])===norm(section))
    if(i<0)page.reason=`this page has no section "${section}"; it has: ${page.sections.join(', ')||'none'}`
    page.text=i<0?'':page.text.slice(hs[i].index,hs.slice(i+1).find(m=>m[1].length<=hs[i][1].length)?.index)
  }
  page.text=page.text.slice(0,maxChars)
  return page
}
