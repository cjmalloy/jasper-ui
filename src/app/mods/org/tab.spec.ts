import * as Handlebars from 'handlebars/dist/cjs/handlebars';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { tabPlugin } from './tab';

function render(comment: string) {
  const el = document.createElement('div');
  el.innerHTML = Handlebars.compile(tabPlugin.config!.ui!)({ ref: { comment } });
  return el;
}

function lines(el: Element) {
  return [...el.querySelectorAll(':scope > .tab-line')].map(l => l.textContent);
}

describe('guitar tab', () => {
  beforeAll(() => {
    const script = tabPlugin.config!.snippet!.match(/<script>([\s\S]*)<\/script>/i)![1];
    new Function('Handlebars', script)(Handlebars);
  });

  it('should split a staff into bars with chords and lyrics aligned', () => {
    const el = render([
      '  Am          C',
      'e|-0-----0---|-0-----0---||',
      'B|---1-----1-|---1-----1-||',
      'G|-----2-----|-----0-----||',
      'D|-----------|-----------||',
      'A|-0---------|-3---------||',
      'E|-----------|-----------||',
      '  hel- lo      world',
    ].join('\n'));
    const system = el.querySelector('.tab-system')!;
    const bars = [...system.querySelectorAll('.tab-bar')];
    expect(bars.length).toBe(2);
    expect(lines(bars[0])).toEqual(['Am', '-0-----0---|', '---1-----1-|', '-----2-----|', '-----------|', '-0---------|', '-----------|', 'hel- lo']);
    expect(lines(bars[1])).toEqual(['C', '-0-----0---||', '---1-----1-||', '-----0-----||', '-----------||', '-3---------||', '-----------||', ' world']);
    expect((bars[0] as HTMLElement).style.width).toBe('12ch');
    const stacks = [...system.querySelectorAll('.tab-labels .tab-stack')];
    expect(stacks.length).toBe(2);
    expect(lines(stacks[1])).toEqual(['', 'e|', 'B|', 'G|', 'D|', 'A|', 'E|', '']);
  });

  it('should support any number of strings', () => {
    const el = render([
      'G|-------|-------|',
      'D|-------|-------|',
      'A|-------|-3-----|',
      'E|-0-3-5-|-------|',
    ].join('\n'));
    const bars = el.querySelectorAll('.tab-bar');
    expect(bars.length).toBe(2);
    expect(lines(bars[0]).length).toBe(4);
    expect(bars[0].querySelectorAll('.string').length).toBe(4);
  });

  it('should keep annotations that cross a bar in the bar where they start', () => {
    const el = render([
      '      Cmaj7',
      'e|-0-----|-0-----|',
      'B|-1-----|-1-----|',
    ].join('\n'));
    const bars = el.querySelectorAll('.tab-bar');
    expect(lines(bars[0])[0]).toBe('    Cmaj7');
    expect(lines(bars[1])[0]).toBe('');
  });

  it('should render headers and chords with lyrics outside a staff', () => {
    const el = render('[Intro]\nG|---|---|\nD|-2-|---|\n\nAm   C\nsome lyrics');
    const texts = el.querySelectorAll('.tab-text');
    expect(texts.length).toBe(1);
    expect(texts[0].querySelector('.header')!.textContent).toBe('[Intro]');
    expect(el.querySelectorAll('.tab-system').length).toBe(1);
    const chunks = [...el.querySelectorAll('.tab-chords .tab-chunk')];
    expect(chunks.map(c => lines(c))).toEqual([['Am   ', 'some '], ['C', 'lyrics']]);
  });

  it('should keep chords over the middle of a word together', () => {
    const el = render('     G\nholiday now');
    const chunks = [...el.querySelectorAll('.tab-chunk')];
    expect(chunks.map(c => lines(c))).toEqual([['     G', 'holiday '], ['', 'now']]);
  });

  it('should render chord progressions and fingering legends', () => {
    const el = render('Am:  x02210\nE7   020100\n\n[Solo]\nEm  Am  D  G');
    const legends = [...el.querySelectorAll('.legend')];
    expect(legends.map(l => l.querySelector('.chord')!.textContent)).toEqual(['Am', 'E7']);
    expect(el.querySelector('.header')!.textContent).toBe('[Solo]');
    const chunks = [...el.querySelectorAll('.tab-chords .tab-chunk')];
    expect(chunks.map(c => lines(c))).toEqual([['Em  '], ['Am  '], ['D  '], ['G']]);
  });

  it('should rejoin chords and lyrics wrapped by copy and paste', () => {
    const el = render([
      'Em                 G                    ',
      '            D',
      "I'd like to get to know you a little ",
      'better babe',
    ].join('\n'));
    const block = el.querySelector('.tab-chords')!;
    const chord = [...block.querySelectorAll('.chord')].map(l => l.textContent).join('');
    const text = [...block.querySelectorAll('.text')].map(l => l.textContent).join('');
    expect(chord.trimEnd()).toBe('Em                 G' + ' '.repeat(32) + 'D');
    expect(text).toBe("I'd like to get to know you a little better babe");
  });

  it('should rejoin a wrapped staff onto its labels', () => {
    const el = render([
      '      G',
      'e|----3-----16p14-1',
      'B|----3------------',
      '   Bm',
      '4h16--2--|',
      '---------|',
    ].join('\n'));
    expect(el.querySelectorAll('.tab-system').length).toBe(1);
    const bar = el.querySelector('.tab-bar')!;
    expect(lines(bar)).toEqual(['    G               Bm', '----3-----16p14-14h16--2--|', '----3---------------------|']);
  });

  it('should split long bars where every string is empty', () => {
    const el = render([
      'e|' + '-0-2-3-'.repeat(8) + '|',
      'B|' + '-------'.repeat(8) + '|',
    ].join('\n'));
    const bars = [...el.querySelectorAll('.tab-bar')];
    expect(bars.length).toBeGreaterThan(1);
    expect(bars.map(b => lines(b)[0]).join('')).toBe('-0-2-3-'.repeat(8) + '|');
    for (const b of bars) expect(lines(b)[0]![0]).toBe('-');
    expect(el.querySelectorAll('.tab-stack').length).toBe(bars.length);
  });

  it('should keep labels before an opening double bar', () => {
    const el = render('e||-0-|-2-||\nB||-1-|-3-||');
    expect(lines(el.querySelector('.tab-stack')!)).toEqual(['e||', 'B||']);
    expect(lines(el.querySelector('.tab-bar')!)).toEqual(['-0-|', '-1-|']);
  });

  it('should keep tuning headers above a staff intact', () => {
    const el = render('Tuning: E A D G B E\ne|-0-|-2-|\nB|-1-|-3-|');
    expect(el.querySelector('.header')!.textContent).toBe('Tuning: E A D G B E');
    expect(el.querySelectorAll('.tab-bar .header').length).toBe(0);
  });

  it('should separate chords when rejoining a wrapped chord line', () => {
    const el = render('C                            Em\nAm\nsome words for the song that are long enough');
    const chord = [...el.querySelectorAll('.tab-chords .chord')].map(l => l.textContent).join('');
    expect(chord.trimEnd()).toBe('C                            Em Am');
  });

  it('should reflow drum tabs', () => {
    const el = render('HH|x-x-x-x-|x-x-x-x-|\nSD|----o---|----o---|\nBD|o-------|o-o-----|');
    expect(el.querySelectorAll('.tab-bar').length).toBe(2);
    expect(lines(el.querySelector('.tab-stack')!)).toEqual(['HH|', 'SD|', 'BD|']);
  });

  it('should keep drum rows without rests in their bars', () => {
    const el = render('HH|xxxxxxxx|xxxxxxxx|\nSD|----o---|----o---|\nBD|o-------|o-o-----|');
    expect(lines(el.querySelector('.tab-stack')!)).toEqual(['HH|', 'SD|', 'BD|']);
    expect(lines(el.querySelectorAll('.tab-bar')[1])[0]).toBe('xxxxxxxx|');
  });

  it('should treat box drawing lines as bars', () => {
    const el = render('e│--0--│--2--│\nB│--1--│--3--│');
    expect(lines(el.querySelectorAll('.tab-bar')[1])).toEqual(['--2--|', '--3--|']);
  });

  it('should only treat a bracket alone as a section header', () => {
    const el = render('[Verse 2] x2\n[G]Amazing grace');
    expect([...el.querySelectorAll('.header')].map(h => h.textContent)).toEqual(['[Verse 2] x2']);
  });

  it('should keep lyrics with a colon under their chords', () => {
    const el = render('G         C\nShe said: come home');
    expect(el.querySelectorAll('.header').length).toBe(0);
    expect([...el.querySelectorAll('.tab-chords .text')].map(l => l.textContent).join('')).toBe('She said: come home');
  });

  it('should rejoin a wrapped chord line over lyrics with a colon', () => {
    const el = render('C                            Em\nAm\nShe said: come home to me now my darling dear');
    expect(el.querySelectorAll('.tab-chords').length).toBe(1);
    const chord = [...el.querySelectorAll('.tab-chords .chord')].map(l => l.textContent).join('');
    expect(chord.trimEnd()).toBe('C                            Em Am');
  });

  it('should keep closing bars with the last chord', () => {
    const el = render('| Em  | Am  |\n| D   | G  ||');
    const chunks = [...el.querySelectorAll('.tab-chunk')].map(c => lines(c)[0]);
    expect(chunks).toEqual(['| Em  ', '| Am  |', '| D   ', '| G  ||']);
  });

  it('should keep a stray closing bar with the bar before it', () => {
    const el = render('e|-0-|-2-|-|\nB|-1-|-3-|-|');
    expect([...el.querySelectorAll('.tab-bar')].map(b => lines(b)[0])).toEqual(['-0-|', '-2-|-|']);
  });

  it('should rejoin closing bars wrapped onto their own lines', () => {
    const el = render('  E E\nD#|-----0---\nA#|-------0-\n--|\n2-|');
    expect(el.querySelectorAll('.tab-system').length).toBe(1);
    expect(lines(el.querySelector('.tab-bar')!)).toEqual([' E', '-----0-----|', '-------0-2-|']);
  });

  it('should put a rhythm line between wrapped halves above the second half', () => {
    const el = render(' E E\ne|-0---0-----\nB|-1---1-----\n S S\n--3--|\n--0--|');
    const bar = el.querySelector('.tab-bar')!;
    expect(lines(bar)).toEqual([' E          S S', '-0---0-------3--|', '-1---1-------0--|']);
  });

  it('should rejoin wrapped staves without string names', () => {
    const el = render('|---------12-12----\n|------12-12-12-15-\n-------|\n-14p12-|');
    expect(el.querySelectorAll('.tab-system').length).toBe(1);
    expect(lines(el.querySelector('.tab-bar')!)).toEqual(['---------12-12-----------|', '------12-12-12-15--14p12-|']);
  });

  it('should keep a note after the last bar with that bar', () => {
    const el = render('e|-0-----|-2-----|(repeat\nB|-1-----|-3-----|  5x)');
    const bars = [...el.querySelectorAll('.tab-bar')];
    expect(bars.length).toBe(2);
    expect(lines(bars[1])).toEqual(['-2-----|(repeat', '-3-----|  5x)']);
  });

  it('should rejoin wrapped staff ends with text', () => {
    const el = render('e|---0---0-|---0---0-\nB|---1---1-|---0(let \nG|---2---2-|---2-----\n|\nring)|\n| repeat once');
    expect(el.querySelectorAll('.tab-system').length).toBe(1);
    expect(lines(el.querySelectorAll('.tab-bar')[1])).toEqual(['---0---0-|', '---0(let ring)|', '---2-----| repeat once']);
  });

  it('should rejoin a wrapped staff end with an s in its text', () => {
    const el = render('e|---0---0-|---0---0-\nB|---1---1-|---0-----\nsustain)|\n|');
    expect(el.querySelectorAll('.tab-system').length).toBe(1);
    expect(lines(el.querySelectorAll('.tab-bar')[1])).toEqual(['---0---0-sustain)|', '---0-----|']);
  });

  it('should keep full final measures as separate bars', () => {
    const el = render('HH|xxxxxxxx|xxxxxxxx|\nSD|oooooooo|oooooooo|');
    expect(el.querySelectorAll('.tab-bar').length).toBe(2);
  });

  it('should rejoin a wrapped lyric with a colon under chords', () => {
    const el = render('G                    C\nShe said: come home to me now my darling \ndear');
    expect(el.querySelectorAll('.tab-text').length).toBe(0);
    expect([...el.querySelectorAll('.tab-chords .text')].map(l => l.textContent).join('')).toBe('She said: come home to me now my darling dear');
  });

  it('should escape HTML', () => {
    const el = render('<b>x</b>');
    expect(el.querySelector('b')).toBeNull();
    expect(el.textContent).toContain('<b>x</b>');
  });

  describe('chord popup', () => {
    function click(comment: string, chord: string) {
      document.body.innerHTML = '';
      const el = render(comment);
      document.body.appendChild(el);
      const target = [...el.querySelectorAll<HTMLElement>('.chord-name')].find(c => c.textContent === chord)!;
      target.click();
      return document.querySelector('.chord-popup');
    }

    it('should show common open and barre chords', () => {
      const shapes: Record<string, string> = {
        C: 'x32010', G: '320003', D: 'xx0232', A: 'x02220', E: '022100', F: '133211',
        Am: 'x02210', Em: '022000', Dm: 'xx0231', Bm: 'x24432',
        G7: '320001', E7: '020100', A7: 'x02020', Cmaj7: 'x32000', Fmaj7: 'xx3210', Cadd9: 'x32030', Dsus4: 'xx0233',
        Amin: 'x02210', '(Em)': '022000',
      };
      for (const [chord, shape] of Object.entries(shapes)) {
        const popup = click(chord, chord);
        expect(popup!.querySelector('.chord-popup-name')!.textContent).toBe(chord);
        expect(popup!.querySelector('.chord-popup-fingering')!.textContent, chord).toBe(shape);
        expect(popup!.querySelectorAll('svg .dot').length).toBe([...shape].filter(f => f !== 'x' && f !== '0').length);
      }
    });

    it('should voice extended chords with their tones and the root in the bass', () => {
      const tuning = [4, 9, 2, 7, 11, 4];
      const chords: Record<string, number[]> = {
        Fmaj7: [5, 9, 0, 4], Cadd9: [0, 4, 7, 2], Dsus4: [2, 7, 9], Bm7b5: [11, 2, 5, 9],
        'C#m7': [1, 4, 8, 11], Gm6: [7, 10, 2, 4], Bbdim7: [10, 1, 4, 7], A7sus4: [9, 2, 4, 7],
      };
      for (const [chord, tones] of Object.entries(chords)) {
        const frets = click(chord, chord)!.querySelector('.chord-popup-fingering')!.textContent!;
        const notes = frets.split(frets.includes('-') ? '-' : '').map((f, i) => f === 'x' ? undefined : (tuning[i] + +f) % 12).filter(n => n !== undefined);
        expect(notes[0], chord).toBe(tones[0]);
        expect(new Set(notes), chord).toEqual(new Set(tones.filter(t => t !== (tones[0] + 7) % 12 || notes.includes(t))));
      }
    });

    it('should play a slash chord bass on the lowest string', () => {
      const frets = click('D/F#  G', 'D/F#')!.querySelector('.chord-popup-fingering')!.textContent!;
      expect(frets[0]).toBe('2');
    });

    it('should use the fingering listed in the tab', () => {
      const popup = click('Am: x07555\n\nAm  C', 'Am');
      expect(popup!.querySelector('.chord-popup-fingering')!.textContent).toBe('x07555');
      expect(popup!.querySelector('.base-fret')!.textContent).toBe('5fr');
    });

    it('should toggle and close the popup', () => {
      const el = render('Am  C');
      document.body.innerHTML = '';
      document.body.appendChild(el);
      const am = el.querySelector<HTMLElement>('.chord-name')!;
      am.click();
      expect(document.querySelectorAll('.chord-popup').length).toBe(1);
      am.click();
      expect(document.querySelector('.chord-popup')).toBeNull();
      am.click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(document.querySelector('.chord-popup')).toBeNull();
    });

    it('should not trust fingerings written in markdown', () => {
      document.body.innerHTML = '<div class="guitar-tab"><span class="chord-name" data-chord="C" data-fingering="1,Infinity,0,0,0,0">C</span></div>';
      document.querySelector<HTMLElement>('.chord-name')!.click();
      expect(document.querySelector('.chord-popup .chord-diagram')).toBeNull();
      expect(document.querySelector('.chord-popup-unknown')).not.toBeNull();
    });

    it('should open with Space before media controls see it', () => {
      document.body.innerHTML = '';
      const el = render('Am  C');
      document.body.appendChild(el);
      const media = vi.fn();
      el.addEventListener('keydown', media);
      const am = el.querySelector<HTMLElement>('.chord-name')!;
      am.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      expect(document.querySelector('.chord-popup')).not.toBeNull();
      expect(media).not.toHaveBeenCalled();
    });

    it('should show the popup above a chord near the bottom of the window', () => {
      document.body.innerHTML = '';
      const el = render('Am  C');
      document.body.appendChild(el);
      const am = el.querySelector<HTMLElement>('.chord-name')!;
      const rect = { left: 10, right: 30, top: 700, bottom: 716, width: 20, height: 16, x: 10, y: 700 };
      vi.spyOn(am, 'getBoundingClientRect').mockReturnValue({ ...rect, toJSON: () => rect } as DOMRect);
      vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(720);
      vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(400);
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150);
      try {
        am.click();
        const popup = document.querySelector<HTMLElement>('.chord-popup')!;
        expect(popup.style.top).toBe((700 - 4 - 150 + window.scrollY) + 'px');
        expect(popup.style.maxHeight).toBe('712px');
      } finally {
        vi.restoreAllMocks();
      }
    });

    it('should show the popup inside a fullscreen element', () => {
      document.body.innerHTML = '';
      const full = document.createElement('div');
      full.appendChild(render('Am  C'));
      document.body.appendChild(full);
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
      try {
        full.querySelector<HTMLElement>('.chord-name')!.click();
        expect(full.querySelector('.chord-popup')).not.toBeNull();
      } finally {
        delete (document as any).fullscreenElement;
      }
    });
  });
});
