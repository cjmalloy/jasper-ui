import { Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { uniq } from 'lodash-es';
import { finalize, switchMap } from 'rxjs';
import { Ref } from '../../../model/ref';
import { roles } from '../../../mods/ai/tools';
import { RefService } from '../../../service/api/ref.service';
import { AuthzService } from '../../../service/authz.service';
import { Store } from '../../../store/store';
import { TAG_REGEX } from '../../../util/format';
import { printError } from '../../../util/http';
import { escapePath, OpPatch } from '../../../util/json-patch';
import { isAuthorTag } from '../../../util/tag';

const requestTag = 'plugin/llm/request';
const llmTag = 'plugin/llm';
const accessLabels = {
  read: $localize`Read Access:`,
  write: $localize`Write Access:`,
  tagRead: $localize`Tag Read Access:`,
  tagWrite: $localize`Tag Write Access:`,
};

@Component({
  selector: 'app-ai-permission-request',
  template: `
    @if (request(); as pending) {
      <span>
        <strong i18n>Requesting permissions:</strong> {{ pending.labels.join('; ') }}
        <button type="button" [disabled]="saving()" (click)="resolve(true)" i18n>OK</button>
        <button type="button" [disabled]="saving()" (click)="resolve(false)" i18n>Cancel</button>
      </span>
      @for (error of errors(); track error) {
        <div class="error" role="alert">{{ error }}</div>
      }
    }
  `,
  styles: `:host { display: block; overflow-wrap: anywhere; }`,
})
export class AiPermissionRequestComponent {
  private readonly refs = inject(RefService);
  private readonly store = inject(Store);
  private readonly auth = inject(AuthzService);
  private readonly destroyRef = inject(DestroyRef);

  readonly ref = input.required<Ref>();
  readonly saving = signal(false);
  readonly errors = signal<string[]>([]);
  readonly request = computed(() => {
    const ref = this.ref();
    const index = ref.tags?.indexOf(requestTag) ?? -1;
    const requested = ref.plugins?.[requestTag];
    if (index < 0 || !requested || !ref.modifiedString || !isAuthorTag(this.store.account.tag(), ref) ||
        !this.auth.writeAccess(ref)) return;

    const current = ref.plugins?.[llmTag];
    const labels: string[] = [];
    const grants: Record<string, string | string[]> = {};
    if (roles.includes(requested.role)) {
      labels.push(`${$localize`Role:`} ${requested.role}`);
      if (roles.indexOf(requested.role) > roles.indexOf(current?.role)) grants.role = requested.role;
    }
    for (const [key, label] of Object.entries(accessLabels)) {
      const tags: unknown = requested[key];
      if (!Array.isArray(tags) || !tags.length || !tags.every(t => typeof t === 'string' && TAG_REGEX.test(t))) continue;
      labels.push(`${label} ${tags.join(', ')}`);
      grants[key] = uniq([...(current?.[key] || []), ...tags]);
    }
    return labels.length ? { labels, grants, index } : undefined;
  });

  resolve(approve: boolean) {
    const pending = this.request();
    const ref = this.ref();
    if (!pending || !ref.modifiedString || this.saving()) return;
    const patch: OpPatch[] = [
      { op: 'remove', path: '/plugins/' + escapePath(requestTag) },
      { op: 'remove', path: '/tags/' + pending.index },
    ];
    if (approve) {
      if (!ref.tags?.includes(llmTag)) patch.push({ op: 'add', path: '/tags/-', value: llmTag });
      patch.push({
        op: 'add', path: '/plugins/' + escapePath(llmTag),
        value: { ...ref.plugins?.[llmTag], ...pending.grants },
      });
    }
    this.saving.set(true);
    this.errors.set([]);
    this.refs.patch(ref.url, ref.origin || '', ref.modifiedString, patch).pipe(
      switchMap(() => this.refs.get(ref.url, ref.origin)),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false)),
    ).subscribe({
      next: updated => this.store.eventBus.refresh(updated),
      error: err => this.errors.set(printError(err)),
    });
  }
}
