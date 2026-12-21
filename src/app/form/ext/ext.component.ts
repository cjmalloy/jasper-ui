import { CdkDropListGroup } from '@angular/cdk/drag-drop';
import { Component, computed, effect, forwardRef, inject, input, linkedSignal, output, untracked } from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, UntypedFormBuilder, UntypedFormGroup, Validators } from '@angular/forms';
import { FormlyForm, FormlyFormOptions } from '@ngx-formly/core';
import { cloneDeep } from 'lodash-es';
import { DateTime } from 'luxon';
import { catchError, of, switchMap } from 'rxjs';
import { v4 as uuid } from 'uuid';
import { LoadingComponent } from '../../component/loading/loading.component';
import { RefComponent } from '../../component/ref/ref.component';
import { Ext } from '../../model/ext';
import { Ref } from '../../model/ref';
import { AdminService } from '../../service/admin.service';
import { RefService } from '../../service/api/ref.service';
import { Store } from '../../store/store';
import { controlValue } from '../../util/form';
import { TAG_REGEX } from '../../util/format';

@Component({
  selector: 'app-ext-form',
  templateUrl: './ext.component.html',
  styleUrls: ['./ext.component.scss'],
  host: { 'class': 'nested-form' },
  imports: [
    forwardRef(() => RefComponent),
    ReactiveFormsModule,
    FormlyForm,
    CdkDropListGroup,
    LoadingComponent,
  ],
})
export class ExtFormComponent {
  admin = inject(AdminService);
  store = inject(Store);
  private refs = inject(RefService);

  private readonly rootControlState = controlValue(() => this.group());

  readonly group = input.required<UntypedFormGroup>();
  /**
   * The Ext the form was filled from. Formly fields are built from its config.
   */
  readonly ext = input<Ext | undefined>(undefined);
  readonly showClear = input(false);
  readonly clear = output<void>();

  id = 'ext-' + uuid();
  readonly form = linkedSignal(() => {
    const tag = this.ext()?.tag;
    this.group();
    return tag === undefined ? undefined : cloneDeep(this.admin.getTemplateForm(tag));
  });
  readonly advancedForm = linkedSignal(() => {
    const tag = this.ext()?.tag;
    this.group();
    return tag === undefined ? undefined : cloneDeep(this.admin.getTemplateAdvancedForm(tag));
  });
  /**
   * Formly model for the template fields. Formly writes the model into the
   * form, so values already in the form group (a hidden draft) take precedence
   * over the Ext.
   */
  readonly model = computed(() => {
    const group = this.group();
    const config = this.ext()?.config;
    return untracked(() => ({
      ...cloneDeep(config),
      ...cloneDeep(group.get('config')?.getRawValue()),
    }));
  });
  private readonly defaultsResource = rxResource({
    params: () => this.ext()?.config?.defaults ? this.ext()!.tag : undefined,
    stream: ({ params: tag }) => this.refs.getCurrent('tag:/' + tag).pipe(
      catchError(() => of(undefined)),
    ),
  });
  readonly loadingDefaults = linkedSignal(() => this.defaultsResource.isLoading());
  readonly defaults = linkedSignal<Ref | undefined>(() => this.defaultsResource.hasValue() ? this.defaultsResource.value() : undefined);

  options: FormlyFormOptions = {
    formState: {
      admin: this.admin,
      config: { }
    }
  };

  constructor() {
    // Sync the Ext config into the formly form state
    effect(() => {
      this.options.formState.config = this.ext()?.config;
      this.options.formState.origin = this.ext()?.origin;
    });
    toObservable(this.config).pipe(
      switchMap(config => config.valueChanges),
      takeUntilDestroyed(),
    ).subscribe(value => {
      if (value.defaults) {
        if (!this.defaults()) this.createDefaults();
      } else {
        this.defaults.set(undefined);
        this.loadingDefaults.set(false);
      }
    });
  }

  readonly config = computed(() => {
    this.rootControlState();
    return this.group().get('config') as UntypedFormGroup;
  });

  createDefaults() {
    this.loadingDefaults.set(true);
    this.refs.getCurrent('tag:/' + this.ext()?.tag).pipe(
      catchError(err => {
        this.defaults.set({
          origin: this.store.account.origin(),
          url: 'tag:/' + this.ext()?.tag,
          tags: ['internal', this.store.account.localTag()],
          created: DateTime.now(),
          published: DateTime.now(),
          modified: DateTime.now(),
        });
        this.refs.create(this.defaults()!).subscribe(cursor => {
          this.defaults.update(defaults => defaults && { ...defaults, modifiedString: cursor });
        });
        return of(this.defaults());
      })
    ).subscribe(ref => {
      if (!this.loadingDefaults()) return;
      this.defaults.set(ref);
      this.loadingDefaults.set(false);
    });
  }
}

export function extForm(fb: UntypedFormBuilder, locked: boolean) {
  return fb.group({
    tag: [{value: '', disabled: locked}, [Validators.required, Validators.pattern(TAG_REGEX)]],
    name: [''],
    config: fb.group({}),
  });
}
