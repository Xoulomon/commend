import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  // Small fonts would be written into the CSS as data: addresses, which the policy below refuses.
  build: { assetsInlineLimit: 0 },
  plugins: [
    sveltekit({
      adapter: adapter(),
      csp: {
        mode: 'nonce',
        directives: {
          'default-src': ['self'],
          'script-src': ['self'],
          // Svelte's transitions and the wallets' own windows set inline styles.
          'style-src': ['self', 'unsafe-inline'],
          'img-src': ['self', 'data:', 'https://avatars.githubusercontent.com'],
          'connect-src': ['self', 'https://*.walletconnect.com', 'wss://*.walletconnect.com'],
          'frame-src': ['https://albedo.link', 'https://*.walletconnect.com'],
          'object-src': ['none'],
          'base-uri': ['none'],
          'form-action': ['self', 'https://github.com'],
          'frame-ancestors': ['none'],
        },
      },
    }),
  ],
});
