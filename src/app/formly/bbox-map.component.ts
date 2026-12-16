import { Component, computed, DestroyRef, effect, inject, input, output, untracked, ViewEncapsulation } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MapComponent as MglComponent } from '@maplibre/ngx-maplibre-gl';
import { provideMaplibreWorker } from '@maplibre/ngx-maplibre-gl/config';
import type { FeatureCollection } from 'geojson';
import { isEqual } from 'lodash-es';
import type { GeoJSONSource, LngLat, MapTouchEvent } from 'maplibre-gl';
import { LngLatBounds, Map as MapLibreMap, MapMouseEvent, Marker } from 'maplibre-gl';
import { CollapsedAttributionControl } from '../component/map/collapsed-attribution';
import { addGeocoder } from '../component/map/geocoder';
import { preventSelectionDrag } from '../component/map/selection-drag';
import { ResizeHandleDirective } from '../directive/resize-handle.directive';
import { mapTemplate } from '../mods/map';
import { AdminService } from '../service/admin.service';
import { ConfigService } from '../service/config.service';
import { GeocodeService } from '../service/geocode.service';
import { GeocoderPosition, isConfigured } from '../util/geocode';
import { geoNumber } from '../util/query';
import maplibreWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs' with { loader: 'file' };

/**
 * Crop handles, with the index of the bbox longitude and latitude they move.
 */
const HANDLES: { name: string, lon?: 0 | 2, lat?: 1 | 3 }[] = [
  { name: 'nw', lon: 0, lat: 3 },
  { name: 'n', lat: 3 },
  { name: 'ne', lon: 2, lat: 3 },
  { name: 'e', lon: 2 },
  { name: 'se', lon: 2, lat: 1 },
  { name: 's', lat: 1 },
  { name: 'sw', lon: 0, lat: 1 },
  { name: 'w', lon: 0 },
];

/**
 * Pick a `[minLon, minLat, maxLon, maxLat]` bounding box on a map, like
 * cropping an image: drag the corners or edges to resize, or drag inside to
 * move. Outside the box is shaded.
 */
@Component({
  selector: 'app-bbox-map',
  host: {
    'class': 'location-map bbox-map',
    // Prevent panning the map from starting a list drag and drop
    '(mousedown)': '$event.stopPropagation()',
    '(touchstart)': '$event.stopPropagation()',
  },
  template: `
    <mgl-map [mapStyle]="mapStyle"
             [bounds]="initialBounds()"
             [fitBoundsOptions]="fitBoundsOptions"
             [attributionControl]="false"
             (styleData)="styleLoaded($event.target)"
             (mapLoad)="mapLoaded($event)"
             (mapError)="onMapError($event)"
             (dragstart)="$event.preventDefault()"
             appResizeHandle
             [vertical]="resizeVertical()"
             [hitArea]="config.mobile() ? 48 : 20" />
  `,
  styleUrls: ['./location-map.component.scss', './bbox-map.component.scss'],
  encapsulation: ViewEncapsulation.None,
  imports: [MglComponent, ResizeHandleDirective],
  providers: [provideMaplibreWorker(maplibreWorker)],
})
export class BboxMapComponent {
  readonly config = inject(ConfigService);
  private admin = inject(AdminService);
  private geocoder = inject(GeocodeService);

  readonly value = input<number[] | undefined>();
  readonly changed = output<number[]>();

  /** Only resize the height, such as in the sidebar. */
  readonly resizeVertical = input(false);

  readonly fitBoundsOptions = { padding: 40, maxZoom: 15 };

  readonly mapStyle = {
    ...this.admin.getTemplate('map')?.defaults?.mapStyle || mapTemplate.defaults?.mapStyle || {},
    ...this.admin.getTemplate('map')?.config?.mapStyle || mapTemplate.config?.mapStyle || {},
  };

  readonly initialBounds = computed(() => untracked(() => toBounds(this.value())));

  /**
   * The box being edited, which is unordered while a handle is dragged past the opposite side.
   */
  private box?: number[];
  private map?: MapLibreMap;
  private fitPending = false;
  private markers: Marker[] = [];
  private attribution?: CollapsedAttributionControl;
  private geocoding = false;
  private geocoderPosition?: GeocoderPosition;
  private geocoderMap?: MapLibreMap;
  private removeGeocoder?: () => void;
  private endMove?: () => void;
  private releaseMouseUp?: () => void;

  constructor() {
    effect(() => {
      const value = this.value();
      untracked(() => {
        if (!value || this.box && isEqual(value, ordered(this.box))) return;
        const first = !this.box;
        this.box = [...value];
        this.redraw();
        // Show a box moved outside the map, such as to the user's location
        if (first) return;
        if (this.map) {
          this.map.fitBounds(toBounds(value)!, this.fitBoundsOptions);
        } else {
          this.fitPending = true;
        }
      });
    });
    this.geocoder.config$.pipe(takeUntilDestroyed()).subscribe(config => {
      this.geocoding = isConfigured(config);
      if (this.geocoderPosition !== config.geocoderPosition) {
        this.removeGeocoder?.();
        this.removeGeocoder = undefined;
      }
      this.geocoderPosition = config.geocoderPosition;
      this.updateGeocoder();
    });
    inject(DestroyRef).onDestroy(() => {
      this.endMove?.();
      this.releaseMouseUp?.();
      this.removeGeocoder?.();
      this.removeGeocoder = undefined;
      this.markers.forEach(m => m.remove());
      this.markers = [];
      this.map = undefined;
    });
  }

