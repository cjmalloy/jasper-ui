/// <reference types="vitest/globals" />
import { holdKeyboard, KEYBOARD_MIN_HEIGHT, opensKeyboard, trackAndroidKeyboard } from './virtual-keyboard';

describe('virtual keyboard', () => {
  let height: number;
  let stop: (() => void) | undefined;
  let input: HTMLInputElement;
  let checkbox: HTMLInputElement;

  const resize = (h: number) => {
    height = h;
    window.dispatchEvent(new Event('resize'));
  };
  const open = () => document.body.classList.contains('keyboard-open');

  beforeEach(() => {
    stop = undefined;
    height = 800;
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => height });
    input = document.createElement('input');
    checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    document.body.append(input, checkbox);
  });

  afterEach(() => {
    stop?.();
    input.remove();
    checkbox.remove();
    document.body.classList.remove('android');
  });

  it('should only treat text fields as opening the keyboard', () => {
    expect(opensKeyboard(input)).toBe(true);
    expect(opensKeyboard(checkbox)).toBe(false);
    expect(opensKeyboard(document.createElement('textarea'))).toBe(true);
    expect(opensKeyboard(document.createElement('button'))).toBe(false);
    expect(opensKeyboard(null)).toBe(false);
  });

  it('should detect the keyboard on Android when a text field is focused and the viewport shrinks', () => {
    document.body.classList.add('android');
    stop = trackAndroidKeyboard();
    input.focus();
    expect(open()).toBe(false);
    resize(800 - KEYBOARD_MIN_HEIGHT - 100);
    expect(open()).toBe(true);
    resize(800);
    expect(open()).toBe(false);
  });

  it('should ignore a small resize such as a collapsing toolbar', () => {
    document.body.classList.add('android');
    stop = trackAndroidKeyboard();
    input.focus();
    resize(800 - 56);
    expect(open()).toBe(false);
  });

  it('should ignore a shrunk viewport without a focused text field', () => {
    document.body.classList.add('android');
    stop = trackAndroidKeyboard();
    checkbox.focus();
    resize(400);
    expect(open()).toBe(false);
    input.focus();
    expect(open()).toBe(true);
  });

  it('should stay open after leaving the text field until the viewport recovers', () => {
    document.body.classList.add('android');
    stop = trackAndroidKeyboard();
    input.focus();
    resize(400);
    expect(open()).toBe(true);
    checkbox.focus();
    expect(open()).toBe(true);
    resize(800);
    expect(open()).toBe(false);
  });

  it('should stay open when rotating with the keyboard open', () => {
    document.body.classList.add('android');
    let width = 400;
    Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => width });
    stop = trackAndroidKeyboard();
    input.focus();
    resize(400);
    expect(open()).toBe(true);
    width = 800;
    resize(150);
    expect(open()).toBe(true);
    resize(380);
    expect(open()).toBe(false);
    resize(150);
    expect(open()).toBe(true);
  });

  it('should hold the keyboard with a stand-in field until focus moves to the real field', () => {
    const before = document.body.children.length;
    holdKeyboard();
    const proxy = document.activeElement as HTMLInputElement;
    expect(opensKeyboard(proxy)).toBe(true);
    expect(proxy).not.toBe(input);
    input.focus();
    expect(proxy.isConnected).toBe(false);
    expect(document.body.children.length).toBe(before);
  });

  it('should not steal focus from a field that already has the keyboard', () => {
    input.focus();
    holdKeyboard();
    expect(document.activeElement).toBe(input);
  });

  it('should remove the stand-in field after the timeout', () => {
    vi.useFakeTimers();
    holdKeyboard(null, 100);
    const proxy = document.activeElement as HTMLInputElement;
    vi.advanceTimersByTime(100);
    expect(proxy.isConnected).toBe(false);
    vi.useRealTimers();
  });

  it('should do nothing outside Android', () => {
    stop = trackAndroidKeyboard();
    input.focus();
    resize(400);
    expect(open()).toBe(false);
  });
});
