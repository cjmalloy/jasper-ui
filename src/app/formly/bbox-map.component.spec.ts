/// <reference types="vitest/globals" />
import { clampMove } from './bbox-map.component';

describe('clampMove', () => {
  it('should keep a pole to pole box within WGS84 limits', () => {
    expect(clampMove([-10, -90, 10, 90], 1, 5)).toEqual([-9, -90, 11, 90]);
  });

  it('should stop at the antimeridian', () => {
    expect(clampMove([170, 0, 175, 10], 10, 0)).toEqual([175, 0, 180, 10]);
  });
});
