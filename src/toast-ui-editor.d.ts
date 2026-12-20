// The package exports map has no types condition, so bundler resolution cannot find its typings
declare module '@toast-ui/editor' {
  export interface ImageNode {
    attrs: { imageUrl: string; altText?: string | null };
    marks: readonly { type: { name: string }; attrs: Record<string, any> }[];
  }

  export interface NodeView {
    dom: HTMLElement;
    stopEvent?: () => boolean;
    destroy?: () => void;
  }

  export interface Emitter {
    listen(type: string, handler: (...args: any[]) => any): void;
    emit(type: string, ...args: any[]): any[];
  }

  export interface PluginContext {
    eventEmitter: Emitter;
  }

  export interface PluginInfo {
    wysiwygNodeViews?: { image?: (node: ImageNode, view: unknown, getPos: () => number | undefined, eventEmitter: Emitter) => NodeView };
  }

  export interface ToolbarItemOptions {
    name: string;
    tooltip?: string;
    className?: string;
    popup?: { body: HTMLElement; className?: string; style?: Record<string, string> };
  }

  export interface EditorOptions {
    el: HTMLElement;
    height?: string;
    minHeight?: string;
    initialEditType?: 'markdown' | 'wysiwyg';
    initialValue?: string;
    hideModeSwitch?: boolean;
    autofocus?: boolean;
    theme?: string;
    usageStatistics?: boolean;
    plugins?: ((context: PluginContext) => PluginInfo)[];
    toolbarItems?: (string | ToolbarItemOptions)[][];
  }

  export default class Editor {
    eventEmitter: Emitter;
    constructor(options: EditorOptions);
    on(type: 'change' | 'caretChange' | 'focus' | 'blur', handler: () => void): void;
    addHook(type: 'addImageBlobHook', handler: (blob: Blob | File, callback: (url: string, text?: string) => void) => void): void;
    focus(): void;
    exec(name: string, payload?: Record<string, any>): void;
    insertText(text: string): void;
    getSelectedText(): string;
    blur(): void;
    getMarkdown(): string;
    setSelection(start: number, end?: number): void;
    setMarkdown(markdown: string, cursorToEnd?: boolean): void;
    getScrollTop(): number;
    setScrollTop(value: number): void;
    destroy(): void;
  }
}
