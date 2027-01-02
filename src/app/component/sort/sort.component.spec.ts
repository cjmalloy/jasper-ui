/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AdminService } from '../../service/admin.service';
import { SortComponent } from './sort.component';

describe('SortComponent', () => {
  let component: SortComponent;
  let fixture: ComponentFixture<SortComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SortComponent],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SortComponent);
    component = fixture.componentInstance;
    component.sorts.set(['modified']);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should only offer the sort columns of the entity', () => {
    const admin = TestBed.inject(AdminService);
    vi.spyOn(admin, 'tagSorts').mockReturnValue(<any[]> [
      { sort: 'tag:len' }, { sort: 'name' }, { sort: 'published' as any }, { sort: 'tags:len' as any },
      { sort: 'config->version:num' }, { sort: 'external->ids:len' as any }, { sort: 'schema->x' as any },
    ]);
    vi.spyOn(admin, 'refSorts').mockReturnValue(<any[]> [{ sort: 'tags:len' }, { sort: 'published' }]);
    const offered = (type: string) => {
      const f = TestBed.createComponent(SortComponent);
      f.componentRef.setInput('type', type);
      return f.componentInstance.allSorts().map(s => s.value);
    };
    expect(offered('ref')).toEqual(['tags:len', 'published']);
    expect(offered('ext')).toEqual(['tag:len', 'name', 'config->version:num']);
    expect(offered('user')).toEqual(['tag:len', 'name', 'external->ids:len']);
    expect(offered('plugin')).toEqual(['tag:len', 'name', 'config->version:num', 'schema->x']);
    expect(offered('template')).toEqual(['tag:len', 'name', 'config->version:num', 'schema->x']);
  });

  it('should show a sort that is only in the URL with a generated label', () => {
    vi.spyOn(TestBed.inject(AdminService), 'getPlugin').mockImplementation(tag => tag === 'plugin/duration' ? <any> { tag, name: '⏱️ Duration' } : undefined);
    component.sorts.set(['tags->plugin/duration:dur,DESC', 'modified']);
    const sort = component.allSorts().find(s => s.value === 'tags->plugin/duration:dur');
    expect(sort?.label).toBe('⏱️ Duration');
    expect(component.allSorts().filter(s => s.value === 'modified').length).toBe(1);
  });

  it('should edit the point of a distance sort in place of the menu sort', () => {
    vi.spyOn(TestBed.inject(AdminService), 'refSorts').mockReturnValue(<any[]> [{ sort: 'plugins->plugin/geo/point:geo(-64;45)', label: '📍️ distance' }]);
    fixture = TestBed.createComponent(SortComponent);
    component = fixture.componentInstance;
    component.sorts.set(['plugins->plugin/geo/point:geo(-63;44),ASC']);
    fixture.detectChanges();
    expect(component.allSorts().map(s => [s.value, s.label])).toEqual([['plugins->plugin/geo/point:geo(-63;44)', '📍️ distance']]);
    expect(fixture.nativeElement.querySelector('.geo-value')).toBeTruthy();
    component.setGeoPoint(0, '-62;43');
    expect(component.sorts()).toEqual(['plugins->plugin/geo/point:geo(-62;43),ASC']);
  });

  it('should keep the decimals of a distance sort point', () => {
    expect(component.geoPoint('plugins->plugin/geo/point:geo(0.0000001;45),DESC')).toBe('0.0000001;45');
  });

  it('should sort a new distance sort from the current location', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any));
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
    try {
      component.addSort('plugins->plugin/geo/point:geo(-64;45)');
      await vi.waitFor(() => expect(component.sorts()).toEqual(['modified', 'plugins->plugin/geo/point:geo(-63.5;44.6),ASC']));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('should locate the newly added copy of a distance sort', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any));
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
    try {
      component.sorts.set(['plugins->plugin/geo/point:geo(-64;45),ASC']);
      component.addSort('plugins->plugin/geo/point:geo(-64;45)');
      await vi.waitFor(() => expect(component.sorts()).toEqual([
        'plugins->plugin/geo/point:geo(-64;45),ASC',
        'plugins->plugin/geo/point:geo(-63.5;44.6),ASC',
      ]));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('should cancel the location of a distance sort removed while waiting', async () => {
    let ok!: PositionCallback;
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (cb: PositionCallback) => ok = cb } });
    try {
      component.sorts.set(['plugins->plugin/geo/point:geo(-64;45),ASC']);
      component.addSort('plugins->plugin/geo/point:geo(-64;45)');
      component.removeSort(1);
      ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any);
      await new Promise(r => setTimeout(r));
      expect(component.sorts()).toEqual(['plugins->plugin/geo/point:geo(-64;45),ASC']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('should locate each distance sort added while waiting', async () => {
    const oks: PositionCallback[] = [];
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (cb: PositionCallback) => oks.push(cb) } });
    try {
      component.sorts.set([]);
      component.addSort('plugins->plugin/geo/point:geo(-64;45)');
      component.addSort('plugins->plugin/geo/point:geo(-64;45)');
      oks.forEach(ok => ok({ coords: { longitude: -63.5, latitude: 44.6 } } as any));
      await vi.waitFor(() => expect(component.sorts()).toEqual([
        'plugins->plugin/geo/point:geo(-63.5;44.6),ASC',
        'plugins->plugin/geo/point:geo(-63.5;44.6),ASC',
      ]));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('should apply a pending location to the distance sort after it is moved', async () => {
    let locate!: PositionCallback;
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (cb: PositionCallback) => locate = cb } });
    try {
      component.addSort('plugins->plugin/geo/point:geo(-64;45)');
      const navigate = vi.spyOn(component.router, 'navigate');
      component.dropSort({ previousIndex: 1, currentIndex: 0, isPointerOverContainer: false });
      expect(navigate).not.toHaveBeenCalled();

      component.dropSort({ previousIndex: 1, currentIndex: 0, isPointerOverContainer: true });
      expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
        queryParams: { sort: ['plugins->plugin/geo/point:geo(-64;45),ASC', 'modified'], pageNumber: null },
      }));
      locate({ coords: { longitude: -63.5, latitude: 44.6 } } as GeolocationPosition);
      await vi.waitFor(() => expect(component.sorts()).toEqual(['plugins->plugin/geo/point:geo(-63.5;44.6),ASC', 'modified']));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('should not name a tag after an Object property', () => {
    component.sorts.set(['tags->constructor']);
    expect(component.allSorts().find(s => s.value === 'tags->constructor')?.label).toBe('#constructor');
  });
});
