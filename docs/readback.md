# What is read back

Made by `node tools/data/audit-setters.mjs` from the language's own code, the decisions in `tools/data/setter-classes.mjs` and the rows of `mcp/lang/modules/setters.mjs`; do not edit it by hand.

The unit is one option of one call. 484 calls can change something in the game or belong to an entry that can; with their options they are 1712 units, and each has one class:

| Class | Units | What it means |
|---|---|---|
| setting with a getter | 235 | the game says the value back. 235 have a row below; 0 have none |
| setting without a getter | 19 | nothing on this build says it back; what was looked for is told |
| action | 967 | something is done once or for a while, or this says how, how long and on whom; a check shows the effect |
| one-way | 61 | it cannot be undone |
| changes nothing | 430 | it reads, chooses, limits or waits |

- 204 rows measure the settings in the game. Each asks for an impossible value first (refused, nothing changed), sets the value, reads it from a later request than the one that set it, asks for the impossible value again, puts the old value back and reads that too. 168 rows read by something else than the call that sets. 1 more is measured by a check of its own. The other 36 are read by the same call, asked again without a value: weaker. Some calls share a row: one sets and another puts back (metaped.remove and equip), and the impossible value is then tried on one of them.
- 37 of the settings with a getter lack a passing check on record.
- An action's check is the first one on record that passed in the game and passes that option to that call. It shows the call at work with the option, and is no proof that the option alone made the difference. 509 of 967 have none: they are named below.

## Settings with a getter

"Check" is the last run on record (mcp/data/verified-1794606036.json) of the check that runs the row, as it is written now.

| Call | Option | What it sets | Read by | Check |
|---|---|---|---|---|
| `me.teleport` |  | where the player is | GET_ENTITY_COORDS | readback, camera, map and player: passed 2026-12-29 |
| `Entity.name` |  | name it is found by | world.find({ name }) | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.tag` |  | tag it is found by | world.find({ tag }) | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.untag` |  | tag it is found by | world.find({ tag }) | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setPos` |  | place | GET_ENTITY_COORDS | readback, entities: passed 2026-12-29 |
| `Entity.setPos` | `heading` | heading | GET_ENTITY_HEADING | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.move` |  | heading | GET_ENTITY_HEADING | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setHeading` |  | heading | GET_ENTITY_HEADING | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.face` |  | heading | GET_ENTITY_HEADING | readback, entities: passed 2026-12-29 |
| `Ped.face` |  | which way someone looks | GET_ENTITY_HEADING | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setHealth` |  | health | GET_ENTITY_HEALTH | readback, entities: passed 2026-12-29 |
| `Entity.freeze` |  | frozen in place | _IS_ENTITY_FROZEN | readback, entities: passed 2026-12-29 |
| `Entity.invincible` |  | takes damage | GET_ENTITY_CAN_BE_DAMAGED | readback, entities: passed 2026-12-29 |
| `Entity.detach` |  | fixed to another entity | IS_ENTITY_ATTACHED_TO_ENTITY | readback, entities: passed 2026-12-29 |
| `Entity.attachTo` |  | fixed to another entity | IS_ENTITY_ATTACHED_TO_ENTITY | readback, entities: passed 2026-12-29 |
| `Entity.attachTo` | `offset` | where it hangs | GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.attachTo` | `rot` | how it is turned | GET_ENTITY_HEADING of both | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.attachTo` | `rotDeg` | how it is turned | GET_ENTITY_HEADING of both | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.attachTo` | `bone` | which bone it hangs on | measured: how far it is from the hand | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.attachTo` | `rotRad` | how it is turned | GET_ENTITY_HEADING of both | readback, places, ties and materials: passed 2026-12-29 |
| `Ped.hold` |  | keeps the task, cannot be knocked down | the game's record (entity.settings) | readback, people: passed 2026-12-29 |
| `Ped.hold` | `freeze` | frozen in place | _IS_ENTITY_FROZEN | readback, more of people: passed 2026-12-29 |
| `Ped.hold` | `resistKnockdown` | cannot be knocked down | the game's record (entity.settings) | readback, more of people: passed 2026-12-29 |
| `Ped.release` |  | keeps the task, cannot be knocked down | the game's record (entity.settings) | readback, people: passed 2026-12-29 |
| `Ped.setBody` |  | shape of the body | ped.body() | readback, more of people: passed 2026-12-29 |
| `Ped.setBody` | `control` | shape of the body | ped.body() | readback, more of people: passed 2026-12-29 |
| `Ped.behavior` | `ability` | how well they fight | the game's record (entity.settings) | readback, people: passed 2026-12-29 |
| `Ped.behavior` | `movement` | whether they advance | GET_PED_COMBAT_MOVEMENT | readback, people: passed 2026-12-29 |
| `Ped.behavior` | `range` | how close they fight | GET_PED_COMBAT_RANGE | readback, people: passed 2026-12-29 |
| `Ped.behavior` | `targetLoss` | what they do when they lose someone | the game's record (entity.settings) | readback, people: passed 2026-12-29 |
| `Ped.strip` |  | what they wear | metaped.components | readback, more of people: passed 2026-12-29 |
| `Ped.strip` | `categories` | one kind of clothes off | metaped.components | readback, more of people: passed 2026-12-29 |
| `Ped.strip` | `stayUndressed` | they stay undressed | metaped.policy without options | readback, more of people: passed 2026-12-29 |
| `Ped.equip` |  | one piece on again | metaped.components | readback, more of people: passed 2026-12-29 |
| `metaped.equip` |  | one piece off, and on again by metaped.equip | metaped.components | readback, more of people: passed 2026-12-29 |
| `metaped.remove` |  | one piece off, and on again by metaped.equip | metaped.components | readback, more of people: passed 2026-12-29 |
| `Vehicle.put` |  | who sits where | IS_PED_SITTING_IN_VEHICLE | readback, people: passed 2026-12-29 |
| `Vehicle.engine` |  | engine running | GET_IS_VEHICLE_ENGINE_RUNNING | readback, vehicles: passed 2026-12-29 |
| `metaped.strip` |  | what they wear | metaped.components | readback, more of people: passed 2026-12-29 |
| `metaped.strip` | `categories` | one kind of clothes off | metaped.components | readback, more of people: passed 2026-12-29 |
| `metaped.strip` | `stayUndressed` | they stay undressed | metaped.policy without options | readback, more of people: passed 2026-12-29 |
| `metaped.restore` |  | what they wear | metaped.components | readback, more of people: passed 2026-12-29 |
| `cam.lookAt` |  | where the camera stands | GET_FINAL_RENDERED_CAM_COORD | readback, camera, map and player: passed 2026-12-29 |
| `cam.lookAt` | `distance` | where the camera stands | GET_FINAL_RENDERED_CAM_COORD | readback, camera, map and player: passed 2026-12-29 |
| `cam.lookAt` | `height` | where the camera stands | GET_FINAL_RENDERED_CAM_COORD | readback, camera, map and player: passed 2026-12-29 |
| `cam.lookAt` | `angleDeg` | where the camera stands | GET_FINAL_RENDERED_CAM_COORD | readback, camera, map and player: passed 2026-12-29 |
| `cam.lookAt` | `fov` | field of view | GET_FINAL_RENDERED_CAM_FOV | readback, camera, map and player: passed 2026-12-29 |
| `cam.set` |  | where the camera stands | GET_FINAL_RENDERED_CAM_COORD | readback, camera, map and player: passed 2026-12-29 |
| `cam.set` | `pos` | where the camera stands | GET_FINAL_RENDERED_CAM_COORD | readback, camera, map and player: passed 2026-12-29 |
| `cam.set` | `target` | what it looks at | GET_FINAL_RENDERED_CAM_ROT | readback, camera, map and player: passed 2026-12-29 |
| `cam.set` | `rot` | how the camera is turned | GET_FINAL_RENDERED_CAM_ROT | readback, camera, map and player: passed 2026-12-29 |
| `cam.set` | `fov` | field of view | GET_FINAL_RENDERED_CAM_FOV | readback, screen and player: passed 2026-12-29 |
| `cam.set` | `roll` | how it leans | GET_FINAL_RENDERED_CAM_ROT | readback, camera, map and player: passed 2026-12-29 |
| `cam.release` |  | where the camera stands | GET_FINAL_RENDERED_CAM_COORD | readback, camera, map and player: passed 2026-12-29 |
| `cam.view` |  | first or third person | _IS_IN_FULL_FIRST_PERSON_MODE | readback, screen and player: passed 2026-12-29 |
| `mem.write` |  | a number in the game's memory (the icon of a mark) | mem.read, by way of the game's own list of marks | readback, more of the world: passed 2026-12-29 |
| `world.population` | `people` | how many people the streets get | the number itself in the game's memory | readback, world: FAILED 2026-12-29 |
| `world.population` | `scenarioPeople` | how much of it the streets get: scenarioPeople | the number itself in the game's memory | readback, more of the world: passed 2026-12-29 |
| `world.population` | `traffic` | how much of it the streets get: traffic | the number itself in the game's memory | readback, more of the world: passed 2026-12-29 |
| `world.population` | `parked` | how much of it the streets get: parked | the number itself in the game's memory | readback, more of the world: passed 2026-12-29 |
| `world.fire` |  | fires near a place | GET_NUMBER_OF_FIRES_IN_RANGE | readback, more of the world: passed 2026-12-29 |
| `world.extinguish` |  | fires near a place | GET_NUMBER_OF_FIRES_IN_RANGE | readback, more of the world: passed 2026-12-29 |
| `world.slowMotion` |  | speed of time | _GET_SCRIPT_TIME_SCALE | readback, world: FAILED 2026-12-29 |
| `world.look` |  | a look over the whole picture | GET_TIMECYCLE_MODIFIER_INDEX | readback, more of the world: passed 2026-12-29 |
| `world.look` | `variable` | one variable of the picture's look | world.lookValue | readback, world: FAILED 2026-12-29 |
| `world.field` | `value` | a field of the world | world.field(name) without a value | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `world.sides` |  | what two sides think of each other | GET_RELATIONSHIP_BETWEEN_PEDS | readback, more of people: passed 2026-12-29 |
| `world.sides` | `feeling` | what two sides think of each other | GET_RELATIONSHIP_BETWEEN_PEDS | readback, more of people: passed 2026-12-29 |
| `game.setClock` |  | time of day | GET_CLOCK_HOURS | readback, world: FAILED 2026-12-29 |
| `game.setClock` | `minutes` | minute of the day | GET_CLOCK_MINUTES | readback, more of the world: passed 2026-12-29 |
| `game.every` |  | work done over and over | game.job(name) | readback, more of the world: passed 2026-12-29 |
| `game.every` | `name` | work done over and over | game.job(name) | readback, more of the world: passed 2026-12-29 |
| `game.stopJob` |  | work done over and over | game.job(name) | readback, more of the world: passed 2026-12-29 |
| `game.dialogs` | `auto` | how dialogs and menus are answered | game.paused(): the policy as the addon follows it | readback, more of the world: passed 2026-12-29 |
| `game.dialogs` | `afterMs` | how dialogs and menus are answered | game.paused(): the policy as the addon follows it | readback, more of the world: passed 2026-12-29 |
| `game.dialogs` | `closeMenuAfter` | how dialogs and menus are answered | game.paused(): the policy as the addon follows it | readback, more of the world: passed 2026-12-29 |
| `game.dialogs` | `saveWait` | how dialogs and menus are answered | game.paused(): the policy as the addon follows it | readback, more of the world: passed 2026-12-29 |
| `game.weather` |  | weather | GET_PREV_WEATHER_TYPE_HASH_NAME | readback, world: FAILED 2026-12-29 |
| `game.weather` | `transitionS` | the weather it is turning to | GET_PREV_ and GET_NEXT_WEATHER_TYPE_HASH_NAME | readback, more of the world: passed 2026-12-29 |
| `game.weather` | `freeze` | the weather is held | the game's weather state (world.field("weather.frozen")) | readback, more of the world: passed 2026-12-29 |
| `Ped.condition` | `drunk` | drunk | _HOW_DRUNK_IS_PED | readback, people: passed 2026-12-29 |
| `Ped.condition` | `wet` | wet | _GET_PED_WETNESS_AMOUNT | readback, people: passed 2026-12-29 |
| `Ped.condition` | `sweat` | sweat | _GET_PED_SWEAT | readback, people: passed 2026-12-29 |
| `Ped.condition` | `marks` | blood on them | _IS_BLOODY | readback, more of people: passed 2026-12-29 |
| `Ped.condition` | `clean` | blood on them | _IS_BLOODY | readback, more of people: passed 2026-12-29 |
| `Ped.condition` | `limp` | they limp | ped.condition() without values | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Ped.walkStyle` |  | way of walking | ped.walkStyle() without a style | readback, asked again: passed 2026-12-29 |
| `Ped.cuff` |  | hands cuffed | IS_PED_CUFFED | readback, people: passed 2026-12-29 |
| `Ped.crouch` |  | crouching | measured: the head less than 1.35 m above the feet | readback, people: passed 2026-12-29 |
| `Ped.side` |  | whose side they are on | GET_PED_RELATIONSHIP_GROUP_HASH | readback, people: passed 2026-12-29 |
| `Ped.mood` |  | mood on the face | quiet.mood() without a mood | readback, asked again: passed 2026-12-29 |
| `Ped.knockOut` |  | unconscious | WAS_PED_KNOCKED_OUT | readback, people: passed 2026-12-29 |
| `Ped.wakeUp` |  | unconscious | WAS_PED_KNOCKED_OUT | readback, people: passed 2026-12-29 |
| `Door.open` | `share` | how far a door stands open | the game's record of the door (door.state()) | readback, doors: passed 2026-12-29 |
| `Door.close` |  | how far a door stands open | the game's record of the door (door.state()) | readback, doors: passed 2026-12-29 |
| `Door.lock` |  | a door is locked | the game's record of the door (door.state()) | readback, doors: passed 2026-12-29 |
| `Door.unlock` |  | a door is locked | the game's record of the door (door.state()) | readback, doors: passed 2026-12-29 |
| `Vehicle.handling` | `mass` | mass | _GET_ENTITY_MASS | readback, vehicles: passed 2026-12-29 |
| `Vehicle.handling` | `grip` | grip of the tyres | measured: how far the car rolls under a full brake, against its twin | dynamics: game: a car at half grip rolls on when it brakes, seconds after it was set, its twin stops as ever, and given back it stops like the twin: no run recorded |
| `Vehicle.handling` | `speedCap` | top speed | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `turnCap` | how fast it may turn | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `brakeForce` | force of the brakes | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `handbrakeForce` | force of the handbrake | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `steeringLock` | how far the wheels turn | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `brakeBias` | share of the braking at the front | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `tractionBias` | share of the drive at the front | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `lowSpeedTractionLoss` | wheelspin at the start | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `upshift` | when it shifts up | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `wheelMass` | mass of a wheel | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `gearRatios` | gear ratios | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.handling` | `estimatedTopSpeed` | top speed as drivers of the game estimate it | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.resetHandling` |  | top speed | the car's own memory (vehicle.handling() without values) | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.sirenForTraffic` |  | traffic gives way as to a siren | the game's list of such vehicles (entity.settings) | readback, vehicles: passed 2026-12-29 |
| `Entity.field` | `value` | a field of a vehicle | entity.field(name) without a value | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Ped.pose` | `rot` | a limb turned | measured: where the elbow is from the shoulder and the pelvis | readback, more of people: passed 2026-12-29 |
| `Ped.pose` | `move` | a limb moved | measured: where the elbow is from the shoulder and the pelvis | readback, more of people: passed 2026-12-29 |
| `Ped.pose` | `scale` | size of a limb | measured: where the elbow is from the shoulder and the pelvis | readback, more of people: passed 2026-12-29 |
| `Ped.unpose` |  | a limb turned | measured: where the elbow is from the shoulder and the pelvis | readback, more of people: passed 2026-12-29 |
| `weapons.stats` | `accuracy_spread` | how wide a gun shoots | weapons.stats(weapon) without values | readback, asked again: passed 2026-12-29 |
| `weapons.stats` | `recoil_accuracy_max` | how a gun recovers | weapons.stats(weapon) without values | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `weapons.stats` | `recoil_error_time` | how a gun recovers | weapons.stats(weapon) without values | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `weapons.stats` | `recoil_recovery_rate` | how a gun recovers | weapons.stats(weapon) without values | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `weapons.resetStats` |  | how a gun recovers | weapons.stats(weapon) without values | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Ped.magazine` | `rounds` | rounds in the magazine | ped.magazine() without values | readback, asked again: passed 2026-12-29 |
| `Ped.magazine` | `total` | rounds in the magazine and beside it | ped.magazine() without values | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `Vehicle.paint` |  | paint | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.paint` | `layer` | second paint | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.paint` | `exact` | a colour of its own | vehicle.snapshot(): the exact colour held for the car | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.windowTint` |  | window tint | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.setColour` |  | colour of one slot | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.fit` |  | a part of the car | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.removePart` |  | a part taken off | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.wheels` |  | rims | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.restore` |  | paint | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.dirt` |  | dirt on the car | GET_VEHICLE_DIRT_LEVEL | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.fit` | `slot` | a part of the car | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `Vehicle.wheels` | `colour` | colour of the rims | the slots as the game holds them (vehicle.snapshot()) | readback, how a car looks: passed 2026-12-29 |
| `hud.label` |  | a text of the game | hud.label(name) | readback, asked again: passed 2026-12-29 |
| `Ped.calm` |  | pays no heed to what happens | _GET_BLOCKING_OF_NON_TEMPORARY_EVENTS | readback, more of people: passed 2026-12-29 |
| `Ped.calm` | `freeze` | frozen in place | _IS_ENTITY_FROZEN | readback, more of people: passed 2026-12-29 |
| `law.setWanted` |  | wanted level | GET_PLAYER_WANTED_LEVEL | readback, world: FAILED 2026-12-29 |
| `law.setWanted` | `hold` | the level is kept | GET_MAX_WANTED_LEVEL | readback, more of the world: passed 2026-12-29 |
| `law.clear` |  | the level is kept | GET_MAX_WANTED_LEVEL | readback, more of the world: passed 2026-12-29 |
| `law.release` |  | the level is kept | GET_MAX_WANTED_LEVEL | readback, more of the world: passed 2026-12-29 |
| `law.ignorePlayer` |  | police look away | the game's record (entity.settings) | readback, world: FAILED 2026-12-29 |
| `Entity.setMaterial` | `shader` | a number of a material | entity.materials(): the parameter | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setMaterial` | `param` | a number of a material | entity.materials(): the parameter | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setMaterial` | `value` | a number of a material | entity.materials(): the parameter | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setMaterial` | `color` | colour of a material | entity.materials(): the texture bound | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setMaterial` | `colour` | colour of a material | entity.materials(): the texture bound | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setMaterial` | `texture` | a texture of a material | entity.materials(): the texture bound | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setMaterial` | `replace` | another thing's material in the place of one | entity.materials(): the kind of material | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.setMaterial` | `tint` | colour variant of the model | GET_OBJECT_TINT_INDEX | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.color` |  | colour of a thing, with its texture kept | entity.materials(): the texture bound | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.restoreMaterials` |  | colour of a material | entity.materials(): the texture bound | readback, places, ties and materials: passed 2026-12-29 |
| `Ped.hand` |  | what they hold | IS_ENTITY_ATTACHED_TO_ENTITY | readback, people: passed 2026-12-29 |
| `Ped.hand` | `hand` | which hand holds it | measured: how far it is from the left hand | readback, more of people: passed 2026-12-29 |
| `Entity.setPicture` |  | a picture on it | entity.materials(): the texture bound | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.appearance` | `scale` | size | the object's own scale (entity.viewBox) | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `alpha` | transparency | GET_ENTITY_ALPHA | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `resetAlpha` | transparency | GET_ENTITY_ALPHA | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `visible` | visible | IS_ENTITY_VISIBLE | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `collision` | solid | GET_ENTITY_COLLISION_DISABLED | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `frozen` | frozen in place | _IS_ENTITY_FROZEN | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `tint` | colour variant of the model | GET_OBJECT_TINT_INDEX | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `lights` | colour of its lamps | the game's record (entity.settings) | readback, entities: passed 2026-12-29 |
| `Entity.appearance` | `color` | colour of the materials | entity.materials(): the texture bound | readback, places, ties and materials: passed 2026-12-29 |
| `Vehicle.doors` | `open` | how far a door stands open | GET_VEHICLE_DOOR_ANGLE_RATIO | readback, vehicles: passed 2026-12-29 |
| `Vehicle.doors` | `close` | how far a door stands open | GET_VEHICLE_DOOR_ANGLE_RATIO | readback, vehicles: passed 2026-12-29 |
| `Vehicle.doors` | `lock` | locked | GET_VEHICLE_DOOR_LOCK_STATUS | readback, vehicles: passed 2026-12-29 |
| `Vehicle.windows` |  | window whole and up | IS_VEHICLE_WINDOW_INTACT | readback, vehicles: passed 2026-12-29 |
| `Vehicle.lights` | `on` | headlights | the game's record (entity.settings) | readback, vehicles: passed 2026-12-29 |
| `Vehicle.lights` | `indicators` | indicators | the game's record (entity.settings) | readback, vehicles: passed 2026-12-29 |
| `Vehicle.lights` | `inside` | cabin light | the game's record (entity.settings) | readback, vehicles: passed 2026-12-29 |
| `Vehicle.lights` | `siren` | siren lights | IS_VEHICLE_SIREN_ON | readback, vehicles: passed 2026-12-29 |
| `Vehicle.lights` | `alarm` | alarm sounding | IS_VEHICLE_ALARM_ACTIVATED | readback, vehicles: passed 2026-12-29 |
| `hud.mark` |  | mark on the map | DOES_BLIP_EXIST | readback, screen and player: passed 2026-12-29 |
| `hud.mark` | `icon` | which icon the mark has | the blip itself (settings.read) | readback, screen and player: passed 2026-12-29 |
| `hud.mark` | `scale` | how large the mark is drawn | the blip itself, against a mark without a size | readback, screen and player: passed 2026-12-29 |
| `hud.unmark` |  | where the mark stands | GET_BLIP_COORDS | readback, camera, map and player: passed 2026-12-29 |
| `Entity.viewBox` | `min` | the box it is left out of the picture by | the object's own scale and box (entity.viewBox()) | readback, places, ties and materials: passed 2026-12-29 |
| `Entity.viewBox` | `max` | the box it is left out of the picture by | the object's own scale and box (entity.viewBox()) | readback, places, ties and materials: passed 2026-12-29 |
| `story.addMoney` |  | money in the wallet | story.status(): the game's own accounts | readback, more of the world: passed 2026-12-29 |
| `story.holdSaves` |  | the game writes no save | story.status() | readback, more of the world: passed 2026-12-29 |
| `sound.set` | `volume` | how loud a sound is at the camera | sound.set(sound) without values: the player's own loudness | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `sound.set` | `at` | how loud a sound is at the camera | sound.set(sound) without values: the player's own loudness | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `sound.output` | `own` | whether a player of its own is used | sound.output() without a value | readback, asked again about cars, guns and fields: passed 2026-12-29 |
| `radio.tune` |  | the station | _GET_PLAYER_RADIO_STATION_HASH | readback, more of the world: passed 2026-12-29 |
| `me.ability` |  | the meter of the special ability | _GET_PLAYER_SPECIAL_ABILITY_METER | readback, what players ask for: passed 2026-12-29 |
| `Entity.gravity` |  | whether it falls | entity.gravity() without a word | readback, asked again about what players ask for: passed 2026-12-29 |
| `Vehicle.fuel` |  | what is in the tank | vehicle.fuel() without a number | readback, asked again about what players ask for: passed 2026-12-29 |
| `Ped.endless` | `ammo` | whether ammo runs out | ped.endless() without options | readback, asked again about what players ask for: passed 2026-12-29 |
| `Ped.endless` | `magazine` | whether magazine runs out | ped.endless() without options | readback, asked again about what players ask for: passed 2026-12-29 |
| `Ped.endless` | `stamina` | stamina is not used up | _GET_STAMINA_DEPLETION_MULTIPLIER | readback, what players ask for: passed 2026-12-29 |
| `Ped.armour` |  | the armor they have | _GET_PED_ARMOUR_ON_BODY_PART | readback, what players ask for: passed 2026-12-29 |
| `me.vision` |  | seeing by warmth | GET_USINGSEETHROUGH | readback, what players ask for: passed 2026-12-29 |
| `Vehicle.roof` |  | the roof of a convertible | GET_CONVERTIBLE_ROOF_STATE | readback, what players ask for: passed 2026-12-29 |
| `world.wind` | `atLeastKmh` | the least wind | world.wind() without options | readback, asked again about what players ask for: passed 2026-12-29 |
| `world.wind` | `toward` | where the wind blows to | world.wind() without options | readback, asked again about what players ask for: passed 2026-12-29 |
| `world.water` | `levelM` | how high all water stands | GET_WATER_HEIGHT_NO_WAVES | readback, what players ask for: passed 2026-12-29 |
| `world.water` | `waves` | how rough the sea is | world.water() without options | readback, asked again about what players ask for: passed 2026-12-29 |
| `game.daySpeed` | `dayMinutes` | how long a day lasts | GET_MILLISECONDS_PER_GAME_MINUTE | readback, what players ask for: passed 2026-12-29 |
| `game.daySpeed` | `stopped` | the time of day stands still | _IS_CLOCK_PAUSED | readback, what players ask for: passed 2026-12-29 |
| `wardrobe.wear` |  | a hat | metaped.components | readback, more of people: passed 2026-12-29 |
| `wardrobe.takeOff` |  | no hat | metaped.components | readback, more of people: passed 2026-12-29 |
| `Group.hold` |  | all pay no heed to what happens | _GET_BLOCKING_OF_NON_TEMPORARY_EVENTS of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.release` |  | all pay no heed to what happens | _GET_BLOCKING_OF_NON_TEMPORARY_EVENTS of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.face` |  | which way they look | GET_ENTITY_HEADING of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.freeze` |  | all frozen in place | _IS_ENTITY_FROZEN of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.strip` |  | what each of them wears | metaped.components of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.hold` | `freeze` | all frozen in place | _IS_ENTITY_FROZEN of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.hold` | `resistKnockdown` | none can be knocked down | the game's record (entity.settings) of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.strip` | `categories` | one kind of clothes off each | metaped.components of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Group.strip` | `stayUndressed` | they stay undressed | metaped.policy of each | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.show` |  | the whole thing out of sight | IS_ENTITY_VISIBLE of a part | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.hide` |  | the whole thing out of sight | IS_ENTITY_VISIBLE of a part | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.move` |  | where the whole thing stands | GET_ENTITY_COORDS of a part | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `scale` | one part: scale | the object's own scale | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `alpha` | one part: alpha | GET_ENTITY_ALPHA | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `resetAlpha` | one part: solid again | GET_ENTITY_ALPHA | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `hidden` | one part: hidden | IS_ENTITY_VISIBLE | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `visible` | one part: visible | IS_ENTITY_VISIBLE | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `frozen` | one part: frozen | _IS_ENTITY_FROZEN | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `collision` | one part: collision | GET_ENTITY_COLLISION_DISABLED | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `tint` | one part: tint | GET_OBJECT_TINT_INDEX | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `lights` | one part: the colour of its lamps | the game's record (entity.settings) of the part | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `offset` | one part: offset | GET_ENTITY_COORDS of the part and the root | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `rot` | one part: rot | GET_ENTITY_HEADING of the part | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `rotDeg` | one part: rotDeg | GET_ENTITY_HEADING of the part | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `bone` | one part: on another bone | GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `against` | one part: against a side of the root | GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS | readback, groups and assemblies: FAILED 2026-12-29 |
| `Assembly.set` | `gap` | one part: how far off that side | GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS | readback, groups and assemblies: FAILED 2026-12-29 |
| `state.set` |  | a value kept for later scripts | state.get(key) | readback, groups and assemblies: FAILED 2026-12-29 |
| `state.delete` |  | a value kept for later scripts | state.get(key) | readback, groups and assemblies: FAILED 2026-12-29 |
| `metaped.policy` | `stayUndressed` | they stay undressed | metaped.policy without options | readback, more of people: passed 2026-12-29 |

