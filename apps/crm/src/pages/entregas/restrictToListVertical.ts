import type { Modifier } from '@dnd-kit/core';

/**
 * Keeps a sortable row on the vertical axis and inside its list (the dragged node's parent).
 *
 * Without it a row dragged past the last post overflows the scrolling drawer body: the body turns
 * scrollable mid-drag, dnd-kit's auto-scroll scrolls it, the row moves further down and the loop
 * repeats. Whether the list fits the panel depends on the window height, so the glitch only shows
 * at some window shapes. Same bounds as `restrictToParentElement` from `@dnd-kit/modifiers`.
 */
export const restrictToListVertical: Modifier = ({
  transform,
  draggingNodeRect,
  containerNodeRect,
}) => {
  const next = { ...transform, x: 0 };
  if (!draggingNodeRect || !containerNodeRect) return next;

  if (draggingNodeRect.top + next.y < containerNodeRect.top) {
    next.y = containerNodeRect.top - draggingNodeRect.top;
  } else if (draggingNodeRect.bottom + next.y > containerNodeRect.bottom) {
    next.y = containerNodeRect.bottom - draggingNodeRect.bottom;
  }
  return next;
};
