/// <reference types="vitest/globals" />
import { scrollToFirstInvalid } from './form';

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

  it('sets a fallback custom validity message when HTML5 validity is valid and clears it on input', () => {
    container.innerHTML = `
      <form class="ng-invalid">
        <input id="target" type="text" class="ng-invalid" value="bad">
      </form>
    `;
    const input = container.querySelector<HTMLInputElement>('#target')!;
    input.scrollIntoView = vi.fn();
    const reportValidity = vi.spyOn(input, 'reportValidity');

    scrollToFirstInvalid(container);

    expect(input.validationMessage).not.toBe('');
    expect(reportValidity).toHaveBeenCalled();

    input.dispatchEvent(new Event('input'));
    expect(input.validationMessage).toBe('');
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
