import { Component, computed, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { uniqBy, without } from 'lodash-es';
import { catchError, of } from 'rxjs';
import { RefListComponent } from '../../../component/ref/ref-list/ref-list.component';
import { HasChanges } from '../../../guard/pending-changes.guard';
import { Mod } from '../../../model/tag';
import { AdminService } from '../../../service/admin.service';
import { AuthzService } from '../../../service/authz.service';
import { ModService } from '../../../service/mod.service';
import { QueryStore } from '../../../store/query';
import { Store } from '../../../store/store';
import { getArgs } from '../../../util/query';
import { hasTag } from '../../../util/tag';

export const PROMPT_TAG = '+system/prompt';

@Component({
  selector: 'app-settings-prompt-page',
  templateUrl: './prompt.component.html',
  imports: [RefListComponent],
})
export class SettingsPromptPage implements HasChanges {
  private mod = inject(ModService);
  private admin = inject(AdminService);
  private auth = inject(AuthzService);
  store = inject(Store);
  query = inject(QueryStore);

  private readonly bundled = toSignal(this.admin.loadBundled$().pipe(catchError(() => of([] as Mod[]))), { initialValue: [] as Mod[] });
  /**
   * System prompts bundled with the installed mods.
   */
  readonly defaults = computed(() => uniqBy(this.bundled()
    .filter(m => m.plugin?.some(p => this.admin.getPlugin(p.tag)) || m.template?.some(t => this.admin.getTemplate(t.tag)))
    .flatMap(m => m.defaultRefs || [])
    .filter(ref => hasTag(PROMPT_TAG, ref)), 'url'));
  readonly writeAccess = computed(() => this.auth.canAddTag(PROMPT_TAG));

  readonly list = viewChild<RefListComponent>('list');

  constructor() {
    this.mod.setTitle($localize`Settings: System Prompts`);
    this.store.view.clear(['metadata->newResponse']);
    this.query.watch(() => getArgs(
      PROMPT_TAG + (this.store.view.showRemotes() ? '' : (this.store.account.origin() || '@')),
      this.store.view.sort(),
      [...without(this.store.view.filter(), 'obsolete', '!obsolete'), '!obsolete'],
      this.store.view.search(),
      this.store.view.pageNumber(),
      this.store.view.pageSize(),
    ));
  }

  saveChanges() {
    const list = this.list();
    return !list || list.saveChanges();
  }

  loadDefaults() {
    if (!confirm($localize`Warning!
 This will load in the default system prompts.
 If you have customized a default system prompt your changes will be overwritten.`)) return;
    this.admin.loadDefaultRefs$(this.defaults()).subscribe(() => this.query.refresh());
  }
}
