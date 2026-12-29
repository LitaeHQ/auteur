// Goals over every area of the language in plain words, each with the calls that would do it (any of them). Written on
// December 28 from the docs, the examples and what the reference promises, before the ranking was changed that day.
// Every third one is held back (HELD_BACK): measured and reported apart, never looked at while the ranking is changed.
// tools/tests/plain-goals.test.mjs measures them; tools/check/check-plain-goals.mjs prints each miss.
export const PLAIN = [
  // the player
  ['which part of town am I standing in', 'me.where|world.street'],
  ['hand me a shotgun with plenty of shells', 'me.give'],
  ['get me into the nearest parked car', 'me.enter'],
  ['let me continue as Jason', 'me.switchTo'],
  ['make my character sprint and then jump', 'me.press|Ped.jump|Ped.goTo'],
  ['what is the control for the horn called', 'controls.find'],
  // anything in the world
  ['lift the container ten metres into the air', 'Entity|Entity.attachTo|Entity.appearance'],
  ['make this statue half transparent', 'Entity.appearance|Entity.setMaterial'],
  ['shove the dumpster down the hill', 'Entity.push'],
  ['remember this number for the next script', 'state'],
  // people
  ['have the waiter walk over to the table', 'Ped.goTo'],
  ['the guard should keep walking between the gate and the shed', 'Ped.patrol'],
  ['make the old lady look scared', 'Ped.mood|Ped.expression|Ped.cower'],
  ['dress him in a black suit and a hat', 'wardrobe.wear|metaped|looks|wardrobe.find'],
  ['copy her outfit onto another person', 'looks.save|looks'],
  ['which animations are there for leaning against a wall', 'anim|anim.perform|facts.find'],
  ['play a waving clip only on the upper body', 'anim.layer'],
  ['two friends greet each other with a hug', 'anim.pair'],
  ['let the passenger climb out of the taxi', 'Ped.getIn'],
  ['put an umbrella in her hand', 'Ped.hand'],
  // vehicles
  ['give the truck more grip and stronger brakes', 'Vehicle.handling'],
  ['which spoilers and rims fit on this car', 'Vehicle.customs|Vehicle.parts|Vehicle.wheels'],
  ['open the bonnet and both front doors', 'Vehicle.doors'],
  ['switch on the hazard lights', 'Vehicle.lights'],
  ['have a chauffeur drive me past three places in order', 'journey.drive|journey.plan'],
  ['put on a hip hop station', 'radio.now|radio.tune'],
  ['pull the broken van with my pickup', 'Vehicle.tow|world.rope'],
  // making and placing
  ['spawn six people standing in a circle', 'spawn.peds'],
  ['place a bench facing the sea', 'spawn.model|prefab.build'],
  ['build a market stall from several props', 'prefab.build'],
  ['put my own 3d model from an obj file in the street', 'mesh.spawn|mesh.load'],
  ['put the crate exactly against the wall without a gap', 'place.fit|place.align|place.snap'],
  // the world
  ['list everything within fifty metres', 'world.scan|world.survey|world.pools'],
  ['how high is the ground at this spot', 'world.ground|world.surfaces'],
  ['is there anything between me and that car', 'world.raycast|spatial.inShot|world.cover'],
  ['lock the door of the bank', 'Door.lock|world.door'],
  ['fewer pedestrians on the pavement', 'world.population'],
  ['set off an explosion beside the tanker', 'world.explode'],
  ['how can I walk from here to the pier', 'world.path|journey.plan'],
  ['call three police cars to me', 'law.dispatch|law.patrol|law.setWanted'],
  ['police must not react to anything I do', 'law.ignorePlayer'],
  ['some steam rising from the manhole', 'fx.play|fx.list'],
  // screen, camera, pictures, video, sound
  ['give the whole picture a warm look with more contrast', 'world.look|cue.play'],
  ['fly the camera slowly along the beach', 'timeline|cam'],
  ['cut between two camera angles in time with the action', 'timeline|cam'],
  ['take a high quality photo of the skyline', 'shot|cam'],
  ['record twenty seconds of video with sound', 'capture.clip|capture.start'],
  ['put a caption at the bottom of the screen', 'hud.objective|game.hud'],
  ['blur the background behind her face', 'cam'],
  ['play my own mp3 from the speakers', 'sound.play'],
  ['go back to the normal game camera', 'cam|cam.view'],
  // the game itself
  ['stop the clock at eight in the evening', 'game.clock'],
  ['heavy fog in the morning', 'game.weather'],
  ['do something every time the player shoots', 'game.when|events.next|game.every'],
  ['how much money is in my wallet', 'story.status|story.addMoney'],
  ['which missions can I start now', 'story.missions'],
  ['start the mission with the boat', 'story.find|story.start'],
  ['bring me to chapter three', 'story.jump|story.find'],
  ['make a mission where I have to follow somebody without being seen', 'mission.play|mission.check'],
  ['find the native that shakes the gamepad', 'native.find|native'],
  ['how do the original scripts open a shop', 'scripts.source|scripts'],
  ['watch which functions the game calls right now', 'hooks|hooks.methods|trace'],
  ['change the recoil of the rifle', 'weapons.stats'],
  // what is known, and a script's own flow
  ['compare the five quickest boats', 'facts.query|facts.vehicles'],
  ['read the wiki article about the marina', 'wiki.search'],
  ['wait until the van reaches the bridge', 'until|cond'],
  ['confirm that the result is what I asked for', 'check|intent.expect'],
  // planning, review and supplied material
  ['plan the blocking for a scene with four actors', 'blocking.plan|blocking.solveMarks'],
  ['review a storyboard as an animated draft', 'animatic.render|playblast.sheet|poseStoryboard.plan|poseStoryboard.review'],
  ['plan a dolly zoom', 'dollyZoom.solve'],
  ['lay out the end credits as a rolling plan', 'creditRollBench.plan'],
  ['fit a colour grade from supplied reference frames', 'grade.fit|capture.matchTones'],
  ['plan the lamp positions for a night interior', 'lightPlot.plan|practical.plan|game.lightPlan'],
  ['check the continuity between two takes', 'continuity.analyse|continuity.watch'],
  ['sync supplied microphone audio to the reference track', 'waveSync.fit'],
];
export const HELD_BACK = PLAIN.filter((_, i) => i % 3 === 2);
export const LOOKED_AT = PLAIN.filter((_, i) => i % 3 !== 2);
