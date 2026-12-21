import { type AudioTrackNoteItem, parseOnly } from 'abcjs';
import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { beforeAll, describe, expect, it } from 'vitest';
import { sheetPlugin } from './sheet';

function render(comment: string) {
  const el = document.createElement('div');
  el.innerHTML = Handlebars.compile(sheetPlugin.config!.ui!)({ ref: { comment } });
  return el.querySelector('.sheet-music') as HTMLElement;
}

function toAbc(text: string): string {
  return Handlebars.compile('{{{toAbc text}}}')({ text });
}

function body(abc: string) {
  return abc.split('\n').filter(l => l && !/^(?![Vw]:)[A-Za-z]:|^%%/.test(l));
}

describe('sheet music', () => {
  beforeAll(() => {
    const script = sheetPlugin.config!.snippet!.match(/<script>([\s\S]*)<\/script>/i)![1];
    new Function('Handlebars', script)(Handlebars);
  });

  it('should pass ABC notation through', () => {
    const abc = 'X:1\nT:Test\nM:3/4\nK:G\nGAB|c2d|]';
    expect(toAbc(abc)).toBe(abc + '\n');
    expect(toAbc('M:6/8\nK:D\nDFA dAF|')).toBe('M:6/8\nK:D\nDFA dAF|\n');
  });

  it('should convert LilyPond with relative octaves, headers and lyrics', () => {
    const abc = toAbc([
      '\\header { title = "Twinkle" composer = "Trad." }',
      "\\relative c' {",
      '  \\clef bass \\time 3/4 \\key g \\major',
      "  g4 g d' | e e d | c, b' a \\bar \"|.\"",
      '}',
      '\\addlyrics { Twin -- kle twin -- kle lit -- tle star }',
    ].join('\n'));
    expect(abc).toContain('T:Twinkle\nC:Trad.\nM:3/4\nL:1/8\nK:G clef=bass\n');
    expect(body(abc)).toEqual([
      'G,2 G,2 D2 | E2 E2 D2 | C,2 B,2 A,2 |]',
      'w:Twin-kle twin-kle lit-tle star',
    ]);
  });

  it('should convert LilyPond durations, accidentals, chords, rests and ties', () => {
    const abc = toAbc("\\relative c'' { \\key d \\minor \\time 3/4 d8. e16 f4 a | <d, f a>2. ~ <d f a>4 r2 | bes'4( a g) | cis,2 r4 }");
    expect(abc).toContain('K:Dm\n');
    expect(body(abc)).toEqual(['d3/2e/ f2 a2 | [dfa]6- | [dfa]2 z4 | (b2 a2 g2) | ^c4 z2 |]']);
  });

  it('should repeat accidentals after a bar line and cancel them in the bar', () => {
    expect(body(toAbc("{ fis'4 f' fis' fis' | fis'1 }"))).toEqual(['^F2 =F2 ^F2 F2 | ^F8 |]']);
  });

  it('should hold lyrics over tied and slurred notes', () => {
    const abc = toAbc("\\relative c' { c4( d) e~ e | f2 g }\n\\addlyrics { Ah __ oh la }");
    expect(body(abc)).toEqual(['(C2 D2) E2- E2 | F4 G4 |]', 'w:Ah _ oh _ la']);
  });

  it('should convert a piano staff with variables', () => {
    const abc = toAbc([
      "upper = \\relative c'' { \\clef treble \\key g \\major \\time 3/4 d4 g,8 a b c | d4 g, g }",
      "lower = \\relative c' { \\clef bass \\key g \\major \\time 3/4 <g b d>2 a4 | b2. }",
      '\\score { \\new PianoStaff << \\new Staff \\upper \\new Staff \\lower >> \\layout { } }',
    ].join('\n'));
    expect(abc).toContain('M:3/4\nL:1/8\n%%staves {1 2}\nK:G\n');
    expect(body(abc)).toEqual([
      'V:1 clef=treble',
      'd2 GA Bc | d2 G2 G2 |]',
      'V:2 clef=bass',
      '[G,B,D]4 A,2 | B,6 |]',
    ]);
  });

  it('should convert LilyPond pickups, tuplets and repeats', () => {
    expect(body(toAbc("\\relative c' { \\time 3/4 \\partial 4 d4 | g2 a4 | \\repeat volta 2 { b2. } }")))
      .toEqual(['D2 | G4 A2 |: B6 :|']);
    expect(body(toAbc("\\relative c' { \\time 2/4 \\tuplet 3/2 { c8 d e } f4 }")))
      .toEqual(['(3:2:3CDE F2 |]']);
  });

  it('should write out volta repeats that do not play twice', () => {
    expect(body(toAbc("\\relative c' { \\repeat volta 3 { c4 d e f } \\alternative { { g1 } { a1 } } }")))
      .toEqual(['C2 D2 E2 F2 | G8 | C2 D2 E2 F2 | G8 | C2 D2 E2 F2 | A8 |]']);
  });

  it('should start every repeated copy with the written duration', () => {
    expect(body(toAbc("\\relative c' { \\repeat unfold 2 { c d8 e f g a b } }")))
      .toEqual(['C2 DE FG AB | C2 DE FG AB |]']);
    expect(body(toAbc("\\relative c' { \\time 2/4 \\repeat volta 3 { c4 d } \\alternative { { e8 f g4 } { a } } }")))
      .toEqual(['C2 D2 | EF G2 | C2 D2 | EF G2 | C2 D2 | A2 |]']);
  });

  it('should convert rest only LilyPond', () => {
    expect(body(toAbc("\\relative c' { r1 R1 }"))).toEqual(['z8 | z8 |]']);
    expect(body(toAbc("\\relative c' { R1*3 c1 }"))).toEqual(['Z3 | C8 |]']);
  });

  it('should keep full bar rests in line with the other staves', () => {
    expect(body(toAbc("\\new PianoStaff << \\new Staff { \\time 3/4 R2. R2.*2 } \\new Staff { \\clef bass \\time 3/4 c2. c2. c2. } >>")))
      .toEqual(['V:1', 'z6 | z6 | z6 |]', 'V:2 clef=bass', 'C,6 | C,6 | C,6 |]']);
  });

  it('should keep the pianissimo treble entry audible over the piano chord after four bars of rests', async () => {
    const el = render([
      "upper = \\fixed c'' { \\clef treble \\time 3/4 \\key d \\major R2. | R2. | R2. | R2. | r4 fis\\pp( a | g fis cis) | a,4\\p b, c }",
      "lower = \\fixed c { \\clef bass \\time 3/4 \\key d \\major " + "g,4 <b d' fis'>2 | ".repeat(7) + '}',
      '\\score { \\new PianoStaff << \\new Staff \\upper \\new Staff \\lower >> }',
    ].join('\n'));
    const tunes = parseOnly(el.dataset['abc']!);
    const tracks = tunes[0].setUpAudio({}).tracks.map(track => track.filter(n => n.cmd === 'note'));
    class Synth {
      init({ options }: { options: { sequenceCallback?: (tracks: AudioTrackNoteItem[][]) => void } }) {
        options.sequenceCallback?.(tracks);
        return { loaded: ['piano'] };
      }
      prime() { return { duration: 20 }; }
      start() {}
      stop() {}
    }
    const abc = { renderAbc: () => tunes, synth: { CreateSynth: Synth, supportsAudio: () => true } };
    const win = {
      addEventListener() {},
      AudioContext: class { resume() {} },
      jasper: { lib: async () => abc },
    };
    const script = sheetPlugin.config!.snippet!.match(/<script>([\s\S]*)<\/script>/i)![1];
    const doc = document.implementation.createHTMLDocument();
    doc.body.append(el);
    new Function('Handlebars', 'window', 'document', script)({ registerHelper() {} }, win, doc);
    await Promise.resolve();
    const note = doc.createElement('span');
    note.className = 'abcjs-note';
    el.querySelector('.sheet-score')!.append(note);
    note.click();
    doc.body.click();
    const [first, second] = tracks[0];
    expect(first).toMatchObject({ pitch: 78, start: 3.25, duration: 0.25 });
    const bass = tracks[1].find(n => n.start === 3)!;
    expect(first.volume).toBeGreaterThan(bass.volume);
    expect(first.volume).toBe(second.volume);
    const chord = tracks[1].filter(n => n.start === first.start);
    expect(chord.map(n => n.pitch)).toEqual([59, 62, 66]);
    expect(chord.every(n => n.volume > bass.volume / 2 && n.volume < first.volume)).toBe(true);
  });

  it('should attach lyrics to a named voice', () => {
    const abc = toAbc([
      "\\new PianoStaff << \\new Staff { \\new Voice = \"upper\" \\relative c'' { c2 d } }",
      "\\new Staff { \\clef bass \\new Voice = \"lower\" \\relative c { c1 } } >>",
      '\\new Lyrics \\lyricsto "upper" { la li }',
    ].join('\n'));
    expect(body(abc)).toEqual(['V:1', 'c4 d4 |]', 'w:la li', 'V:2 clef=bass', 'C,8 |]']);
  });

  it('should fall back to text when repeats expand too far', () => {
    expect(toAbc("\\relative c' { \\repeat unfold 32 { \\repeat unfold 32 { \\repeat unfold 32 { \\repeat unfold 32 { c d } } } } }")).toBe('');
    expect(toAbc("a = { c' d' e' f' }\nb = { \\a \\a \\a \\a \\a \\a \\a \\a }\nc = { \\b \\b \\b \\b \\b \\b \\b \\b }\nd = { \\c \\c \\c \\c \\c \\c \\c \\c }\ne = { \\d \\d \\d \\d \\d \\d \\d \\d }\n{ \\e \\e }")).toBe('');
  });

  it('should only leave room between the tempo and slurs in the first bar', () => {
    expect(body(toAbc("\\relative c' { \\tempo 4 = 120 c4\\< d( e) f\\! | g( a) b c }")))
      .toEqual(['!<(!C2 "^ "(D2 E2) !<)!F2 | (G2 A2) B2 c2 |]']);
    expect(body(toAbc("\\relative c' { \\tempo 4 = 120 \\tuplet 3/2 { c8 d e } f4 g a | b( c) d e }")).join('\n'))
      .not.toContain('"^ "');
    expect(body(toAbc("\\relative c' { c4( d) e f }"))).toEqual(['(C2 D2) E2 F2 |]']);
    expect(body(toAbc("\\tempo 4 = 120 \\repeat volta 2 { c'4( d') e' f' }"))).toEqual(['|: "^ "(C2 D2) E2 F2 :|']);
  });

  it('should convert LilyPond dynamics, hairpins, articulations and ornaments', () => {
    expect(body(toAbc("\\relative c' { c4\\p\\< d-. e-> f\\! | g\\> a\\f b(-. c) | d-- e-^ f-! g\\fermata }")))
      .toEqual(['!<(!!p!C2 .D2 !accent!E2 !<)!F2 | !>(!G2 !>)!!f!A2 (.B2 c2) | !tenuto!d2 !marcato!e2 !wedge!f2 !fermata!g2 |]']);
    expect(body(toAbc("\\relative c' { <c e g>4\\arpeggio\\sustainOn d\\trill\\sustainOff e\\turn f\\mordent }")))
      .toEqual(['!ped!!arpeggio![CEG]2 !ped-up!!trill!D2 !turn!E2 !mordent!F2 |]']);
    expect(body(toAbc("\\relative c' { c4\\<\\! d e f\\> }"))).toEqual(['!<(!!<)!C2 D2 E2 !>(!!>)!F2 |]']);
  });

  it('should convert LilyPond slur directions and phrasing slurs', () => {
    expect(body(toAbc("\\relative c' { \\slurDown c4( d) \\slurUp e\\( f( g) a\\) \\slurNeutral b( c) }")))
      .toEqual(['(C2 D2) (E2 (F2 | G2) A2) (B2 c2) |]']);
  });

  it('should write out chord name repeats like the melody', () => {
    expect(body(toAbc('\\chords { \\repeat unfold 2 { c2 g4 } f1 }')))
      .toEqual(['"C"x4 "G"x2 "C"x2 | x2 "G"x2 "F"x4 | x4 |]']);
    expect(body(toAbc('\\chords { \\repeat volta 3 { c1 } \\alternative { { g1 } { f2 d } } }')))
      .toEqual(['"C"x8 | "G"x8 | "C"x8 | "G"x8 | "C"x8 | "F"x4 "D"x4 |]']);
  });

  it('should keep time signatures in chord names on their own', () => {
    const abc = toAbc('\\chords { \\time 3/4 c2. g2. \\time 2/4 f2 }');
    expect(abc).toContain('M:3/4');
    expect(body(abc)).toEqual(['"C"x6 | "G"x6 | [M:2/4] "F"x4 |]']);
  });

  it('should split chord changes in very short notes', () => {
    expect(body(toAbc("<< \\chords { c128*1/2 g128*1/2 } \\new Staff { c'128 } >>")))
      .toEqual(['"C"C/32-"G"C/32 |]']);
  });

  it('should convert LilyPond ottava brackets', () => {
    expect(body(toAbc("\\relative c'' { \\ottava #1 c4 d \\ottava #0 e f | \\ottava #-1 c,2 d \\ottava #0 }")))
      .toEqual(['!8va(!c2 !8va)!d2 e2 f2 | !8vb(!C4 !8vb)!D4 |]']);
  });

  it('should convert LilyPond chord names to chord symbols', () => {
    expect(body(toAbc([
      "harmonies = \\chordmode { \\partial 4 r4 c2:m7 g4:7 f:maj7/a }",
      "\\score { << \\new ChordNames \\harmonies \\new Staff \\relative c' { \\partial 4 g4 | c2 d4 e } >> }",
    ].join('\n')))).toEqual(['G,2 | "Cm7"C4 "G7"D2 "Fmaj7/A"E2 |]']);
    expect(body(toAbc('\\chords { c1 d:dim a2:aug bes:m7.5- c1:sus4/g }')))
      .toEqual(['"C"x8 | "Ddim"x8 | "Aaug"x4 "Bbm7b5"x4 | "Csus4/G"x8 |]']);
  });

  it('should start chord symbols on time during held notes', () => {
    expect(body(toAbc("<< \\chords { c2 g2 } \\new Staff { c'1 } >>"))).toEqual(['"C"C4-"G"C4 |]']);
    expect(body(toAbc("<< \\chords { r2 g2 } \\new Staff { c'1 | r1 } >>"))).toEqual(['C4-"G"C4 | z8 |]']);
    expect(body(toAbc("<< \\chords { c4. g8 c2 } \\new Staff { c'1 } >>"))).toEqual(['"C"C3-"G"C-"C"C4 |]']);
    expect(body(toAbc("<< \\chords { c2 g2 } \\new Staff { c'1 d'1 } \\addlyrics { Hi there } >>"))).toEqual(['"C"C4-"G"C4 | D8 |]', 'w:Hi _ there']);
    expect(body(toAbc("<< \\chords { c2 g4 f4 } \\new Staff { c'2\\< d'2 } >>"))).toEqual(['"C"!<(!C4 "G"D2-!<)!"F"D2 |]']);
    expect(body(toAbc("<< \\chords { c1 c2 g2 c1 } \\new Staff { R1*3 } >>"))).toEqual(['"C"z8 | "C"z4"G"z4 | "C"z8 |]']);
  });

  it('should read chord names from variables and skip comments and rests', () => {
    expect(body(toAbc('cadence = \\chordmode { c1 g1:7 }\n\\chords { \\cadence }'))).toEqual(['"C"x8 | "G7"x8 |]']);
    expect(body(toAbc('\\chords { c1 %{ d1 e1 %} g1 }'))).toEqual(['"C"x8 | "G"x8 |]']);
    expect(body(toAbc('\\chords { c1 r1 r1 s1 }'))).toEqual(['"C"x8 | "^N.C."x8 | x8 | x8 |]']);
    expect(body(toAbc('\\chords { \\key g \\major \\time 4/4 c1 g1:7 }'))).toEqual(['"C"x8 | "G7"x8 |]']);
    expect(body(toAbc('\\chords { \\set chordChanges=##t c1 \\set chordChanges = ##f g1 \\set chordChanges= ##t c1 }')))
      .toEqual(['"C"x8 | "G"x8 | "C"x8 |]']);
    expect(toAbc('\\chords { c1*1000000000 }')).toBe('');
    expect(toAbc("\\new PianoStaff << \\new Staff { R1*200001 } \\new Staff { c'1 } >>")).toBe('');
  });

  it('should set the LilyPond MIDI instrument for playback', () => {
    expect(body(toAbc([
      '\\new PianoStaff << \\new Staff \\with { midiInstrument = #"cello" } { c\'4 d\' \\set Staff.midiInstrument = "violin" e\' f\' }',
      '\\new Staff { \\set Staff.midiInstrument = #"acoustic guitar (nylon)" c4 d e f } >>',
    ].join('\n')))).toEqual([
      'V:1',
      '[I:MIDI program 42]C2 D2 [I:MIDI program 40] E2 F2 |]',
      'V:2',
      '[I:MIDI program 24]C,2 D,2 E,2 F,2 |]',
    ]);
  });

  it('should convert LilyPond rehearsal marks', () => {
    expect(body(toAbc("\\relative c' { \\mark \\default c1 \\mark \"Fine\" d \\mark \\markup \\musicglyph #\"scripts.segno\" e \\mark \\default f }")))
      .toEqual(['"^A"C8 | "^Fine"D8 | !segno!E8 | "^B"F8 |]']);
  });

  it('should convert a single Jianpu note or rest with a header', () => {
    expect(body(toAbc('1=C 4/4\n1 - - - |'))).toEqual(['C8 |]']);
    expect(body(toAbc('1=C 4/4\n0 - - - |'))).toEqual(['z8 |]']);
    expect(toAbc('1')).toBe('');
    expect(toAbc('0 0')).toBe('');
  });

  it('should convert Jianpu', () => {
    const abc = toAbc('Ode to Joy\n1=D 3/4\n3 3 4 | 5 5 4 | 3. 2_ 1 | 0 1\' 7 | #4 - - | - 5_ 6_ 0 |');
    expect(abc).toContain('T:Ode to Joy\nM:3/4\nL:1/8\nK:D\n');
    expect(body(abc)).toEqual(['F2 F2 G2 | A2 A2 G2 | F3 E D2 | z2 d2 c2 | ^G6- | ^G2 AB z2 |]']);
  });

  it('should add headers to plain notes', () => {
    expect(toAbc('C D E F | G A B c |]')).toBe('X:1\nM:4/4\nL:1/8\nK:C\nC D E F | G A B c |]\n');
    expect(toAbc('T:Scale\nCDEF GABc|]')).toBe('X:1\nT:Scale\nM:4/4\nL:1/8\nK:C\nCDEF GABc|]\n');
  });

  it('should not convert text', () => {
    expect(toAbc('Just some notes about the concert.')).toBe('');
    expect(toAbc('C ' + '|'.repeat(50) + '!')).toBe('');
  });

  it('should keep the text as a fallback until the score renders', () => {
    const el = render('C D E F |\n\nG A B c |]');
    expect(el.dataset['format']).toBe('notes');
    expect(el.dataset['abc']).toBe('X:1\nM:4/4\nL:1/8\nK:C\nC D E F |\nG A B c |]\n');
    expect(el.querySelector('.sheet-score')!.id).toBe(el.id + '-score');
    expect(el.querySelector('.sheet-play')).toBeNull();
    expect(el.querySelector('.sheet-text')!.textContent).toBe('C D E F |\n\nG A B c |]');
  });

  it('should only show text when the format is not recognized', () => {
    const el = render('<b>Not music</b>');
    expect(el.dataset['abc']).toBeUndefined();
    expect(el.querySelector('.sheet-score')).toBeNull();
    expect(el.querySelector('.sheet-text')!.textContent).toBe('<b>Not music</b>');
  });

  it('should render on a single line so Markdown keeps one HTML block', () => {
    const html = Handlebars.compile(sheetPlugin.config!.ui!)({ ref: { comment: "\\relative c' {\n  c4 d e f\n\n  g1\n}" } });
    expect(html).not.toContain('\n');
  });
});
