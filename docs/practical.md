# A temporary practical lamp

Auteur can place one existing light-emitting game prop, the hanging bulb
`mint_light_hangingbulb_01b`. This is a night-time prop with a fixed emitter,
not a new spotlight. There is no beam, power, falloff, shadow-shape, or color
readback control. It does not fix a daylight lighting request, and it does not
replace a surface-material edit.

1. In offline Story Mode, choose a clear loaded site at night (21:00–04:59 in-game)
   with stable weather. Pick the lamp's XYZ in metres, within 35 m of the camera.
   The call does not visit or load the site. Pick a stable static camera view
   of two **separate stationary matte surfaces**: one near the lamp and one
   outside its reach. Neither box may contain the fixture itself, the overlay,
   the sky or moving traffic. Check the framing first; the call cannot identify
   what your boxes contain. This requires the window capture helper.
2. Hold your own leased camera on a point. Use `(await cam.status()).value.camId`
   for the camera number and supply your own normalized screen rectangles.
   Example coordinates below are illustrative. Do not pan or share control of
   the camera during the take.

```js
const camera = (await cam.status()).value.camId; // the fixed camera you are already holding
const spec = {
  storyMode: true, // you have confirmed the game is in offline Story Mode
  at: lampPosition, camera, colour: [255, 0, 128],
  target: [0.20, 0.30, 0.40, 0.70], control: [0.60, 0.30, 0.80, 0.70],
};
return await practical.take(spec);
```

Use `practical.plan(spec)` first if you want to check syntax and the intended
RGB without a connection. The smallest RGB channel is mapped to zero, the
largest to 255. Black is reserved for the two baseline commands. The take
does not read the lamp back (`entity.settings()` can, on a build it knows); `off`
and `colour` label the commands, not measured lamp states. Keep the fixture off
camera to avoid measuring its own model or bloom instead of the surface you
intended to illuminate.

Before it creates anything, a take asks the helper for the current game window
and rechecks the held camera and night-time conditions. That window check
doesn't attach an image or establish that a fresh capture will succeed.
All three stills must use the same window and client size as preflight. The
take checks the new fixture's identity, position and collision setting,
brackets the pictures with pose and environment reads, and tries to remove
only its own lamp. It changes no camera, clock, weather,
existing prop, player or material. It allows up to four naturally elapsed
game minutes and rejects a weather transition, pose drift, unreliable capture,
and an untouched control that changed. `measured` requires a hue gain in the target
relative to the control and a return to the baseline in both boxes, plus verified
fixture absence. Compare the three attached images: the result is evidence about
encoded pixels, not proof of what lit them or that the game's exposure stayed
locked. `visualConfirmed` is always null. No portable/synthetic test proves the
lamp lit a real scene.

Check `cleanup` separately. A verified receipt is based on the exact new owned
fixture, not the assembly name alone, and then an independent absence read.
If `cleanup.undo` is present, retry with `intent.undo(cleanup.undo)` in the same
addon session. A lost build reply may leave only the unique take label: inspect
before reconciling, do not delete by name or broad tags. An interruption can
prevent automatic removal. Release your own camera separately when finished.
