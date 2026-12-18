// Rehearsed: "Make two peds shake hands." Two actors are placed and directed with anim.pair, which finds the
// game's two-person handshake clips, stands the two at the distance the clips need and measures the hands.
// The harness does not take its word: the hold is measured by the watch on the harness's own connection.
//
// Until December 18 this file played one fixed clip pair at a fixed 1.25 m, one request after the other. That
// passed when the second clip happened to start a few frames after the first and failed otherwise (4 of 11
// control runs): the distance and the offset were tuned by hand against each other. A reference that fails by
// chance says nothing about the check, so the reference is now the way the language documents.
const [x, y, z] = await me.pos();
const a = await spawn.ped("cs_cal", { hold: true, at: [x + 4, y, z] });
const b = await spawn.ped("cs_brian_heder", { hold: true, at: [x + 4, y + 1.25, z] });
const r = await anim.pair(a, b, "handshake");
if (r.state !== "verified") throw Error("the handshake did not make contact: " + (r.reason || r.state));
await sleep(500);
return { dict: r.value.dict, clips: r.value.clips, peds: [a.handle, b.handle], spacingM: r.value.spacingM, contact: r.value.contact, tried: r.value.tried?.length };
