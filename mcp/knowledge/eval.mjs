import fs from 'node:fs'
import {API} from '../lang/api.mjs'
import * as K from './index.mjs'
const t=performance.now()
await K.ready()
console.log('ready',Math.round(performance.now()-t),'ms, RSS',Math.round(process.memoryUsage().rss/1048576),'MiB',K.status())
let pass=0,fail=0
function test(label,ok,details=''){
  ok?pass++:fail++
  console.log(ok?'PASS':'FAIL',label,'→',details)
}
for(const [q,kind,name] of [
  ['rpg','weapon','Hauners H-AT'],['give me an rpg','weapon','Hauners H-AT'],
  ['rocket launcher','weapon','Hauners H-AT'],['bazooka','weapon','Hauners H-AT'],
  ['grenade launcher','weapon','Deever Tech GLR40'],['tank','vehicle','Rhino Tank'],
  ['jet','vehicle','020'],['Vice Beach','area',/Vice Beach/],['H J Edwards Airport','place',/Edwards/],
  ['private jet','vehicle','Nimbus'],['020','vehicle','020'],['Arras Bullhead','weapon','Arras Bullhead'],
  ['god mode','example',/invincible/],['airliner','vehicle','020'],['walkable cabin','vehicle','020'],
  ['dirt bike','vehicle',/.+/],['superbike','vehicle',/.+/],
  ['seat','example',/passenger/],['saw','example',/cut-off/]
]){
  const hits=K.search(q,{limit:5}),first=hits[0]
  test(q,first?.kind===kind&&(typeof name==='string'?name===first.name:name.test(first.name))&&
      (q!=='airliner'||hits[1]?.name==='015A'&&hits.some(h=>h.kind==='wiki'&&h.name==='Jet'))&&
      (q!=='private jet'||hits[1]?.name==='Shamal'),hits.map(h=>h.name).join(' / '))
}
test('rocket excludes Crockett',!K.search('rocket',{limit:100,kinds:['ped']}).some(r=>/Crockett/.test(r.name)))
const bikes=K.all('vehicle',{class:'motorcycle'}),rated=K.all('vehicle',{class:'motorcycle',sort:'-topSpeedKmh'})
test('motorcycle speed coverage',bikes.length>0&&rated.length===bikes.filter(b=>b.topSpeedKmh>0).length&&rated.every((b,i)=>!i||rated[i-1].topSpeedKmh>=b.topSpeedKmh),rated.length?rated[0].name+' '+rated[0].topSpeedKmh+' km/h':'unavailable for all '+bikes.length+' motorcycles')
const jets=K.all('vehicle',{tag:'private jet'})
test('no Online-only seats',jets.length===2&&jets.every(v=>!v.seats||v.observed?.includes('seats')),jets.map(v=>v.wiki.capacity))
test('minimum seats',K.all('vehicle',{minSeats:2}).every(v=>v.seats>=2))
const site=K.all('place',{interior:true}).find(p=>p.coords)
test('place radius',site&&K.all('place',{near:site.coords,within:1,region:site.region})[0]?.distanceM===0,site?.name)
test('ped lookup',K.all('ped',{query:'mandy'}).some(p=>p.model==='cs_mandy'))
test('explosive filter',K.all('weapon',{type:'explosive'}).some(w=>w.name==='Hauners H-AT'),K.all('weapon',{type:'explosive'}).map(w=>w.name))
test('model lookup',K.get('vehicle','jet')?.wikiTitle==='Jet')
const jet=await K.wikiPage('020',{section:'Description'})
test('wiki alias and section',jet?.source==='mirror'&&jet.text.includes('accessible cabin'),jet?.url)
test('airliner location',(await K.wikiPage('Jet',{section:'Locations'}))?.text.includes('parked around Vice City International Airport'))
test('wiki FTS',(await K.wikiSearch('airliner interior')).some(p=>p.title==='Jet'))
test('story unlock',(await K.wikiPage('Meet the Heders'))?.infobox.unlocks.includes('Cut-Off Tool'))
for(const [q,match] of [
  ['put me in the passenger seat and let the plane fly itself',/\.drive\(/],
  ['give me an rpg',/Hauners/],['best motorcycle',/rating|km\/h/],['biggest private jet',/Shamal/],
  ['cut-off tool',/Meet the Heders/],['plane with a walkable interior',/Vice City International/],
  ['handshake animation',/Dictionary/],['what is Arras Bullhead',/speargun/],
  ['spawn a vehicle and teleport with it',/me.teleport/],
  ['undress',/metaped\.strip/],['dress',/wardrobe\.wear/],['body sliders',/setBody/],
  ['give all explosives',/me.give/],
  ['put a bodyguard in the driver seat',/car.put/],['find an airliner with a walkable cabin',/020/],
  ['how big is this building',/spatial\.box/],['fit a window to the wall',/place\.fit/],
  ['check it worked and fix it',/intent\.expect/],['undo that',/intent\.journal|place\.undo/],
  ['play an upper-body wave while walking',/anim\.layer/],['make two peds play a game scene together',/anim\.scene\.play/],
  ['how does the game set up this anim scene',/anim\.scene\.recipe/],['what is the game calling right now',/hooks\.methods/],
  ['call an engine method',/scripts\.call/],
  ['somethingxyz123',/No direct catalog/]
]){
  // An unclear goal also gets the names of all calls, at most 3,000 characters more.
  const {text}=K.orient(q), body=text.split('\nNot sure these are what is meant')[0]
  test('orient '+q,body.length<=2500&&text.length<=5500&&match.test(text),text.split('\n')[0].slice(0,95))
}
const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor
const methods=new Set(API.map(a=>a.name))
for(const file of fs.readdirSync(new URL('../guide/recipes/',import.meta.url)).filter(f=>f.endsWith('.json'))){
  const r=K.get('example',file.slice(0,-5))
  new AsyncFunction(r.use) // compile only, no game calls
  const unknown=r.api.filter(a=>!methods.has(a)&&!['me.vehicle','me.pos'].includes(a)&&!API.some(x=>x.sig.includes(a+'(')))
  test(file,!unknown.length,unknown.length?unknown:r.api.join(', '))
}
import { cases, near, meaning } from './goals.mjs'
for(const item of cases){
  const q=K.readGoal(item[0],{near})[0]
  test(item[0],meaning(K,q,item),[q?.text,q?.unread])
}
console.log({pass,fail})
if(fail)process.exitCode=1
