/// <reference types="vitest/globals" />
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';
import { IdlePreloading, PRELOAD_CONCURRENCY } from './preloading';

describe('IdlePreloading', () => {
  let stable: () => void;
  let strategy: IdlePreloading;

  beforeEach(() => {
    const whenStable = new Promise<void>(r => stable = r);
    TestBed.configureTestingModule({
      providers: [
        { provide: ApplicationRef, useValue: { whenStable: () => whenStable } },
      ],
    });
    strategy = TestBed.inject(IdlePreloading);
  });

  afterEach(() => {
    delete (navigator as any).connection;
  });

  function loader() {
    const done = new Subject<void>();
    let started = false;
    const load = () => new Observable<void>(sub => {
      started = true;
      return done.subscribe(sub);
    });
    return { load, done, started: () => started };
  }

  it('should wait until stable and idle, then load a few at a time', async () => {
    const loads = [loader(), loader(), loader()];
    loads.forEach(l => strategy.preload({ path: 'x', loadComponent: () => null as any }, l.load).subscribe());
    await new Promise(r => setTimeout(r, 50));
    expect(loads.some(l => l.started())).toBe(false);

    stable();
    await vi.waitFor(() => expect(loads[0].started()).toBe(true), { timeout: 4000 });
    expect(loads.filter(l => l.started()).length).toBe(PRELOAD_CONCURRENCY);

    loads[0].done.complete();
    expect(loads[2].started()).toBe(true);
  });

  it('should skip preloading with data saver', async () => {
    (navigator as any).connection = { saveData: true };
    const l = loader();
    strategy.preload({ path: 'x', loadComponent: () => null as any }, l.load).subscribe();
    stable();
    await new Promise(r => setTimeout(r, 50));
    expect(l.started()).toBe(false);
  });
});
