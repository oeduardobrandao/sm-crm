import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { router } from '../router';

describe('router app entry route', () => {
  const paths = router.routes.map((r) => r.path);

  it('has a lazy /hub/app route before the catch-all', () => {
    const index = paths.indexOf('/hub/app');
    expect(index).toBeGreaterThan(-1);
    expect(router.routes[index].lazy).toBeTypeOf('function');
    expect(index).toBeLessThan(paths.indexOf('*'));
  });

  it('never imports AppEntryPage statically', () => {
    const source = readFileSync(resolve(__dirname, '../router.tsx'), 'utf8');
    expect(source).not.toMatch(/^import[^;]*AppEntryPage/m);
  });
});
