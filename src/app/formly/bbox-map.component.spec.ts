/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LngLat } from 'maplibre-gl';
import { BboxMapComponent, clampMove } from './bbox-map.component';

describe('clampMove', () => {
  it('should keep a pole to pole box within WGS84 limits', () => {
    expect(clampMove([-10, -90, 10, 90], 1, 5)).toEqual([-9, -90, 11, 90]);
  });

  it('should stop at the antimeridian', () => {
    expect(clampMove([170, 0, 175, 10], 10, 0)).toEqual([175, 0, 180, 10]);
  });
});

describe('BboxMapComponent on another world copy', () => {
  function create() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting(), provideRouter([])],
    });
    const component: any = TestBed.runInInjectionContext(() => new BboxMapComponent());
    component.box = [-66.5, 43.4, -59.7, 47.1];
    return component;
  }

  it('should resize from a handle reporting an unwrapped longitude', () => {
    const component = create();
    component.resize({ name: 'e', lon: 2 }, new LngLat(300.5, 45));
    expect(component.box).toEqual([-66.5, 43.4, -59.5, 47.1]);
  });

  it('should hit test an unwrapped longitude inside the box', () => {
    const component = create();
    expect(component.inside(new LngLat(296.9, 45))).toBe(true);
    expect(component.inside(new LngLat(250, 45))).toBe(false);
  });
});
