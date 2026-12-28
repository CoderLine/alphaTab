# GM/GS Feature Matrix

**Status key:** OK = implemented and tested, PARTIAL = partially working, MISSING = not implemented, DEFERRED = intentionally not implemented (with reason)

---

## MIDI Channel Voice Messages

| Message | Status | Notes |
|---------|--------|-------|
| Note On (0x90) | OK | Velocity 0 treated as note-off per MIDI spec. A key still held on the channel is released first (GS ASSIGN MODE LIMITED-MULTI, also on drum parts; see ARCHITECTURE.md, Repeated Keys) |
| Note Off (0x80) | OK | Respects sustain (CC64) and sostenuto (CC66) pedals |
| Control Change (0xB0) | PARTIAL | All CCs stored; only some affect DSP (see CC table below) |
| Program Change (0xC0) | OK | Takes effect on next noteOn |
| Pitch Bend (0xE0) | OK | 14-bit, sensitivity via RPN 0,0 (default 2 semitones) |
| Channel Pressure (0xD0) | OK | Parsed, serialized, dispatched to `Channel.setChannelPressure()`. Default modulator #3 (channel pressure → VibLfoToPitch) active. |
| Polyphonic Aftertouch (0xA0) | **DEFERRED** | Rarely used in GM/GS MIDI files. Would need per-note pressure storage and new modulator source. |

---

## Control Change Support

### Working CCs (affect synthesis)

| CC | Name | Mechanism | Notes |
|----|------|-----------|-------|
| CC0 | Bank Select MSB | `Channel.getBank` returns CC0 (`Gs`) or CC0 × 128 + CC32 (`Mma`) for SF2 lookup | GS variation banks work (e.g., bank 8 + program 80 = Sine Wave) |
| CC32 | Bank Select LSB | Low 7 bits of the bank in `BankSelectMode.Mma` | Ignored in `BankSelectMode.Gs` |
| CC1 | Modulation Wheel | SF2 default modulator #4 → VibLfoToPitch | |
| CC5 | Portamento Time | Exponential time mapping for pitch glide | CC5=0 instant, CC5=127 ~234 ms. Pre-computed at noteOn. |
| CC6 | Data Entry MSB | RPN parameter setting | See RPN table below |
| CC7 | Channel Volume | SF2 default modulator #5 → InitialAttenuation (concave) | |
| CC10 | Pan | SF2 default modulator #6 → Pan (bipolar) | Equal-power pan |
| CC11 | Expression | SF2 default modulator #7 → InitialAttenuation (concave) | |
| CC64 | Sustain Pedal | Defers note-off while held (≥64) | Voices released when pedal lifts |
| CC65 | Portamento On/Off | Enables per-voice pitch glide (≥64 = on) | New notes glide from channel's last-played note |
| CC91 | Reverb Send | SF2 default modulator #8 → ReverbEffectsSend | Per-voice send level |
| CC93 | Chorus Send | SF2 default modulator #9 → ChorusEffectsSend | Per-voice send level |
| CC100/101 | RPN LSB/MSB | Selects RPN for CC6 data entry | |
| CC120 | All Sound Off | Immediately kills all voices on channel | |
| CC121 | Reset All Controllers | Resets all CCs to GM defaults | Does not affect program, percussion mode |
| CC123 | All Notes Off | Releases all voices on channel | Respects sustain pedal |
| CC66 | Sostenuto Pedal | Holds notes active when pedal pressed | Interacts correctly with CC64 sustain |
| CC71 | Filter Resonance | Bipolar offset (centered at 64) to InitialFilterQ | Applied per block |
| CC72 | Release Time | Bipolar offset to vol envelope release | Applied at note-on |
| CC73 | Attack Time | Bipolar offset to vol envelope attack | Applied at note-on |
| CC74 | Brightness (Cutoff) | Bipolar offset to InitialFilterFc | Applied per block |
| CC75 | Decay Time | Bipolar offset to vol envelope decay | Applied at note-on |
| CC76 | Vibrato Rate | Bipolar offset to mod LFO frequency | Applied at note-on |
| CC77 | Vibrato Depth | Bipolar offset to mod LFO → pitch depth | Applied per block |
| CC78 | Vibrato Delay | Bipolar offset to mod LFO delay | Applied at note-on |
| CC38 | Data Entry LSB | RPN parameter setting (14-bit) | Combined with CC6 MSB. RPN 0,0: MSB=semitones + LSB=cents. RPN 0,1: full 14-bit fine tuning. |
| CC67 | Soft Pedal (Una Corda) | +30 cB attenuation, −1200 cents filter cutoff when ≥64 | Applied per block |
| CC84 | Portamento Control | One-shot glide source note for next noteOn | Consumed after one use. Works even with CC65 off. |
| CC94 | Variation/Delay Send | Direct CC read → `Voice.delaySend` | Per-voice send level, CC94/127 → [0,1]. Routed to DelayEffect. |
| CC96 | Data Increment | Increments Data Entry MSB by 1, reapplies current RPN/NRPN | Ignored when RPN/NRPN is null |
| CC97 | Data Decrement | Decrements Data Entry MSB by 1, reapplies current RPN/NRPN | Ignored when RPN/NRPN is null |
| CC98 | NRPN LSB | Selects NRPN parameter (with CC99); routes CC6 to NRPN | See NRPN table below |
| CC99 | NRPN MSB | Selects NRPN parameter family (with CC98) | See NRPN table below |

