/// <reference types="vitest/globals" />
import { TestBed } from '@angular/core/testing';
import { FormArray, FormControl } from '@angular/forms';
import { FieldArrayType, FormlyConfig } from '@ngx-formly/core';
import { vi } from 'vitest';
import { Store } from '../store/store';
import { ListTypeComponent } from './list.type';
import { closedRings } from './location-picker';

describe('ListTypeComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: Store, useValue: { hotkey: () => false } },
      ],
    });
  });

  function createComponent() {
    const component = TestBed.runInInjectionContext(() => new ListTypeComponent());
    const patchValue = vi.fn();
    component.field = {
      fieldArray: {},
      fieldGroup: [{ id: 'field-0' }, { id: 'field-1' }],
      model: ['alpha', 'beta'],
      formControl: {
        length: 2,
        patchValue,
      },
    } as any;
    return { component, patchValue };
  }

  it('defers the manual model sync until after add completes', () => {
    const { component, patchValue } = createComponent();
    const addSpy = vi.spyOn(FieldArrayType.prototype, 'add').mockImplementation(function(this: any, index?: number, initialModel?: any) {
      const i = index == null ? this.field.fieldGroup.length : index;
      this.model.splice(i, 0, initialModel);
      this.field.fieldGroup.splice(i, 0, { id: `field-${i}` });
      this.field.formControl.length = this.model.length;
    });

    component.add(1);

    expect(addSpy).toHaveBeenCalledOnce();
    expect(patchValue).not.toHaveBeenCalled();

    addSpy.mockRestore();
  });

  describe('holding the keyboard when adding', () => {
    beforeEach(() => {
      TestBed.inject(FormlyConfig).addConfig({
        types: [
          { name: 'list', component: ListTypeComponent },
          { name: 'input', component: ListTypeComponent },
          { name: 'select', component: ListTypeComponent },
          { name: 'duration', component: ListTypeComponent },
          { name: 'tag', component: ListTypeComponent, defaultOptions: { props: { type: 'email' } } },
          { name: 'qtag', extends: 'tag' },
          { name: 'url', extends: 'input', defaultOptions: { props: { type: 'url' } } },
          { name: 'date', extends: 'input', defaultOptions: { props: { type: 'date' } } },
          { name: 'enum', extends: 'select' },
          { name: 'tags', extends: 'list', defaultOptions: { fieldArray: { type: 'tag' } } },
        ],
      });
    });

    function textItems(fieldArray: any) {
      const { component } = createComponent();
      component.field.fieldArray = fieldArray;
      return component.textItems;
    }

    it('holds for text items, resolving inherited types', () => {
      expect(textItems({ type: 'qtag' })).toBe(true);
      expect(textItems({ type: 'url' })).toBe(true);
    });

    it('does not hold for non-text items', () => {
      expect(textItems({ type: 'enum', props: { options: [] } })).toBe(false);
      expect(textItems({ type: 'duration' })).toBe(false);
      expect(textItems({ type: 'date' })).toBe(false);
      expect(textItems({ type: 'url', props: { type: 'color' } })).toBe(false);
      expect(textItems({ type: 'tags' })).toBe(false);
      expect(textItems({ type: 'list', fieldArray: { type: 'tag' } })).toBe(false);
      expect(textItems({ fieldGroup: [{ key: 'a', type: 'input' }] })).toBe(false);
    });
  });

  describe('dragging between lists', () => {
    beforeEach(() => {
      TestBed.inject(FormlyConfig).addConfig({
        types: [
          { name: 'list', component: ListTypeComponent },
          { name: 'urls', extends: 'list', defaultOptions: { fieldArray: { type: 'url' } } },
          { name: 'refs', extends: 'list', defaultOptions: { fieldArray: { type: 'ref' } } },
        ],
      });
    });

    function list(fieldArray: any) {
      const { component } = createComponent();
      component.field.fieldArray = fieldArray;
      return component;
    }

    function canEnter(from: ListTypeComponent, to: ListTypeComponent) {
      return to.canEnter({ dropContainer: { data: from } } as any, { data: to } as any);
    }

    it('accepts lists of the same kind', () => {
      expect(canEnter(list({ type: 'tag' }), list({ type: 'qtag' }))).toBe(true);
      expect(canEnter(list({ type: 'list', fieldArray: { type: 'location' } }), list({ type: 'list', fieldArray: { type: 'location' } }))).toBe(true);
    });

    it('normalizes nested list kinds', () => {
      expect(canEnter(list({ type: 'list', fieldArray: { type: 'url' } }), list({ type: 'list', fieldArray: { type: 'ref' } }))).toBe(true);
      expect(canEnter(list({ type: 'list', fieldArray: { type: 'tag' } }), list({ type: 'list', fieldArray: { type: 'qtag' } }))).toBe(true);
    });

    it('resolves nested list types from their defaults', () => {
      const urls = list({ type: 'list', fieldArray: { type: 'url' } });
      expect(canEnter(list({ type: 'urls' }), urls)).toBe(true);
      expect(canEnter(list({ type: 'refs' }), urls)).toBe(true);
      expect(canEnter(list({ type: 'urls' }), list({ type: 'list', fieldArray: { type: 'location' } }))).toBe(false);
    });

    it('merges partial item overrides with inherited item defaults', () => {
      const pinned = list({ type: 'refs', fieldArray: { props: { label: 'Pinned' } } });
      expect(canEnter(pinned, list({ type: 'list', fieldArray: { type: 'url' } }))).toBe(true);
      expect(canEnter(pinned, list({ type: 'list', fieldArray: { type: 'tag', props: { label: 'Tags' } } }))).toBe(false);
    });

    it('accepts tags and refs, which are converted on drop', () => {
      expect(canEnter(list({ type: 'tag' }), list({ type: 'url' }))).toBe(true);
      expect(canEnter(list({ type: 'url' }), list({ type: 'tag' }))).toBe(true);
    });

    it('rejects lists of a different kind', () => {
      expect(canEnter(list({ type: 'tag' }), list({ type: 'location' }))).toBe(false);
      expect(canEnter(list({ type: 'list', fieldArray: { type: 'tag' } }), list({ type: 'list', fieldArray: { type: 'location' } }))).toBe(false);
    });

    it('only sorts lists of objects', () => {
      const group = list({ fieldGroup: [{ key: 'a' }] });
      expect(canEnter(group, group)).toBe(true);
      expect(canEnter(group, list({ fieldGroup: [{ key: 'a' }] }))).toBe(false);
    });
  });

  it('removes blank inputs on blur', () => {
    const { component } = createComponent();
    const removeSpy = vi.spyOn(component, 'remove').mockImplementation(() => undefined);
    const event = {
      target: {
        tagName: 'INPUT',
        classList: { contains: () => false },
        value: '',
      },
    } as any;

    component.maybeRemove(event, 1);

    expect(removeSpy).toHaveBeenCalledWith(1);
  });

  it('keeps blank location inputs on blur', () => {
    const { component } = createComponent();
    component.field.fieldArray = { type: 'location' };
    const removeSpy = vi.spyOn(component, 'remove').mockImplementation(() => undefined);
    const event = {
      target: {
        tagName: 'INPUT',
        classList: { contains: () => false },
        value: '',
      },
    } as any;

    component.maybeRemove(event, 1);

    expect(removeSpy).not.toHaveBeenCalled();
  });

  it('keeps blank inputs on blur when keepBlank is set', () => {
    const { component } = createComponent();
    component.field.props = { keepBlank: true };
    const removeSpy = vi.spyOn(component, 'remove').mockImplementation(() => undefined);
    const event = {
      target: {
        tagName: 'INPUT',
        classList: { contains: () => false },
        value: '',
      },
    } as any;

    component.maybeRemove(event, 1);

    expect(removeSpy).not.toHaveBeenCalled();
  });

  it('removes blank middle inputs on Backspace and Delete when keepBlank is set', () => {
    const { component } = createComponent();
    (component.field as any).model = ['alpha', '', 'gamma'];
    component.field.fieldGroup = [{ id: 'field-0' }, { id: 'field-1' }, { id: 'field-2' }];
    component.field.props = { keepBlank: true };
    const removeSpy = vi.spyOn(component, 'remove').mockImplementation(() => undefined);
    const focusSpy = vi.spyOn(component, 'focus').mockImplementation(() => undefined);
    const key = (key: string) => ({ key, shiftKey: false, repeat: false, preventDefault: vi.fn() }) as any;

    component.keydown(key('Backspace'), 1);
    expect(removeSpy).toHaveBeenLastCalledWith(1);
    expect(focusSpy).toHaveBeenLastCalledWith(0, true);

    component.keydown(key('Delete'), 1);
    expect(removeSpy).toHaveBeenCalledTimes(2);
    expect(focusSpy).toHaveBeenLastCalledWith(1, true);
  });

  describe('location seeding', () => {
    function createLocationList(values: any[], ring = false) {
      const component = TestBed.runInInjectionContext(() => new ListTypeComponent());
      const formControl = { length: values.length, value: values } as any;
      component.field = {
        fieldArray: { type: 'location' },
        fieldGroup: values.map((_, i) => ({ id: `field-${i}` })),
        model: values,
        formControl,
      } as any;
      if (ring) closedRings.add(formControl);
      const addSpy = vi.spyOn(FieldArrayType.prototype, 'add').mockImplementation(() => undefined);
      return { component, addSpy };
    }

    afterEach(() => vi.restoreAllMocks());

    it('splits the closing edge of a closed ring', () => {
      const { component, addSpy } = createLocationList([[0, 10], [10, 10], [10, 0], [0, 10]], true);
      component.add();
      expect(addSpy).toHaveBeenCalledWith(3, [5, 5], undefined);
    });

    it('copies the previous point in an open list', () => {
      const { component, addSpy } = createLocationList([[1, 2], [3, 4]]);
      component.add();
      expect(addSpy).toHaveBeenCalledWith(undefined, [3, 4], undefined);
    });

    it('copies the next point when inserting first', () => {
      const { component, addSpy } = createLocationList([[1, 2], [3, 4]]);
      component.add(0);
      expect(addSpy).toHaveBeenCalledWith(0, [1, 2], undefined);
    });

    it('leaves the point unset without valid neighbours', () => {
      const { component, addSpy } = createLocationList([[0, 0]]);
      component.add();
      expect(addSpy).toHaveBeenCalledWith(undefined, undefined, undefined);
    });
  });

  describe('ring closure', () => {
    function createRing(values: any[]) {
      const component = TestBed.runInInjectionContext(() => new ListTypeComponent());
      const formControl = new FormArray(values.map(v => new FormControl(v)));
      const model = [...values];
      component.field = {
        fieldArray: { type: 'location' },
        fieldGroup: values.map((_, i) => ({ id: `field-${i}` })),
        model,
        formControl,
        props: { ring: true },
      } as any;
      vi.spyOn(FieldArrayType.prototype, 'add').mockImplementation(function(this: any, index?: number, initialModel?: any) {
        const i = index ?? this.formControl.length;
        this.model.splice(i, 0, initialModel);
        this.formControl.insert(i, new FormControl(initialModel));
      });
      component.ngOnInit();
      return { component, formControl };
    }

    afterEach(() => vi.restoreAllMocks());

    it('mirrors an edited first position into the closing position', () => {
      const { component, formControl } = createRing([[0, 0], [1, 0], [1, 1], [0, 0]]);
      formControl.at(0).setValue([2, 2]);
      (component as any).closeRing();
      expect(formControl.value).toEqual([[2, 2], [1, 0], [1, 1], [2, 2]]);
      component.ngOnDestroy();
    });

    it('appends a closing position when the whole ring is replaced', () => {
      const { component, formControl } = createRing([[0, 0], [1, 0], [1, 1], [0, 0]]);
      formControl.setValue([[0, 0], [1, 0], [1, 1], [0, 1]]);
      (component as any).closeRing();
      expect(formControl.value).toEqual([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]);
      expect(closedRings.has(formControl)).toBe(true);
      component.ngOnDestroy();
    });
  });
});
