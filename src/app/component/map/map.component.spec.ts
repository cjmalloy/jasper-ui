/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideRouter, Router } from '@angular/router';

import { Page } from '../../model/page';
import { Ref } from '../../model/ref';
import { formatMapView, MapComponent, minimalLngInterval, parseMapView } from './map.component';

describe('MapComponent', () => {
  let component: MapComponent;
  let fixture: ComponentFixture<MapComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [forwardRef(() => MapComponent)],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(MapComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('thumbnail markers', () => {
    const externalUrl = 'https://example.com/thumbnail.png';
    const inlineSvg = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E';

    function marker(url: string) {
      return (component as any).createMarkerElement({
        url: 'https://example.com',
        origin: '',
        tags: ['plugin/thumbnail'],
        plugins: { 'plugin/thumbnail': { url } },
      } as Ref) as HTMLElement;
    }

    it('does not render marker images without the image plugin', () => {
      vi.spyOn((component as any).admin, 'getPlugin').mockImplementation(plugin =>
        plugin === 'plugin/thumbnail' ? { config: { proxy: true } } : undefined);
      const proxy = vi.spyOn((component as any).proxy, 'getFetch');

      expect(marker(externalUrl).style.backgroundImage).toBe('');
      expect(proxy).not.toHaveBeenCalled();
    });

    it('renders inline SVG marker images without the image plugin', () => {
      vi.spyOn((component as any).admin, 'getPlugin').mockImplementation(plugin =>
        plugin === 'plugin/thumbnail' ? { config: { proxy: true } } : undefined);
      const proxy = vi.spyOn((component as any).proxy, 'getFetch');

      expect(marker(inlineSvg).style.backgroundImage).toContain('data:image/svg+xml');
      expect(proxy).not.toHaveBeenCalled();
    });
  });

  describe('saved view', () => {
    let jumpTo: ReturnType<typeof vi.fn>;
    let router: Router;

    beforeEach(async () => {
      router = TestBed.inject(Router);
      await router.navigateByUrl('/?map=1,2,3');
      fixture.componentRef.setInput('saveView', true);
      jumpTo = vi.fn();
      (component as any).map = {
        jumpTo,
        off: vi.fn(),
        remove: vi.fn(),
        getCenter: () => ({ wrap: () => ({ lng: 10, lat: 20 }) }),
        getZoom: () => 5,
        getBounds: () => ({ getWest: () => 0, getSouth: () => 0, getEast: () => 1, getNorth: () => 1 }),
      };
    });

    it('keeps the current view when navigating with the old view', async () => {
      await router.navigate([], { queryParams: { filter: 'x' }, queryParamsHandling: 'merge' });
      expect(jumpTo).not.toHaveBeenCalled();
      expect(TestBed.inject(Location).path()).toContain('map=10,20,5');
    });

    it('moves to the view of a link', async () => {
      await router.navigateByUrl('/?map=4,5,6');
      expect(jumpTo).toHaveBeenCalledWith({ center: [4, 5], zoom: 6 });
    });
  });

  describe('page', () => {
    it('keeps the map while the next page loads', () => {
      const page = Page.of<Ref>([]);
      fixture.componentRef.setInput('page', page);
      fixture.detectChanges();
      fixture.componentRef.setInput('page', undefined);
      fixture.detectChanges();
      expect(component.shownPage()).toBe(page);
    });

    it('should fetch source refs for bare repost map data', () => {
      const repostRef: Ref = {
        url: 'tag:/repost/1',
        origin: '',
        tags: ['plugin/repost'],
        sources: ['https://example.com/original'],
      };
      const sourceRef: Ref = {
        url: 'https://example.com/original',
        origin: '',
        tags: ['plugin/geo', 'plugin/geo/point'],
        title: 'Original title',
        sources: ['https://example.com/source-source'],
        plugins: {
          'plugin/geo/point': {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [1, 2] },
            properties: {},
          },
        },
      };

      fixture.componentRef.setInput('page', Page.of([repostRef]));
      fixture.detectChanges();

      const req = http.expectOne(request =>
        request.url.endsWith('/api/v1/ref/page')
        && request.params.get('url') === sourceRef.url
        && request.params.get('size') === '1'
      );
      req.flush(Page.of([sourceRef]));

      expect(component.mapData()).toEqual([[
        expect.objectContaining({
          url: repostRef.url,
          title: sourceRef.title,
          sources: sourceRef.sources,
        }),
        repostRef,
      ]]);
    });

    it('should keep repost geo data when resolving a bare repost source ref', () => {
      const repostPoint = {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [1, 2] },
        properties: {},
      };
      const sourcePoint = {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [3, 4] },
        properties: {},
      };
      const repostRef: Ref = {
        url: 'tag:/repost/1',
        origin: '',
        tags: ['plugin/repost', 'plugin/geo', 'plugin/geo/point'],
        sources: ['https://example.com/original'],
        plugins: {
          'plugin/geo/point': repostPoint,
        },
      };
      const sourceRef: Ref = {
        url: 'https://example.com/original',
        origin: '',
        tags: ['plugin/geo', 'plugin/geo/point', 'plugin/geo/polygon', 'article'],
        title: 'Original title',
        plugins: {
          'plugin/geo/point': sourcePoint,
          'plugin/thumbnail': { emoji: '🗺️' },
        },
      };

      fixture.componentRef.setInput('page', Page.of([repostRef]));
      fixture.detectChanges();

      const req = http.expectOne(request =>
        request.url.endsWith('/api/v1/ref/page')
        && request.params.get('url') === sourceRef.url
      );
      req.flush(Page.of([sourceRef]));

      const [ref, bareRepost] = component.mapData()[0];
      expect(ref).toEqual(expect.objectContaining({
        url: repostRef.url,
        title: sourceRef.title,
      }));
      expect(bareRepost).toBe(repostRef);
      expect(ref.tags).toEqual(expect.arrayContaining(['article', 'plugin/geo', 'plugin/geo/point']));
      expect(ref.tags).not.toContain('plugin/geo/polygon');
      expect(ref.plugins?.['plugin/geo/point']).toBe(repostPoint);
      expect(ref.plugins?.['plugin/thumbnail']).toEqual(sourceRef.plugins!['plugin/thumbnail']);
    });

    it('should keep non-bare repost map entries unchanged', () => {
      const repostRef: Ref = {
        url: 'tag:/repost/1',
        origin: '',
        tags: ['plugin/repost', 'plugin/geo', 'plugin/geo/point'],
        sources: ['https://example.com/original'],
        title: 'Repost title',
        plugins: {
          'plugin/geo/point': {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [1, 2] },
            properties: {},
          },
        },
      };

      fixture.componentRef.setInput('page', Page.of([repostRef]));
      fixture.detectChanges();

      expect(component.mapData()).toEqual([[repostRef]]);
    });

    it('should cancel previous bare repost source fetches when page changes', () => {
      const firstRepost: Ref = {
        url: 'tag:/repost/1',
        origin: '',
        tags: ['plugin/repost'],
        sources: ['https://example.com/first'],
      };
      const secondRepost: Ref = {
        url: 'tag:/repost/2',
        origin: '',
        tags: ['plugin/repost'],
        sources: ['https://example.com/second'],
      };
      const secondSource: Ref = {
        url: 'https://example.com/second',
        origin: '',
        tags: ['plugin/geo', 'plugin/geo/point'],
        title: 'Second original',
        plugins: {
          'plugin/geo/point': {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [3, 4] },
            properties: {},
          },
        },
      };

      fixture.componentRef.setInput('page', Page.of([firstRepost]));
      fixture.detectChanges();
      const firstReq = http.expectOne(request =>
        request.url.endsWith('/api/v1/ref/page')
        && request.params.get('url') === firstRepost.sources![0]
      );

      fixture.componentRef.setInput('page', Page.of([secondRepost]));
      fixture.detectChanges();

      expect(firstReq.cancelled).toBe(true);
      const secondReq = http.expectOne(request =>
        request.url.endsWith('/api/v1/ref/page')
        && request.params.get('url') === secondRepost.sources![0]
      );
      secondReq.flush(Page.of([secondSource]));

      expect(component.mapData()).toEqual([[
        expect.objectContaining({
          url: secondRepost.url,
          title: secondSource.title,
        }),
        secondRepost,
      ]]);
      expect(component.mapData().some(([ref]) => ref.url === firstRepost.sources![0])).toBe(false);
    });
  });
});

