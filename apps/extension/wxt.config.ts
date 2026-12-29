import { APP_NAME } from '@commend/core/app';
import { EXTENSION_VERSION } from '@commend/core/extension';
import { defineConfig } from 'wxt';

/** The site this build talks to. A release sets it; see scripts/release-extension.sh. */
const app = new URL(process.env.EXTENSION_APP_URL || 'http://localhost:3000');

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  // Styles go in with each component, because a file could not reach inside the closed shadow root.
  svelte: { vite: { compilerOptions: { css: 'injected' } } },
  manifestVersion: 3,
  vite: () => ({ define: { __APP_ORIGIN__: JSON.stringify(app.origin) } }),
  manifest: {
    name: APP_NAME,
    version: EXTENSION_VERSION,
    description: 'Tip the people behind open source, on any issue or pull request, from GitHub.',
    permissions: ['storage'],
    // Firefox takes no port here.
    host_permissions: ['https://github.com/*', `${app.protocol}//${app.hostname}/*`],
    icons: { 16: 'icon-16.png', 32: 'icon-32.png', 48: 'icon-48.png', 128: 'icon-128.png' },
    action: { default_title: APP_NAME },
    // Firefox asks for access to the two sites at installation from version 127. 128 is long-lived.
    browser_specific_settings: {
      gecko: { id: 'extension@commend', strict_min_version: '128.0' },
    },
  },
  suppressWarnings: { firefoxDataCollection: true },
  zip: {
    name: 'commend-extension',
    artifactTemplate: '{{name}}-{{version}}-{{browser}}.zip',
    zipSources: false,
  },
});
