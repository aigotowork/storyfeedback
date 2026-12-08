/** Reversible review pause. Timers and React state keep running; input and animations pause. */
export function pausePreview(doc: Document): () => void {
  const style = doc.createElement('style');
  const animations = new Set<Animation>();
  const settleAnimations = () => {
    for (const animation of doc.getAnimations?.() ?? []) {
      if (animation.playState !== 'running') continue;
      const timing = animation.effect?.getComputedTiming();
      if (timing && Number.isFinite(timing.endTime)) animation.finish();
      else {
        animations.add(animation);
        animation.pause();
      }
    }
  };
  settleAnimations();
  doc.addEventListener('animationstart', settleAnimations, true);
  doc.addEventListener('transitionrun', settleAnimations, true);
  // Let newly mounted entrance animations settle; freezing their first frame can hide dialogs.
  style.textContent = '* , *::before, *::after { caret-color: transparent !important; }';
  doc.head.appendChild(style);
  const block = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const events = [
    'click',
    'dblclick',
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'touchstart',
    'touchend',
    'keydown',
    'keyup',
    'beforeinput',
    'input',
    'change',
    'submit',
  ];
  for (const event of events) doc.addEventListener(event, block, true);
  return () => {
    style.remove();
    doc.removeEventListener('animationstart', settleAnimations, true);
    doc.removeEventListener('transitionrun', settleAnimations, true);
    for (const event of events) doc.removeEventListener(event, block, true);
    for (const animation of animations) {
      if (animation.playState === 'paused') animation.play();
    }
  };
}
