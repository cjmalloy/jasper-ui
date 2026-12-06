import { describe, expect, it } from 'vitest';
import { dataUrl, embedUrl, iframeUrl, isAppOrigin, listenToIframe, setIframeSrc } from './embed';

describe('embedUrl', () => {
  const embed = 'https://www.youtube-nocookie.com/embed/abc123';

  it('should convert watch URLs', () => {
    expect(embedUrl('https://www.youtube.com/watch?v=abc123')).toBe(embed);
    expect(embedUrl('https://youtube.com/watch?v=abc123&si=xyz')).toBe(embed);
    expect(embedUrl('https://m.youtube.com/watch?v=abc123')).toBe(embed);
    expect(embedUrl('https://music.youtube.com/watch?v=abc123&si=xyz')).toBe(embed);
  });

  it('should convert short links and shorts', () => {
    expect(embedUrl('https://youtu.be/abc123?si=xyz')).toBe(embed);
    expect(embedUrl('https://www.youtube.com/shorts/abc123')).toBe(embed);
    expect(embedUrl('https://www.youtube.com/live/abc123')).toBe(embed);
  });

  it('should keep embed URLs', () => {
    expect(embedUrl('https://www.youtube.com/embed/abc123?feature=oembed')).toBe(embed);
    expect(embedUrl(embed)).toBe(embed);
  });

  it('should convert timestamps and playlists', () => {
    expect(embedUrl('https://www.youtube.com/watch?v=abc123&t=1m30s')).toBe(embed + '?start=90');
    expect(embedUrl('https://youtu.be/abc123?t=42')).toBe(embed + '?start=42');
    expect(embedUrl('https://www.youtube.com/watch?v=abc123&list=PL1')).toBe(embed + '?list=PL1');
    expect(embedUrl('https://music.youtube.com/playlist?list=PL1')).toBe('https://www.youtube-nocookie.com/embed/videoseries?list=PL1');
  });

  it('should leave other URLs alone', () => {
    expect(embedUrl('https://example.com/watch?v=abc123')).toBe('https://example.com/watch?v=abc123');
    expect(embedUrl('blob:https://example.com/123')).toBe('blob:https://example.com/123');
    expect(embedUrl('')).toBe('');
  });
});

describe('iframeUrl', () => {
  it('should allow web pages and data: URLs', () => {
    expect(iframeUrl('https://example.com/page')).toBe('https://example.com/page');
    expect(iframeUrl('http://example.com/')).toBe('http://example.com/');
    expect(iframeUrl('data:text/html,hi')).toBe('data:text/html,hi');
  });

  it('should block URLs that run with the app origin', () => {
    expect(iframeUrl('javascript:alert(1)')).toBe('about:blank');
    expect(iframeUrl(' JavaScript:alert(1)')).toBe('about:blank');
    expect(iframeUrl('blob:https://example.com/123')).toBe('about:blank');
    expect(iframeUrl('about:srcdoc')).toBe('about:blank');
    expect(iframeUrl('cache:123')).toBe('about:blank');
  });

  it('should not resolve an empty URL to the app', () => {
    expect(iframeUrl('')).toBe('about:blank');
    expect(iframeUrl(' ')).toBe('about:blank');
  });

  it('should resolve relative URLs', () => {
    expect(iframeUrl('/api/v1/ref')).toBe(window.location.origin + '/api/v1/ref');
    expect(iframeUrl('//example.com/embed')).toBe(window.location.protocol + '//example.com/embed');
  });
});

describe('isAppOrigin', () => {
  it('should match relative and same-origin URLs', () => {
    expect(isAppOrigin('/api/v1/ref')).toBe(true);
    expect(isAppOrigin('index.html')).toBe(true);
    expect(isAppOrigin(window.location.origin + '/test')).toBe(true);
    expect(isAppOrigin('//' + window.location.host + '/test')).toBe(true);
  });

  it('should not match other origins', () => {
    expect(isAppOrigin('https://example.com/')).toBe(false);
    expect(isAppOrigin('data:text/html,hi')).toBe(false);
    expect(isAppOrigin('about:blank')).toBe(false);
  });
});

describe('setIframeSrc', () => {
  function sandboxed() {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    return iframe;
  }

  it('should give pages on the app origin an opaque origin', () => {
    for (const url of ['/api/v1/ref', 'index.html', window.location.origin + '/test']) {
      const iframe = sandboxed();
      setIframeSrc(iframe, url);
      expect(iframe.getAttribute('sandbox')!.split(' ').includes('allow-same-origin')).toBe(false);
      expect(iframe.getAttribute('sandbox')!.split(' ').includes('allow-scripts')).toBe(true);
    }
  });

  it('should keep allow-same-origin for other origins', () => {
    const iframe = sandboxed();
    setIframeSrc(iframe, '/api/v1/ref');
    setIframeSrc(iframe, 'https://example.com/');
    expect(iframe.src).toBe('https://example.com/');
    expect(iframe.getAttribute('sandbox')!.split(' ').includes('allow-same-origin')).toBe(true);
  });

  it('should give opaque pages an opaque origin', () => {
    const iframe = sandboxed();
    setIframeSrc(iframe, 'https://api.example.com/proxy?url=cache:1', true);
    expect(iframe.getAttribute('sandbox')!.split(' ').includes('allow-same-origin')).toBe(false);
  });

  it('should not add a sandbox to unsandboxed iframes', () => {
    const iframe = document.createElement('iframe');
    setIframeSrc(iframe, '/api/v1/proxy/file.pdf?url=cache:1');
    expect(iframe.hasAttribute('sandbox')).toBe(false);
    expect(iframe.src).toBe(window.location.origin + '/api/v1/proxy/file.pdf?url=cache:1');
  });

  it('should block URLs that run with the app origin', () => {
    const iframe = document.createElement('iframe');
    setIframeSrc(iframe, 'javascript:alert(1)');
    expect(iframe.src).toBe('about:blank');
  });
});

describe('dataUrl', () => {
  it('should encode HTML', () => {
    expect(dataUrl('<p>#1 & 100%</p>')).toBe('data:text/html;charset=utf-8,%3Cp%3E%231%20%26%20100%25%3C%2Fp%3E');
  });
});

describe('listenToIframe', () => {
  function post(target: Window, source: Window | null, data: any) {
    target.dispatchEvent(new MessageEvent('message', { source, data }));
  }

  it('only hears messages from the iframe', () => {
    const iframe = document.createElement('iframe');
    document.body.append(iframe);
    const heard: any[] = [];
    const stop = listenToIframe(iframe, e => heard.push(e.data));
    post(window, window, 'app');
    post(window, iframe.contentWindow, 'iframe');
    stop();
    post(window, iframe.contentWindow, 'stopped');
    expect(heard).toEqual(['iframe']);
    iframe.remove();
  });

  it('hears messages posted to a picture-in-picture window', () => {
    const host = document.createElement('iframe');
    document.body.append(host);
    const pip = host.contentWindow!;
    const iframe = pip.document.createElement('iframe');
    pip.document.body.append(iframe);
    const heard: any[] = [];
    const stop = listenToIframe(iframe, e => heard.push(e.data));
    post(pip, iframe.contentWindow, 'pip');
    stop();
    post(pip, iframe.contentWindow, 'stopped');
    expect(heard).toEqual(['pip']);
    host.remove();
  });
});
