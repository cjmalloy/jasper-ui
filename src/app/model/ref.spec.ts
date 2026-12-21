import { DateTime } from 'luxon';
import { writeEdit } from './ref';

describe('writeEdit', () => {
  it('should drop empty tags, sources and alternate URLs', () => {
    const edit = writeEdit({
      url: 'comment:1',
      origin: '@other',
      tags: ['public', '', null as any, 'science'],
      sources: [null as any, 'https://a.com'],
      alternateUrls: ['', 'https://b.com'],
    });
    expect(edit.tags).toEqual(['public', 'science']);
    expect(edit.sources).toEqual(['https://a.com']);
    expect(edit.alternateUrls).toEqual(['https://b.com']);
    expect(edit.origin).toBeUndefined();
  });

  it('should drop created, which the plugin schema rejects', () => {
    const edit = writeEdit({ url: 'comment:1', created: DateTime.now() });
    expect(edit.created).toBeUndefined();
  });
});
