import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { InstrumentArticulation, TechniqueSymbolPlacement } from '@coderline/alphatab/model/InstrumentArticulation';
import type { Note } from '@coderline/alphatab/model/Note';

/**
 * The default drum kit of alphaTab: the percussion articulations of the Guitar Pro drum kit.
 * @remarks
 * Notes on percussion tracks reference an articulation by {@link Note.percussionArticulation}: an index into
 * the {@link Track.percussionArticulations} of their track or, beyond the articulations of the track, the
 * {@link InstrumentArticulation.id} of an articulation of this kit. {@link getArticulation} resolves both.
 * @public
 * @since 1.10.0
 */
export class PercussionMapper {
    // To update the following generated code, use the GpExporterTest.percussion-articulations unit test
    // which will generate the new code to copy for here.
    // We could also use an NPM script for that but for now this is enough.

    /**
     * The articulations of the default drum kit by their {@link InstrumentArticulation.uniqueId}, in the order
     * of the Guitar Pro drum kit.
     * @remarks
     * The map and its articulations are shared by all scores, treat them as read-only. Tracks register copies of
     * them in {@link Track.percussionArticulations}.
     * @since 1.10.0
     */
    // BEGIN generated articulations
    public static readonly instrumentArticulations: Map<string, InstrumentArticulation> = new Map(
        [
            InstrumentArticulation.create(
                38,
                'Snare',
                'Snare (hit)',
                3,
                38,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                37,
                'Snare',
                'Snare (side stick)',
                3,
                37,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                91,
                'Snare',
                'Snare (rim shot)',
                3,
                38,
                MusicFontSymbol.NoteheadDiamondWhite,
                MusicFontSymbol.NoteheadDiamondWhite,
                MusicFontSymbol.NoteheadDiamondWhite
            ),
            InstrumentArticulation.create(
                42,
                'Charley',
                'Hi-Hat (closed)',
                -1,
                42,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                92,
                'Charley',
                'Hi-Hat (half)',
                -1,
                46,
                MusicFontSymbol.NoteheadCircleSlash,
                MusicFontSymbol.NoteheadCircleSlash,
                MusicFontSymbol.NoteheadCircleSlash
            ),
            InstrumentArticulation.create(
                46,
                'Charley',
                'Hi-Hat (open)',
                -1,
                46,
                MusicFontSymbol.NoteheadCircleX,
                MusicFontSymbol.NoteheadCircleX,
                MusicFontSymbol.NoteheadCircleX
            ),
            InstrumentArticulation.create(
                44,
                'Charley',
                'Pedal Hi-Hat (hit)',
                9,
                44,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                35,
                'Acoustic Kick Drum',
                'Kick (hit)',
                8,
                35,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                36,
                'Kick Drum',
                'Kick (hit)',
                7,
                36,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                50,
                'Tom Very High',
                'High Floor Tom (hit)',
                1,
                50,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                48,
                'Tom High',
                'High Tom (hit)',
                2,
                48,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                47,
                'Tom Medium',
                'Mid Tom (hit)',
                4,
                47,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                45,
                'Tom Low',
                'Low Tom (hit)',
                5,
                45,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                43,
                'Tom Very Low',
                'Very Low Tom (hit)',
                6,
                43,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                93,
                'Ride',
                'Ride (edge)',
                0,
                51,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.PictEdgeOfCymbal,
                TechniqueSymbolPlacement.Above
            ),
            InstrumentArticulation.create(
                51,
                'Ride',
                'Ride (middle)',
                0,
                51,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                53,
                'Ride',
                'Ride (bell)',
                0,
                53,
                MusicFontSymbol.NoteheadDiamondWhite,
                MusicFontSymbol.NoteheadDiamondWhite,
                MusicFontSymbol.NoteheadDiamondWhite
            ),
            InstrumentArticulation.create(
                94,
                'Ride',
                'Ride (choke)',
                0,
                51,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.ArticStaccatoAbove,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                55,
                'Splash',
                'Splash (hit)',
                -2,
                55,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                95,
                'Splash',
                'Splash (choke)',
                -2,
                55,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.ArticStaccatoAbove,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                52,
                'China',
                'China (hit)',
                -3,
                52,
                MusicFontSymbol.NoteheadHeavyXHat,
                MusicFontSymbol.NoteheadHeavyXHat,
                MusicFontSymbol.NoteheadHeavyXHat
            ),
            InstrumentArticulation.create(
                96,
                'China',
                'China (choke)',
                -3,
                52,
                MusicFontSymbol.NoteheadHeavyXHat,
                MusicFontSymbol.NoteheadHeavyXHat,
                MusicFontSymbol.NoteheadHeavyXHat
            ),
            InstrumentArticulation.create(
                49,
                'Crash High',
                'Crash high (hit)',
                -2,
                49,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX
            ),
            InstrumentArticulation.create(
                97,
                'Crash High',
                'Crash high (choke)',
                -2,
                49,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.ArticStaccatoAbove,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                57,
                'Crash Medium',
                'Crash medium (hit)',
                -1,
                57,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX
            ),
            InstrumentArticulation.create(
                98,
                'Crash Medium',
                'Crash medium (choke)',
                -1,
                57,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.NoteheadHeavyX,
                MusicFontSymbol.ArticStaccatoAbove,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                99,
                'Cowbell Low',
                'Cowbell low (hit)',
                1,
                56,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpHalf,
                MusicFontSymbol.NoteheadTriangleUpWhole
            ),
            InstrumentArticulation.create(
                100,
                'Cowbell Low',
                'Cowbell low (tip)',
                1,
                56,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXHalf,
                MusicFontSymbol.NoteheadXWhole
            ),
            InstrumentArticulation.create(
                56,
                'Cowbell Medium',
                'Cowbell medium (hit)',
                0,
                56,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpHalf,
                MusicFontSymbol.NoteheadTriangleUpWhole
            ),
            InstrumentArticulation.create(
                101,
                'Cowbell Medium',
                'Cowbell medium (tip)',
                0,
                56,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXHalf,
                MusicFontSymbol.NoteheadXWhole
            ),
            InstrumentArticulation.create(
                102,
                'Cowbell High',
                'Cowbell high (hit)',
                -1,
                56,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpHalf,
                MusicFontSymbol.NoteheadTriangleUpWhole
            ),
            InstrumentArticulation.create(
                103,
                'Cowbell High',
                'Cowbell high (tip)',
                -1,
                56,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXHalf,
                MusicFontSymbol.NoteheadXWhole
            ),
            InstrumentArticulation.create(
                77,
                'Woodblock Low',
                'Woodblock low (hit)',
                -9,
                77,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack
            ),
            InstrumentArticulation.create(
                76,
                'Woodblock High',
                'Woodblock high (hit)',
                -10,
                76,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack
            ),
            InstrumentArticulation.create(
                60,
                'Bongo High',
                'Bongo High (hit)',
                -4,
                60,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                104,
                'Bongo High',
                'Bongo High (mute)',
                -5,
                60,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.NoteheadParenthesis,
                TechniqueSymbolPlacement.Inside
            ),
            InstrumentArticulation.create(
                105,
                'Bongo High',
                'Bongo High (slap)',
                -6,
                60,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                61,
                'Bongo Low',
                'Bongo Low (hit)',
                -7,
                61,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                106,
                'Bongo Low',
                'Bongo Low (mute)',
                -8,
                61,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.NoteheadParenthesis,
                TechniqueSymbolPlacement.Inside
            ),
            InstrumentArticulation.create(
                107,
                'Bongo Low',
                'Bongo Low (slap)',
                -16,
                61,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                66,
                'Timbale Low',
                'Timbale low (hit)',
                10,
                66,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                65,
                'Timbale High',
                'Timbale high (hit)',
                9,
                65,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                68,
                'Agogo Low',
                'Agogo low (hit)',
                12,
                68,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                67,
                'Agogo High',
                'Agogo high (hit)',
                11,
                67,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                64,
                'Conga Low',
                'Conga low (hit)',
                17,
                64,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                108,
                'Conga Low',
                'Conga low (slap)',
                16,
                64,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                109,
                'Conga Low',
                'Conga low (mute)',
                15,
                64,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.NoteheadParenthesis,
                TechniqueSymbolPlacement.Inside
            ),
            InstrumentArticulation.create(
                63,
                'Conga High',
                'Conga high (hit)',
                14,
                63,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                110,
                'Conga High',
                'Conga high (slap)',
                13,
                63,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                62,
                'Conga High',
                'Conga high (mute)',
                19,
                62,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.NoteheadParenthesis,
                TechniqueSymbolPlacement.Inside
            ),
            InstrumentArticulation.create(
                72,
                'Whistle Low',
                'Whistle low (hit)',
                -11,
                72,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                71,
                'Whistle High',
                'Whistle high (hit)',
                -17,
                71,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                73,
                'Guiro',
                'Guiro (hit)',
                38,
                73,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                74,
                'Guiro',
                'Guiro (scrap-return)',
                37,
                74,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                86,
                'Surdo',
                'Surdo (hit)',
                36,
                86,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                87,
                'Surdo',
                'Surdo (mute)',
                35,
                87,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadParenthesis,
                TechniqueSymbolPlacement.Inside
            ),
            InstrumentArticulation.create(
                54,
                'Tambourine',
                'Tambourine (hit)',
                3,
                54,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack
            ),
            InstrumentArticulation.create(
                111,
                'Tambourine',
                'Tambourine (return)',
                2,
                54,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.StringsUpBow,
                TechniqueSymbolPlacement.Above
            ),
            InstrumentArticulation.create(
                112,
                'Tambourine',
                'Tambourine (roll)',
                1,
                54,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.NoteheadTriangleUpBlack,
                MusicFontSymbol.StringsDownBow,
                TechniqueSymbolPlacement.Above
            ),
            InstrumentArticulation.create(
                113,
                'Tambourine',
                'Tambourine (hand)',
                -7,
                54,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                79,
                'Cuica',
                'Cuica (open)',
                30,
                79,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                78,
                'Cuica',
                'Cuica (mute)',
                29,
                78,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                58,
                'Vibraslap',
                'Vibraslap (hit)',
                28,
                58,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                81,
                'Triangle',
                'Triangle (hit)',
                27,
                81,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                80,
                'Triangle',
                'Triangle (mute)',
                26,
                80,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadParenthesis,
                TechniqueSymbolPlacement.Inside
            ),
            InstrumentArticulation.create(
                114,
                'Grancassa',
                'Grancassa (hit)',
                25,
                43,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                115,
                'Piatti',
                'Piatti (hit)',
                18,
                49,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                116,
                'Piatti',
                'Piatti (hand)',
                24,
                49,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                69,
                'Cabasa',
                'Cabasa (hit)',
                23,
                69,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                117,
                'Cabasa',
                'Cabasa (return)',
                22,
                69,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.StringsUpBow,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                85,
                'Castanets',
                'Castanets (hit)',
                21,
                85,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                75,
                'Claves',
                'Claves (hit)',
                20,
                75,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                70,
                'Left Maraca',
                'Left Maraca (hit)',
                -12,
                70,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                118,
                'Left Maraca',
                'Left Maraca (return)',
                -13,
                70,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.StringsUpBow,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                119,
                'Right Maraca',
                'Right Maraca (hit)',
                -14,
                70,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                120,
                'Right Maraca',
                'Right Maraca (return)',
                -15,
                70,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.StringsUpBow,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                82,
                'Shaker',
                'Shaker (hit)',
                -23,
                82,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                122,
                'Shaker',
                'Shaker (return)',
                -24,
                82,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.StringsUpBow,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                84,
                'Bell Tree',
                'Bell Tree (hit)',
                -18,
                53,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                123,
                'Bell Tree',
                'Bell Tree (return)',
                -19,
                53,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole,
                MusicFontSymbol.StringsUpBow,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                83,
                'Jingle Bell',
                'Jingle Bell (hit)',
                -20,
                53,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                83,
                'Tinkle Bell',
                'Tinkle Bell (hit)',
                -20,
                53,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                124,
                'Golpe',
                'Golpe (thumb)',
                -21,
                62,
                MusicFontSymbol.NoteheadNull,
                MusicFontSymbol.NoteheadNull,
                MusicFontSymbol.NoteheadNull,
                MusicFontSymbol.GuitarGolpe,
                TechniqueSymbolPlacement.Below
            ),
            InstrumentArticulation.create(
                125,
                'Golpe',
                'Golpe (finger)',
                -22,
                62,
                MusicFontSymbol.NoteheadNull,
                MusicFontSymbol.NoteheadNull,
                MusicFontSymbol.NoteheadNull,
                MusicFontSymbol.GuitarGolpe,
                TechniqueSymbolPlacement.Above
            ),
            InstrumentArticulation.create(
                39,
                'Hand Clap',
                'Hand Clap (hit)',
                3,
                39,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                40,
                'Electric Snare',
                'Electric Snare (hit)',
                3,
                40,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                31,
                'Sticks',
                'Snare (side stick)',
                3,
                40,
                MusicFontSymbol.NoteheadSlashedBlack2,
                MusicFontSymbol.NoteheadSlashedBlack2,
                MusicFontSymbol.NoteheadSlashedBlack2
            ),
            InstrumentArticulation.create(
                41,
                'Very Low Floor Tom',
                'Low Floor Tom (hit)',
                5,
                41,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadHalf,
                MusicFontSymbol.NoteheadWhole
            ),
            InstrumentArticulation.create(
                59,
                'Ride Cymbal 2',
                'Ride (edge)',
                2,
                59,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.PictEdgeOfCymbal,
                TechniqueSymbolPlacement.Above
            ),
            InstrumentArticulation.create(
                126,
                'Ride Cymbal 2',
                'Ride (middle)',
                2,
                59,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                127,
                'Ride Cymbal 2',
                'Ride (bell)',
                2,
                59,
                MusicFontSymbol.NoteheadDiamondWhite,
                MusicFontSymbol.NoteheadDiamondWhite,
                MusicFontSymbol.NoteheadDiamondWhite
            ),
            InstrumentArticulation.create(
                29,
                'Ride Cymbal 2',
                'Ride (choke)',
                2,
                59,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.ArticStaccatoAbove,
                TechniqueSymbolPlacement.Outside
            ),
            InstrumentArticulation.create(
                30,
                'Reverse Cymbal',
                'Reverse Cymbal (hit)',
                -3,
                49,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                33,
                'Metronome',
                'Metronome (hit)',
                3,
                37,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack,
                MusicFontSymbol.NoteheadXBlack
            ),
            InstrumentArticulation.create(
                34,
                'Metronome',
                'Metronome (bell)',
                3,
                38,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadBlack
            )
        ].map(articulation => [articulation.uniqueId, articulation])
    );

