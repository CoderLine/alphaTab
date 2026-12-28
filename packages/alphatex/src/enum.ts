/** biome-ignore-all lint/style/useNamingConvention: Quite many mappings in here */

import * as alphaTab from '@coderline/alphatab';
import type { ParameterValueDefinition } from '@coderline/alphatab-alphatex/types';

export const alphaTexMappedEnumLookup = {
    WhammyType: alphaTab.model.WhammyType,
    BendStyle: alphaTab.model.BendStyle,
    GraceType: alphaTab.model.GraceType,
    BeatSize: alphaTab.model.BeatSize,
    StaffRole: alphaTab.model.StaffRole,
    FermataType: alphaTab.model.FermataType,
    AlphaTexAccidentalMode: alphaTab.importer.alphaTex.AlphaTexAccidentalMode,
    AlphaTexVoiceMode: alphaTab.importer.alphaTex.AlphaTexVoiceMode,
    AlphaTexStaffType: alphaTab.importer.alphaTex.AlphaTexStaffType,
    NoteAccidentalMode: alphaTab.model.NoteAccidentalMode,
    BarreShape: alphaTab.model.BarreShape,
    Ottavia: alphaTab.model.Ottavia,
    Rasgueado: alphaTab.model.Rasgueado,
    DynamicValue: alphaTab.model.DynamicValue,
    BracketExtendMode: alphaTab.model.BracketExtendMode,
    TrackNamePolicy: alphaTab.model.TrackNamePolicy,
    TrackNameOrientation: alphaTab.model.TrackNameOrientation,
    TrackNameMode: alphaTab.model.TrackNameMode,
    TuningDisplayMode: alphaTab.model.TuningDisplayMode,
    LyricsPlacement: alphaTab.model.LyricsPlacement,
    FullBarCenteringMode: alphaTab.model.FullBarCenteringMode,
    TextAlign: alphaTab.platform.TextAlign,
    BendType: alphaTab.model.BendType,
    KeySignature: alphaTab.model.KeySignature,
    KeySignatureType: alphaTab.model.KeySignatureType,
    Clef: alphaTab.model.Clef,
    TripletFeel: alphaTab.model.TripletFeel,
    BarLineStyle: alphaTab.model.BarLineStyle,
    SimileMark: alphaTab.model.SimileMark,
    Direction: alphaTab.model.Direction,
    TremoloPickingStyle: alphaTab.model.TremoloPickingStyle,
    BarNumberDisplay: alphaTab.model.BarNumberDisplay,
    StaffPlacement: alphaTab.model.StaffPlacement,
    SystemDisplay: alphaTab.model.SystemDisplay,
    TabRhythmMode: alphaTab.TabRhythmMode,
    NumberedNoteMode: alphaTab.model.NumberedNoteMode,
    BeamDirection: alphaTab.rendering.BeamDirection
};
export type AlphaTexMappedEnumName = keyof typeof alphaTexMappedEnumLookup;

export type AlphaTexMappedEnumMappingEntry =
    | (Pick<ParameterValueDefinition, 'shortDescription' | 'longDescription' | 'snippet'> &
          Partial<ParameterValueDefinition> & {
              aliases?: string[];
              allowNumeric?: boolean;
          })
    | null;

