// For each part of the description of a build (FEATURE in addon/src/engine/builds/needs.h) the checks in the game that go
// through it: pieces of their names, as tools/check/verify.mjs --only takes them (so without a comma).
// tools/check/check-adapt.mjs runs them on an addon that works from a file; tools/tests/adapt.test.mjs keeps every part
// covered and every piece the name of a check.
export const PART_CHECKS = {
  clothes: ['what is on of a kind comes off', 'body and clothes of one person are changed'],
  looks: ['body and clothes of one person are changed', '50 Looks of ten models are worn'],
  body: ['body and clothes of one person are changed'],
  weapon_objects: ['a gun is emptied to one round', 'ammo without a name is about the weapon'],
  face: ['a mood is taken', 'a mood for a while'],
  face_hold: ['a face held at a phase is the same face each time', 'every frame of a film has the lips of its moment'],
  person: ['ways of walking are taken and read', 'every mark is taken'],
  car_parts: ['fit and remove a part', 'apply a preset', 'a fender from another car keeps its colour'],
  car_paint: ['paint a spawned car a named colour', 'a snapshot keeps an exact colour'],
  pools: ['pools with no radius count the whole pool', 'a probe names the thing it meets'],
  suspicion: ['how much people suspect the player'],
  stealth: ['the stealth level is set and read back'],
  doors: ['a door opens', 'a locked door stops the player'],
  size: ['a cone dropped on a crate at 4', 'the top of a crate at 5 stays in the picture'],
  settings: ['asked again about cars', 'more of people'],
  materials: ['inspect live materials across glass'],
  materials_set: ['turn glass windows pink'],
  materials_own: ['turn glass windows pink'],
  materials_replace: ['coloured things of the new kinds can be deleted at once'],
  materials_palette: ['one glass panel beside an untouched copy'],
  woven_colour: ['a shirt is dyed on one person'],
  materials_texture: ['coloured things of the new kinds can be deleted at once'],
  native_watch: ['memory and running numbers are read as they are'],
  method_watch: ['engine method calls of the running game scripts are counted'],
  script_objects: ['a game anim scene plays with a bound cast', 'three grants in a row'],
  script_methods: ['methods of a scene called by name do what they say'],
  story: ['the story offers named missions', 'Unwanted Attention is started and given up', 'a stage skipped'],
  pause: ['work under way stands still in a pause'],
  dialogs: ['a dialog is read', 'a dialog that offers to retry'],
  autosave: ['with saves held'],
  drawn_store: ['me.teleport turns back when the store'],
  sound_again: ['without a sound output a recording still holds the game'],
  pose_early: ['a turned chest and neck stand in the animation itself'],
  texture_store: ["a PNG file of one's own hangs on a wall"],
  dials: ['asked again about what players ask for', 'the sea rises by three metres'],
  own_clips: ['a body clip of its own moves an arm', 'a face clip of its own opens the mouth'],
};
// Whether the description itself is in order: the first to run.
export const FIRST = 'this build is described';
