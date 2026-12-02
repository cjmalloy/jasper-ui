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
});