    private static _instrumentArticulationNames = new Map<string, string>([
        ['Snare (hit)', 'Snare.38'],
        ['Snare (side stick)', 'Snare.37'],
        ['Snare (rim shot)', 'Snare.91'],
        ['Hi-Hat (closed)', 'Charley.42'],
        ['Hi-Hat (half)', 'Charley.92'],
        ['Hi-Hat (open)', 'Charley.46'],
        ['Pedal Hi-Hat (hit)', 'Charley.44'],
        ['Kick (hit)', 'Acoustic Kick Drum.35'],
        ['Kick (hit) 2', 'Kick Drum.36'],
        ['High Floor Tom (hit)', 'Tom Very High.50'],
        ['High Tom (hit)', 'Tom High.48'],
        ['Mid Tom (hit)', 'Tom Medium.47'],
        ['Low Tom (hit)', 'Tom Low.45'],
        ['Very Low Tom (hit)', 'Tom Very Low.43'],
        ['Ride (edge)', 'Ride.93'],
        ['Ride (middle)', 'Ride.51'],
        ['Ride (bell)', 'Ride.53'],
        ['Ride (choke)', 'Ride.94'],
        ['Splash (hit)', 'Splash.55'],
        ['Splash (choke)', 'Splash.95'],
        ['China (hit)', 'China.52'],
        ['China (choke)', 'China.96'],
        ['Crash high (hit)', 'Crash High.49'],
        ['Crash high (choke)', 'Crash High.97'],
        ['Crash medium (hit)', 'Crash Medium.57'],
        ['Crash medium (choke)', 'Crash Medium.98'],
        ['Cowbell low (hit)', 'Cowbell Low.99'],
        ['Cowbell low (tip)', 'Cowbell Low.100'],
        ['Cowbell medium (hit)', 'Cowbell Medium.56'],
        ['Cowbell medium (tip)', 'Cowbell Medium.101'],
        ['Cowbell high (hit)', 'Cowbell High.102'],
        ['Cowbell high (tip)', 'Cowbell High.103'],
        ['Woodblock low (hit)', 'Woodblock Low.77'],
        ['Woodblock high (hit)', 'Woodblock High.76'],
        ['Bongo High (hit)', 'Bongo High.60'],
        ['Bongo High (mute)', 'Bongo High.104'],
        ['Bongo High (slap)', 'Bongo High.105'],
        ['Bongo Low (hit)', 'Bongo Low.61'],
        ['Bongo Low (mute)', 'Bongo Low.106'],
        ['Bongo Low (slap)', 'Bongo Low.107'],
        ['Timbale low (hit)', 'Timbale Low.66'],
        ['Timbale high (hit)', 'Timbale High.65'],
        ['Agogo low (hit)', 'Agogo Low.68'],
        ['Agogo high (hit)', 'Agogo High.67'],
        ['Conga low (hit)', 'Conga Low.64'],
        ['Conga low (slap)', 'Conga Low.108'],
        ['Conga low (mute)', 'Conga Low.109'],
        ['Conga high (hit)', 'Conga High.63'],
        ['Conga high (slap)', 'Conga High.110'],
        ['Conga high (mute)', 'Conga High.62'],
        ['Whistle low (hit)', 'Whistle Low.72'],
        ['Whistle high (hit)', 'Whistle High.71'],
        ['Guiro (hit)', 'Guiro.73'],
        ['Guiro (scrap-return)', 'Guiro.74'],
        ['Surdo (hit)', 'Surdo.86'],
        ['Surdo (mute)', 'Surdo.87'],
        ['Tambourine (hit)', 'Tambourine.54'],
        ['Tambourine (return)', 'Tambourine.111'],
        ['Tambourine (roll)', 'Tambourine.112'],
        ['Tambourine (hand)', 'Tambourine.113'],
        ['Cuica (open)', 'Cuica.79'],
        ['Cuica (mute)', 'Cuica.78'],
        ['Vibraslap (hit)', 'Vibraslap.58'],
        ['Triangle (hit)', 'Triangle.81'],
        ['Triangle (mute)', 'Triangle.80'],
        ['Grancassa (hit)', 'Grancassa.114'],
        ['Piatti (hit)', 'Piatti.115'],
        ['Piatti (hand)', 'Piatti.116'],
        ['Cabasa (hit)', 'Cabasa.69'],
        ['Cabasa (return)', 'Cabasa.117'],
        ['Castanets (hit)', 'Castanets.85'],
        ['Claves (hit)', 'Claves.75'],
        ['Left Maraca (hit)', 'Left Maraca.70'],
        ['Left Maraca (return)', 'Left Maraca.118'],
        ['Right Maraca (hit)', 'Right Maraca.119'],
        ['Right Maraca (return)', 'Right Maraca.120'],
        ['Shaker (hit)', 'Shaker.82'],
        ['Shaker (return)', 'Shaker.122'],
        ['Bell Tree (hit)', 'Bell Tree.84'],
        ['Bell Tree (return)', 'Bell Tree.123'],
        ['Jingle Bell (hit)', 'Jingle Bell.83'],
        ['Tinkle Bell (hit)', 'Tinkle Bell.83'],
        ['Golpe (thumb)', 'Golpe.124'],
        ['Golpe (finger)', 'Golpe.125'],
        ['Hand Clap (hit)', 'Hand Clap.39'],
        ['Electric Snare (hit)', 'Electric Snare.40'],
        ['Snare (side stick) 2', 'Sticks.31'],
        ['Low Floor Tom (hit)', 'Very Low Floor Tom.41'],
        ['Ride (edge) 2', 'Ride Cymbal 2.59'],
        ['Ride (middle) 2', 'Ride Cymbal 2.126'],
        ['Ride (bell) 2', 'Ride Cymbal 2.127'],
        ['Ride (choke) 2', 'Ride Cymbal 2.29'],
        ['Reverse Cymbal (hit)', 'Reverse Cymbal.30'],
        ['Metronome (hit)', 'Metronome.33'],
        ['Metronome (bell)', 'Metronome.34']
    ]);
    // END generated articulations

