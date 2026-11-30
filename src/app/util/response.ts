import { catchError, EMPTY, filter, groupBy, map, mergeMap, Observable, switchMap } from 'rxjs';
import { Ref } from '../model/ref';
import { AdminService } from '../service/admin.service';
import { RefService } from '../service/api/ref.service';
import { StompService } from '../service/api/stomp.service';
import { TaggingService } from '../service/api/tagging.service';

export function markRead(admin: AdminService, ts: TaggingService, ref: Ref): Ref {
  if (!admin.getPlugin('plugin/user/read')) return ref;
  if (ref.metadata?.userUrls?.includes('plugin/user/read')) return ref;
  ts.createResponse('plugin/user/read', ref.url).subscribe();
  return readRef(ref);
}

export function readRef(ref: Ref): Ref {
  if (ref.metadata?.userUrls?.includes('plugin/user/read')) return ref;
  return { ...ref, metadata: { ...ref.metadata, userUrls: [...ref.metadata?.userUrls || [], 'plugin/user/read'] } };
}

/**
 * The server sets created and modified together when a Ref is created,
 * so a later modified date means the Ref was edited.
 */
export function isNewResponse(ref: Ref, maxAgeMs = 1_000) {
  if (!ref.created || !ref.modified) return false;
  return ref.modified.toMillis() - ref.created.toMillis() < maxAgeMs;
}

/**
 * Responses created or edited after subscribing.
 * Response notifications are also sent for edits, so a Ref is only new the first time it is seen,
 * and only if it was not edited before the first notice. Edits made while the first fetch
 * is pending cancel it, so the time between the first notice and the notice that was
 * fetched is allowed.
 */
export function watchResponses(stomp: StompService, refs: RefService, url: string): Observable<{ ref: Ref, isNew: boolean }> {
  const seen = new Set<string>();
  return stomp.watchResponse(url).pipe(
    filter(res => res !== url && !res.startsWith('tag:')),
    groupBy(res => res),
    mergeMap(group => {
      const firstNotice = Date.now();
      return group.pipe(
        switchMap(res => {
          const pending = Date.now() - firstNotice;
          return refs.getCurrent(res).pipe(
            catchError(() => EMPTY),
            map(ref => ({ ref, pending })),
          );
        }),
      );
    }),
    map(({ ref, pending }) => {
      const isNew = !seen.has(ref.url) && isNewResponse(ref, 1_000 + pending);
      seen.add(ref.url);
      return { ref, isNew };
    }),
  );
}

/**
 * Responses created after subscribing.
 */
export function watchNewResponses(stomp: StompService, refs: RefService, url: string): Observable<Ref> {
  return watchResponses(stomp, refs, url).pipe(
    filter(({ isNew }) => isNew),
    map(({ ref }) => ref),
  );
}
