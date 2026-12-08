import { expect, it } from 'vitest';
import { Window } from 'happy-dom';
import { reactComponents, layoutComponents } from './react-components';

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
