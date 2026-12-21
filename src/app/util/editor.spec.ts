/// <reference types="vitest/globals" />
import { getLinks } from './editor';

describe('Editor Utils', () => {
  describe('getLinks', () => {
    it('should decode entities in mailto links', () => {
      expect(getLinks('[bob](mailto:bob&#64;example&period;com)')).toEqual(['mailto:bob@example.com']);
    });
  });
});
