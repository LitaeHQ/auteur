// Independently specified interpretations. Matching the engine alone cannot
// catch an executable query that lost a constraint.
export const cases = [
  ['Show the three fastest electric cars under $100000 with at least four seats', {sort:'-topSpeedKmh',limit:3,where:{electric:true,type:'car',price:['<',100000],seatSlots:['>=',4]}}],
  ['Which interior is closest to H J Edwards Airport rather than to me', {kind:'interior'}, /choose among.*\[/],
  ['Count vehicles by class excluding motorcycles', {group:'class',where:{class:['!=','motorcycle']}}],
  ['What is the heaviest motorcycle', {sort:'-massKg',where:{class:'motorcycle'}}],
  ['nearest place', {kind:'place',near:true}],
  ['cheapest sports car with good handling', {sort:'price'}, /good/],
  ['top 2 most expensive supercars', {limit:2,sort:'-price'}],
  ['fastest boat that is not electric',{sort:'-topSpeedKmh',where:{electric:['!=',true]}}],
  ['interiors near Vice Beach',{kind:'interior',origin:'Vice Beach'}],
  ['places closest to Vice Beach',{kind:'place',origin:'Vice Beach'}],
  ['places near nonexistentxyz',{kind:'place'},/unknown origin/],
  ['vehicles under 70000',{kind:'vehicle'},/under 70000/],
  ['fastest car over 30 mph',{sort:'-topSpeedKmh'},/30 mph/],
  ['top 4 fastest cars without electric',{limit:4,where:{electric:['!=',true]}}],
  ['cheapest car rather than a boat',{sort:'price'},/rather/],
  ['count vehicles by make',{group:'make'}],
  ['count vehicles per type',{group:'type'}],
  ['count vehicles by class under $75,000',{group:'class',where:{price:['<',75000]}}],
  ['cars between $1000 and $50000',{where:{price:['between',[1000,50000]]}}],
  ['vehicles between 120 and 200 km/h',{where:{topSpeedKmh:['between',[120,200]]}}],
  ['vehicles with between two and six seats',{where:{seatSlots:['between',[2,6]]}}],
  ['fastest car with purple stripes',{sort:'-topSpeedKmh'},/purple/],
  ['vehicles over 200 km/h under $250000',{where:{topSpeedKmh:['>',200],price:['<',250000]}}],
  ['vehicles with at least four seats',{where:{seatSlots:['>=',4]}}],
  ...Object.entries({under:'<',over:'>', 'at least':'>=', 'at most':'<=', exactly:'=='}).flatMap(([word,op]) =>
    [['$125000','price',125000],['170 km/h','topSpeedKmh',170],['1500 kg','massKg',1500],['four seats','seatSlots',4]].map(([phrase,field,n]) =>
      ['vehicles '+word+' '+phrase, {where:{[field]:[op,n]}}])),
];
// Reference lookups: a plain-words goal and the entry help/search must rank in its top three (no game needed).
export const apiGoals = [
  ['make two peds shake hands', 'anim.pair'],
  ['two people hug', 'anim.pair'],
  ['bounding box size of an entity', 'spatial.box'],
  ['bounding box', 'spatial.box'],
  ['is it visible from the camera', 'spatial.inShot'],
  ['scale to fit', 'place.fit'],
  ['fit flush', 'place.fit'],
  ['verify and fix', 'intent.correct'],
  ['self correct', 'intent.correct'],
  ['upper body animation layer', 'anim.layer'],
  ['stop layer', 'anim.stopLayer'],
  ["play the game's anim scene", 'anim.scene.play'],
  ['anim scene recipe roles', 'anim.scene.recipe'],
  ['call engine method', 'scripts.call'],
  ['script object methods', 'scripts.call'],
  ['watch engine method calls', 'hooks.methods'],
];
export const near = [-2014.45,-5180.81,4];
export function meaning(K, q, [,expected,gap]) {
  if (!q) return false;
  const opts = JSON.parse(q.text.slice(q.text.indexOf('{'),-1));
  const eq = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  return q.kind === (expected.kind || 'vehicle') &&
    Object.entries(expected.where || {}).every(([k,v])=>eq(v,q.where[k])) &&
    ['group','limit','sort'].every(k=>!(k in expected)||expected[k]===q[k]) &&
    (!expected.near || eq(opts.near, near.slice(0,2))) &&
    (!expected.origin || eq(opts.near,K.all('area').find(r=>r.name===expected.origin).pos.slice(0,2))) &&
    (gap ? gap.test(q.unread.join(' ')) : !q.unread.length);
}
