/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { AdminService } from '../../service/admin.service';
import { EditorService } from '../../service/editor.service';
import { Store } from '../../store/store';
import { FilterComponent } from './filter.component';

describe('FilterComponent', () => {
  let component: FilterComponent;
  let fixture: ComponentFixture<FilterComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FilterComponent],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(FilterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('value filters', () => {
    it('replaces the value and keeps the sort column', () => {
      component.filters.set(['query/science', 'tags->plugin/duration:dur/before/pt5m']);
      component.setValue(1, 'tags->plugin/duration:dur/before/pt5m', 'pt1h');
      expect(component.filters()).toEqual(['query/science', 'tags->plugin/duration:dur/before/pt1h']);
    });

    it('edits the value of any column filter', () => {
      fixture.componentRef.setInput('type', 'ref');
      component.filters.set(['tags:len/after/3' as any]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.value-filter')).toBeTruthy();
      component.setValue(0, 'tags:len/after/3' as any, '5');
      expect(component.filters()).toEqual(['tags:len/after/5']);
    });
  });

  describe('geo filters', () => {
    const near = 'plugins->plugin/geo/point:geo/near/-64;45;50000';

    afterEach(() => vi.unstubAllGlobals());

    it('edits the value and keeps the mod option', () => {
      vi.spyOn(TestBed.inject(AdminService), 'filters').mockReturnValue([{ geo: 'plugins->plugin/geo/point:geo', near: '-64;45;50000', label: '📍️ near' }]);
      fixture.componentRef.setInput('type', 'ref');
      component.filters.set([near as any]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.geo-value')).toBeTruthy();
      component.setGeo(0, near as any, '-63;44;1000');
      const edited = 'plugins->plugin/geo/point:geo/near/-63;44;1000';
      expect(component.filters()).toEqual([edited]);
      const options = component.allFilters().flatMap(g => g.filters);
      expect(options.find(i => i.filter === edited)?.label).toBe('📍️ near');
      expect(options.some(i => i.filter === near)).toBe(false);
    });

    it('labels a geo filter only in the URL', () => {
      fixture.componentRef.setInput('type', 'ref');
      component.filters.set(['plugins->plugin/geo/point:geo/bbox/-1;-1;1;1' as any]);
      expect(component.allFilters().flatMap(g => g.filters).find(i => i.filter === 'plugins->plugin/geo/point:geo/bbox/-1;-1;1;1')?.label)
        .toBe('#plugin/geo/point in area');
    });

    it('types the value without the map mod', () => {
      fixture.componentRef.setInput('type', 'ref');
      component.filters.set([near as any]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.geo-value .geo-lon').value).toBe('-64');
      expect(component.allFilters().flatMap(g => g.filters).some(i => i.filter === near)).toBe(true);
    });

    it('moves a new filter to the current location', async () => {
      const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any));
      vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
      component.addFilter(near as any);
      await vi.waitFor(() => expect(component.filters()).toEqual(['plugins->plugin/geo/point:geo/near/-63.5;44.6;50000']));
    });

    it('moves a new filter to the map being viewed without asking for location', () => {
      const getCurrentPosition = vi.fn();
      vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
      const view = TestBed.inject(Store).view;
      view.liveMapView.set('-63.5,44.6,10');
      view.liveMapBounds.set([-64, 44, -63, 45.2]);
      component.addFilter('plugins->plugin/geo/point:geo/bbox/-66.5;43.4;-59.7;47.1' as any);
      component.addFilter(near as any);
      expect(component.filters()).toEqual([
        'plugins->plugin/geo/point:geo/bbox/-64;44;-63;45.2',
        'plugins->plugin/geo/point:geo/near/-63.5;44.6;50000',
      ]);
      expect(getCurrentPosition).not.toHaveBeenCalled();
    });

    it('cancels the location of a new filter removed while waiting', async () => {
      let ok!: PositionCallback;
      vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (cb: PositionCallback) => ok = cb } });
      component.filters.set([near as any]);
      component.addFilter(near as any);
      component.removeFilter(1);
      ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any);
      await new Promise(r => setTimeout(r));
      expect(component.filters()).toEqual([near]);
    });

    it('locates a new filter after an earlier one is removed', async () => {
      let ok!: PositionCallback;
      vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (cb: PositionCallback) => ok = cb } });
      component.filters.set([near as any]);
      component.addFilter(near as any);
      component.removeFilter(0);
      ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any);
      await vi.waitFor(() => expect(component.filters()).toEqual(['plugins->plugin/geo/point:geo/near/-63.5;44.6;50000']));
    });

    it('locates each new filter added while waiting', async () => {
      const oks: PositionCallback[] = [];
      vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (cb: PositionCallback) => oks.push(cb) } });
      component.addFilter(near as any);
      component.addFilter(near as any);
      oks.forEach(ok => ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any));
      await vi.waitFor(() => expect(component.filters()).toEqual([
        'plugins->plugin/geo/point:geo/near/-63.5;44.6;50000',
        'plugins->plugin/geo/point:geo/near/-63.5;44.6;50000',
      ]));
    });

    it('keeps a new filter without location permission', async () => {
      const getCurrentPosition = vi.fn((ok: PositionCallback, err: PositionErrorCallback) => err({ message: 'denied' } as any));
      vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
      component.addFilter(near as any);
      await Promise.resolve();
      expect(getCurrentPosition).toHaveBeenCalled();
      expect(component.filters()).toEqual([near]);
    });
  });

  describe('value filter options', () => {
    const options = () => component.allFilters().flatMap(g => g.filters).map(i => i.filter);

    it('keeps an option for each repeated bound', () => {
      component.filters.set(['tags->plugin/duration:dur/after/pt5m', 'tags->plugin/duration:dur/after/pt1m']);
      expect(options()).toContain('tags->plugin/duration:dur/after/pt5m');
      expect(options()).toContain('tags->plugin/duration:dur/after/pt1m');
    });

    it('does not duplicate an option', () => {
      component.filters.set(['tags->plugin/duration:dur/after/pt5m', 'tags->plugin/duration:dur/after/pt5m']);
      expect(options().filter(f => f === 'tags->plugin/duration:dur/after/pt5m').length).toBe(1);
    });
  });

  describe('URL only filter labels', () => {
    const label = (filter: string) => component.allFilters().flatMap(g => g.filters).find(i => i.filter === filter)?.label;

    it('names the plugin a value filter reads', () => {
      vi.spyOn(TestBed.inject(AdminService), 'getPlugin').mockImplementation(tag => tag === 'plugin/duration' ? <any> { tag, name: '⏱️ Duration' } : undefined);
      component.filters.set(['tags->plugin/duration:dur/after/pt5m']);
      expect(label('tags->plugin/duration:dur/after/pt5m')).toBe('⏱️ Duration >');
    });

    it('uses the label of a known sort for the column', () => {
      vi.spyOn(TestBed.inject(AdminService), 'refSorts').mockReturnValue(<any[]> [{ sort: 'tags:len', label: '🏷️ tags' }]);
      fixture.componentRef.setInput('type', 'ref');
      component.filters.set(['tags:len/after/3' as any]);
      expect(label('tags:len/after/3')).toBe('🏷️ tags >');
    });

    it('names the tags in a query from their Ext', () => {
      vi.spyOn(TestBed.inject(EditorService), 'getTagNames').mockReturnValue(of(new Map([['science', '🔬️ Science']])));
      component.filters.set(['query/science:!funny']);
      TestBed.tick();
      expect(label('query/science:!funny')).toBe('🔬️ Science:!funny');
    });

    it('does not name a tag after an Object property', () => {
      component.filters.set(['query/constructor']);
      TestBed.tick();
      expect(label('query/constructor')).toBe('constructor');
    });

    it('only offers column filters the page sends', () => {
      fixture.componentRef.setInput('type', 'ref');
      component.filters.set(['config->pinned:len/after/2' as any, 'tag:len/after/2' as any, 'tags->plugin/x:len/after/1' as any]);
      expect(label('config->pinned:len/after/2')).toBeUndefined();
      expect(label('tags->plugin/x:len/after/1')).toBeUndefined();
      expect(label('tag:len/after/2')).toBeDefined();
      fixture.componentRef.setInput('type', 'ext');
      component.filters.set(['tag:len/after/2' as any, 'tags:len/after/2' as any]);
      expect(label('tag:len/after/2')).toBeDefined();
      expect(label('tags:len/after/2')).toBeUndefined();
    });
  });
});
