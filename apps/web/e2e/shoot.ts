import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const folder = join(import.meta.dirname, '../../../docs/screens');
mkdirSync(folder, { recursive: true });

/** Scans the page at three widths, and takes its picture on a phone and on a desktop. The home page is
 * pictured in between as well. */
export async function shoot(page: Page, name: string) {
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const problems = violations.map(({ id, impact, nodes }) => ({
      ...{ id, impact, where: nodes.map(({ target }) => target.join(' ')).slice(0, 3) },
    }));
    expect.soft(problems, `${name} at ${width}`).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect.soft(overflow, `${name} at ${width} scrolls sideways`).toBeLessThanOrEqual(width);
    if (width === 768 && !name.includes('-home')) continue;
    // An open dialog covers the window, so the rest of the page would only be dimmed.
    // The welcome story's set stays in the window while the page scrolls past it.
    const fullPage = name !== 'welcome' && (await page.locator('dialog[open]').count()) === 0;
    await page.screenshot({
      ...{ path: join(folder, `${name}-${width}.png`), fullPage, animations: 'disabled' },
    });
  }
}
