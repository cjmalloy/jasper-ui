import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output } from '@angular/core';
import { groupBy } from 'lodash-es';
import { catchError, throwError } from 'rxjs';
import { TitleDirective } from '../../../directive/title.directive';
import { EntityType, sortOrder, Tag, uniqueConfigs } from '../../../model/tag';
import { ActionService } from '../../../service/action.service';
import { AdminService } from '../../../service/admin.service';
import { printError } from '../../../util/http';
import { ConfirmActionComponent } from '../confirm-action/confirm-action.component';
import { InlineButtonComponent } from '../inline-button/inline-button.component';

/**
 * Actions from the entityActions config of Plugins and Templates for an
 * Ext, User, Plugin or Template row.
 */
@Component({
  selector: 'app-entity-actions',
  templateUrl: './entity-actions.component.html',
  styleUrl: './entity-actions.component.scss',
  host: { 'class': 'entity-actions' },
  imports: [ConfirmActionComponent, InlineButtonComponent, TitleDirective],
})
export class EntityActionsComponent {
  private admin = inject(AdminService);
  private acts = inject(ActionService);

  readonly entity = input.required<Tag & { config?: any }>();
  readonly type = input.required<EntityType>();
  readonly error = output<string[]>();

  private readonly typed = computed(() => ({ ...this.entity(), type: this.type() }));

  readonly groups = computed(() => {
    const entity = this.typed();
    const grouped = groupBy(uniqueConfigs(sortOrder(this.admin.getEntityActions(entity))), a => a.label || '');
    return Object.entries(grouped).map(([label, actions]) => ({
      label,
      actions,
      confirm: actions[0].confirm,
      apply$: () => this.acts.applyEntity$(actions, entity).pipe(
        catchError((err: HttpErrorResponse) => {
          this.error.emit(printError(err));
          return throwError(() => err);
        }),
      ),
    }));
  });
}
