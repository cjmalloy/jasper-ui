/// <reference types="vitest/globals" />
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { Ref } from '../../../model/ref';
import { RefService } from '../../../service/api/ref.service';
import { AuthzService } from '../../../service/authz.service';
import { Store } from '../../../store/store';
import { AiPermissionRequestComponent } from './ai-permission-request.component';

describe('AI permission request', () => {
  function render(settings?: object, author = '+user/alice') {
    const ref: Ref = {
      url: 'spec:prompt', origin: '@test', modifiedString: 'cursor',
      tags: [author, 'plugin/llm/request', ...(settings ? ['plugin/llm'] : [])],
      plugins: {
        'plugin/llm/request': { role: 'ROLE_USER', read: ['_notes', '_books'], tagWrite: ['+reports'] },
        ...(settings ? { 'plugin/llm': settings } : {}),
      },
    };
    const patch = vi.fn().mockReturnValue(of('next'));
    const get = vi.fn().mockReturnValue(of({ ...ref, plugins: {}, tags: [author] }));
    const refresh = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: RefService, useValue: { patch, get } },
        { provide: Store, useValue: { account: { tag: () => '+user/alice@test' }, eventBus: { refresh } } },
        { provide: AuthzService, useValue: { writeAccess: () => true } },
      ],
    });
    const fixture = TestBed.createComponent(AiPermissionRequestComponent);
    fixture.componentRef.setInput('ref', ref);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { fixture, el, patch, get, refresh };
  }

  it('shows the requested permissions and merges them without lowering the existing role', () => {
    const { refresh, el, patch } = render({ model: 'custom', role: 'ROLE_EDITOR', read: ['_old', '_notes'] });
    expect(el.textContent).toContain('Role: ROLE_USER; Read Access: _notes, _books; Tag Write Access: +reports');
    el.querySelector('button')!.click();
    expect(patch).toHaveBeenCalledWith('spec:prompt', '@test', 'cursor', [
      { op: 'remove', path: '/plugins/plugin~1llm~1request' },
      { op: 'remove', path: '/tags/1' },
      { op: 'add', path: '/plugins/plugin~1llm', value: {
        model: 'custom', role: 'ROLE_EDITOR', read: ['_old', '_notes', '_books'], tagWrite: ['+reports'],
      } },
    ]);
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ url: 'spec:prompt', plugins: {} }));
  });

  it('adds LLM settings to a prompt that has none', () => {
    const { el, patch } = render();
    el.querySelector('button')!.click();
    expect(patch.mock.calls[0][3].slice(2)).toEqual([
      { op: 'add', path: '/tags/-', value: 'plugin/llm' },
      { op: 'add', path: '/plugins/plugin~1llm', value: {
        role: 'ROLE_USER', read: ['_notes', '_books'], tagWrite: ['+reports'],
      } },
    ]);
  });

  it('cancels without changing existing LLM settings', () => {
    const { el, patch } = render({ role: 'ROLE_VIEWER' });
    el.querySelectorAll('button')[1].click();
    expect(patch.mock.calls[0][3]).toEqual([
      { op: 'remove', path: '/plugins/plugin~1llm~1request' },
      { op: 'remove', path: '/tags/1' },
    ]);
  });

  it('keeps the request visible when the patch fails', () => {
    const { fixture, el, patch, get } = render();
    patch.mockReturnValue(throwError(() => ({ status: 409, error: { detail: 'Ref changed' } })));
    el.querySelector('button')!.click();
    fixture.detectChanges();
    expect(get).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    expect(el.querySelector('button')!.disabled).toBe(false);
  });

  it('does not offer approval to other editors', () => {
    expect(render({}, '+user/bob').el.querySelector('button')).toBeNull();
  });
});
