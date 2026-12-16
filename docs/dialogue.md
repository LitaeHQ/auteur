# Rehearse a recorded dialogue exchange

`dialogue.plan` sets timing expectations for already recorded game cues. It
doesn't discover a line, bind actors, synthesize text, play speech, drive a
camera or listen. Use `help` for both `dialogue.plan` and `dialogue.audit`.

```js
const slate = dialogue.plan({
  durationMs:2600, quietMs:150, maxGapMs:240,
  turns:[
    { id:"greet", role:"host", cue:"0x080AD4ED", voice:"jason",
      atMs:300, startByMs:750, endByMs:1200 },
    { id:"reply", role:"guest", cue:"0x3780E306", voice:"lucia",
      atMs:1500, startByMs:1900, endByMs:2350 },
  ],
})
return slate
```

This is an illustrative exchange, not proof either voice has the requested
cue or variant. `cue` is a nonzero 32-bit hash or a bounded identifier to hash;
`voice` is `jason`, `lucia` or an explicit nonzero voice hash. `variant`
defaults to 1. Supply 1–8 ordered, unique turns for at most six roles and a
500–30000 ms take. Times in this slate are relative to one declared take
clock. `atMs` opens a send window, `startByMs` is the latest acceptable
positive read, and `endByMs` is the latest acceptable release read. There is
room for a separate, all-roles quiet sample before, between and after turns.
Overlapping turns and missing quiet windows are blocked; the planner does
not auto-retime a take.

## Separate what was sent, what spoke, and what was heard

Keep the original `slate` in the same **run**. Independently collect or
supply these three inputs with one host-clock origin:

- `clock:{startMs,endMs}` brackets the actual take. Each receipt's
  `startMs` and `endMs` bracket its own request and response.
- `receipts:[{id,role,cue,voice,variant,startMs,endMs,accepted,before},…]`
  names the planned turn, the actor role you independently bound and the
  actual request and result. Project these fields from the separate
  recorded-cue action; don't paste its whole wrapper or substitute the
  values the slate hoped would play.
  `before` is whether speech was already active before dispatch. Do not
  set it from your expectations. Unknown values may be `null`.
- `samples:[{startMs,endMs,speaking:{host:false,guest:false}},…]` are
  **independent** per-role speech-activity reads, not a copy of the
  dispatch response. Bound each read from before request to after reply.
  Use ordered, non-overlapping rows, at most 240. Omit an unread role or
  mark it `null`, never `false`. A batch can include successive reads;
  it is not proof of simultaneous game-frame state.

Then call `dialogue.audit(slate,{clock,receipts,samples})`. Its `receipt`,
`witnesses`, `coverage`, `quietWindows` and `unexpected` fields separate
planned identity, dispatch, observed activity and timing. A decline,
mismatched receipt, known speech before dispatch or after the allowed
window, or a positive read in an expected quiet gap can contradict a
take. `not-observed` means the sufficiently sampled interval showed no
required witness. Unknown or sparse coverage is `inconclusive`, not
silence. Quiet windows need a sample in which all roles read inactive;
that sample does not certify the entire pause. Neither timing bounds nor
known endpoints establish what occurred between them.

`manualWindows` points to relative intervals to open in separately
recorded original media. Listen for the intended voice, line, intelligibility
and possible overlap. A receipt and a speaking flag cannot establish which
audio played or whether the audience heard it. `audioVerdict` and
`semanticVerdict` always remain null, and `runtimeTrusted` always remains
false: the auditor does not resolve role identities or prove shared clocks.
Do not use it as an automatic next-line trigger.

`node --test tools/tests/dialogue.test.mjs` includes real disconnected MCP
calls with invented receipts, activity and counterexamples. No game voice
or media was accessed.
