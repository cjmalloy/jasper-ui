/// <reference types="vitest/globals" />
import { postOnly } from './fn';

async function run(script: string, httpMethod: string) {
  const out: string[] = [];
  const require = (mod: string) => {
    if (mod !== 'fs') throw new Error(mod);
    return { readFileSync: () => JSON.stringify({ httpMethod }) };
  };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction('require', 'console', script)(require, { log: (s: string) => out.push(s) });
  return out.map(s => JSON.parse(s));
}

describe('postOnly', () => {
  const script = postOnly(`console.log(JSON.stringify({ ref: [{ url: 'comment:test' }] }));`);

  it('runs the script on POST', async () => {
    expect(await run(script, 'POST')).toEqual([{ ref: [{ url: 'comment:test' }] }]);
  });

  it('returns 405 without a Bundle on other methods', async () => {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const out = await run(script, method);
      expect(out).toEqual([{ response: { statusCode: 405, headers: { Allow: 'POST' }, body: 'Method Not Allowed' } }]);
    }
  });
});
