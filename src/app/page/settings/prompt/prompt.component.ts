import { Component, computed, inject, viewChild } from '@angular/core';
import { uniqBy, without } from 'lodash-es';
import { RefListComponent } from '../../../component/ref/ref-list/ref-list.component';
import { HasChanges } from '../../../guard/pending-changes.guard';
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

  /**
   * System prompts from the default Refs of installed plugins and templates.
   */
  readonly defaults = computed(() => {
    const status = this.admin.status();
    return uniqBy([...Object.values(status.plugins), ...Object.values(status.templates)]
      .flatMap(c => c?.config?.defaultRefs || [])
      .filter(ref => hasTag(PROMPT_TAG, ref)), 'url');
  });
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
