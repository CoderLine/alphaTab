# Ties and slurs: intended behaviour and code map

For people and AI agents who change the engine or judge a bug report about a curve. It says what alphaTab wants to
draw, which rule wins when rules conflict, and where each decision is made. Exact values are in the code and its doc
comments, not here. Users find examples on the website page
[Ties and slurs](../../../website/docs/features/render/ties-and-slurs.mdx).

## Goal

Curves start and end cleanly at their notes, look calm, and collide with nothing they span. Common practice of current
notation programs is the measure: when a picture is in doubt, compare the same passage in MuseScore and Guitar Pro.
On tablature, Guitar Pro is the model.

There are no settings for shape or placement, on purpose. A curve that looks wrong is fixed in the rules, for all
scores. A user can only force the direction of a curve (alphaTex, MusicXML) and change its thickness
(`EngravingSettings`).

## Terms

| Term | Meaning |
| --- | --- |
| Bow | Any curve of this engine: tie, slur, and the arcs of effects (`BowKind`). One `Bow` per curve. |
| Piece | The part of a bow on one system (`BowPiece`). |
| Attached, hanging | An end at a beat of this system, or an open end at a system break. |
| Note slur, beat legato, effect slur | A slur from `slur` and MusicXML, from `legatoOrigin` and Guitar Pro, or from a hammer-on, pull-off or legato slide. |
| Unconnected arc | The short arc after a hammer-on, pull-off or legato slide without a target note. |
| Outer, inner tie | A tie at the outermost note of a chord on its side, or at a note with other notes beyond it. |
| Obstacle | A box of the notation that a slur must clear. |

## Flow

1. The beat containers create the bows in `doLayout`: `createTies`, `createBeatTies` and `connect` in
   `BeatContainerGlyph`. Each notation overrides which curves it shows.
2. `RenderStaff.finalizeStaff` collects the bows of its bars and calls `BowPlacement.place`, when the bars have their
   final width and before the effect bands are placed. Annotations such as fermatas therefore stand outside the curves.
3. `BowPlacement` places all ties first, then the slurs from the shortest to the longest in time. Per bow: direction,
   ends, default shape, staff lines (ties) or obstacles (slurs), outline.
4. The placed pieces go into the skyline and the overflow of the staff. The container of the start or of the end paints
   its piece; a piece that passes through a whole system is painted by the first bar of the staff.

A placement can run again after a resize or a partial update. It must give the same result as a fresh render, so it
must not depend on what the previous run left in a bow (`BowStability.test.ts`).

## Which file decides what

All in `packages/alphatab/src/rendering/bows/`, except the notations.

| Question | Where |
| --- | --- |
| Up or down? | `BowDirection`; `slurUp` and `tieUp` of the beat containers |
| Where does an end stand? | `BowEnds`; `tieEnd`, `slurEnd`, `noteBox` and `clearTieX` of the beat containers |
| How high, how thick? | `BowShape` |
| How does a tie avoid the staff lines? | `TieFit`; `curveLineFit` of the bar renderers |
| What does a slur have to clear? | `BowObstacles`; `tracesContent` and `obstacles` of the bar renderers |
| How does it clear it? | `BowSolver` |
| Order, system breaks, skylines | `BowPlacement` |
| What does a notation draw? | `ScoreBeatContainerGlyph`, `TabBeatContainerGlyph`, `SlashBeatContainerGlyph`, `NumberedBeatContainerGlyph` |

## Direction

On standard notation, the first rule that applies wins. The other notations share rule 1, see the table below.

1. A direction from the model (`Note.tieDirection`, `Note.slurDirection`, `Beat.legatoDirection`). Effect slurs and tap
   arcs ignore it.
2. In a bar with several voices, a curve goes to the stem side of its voice.
3. Ties of a chord split into an upper and a lower half; with an odd count, the middle one goes opposite the stem. A
   single tie is the odd count of one.
4. A slur from a grace note goes to the notehead side of the grace note, and up when its last note is a chord or has
   accidentals.
5. A slur goes opposite the stem. It goes up when stems under it point in different directions; only the
   stems on its first system count, so a line break can change the side.

A bow has one direction on all systems. Notes without a stem use the direction their stem would have.

## Ends

- A tie starts and ends close to its noteheads. An inner tie runs between the chords at the height of its note, after the
  dots and before the accidentals.
- A slur end stands over the middle of the outermost notehead on its side, beyond the articulations of the beat. On the
  stem side it stands at the stem tip, beyond a beam or flag.
- One slur connects two chords, whichever of their notes carry it. Slurs with different forced directions stay separate.
- Where a slur meets another slur or a tie at a note, the ends meet with a small gap.
- Ties within a bar have a short minimum length. The bar gets wider for it (`BowEnds.addSpanRods`). It does not get wider
  to keep a tie off the ledger lines: a short tie moves closer to its noteheads instead (`BowEnds.place`).

## How a slur clears obstacles

A slur without an obstacle keeps its default shape. Otherwise it changes as little as possible, in this order
(`BowSolver.solve`):

1. An end lifts for what stands over its own column.
2. The handles of the curve rise, more on the side where the obstacles are, up to a height limit. The ends stay at their
   notes.
3. What is still missing lifts the ends, each up to a limit.
4. Only then both ends lift together, without a limit: clearing the notation wins over staying close to the notes.

Obstacles are the content of the own voice and of the voices inside the curve, all ties and the shorter slurs placed
before. Not obstacles are the own start beat, voices beyond the slur on its side, the tie the slur meets at a shared
note, and for a slur from a grace note the rest of its grace group. Of the end beat only the accidentals count.

Ties do not look for obstacles. They stay clear through their ends and the staff line fit.

## System breaks

Each piece is placed on its own system. A hanging end leans toward the height the slur would have at the next note, within
a limit, so the reader sees where the phrase goes. Ties, and slurs on tablature and numbered staves, stay level. The
horizontal layout ends no partial inside a curve (`curveReach`).

## Differences of the notations

| | Standard | Tablature | Slash | Numbered |
| --- | --- | --- | --- | --- |
| Ties | every note | every note, on the primary staff only | one per beat, first voice | every digit |
| Note slurs, legato | yes | no | no | yes, one per pair of beats |
| Effect slurs | one per chord | one per side of the strings | no | one per target beat |
| Automatic side | rules above | upper half of the strings up, lower half down; several voices: first up, others down | below | above |
| Staff lines | ends and middle keep off | middle keeps off | ignored | both ends at one height |
| Slurs clear | content and curves | curves | – | content and curves |

The primary staff is the first shown one in the order standard notation, tablature, slash, numbered.

## Limits

- Slurs to a rest are drawn only on standard notation, and only for beat legato.
- A bend or whammy bar into a tied note draws the straight lines of `BowKind.BendSlur`, not a tie.
- Slurs do not move notes or make bars wider.

## Change and test

- Prefer reshaping an existing rule over a new special case for one notation, voice, glyph or test.
- `test/rendering/bows/` tests the rules, one file per topic. `test/visualTests/features/TiesAndSlurs.test.ts` has the
  pictures, references in `test-data/visual-tests/ties-and-slurs/`.
- Run them in `packages/alphatab` with `npx vitest run test/rendering/bows test/visualTests/features/TiesAndSlurs.test.ts`.
- A change of a rule moves curves in many other visual tests. Run the whole suite and look at every new picture.
- Update this document when an intended behaviour changes, and the website page when users can see or write something new.
