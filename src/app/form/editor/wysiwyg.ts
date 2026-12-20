/**
 * Handle a WYSIWYG markdown editor (plugin/tiptap, plugin/crepe) passes to the
 * editor component, like the monaco editor instance.
 */
export interface WysiwygEditor {
  /** Root element, used for fullscreen and to capture file pastes and drops. */
  el: HTMLElement;
  /** The contenteditable element. */
  input: HTMLElement;
  focus(): void;
  /** Aborted when the editor is destroyed. */
  signal: AbortSignal;
}

/** Turns a markdown image URL into one the browser can load, such as cache: URLs. */
export type FetchUrl = (url: string) => string;

/** Uploads a file and returns its URL. */
export type UploadFile = (file: File) => Promise<string>;
