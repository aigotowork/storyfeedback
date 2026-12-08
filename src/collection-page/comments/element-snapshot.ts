import type { ElementTarget } from '../../collection-file';
import { commentComponent, elementUsage } from './react-components';

/** Best-effort React owner names only. Other renderers still use semantic DOM labels. */
export function componentNames(element: Element): string[] {
  const component = commentComponent(element);
  return component ? [component.name] : [];
}

/** Capture selected-element state and its nearest local owner. */
export function elementSnapshot(element: Element): NonNullable<ElementTarget['snapshot']> {
  const doc = element.ownerDocument;
  const win = doc.defaultView;
  const state: Record<string, string | boolean | number> = {};
  for (const name of [
    'aria-expanded',
    'aria-pressed',
    'aria-checked',
    'aria-selected',
    'aria-disabled',
    'aria-busy',
    'data-state',
  ]) {
    const value = element.getAttribute(name);
    if (value !== null) state[name] = value;
  }
  const control = element as HTMLInputElement;
  if ('disabled' in control) state.disabled = control.disabled;
  if (element.matches('input[type="checkbox"], input[type="radio"]')) state.checked = control.checked;
  if (element.matches('input:not([type="password"]):not([type="hidden"]), textarea, select'))
    state.value = control.value.slice(0, 2000);
  return {
    url: doc.URL,
    viewport: { width: win?.innerWidth ?? 0, height: win?.innerHeight ?? 0 },
    state,
    usage: elementUsage(element),
  };
}