    private static _gp6ElementAndVariationToArticulation: number[][] = [
        // known GP6 elements and variations, analyzed from a GPX test file
        // with all instruments inside manually aligned with the same names of articulations in GP7
        // [{articulation index}]   // [{element number}] => {element name} ({variation[0]}, {variation[1]}, {variation[2]})
        [35, 35, 35], // [0] => Kick (hit, unused, unused)
        [38, 91, 37], // [1] => Snare (hit, rim shot, side stick)
        [99, 100, 99], // [2] => Cowbell low (hit, tip, unused)
        [56, 100, 56], // [3] => Cowbell medium (hit, tip, unused)
        [102, 103, 102], // [4] => Cowbell high (hit, tip, unused)
        [43, 43, 43], // [5] => Tom very low (hit, unused, unused)
        [45, 45, 45], // [6] => Tom low (hit, unused, unused)
        [47, 47, 47], // [7] => Tom medium (hit, unused, unused)
        [48, 48, 48], // [8] => Tom high (hit, unused, unused)
        [50, 50, 50], // [9] => Tom very high (hit, unused, unused)
        [42, 92, 46], // [10] => Hihat (closed, half, open)
        [44, 44, 44], // [11] => Pedal hihat (hit, unused, unused)
        [57, 98, 57], // [12] => Crash medium (hit, choke, unused)
        [49, 97, 49], // [13] => Crash high (hit, choke, unused)
        [55, 95, 55], // [14] => Splash (hit, choke, unused)
        [51, 93, 127], // [15] => Ride (middle, edge, bell)
        [52, 96, 52] // [16] => China (hit, choke, unused)
    ];