### Not implemented CCs (stored in ccValues but no DSP effect)

| CC | Name | Status | Reason |
|----|------|--------|--------|
| CC126 | Mono Mode | **DEFERRED** | Would limit to 1 voice per channel. Very rarely used. |
| CC127 | Poly Mode | **DEFERRED** | Returns to polyphonic mode (already the default). |

---

## RPN (Registered Parameter Numbers)

| RPN (MSB,LSB) | Name | Status |
|---------------|------|--------|
| 0,0 | Pitch Bend Sensitivity | OK — sets semitone range for pitch wheel |
| 0,1 | Channel Fine Tuning | OK — ±100 cents |
| 0,2 | Channel Coarse Tuning | OK — ±63 semitones |
| 127,127 | RPN Null | OK — disables data entry |
| All others | — | Silently ignored |

---

## NRPN (Non-Registered Parameter Numbers)

NRPNs use CC99 (MSB) and CC98 (LSB) to select a parameter, then CC6 (Data Entry MSB) to set the value. When CC98/CC99 are set, data entry routes to NRPN instead of RPN. Selecting CC100/CC101 switches back to RPN mode.

### NRPN table (GS drum parameters apply to percussion channels only)

| NRPN MSB (CC99) | NRPN LSB (CC98) | Parameter | CC6 Value | Status |
|-----------------|-----------------|-----------|-----------|--------|
| 24 (0x18) | note# | Drum Pitch Coarse | 0–127, centered at 64 (±63 semitones) | OK |
| 26 (0x1A) | note# | Drum Level | 0=silent, 127=max | OK |
| 28 (0x1C) | note# | Drum Pan | 0=random/preset, 1=left, 64=center, 127=right | OK |
| 29 (0x1D) | note# | Drum Reverb Send | 0=dry, 127=full wet | OK |
| 30 (0x1E) | note# | Drum Chorus Send | 0=dry, 127=full wet | OK |
| 127 | 127 | NRPN Null | — | OK — disables NRPN data entry |
| 127 | 21 | AWE32 filter cutoff | CC38 0–127 → 100 Hz–8 kHz (100 Hz × 2^(7646·v/128/1200)); replaces the zone cutoff, real-time | OK |
| 127 | 22 | AWE32 filter Q | CC38 0–127 → 0–19.84 dB (200·v/128 cB); replaces the zone Q, real-time | OK |
| 127 | 0–20, 23–26 | Other AWE32 effects (LFO, envelopes, pitch, sends) | — | Not supported — silently ignored |
| All others | — | — | — | Silently ignored |

---

## SysEx Messages

| Message | Pattern | Status | Notes |
|---------|---------|--------|-------|
| GM System On | `F0 7E 7F 09 01 F7` | OK | Parsed → `resetGm()`: kills voices, resets all channels, restores default percussion. |
| GS Reset | `F0 41 10 42 12 40 00 7F 00 41 F7` | OK | Parsed → `resetGs()`: same as GM reset. |
| GS Drum Channel | `F0 41 10 42 12 40 1X 15 YY [cs] F7` | OK | Parsed → `setPercussionMode(channel, mode)`. GS part→channel mapping implemented. |
| Master Volume | `F0 7F 7F 04 01 LL MM F7` | OK | Parsed → `setMasterVolume(14-bit)`. Applied in synthesize interleave loop. |
| GS Master Tuning | `F0 41 10 42 12 40 00 00 n1 n2 n3 n4 [cs] F7` | OK | 4-nibble BCD format. Center=0x400, range ±100 cents. Applied globally to all voices. |
| GS Master Key Shift | `F0 41 10 42 12 40 00 05 DD [cs] F7` | OK | Data byte offset by 64. Range −24 to +24 semitones. Applied globally to all voices. |
| GS Reverb Type | `F0 41 10 42 12 40 01 30 TT [cs] F7` | OK | Parsed → `setReverbType(type)`. Maps GS type (0–7) to Freeverb roomSize/damping/width. Types 6–7 (delay) fall back to Hall 1. |
| GS Chorus Type | `F0 41 10 42 12 40 01 38 TT [cs] F7` | OK | Parsed → `setChorusType(type)`. Maps GS type (0–7) to chorus rate/depth/feedback. Types 6–7 (short delay) set depth=0 (bypass). |
| GS Delay Type | GS SysEx | **DEFERRED** | Delay engine exists but uses fixed parameters. No type selection. |
| GS Scale Tuning | GS SysEx | **DEFERRED** | Per-note microtuning. Very rarely used. |
| GS Part Parameters | GS SysEx | **DEFERRED** | EQ, velocity sense, etc. Low impact. |
| GS Assign Mode | `F0 41 10 42 12 40 1X 14 MM [cs] F7` | **DEFERRED** | Not parsed; every part plays LIMITED-MULTI (the GS default of normal parts, also used for the drum part). |
| XG System On | `F0 43 10 4C ...` | **DEFERRED** | Yamaha XG not in scope. |

