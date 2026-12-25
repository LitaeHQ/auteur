// The game's own controls: what a button on the pad or a key does, by the name its scripts use (IS_CONTROL_PRESSED(0,
// joaat("INPUT_JUMP"))). 148 names come from the decompiled scripts; the others were found by hashing likely words against
// the actions the game's input settings list, and kept only where the words make sense together.
const LIST = `
on foot: MOVE_LR MOVE_UD MOVE_UP_ONLY MOVE_DOWN_ONLY MOVE_LEFT_ONLY MOVE_RIGHT_ONLY SPRINT JUMP DUCK DIVE COVER COVER_AIM COVER_TRANSITION ENTER LADDER_SLIDE LOOK_BEHIND
camera: LOOK_LR LOOK_UD LOOK_UP_ONLY LOOK_DOWN_ONLY LOOK_LEFT_ONLY LOOK_RIGHT_ONLY NEXT_CAMERA PREV_CAMERA SWITCH_CAMERA CAMERA_BACK FOCUS_CAM FOCUS_CAM_HOLD PC_FREE_LOOK CINEMATIC_CAM CINEMATIC_CAM_CHANGE_SHOT CINEMATIC_CAM_EXIT CINEMATIC_CAM_HOLD CINEMATIC_CAM_LR CINEMATIC_CAM_UD CINEMATIC_SLOWMO SCRIPTED_FLY_LR SCRIPTED_FLY_UD PHOTO_MODE OPEN_PHOTO_MODE
weapons: AIM ATTACK ACCURATE_AIM RELOAD SWITCH_SHOULDER SWITCH_FIRING_MODE TOGGLE_HOLSTER DRAW_WEAPON NEXT_WEAPON PREV_WEAPON SELECT_NEXT_WEAPON SELECT_PREV_WEAPON QUICK_SWAP_WEAPON SELECT_ITEM_WHEEL SELECT_NEXT_WHEEL OPEN_WHEEL_MENU WEAPON_SPECIAL WEAPON_SPECIAL_TWO WEAPON_SPECIAL_THREE WEAPON_SUB_ACTION TOGGLE_WEAPON_SCOPE SNIPER_ZOOM SNIPER_ZOOM_IN_ONLY SNIPER_ZOOM_OUT_ONLY SNIPER_ZOOM_IN_SECONDARY SNIPER_ZOOM_OUT_SECONDARY DETONATE QUICK_THROW THROW_CANCEL DROP_WEAPON DROP_AMMO
melee: MELEE_ATTACK MELEE_ATTACK_LIGHT MELEE_ATTACK_COMBO MELEE_BLOCK MELEE_FIRE MELEE_STRAFE MELEE_GRAPPLE MELEE_GRAPPLE_ATTACK MELEE_GRAPPLE_RELEASE MELEE_GRAPPLE_TURN MELEE_STANCE_UP MELEE_STANCE_DOWN MELEE_STANCE_LEFT MELEE_STANCE_RIGHT MELEE_STANCE_UD
people and things: CONTEXT CONTEXT_A CONTEXT_B CONTEXT_X CONTEXT_Y CONTEXT_LT CONTEXT_RT CONTEXT_SECONDARY CONTEXT_ACTION INTERACT_POS INTERACT_NEG INTERACT_MIDDLE_FINGER INTERACT_LOCKON INTERACT_LOCKON_A INTERACT_LOCKON_Y INTERACT_LOCKON_POS INTERACT_LOCKON_NEG INTERACT_LOCKON_NEG_ALTERNATE INTERACT_LOCKON_ROB INTERACT_LOCKON_TARGET_INFO INTERACT_LOCKON_TOGGLE INTERACT_LOCKON_VEH INTERACT_LOCKON_NEXT_TARGET INTERACT_LOCKON_PREV_TARGET INTERACT_LOCKON_STUDY_BINOCULARS TALK LOOT PICKUP CATCH CATCH_HOLD DROP RELEASE SURRENDER DYNAMIC_SCENARIO TOGGLE_HAND_HOLD ROBBERY_INSPECT INSPECT_LR INSPECT_UD INSPECT_ZOOM SPECIAL_ABILITY SPECIAL_ABILITY_ACTION SPECIAL_ABILITY_EXIT DANCE DANCE_STRAFE EMOTE_ACTION EMOTE_DANCE EMOTE_GREET EMOTE_TAUNT OPEN_EMOTE_WHEEL
any vehicle: VEH_ACCELERATE VEH_BRAKE VEH_HANDBRAKE VEH_MOVE_LR VEH_MOVE_UD VEH_MOVE_UP_ONLY VEH_MOVE_LEFT_ONLY VEH_MOVE_RIGHT_ONLY VEH_EXIT VEH_HORN VEH_HEADLIGHT VEH_HEADLIGHT_NEXT VEH_INDICATOR_LEFT VEH_INDICATOR_RIGHT VEH_ROOF VEH_SMASH_WINDOW VEH_DUCK VEH_SHUFFLE VEH_JUMP VEH_TRANSITION VEH_DETACH VEH_OPEN_VEHICLE_MENU VEHICLE_RESET VEH_NEXT_RADIO VEH_PREV_RADIO VEH_NEXT_RADIO_TRACK VEH_PREV_RADIO_TRACK VEH_AIM VEH_ATTACK VEH_RELOAD VEHICLE_MELEE VEH_TOGGLE_HOLSTER VEH_SELECT_NEXT_WEAPON VEH_SELECT_PREV_WEAPON VEH_PASSENGER_AIM VEH_PASSENGER_ATTACK
cars: VEH_CAR_ACCELERATE VEH_CAR_BRAKE VEH_CAR_TURN_LR VEH_CAR_BOOST VEH_CAR_AIM VEH_CAR_ATTACK
bicycles: VEH_PUSHBIKE_PEDAL VEH_PUSHBIKE_SPRINT VEH_PUSHBIKE_FRONT_BRAKE VEH_PUSHBIKE_REAR_BRAKE VEH_PUSHBIKE_JUMP
boats: VEH_BOAT_ACCELERATE VEH_BOAT_BRAKE VEH_BOAT_TURN_LR VEH_BOAT_STRAFE VEH_BOAT_STRAFE_LEFT VEH_BOAT_STRAFE_RIGHT VEH_BOAT_AIM VEH_BOAT_ATTACK
aircraft: VEH_FLY_THROTTLE_UP VEH_FLY_THROTTLE_DOWN VEH_FLY_YAW_LEFT VEH_FLY_YAW_RIGHT VEH_FLY_PITCH_UD VEH_FLY_ROLL_LR VEH_FLY_ATTACK VEH_FLY_SELECT_TARGET_LEFT VEH_FLY_SELECT_TARGET_RIGHT VEH_PLANE_THROTTLE_UP VEH_PLANE_THROTTLE_DOWN VEH_PLANE_YAW_LEFT VEH_PLANE_YAW_RIGHT VEH_PLANE_PITCH_UD VEH_PLANE_ROLL_LR VEH_PLANE_AIM VEH_PLANE_ATTACK
parachute: PARACHUTE_DEPLOY PARACHUTE_DETACH PARACHUTE_TURN_LR PARACHUTE_TURN_LEFT_ONLY PARACHUTE_TURN_RIGHT_ONLY PARACHUTE_PITCH_UD PARACHUTE_PITCH_UP_ONLY PARACHUTE_PITCH_DOWN_ONLY PARACHUTE_BRAKE_LEFT PARACHUTE_BRAKE_RIGHT PARACHUTE_SMOKE PARACHUTE_ATTACK PARACHUTE_TOGGLE_HOLSTER
phone, map and HUD: PHONE PHONE_CAMERA PHONE_RESPOND PHONE_NOTIFICATION_ACCEPT PHONE_NOTIFICATION_REJECT CELLPHONE_ZOOM MAP SELECT_RADAR_MODE REGULAR_RADAR REVEAL_HUD MULTIPLAYER_INFO PLAYER_MENU SWITCH_CHARACTER PING SKIP_CUTSCENE QUIT
menus: FRONTEND_PAUSE FRONTEND_PAUSE_ALTERNATE FRONTEND_ACCEPT FRONTEND_CANCEL FRONTEND_SELECT FRONTEND_DELETE FRONTEND_UP FRONTEND_DOWN FRONTEND_LEFT FRONTEND_RIGHT FRONTEND_NAV_UP FRONTEND_NAV_DOWN FRONTEND_NAV_LEFT FRONTEND_NAV_RIGHT FRONTEND_X FRONTEND_Y FRONTEND_LB FRONTEND_RB FRONTEND_LT FRONTEND_RT FRONTEND_LS FRONTEND_RS FRONTEND_RUP FRONTEND_RDOWN FRONTEND_RLEFT FRONTEND_RRIGHT FRONTEND_AXIS_X FRONTEND_AXIS_Y FRONTEND_RIGHT_AXIS_X FRONTEND_RIGHT_AXIS_Y FRONTEND_MAP_ZOOM FRONTEND_PHOTO_MODE GAME_MENU_ACCEPT GAME_MENU_CANCEL GAME_MENU_SELECT GAME_MENU_OPTION GAME_MENU_EXTRA_OPTION GAME_MENU_UP GAME_MENU_DOWN GAME_MENU_LEFT GAME_MENU_RIGHT GAME_MENU_TAB_LEFT GAME_MENU_TAB_RIGHT GAME_MENU_TAB_LEFT_SECONDARY GAME_MENU_TAB_RIGHT_SECONDARY GAME_MENU_SCROLL_FORWARD GAME_MENU_LEFT_AXIS_X GAME_MENU_LEFT_AXIS_Y GAME_MENU_RIGHT_AXIS_X GAME_MENU_RIGHT_AXIS_Y GAME_MENU_STICK_UP GAME_MENU_STICK_DOWN GAME_MENU_STICK_LEFT GAME_MENU_STICK_RIGHT GAME_MENU_LS GAME_MENU_RS MAP_MENU_ACCEPT MAP_MENU_CANCEL MAP_MENU_SELECT MAP_MENU_OPTION MAP_MENU_LEFT MAP_MENU_RIGHT MAP_MENU_LS MAP_MENU_RS SHOP_BUY SHOP_SELL SHOP_SPECIAL SHOP_MENU_LEFT SHOP_MENU_RIGHT RADIAL_MENU_NAV_LR RADIAL_MENU_NAV_UD PROMPT_PAGE_NEXT CURSOR_X CURSOR_Y CURSOR_ACCEPT CURSOR_ACCEPT_HOLD CURSOR_CANCEL CURSOR_CANCEL_HOLD CURSOR_FORWARD_HOLD CURSOR_SCROLL_UP CURSOR_SCROLL_DOWN CURSOR_SCROLL_HOLD
minigames: MINIGAME_ACTION MINIGAME_LEFT_ACTION MINIGAME_RIGHT_ACTION MINIGAME_MOVE_LR MINIGAME_MOVE_UD MINIGAME_RETRY MINIGAME_QUIT MINIGAME_FISHING_HOOK MINIGAME_FISHING_RELEASE_FISH MINIGAME_FISHING_QUICK_EQUIP MINIGAME_FISHING_LEAN_LEFT MINIGAME_FISHING_LEAN_RIGHT MINIGAME_FISHING_LEFT_AXIS_X MINIGAME_FISHING_RIGHT_AXIS_X MINIGAME_FISHING_RIGHT_AXIS_Y
what scripts read: SCRIPT_LEFT_AXIS_X SCRIPT_LEFT_AXIS_Y SCRIPT_RIGHT_AXIS_X SCRIPT_RIGHT_AXIS_Y SCRIPT_LT SCRIPT_RT SCRIPT_LB SCRIPT_RB SCRIPT_LS SCRIPT_RS SCRIPT_RUP SCRIPT_RDOWN SCRIPT_RLEFT SCRIPT_RRIGHT SCRIPT_PAD_UP SCRIPT_PAD_DOWN SCRIPT_PAD_LEFT SCRIPT_PAD_RIGHT SCRIPT_SELECT SCRIPT_PAUSE SCRIPT_PAUSE_ALTERNATE`;

