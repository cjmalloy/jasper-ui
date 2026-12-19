import { computed, signal } from '@angular/core';

export type progress = (msg?: string, p?: number) => void;

export class ProgressStore {

  private readonly state = signal({
    messages: [] as string[],
    num: 0,
    den: 0,
  });

  readonly messages = computed(() => this.state().messages);
  readonly num = computed(() => this.state().num);
  readonly den = computed(() => this.state().den);

  /**
   * Add steps to ongoing progress, or reset completed progress.
   */
  clear(steps = 0) {
    if (!steps || !this.den() || this.num() >= this.den()) {
      this.state.set({ messages: [], num: 0, den: steps });
    } else {
      this.state.update(progress => ({ ...progress, den: progress.den + steps }));
    }
  }

  msg(msg: string) {
    this.state.update(progress => ({ ...progress, messages: [...progress.messages, msg] }));
  }

  steps(steps = 1) {
    this.state.update(progress => ({ ...progress, den: progress.den + steps }));
  }

  progress(msg?: string, steps = 1) {
    this.state.update(progress => ({
      ...progress,
      messages: msg ? [...progress.messages, msg] : progress.messages,
      num: progress.num + steps,
    }));
  }
}