---

## Effects

| Effect | Status | Notes |
|--------|--------|-------|
| Reverb | OK | Freeverb algorithm (8 comb + 4 allpass). Default room=0.5, damp=0.5, width=1.0. CC91 per-voice send. GS type selection (0–7) via SysEx reconfigures roomSize/damping/width. |
| Chorus | OK | 3-voice LFO-modulated delay. Default rate=0.65–0.89 Hz, depth=1.1 ms, no feedback. CC93 per-voice send. GS type selection (0–7) via SysEx reconfigures rate/depth/feedback. |
| Delay/Variation | OK | Stereo ping-pong delay (cross-feedback, lowpass damping). Fixed parameters (delay=340ms, feedback=0.35, damping=0.3). CC94 per-voice send. No type selection. |

---

## Bank / Preset Selection

| Feature | Status | Notes |
|---------|--------|-------|
| GM preset lookup | OK | Bank 0, programs 0-127 |
| GS variation banks | OK | CC0 (MSB) selects bank (`BankSelectMode.Gs`, default); exact match then fallback to bank 0 |
| 14-bit banks (MMA) | OK | `BankSelectMode.Mma`: bank = CC0 × 128 + CC32, bytes independent of order (FluidSynth `mma`); percussion channels stay on bank 128 |
| Percussion bank | OK | Bank 128 for percussion channels. `findPreset(128, program)` with fallback to `(128, 0)`. |
| GS drum kit selection | OK | Program change on percussion channel selects kit from SF2 (if present) |
| Fallback chain (melodic) | OK | `(bank, program)` → `(0, program)` → `(0, 0)` |
| Fallback chain (percussion) | OK | `(128, program)` → `(128, 0)` |
| CC32 (Bank LSB) | OK | Ignored in `BankSelectMode.Gs`; the low 7 bits of the bank in `BankSelectMode.Mma` |

---

## SF2 Generator / Modulator Compliance

| Feature | Status | Notes |
|---------|--------|-------|
| 10 default modulators | OK | SF2 §8.4 defaults; #6 (CC10 → pan) uses amount 500 as FluidSynth and hardware, not the §8.4.6 text's 1000 |
| Pitch wheel (#10) | OK | Evaluated as a modulator (source 14 × sensitivity source 16 → fine tune); an identical instrument modulator overrides or disables it |
| Modulator sources | OK | 7-bit sources span v/128; pitch wheel 14-bit; reserved/illegal sources ignore the modulator; poly pressure source reads 0 |
| Linked modulators (§9.5.4) | OK | Chains validated and ordered at region build; not supported by FluidSynth/SpessaSynth |
| Generator merge (§8.5) | OK | 4-layer merge: defaults → inst global → inst local → preset additive (local replaces global) |
| Modulator merge | OK | Instrument overrides defaults; preset modulators de-duplicated (local replaces global) and added |
| PRESET_RESTRICTED generators | OK | 14 restricted generators excluded from preset additive offsets |
| InitialAttenuation × 0.4 | OK (quirk) | Empirical correction for non-compliant soundfonts. Same as FluidSynth. Documented in `formulas.md`. |
| Exclusive class (gen 57) | OK | Same-channel, same-class voices killed on noteOn |
| Stereo sample splitting | OK | L/R regions with pan ±500 |
| Key/velocity range matching | OK | O(n) linear scan in Sf2Preset.findRegions |
| Volume envelope (DAHDSR) | OK | Attack linear in amplitude, decay/release linear in cB; ends at 71 dB attenuation (SF2 §9.1.7: 96 dB) |
| Modulation envelope | OK | Same DAHDSR but sustain in 0.1% units |
| LFOs (vibrato + mod) | OK | Triangle wave, delay in timecents |
| BiQuad filter (LPF) | OK | Audio EQ Cookbook formula, bypass at ≥0.45×sampleRate |
| Interpolation | OK | Linear (default) and Cubic (Catmull-Rom) |
| Loop modes | OK | NoLoop, Loop, LoopUntilRelease |
