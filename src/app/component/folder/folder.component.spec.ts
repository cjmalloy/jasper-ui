/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { forwardRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ExtService } from '../../service/api/ext.service';

import { FolderComponent } from './folder.component';

describe('FolderComponent', () => {
  let component: FolderComponent;
  let fixture: ComponentFixture<FolderComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [forwardRef(() => FolderComponent)],
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FolderComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('ext', { tag: 'folder'});
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should look up the parent folder in the same origin', () => {
    const getCachedExt = vi.spyOn(TestBed.inject(ExtService), 'getCachedExt').mockReturnValue(of({ tag: 'a', origin: '@other' }));
    fixture.componentRef.setInput('tag', 'a/b');
    fixture.componentRef.setInput('ext', { tag: 'a/b', origin: '@other' });
    fixture.detectChanges();
    expect(getCachedExt).toHaveBeenLastCalledWith('a@other');
    expect(component.parent()?.origin).toBe('@other');
  });

  it('should look up the parent folder in the default origin', () => {
    const getCachedExt = vi.spyOn(TestBed.inject(ExtService), 'getCachedExt').mockReturnValue(of({ tag: 'a', origin: '' }));
    fixture.componentRef.setInput('tag', 'a/b');
    fixture.componentRef.setInput('ext', { tag: 'a/b', origin: '' });
    fixture.detectChanges();
    expect(getCachedExt).toHaveBeenLastCalledWith('a@');
  });
});
