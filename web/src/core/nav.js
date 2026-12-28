// In-app navigation that respects the browser/phone Back button.
//
// Why this exists: the game is a single page with three screens. Without any
// history handling, the phone's Back gesture/button leaves the site entirely
// (there is nothing before the page in history). We push one history entry when
// the player leaves the home screen (starts a run or opens a sub-screen) and
// translate a `popstate` (Back) into "go back to home" instead of exiting.

const HOME = 'home';

export function createNav({ onScreen, initial = HOME } = {}) {
  let current = initial;
  let depth = 0; // how many history entries we pushed beyond the landing page
  let ignorePop = false; // true while reconciling our own sentinel via history.back()

  function push(name) {
    if (name === current) return;
    const leavingHome = current === HOME && name !== HOME;
    current = name;
    if (leavingHome && depth === 0) {
      // One sentinel entry: Back pops it and returns to home.
      try {
        history.pushState({ divkosh: 'run' }, '', location.href);
        depth = 1;
      } catch {
        /* history unavailable (e.g. file://) - Back will behave natively */
      }
    }
    onScreen?.(name);
  }

  function backToHome() {
    if (current === HOME) return;
    current = HOME;
    if (depth > 0) {
      depth = 0;
      if (typeof history !== 'undefined' && typeof history.back === 'function') {
        ignorePop = true;
        try {
          history.back();
        } catch {
          ignorePop = false;
        }
      }
    }
    onScreen?.(HOME);
  }

  window.addEventListener('popstate', () => {
    if (ignorePop) {
      ignorePop = false;
      return;
    }
    // We only ever add one entry; popping it means the user pressed Back.
    depth = 0;
    backToHome();
  });

  return {
    go: push,
    home: backToHome,
    current: () => current,
  };
}
