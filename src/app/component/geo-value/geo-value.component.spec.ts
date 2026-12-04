/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AdminService } from '../../service/admin.service';
import { Store } from '../../store/store';
import { geoFeatures, hasLocation } from '../../util/geo';
import { GeoValueComponent } from './geo-value.component';

describe('GeoValueComponent', () => {
  let fixture: ComponentFixture<GeoValueComponent>;
  let changed: string[];

  beforeEach(() => TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withXhr(), withInterceptorsFromDi()),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  }));

  function create(op: string, value: string) {
    fixture = TestBed.createComponent(GeoValueComponent);
    fixture.componentRef.setInput('op', op);
    fixture.componentRef.setInput('value', value);
    changed = [];
    fixture.componentInstance.changed.subscribe(v => changed.push(v));
    fixture.detectChanges();
  }

  function type(selector: string, value: string) {
    const input: HTMLInputElement = fixture.nativeElement.querySelector(selector);
    input.value = value;
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function labels() {
    return [...fixture.nativeElement.querySelectorAll('label span')].map((l: HTMLElement) => l.textContent);
  }

  describe('without the map mod', () => {
    it('edits the radius of a near filter in km', () => {
      create('near', '-64;45;50000');
      expect(labels()).toEqual(['Longitude', 'Latitude', 'Radius (km)']);
      expect(fixture.nativeElement.querySelector('.geo-radius').value).toBe('50');
      type('.geo-radius', '2.5');
      expect(changed).toEqual(['-64;45;2500']);
    });

    it('waits for a valid bounding box', () => {
      create('bbox', '-1;-1;1;1');
      expect(labels()).toEqual(['West', 'South', 'East', 'North']);
      type('.geo-min-lon', '2');
      expect(changed).toEqual([]);
      expect(fixture.nativeElement.querySelector('.geo-min-lon').classList).toContain('invalid');
      type('.geo-max-lon', '3');
      expect(changed).toEqual(['2;-1;3;1']);
    });

    it('edits a point without a radius', () => {
      create('point', '-64;45');
      expect(labels()).toEqual(['Longitude', 'Latitude']);
      type('.geo-lat', '95');
      type('.geo-lat', '44.5');
      expect(changed).toEqual(['-64;44.5']);
    });
  });

  describe('with the map mod', () => {
    beforeEach(() => vi.spyOn(TestBed.inject(AdminService), 'geo').mockReturnValue(true));

    it('picks a bbox on the map only', () => {
      create('bbox', '-1;-1;1;1');
      expect(fixture.nativeElement.querySelector('input')).toBeNull();
      expect(fixture.componentInstance.bbox()).toEqual([-1, -1, 1, 1]);
      fixture.componentInstance.setBbox([-2.1234567, -1, 2, 3]);
      expect(changed).toEqual(['-2.123457;-1;2;3']);
    });

    it('picks the point on the map, with the near radius', () => {
      create('near', '-64;45;50000');
      expect(labels()).toEqual(['Radius (km)']);
      const { picker, points, area } = fixture.componentInstance.map();
      expect(picker.open).toBe(true);
      expect(points[0].value).toEqual([-64, 45]);
      expect(picker.fit?.()?.[3]).toBeCloseTo(45.45, 2);
      const ring = (area.value?.geometry as any).coordinates[0];
      expect(ring[0]).toEqual(ring.at(-1));
      expect(ring[0][1]).toBeCloseTo(45.45, 2);
      points[0].setValue([-63, 44]);
      expect(changed).toEqual(['-63;44;50000']);
    });

    it('picks a point on the map only', () => {
      create('point', '-64;45');
      expect(fixture.nativeElement.querySelector('input')).toBeNull();
      expect(fixture.componentInstance.map().picker.open).toBe(true);
    });

    it('opens a point at the zoom of the map being viewed', () => {
      const store = TestBed.inject(Store);
      vi.spyOn(store.view, 'mapView').mockReturnValue('-64,45,5');
      create('point', '-64;45');
      const { picker } = fixture.componentInstance.map();
      expect(picker.zoom?.()).toBe(5);
      store.view.liveMapView.set('-64,45,7.5');
      expect(picker.zoom?.()).toBe(7.5);
    });

    it('splits a near circle preview at the antimeridian', () => {
      create('near', '179.9;45;50000');
      const { picker, area } = fixture.componentInstance.map();
      const geometry = area.value?.geometry as any;
      expect(geometry.type).toBe('MultiPolygon');
      const [west, east] = geometry.coordinates.map((p: number[][][]) => p[0].map(c => c[0]));
      expect(Math.min(...west)).toBeCloseTo(179.26, 1);
      expect(Math.max(...west)).toBe(180);
      expect(Math.min(...east)).toBe(-180);
      expect(Math.max(...east)).toBeCloseTo(-179.46, 1);
      // The map keeps every vertex of both pieces
      expect(geoFeatures(area.value, hasLocation).map(f => (f.geometry as any).coordinates)).toEqual(geometry.coordinates);
      const [w, , e] = picker.fit!()!;
      expect(w).toBeCloseTo(179.26, 1);
      expect(e).toBeCloseTo(180.54, 1);
    });

    it('previews a near circle containing a pole up to the pole', () => {
      create('near', '0;89;500000');
      const { picker, area } = fixture.componentInstance.map();
      const ring: number[][] = (area.value?.geometry as any).coordinates[0];
      expect(ring[0]).toEqual(ring.at(-1));
      expect(ring.some(p => p[1] === 90)).toBe(true);
      expect(ring.every(p => p[0] >= -180 && p[0] <= 180)).toBe(true);
      const [w, s, e, n] = picker.fit!()!;
      expect([w, e, n]).toEqual([-180, 180, 90]);
      expect(s).toBeCloseTo(84.5, 0);
      expect(geoFeatures(area.value, hasLocation).length).toBe(1);
    });

    it('picks a point at zero zero', () => {
      create('near', '-64;45;50000');
      const { picker, points } = fixture.componentInstance.map();
      points[0].setValue([0, 0]);
      expect(changed).toEqual(['0;0;50000']);
      expect(picker.isSet(points[0].value)).toBe(true);
    });
  });
});
