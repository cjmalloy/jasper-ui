/**
 * The only dynamic entry for KaTeX, so it and the marked extension load as one chunk
 * instead of a stub chunk that then requests the shared KaTeX chunk.
 */
export { default as katex } from 'katex';
export { default as markedKatex } from 'marked-katex-extension';
