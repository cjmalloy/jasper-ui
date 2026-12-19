/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { provideRouter } from '@angular/router';

import { UserComponent } from './user.component';

describe('UserComponent', () => {
  let component: UserComponent;
  let fixture: ComponentFixture<UserComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ReactiveFormsModule,
        UserComponent,
      ],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UserComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('user', { tag: 'user/test' });
    fixture.detectChanges();
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('fills the edit form from the User when editing starts', () => {
    fixture.componentRef.setInput('user', {
      tag: '+user/test',
      origin: '',
      name: 'Test',
      readAccess: ['public', 'plugin/inbox/test'],
      writeAccess: ['+custom'],
      external: { ids: ['a'] },
    });
    component.toggleEditing();

    expect(component.editForm.getRawValue()).toMatchObject({
      name: 'Test',
      notifications: ['plugin/inbox/test'],
      readAccess: ['public'],
      writeAccess: ['+custom'],
      tagReadAccess: [],
      tagWriteAccess: [],
      external: JSON.stringify({ ids: ['a'] }, null, 2),
    });
  });

  it('keeps a hidden draft until it is cancelled', () => {
    fixture.componentRef.setInput('user', { tag: '+user/test', origin: '', name: 'Test' });
    component.toggleEditing();
    component.editForm.get('name')!.setValue('Edited');
    component.editForm.markAsDirty();
    component.toggleEditing();
    expect(component.draft()).toBe(true);

    component.toggleEditing();
    expect(component.editForm.get('name')!.value).toBe('Edited');

    component.cancelEdit();
    expect(component.draft()).toBe(false);
    component.toggleEditing();
    expect(component.editForm.get('name')!.value).toBe('Test');
  });
});
