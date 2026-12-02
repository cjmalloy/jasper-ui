import { Component, computed, DestroyRef, effect, inject, input, linkedSignal, output, untracked } from '@angular/core';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { FormlyFieldConfig } from '@ngx-formly/core';
import type { Feature, Polygon } from 'geojson';
import { Subscription } from 'rxjs';
import { LocationMapComponent } from '../../formly/location-map.component';
import { LocationPicker } from '../../formly/location-picker';
import { hasLocation, locationBounds } from '../../util/geo';
import { GeoOp, geoNumber, parseGeoValue } from '../../util/query';

/**
 * Key of the area preview. The map draws `plugin/geo/*` values next to the picked locations.
 */
const AREA = 'plugin/geo/polygon';

/**
 * Edit the `;` separated numbers of a spatial filter or a distance sort:
 * `{lon};{lat};{meters}` for near, `{minLon};{minLat};{maxLon};{maxLat}` for bbox
 * and `{lon};{lat}` for a point. Points and corners can be picked on the map.
 */
@Component({
  selector: 'app-geo-value',
  templateUrl: './geo-value.component.html',
  styleUrls: ['./geo-value.component.scss'],
  host: { 'class': 'geo-value' },
  imports: [LocationMapComponent],
})
export class GeoValueComponent {

  readonly op = input.required<GeoOp | 'point'>();
  readonly value = input.required<string>();
  readonly changed = output<string>();

  /**
   * Edit buffer, so an invalid number isn't lost before the value is complete.
   */
  readonly parts = linkedSignal(() => this.value().split(';'));

  readonly invalid = computed(() => !this.valid(this.parts().join(';')));

  /**
   * Radius in km for near, which is stored in meters.
   */
  readonly km = computed(() => {
    const m = this.parts()[2];
    return m && !isNaN(+m) ? geoNumber(+m / 1000) : m;
  });

  readonly canLocate = !!navigator.geolocation;

  /**
   * Map picker with the point, or the south west and north east corners of a bbox.
   */
  readonly map = computed(() => {
    const points: FormControl<number[] | null>[] = this.op() === 'bbox'
      ? [new FormControl(null), new FormControl(null)]
      : [new FormControl(null)];
    const group = new FormArray(points);
    const area = new FormControl<Feature | null>({ value: null, disabled: true });
    new FormGroup({ points: group, [AREA]: area });
    const fit = () => this.op() === 'bbox'
      ? parseGeoValue('bbox', this.parts().join(';'))
      : area.value ? locationBounds((area.value.geometry as Polygon).coordinates[0]) : undefined;
    return { points, area, picker: new LocationPicker({ formControl: group } as FormlyFieldConfig, fit) };
  });

  private syncing = false;
  private watch?: Subscription;

  constructor() {
    effect(() => {
      const map = this.map();
      untracked(() => {
        this.watch?.unsubscribe();
        this.watch = new Subscription();
        map.points.forEach((c, i) => this.watch!.add(c.valueChanges.subscribe(v => {
          if (this.syncing || !hasLocation(v)) return;
          this.setPoint(i, v);
        })));
      });
    });
    effect(() => {
      const { points, area } = this.map();
      const n = this.parts().map(p => p === '' ? NaN : +p);
      this.syncing = true;
      try {
        points.forEach((c, i) => {
          const p = [n[i * 2], n[i * 2 + 1]];
          if (p.every(isFinite) && !isEqualPoint(c.value, p)) c.setValue(p);
        });
        area.setValue(this.area(n));
      } finally {
        this.syncing = false;
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.watch?.unsubscribe();
      this.map().picker.close();
    });
  }

  get showMap() {
    return this.map().picker.open;
  }

  toggleMap() {
    const picker = this.map().picker;
    picker.toggle(picker.owner() || this.map().points[0]);
  }

  /**
   * Click the map to move the point, or the corner of the bbox being edited.
   */
  selectPoint(index: number) {
    this.map().picker.select(this.map().points[index]);
  }

  private valid(value: string) {
    if (this.op() === 'point') return !!parseGeoValue('near', value + ';0');
    return !!parseGeoValue(this.op() as GeoOp, value);
  }

  /**
   * Preview of the bbox or near circle.
   */
  private area(n: number[]): Feature | null {
    if (!this.valid(n.join(';'))) return null;
    let ring: number[][];
    if (this.op() === 'bbox') {
      ring = [[n[0], n[1]], [n[2], n[1]], [n[2], n[3]], [n[0], n[3]], [n[0], n[1]]];
    } else if (this.op() === 'near' && n[2] > 0) {
      ring = circle(n[0], n[1], n[2]);
    } else {
      return null;
    }
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
  }

  set(index: number, value: string) {
    this.parts.update(parts => {
      const result = [...parts];
      result[index] = value.trim();
      return result;
    });
    this.emit();
  }

  setKm(value: string) {
    const km = value.trim();
    this.set(2, km && !isNaN(+km) ? geoNumber(+km * 1000) : km);
  }

  /**
   * Set the point, or a corner of the bbox, keeping the corners in order.
   */
  private setPoint(index: number, [lon, lat]: number[]) {
    this.parts.update(parts => {
      const result = [...parts];
      result[index * 2] = geoNumber(lon);
      result[index * 2 + 1] = geoNumber(lat);
      if (this.op() === 'bbox') {
        const n = result.map(p => +p);
        if (n[0] > n[2]) [result[0], result[2]] = [result[2], result[0]];
        if (n[1] > n[3]) [result[1], result[3]] = [result[3], result[1]];
      }
      return result;
    });
    this.emit();
  }

  locate() {
    navigator.geolocation.getCurrentPosition(
      pos => this.setPoint(0, [pos.coords.longitude, pos.coords.latitude]),
      err => console.warn('Geolocation error:', err.message),
    );
  }

  private emit() {
    const value = this.parts().join(';');
    if (this.valid(value)) this.changed.emit(value);
  }
}

function isEqualPoint(a: any, b: number[]) {
  return Array.isArray(a) && a[0] === b[0] && a[1] === b[1];
}

/**
 * Ring approximating a circle of a radius in meters around a point.
 */
function circle(lon: number, lat: number, meters: number, steps = 64) {
  const r = meters / 6371008.8;
  const φ = lat * Math.PI / 180;
  const λ = lon * Math.PI / 180;
  const ring: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const θ = 2 * Math.PI * (i % steps) / steps;
    const φ2 = Math.asin(Math.sin(φ) * Math.cos(r) + Math.cos(φ) * Math.sin(r) * Math.cos(θ));
    const λ2 = λ + Math.atan2(Math.sin(θ) * Math.sin(r) * Math.cos(φ), Math.cos(r) - Math.sin(φ) * Math.sin(φ2));
    ring.push([((λ2 * 180 / Math.PI + 540) % 360) - 180, φ2 * 180 / Math.PI]);
  }
  return ring;
}
