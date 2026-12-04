import { Component, computed, DestroyRef, effect, inject, input, linkedSignal, output, untracked } from '@angular/core';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { FormlyFieldConfig } from '@ngx-formly/core';
import type { Feature } from 'geojson';
import { Subscription } from 'rxjs';
import { LocationMapComponent } from '../../formly/location-map.component';
import { LocationPicker } from '../../formly/location-picker';
import { AdminService } from '../../service/admin.service';
import { Store } from '../../store/store';
import { isLonLat, parseMapView } from '../../util/geo';
import { GeoOp, geoNumber, parseGeoValue } from '../../util/query';
import { BboxMapComponent } from '../../formly/bbox-map.component';

/**
 * Key of the area preview. The map draws `plugin/geo/*` values next to the picked locations.
 */
const AREA = 'plugin/geo/polygon';

/**
 * Edit the `;` separated numbers of a spatial filter or a distance sort:
 * `{lon};{lat};{meters}` for near, `{minLon};{minLat};{maxLon};{maxLat}` for bbox
 * and `{lon};{lat}` for a point. With the map mod the value is picked on a map,
 * otherwise the numbers are typed in.
 */
@Component({
  selector: 'app-geo-value',
  templateUrl: './geo-value.component.html',
  styleUrls: ['./geo-value.component.scss'],
  host: { 'class': 'geo-value' },
  imports: [LocationMapComponent, BboxMapComponent],
})
export class GeoValueComponent {
  readonly admin = inject(AdminService);
  private store = inject(Store);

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

  readonly bbox = computed(() => this.op() === 'bbox' ? parseGeoValue('bbox', this.value()) : undefined);

  /**
   * Map picker for the point, with a preview of the near radius.
   */
  readonly map = computed(() => {
    this.op();
    const points: FormControl<number[] | null>[] = [new FormControl(null)];
    const group = new FormArray(points);
    const area = new FormControl<Feature | null>({ value: null, disabled: true });
    new FormGroup({ points: group, [AREA]: area });
    const fit = () => area.value?.properties?.['bounds'];
    // A point has no area to fit, so open at the zoom of the map being viewed
    const zoom = this.op() === 'point'
      ? () => parseMapView(this.store.view.liveMapView() || this.store.view.mapView())?.zoom
      : undefined;
    return { points, area, picker: new LocationPicker({ formControl: group } as FormlyFieldConfig, fit, isLonLat, zoom) };
  });

  private syncing = false;
  private watch?: Subscription;

  constructor() {
    effect(() => {
      const map = this.map();
      const show = this.admin.geo() && this.op() !== 'bbox';
      untracked(() => {
        if (show) map.picker.pin(map.points[0]);
        this.watch?.unsubscribe();
        this.watch = new Subscription();
        map.points.forEach((c, i) => this.watch!.add(c.valueChanges.subscribe(v => {
          if (this.syncing || !isLonLat(v)) return;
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

  private valid(value: string) {
    if (this.op() === 'point') return !!parseGeoValue('near', value + ';0');
    return !!parseGeoValue(this.op() as GeoOp, value);
  }

  /**
   * Preview of the near circle.
   */
  private area(n: number[]): Feature | null {
    if (this.op() !== 'near' || !this.valid(n.join(';')) || !(n[2] > 0)) return null;
    const ring = circle(n[0], n[1], n[2]);
    const r = n[2] / EARTH_RADIUS * 180 / Math.PI;
    const north = 90 - n[1] < r, south = 90 + n[1] < r;
    if (north || south) return polar(ring, north, south);
    const bounds = ringBounds(ring);
    const properties = { bounds };
    if (bounds[0] >= -180 && bounds[2] <= 180) return { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [ring] } };
    // Split a circle crossing the antimeridian into a piece on each side
    const shift = bounds[2] > 180 ? -360 : 360;
    const clampLon = (r: number[][]) => r.map(([lon, lat]) => [Math.min(Math.max(lon, -180), 180), lat]);
    return { type: 'Feature', properties, geometry: { type: 'MultiPolygon', coordinates: [
      [clampLon(ring)],
      [clampLon(ring.map(([lon, lat]) => [lon + shift, lat]))],
    ] } };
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

  private setPoint(index: number, [lon, lat]: number[]) {
    this.parts.update(parts => {
      const result = [...parts];
      result[index * 2] = geoNumber(lon);
      result[index * 2 + 1] = geoNumber(lat);
      return result;
    });
    this.emit();
  }

  setBbox(bbox: number[]) {
    this.parts.set(bbox.map(geoNumber));
    this.emit();
  }

  private emit() {
    const value = this.parts().join(';');
    if (this.valid(value)) this.changed.emit(value);
  }
}

function isEqualPoint(a: any, b: number[]) {
  return Array.isArray(a) && a[0] === b[0] && a[1] === b[1];
}

const EARTH_RADIUS = 6371008.8;

/**
 * Preview of a circle containing a pole: the area between the ring and the pole.
 */
function polar(ring: number[][], north: boolean, south: boolean): Feature {
  if (north && south) {
    const world = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]];
    return { type: 'Feature', properties: { bounds: [-180, -90, 180, 90] }, geometry: { type: 'Polygon', coordinates: [world] } };
  }
  const pts = ring.slice(0, -1)
    .map(([lon, lat]) => [((lon + 540) % 360) - 180, lat])
    .sort((a, b) => a[0] - b[0]);
  const first = pts[0], last = pts.at(-1)!;
  // Latitude where the ring crosses the antimeridian
  const edge = last[1] + (first[1] - last[1]) * (180 - last[0]) / (first[0] + 360 - last[0]);
  const pole = north ? 90 : -90;
  const lats = pts.map(p => p[1]);
  return {
    type: 'Feature',
    properties: { bounds: north ? [-180, Math.min(...lats), 180, 90] : [-180, -90, 180, Math.max(...lats)] },
    geometry: { type: 'Polygon', coordinates: [[[-180, edge], ...pts, [180, edge], [180, pole], [-180, pole], [-180, edge]]] },
  };
}

function ringBounds(ring: number[][]) {
  const lons = ring.map(p => p[0]), lats = ring.map(p => p[1]);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

/**
 * Ring approximating a circle of a radius in meters around a point.
 */
function circle(lon: number, lat: number, meters: number, steps = 64) {
  const r = meters / EARTH_RADIUS;
  const φ = lat * Math.PI / 180;
  const λ = lon * Math.PI / 180;
  const ring: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const θ = 2 * Math.PI * (i % steps) / steps;
    const φ2 = Math.asin(Math.sin(φ) * Math.cos(r) + Math.cos(φ) * Math.sin(r) * Math.cos(θ));
    const λ2 = λ + Math.atan2(Math.sin(θ) * Math.sin(r) * Math.cos(φ), Math.cos(r) - Math.sin(φ) * Math.sin(φ2));
    // Continuous longitudes, such as 179° to 181°, so the ring can be split at the antimeridian
    ring.push([λ2 * 180 / Math.PI, φ2 * 180 / Math.PI]);
  }
  return ring;
}
