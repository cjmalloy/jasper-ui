/// <reference types="vitest/globals" />
import { CHECK_VALIDITY, CheckValidity, scrollToFirstInvalid } from './form';

describe('scrollToFirstInvalid', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('opens collapsed ancestor details, scrolls to the invalid input, and reports validity', () => {
    container.innerHTML = `
      <form class="ng-invalid">
        <div class="ng-invalid">
          <details class="outer">
            <summary>Outer</summary>
            <details class="inner">
              <summary>Inner</summary>
              <input id="target" type="url" class="ng-invalid" value="/@channelName">
            </details>
          </details>
        </div>
      </form>
    `;
    const outer = container.querySelector<HTMLDetailsElement>('.outer')!;
    const inner = container.querySelector<HTMLDetailsElement>('.inner')!;
    const input = container.querySelector<HTMLInputElement>('#target')!;
    const scrollIntoView = vi.fn();
    input.scrollIntoView = scrollIntoView;
    const reportValidity = vi.spyOn(input, 'reportValidity');

    expect(outer.open).toBe(false);
    expect(inner.open).toBe(false);

    scrollToFirstInvalid(container);

    expect(outer.open).toBe(true);
    expect(inner.open).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
    expect(reportValidity).toHaveBeenCalled();
  });

  it('skips disabled inputs', () => {
    container.innerHTML = `
      <form class="ng-invalid">
        <input id="disabled" type="radio" class="ng-invalid" disabled>
        <input id="enabled" type="radio" class="ng-invalid">
      </form>
    `;
    const disabled = container.querySelector<HTMLInputElement>('#disabled')!;
    const enabled = container.querySelector<HTMLInputElement>('#enabled')!;
    disabled.scrollIntoView = vi.fn();
    enabled.scrollIntoView = vi.fn();
    const disabledReport = vi.spyOn(disabled, 'reportValidity');
    const enabledReport = vi.spyOn(enabled, 'reportValidity');

    scrollToFirstInvalid(container);

    expect(disabledReport).not.toHaveBeenCalled();
    expect(enabledReport).toHaveBeenCalled();
  });

  it('skips inputs whose field reports valid', () => {
    container.innerHTML = `
      <form class="ng-invalid">
        <div id="valid-field"><input id="stale" type="number" class="ng-invalid"></div>
        <input id="actual-invalid" type="text" class="ng-invalid" value="bad">
      </form>
    `;
    const stale = container.querySelector<HTMLInputElement>('#stale')!;
    const actualInvalid = container.querySelector<HTMLInputElement>('#actual-invalid')!;
    stale.setCustomValidity('stale');
    container.querySelector('#valid-field')!.addEventListener(CHECK_VALIDITY, e => (e as CheckValidity).detail.valid = true);
    stale.scrollIntoView = vi.fn();
    actualInvalid.scrollIntoView = vi.fn();
    const staleReport = vi.spyOn(stale, 'reportValidity');
    const invalidReport = vi.spyOn(actualInvalid, 'reportValidity');

    scrollToFirstInvalid(container);

    expect(staleReport).not.toHaveBeenCalled();
    expect(invalidReport).toHaveBeenCalled();
  });

  it('skips valid inputs that are HTML5 :invalid (such as @origin in type=email)', () => {
    container.innerHTML = `
      <form class="ng-invalid">
        <input id="valid-origin" type="email" class="ng-valid" value="@origin">
        <input id="actual-invalid" type="text" class="ng-invalid" value="bad">
      </form>
    `;
    const validOrigin = container.querySelector<HTMLInputElement>('#valid-origin')!;
    const actualInvalid = container.querySelector<HTMLInputElement>('#actual-invalid')!;
    validOrigin.scrollIntoView = vi.fn();
    actualInvalid.scrollIntoView = vi.fn();
    const validReport = vi.spyOn(validOrigin, 'reportValidity');
    const invalidReport = vi.spyOn(actualInvalid, 'reportValidity');

    scrollToFirstInvalid(container);

    expect(validReport).not.toHaveBeenCalled();
    expect(invalidReport).toHaveBeenCalled();
  });
});