// Every control: { name: "INPUT_JUMP", where: "on foot" }.
export const CONTROLS = LIST.trim().split('\n').flatMap(l => { const [where, names] = l.split(': '); return names.split(' ').map(n => ({ name: 'INPUT_' + n, where })); });
const NAMES = new Set(CONTROLS.map(c => c.name));

// Plain words. A word that means another control in another vehicle presses all of them: only the one the player's
// situation has is listened to. A signed one is an axis: -1 to 1.
const WORDS = {
  forward: { MOVE_UD: -1 }, back: { MOVE_UD: 1 }, left: { MOVE_LR: -1, VEH_MOVE_LR: -1, VEH_BOAT_TURN_LR: -1 }, right: { MOVE_LR: 1, VEH_MOVE_LR: 1, VEH_BOAT_TURN_LR: 1 },
  sprint: { SPRINT: 1 }, jump: { JUMP: 1 }, crouch: { DUCK: 1 }, 'get in': { ENTER: 1 }, 'look behind': { LOOK_BEHIND: 1 },
  aim: { AIM: 1, VEH_CAR_AIM: 1 }, attack: { ATTACK: 1, VEH_CAR_ATTACK: 1 }, reload: { RELOAD: 1, VEH_RELOAD: 1 }, holster: { TOGGLE_HOLSTER: 1, VEH_TOGGLE_HOLSTER: 1 }, 'weapon wheel': { OPEN_WHEEL_MENU: 1 }, 'special ability': { SPECIAL_ABILITY: 1 },
  gas: { VEH_CAR_ACCELERATE: 1, VEH_BOAT_ACCELERATE: 1, VEH_PUSHBIKE_PEDAL: 1, VEH_FLY_THROTTLE_UP: 1, VEH_PLANE_THROTTLE_UP: 1 },
  brake: { VEH_CAR_BRAKE: 1, VEH_BOAT_BRAKE: 1, VEH_PUSHBIKE_REAR_BRAKE: 1, VEH_FLY_THROTTLE_DOWN: 1, VEH_PLANE_THROTTLE_DOWN: 1 },
  handbrake: { VEH_HANDBRAKE: 1 }, horn: { VEH_HORN: 1 }, 'get out': { VEH_EXIT: 1 },
  'look left': { LOOK_LR: -1 }, 'look right': { LOOK_LR: 1 }, 'look up': { LOOK_UD: -1 }, 'look down': { LOOK_UD: 1 },
  phone: { PHONE: 1 }, 'menu up': { GAME_MENU_UP: 1 }, 'menu down': { GAME_MENU_DOWN: 1 }, 'menu left': { GAME_MENU_LEFT: 1 }, 'menu right': { GAME_MENU_RIGHT: 1 }, 'menu select': { GAME_MENU_ACCEPT: 1 }, 'menu back': { GAME_MENU_CANCEL: 1 },
  'skip cutscene': { SKIP_CUTSCENE: 1 }, cover: { COVER: 1 }, dive: { DIVE: 1 }, punch: { MELEE_ATTACK: 1 }, block: { MELEE_BLOCK: 1 }, grapple: { MELEE_GRAPPLE: 1 }, talk: { TALK: 1 }, surrender: { SURRENDER: 1 },
};
const SAME = { forwards: 'forward', walk: 'forward', run: 'sprint', backward: 'back', backwards: 'back', reverse: 'brake', duck: 'crouch', sneak: 'crouch', enter: 'get in', 'enter vehicle': 'get in', 'steer left': 'left', 'steer right': 'right',
  shoot: 'attack', fire: 'attack', trigger: 'attack', hit: 'punch', melee: 'punch', accelerate: 'gas', throttle: 'gas', drive: 'gas', slow: 'brake', honk: 'horn', exit: 'get out', 'exit vehicle': 'get out', leave: 'get out',
  camera: 'look right', skip: 'skip cutscene', 'hands up': 'surrender', ability: 'special ability', 'open phone': 'phone', 'close phone': 'menu back', 'put the phone away': 'menu back', cancel: 'menu back', close: 'menu back', accept: 'menu select', confirm: 'menu select', select: 'menu select' };