  mapLoaded(map: MapLibreMap) {
    this.map = map;
    preventSelectionDrag(map);
    this.addAttribution(map);
    if (!this.box) {
      // Start with the middle of the view
      const b = map.getBounds();
      const c = b.getCenter().wrap();
      const w = Math.min((b.getEast() - b.getWest()) / 4, 90);
      const h = (b.getNorth() - b.getSouth()) / 4;
      this.box = round([
        clamp(c.lng - w, -180, 180), clamp(c.lat - h, -90, 90),
        clamp(c.lng + w, -180, 180), clamp(c.lat + h, -90, 90),
      ]);
    }
    map.addSource('bbox', { type: 'geojson', data: this.data });
    map.addLayer({
      id: 'bbox-mask',
      type: 'fill',
      source: 'bbox',
      filter: ['==', ['get', 'part'], 'mask'],
      paint: { 'fill-color': '#000', 'fill-opacity': 0.35 },
    });
    map.addLayer({
      id: 'bbox-outline',
      type: 'line',
      source: 'bbox',
      filter: ['==', ['get', 'part'], 'outline'],
      paint: { 'line-color': '#000', 'line-width': 2 },
    });
    map.addLayer({
      id: 'bbox-outline-dash',
      type: 'line',
      source: 'bbox',
      filter: ['==', ['get', 'part'], 'outline'],
      paint: { 'line-color': '#fff', 'line-width': 1, 'line-dasharray': [4, 4] },
    });
    this.markers = HANDLES.map(handle => {
      const el = document.createElement('div');
      el.className = 'bbox-handle bbox-handle-' + handle.name;
      const marker = new Marker({ element: el, draggable: true }).setLngLat([0, 0]).addTo(map);
      marker.on('drag', () => this.resize(handle, marker.getLngLat()));
      marker.on('dragend', () => this.commit());
      el.addEventListener('mousedown', e => {
        if (e.button === 0) this.captureMouseUp();
      });
      return marker;
    });
    map.on('mousedown', e => this.startMove(e));
    map.on('touchstart', e => this.startMove(e));
    map.on('mousemove', e => {
      if (this.endMove) return;
      map.getCanvas().style.cursor = this.inside(e.lngLat) ? 'move' : '';
    });
    this.redraw();
    this.styleLoaded(map);
    // The value changed before the map loaded, such as to the user's location
    if (this.fitPending) map.fitBounds(toBounds(this.box)!, this.fitBoundsOptions);
    this.fitPending = false;
  }

  /**
   * Add the address search as soon as the style is ready, without waiting for the tiles to load.
   */
  styleLoaded(map: MapLibreMap) {
    this.addAttribution(map);
    if (this.geocoderMap === map) return;
    this.removeGeocoder?.();
    this.removeGeocoder = undefined;
    this.geocoderMap = map;
    this.updateGeocoder();
  }

  onMapError(event: any) {
    console.error('MapLibre Engine Error:', event.error);
  }

  private addAttribution(map: MapLibreMap) {
    if (this.attribution) return;
    map.addControl(this.attribution = new CollapsedAttributionControl());
  }

  private updateGeocoder() {
    if (this.geocoding && this.geocoderMap && !this.removeGeocoder) {
      this.removeGeocoder = addGeocoder(this.geocoderMap, this.geocoder, this.geocoderPosition,
        location => this.moveTo(location));
    } else if (!this.geocoding && this.removeGeocoder) {
      this.removeGeocoder();
      this.removeGeocoder = undefined;
    }
  }

  /**
   * Center the box on an address search result.
   */
  private moveTo([lon, lat]: [number, number]) {
    if (!this.box) return;
    const [w, s, e, n] = ordered(this.box);
    this.box = clampMove([w, s, e, n], lon - (w + e) / 2, lat - (s + n) / 2);
    this.commit();
    this.map?.fitBounds(toBounds(this.box)!, this.fitBoundsOptions);
  }

  private resize(handle: typeof HANDLES[number], { lng, lat }: LngLat) {
    if (!this.box) return;
    if (handle.lon !== undefined) {
      // Markers report the world copy they are drawn on, so use the longitude nearest the handle
      const current = this.box[handle.lon];
      this.box[handle.lon] = clamp(lng - 360 * Math.round((lng - current) / 360), -180, 180);
    }
    if (handle.lat !== undefined) this.box[handle.lat] = clamp(lat, -90, 90);
    this.redraw();
  }