    /**
     * @internal
     */
    public static articulationFromElementVariation(element: number, variation: number): number {
        if (element < PercussionMapper._gp6ElementAndVariationToArticulation.length) {
            if (variation >= PercussionMapper._gp6ElementAndVariationToArticulation[element].length) {
                variation = 0;
            }
            return PercussionMapper._gp6ElementAndVariationToArticulation[element][variation];
        }
        // unknown combination, should not happen, fallback to some default value (Snare hit)
        return 38;
    }

    /**
     * The alphaTex identifier of the articulation of the given note.
     * @internal
     */
    public static getArticulationName(n: Note): string {
        const articulation = PercussionMapper.getArticulation(n);

        // no efficient lookup for now, mainly used by exporter
        if (articulation) {
            const uniqueId = articulation.uniqueId;
            for (const [name, value] of PercussionMapper.instrumentArticulationNames) {
                if (value === uniqueId) {
                    return name;
                }
            }
        } else {
            const uniqueId = `.${n.percussionArticulation}`;
            for (const [name, value] of PercussionMapper.instrumentArticulationNames) {
                if (value.endsWith(uniqueId)) {
                    return name;
                }
            }
        }

        // unknown combination, should not happen, fallback to some default value (Snare hit)
        return 'Snare (hit)';
    }

