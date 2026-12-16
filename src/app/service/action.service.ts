import { HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { debounce, isArray, pick, uniq, without } from 'lodash-es';
import { DateTime } from 'luxon';
import { catchError, concat, defer, last, map, merge, Observable, of, Subscription, switchMap, throwError } from 'rxjs';
import { tap } from 'rxjs/operators';
import { PluginApi } from '../model/plugin';
import { equalsRef, Ref, writeRef } from '../model/ref';
import { Action, DownloadAction, downloadModel, EmitAction, emitModels, Tag } from '../model/tag';
import { deleteNotice } from '../mods/delete';
import { Store } from '../store/store';
import { Type } from '../store/view';
import { merge3 } from '../util/diff';
import { downloadRef, downloadTag, file, saveAs } from '../util/download';
import { hasPrefix, hasTag, subOrigin } from '../util/tag';
import { AdminService } from './admin.service';
import { BackupService } from './api/backup.service';
import { ExtService } from './api/ext.service';
import { FnService } from './api/fn.service';
import { GraphService } from './api/graph.service';
import { OriginService } from './api/origin.service';
import { PluginService } from './api/plugin.service';
import { ProfileService } from './api/profile.service';
import { ProxyService } from './api/proxy.service';
import { RefService } from './api/ref.service';
import { StompService } from './api/stomp.service';
import { TaggingService } from './api/tagging.service';
import { TemplateService } from './api/template.service';
import { UserService } from './api/user.service';
import { AuthzService } from './authz.service';
import { BusService } from './bus.service';

@Injectable({
  providedIn: 'root'
})
export class ActionService {
  private admin = inject(AdminService);
  private auth = inject(AuthzService);
  private refs = inject(RefService);
  private exts = inject(ExtService);
  private tags = inject(TaggingService);
  private backups = inject(BackupService);
  private fn = inject(FnService);
  private store = inject(Store);
  private bus = inject(BusService);
  private stomp = inject(StompService);

  /**
   * Server API for mods, available as window.actionService.api.
   * Requests go through the app HttpClient, so auth and CSRF are handled.
   */
  readonly api = {
    refs: this.refs,
    exts: this.exts,
    users: inject(UserService),
    plugins: inject(PluginService),
    templates: inject(TemplateService),
    tags: this.tags,
    fn: this.fn,
    origins: inject(OriginService),
    proxy: inject(ProxyService),
    graph: inject(GraphService),
    backups: this.backups,
    profiles: inject(ProfileService),
    stomp: this.stomp,
  };

  constructor() {
    // @ts-ignore
    window.actionService = this;
  }


  wrap(ref?: Ref): PluginApi {
    let o: Subscription | undefined = undefined;
    return {
      comment: debounce((comment: string) => {
        if (!ref) throw 'Error: No ref to save';
        o?.unsubscribe();
        o = this.comment$(comment, ref).subscribe();
      }, 500),
      patch: (patch: Partial<Ref>) => {
        if (!ref) throw 'Error: No ref to save';
        this.patch(patch, ref);
      },
      event: (event: string) => {
        this.event(event, ref);
      },
      emit: (a: EmitAction) => {
        this.emit(a, ref);
      },
      download: (a: DownloadAction) => {
        this.download(a, ref);
      },
      fn: (template, options) => this.fn.run(template, options),
      tag: (tag: string) => {
        if (!ref) throw 'Error: No ref to tag';
        this.tag(tag, ref);
      },
      respond: (response: string, clear?: string[]) => {
        if (!ref) throw 'Error: No ref to respond to';
        this.respond(response, clear || [], ref);
      },
      watch: (delimiter?: string) => {
        if (!ref) throw 'Error: No ref to respond to';
        return this.watch(ref, delimiter);
      },
      append: () => {
        if (!ref) throw 'Error: No ref to respond to';
        return this.append(ref);
      }
    }
  }

  apply$(actions: Action | Action[], ref: Ref, repost?: Ref) {
    if (!isArray(actions)) actions = [actions];
    const tasks: Observable<any>[] = [];
    let reload = false;
    let deleted = false;
    for (const a of actions) {
      if ('tag' in a) {
        tasks.push(this.tag$(a.tag, ref));
        reload = true;
      }
      if ('response' in a) {
        tasks.push(this.respond$(a.response, a.clear || [], ref));
        reload = true;
      }
      if ('event' in a) {
        if (a.event === 'download') {
          tasks.push(defer(() => {
            downloadRef(writeRef(ref));
            return of(null);
          }));
        } else if (a.event === 'copy') {
          tasks.push(this.copy$(ref));
        } else if (a.event === 'delete') {
          tasks.push(this.delete$(ref));
          deleted = true;
        } else if (a.event === 'force-delete') {
          tasks.push(this.forceDelete$(ref));
          deleted = true;
        } else if (a.event === 'regen:mark') {
          tasks.push(this.backups.mark(ref.origin || '', ref.url));
        } else if (a.event === 'regen') {
          tasks.push(this.backups.regen(ref.origin || '', ref.url));
          reload = true;
        } else {
          tasks.push(this.event$(a.event, ref, repost));
          reload = true;
        }
      }
      if ('emit' in a) {
        tasks.push(this.emit$(a, ref));
        reload = true;
      }
      if ('download' in a) {
        tasks.push(this.download$(a, ref));
        reload = true;
      }
    }
    if (!tasks.length) return of(null);
    const stream$ = concat(...tasks).pipe(last());
    return reload && !deleted
      ? this.bus.runAndReload$(stream$, ref)
      : this.bus.catchError$(stream$, ref);
  }

  /**
   * Apply actions to an Ext, User, Plugin or Template.
   * Responses are made to the tag:/{tag} URL of the entity, toggled by the
   * response state of the tag:/{tag} Ref if given.
   */
  applyEntity$(actions: Action | Action[], type: Exclude<Type, 'ref'>, entity: Tag, responseRef?: Ref) {
    if (!isArray(actions)) actions = [actions];
    const tasks: Observable<any>[] = [];
    for (const a of actions) {
      if ('response' in a) tasks.push(this.respond$(a.response, a.clear || [], responseRef || { url: 'tag:/' + entity.tag }));
      if ('event' in a) tasks.push(this.bus.fireEntity$(a.event, { [type]: entity }));
      if ('emit' in a) tasks.push(this.emit$(a, undefined, entity));
      if ('download' in a) tasks.push(this.download$(a, undefined, entity));
    }
    if (!tasks.length) return of(null);
    return concat(...tasks).pipe(last());
  }

  event(event: string, ref?: Ref, repost?: Ref) {
    this.bus.fire(event, ref, repost);
  }

  event$(event: string, ref?: Ref, repost?: Ref) {
    return this.bus.fire$(event, ref, repost);
  }

  emit(a: EmitAction, ref?: Ref) {
    this.emit$(a, ref).subscribe();
  }

  emit$(a: EmitAction, ref?: Ref, entity?: Tag) {
    const models = emitModels(a, ref, this.store.account.localTag(), entity);
    const uploads = [
      ...models.ref.map(ref => this.refs.create(ref)),
      ...models.ext.map(ext => this.exts.create(ext)),
    ];
    return concat(...uploads).pipe(last());
  }

  download(a: DownloadAction, ref?: Ref) {
    this.download$(a, ref).subscribe();
  }

  download$(a: DownloadAction, ref?: Ref, entity?: Tag) {
    return defer(() => {
      const model = downloadModel(a, ref, this.store.account.localTag(), entity);
      if (model?.url) {
        downloadRef(model);
      } else if (model?.tag) {
        downloadTag(model);
      } else {
        saveAs(file(model), 'download.json');
      }
      return of(null);
    });
  }

  copy$(ref: Ref) {
    const tags = uniq([
      ...(this.store.account.localTag() ? [this.store.account.localTag()] : []),
      ...(ref.tags || [])
        .filter(t => hasPrefix(t, 'plugin') || !t.startsWith('+') && !t.startsWith('_'))
        .filter(t => !hasPrefix(t, 'user'))
        .filter(t => this.auth.canAddTag(t))
    ]);
    const copied: Ref = {
      ...ref,
      origin: this.store.account.origin(),
      tags,
    };
    copied.plugins = pick(copied.plugins, tags || []);
    if (hasTag('+plugin/origin', copied)) {
      const origin = subOrigin(ref.origin, copied.plugins['+plugin/origin']?.local);
      copied.plugins['+plugin/origin'] = {
        ...copied.plugins['+plugin/origin'],
        local: origin,
        remote: origin,
        proxy: this.store.origins.lookup().get(ref.origin || ''),
      };
    }
    if (hasTag('+plugin/origin/tunnel', copied)) {
      copied.plugins['+plugin/origin/tunnel'] = this.store.origins.tunnelLookup().get(ref.origin || '');
    }
    return this.refs.create(copied).pipe(
      catchError((err: HttpErrorResponse) => {
        if (err.status === 409) {
          return this.refs.get(ref.url, this.store.account.origin()).pipe(
            switchMap(existing => {
              if (equalsRef(existing, copied) || confirm($localize`An old version already exists. Overwrite it?`)) {
                return this.refs.update({ ...copied, modifiedString: existing.modifiedString });
              } else {
                return throwError(() => $localize`Cancelled`);
              }
            })
          );
        }
        return throwError(() => err);
      }),
      switchMap(() => this.refs.get(ref.url, this.store.account.origin())),
      tap(localRef => this.bus.fire('copied', ref, localRef)),
    );
  }

  delete$(ref: Ref) {
    const local = ref.origin === this.store.account.origin();
    const isComment = hasTag('plugin/comment', ref);
    const notice = () => isComment
      ? { ...deleteNotice(ref), sources: ref.sources, tags: ['plugin/comment', 'plugin/delete', 'internal'] }
      : deleteNotice(ref);
    const req$ = local && hasTag('locked', ref)
      ? this.tags.patch(['plugin/delete', 'internal'], ref.url, ref.origin)
      : local && !hasTag('plugin/delete', ref) && this.admin.getPlugin('plugin/delete')
        ? this.refs.update(notice())
        : this.refs.delete(ref.url, ref.origin).pipe(map(() => ''));
    return req$.pipe(
      tap((cursor: string) => {
        if (isComment) {
          if (cursor) {
            this.bus.reload(notice());
          } else {
            this.bus.refresh({ ...notice(), metadata: ref.metadata });
            this.bus.fire('deleted', ref);
          }
        } else {
          this.bus.fire('deleted', ref);
          if (this.store.account.mod && cursor) {
            this.bus.reload(ref);
          }
        }
      }),
    );
  }

  forceDelete$(ref: Ref) {
    const isComment = hasTag('plugin/comment', ref);
    const notice = () => ({ ...deleteNotice(ref), sources: ref.sources, tags: ['plugin/comment', 'plugin/delete', 'internal'], metadata: ref.metadata });
    return this.refs.delete(ref.url, ref.origin).pipe(
      tap(() => {
        if (isComment) {
          this.bus.refresh(notice());
        }
        this.bus.fire('deleted', ref);
      }),
    );
  }

  comment(comment: string, ref: Ref) {
    this.bus.runAndRefresh(this.comment$(comment, ref), ref);
  }

  comment$(comment: string, ref: Ref) {
    return this.refs.patch(ref.url, this.store.account.origin(), ref.modifiedString!, [{
      op: 'add',
      path: '/comment',
      value: comment,
    }]).pipe(
      catchError(err => {
        if (err.status === 409) {
          return this.refs.get(ref.url, this.store.account.origin()).pipe(
            switchMap(ref => this.refs.patch(ref.url, this.store.account.origin(), ref.modifiedString!, [{
              op: 'add',
              path: '/comment',
              value: comment,
            }])),
          );
        }
        return throwError(() => err);
      }),
      tap(cursor => {
        ref.comment = comment;
        ref.modifiedString = cursor;
        ref.modified = DateTime.fromISO(cursor);
      }),
    );
  }

  patch(patch: Partial<Ref>, ref: Ref) {
    this.bus.runAndRefresh(this.patch$(patch, ref), ref);
  }

  patch$(patch: Partial<Ref>, ref: Ref): Observable<string> {
    const pluginTags = Object.keys(patch.plugins || {});
    const save = (target: Ref) => {
      const tags = patch.tags || target.tags;
      const missingTags = pluginTags.filter(t => !hasTag(t, tags));
      const update = missingTags.length ? { ...patch, tags: [...(tags || []), ...missingTags] } : patch;
      return this.refs.merge(target.url, this.store.account.origin(), target.modifiedString!, update);
    };
    return save(ref).pipe(
      catchError(err => {
        if (err.status === 409) {
          return this.refs.get(ref.url, this.store.account.origin()).pipe(switchMap(save));
        }
        return throwError(() => err);
      }),
      tap(cursor => {
        const plugins = patch.plugins ? { ...ref.plugins, ...patch.plugins } : ref.plugins;
        Object.assign(ref, patch);
        if (patch.plugins) ref.plugins = plugins;
        const newTags = pluginTags.filter(t => !hasTag(t, ref));
        if (newTags.length) ref.tags = [...(ref.tags || []), ...newTags];
        ref.modifiedString = cursor;
        ref.modified = DateTime.fromISO(cursor);
      }),
    );
  }

  tag(tag: string, ref: Ref) {
    this.bus.runAndReload(this.tag$(tag, ref), ref);
  }

  tag$(tag: string, ref: Ref) {
    const patch = (hasTag(tag, ref) ? '-' : '') + tag;
    return this.tags.create(patch, ref.url, this.store.account.origin());
  }

  respond(response: string, clear: string[], ref: Ref) {
    this.bus.runAndRefresh(this.respond$(response, clear, ref), ref);
  }

  respond$(response: string, clear: string[], ref: Ref) {
    if (ref.metadata?.userUrls?.includes(response)) {
      ref.metadata ||= {};
      ref.metadata.userUrls ||= [];
      ref.metadata.userUrls = without(ref.metadata.userUrls, response);
      return this.tags.deleteResponse(response, ref.url);
    } else {
      const tags = [
        ...clear.map(t => '-' + t),
        response,
      ];
      ref.metadata ||= {};
      ref.metadata.userUrls ||= [];
      ref.metadata.userUrls.push(response);
      ref.metadata.userUrls = without(ref.metadata.userUrls, ...clear);
      return this.tags.respond(tags, ref.url);
    }
  }

  watch(ref: Ref, delimiter = '\n') {
    let cursor = ref.origin === this.store.account.origin() ? ref.modifiedString! : '';
    let baseComment = ref.comment || '';
    const inner = {
      ref$: merge(...this.store.origins.list().map(origin => this.stomp.watchRef(ref.url, origin).pipe(
        tap(u => {
          if (u.origin === this.store.account.origin()) cursor = u.modifiedString!;
          baseComment = u.comment || '';
        }),
      ))),
      comment$: (comment: string): Observable<string> => {
        if (!cursor) {
          return this.refs.get(ref.url, this.store.account.origin()).pipe(
            tap(ref => {
              cursor = ref.modifiedString!;
              baseComment = ref.comment || '';
            }),
            switchMap(ref => inner.comment$(comment)),
          );
        }
        return this.refs.patch(ref.url, this.store.account.origin(), cursor, [{
          op: 'add',
          path: '/comment',
          value: comment,
        }]).pipe(
          tap(c => {
            cursor = c;
            baseComment = comment;
          }),
          catchError(err => {
            if (err.status === 409) {
              // Fetch the current version from server
              return this.refs.get(ref.url, this.store.account.origin()).pipe(
                switchMap(remote => {
                  const { result, conflict } = merge3(comment, baseComment, remote.comment || '', delimiter);
                  cursor = remote.modifiedString!;
                  baseComment = remote.comment || '';
                  if (conflict) return throwError(() => ({ conflict }));
                  return inner.comment$(result || '');
                }),
              );
            }
            return throwError(() => err);
          }),
        );
      },
    };
    return inner;
  }

  append(ref: Ref) {
    let cursor = ref.origin === this.store.account.origin() ? ref.modifiedString! : '';
    let comment = ref.comment || '';
    const inner = {
      updates$: merge(...this.store.origins.list().map(origin => this.stomp.watchRef(ref.url, origin).pipe(
        tap(u => {
          if (u.origin === this.store.account.origin()) cursor = u.modifiedString!;
        }),
        switchMap(u => {
          if (comment.startsWith(u?.comment || '')) return of()
          if (!u.comment?.startsWith(comment)) {
            comment = u.comment || '';
            throw u;
          }
          const moves = u.comment.substring(comment.length).split('\n').map(m => m.trim()).filter(m => !!m);
          comment = comment ? `${comment}  \n${moves.join('  \n')}` : moves.join('  \n');
          return moves;
        })
      ))),
      append$: (value: string): Observable<string> => {
        if (!cursor) {
          return this.refs.get(ref.url, this.store.account.origin()).pipe(
            tap(ref => cursor = ref.modifiedString!),
            switchMap(ref => inner.append$(value)),
          );
        }
        comment = comment ? `${comment}  \n${value}` : value;
        return this.refs.patch(ref.url, this.store.account.origin(), cursor, [{
          op: 'add',
          path: '/comment',
          value: comment,
        }]).pipe(
          tap(c => cursor = c),
        );
      },
      reset$: (value: string[]): Observable<string> => {
        if (!cursor) {
          return this.refs.get(ref.url, this.store.account.origin()).pipe(
            tap(ref => cursor = ref.modifiedString!),
            switchMap(ref => inner.reset$(value)),
          );
        }
        comment = value.join('  \n');
        return this.refs.patch(ref.url, this.store.account.origin(), cursor, [{
          op: 'add',
          path: '/comment',
          value: comment,
        }]).pipe(
          tap(c => cursor = c),
        );
      },
    };
    return inner;
  }
}
