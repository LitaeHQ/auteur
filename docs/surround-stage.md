# Surround Stem Stage: make an actual 5.1(side) mix and a checked stereo fallback

Use this with separately available local sounds: mono dialogue, atmosphere, moving effects, or dedicated bass; and optionally a stereo music-and-effects bed. It does not derive six real channels from a finished stereo video. It renders a controlled digital mix and evaluates the actual decoded channel evidence. It does not certify speakers, acoustics, listening, loudness, or spatial realism.

Call `surroundStage.plan` in Auteur MCP to check a routing plan without opening the WAVs. `surroundStage.at` gives the modeled speaker gains for one stem at a chosen sample. Save the original plan input next to the explicit local stems, whose SHA-256 values you have independently pinned:

~~~json
{
  "format":"auteur.surround-stage/1",
  "title":"Night arrival",
  "clock":{"rate":"24/1","frames":72},
  "foldGainDb":-6,
  "peakCeilingDb":-1,
  "stems":[
    {
      "id":"steps","role":"object","at":0,
      "asset":{"file":"steps.wav","sha256":"EXACT_MONO_STEM_DIGEST","samples":96000},
      "keys":[{"at":0,"azimuth":-30},{"at":96000,"azimuth":-110}]
    },
    {
      "id":"line","role":"speaker","speaker":"FC","at":48000,"gainDb":-3,
      "asset":{"file":"dialogue.wav","sha256":"EXACT_ISOLATED_MONO_DIGEST","from":0,"samples":24000}
    }
  ],
  "checks":[
    {"id":"opening-left","from":0,"to":8000,"channels":["FL"],"minShare":0.7,"minFoldDb":-4}
  ]
}
~~~

`clock` sets the exact picture-derived stereo/surround sample count (48 kHz, at most 18 seconds). Each asset must be signed 16-bit 48 kHz PCM WAVE, with a precise `from` sample and count and a precise target sample `at` (omit `from` for zero). The output uses signed 24-bit PCM so gains and sums are not requantized back to the 16-bit inputs. Multiple stems can overlap; material from outside selected source ranges isn't used. Prepare fades in the supplied stems if the authored trim needs a quiet attack or release.

- **`object`**: mono samples routed with normalized constant-power panning between the nearest two authored speaker angles. Positive azimuth is right, negative is left, zero is screen center. The real output speaker order is FL/FR/FC/LFE/SL/SR, with front L/R at ±30° and sides at ±110° in this model. Keys use stem-relative samples, begin at zero, end at the exclusive stem length, and interpolate on the shorter circular route. Supply intermediate keys for an exact 180° change.
- **`speaker`**: mono samples at a named full-range speaker such as FC or SR. No phantom path or simulated listener.
- **`front-bed`**: actual stereo WAV, copied through explicit gain to FL and FR, without a center/surround split.
- **`lfe`**: dedicated mono WAV to LFE only. A 70–120 Hz fourth-order low-pass (default 120 Hz) is applied independently and a short bounded decay tail is retained if room remains. A residual low-pass sample above the fixed −64 dBFS tail gate at the end of the available space blocks. LFE is not part of this stereo fold and is not an excuse to omit main-channel bass. No loudspeaker bass management is modeled.

The actual stereo fold uses L = FL + 0.7071 × (FC + SL), R = FR + 0.7071 × (FC + SR), then the declared `foldGainDb` (default -6 dB). `checks` are independent observation windows, not optimization targets. Each names expected channels, a minimum share of actual decoded channel energy, and optional `minActiveDb` so silence can't win. `minFoldDb` compares the actual folded energy with the incoherent sum predicted by the contributing decoded 5.1 channels. `minMonoDb` checks the combined stereo against a mono compatibility reference. Add these checks where the dialogue/effect needs to survive a fold; intentionally out-of-phase effects may otherwise be valid. A destructive fold fails even if the 5.1 channel routing matches.

~~~sh
node tools/post/surround-stage.mjs --spec surround.json --out verified-surround
~~~

Node, FFprobe, and FFmpeg are required. The local exporter independently reopens both WAVE layouts, decodes all actual PCM, checks the exact fold against the decoded 5.1 channels, and then applies the declared energy and phase requirements to the actual signals. Peaks exceeding the digital sample ceiling or a failed witness leave no output folder.

- `surround.wav`: WAVE_FORMAT_EXTENSIBLE 24-bit 48 kHz, mask `0x60F` for exactly 5.1(side).
- `stereo.wav`: WAVE_FORMAT_EXTENSIBLE 24-bit 48 kHz, mask `0x3`, actual verified fold from the decoded surround channels.
- `surround-proof.json`: source and output digests, exact layout and sample clock, LFE processing, observed window energy/phase, and digital sample peaks. Keep it alongside the audio; it does not certify in-room or true-peak playback.

Background: [ITU-R BS.775 multichannel sound](https://www.itu.int/rec/R-REC-BS.775/en) and [Microsoft WAVEFORMATEXTENSIBLE channel masks](https://learn.microsoft.com/en-us/windows-hardware/drivers/audio/channel-mask). The output uses their channel conventions; this is not a claim of overall studio or delivery compliance.