    /**
     * Gets the articulation a percussion note is played and shown with.
     * @param n The note.
     * @returns The articulation from the track of the note or from the default drum kit, or null if the note
     * references no articulation.
     * @since 1.10.0
     */
    public static getArticulation(n: Note): InstrumentArticulation | null {
        const articulationIndex = n.percussionArticulation;
        if (articulationIndex < 0) {
            return null;
        }

        const trackArticulations = n.beat.voice.bar.staff.track.percussionArticulations;
        if (articulationIndex < trackArticulations.length) {
            return trackArticulations[articulationIndex];
        }

        return PercussionMapper.getArticulationById(articulationIndex);
    }

    private static _instrumentArticulationsById: Map<number, InstrumentArticulation> | undefined;

    private static _initArticulationsById(): Map<number, InstrumentArticulation> {
        let lookup = PercussionMapper._instrumentArticulationsById;
        if (!lookup) {
            lookup = new Map<number, InstrumentArticulation>();
            for (const articulation of PercussionMapper.instrumentArticulations.values()) {
                lookup.set(articulation.id, articulation);
            }
            PercussionMapper._instrumentArticulationsById = lookup;
        }

        return lookup;
    }

    /**
     * @internal
     */
    public static instrumentArticulationIds(): Iterable<number> {
        const lookup = PercussionMapper._initArticulationsById();
        return lookup.keys();
    }

