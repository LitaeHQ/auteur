// What each call that may change something does with each of its options: the decisions of tools/data/audit-setters.mjs that no
// code can make. Everything else on docs/readback.md is worked out from the language itself.
//
// One line per decision: `call | CLASS options : reason`. `$` is the call itself, with what it takes before its options.
//   G  a setting with a getter: a row of mcp/lang/modules/setters.mjs has to prove it, and names the getter
//   N  a setting without a getter: the reason says what was looked for
//   A  an action, or how, how long or on whom one is done: the check that shows its effect is looked up by the audit
//   O  one-way: it cannot be undone, so no row can put it back; the reason says so, and a check of its own shows it
//   R  changes nothing: it reads, chooses, limits or waits
// The audit fails on an option without a line, on a line for an option that does not exist, and on a G without a row.
export const DECISIONS = `
log check | R $ : writes to the answer of the script, not to the game
shot | A $ focus distance height angleDeg fov cutSettleMs : a camera of its own for one picture, given back
shot | R maxWidth overlay fresh format quality save attach frames hdr shows verdict : how the picture is taken and kept
me.teleport | G $
me.teleport | A layer near spotM way exact air watchMs holdMs rollback minRoom : how a place to stand is chosen and the landing watched
me.goto | A $ arrive within with vehicle exact : a teleport to a place, with who and what comes along; the place is me.teleport's row
me.give Ped.give | A $ equip fillAmmo count fit : a gun handed over once; the call reads carried, in the hand and the rounds back
me.heal | O $ : what hurt them is gone; nobody gives the wounds back
me.enter me.leave Ped.getIn Ped.getOut | A $ : gets in or out once; the seat is the row of Vehicle.put
Ped.getIn | A seat pace seconds : how someone gets in
Ped.getOut | R seconds : how long it is waited for
me.become | A $ : the player becomes somebody else, and back with null; read from PLAYER_PED_ID
me.switchTo | A $ keepPosition : the player becomes somebody else, and back by the same call
me.press | A $ seconds amount control : a button held for a moment
Entity Ped Vehicle looks hooks mem native | R $ : the name of a group of calls; each has a line of its own
+Entity.materials | R $ params textures onlyNamed : reads; at most it asks the game to load the model it reads from
Entity.exists Entity.pos Entity.heading Entity.speed Entity.model Entity.health Entity.info Entity.inspect Entity.resolve Entity.attachments Ped.probe Entity.distance | R $ : reads
Entity.spot | R $ : reads
me.lookingAt | R $ kind maxM wideDeg : reads
Entity.spot | R ahead right up heading : which place is worked out
world.spot | R $ heading toward ahead right up : which place is worked out
Entity.name | G $
+Entity.tag +Entity.untag | G $
Entity.setPos | G $ heading
Entity.setPos | A pitch roll rot hold : tilts it as entity.turn does, which reads its rotation back
Entity.setPos | A exact : whether the height is taken as given or the floor is looked for
Entity.move Entity.setHeading Entity.face Ped.face Entity.setHealth Entity.freeze Entity.invincible Entity.detach | G $
Entity.attachTo | G $ offset rot rotDeg bone rotRad
Entity.attachTo | A rotOrder : in which order the three turns of rot are taken; what comes out is read as rot
Entity.attachTo | N collision softPinning fixedRot : the native takes them; GET_ENTITY_COLLISION_DISABLED, a ray through it, GET_ENTITY_ATTACHED_TO and entity.attachments() read the same with and without (see below)
Entity.delete | O $ force : gone for good; the call reads three frames later whether it still exists
Ped.looks Ped.body Ped.scenarioState Ped.metaped Ped.vehicle Ped.seat Ped.isPlayer | R $ : reads
Ped.wearLook looks.wear looks.copy looks.put | A $ : a whole look put on; metaped.components is compared before and after
Ped.hold | G $ freeze resistKnockdown
Ped.hold | R waitMs : how long it is waited for
Ped.release Ped.setBody | G $
Ped.setBody | G control
Ped.scenario anim.scenario | A $ : begins something to do; whether they are in it is read
Ped.behavior | G ability movement range targetLoss
Ped.behavior | R $ : without a setting it changes nothing
Ped.strip | G $ categories stayUndressed
Ped.equip metaped.equip metaped.remove | G $
Ped.drive | A $ to speedKmh style : a drive begun; that the vehicle moves is read
Ped.fly | A $ to circle follow land heightM radiusM behindM speedKmh altitude liftIfGrounded : a flight begun; the place is read
Ped.fly | R wait seconds : how long it is waited for
Ped.stopDriving Ped.stop | A $ : ends what they do; that they stand still is read
Ped.stop | A immediate : how at once
Ped.stop | R waitMs : how long it is waited for
Vehicle.seats Vehicle.occupants Vehicle.driver Vehicle.type Vehicle.topSpeed Vehicle.facts | R $ : reads
Vehicle.put Vehicle.engine | G $
Vehicle.repair | O $ : the damage is gone; the engine's and the body's health are read before and after
entity | R $ : finds something again
spawn.vehicle | A $ inside keepPrevious at heading pitch roll rot hold : makes one; place, how it is turned and seat are read
spawn.ped | A $ at heading pitch roll rot facing hold tags : makes someone
spawn.peds | A $ formation spacing cols at heading pitch roll rot facing hold name tags count : makes several
spawn.bodyguard | A $ type weapons toughness model at count : makes someone who guards the player
me.toEdge | A $ toward backM : moves the player to the edge of what they stand on, read back
Group.act | A $ facing seconds : the clip is read back on everybody, and for sitting and lying the height of the head
cam.lookOut | A $ seconds sweepDeg heading pitchDeg pictures fov : the camera pans and its place is read back
cam.behind | A $ show distanceM turn fov : the camera is made there and the person is projected into the picture
film.passBy | A $ vehicle of seconds speedKmh otherSide reverse distanceM keep fps maxWidth : films one pass, the pass and the file read back
film.walk | A $ of seconds pace from distanceM heading fps maxWidth : films one walk, the way gone and the file read back
spawn.model | A $ kind at heading facing pitch roll rot hold : makes a thing
spawn.models | A $ count shape around radiusM spacing at heading pitch roll freeze change : makes several
metaped.strip | G $ categories stayUndressed
metaped.restore | G $
looks.list looks.query looks.find looks.save looks.worn | R $ : reads
looks.query | R has lacks where limit : what is looked for
looks.find | R has lacks query where limit : what is looked for
looks.takeOff | A $ : one piece off, looks.worn says it
cam.acquire | A $ owner : takes the camera for this script; cam.release gives it back
cam.lookAt | G $ +distance +height +angleDeg +fov
cam.closeup cam.frame | A $ : points the camera and reads what is in the picture
cam.set | G $ +pos +target +rot +fov +roll
cam.set | A +frame : also works out where the target is in the picture
cam.release cam.view | G $
cam.focus | A $ aperture : nothing says it back; the check sees it in the picture
cam.status | R $ : reads
anim.resolve | R actor : for whom it is looked up
scripts.callers | R id : which function is meant
anim.resolve +anim.scenarios anim.state anim.playing | R $ : reads
anim.usePoint | A $ : sends someone to a spot of the game
anim.dictionary | A $ : loads or lets go a set of clips; HAS_ANIM_DICT_LOADED says it
anim.play | A $ durationMs blendIn blendOut rate phase flags filter : one clip; that it plays, and how far it is, is read
anim.stop anim.stopLayer | A $ : ends one clip
anim.scene.play | A $ roles vars origin at flags release beats reset : a scene with its cast; its phase is read
anim.scene.play | R wait read checkCast timeoutMs : what is waited for and read
anim.scene.create | A $ flags : makes a scene that does not run yet
anim.scene.describe anim.composed Assembly.inspect | R $ : reads
scripts.threads scripts.describe scripts.status scripts.callers | R $ limit : reads
scripts.stop | A force : also one that Auteur did not start
scripts.start scripts.stop | A $ : a script of the game begins or ends; its thread is read
hooks.watch | A $ for name inspectObjects all : listens for a while; the game itself stays as it is
hooks.read hooks.events hooks.top hooks.list hooks.methods hooks.status | R $ name native scriptHash since limit max ms script method source : reads
hooks.override | A $ mode value valueType : answers for a native while it is on; the engine says whether it can
hooks.stop hooks.clear | A $ force : ends listening
mem.module mem.base mem.read mem.deref mem.scan | R $ count limit from size finalType : reads
mem.write | G $
mem.write | R type confirm allowCode : how the value is written, and that it is meant
world.scan world.vehicles world.peds world.pools world.footing world.ropes world.activity world.survey world.select world.changes world.surfaces world.raycast world.interior world.listBlips world.ground world.path world.lookValue | R $ * : reads
world.lightning | O $ : one bolt, over at once; what it did to a person is in the answer
world.explode | O $ type size audible : an explosion, over within a second; IS_EXPLOSION_IN_SPHERE sees it while it lasts
world.clear | O $ radius kinds center keepMine keep : what it takes away is gone; the count before and after is read
world.bullet | O $ damage weapon by : one shot; the health it costs is read
world.population | G people scenarioPeople traffic parked
world.population | A $ seconds : how long it is held; null ends it
world.fire | G $
world.fire | A flames spread : how it burns
world.fire | R wait : whether it is waited for
world.extinguish world.slowMotion | G $
world.brawl | A $ radius max peds : sends people at each other; IS_PED_IN_COMBAT says it
world.look | G $ variable
world.look | N strength : GET_TIMECYCLE_MODIFIER_INDEX names the look and no native its strength (SET_TIMECYCLE_MODIFIER_STRENGTH has no counterpart among the build's natives); the strength shows in the picture only
world.field | G +value
world.field | R $ : without a value it reads
world.rope | A $ lengthM look thicknessM pulls : makes a rope; what it holds is read
world.staff | A $ people doing count radius warp : sends people to spots of the game
world.sides | G $ feeling
world.sides | A red blue player fight : who is on which side, and whether they begin
game.adapt | R $ again retry exe prepare : gives the addon its addresses in a new build; nothing of the game's own changes, and game.build says what is on
game.clock | R $ : without a time it reads; with one it is game.setClock
game.setClock | G $ +minutes
game.notify | N $ : no native says which message is up; hud.objective is read back
game.hud | A $ for x y size name values : text drawn by a job of the addon
game.every | G $ name
game.every | A for until while onStop keep : how long and how it ends
game.every | A stay replace : it goes on without the agent, or takes the place of one with its name; the checks of routines.mjs and tools/check/check-resident.mjs show it
game.job game.jobs +game.paused | R $ : reads
game.stopJob | G $
game.resume | A $ choose : ends a pause; game.paused says it
game.resume | R seconds : how long it tries
game.dialogs | G auto afterMs closeMenuAfter saveWait
game.dialogs | A show : puts a dialog of its own up; game.paused reads it
game.dialogs | R $ : without a setting it reads
game.pause | A $ seconds freeze : a pause that ends by itself; game.paused and the game's clock say it
game.lightStudy | A $ region targetLuma settleMs take : a series of pictures under several skies, put back afterwards
game.weather | G $ transitionS freeze
game.restore | A $ only : puts clock, weather, place, health and stars back in one go; each has a row of its own
native.NAME native.call native.batch | A $ read ret unsafe : a raw native answers what the game answers and promises nothing
native.list native.info | R $ of : reads
facts.find | R $ kind kinds limit game relax : the knowledge base, not the game
facts.query facts.count facts.vehicles facts.weapons facts.places facts.peds | R $ where sort select limit group near within query explain measure by : the knowledge base, not the game
anim.pair | A $ spacingM durationMs place hold tries withinM bone picture : a clip for two; the distance of their hands is measured
anim.perform | A $ attempts durationMs checkMs : plays what the words say
anim.load | A $ seconds fps bones move path face base as clip instead : a clip of your own put in; that it is this version that plays is read from the holders of its memory
anim.load | R save : also writes it as a file on this PC
anim.compose | A $ who with steps hands say over face at heading ground as : makes one clip of a whole performance and loads it; where hips, toes and hands are is measured when it plays
anim.compose | R save load : also writes it as a file on this PC, or only plans it
anim.unload | A $ all : takes clips of your own out; the dictionary is read afterwards
anim.sequence | A $ * : clips after each other
blocking.take | A $ tolM tolDeg : a rehearsal with a cast that is taken away again
capture.observe | R $ frames everyMs maxWidth maxAgeMs overlay region threshold inside ignoreMoving ignoreShading tint previous : takes pictures
Ped.condition | G drunk wet sweat marks clean limp
Ped.condition | R $ : without a setting it reads
Ped.walkStyle Ped.cuff Ped.crouch Ped.side Ped.mood | G $
Ped.knockOut Ped.wakeUp | G $
Ped.knockOut | A seconds : how long it lasts
Ped.ragdoll | A $ seconds up toward kmh : a fall; IS_PED_RAGDOLL says it
intent.expect intent.journal | R $ : reads, or notes how to go back
intent.correct | A $ journal budgetMs maxAttempts picture settleMs keepBest : asks other calls again until what was asked is measured
intent.undo intent.place | A $ : puts things where they were or should be, by the calls that have rows
cue.play | A $ at count seconds strength : a prepared effect made of other calls
cue.undo | A $ : takes back what a cue did
cue.playing cue.list | R $ : reads
Door.open | G share
Door.open | A $ away toward instant hold : which way, how fast, and whether it stays
Door.close Door.lock Door.unlock | G $
Door.release | A $ : the door is the game's again and shuts by itself
Door.close | A lock instant : how it shuts
Vehicle.handling | G mass grip speedCap turnCap brakeForce handbrakeForce steeringLock brakeBias tractionBias lowSpeedTractionLoss upshift wheelMass gearRatios estimatedTopSpeed
Vehicle.handling | R $ : without a value it reads
Vehicle.resetHandling | G $
Vehicle.pedals | A $ gas brake seconds : a pedal held for a while; the speed is read
Vehicle.horn | A $ seconds times : a horn sounded for a moment; nothing reads it back, a clip's sound shows it
Vehicle.horn | R wait : whether the call waits for the end
Vehicle.plate | O $ remake : the game takes a plate only in the first second of a vehicle, so an older one is made again with it; the text and the seats are read
Vehicle.sirenForTraffic | G $
Entity.field | G +value
Entity.field | R $ : without a value it reads
Ped.pose | G +rot +move +scale
Ped.pose | A $ bone early : which bone, and whether the animation or the skeleton alone is changed; pose.held reads which it is
Ped.unpose | G $
weapons.stats | G accuracy_spread recoil_accuracy_max recoil_error_time recoil_recovery_rate
weapons.stats | R $ : without a value it reads
weapons.resetStats | G $
Ped.magazine | G rounds total
Ped.magazine | R $ : without a value it reads
fx.play | A $ at on bone offset scale seconds every colour alpha rot : an effect in the air; that it runs is read
fx.stop | A $ now : ends an effect
lamp.on | A $ from distance brightness colour reach seconds stay : a light drawn in every frame until it is let go; lamp.list tells which are drawn, their light has no record in the game
lamp.set | A $ brightness colour reach seconds on : how that light is drawn from now on
lamp.off | A $ : ends a light
Ped.mood | A seconds body force : how long, with the body or without, and over which other mood
Ped.expression | A $ seconds over : a face pulled for a moment; the clip on the face is read
Ped.holdFace | A $ clip phase speed loop jaw eyelid brows smile eyes look rest fade time step : a face held until it is let go; the values the game makes the face of are read a frame later
Ped.faceBones | R $ : it reads
Ped.lips | A $ seconds jaw at speed loop sound strength : a mouth that follows a sound or values over time; the values the face is made of are read a frame later
Vehicle.paint | G $ layer exact
Vehicle.windowTint Vehicle.setColour Vehicle.fit Vehicle.removePart Vehicle.wheels Vehicle.restore Vehicle.dirt | G $
Vehicle.fit | G slot
Vehicle.fit | R any : whether a part of another kit may be tried
Vehicle.wheels | G colour
Vehicle.applyPreset | A $ : many parts in one go; the slots are read
Ped.shoot | A $ shots perSecond friends : shots; the rounds that went are read
Ped.aim | A $ seconds : aims for a while
hud.objective | R title : only a hint has one
hud.objective | A $ seconds : a text for some seconds; the game's own objective is read
hud.subtitle hud.hint hud.tip hud.toast | N $ title seconds : the game gives the text a number and no native says which text is up; the pictures of the check on texts show them
hud.clear | A $ : takes a text off
hud.ask | A $ seconds : a question; the answer is read
phone.message | A $ from name answers seconds quiet : a message on the phone, taken off by phone.clear() or when its seconds are over; phone.messages() reads it back
phone.message | R wait : how long an answer is waited for
phone.messages | R $ inside : reads
phone.contacts | R $ : reads
phone.clear | A $ : takes the messages of one's own off again; the call compares the phone with what it was before the first
phone.call | A $ from name lines voice subtitles answer hangUp : a call that rings and is over after its lines or phone.hangUp(); phone.call() reads how it stands
phone.call | R ring : how long an answer is waited for
phone.hangUp | A $ : ends the call; how it ended is read
phone.screen | A $ title text picture color background accent stay : drawn over the phone's screen while it is out, null takes it off; the answer says whether the phone's screen was seen to be drawn
hud.label | G $
hud.visible | A $ stay : the game's own signs away and back; the interface says whether
Ped.ammo Ped.items | R $ : reads
Ped.calm | G $ freeze
Ped.calm | A clearTasks : whether a flight that is under way is ended
journey.drive | A $ passenger speedKmh style radiusM settleMs timeoutMs stallMs everyMs : a drive with stops; each arrival is measured
law.setWanted | G $ hold
law.setWanted | A seconds remembered : how long, and whether the police forget the face
law.clear law.release law.ignorePlayer | G $
law.dispatch | A $ wait wanted : police come; how near is measured
law.patrol | A $ car officers siren from speedKmh wait : a police car sent on its way
law.officers | R $ : reads
Ped.fight Ped.flee | A $ : sends them at or away from somebody; that they do is read
Ped.arrest | N $ : the game begins no arrest on this build; both getters say so (see below)
anim.layer | A $ layer filter loop hold durationMs blendIn blendOut rate phase flags fields : a clip on a part of the body; that it plays is read
anim.layer | R checkMs confirm : how it is looked at
Ped.giveItem | O $ : the game's transaction only adds; the count before and after is read
Entity.setMaterial | R $ : without an option it changes nothing
Entity.setMaterial | G shader param value color colour texture replace tint
Entity.setMaterial | A slot : which of a person's materials a param is meant for, by number; what is set is read as param and value
Entity.setMaterial | A scope path : whether this one or every copy changes, and by which way
Entity.color | G $ : a colour on a thing, with its own texture kept
Entity.color | A keep from part shader : whether its texture stays, which of its colours changes, and which materials or clothes; the answer names each
Entity.restoreMaterials | G $
Entity.restoreMaterials | R param : which change is taken back
materials.restoreAll materials.undoPalette | A $ : takes back what the materials' calls did
mesh.spawn | A $ at heading pitch roll rot picture heightM up gloss collision name : makes a thing with a shape of its own
mesh.load | R $ picture heightM up gloss : reads a file
Ped.goTo Ped.goAway Ped.follow Ped.wander Ped.patrol | A $ pace withinM distanceM around radius pauseS loop from keepUp : a walk; the way they went is measured
Ped.goTo Ped.goAway Ped.follow | R wait seconds : how long it is waited for
Ped.hand | G $ hand
Ped.hand | A offset rot : how it lies in the hand
materials.palette | A $ controls apply : colours for several things in one go; each is read back
Ped.handsUp | A $ pose facing seconds : a posture; the hands are measured
Ped.cower | A $ from seconds : a posture
Ped.takeCover | A $ from behind radius pace seconds : runs behind something
Ped.takeCover | R wait : how long it is waited for
Ped.jump Ped.climb Ped.throw | A $ toward over seconds : done once; the height or the way is measured
Ped.carry Ped.putDown | A $ how walk lift into : lifts someone and puts them down; both are asked what they do
Vehicle.trunk | A $ : someone into the trunk and out again; the seat and the place are read
Entity.setPicture | G $
Entity.setPicture | A shader slot size fit : where and how the picture lies
picture.hang | A $ at heading pitch roll rot widthM shape fit : makes a canvas
place.fit place.align place.snap place.around place.on | A $ face align inset gap scale offset rot attach tolM parent spot heading pitch roll settle radius : works out a place and sets it by entity.setPos, attachTo and appearance, which have rows; the gap is measured
place.settle | A $ freeze : lets it fall and says what it rests on
place.settle | R timeoutMs : how long it is waited for
place.undo | A $ : puts things where they were
practical.plan | R $ at camera colour target control settleMs storyMode : works a lamp out and makes nothing
practical.take | A $ at camera colour target control storyMode settleMs : a lamp for a picture, taken away again
prefab.build | A $ root parts at heading pitch roll rot hold name shows : makes a thing of several
Vehicle.popTyres | A $ : each wheel is read back
spawn.onStreet | A $ count way aheadM of gapM : makes vehicles, and where each stands and how it is turned is read back
Entity.rot | R $ : reads how it is turned
Entity.turn | A $ pitch roll heading rot hold : how it is turned is read back from its rotation, and once a loose thing lies still
Ped.sitOn | A $ clip seconds : where the hips are is read back from the bones
me.putAway Ped.putAway | A $ hide : the hand and what shows on the body are read back
me.dropWeapon Ped.dropWeapon | A $ leave : what they carry is read back
me.invincible | A $ : whether the player can be damaged is read back
prefab.wall | A $ of toward widthM heightM aheadM at heading : makes a thing of several
prefab.ramp | A $ heightM widthM at heading aheadM of change : makes a thing of several
prefab.car | A $ body cabin base at heading pitch roll rot hold lengthM windows inside wheel name : makes a car of other things
Entity.appearance | G scale alpha resetAlpha visible collision frozen tint lights color
Entity.scale Entity.alpha Entity.resetAlpha Entity.visible Entity.collision Entity.tint Entity.lights | A $ : appearance() with this one setting; the value is that call's row
Entity.material | O $ : appearance({ material }), which no native takes off again
Entity.appearance | O material : no native takes a shader vector off again; it is read from the entity's list
Entity.appearance | R $ : without a setting it changes nothing
Vehicle.doors | G open close lock
Vehicle.doors | A instant : at once or as the door swings
Vehicle.doors | R $ : without a setting it reads
Vehicle.windows | G $
Vehicle.lights | G on indicators inside siren alarm
Vehicle.lights | R $ : without a setting it reads
Entity.push | A $ kmh direction toward up spin : a shove; the speed and the way are read
hud.mark | G $ icon scale
hud.unmark | G $
Rope.setLength | A $ seconds : winds the rope; no native says its length, so the distance of its two ends is measured
Rope.cut | O $ atM : a cut rope stays cut; _ROPE_IS_BROKEN says it
Rope.letGo Rope.delete | O $ : what hung on it is off; the attachment is read
Rope.read | R $ : reads
Vehicle.tow | A $ by lengthM lift : hangs one behind the other; the tie is read
Ped.doing | R $ : reads
Ped.usePoint | A $ warp : sends someone to a spot of the game
Entity.viewBox | G min max
Entity.viewBox | R $ : without a box it reads
spatial.regions spatial.inPicture | A $ confirm colour : changes a thing for the length of one picture and puts it back
spatial.regions spatial.inPicture | R lod scale threshold settleMs maxWidth boxOf : how it is measured
spatial.inShot | R $ occlusion camera : reads
Ped.speak | A $ variant voice target style : a line of the game; that they talk is read
stage.motionTake | A $ confirmClearStage : a rehearsal with things that are taken away again
story.addMoney | G $
story.addMoney | O to : what goes to the stash stays there; a check of its own reads all four accounts before and after
story.holdSaves | G $
story.holdSaves | A everyone keepStory : whose hold ends, and whether a changed story may be saved
story.flow story.start story.pass story.leave story.fail story.skip story.retry story.restart story.jump | O $ confirm seconds mission result : the story goes on and does not come back but by an old save; the mission that runs is read
mission.play mission.stop | A $ : people, cars and marks come and go again; a mission of five stages played to its end shows it, and one stopped half way
mission.play | A begin : at once, or once the player comes to its mark
mission.play | A stay : it is played on without the agent; tools/check/check-resident.mjs kills the server that made it and plays it to its end
routines.start | A $ stay with for undo replace : starts a script; what it does in the world is up to that script, and its check starts, lists and stops one
routines.stop | A $ keep : ends it and takes back what it made, or leaves that in the world
routines.again | A $ : starts what is on file; tools/tests/resident.test.mjs ends the program and starts it again
mission.answer | A $ : the answer to a choice, given in the player's place
story.pass/leave/fail/skip/retry/restart | R $ : six calls told in one entry; each has a line of its own
timeline.start controller.start | A $ duration tracks inputs params cues loop hold sheet restoreScene : moves things for a while; every frame is traced
timeline.status | R $ : reads
film.take | A $ seconds frames fps world camera spline actors time weather values sound cues final hud : plays a scene from one description and puts it back; the report has each event's own time, and where everybody and the camera stood in every frame
film.take | R from way out maxWidth format quality sheet attach settle maxSettle shows : which way it is filmed, which take its unchanged frames are from, and what is kept and shown
film.take | R shots name join music titles subtitles voice sounds size fit bars fadeIn fadeOut loudness megabits grade intended timeline again : which shots there are and how they are cut; the film is a file and is read back
film.rehearse | R shots name join music titles subtitles voice sounds size fit bars fadeIn fadeOut loudness megabits grade intended timeline : the cut of a film of several shots, which is only read here
film.rehearse | A $ seconds frames fps world camera spline actors time weather values sound cues hud : the same scene once, small, and put back
film.shoot | A $ seconds fps camera actors time values cues each spline world hud : sets each frame of a shot, reads it back in the game, and puts the scene back
film.shoot | R dryRun rehearse out resume settle format quality maxWidth video attach shows : what is checked, waited for, kept and shown
film.stop | A $ : ends the take that is being filmed; the scene is put back
+film.status | R $ : reads
+film.video | R $ fps out maxWidth megabits sound : reads, or makes a file of pictures that are there
film.cut | R $ clip color crop grade speech intended timeline seconds from to frames speed zoom focus name title titles subtitle subtitles join fit sounds music voice volume fps size loudness fadeIn fadeOut clips bars megabits attach out sheet dryRun : reads files and makes a new one; nothing of the game changes
cam.orbit cam.push cam.flyover cam.establish | A $ seconds radius height degrees direction startDeg bone lookHeight fov bob follow from to angleDeg ease lookAt arc elevationDeg sky drift distance : a moving shot; every frame is traced
cam.inspect | A $ angles elevationDeg fov aspect margin planOnly pictures : a camera from several sides, given back
Venue.start Venue.fill | A $ : sets people to work in a place
vision.take | A $ name seconds act perSecond maxWidth film dir hide quick : pictures for the judge; hidden people are shown again
vision.check | A $ cast seconds act perSecond attach dir : a verdict on the view; hidden people are shown again
vision.repair | A $ rounds attach : runs the repairs a verdict names, and looks again
vision.frame | A $ size side from close keep fov : a camera that shows them; where it stands is read back
vision.bring | A $ far : moves people and things to another place together, with the player and the camera; where they stand is read back
vision.settle | A $ : straight down onto what is under it; the gap is measured again
Ped.pointAt | A $ arm : an arm at something; how far off it is is read from the bones
Ped.say | A $ voice rate volume range wait face subtitle : says a sentence once
sound.play | A $ at on offset volume range loop stay : plays a file
sound.stop | A $ : ends a sound
sound.set | G volume at
sound.set | R $ : without a value it reads
sound.voices radio.now radio.stations | R $ : reads
sound.output | G own
sound.output | R $ : without a value it reads
radio.tune | G $
hud.title | A $ at bold color colour fade font italic name seconds shadow size type : words drawn for a while; the frames they were drawn in are counted
radio.volume | N $ : _SET_ENTITY_RADIO_VOLUME takes it and says only whether a radio plays; no native with a radio or volume in its name gives it back
me.ability Entity.gravity Vehicle.fuel | G $
Ped.endless | R $ : without options it reads
Ped.endless | G ammo magazine stamina
Ped.armour me.vision Vehicle.roof | G $
Vehicle.roof | A instant : at once or as the roof folds
world.wind | R $ : without options it reads; "normal" is the way back of its rows
world.wind | G atLeastKmh toward
world.water | R $ : without options it reads; "normal" is the way back
world.water | G levelM waves
game.daySpeed | R $ : without options it reads; "normal" is the way back
game.daySpeed | G dayMinutes stopped
game.save | O $ : an autosave replaces the one before it; the call reads whether the game took it up
wardrobe.wear wardrobe.takeOff | G $
wardrobe.wear wardrobe.takeOff | R category type colour name for ped : which piece is meant, and on whom
wardrobe.wear | A fit : whether the pieces are made to lie right on each other
wardrobe.fit | A $ : pieces get a copy of their shape or another version; the game's reading of the copy and what still shows are looked at
wardrobe.fit | R measure : whether it looks
wardrobe.wearing | R $ category : reads
wardrobe.undress wardrobe.dress wardrobe.restore | A $ : all clothes off or on again; the pieces are read
wardrobe.for | R $ : the same calls for somebody else
wardrobe.body | A $ control : ped.setBody for the player
+Group.hold +Group.release +Group.face +Group.freeze +Group.strip | G $
Group.hold | G +freeze +resistKnockdown
Group.strip | G +categories +stayUndressed
+Group.scenario +Group.delete | A $ * : the same as for one person, for each of them
+Assembly.show +Assembly.hide +Assembly.move | G $
+Assembly.move | A heading pitch roll rot hold : turns the root as entity.setPos does, which reads it back
+Assembly.set | G +scale +alpha +resetAlpha +hidden +visible +frozen +collision +tint +lights +offset +rot +rotDeg +bone +against +gap
+Assembly.set | O +material : as in entity.appearance
+Assembly.set | R $ : without a change it changes nothing
+Assembly.clone | A $ * : makes the same thing again
+Assembly.delete | O $ * : gone for good
+state.set +state.delete | G $
+metaped.policy | G stayUndressed
+metaped.policy | R $ : without an option it reads
+game.when | A $ * : calls that wait inside the game for something to happen
+game.stopRule | A $ : ends the waiting
+trace.start +trace.stop | A $ * : listens for a while; the game itself stays as it is
+picture.free +mesh.free | A $ : gives a place in memory back; the list says it
+scripts.call +scripts.release | A $ : a method of the game's own objects, which promises nothing
+scene.start +scene.stop | A $ * : a cast with its rules, and its end
scene.keep | R $ around : reads the scene into a file; nothing in the world changes
scene.back | A $ added : puts back what other calls set; each has a row of its own, and its check reads the whole scene again
`;
