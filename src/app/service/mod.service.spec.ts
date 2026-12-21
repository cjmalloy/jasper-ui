/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { lib, libSync, setLibRefFetcher } from '../util/lib';
import { AdminService } from './admin.service';
import { FnService } from './api/fn.service';
import { BusService } from './bus.service';

import { ModService } from './mod.service';

describe('ModService', () => {
  let service: ModService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(ModService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should expose window.jasper', () => {
    expect(window.jasper.lib).toBe(lib);
    expect(window.jasper.bus).toBe(TestBed.inject(BusService));
    expect(window.jasper.api.fn).toBe(TestBed.inject(FnService));
  });

  it('should load config.libs in order before snippets', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }));
    const admin = TestBed.inject(AdminService);
    const dep = 'dep' + Math.random();
    vi.spyOn(admin, 'configProperty').mockImplementation((name: string) => name === 'libs'
      ? [{ tag: 'plugin/a', config: { libs: [{ ref: 'cache:' + dep, name: dep }] } }, { tag: 'plugin/b', config: { libs: [{ ref: 'cache:user' + dep, name: 'user' + dep }] } }] as any
      : [] as any);
    setLibRefFetcher(ref => ref === 'cache:' + dep
      ? new Promise(r => setTimeout(() => r('exports.x = 2;'), 20))
      : Promise.resolve(`exports.y = require("${dep}").x * 3;`));
    await firstValueFrom(service.init$);
    expect(libSync('user' + dep).y).toBe(6);
    vi.unstubAllGlobals();
  });
});
