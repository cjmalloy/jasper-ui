import { inject, Injectable } from '@angular/core';
import { catchError, Observable, throwError } from 'rxjs';
import { catchAll } from '../../mods/sync/scrape';
import { Store } from '../../store/store';
import { RefService } from './ref.service';

@Injectable({
  providedIn: 'root',
})
export class ScrapeService {
  private store = inject(Store);
  private refs = inject(RefService);


  constructor() {
    const store = this.store;

    store.eventBus.events.subscribe(event => {
      if (event.event === '+plugin/scrape:defaults' || event.event === '*:defaults') {
        this.defaults().subscribe();
      }
    });
  }

  defaults(): Observable<any> {
    return this.refs.update({ ...catchAll, origin: this.store.account.origin() }).pipe(
      catchError(err => {
        if (err.status === 404) return this.refs.create({ ...catchAll, origin: this.store.account.origin() });
        return throwError(() => err);
      })
    );
  }
}
