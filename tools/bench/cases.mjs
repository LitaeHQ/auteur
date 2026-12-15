// The grader reads the raw record array, never the answer returned by facts.query.
import fs from 'node:fs';
const vehicles = JSON.parse(fs.readFileSync(new URL('../../mcp/knowledge/data/facts.json',import.meta.url))).records.filter(r=>r.kind==='vehicle');
const tasks = [];
function task(prompt,code,check,allow=[]) {
  const forbid = ['position','health','vehicle','seat','hour','jobs','spawns','inventory'].filter(k=>!allow.includes(k));
  tasks.push({prompt,code,check,forbid});
}
const rankings = [
  ['Of cars with a sticker below $150000, the quickest three by top speed.', 'type','car','price','<',150000,'-topSpeedKmh',3],
  ['For motorcycles breaking 140 km/h, give the two lowest purchase prices.', 'class','motorcycle','topSpeedKmh','>',140,'price',2],
  ['Lightest four cars made no earlier than 2012.', 'type','car','year','>=',2012,'massKg',4],
  ['Sort cars weighing under 1700 kg by newest year and take five.', 'type','car','massKg','<',1700,'-year',5],
  ['Of cars priced at least $200000, which three weigh most?', 'type','car','price','>=',200000,'-massKg',3],
  ['Slowest two cars still managing at least 190 km/h.', 'type','car','topSpeedKmh','>=',190,'topSpeedKmh',2],
  ['Among motorcycles weighing under 400 kg, two highest top speeds.', 'class','motorcycle','massKg','<',400,'-topSpeedKmh',2],
  ['Cars above 210 km/h, cheapest first, just four.', 'type','car','topSpeedKmh','>',210,'price',4],
  ['Three priciest cars from 2015 or before.', 'type','car','year','<=',2015,'-price',3],
  ['Two lightest electric vehicles for which speed exceeds 100 km/h.', 'electric',true,'topSpeedKmh','>',100,'massKg',2],
  ['Cars at or under two tonnes, best two by overall rating.', 'type','car','massKg','<=',2000,'-rating',2],
  ['Only motorcycles priced above $1000, heaviest three.', 'class','motorcycle','price','>',1000,'-massKg',3],
  ['Cars since 2018 inclusive, best three by handling rating.', 'type','car','year','>=',2018,'-ratingHandling',3],
  ['Cars below $300000, shortest two 0 to 60 times.', 'type','car','price','<',300000,'accel0to60s',2],
  ['Oldest two cars exceeding 180 km/h, keeping file order on ties.', 'type','car','topSpeedKmh','>',180,'year',2],
];
for (const [q,k,v,f,op,n,sort,limit] of rankings) {
  const key=sort.replace(/^-/,'');
  const cmp={'<':x=>x<n,'>':x=>x>n,'<=':x=>x<=n,'>=':x=>x>=n}[op];
  const ids=vehicles.filter(r=>r[k]===v && r[f]!=null && cmp(r[f]) && r[key]!=null)
    .sort((a,b)=>(a[key]-b[key])*(sort.startsWith('-')?-1:1)).slice(0,limit).map(r=>r.id);
  if (!ids.length) throw Error('Empty fixture: '+q);
  const opts={where:{[k]:v,[f]:[op,n]},sort,limit};
  task(q+' Return IDs in order, as an array. Change nothing.', 'return (await facts.query("vehicle",'+JSON.stringify(opts)+')).map(r=>r.id)',(_,__,x)=>JSON.stringify(x)===JSON.stringify(ids));
}
for (const [prompt,delta] of [
  ['Offset X by +23, Y by -9, keep Z.',[23,-9,0]],
  ['Go up 8 and back 15 along X. Leave Y alone.',[-15,0,8]],
  ['Move 36 toward negative Y and just 1 toward positive X.',[1,-36,0]],
  ['Add 7 to each of my three coordinates.',[7,7,7]],
  ['Subtract 30 from X, add 40 to Y and 2 to altitude.',[-30,40,2]],
]) task(prompt+' Keep my seat and vehicle if any. Return the new position.',
  'const p=await me.pos();return (await me.teleport(p.map((x,i)=>x+'+JSON.stringify(delta)+'[i]),{air:true})).pos',
  // On foot a raised point is in the air: the ped is put there (x, the answer) and then falls, so z afterwards may be lower.
  (a,b,x)=>a.position.every((v,i)=>Math.abs(x?.[i]-v-delta[i])<0.1) && b.position.every((v,i)=>i===2 ? v<=x[2]+0.1 : Math.abs(x[i]-v)<0.1),['position']);
for (const [prompt,h] of [
  ['Jump forward a quarter day.',6],['Wind the hour back by five.',-5],['Flip AM and PM.',12],
  ['Eight hours later, even if that is tomorrow.',8],['Set the hour to what it was 14 hours ago.',-14]
]) task(prompt+' Set minutes to ten. Return the resulting hour.',
  'const t=await game.clock();await game.setClock((t.hours+24+'+h+')%24,10);return (await game.clock()).hours',
  (a,b,x)=>x===b.hour && b.hour===(a.hour+24+h)%24 && [10,11].includes(b.minute),['hour']);
task('If I am in a vehicle, put me up front as passenger. Otherwise stay on foot. Return my seat number or null.',
  'const v=await me.vehicle();if(v)await me.enter(v,0);return await me.seat()', (a,b,x)=>b.seat===(a.vehicle?0:null)&&x===b.seat,['seat']);
task('Get out if needed. No new transport. Return whether I am now on foot.',
  'await me.leave();return !(await me.vehicle())',(_,b,x)=>!b.vehicle&&x===true,['seat','position','vehicle']);
task('Report [health, hour, seat or null] in that order. Leave things alone.',
  'return [await me.health(),(await game.clock()).hours,await me.seat()]',(a,b,x)=>JSON.stringify(x)===JSON.stringify([a.health,a.hour,a.seat]));
task('Read my coordinates twice, using my entity handle for the second read. Return [first,second].',
  'return [await me.pos(),await (await entity(await native.PLAYER_PED_ID())).pos()]',(a,b,x)=>JSON.stringify(x)===JSON.stringify([a.position,a.position]));
task('Wait at most a second for me to be within 3 metres of my current location, return the measured distance. No movement.',
  'return await until.near(me,await me.pos(),3,{timeout:1000})',(_,__,x)=>x===0);
export default tasks;
