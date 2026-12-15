/** Version from package.json, injected by Vite at build time. */
declare const __APP_VERSION__: string;
/** True in the hosted build (installable app with offline service worker), false in the single-file build. */
declare const __PWA__: boolean;
/** OpenChemLib's resources.json (see the alias in vite.config.ts): file path → file text. */
declare module '@ocl-resources' {
  const resources: Record<string, string>;
  export default resources;
}
