import { inject, Injectable } from '@angular/core';
import { EMPTY, map, Observable, of } from 'rxjs';
import { mapRef, Ref } from '../model/ref';
import { AdminService } from './admin.service';
import { FnService } from './api/fn.service';

@Injectable({
  providedIn: 'root',
})
export class ScrapeService {
  private admin = inject(AdminService);
  private fn = inject(FnService);

  /**
   * Completes without a value if fn/scrape/web is not installed.
   */
  webScrape(url: string): Observable<Ref> {
    if (!this.admin.getTemplate('fn/scrape/web')) return EMPTY;
    return this.fn.run<Ref>('fn/scrape/web', {
      params: { url },
    }).pipe(
      map(ref => {
        if (!ref) {
          throw 'Web scrape failed';
        }
        return ref;
      }),
      map(mapRef),
    );
  }

  /**
   * Empty if fn/scrape/rss is not installed.
   */
  rss(url: string): Observable<string> {
    if (!this.admin.getTemplate('fn/scrape/rss')) return of('');
    return this.fn.run<string>('fn/scrape/rss', {
      params: { url },
      text: true,
    });
  }
}
