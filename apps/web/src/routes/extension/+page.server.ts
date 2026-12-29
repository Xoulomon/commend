import { findRelease } from '#lib/server/release.ts';

export async function load() {
  const { release, isUnknown } = await findRelease();
  return { release, isUnknown };
}
