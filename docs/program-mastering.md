# Measure and level a short stereo programme

Use `tools/post/master-program-wav.mjs` to check a local 48 kHz stereo
signed PCM16 WAV and, if possible, deliver a gain-only copy that meets
your chosen loudness target and peak ceiling. It does not silently
compress, limit, normalize after clipping, resample, or change the
source.

```sh
node tools/post/master-program-wav.mjs --measure mix.wav
node tools/post/master-program-wav.mjs --master mix.wav --out delivery.wav \
  --target-lufs -23 --ceiling-dbtp -1
```

These settings are an example, not the requirements of any particular
distribution platform. Use the actual target given for your delivery.
The defaults reserve another 0.25 dB below the stated peak ceiling
and require the final measured programme loudness to be within 0.2 LU
of target. Use `--margin-db` and `--tolerance-lu` to change those.
`--max-boost-db` and `--max-cut-db` bound the permitted one-knob
adjustment; they default to 18 dB and 48 dB respectively.

## What the meter verifies

- Integrated loudness uses the 48 kHz stereo K-filter coefficients and
  complete 400 ms windows at a 100 ms hop. It sums the two channel
  energies, never downmixes the waveforms. The absolute -70 gate
  precedes a relative -10 LU gate on the surviving energy. The report
  shows which counts survived; ordinary short-window averages and
  peaks are not interchangeable with programme loudness.
- Both discrete sample peak and a 4× oversampled peak estimate are
  reported, in dBFS and dBTP respectively. The latter uses the
  example [ITU-R BS.1770-5](https://www.itu.int/rec/R-REC-BS.1770-5-202311-I)
  Annex 2 filter, with the discrete peak as a guard. It can detect
  original PCM below full scale reconstructing above full scale.
  Oversampling and margin are not a guarantee of how later codecs or
  playback devices behave. Hitting a full-scale sample is reported
  separately; by itself that does not prove upstream clipping.
- A gain increase can move formerly inaudible 400 ms windows above
  the absolute threshold, which can change the relative gate too.
  The gain solver checks those transition points and intervals instead
  of assuming the current LUFS simply adds one-to-one. The rendered
  integer samples are measured again before writing. A target that
  can't be reached with one gain and the chosen peak budget returns
  a useful block, not a secretly limited or quieter file.
- The input is one classic RIFF stereo PCM16 file at exactly 48 kHz,
  up to 8 MiB. Under 400 ms is `too_short`. A file with no programme
  block above the absolute gate is `below_gate`; neither is eligible
  for mastering. Measurement itself does not change any file. A
  refused gain or final remeasurement returns exit 2 with no output,
  invalid input returns exit 1, and an existing destination file is
  never replaced.

In disconnected MCP, `programMaster.measure(wavBase64)` accepts
canonical WAV bytes and `programMaster.gain(originalMeasure,{targetLufs})`
returns a plan. The MCP methods neither read local files nor render
or play audio. Use the CLI to produce the verified delivery file.

Run `node --test tools/tests/program-master.test.mjs` for direct
PCM checks and a comparison with an independent FFmpeg EBU R128
measurement on a real authored output. This tool is not a certified
compliance meter and does not verify how content sounds, real game
audio, or intersample behavior after downstream encoding.
