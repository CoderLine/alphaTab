# SF2 Generators Reference

## GeneratorType Enum
```typescript
enum GeneratorType {
    StartAddrsOffset = 0,          // sample offset in samples
    EndAddrsOffset = 1,
    StartloopAddrsOffset = 2,
    EndloopAddrsOffset = 3,
    StartAddrsCoarseOffset = 4,    // offset in 32768-sample units
    ModLfoToPitch = 5,             // cents
    VibLfoToPitch = 6,             // cents
    ModEnvToPitch = 7,             // cents
    InitialFilterFc = 8,           // absolute cents
    InitialFilterQ = 9,            // centibels (0..960)
    ModLfoToFilterFc = 10,         // cents
    ModEnvToFilterFc = 11,         // cents
    EndAddrsCoarseOffset = 12,
    ModLfoToVolume = 13,           // centibels
    ChorusEffectsSend = 15,        // 0.1% (0..1000)
    ReverbEffectsSend = 16,        // 0.1% (0..1000)
    Pan = 17,                      // 0.1% (-500..500)
    DelayModLFO = 21,              // timecents
    FreqModLFO = 22,               // absolute cents
    DelayVibLFO = 23,              // timecents
    FreqVibLFO = 24,               // absolute cents
    DelayModEnv = 25,              // timecents
    AttackModEnv = 26,             // timecents
    HoldModEnv = 27,               // timecents
    DecayModEnv = 28,              // timecents
    SustainModEnv = 29,            // 0.1% (0=full, 1000=zero)
    ReleaseModEnv = 30,            // timecents
    KeynumToModEnvHold = 31,       // timecents per key
    KeynumToModEnvDecay = 32,      // timecents per key
    DelayVolEnv = 33,              // timecents
    AttackVolEnv = 34,             // timecents
    HoldVolEnv = 35,               // timecents
    DecayVolEnv = 36,              // timecents
    SustainVolEnv = 37,            // centibels (0=max, 1440=silent)
    ReleaseVolEnv = 38,            // timecents
    KeynumToVolEnvHold = 39,       // timecents per key
    KeynumToVolEnvDecay = 40,      // timecents per key
    Instrument = 41,               // preset zone only
    KeyRange = 43,                 // two bytes: lo, hi
    VelRange = 44,                 // two bytes: lo, hi
    StartloopAddrsCoarseOffset = 45,
    Keynum = 46,                   // MIDI key override
    Velocity = 47,                 // velocity override
    InitialAttenuation = 48,       // centibels (apply x0.4 quirk!)
    EndloopAddrsCoarseOffset = 50,
    CoarseTune = 51,               // semitones
    FineTune = 52,                 // cents
    SampleID = 53,                 // instrument zone only
    SampleModes = 54,              // 0=noLoop, 1=loop, 3=loopUntilRelease
    ScaleTuning = 56,              // cents per key (default 100)
    ExclusiveClass = 57,           // 0=none, 1..127
    OverridingRootKey = 58,        // MIDI key, -1=use sample header
    COUNT = 61
}
```
Note: values 14, 18-20, 42, 49, 55, 59-60 are unused/reserved.

## Default Values (most default to 0, exceptions below)
| Generator | Default | Notes |
|-----------|---------|-------|
| InitialFilterFc | 13500 | ~20kHz, fully open |
| ScaleTuning | 100 | standard 100 cents/key |
| OverridingRootKey | -1 | use sample header |
| Keynum | -1 | sentinel for "no override"; 0..127 forces the voice's effective key (implemented) |
| Velocity | -1 | sentinel for "no override"; 0..127 forces the voice's effective velocity (implemented) |
| KeyRange | [0, 127] | full range |
| VelRange | [0, 127] | full range |
| DelayModLFO | -12000 | ~1ms, instant |
| DelayVibLFO | -12000 | |
| DelayModEnv | -12000 | |
| AttackModEnv | -12000 | |
| HoldModEnv | -12000 | |
| DecayModEnv | -12000 | |
| ReleaseModEnv | -12000 | |
| DelayVolEnv | -12000 | |
| AttackVolEnv | -12000 | |
| HoldVolEnv | -12000 | |
| DecayVolEnv | -12000 | |
| ReleaseVolEnv | -12000 | clamped to min -7200 tc (~16 ms) to prevent note-off clicks — matches FluidSynth `FLUID_MIN_VOLENVRELEASE` and SpessaSynth `Math.max(-7200, ...)`; spec allows shorter but both references override |

## Preset vs Instrument Rules
**Additive from preset**: most generators (preset value adds to instrument value).
**Instrument-only** (preset ignored): SampleModes(54), ExclusiveClass(57), OverridingRootKey(58), all sample address offsets (0-4,12,45,50), SampleID(53), Keynum(46), Velocity(47).
**Zone-matching only**: KeyRange(43), VelRange(44), Instrument(41).

## Sample Address Calculation
```
start     = shdr.start + gen[0] + gen[4] * 32768
end       = shdr.end   + gen[1] + gen[12] * 32768
loopStart = shdr.startLoop + gen[2] + gen[45] * 32768
loopEnd   = shdr.endLoop   + gen[3] + gen[50] * 32768
```

## Loop Modes (generator 54)
- 0 = No loop: play start to end, stop.
- 1 = Continuous: loop loopStart..loopEnd forever.
- 3 = Loop until release: loop during sustain, on noteOff stop looping, continue to end.