// Controls that are no use to press from a script, and what to do instead. The game reads the first ones as pressed and
// nothing comes of it (measured 2026-12-23); the last ones pause the game, which has a call of its own that also ends it.
const PAUSES = 'opens the pause menu, and the world stands still behind it: game.pause({ seconds }) opens it with an end of its own, game.resume() closes it. Nothing was pressed.';
const INSTEAD = { headlights: 'car.lights({ on: true }) does it', headlight: 'car.lights({ on: true }) does it', lights: 'car.lights({ on: true }) does it', 'indicator left': 'car.lights({ indicators: "left" }) does it', 'indicator right': 'car.lights({ indicators: "right" }) does it',
  'next radio station': 'radio.tune("station") does it', 'previous radio station': 'radio.tune("station") does it', radio: 'radio.tune("station") does it',
  map: PAUSES, pause: PAUSES, 'pause menu': PAUSES, menu: PAUSES };
const STOPS = new Set(['INPUT_MAP', 'INPUT_FRONTEND_PAUSE', 'INPUT_FRONTEND_PAUSE_ALTERNATE', 'INPUT_SCRIPT_PAUSE', 'INPUT_SCRIPT_PAUSE_ALTERNATE', 'INPUT_QUIT']);
// Why this one is not pressed, and what does it instead; null for one that is.
export function controlInstead(what) {
  const word = String(what).trim().toLowerCase().replace(/[_-]+/g, ' ');
  return INSTEAD[word] ?? (STOPS.has('INPUT_' + String(what).trim().toUpperCase().replace(/^INPUT[_ ]/, '').replace(/[\s-]+/g, '_')) ? PAUSES : null);
}
export const CONTROL_WORDS = Object.keys(WORDS);

