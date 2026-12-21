import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { DefaultUrlSerializer, Routes, UrlSerializer, UrlTree } from '@angular/router';
import { conditionGuard } from './guard/condition.guard';
import { hasRoleGuard } from './guard/has-role.guard';
import { installedModGuard } from './guard/installed-mod.guard';
import { clearLastSelected } from './guard/last-selected.guard';
import { pendingChangesGuard } from './guard/pending-changes.guard';
import { AdminService } from './service/admin.service';
import { AuthzService } from './service/authz.service';
import { ExtPage } from './page/ext/ext.component';
import { HomePage } from './page/home/home.component';
import { InboxAlarmsPage } from './page/inbox/alarms/alarms.component';
import { InboxAllPage } from './page/inbox/all/all.component';
import { InboxDmsPage } from './page/inbox/dms/dms.component';
import { getInbox, InboxPage } from './page/inbox/inbox.component';
import { InboxModlistPage } from './page/inbox/modlist/modlist.component';
import { InboxRefPage } from './page/inbox/ref/ref.component';
import { InboxReportsPage } from './page/inbox/reports/reports.component';
import { InboxSentPage } from './page/inbox/sent/sent.component';
import { InboxUnreadPage } from './page/inbox/unread/unread.component';
import { LoginPage } from './page/login/login.component';
import { RefAltsComponent } from './page/ref/alts/alts.component';
import { RefCommentsComponent } from './page/ref/comments/comments.component';
import { RefErrorsComponent } from './page/ref/errors/errors.component';
import { RefPage } from './page/ref/ref.component';
import { RefResponsesComponent } from './page/ref/responses/responses.component';
import { RefSourcesComponent } from './page/ref/sources/sources.component';
import { RefSummaryComponent } from './page/ref/summary/summary.component';
import { RefThreadComponent } from './page/ref/thread/thread.component';
import { RefVersionsComponent } from './page/ref/versions/versions.component';
import { TagPage } from './page/tag/tag.component';
import { TagsPage } from './page/tags/tags.component';
import { UserPage } from './page/user/user.component';
import { parts } from './util/http';

// Browse URLs embed the target URL raw, so a trailing slash is significant
// (e.g. /browse/https://example.com/) and must not be stripped.
const BROWSE_STRIP_PATCHED = Symbol.for('jasper.browseStripTrailingSlash');
if (!(Location.stripTrailingSlash as any)[BROWSE_STRIP_PATCHED]) {
  const stripTrailingSlash = Location.stripTrailingSlash;
  const patched = (url: string) => {
    if (url.startsWith('/browse/')) return url;
    return stripTrailingSlash(url);
  };
  (patched as any)[BROWSE_STRIP_PATCHED] = true;
  Location.stripTrailingSlash = patched;
}

const dus = new DefaultUrlSerializer();
export class CustomUrlSerializer implements UrlSerializer {

  encodeTagParam(url: string) {
    let [path, search, hash] = parts(url);
    path = path.substring(1);
    path = path
      .replace(/%7C/gi, '|')
      .replace(/,/g, '|');
    path = encodeURIComponent(path)
        .replace(/\(/g, '%28')
        .replace(/\)/g, '%29');
    return path + this.getSearch(search) + hash;
  }

  /**
   * Also escape parentheses, which Angular would parse as outlets.
   */
  encodeBrowseParam(url: string) {
    return encodeURIComponent(url)
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29');
  }

  stripParam(url: string) {
    return parts(url)[0].substring(1);
  }

  getExtras(url: string) {
    let [_, search, hash] = parts(url);
    return this.getSearch(search) + hash;
  }

  getHash(url: string) {
    let [_, __, hash] = parts(url);
    return hash;
  }

  getSearch(search: string) {
    return search
      .replace(/%2F/g, '/')
      .replace(/%20/g, '+')
      .replace(/%7C/g, '|');
  }

