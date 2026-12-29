# Verify separate review attestations without turning them into a release

A hash identifies bytes. It does not say who reviewed them, and a valid
signature alone does not say an editor looked at the right cut. Review Seal is
a **recipient-side, offline** parent check. It independently reopens one exact
[Review Press](review-press.md) archive and verifies ED25519 statements tied to
that archive, its package and edition, and a separately trusted recipient
policy. The tool provides an unsigned challenge file and verifies statements.
It never receives private keys, signs on behalf of reviewers, provisions
trust, or authorizes release.

## Keep the trusted inputs separate

Use `reviewSeal.plan` or supplied-source help for the shape. A local
`auteur.review-seal/1` spec names:

- `caseId`, exact `edition` (the archived Review Press revision), and
  `archive:{file,archiveSha256,packageKey}` expected from your trusted record.
- `policy:{file,sha256}`: the exact previously accepted recipient policy
  digest, not a hash suggested by the sender of the candidate. A verifier
  cannot establish trust from a job spec that comes from the same untrusted
  source. Resolve changed roster keys with the policy owner before re-pinning.
- `asOf`: an explicit UTC timestamp in whole seconds (for example
  `2027-01-10T12:00:00Z`). This is the intended evaluation instant, not an
  assertion about current machine time. Use the actual policy decision
  instant if the result must represent current attestation status.
- `attestations`: distinct local JSON paths to detached envelopes. Empty
  lists are useful during challenge preparation, but cannot meet a quorum.

The separately provisioned policy is `auteur.review-attestation-policy/1`:
`id`, `caseId`, `validFrom`, `validUntil`, `maxStatementSeconds`,
`keys:[{id,role,publicKey,revokedAt?}]`, `require:[{role,count}]`,
`vetoRoles:[role]`, and optionally `requireSubtitles` or `requireOtio`.
Each `publicKey` is canonical, padded Base64 of 32 raw Ed25519 public-key
bytes (not a PEM or private key). Thresholds count distinct provisioned
keys, not distinct humans. Repeated key material or invalid curve points
are refused. A key revoked by the declared evaluation instant does not count.

## Produce and verify detached statements

For a challenge, save a bounded request with `keyId`, `decision`
(`approve-review` or `hold-review`), `issuedAt`, and `expiresAt`.
The unsigned file and exact values are what the independent reviewer must
inspect. The signing environment is deliberately **outside** this tool.

~~~sh
node tools/post/review-seal.mjs --spec CASE.json --challenge REQUEST.json --out NEW-unsigned.json
~~~

The signer's authorized tool signs those **exact UTF-8 bytes**, including the
single trailing LF, as one detached Ed25519 signature, not a hash string. The
envelope is JSON with `format:"auteur.review-attestation-envelope/1"`,
`statement:<the parsed unsigned JSON object>`, and `signature:<canonical
Base64 of the 64 signature bytes>`. Verification reconstructs the fixed
statement field order written by the challenge tool; whitespace or reordering
of envelope properties does not rewrite the signed statement. Do not copy
an old signature when the edition or agenda changes.

~~~sh
node tools/post/review-seal.mjs --spec CASE.json --out NEW-receipt.json
node tools/post/review-seal.mjs --spec CASE.json --verify EXISTING-receipt.json
~~~

Every envelope supplied must be applicable and valid. Expiry, a different
case/archive/policy/role, duplicate signer, insufficient role count, or any
eligible hold in a veto role **withholds** the final receipt. An invalid roster
or technical archive fails earlier. No failure writes a passing receipt or
modifies a prior file. The result is checked against the exact declared
policy and evaluation instant, not an evergreen approval. Replayed
verification reopens actual media and rechecks every signature.

A passing receipt establishes a technical archive check and that the supplied
role threshold was satisfied for those bytes. It does not verify human
identity or organizational authority beyond the supplied policy, copyright,
creative quality, NLE playback, a live game, or permission to publish.
