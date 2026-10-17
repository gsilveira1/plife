import axe, { type AxeResults } from 'axe-core';
import { expect } from 'vitest';

/** Runs axe-core on a rendered container and fails the test on any violation. */
export async function expectNoA11yViolations(container: Element): Promise<void> {
  const results: AxeResults = await axe.run(container, {
    rules: {
      // jsdom has no layout: color contrast is proven by the token test instead.
      'color-contrast': { enabled: false },
      // Partial renders (one component) are not full pages.
      region: { enabled: false },
      'landmark-one-main': { enabled: false },
      'page-has-heading-one': { enabled: false },
    },
  });
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
  );
  expect(summary, summary.join('\n')).toEqual([]);
}
