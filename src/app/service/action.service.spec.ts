/// <reference types="vitest/globals" />
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defer, firstValueFrom, of, throwError } from 'rxjs';

import { Store } from '../store/store';
import { ActionService } from './action.service';
import { RefService } from './api/ref.service';
import { BusService } from './bus.service';
import { FnService } from './api/fn.service';

describe('ActionService', () => {
  let service: ActionService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    service = TestBed.inject(ActionService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should call server functions from the plugin API', async () => {
    const run = vi.spyOn(TestBed.inject(FnService), 'run').mockReturnValue(of('ok'));

    expect(await firstValueFrom(service.wrap().fn('fn/scrape/web', { params: { url: 'https://example.com' } }))).toBe('ok');
    expect(run).toHaveBeenCalledWith('fn/scrape/web', { params: { url: 'https://example.com' } });
  });

  it('should store a single plugin value', async () => {
    const ref = {
      url: 'https://example.com',
      origin: '',
      modifiedString: '2026-01-01T00:00:00Z',
    };
    const merge = vi.spyOn((service as any).refs, 'merge').mockReturnValue(of('2026-01-01T00:00:01Z'));

    await firstValueFrom(service.patch$({ plugins: { 'plugin/score': 42 } }, ref));

    expect(merge).toHaveBeenCalledWith(ref.url, '', '2026-01-01T00:00:00Z', {
      tags: ['plugin/score'],
      plugins: { 'plugin/score': 42 },
    });
  });

  it('removes a plugin and adds its parent in one patch without retaining the removed tag', async () => {
    const ref = {
      url: 'spec:prompt', origin: '', modifiedString: 'cursor',
      tags: ['+user/alice', 'plugin/llm/request'],
      plugins: { 'plugin/llm/request': { read: ['_notes'] } },
    };
    const merge = vi.spyOn(TestBed.inject(RefService), 'merge').mockReturnValue(of('2026-01-01T00:00:01Z'));
    const plugins = { 'plugin/llm/request': null, 'plugin/llm': { read: ['_notes'] } };
    await firstValueFrom(service.patch$({ plugins }, ref));
    expect(merge).toHaveBeenCalledWith(ref.url, '', 'cursor', { tags: ['+user/alice', 'plugin/llm'], plugins });
    expect(ref.tags).toEqual(['+user/alice', 'plugin/llm']);
    expect(ref.plugins).toEqual({ 'plugin/llm': { read: ['_notes'] } });
  });

  it('does not retry a plugin removal against an unseen revision', async () => {
    const refs = TestBed.inject(RefService);
    const get = vi.spyOn(refs, 'get');
    vi.spyOn(refs, 'merge').mockReturnValue(throwError(() => ({ status: 409 })));
    const ref = { url: 'spec:prompt', modifiedString: 'cursor', tags: ['plugin/llm/request'] };
    await expect(firstValueFrom(service.patch$({ plugins: { 'plugin/llm/request': null } }, ref)))
      .rejects.toMatchObject({ status: 409 });
    expect(get).not.toHaveBeenCalled();
    expect(ref.tags).toEqual(['plugin/llm/request']);
  });

  it('should not add a tag when the tag is already present', async () => {
    const ref = {
      url: 'https://example.com',
      origin: '',
      modifiedString: '2026-01-01T00:00:00Z',
      tags: ['plugin/score'],
      plugins: { 'plugin/score': 0 },
    };
    const merge = vi.spyOn((service as any).refs, 'merge').mockReturnValue(of('2026-01-01T00:00:01Z'));

    await firstValueFrom(service.patch$({ plugins: { 'plugin/score': 99 } }, ref));

    expect(merge).toHaveBeenCalledWith(ref.url, '', '2026-01-01T00:00:00Z', {
      plugins: { 'plugin/score': 99 },
    });
  });

  it('should store multiple plugin values in one patch', async () => {
    const ref = {
      url: 'https://example.com',
      origin: '',
      modifiedString: '2026-01-01T00:00:00Z',
      comment: '',
      plugins: { existing: true },
    };
    const merge = vi.spyOn((service as any).refs, 'merge').mockReturnValue(of('2026-01-01T00:00:01Z'));

    await firstValueFrom(service.patch$({
      comment: 'map',
      plugins: {
        'plugin/a': { enabled: true },
        'plugin/b': 42,
      },
    }, ref));

    expect(merge).toHaveBeenCalledWith(ref.url, '', '2026-01-01T00:00:00Z', {
      comment: 'map',
      tags: ['plugin/a', 'plugin/b'],
      plugins: {
        'plugin/a': { enabled: true },
        'plugin/b': 42,
      },
    });
    expect(ref.comment).toBe('map');
    expect(ref.plugins).toEqual({
      existing: true,
      'plugin/a': { enabled: true },
      'plugin/b': 42,
    });
  });

  it('should only add tags that are missing when some are already present', async () => {
    const ref = {
      url: 'https://example.com',
      origin: '',
      modifiedString: '2026-01-01T00:00:00Z',
      tags: ['plugin/a'],
      plugins: { 'plugin/a': null },
    };
    const merge = vi.spyOn((service as any).refs, 'merge').mockReturnValue(of('2026-01-01T00:00:01Z'));

    await firstValueFrom(service.patch$({
      plugins: {
        'plugin/a': { enabled: true },
        'plugin/b': 42,
      },
    }, ref));

    expect(merge).toHaveBeenCalledWith(ref.url, '', '2026-01-01T00:00:00Z', {
      tags: ['plugin/a', 'plugin/b'],
      plugins: {
        'plugin/a': { enabled: true },
        'plugin/b': 42,
      },
    });
  });

  it('should hard-delete a ref when plugin/delete is not installed', async () => {
    const ref = { url: 'https://example.com', origin: '', tags: ['public'] };
    const del = vi.spyOn((service as any).refs, 'delete').mockReturnValue(of(null));
    const store = TestBed.inject(Store);
    const fire = vi.spyOn(TestBed.inject(BusService), 'fire');

    await firstValueFrom(service.apply$([{ event: 'delete' }], ref));

    expect(del).toHaveBeenCalledWith(ref.url, '');
    expect(fire).toHaveBeenCalledWith('deleted', ref);
  });

  it('should soft-delete a ref when plugin/delete is installed', async () => {
    const ref = { url: 'https://example.com', origin: '', tags: ['public'], modifiedString: '2026-01-01T00:00:00Z' };
    vi.spyOn((service as any).admin, 'getPlugin').mockReturnValue({ tag: 'plugin/delete' });
    const update = vi.spyOn((service as any).refs, 'update').mockReturnValue(of('2026-01-01T00:00:01Z'));
    const store = TestBed.inject(Store);
    const fire = vi.spyOn(TestBed.inject(BusService), 'fire');

    await firstValueFrom(service.apply$([{ event: 'delete' }], ref));

    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      url: ref.url,
      tags: ['plugin/delete', 'internal', 'public'],
    }));
    expect(fire).toHaveBeenCalledWith('deleted', ref);
  });

  it('should refresh a comment delete notice and fire deleted on force-delete', async () => {
    const ref = { url: 'comment:1', origin: '', sources: ['https://example.com'], tags: ['plugin/comment'] };
    const del = vi.spyOn((service as any).refs, 'delete').mockReturnValue(of(null));
    const store = TestBed.inject(Store);
    const refresh = vi.spyOn(TestBed.inject(BusService), 'refresh');
    const fire = vi.spyOn(TestBed.inject(BusService), 'fire');

    await firstValueFrom(service.apply$([{ event: 'force-delete' }], ref));

    expect(del).toHaveBeenCalledWith(ref.url, '');
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({
      url: ref.url,
      sources: ['https://example.com'],
      tags: ['plugin/comment', 'plugin/delete', 'internal'],
    }));
    expect(fire).toHaveBeenCalledWith('deleted', ref);
  });

  it('should copy a remote ref to the local origin and preserve protected/private plugin tags', async () => {
    const ref = {
      url: 'https://example.com',
      origin: '@remote',
      title: 'Remote',
      tags: ['public', '+restricted', '_private', '+plugin/secret', '_plugin/cache'],
      plugins: {
        '+plugin/secret': { value: 'secret' },
        '_plugin/cache': { value: 'cached' },
      },
    };
    const copied = { url: 'https://example.com', origin: '', title: 'Remote', tags: ['public', '+plugin/secret', '_plugin/cache'] };
    vi.spyOn((service as any).auth, 'canAddTag').mockReturnValue(true);
    const create = vi.spyOn((service as any).refs, 'create').mockReturnValue(of('2026-01-01T00:00:01Z'));
    const get = vi.spyOn((service as any).refs, 'get').mockReturnValue(of(copied));
    const store = TestBed.inject(Store);
    const fire = vi.spyOn(TestBed.inject(BusService), 'fire');

    await firstValueFrom(service.apply$([{ event: 'copy' }], ref));

    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      url: ref.url,
      origin: '',
      tags: ['public', '+plugin/secret', '_plugin/cache'],
      plugins: {
        '+plugin/secret': { value: 'secret' },
        '_plugin/cache': { value: 'cached' },
      },
    }));
    expect(get).toHaveBeenCalledWith(ref.url, '');
    expect(fire).toHaveBeenCalledWith('copied', ref, copied);
  });

  it('should preserve order in mixed action groups and skip reload after delete', async () => {
    const ref = { url: 'https://example.com', origin: '', tags: ['public'] };
    const order: string[] = [];
    vi.spyOn(service, 'tag$').mockImplementation(() => defer(() => {
      order.push('tag');
      return of('2026-01-01T00:00:01Z');
    }));
    vi.spyOn((service as any).refs, 'delete').mockImplementation(() => defer(() => {
      order.push('delete');
      return of(null);
    }));
    const store = TestBed.inject(Store);
    const reload = vi.spyOn(TestBed.inject(BusService), 'reload');

    await firstValueFrom(service.apply$([{ tag: 'archived' }, { event: 'force-delete' }], ref));

    expect(order).toEqual(['tag', 'delete']);
    expect(reload).not.toHaveBeenCalled();
  });

  it('should run a server function before downloading', async () => {
    const ref = { url: 'https://example.com', origin: '@main', tags: ['public'] };
    const order: string[] = [];
    const run = vi.spyOn(TestBed.inject(FnService), 'run').mockImplementation(() => defer(() => {
      order.push('fn');
      return of(null);
    }));
    vi.spyOn(service, 'download$').mockImplementation(() => defer(() => {
      order.push('download');
      return of(null);
    }));

    await firstValueFrom(service.apply$({ event: 'post:fn/origin/init', download: '{}' }, ref));

    expect(run).toHaveBeenCalledWith('fn/origin/init', expect.objectContaining({ method: 'POST', text: true }));
    expect(run.mock.calls[0][1]!.params!.toString()).toBe('url=https://example.com&refOrigin=@main');
    expect(order).toEqual(['fn', 'download']);
  });

  it('should not download when the server function fails', async () => {
    const ref = { url: 'https://example.com', origin: '', tags: ['public'] };
    vi.spyOn(TestBed.inject(FnService), 'run').mockReturnValue(throwError(() => new Error('fail')));
    let downloaded = false;
    vi.spyOn(service, 'download$').mockImplementation(() => defer(() => {
      downloaded = true;
      return of(null);
    }));

    await firstValueFrom(service.apply$({ event: 'post:fn/origin/init', download: '{}' }, ref), { defaultValue: null }).catch(() => null);

    expect(downloaded).toBe(false);
  });

  it('should pass an entity to a server function', async () => {
    const run = vi.spyOn(TestBed.inject(FnService), 'run').mockReturnValue(of(null));

    await firstValueFrom(service.applyEntity$({ event: 'post:fn/origin/outbox' }, 'user', { tag: '+user/bob', origin: '@main.other' }));

    expect(run).toHaveBeenCalledWith('fn/origin/outbox', expect.objectContaining({ method: 'POST', text: true }));
    expect(run.mock.calls[0][1]!.params!.toString()).toBe('type=user&tag=%2Buser/bob&tagOrigin=@main.other');
  });
});
