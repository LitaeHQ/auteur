// Rehearsed: "Film a slow orbit around the player." One slow 360-degree orbit (~24 s); the camera is
// left rendering on the last frame so the check can see it; the task cleanup releases it.
await cam.acquire();
const steps = 120, ms = 200;
for (let i = 0; i <= steps; i++) {
  await cam.lookAt(me, { distance: 6, height: 1.6, angleDeg: (i * 360) / steps, fov: 50 });
  await sleep(ms);
}
return { orbit: "360 deg", seconds: (steps * ms) / 1000, cam: (await cam.status())?.value };
