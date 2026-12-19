declare module 'handlebars/dist/cjs/handlebars' {
  import * as Handlebars from 'handlebars';
  export const precompile: typeof Handlebars.precompile;
  export const compile: typeof Handlebars.compile;
  export const registerHelper: typeof Handlebars.registerHelper;
  export const createFrame: typeof Handlebars.createFrame;
  export const SafeString: typeof Handlebars.SafeString;
  export type HelperOptions = Handlebars.HelperOptions;
}
