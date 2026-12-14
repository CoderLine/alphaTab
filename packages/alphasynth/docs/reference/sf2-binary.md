# SF2 Binary Format Reference

## RIFF Structure
```
RIFF('sfbk')
+-- LIST('INFO')     metadata (ifil, isng, INAM, ICOP, etc.)
+-- LIST('sdta')     sample data
|   +-- 'smpl'       Int16 PCM samples (one contiguous array)
|   +-- 'sm24'       optional 8-bit extension for 24-bit
+-- LIST('pdta')     definitions (9 sub-chunks, the "hydra")
    +-- 'phdr'       preset headers
    +-- 'pbag'       preset zones
    +-- 'pmod'       preset modulators
    +-- 'pgen'       preset generators
    +-- 'inst'       instrument headers
    +-- 'ibag'       instrument zones
    +-- 'imod'       instrument modulators
    +-- 'igen'       instrument generators
    +-- 'shdr'       sample headers
```

All integers are little-endian. Use DataView with littleEndian=true.

## Record Sizes

### phdr (Preset Header) — 38 bytes
| Offset | Size | Type   | Field         |
|--------|------|--------|---------------|
| 0      | 20   | char[] | presetName    |
| 20     | 2    | WORD   | preset        |
| 22     | 2    | WORD   | bank          |
| 24     | 2    | WORD   | presetBagNdx  |
| 26     | 4    | DWORD  | library       |
| 30     | 4    | DWORD  | genre         |
| 34     | 4    | DWORD  | morphology    |
Last record is terminal (name "EOP").

### pbag / ibag (Zone) — 4 bytes
| Offset | Size | Type | Field  |
|--------|------|------|--------|
| 0      | 2    | WORD | genNdx |
| 2      | 2    | WORD | modNdx |

### pmod / imod (Modulator) — 10 bytes
| Offset | Size | Type  | Field          |
|--------|------|-------|----------------|
| 0      | 2    | WORD  | sfModSrcOper   |
| 2      | 2    | WORD  | sfModDestOper  |
| 4      | 2    | SHORT | modAmount      |
| 6      | 2    | WORD  | sfModAmtSrcOper|
| 8      | 2    | WORD  | sfModTransOper |

### pgen / igen (Generator) — 4 bytes
| Offset | Size | Type   | Field     |
|--------|------|--------|-----------|
| 0      | 2    | WORD   | sfGenOper |
| 2      | 2    | varies | genAmount |
genAmount: signed SHORT for most generators, two BYTEs (lo,hi) for keyRange/velRange.

### inst (Instrument Header) — 22 bytes
| Offset | Size | Type   | Field      |
|--------|------|--------|------------|
| 0      | 20   | char[] | instName   |
| 20     | 2    | WORD   | instBagNdx |
Last record is terminal (name "EOI").

### shdr (Sample Header) — 46 bytes
| Offset | Size | Type   | Field           |
|--------|------|--------|-----------------|
| 0      | 20   | char[] | sampleName      |
| 20     | 4    | DWORD  | start           |
| 24     | 4    | DWORD  | end             |
| 28     | 4    | DWORD  | startLoop       |
| 32     | 4    | DWORD  | endLoop         |
| 36     | 4    | DWORD  | sampleRate      |
| 40     | 1    | BYTE   | originalPitch   |
| 41     | 1    | CHAR   | pitchCorrection |
| 42     | 2    | WORD   | sampleLink      |
| 44     | 2    | WORD   | sampleType      |
sampleType: 1=mono, 2=right, 4=left, 8=linked, 0x8001+=ROM

## sfModSrcOper Bit Layout (16 bits)
```
Bits 15-10: curve type (0=linear, 1=concave, 2=convex, 3=switch)
Bit  9:     polarity (0=unipolar [0..1], 1=bipolar [-1..+1])
Bit  8:     direction (0=min->max, 1=max->min)
Bit  7:     CC flag (1=MIDI CC, 0=general controller)
Bits 6-0:   index (CC number if CC=1, or enum if CC=0)
```
General controller enum (CC flag=0):
0=none(1.0), 2=velocity, 3=key, 10=polyPressure, 13=channelPressure, 14=pitchWheel, 16=pitchWheelSensitivity

## SF3 Differences
1. smpl chunk contains OGG/Vorbis streams, not raw PCM
2. shdr start/end are BYTE offsets into smpl (not sample counts)
3. Loop points are 0-based relative to decoded sample start
4. sm24 not used; sample links removed (always mono)
5. Detection: first 4 bytes of smpl = "OggS" (0x4F676753) or ifil version >= 3.x
