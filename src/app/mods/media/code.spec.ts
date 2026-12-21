import { describe, expect, it } from 'vitest';
import { codeLanguage, mimeToCode, monacoLanguage } from './code';

describe('mimeToCode', () => {
  it('should map YAML MIME types', () => {
    expect(mimeToCode('application/yaml')).toEqual(['plugin/code/yaml']);
    expect(mimeToCode('application/x-yaml')).toEqual(['plugin/code/yaml']);
  });

  it('should fall back to the file extension', () => {
    expect(mimeToCode('', 'a.yml')).toEqual(['plugin/code/yaml']);
    expect(mimeToCode('application/octet-stream', 'a.yaml')).toEqual(['plugin/code/yaml']);
  });

  it('should ignore unknown extensions', () => {
    expect(mimeToCode('application/octet-stream', 'a.__proto__')).toEqual([]);
    expect(mimeToCode('', 'a.unknown')).toEqual(['plugin/code']);
  });
});

describe('codeLanguage', () => {
  it('should skip the bare plugin/code tag', () => {
    expect(codeLanguage(['public', 'plugin/code', 'plugin/code/bash'])).toEqual('bash');
  });

  it('should return empty without a language tag', () => {
    expect(codeLanguage(['plugin/code'])).toEqual('');
    expect(codeLanguage(undefined)).toEqual('');
  });
});

describe('monacoLanguage', () => {
  it('should map tag names to monaco language ids', () => {
    expect(monacoLanguage('bash')).toEqual('shell');
    expect(monacoLanguage('md')).toEqual('markdown');
    expect(monacoLanguage('python')).toEqual('python');
    expect(monacoLanguage('constructor')).toEqual('constructor');
  });
});
