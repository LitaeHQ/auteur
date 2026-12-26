import {RUNWAYS} from './runways.mjs'
import {vehicleVersions,versionAliases} from './vehicle_versions.mjs'
import {trailerOf,couplingsOf,PULLS} from './trailers.mjs'
import {joaat} from '../natives.mjs'
import fs from 'node:fs'
import {candidates,norm} from './wiki.mjs'
import {headers} from './network.mjs'
import {applyGameData,viData} from './sources.mjs'
import {applyAssets} from './assets.mjs'
import {applyInstances,applyBones} from './instances.mjs'
import {applyArrivals} from './arrivals.mjs'
import {readPedName} from './ped_names.mjs'
import {recoveredNames,applyPedTraits} from './ped_traits.mjs'
import {classify,wordsOf} from './clothing_classes.mjs'
const path=f=>new URL(f,import.meta.url)
const read=f=>fs.readFileSync(path(f),'utf8')
async function dump(name){
  const file=path('raw/'+name+'.json')
  if(!fs.existsSync(file)){
    const r=await fetch('https://raw.githubusercontent.com/DurtyFree/gta-vi-data-dumps/main/'+name+'.json',{headers,redirect:'error'})
    if(!r.ok)throw Error(name+' HTTP '+r.status)
    const bytes=await r.bytes()
    JSON.parse(Buffer.from(bytes).toString())
    fs.writeFileSync(file,bytes)
  }
  return JSON.parse(fs.readFileSync(file))
}
const aliases=[
  [/\b(?:private|business) jet\b/i,'private jet','business jet'],
  [/\bairliners?\b/i,'airliner','passenger jet','jet'],
  [/\bstrip ?clubs?\b/i,'strip club'],
  [/\b(?:off.road motorcycle|dirt ?bike|motocross)\b/i,'dirt bike'],
  [/\b(?:sports? ?bike|superbike)\b/i,'superbike','sport bike'],
  [/\b(?:rpg|rocket launcher)\b/i,'rpg','rocket launcher','bazooka','rocket','explosive'],
  [/\bgrenade launcher\b/i,'grenade launcher','explosive'],
  [/\b(?:frag grenade|sticky bomb|fragmentation grenade)\b/i,'explosive'],
  [/\bspeargun\b/i,'speargun'],
  [/\b(?:main battle )?tank\b/i,'tank']
]
function wikiMap(){
  const map=new Map()
  for(const w of candidates()){
    const b=w.infobox
    const kind=/vehicle/.test(w.type)?'vehicle':/weapon/.test(w.type)?'weapon':/character|animal/.test(w.type)?'ped':/location|place|building|business|company|landmark|shop|establishment|interior|club|area|restaurant|district|street|store/.test(w.type)?'place':null
    if(!kind)continue
    for(const n of [w.title,b.name,...(b.aka??'').split('\n')]){
      const key=norm(n?.split('(')[0])
      if(key&&key.length<75)map.set(kind+':'+key,w)
    }
  }
  return map
}
function enrich(r,map){
  const keys=[r.name.replace(/ \((?:\d{4}|Version \d+)\)$/i,''),r.name,r.id]
  if(r.kind==='weapon'&&!/grenade|hammer|knife|bat$/i.test(r.name))keys.push(r.name.replace(/^.*? /,''),r.name.split(' ').at(-1))
  if(r.kind==='ped'&&r.id.startsWith('cs_'))keys.push(r.id.slice(3))
  const w=keys.map(k=>map.get(r.kind+':'+norm(k))).find(Boolean)
  const b=w?.infobox??{}
  let evidence=r.name
  if(w){
    r.wikiTitle=w.title
    r.sources.push(w.url)
    const lines=w.text.split('\n')
    const lead=lines.slice(0,16).find(l=>/\b(is|are|was)\b/.test(l)&&!/^(\*|=|This article)/.test(l)&&l.includes('GTA VI'))??lines.find(l=>/\b(is|are|was)\b/.test(l)&&!/^(\*|=|This article)/.test(l))
    const basis=lines.find(l=>/\b(?:based on|inspired by)\b/i.test(l)&&(/GTA VI\b/.test(l)||w.games.length===1))
    r.wiki={games:w.games,description:lead?.slice(0,430),basis:basis?.slice(0,250)}
    for(const key of ['manufacturer','capacity','body_style','class','type','unlockedby','unlockedafter','locations','spawn_specific'])
      if(b[key])r.wiki[key]=b[key].slice(0,400)
    if(r.kind==='vehicle'){
      const capacity=b.capacity?.split('\n').find(l=>/\bGTA VI\b/.test(l)||(!/GTA |Online|Grand Theft Auto/.test(l)&&b.capacity.split('\n').length===1))
      const seats=capacity?.match(/^\*?(\d+)(?:\s*\(|$)/)
      if(seats){r.seats=+seats[1];r.seatSource=/GTA VI\b/.test(capacity)||w.games.length===1?'wiki VI':'wiki unqualified'}
      if(/\baccessible cabin\b/i.test(w.text)){
        r.interior=true
        r.tags.push('accessible cabin','walkable cabin','walkable interior')
        r.wiki.cabin=lines.find(l=>/accessible cabin/i.test(l))
      }
      const loc=lines.find(l=>/parked around Vice City International Airport/.test(l))
      if(loc)r.wiki.location=loc
    }
    const labels=[w.title,b.type,b.body_style,b.class?.split('\n').find(l=>!l.includes('GTA ')||l.includes('GTA VI'))]
    for(const label of labels)if(label&&label.length<70)r.aliases.push(label.replace(/ ?\(.*$/,'').replace(/^\*/,''))
    const basisName=basis?.match(/(?:based on|inspired by) (?:the |a )?([^,.;(]{3,48})(?=[,.;(])/i)?.[1]
    if(basisName)r.aliases.push(basisName)
    evidence+=' '+[...labels,lead,...w.categories.filter(c=>!c.includes(' in '))].join(' ')
  }
  for(const [re,...tags] of aliases){
    const tag=tags[0]
    const kind=tag==='strip club'?'place':tags.includes('explosive')||tag==='speargun'?'weapon':'vehicle'
    if(r.kind!==kind)continue
    if(tag==='tank'&&!/\btank\b/i.test(r.name))continue
    if(tag==='strip club'&&!/strip ?club/i.test(b.type+' '+w?.categories.join(' ')))continue
    if(tag==='private jet'&&r.class==='plane'&&/\bis a [^.]{0,40}(?:business|private) jet\b/i.test(w?.text.slice(0,650)))r.tags.push(...tags)
    else if(re.test(evidence))r.tags.push(...tags)
  }
  if(r.kind==='vehicle'&&/police/i.test(r.name)&&r.type==='car'&&['sedan','sport','muscle','suv','super','coupe','compact'].includes(r.class))r.tags.push('cop car','police car')
  if(r.kind==='weapon')r.type=r.tags.find(t=>/launcher|speargun/.test(t))??b.type??r.category
  if(r.kind==='weapon'&&r.type)r.tags.push(r.type)
  r.tags=[...new Set(r.tags.filter(Boolean))]
  r.aliases=[...new Set([...r.aliases,...r.tags].filter(s=>s&&s!==r.name))]
  return r
}
export async function buildFacts(problems){
  const pedKits=new Map()
  try{
    const kd=JSON.parse(read('raw/vi-data/peds.json'))
    for(const kit of kd.kits||kd.peds||(Array.isArray(kd)?kd:[]))if(kit.name)pedKits.set(kit.name.toLowerCase(),kit)
  }catch{}
  // What the game calls each vehicle model, for the record's name.
  const shown=new Map()
  const gameVehicles=await viData('vehicles',problems)
  for(const v of gameVehicles?.vehicles??[])if(v.displayName)shown.set(String(v.name).toLowerCase(),v.displayName)
  const records=[],wiki=wikiMap()
  function record(kind,id,name,category,source){
    const r={kind,id,name,...(category?{category}:{}),tags:[category],aliases:[],sources:[source]}
    records.push(r)
    return r
  }
  for(const kind of ['vehicle','ped']){
    const raw=await dump(kind+'s')
    const named=new Map(raw.filter(d=>d.Name).map(d=>[d.Name.toLowerCase(),d]))
    // A ped model the dump has by hash only gets its name from the game's own kit list.
    if(kind==='ped'){
      const byHash=new Map(raw.map(d=>[d.Hash,d]))
      for(const name of pedKits.keys()){const d=byHash.get(joaat(name));if(d&&!named.has(name))named.set(name,d)}
    }
    for(const [id,d] of named){
      const r=record(kind,id,(kind==='vehicle'&&shown.get(id))||id,undefined,d.Name?'DurtyFree/'+kind+'s.json':'vi-data/peds.json')
      r.model=id
      r.hash=d.HexHash
      if(r.name!==id)r.aliases.push(id)
      if(kind==='vehicle'){
        r.class=norm(d.VehicleClass?.replace(/^VC_/,''))
        r.type=norm(d.Type?.replace(/^VEHICLE_TYPE_/,''))
        r.tags.push(r.class,r.type)
        // A trailer has no engine and hangs behind something: what it is, and what pulls it.
        const trailer=trailerOf(id),pulls=couplingsOf(id)
        if(trailer){r.name=trailer.name;r.type='trailer';r.tags=['trailer',...trailer.words];r.towedBy=PULLS[trailer.pull].by}
        if(pulls.length)r.tows=pulls.map(k=>({hitch:'small trailers (box, boat, car, livestock...)',bed:'the gooseneck trailer',fifth:'semi-trailers',farm:'farm trailers',airport:'baggage and air cargo carts'}[k])).join(', ')
        Object.assign(r,{year:d.Year,layout:d.Layout,bodyHealth:d.DefaultBodyHealth})
      }else{
        Object.assign(r,{ageGroup:d.AgeGroup,size:d.PedSize,scale:d.Scale})
        if(/_f_/i.test(id)){r.gender='female';r.tags.push('female')}
        else if(/_m_/i.test(id)){r.gender='male';r.tags.push('male')}
        if(id.startsWith('cs_')){
          r.isStory=true
          r.tags.push('story')
          const clean=id.slice(3).replace(/_/g,' ')
          if(clean.length>=3)r.aliases.push(clean)
        }
        const kit=pedKits.get(id)
        if(kit&&kit.tags){
          const pt=kit.tags.PedType||[]
          for(const t of pt)if(typeof t==='string'){r.tags.push(t);if(!r.gender&&(t==='female'||t==='male'))r.gender=t}
          if(!r.sources.includes('vi-data/peds.json'))r.sources.push('vi-data/peds.json')
        }
      }
      enrich(r,wiki)
    }
  }
  // The peds the game itself has kits for (raw/game/catalogue.json): the lists above hold fewer than half of them.
  let cat=null
  try{cat=JSON.parse(read('raw/game/catalogue.json'))}catch{problems.push('raw/game/catalogue.json is missing: only the ped models the community lists name are known. Run node tools/data/extract-assets.mjs catalogue')}
  if(cat){
    const have=new Set(records.filter(r=>r.kind==='ped').map(r=>r.id.toLowerCase()))
    const pedDump=await dump('peds')
    for(const id of [...cat.peds,...recoveredNames(cat,pedDump,problems)])if(!have.has(id)){
      const r=record('ped',id,id,undefined,'game files (vicerpf catalog)')
      r.model=id
      r.hash='0x'+(joaat(id)>>>0).toString(16).toUpperCase().padStart(8,'0')
    }
    // Those without a known name, by what the game's files say about them; and what every ped wears and is cast in.
    console.log('ped traits',JSON.stringify(applyPedTraits(records,cat,pedDump,record,problems)))
  }
  // What each ped's model name says: the job, the dress, the district, the breed.
  for(const r of records.filter(r=>r.kind==='ped')){
    const n=readPedName(r.id)
    if(!n.group)continue
    r.group=n.group
    if(n.gender&&!r.gender)r.gender=n.gender
    if(n.gender&&!n.animal)r.tags.push(n.gender)
    if(n.animal)r.animal=true
    if(n.group==='story')r.isStory=true
    if(n.area)r.district=n.area
    if(n.wealth)r.wealth=n.wealth
    if(n.age&&!r.ageGroup)r.age=n.age
    if(n.name)r.aliases.push(n.name)
    r.tags=[...new Set([...r.tags.filter(Boolean),...n.tags])]
    r.aliases=[...new Set([...r.aliases,...r.tags])].filter(a=>a!==r.name)
  }
  // Weapons and clothing: the game's own item catalog has them, under the item ids the engine's calls take.
  const catalog=await viData('items',problems)
  const id32=s=>'0x'+String(s).replace(/^0x/i,'').toUpperCase().padStart(8,'0')
  const weapons=new Map((await dump('weapons')).map(w=>[w.HexHash,w]))
  // Inventory ids and dump hashes are different namespaces. A unique matching
  // name supports a group hint only, never substitution of the inventory hash.
  const compact=s=>norm(s).replaceAll(' ','')
  const labels=new Map()
  for(const d of weapons.values()){
    if(!d.Name?.startsWith('weapon_')||!d.Group)continue
    const label=d.Name.split('_').slice(2).join('')
    if(label.length>=3)labels.set(label,labels.has(label)?null:d)
  }
  for(const it of catalog?.items??[]){
    const name=it.displayName||it.name
    if(!name)continue
    if(it.category==='weapon'){
      const id=id32(it.id)
      const r=record('weapon',id,name,it.weaponClass||it.subtype||'weapon','vi-data/items.json')
      r.hash=id
      const d=weapons.get(id)
      if(d){r.sources.push('DurtyFree/weapons.json');r.group=d.Group;r.aliases.push(d.Name)}
      enrich(r,wiki)
      if(!d){
        const match=[name,r.wikiTitle,r.type].map(v=>labels.get(compact(v))).find(Boolean)
        if(match){
          r.sources.push('DurtyFree/weapons.json')
          r.group=match.Group
          r.groupMatch={method:'name',label:match.Name}
          r.tags.push(norm(match.Group.replace(/^group_/,'')))
          r.aliases.push(match.Name)
        }
      }
    }else if(it.category==='clothing'||it.category==='cosmetic'){
      const r=record('clothing',id32(it.id),name,it.category,'vi-data/items.json')
      r.hash=r.id
      // Hat, dress, watch, tattoo...: what the piece is, where that comes from and how sure it is.
      const c=classify(it)
      if(c){
        Object.assign(r,{class:c.class,type:c.type,for:c.for,colourName:c.colours[0],gameCategory:c.gameCategory,classFrom:c.from,classSure:c.sure})
        r.tags.push(...wordsOf(c));r.aliases.push(...wordsOf(c))
      }else problems.push('clothing '+r.id+' '+name+': category '+it.subcategoryHash+' has no class')
    }
  }
  // Scenarios the game's files name or group: what a ped can be told to do by hash.
  try{
    const sd=JSON.parse(read('raw/vi-data/scenarios.json'))
    for(const sc of sd.scenarios||[]){
      if(!sc.hash||!sc.group)continue
      const label=sc.name_resolved&&sc.name?sc.name:`${sc.group} (${sc.hash})`
      const r=record('animation',sc.hash,label,sc.group,'vi-data/scenarios.json')
      r.hash=sc.hash
      r.scenarioGroup=sc.group
      r.scenarioType=sc.type
      if(sc.prop)r.prop=sc.prop
      if(Array.isArray(sc.flags)&&sc.flags.length)r.flags=sc.flags
      r.tags.push(sc.group,sc.type)
    }
  }catch{}
  // Import blip styles & named icon linkages from vi-data/blips.json
  try{
    const bd=JSON.parse(read('raw/vi-data/blips.json'))
    for(const b of bd.blips||[]){
      if(!b.named&&!b.displayName)continue
      const r=record('blip',b.name||b.hash,b.displayName||b.name||b.hash,b.category||'blip','vi-data/blips.json')
      r.hash=b.hash
      r.color=b.color
      r.kindType=b.kind
      r.tags.push(b.kind,b.color)
    }
    for(const l of bd.linkages||[]){
      if(!l.named)continue
      const r=record('blip',l.name,l.name,'icon','vi-data/blips.json')
      r.hash=l.hash
      r.kindType='icon'
      r.tags.push('icon',l.txd||'blips')
    }
  }catch{}
  // Dictionary names are evidence of assets only. Keep them separate from playable scenarios.
  fs.writeFileSync(path('data/dicts.json'),JSON.stringify(await dump('animDicts')))
  const vehicles=records.filter(r=>r.kind==='vehicle')
  // Police cars and taxis are versions of ordinary models: found by those words, and spawn.vehicle() takes the name.
  for(const v of vehicleVersions()){
    const r=vehicles.find(r=>r.model===v.model)
    if(!r)continue
    r.versions=[...(r.versions||[]),v.name]
    r.aliases.push(...versionAliases(v).filter(a=>!r.aliases.includes(a)))
  }
  // An optional local file of measurements made in the running game. Match the exact model and build.
  if(fs.existsSync(path('raw/observations.json'))){
    const models=new Map(vehicles.map(r=>[r.model,r]))
    const db=fs.readdirSync(path('../../upstream/vicehook/data/')).find(f=>/^natives-\d+\.json$/.test(f))
    const build=db?.match(/\d+/)[0]
    for(const obs of JSON.parse(read('raw/observations.json'))){
      const r=models.get(obs.model)
      if(!r||String(obs.build)!==build)continue
      for(const field of ['topSpeedKmh','seats','seatSlots','lengthM','widthM','heightM','massKg']){
        if(Number.isFinite(obs[field])&&obs[field]>0){
          r[field]=obs[field]
          if(field==='seats')r.seatSource='observations.json'
          ;(r.observed??=[]).push(field)
        }
      }
      if(r.observed){r.sources.push('observations.json');r.measured=obs.method||'measured in the running game'}
    }
  }
  // The game's own definitions (handling, performance, catalog, interiors, areas, places, radio, weather) over all of it.
  const game=await applyGameData(records,problems)
  for(const r of records.filter(r=>r.kind==='place'))enrich(r,wiki)
  // Entrances, floors and materials, from the asset files tools/data/extract-assets.mjs read out of the game.
  game.counts.assets=applyAssets(records,problems)
  console.log('assets',JSON.stringify(game.counts.assets))
  // Where buildings and props stand (data/instances.bin, read on demand), rooms with names and centres, and the
  // runways, cranes, piers and bridges the placements make up.
  // The runways as places to start from and land on, with the way they run.
  for(const r of RUNWAYS)records.push({kind:'place',id:r.id,name:r.name,category:'runway',tags:['runway','airstrip','landing strip','airport','airfield','take off','land a plane'],aliases:[r.id],sources:['measured in the running game'],pos:r.from,x:r.from[0],y:r.from[1],z:r.from[2],coords:r.from,heading:r.heading,lengthM:r.lengthM,end:r.to,posKind:'the middle of the paving at the end planes start from and come in over; heading is the way they go',measured:'from straight above and on the ground'})
  game.counts.instances=applyInstances(records,problems)
  // Where one really can stand and walk away from, as the running game showed it, over the points of the files.
  game.counts.arrivals=applyArrivals(records,problems)
  console.log('arrivals',JSON.stringify(game.counts.arrivals))
  console.log('instances',JSON.stringify(game.counts.instances))
  game.counts.bones=applyBones(records,problems)
  console.log('bones',JSON.stringify(game.counts.bones))
  for(const k of ['vehicle','ped','weapon','clothing','place','animation'])console.log(k,records.filter(r=>r.kind===k).length,'wiki',records.filter(r=>r.kind===k&&r.wikiTitle).length)
  console.log('seats',vehicles.filter(r=>r.seats).length)
  console.log('game data',game)
  if(!vehicles.some(r=>r.topSpeedKmh))problems.push('No top speeds in the sources: vehicle rankings by speed ask the running game.')
  // The model records (props and map pieces, two thirds of the bytes) go to a file of their own: readers that want
  // vehicles, peds and weapons (mcp/gamefiles.mjs) parse only facts.json; index.mjs reads both.
  const MODEL=new Set(['object','building'])
  fs.writeFileSync(path('data/facts-models.json'),JSON.stringify({records:records.filter(r=>MODEL.has(r.kind))}))
  fs.writeFileSync(path('data/facts.json'),JSON.stringify({records:records.filter(r=>!MODEL.has(r.kind)),problems,meta:{gameData:game,built:new Date().toISOString(),models:'data/facts-models.json'}}))
}