export const alphaTexMappedEnumMapping: {
    [K in AlphaTexMappedEnumName]: Record<keyof (typeof alphaTexMappedEnumLookup)[K], AlphaTexMappedEnumMappingEntry>;
} = {
    WhammyType: {
        None: null,
        Custom: { snippet: 'custom', shortDescription: 'Non standard custom whammys with multiple points' },
        Dive: { snippet: 'dive', shortDescription: 'A gradual change between two points' },
        Dip: { snippet: 'dip', shortDescription: 'A A->B->A whammy pattern.' },
        Hold: { snippet: 'hold', shortDescription: 'Holding whammys (on tied notes).' },
        Predive: { snippet: 'predive', shortDescription: 'Press/pull before playing the note and then kept' },
        PrediveDive: {
            snippet: 'prediveDive',
            shortDescription: 'Whammy bar is pressed/pulled before playing the note and then further pressed/released'
        }
    },
    BendStyle: {
        Default: {
            snippet: 'default',
            shortDescription: '',
            longDescription: 'No additional text is shown, the offsets and values are respected as specified.'
        },
        Gradual: {
            snippet: 'gradual',
            shortDescription: '',
            longDescription:
                'Will show an additional "grad." on the line. The audio is generated according to the type spread evenly across the play duration.'
        },
        Fast: {
            snippet: 'fast',
            shortDescription: '',
            longDescription:
                'No additional text is shown. The audio is generated according to the type spread evenly across the fixed duration set via settings.player.songBookBendDuration.'
        }
    },
    GraceType: {
        None: null,
        OnBeat: {
            snippet: 'onBeat',
            shortDescription: 'On-Beat',
            longDescription:
                'An On-Beat grace note where this beat will start at the play time of the next beat and steal its play time from the next beat.',
            aliases: ['ob']
        },
        BeforeBeat: {
            snippet: 'beforeBeat',
            shortDescription: 'Before-Beat',
            longDescription:
                'A Before-Beat grace note where this beat will start before the next beat and steal its play time from the previous beat.',

            aliases: ['bb']
        },
        BendGrace: {
            snippet: 'bendGrace',
            shortDescription: 'Bend',
            longDescription:
                "A bend grace note, a mechanism used in alphaTab for the 'songbook style' bends notes. You will likely not apply this type manually.",
            aliases: ['b']
        }
    },
    BeatSize: {
        Auto: null,
        Full: { snippet: 'full', shortDescription: 'Full size, also for grace beats' },
        Cue: { snippet: 'cue', shortDescription: 'Cue size, also for non-grace beats' }
    },
    StaffRole: {
        Regular: { snippet: 'regular', shortDescription: 'A normal staff which is played' },
        Alternate: {
            snippet: 'alternate',
            shortDescription: 'The music of the staff before, displayed differently, not played'
        },
        Cue: { snippet: 'cue', shortDescription: 'Music from another part, not played' },
        Ossia: {
            snippet: 'ossia',
            shortDescription: 'Music which can be played instead of the regular staff, not played'
        },
        Editorial: { snippet: 'editorial', shortDescription: 'Alternatives from an editor, not played' }
    },
    FermataType: {
        Short: { snippet: 'short', shortDescription: '' },
        Medium: { snippet: 'medium', shortDescription: '' },
        Long: { snippet: 'long', shortDescription: '' }
    },
    AlphaTexAccidentalMode: {
        Auto: { snippet: 'auto', shortDescription: 'Automatic (Based on Pitch)' },
        Explicit: { snippet: 'explicit', shortDescription: 'Explicit (as Written)' }
    },
    AlphaTexVoiceMode: {
        StaffWise: {
            snippet: 'staffWise',
            shortDescription: 'Staff-Wise voices',
            longDescription: 'A new voice resets to bar 1 from where the notation of a new voice can be added.'
        },
        BarWise: {
            snippet: 'barWise',
            shortDescription: 'Bar-Wise voices',
            longDescription: 'A new voice adds a new voice to the current bar only.'
        }
    },
    AlphaTexStaffType: {
        Score: { snippet: 'score', shortDescription: 'Standard notation' },
        Tabs: { snippet: 'tabs', shortDescription: 'Guitar tablature' },
        Slash: { snippet: 'slash', shortDescription: 'Slash notation' },
        Numbered: { snippet: 'numbered', shortDescription: 'Numbered notation (Jianpu)' }
    },
    NoteAccidentalMode: {
        Default: { snippet: 'default', shortDescription: 'Auto-detect the accidentals', aliases: ['d'] },
        ForceNone: { snippet: 'forceNone', shortDescription: 'Force no accidentals', aliases: ['-'] },
        ForceNatural: { snippet: 'forceNatural', shortDescription: 'Force a naturalize accidental', aliases: ['n'] },
        ForceSharp: { snippet: 'forceSharp', shortDescription: 'Force a sharp accidental', aliases: ['#'] },
        ForceDoubleSharp: {
            snippet: 'forceDoubleSharp',
            shortDescription: 'Force a double-sharp accidental',
            aliases: ['##', 'x']
        },
        ForceFlat: { snippet: 'forceFlat', shortDescription: 'Force a flat accidental', aliases: ['b'] },
        ForceDoubleFlat: {
            snippet: 'forceDoubleFlat',
            shortDescription: 'Force a double flat accidental',
            aliases: ['bb']
        }
    },
    BarreShape: {
        None: null,
        Full: { snippet: 'full', shortDescription: '' },
        Half: { snippet: 'half', shortDescription: '' }
    },
    Ottavia: {
        _15ma: { snippet: '15ma', shortDescription: 'Quindicesima (+2 octaves)', aliases: ['15ma'] },
        _8va: { snippet: '8va', shortDescription: 'Ottava (+1 octave)', aliases: ['8va'] },
        Regular: { snippet: 'regular', shortDescription: 'Regular' },
        _8vb: { snippet: '8vb', shortDescription: 'Ottava Bassa (-1 octave)', aliases: ['8vb'] },
        _15mb: { snippet: '15mb', shortDescription: 'Quindicesima bassa (-2 octaves)', aliases: ['15mb'] }
    },
    Rasgueado: {
        None: null,
        Ii: { snippet: 'ii', shortDescription: 'ii' },
        Mi: { snippet: 'mi', shortDescription: 'mi' },
        MiiTriplet: { snippet: 'miiTriplet', shortDescription: 'mii (triplet)' },
        MiiAnapaest: { snippet: 'miiAnapaest', shortDescription: 'mii (anapaest)' },
        PmpTriplet: { snippet: 'pmpTriplet', shortDescription: 'pmp (triplet)' },
        PmpAnapaest: { snippet: 'pmpAnapaest', shortDescription: 'pmp (anapaest)' },
        PeiTriplet: { snippet: 'peiTriplet', shortDescription: 'pei (triplet)' },
        PeiAnapaest: { snippet: 'peiAnapaest', shortDescription: 'pei (anapaest)' },
        PaiTriplet: { snippet: 'paiTriplet', shortDescription: 'pai (triplet)' },
        PaiAnapaest: { snippet: 'paiAnapaest', shortDescription: 'pai (anapaest)' },
        AmiTriplet: { snippet: 'amiTriplet', shortDescription: 'ami (triplet)' },
        AmiAnapaest: { snippet: 'amiAnapaest', shortDescription: 'ami (anapaest)' },
        Ppp: { snippet: 'ppp', shortDescription: 'ppp' },
        Amii: { snippet: 'amii', shortDescription: 'amii' },
        Amip: { snippet: 'amip', shortDescription: 'amip' },
        Eami: { snippet: 'eami', shortDescription: 'eami' },
        Eamii: { snippet: 'eamii', shortDescription: 'eamii' },
        Peami: { snippet: 'peami', shortDescription: 'peami' }
    },
    DynamicValue: {
        PPP: { snippet: 'ppp', shortDescription: '' },
        PP: { snippet: 'pp', shortDescription: '' },
        P: { snippet: 'p', shortDescription: '' },
        MP: { snippet: 'mp', shortDescription: '' },
        MF: { snippet: 'mf', shortDescription: '' },
        F: { snippet: 'f', shortDescription: '' },
        FF: { snippet: 'ff', shortDescription: '' },
        FFF: { snippet: 'fff', shortDescription: '' },
        PPPP: { snippet: 'pppp', shortDescription: '' },
        PPPPP: { snippet: 'ppppp', shortDescription: '' },
        PPPPPP: { snippet: 'pppppp', shortDescription: '' },
        FFFF: { snippet: 'ffff', shortDescription: '' },
        FFFFF: { snippet: 'fffff', shortDescription: '' },
        FFFFFF: { snippet: 'ffffff', shortDescription: '' },
        SF: { snippet: 'sf', shortDescription: '' },
        SFP: { snippet: 'sfp', shortDescription: '' },
        SFPP: { snippet: 'sfpp', shortDescription: '' },
        FP: { snippet: 'fp', shortDescription: '' },
        RF: { snippet: 'rf', shortDescription: '' },
        RFZ: { snippet: 'rfz', shortDescription: '' },
        SFZ: { snippet: 'sfz', shortDescription: '' },
        SFFZ: { snippet: 'sffz', shortDescription: '' },
        FZ: { snippet: 'fz', shortDescription: '' },
        N: { snippet: 'n', shortDescription: '' },
        PF: { snippet: 'pf', shortDescription: '' },
        SFZP: { snippet: 'sfzp', shortDescription: '' }
    },
    BracketExtendMode: {
        NoBrackets: {
            snippet: 'noBrackets',
            shortDescription: 'No brackets',
            longDescription: 'No brackets will be draw at all.'
        },
        GroupStaves: {
            snippet: 'groupStaves',
            shortDescription: 'Group staves of same track',
            longDescription:
                'The staves of the same track will be grouped together. If there are multiple "standard notation" staves a brace will be drawn, otherwise a bracket.'
        },
        GroupSimilarInstruments: {
            snippet: 'groupSimilarInstruments',
            shortDescription: 'Group similar instruments',
            longDescription:
                'Multiple tracks of the same instrument will be grouped together. No grouping happens if the staves of an instrument require a brace.'
        }
    },
    TrackNamePolicy: {
        Hidden: { snippet: 'hidden', shortDescription: 'Track names are hidden everywhere.' },
        FirstSystem: { snippet: 'firstSystem', shortDescription: 'Track names are displayed on the first system.' },
        AllSystems: { snippet: 'allSystems', shortDescription: 'Track names are displayed on all systems.' }
    },
    TrackNameOrientation: {
        Horizontal: { snippet: 'horizontal', shortDescription: 'Text is shown horizontally (left-to-right).' },
        Vertical: { snippet: 'vertical', shortDescription: 'Vertically rotated (bottom-to-top).' }
    },
    TrackNameMode: {
        FullName: { snippet: 'fullName', shortDescription: 'Short track names (abbreviations) are displayed.' },
        ShortName: { snippet: 'shortName', shortDescription: 'Full track names are displayed.' }
    },
    TuningDisplayMode: {
        Score: { snippet: 'score', shortDescription: 'Display tuning information above the score.' },
        Staff: { snippet: 'staff', shortDescription: 'Display tuning note names beside tab staff lines.' }
    },
    LyricsPlacement: {
        Below: { snippet: 'below', shortDescription: 'Display lyrics below the standard notation staff.' },
        Above: { snippet: 'above', shortDescription: 'Display lyrics above the standard notation staff.' },
        Hidden: { snippet: 'hidden', shortDescription: 'Do not display lyrics.' }
    },
    FullBarCenteringMode: {
        None: { snippet: 'none', shortDescription: 'Place all notes and rests at the start of the bar.' },
        Rests: { snippet: 'rests', shortDescription: 'Center bar rests, place notes at the start of the bar.' },
        NotesAndRests: {
            snippet: 'notesAndRests',
            shortDescription:
                'Center bar rests, and full-bar notes and rests when every voice and staff holds a single beat filling the bar.'
        }
    },
    TextAlign: {
        Left: {
            snippet: 'left',
            shortDescription: 'Left-align the text'
        },
        Center: {
            snippet: 'center',
            shortDescription: 'Center-align the text'
        },
        Right: {
            snippet: 'right',
            shortDescription: 'Right-align the text'
        }
    },
    BendType: {
        None: null,
        Custom: { snippet: 'custom', shortDescription: 'A non-standard custom bends with multiple points' },
        Bend: { snippet: 'bend', shortDescription: 'A simple bend up to a higher note' },
        Release: { snippet: 'release', shortDescription: 'A release of bends down to a lower note' },
        BendRelease: { snippet: 'bendRelease', shortDescription: 'A bend directly followed by a release' },
        Hold: { snippet: 'hold', shortDescription: 'A bend which is held from the previous note' },
        Prebend: { snippet: 'prebend', shortDescription: 'A bend applied before the note is played' },
        PrebendBend: { snippet: 'prebendBend', shortDescription: 'A pre-bend followed by a bend' },
        PrebendRelease: { snippet: 'prebendRelease', shortDescription: 'A pre-bend followed by a release' }
    },
    KeySignature: {
        Cb: { snippet: 'cb', shortDescription: '', aliases: ['cbmajor', 'abminor'] },
        Gb: { snippet: 'gb', shortDescription: '', aliases: ['gbmajor', 'ebminor'] },
        Db: { snippet: 'db', shortDescription: '', aliases: ['dbmajor', 'bbminor'] },
        Ab: { snippet: 'ab', shortDescription: '', aliases: ['abmajor', 'fminor'] },
        Eb: { snippet: 'eb', shortDescription: '', aliases: ['ebmajor', 'cminor'] },
        Bb: { snippet: 'bb', shortDescription: '', aliases: ['bbmajor', 'gminor'] },
        F: { snippet: 'f', shortDescription: '', aliases: ['fmajor', 'dminor'] },
        C: { snippet: 'c', shortDescription: '', aliases: ['cmajor', 'aminor'] },
        G: { snippet: 'g', shortDescription: '', aliases: ['gmajor', 'eminor'] },
        D: { snippet: 'd', shortDescription: '', aliases: ['dmajor', 'bminor'] },
        A: { snippet: 'a', shortDescription: '', aliases: ['amajor', 'f#minor'] },
        E: { snippet: 'e', shortDescription: '', aliases: ['emajor', 'c#minor'] },
        B: { snippet: 'b', shortDescription: '', aliases: ['bmajor', 'g#minor'] },
        FSharp: { snippet: 'f#', shortDescription: '', aliases: ['f#major', 'd#minor', 'f#'] },
        CSharp: { snippet: 'c#', shortDescription: '', aliases: ['c#major', 'a#minor', 'c#'] }
    },
    KeySignatureType: {
        Major: {
            snippet: 'major',
            shortDescription: '',
            aliases: [
                'cb',
                'cbmajor',

                'gb',
                'gbmajor',

                'db',
                'dbmajor',

                'ab',
                'abmajor',

                'eb',
                'ebmajor',

                'bb',
                'bbmajor',

                'f',
                'fmajor',

                'c',
                'cmajor',

                'g',
                'gmajor',

                'd',
                'dmajor',

                'a',
                'amajor',

                'e',
                'emajor',

                'b',
                'bmajor',

                'f#',
                'f#major',

                'c#',
                'c#major'
            ]
        },
        Minor: {
            snippet: 'minor',
            shortDescription: '',
            aliases: [
                'abminor',
                'ebminor',
                'bbminor',
                'fminor',
                'cminor',
                'gminor',
                'dminor',
                'aminor',
                'eminor',
                'bminor',
                'f#minor',
                'c#minor',
                'g#minor',
                'd#minor',
                'a#minor'
            ]
        }
    },
    Clef: {
        Neutral: { snippet: 'neutral', shortDescription: '', aliases: ['n'], allowNumeric: true },
        C3: { snippet: 'c3', shortDescription: '', aliases: ['alto'], allowNumeric: true },
        C4: { snippet: 'c4', shortDescription: '', aliases: ['tenor'], allowNumeric: true },
        F4: { snippet: 'f4', shortDescription: '', aliases: ['bass'], allowNumeric: true },
        G2: { snippet: 'g2', shortDescription: '', aliases: ['treble'], allowNumeric: true }
    },
    TripletFeel: {
        NoTripletFeel: {
            snippet: 'none',
            shortDescription: 'No triplet feel',
            aliases: ['none', 'no', 'noTripletFeel'],
            allowNumeric: true
        },
        Triplet16th: {
            snippet: 'triplet16th',
            shortDescription: 'Triplet 16th',
            aliases: ['t16', 'triplet-16th'],
            allowNumeric: true
        },
        Triplet8th: {
            snippet: 'triplet8th',
            shortDescription: 'Triplet 8th',
            aliases: ['t8', 'triplet-8th'],
            allowNumeric: true
        },
        Dotted16th: {
            snippet: 'dotted16th',
            shortDescription: 'Dotted 16th',
            aliases: ['d16', 'dotted-16th'],
            allowNumeric: true
        },
        Dotted8th: {
            snippet: 'dotted8th',
            shortDescription: 'Dotted 8th',
            aliases: ['d8', 'dotted-8th'],
            allowNumeric: true
        },
        Scottish16th: {
            snippet: 'scottish16th',
            shortDescription: 'Scottish 16th',
            aliases: ['s16', 'scottish-16th'],
            allowNumeric: true
        },
        Scottish8th: {
            snippet: 'scottish8th',
            shortDescription: 'Scottish 8th',
            aliases: ['s8', 'scottish-8th'],
            allowNumeric: true
        }
    },
    BarLineStyle: {
        Automatic: { snippet: 'automatic', shortDescription: 'Auto detect line to show' },
        Dashed: { snippet: 'dashed', shortDescription: '' },
        Dotted: { snippet: 'dotted', shortDescription: '' },
        Heavy: { snippet: 'heavy', shortDescription: '' },
        HeavyHeavy: { snippet: 'heavyHeavy', shortDescription: '' },
        HeavyLight: { snippet: 'heavyLight', shortDescription: '' },
        LightHeavy: { snippet: 'lightHeavy', shortDescription: '' },
        LightLight: { snippet: 'lightLight', shortDescription: '' },
        None: { snippet: 'none', shortDescription: '' },
        Regular: { snippet: 'regular', shortDescription: '' },
        Short: { snippet: 'short', shortDescription: '' },
        Tick: { snippet: 'tick', shortDescription: '' }
    },
    SimileMark: {
        None: {
            snippet: 'none',
            shortDescription: 'No simile mark is applied',
            deprecated: 'Do not apply a `\\simile` if there is none.'
        },
        Simple: { snippet: 'simple', shortDescription: 'A simple simile mark. The previous bar is repeated.' },
        FirstOfDouble: {
            snippet: 'firstOfDouble',
            shortDescription: 'A double simile mark. This value is assigned to the first bar of the 2 repeat bars.'
        },
        SecondOfDouble: {
            snippet: 'secondOfDouble',
            shortDescription: 'A double simile mark. This value is assigned to the second bar of the 2 repeat bars.'
        }
    },
    Direction: {
        TargetFine: { snippet: 'fine', shortDescription: 'Fine (Target)' },
        TargetSegno: { snippet: 'segno', shortDescription: 'Segno (Target)' },
        TargetSegnoSegno: { snippet: 'segnoSegno', shortDescription: 'SegnoSegno (Target)' },
        TargetCoda: { snippet: 'coda', shortDescription: 'Coda (Target)' },
        TargetDoubleCoda: { snippet: 'doubleCoda', shortDescription: 'DoubleCoda (Target)' },
        JumpDaCapo: { snippet: 'daCapo', shortDescription: 'DaCapo (Jump)' },
        JumpDaCapoAlCoda: { snippet: 'daCapoAlCoda', shortDescription: 'DaCapoAlCoda (Jump)' },
        JumpDaCapoAlDoubleCoda: { snippet: 'daCapoAlDoubleCoda', shortDescription: 'DaCapoAlDoubleCoda (Jump)' },
        JumpDaCapoAlFine: { snippet: 'daCapoAlFine', shortDescription: 'DaCapoAlFine (Jump)' },
        JumpDalSegno: { snippet: 'dalSegno', shortDescription: 'DalSegno (Jump)' },
        JumpDalSegnoAlCoda: { snippet: 'dalSegnoAlCoda', shortDescription: 'DalSegnoAlCoda (Jump)' },
        JumpDalSegnoAlDoubleCoda: { snippet: 'dalSegnoAlDoubleCoda', shortDescription: 'DalSegnoAlDoubleCoda (Jump)' },
        JumpDalSegnoAlFine: { snippet: 'dalSegnoAlFine', shortDescription: 'DalSegnoAlFine (Jump)' },
        JumpDalSegnoSegno: { snippet: 'dalSegnoSegno', shortDescription: 'DalSegnoSegno (Jump)' },
        JumpDalSegnoSegnoAlCoda: { snippet: 'dalSegnoSegnoAlCoda', shortDescription: 'DalSegnoSegnoAlCoda (Jump)' },
        JumpDalSegnoSegnoAlDoubleCoda: {
            snippet: 'dalSegnoSegnoAlDoubleCoda',
            shortDescription: 'DalSegnoSegnoAlDoubleCoda (Jump)'
        },
        JumpDalSegnoSegnoAlFine: { snippet: 'dalSegnoSegnoAlFine', shortDescription: 'DalSegnoSegnoAlFine (Jump)' },
        JumpDaCoda: { snippet: 'daCoda', shortDescription: 'DaCoda (Jump)' },
        JumpDaDoubleCoda: { snippet: 'daDoubleCoda', shortDescription: 'DaDoubleCoda (Jump)' }
    },
    TremoloPickingStyle: {
        Default: { snippet: 'default', shortDescription: 'Default tremolo' },
        BuzzRoll: { snippet: 'buzzRoll', shortDescription: 'Buzz roll tremolo' }
    },
    BarNumberDisplay: {
        AllBars: { snippet: 'allBars', shortDescription: 'All bars' },
        FirstOfSystem: { snippet: 'firstOfSystem', shortDescription: 'First bar of every system' },
        Hide: { snippet: 'hide', shortDescription: 'Hide' }
    },
    StaffPlacement: {
        AllStaves: { snippet: 'allStaves', shortDescription: 'All staves' },
        Primary: { snippet: 'primary', shortDescription: 'Only the primary (topmost) staff' }
    },
    SystemDisplay: {
        AllSystems: { snippet: 'allSystems', shortDescription: 'All systems' },
        FirstSystemOnly: { snippet: 'firstSystemOnly', shortDescription: 'Only the first system' }
    },
    TabRhythmMode: {
        Hidden: { snippet: 'hidden', shortDescription: 'Hidden' },
        ShowWithBeams: { snippet: 'showWithBeams', shortDescription: 'Individual beams per beat' },
        ShowWithBars: { snippet: 'showWithBars', shortDescription: 'Connected bars like standard notation' },
        Automatic: { snippet: 'automatic', shortDescription: 'Shown if no standard notation is shown' }
    },
    NumberedNoteMode: {
        AllNotes: {
            snippet: 'allNotes',
            shortDescription: 'Every voice on its own row, chords as stacked numbers'
        },
        SingleNote: {
            snippet: 'singleNote',
            shortDescription: 'Only the first voice, one number per beat showing the highest note'
        }
    },
    BeamDirection: {
        Up: { snippet: 'up', shortDescription: 'Above the notes' },
        Down: { snippet: 'down', shortDescription: 'Below the notes' }
    }
};

