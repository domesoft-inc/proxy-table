// The app's version, the one in the top package.json: the build writes it in (vite.config.ts).
// Tests run without a build and say "dev".
declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
