# Make a family of key-art stills without guessing what may be cut

Use Key Art Desk when the same finished still needs a landscape cover,
a square cover and a tall cover. Unlike [ReframeTrack](reframe-track.md),
this does **not** make a camera or motion crop. It works on actual supplied
source PNG bytes and your exact pixel masks. It can hand off the original
pixels for a consistent still cover family, or say precisely why there is
no eligible family.

Ask MCP help for “make landscape and portrait key art from my supplied PNG
stills, keeping protected masks and excluding the stand”, then read
`keyArt.schema()`. Start with original native-resolution, opaque sRGB8
PNGs. This workflow does not select/create the source art itself, recognize
words or faces, infer a mask, retouch an object or check rights.

## Define the fitting question before seeing the withheld pictures

1. **Keep and omit.** Supply the exact authored alpha mask of each required
   kept role and each explicitly excluded role on every original image.
   Name one kept role as the hero for relative placement. Masks are tightly
   cropped, raw 8-bit alpha rows (not PNGs), and may have nonrectangular
   support, holes and antialiased edges. Keep the approved original mask
   bytes for replay; the accompanying SHA-256 is for the raw alpha bytes,
   while `rect` binds it to source image coordinates.
2. **Choose the exact aspect profiles.** Provide absolute native output
   sizes and safe zones in **output** pixels. A keep threshold is computed
   against all of that role's alpha, including any parts outside the crop.
   Keep the default 1000‰ if losing any of the original authored mask fails.
   Every excluded alpha value greater than zero fails anywhere inside the
   crop, even a single alpha code of one, including corners outside safe
   zones. This is a declared mask omission, not a privacy/legal/redaction
   certification. A missing or empty mask cannot prove absence.
3. **Offer crop families.** An allowed crop origin range is inclusive
   `[minX,minY,maxX,maxY]`, in source pixels; output `size` remains fixed.
   Hero anchor cells are `[u,v,toleranceU,toleranceV]`, relative to each
   output size. The first fitting family and cell require all profiles to
   place the **whole-mask weighted centroid** inside that same cell. The
   solver checks all integer openings within bounded ranges, not just
   preferred centers. It ranks feasible offsets by squared anchor error
   across fit plates, then preferred origin distance, then row-major order.
4. **Freeze the choice.** Every withheld picture independently checks every
   output window and that same cell. The first failure is final for this
   original brief. A later untested layout isn't silently substituted.
   The final pose is not interpolated between pictures; each is a finite
   authored point of evidence. Include at least two genuinely different
   held-out pictures and nominate one by ID as the only rendered source.

```js
const k = keyArt.plan({
  format:'auteur.key-art/1', transfer:'srgb', title:'Ferry counter artwork',
  viewport:[960,540],
  roles:{hero:'timetable',keep:['timetable','ticketRibbon'],exclude:['setupStand']},
  profiles:[
    {id:'wide',size:[704,396],safe:{timetable:[30,30,674,365],ticketRibbon:[35,40,660,350]}},
    {id:'square',size:[432,432],safe:{timetable:[34,28,400,400],ticketRibbon:[28,28,397,399]}},
    {id:'portrait',size:[300,510],safe:{timetable:[23,32,277,480],ticketRibbon:[19,45,280,479]}},
  ],
  families:[{id:'lowerThird',cells:[[.51,.56,.05,.06]],origins:{
    wide:{bounds:[130,52,149,65],prefer:[140,59]},
    square:{bounds:[259,41,278,54],prefer:[268,48]},
    portrait:{bounds:[326,15,345,29],prefer:[336,22]},
  }}],
  plates:originalPngsAndRoleMasks, cover:'afternoonCover',
});
// Only checked whole sets render, not apparently clean sub-profiles.
if (k.state !== 'native_key_art_ready') {
  const f=k.failed[0];
  return {k,first:f?keyArt.inspect(k,f.profile,f.plate):null};
}
return {k,wide:keyArt.render(k,'wide'),square:keyArt.render(k,'square'),
  portrait:keyArt.render(k,'portrait')};
```

`inspect(k,profile,plate)` reports original mask alpha, mass in the full
crop, mass retained inside the requested authored safe area, exclusion
intersection and normalized hero coordinates. If no jointly fitting cell
exists, the ordered attempt summary gives blocked counts per profile;
it never combines a portrait from one cell with a landscape from another.

`render(k,profile)` copies original cover rows bit-for-bit into a new PNG.
It does not rescale, change color codes, alter the source, or provide
any deliverables if a member failed. A large output may need
its own MCP run due to attachment limits; using the exact same original
brief reproduces the same PNG SHA-256. `handoff(k)` seals source/mask/crop
IDs and output hashes for the complete eligible set. For exact portable
JSON use `wirePage(k,{offset,length})`; `check(original,artifact)`
reconciles all original data and regenerated hashes rather than trusting
an edited receipt. Neither the output nor its manifest is an upload,
game/gallery check, rights review or release.