export function enumParameter<TType extends AlphaTexMappedEnumName>(type: TType) {
    const mapping = alphaTexMappedEnumMapping[type] as Record<string, AlphaTexMappedEnumMappingEntry>;
    const allowNumeric = Object.values(mapping).some(v => v?.allowNumeric);
    return {
        type: allowNumeric
            ? [alphaTab.importer.alphaTex.AlphaTexNodeType.Ident, alphaTab.importer.alphaTex.AlphaTexNodeType.Number]
            : alphaTab.importer.alphaTex.AlphaTexNodeType.Ident,
        allowAllStringTypes: true,
        values: [
            ...Object.values(mapping)
                .filter(f => f !== null)
                .map(
                    val =>
                        ({
                            name: val.snippet,
                            snippet: val.snippet,
                            shortDescription: val.shortDescription,
                            deprecated: val.deprecated,
                            longDescription: val.longDescription,
                            skip: val.skip
                        }) satisfies ParameterValueDefinition
                ),
            ...Object.values(mapping)
                .filter(f => f !== null && f.aliases)
                .flatMap(val =>
                    val!.aliases!.map(
                        a =>
                            ({
                                name: a,
                                snippet: a,
                                shortDescription: val!.shortDescription,
                                deprecated: val!.deprecated,
                                longDescription: val!.longDescription,
                                skip: val!.skip
                            }) satisfies ParameterValueDefinition
                    )
                )
        ]
    };
}
