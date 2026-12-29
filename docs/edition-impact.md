# Find out which prepared viewing copies a retake actually affects

A small accepted retake can affect only some of the viewing copies prepared
for a review. Rebuilding all copies wastes time, but reusing a stale excerpt
can show the wrong take to a reviewer. Edition Impact independently reruns
both the [Edition Guard](edition-guard.md) comparison and the
[Screening Window](screening-window.md) provenance of each prior folder. It
compares what the **same window with the same disclosure modes** would
actually contain in the candidate archive.

## Pin the old evidence and unchanged scope

Use `editionImpact.plan` or supplied-source help for its inert contract.
Save an `auteur.edition-impact/1` spec with:

- `title`, the complete original `editionGuard` recipe that was accepted for
  baseline and candidate, and `editionProof:{file,sha256}` for the
  independently expected exact accepted retake receipt.
- `windows` (up to six). Each has a distinct `id`, a local `priorFolder`
  from the baseline archive, its independently expected
  `priorProofSha256` for `local-proof.json`, and the same original editorial
  `from`/`to` and `audio`/`captions` modes. These are half-open **global
  review** frame addresses, not raw take indices. An omitted channel or
  sidecar stays omitted. An omitted mode defaults to `omit`, not whatever a
  previous folder might happen to contain.

The output of Edition Guard and earlier screening copies are needed
artifacts, not placeholders. The original source archives and folders
must be local explicit paths inside this workflow. The checker validates
their real technical closure and exact original bytes; plausible hashes
in a hand-edited JSON or an altered folder do not suffice.

~~~sh
node tools/check/check-edition-impact.mjs --spec impact.json --out NEW-report.json
node tools/check/check-edition-impact.mjs --spec impact.json --verify EXISTING-report.json
~~~

## Read the result

- **Existing share bytes exactly reusable:** one old folder and the new
  comparison contain the same actual media bytes. Muted windows can remain
  byte-identical even when included-audio windows over the same time change.
- **Replacement required, decoded content changed:** the report names
  affected editorial picture frames separately from changed exposed PCM.
  Exact captions were already pinned unchanged by the retake gate.
- **Replacement required, container bytes differ:** actual decoded content
  matches but exact checked output bytes do not. Do not reuse the old file
  as though it had the new byte identity.
- **Withheld:** a changed prior receipt, extra file, wrong archive, wider
  disclosure modes, failed retake or candidate excerpt refusal blocks the
  entire impact report. Healthy windows don't justify a partial report.

The checker builds candidate evidence only in temporary local scratch and
writes **one report**, not a replacement copy, selected output folder or
published revision. Prior folders remain unchanged. Candidate digests are
what a future separately run Screening Window command must reproduce. Even
byte-identical reuse doesn't inherit a release approval, policy decision
or permission to send; ask the actual authorizing party under the usual
process before distribution.
