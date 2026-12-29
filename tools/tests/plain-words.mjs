// Plain queries and what a good answer to them holds: [words, pattern of a name that has to be among the first five].
// Written from what the natives and the shop's clothing are called, in the words somebody uses who does not know that.
export const NATIVES = [
  ['anim duration', /ANIM.*(TIME|DURATION|LENGTH)|DURATION.*ANIM/], ['timecycle modifier brighter exposure', /TIMECYCLE|EXPOSURE/], ['spawn point light', /LIGHT/],
  ['spawn a car', /CREATE.*VEHICLE/], ['delete vehicle', /DELETE_VEHICLE/], ['car horn', /HORN/], ['honk', /HORN/], ['flat tyre', /TYRE_BURST/], ['puncture tire', /TYRE.*BURST|BURST.*TYRE/],
  ['unlock car door', /DOOR.*LOCK/], ['open the trunk', /DOOR.*OPEN|OPEN.*DOOR/], ['licence plate', /PLATE/], ['repair car', /FIXED|REPAIR/], ['convertible roof', /CONVERTIBLE/], ['blinker', /INDICATOR/],
  ['number of seats', /NUMBER_OF_SEATS/], ['nitro boost', /NITROUS/], ['wash the car', /DIRT|WASH/], ['teleport player', /TELEPORT|COORDS/], ['godmode', /INVINCIBLE|PROOF/], ['make invisible', /VISIBLE|ALPHA/],
  ['rotate entity', /ROTATION|HEADING|QUATERNION/], ['glue object to car', /ATTACH/], ['raycast', /SHAPE_TEST/], ['line of sight', /LOS|SIGHT|SEE/], ['slow motion', /TIME_SCALE|SLOW/], ['rain', /RAIN/], ['lightning', /LIGHTNING/],
  ['wind speed', /WIND_SPEED/], ['set time to midnight', /CLOCK/], ['fade to black', /FADE/], ['camera zoom', /FOV|ZOOM/], ['cam shake', /SHAKE.*CAM|CAM.*SHAKE/], ['earthquake', /SHAKE/], ['first person view', /FIRST_PERSON/],
  ['map marker', /BLIP|MARKER/], ['gps destination', /WAYPOINT|GPS/], ['wanted stars', /WANTED/], ['stop police chasing', /POLICE|WANTED|LAW|DISPATCH|CHASE/], ['hands up', /HANDS_UP/], ['handcuff', /CUFF/],
  ['walk around', /WANDER/], ['sit on bench', /SCENARIO|SIT/], ['fly helicopter', /HELI/], ['skydive', /SKY_DIVE|PARACHUTE/], ['stop what they are doing', /CLEAR_PED_TASKS|TASK/], ['bullets in magazine', /AMMO/], ['disarm', /REMOVE.*WEAPON|WEAPON.*REMOVE/],
  ['explode', /EXPLO/], ['extinguish fire', /STOP.*FIRE/], ['blood on clothes', /BLOOD/], ['drunk', /DRUNK/], ['fall over ragdoll', /RAGDOLL/], ['bring back to life', /RESURRECT|REVIVE/], ['traffic amount', /DENSITY|POPULATION/],
  ['controller vibration', /SHAKE/], ['key pressed', /PRESSED/], ['ground height', /GROUND|FLOOR|HEIGHT/], ['ocean waves', /WAVE|WATER/], ['smoke effect', /PARTICLE|PTFX/], ['play a song', /MUSIC|RADIO|SONG/], ['make someone talk', /SPEECH|CONVERSATION/],
];
// [words, pattern of the class or type, or of the name, of every one of the first three]
export const CLOTHES = [
  ['hoodie', /^hoodie/], ['cap', /cap/i], ['snapback', /cap/i], ['trainers', /trainers/], ['sneakers', /trainers/], ['running shoes', /trainers|shoes/], ['coat', /^jacket/], ['overcoat', /^jacket/], ['suit jacket', /blazer/], ['wellies', /boots/],
  ['tee', /t-shirt/], ['tee shirt', /t-shirt/], ['vest top', /tank top/], ['sweatpants', /joggers/], ['tracksuit bottoms', /joggers/], ['denims', /jeans/], ['shades', /^glasses/], ['specs', /^glasses/], ['stilettos', /high heels/], ['thongs shoes', /flip|slides|sandals/],
  ['bobble hat', /beanie/], ['woolly hat', /beanie/], ['sun hat', /sun hat/], ['stetson', /cowboy hat/], ['balaclava', /ski mask/], ['jumper', /^sweater/], ['swimming trunks', /swim shorts/], ['swimmers', /swim/], ['onesie', /onesie|jumpsuit/], ['crash helmet', /^helmet/],
  ['scarf', /headscarf|neck gaiter|bandana/], ['earbuds', /earbuds/], ['earrings', /earrings/], ['wrist watch', /^watch/], ['lipstick', /make-up/], ['wig', /^hair/],
];
// Not sold by any shop of the game: an answer says so, and gives nothing as if it were one.
export const NOT_SOLD = ['necktie', 'tie', 'red tie', 'bow tie', 'cravat'];
