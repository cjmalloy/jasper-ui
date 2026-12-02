/// <reference types="vitest/globals" />
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GeoValueComponent } from './geo-value.component';

describe('GeoValueComponent', () => {
  let fixture: ComponentFixture<GeoValueComponent>;
  let changed: string[];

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

  it('edits the radius of a near filter in km', () => {
    create('near', '-64;45;50000');
    expect(fixture.nativeElement.querySelector('.geo-radius').value).toBe('50');
    type('.geo-radius', '2.5');
    expect(changed).toEqual(['-64;45;2500']);
  });

  it('waits for a valid bounding box', () => {
    create('bbox', '-1;-1;1;1');
    type('.geo-min-lon', '2');
    expect(changed).toEqual([]);
    expect(fixture.nativeElement.querySelector('.geo-min-lon').classList).toContain('invalid');
    type('.geo-max-lon', '3');
    expect(changed).toEqual(['2;-1;3;1']);
  });

  it('edits a point without a radius', () => {
    create('point', '-64;45');
    expect(fixture.nativeElement.querySelector('.geo-radius')).toBeNull();
    type('.geo-lat', '95');
    type('.geo-lat', '44.5');
    expect(changed).toEqual(['-64;44.5']);
  });

  it('picks a bbox corner on the map', () => {
    create('bbox', '-1;-1;1;1');
    fixture.nativeElement.querySelector('.geo-map-toggle').click();
    fixture.detectChanges();
    const { picker, points, area } = fixture.componentInstance.map();
    expect(picker.open).toBe(true);
    expect(points.map(c => c.value)).toEqual([[-1, -1], [1, 1]]);
    expect(area.value?.geometry.type).toBe('Polygon');
    fixture.nativeElement.querySelector('.geo-max-lon').dispatchEvent(new Event('focus'));
    expect(picker.active).toBe(points[1]);
    points[1].setValue([2.1234567, 3]);
    expect(changed).toEqual(['-1;-1;2.123457;3']);
    // Moving a corner past the other keeps the bbox valid
    points[0].setValue([5, -1]);
    expect(changed.at(-1)).toBe('2.123457;-1;5;3');
  });

  it('previews the radius of a near filter', () => {
    create('near', '-64;45;50000');
    const { picker, points, area } = fixture.componentInstance.map();
    expect(points[0].value).toEqual([-64, 45]);
    expect(picker.fit?.()?.[3]).toBeCloseTo(45.45, 2);
    const ring = (area.value?.geometry as any).coordinates[0];
    expect(ring[0]).toEqual(ring.at(-1));
    expect(ring[0][1]).toBeCloseTo(45.45, 2);
    points[0].setValue([-63, 44]);
    expect(changed).toEqual(['-63;44;50000']);
  });
});
