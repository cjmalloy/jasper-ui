import { inject } from '@angular/core';
import { ActionService } from './service/action.service';
import { BackupService } from './service/api/backup.service';
import { ExtService } from './service/api/ext.service';
import { FnService } from './service/api/fn.service';
import { GraphService } from './service/api/graph.service';
import { OriginService } from './service/api/origin.service';
import { PluginService } from './service/api/plugin.service';
import { ProfileService } from './service/api/profile.service';
import { ProxyService } from './service/api/proxy.service';
import { RefService } from './service/api/ref.service';
import { TaggingService } from './service/api/tagging.service';
import { TemplateService } from './service/api/template.service';
import { UserService } from './service/api/user.service';
import { BusService } from './service/bus.service';
import { ConfigService } from './service/config.service';
import { Store } from './store/store';
import { lib, libs, libSync } from './util/lib';

/**
 * The window.jasper modding API.
 */
export interface Jasper {
  lib: typeof lib;
  libSync: typeof libSync;
  libs: typeof libs;
  config: ConfigService;
  store: Store;
  bus: BusService;
  /**
   * UI aware operations which fire events and refresh views.
   */
  actions: ActionService;
  /**
   * Raw server API. Requests go through the app HttpClient, so auth and CSRF are handled.
   */
  api: {
    refs: RefService;
    exts: ExtService;
    users: UserService;
    plugins: PluginService;
    templates: TemplateService;
    tagging: TaggingService;
    fn: FnService;
    origins: OriginService;
    proxy: ProxyService;
    graph: GraphService;
    backups: BackupService;
    profiles: ProfileService;
  };
}

declare global {
  interface Window {
    jasper: Jasper;
  }
}

/**
 * Expose window.jasper. Must be called in an injection context before mods load.
 */
export function initJasper() {
  window.jasper = {
    ...window.jasper,
    config: inject(ConfigService),
    store: inject(Store),
    bus: inject(BusService),
    actions: inject(ActionService),
    api: {
      refs: inject(RefService),
      exts: inject(ExtService),
      users: inject(UserService),
      plugins: inject(PluginService),
      templates: inject(TemplateService),
      tagging: inject(TaggingService),
      fn: inject(FnService),
      origins: inject(OriginService),
      proxy: inject(ProxyService),
      graph: inject(GraphService),
      backups: inject(BackupService),
      profiles: inject(ProfileService),
    },
  };
}
