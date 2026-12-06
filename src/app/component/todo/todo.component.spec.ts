/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { TodoComponent } from './todo.component';

describe('TodoComponent', () => {
  let component: TodoComponent;
  let fixture: ComponentFixture<TodoComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TodoComponent],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TodoComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('adds items without a Ref', () => {
    const comments: string[] = [];
    component.comment.subscribe(c => comments.push(c));
    component.addText.set('milk');
    component.add();
    component.addText.set('eggs');
    component.add();
    expect(comments).toEqual(['- [ ] milk', '- [ ] milk\n- [ ] eggs']);
    expect(component.pushText()).toEqual([]);
  });

  it('keeps typed text when the synced text arrives', () => {
    component.addText.set('milk');
    component.add();
    component.addText.set('eggs');
    fixture.componentRef.setInput('text', '- [ ] milk');
    fixture.detectChanges();
    expect(component.addText()).toBe('eggs');
  });
});
