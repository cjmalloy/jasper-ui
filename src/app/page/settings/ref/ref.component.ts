import { Component, computed, effect, inject, viewChild } from '@angular/core';
import { castArray, flatMap, without } from 'lodash-es';
import { RefListComponent } from '../../../component/ref/ref-list/ref-list.component';
import { HasChanges } from '../../../guard/pending-changes.guard';
import { Config } from '../../../model/tag';
import { AdminService } from '../../../service/admin.service';
import { AuthzService } from '../../../service/authz.service';
import { ModService } from '../../../service/mod.service';
import { QueryStore } from '../../../store/query';
import { Store } from '../../../store/store';
import { getArgs } from '../../../util/query';
import { isPlugin } from '../../../util/tag';

@Component({
  selector: 'app-settings-ref-page',
  templateUrl: './ref.component.html',
  styleUrls: ['./ref.component.scss'],
  imports: [RefListComponent],
})
export class SettingsRefPage implements HasChanges {
  private mod = inject(ModService);
  private admin = inject(AdminService);
  private auth = inject(AuthzService);
  store = inject(Store);
  query = inject(QueryStore);


  /**
   * The plugins and templates merged into this settings tab, or the plugin for the route.
   */
  readonly plugins = computed<Config[]>(() => {
    const group = this.store.view.settingsGroup();
    if (group.length) return group;
    const plugin = this.admin.getPlugin(this.store.view.settingsTag());
    return plugin ? [plugin] : [];
  });
  readonly plugin = computed(() => this.plugins()[0]);
  /**
   * Tags listed in this settings tab. Templates also list their protected tag.
   */
  readonly tags = computed(() => {
    const plugins = this.plugins();
    if (!plugins.length) return [{ tag: this.store.view.settingsTag(), origin: '' }];
    return flatMap(plugins, p => isPlugin(p.tag)
      ? [{ tag: p.tag, origin: p.origin || '' }]
      : [{ tag: p.tag, origin: p.origin || '' }, { tag: '+' + p.tag, origin: p.origin || '' }]);
  });
  readonly writeAccess = computed(() => this.tags().some(t => this.auth.canAddTag(t.tag)));
  /**
   * Events fired by the load defaults button, skipping functions that are not installed.
   */
  readonly defaultsEvents = computed(() => this.plugins()
    .filter(p => p.config?.defaultsEvent)
    .map(p => ({
      config: p,
      events: castArray(p.config!.defaultsEvent!).filter(e => !e.startsWith('post:') || this.admin.getTemplate(e.substring('post:'.length))),
    }))
    .filter(d => d.events.length));
  readonly hasClearCache = computed(() => this.plugins().find(p => p.config?.hasClearCache)?.config?.hasClearCache);
  readonly settingsQuery = computed(() => {
    const remotes = this.store.view.showRemotes();
    return this.tags().map(t => t.tag + (remotes ? '' : (t.origin || '@'))).join('|');
  });

  readonly list = viewChild<RefListComponent>('list');

  constructor() {
    const mod = this.mod;
    const store = this.store;

    mod.setTitle($localize`Settings: `);
    store.view.clear(['metadata->newResponse']);
    // Sync the document title
    effect(() => this.mod.setTitle($localize`Settings: ${this.plugin()?.config?.settings || this.store.view.settingsTag()}`));
    this.query.watch(() => getArgs(
      this.settingsQuery(),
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
    for (const { config, events } of this.defaultsEvents()) {
      if (config.config?.defaultsConfirm && !confirm(config.config.defaultsConfirm)) continue;
      for (const e of events) this.store.eventBus.fire(e);
    }
  }

  clearCache() {
    for (const p of this.plugins().filter(p => p.config?.hasClearCache)) {
      if (!p.config?.clearCacheConfirm || confirm(p.config.clearCacheConfirm)) {
        this.store.eventBus.fire(p.tag + ':clear-cache');
      }
    }
  }
}
