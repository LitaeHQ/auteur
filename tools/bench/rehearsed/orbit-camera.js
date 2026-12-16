// Keep the camera only during this take; a successful proxy is not a film.
const lease = await cam.acquire();
if (!lease?.ok || !lease.value?.acquired) throw Error(lease?.reason || "camera unavailable");
try {
  const steps = 120, ms = 200;
  for (let i = 0; i <= steps; i++) {
    const view = await cam.lookAt(me, { distance: 6, height: 1.6, angleDeg: (i * 360) / steps, fov: 50 });
    if (!view?.ok || view.state !== "verified") throw Error(view?.reason || "camera move failed");
    await sleep(ms);
  }
  return { orbit: "360 deg", seconds: (steps * ms) / 1000, cam: (await cam.status())?.value };
} finally {
  const r = await cam.release();
  if (!r?.ok || r.value?.released !== true) throw Error(r?.reason || "camera release unconfirmed");
}
