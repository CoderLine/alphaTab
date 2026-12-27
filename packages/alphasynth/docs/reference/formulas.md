# Formulas & Lookup Tables Reference

## Unit Conversions

### Timecents to Seconds
```
seconds = 2^(timecents / 1200)
```
- 0 tc = 1 sec, -1200 tc = 0.5 sec, 1200 tc = 2 sec
- -12000 tc ~ 0.001 sec (treated as instantaneous)
- -32768 tc = unused/skip this phase entirely

### Cents to Frequency (Hz)
```
Hz = 8.176 * 2^(cents / 1200)
```
- 6000 cents = middle C (261.6 Hz)
- 6900 cents = A440 (440 Hz)
- 13500 cents ~ 19912 Hz (filter fully open)

### Centibels to Linear Amplitude
```
linear = 10^(-cB / 200)
```
- 0 cB = 1.0 (full volume)
- 710 cB ~ 0.000282 (71 dB attenuation — the volume envelope ends here in decay, sustain and release)
- 960 cB ~ 0.0001 (96 dB attenuation — SF2 §8.1.3 Gen 38 range of the release time; matches FluidSynth `FLUID_PEAK_ATTENUATION` and SpessaSynth `CB_SILENCE`)
- 1440 cB ~ 0.0 (144 dB, sustain-range maximum per SF2 §8.1.3 Gen 37; **not** the release target — using 1440 as release endpoint cuts the audible tail short)

### Pitch Bend to Cents
```
cents = ((bend - 8192) / 8192) * sensitivity * 100
```
- bend: 0..16383, center = 8192
- sensitivity: semitones (default 2)

## Lookup Tables (MathTables.ts)

### 1. centsToMultiplier — 1200 entries
```typescript
for (let i = 0; i < 1200; i++) {
    table[i] = Math.pow(2, i / 1200.0);
}
```
Usage: `table[cents % 1200] * 2 ** Math.floor(cents / 1200)`
For negative cents: `1.0 / centsToMultiplier(-cents)`

### 2. centibelsToLinear — 1441 entries
```typescript
for (let i = 0; i <= 1440; i++) {
    table[i] = Math.pow(10, -i / 200.0);
}
```

### 3. concaveCurve — 128 entries
```typescript
table[0] = 0.0;
for (let i = 1; i < 127; i++) {
    table[i] = -(40.0 / 96.0) * Math.log10((127 - i) / 127.0);
}
table[127] = 1.0;
```
Range [0..1]. Monotonically increasing: i=0→0.0, i=32→≈0.0525, i=63→≈0.124, i=95→≈0.249, i=120→≈0.524, i=127→1.0.
At i=127 the formula diverges (log10(0)), so it is hard-clamped to 1.0.

Coefficient `-(40/96) = -(400/960)` matches SF2 §8.2.2 and is identical to FluidSynth `fluid_concave.cpp` and SpessaSynth `modulator_curves.ts`. An earlier implementation used `-(20/96)` which produced exactly half the spec output; this caused every concave modulator (velocity→attenuation, CC7→attenuation, CC11→attenuation) to contribute half the expected cB, making notes ~7 dB too loud.

### 4. convexCurve — 128 entries
```typescript
for (let i = 0; i < 128; i++) {
    table[i] = 1.0 - concaveCurve[127 - i];
}
```

### 5. sinTable — 512 entries
```typescript
for (let i = 0; i < 512; i++) {
    table[i] = Math.sin(2 * Math.PI * i / 512);
}
```
Used for chorus LFO only. SF2 LFOs use triangle wave (computed analytically).

## Key Synthesis Formulas

### Volume Envelope Attack Convexity
Linear ramp from 0 to 1 in the linear amplitude domain.
This appears convex when plotted on a dB scale because dB = 20*log10(linear) is concave.

### Attenuation 0.4 Quirk (Spec-Test #11)
```
actualCB = generatorValue * 0.4
```
Apply this to initialAttenuation generator value.

### Negative Attenuation Clamp (Spec-Test #12)
```
totalAttenCB = Math.max(0, sum_of_all_attenuation_components)
```

### Pitch Root (SF2 §7.10)
```
rootCents = rootKey * 100 - pitchCorrection
```
`pitchCorrection` is the number of cents needed to shift the sample **upward** into its correct pitch (i.e. the sample was recorded that many cents flat). Subtracting it from `rootKey * 100` gives the sample's actual recorded pitch. When playing at rootKey, `deltaCents = pitchCents - rootCents = +pitchCorrection`, shifting the sample up to correct the recording offset. Use subtraction (−), not addition (+).

### Key-to-Hold/Decay Scaling
```
adjustedTimecents = generatorTimecents + (60 - keyNumber) * scale
```
IMPORTANT: sign is (60 - key), NOT (key - 60).

### Pan Law (Equal Power)
```
panNorm = clamp(panValue, -500, 500) / 1000.0 + 0.5
leftGain  = Math.cos(panNorm * Math.PI * 0.5)
rightGain = Math.sin(panNorm * Math.PI * 0.5)
```

### BiQuad LPF Coefficients
Transfer function: Audio EQ Cookbook low-pass (bilinear transform of `1 / (s² + s/Q + 1)`, prewarped at fc),
realised as a trapezoidal state-variable filter (Simper 2013) so that block-rate coefficient jumps cannot
amplify the state.
```
fc = 8.176 * 2^(cutoffCents / 1200)
Q  = 10^((resonanceCB / 10 - 3.01) / 20)      (FluidSynth: 0 cB = Butterworth Q 0.7071)
g  = Math.tan(PI * fc / sampleRate);  k = 1 / Q
c1 = 1 / (1 + g * (g + k));  c2 = g * c1;  c3 = g * c2
inGain = resonanceCB > 0 ? 10^(-resonanceCB / 400) : 1      (SF2 §8.1.3 gen 9 DC reduction)
Process: v3 = inGain*x - s2; v1 = c1*s1 + c2*v3; v2 = s2 + c2*s1 + c3*v3
         s1 = 2*v1 - s1; s2 = 2*v2 - s2; y = v2
```
fc is clamped to sampleRate * 0.45. At or above it with resonanceCB <= 0 the output is x (bypass); s1 and s2 keep running.

### LFO Triangle Wave
```
if      (phase < 0.25) output = phase * 4
else if (phase < 0.75) output = 2 - phase * 4
else                    output = phase * 4 - 4
```
Output [-1, +1]. Increment per sample: frequency / sampleRate.
