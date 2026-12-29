# Which Look has a hat, and who wears a red dress?

A Look is one ready-made variant of a character: outfit, hair and accessories together. `looks.list` says what each
consists of, `looks.query` picks by it, and `looks.find` looks through all 2,713 models that have Looks. Nothing has to be
put on to find out, and with a model's name it works with the game closed.

~~~js
const r = await looks.query("cs_brian_heder", { has: "glasses", lacks: ["hat", "jacket"] });
if (r.decided) await ped.wearLook(r.looks[0].index); else log(r.reason);

const who = await looks.find({ has: ["hat", "suit jacket"], where: { gender: "male" } });
const red = await looks.find({ has: "red dress", lacks: "hat" });
const same = await facts.peds({ look: { has: ["hat", "suit jacket"] }, query: "police" });  // records, with fittingLooks
~~~

`find("a woman with a cowboy hat and without glasses")` gives the same answer in plain words.

## The words

- A kind or group as in `wardrobe.classes()`: hat, jacket, trousers, shoes, glasses, bottoms, footwear, jewellery.
- What no shop sells: tie, badge, name tag, apron, belt gear, holster, suspenders, patches.
- A narrower name: cowboy hat, cap, suit jacket, trench coat, jeans, sneakers.
- A color: red, navy, dark green, light blue, "black and white". On its own ("in black") it means at least half of the
  main pieces of clothing.
- A print: striped, checked, floral, tropical, camouflage, leopard print, dotted, paisley, tie-dye, plain, patterned, with a logo.
- A length: "long coat", "short skirt", "knee length", "cropped", "knee high boots", "short sleeves", "sleeveless".

Words before or after a piece belong to that piece: `has: "striped shirt, short sleeves"` is one shirt, `has: "white sneakers
and a blue cap"` is two pieces. `meant` in the answer says how each word was read.

When no piece in the game is all of a word, the answer is empty and `none` names what comes nearest and what it misses. A
long red coat is such a case: the red ones end at mid-thigh, the long ones are blue, white or black. `nearest` in
`looks.find` lists the people who wear the nearest; `find` and `facts.peds` give them with `missing: ["long"]`.

`looks.pieces("cs_brian_heder", 0)` tells how each piece of one Look looks: color by name and RGB, second color, print, where
the hem ends (waist, hip, thigh, knee, calf, ankle) and the sleeves (none, short, three-quarter, long).

`wardrobe.find("striped shirt, short sleeves")` uses the same data for the pieces the shops sell.

## What is not known

- **Colors of hair, beards and most jewellery.** `colour` is null.
- **A color between two names.** Dark blue-black cloth is navy to one and black to another. Such a piece has both
  (`colour`, `orCalled`) and is found by either. The game's own word is the first when it fits the RGB; for one piece in eight
  it does not (brown boots called purple) or is missing, and `colourFrom` says that the name comes from the RGB. The RGB is of
  the main cloth before light falls on it, faded as far as that Look wears it: the same black trousers are grey on a driver.
- **Dirt and paint.** What lies over the clothes of one Look (a dusty blazer, somebody painted gold) is not in the color.
- **Prints.** They come from the pictures printed on the cloth, each looked at once for this game build. Stripes woven into
  the cloth (many pinstripes) and one stripe down the side of a leg may read as plain. So may a small emblem on the
  chest or a cap, and the reflecting bands of work clothes. With a picture nobody has looked
  at (another build, a mod) the print is null.
- **The hem of a shirt that is tucked in**, and of a jacket tied round the waist.
- **Looks made as one mesh.** 21 of the 33,684 are a whole person in one piece. They are counted in `unknown` and are in
  no answer, with or without.
- **Another game build.** A Look is joined by its id. One the files do not list has `wears: null`.

## How often it is right

Judged by eye in game pictures at noon before the data was opened, for 124 pieces of 37 Looks that were not used to tune it:
the color is one of the piece's names for 96 % (its first name, `colour`, for 89 %), the print agrees for 97 %, the hem for 96 % and the sleeves for 97 %. Plaid
shirts and shoes of several colors are wrong most often.

## Where it comes from

`node tools/data/look-parts.mjs` writes `mcp/knowledge/data/looks-<build>.json` (about 2.2 MB, in 20 to 50 seconds; it prints
how long it took), read on the first question. The link is the game's own: `kitped_definitions.zmt` lists for every model the id the running game gives a Look
beside the id of an outfit, and the kit files (`peds-catalogue-<build>.tsv`) list the pieces of that outfit. The order in that file
is the order of the live list; the kit files have another, so an index alone would not match.

How a piece looks comes from three more files of the game: the color, second color and print it is tagged with in the kits
(`tools/lib/ped-files.mjs` reads them), the colors and pictures of its style, and its mesh. The mesh is measured against
the joints of the body it was made for, so "to the knee" is the knee and not a word in a name. Nothing of this is in
git but the words for 1,344 printed pictures (`tools/data/garment-prints.mjs`).

Checked against the shops' own names, which are not used for it: the sleeves are right for 437 of the 440 pieces whose name says
long sleeve, short sleeve, tank or strap (the other three are the brand "Strapz"), all 74
mini dresses and skirts end at the thigh, all 12 maxi ones at the ankle, and 105 of 111 cropped tops and jackets above the hip.

Checked in the game on build 1794606036: 82 Looks of 14 models were worn, and the pieces read back were
exactly the ones the files list, item by item, with none missing and none extra; the lists of all 14 models had the same ids in the same order.
The check that stays (`node tools/check/verify.mjs --all --only look_parts`) compares the kinds of 50 Looks of ten models.
