/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { config as rxConfig } from 'rxjs';

import { BusService } from '../bus.service';
import { RefService } from './ref.service';

describe('RefService', () => {
  let service: RefService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(RefService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('ignores reload events without a ref', async () => {
    const unhandled = vi.fn();
    rxConfig.onUnhandledError = unhandled;
    try {
      TestBed.inject(BusService).fireEntity('reload', { user: { tag: '+user/bob' } as any });
      await new Promise(r => setTimeout(r));
    } finally {
      rxConfig.onUnhandledError = null;
    }
    expect(unhandled).not.toHaveBeenCalled();
  });
});
