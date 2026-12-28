import { defineParams } from '@sveltejs/kit/params';
import type { NetworkName } from '@commend/core/networks';

export const params = defineParams({
  network: (value): NetworkName | undefined =>
    value === 'testnet' || value === 'mainnet' ? value : undefined,
});