// "jump", "INPUT_JUMP" or "jump " as the controls it presses: { INPUT_JUMP: 1 }; null when nothing has that name.
export function controlsNamed(what) {
  const text = String(what).trim(), word = text.toLowerCase().replace(/[_-]+/g, ' ');
  const found = WORDS[word] ?? WORDS[SAME[word]];
  if (found) return Object.fromEntries(Object.entries(found).map(([n, v]) => ['INPUT_' + n, v]));
  const name = 'INPUT_' + text.toUpperCase().replace(/^INPUT[_ ]/, '').replace(/[\s-]+/g, '_');
  return NAMES.has(name) || /^INPUT_[A-Z0-9_]+$/.test(text) ? { [name]: 1 } : null;
}

// Keys by name, as Windows' virtual-key codes; pad buttons by their Xbox names ("pad A").
const VK = { enter: 13, return: 13, space: 32, tab: 9, escape: 27, esc: 27, backspace: 8, shift: 16, ctrl: 17, control: 17, alt: 18, capslock: 20, pageup: 33, pagedown: 34, end: 35, home: 36, left: 37, up: 38, right: 39, down: 40, insert: 45, delete: 46,
  multiply: 106, add: 107, plus: 107, subtract: 109, minus: 109, decimal: 110, divide: 111, 'pad a': 0xC3, 'pad b': 0xC4, 'pad x': 0xC5, 'pad y': 0xC6, 'pad rb': 0xC7, 'pad lb': 0xC8, 'pad lt': 0xC9, 'pad rt': 0xCA,
  'pad up': 0xCB, 'pad down': 0xCC, 'pad left': 0xCD, 'pad right': 0xCE, 'pad menu': 0xCF, 'pad view': 0xD0, 'pad ls': 0xD1, 'pad rs': 0xD2 };
export function keyNamed(key) {
  if (Number.isInteger(key) && key > 0 && key < 256) return key;
  const k = String(key).trim().toLowerCase().replace(/^key[ _:]?(?=.)/, '').replace(/[_-]+/g, ' ');
  if (/^[a-z0-9]$/.test(k)) return k.toUpperCase().charCodeAt(0);
  const f = /^f(\d{1,2})$/.exec(k), n = /^(?:numpad|num) ?(\d)$/.exec(k);
  if (f && +f[1] >= 1 && +f[1] <= 24) return 111 + +f[1];
  if (n) return 96 + +n[1];
  return VK[k] ?? VK[k.replace(/ /g, '')] ?? null;
}
export const KEY_NAMES = ['A to Z', '0 to 9', 'F1 to F24', 'numpad 0 to numpad 9', ...Object.keys(VK).filter(k => !['return', 'esc', 'control', 'plus', 'minus'].includes(k))];
