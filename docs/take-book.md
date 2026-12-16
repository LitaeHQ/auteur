# Combine creative revisions without keeping stale approvals

Two agents can make useful changes in parallel. If one moves the stage
mark and another changes the light, Git can combine their files while
leaving the old camera and cut reviews looking current. A take book makes
those **declared** dependencies visible. It does not infer a dependency from
a picture, approve the result, control the game or run a recipe.

In MCP **run**, start with an authored slate:

```js
const base = [
  {id:"stage", kind:"staging", body:{mark:[0,0,1]}},
  {id:"wide", kind:"camera", uses:["stage"], body:{lensDeg:45}},
  {id:"light", kind:"lighting", body:{colour:"violet"}},
  {id:"cut", kind:"edit", uses:["wide","light"], body:{atFrame:24}},
];
const left = base.map(c => c.id==="stage" ? {...c, body:{mark:[2,0,1]}} : c);
const right = base.map(c => c.id==="light" ? {...c, body:{colour:"amber"}} : c);
const merged = takeBook.merge(base,left,right);
if (merged.state !== "merged") return merged;
const draft = JSON.parse(takeBook.page(merged).json); // This small example fits one page.
return {review:merged.review,delta:takeBook.compare(base,draft).changes};
```

The two authored changes merge. The wide shot depends on the stage mark,
and the cut depends on both the wide shot and the light. The comparison
shows why their inputs changed even though their own bodies didn't. Check
the new marks, framing and transition separately. An empty dependency list
silences this warning; don't assume an omitted dependency doesn't matter.

## Record what you actually examined

- A book has at most 20 cards of kinds `brief`, `asset`, `staging`, `motion`,
  `camera`, `lighting`, `audio`, `edit` and `proof`. Use stable IDs: one
  letter, then up to 23 letters, digits, hyphens or underscores. These are
  **creative labels**, never handles or paths.
- Each `body` is bounded plain JSON. It describes authored input, not a
  callable recipe. Include up to eight immediate dependencies in `uses`.
  Preserve related values as separate cards if agents edit them independently.
  In a body, object key order is irrelevant; array order is meaningful.
- `takeBook.check(book).cards` gives each card's `seal`, a fingerprint of its
  body, kind, ID and entire declared dependency chain. After independently
  reviewing those exact inputs, **manually** record that seal in the
  card's `checkedAgainst` field. Never copy a new seal simply to clear
  `reviewNeeded`. Mark values are `unmarked`, `stale`, `matching` or
  `blocked`. Blocked cards don't have a current seal. A matching mark does
  not vouch for a review on any upstream card; check `upstreamReview` too.
- Seals are not signatures or proof of review, and all marks are supplied
  by the caller. Even `matching_marks` says only that external review
  marks match authored inputs. It does not mean every obligation was
  listed, an agent is authorized, a shot looks good or a test ran in game.

## Resolve a real conflict instead of guessing

Edits to distinct cards combine. Identical authored edits coalesce. Two
different edits to the same body, two different new definitions of the same
card, and deleting a card someone else edited require a decision. Merge is
atomic per card: it never guesses which changed body fields can be combined.

Read the named candidate card in each source book before choosing. For a
conflict `c`, reuse the exact same three source books and pass:

```js
const chosen = takeBook.merge(base,left,right,{
  resolve:{[c.id]:{match:c.key,use:"right"}}
});
```

Choices are listed per conflict. If the record changed, the key no longer
matches and must not be used. To author a blended card instead, revise one
branch to contain your reviewed replacement and examine the new conflict.
There is no partial export while a conflict remains. When two branches
independently change the **review mark** to different values, the merge
normally clears it rather than inheriting either note; check
`reviewMarksCleared`. An explicit conflict choice keeps that candidate's
own mark, which may still be stale against the merged dependencies.
Deleting an otherwise unchanged card wins over a marker-only edit.

An apparently clean merge can orphan a dependent or produce a cycle that
exists in neither branch. `state:"invalid"` reports the missing card IDs
or a cycle path. Fix the source draft or split it into smaller books; it
cannot be exported as a clean slate. Each source book requires a valid
dependency graph, and a merge spans at most 36 distinct IDs across the
three books and at most 20 in the result.

## Pass the merged authored cards to another agent

Use the original `merged` receipt in the same **run** script. Pass one
portable JSON page per reply when near the message limit; all pages have
one `key`. To page the same three input books in another run, reproduce the
merge with exactly the same choices and verify the same key before
continuing. `page.next` is an offset, or null when done. Do not mix pages
from different `key` values. Each page contains whole cards; concatenate
the parsed arrays in order, then check that `takeBook.check(book).key` matches
the page key. The key captures review marks as well as authored inputs,
so it changes when a mark is updated.

Each card is limited to 4,000 normalized JSON characters. A page is limited
to 5,000 by default (4,100–5,500), below the MCP per-string limit.
The whole check or compare can still be large: select needed fields before
returning. Do not use a cut-off MCP display as the source book.

`node --test tools/tests/take-book.test.mjs` exercises the layering,
including a real disconnected MCP help, merge and page. For
single-script model composition use [Workbench](workbench.md); for live
evidence and recovery start with the [operator loop](operator-loop.md).
