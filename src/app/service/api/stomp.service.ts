import { inject, Injectable } from '@angular/core';
import { RxStomp, RxStompConfig } from '@stomp/rx-stomp';
import { catchError, EMPTY, filter, groupBy, map, mergeMap, Observable, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Ext, mapExt } from '../../model/ext';
import { mapRef, Ref, RefUpdates } from '../../model/ref';
import { Store } from '../../store/store';
import { isNewResponse } from '../../util/response';
import { isSubOrigin, localTag, tagOrigin } from '../../util/tag';
import { ConfigService } from '../config.service';
import { RefService } from './ref.service';


function isTestEnvironment(): boolean {
  // Check for Vitest/Jest test environment
  // @ts-ignore
  return typeof globalThis !== 'undefined' && !!(globalThis.__vitest_worker__ || globalThis.jest);
}

@Injectable({
  providedIn: 'root'
})
export class StompService extends RxStomp {
  private config = inject(ConfigService);
  private store = inject(Store);
  private refs = inject(RefService);


  private stompConfig: RxStompConfig;

  constructor() {
    super();
    this.stompConfig = {
      brokerURL: this.brokerURL,
      heartbeatIncoming: 20000,
      heartbeatOutgoing: 0,
      reconnectDelay: 2000,
    };
    if (environment.dev) {
      this.stompConfig.debug = (msg: string) => console.debug('📶️  '+ msg);
    }
    this.configure(this.stompConfig);
  }

  initialize() {
    this.stompConfig.brokerURL = this.brokerURL;
    this.configure(this.stompConfig);
    if (this.config.websockets && !isTestEnvironment()) this.activate();
  }

  get headers() {
    return {
      jwt: this.config.token,
    };
  }

  get brokerURL() {
    return `${this.hostUrl}/api/stomp/websocket`
  }

  get hostUrl() {
    const api = this.config.api || '.';
    var proto = this.getWsProtocol(api);
    if (api === '.' || api === '/' || api === './') return proto + location.host;
    if (api.startsWith('//')) return proto + api.substring('//'.length);
    if (api.startsWith('https://')) return proto + api.substring('https://'.length);
    if (api.startsWith('http://')) return proto + api.substring('http://'.length);
    return proto + api;
  }

  getWsProtocol(url = '') {
    return url.startsWith('https:') ? 'wss://' :
           url.startsWith('http:') ? 'ws://' :
           location.protocol === 'https:' ? 'wss://' :
           'ws://';
  }

  watchOrigin(origin: string): Observable<string> {
    return this.watch('/topic/cursor/' + (origin || 'default'), this.headers).pipe(
      map(m => m.body),
    );
  }

  watchRef(url: string, origin?: string): Observable<RefUpdates> {
    origin = (origin === undefined ? this.store.account.origin() : origin) || 'default';
    return this.watch('/topic/ref/' + origin + '/' + encodeURIComponent(url), this.headers).pipe(
      map(m => mapRef(JSON.parse(m.body))),
    );
  }

  watchTag(tag: string): Observable<string> {
    const origin = isSubOrigin(this.store.account.origin(), tagOrigin(tag)) ? tagOrigin(tag) : this.store.account.origin();
    return this.watch('/topic/tag/' + (origin || 'default') + '/' + encodeURIComponent(localTag(tag)), this.headers).pipe(
      map(m => m.body as string),
    );
  }

  watchResponse(url: string): Observable<string> {
    return this.watch('/topic/response/' + (this.store.account.origin() || 'default') + '/' + encodeURIComponent(url), this.headers).pipe(
      map(m => m.body as string),
    );
  }

  /**
   * Responses created or edited after subscribing.
   * Notices are sent for edits too, so a Ref is only new the first time it is seen,
   * and only if it was not edited.
   */
  watchResponses(url: string): Observable<{ ref: Ref, isNew: boolean }> {
    const seen = new Set<string>();
    return this.watchResponse(url).pipe(
      filter(res => res !== url && !res.startsWith('tag:')),
      groupBy(res => res),
      mergeMap(group => group.pipe(
        switchMap(res => this.refs.getCurrent(res).pipe(catchError(() => EMPTY))),
      )),
      map(ref => {
        const isNew = !seen.has(ref.url) && isNewResponse(ref);
        seen.add(ref.url);
        return { ref, isNew };
      }),
    );
  }

  /**
   * Responses created after subscribing.
   */
  watchNewResponses(url: string): Observable<Ref> {
    return this.watchResponses(url).pipe(
      filter(({ isNew }) => isNew),
      map(({ ref }) => ref),
    );
  }

  watchExt(tag: string): Observable<Ext> {
    return this.watch('/topic/ext/' + (tagOrigin(tag) || this.store.account.origin() || 'default') + '/' + encodeURIComponent(localTag(tag)), this.headers).pipe(
      map(m => mapExt(JSON.parse(m.body))),
    );
  }
}
