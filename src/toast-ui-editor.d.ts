// The package exports map has no types condition, so bundler resolution cannot find its typings
declare module '@toast-ui/editor' {
  export interface ImageNode {
    attrs: { imageUrl: string; altText?: string | null };
  }

  export interface NodeView {
    dom: HTMLElement;
    stopEvent?: () => boolean;
  }

  export interface ImageMdNode {
    destination: string | null;
    title: string | null;
  }

  export type HTMLToken =
    | { type: 'openTag'; tagName: string; classNames?: string[]; attributes?: Record<string, string>; selfClose?: boolean }
    | { type: 'closeTag'; tagName: string }
    | { type: 'text' | 'html'; content: string };

  export interface HTMLContext {
    getChildrenText(node: ImageMdNode): string;
    skipChildren(): void;
  }

  export type HTMLConvertor = (node: ImageMdNode, context: HTMLContext) => HTMLToken | HTMLToken[] | null;

  export interface PluginInfo {
    wysiwygNodeViews?: { image?: (node: ImageNode) => NodeView };
    toHTMLRenderers?: { image?: HTMLConvertor };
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
    plugins?: (() => PluginInfo)[];
  }

  export default class Editor {
    constructor(options: EditorOptions);
    on(type: 'change' | 'caretChange' | 'focus' | 'blur', handler: () => void): void;
    addHook(type: 'addImageBlobHook', handler: (blob: Blob | File, callback: (url: string, text?: string) => void) => void): void;
    focus(): void;
    blur(): void;
    getMarkdown(): string;
    setMarkdown(markdown: string, cursorToEnd?: boolean): void;
    getScrollTop(): number;
    setScrollTop(value: number): void;
    destroy(): void;
  }
}
