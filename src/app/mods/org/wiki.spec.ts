/// <reference types="vitest/globals" />
import { unescapeWikiLinks } from './wiki';

describe('unescapeWikiLinks', () => {
  it('unescapes wiki links and embeds', () => {
    expect(unescapeWikiLinks('See [[Page\\_title]] and \\![[Other\\*page]]'))
      .toBe('See [[Page_title]] and ![[Other*page]]');
  });

  it('unescapes brackets escaped as a reference link', () => {
    expect(unescapeWikiLinks('\\[\\[A\\]\\] \\[\\[B\\_c\\]\\]')).toBe('[[A]] [[B_c]]');
  });

  it('skips code', () => {
    const md = '`[[a\\_b]]` and\n```\n[[c\\_d]]\n```\n\\`[[e\\_f]]';
    expect(unescapeWikiLinks(md)).toBe('`[[a\\_b]]` and\n```\n[[c\\_d]]\n```\n\\`[[e_f]]');
  });

  it('skips code blocks with backticks inside', () => {
    const md = '```js\nconst delimiter = "```";\n[[a\\_b]]\n```\n\n    [[c\\_d]]\n\n[[e\\_f]]';
    expect(unescapeWikiLinks(md)).toBe('```js\nconst delimiter = "```";\n[[a\\_b]]\n```\n\n    [[c\\_d]]\n\n[[e_f]]');
  });

  it('keeps links and other text', () => {
    expect(unescapeWikiLinks('[a](b) \\[not wiki\\] [x\\_y]')).toBe('[a](b) \\[not wiki\\] [x\\_y]');
  });

  it('only closes fences like CommonMark', () => {
    const md = '````\n    ```\n[[a\\_b]]\n```\n````\n[[c\\_d]]';
    expect(unescapeWikiLinks(md)).toBe('````\n    ```\n[[a\\_b]]\n```\n````\n[[c_d]]');
    expect(unescapeWikiLinks('~~~\n```\n[[a\\_b]]\n~~~\n[[c\\_d]]')).toBe('~~~\n```\n[[a\\_b]]\n~~~\n[[c_d]]');
  });

  it('skips fences in block quotes', () => {
    const md = '> ```\n> [[a\\_b]]\n> ```\n> [[c\\_d]]';
    expect(unescapeWikiLinks(md)).toBe('> ```\n> [[a\\_b]]\n> ```\n> [[c_d]]');
  });
});
