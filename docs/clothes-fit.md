# Clothes that don't go through each other

A shirt through a jacket, a trouser leg through a boot: `wardrobe.wear` keeps it from happening and says what it did.

~~~js
const w = await wardrobe.wear("white shirt", "denim jacket", "blue jeans", "brown boots", { ped: p });
log(w.fitted);    // what was changed: [{ name, how, why }]
log(w.clipping);  // what still shows through: [{ inner, outer, where, cm2, instead }]; null = not looked at, notFitted says why

await wardrobe.clipping(p);   // only look, in the pose the person has now
await wardrobe.fit(p);        // look and mend: after a Look, Ped.equip, or for a new pose
~~~

`fit: false` leaves the pieces as they are.

## How the game does it

The game's files say for every piece how it goes with the others, and Auteur reads the same lists:

- Every garment lies on a layer (T-shirt, shirt, hoodie, jacket), and its shape is divided into numbered regions. An outer
  piece names the regions of the layers under it that are not drawn: a jacket leaves out the sleeves of a shirt.
- Shirts have a second shape with the hidden parts cut out. The game draws that one as soon as something lies over it.
- A piece can ask another for a version: a cap asks the hair to lie flat, a helmet asks it to go.

The game does the first two by itself, also when a script puts a piece on. The last one is set by `wardrobe.fit`.

What the closet and the shops know beyond that (December 29: their scripts, the tables of the clothes and the garment files read):

- A table says which kinds are never worn together (a shirt under some jackets, a headband under a beanie). The game keeps to it
  for scripts too: a piece comes off, and `cameOff` or `notListed` names it.
- A piece has several ways to be worn: open, half open, tucked in, sleeves rolled up. The closet shows them as a choice and only
  leaves out those the table forbids. It never picks one because another would clip, and the ones it starts with clip as often.
- Bag straps come in up to seven sizes, for more and more cloth underneath. No script and no table says which one goes with what.
- Nowhere is there a distance between two pieces, or a rule for one pair of garments. Every pair that clipped in the sample
  below is one the table allows.

`await ped.equip(id, { pack })` puts a piece on in such a way or size, also when it is on already. A strap in the right size makes
room: three outfits in the game went from 264, 40 and 23 cm² showing at the strap to 0, at most 11 and 0, before any copy.

## What Auteur adds

1. Before the pieces go on: their shapes come from the game's files, and a body of this person's build is worked out that stands,
   takes a step, sits and lifts its hands. Where an inner garment would show through, it gets a copy that lies closer to the body
   there: 1 cm under the outer one, at most 4.5 cm in, and never below the body. Where there is no room, the outer one is lifted
   there instead. Bags, and pouches on a belt, always lie outside, and a jacket or a hoodie always lies over the trousers. The game
   reads the copy when it loads the garment, so nobody sees a change.
2. Loose cloth on or under other clothes hangs still in its copy. The game swings it by itself, and it would go through what lies
   beside it whatever its shape is.
3. The version the other pieces ask for. When the hat comes off with `wardrobe.takeOff`, the hair goes back.
4. A look at the result: each garment as the game draws it, stood on the bones of the person as they were drawn last, seen
   from 17 sides. Where an inner garment is what one sees with the outer one just behind it, it shows through. Less than
   5 cm² from the worst side counts as clean. A collar over a jacket and a hem under it are as they should be. What this pose
   still brings goes into the copy too. Then the garment comes off and goes on once more; where the body would be bare, or the
   game holds on to the old shape, another piece of its kind is on in between. A piece that does not come back is named, and
   the answer is `partial`.
5. What is left is named, with `instead`: the same piece worn another way or a bag strap in another size (`way`, `pack`), or else the
   nearest piece of the same kind. Auteur does not choose it by itself. A way changes how the person looks. Straps sized by
   themselves were tried: better in the files, but in the game the fit took two to four times as long and one of three came out worse.

`wardrobe.clipping` gives `unfitted` beside `clipping`: the same pose without the copies, so what the game shows by itself.

`wear` looks at the new pieces and at what touches them; `fit` and `clipping` look at everything. The work gets about five seconds
of a `wear`. When it needs more, the pieces are on, `clipping` is null, `notFitted` says so, and the rest goes on by itself, also
when the script has ended. The next `wear` for that person takes it over, so give the pieces of an outfit in one call.

The work on the shapes runs in threads of its own (`mcp/lang/clothes_work.mjs`). The files: `clothes_read.mjs` reads a garment's
file, `clothes_mesh.mjs` stands and compares shapes, `clothes_push.mjs` pushes them in, `clothes_pose.mjs` works out the poses,
`clothes_pack.mjs` writes the copy, `clothes_kit.mjs` reads the game's lists, `clothes_layers.mjs` says what lies over what.

## Measured

All in the game on December 29. Clipping as Auteur measures it, on 13 random outfits of 5 to 7 pieces:

| Pose | Clip as the game leaves them | Clip after `wear` | Together |
|---|---|---|---|
| Standing | 8 of 13 | 2 | 706 to 120 cm² |
| Walking | 7 | 3 | 728 to 129 cm² |
| Sitting | 5 | 4 | 819 to 106 cm² |

What is left is in `clipping`, with the place. It is a small sample: 39 looks, and not the 150 outfits this was meant to be measured on.

How long a script waits for `wear`, on ordinary passers-by:

| What | The answer comes after | It all sits right after |
|---|---|---|
| One piece (10 tries) | 2 to 6 s | mostly the same moment, else up to 3 s more |
| Six pieces, one call each | 26 s together | 26 s |
| Six pieces in one call, three people at once | 12.5 s | 18 to 23 s |

The game's own outfits are not free of it either: of 200 Looks, worked out from the files, 22 clip standing and 51 sitting.

## Limits

- **It misses some clipping, so `clipping: []` is no proof.** In pictures of 18 outfits four showed a spot that was not named. Three
  of the causes are mended (garments the game gave no bones for, a T-shirt tucked into trousers it hangs over); the pictures were
  not taken again for all of them. Look with `shot()` when it matters.
- A shoulder bag or a belt whose strap lies deep in a jacket comes out only in part. That is named.
- A copy is now and then not read at once: the answer is `partial`, and the game shows it when it loads that piece anew.
- Clothes made with a hole for one ready-made Look (`_alt_` in the file's name) keep it, and the back of a bathrobe can crumple.
- With many people dressed at once it takes longer until all of it sits. `fit: false` skips it.
- It needs the game's files and vicerpf (`tools/ext/vicerpf`). Without them the clothes go on and `clipping` is null.
- The very first time on a computer, and after a game update, the lists in the files take about half a minute to read.
  `wear` does not wait for that either.
- The copy counts for everybody who puts that garment on from then on, until the game closes. Who wears it already keeps the
  old shape until it is loaded anew; `fitted` says so. The game's files stay as they are.
- The pose that is looked at is the pose of that moment. For a pose of your own, call `wardrobe.fit(ped)` in it.
- Some pieces never go on, whatever they are worn with: mostly those the game's files have as a pattern for others (26 of 40
  tried, against 9 of 198 made from another piece). `wear` says so in `notListed`.
- A few masks of the game leave a hole themselves: a hoodie under a belt bag, or a T-shirt under some jackets, has a gap at the belly, with and without a copy.
- Hair is not looked at: the game itself leaves out the strands under a hat. Rings, watches and glasses are not looked at.
