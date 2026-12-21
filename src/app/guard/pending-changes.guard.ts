import { inject } from '@angular/core';
import { CanDeactivateFn, Router } from '@angular/router';

export interface HasChanges {
  saveChanges: () => Promise<boolean> | boolean;
}

export const pendingChangesGuard: CanDeactivateFn<HasChanges> = async (component, currentRoute, currentState, nextState) => {
  // Back from a same page history entry (such as fullscreen) does not leave the page
  if (inject(Router).currentNavigation()?.trigger === 'popstate' && currentState.url === nextState.url) return true;
  if (!component?.saveChanges || await component.saveChanges()) return true;
  return confirm($localize`Discard draft?`);
};
