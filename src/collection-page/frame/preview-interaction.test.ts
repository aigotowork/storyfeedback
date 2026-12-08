import { expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { pausePreview } from './preview-interaction';

it('resumes interaction on the same document with input state intact', () => {
  const win = new Window();
  const doc = win.document as unknown as Document;
  doc.body.innerHTML = '<input value="edited"><button>Save</button>';
  let clicks = 0;
  const button = doc.querySelector('button')!;
  button.addEventListener('click', () => clicks++);
  const resume = pausePreview(doc);
  button.click();
  expect(clicks).toBe(0);
  resume();
  button.click();
  expect(clicks).toBe(1);
  expect(doc.querySelector('input')!.value).toBe('edited');
  expect(doc.querySelector('style')).toBeNull();
});

it('pauses CSS animations that start after review pause is enabled and resumes them', () => {
  const doc = new Window().document as unknown as Document;
  const animation = {
    playState: 'running',
    effect: { getComputedTiming: () => ({ endTime: Infinity }) },
    pause: vi.fn(function () {
      animation.playState = 'paused';
    }),
    play: vi.fn(),
  };
  const getAnimations = vi.fn().mockReturnValue([]);
  Object.assign(doc, { getAnimations });
  const resume = pausePreview(doc);
  getAnimations.mockReturnValue([animation]);
  doc.dispatchEvent(new doc.defaultView!.Event('animationstart'));
  expect(animation.pause).toHaveBeenCalledOnce();
  resume();
  expect(animation.play).toHaveBeenCalledOnce();
});