## Settings without a getter

| Call | Option | What was looked for |
|---|---|---|
| `Entity.attachTo` | `collision`, `softPinning`, `fixedRot` | the native takes them; GET_ENTITY_COLLISION_DISABLED, a ray through it, GET_ENTITY_ATTACHED_TO and entity.attachments() read the same with and without (see below) |
| `world.look` | `strength` | GET_TIMECYCLE_MODIFIER_INDEX names the look and no native its strength (SET_TIMECYCLE_MODIFIER_STRENGTH has no counterpart among the build's natives); the strength shows in the picture only |
| `game.notify` | the call | no native says which message is up; hud.objective is read back |
| `hud.subtitle` | the call, `title`, `seconds` | the game gives the text a number and no native says which text is up; the pictures of the check on texts show them |
| `hud.hint` | the call, `title`, `seconds` | the game gives the text a number and no native says which text is up; the pictures of the check on texts show them |
| `hud.tip` | the call, `title`, `seconds` | the game gives the text a number and no native says which text is up; the pictures of the check on texts show them |
| `hud.toast` | the call, `title`, `seconds` | the game gives the text a number and no native says which text is up; the pictures of the check on texts show them |
| `Ped.arrest` | the call | the game begins no arrest on this build; both getters say so (see below) |
| `radio.volume` | the call | _SET_ENTITY_RADIO_VOLUME takes it and says only whether a radio plays; no native with a radio or volume in its name gives it back |

## One-way

| Call | Option | Why, and what is read | Check |
|---|---|---|---|
| `me.heal` | the call | what hurt them is gone; nobody gives the wounds back | weapons |
| `Entity.delete` | the call, `force` | gone for good; the call reads three frames later whether it still exists | a spawn option that means one thing is taken for it, and one that means nothing is refused before anything is made |
| `Vehicle.repair` | the call | the damage is gone; the engine's and the body's health are read before and after | handy: all four tyres go flat, and repair makes them whole |
| `world.lightning` | the call | one bolt, over at once; what it did to a person is in the answer | gaps_world: a bolt of lightning strikes a person |
| `world.explode` | the call, `type`, `size`, `audible` | an explosion, over within a second; IS_EXPLOSION_IN_SPHERE sees it while it lasts | proofs: proofs: rules fire on what happens and stop when told, a calm man stays where another runs, and a change is undone from its journal |
| `world.clear` | the call, `radius`, `kinds`, `center`, `keepMine`, `keep` | what it takes away is gone; the count before and after is read | clear: game: vehicles within the radius go, one that is spared and one outside it stay, and each that stays is accounted for |
| `world.bullet` | the call, `damage`, `weapon`, `by` | one shot; the health it costs is read | gunplay: game: a guard aims, fires exactly what was asked, and a bullet comes out of nowhere |
| `Vehicle.plate` | the call, `remake` | the game takes a plate only in the first second of a vehicle, so an older one is made again with it; the text and the seats are read | live_proofs: game: a plate is written, the engine is read by field, and a silent siren is asked for |
| `Ped.giveItem` | the call | the game's transaction only adds; the count before and after is read | live_proofs: game: what the player carries is counted, and the story graph and loaded pictures are read |
| `Entity.material` | the call | appearance({ material }), which no native takes off again | none on record |
| `Entity.appearance` | `material` | no native takes a shader vector off again; it is read from the entity's list | setters: readback, what has no old value to go back to: an explosion, a pale lamp, a shader vector, an arrest that does not begin, a mood that does not exist |
| `Rope.cut` | the call, `atM` | a cut rope stays cut; _ROPE_IS_BROKEN says it | ropes: game: a bike on a rope hangs, is winched up and falls when the rope is cut |
| `Rope.letGo` | the call | what hung on it is off; the attachment is read | ropes: game: a bike on a rope hangs, is winched up and falls when the rope is cut |
| `Rope.delete` | the call | what hung on it is off; the attachment is read | none on record |
| `story.addMoney` | `to` | what goes to the stash stays there; a check of its own reads all four accounts before and after | story: game: money goes to the account that was named and to no other, and an account the game has not opened refuses it |
| `story.flow` | the call, `confirm` | the story goes on and does not come back but by an old save; the mission that runs is read | live_proofs: game: what the player carries is counted, and the story graph and loaded pictures are read |
| `story.start` | the call, `confirm`, `seconds` | the story goes on and does not come back but by an old save; the mission that runs is read | story: game: Lab Fees is started at its marker and failed: it is not passed, and free roam comes back |
| `story.pass` | the call, `confirm`, `seconds`, `mission`, `result` | the story goes on and does not come back but by an old save; the mission that runs is read | story: game: Unwanted Attention is started and passed: its node closes, the next opens, and the save is kept from it |
| `story.leave` | the call, `confirm`, `seconds` | the story goes on and does not come back but by an old save; the mission that runs is read | story: game: Lab Fees is started at its marker and failed: it is not passed, and free roam comes back |
| `story.fail` | the call, `confirm`, `seconds` | the story goes on and does not come back but by an old save; the mission that runs is read | story: game: Lab Fees is started at its marker and failed: it is not passed, and free roam comes back |
| `story.skip` | the call, `confirm`, `seconds` | the story goes on and does not come back but by an old save; the mission that runs is read | story: game: Unwanted Attention is started, a stage skipped, and the mission begun again from its first |
| `story.retry` | the call, `confirm`, `seconds` | the story goes on and does not come back but by an old save; the mission that runs is read | story: game: Unwanted Attention is started and its stage begun again: a new run of its script, and the player put back |
| `story.restart` | the call, `confirm`, `seconds` | the story goes on and does not come back but by an old save; the mission that runs is read | story: game: Unwanted Attention is started, a stage skipped, and the mission begun again from its first |
| `story.jump` | the call, `confirm`, `seconds` | the story goes on and does not come back but by an old save; the mission that runs is read | none on record |
| `game.save` | the call | an autosave replaces the one before it; the call reads whether the game took it up | none on record |
| `Assembly.set` | `material` | as in entity.appearance | none on record |
| `Assembly.delete` | the call, `includeRoot` | gone for good | none on record |

## What was tried, and what the calls say

- **Money can be put in the stash and not taken out** (`story.addMoney`). With to: "stash" 2,480 became 2,505 and the wallet, checking and savings stayed. The same call with -25 was refused by the game. checking was refused both ways: the story had not opened it. verified for what went in, failed for what cannot go. The check leaves 25 in the stash of a game that writes no save.
- **A tint is not among what restoreMaterials() takes back** (`Entity.setMaterial`). After setMaterial({ tint: 3 }) restoreMaterials() restored 0 and GET_OBJECT_TINT_INDEX went on saying 3. Set the number it had again: setMaterial({ tint: 0 }).
- **A plate can be read but not put back** (`Vehicle.plate`). Four plates on one new car, 0, 46, 78 and 108 ms after it was made: the first was taken and read back, the other three were refused. The first answers verified, any later one is refused.
- **Grip reads 1 between two frames** (`Vehicle.handling`). Grip 0.5 on a car: 0.5 in the frame it was set, then 1 in every reading of a script while somebody sat in it, standing, driving and braking. On one car parked with nobody in it, it read 0.5 later too. ViceHook writes it to each wheel after the scripts of every frame, the wheels use it, and the game puts 1 back before the next. It works all the same: from 60 km/h a car rolled 27 to 28 m in eight stops over half a minute, also after it was left and entered again, and 16 m before and after; its twin beside it kept its 16 m. partial, with written: { grip } and the reason, unless it reads as set. The check on braking in dynamics.mjs measures it, seconds after it was set.
- **Whether a thing that hangs is solid, and how it is pinned (collision, softPinning, fixedRot)** (`Entity.attachTo`). Hung with collision false, true and false again: GET_ENTITY_COLLISION_DISABLED said false each time, and a ray through it hit it each time. With fixedRot and softPinning on and off entity.attachments() gave the same record; no native names either. verified is about the parent, the place and the turn. Only true and false are taken.
- **The strength of a look** (`world.look`). GET_TIMECYCLE_MODIFIER_INDEX names the look that is on; among the natives of this build SET_TIMECYCLE_MODIFIER_STRENGTH has no counterpart that reads. strength is what was asked for; single variables ({ variable: value }) are read back.
- **A shader vector cannot be taken off again (material)** (`Entity.appearance`). Written to three pigeons: it stood in the list of the entity for as long as it was watched, and the list only grew. No native removes an entry, and most things a script makes have no such list. confirmed, when it stands in the entity's list; else confirmed: false.
- **Two counts of the same rounds** (`Ped.magazine`). With { rounds: 5, total: 40 } the record of the gun says 5 and 40, and GET_PED_AMMO_BY_TYPE goes on saying 100: that one counts what the person owns. ped.magazine() reads the gun, ped.ammo() what they own.
- **The game begins no arrest** (`Ped.arrest`). TASK_ARREST_PED on an ordinary person, on one with their hands up, on the player, and on the player with one star; _IS_PED_ARRESTING_ANY_PED, IS_PED_BEING_ARRESTED, 700 inner tasks and 700 order numbers were read before and after: nothing changed and the officer did not move. failed, unless one of the two getters says that an arrest began.
- **Which entity a blip follows, from the blip** (`world.listBlips`). No native names it. The other way round works: GET_BLIP_FROM_ENTITY gave the blip that hud.mark had made for the entity. entity: null; hud.mark says follows: true.
- **A gun that holds more than its magazine size** (`Ped.magazine`). A fresh Klose K17 on a person held 17 rounds with a magazine of 12. Setting 17 again is refused. Refused with the reason; up to the magazine size it is set and read back.
- **A gun in the hand that the list left out** (`Ped.magazine`). Until 24 December 7 of 21 runs of the check found no gun a moment after ped.give. Nobody had lost it: it was in the hand, 14 cm from the bone, and the record of the weapon did not name its owner. It is now found by the object the game itself names in the hand (60 of 60). the gun, with its rounds.
- **Someone who does not take the posture** (`Ped.crouch`). It failed 3 of 15 runs of the check on 24 December and could not be made to fail since: 228 of 228 people went down on the first order, within a second, also right after ped.hold and release, being drunk, wet and cuffed. The cause of the three is not known. partial, with the height of the head; the order is given three times.
- **The two different colours of one lamp** (`Entity.appearance`). A bulb had two lights, 255,197,85 and 255,255,255. The native gives every light of the entity the same colour. The colour set is read back per light; entity.settings() before the change tells what they were.
- **A message on the screen** (`game.notify`). No native found that says which message is up. dispatched. hud.objective is read back.

## Actions

| Call | Options | What it is | Shown by |
|---|---|---|---|
| `shot` | the call, `focus`, `distance`, `height`, `angleDeg`, `fov`, `cutSettleMs` | a camera of its own for one picture, given back | the call: cam_focus: a wide aperture makes the background soft, and it is sharp again afterwards; `focus`: capture: shot with focus through the camera director; `distance`, `height`, `angleDeg`, `fov`: mesh: a ball and a cube are drawn in every picture, close by and far away |
| `me.teleport` | `layer`, `near`, `spotM`, `way`, `exact`, `air`, `watchMs`, `holdMs`, `rollback`, `minRoom` | how a place to stand is chosen and the landing watched | `layer`: arrivals: game: standing well is told from hanging in the air, being in the floor and being in the sea; `exact`: a spawn option that means one thing is taken for it, and one that means nothing is refused before anything is made; `air`: pilot a boat toward a waypoint; `minRoom`: world3d: game: me.teleport turns back when the store for what is drawn falls under the limit it was given |
| `me.goto` | the call, `arrive`, `within`, `with`, `vehicle`, `exact` | a teleport to a place, with who and what comes along; the place is me.teleport's row | the call: teleport; `arrive`: goto: inside a gun shop is inside, for every shop asked; `with`: goto: game: two people come along and stand well, and "back" brings all three home |
| `me.give` | the call, `equip`, `fillAmmo`, `count`, `fit` | a gun handed over once; the call reads carried, in the hand and the rounds back | weapons |
| `Ped.give` | the call, `equip`, `fillAmmo`, `count`, `fit` | a gun handed over once; the call reads carried, in the hand and the rounds back | gunplay: game: a guard aims, fires exactly what was asked, and a bullet comes out of nowhere |
| `me.enter` | the call | gets in or out once; the seat is the row of Vehicle.put | spawn a vehicle, seats |
| `me.leave` | the call | gets in or out once; the seat is the row of Vehicle.put | spawn a vehicle, seats |
| `Ped.getIn` | the call | gets in or out once; the seat is the row of Vehicle.put | moving: game: a person gets in at the wheel by themselves and out again |
| `Ped.getOut` | the call | gets in or out once; the seat is the row of Vehicle.put | moving: game: a person gets in at the wheel by themselves and out again |
| `Ped.getIn` | `seat`, `pace`, `seconds` | how someone gets in | vision_judge: judge: getting in and driving off is told in its order, and a clip that begins too late does not show it |
| `me.become` | the call | the player becomes somebody else, and back with null; read from PLAYER_PED_ID | me_become: the player is somebody else, walks as them and comes back |
| `me.switchTo` | the call, `keepPosition` | the player becomes somebody else, and back by the same call | proofs: proofs: the player becomes the other of the two, by the game's own word for who that is, and is the first again afterwards |
| `me.press` | the call, `seconds`, `amount`, `control` | a button held for a moment | arrivals: game: the ways out that are not a plain walk are what the records say: a door, a door that must be opened, a part of the map that is off |
| `Entity.setPos` | `pitch`, `roll`, `rot`, `hold` | tilts it as entity.turn does, which reads its rotation back | none on record |
| `Entity.setPos` | `exact` | whether the height is taken as given or the floor is looked for | quick: a car made high up falls, and falls again when it is put back up there |
| `Entity.attachTo` | `rotOrder` | in which order the three turns of rot are taken; what comes out is read as rot | none on record |
| `Ped.wearLook` | the call | a whole look put on; metaped.components is compared before and after | keep_colour: game: a shirt is dyed on one person, not on their twin, and goes back |
| `looks.wear` | the call | a whole look put on; metaped.components is compared before and after | proofs: proofs: looks, body and clothes of one person are changed, copied, taken off and put back |
| `looks.copy` | the call | a whole look put on; metaped.components is compared before and after | proofs: proofs: looks, body and clothes of one person are changed, copied, taken off and put back |
| `looks.put` | the call | a whole look put on; metaped.components is compared before and after | lookfx: game: an outfit is kept and put on someone else |
| `Ped.scenario` | the call | begins something to do; whether they are in it is read | none on record |
| `anim.scenario` | the call | begins something to do; whether they are in it is read | proofs: proofs: a clip and a spot: what a man plays and where he sits are read from him |
| `Ped.drive` | the call, `to`, `speedKmh`, `style` | a drive begun; that the vehicle moves is read | the call, `style`: spawn people, hand over the wheel; `to`: pilot a boat toward a waypoint; `speedKmh`: journey: game: a driver brings the player to three stops along a street, in order |
| `Ped.fly` | the call, `to`, `circle`, `follow`, `land`, `heightM`, `radiusM`, `behindM`, `speedKmh`, `altitude`, `liftIfGrounded` | a flight begun; the place is read | flying: game: a pilot takes off, circles, hovers still and lands |
| `Ped.stopDriving` | the call | ends what they do; that they stand still is read | spawn people, hand over the wheel |
| `Ped.stop` | the call | ends what they do; that they stand still is read | handy: four people sit on four chairs round a table, and one gets up |
| `Ped.stop` | `immediate` | how at once | none on record |
| `spawn.vehicle` | the call, `inside`, `keepPrevious`, `at`, `heading`, `pitch`, `roll`, `rot`, `hold` | makes one; place, how it is turned and seat are read | the call, `inside`, `at`: a spawn option that means one thing is taken for it, and one that means nothing is refused before anything is made; `keepPrevious`: clear: game: vehicles within the radius go, one that is spared and one outside it stay, and each that stays is accounted for; `heading`: flying: game: a plane takes off from a runway and circles, another lands, and one off the runway is told where to go |
| `spawn.ped` | the call, `at`, `heading`, `pitch`, `roll`, `rot`, `facing`, `hold`, `tags` | makes someone | the call: spawn people, hand over the wheel; `at`, `hold`: animation: game: a clip found by plain words is in the game with the length the catalogue says, and a name that is not in this build is not; `heading`: layers: game: male rig: the upper layer leaves legs and pelvis alone, the arms layer the head too, and a filter the game does not know is caught |
| `spawn.peds` | the call, `formation`, `spacing`, `cols`, `at`, `heading`, `pitch`, `roll`, `rot`, `facing`, `hold`, `name`, `tags`, `count` | makes several | act: six people dance round the player, then all sit down |
| `spawn.bodyguard` | the call, `type`, `weapons`, `toughness`, `model`, `at`, `count` | makes someone who guards the player | spawn people, hand over the wheel |
| `me.toEdge` | the call, `toward`, `backM` | moves the player to the edge of what they stand on, read back | quick: from the middle of a high roof to its edge, facing out |
| `Group.act` | the call, `facing`, `seconds` | the clip is read back on everybody, and for sitting and lying the height of the head | act: six people dance round the player, then all sit down |
| `cam.lookOut` | the call, `seconds`, `sweepDeg`, `heading`, `pitchDeg`, `pictures`, `fov` | the camera pans and its place is read back | act: the view is panned over from beside the player |
| `cam.behind` | the call, `show`, `distanceM`, `turn`, `fov` | the camera is made there and the person is projected into the picture | act: behind the player with the street in the picture |
| `film.passBy` | the call, `vehicle`, `of`, `seconds`, `speedKmh`, `otherSide`, `reverse`, `distanceM`, `keep`, `fps`, `maxWidth` | films one pass, the pass and the file read back | passby: a car and then a motorcycle drive past the player, filmed from both sides |
| `film.walk` | the call, `of`, `seconds`, `pace`, `from`, `distanceM`, `heading`, `fps`, `maxWidth` | films one walk, the way gone and the file read back | passby: the player walks away from the camera, then runs toward it |
| `spawn.model` | the call, `kind`, `at`, `heading`, `facing`, `pitch`, `roll`, `rot`, `hold` | makes a thing | the call, `at`, `heading`: a model is made at the heading asked for; `kind`: materials: colour and delete: fifty walls and fifty props, deleted 0, 1, 2 and 10 frames after they were coloured, each drawn with its own materials |
| `spawn.models` | the call, `count`, `shape`, `around`, `radiusM`, `spacing`, `at`, `heading`, `pitch`, `roll`, `freeze`, `change` | makes several | the call, `count`, `around`, `radiusM`, `at`: handy: four people sit on four chairs round a table, and one gets up; `change`: prefab_several: a circle and a ramp are changed in place: twice as big, the old one gone |
| `looks.takeOff` | the call | one piece off, looks.worn says it | keep_colour: game: leather boots and a hat keep the color when the game builds the body anew |
| `cam.acquire` | the call, `owner` | takes the camera for this script; cam.release gives it back | proofs: proofs: the camera is held, moved in, checked and given back, and each shot is where its name says, read from the picture's own camera |
| `cam.closeup` | the call | points the camera and reads what is in the picture | proof_direct: game: an expression changes the face, four times in turn with the face at rest, and it goes back every time; two moods are held as asked |
| `cam.frame` | the call | points the camera and reads what is in the picture | act: behind the player with the street in the picture |
| `cam.set` | `frame` | also works out where the target is in the picture | vision_judge: judge: a person who faces away, stands behind a wall, floats or is cut off is told from the same person right |
| `cam.focus` | the call, `aperture` | nothing says it back; the check sees it in the picture | cam_focus: a wide aperture makes the background soft, and it is sharp again afterwards |
| `anim.usePoint` | the call | sends someone to a spot of the game | proofs: proofs: a clip and a spot: what a man plays and where he sits are read from him |
| `anim.dictionary` | the call | loads or lets go a set of clips; HAS_ANIM_DICT_LOADED says it | animation: game: a clip found by plain words is in the game with the length the catalogue says, and a name that is not in this build is not |
| `anim.play` | the call, `durationMs`, `blendIn`, `blendOut`, `rate`, `phase`, `flags`, `filter` | one clip; that it plays, and how far it is, is read | the call, `durationMs`: animation: game: a clip found by plain words is in the game with the length the catalogue says, and a name that is not in this build is not; `rate`: dynamics: game: a raised arm is measured on the body and comes back down |
| `anim.stop` | the call | ends one clip | animation: word search selects a playing clip |
| `anim.stopLayer` | the call | ends one clip | layers: game: stopLayer ends a clip on one person, and the same clip on another goes on |
| `anim.scene.play` | the call, `roles`, `vars`, `origin`, `at`, `flags`, `release`, `beats`, `reset` | a scene with its cast; its phase is read | scenes: scene recipe roles are compared with the roles bound during playback |
| `anim.scene.create` | the call, `flags` | makes a scene that does not run yet | proof_direct: game: one of the game's own anim scenes starts on its cue and not before, with the actor who was cast: the game says he plays it, and a second time his body is in the same pose at the same moment, which his double beside him never is |
| `scripts.stop` | `force` | also one that Auteur did not start | none on record |
| `scripts.start` | the call | a script of the game begins or ends; its thread is read | proofs: proofs: the game's own calls, scripts, memory and running numbers are read as they are |
| `scripts.stop` | the call | a script of the game begins or ends; its thread is read | proofs: proofs: the game's own calls, scripts, memory and running numbers are read as they are |
| `hooks.watch` | the call, `for`, `name`, `inspectObjects`, `all` | listens for a while; the game itself stays as it is | proofs: proofs: the game's own calls, scripts, memory and running numbers are read as they are |
| `hooks.override` | the call, `mode`, `value`, `valueType` | answers for a native while it is on; the engine says whether it can | none on record |
| `hooks.stop` | the call, `force` | ends listening | proofs: proofs: the game's own calls, scripts, memory and running numbers are read as they are |
| `hooks.clear` | the call, `force` | ends listening | none on record |
| `world.population` | the call, `seconds` | how long it is held; null ends it | law: game: the streets stay empty while population is held at none, and fill again after |
| `world.fire` | `flames`, `spread` | how it burns | setters: readback, more of the world: set, refused and restored, each read by another way |
| `world.brawl` | the call, `radius`, `max`, `peds` | sends people at each other; IS_PED_IN_COMBAT says it | law: game: people told to brawl really fight |
| `world.rope` | the call, `lengthM`, `look`, `thicknessM`, `pulls` | makes a rope; what it holds is read | ropes: game: a bike on a rope hangs, is winched up and falls when the rope is cut |
| `world.staff` | the call, `people`, `doing`, `count`, `radius`, `warp` | sends people to spots of the game | routine: game: a bar has people busy at different things of their own, and three of its free seats take a guest of ours each |
| `world.sides` | `red`, `blue`, `player`, `fight` | who is on which side, and whether they begin | `red`, `blue`: setters: readback, more of people: set, refused and restored, each read by another way; `fight`: proof_wider: game: two armed sides who like or ignore each other keep the peace for ten seconds where two who hate each other shoot |
| `game.hud` | the call, `for`, `x`, `y`, `size`, `name`, `values` | text drawn by a job of the addon | the call, `for`, `name`, `values`: jobs and the HUD; `size`: capture: hud text is in the picture, also of a game that another window covers |
| `game.every` | `for`, `until`, `while`, `onStop`, `keep` | how long and how it ends | `for`, `keep`: jobs and the HUD; `until`: a job that ends on a condition |
| `game.every` | `stay`, `replace` | it goes on without the agent, or takes the place of one with its name; the checks of routines.mjs and tools/check/check-resident.mjs show it | routines: a rule that stays is held beyond two hours, and one without stay says that it was cut to two |
| `game.resume` | the call, `choose` | ends a pause; game.paused says it | controls: game: a dialog is read, answered with its safe button, and left alone when that is switched off |
| `game.dialogs` | `show` | puts a dialog of its own up; game.paused reads it | controls: game: a dialog is read, answered with its safe button, and left alone when that is switched off |
| `game.pause` | the call, `seconds`, `freeze` | a pause that ends by itself; game.paused and the game's clock say it | controls: game: work under way stands still in a pause and goes on afterwards, as it does without one |
| `game.lightStudy` | the call, `region`, `targetLuma`, `settleMs`, `take` | a series of pictures under several skies, put back afterwards | none on record |
| `game.restore` | the call, `only` | puts clock, weather, place, health and stars back in one go; each has a row of its own | cues: game: the other cues, each played, read from the game and undone |
| `native.NAME` | the call | a raw native answers what the game answers and promises nothing | none on record |
| `native.call` | the call, `read`, `ret`, `unsafe` | a raw native answers what the game answers and promises nothing | the call: arrivals: game: standing well is told from hanging in the air, being in the floor and being in the sea; `read`: gaps_world: the sea rises by three metres and goes back |
| `native.batch` | the call, `read`, `unsafe` | a raw native answers what the game answers and promises nothing | natives |
| `anim.pair` | the call, `spacingM`, `durationMs`, `place`, `hold`, `tries`, `withinM`, `bone`, `picture` | a clip for two; the distance of their hands is measured | animation: game: two people shake hands in one call: the clip pair is found, the spacing set, and the contact of their hands measured; a pair that misses says by how much |
| `anim.perform` | the call, `attempts`, `durationMs`, `checkMs` | plays what the words say | the call: animation: word search selects a playing clip; `durationMs`: proof_direct: game: words find a clip, a bystander plays it with his whole body by the game's own word for it, and stops when told; the man beside him stands still |
| `anim.load` | the call, `seconds`, `fps`, `bones`, `move`, `path`, `face`, `base`, `as`, `clip`, `instead` | a clip of your own put in; that it is this version that plays is read from the holders of its memory | the call, `seconds`, `bones`, `as`: own_clips: game: a body clip of its own moves an arm, a second version moves the other, and it goes; `face`: own_clips: game: a face clip of its own opens the mouth and plays to its end |
| `anim.compose` | the call, `who`, `with`, `steps`, `hands`, `say`, `over`, `face`, `at`, `heading`, `ground`, `as` | makes one clip of a whole performance and loads it; where hips, toes and hands are is measured when it plays | the call, `who`, `steps`: performance_clip: a performance is planned without playing it: where they are at any time, and what cannot be is said; `with`: performance_clip: game: two people walk side by side in step and keep their distance; `heading`: performance_clip: game: who walks to a seat sits on it, gets up and walks on, all on the planned path |
| `anim.unload` | the call, `all` | takes clips of your own out; the dictionary is read afterwards | own_clips: game: a body clip of its own moves an arm, a second version moves the other, and it goes |
| `anim.sequence` | the call, `actors`, `cues`, `duration`, `timeline` | clips after each other | the call, `actors`, `cues`, `duration`: animation: interruption fails the checkpoint and cleans up; `timeline`: animation: two actors still playing at checkpoints then stopped with camera |
| `blocking.take` | the call, `tolM`, `tolDeg` | a rehearsal with a cast that is taken away again | none on record |
| `Ped.knockOut` | `seconds` | how long it lasts | condition: game: knocked out and up again, by hand and after a time |
| `Ped.ragdoll` | the call, `seconds`, `up`, `toward`, `kmh` | a fall; IS_PED_RAGDOLL says it | condition: game: limp, thrown into the air, and cuffed |
| `intent.correct` | the call, `journal`, `budgetMs`, `maxAttempts`, `picture`, `settleMs`, `keepBest` | asks other calls again until what was asked is measured | the call, `journal`, `maxAttempts`, `settleMs`, `keepBest`: correct: keep a better camera distance when a later fix loses the subject; `budgetMs`: correct: correct a fake readback within the budget, report what stays wrong, undo; `picture`: correct: in the game: a check that measures the captured picture fails before the fix, passes after it, and the picture is the same again after undo |
| `intent.undo` | the call | puts things where they were or should be, by the calls that have rows | correct: keep a better camera distance when a later fix loses the subject |
| `intent.place` | the call | puts things where they were or should be, by the calls that have rows | correct: move the player to an intended spot through the journal and undo it |
| `cue.play` | the call, `at`, `count`, `seconds`, `strength` | a prepared effect made of other calls | cues: game: rain, night, slow motion and a dark picture are each seen on, undone one by one, and everything is as it was |
| `cue.undo` | the call | takes back what a cue did | cues: game: rain, night, slow motion and a dark picture are each seen on, undone one by one, and everything is as it was |
| `Door.open` | the call, `away`, `toward`, `instant`, `hold` | which way, how fast, and whether it stays | the call: arrivals: game: the ways out that are not a plain walk are what the records say: a door, a door that must be opened, a part of the map that is off; `instant`: doors: a door opens, stays open, shuts and is given back |
| `Door.release` | the call | the door is the game's again and shuts by itself | arrivals: game: the ways out that are not a plain walk are what the records say: a door, a door that must be opened, a part of the map that is off |
| `Door.close` | `lock`, `instant` | how it shuts | `lock`: setters: readback, doors: set, refused and restored, each read by another way; `instant`: doors: a locked door stops the player, an open one lets him through |
| `Vehicle.pedals` | the call, `gas`, `brake`, `seconds` | a pedal held for a while; the speed is read | dynamics: game: the pedals drive and stop a car, and the speed cap holds |
| `Vehicle.horn` | the call, `seconds`, `times` | a horn sounded for a moment; nothing reads it back, a clip's sound shows it | quick: a horn sounds as long as asked, and a wrong length is refused |
| `Ped.pose` | the call, `bone`, `early` | which bone, and whether the animation or the skeleton alone is changed; pose.held reads which it is | the call: dynamics: game: a raised arm is measured on the body and comes back down; `early`: dynamics: game: a turned chest and neck stand in the animation itself, so beard, hair and shadow follow; asked not to, on the skeleton alone |
| `fx.play` | the call, `at`, `on`, `bone`, `offset`, `scale`, `seconds`, `every`, `colour`, `alpha`, `rot` | an effect in the air; that it runs is read | the call, `on`, `offset`, `seconds`: effects: smoke is made, stays its time and goes; a burst comes again; all can be stopped; `at`, `scale`: effects: black smoke shows in the picture and is gone at once with now: true; `every`: proof_wider: game: the effects with a plain word, one from each of twelve files, part 1 of 2: at least five of these six are drawn, in pictures before, during and after |
| `fx.stop` | the call, `now` | ends an effect | effects: smoke is made, stays its time and goes; a burst comes again; all can be stopped |
| `lamp.on` | the call, `from`, `distance`, `brightness`, `colour`, `reach`, `seconds`, `stay` | a light drawn in every frame until it is let go; lamp.list tells which are drawn, their light has no record in the game | none on record |
| `lamp.set` | the call, `brightness`, `colour`, `reach`, `seconds`, `on` | how that light is drawn from now on | none on record |
| `lamp.off` | the call | ends a light | none on record |
| `Ped.mood` | `seconds`, `body`, `force` | how long, with the body or without, and over which other mood | none on record |
| `Ped.expression` | the call, `seconds`, `over` | a face pulled for a moment; the clip on the face is read | the call, `seconds`: face_hold: game: a face held at a phase is the same face each time, whatever the game does with it; `over`: own_clips: game: a face clip of its own opens the mouth and plays to its end |
| `Ped.holdFace` | the call, `clip`, `phase`, `speed`, `loop`, `jaw`, `eyelid`, `brows`, `smile`, `eyes`, `look`, `rest`, `fade`, `time`, `step` | a face held until it is let go; the values the game makes the face of are read a frame later | the call, `clip`, `phase`: face_hold: game: a face held at a phase is the same face each time, whatever the game does with it; `jaw`, `eyelid`, `smile`, `rest`: face_hold: game: single channels are what the face is made of, blinks and moods stay out, and one is given back; `eyes`, `look`: face_hold: game: eyes stay where they are put and on what they look at, and look about again when let go of |
| `Ped.lips` | the call, `seconds`, `jaw`, `at`, `speed`, `loop`, `sound`, `strength` | a mouth that follows a sound or values over time; the values the face is made of are read a frame later | face_hold: game: every frame of a film has the lips of its moment, the same as in the live line |
| `Vehicle.applyPreset` | the call | many parts in one go; the slots are read | garage: game: apply a preset |
| `Ped.shoot` | the call, `shots`, `perSecond`, `friends` | shots; the rounds that went are read | the call, `shots`: gunplay: game: the player hits a stranger and spares a friend; `perSecond`: gunplay: game: a guard aims, fires exactly what was asked, and a bullet comes out of nowhere |
| `Ped.aim` | the call, `seconds` | aims for a while | gunplay: game: a guard aims, fires exactly what was asked, and a bullet comes out of nowhere |
| `hud.objective` | the call, `seconds` | a text for some seconds; the game's own objective is read | film: game: the wanted star, the small map and a mission text are in the pictures of a take only when it asks for the signs |
| `hud.clear` | the call | takes a text off | film: game: the wanted star, the small map and a mission text are in the pictures of a take only when it asks for the signs |
| `hud.ask` | the call, `seconds` | a question; the answer is read | hud: game: an objective is shown and read back, and a prompt nobody presses ends by itself |
| `phone.message` | the call, `from`, `name`, `answers`, `seconds`, `quiet` | a message on the phone, taken off by phone.clear() or when its seconds are over; phone.messages() reads it back | none on record |
| `phone.clear` | the call | takes the messages of one's own off again; the call compares the phone with what it was before the first | none on record |
| `phone.call` | the call, `from`, `name`, `lines`, `voice`, `subtitles`, `answer`, `hangUp` | a call that rings and is over after its lines or phone.hangUp(); phone.call() reads how it stands | none on record |
| `phone.hangUp` | the call | ends the call; how it ended is read | none on record |
| `phone.screen` | the call, `title`, `text`, `picture`, `color`, `background`, `accent`, `stay` | drawn over the phone's screen while it is out, null takes it off; the answer says whether the phone's screen was seen to be drawn | none on record |
| `hud.visible` | the call, `stay` | the game's own signs away and back; the interface says whether | film: game: the wanted star, the small map and a mission text are in the pictures of a take only when it asks for the signs |
| `Ped.calm` | `clearTasks` | whether a flight that is under way is ended | none on record |
| `journey.drive` | the call, `passenger`, `speedKmh`, `style`, `radiusM`, `settleMs`, `timeoutMs`, `stallMs`, `everyMs` | a drive with stops; each arrival is measured | journey: game: a driver brings the player to three stops along a street, in order |
| `law.setWanted` | `seconds`, `remembered` | how long, and whether the police forget the face | film: game: the wanted star, the small map and a mission text are in the pictures of a take only when it asks for the signs |
| `law.dispatch` | the call, `wait`, `wanted` | police come; how near is measured | law: game: police sent to a place drive there, without stars |
| `law.patrol` | the call, `car`, `officers`, `siren`, `from`, `speedKmh`, `wait` | a police car sent on its way | law: game: a patrol car with its siren on drives up to a place |
| `Ped.fight` | the call | sends them at or away from somebody; that they do is read | law: game: two people fight when told, one runs when told |
| `Ped.flee` | the call | sends them at or away from somebody; that they do is read | law: game: two people fight when told, one runs when told |
| `anim.layer` | the call, `layer`, `filter`, `loop`, `hold`, `durationMs`, `blendIn`, `blendOut`, `rate`, `phase`, `flags`, `fields` | a clip on a part of the body; that it plays is read | the call: layers: game: male rig: the upper layer leaves legs and pelvis alone, the arms layer the head too, and a filter the game does not know is caught; `layer`: layers: game: an animal asked for a human clip on part of its body is never called done, and the same call on a person is; `loop`: layers: game: stopLayer ends a clip on one person, and the same clip on another goes on; `rate`: layers: game: rate is the speed a clip runs at: half, double and standing still against the plain one; `phase`: layers: game: phase is where a clip starts: 0, a quarter, half and three quarters, read back in its first frames |
| `Entity.setMaterial` | `slot` | which of a person's materials a param is meant for, by number; what is set is read as param and value | materials: colour in the picture: a plain and a layered material show three given RGBs, measured against two charts beside them |
| `Entity.setMaterial` | `scope`, `path` | whether this one or every copy changes, and by which way | none on record |
| `Entity.color` | `keep`, `from`, `part`, `shader` | whether its texture stays, which of its colours changes, and which materials or clothes; the answer names each | `from`: keep_colour: game: from changes one color of a printed shirt, and says when the shirt has none of it; `part`: keep_colour: game: a shirt is dyed on one person, not on their twin, and goes back |
| `materials.restoreAll` | the call | takes back what the materials' calls did | proofs: proofs: a shape, a picture and a paint are there in the picture, and not once they are given back |
| `materials.undoPalette` | the call | takes back what the materials' calls did | palette: game: one glass panel beside an untouched copy, check bindings then restore |
| `mesh.spawn` | the call, `at`, `heading`, `pitch`, `roll`, `rot`, `picture`, `heightM`, `up`, `gloss`, `collision`, `name` | makes a thing with a shape of its own | the call, `at`, `picture`, `heightM`, `name`: mesh: a pyramid from its corners, gold, twice; `heading`: mesh: a shape stands at the heading asked for, frozen and let go; `up`: proof_build: game: a hollow loft and a swept ribbon from our planners are drawn: one sees through the loft and not through its wall, and the ribbon rises as planned; `gloss`: mesh: a ball and a cube are drawn in every picture, close by and far away |
| `Ped.goTo` | the call, `pace`, `withinM` | a walk; the way they went is measured | moving: game: a person walks a path the game found, follows, and arrives where it was sent |
| `Ped.goAway` | the call, `pace`, `distanceM`, `from` | a walk; the way they went is measured | moving: who had their hands up takes them down when sent away |
| `Ped.follow` | the call, `pace`, `distanceM`, `keepUp` | a walk; the way they went is measured | moving: somebody walks away, and a follower is there again after a teleport |
| `Ped.wander` | the call, `around`, `radius` | a walk; the way they went is measured | people_acts: game: a jump, a climb onto a car, a stroll and a round |
| `Ped.patrol` | the call, `pace`, `pauseS`, `loop` | a walk; the way they went is measured | people_acts: game: a jump, a climb onto a car, a stroll and a round |
| `Ped.hand` | `offset`, `rot` | how it lies in the hand | none on record |
| `materials.palette` | the call, `controls`, `apply` | colours for several things in one go; each is read back | palette: game: one glass panel beside an untouched copy, check bindings then restore |
| `Ped.handsUp` | the call, `pose`, `facing`, `seconds` | a posture; the hands are measured | the call: moving: who had their hands up takes them down when sent away; `pose`: people_acts: game: hands up in every pose, cowering and crouching, and up again |
| `Ped.cower` | the call, `from`, `seconds` | a posture | people_acts: game: hands up in every pose, cowering and crouching, and up again |
| `Ped.takeCover` | the call, `from`, `behind`, `radius`, `pace`, `seconds` | runs behind something | people_acts: game: cover is found behind a car, and taken; a place without cover says so |
| `Ped.jump` | the call, `toward` | done once; the height or the way is measured | people_acts: game: a jump, a climb onto a car, a stroll and a round |
| `Ped.climb` | the call, `over` | done once; the height or the way is measured | people_acts: game: a jump, a climb onto a car, a stroll and a round |
| `Ped.throw` | the call, `seconds` | done once; the height or the way is measured | people_acts: game: a molotov is thrown and burns, and what cannot be thrown is told |
| `Ped.carry` | the call, `how`, `walk`, `lift` | lifts someone and puts them down; both are asked what they do | people_acts: game: awake, unconscious and dead people are carried every way there is, and the living stay alive |
| `Ped.putDown` | the call, `how`, `into` | lifts someone and puts them down; both are asked what they do | the call, `how`: people_acts: game: awake, unconscious and dead people are carried every way there is, and the living stay alive; `into`: people_acts: game: carried off on foot, into the trunk and out again |
| `Vehicle.trunk` | the call | someone into the trunk and out again; the seat and the place are read | people_acts: game: carried off on foot, into the trunk and out again |
| `Entity.setPicture` | `shader`, `slot`, `size`, `fit` | where and how the picture lies | none on record |
| `picture.hang` | the call, `at`, `heading`, `pitch`, `roll`, `rot`, `widthM`, `shape`, `fit` | makes a canvas | the call, `at`, `heading`: live_proofs: game: what the player carries is counted, and the story graph and loaded pictures are read; `widthM`: materials: colour in the picture: a plain and a layered material show three given RGBs, measured against two charts beside them |
| `place.fit` | the call, `face`, `align`, `inset`, `gap`, `scale`, `offset`, `rot`, `attach`, `tolM` | works out a place and sets it by entity.setPos, attachTo and appearance, which have rows; the gap is measured | placement: fit reads back and says whether it landed; undo puts it back |
| `place.align` | the call, `face`, `align`, `inset`, `gap`, `scale`, `offset`, `rot`, `attach` | works out a place and sets it by entity.setPos, attachTo and appearance, which have rows; the gap is measured | proofs: proofs: things are aligned, snapped, measured again, hidden and shown |
| `place.snap` | the call, `rot`, `attach`, `tolM`, `parent` | works out a place and sets it by entity.setPos, attachTo and appearance, which have rows; the gap is measured | proofs: proofs: things are aligned, snapped, measured again, hidden and shown |
| `place.around` | the call, `inset`, `scale`, `attach` | works out a place and sets it by entity.setPos, attachTo and appearance, which have rows; the gap is measured | placement: game: a car shelled with five scaled-down wall panels, measured per face, and undo puts all five back where they hung, detached and full size |
| `place.on` | the call, `rot`, `spot`, `heading`, `pitch`, `roll`, `settle`, `radius` | works out a place and sets it by entity.setPos, attachTo and appearance, which have rows; the gap is measured | proof_build: game: a ray finds the hood, the roof and the street under it, and a cone let down on each stands where the ray met it |
| `place.settle` | the call, `freeze` | lets it fall and says what it rests on | scale: a cone dropped on a crate at 4 comes to rest on top of it |
| `place.undo` | the call | puts things where they were | placement: fit reads back and says whether it landed; undo puts it back |
| `practical.take` | the call, `at`, `camera`, `colour`, `target`, `control`, `storyMode`, `settleMs` | a lamp for a picture, taken away again | none on record |
| `prefab.build` | the call, `root`, `parts`, `at`, `heading`, `pitch`, `roll`, `rot`, `hold`, `name`, `shows` | makes a thing of several | the call, `root`, `parts`, `at`, `name`: live_proofs: game: parts of an assembly are changed, hidden and cloned, each read back alone; `heading`: prefab: game: the player sits at the wheel of the hidden root before, during and after a drive; `rot`: prefab: game: the owner's example, a vehicle made of small buildings |
| `Vehicle.popTyres` | the call | each wheel is read back | handy: all four tyres go flat, and repair makes them whole |
| `spawn.onStreet` | the call, `count`, `way`, `aheadM`, `of`, `gapM` | makes vehicles, and where each stands and how it is turned is read back | street_cars: a road block closes the street from kerb to kerb |
| `Entity.turn` | the call, `pitch`, `roll`, `heading`, `rot`, `hold` | how it is turned is read back from its rotation, and once a loose thing lies still | none on record |
| `Ped.sitOn` | the call, `clip`, `seconds` | where the hips are is read back from the bones | handy: four people sit on four chairs round a table, and one gets up |
| `me.putAway` | the call | the hand and what shows on the body are read back | handy: a pistol is put away out of sight, then given up |
| `Ped.putAway` | the call, `hide` | the hand and what shows on the body are read back | handy: a pistol is put away out of sight, then given up |
| `me.dropWeapon` | the call | what they carry is read back | handy: a pistol is put away out of sight, then given up |
| `Ped.dropWeapon` | the call, `leave` | what they carry is read back | handy: a pistol is put away out of sight, then given up |
| `me.invincible` | the call | whether the player can be damaged is read back | cues: game: the other cues, each played, read from the game and undone |
| `prefab.wall` | the call, `of`, `toward`, `widthM`, `heightM`, `aheadM`, `at`, `heading` | makes a thing of several | prefab_several: a wall of crates stands between the player and a car |
| `prefab.ramp` | the call, `heightM`, `widthM`, `at`, `heading`, `aheadM`, `of`, `change` | makes a thing of several | the call, `heightM`, `at`, `heading`: prefab_several: a ramp is as high as asked, and twice as high when asked again; `change`: prefab_several: a circle and a ramp are changed in place: twice as big, the old one gone |
| `prefab.car` | the call, `body`, `cabin`, `base`, `at`, `heading`, `pitch`, `roll`, `rot`, `hold`, `lengthM`, `windows`, `inside`, `wheel`, `name` | makes a car of other things | the call, `body`, `cabin`, `at`, `heading`, `name`: prefab: the wheels of a car made of buildings show their outer face on both sides; `windows`: prefab: game: a car made of buildings with pink windows covers the hidden car, and its pink comes and goes |
| `Entity.scale` | the call | appearance() with this one setting; the value is that call's row | none on record |
| `Entity.alpha` | the call | appearance() with this one setting; the value is that call's row | none on record |
| `Entity.resetAlpha` | the call | appearance() with this one setting; the value is that call's row | none on record |
| `Entity.visible` | the call | appearance() with this one setting; the value is that call's row | prefab: game: a car made of buildings with pink windows covers the hidden car, and its pink comes and goes |
| `Entity.collision` | the call | appearance() with this one setting; the value is that call's row | none on record |
| `Entity.tint` | the call | appearance() with this one setting; the value is that call's row | materials: colour in the picture: the same on a wall with a tint of its own as on one without |
| `Entity.lights` | the call | appearance() with this one setting; the value is that call's row | none on record |
| `Vehicle.doors` | `instant` | at once or as the door swings | none on record |
| `Entity.push` | the call, `kmh`, `direction`, `toward`, `up`, `spin` | a shove; the speed and the way are read | quick: a pushed car moves, a frozen one is told |
| `Rope.setLength` | the call, `seconds` | winds the rope; no native says its length, so the distance of its two ends is measured | ropes: game: a bike on a rope hangs, is winched up and falls when the rope is cut |
| `Vehicle.tow` | the call, `by`, `lengthM`, `lift` | hangs one behind the other; the tie is read | ropes: game: a tow truck, a trailer and a rope each take something behind, pull it and let go |
| `Ped.usePoint` | the call, `warp` | sends someone to a spot of the game | proofs: proofs: a clip and a spot: what a man plays and where he sits are read from him |
| `spatial.regions` | the call, `confirm`, `colour` | changes a thing for the length of one picture and puts it back | the call: correct: in the game: a scene of a car and three panels is corrected with keepBest: a round that knocks one part away is rolled back, the next is kept, and undo restores every part and the picture; `confirm`: spatial: material regions of a car: consistent with its box, the glass confirmed in the picture and not where another material is |
| `spatial.inPicture` | the call | changes a thing for the length of one picture and puts it back | proof_direct: game: a car shelled with panels, seen from the front: the panel of that side is in the picture where its box says, and a crate beside it does not pass for it |
| `Ped.speak` | the call, `variant`, `voice`, `target`, `style` | a line of the game; that they talk is read | proof_direct: game: a recorded line is heard from the player by the game's own word for it, ends by itself, and a line that voice lacks never starts |
| `stage.motionTake` | the call, `confirmClearStage` | a rehearsal with things that are taken away again | none on record |
| `story.holdSaves` | `everyone`, `keepStory` | whose hold ends, and whether a changed story may be saved | none on record |
| `mission.play` | the call | people, cars and marks come and go again; a mission of five stages played to its end shows it, and one stopped half way | missions: game: a mission of five stages is played to its end: a stage fails when its time is up, is tried again from the checkpoint, and the rest is won |
| `mission.stop` | the call | people, cars and marks come and go again; a mission of five stages played to its end shows it, and one stopped half way | missions: game: a mission of five stages is played to its end: a stage fails when its time is up, is tried again from the checkpoint, and the rest is won |
| `mission.play` | `begin` | at once, or once the player comes to its mark | none on record |
| `mission.play` | `stay` | it is played on without the agent; tools/check/check-resident.mjs kills the server that made it and plays it to its end | none on record |
| `routines.start` | the call, `stay`, `with`, `for`, `undo`, `replace` | starts a script; what it does in the world is up to that script, and its check starts, lists and stops one | none on record |
| `routines.stop` | the call, `keep` | ends it and takes back what it made, or leaves that in the world | routines: a rule that stays is held beyond two hours, and one without stay says that it was cut to two |
| `routines.again` | the call | starts what is on file; tools/tests/resident.test.mjs ends the program and starts it again | none on record |
| `mission.answer` | the call | the answer to a choice, given in the player's place | missions: game: a mission of your own is stopped half way, one answers a question, and one where somebody sees the player is lost |
| `timeline.start` | the call, `duration`, `tracks`, `inputs`, `params`, `cues`, `loop`, `hold`, `sheet`, `restoreScene` | moves things for a while; every frame is traced | the call, `duration`, `tracks`, `cues`: controls: game: work under way stands still in a pause and goes on afterwards, as it does without one; `hold`: live_proofs: game: when a timeline ends or is stopped the very next picture is the game's own camera, where it was before; one that holds keeps it |
| `controller.start` | the call, `duration`, `tracks`, `inputs`, `params`, `cues`, `loop` | moves things for a while; every frame is traced | timeline: attachment re-offset and jitter game |
| `film.take` | the call, `seconds`, `frames`, `fps`, `world`, `camera`, `spline`, `actors`, `time`, `weather`, `values`, `sound`, `cues`, `final`, `hud` | plays a scene from one description and puts it back; the report has each event's own time, and where everybody and the camera stood in every frame | film: game: after a change of the camera only those frames are filmed again, and no join is larger than a step of the take |
| `film.rehearse` | the call, `seconds`, `frames`, `fps`, `world`, `camera`, `spline`, `actors`, `time`, `weather`, `values`, `sound`, `cues`, `hud` | the same scene once, small, and put back | none on record |
| `film.shoot` | the call, `seconds`, `fps`, `camera`, `actors`, `time`, `values`, `cues`, `each`, `spline`, `world`, `hud` | sets each frame of a shot, reads it back in the game, and puts the scene back | the call, `seconds`, `camera`, `actors`: face_hold: game: every frame of a film has the lips of its moment, the same as in the live line; `fps`: film: film: a wrong shot is told before anything is touched, and a right one is measured; `time`: film: film: a rehearsal sets and reads back every frame, and puts the scene back; `hud`: film: game: the wanted star, the small map and a mission text are in the pictures of a take only when it asks for the signs |
| `film.stop` | the call | ends the take that is being filmed; the scene is put back | film: game: a filmed person with moving bones is confirmed in every frame, comes out the same twice, and a stopped take goes on |
| `cam.orbit` | the call, `seconds`, `radius`, `height`, `degrees`, `direction`, `startDeg`, `bone`, `lookHeight`, `fov`, `bob`, `follow` | a moving shot; every frame is traced | proof_direct: game: an orbit goes once round the player at its distance, looking at him in every frame, and a half turn goes half round |
| `cam.push` | the call, `seconds`, `height`, `direction`, `bone`, `lookHeight`, `fov`, `from`, `to`, `angleDeg`, `ease` | a moving shot; every frame is traced | proofs: proofs: the camera is held, moved in, checked and given back, and each shot is where its name says, read from the picture's own camera |
| `cam.flyover` | the call, `seconds`, `height`, `fov`, `ease`, `lookAt`, `arc` | a moving shot; every frame is traced | proofs: proofs: the camera is held, moved in, checked and given back, and each shot is where its name says, read from the picture's own camera |
| `cam.establish` | the call, `seconds`, `fov`, `angleDeg`, `elevationDeg`, `sky`, `drift`, `distance` | a moving shot; every frame is traced | proofs: proofs: the camera is held, moved in, checked and given back, and each shot is where its name says, read from the picture's own camera |
| `cam.inspect` | the call, `angles`, `elevationDeg`, `fov`, `aspect`, `margin`, `planOnly`, `pictures` | a camera from several sides, given back | proofs: proofs: the camera is held, moved in, checked and given back, and each shot is where its name says, read from the picture's own camera |
| `Venue.start` | the call | sets people to work in a place | none on record |
| `Venue.fill` | the call | sets people to work in a place | none on record |
| `vision.take` | the call, `name`, `seconds`, `act`, `perSecond`, `maxWidth`, `film`, `dir`, `hide`, `quick` | pictures for the judge; hidden people are shown again | the call, `dir`: vision_judge: judge: a person who faces away, stands behind a wall, floats or is cut off is told from the same person right; `seconds`, `act`, `perSecond`: vision_judge: judge: getting in and driving off is told in its order, and a clip that begins too late does not show it |
| `vision.check` | the call, `cast`, `seconds`, `act`, `perSecond`, `attach`, `dir` | a verdict on the view; hidden people are shown again | vision_verdict: vision.check: a red car is right, a blue one is wrong with a repair, and the repair makes it right |
| `vision.repair` | the call, `rounds`, `attach` | runs the repairs a verdict names, and looks again | vision_verdict: vision.check: a red car is right, a blue one is wrong with a repair, and the repair makes it right |
| `vision.frame` | the call, `size`, `side`, `from`, `close`, `keep`, `fov` | a camera that shows them; where it stands is read back | vision_verdict: vision.check: a red car is right, a blue one is wrong with a repair, and the repair makes it right |
| `vision.bring` | the call, `far` | moves people and things to another place together, with the player and the camera; where they stand is read back | vision_verdict: vision.bring: somebody is taken to the beach, the player along with them |
| `vision.settle` | the call | straight down onto what is under it; the gap is measured again | vision_verdict: vision.settle: a crate that hangs still in the air stands on what is under it |
| `Ped.pointAt` | the call, `arm` | an arm at something; how far off it is is read from the bones | vision_verdict: ped.pointAt: an arm points within 15 degrees of a place beside and in front |
| `Ped.say` | the call, `voice`, `rate`, `volume`, `range`, `wait`, `face`, `subtitle` | says a sentence once | the call, `volume`, `face`: face_hold: game: a face held at a phase is the same face each time, whatever the game does with it; `voice`, `wait`: proofs: proofs: the data on file is true of the game: weapons, people and places found by a word; `range`: voice: game: a sentence of our own is heard at the actor, weaker from a real distance and not at all out of range |
| `sound.play` | the call, `at`, `on`, `offset`, `volume`, `range`, `loop`, `stay` | plays a file | setters: readback, asked again about cars, guns and fields: set, refused and restored, read by the same call without a value |
| `sound.stop` | the call | ends a sound | proofs: proofs: the data on file is true of the game: weapons, people and places found by a word |
| `hud.title` | the call, `at`, `bold`, `color`, `colour`, `fade`, `font`, `italic`, `name`, `seconds`, `shadow`, `size`, `type` | words drawn for a while; the frames they were drawn in are counted | the call, `at`, `fade`, `font`, `name`, `seconds`, `type`: hud_title: a title is drawn frame after frame, fades and goes by itself; `color`: hud_title: a title that makes no sense is refused, and a font nobody has is said |
| `Vehicle.roof` | `instant` | at once or as the roof folds | setters: readback, what players ask for: set, refused and restored, each read by another way |
| `wardrobe.wear` | `fit` | whether the pieces are made to lie right on each other | clothes_fit: clothes: an inner garment that goes through the outer one gets a copy that does not, and the game reads it |
| `wardrobe.fit` | the call | pieces get a copy of their shape or another version; the game's reading of the copy and what still shows are looked at | clothes_fit: clothes: an inner garment that goes through the outer one gets a copy that does not, and the game reads it |
| `wardrobe.undress` | the call | all clothes off or on again; the pieces are read | proofs: proofs: looks, body and clothes of one person are changed, copied, taken off and put back |
| `wardrobe.dress` | the call | all clothes off or on again; the pieces are read | materials: colour on a person: after a change of clothes a restore leaves the new garments as they came |
| `wardrobe.restore` | the call | all clothes off or on again; the pieces are read | none on record |
| `wardrobe.body` | the call, `control` | ped.setBody for the player | proofs: proofs: looks, body and clothes of one person are changed, copied, taken off and put back |
| `Group.scenario` | the call | the same as for one person, for each of them | proofs: proofs: a group walks, is held, let go, laid out, turned, frozen and set to something as one, and a scene takes it along |
| `Group.delete` | the call, `deleteEntities` | the same as for one person, for each of them | proofs: proofs: a group walks, is held, let go, laid out, turned, frozen and set to something as one, and a scene takes it along |
| `Assembly.move` | `heading`, `pitch`, `roll`, `rot`, `hold` | turns the root as entity.setPos does, which reads it back | none on record |
| `Assembly.clone` | the call, `heading`, `pitch`, `roll`, `rot`, `hold`, `name` | makes the same thing again | none on record |
| `game.when` | the call, `name`, `then`, `once`, `times`, `heldMs`, `cooldownMs`, `for`, `until`, `while`, `onStop`, `stay`, `debounceMs`, `forMs`, `replace`, `keep` | calls that wait inside the game for something to happen | proofs: proofs: rules fire on what happens and stop when told, a calm man stays where another runs, and a change is undone from its journal |
| `game.stopRule` | the call | ends the waiting | proofs: proofs: rules fire on what happens and stop when told, a calm man stays where another runs, and a change is undone from its journal |
| `trace.start` | the call, `include`, `duration` | listens for a while; the game itself stays as it is | proofs: proofs: the game's own calls, scripts, memory and running numbers are read as they are |
| `trace.stop` | the call, `force` | listens for a while; the game itself stays as it is | proofs: proofs: the game's own calls, scripts, memory and running numbers are read as they are |
| `picture.free` | the call | gives a place in memory back; the list says it | live_proofs: game: what the player carries is counted, and the story graph and loaded pictures are read |
| `mesh.free` | the call | gives a place in memory back; the list says it | proofs: proofs: a shape, a picture and a paint are there in the picture, and not once they are given back |
| `scripts.call` | the call | a method of the game's own objects, which promises nothing | proof_world: game: methods of a scene called by name do what they say: paused it stands still, at a fifth of the rate it runs slower, and a released one is refused |
| `scripts.release` | the call | a method of the game's own objects, which promises nothing | scenes: scene recipe roles are compared with the roles bound during playback |
| `scene.start` | the call, `groups`, `entities`, `rules` | a cast with its rules, and its end | proofs: proofs: a group walks, is held, let go, laid out, turned, frozen and set to something as one, and a scene takes it along |
| `scene.stop` | the call, `cleanup` | a cast with its rules, and its end | proofs: proofs: a group walks, is held, let go, laid out, turned, frozen and set to something as one, and a scene takes it along |
| `scene.back` | the call, `added` | puts back what other calls set; each has a row of its own, and its check reads the whole scene again | scene_state: scene.keep and scene.back: moved, killed, deleted and added things are as they were, and again |

No check on record passes these to their call: `shot cutSettleMs`, `me.teleport near`, `me.teleport spotM`, `me.teleport way`, `me.teleport watchMs`, `me.teleport holdMs`, `me.teleport rollback`, `me.goto within`, `me.goto vehicle`, `me.goto exact`, `me.give equip`, `me.give fillAmmo`, `me.give count`, `me.give fit`, `Ped.give equip`, `Ped.give fillAmmo`, `Ped.give count`, `Ped.give fit`, `Ped.getIn seat`, `Ped.getIn pace`, `me.switchTo keepPosition`, `me.press amount`, `me.press control`, `Entity.setPos pitch`, `Entity.setPos roll`, `Entity.setPos rot`, `Entity.setPos hold`, `Entity.attachTo rotOrder`, `Ped.scenario`, `Ped.fly follow`, `Ped.fly behindM`, `Ped.fly speedKmh`, `Ped.fly altitude`, `Ped.fly liftIfGrounded`, `Ped.stop immediate`, `spawn.vehicle pitch`, `spawn.vehicle roll`, `spawn.vehicle rot`, `spawn.vehicle hold`, `spawn.ped pitch`, `spawn.ped roll`, `spawn.ped rot`, `spawn.ped facing`, `spawn.ped tags`, `spawn.peds cols`, `spawn.peds heading`, `spawn.peds pitch`, `spawn.peds roll`, `spawn.peds rot`, `spawn.peds facing`, `spawn.peds name`, `spawn.peds tags`, `spawn.peds count`, `spawn.bodyguard type`, `spawn.bodyguard weapons`, `spawn.bodyguard toughness`, `spawn.bodyguard model`, `spawn.bodyguard at`, `spawn.bodyguard count`, `me.toEdge toward`, `me.toEdge backM`, `Group.act seconds`, `cam.lookOut sweepDeg`, `cam.lookOut heading`, `cam.lookOut pitchDeg`, `cam.lookOut fov`, `cam.behind distanceM`, `cam.behind turn`, `cam.behind fov`, `film.passBy of`, `film.passBy seconds`, `film.passBy speedKmh`, `film.passBy reverse`, `film.passBy distanceM`, `film.passBy fps`, `film.passBy maxWidth`, `film.walk of`, `film.walk distanceM`, `film.walk heading`, `film.walk fps`, `film.walk maxWidth`, `spawn.model facing`, `spawn.model pitch`, `spawn.model roll`, `spawn.model rot`, `spawn.model hold`, `spawn.models shape`, `spawn.models spacing`, `spawn.models heading`, `spawn.models pitch`, `spawn.models roll`, `spawn.models freeze`, `anim.play blendIn`, `anim.play blendOut`, `anim.play phase`, `anim.play flags`, `anim.play filter`, `anim.scene.play vars`, `anim.scene.play origin`, `anim.scene.play flags`, `anim.scene.play beats`, `anim.scene.play reset`, `anim.scene.create flags`, `scripts.stop force`, `hooks.watch inspectObjects`, `hooks.watch all`, `hooks.override`, `hooks.override mode`, `hooks.override value`, `hooks.override valueType`, `hooks.stop force`, `hooks.clear`, `hooks.clear force`, `world.brawl radius`, `world.brawl max`, `world.rope look`, `world.rope thicknessM`, `world.rope pulls`, `world.staff people`, `world.staff radius`, `world.staff warp`, `world.sides player`, `game.hud x`, `game.hud y`, `game.every while`, `game.every onStop`, `game.every replace`, `game.resume choose`, `game.lightStudy`, `game.lightStudy region`, `game.lightStudy targetLuma`, `game.lightStudy settleMs`, `game.lightStudy take`, `native.NAME`, `native.call ret`, `native.call unsafe`, `native.batch read`, `native.batch unsafe`, `anim.pair durationMs`, `anim.pair place`, `anim.pair hold`, `anim.pair withinM`, `anim.pair bone`, `anim.perform attempts`, `anim.perform checkMs`, `anim.load fps`, `anim.load move`, `anim.load path`, `anim.load base`, `anim.load clip`, `anim.load instead`, `anim.compose hands`, `anim.compose say`, `anim.compose over`, `anim.compose face`, `anim.compose at`, `anim.compose ground`, `anim.compose as`, `blocking.take`, `blocking.take tolM`, `blocking.take tolDeg`, `Ped.ragdoll toward`, `Ped.ragdoll kmh`, `cue.play at`, `cue.play count`, `cue.play seconds`, `cue.play strength`, `Door.open away`, `Door.open toward`, `Door.open hold`, `Ped.pose bone`, `fx.play bone`, `fx.play colour`, `fx.play alpha`, `fx.play rot`, `lamp.on`, `lamp.on from`, `lamp.on distance`, `lamp.on brightness`, `lamp.on colour`, `lamp.on reach`, `lamp.on seconds`, `lamp.on stay`, `lamp.set`, `lamp.set brightness`, `lamp.set colour`, `lamp.set reach`, `lamp.set seconds`, `lamp.set on`, `lamp.off`, `Ped.mood seconds`, `Ped.mood body`, `Ped.mood force`, `Ped.holdFace speed`, `Ped.holdFace loop`, `Ped.holdFace brows`, `Ped.holdFace fade`, `Ped.holdFace time`, `Ped.holdFace step`, `Ped.lips seconds`, `Ped.lips jaw`, `Ped.lips speed`, `Ped.lips loop`, `Ped.lips sound`, `Ped.lips strength`, `Ped.shoot friends`, `phone.message`, `phone.message from`, `phone.message name`, `phone.message answers`, `phone.message seconds`, `phone.message quiet`, `phone.clear`, `phone.call`, `phone.call from`, `phone.call name`, `phone.call lines`, `phone.call voice`, `phone.call subtitles`, `phone.call answer`, `phone.call hangUp`, `phone.hangUp`, `phone.screen`, `phone.screen title`, `phone.screen text`, `phone.screen picture`, `phone.screen color`, `phone.screen background`, `phone.screen accent`, `phone.screen stay`, `hud.visible stay`, `Ped.calm clearTasks`, `journey.drive style`, `journey.drive settleMs`, `journey.drive everyMs`, `law.setWanted remembered`, `law.dispatch wanted`, `law.patrol car`, `law.patrol officers`, `law.patrol siren`, `law.patrol from`, `law.patrol speedKmh`, `anim.layer filter`, `anim.layer hold`, `anim.layer durationMs`, `anim.layer blendIn`, `anim.layer blendOut`, `anim.layer flags`, `anim.layer fields`, `Entity.setMaterial scope`, `Entity.setMaterial path`, `Entity.color keep`, `Entity.color shader`, `mesh.spawn pitch`, `mesh.spawn roll`, `mesh.spawn rot`, `mesh.spawn collision`, `Ped.goTo pace`, `Ped.goTo withinM`, `Ped.goAway pace`, `Ped.goAway from`, `Ped.follow pace`, `Ped.follow distanceM`, `Ped.patrol pace`, `Ped.patrol loop`, `Ped.hand offset`, `Ped.hand rot`, `Ped.handsUp facing`, `Ped.handsUp seconds`, `Ped.cower from`, `Ped.takeCover radius`, `Ped.takeCover pace`, `Ped.takeCover seconds`, `Ped.jump toward`, `Ped.throw seconds`, `Ped.carry walk`, `Ped.carry lift`, `Entity.setPicture shader`, `Entity.setPicture slot`, `Entity.setPicture size`, `Entity.setPicture fit`, `picture.hang pitch`, `picture.hang roll`, `picture.hang rot`, `picture.hang shape`, `picture.hang fit`, `place.fit align`, `place.fit inset`, `place.fit gap`, `place.fit offset`, `place.fit rot`, `place.fit attach`, `place.fit tolM`, `place.align align`, `place.align inset`, `place.align gap`, `place.align scale`, `place.align offset`, `place.align rot`, `place.align attach`, `place.snap rot`, `place.snap attach`, `place.snap tolM`, `place.around inset`, `place.around scale`, `place.around attach`, `place.on rot`, `place.on heading`, `place.on pitch`, `place.on roll`, `place.on radius`, `place.settle freeze`, `practical.take`, `practical.take at`, `practical.take camera`, `practical.take colour`, `practical.take target`, `practical.take control`, `practical.take storyMode`, `practical.take settleMs`, `prefab.build pitch`, `prefab.build roll`, `prefab.build hold`, `prefab.build shows`, `spawn.onStreet count`, `spawn.onStreet of`, `spawn.onStreet gapM`, `Entity.turn`, `Entity.turn pitch`, `Entity.turn roll`, `Entity.turn heading`, `Entity.turn rot`, `Entity.turn hold`, `Ped.sitOn clip`, `Ped.sitOn seconds`, `Ped.putAway hide`, `Ped.dropWeapon leave`, `prefab.wall widthM`, `prefab.wall heightM`, `prefab.wall aheadM`, `prefab.wall at`, `prefab.wall heading`, `prefab.ramp widthM`, `prefab.ramp aheadM`, `prefab.ramp of`, `prefab.car base`, `prefab.car pitch`, `prefab.car roll`, `prefab.car rot`, `prefab.car hold`, `prefab.car lengthM`, `prefab.car inside`, `prefab.car wheel`, `Entity.scale`, `Entity.alpha`, `Entity.resetAlpha`, `Entity.collision`, `Entity.lights`, `Vehicle.doors instant`, `Entity.push direction`, `Entity.push toward`, `Entity.push spin`, `Vehicle.tow lift`, `Ped.usePoint warp`, `spatial.regions colour`, `Ped.speak variant`, `Ped.speak voice`, `Ped.speak target`, `Ped.speak style`, `stage.motionTake`, `stage.motionTake confirmClearStage`, `story.holdSaves everyone`, `story.holdSaves keepStory`, `mission.play begin`, `mission.play stay`, `routines.start`, `routines.start stay`, `routines.start with`, `routines.start for`, `routines.start undo`, `routines.start replace`, `routines.stop keep`, `routines.again`, `timeline.start inputs`, `timeline.start params`, `timeline.start loop`, `timeline.start sheet`, `timeline.start restoreScene`, `controller.start inputs`, `controller.start params`, `controller.start cues`, `controller.start loop`, `film.take seconds`, `film.take frames`, `film.take fps`, `film.take world`, `film.take camera`, `film.take spline`, `film.take actors`, `film.take time`, `film.take weather`, `film.take values`, `film.take cues`, `film.take hud`, `film.rehearse`, `film.rehearse seconds`, `film.rehearse frames`, `film.rehearse fps`, `film.rehearse world`, `film.rehearse camera`, `film.rehearse spline`, `film.rehearse actors`, `film.rehearse time`, `film.rehearse weather`, `film.rehearse values`, `film.rehearse sound`, `film.rehearse cues`, `film.rehearse hud`, `film.shoot values`, `film.shoot cues`, `film.shoot each`, `film.shoot spline`, `film.shoot world`, `cam.orbit direction`, `cam.orbit startDeg`, `cam.orbit bone`, `cam.orbit lookHeight`, `cam.orbit fov`, `cam.orbit bob`, `cam.orbit follow`, `cam.push direction`, `cam.push bone`, `cam.push lookHeight`, `cam.push fov`, `cam.push angleDeg`, `cam.push ease`, `cam.flyover height`, `cam.flyover fov`, `cam.flyover ease`, `cam.establish distance`, `cam.inspect elevationDeg`, `cam.inspect fov`, `cam.inspect aspect`, `cam.inspect margin`, `cam.inspect planOnly`, `cam.inspect pictures`, `Venue.start`, `Venue.fill`, `vision.take name`, `vision.take maxWidth`, `vision.take film`, `vision.take hide`, `vision.take quick`, `vision.check seconds`, `vision.check act`, `vision.check perSecond`, `vision.check attach`, `vision.check dir`, `vision.repair rounds`, `vision.repair attach`, `vision.frame size`, `vision.frame side`, `vision.frame from`, `vision.frame close`, `vision.frame keep`, `vision.frame fov`, `vision.bring far`, `Ped.pointAt arm`, `Ped.say rate`, `Ped.say subtitle`, `sound.play on`, `sound.play offset`, `sound.play stay`, `hud.title bold`, `hud.title colour`, `hud.title italic`, `hud.title shadow`, `hud.title size`, `wardrobe.restore`, `wardrobe.body control`, `Assembly.move heading`, `Assembly.move pitch`, `Assembly.move roll`, `Assembly.move rot`, `Assembly.move hold`, `Assembly.clone`, `Assembly.clone heading`, `Assembly.clone pitch`, `Assembly.clone roll`, `Assembly.clone rot`, `Assembly.clone hold`, `Assembly.clone name`, `game.when times`, `game.when heldMs`, `game.when cooldownMs`, `game.when until`, `game.when while`, `game.when onStop`, `game.when stay`, `game.when debounceMs`, `game.when forMs`, `game.when replace`, `game.when keep`, `trace.start include`, `trace.stop force`, `scene.start entities`, `scene.start rules`, `scene.stop cleanup`, `scene.back added`.

## Changes nothing

- `log` (the call): writes to the answer of the script, not to the game
- `check` (the call): writes to the answer of the script, not to the game
- `shot` (`maxWidth`, `overlay`, `fresh`, `format`, `quality`, `save`, `attach`, `frames`, `hdr`, `shows`, `verdict`): how the picture is taken and kept
- `Ped.getOut` (`seconds`): how long it is waited for
- `Entity` (the call): the name of a group of calls; each has a line of its own
- `Ped` (the call): the name of a group of calls; each has a line of its own
- `Vehicle` (the call): the name of a group of calls; each has a line of its own
- `looks` (the call): the name of a group of calls; each has a line of its own
- `hooks` (the call): the name of a group of calls; each has a line of its own
- `mem` (the call): the name of a group of calls; each has a line of its own
- `native` (the call): the name of a group of calls; each has a line of its own
- `Entity.materials` (the call, `params`, `textures`, `onlyNamed`): reads; at most it asks the game to load the model it reads from
- `Entity.exists` (the call): reads
- `Entity.pos` (the call): reads
- `Entity.heading` (the call): reads
- `Entity.speed` (the call): reads
- `Entity.model` (the call): reads
- `Entity.health` (the call): reads
- `Entity.info` (the call): reads
- `Entity.inspect` (the call): reads
- `Entity.resolve` (the call): reads
- `Entity.attachments` (the call): reads
- `Ped.probe` (the call): reads
- `Entity.distance` (the call): reads
- `Entity.spot` (the call): reads
- `me.lookingAt` (the call, `kind`, `maxM`, `wideDeg`): reads
- `Entity.spot` (`ahead`, `right`, `up`, `heading`): which place is worked out
- `world.spot` (the call, `heading`, `toward`, `ahead`, `right`, `up`): which place is worked out
- `Ped.looks` (the call): reads
- `Ped.body` (the call): reads
- `Ped.scenarioState` (the call): reads
- `Ped.metaped` (the call): reads
- `Ped.vehicle` (the call): reads
- `Ped.seat` (the call): reads
- `Ped.isPlayer` (the call): reads
- `Ped.hold` (`waitMs`): how long it is waited for
- `Ped.behavior` (the call): without a setting it changes nothing
- `Ped.fly` (`wait`, `seconds`): how long it is waited for
- `Ped.stop` (`waitMs`): how long it is waited for
- `Vehicle.seats` (the call): reads
- `Vehicle.occupants` (the call): reads
- `Vehicle.driver` (the call): reads
- `Vehicle.type` (the call): reads
- `Vehicle.topSpeed` (the call): reads
- `Vehicle.facts` (the call): reads
- `entity` (the call): finds something again
- `looks.list` (the call): reads
- `looks.query` (the call): reads
- `looks.find` (the call): reads
- `looks.save` (the call): reads
- `looks.worn` (the call): reads
- `looks.query` (`has`, `lacks`, `where`, `limit`): what is looked for
- `looks.find` (`has`, `lacks`, `query`, `where`, `limit`): what is looked for
- `cam.status` (the call): reads
- `anim.resolve` (`actor`): for whom it is looked up
- `scripts.callers` (`id`): which function is meant
- `anim.resolve` (the call): reads
- `anim.scenarios` (the call): reads
- `anim.state` (the call): reads
- `anim.playing` (the call): reads
- `anim.scene.play` (`wait`, `read`, `checkCast`, `timeoutMs`): what is waited for and read
- `anim.scene.describe` (the call): reads
- `anim.composed` (the call): reads
- `Assembly.inspect` (the call): reads
- `scripts.threads` (the call): reads
- `scripts.describe` (the call): reads
- `scripts.status` (the call): reads
- `scripts.callers` (the call, `limit`): reads
- `hooks.read` (the call, `name`, `native`, `scriptHash`, `since`, `limit`): reads
- `hooks.events` (the call, `name`, `native`, `scriptHash`, `since`, `limit`): reads
- `hooks.top` (the call, `name`, `native`, `scriptHash`, `since`, `limit`, `max`): reads
- `hooks.list` (the call): reads
- `hooks.methods` (the call, `limit`, `ms`, `script`, `method`, `source`): reads
- `hooks.status` (the call): reads
- `mem.module` (the call): reads
- `mem.base` (the call): reads
- `mem.read` (the call, `count`): reads
- `mem.deref` (the call, `size`, `finalType`): reads
- `mem.scan` (the call, `limit`, `from`, `size`): reads
- `mem.write` (`type`, `confirm`, `allowCode`): how the value is written, and that it is meant
- `world.scan` (the call, `radius`, `hops`, `max`, `kinds`, `pools`, `extra`, `as`): reads
- `world.vehicles` (the call, `street`): reads
- `world.peds` (the call, `female`, `human`): reads
- `world.pools` (the call, `kinds`, `radius`, `limit`, `center`, `minDistance`, `models`, `alive`, `mission`): reads
- `world.footing` (the call, `settleS`, `way`): reads
- `world.ropes` (the call, `on`): reads
- `world.activity` (the call, `radius`, `animals`): reads
- `world.survey` (the call, `radius`, `limit`, `center`, `kinds`): reads
- `world.select` (the call, `from`, `kind`, `withinM`, `side`, `role`, `owner`, `model`): reads
- `world.changes` (the call, `minMoveM`, `minTurnDeg`): reads
- `world.surfaces` (the call, `near`, `load`, `waitMs`, `top`, `bottom`, `visit`): reads
- `world.raycast` (the call, `flags`, `ignore`, `solid`, `load`, `waitMs`): reads
- `world.interior` (the call, `load`, `waitMs`): reads
- `world.listBlips` (the call): reads
- `world.ground` (the call, `layer`, `near`, `load`, `waitMs`, `visit`): reads
- `world.path` (the call, `ped`): reads
- `world.lookValue` (the call): reads
- `world.fire` (`wait`): whether it is waited for
- `world.field` (the call): without a value it reads
- `game.adapt` (the call, `again`, `retry`, `exe`, `prepare`): gives the addon its addresses in a new build; nothing of the game's own changes, and game.build says what is on
- `game.clock` (the call): without a time it reads; with one it is game.setClock
- `game.job` (the call): reads
- `game.jobs` (the call): reads
- `game.paused` (the call): reads
- `game.resume` (`seconds`): how long it tries
- `game.dialogs` (the call): without a setting it reads
- `native.list` (the call, `of`): reads
- `native.info` (the call): reads
- `facts.find` (the call, `kind`, `kinds`, `limit`, `game`, `relax`): the knowledge base, not the game
- `facts.query` (the call, `where`, `sort`, `select`, `limit`, `group`, `near`, `within`, `query`, `explain`, `measure`): the knowledge base, not the game
- `facts.count` (the call, `by`): the knowledge base, not the game
- `facts.vehicles` (the call): the knowledge base, not the game
- `facts.weapons` (the call): the knowledge base, not the game
- `facts.places` (the call): the knowledge base, not the game
- `facts.peds` (the call): the knowledge base, not the game
- `anim.load` (`save`): also writes it as a file on this PC
- `anim.compose` (`save`, `load`): also writes it as a file on this PC, or only plans it
- `capture.observe` (the call, `frames`, `everyMs`, `maxWidth`, `maxAgeMs`, `overlay`, `region`, `threshold`, `inside`, `ignoreMoving`, `ignoreShading`, `tint`, `previous`): takes pictures
- `Ped.condition` (the call): without a setting it reads
- `intent.expect` (the call): reads, or notes how to go back
- `intent.journal` (the call): reads, or notes how to go back
- `cue.playing` (the call): reads
- `cue.list` (the call): reads
- `Vehicle.handling` (the call): without a value it reads
- `Vehicle.horn` (`wait`): whether the call waits for the end
- `Entity.field` (the call): without a value it reads
- `weapons.stats` (the call): without a value it reads
- `Ped.magazine` (the call): without a value it reads
- `Ped.faceBones` (the call): it reads
- `Vehicle.fit` (`any`): whether a part of another kit may be tried
- `hud.objective` (`title`): only a hint has one
- `phone.message` (`wait`): how long an answer is waited for
- `phone.messages` (the call, `inside`): reads
- `phone.contacts` (the call): reads
- `phone.call` (`ring`): how long an answer is waited for
- `Ped.ammo` (the call): reads
- `Ped.items` (the call): reads
- `law.officers` (the call): reads
- `anim.layer` (`checkMs`, `confirm`): how it is looked at
- `Entity.setMaterial` (the call): without an option it changes nothing
- `Entity.restoreMaterials` (`param`): which change is taken back
- `mesh.load` (the call, `picture`, `heightM`, `up`, `gloss`): reads a file
- `Ped.goTo` (`wait`, `seconds`): how long it is waited for
- `Ped.goAway` (`wait`, `seconds`): how long it is waited for
- `Ped.follow` (`seconds`): how long it is waited for
- `Ped.takeCover` (`wait`): how long it is waited for
- `place.settle` (`timeoutMs`): how long it is waited for
- `practical.plan` (the call, `at`, `camera`, `colour`, `target`, `control`, `settleMs`, `storyMode`): works a lamp out and makes nothing
- `Entity.rot` (the call): reads how it is turned
- `Entity.appearance` (the call): without a setting it changes nothing
- `Vehicle.doors` (the call): without a setting it reads
- `Vehicle.lights` (the call): without a setting it reads
- `Rope.read` (the call): reads
- `Ped.doing` (the call): reads
- `Entity.viewBox` (the call): without a box it reads
- `spatial.regions` (`lod`, `scale`, `threshold`, `settleMs`, `maxWidth`): how it is measured
- `spatial.inPicture` (`threshold`, `settleMs`, `maxWidth`, `boxOf`): how it is measured
- `spatial.inShot` (the call, `occlusion`, `camera`): reads
- `story.pass / leave / fail / skip / retry / restart` (the call): six calls told in one entry; each has a line of its own
- `timeline.status` (the call): reads
- `film.take` (`from`, `way`, `out`, `maxWidth`, `format`, `quality`, `sheet`, `attach`, `settle`, `maxSettle`, `shows`): which way it is filmed, which take its unchanged frames are from, and what is kept and shown
- `film.shoot` (`dryRun`, `rehearse`, `out`, `resume`, `settle`, `format`, `quality`, `maxWidth`, `video`, `attach`, `shows`): what is checked, waited for, kept and shown
- `film.status` (the call): reads
- `film.video` (the call, `fps`, `out`, `maxWidth`, `megabits`, `sound`): reads, or makes a file of pictures that are there
- `film.cut` (the call, `clip`, `color`, `crop`, `grade`, `speech`, `intended`, `timeline`, `seconds`, `from`, `to`, `frames`, `speed`, `zoom`, `focus`, `name`, `title`, `titles`, `subtitle`, `subtitles`, `join`, `fit`, `sounds`, `music`, `voice`, `volume`, `fps`, `size`, `loudness`, `fadeIn`, `fadeOut`, `clips`, `bars`, `megabits`, `attach`, `out`, `sheet`, `dryRun`): reads files and makes a new one; nothing of the game changes
- `sound.set` (the call): without a value it reads
- `sound.voices` (the call): reads
- `radio.now` (the call): reads
- `radio.stations` (the call): reads
- `sound.output` (the call): without a value it reads
- `Ped.endless` (the call): without options it reads
- `world.wind` (the call): without options it reads; "normal" is the way back of its rows
- `world.water` (the call): without options it reads; "normal" is the way back
- `game.daySpeed` (the call): without options it reads; "normal" is the way back
- `wardrobe.wear` (`category`, `type`, `colour`, `name`, `for`, `ped`): which piece is meant, and on whom
- `wardrobe.takeOff` (`category`, `ped`): which piece is meant, and on whom
- `wardrobe.fit` (`measure`): whether it looks
- `wardrobe.wearing` (the call, `category`): reads
- `wardrobe.for` (the call): the same calls for somebody else
- `Assembly.set` (the call): without a change it changes nothing
- `metaped.policy` (the call): without an option it reads
- `scene.keep` (the call, `around`): reads the scene into a file; nothing in the world changes

## What each call works with

Worked out from the code: what a call that changes something sets with, what it or its operation reads, and what it can answer. This is a map, not a measurement; the measurements are the rows above.

| Call | Sets with | Reads | It answers |
|---|---|---|---|
| `shot` |  |  | no state |
| `me.teleport` | `_CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH`, `SET_ENTITY_HEADING`, `FREEZE_ENTITY_POSITION`, `SET_ENTITY_VELOCITY` and 2 more | `PLAYER_PED_ID`, `GET_VEHICLE_PED_IS_USING`, `GET_GAMEPLAY_CAM_RELATIVE_HEADING`, `GET_GAMEPLAY_CAM_RELATIVE_PITCH` and 2 more | verified when it reads as asked |
| `me.goto` | `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_PED_INTO_VEHICLE`, `REMOVE_IPL_HASH`, `_RESET_GAMEPLAY_CAM_HEADING_AND_PITCH` and 10 more | `IS_VEHICLE_SEAT_FREE`, `IS_ENTITY_A_VEHICLE`, `IS_ENTITY_A_PED`, `GET_ENTITY_COORDS` and 8 more | verified when it reads as asked |
| `me.give` | `_GIVE_WEAPON_TO_PED_WITH_OPTIONS`, `SET_PED_AMMO_BY_TYPE`, `SET_CURRENT_PED_WEAPON` | `GET_CURRENT_PED_WEAPON_ENTITY_INDEX`, `PLAYER_PED_ID`, `IS_WEAPON_VALID`, `IS_PED_A_PLAYER` and 13 more | verified when it reads as asked |
| `me.heal` | `SET_ENTITY_HEALTH`, `CLEAR_PED_BLOOD_DAMAGE`, `CLEAR_PED_WETNESS`, `SET_ENTITY_AS_MISSION_ENTITY` and 4 more | `GET_ENTITY_HEALTH`, `PLAYER_PED_ID`, `GET_ENTITY_MAX_HEALTH`, `DOES_ENTITY_EXIST` and 16 more | verified when it reads as asked |
| `me.enter` |  | vehicle.put: the seat the game gives | no state |
| `me.leave` | `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_ENTITY_COORDS_NO_OFFSET` | `GET_VEHICLE_PED_IS_USING`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `me.switchTo` | `_CHANGE_PLAYER_TO_PED`, `SET_VEHICLE_FORWARD_SPEED`, `REQUEST_COLLISION_AT_COORD`, `SET_VEHICLE_ON_GROUND_PROPERLY` and 17 more | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_PLAYER_INDEX`, `GET_VEHICLE_PED_IS_USING` and 29 more | verified when it reads as asked |
| `me.press` | `SET_CONTROL_VALUE_NEXT_FRAME` | `_GET_MOBILE_PHONE_STATE_FOR_PED`, `GET_CONTROL_NORMAL`, `PLAYER_PED_ID`, `IS_ENTITY_PLAYING_ANIM_SCENE` and 2 more | verified, or dispatched when it cannot read |
| `me.vision` | `_SET_THERMAL_VISION_ACTIVE` | `GET_TIMECYCLE_MODIFIER_INDEX`, `GET_USINGSEETHROUGH`, `_GET_PED_ARMOUR_ON_BODY_PART`, `_GET_PED_MAX_ARMOUR_ON_BODY_PART` | verified when it reads as asked |
| `me.ability` | `_SET_PLAYER_SPECIAL_ABILITY_METER` | `_GET_PLAYER_SPECIAL_ABILITY_METER`, `_GET_PED_ARMOUR_ON_BODY_PART`, `_GET_PED_MAX_ARMOUR_ON_BODY_PART` | verified when it reads as asked |
| `me.invincible` | `SET_ENTITY_INVINCIBLE` | `GET_ENTITY_CAN_BE_DAMAGED` | verified when it reads as asked |
| `me.become` | `_CHANGE_PLAYER_TO_PED`, `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_PLAYER_INDEX`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING` and 8 more | verified when it reads as asked |
| `me.toEdge` | `_CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH`, `SET_ENTITY_HEADING`, `FREEZE_ENTITY_POSITION`, `SET_ENTITY_VELOCITY` and 6 more | `GET_ENTITY_COORDS`, `PLAYER_PED_ID`, `GET_VEHICLE_PED_IS_USING`, `GET_GAMEPLAY_CAM_RELATIVE_HEADING` and 2 more | verified when it reads as asked |
| `Entity.name` | `SET_ENTITY_AS_NO_LONGER_NEEDED`, `SET_ENTITY_AS_MISSION_ENTITY`, `DELETE_PED`, `DELETE_VEHICLE` and 2 more | `GET_ENTITY_MODEL`, `DOES_ENTITY_EXIST`, `IS_ENTITY_A_PED`, `IS_ENTITY_A_VEHICLE` and 16 more | verified when it reads as asked |
| `Entity.setPos` | `SET_VEHICLE_FORWARD_SPEED`, `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_VELOCITY`, `SET_ENTITY_AS_MISSION_ENTITY` and 6 more | `GET_ENTITY_HEIGHT_ABOVE_GROUND`, `GET_ENTITY_SPEED`, `GET_ENTITY_COORDS`, `DOES_ENTITY_EXIST` and 17 more | verified when it reads as asked |
| `Entity.move` | `SET_VEHICLE_FORWARD_SPEED`, `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_VELOCITY`, `SET_ENTITY_AS_MISSION_ENTITY` and 6 more | entity.setPos: the place a frame later | verified when it reads as asked |
| `Entity.setHeading` | `FREEZE_ENTITY_POSITION`, `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_ENTITY_AS_MISSION_ENTITY`, `DELETE_PED` and 5 more | entity.face: the heading two frames later | verified when it reads as asked |
| `Entity.turn` | `FREEZE_ENTITY_POSITION`, `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION`, `SET_ENTITY_VELOCITY` and 4 more | `DOES_ENTITY_EXIST`, `GET_ENTITY_COORDS`, `GET_ENTITY_ROTATION`, `_IS_ENTITY_FROZEN` and 3 more | verified when it reads as asked |
| `Entity.face` | `FREEZE_ENTITY_POSITION`, `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_ENTITY_AS_MISSION_ENTITY`, `DELETE_PED` and 5 more | `GET_FINAL_RENDERED_CAM_COORD`, `GET_ENTITY_COORDS`, `GET_ENTITY_HEADING`, `GET_ENTITY_SPEED` and 18 more | verified when it reads as asked |
| `Entity.setHealth` | `SET_ENTITY_HEALTH` | `GET_ENTITY_HEALTH`, `GET_ENTITY_MAX_HEALTH` | verified when it reads as asked |
| `Entity.freeze` | `FREEZE_ENTITY_POSITION` | `_IS_ENTITY_FROZEN` | verified when it reads as asked |
| `Entity.invincible` | `SET_ENTITY_INVINCIBLE` | `GET_ENTITY_CAN_BE_DAMAGED`, `DOES_ENTITY_EXIST` | verified when it reads as asked |
| `Entity.attachTo` | `DETACH_ENTITY`, `ATTACH_ENTITY_TO_ENTITY` | `IS_ENTITY_ATTACHED`, `GET_ENTITY_ATTACHED_TO`, `GET_ENTITY_BONE_INDEX_BY_NAME`, `IS_ENTITY_ATTACHED_TO_ENTITY` and 3 more | verified when it reads as asked |
| `Entity.detach` | `DETACH_ENTITY` | `IS_ENTITY_ATTACHED`, `GET_ENTITY_ATTACHED_TO` | verified when it reads as asked |
| `Entity.delete` | `SET_ENTITY_AS_MISSION_ENTITY`, `DELETE_PED`, `DELETE_VEHICLE`, `DELETE_OBJECT` and 1 more | whether the entity still exists, three frames later | verified when it reads as asked |
| `Ped.wearLook` | `looks.apply` | `GET_ENTITY_MODEL` | verified when it reads as asked |
| `Ped.hold` | `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK`, `SET_PED_CAN_RAGDOLL`, `SET_PED_CAN_RAGDOLL_FROM_PLAYER_IMPACT` and 5 more | `_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `_IS_ENTITY_FROZEN`, `IS_PED_STILL`, `GET_ENTITY_SPEED` | verified when it reads as asked |
| `Ped.release` | `FREEZE_ENTITY_POSITION`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK`, `SET_PED_CAN_RAGDOLL` and 3 more | `_IS_ENTITY_FROZEN`, `_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `GET_ENTITY_SPEED` | verified when it reads as asked |
| `Ped.face` | `FREEZE_ENTITY_POSITION`, `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_ENTITY_AS_MISSION_ENTITY`, `DELETE_PED` and 5 more | entity.face: the heading two frames later | verified when it reads as asked |
| `Ped.setBody` | `body.apply`, `body.read` | `GET_ENTITY_MODEL` | verified when it reads as asked |
| `Ped.scenario` |  | anim.scenario: whether they are in it | no state |
| `Ped.behavior` | `SET_PED_COMBAT_ABILITY`, `SET_PED_COMBAT_MOVEMENT`, `SET_PED_COMBAT_RANGE`, `SET_PED_TARGET_LOSS_RESPONSE` | `GET_PED_COMBAT_MOVEMENT`, `GET_PED_COMBAT_RANGE` | verified when it reads as asked |
| `Ped.strip` | `_APPLY_INVENTORY_ITEM_TO_PED`, `_REMOVE_OUTFIT_KIT_FROM_PED`, `_RELEASE_OUTFIT_REQUEST` | `GET_ENTITY_COORDS` | verified when it reads as asked |
| `Ped.equip` | `_REMOVE_OUTFIT_KIT_FROM_PED`, `_APPLY_INVENTORY_ITEM_TO_PED`, `_RELEASE_OUTFIT_REQUEST` | `GET_ENTITY_COORDS`, `GET_ENTITY_MODEL` | verified when it reads as asked |
| `Ped.drive` | `SET_DRIVER_ABILITY`, `SET_DRIVER_AGGRESSIVENESS`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK` and 19 more | `GET_ENTITY_MODEL`, `GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS`, `GET_PED_IN_VEHICLE_SEAT`, `GET_ENTITY_HEIGHT_ABOVE_GROUND` and 23 more | verified when it reads as asked |
| `Ped.fly` | `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_PED_INTO_VEHICLE`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `FREEZE_ENTITY_POSITION` and 5 more | `GET_PED_IN_VEHICLE_SEAT`, `HAS_COLLISION_LOADED_AROUND_ENTITY`, `GET_ENTITY_HEIGHT_ABOVE_GROUND`, `IS_PED_IN_ANY_VEHICLE` | verified when it reads as asked |
| `Ped.stopDriving` | `CLEAR_PED_TASKS`, `BRING_VEHICLE_TO_HALT` | `GET_PED_IN_VEHICLE_SEAT`, `DOES_ENTITY_EXIST` | verified when it reads as asked |
| `Ped.stop` | `CLEAR_PED_TASKS`, `BRING_VEHICLE_TO_HALT` | `GET_PED_IN_VEHICLE_SEAT`, `DOES_ENTITY_EXIST` | verified when it reads as asked |
| `Vehicle.put` | `TASK_KNOCKED_OUT`, `CLEAR_PED_TASKS_IMMEDIATELY`, `DETACH_CARRIABLE_ENTITY`, `TASK_CARRIABLE` and 1 more | `_GET_CURRENT_OPTIMAL_CARRY_CONFIG`, `_IS_ENTITY_FROZEN`, `_GET_CHARACTER_CARRYING_PED`, `IS_ENTITY_DEAD` and 2 more | verified when it reads as asked |
| `Vehicle.repair` | `STOP_FIRE_IN_RANGE`, `STOP_ENTITY_FIRE`, `SET_VEHICLE_FIXED` | `GET_VEHICLE_ENGINE_HEALTH`, `GET_VEHICLE_BODY_HEALTH`, `_DOES_VEHICLE_HAVE_DAMAGE_DECALS`, `IS_ENTITY_ON_FIRE` and 1 more | verified when it reads as asked |
| `Vehicle.engine` | `SET_VEHICLE_ENGINE_ON` | `GET_IS_VEHICLE_ENGINE_RUNNING` | verified when it reads as asked |
| `spawn.vehicle` | `SET_VEHICLE_FORWARD_SPEED`, `SET_VEHICLE_ON_GROUND_PROPERLY`, `SET_VEHICLE_FIXED`, `SET_ENTITY_HEALTH` and 8 more | `GET_ENTITY_HEALTH`, `_IS_VEHICLE_GRAPHICS_READY`, `IS_VEHICLE_ON_ALL_WHEELS`, `GET_ENTITY_HEIGHT_ABOVE_GROUND` and 9 more | verified when it reads as asked |
| `spawn.ped` | `SET_VEHICLE_ON_GROUND_PROPERLY`, `SET_VEHICLE_FIXED`, `SET_ENTITY_HEALTH`, `SET_ENTITY_COLLISION` and 7 more | `GET_ENTITY_HEALTH`, `_IS_VEHICLE_GRAPHICS_READY`, `IS_VEHICLE_ON_ALL_WHEELS`, `GET_ENTITY_HEIGHT_ABOVE_GROUND` and 9 more | verified when it reads as asked |
| `spawn.peds` | `SET_ENTITY_VISIBLE`, `SET_ENTITY_AS_MISSION_ENTITY`, `SET_ENTITY_HEADING`, `SET_PED_INTO_VEHICLE` and 6 more | `GET_ENTITY_COORDS`, `PLAYER_PED_ID`, `GET_ENTITY_HEADING`, `GET_GAMEPLAY_CAM_COORD` and 3 more | verified when it reads as asked |
| `spawn.bodyguard` | `SET_ENTITY_INVINCIBLE`, `SET_PED_AS_GROUP_MEMBER`, `_GIVE_WEAPON_TO_PED_WITH_OPTIONS`, `SET_PED_AMMO_BY_TYPE` and 1 more | `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_PED_GROUP_INDEX`, `IS_PED_GROUP_MEMBER`, `PLAYER_PED_ID` and 16 more | verified when it reads as asked |
| `spawn.model` | `SET_VEHICLE_ON_GROUND_PROPERLY`, `SET_VEHICLE_FIXED`, `SET_ENTITY_HEALTH`, `SET_ENTITY_COLLISION` and 7 more | `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_ENTITY_HEALTH`, `_IS_VEHICLE_GRAPHICS_READY`, `IS_VEHICLE_ON_ALL_WHEELS` and 9 more | verified when it reads as asked |
| `spawn.models` |  |  | verified when it reads as asked |
| `spawn.onStreet` |  |  | verified when it reads as asked |
| `metaped.equip` | `_REMOVE_OUTFIT_KIT_FROM_PED`, `_APPLY_INVENTORY_ITEM_TO_PED`, `_RELEASE_OUTFIT_REQUEST` | `GET_ENTITY_COORDS`, `GET_ENTITY_MODEL` | verified when it reads as asked |
| `metaped.remove` | `_REMOVE_OUTFIT_KIT_FROM_PED` | `GET_ENTITY_MODEL` | verified when it reads as asked |
| `metaped.strip` | `_APPLY_INVENTORY_ITEM_TO_PED`, `_REMOVE_OUTFIT_KIT_FROM_PED`, `_RELEASE_OUTFIT_REQUEST` | `GET_ENTITY_COORDS` | verified when it reads as asked |
| `metaped.restore` | `_APPLY_INVENTORY_ITEM_TO_PED`, `_REMOVE_OUTFIT_KIT_FROM_PED`, `_RELEASE_OUTFIT_REQUEST` | `GET_ENTITY_COORDS` | verified when it reads as asked |
| `metaped.policy` | `_RELEASE_OUTFIT_REQUEST` | the game's own records | verified when it reads as asked |
| `looks.wear` | `looks.apply` | `GET_ENTITY_MODEL` | verified when it reads as asked |
| `looks.copy` | `looks.copy` | `GET_ENTITY_MODEL` | verified when it reads as asked |
| `cam.acquire` | `CREATE_CAMERA`, `SET_CAM_COORD`, `RENDER_SCRIPT_CAMS`, `DESTROY_CAM` and 7 more | `GET_ENTITY_COORDS`, `IS_CAM_ACTIVE`, `IS_CAM_RENDERING`, `GET_CAM_COORD` and 14 more | verified when it reads as asked |
| `cam.lookAt` | `CREATE_CAMERA`, `SET_CAM_COORD`, `RENDER_SCRIPT_CAMS`, `DESTROY_CAM` and 7 more | `GET_ENTITY_COORDS`, `IS_CAM_ACTIVE`, `GET_ENTITY_HEADING`, `GET_MODEL_DIMENSIONS` and 14 more | verified when it reads as asked |
| `cam.closeup` | `CREATE_CAMERA`, `SET_CAM_COORD`, `RENDER_SCRIPT_CAMS`, `DESTROY_CAM` and 7 more | `GET_ENTITY_COORDS`, `IS_CAM_ACTIVE`, `GET_ENTITY_HEADING`, `GET_MODEL_DIMENSIONS` and 14 more | verified when it reads as asked |
| `cam.set` | `CREATE_CAMERA`, `SET_CAM_COORD`, `RENDER_SCRIPT_CAMS`, `DESTROY_CAM` and 7 more | `GET_ENTITY_COORDS`, `IS_CAM_ACTIVE`, `GET_CAM_COORD`, `GET_CAM_ROT` and 14 more | verified when it reads as asked |
| `cam.frame` | `CREATE_CAMERA`, `SET_CAM_ACTIVE`, `RENDER_SCRIPT_CAMS`, `DESTROY_CAM` and 7 more | `GET_ENTITY_HEADING`, `GET_ENTITY_COORDS`, `GET_MODEL_DIMENSIONS`, `GET_ENTITY_MODEL` and 14 more | verified when it reads as asked |
| `cam.release` | `CREATE_CAMERA`, `SET_CAM_ACTIVE`, `RENDER_SCRIPT_CAMS`, `DESTROY_CAM` | its operation | verified when it reads as asked |
| `anim.scenario` | `FREEZE_ENTITY_POSITION`, `CLEAR_PED_TASKS`, `TASK_START_SCENARIO_AT_POSITION`, `TASK_START_SCENARIO_IN_PLACE_HASH` and 9 more | `GET_ENTITY_COORDS`, `GET_ENTITY_HEADING`, `IS_PED_STILL`, `GET_PED_IN_VEHICLE_SEAT` and 5 more | verified when it reads as asked |
| `anim.usePoint` | `TASK_USE_SCENARIO_POINT` | `IS_PED_ACTIVE_IN_SCENARIO`, `PED_HAS_USE_SCENARIO_TASK` | verified when it reads as asked |
| `anim.dictionary` | `REQUEST_ANIM_DICT`, `REMOVE_ANIM_DICT`, `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM` and 2 more | `HAS_ANIM_DICT_LOADED`, `DOES_ANIM_DICT_EXIST`, `IS_ENTITY_PLAYING_ANIM`, `_CAN_CREATE_ANIM_SCENE` and 9 more | verified when it reads as asked |
| `anim.play` | `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM`, `CREATE_ANIM_SCENE`, `TASK_ENTER_ANIM_SCENE` and 2 more | `IS_ENTITY_PLAYING_ANIM`, `_CAN_CREATE_ANIM_SCENE`, `_IS_ANIM_SCENE_REGISTERED`, `_FIND_SCENE_FOR_ENTITY` and 9 more | verified when it reads as asked |
| `anim.scene.play` | `CREATE_ANIM_SCENE` | `_CAN_CREATE_ANIM_SCENE`, `_IS_ANIM_SCENE_REGISTERED`, `GET_ID_OF_THIS_THREAD`, `GET_NAME_OF_SCRIPT_WITH_THIS_ID` and 4 more | verified when it reads as asked |
| `scripts.start` | `TERMINATE_THREAD`, `START_NEW_SCRIPT_WITH_NAME_HASH`, `SCRIPT_THREAD_ITERATOR_RESET` | `IS_THREAD_ACTIVE`, `DOES_SCRIPT_WITH_NAME_HASH_EXIST`, `HAS_SCRIPT_WITH_NAME_HASH_LOADED`, `GET_NAME_OF_SCRIPT_WITH_THIS_ID` and 2 more | verified when it reads as asked |
| `scripts.stop` | `TERMINATE_THREAD` | `GET_ID_OF_THIS_THREAD`, `GET_NAME_OF_SCRIPT_WITH_THIS_ID`, `IS_THREAD_ACTIVE` | verified when it reads as asked |
| `hooks.watch` | `CREATE_ANIM_SCENE` |  | no state |
| `hooks.override` | `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_HEADING` and 7 more | verified when it reads as asked |
| `hooks.stop` | `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_HEADING` and 7 more | verified when it reads as asked |
| `hooks.clear` | `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_HEADING` and 7 more | verified when it reads as asked |
| `mem.write` | `mem.write` | the game's own records | verified when it reads as asked |
| `trace.start` | `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_HEADING` and 7 more | verified when it reads as asked |
| `world.explode` | `EXPLODE_VEHICLE`, `ADD_EXPLOSION` | `IS_ENTITY_DEAD`, `IS_EXPLOSION_IN_SPHERE` | verified, or dispatched when it cannot read |
| `world.clear` | `world.clear` | `PLAYER_PED_ID`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_COORDS`, `GET_PED_IN_VEHICLE_SEAT` | verified when it reads as asked |
| `world.wind` | `SET_WIND_SPEED`, `_CLEAR_WIND_DIRECTION`, `SET_WIND_DIRECTION` | `GET_WIND_SPEED`, `_GET_ITEMSLOT_KIT_FOR_PED` | verified, or dispatched when it cannot read |
| `world.water` | `_SET_GLOBAL_WATER_HEIGHT_OFFSET`, `_OVERRIDE_OCEAN_BEAUFORT_SCALE` | `GET_MILLISECONDS_PER_GAME_MINUTE`, `_IS_CLOCK_PAUSED`, `_GET_ITEMSLOT_KIT_FOR_PED` | verified, or dispatched when it cannot read |
| `world.lightning` | `FORCE_LIGHTNING_FLASH`, `_FORCE_LIGHTNING_STRIKE_AT_COORDS` |  | verified, or dispatched when it cannot read |
| `world.bullet` | `SHOOT_SINGLE_BULLET_BETWEEN_COORDS` | `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified, or dispatched when it cannot read |
| `world.population` | `SET_PED_DENSITY_MULTIPLIER_THIS_FRAME`, `_SET_WANDERING_PED_DENSITY_MULTIPLIER_THIS_FRAME`, `SET_SCENARIO_PED_DENSITY_MULTIPLIER_THIS_FRAME`, `SET_VEHICLE_DENSITY_MULTIPLIER_THIS_FRAME` and 6 more | `GET_ENTITY_POPULATION_TYPE`, `_GET_ITEMSLOT_KIT_FOR_PED` | verified, or dispatched when it cannot read |
| `world.fire` | `START_ENTITY_FIRE`, `START_SCRIPT_FIRE` | `GET_NUMBER_OF_FIRES_IN_RANGE`, `IS_ENTITY_A_VEHICLE`, `IS_ENTITY_ON_FIRE` | verified when it reads as asked |
| `world.extinguish` | `STOP_FIRE_IN_RANGE`, `STOP_ENTITY_FIRE` | `GET_NUMBER_OF_FIRES_IN_RANGE`, `IS_ENTITY_ON_FIRE` | verified when it reads as asked |
| `world.slowMotion` | `SET_TIME_SCALE` | `GET_GAME_TIMER` | verified when it reads as asked |
| `world.brawl` | `SET_PED_FLEE_ATTRIBUTES`, `SET_PED_COMBAT_ATTRIBUTES`, `TASK_COMBAT_PED`, `REQUEST_COLLISION_AT_COORD` | `IS_ENTITY_DEAD`, `IS_PED_MALE`, `IS_PED_HUMAN`, `PLAYER_PED_ID` and 10 more | verified, or dispatched when it cannot read |
| `world.look` | `look.timecycle` | `GET_TIMECYCLE_MODIFIER_INDEX` | verified when it reads as asked |
| `world.rope` | `ACTIVATE_PHYSICS`, `_ROPE_CREATE`, `SET_ENTITY_AS_NO_LONGER_NEEDED`, `SET_ENTITY_AS_MISSION_ENTITY` and 4 more | `GET_PED_BONE_COORDS`, `_IS_ENTITY_FROZEN`, `_ROPE_IS_ATTACHED_TO_ENTITY`, `GET_ENTITY_MODEL` and 19 more | verified when it reads as asked |
| `world.staff` | `TASK_USE_NEAREST_SCENARIO_TO_COORD_WARP`, `TASK_USE_NEAREST_SCENARIO_TO_COORD`, `TASK_USE_SCENARIO_POINT`, `FREEZE_ENTITY_POSITION` and 21 more | `IS_PED_HUMAN`, `IS_PED_USING_ANY_SCENARIO`, `_GET_SCENARIO_TYPE_OF_POINT_PED_IS_USING`, `IS_PED_ACTIVE_IN_SCENARIO` and 23 more | verified, or dispatched when it cannot read |
| `world.sides` | `ADD_RELATIONSHIP_GROUP`, `SET_RELATIONSHIP_BETWEEN_GROUPS`, `SET_PED_RELATIONSHIP_GROUP_HASH`, `SET_PED_FLEE_ATTRIBUTES` and 2 more | `GET_RELATIONSHIP_BETWEEN_PEDS`, `IS_PED_IN_COMBAT`, `GET_PED_RELATIONSHIP_GROUP_HASH`, `_IS_FRIENDLY_WITH_PED` | verified when it reads as asked |
| `game.setClock` | `SET_CLOCK_TIME` | `GET_CLOCK_HOURS` | verified when it reads as asked |
| `game.notify` |  |  | dispatched |
| `game.hud` | `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_HEADING` and 7 more | verified when it reads as asked |
| `game.every` |  | the job as the addon holds it (game.job) | no state |
| `game.stopJob` |  | the job as the addon holds it | no state |
| `game.resume` | `pause.end` | the game's own records | verified when it reads as asked |
| `game.dialogs` | `pause.policy`, `pause.dialog` | the game's own records | verified when it reads as asked |
| `game.pause` | `SET_GAME_PAUSED`, `SET_CONTROL_VALUE_NEXT_FRAME` | the game's own records | verified when it reads as asked |
| `game.daySpeed` | `_RESET_MILLISECONDS_PER_GAME_MINUTE`, `_SET_MILLISECONDS_PER_GAME_MINUTE`, `PAUSE_CLOCK` | `GET_MILLISECONDS_PER_GAME_MINUTE`, `_IS_CLOCK_PAUSED` | verified when it reads as asked |
| `game.save` | `_REQUEST_AUTO_SAVE` | `_IS_AUTO_SAVE_PENDING` | verified, or dispatched when it cannot read |
| `game.lightStudy` | `CLEAR_OVERRIDE_WEATHER`, `CLEAR_WEATHER_TYPE_PERSIST`, `SET_WEATHER_TYPE`, `_SET_WEATHER_TYPE_FROZEN` and 12 more | `GET_PREV_WEATHER_TYPE_HASH_NAME`, `GET_NEXT_WEATHER_TYPE_HASH_NAME`, `GET_CLOCK_HOURS`, `IS_CAM_ACTIVE` and 17 more | verified, or dispatched when it cannot read |
| `game.weather` | `CLEAR_OVERRIDE_WEATHER`, `CLEAR_WEATHER_TYPE_PERSIST`, `SET_WEATHER_TYPE`, `_SET_WEATHER_TYPE_FROZEN` and 1 more | `GET_PREV_WEATHER_TYPE_HASH_NAME`, `GET_NEXT_WEATHER_TYPE_HASH_NAME`, `GET_PED_BONE_INDEX` | verified, or dispatched when it cannot read |
| `game.restore` | `CLEAR_PLAYER_WANTED_LEVEL`, `_SET_WEATHER_TYPE_FROZEN`, `CLEAR_OVERRIDE_WEATHER`, `CLEAR_WEATHER_TYPE_PERSIST` and 2 more | `GET_PREV_WEATHER_TYPE_HASH_NAME`, `GET_NEXT_WEATHER_TYPE_HASH_NAME`, `GET_PLAYER_WANTED_LEVEL`, `GET_CLOCK_HOURS` and 2 more | verified when it reads as asked |
| `native.NAME` |  | nothing: a raw native answers what the game answers | no state |
| `native.call` | `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_HEADING` and 7 more | verified when it reads as asked |
| `native.batch` | `REQUEST_COLLISION_AT_COORD` | `PLAYER_PED_ID`, `GET_ENTITY_COORDS`, `GET_VEHICLE_PED_IS_USING`, `GET_ENTITY_HEADING` and 7 more | verified when it reads as asked |
| `Group.act` |  | `IS_PED_MALE` | verified when it reads as asked |
| `cam.behind` | `CREATE_CAMERA`, `SET_CAM_COORD`, `RENDER_SCRIPT_CAMS`, `DESTROY_CAM` and 7 more | `IS_PED_MALE`, `GET_ENTITY_COORDS`, `IS_CAM_ACTIVE`, `GET_ENTITY_HEADING` and 15 more | verified when it reads as asked |
| `cam.lookOut` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION` | `IS_PED_MALE`, `IS_CAM_RENDERING`, `GET_CAM_COORD`, `GET_CAM_ROT` and 8 more | verified when it reads as asked |
| `anim.pair` | `TASK_STAND_STILL`, `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM`, `CREATE_ANIM_SCENE` and 14 more | `GET_ENTITY_BONE_INDEX_BY_NAME`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_ENTITY_ANIM_CURRENT_TIME`, `GET_ENTITY_COORDS` and 32 more | verified, or dispatched when it cannot read |
| `anim.perform` | `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM`, `CREATE_ANIM_SCENE`, `TASK_ENTER_ANIM_SCENE` | `IS_PED_IN_ANY_VEHICLE`, `IS_ENTITY_PLAYING_ANIM`, `_CAN_CREATE_ANIM_SCENE`, `_IS_ANIM_SCENE_REGISTERED` and 9 more | verified when it reads as asked |
| `anim.stop` | `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM`, `CREATE_ANIM_SCENE`, `TASK_ENTER_ANIM_SCENE` | `IS_ENTITY_PLAYING_ANIM`, `_CAN_CREATE_ANIM_SCENE`, `_IS_ANIM_SCENE_REGISTERED`, `_FIND_SCENE_FOR_ENTITY` and 8 more | verified when it reads as asked |
| `anim.sequence` | `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM`, `CREATE_ANIM_SCENE`, `TASK_ENTER_ANIM_SCENE` and 4 more | `IS_ENTITY_PLAYING_ANIM`, `_CAN_CREATE_ANIM_SCENE`, `_IS_ANIM_SCENE_REGISTERED`, `_FIND_SCENE_FOR_ENTITY` and 11 more | verified, or dispatched when it cannot read |
| `blocking.take` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION`, `SET_ENTITY_HEADING`, `SET_ENTITY_VISIBLE` and 12 more | `GET_ENTITY_COORDS`, `GET_ENTITY_ROTATION`, `GET_ENTITY_HEADING`, `GET_ENTITY_HEALTH` and 22 more | verified when it reads as asked |
| `cam.focus` | `_CLEAR_CAM_DOF_PARAMS`, `_SET_CAM_FOCUS_DISTANCE`, `_SET_CUSTOM_CAM_DOF_PARAMS`, `CREATE_CAMERA` and 10 more | `IS_CAM_ACTIVE`, `DOES_CAM_EXIST`, `IS_CAM_RENDERING`, `GET_CAM_COORD` and 14 more | verified when it reads as asked |
| `Ped.condition` | `CLEAR_PED_BLOOD_DAMAGE`, `CLEAR_PED_DAMAGE_DECAL_BY_ZONE`, `CLEAR_PED_ENV_DIRT`, `CLEAR_PED_WETNESS` and 9 more | `_HOW_DRUNK_IS_PED`, `_GET_PED_WETNESS_AMOUNT`, `_GET_PED_SWEAT`, `_IS_BLOODY` and 3 more | verified, or dispatched when it cannot read |
| `Ped.walkStyle` | `_REMOVE_MOTION_TYPE_ASSET`, `_CLEAR_PED_DESIRED_LOCO_MOTION_TYPE`, `_REQUEST_PED_VIA_MOTION_TYPE_ASSET`, `_SET_PED_DESIRED_LOCO_MOTION_TYPE` and 13 more | `_HOW_DRUNK_IS_PED`, `HAS_MOTION_TYPE_ASSET_LOADED`, `_GET_PED_WETNESS_AMOUNT`, `_GET_PED_SWEAT` and 4 more | verified, or dispatched when it cannot read |
| `Ped.knockOut` | `TASK_KNOCKED_OUT`, `SET_ENTITY_HEALTH`, `_REMOVE_KNOCKED_OUT_STATE`, `TASK_STAND_STILL` | `GET_ENTITY_HEALTH`, `IS_ENTITY_DEAD`, `WAS_PED_KNOCKED_OUT`, `DOES_ENTITY_EXIST` and 1 more | verified when it reads as asked |
| `Ped.wakeUp` | `SET_ENTITY_HEALTH`, `_REMOVE_KNOCKED_OUT_STATE`, `TASK_STAND_STILL` | `GET_ENTITY_HEALTH`, `WAS_PED_KNOCKED_OUT`, `_IS_ENTITY_FROZEN` | verified when it reads as asked |
| `Ped.ragdoll` | `_REQUEST_RAGDOLL_FOR_PED`, `SET_ENTITY_VELOCITY`, `TASK_STAND_STILL`, `FREEZE_ENTITY_POSITION` and 3 more | `IS_PED_RAGDOLL`, `_IS_ENTITY_FROZEN` | verified when it reads as asked |
| `Ped.cuff` | `_CUFF_PED`, `UNCUFF_PED`, `SET_ENABLE_HANDCUFFS` | `IS_PED_CUFFED` | verified when it reads as asked |
| `intent.correct` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION`, `SET_ENTITY_HEADING` | `GET_ENTITY_COORDS`, `GET_ENTITY_ROTATION`, `GET_ENTITY_HEADING`, `GET_ENTITY_HEALTH` and 4 more | verified when it reads as asked |
| `intent.undo` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_HEADING` | `GET_ENTITY_COORDS`, `GET_ENTITY_HEADING`, `GET_ENTITY_HEALTH`, `GET_ENTITY_MODEL` and 3 more | verified when it reads as asked |
| `intent.place` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_HEADING` | `GET_ENTITY_COORDS`, `GET_ENTITY_HEADING`, `GET_ENTITY_HEALTH`, `GET_ENTITY_MODEL` and 3 more | no state |
| `cue.play` |  | the calls inside the cue, each with its own answer | no state |
| `cue.undo` |  |  | verified, or dispatched when it cannot read |
| `Door.open` | `_REQUEST_SET_DOOR_FLAGS`, `_SET_DOOR_RATIO_AWAY_FROM_POSITION`, `_SET_DOOR_RATIO_TOWARDS_POSITION`, `_SET_DOOR_OPEN_RATIO` and 2 more | `GET_MODEL_DIMENSIONS`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `Door.close` | `_REQUEST_SET_DOOR_FLAGS`, `_SET_DOOR_RATIO_AWAY_FROM_POSITION`, `_SET_DOOR_RATIO_TOWARDS_POSITION`, `_SET_DOOR_OPEN_RATIO` and 2 more | `GET_MODEL_DIMENSIONS`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `Door.lock` | `_REQUEST_SET_DOOR_FLAGS`, `_SET_DOOR_RATIO_AWAY_FROM_POSITION`, `_SET_DOOR_RATIO_TOWARDS_POSITION`, `_SET_DOOR_OPEN_RATIO` and 2 more | `GET_MODEL_DIMENSIONS`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `Door.unlock` | `_REQUEST_SET_DOOR_FLAGS`, `_SET_DOOR_RATIO_AWAY_FROM_POSITION`, `_SET_DOOR_RATIO_TOWARDS_POSITION`, `_SET_DOOR_OPEN_RATIO` and 2 more | `GET_MODEL_DIMENSIONS`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `Door.release` | `_CLEAR_DOOR_FLAGS_REQUEST`, `_SET_DOOR_OPEN_RATIO` | `GET_MODEL_DIMENSIONS`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `Vehicle.handling` | `handling.get` | `GET_ENTITY_SPEED` | verified when it reads as asked |
| `Vehicle.resetHandling` | `handling.reset` | `GET_ENTITY_SPEED` | verified when it reads as asked |
| `Vehicle.pedals` | `SET_VEHICLE_ENGINE_ON` | `GET_IS_VEHICLE_ENGINE_RUNNING`, `GET_ENTITY_SPEED` | verified when it reads as asked |
| `Vehicle.plate` | `SET_VEHICLE_BODY_HEALTH`, `SET_VEHICLE_ENGINE_HEALTH`, `SET_PED_INTO_VEHICLE`, `SET_ENTITY_COORDS_NO_OFFSET` and 15 more | `GET_VEHICLE_BODY_HEALTH`, `GET_VEHICLE_ENGINE_HEALTH`, `GET_IS_VEHICLE_ENGINE_RUNNING`, `GET_ENTITY_ROTATION` and 28 more | verified when it reads as asked |
| `Vehicle.sirenForTraffic` | `vehicle.sirenTraffic` | the game's own records | verified when it reads as asked |
| `Entity.field` | `field` | the game's own records | verified when it reads as asked |
| `world.field` | `field` | the game's own records | verified when it reads as asked |
| `Ped.pose` | `pose.bones`, `pose.held`, `field` | the game's own records | verified, or dispatched when it cannot read |
| `Ped.unpose` | `pose.clear` | `GET_PED_BONE_INDEX` | no state |
| `weapons.stats` | `weapon.stats` | the game's own records | verified when it reads as asked |
| `weapons.resetStats` | `weapon.stats` | the game's own records | verified when it reads as asked |
| `Ped.magazine` | `ammo`, `field` | `HAS_PED_GOT_WEAPON`, `GET_CURRENT_PED_WEAPON`, `GET_CURRENT_PED_WEAPON_ENTITY_INDEX` | verified when it reads as asked |
| `fx.play` | `REQUEST_NAMED_PTFX_ASSET`, `STOP_PARTICLE_FX_LOOPED`, `REMOVE_PARTICLE_FX`, `SET_PARTICLE_FX_LOOPED_COLOUR` and 22 more | `HAS_NAMED_PTFX_ASSET_LOADED`, `DOES_PARTICLE_FX_LOOPED_EXIST`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` and 21 more | verified when it reads as asked |
| `fx.stop` | `REMOVE_NAMED_PTFX_ASSET`, `STOP_PARTICLE_FX_LOOPED`, `REMOVE_PARTICLE_FX`, `REQUEST_NAMED_PTFX_ASSET` and 12 more | `DOES_PARTICLE_FX_LOOPED_EXIST`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `Ped.holdFace` | `face.channels`, `face.free`, `face.hold`, `face.read` | `GET_PED_BONE_INDEX`, `_GET_ITEMSLOT_KIT_FOR_PED` | verified when it reads as asked |
| `Ped.lips` | `face.hold`, `face.bones` | `GET_ENTITY_BONE_INDEX_BY_NAME`, `GET_PED_BONE_INDEX`, `_GET_LAST_DRAWN_POSITION_OF_ENTITY_BONE`, `_GET_LAST_DRAWN_ROTATION_OF_ENTITY_BONE` and 1 more | verified, or dispatched when it cannot read |
| `Ped.mood` | `_CLEAR_PLAYER_FACIAL_MOOD`, `_PED_CLEAR_LOCO_MOTION`, `_REQUEST_PED_EMOTIONAL_PRESET`, `_PED_EMOTIONAL_PRESET_LOCO_MOTION` and 1 more | `DOES_ENTITY_EXIST`, `_GET_ITEMSLOT_KIT_FOR_PED` | verified when it reads as asked |
| `Ped.expression` | `PLAY_FACIAL_ANIM` | the game's own records | verified when it reads as asked |
| `film.take` |  |  | no state |
| `film.rehearse` |  |  | no state |
| `film.shoot` |  |  | no state |
| `film.stop` | `REMOVE_NAMED_PTFX_ASSET`, `STOP_PARTICLE_FX_LOOPED`, `REMOVE_PARTICLE_FX`, `REQUEST_NAMED_PTFX_ASSET` and 12 more | `DOES_PARTICLE_FX_LOOPED_EXIST`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified when it reads as asked |
| `Ped.endless` | `_SET_PED_INVENTORY_INFINITE_AMMO`, `SET_PED_INFINITE_AMMO_CLIP`, `_SET_STAMINA_DEPLETION_MULTIPLIER`, `_RESTORE_PED_STAMINA` | `_GET_STAMINA_DEPLETION_MULTIPLIER`, `_GET_ITEMSLOT_KIT_FOR_PED` | verified, or dispatched when it cannot read |
| `Ped.armour` | `_SET_PED_ARMOUR_TYPE`, `_SET_PED_ARMOUR_ZONE_HEALTH`, `_REMOVE_OUTFIT_KIT_FROM_PED`, `_APPLY_INVENTORY_ITEM_TO_PED` and 1 more | `_GET_PED_ARMOUR_ON_BODY_PART`, `_GET_PED_MAX_ARMOUR_ON_BODY_PART`, `IS_PED_MALE`, `GET_ENTITY_COORDS` | verified, or dispatched when it cannot read |
| `Entity.gravity` | `SET_VEHICLE_GRAVITY`, `SET_PED_GRAVITY`, `SET_ENTITY_HAS_GRAVITY`, `ACTIVATE_PHYSICS` | `_GET_ITEMSLOT_KIT_FOR_PED` | verified, or dispatched when it cannot read |
| `Vehicle.paint` | `garage.item`, `garage.applyPreset`, `garage.snapshot`, `garage.restore` and 1 more | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.windowTint` | `vehicle.presets`, `garage.inspect`, `garage.catalog`, `garage.fit` and 5 more | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.setColour` | `garage.inspect`, `garage.item`, `garage.applyPreset`, `garage.snapshot` and 3 more | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.fit` | `vehicle.presets`, `garage.inspect`, `garage.item`, `garage.applyPreset` and 4 more | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.removePart` | `vehicle.presets`, `garage.fit`, `garage.inspect`, `garage.item` and 4 more | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.wheels` | `vehicle.presets`, `garage.fit`, `garage.inspect`, `garage.item` and 4 more | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.applyPreset` | `garage.applyPreset` | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.restore` | `garage.restore`, `paint.exact`, `garage.inspect` | `HAS_MODEL_LOADED` | verified when it reads as asked |
| `Vehicle.dirt` | `garage.dirt` | its operation | verified when it reads as asked |
| `Ped.shoot` | `CLEAR_ENTITY_LAST_DAMAGE_ENTITY`, `SET_PED_RELATIONSHIP_GROUP_HASH`, `_SHOOT_TRIGGER_AT_COORDS`, `SET_CURRENT_PED_WEAPON` and 9 more | `_IS_FRIENDLY_WITH_PED`, `GET_PED_RELATIONSHIP_GROUP_HASH`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `HAS_ENTITY_BEEN_DAMAGED_BY_ENTITY` and 9 more | verified, or dispatched when it cannot read |
| `Ped.aim` | `SET_CURRENT_PED_WEAPON`, `SET_CONTROL_VALUE_NEXT_FRAME`, `TASK_VEHICLE_AIM_AT_PED`, `TASK_VEHICLE_AIM_AT_COORD` and 2 more | `_IS_PED_AIMING`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_FINAL_RENDERED_CAM_COORD`, `GET_FINAL_RENDERED_CAM_ROT` and 5 more | verified when it reads as asked |
| `Vehicle.popTyres` | `SET_VEHICLE_TYRES_CAN_BURST`, `SET_VEHICLE_TYRE_BURST` | `IS_VEHICLE_TYRE_BURST`, `GET_ENTITY_SPEED` | verified when it reads as asked |
| `Ped.putAway` | `SET_CURRENT_PED_WEAPON`, `_HIDE_PED_EQUIPPED_WEAPONS`, `SET_ENTITY_VISIBLE`, `MAKE_PED_DROP_WEAPON` | `_IS_PED_HOLDING_WEAPON_AT_ATTACH_POINT`, `GET_CURRENT_PED_WEAPON_ENTITY_INDEX` | verified when it reads as asked |
| `me.putAway` | `SET_CURRENT_PED_WEAPON`, `_HIDE_PED_EQUIPPED_WEAPONS`, `SET_ENTITY_VISIBLE`, `MAKE_PED_DROP_WEAPON` | `_IS_PED_HOLDING_WEAPON_AT_ATTACH_POINT`, `GET_CURRENT_PED_WEAPON_ENTITY_INDEX` | verified when it reads as asked |
| `Ped.dropWeapon` | `SET_CURRENT_PED_WEAPON`, `MAKE_PED_DROP_WEAPON` |  | verified when it reads as asked |
| `me.dropWeapon` | `SET_CURRENT_PED_WEAPON`, `MAKE_PED_DROP_WEAPON` |  | verified when it reads as asked |
| `Ped.sitOn` | `FREEZE_ENTITY_POSITION`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK`, `CREATE_SCENARIO_POINT_HASH_ATTACHED_TO_ENTITY` and 8 more | `IS_PED_USING_SCENARIO_HASH`, `IS_VEHICLE_TYRE_BURST`, `GET_ENTITY_CAN_BE_DAMAGED`, `_IS_PED_HOLDING_WEAPON_AT_ATTACH_POINT` and 1 more | verified when it reads as asked |
| `hud.objective` | `hud.show` | `IS_CONTROL_JUST_PRESSED` | verified when it reads as asked |
| `hud.subtitle` | `hud.show` | `IS_CONTROL_JUST_PRESSED` | verified when it reads as asked |
| `hud.hint` | `hud.show` | `IS_CONTROL_JUST_PRESSED` | verified when it reads as asked |
| `hud.tip` | `hud.show` | `IS_CONTROL_JUST_PRESSED` | verified when it reads as asked |
| `hud.toast` | `hud.show` | `IS_CONTROL_JUST_PRESSED` | verified when it reads as asked |
| `hud.clear` | `hud.clear` | `IS_CONTROL_JUST_PRESSED` | no state |
| `hud.ask` | `hud.ask` | `IS_CONTROL_JUST_PRESSED` | verified when it reads as asked |
| `hud.label` | `hud.label` | the game's own records | verified when it reads as asked |
| `hud.visible` | `hud.visible` | `PLAYER_ID` | verified when it reads as asked |
| `hud.title` | `STOP_SCRIPTED_CONVERSATION` | `_GET_PERSCHAR_NAME`, `GET_PLAYER_INDEX`, `_GET_PLAYER_CHARACTER_HASH`, `_GET_STATUS_OF_SAVEGAME_OPERATION` and 3 more | verified when it reads as asked |
| `Ped.give` | `_GIVE_WEAPON_TO_PED_WITH_OPTIONS`, `SET_PED_AMMO_BY_TYPE`, `SET_CURRENT_PED_WEAPON` | `GET_CURRENT_PED_WEAPON_ENTITY_INDEX`, `PLAYER_PED_ID`, `IS_WEAPON_VALID`, `IS_PED_A_PLAYER` and 13 more | verified when it reads as asked |
| `Ped.calm` | `CLEAR_PED_TASKS_IMMEDIATELY`, `FREEZE_ENTITY_POSITION`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK` and 1 more | `IS_PED_A_PLAYER`, `IS_PED_FLEEING`, `_GET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `_IS_ENTITY_FROZEN` and 1 more | verified when it reads as asked |
| `journey.drive` |  | `DOES_ENTITY_EXIST`, `IS_ENTITY_DEAD`, `GET_PED_IN_VEHICLE_SEAT`, `GET_ENTITY_COORDS` and 2 more | verified, or dispatched when it cannot read |
| `Entity.color` | `scene.note` | its operation | verified when it reads as asked |
| `lamp.on` | `DRAW_LIGHT_WITH_RANGE` | `GET_PED_BONE_COORDS`, `GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS`, `GET_FRAME_TIME`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` and 1 more | verified when it reads as asked |
| `lamp.set` | `DRAW_LIGHT_WITH_RANGE` | `GET_FRAME_TIME`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_ENTITY_VELOCITY` | verified when it reads as asked |
| `lamp.off` | `DRAW_LIGHT_WITH_RANGE` | `GET_FRAME_TIME`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_ENTITY_VELOCITY` | verified when it reads as asked |
| `law.setWanted` | `CLEAR_PLAYER_WANTED_LEVEL`, `SET_MAX_WANTED_LEVEL`, `_SET_WANTED_LEVEL_FOR_PED`, `_ABSOLVE_PED_CRIMES` and 1 more | `GET_MAX_WANTED_LEVEL`, `GET_PLAYER_WANTED_LEVEL`, `_GET_WANTED_INCIDENT_FOR_PED`, `_GET_WANTED_LAW_INCIDENT_OWNER_THREAD` and 2 more | verified when it reads as asked |
| `law.clear` |  | law.setWanted: the stars | no state |
| `law.release` | `SET_MAX_WANTED_LEVEL` | `GET_MAX_WANTED_LEVEL`, `GET_PLAYER_WANTED_LEVEL` | no state |
| `law.ignorePlayer` | `SET_POLICE_IGNORE_PLAYER` | `_GET_ITEMSLOT_KIT_FOR_PED` | verified, or dispatched when it cannot read |
| `law.dispatch` | `_CREATE_LAW_DISPATCH_RESPONSE_FOR_COORDS` | `IS_LAW_INCIDENT_ACTIVE`, `GET_PLAYER_WANTED_LEVEL` | verified, or dispatched when it cannot read |
| `law.patrol` | `SET_VEHICLE_FORWARD_SPEED`, `START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE`, `_CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH`, `SET_ENTITY_HEADING` and 16 more | `IS_CAM_RENDERING`, `GET_CAM_COORD`, `GET_CAM_ROT`, `GET_CAM_FOV` and 38 more | verified, or dispatched when it cannot read |
| `Ped.fight` | `SET_PED_FLEE_ATTRIBUTES`, `SET_PED_COMBAT_ATTRIBUTES`, `TASK_COMBAT_PED` | `IS_PED_IN_COMBAT`, `GET_IS_TASK_ACTIVE` | verified, or dispatched when it cannot read |
| `Ped.flee` | `TASK_FLEE_PED` | `IS_PED_FLEEING` | verified, or dispatched when it cannot read |
| `Ped.arrest` | `TASK_ARREST_PED` | `_IS_PED_ARRESTING_ANY_PED`, `IS_PED_BEING_ARRESTED` | verified when it reads as asked |
| `anim.layer` | `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM`, `CREATE_ANIM_SCENE`, `TASK_ENTER_ANIM_SCENE` and 2 more | `IS_ENTITY_PLAYING_ANIM`, `GET_ENTITY_ANIM_CURRENT_TIME`, `GET_GAME_TIMER`, `GET_ENTITY_BONE_INDEX_BY_NAME` and 14 more | verified when it reads as asked |
| `anim.stopLayer` | `PLAY_ENTITY_SCRIPTED_ANIM`, `STOP_ENTITY_ANIM`, `CREATE_ANIM_SCENE`, `TASK_ENTER_ANIM_SCENE` | `IS_ENTITY_PLAYING_ANIM`, `GET_ENTITY_ANIM_CURRENT_TIME`, `GET_GAME_TIMER`, `_CAN_CREATE_ANIM_SCENE` and 10 more | verified when it reads as asked |
| `cam.view` | `look.view` | the game's own records | verified when it reads as asked |
| `looks.put` | `outfit`, `look.timecycle` | `GET_TIMECYCLE_MODIFIER_INDEX` | verified when it reads as asked |
| `looks.takeOff` | `outfit` | the game's own records | verified when it reads as asked |
| `Ped.giveItem` | `item` | the game's own records | verified when it reads as asked |
| `Entity.setMaterial` | `SET_OBJECT_TINT_INDEX`, `_SET_MATERIAL_VECTOR_FOR_ENTITY`, `_SET_MATERIAL_FILL_LEVEL_FOR_ENTITY`, `SET_MODEL_AS_NO_LONGER_NEEDED` and 1 more | `GET_OBJECT_TINT_INDEX` | verified when it reads as asked |
| `Entity.restoreMaterials` | `SET_MODEL_AS_NO_LONGER_NEEDED` | `GET_OBJECT_TINT_INDEX` | verified when it reads as asked |
| `materials.restoreAll` | `SET_MODEL_AS_NO_LONGER_NEEDED` | `GET_OBJECT_TINT_INDEX` | verified when it reads as asked |
| `mesh.spawn` | `SET_ENTITY_LOD_DIST` | `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` | verified, or dispatched when it cannot read |
| `mission.play` | `SET_PED_INTO_VEHICLE` | `IS_ENTITY_DEAD`, `GET_GAME_TIMER`, `GET_ENTITY_COORDS`, `GET_PLAYER_WANTED_LEVEL` and 12 more | verified when it reads as asked |
| `mission.stop` |  |  | no state |
| `mission.answer` |  |  | dispatched |
| `Ped.goTo` | `TASK_GO_TO_COORD_ANY_MEANS`, `CLEAR_PED_TASKS`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK` | `_IS_ENTITY_FROZEN`, `_IS_PED_INTIMIDATED`, `GET_ENTITY_COORDS` | verified, or dispatched when it cannot read |
| `Ped.goAway` | `TASK_GO_TO_COORD_ANY_MEANS`, `CLEAR_PED_TASKS`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK` and 6 more | `GET_ENTITY_COORDS`, `_IS_ENTITY_FROZEN`, `_IS_PED_INTIMIDATED` | verified, or dispatched when it cannot read |
| `Ped.follow` | `TASK_GO_TO_ENTITY`, `SET_ENTITY_COORDS_NO_OFFSET`, `CLEAR_PED_TASKS_IMMEDIATELY`, `CLEAR_PED_TASKS` and 2 more | `_IS_ENTITY_FROZEN`, `_IS_PED_INTIMIDATED`, `GET_ENTITY_COORDS` | verified when it reads as asked |
| `Ped.getIn` | `TASK_ENTER_VEHICLE`, `CLEAR_PED_TASKS`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK` | `GET_PED_IN_VEHICLE_SEAT`, `_IS_ENTITY_FROZEN`, `_IS_PED_INTIMIDATED` | verified when it reads as asked |
| `Ped.getOut` | `TASK_LEAVE_VEHICLE` | `GET_VEHICLE_PED_IS_USING` | verified when it reads as asked |
| `Ped.hand` | `entity.bones` | `IS_ENTITY_ATTACHED_TO_ENTITY`, `GET_ENTITY_COORDS`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_WORLD_POSITION_OF_ENTITY_BONE` | verified when it reads as asked |
| `anim.load` | `clip.add`, `clip.list`, `clip.remove` | the game's own records | verified when it reads as asked |
| `anim.unload` | `clip.remove`, `clip.list` | the game's own records | verified when it reads as asked |
| `materials.palette` |  |  | verified when it reads as asked |
| `materials.undoPalette` |  |  | verified when it reads as asked |
| `film.passBy` | `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_VEHICLE_ENGINE_ON`, `SET_ENTITY_VELOCITY`, `ACTIVATE_PHYSICS` and 11 more | `GET_ENTITY_HEALTH`, `_IS_VEHICLE_GRAPHICS_READY`, `IS_VEHICLE_ON_ALL_WHEELS`, `GET_ENTITY_HEIGHT_ABOVE_GROUND` and 12 more | verified when it reads as asked |
| `film.walk` | `TASK_GO_TO_COORD_ANY_MEANS`, `START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE`, `REQUEST_COLLISION_AT_COORD`, `PIN_INTERIOR_IN_MEMORY` and 5 more | `GET_STREET_NAME_AT_COORD`, `IS_POINT_ON_ROAD`, `GET_CLOSEST_VEHICLE_NODE_WITH_HEADING`, `IS_CAM_RENDERING` and 24 more | verified when it reads as asked |
| `Ped.handsUp` | `_TASK_INTIMIDATED_2`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK`, `CLEAR_PED_TASKS` | `_IS_PED_INTIMIDATED`, `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST`, `_IS_ENTITY_FROZEN` | verified when it reads as asked |
| `Ped.cower` | `TASK_COWER`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK`, `CLEAR_PED_TASKS` | `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST`, `_IS_ENTITY_FROZEN` | verified when it reads as asked |
| `Ped.crouch` | `TASK_SET_CROUCH_MOVEMENT` | `_IS_ENTITY_FROZEN`, `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST` | verified when it reads as asked |
| `Ped.takeCover` | `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK`, `TASK_ENTER_COVER` | `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST`, `_IS_ENTITY_FROZEN`, `GET_IS_TASK_ACTIVE` and 1 more | verified when it reads as asked |
| `Ped.jump` | `TASK_GO_TO_COORD_ANY_MEANS`, `TASK_JUMP`, `TASK_STAND_STILL`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS` and 1 more | `IS_PED_JUMPING`, `GET_ENTITY_SPEED`, `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST` and 1 more | verified when it reads as asked |
| `Ped.climb` | `TASK_GO_TO_COORD_ANY_MEANS`, `CLEAR_PED_TASKS`, `TASK_TURN_PED_TO_FACE_COORD`, `TASK_CLIMB` and 2 more | `IS_PED_CLIMBING`, `IS_PED_VAULTING`, `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST` and 1 more | verified when it reads as asked |
| `Ped.throw` | `TASK_SHOOT_WITH_WEAPON`, `CLEAR_PED_TASKS`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK` | `_IS_WEAPON_THROWABLE`, `IS_PROJECTILE_TYPE_WITHIN_DISTANCE`, `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST` and 1 more | verified, or dispatched when it cannot read |
| `Ped.carry` | `TASK_CARRIABLE`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK`, `_REQUEST_CARRIABLE_CONFIG` | `_GET_CURRENT_OPTIMAL_CARRY_CONFIG`, `_IS_ENTITY_FROZEN`, `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST` and 6 more | verified when it reads as asked |
| `Ped.putDown` | `_TASK_DROP_ENTITY`, `CLEAR_PED_TASKS_IMMEDIATELY`, `DETACH_CARRIABLE_ENTITY`, `TASK_CARRIABLE` and 2 more | `_GET_FIRST_ENTITY_PED_IS_CARRYING`, `_GET_CHARACTER_CARRYING_PED`, `_GET_CURRENT_OPTIMAL_CARRY_CONFIG`, `_IS_ENTITY_FROZEN` and 3 more | verified when it reads as asked |
| `Vehicle.trunk` | `TASK_KNOCKED_OUT`, `CLEAR_PED_TASKS_IMMEDIATELY`, `DETACH_CARRIABLE_ENTITY`, `TASK_CARRIABLE` and 1 more | `_GET_CURRENT_OPTIMAL_CARRY_CONFIG`, `_IS_ENTITY_FROZEN`, `_GET_CHARACTER_CARRYING_PED`, `IS_ENTITY_DEAD` and 2 more | verified when it reads as asked |
| `Ped.wander` | `TASK_WANDER_IN_AREA`, `TASK_WANDER_STANDARD`, `SET_BLOCKING_OF_NON_TEMPORARY_EVENTS`, `SET_PED_KEEP_TASK` | `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST`, `_IS_ENTITY_FROZEN` | verified when it reads as asked |
| `Ped.patrol` | `OPEN_SEQUENCE_TASK`, `TASK_GO_TO_COORD_ANY_MEANS`, `TASK_STAND_STILL`, `SET_SEQUENCE_TO_REPEAT` and 6 more | `GET_SEQUENCE_PROGRESS`, `IS_ENTITY_DEAD`, `DOES_ENTITY_EXIST`, `_IS_ENTITY_FROZEN` | verified when it reads as asked |
| `anim.compose` | `clip.add`, `clip.list`, `clip.remove` | `IS_PED_MALE`, `GET_ENTITY_BONE_INDEX_BY_NAME`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_GAME_TIMER` and 2 more | verified when it reads as asked |
| `phone.message` | `STOP_SCRIPTED_CONVERSATION` | `GET_PLAYER_INDEX`, `_GET_PLAYER_CHARACTER_HASH`, `_GET_STATUS_OF_SAVEGAME_OPERATION`, `_IS_AUTOSAVE_QUEUED` and 6 more | verified when it reads as asked |
| `phone.clear` | `STOP_SCRIPTED_CONVERSATION` | `_GET_PERSCHAR_NAME`, `GET_PLAYER_INDEX`, `_GET_PLAYER_CHARACTER_HASH`, `_GET_STATUS_OF_SAVEGAME_OPERATION` and 3 more | verified when it reads as asked |
| `phone.call` | `PLAY_FACIAL_ANIM`, `STOP_SCRIPTED_CONVERSATION` | `IS_PED_MALE`, `GET_ENTITY_BONE_INDEX_BY_NAME`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_ENTITY_FORWARD_VECTOR` and 12 more | verified, or dispatched when it cannot read |
| `phone.hangUp` | `STOP_SCRIPTED_CONVERSATION` | `_GET_STATUS_OF_SAVEGAME_OPERATION`, `_IS_AUTOSAVE_QUEUED`, `_IS_SAVE_IN_PROGRESS`, `_GET_PERSCHAR_NAME` and 5 more | verified when it reads as asked |
| `phone.screen` | `SET_CONTROL_VALUE_NEXT_FRAME` | `_GET_MOBILE_PHONE_STATE_FOR_PED`, `GET_CONTROL_NORMAL` | verified, or dispatched when it cannot read |
| `Entity.setPicture` | `SET_ENTITY_ROTATION` | the game's own records | verified when it reads as asked |
| `picture.hang` | `SET_ENTITY_ROTATION`, `START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE`, `REQUEST_COLLISION_AT_COORD`, `PIN_INTERIOR_IN_MEMORY` and 1 more | `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_INTERIOR_AT_COORDS`, `GET_SHAPE_TEST_RESULT`, `GET_SHAPE_TEST_RESULT_INCLUDING_MATERIAL` and 14 more | verified when it reads as asked |
| `place.fit` | `SET_ENTITY_ROTATION`, `SET_ENTITY_COORDS_NO_OFFSET` | `GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS`, `DOES_ENTITY_EXIST`, `GET_ENTITY_COORDS`, `GET_ENTITY_ROTATION` and 2 more | verified when it reads as asked |
| `place.align` | `SET_ENTITY_ROTATION`, `SET_ENTITY_COORDS_NO_OFFSET` | `GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS`, `DOES_ENTITY_EXIST`, `GET_ENTITY_COORDS`, `GET_ENTITY_ROTATION` and 2 more | verified when it reads as asked |
| `place.snap` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION` | `GET_ENTITY_ROTATION` | verified when it reads as asked |
| `place.around` | `SET_ENTITY_ROTATION`, `SET_ENTITY_COORDS_NO_OFFSET` | `GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS`, `DOES_ENTITY_EXIST`, `GET_ENTITY_COORDS`, `GET_ENTITY_ROTATION` and 3 more | verified when it reads as asked |
| `place.undo` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION` | `GET_ENTITY_ROTATION` | verified when it reads as asked |
| `practical.take` | `CLEAR_OVERRIDE_WEATHER`, `CLEAR_WEATHER_TYPE_PERSIST`, `SET_WEATHER_TYPE`, `_SET_WEATHER_TYPE_FROZEN` and 25 more | `GET_CLOCK_HOURS`, `GET_CLOCK_MINUTES`, `GET_PREV_WEATHER_TYPE_HASH_NAME`, `GET_NEXT_WEATHER_TYPE_HASH_NAME` and 31 more | verified, or dispatched when it cannot read |
| `prefab.build` | `SET_ENTITY_VISIBLE`, `SET_ENTITY_AS_MISSION_ENTITY`, `SET_ENTITY_HEADING`, `SET_PED_INTO_VEHICLE` and 8 more | `GET_PED_IN_VEHICLE_SEAT`, `IS_ENTITY_VISIBLE`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `PLAYER_PED_ID` and 9 more | verified when it reads as asked |
| `prefab.car` | `SET_VEHICLE_ON_GROUND_PROPERLY`, `SET_MODEL_AS_NO_LONGER_NEEDED`, `REQUEST_MODEL` | `IS_MODEL_IN_CDIMAGE`, `GET_MODEL_DIMENSIONS` | verified when it reads as asked |
| `Assembly.show` | `SET_ENTITY_VISIBLE`, `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA` and 8 more | `IS_ENTITY_VISIBLE`, `GET_ENTITY_ALPHA`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 8 more | verified when it reads as asked |
| `Assembly.hide` | `SET_ENTITY_VISIBLE`, `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA` and 8 more | `IS_ENTITY_VISIBLE`, `GET_ENTITY_ALPHA`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 8 more | verified when it reads as asked |
| `Assembly.set` | `SET_ENTITY_VISIBLE`, `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA` and 8 more | `IS_ENTITY_VISIBLE`, `GET_ENTITY_ALPHA`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 8 more | verified when it reads as asked |
| `Assembly.clone` | `SET_ENTITY_VISIBLE`, `SET_ENTITY_AS_MISSION_ENTITY`, `SET_ENTITY_HEADING`, `SET_PED_INTO_VEHICLE` and 8 more | `IS_ENTITY_VISIBLE`, `GET_ENTITY_MODEL`, `GET_MODEL_DIMENSIONS`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS` and 8 more | verified when it reads as asked |
| `Assembly.delete` | `SET_ENTITY_VISIBLE`, `SET_PED_INTO_VEHICLE`, `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA` and 8 more | `IS_ENTITY_VISIBLE`, `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `PLAYER_PED_ID`, `GET_ENTITY_ALPHA` and 7 more | verified when it reads as asked |
| `Entity.appearance` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 8 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `Entity.scale` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `Entity.alpha` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `Entity.resetAlpha` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `Entity.visible` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `Entity.collision` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `Entity.tint` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_OBJECT_TINT_INDEX`, `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED` and 6 more | verified when it reads as asked |
| `Entity.lights` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `Entity.material` | `_SET_OBJECT_SCALE`, `SET_ENTITY_ALPHA`, `RESET_ENTITY_ALPHA`, `SET_ENTITY_VISIBLE` and 5 more | `GET_ENTITY_ALPHA`, `IS_ENTITY_VISIBLE`, `GET_ENTITY_COLLISION_DISABLED`, `_IS_ENTITY_FROZEN` and 6 more | verified when it reads as asked |
| `prefab.ramp` | `SET_ENTITY_ROTATION`, `START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE`, `REQUEST_COLLISION_AT_COORD`, `PIN_INTERIOR_IN_MEMORY` and 1 more | `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_ENTITY_COORDS`, `GET_ENTITY_ROTATION`, `GET_INTERIOR_AT_COORDS` and 15 more | verified when it reads as asked |
| `prefab.wall` | `START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE`, `REQUEST_COLLISION_AT_COORD`, `PIN_INTERIOR_IN_MEMORY`, `UNPIN_INTERIOR` | `GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS`, `GET_CLOCK_HOURS`, `GET_CLOCK_MINUTES`, `GET_INTERIOR_AT_COORDS` and 16 more | verified when it reads as asked |
| `Vehicle.doors` | `SET_VEHICLE_DOORS_LOCKED`, `SET_VEHICLE_DOOR_OPEN`, `SET_VEHICLE_DOOR_SHUT` | `GET_VEHICLE_DOOR_ANGLE_RATIO`, `GET_VEHICLE_DOOR_LOCK_STATUS` | verified when it reads as asked |
| `Vehicle.windows` | `ROLL_DOWN_WINDOW`, `ROLL_UP_WINDOW`, `REMOVE_VEHICLE_WINDOW` | `IS_VEHICLE_WINDOW_INTACT`, `GET_VEHICLE_DOOR_ANGLE_RATIO` | verified when it reads as asked |
| `Vehicle.lights` | `SET_VEHICLE_LIGHTS`, `SET_VEHICLE_INDICATOR_LIGHTS`, `SET_VEHICLE_INTERIORLIGHT`, `SET_SIREN_WITH_NO_DRIVER` and 5 more | `DOES_ENTITY_EXIST`, `IS_VEHICLE_SIREN_ON`, `IS_VEHICLE_ALARM_ACTIVATED`, `_GET_ITEMSLOT_KIT_FOR_PED` | verified, or dispatched when it cannot read |
| `Vehicle.horn` | `_PLAY_VEHICLE_HORN_FOR_DURATION` |  | dispatched |
| `Entity.push` | `SET_ENTITY_VELOCITY`, `SET_ENTITY_ANGULAR_VELOCITY`, `SET_VEHICLE_FORWARD_SPEED` | `GET_ENTITY_COORDS`, `GET_ENTITY_SPEED` | verified when it reads as asked |
| `hud.mark` | `BLIP_ADD_FOR_COORDS`, `_BLIP_SET_ATTACHED_ENTITY`, `SET_BLIP_SPRITE`, `SET_BLIP_COORDS` and 4 more | `GET_ENTITY_COORDS`, `DOES_BLIP_EXIST`, `GET_BLIP_COORDS`, `GET_BLIP_FROM_ENTITY` | verified when it reads as asked |
| `hud.unmark` | `REMOVE_BLIP`, `SET_BLIP_COORDS` | `DOES_BLIP_EXIST`, `GET_BLIP_COORDS` | verified when it reads as asked |
| `Rope.setLength` | `_ROPE_SET_LENGTH` | `_ROPE_IS_BROKEN`, `_ROPE_IS_ATTACHED_TO_ENTITY`, `GET_ENTITY_MODEL` | verified, or dispatched when it cannot read |
| `Rope.cut` | `_ROPE_BREAK`, `DETACH_ENTITY`, `ACTIVATE_PHYSICS`, `SET_ENTITY_AS_NO_LONGER_NEEDED` and 5 more | `_ROPE_IS_BROKEN`, `IS_ENTITY_ATTACHED_TO_ENTITY`, `GET_ENTITY_MODEL`, `DOES_ENTITY_EXIST` and 18 more | verified when it reads as asked |
| `Rope.letGo` | `_ROPE_RELEASE_ENTITY`, `_ROPE_RELEASE_FROM_END`, `DETACH_VEHICLE_FROM_TOW_TRUCK`, `DETACH_VEHICLE_FROM_TRAILER` and 2 more | `IS_ENTITY_ATTACHED_TO_ENTITY`, `_ROPE_IS_ATTACHED_TO_ENTITY`, `GET_ENTITY_MODEL` | verified, or dispatched when it cannot read |
| `Rope.delete` | `DETACH_ENTITY`, `ACTIVATE_PHYSICS` | `IS_ENTITY_ATTACHED_TO_ENTITY`, `GET_ENTITY_MODEL` | verified when it reads as asked |
| `Vehicle.tow` | `SET_VEHICLE_HANDBRAKE`, `SET_VEHICLE_DISABLE_TOWING`, `_ATTACH_ENTITY_TO_TOW_TRUCK`, `SET_VEHICLE_TOW_TRUCK_ARM_POSITION` and 13 more | `_GET_VEHICLE_TOWING_VEHICLE`, `_VEHICLE_IS_TOW_TRUCK`, `_IS_ENTITY_FROZEN`, `IS_ENTITY_ATTACHED_TO_ENTITY` and 23 more | verified when it reads as asked |
| `Ped.usePoint` | `TASK_USE_NEAREST_SCENARIO_TO_COORD_WARP`, `TASK_USE_NEAREST_SCENARIO_TO_COORD`, `TASK_USE_SCENARIO_POINT`, `FREEZE_ENTITY_POSITION` and 12 more | `IS_PED_ACTIVE_IN_SCENARIO`, `PED_HAS_USE_SCENARIO_TASK`, `GET_ENTITY_COORDS`, `GET_ENTITY_HEADING` and 5 more | verified, or dispatched when it cannot read |
| `routines.start` |  | `GET_GAME_TIMER` | no state |
| `routines.stop` |  |  | no state |
| `routines.again` |  |  | no state |
| `Entity.viewBox` | `bounds.get`, `bounds.set` | the game's own records | verified when it reads as asked |
| `scene.back` | `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_ENTITY_AS_NO_LONGER_NEEDED`, `SET_ENTITY_AS_MISSION_ENTITY`, `DELETE_PED` and 3 more | `GET_ENTITY_MODEL`, `GET_ENTITY_COORDS`, `GET_ENTITY_HEADING`, `GET_ENTITY_SPEED` and 16 more | verified when it reads as asked |
| `anim.scene.create` | `CREATE_ANIM_SCENE` | `_CAN_CREATE_ANIM_SCENE`, `_IS_ANIM_SCENE_REGISTERED`, `GET_ID_OF_THIS_THREAD`, `GET_NAME_OF_SCRIPT_WITH_THIS_ID` and 4 more | verified when it reads as asked |
| `Ped.side` | `SET_PED_RELATIONSHIP_GROUP_HASH` | `GET_PED_RELATIONSHIP_GROUP_HASH`, `GET_RELATIONSHIP_BETWEEN_PEDS`, `_IS_FRIENDLY_WITH_PED` | verified when it reads as asked |
| `spatial.regions` | `materials.regions` | `GET_SCREEN_COORD_FROM_WORLD_COORD`, `GET_OBJECT_TINT_INDEX` | verified when it reads as asked |
| `spatial.inPicture` | `SET_ENTITY_VISIBLE` | changes nothing that lasts: it takes a picture | no state |
| `Ped.speak` | `PLAY_PED_AMBIENT_SPEECH_NATIVE` | `IS_ANY_SPEECH_PLAYING` | verified, or dispatched when it cannot read |
| `stage.motionTake` | `SET_ENTITY_ROTATION` | `PLAYER_PED_ID`, `DOES_ENTITY_EXIST`, `IS_ENTITY_DEAD`, `GET_VEHICLE_PED_IS_USING` and 4 more | verified when it reads as asked |
| `story.addMoney` | `money.add` | the game's own records | verified when it reads as asked |
| `story.holdSaves` | `saves.hold` | the game's own records | verified when it reads as asked |
| `story.flow` | `story.flow`, `story.status` | the game's own records | verified when it reads as asked |
| `story.start` | `_CHANGE_PLAYER_TO_PED`, `CLEAR_PED_TASKS_IMMEDIATELY`, `SET_PED_INTO_VEHICLE`, `REMOVE_IPL_HASH` and 14 more | `GET_ENTITY_COORDS`, `GET_BLIP_FROM_ENTITY`, `GET_ENTITY_HEADING`, `IS_PLAYER_TARGETTING_ENTITY` and 36 more | verified, or dispatched when it cannot read |
| `story.pass` | `story.flow`, `story.nodes`, `story.status`, `story.act` | `_GET_STATE_FLAGS_OF_CONTENT_LOCATION`, `_GET_TRANSFORM_POSITION_FROM_GUID`, `_GET_IS_UNLOCKED_FOR_GUID`, `_GET_NAME_HASH_OF_GUID` and 4 more | verified when it reads as asked |
| `story.leave` | `story.act`, `story.nodes`, `story.status` | `_GET_INSTANCE_ITEMS`, `_GET_INSTANCE_GUID`, `_GET_INSTANCE_ITEM_STATUS`, `_GET_SCRIPT_THREAD_GUID` and 4 more | verified when it reads as asked |
| `story.fail` | `SET_ENTITY_HEALTH` | `GET_ENTITY_HEALTH`, `GET_ENTITY_MAX_HEALTH` | verified when it reads as asked |
| `story.skip` | `story.act`, `story.nodes`, `story.status` | `_GET_INSTANCE_ITEMS`, `_GET_INSTANCE_GUID`, `_GET_INSTANCE_ITEM_STATUS`, `_GET_SCRIPT_THREAD_GUID` and 4 more | verified when it reads as asked |
| `story.retry` | `story.act`, `story.nodes`, `story.status` | `_GET_INSTANCE_ITEMS`, `_GET_INSTANCE_GUID`, `_GET_INSTANCE_ITEM_STATUS`, `_GET_SCRIPT_THREAD_GUID` and 4 more | verified when it reads as asked |
| `story.restart` | `story.act`, `story.nodes`, `story.status` | `_GET_INSTANCE_ITEMS`, `_GET_INSTANCE_GUID`, `_GET_INSTANCE_ITEM_STATUS`, `_GET_SCRIPT_THREAD_GUID` and 4 more | verified when it reads as asked |
| `story.jump` | `_CAM_SET_GAMEPLAY_RELATIVE_HEADING_AND_PITCH`, `SET_ENTITY_HEADING`, `FREEZE_ENTITY_POSITION`, `SET_ENTITY_VELOCITY` and 2 more | `GET_ENTITY_COORDS`, `_GET_STATE_FLAGS_OF_CONTENT_LOCATION`, `_GET_TRANSFORM_POSITION_FROM_GUID`, `_GET_IS_UNLOCKED_FOR_GUID` and 7 more | verified when it reads as asked |
| `place.on` | `ACTIVATE_PHYSICS` |  | verified when it reads as asked |
| `place.settle` | `ACTIVATE_PHYSICS` |  | verified when it reads as asked |
| `timeline.start` | `CLEAR_PLAYER_WANTED_LEVEL`, `_SET_WEATHER_TYPE_FROZEN`, `CLEAR_OVERRIDE_WEATHER`, `CLEAR_WEATHER_TYPE_PERSIST` and 3 more | `GET_PREV_WEATHER_TYPE_HASH_NAME`, `GET_NEXT_WEATHER_TYPE_HASH_NAME`, `GET_PLAYER_WANTED_LEVEL`, `GET_ENTITY_COORDS` and 4 more | verified when it reads as asked |
| `cam.orbit` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION` | `GET_ENTITY_COORDS`, `GET_FINAL_RENDERED_CAM_COORD`, `GET_ENTITY_ROTATION`, `GET_FRAME_COUNT` | verified when it reads as asked |
| `cam.push` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION` | `GET_ENTITY_COORDS`, `GET_FINAL_RENDERED_CAM_COORD`, `GET_ENTITY_ROTATION`, `GET_FRAME_COUNT` | verified when it reads as asked |
| `cam.flyover` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION` | `GET_ENTITY_COORDS`, `GET_FINAL_RENDERED_CAM_COORD`, `GET_ENTITY_ROTATION`, `GET_FRAME_COUNT` | verified when it reads as asked |
| `cam.establish` | `SET_ENTITY_COORDS_NO_OFFSET`, `SET_ENTITY_ROTATION` | `GET_ENTITY_COORDS`, `GET_FINAL_RENDERED_CAM_COORD`, `GET_ENTITY_ROTATION`, `GET_FRAME_COUNT` | verified when it reads as asked |
| `cam.inspect` | `START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE`, `CREATE_CAMERA`, `SET_CAM_ACTIVE`, `RENDER_SCRIPT_CAMS` and 10 more | `GET_FINAL_RENDERED_CAM_COORD`, `PLAYER_PED_ID`, `GET_SHAPE_TEST_RESULT`, `GET_SCREEN_COORD_FROM_WORLD_COORD` and 19 more | verified when it reads as asked |
| `controller.start` | `CLEAR_PLAYER_WANTED_LEVEL`, `_SET_WEATHER_TYPE_FROZEN`, `CLEAR_OVERRIDE_WEATHER`, `CLEAR_WEATHER_TYPE_PERSIST` and 3 more | `GET_PREV_WEATHER_TYPE_HASH_NAME`, `GET_NEXT_WEATHER_TYPE_HASH_NAME`, `GET_PLAYER_WANTED_LEVEL`, `GET_ENTITY_COORDS` and 4 more | verified when it reads as asked |
| `Venue.start` |  |  | no state |
| `Venue.fill` |  |  | no state |
| `vision.take` | `START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE`, `CLEAR_OVERRIDE_WEATHER`, `CLEAR_WEATHER_TYPE_PERSIST`, `SET_WEATHER_TYPE` and 15 more | `IS_ENTITY_VISIBLE`, `GET_CLOCK_HOURS`, `GET_CLOCK_MINUTES`, `DOES_ENTITY_EXIST` and 46 more | verified, or dispatched when it cannot read |
| `vision.check` |  | `GET_FRAME_COUNT`, `IS_ENTITY_ATTACHED`, `IS_ENTITY_PLAYING_ANIM`, `DOES_ENTITY_EXIST` and 2 more | no state |
| `vision.repair` |  |  | no state |
| `vision.frame` |  |  | verified when it reads as asked |
| `vision.settle` |  |  | verified when it reads as asked |
| `vision.bring` | `SET_VEHICLE_ON_GROUND_PROPERLY` | `IS_POINT_ON_ROAD`, `GET_WATER_HEIGHT`, `DOES_ENTITY_EXIST`, `GET_ENTITY_COORDS` and 1 more | verified when it reads as asked |
| `Ped.pointAt` |  | `GET_ENTITY_BONE_INDEX_BY_NAME`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_FRAME_COUNT` | verified when it reads as asked |
| `Ped.say` | `PLAY_FACIAL_ANIM`, `REQUEST_ANIM_DICT`, `REMOVE_ANIM_DICT`, `PLAY_ENTITY_SCRIPTED_ANIM` and 3 more | `IS_PED_MALE`, `GET_ENTITY_BONE_INDEX_BY_NAME`, `GET_WORLD_POSITION_OF_ENTITY_BONE`, `GET_ENTITY_FORWARD_VECTOR` and 18 more | verified, or dispatched when it cannot read |
| `sound.play` | `sound.play`, `sound.set` | `GET_ENTITY_COORDS`, `GET_FINAL_RENDERED_CAM_COORD` | verified when it reads as asked |
| `sound.stop` | `sound.set` | `GET_ENTITY_COORDS`, `GET_FINAL_RENDERED_CAM_COORD` | verified when it reads as asked |
| `sound.set` | `sound.set` | `GET_ENTITY_COORDS`, `GET_FINAL_RENDERED_CAM_COORD` | verified when it reads as asked |
| `sound.output` | `sound.output` | its operation | verified when it reads as asked |
| `radio.tune` | `radio` | the game's own records | verified when it reads as asked |
| `Vehicle.roof` | `LOWER_CONVERTIBLE_ROOF`, `RAISE_CONVERTIBLE_ROOF` | `GET_CONVERTIBLE_ROOF_STATE`, `IS_VEHICLE_A_CONVERTIBLE`, `_GET_VEHICLE_PETROL_CAPACITY_AND_LEVEL` | verified when it reads as asked |
| `Vehicle.fuel` | `_SET_PETROL_LEVEL_FRACTION` | `_GET_VEHICLE_PETROL_CAPACITY_AND_LEVEL` | verified when it reads as asked |
| `radio.volume` | `_SET_ENTITY_RADIO_VOLUME` |  | dispatched |
| `wardrobe.wear` | `_REMOVE_OUTFIT_KIT_FROM_PED`, `_APPLY_INVENTORY_ITEM_TO_PED`, `_RELEASE_OUTFIT_REQUEST` | `IS_PED_MALE`, `GET_ENTITY_COORDS` | verified, or dispatched when it cannot read |
| `wardrobe.takeOff` | `_REMOVE_OUTFIT_KIT_FROM_PED` | the game's own records | verified when it reads as asked |
| `wardrobe.undress` |  | wardrobe.wear and takeOff: the pieces the person wears | no state |
| `wardrobe.dress` |  | wardrobe.wear and takeOff: the pieces the person wears | no state |
| `wardrobe.restore` |  | wardrobe.wear and takeOff: the pieces the person wears | no state |
| `wardrobe.body` |  | wardrobe.wear and takeOff: the pieces the person wears | no state |
| `wardrobe.fit` | `_REMOVE_OUTFIT_KIT_FROM_PED`, `_APPLY_INVENTORY_ITEM_TO_PED`, `_RELEASE_OUTFIT_REQUEST` | `_GET_ITEMSLOT_KIT_FOR_PED`, `GET_ENTITY_COORDS`, `_GET_LAST_DRAWN_POSITION_OF_ENTITY_BONE`, `_GET_LAST_DRAWN_ROTATION_OF_ENTITY_BONE` and 2 more | verified when it reads as asked |
| `Entity.tag` |  |  | no state |
| `Entity.untag` |  |  | no state |
| `Group.hold` | `group.apply` | its operation | verified when it reads as asked |
| `Group.release` | `group.apply` | its operation | verified when it reads as asked |
| `Group.face` | `group.apply` | its operation | verified when it reads as asked |
| `Group.freeze` | `group.apply` | its operation | verified when it reads as asked |
| `Group.strip` | `group.apply` | its operation | verified when it reads as asked |
| `Group.scenario` | `group.apply` | its operation | verified when it reads as asked |
| `Group.delete` | `group.destroy` | its operation | verified when it reads as asked |
| `Assembly.move` |  |  | no state |
| `state.set` |  |  | no state |
| `state.delete` |  |  | no state |
| `game.when` |  |  | no state |
| `game.stopRule` |  |  | verified when it reads as asked |
| `trace.stop` | `trace.stop` | its operation | verified when it reads as asked |
| `picture.free` | `texture.unswap` | the game's own records | verified when it reads as asked |
| `mesh.free` | `texture.unswap` | the game's own records | verified when it reads as asked |
| `scripts.call` | `object.methods` | the game's own records | verified when it reads as asked |
| `scripts.release` | `object.release` | the game's own records | verified when it reads as asked |
| `scene.start` | `scene.start` | its operation | verified when it reads as asked |
| `scene.stop` | `scene.stop` | its operation | verified when it reads as asked |
