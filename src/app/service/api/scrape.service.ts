import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { mapRef, Ref } from '../../model/ref';
import { FnService } from './fn.service';

/**
 * Wraps the fn/scrape/web and fn/scrape/rss server functions.
 */
@Injectable({
  providedIn: 'root',
})
export class ScrapeService {
  private fn = inject(FnService);

  webScrape(url: string): Observable<Ref> {
    return this.fn.run<Ref>('fn/scrape/web', { params: { url } }).pipe(
      map(ref => {
        if (!ref) throw 'Web scrape failed';
        return mapRef(ref);
      }),
    );
  }

  rss(url: string): Observable<string> {
    return this.fn.run<string>('fn/scrape/rss', { params: { url }, text: true });
  }
}
