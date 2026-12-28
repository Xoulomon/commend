import { APP_NAME } from '@commend/core/app';
import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  manifest: { name: APP_NAME },
});