  parse(url: string) {
    if (url.startsWith('/ref/')) {
      const refChildren = url.match(/^\/ref\/(\w\w+)\//);
      if (!refChildren?.length) {
        if (!/^\/ref\/e\//.test(url)) {
          return dus.parse('/ref/' + encodeURIComponent(url.substring('/ref/'.length)));
        } else {
          return dus.parse('/ref/' + this.stripParam(url.substring('/ref/e/'.length)) + this.getExtras(url));
        }
      }
      if (!/\/ref\/\w\w+\/e\//.test(url)) {
        return dus.parse('/ref/' + encodeURIComponent(url.substring('/ref/'.length + refChildren[1].length + 1)) + '/' + refChildren[1]);
      } else {
        return dus.parse('/ref/' + this.stripParam(url.substring('/ref/e/'.length + refChildren[1].length + 1)) + '/' + refChildren[1] + this.getExtras(url));
      }
    }
    if (url.startsWith('/browse/e/')) {
      return dus.parse('/browse/' + url.substring('/browse/e/'.length));
    }
    if (url.startsWith('/browse/')) {
      return dus.parse('/browse/' + this.encodeBrowseParam(url.substring('/browse/'.length)));
    }
    for (const page of ['/tag/', '/tags/', '/ext/', '/user/', '/inbox/ref/', '/settings/ref/']) {
      if (url.startsWith(page)) {
        return dus.parse(page + this.encodeTagParam(url.substring(page.length)));
      }
    }
    return dus.parse(url);
  }

  serialize(tree: UrlTree) {
    const url = dus.serialize(tree);
    if (tree.root.children.primary?.segments[0]?.path === 'ref' && tree.root.children.primary.segments.length === 2) {
      if (!this.getExtras(url) && !this.getHash(tree.root.children.primary.segments[1].path)) {
        return '/ref/' + tree.root.children.primary.segments[1].path;
      } else {
        return '/ref/e/' + encodeURIComponent(tree.root.children.primary.segments[1].path) + this.getExtras(url);
      }
    }
    if (tree.root.children.primary?.segments[0]?.path === 'ref' && tree.root.children.primary.segments.length === 3) {
      if (!this.getExtras(url) && !this.getHash(tree.root.children.primary.segments[1].path)) {
        return '/ref/' + tree.root.children.primary.segments[2].path + '/' + tree.root.children.primary.segments[1].path;
      } else {
        return '/ref/' + tree.root.children.primary.segments[2].path + '/e/' + encodeURIComponent(tree.root.children.primary.segments[1].path) + this.getExtras(url);
      }
    }
    if (tree.root.children.primary?.segments[0]?.path === 'browse' && tree.root.children.primary.segments.length === 2) {
      const target = tree.root.children.primary.segments[1].path;
      // The browser would normalize dot segments, backslashes and characters it percent-encodes in a raw target
      if (!this.getExtras(url) && !/(^|\/)(\.|%2e){1,2}(\/|$)/i.test(target.split(/[?#]/)[0]) && !/[\x00-\x20"'<>`{}\\\x7F-\uFFFF]/.test(target)) {
        return '/browse/' + tree.root.children.primary.segments[1].path;
      } else {
        return '/browse/e/' + this.encodeBrowseParam(tree.root.children.primary.segments[1].path) + this.getExtras(url);
      }
    }
    if (tree.root.children.primary?.segments[0]?.path === 'browse' && tree.root.children.primary.segments.length === 3) {
      return '/browse/e/' + this.encodeBrowseParam(tree.root.children.primary.segments[1].path) + '/' + tree.root.children.primary.segments[2].path + this.getExtras(url);
    }
    for (let page of ['tag', 'tags', 'ext', 'user', 'inbox/ref', 'settings/ref']) {
      const parts = (page.match(/\//g)?.length || 0) + 1;
      if ((tree.root.children.primary?.segments?.length || 0) <= parts) continue;
      const path = tree.root.children.primary.segments.slice(0, parts).map(s => s.path).join('/');
      if (path === page) {
        return `/${page}/` + tree.root.children.primary.segments[parts].path.replace(/\|/g, ',') + this.getExtras(url);
      }
    }
    let [path, search, hash] = parts(url);
    return path.substring(1) + this.getSearch(search) + hash;
  }
}


function _stripBasePath(basePath: string, url: string) {
  if (!basePath || !url.startsWith(basePath)) {
    return url;
  }
  const strippedUrl = url.substring(basePath.length);
  if (strippedUrl === '' || ['/', ';', '?', '#'].includes(strippedUrl[0])) {
    return strippedUrl;
  }
  return url;
}

const _normalize = Location.prototype.normalize;
Location.prototype.normalize = function(url) {
  const norm = _normalize.call(this, url);
  // @ts-ignore
  if (norm.startsWith('/ref/') && !/\/ref(\/\w\w+)?\/e\//.test(url)) return _stripBasePath(this._basePath, url);
  // @ts-ignore
  if (norm.startsWith('/browse/') && !norm.startsWith('/browse/e/')) return _stripBasePath(this._basePath, url);
  return norm;
};

const getSettings = () => {
  const auth = inject(AuthzService);
  return inject(AdminService).settings().find(p => auth.tagReadAccess(p.tag))?.tag || '';
};

export const routes: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'home', component: HomePage, canActivate: [installedModGuard('config/home', ['../all'])], canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
  { path: 'login', component: LoginPage },
  { path: 'all', redirectTo: 'tag/@*', pathMatch: 'full' },
  { path: 'tag', redirectTo: 'tag/@*', pathMatch: 'full' },
  { path: 'tag/:tag', component: TagPage, canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
  { path: 'tags', redirectTo: 'tags/@*', pathMatch: 'full' },
  { path: 'tags/:template', component: TagsPage, canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
  { path: 'ext', component: ExtPage },
  { path: 'ext/:tag', component: ExtPage, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
  { path: 'user', component: UserPage },
  { path: 'user/:tag', component: UserPage, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
  { path: 'browse', redirectTo: 'browse/wiki:Homepage', pathMatch: 'full' },
  { path: 'browse/:url', component: RefPage, canDeactivate: [pendingChangesGuard] },
  { path: 'browse/:url/comments', component: RefPage, canDeactivate: [pendingChangesGuard] },
  { path: 'browse/:url/thread', component: RefPage, canDeactivate: [pendingChangesGuard] },
  { path: 'browse/:url/:subview', redirectTo: 'ref/:url/:subview' },
  {
    path: 'ref/:url',
    component: RefPage,
    canDeactivate: [pendingChangesGuard],
    children: [
      { path: '', component: RefSummaryComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'comments', component: RefCommentsComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'thread', component: RefThreadComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'responses', component: RefResponsesComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'errors', component: RefErrorsComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'sources', component: RefSourcesComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'alts', component: RefAltsComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'versions', component: RefVersionsComponent, canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
    ],
  }, {
    path: 'inbox',
    component: InboxPage,
    children: [
      { path: '', redirectTo: 'dms', pathMatch: 'full' },
      { path: 'dms', component: InboxDmsPage, canActivate: [installedModGuard('dm', ['../modlist'])], canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'all', component: InboxAllPage, canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'unread', component: InboxUnreadPage, canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'sent', component: InboxSentPage, canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'alarms', component: InboxAlarmsPage, canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'modlist', component: InboxModlistPage, canActivate: [installedModGuard('_moderated', ['../reports'])], canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'reports', component: InboxReportsPage, canActivate: [installedModGuard('plugin/user/report', ['../ref', getInbox])], canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'ref/:tag', component: InboxRefPage, canActivate: [conditionGuard(getInbox, ['../../alarms'])], canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
    ],
  },
  { path: 'submit', loadComponent: () => import('./page/submit/submit.component').then(m => m.SubmitPage),
    children: [
      { path: 'web', loadComponent: () => import('./page/submit/web/web.component').then(m => m.SubmitWebPage), canDeactivate: [pendingChangesGuard] },
      { path: 'text', loadComponent: () => import('./page/submit/text/text.component').then(m => m.SubmitTextPage), canDeactivate: [pendingChangesGuard] },
      { path: 'upload', loadComponent: () => import('./page/submit/upload/upload.component').then(m => m.UploadPage) },
      { path: 'dm', loadComponent: () => import('./page/submit/dm/dm.component').then(m => m.SubmitDmPage), canDeactivate: [pendingChangesGuard] },
      { path: 'invoice', loadComponent: () => import('./page/submit/invoice/invoice.component').then(m => m.SubmitInvoicePage), canDeactivate: [pendingChangesGuard] },
    ]
  },
  {
    path: 'settings',
    loadComponent: () => import('./page/settings/settings.component').then(m => m.SettingsPage),
    children: [
      { path: '', redirectTo: 'me', pathMatch: 'full' },
      { path: 'me', loadComponent: () => import('./page/settings/me/me.component').then(m => m.SettingsMePage), canActivate: [installedModGuard('user', ['../setup'])], canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'setup', loadComponent: () => import('./page/settings/setup/setup.component').then(m => m.SettingsSetupPage), canActivate: [hasRoleGuard('admin', ['../ref', getSettings])], resolve: { bundled: () => inject(AdminService).loadBundled$() } },
      { path: 'ref/:tag', loadComponent: () => import('./page/settings/ref/ref.component').then(m => m.SettingsRefPage), canActivate: [conditionGuard(getSettings, ['../../user'])], canDeactivate: [pendingChangesGuard, clearLastSelected], runGuardsAndResolvers: 'always' },
      { path: 'user', loadComponent: () => import('./page/settings/user/user.component').then(m => m.SettingsUserPage), canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'plugin', loadComponent: () => import('./page/settings/plugin/plugin.component').then(m => m.SettingsPluginPage), canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'template', loadComponent: () => import('./page/settings/template/template.component').then(m => m.SettingsTemplatePage), canDeactivate: [pendingChangesGuard], runGuardsAndResolvers: 'always' },
      { path: 'password', loadComponent: () => import('./page/settings/password/password.component').then(m => m.SettingsPasswordPage) },
      { path: 'backup', loadComponent: () => import('./page/settings/backup/backup.component').then(m => m.SettingsBackupPage) },
      { path: 'local', loadComponent: () => import('./page/settings/local/local.component').then(m => m.SettingsLocalPage) },
    ],
  },
];
