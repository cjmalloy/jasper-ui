import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { GeoOp, geoNumber, parseGeoValue } from '../../util/query';

/**
 * Edit the `;` separated numbers of a spatial filter or a distance sort:
 * `{lon};{lat};{meters}` for near, `{minLon};{minLat};{maxLon};{maxLat}` for bbox
 * and `{lon};{lat}` for a point.
 */
@Component({
  selector: 'app-geo-value',
  templateUrl: './geo-value.component.html',
  styleUrls: ['./geo-value.component.scss'],
  host: { 'class': 'geo-value' },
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

  private valid(value: string) {
    if (this.op() === 'point') return !!parseGeoValue('near', value + ';0');
    return !!parseGeoValue(this.op() as GeoOp, value);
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

  locate() {
    navigator.geolocation.getCurrentPosition(
      pos => {
        this.parts.update(parts => {
          const result = [...parts];
          result[0] = geoNumber(pos.coords.longitude);
          result[1] = geoNumber(pos.coords.latitude);
          return result;
        });
        this.emit();
      },
      err => console.warn('Geolocation error:', err.message),
    );
  }

  private emit() {
    const value = this.parts().join(';');
    if (this.valid(value)) this.changed.emit(value);
  }
}
