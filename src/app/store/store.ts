import { computed, inject, Injectable, signal } from '@angular/core';
import { BusService } from '../service/bus.service';
import { AccountStore } from './account';
import { LocalStore } from './local';
import { OriginStore } from './origin';
import { ProgressStore } from './progress';
import { RouterStore } from './router';
import { SubmitStore } from './submit';
import { VideoStore } from './video';
import { ViewStore } from './view';

@Injectable({
  providedIn: 'root'
})
export class Store {
  private route = inject(RouterStore);
  private bus = inject(BusService);

  local = new LocalStore();
  origins = new OriginStore();
  account = new AccountStore(this.origins);
  view = new ViewStore(this.route, this.account);
  video = new VideoStore();
  progress = new ProgressStore();
  submit = new SubmitStore(this.route, this.bus);

  readonly theme = signal('init-theme');
  readonly hotkey = signal(false);
  readonly offline = signal(false);
  readonly viewportHeight = signal(screen.height);
  readonly helpSteps = signal(0);
  readonly helpStepIndex = signal(-1);

  readonly darkTheme = computed(() => this.theme() === 'dark-theme');

  constructor() {
    // @ts-ignore
    window.store = this;
  }
}
