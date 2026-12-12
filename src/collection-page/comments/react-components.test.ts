import { expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { reactComponents, layoutComponents, commentComponentTree } from './react-components';
import { elementTargetSchema } from '../../collection-file';

it('recognizes a React instance, source file and JSX usage independently', () => {
  const win = new Window();
  win.document.body.innerHTML = '<button>Save</button>';
  const element = win.document.querySelector('button')! as unknown as Element;
  const component = {
    type: {
      render: { name: 'SaveButton' },
      __storyfeedbackSource: { fileName: './src/SaveButton.tsx', lineNumber: 4, columnNumber: 1 },
    },
    child: { stateNode: element },
    _debugSource: { fileName: './src/Account.tsx', lineNumber: 12 },
  };
  Object.assign(element, { __reactFiber$test: { type: 'button', return: component } });
  expect(reactComponents(element)[0]).toMatchObject({
    name: 'SaveButton',
    source: { fileName: './src/SaveButton.tsx', lineNumber: 4, columnNumber: 1 },
    usage: { fileName: './src/Account.tsx', lineNumber: 12 },
    elements: [element],
  });
  expect(layoutComponents(element.ownerDocument)).toHaveLength(1);
});

it('orders local component ancestry from outer to inner and collapses consecutive names', () => {
  const win = new Window();
  const element = win.document.createElement('button') as unknown as Element;
  const ancestor = (name: string, fileName?: string, parent?: unknown) => ({
    type: { name, ...(fileName ? { __storyfeedbackSource: { fileName } } : {}) },
    return: parent,
  });
  const outer = ancestor('App', './src/App.tsx', ancestor('Story', './.storybook/Story.tsx'));
  const repeated = ancestor('App', './src/App.tsx', outer);
  const inner = ancestor('Control', './src/Control.tsx', ancestor('Library', '/node_modules/library.tsx', repeated));
  Object.assign(element, { __reactFiber$test: { type: 'button', return: ancestor('Unknown', undefined, inner) } });
  expect(commentComponentTree(element)).toEqual(['App', 'Control']);
  expect(commentComponentTree(win.document.createElement('span') as unknown as Element)).toEqual([]);
  const schema = elementTargetSchema.shape.component;
  expect(schema.parse({ name: 'Control', tree: ['App', 'Control'] })?.tree).toEqual(['App', 'Control']);
  expect(schema.parse({ name: 'Control' })?.tree).toBeUndefined();
  expect(schema.safeParse({ name: 'Control', tree: Array(41).fill('App') }).success).toBe(false);
});
