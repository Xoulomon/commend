import { findRelease } from '#lib/server/release.ts';

export const load = async () => ({ release: await findRelease() });