describe('minimalLngInterval', () => {
  it('should return plain interval when not crossing antimeridian', () => {
    expect(minimalLngInterval([10, -20, 5])).toEqual([-20, 10]);
  });

  it('should cross the antimeridian when shorter', () => {
    expect(minimalLngInterval([179, -179])).toEqual([179, 181]);
  });

  it('should handle a single longitude', () => {
    expect(minimalLngInterval([42])).toEqual([42, 42]);
  });
});

describe('map view URL param', () => {
  it('should round trip a view', () => {
    const value = formatMapView({ center: [-63.5712345, 44.6512345], zoom: 9.876 });
    expect(value).toBe('-63.57123,44.65123,9.88');
    expect(parseMapView(value)).toEqual({ center: [-63.57123, 44.65123], zoom: 9.88 });
  });

  it('should ignore invalid views', () => {
    expect(parseMapView(undefined)).toBeUndefined();
    expect(parseMapView('')).toBeUndefined();
    expect(parseMapView('1,2')).toBeUndefined();
    expect(parseMapView('1,,3')).toBeUndefined();
    expect(parseMapView('a,2,3')).toBeUndefined();
    expect(parseMapView('0,91,3')).toBeUndefined();
    expect(parseMapView('181,0,3')).toBeUndefined();
    expect(parseMapView('0,0,30')).toBeUndefined();
  });
});