  /**
   * Dragging inside the box moves it instead of panning the map.
   */
  private startMove(e: MapMouseEvent | MapTouchEvent) {
    const map = this.map;
    if (!map || !this.box || this.endMove || !this.inside(e.lngLat)) return;
    if ((e.originalEvent.target as Element | null)?.closest?.('.bbox-handle')) return;
    if ('points' in e && e.points.length !== 1) return;
    if ('button' in e.originalEvent && e.originalEvent.button !== 0) return;
    e.preventDefault();
    const start = e.lngLat;
    const from = [...this.box];
    const doc = map.getContainer().ownerDocument;
    const move = (ev: MouseEvent | TouchEvent) => {
      const p = 'touches' in ev ? ev.touches[0] : ev;
      if (!p) return;
      const rect = map.getCanvasContainer().getBoundingClientRect();
      const at = map.unproject([p.clientX - rect.left, p.clientY - rect.top]);
      this.box = clampMove(from, at.lng - start.lng, at.lat - start.lat);
      this.redraw();
    };
    const end = () => {
      this.endMove?.();
      this.commit();
    };
    doc.addEventListener('mousemove', move);
    doc.addEventListener('touchmove', move);
    doc.addEventListener('mouseup', end);
    doc.addEventListener('touchend', end);
    doc.addEventListener('touchcancel', end);
    this.endMove = () => {
      doc.removeEventListener('mousemove', move);
      doc.removeEventListener('touchmove', move);
      doc.removeEventListener('mouseup', end);
      doc.removeEventListener('touchend', end);
      doc.removeEventListener('touchcancel', end);
      this.endMove = undefined;
    };
  }

  /**
   * Markers only end a drag on a mouseup inside the map, so pass on a
   * mouseup released anywhere else on the page.
   */
  private captureMouseUp() {
    const map = this.map;
    if (!map) return;
    this.releaseMouseUp?.();
    const doc = map.getContainer().ownerDocument;
    const up = (e: MouseEvent) => {
      this.releaseMouseUp?.();
      if (map.getCanvasContainer().contains(e.target as Node)) return;
      map.fire(new MapMouseEvent('mouseup', map, e));
    };
    doc.addEventListener('mouseup', up, true);
    this.releaseMouseUp = () => {
      doc.removeEventListener('mouseup', up, true);
      this.releaseMouseUp = undefined;
    };
  }

  private inside(at: LngLat) {
    if (!this.box) return false;
    // Events on another world copy report unwrapped longitudes
    const { lng, lat } = at.wrap();
    const [w, s, e, n] = ordered(this.box);
    return lng >= w && lng <= e && lat >= s && lat <= n;
  }

  /**
   * Finish a change, putting the corners in order.
   */
  private commit() {
    if (!this.box) return;
    this.box = round(ordered(this.box));
    this.redraw();
    const [w, s, e, n] = this.box;
    if (w < e && s < n) this.changed.emit([...this.box]);
  }

  private redraw() {
    if (!this.map || !this.box) return;
    (this.map.getSource('bbox') as GeoJSONSource | undefined)?.setData(this.data);
    // Follow the unordered box, so a handle dragged past the opposite side stays under the pointer
    const [x0, y0, x1, y1] = this.box;
    const pos: Record<string, [number, number]> = {
      nw: [x0, y1], n: [(x0 + x1) / 2, y1], ne: [x1, y1], e: [x1, (y0 + y1) / 2],
      se: [x1, y0], s: [(x0 + x1) / 2, y0], sw: [x0, y0], w: [x0, (y0 + y1) / 2],
    };
    this.markers.forEach((m, i) => m.setLngLat(pos[HANDLES[i].name]));
  }

  private get data(): FeatureCollection {
    const [w, s, e, n] = ordered(this.box || [0, 0, 0, 0]);
    const ring = [[w, s], [e, s], [e, n], [w, n], [w, s]];
    // GeoJSON sources wrap anything past the antimeridian onto the world, which would cover the hole
    const world = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]];
    return {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { part: 'mask' },
        geometry: { type: 'Polygon', coordinates: [world, [...ring].reverse()] },
      }, {
        type: 'Feature',
        properties: { part: 'outline' },
        geometry: { type: 'LineString', coordinates: ring },
      }],
    };
  }
}

function clamp(n: number, min: number, max: number) {
  return Math.min(Math.max(n, min), max);
}

function ordered([x0, y0, x1, y1]: number[]) {
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

function round(box: number[]) {
  return box.map(n => +geoNumber(n));
}

/**
 * Move a box, stopping at the WGS84 limits.
 */
export function clampMove(box: number[], dLon: number, dLat: number) {
  const [w, s, e, n] = ordered(box);
  dLon = clamp(dLon, -180 - w, 180 - e);
  dLat = clamp(dLat, -90 - s, 90 - n);
  return [w + dLon, s + dLat, e + dLon, n + dLat];
}

function toBounds(box?: number[]) {
  return box ? new LngLatBounds([box[0], box[1]], [box[2], box[3]]) : undefined;
}
