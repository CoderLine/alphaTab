/**
 * General MIDI program name lookup table and display helper.
 *
 * @internal
 */
export class GmProgramNames {
    /** All 128 General MIDI program names (0-based index). */
    static readonly Names: string[] = [
        // Piano (0–7)
        'Acoustic Grand Piano',
        'Bright Acoustic Piano',
        'Electric Grand Piano',
        'Honky-tonk Piano',
        'Electric Piano 1',
        'Electric Piano 2',
        'Harpsichord',
        'Clavi',
        // Chromatic Perc (8–15)
        'Celesta',
        'Glockenspiel',
        'Music Box',
        'Vibraphone',
        'Marimba',
        'Xylophone',
        'Tubular Bells',
        'Dulcimer',
        // Organ (16–23)
        'Drawbar Organ',
        'Percussive Organ',
        'Rock Organ',
        'Church Organ',
        'Reed Organ',
        'Accordion',
        'Harmonica',
        'Tango Accordion',
        // Guitar (24–31)
        'Acoustic Guitar (nylon)',
        'Acoustic Guitar (steel)',
        'Electric Guitar (jazz)',
        'Electric Guitar (clean)',
        'Electric Guitar (muted)',
        'Overdriven Guitar',
        'Distortion Guitar',
        'Guitar Harmonics',
        // Bass (32–39)
        'Acoustic Bass',
        'Electric Bass (finger)',
        'Electric Bass (pick)',
        'Fretless Bass',
        'Slap Bass 1',
        'Slap Bass 2',
        'Synth Bass 1',
        'Synth Bass 2',
        // Strings (40–47)
        'Violin',
        'Viola',
        'Cello',
        'Contrabass',
        'Tremolo Strings',
        'Pizzicato Strings',
        'Orchestral Harp',
        'Timpani',
        // Ensemble (48–55)
        'String Ensemble 1',
        'String Ensemble 2',
        'Synth Strings 1',
        'Synth Strings 2',
        'Choir Aahs',
        'Voice Oohs',
        'Synth Voice',
        'Orchestra Hit',
        // Brass (56–63)
        'Trumpet',
        'Trombone',
        'Tuba',
        'Muted Trumpet',
        'French Horn',
        'Brass Section',
        'Synth Brass 1',
        'Synth Brass 2',
        // Reed (64–71)
        'Soprano Sax',
        'Alto Sax',
        'Tenor Sax',
        'Baritone Sax',
        'Oboe',
        'English Horn',
        'Bassoon',
        'Clarinet',
        // Pipe (72–79)
        'Piccolo',
        'Flute',
        'Recorder',
        'Pan Flute',
        'Blown Bottle',
        'Shakuhachi',
        'Whistle',
        'Ocarina',
        // Synth Lead (80–87)
        'Lead 1 (square)',
        'Lead 2 (sawtooth)',
        'Lead 3 (calliope)',
        'Lead 4 (chiff)',
        'Lead 5 (charang)',
        'Lead 6 (voice)',
        'Lead 7 (fifths)',
        'Lead 8 (bass + lead)',
        // Synth Pad (88–95)
        'Pad 1 (new age)',
        'Pad 2 (warm)',
        'Pad 3 (polysynth)',
        'Pad 4 (choir)',
        'Pad 5 (bowed)',
        'Pad 6 (metallic)',
        'Pad 7 (halo)',
        'Pad 8 (sweep)',
        // Synth Effects (96–103)
        'FX 1 (rain)',
        'FX 2 (soundtrack)',
        'FX 3 (crystal)',
        'FX 4 (atmosphere)',
        'FX 5 (brightness)',
        'FX 6 (goblins)',
        'FX 7 (echoes)',
        'FX 8 (sci-fi)',
        // Ethnic (104–111)
        'Sitar',
        'Banjo',
        'Shamisen',
        'Koto',
        'Kalimba',
        'Bag Pipe',
        'Fiddle',
        'Shanai',
        // Percussive (112–119)
        'Tinkle Bell',
        'Agogo',
        'Steel Drums',
        'Woodblock',
        'Taiko Drum',
        'Melodic Tom',
        'Synth Drum',
        'Reverse Cymbal',
        // Sound Effects (120–127)
        'Guitar Fret Noise',
        'Breath Noise',
        'Seashore',
        'Bird Tweet',
        'Telephone Ring',
        'Helicopter',
        'Applause',
        'Gunshot'
    ];

    /**
     * Returns the display name for a MIDI channel/program combination.
     * Channel 9 within each port (0-based index 9, 25, 41, ...) is always percussion.
     */
    static get(channel: number, program: number): string {
        if (channel % 16 === 9) {
            return 'Standard Drum Kit';
        }
        if (program < 0 || program >= GmProgramNames.Names.length) {
            return `Program ${program}`;
        }
        return GmProgramNames.Names[program];
    }
}
