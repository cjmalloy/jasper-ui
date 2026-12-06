// The package exports map has no types condition, so bundler resolution cannot find its typings
declare module '@toast-ui/editor' {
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
  }

  export default class Editor {
    constructor(options: EditorOptions);
    on(type: 'change' | 'caretChange' | 'focus' | 'blur', handler: () => void): void;
    focus(): void;
    blur(): void;
    getMarkdown(): string;
    setMarkdown(markdown: string, cursorToEnd?: boolean): void;
    getScrollTop(): number;
    setScrollTop(value: number): void;
    destroy(): void;
  }
}
