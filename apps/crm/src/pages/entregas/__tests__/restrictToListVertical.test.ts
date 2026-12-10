import { describe, expect, it } from 'vitest';
import type { ClientRect } from '@dnd-kit/core';
import { restrictToListVertical } from '../restrictToListVertical';

const rect = (top: number, height: number): ClientRect => ({
  top,
  bottom: top + height,
  height,
  left: 0,
  right: 300,
  width: 300,
});

const run = (y: number, x = 0, withRects = true) =>
  restrictToListVertical({
    transform: { x, y, scaleX: 1, scaleY: 1 },
    draggingNodeRect: withRects ? rect(100, 50) : null,
    containerNodeRect: withRects ? rect(100, 200) : null,
  } as unknown as Parameters<typeof restrictToListVertical>[0]);

describe('restrictToListVertical', () => {
  it('drops horizontal movement', () => {
    expect(run(20, 40)).toMatchObject({ x: 0, y: 20 });
  });

  it('stops the row at the bottom of the list', () => {
    // Row 100..150 in a list 100..300: at most 150px down.
    expect(run(400).y).toBe(150);
  });

  it('stops the row at the top of the list', () => {
    expect(run(-80).y).toBe(0);
  });

  it('only drops x while the rects are not measured yet', () => {
    expect(run(400, 10, false)).toMatchObject({ x: 0, y: 400 });
  });
});