    /**
     * Gets the articulation of the default drum kit with the given {@link InstrumentArticulation.id}.
     * @param id The id of the articulation.
     * @returns The articulation, or null if the default drum kit has none with this id.
     * @since 1.10.0
     */
    public static getArticulationById(id: number): InstrumentArticulation | null {
        const lookup = PercussionMapper._initArticulationsById();
        return lookup.has(id) ? lookup.get(id)! : null;
    }

    /**
     * @internal
     */
    public static getElementAndVariation(n: Note): number[] {
        const articulation = PercussionMapper.getArticulation(n);
        if (!articulation) {
            return [-1, -1];
        }

        // search for the first element/variation combination with the same midi output
        for (let element = 0; element < PercussionMapper._gp6ElementAndVariationToArticulation.length; element++) {
            const variations = PercussionMapper._gp6ElementAndVariationToArticulation[element];
            for (let variation = 0; variation < variations.length; variation++) {
                const gp6Articulation = PercussionMapper.getArticulationById(variations[variation]);
                if (gp6Articulation?.outputMidiNumber === articulation.outputMidiNumber) {
                    return [element, variation];
                }
            }
        }

        return [-1, -1];
    }

    /**
     * The alphaTex identifiers of the articulations, mapped to their {@link InstrumentArticulation.uniqueId}.
     * @internal
     */
    public static readonly instrumentArticulationNames = PercussionMapper._mergeNames([
        new Map<string, string>([
            // these are historical values we supported in the past, but were
            // renamed in Guitar Pro.
            // mostly typos due to typos or clarifications.
            ['Hand (hit)', 'Bongo Low.61'],
            ['Tinkle Bell (hat)', 'Tingle Bell.83'],
            ['Cymbal (hit)', 'Reverse Cymbal.30'],
            ['Snare (side stick) 3', 'Snare.37'],
            ['Snare (hit) 2', 'Snare.38'],
            ['Snare (hit) 3', 'Snare.40'],
            ['Agogo tow (hit)', 'Agogo Low.68'],
            ['Triangle (rnute)', 'Triangle.80'],
            ['Hand (mute)', 'Bongo High.104'],
            ['Hand (slap)', 'Bongo High.105'],
            ['Hand (mute) 2', 'Bongo Low.106'],
            ['Hand (slap) 2', 'Bongo Low.107'],
            ['Piatti (hat)', 'Piatti.115'],
            ['Bell Tee (return)', 'Bell Tree.123']
        ]),
        PercussionMapper._instrumentArticulationNames
    ]);

