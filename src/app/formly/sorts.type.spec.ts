/// <reference types="vitest/globals" />
import { CdkDropList } from '@angular/cdk/drag-drop';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { FormlyFieldConfig, FormlyForm } from '@ngx-formly/core';
import { AdminService } from '../service/admin.service';
import { provideJasperFormly } from './formly.config';

@Component({
  template: `<formly-form [form]="form" [fields]="fields" [model]="model" />`,
  imports: [FormlyForm],
})
class FormlyHost {
  form = new FormGroup<any>({});
  model: any = {};
  fields: FormlyFieldConfig[] = [{ key: 'defaultSort', type: 'sorts' }];
}

describe('sorts type', () => {
  async function setup(model: any = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideJasperFormly(),
        { provide: AdminService, useValue: { refSorts: signal([{ sort: 'modified' }, { sort: 'published' }]) } },
      ],
    });
    const fixture = TestBed.createComponent(FormlyHost);
    fixture.componentInstance.model = model;
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement, form: fixture.componentInstance.form };
  }

  function select(el: HTMLSelectElement, value: string) {
    el.value = value;
    el.dispatchEvent(new Event('input'));
  }

  it('adds, updates, and removes multiple sorts', async () => {
    const { fixture, el, form } = await setup();
    const create = el.querySelector<HTMLSelectElement>('.default-sort-create')!;
    select(create, 'published');
    select(create, 'modified');
    await fixture.whenStable();
    expect(create.selectedIndex).toBe(0);
    expect(form.value.defaultSort).toEqual(['published,DESC', 'modified,DESC']);
    expect(form.dirty).toBe(true);

    el.querySelector<HTMLButtonElement>('.default-sort-row button')!.click();
    expect(form.value.defaultSort).toEqual(['published,ASC', 'modified,DESC']);

    el.querySelectorAll<HTMLButtonElement>('.default-sort-row button')[1].click();
    await fixture.whenStable();
    expect(form.value.defaultSort).toEqual(['modified,DESC']);
    expect(el.querySelectorAll('.default-sort-row')).toHaveLength(1);
  });

  it('loads sort selections from the model', async () => {
    const { el } = await setup({ defaultSort: ['published,DESC', 'modified,ASC'] });
    const sorts = el.querySelectorAll<HTMLSelectElement>('.default-sort-row select');
    expect([...sorts].map(s => s.value)).toEqual(['published', 'modified']);
    expect(el.querySelectorAll('.default-sort-row button')[0].getAttribute('title')).toBe('Descending');
    expect(el.querySelectorAll('.default-sort-row button')[2].getAttribute('title')).toBe('Ascending');
  });

  it('does not reorder a disabled sort field', async () => {
    const defaultSort = ['published,DESC', 'modified,ASC'];
    const { fixture, el, form } = await setup({ defaultSort });
    expect(el.querySelectorAll('.sort-drag-handle')).toHaveLength(2);
    form.get('defaultSort')!.disable();
    await fixture.whenStable();

    expect(el.querySelectorAll('.sort-drag-handle')).toHaveLength(0);
    fixture.debugElement.query(By.directive(CdkDropList)).triggerEventHandler('cdkDropListDropped', {
      previousIndex: 1, currentIndex: 0, isPointerOverContainer: true,
    });
    expect(form.getRawValue().defaultSort).toEqual(defaultSort);
    expect(form.pristine).toBe(true);
  });
});
