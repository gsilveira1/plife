import { useEffect, useRef, type RefObject } from 'react';

/**
 * Focus helpers for view changes (WCAG 2.4.3 focus order, 3.3.1 error identification).
 * A swap of the view removes the focused element. Without a focus move, the screen reader
 * starts again at the top of the page or stays on nothing.
 */

/** Focuses an element that is not focusable by default (a heading or a landmark). */
export function focusProgrammatically(element: HTMLElement | null | undefined): boolean {
  if (!element) return false;
  if (!element.hasAttribute('tabindex') && element.tabIndex < 0)
    element.setAttribute('tabindex', '-1');
  element.focus();
  return document.activeElement === element;
}

const FOCUSABLE_CONTROL =
  'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])';

/**
 * Moves the focus to the first field with `aria-invalid="true"` in `root`.
 * When the invalid element is a group (a radio group), the first control of the group gets the focus.
 * Returns false when no invalid field exists.
 */
export function focusFirstInvalid(root: ParentNode | null | undefined): boolean {
  const invalid = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!invalid) return false;
  const target = invalid.matches(FOCUSABLE_CONTROL)
    ? invalid
    : invalid.querySelector<HTMLElement>(FOCUSABLE_CONTROL);
  if (!target) return false;
  target.focus();
  return true;
}

/**
 * Returns a ref for a `<form>`. Each time the submit handler sets a new, non-empty error object,
 * the focus moves to the first invalid field. The field then announces its label, its invalid state,
 * and its error text (through `aria-describedby`). Thus the field errors need no live region.
 */
export function useFocusFirstInvalid<T extends HTMLElement = HTMLFormElement>(
  errors: Record<string, unknown>,
): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (Object.keys(errors).length > 0) focusFirstInvalid(ref.current);
  }, [errors]);
  return ref;
}
