# Caption Transmission Desk: master and reopen a real CC1 carrier

Use Caption Transmission when approved captions have **fixed picture-frame display spans** and a receiving workflow needs a real Scenarist SCC file, not just formatted cue text. This desk makes an explicitly bounded field-one CEA-608 **CC1 pop-on** carrier at 30000/1001 with non-wrapping drop-frame addresses. It solves the word-by-word transmission before it writes a file and rejects a carrier if the received display differs from the approved frames and text.

This is downstream of [Subtitle Layout](subtitle-layout.md) and [Caption Desk](caption-desk.md). Those work on placement, reading and actual image legibility; this desk doesn't decide screen safety or infer captions from audio. Use [Timecode Ingest](timecode-ingest.md) to identify an exact 29.97 DF origin on supplied editorial media. Do not copy frame numbers from 24/23.976 media, translate or respeed authored language, or assume a recording's timecode proves capture sync.

## Supply approved display spans

- Use the exact same programme origin, start frame zero and end-exclusive frame count as the receiver. The supported origin is explicit `HH:MM:SS;FF` 29.97 DF within one day. Drop addresses are skipped, not physical frames. Do not wrap midnight inside one SCC file.
- Give ordered, non-overlapping display spans `[fromFrame,toFrame)`. A caption may replace another on the same display frame. An actual gap requires a distinct duplicated erase. Leave enough head to preload the first caption and tail to erase both memories. The desk will not move a single authored display instant to make a load fit.
- Write one or two authored lines each, with no leading/trailing whitespace. Choose `upper` (rows 2/3) or `lower` (rows 14/15; single lines on 15). Indentation is 0, 4, 8, 12 or 16 columns; a line must fit in the remaining 32-column grid. Only basic CEA-608 characters supported by this profile are accepted, including curly apostrophe and common compatible accents such as `é`. The basic set substitutes some ASCII positions; the desk refuses unsupported text rather than silently changing a word, glyph, placement or line division.
- Optional `transmissionHoles` are ordered half-open frame ranges on which this field/service cannot transmit data. They don't suppress an already visible caption. Carrying these ranges through authoring makes packet collisions explicit rather than discovering them during playout.

```json
{
  "format":"auteur.caption-transmission/1",
  "title":"Night arrival",
  "origin":"00:00:59;17",
  "frames":190,
  "cues":[
    {"id":"gate","fromFrame":26,"toFrame":87,"slot":"lower","lines":["Don’t open the gate."]},
    {"id":"reply","fromFrame":87,"toFrame":157,"slot":"upper","lines":["No one’s here.","The room is empty."]}
  ],
  "transmissionHoles":[[74,76]]
}
```

```sh
node tools/post/caption-transmission.mjs --spec caption-manifest.json --out fresh-cc-directory
node tools/post/caption-transmission.mjs --spec caption-manifest.json --verify received.scc
```

The public MCP `captionTransmission.plan` returns the display spans, explicit packet budget and windows or a blocking constraint. It writes no files and does not claim that a decoder has seen the result. The local master command emits `captions.scc`, an independent-playout `captions-review.vtt` view on the programme-relative clock, and a technical receipt with exact digests. Both commands refuse on evidence mismatch, returning exit 2 with no newly exported files. `--verify` reports only and does not modify the received carrier.

## What was independently checked

The compiler uses a single odd-parity 608 pair per permitted programme frame. A new caption is loaded into hidden memory while the old caption can remain on the display. Preamble addresses and switch/erase operations get consecutive duplicate transmission slots. Packed text already loaded is never mistaken for visible caption text. For an impossible schedule, the refusal identifies the blocked transition or insufficient preload window; shortening copy, changing the approved edit, or reserving additional clearance is an editorial decision.

Reopening the carrier parses the **actual SCC bytes** at exact addressed frames and independently simulates both the displayed and hidden memories. Visible transitions, row/column and exact text must match the approved cue regardless of the precise feasible packing schedule. Unsupported controls, illegal addresses, missing repeats, collisions, parity changes, wrong received words, leftover memory and one-frame shifts block output. FFmpeg separately demuxes the bytes as a real EIA-608 field-one stream and decodes the text from the SCC and WebVTT, and rechecks the WebVTT display clock to the millisecond. Its SCC check is for payload and words, not exact frame timing: FFmpeg's [SCC demuxer](https://ffmpeg.org/doxygen/7.1/sccdec_8c_source.html) exposes a millisecond approximation. The independently replayed DF addresses in the receipt remain the timing authority. The [Library of Congress SCC workflow](https://blogs.loc.gov/thesignal/2026/03/open-source-tools-captions-timecode/) describes the practical use of SCC for line 21 data.

The WebVTT review companion projects the known row/column into approximate screen percentages and rounds exact frame times to the nearest millisecond. It does not substitute for judging actual picture legibility or a destination player. The desk does not validate dialogue accuracy, linguistic accessibility, a facility's legal conformance, CC2/708/MCC/roll-up, embedded file muxing or hardware playout; those remain separate.
