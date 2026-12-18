/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { RefSummaryComponent } from './summary.component';

describe('RefSummaryComponent', () => {
  let component: RefSummaryComponent;
  let fixture: ComponentFixture<RefSummaryComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [forwardRef(() => RefSummaryComponent)],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RefSummaryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should tag replies internal when comments already exist', () => {
    vi.spyOn(component.admin, 'getPlugin').mockImplementation(tag => tag === 'plugin/comment' ? { tag } as any : undefined);
    component.store.view.ref.set({
      url: 'https://example.com', origin: '',
      metadata: { plugins: { 'plugin/comment': 2 } },
    } as any);
    expect(component.replyTags()).toEqual(expect.arrayContaining(['plugin/comment', 'internal']));
  });

  it('should tag replies internal when threads already exist', () => {
    vi.spyOn(component.admin, 'getPlugin').mockImplementation(tag => tag === 'plugin/thread' ? { tag } as any : undefined);
    component.store.view.ref.set({
      url: 'https://example.com', origin: '',
      metadata: { plugins: { 'plugin/thread': 2 } },
    } as any);
    expect(component.replyTags()).toEqual(expect.arrayContaining(['plugin/thread', 'internal']));
  });
});
