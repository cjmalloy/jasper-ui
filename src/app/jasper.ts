import type { ActionService } from './service/action.service';
import type { BackupService } from './service/api/backup.service';
import type { ExtService } from './service/api/ext.service';
import type { FnService } from './service/api/fn.service';
import type { GraphService } from './service/api/graph.service';
import type { OriginService } from './service/api/origin.service';
import type { PluginService } from './service/api/plugin.service';
import type { ProfileService } from './service/api/profile.service';
import type { ProxyService } from './service/api/proxy.service';
import type { RefService } from './service/api/ref.service';
import type { TaggingService } from './service/api/tagging.service';
import type { TemplateService } from './service/api/template.service';
import type { UserService } from './service/api/user.service';
import type { BusService } from './service/bus.service';
import type { ConfigService } from './service/config.service';
import type { Store } from './store/store';
import type { lib, libs, libSync } from './util/lib';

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
