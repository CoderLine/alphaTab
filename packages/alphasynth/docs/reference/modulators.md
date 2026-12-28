# SF2 Modulators Reference

## 10 Default Modulators (SF2 2.04)

### #1: Velocity -> InitialAttenuation
Source: velocity, concave, negative, unipolar. Amount: 960 cB.

### #2: Velocity -> InitialFilterFc (2.04 version)
Source: velocity, linear, negative, unipolar. Amount: -2400 cents.

### #3: ChannelPressure -> VibLfoToPitch
Source: channelPressure(13), linear, positive, unipolar. Amount: 50 cents.

### #4: CC1 (Mod Wheel) -> VibLfoToPitch
Source: CC1, linear, positive, unipolar. Amount: 50 cents.
NOTE: SF2 2.04 routes to VIBRATO LFO, not modulation LFO.

### #5: CC7 (Volume) -> InitialAttenuation
Source: CC7, concave, negative, unipolar. Amount: 960 cB.

### #6: CC10 (Pan) -> Pan
Source: CC10, linear, positive, BIPOLAR. Amount: 1000 in the §8.4.6 text; the engine uses 500 (FluidSynth `fluid_synth.c:454-457`, hardware, SoundFont-Spec-Test README).

### #7: CC11 (Expression) -> InitialAttenuation
Source: CC11, concave, negative, unipolar. Amount: 960 cB.

### #8: CC91 -> ReverbEffectsSend
Source: CC91, linear, positive, unipolar. Amount: 200.

### #9: CC93 -> ChorusEffectsSend
Source: CC93, linear, positive, unipolar. Amount: 200.

### #10: PitchWheel -> Pitch (FineTune)
Source: pitchWheel(14), linear, positive, BIPOLAR.
AmountSource: pitchWheelSensitivity(16), linear, positive, unipolar.
Amount: 12700 cents.
IMPLEMENTATION: evaluated like any other modulator (destination FineTune, gen 52): 12700 x (2*bend/16384 - 1) x sensitivity/128 cents.
Transpose, channel tuning and per-note bend are added separately through Voice.perNoteBendCents.

## Source Value Calculation
1. Get raw: CC -> ccValues[cc] (0..127); velocity/key -> 0..127; pitchWheel -> 0..16383; none(0) -> always 1.0
2. Normalize: raw / range (128 for 7-bit sources, 16384 for the pitch wheel) -> [0, (range-1)/range]
3. Direction: if negative -> 1.0 - 1/range - normalized
4. Polarity: if bipolar -> normalized * 2.0 - 1.0 -> [-1, +(range-1)/range]
5. Curve: linear=x, concave=concaveCurve[trunc(128*|x|)], convex=convexCurve[trunc(128*|x|)] (negative x mirrored, positive capped at (range-1)/range), switch=(x>=0.5?1:0)
6. Output: primary * secondary * amount. If transform=abs -> Math.abs(output)
7. Accumulate: contributions[destination] += output

## Merge Rules
Match by (srcOper, destOper, amtSrcOper) triple.
- Instrument mod same triple + amount!=0 -> replaces default
- Instrument mod same triple + amount=0 -> cancels default
- Non-matching -> added as new
- Preset mods -> always additive (never replace)

## Stereo Samples
LeftSample/RightSample: create 2 regions from one zone.
Left region: pan offset -500. Right region: pan offset +500.
Linked sample from shdr.sampleLink. If not found, treat as mono.
