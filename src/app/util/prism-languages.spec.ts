import { languages } from 'prismjs/components.json';
import { prismAliases, prismLanguages } from './prism-languages';

describe('prismLanguages', () => {
  it('should match prismjs/components.json (run npm run prism-languages)', () => {
    const ids = Object.keys(languages).filter(id => id !== 'meta');
    expect(Object.keys(prismLanguages)).toEqual(ids);
    const aliases = ids.flatMap(id => [(languages as any)[id].alias || []].flat().map((a: string) => [a, id]));
    expect(Object.entries(prismAliases)).toEqual(aliases);
  });
});
