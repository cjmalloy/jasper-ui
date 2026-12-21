import { Component, input } from '@angular/core';
import { Mod } from '../../model/tag';
import { PluginComponent } from '../plugin/plugin.component';
import { TemplateComponent } from '../template/template.component';

@Component({
  selector: 'app-mod',
  templateUrl: './mod.component.html',
  styleUrl: './mod.component.scss',
  imports: [
    PluginComponent,
    TemplateComponent,
  ],
})
export class ModComponent {
  readonly mod = input<Mod | undefined>();
}
