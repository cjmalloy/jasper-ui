/// <reference types="vitest/globals" />
import { TestBed } from '@angular/core/testing';
import { CanDeactivateFn, Router, RouterStateSnapshot } from '@angular/router';

import { HasChanges, pendingChangesGuard } from './pending-changes.guard';

describe('pendingChangesGuard', () => {
  const executeGuard: CanDeactivateFn<HasChanges> = (...guardParameters) =>
      TestBed.runInInjectionContext(() => pendingChangesGuard(...guardParameters));
  const state = (url: string) => ({ url }) as RouterStateSnapshot;
  const dirty: HasChanges = { saveChanges: () => false };
  let trigger: string;

  beforeEach(async () => {
    trigger = 'imperative';
    await TestBed.configureTestingModule({
      providers: [{ provide: Router, useValue: { currentNavigation: () => ({ trigger }) } }],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(false);
  });

  it('asks to discard a draft when leaving', async () => {
    expect(await executeGuard(dirty, null!, state('/tag/a'), state('/tag/b'))).toBe(false);
    expect(window.confirm).toHaveBeenCalled();
  });

  it('does not ask when back stays on the same page', async () => {
    trigger = 'popstate';
    expect(await executeGuard(dirty, null!, state('/tag/a'), state('/tag/a'))).toBe(true);
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('asks when back leaves the page', async () => {
    trigger = 'popstate';
    expect(await executeGuard(dirty, null!, state('/tag/a'), state('/tag/b'))).toBe(false);
    expect(window.confirm).toHaveBeenCalled();
  });
});
