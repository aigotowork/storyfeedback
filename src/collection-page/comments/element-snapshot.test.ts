import { describe, expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { describeElement, resolveTarget } from './element-target';
import { componentNames, elementSnapshot } from './element-snapshot';
import { commentComponent } from './react-components';
import { readOutline } from './ElementOutline';

describe('element review context', () => {
  it('captures only the selected DOM and nearest local owner, excluding page providers', () => {
    const win = new Window();
    const button = win.document.createElement('button') as unknown as Element;
    const location = { fileName: './Button.tsx', lineNumber: 12, columnNumber: 4 };
    const owner = {
      type: { name: 'Button', __storyfeedbackSource: { fileName: './Button.tsx' } },
      return: { type: { name: 'Page', __storyfeedbackSource: { fileName: './Page.tsx' } } },
    };
    Object.assign(button, { __reactFiber$test: { type: 'button', _debugSource: location, return: owner } });
    expect(elementSnapshot(button)).toMatchObject({
      usage: location,
    });
    expect(JSON.stringify(elementSnapshot(button))).not.toContain('Page');
    expect(componentNames(button)).toEqual(['Button']);
    expect(commentComponent(button)).toMatchObject({ name: 'Button', source: { fileName: './Button.tsx' } });
  });
  it('retains Portal scope and resolves the same control after saving', () => {
    const win = new Window({ url: 'http://localhost/iframe.html?id=account--edit' });
    win.document.body.innerHTML =
      '<div id="storybook-root"></div><section role="dialog"><button aria-pressed="true">Save</button></section>';
    const doc = win.document as unknown as Document;
    const button = doc.querySelector('button')!;
    const target = describeElement(button, doc.body, {
      storyId: 'account--edit',
      title: 'Account',
      importPath: './Account.stories.tsx',
    });
    expect(target.scope).toBe('body');
    expect(resolveTarget(doc.getElementById('storybook-root')!, target)).toMatchObject({
      kind: 'found',
      element: button,
    });
    expect(elementSnapshot(button).state).toMatchObject({ 'aria-pressed': 'true', disabled: false });
  });

  it('includes Portal controls and excludes hidden Storybook fallback content', () => {
    const win = new Window();
    win.document.body.innerHTML =
      '<div style="display:none"><h1>No preview</h1></div><section role="dialog" aria-label="Confirm"><button>Save</button></section>';
    const nodes = readOutline(win.document.body as unknown as Element);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.label).toBe('dialog · Confirm');
    expect(nodes[0]?.children[0]?.label).toBe('button · Save');
  });
});