    private static _mergeNames(maps: Map<string, string>[]) {
        const merged = new Map<string, string>(maps[0]);
        for (let i = 1; i < maps.length; i++) {
            for (const [k, v] of maps[i]) {
                merged.set(k, v);
            }
        }
        return merged;
    }

    private static _articulationsByOutputNumber: Map<number, InstrumentArticulation> | undefined;
    /**
     * @internal
     */
    public static tryMatchKnownArticulation(articulation: InstrumentArticulation): number {
        let articulationsByOutputNumber = PercussionMapper._articulationsByOutputNumber;
        if (!articulationsByOutputNumber) {
            articulationsByOutputNumber = new Map<number, InstrumentArticulation>();
            for (const a of PercussionMapper.instrumentArticulations.values()) {
                // first one wins
                if (!articulationsByOutputNumber.has(a.outputMidiNumber)) {
                    articulationsByOutputNumber.set(a.outputMidiNumber, a);
                }
            }
            PercussionMapper._articulationsByOutputNumber = articulationsByOutputNumber;
        }

        return articulationsByOutputNumber.has(articulation.outputMidiNumber)
            ? articulationsByOutputNumber.get(articulation.outputMidiNumber)!.id
            : Number.NaN;
    }

    private static _instrumentArticulationsByUniqueId: Map<string, InstrumentArticulation> | undefined;
    /**
     * @internal
     */
    public static getInstrumentArticulationByUniqueId(uniqueId: string): InstrumentArticulation | undefined {
        let lookup = PercussionMapper._instrumentArticulationsByUniqueId;
        if (!lookup) {
            lookup = new Map<string, InstrumentArticulation>();
            for (const articulation of PercussionMapper.instrumentArticulations.values()) {
                lookup.set(articulation.uniqueId, articulation);
            }
            PercussionMapper._instrumentArticulationsByUniqueId = lookup;
        }

        return lookup.has(uniqueId) ? lookup.get(uniqueId)! : undefined;
    }
}
