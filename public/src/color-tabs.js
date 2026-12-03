/* The navigation stays mounted so its active capsule can move between tabs. */
const instances = new WeakMap();
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const keyOf = button => button.dataset.tab || button.dataset.direction;

export function syncColorTabs(nav, key, {animate = true} = {}) {
  if (!nav) return;
  const buttons = [...nav.querySelectorAll('button[data-tab],button[data-direction]')];
  if (!buttons.length) return;
  const chosen = buttons.find(button => keyOf(button) === key) || buttons[0];
  key = keyOf(chosen);
  let state = instances.get(nav);
  if (!state) {
    const capsule = document.createElement('span');
    capsule.className = 'tab-capsule';
    capsule.setAttribute('aria-hidden', 'true');
    nav.prepend(capsule);
    state = {capsule, animations: [], revision: 0};
    instances.set(nav, state);
    const place = () => {
      if (!nav.isConnected) return;
      const active = buttons.find(button => button.classList.contains('active'));
      if (!active) return;
      capsule.style.left = active.offsetLeft + 'px';
      capsule.style.top = (active.offsetTop + (active.offsetHeight - 48) / 2) + 'px';
      capsule.style.width = active.offsetWidth + 'px';
    };
    state.observer = new ResizeObserver(place);
    state.observer.observe(nav);
  }
  const changing = Boolean(nav.dataset.activeTab && nav.dataset.activeTab !== key);
  const oldCapsule = state.capsule.getBoundingClientRect();
  const oldColor = getComputedStyle(state.capsule).backgroundColor;
  const oldIcons = buttons.map(button => button.querySelector('svg')?.getBoundingClientRect());
  document.body.dataset.navTheme = key;
  document.documentElement.dataset.navTheme = key;
  state.animations.forEach(animation => animation.cancel());
  state.animations = [];
  const revision = ++state.revision;
  for (const button of buttons) {
    const active = button === chosen;
    button.classList.toggle('active', active);
    const label = button.querySelector('span')?.textContent.trim() || keyOf(button);
    button.setAttribute('aria-label', label);
    button.title = label;
    if (button.dataset.tab) button.setAttribute('aria-current', active ? 'page' : 'false');
    else button.setAttribute('aria-pressed', String(active));
  }
  nav.dataset.activeTab = key;
  const activeRect = chosen.getBoundingClientRect(), navRect = nav.getBoundingClientRect();
  state.capsule.style.left = (activeRect.left - navRect.left) + 'px';
  state.capsule.style.top = (activeRect.top - navRect.top + (activeRect.height - 48) / 2) + 'px';
  state.capsule.style.width = activeRect.width + 'px';
  if (changing && animate && !reducedMotion() && oldCapsule.width > 0) {
    const next = state.capsule.getBoundingClientRect();
    const timing = {duration: 380, easing: 'cubic-bezier(.16,1,.3,1)'};
    state.animations.push(state.capsule.animate([
      {transform: `translateX(${oldCapsule.left - next.left}px) scaleX(${oldCapsule.width / next.width})`, backgroundColor: oldColor},
      {transform: 'translateX(0) scaleX(1)', backgroundColor: getComputedStyle(state.capsule).backgroundColor},
    ], timing));
    buttons.forEach((button, index) => {
      const icon = button.querySelector('svg');
      if (!icon || !oldIcons[index]) return;
      const dx = oldIcons[index].left - icon.getBoundingClientRect().left;
      if (Math.abs(dx) > .5) state.animations.push(icon.animate([
        {transform: `translateX(${dx}px)`}, {transform: 'translateX(0)'},
      ], timing));
    });
    const label = chosen.querySelector('span');
    if (label) state.animations.push(label.animate([
      {opacity: 0, transform: 'translateX(8px)'}, {opacity: 1, transform: 'translateX(0)'},
    ], {duration: 220, easing: 'ease-out'}));
    nav.dataset.animating = 'true';
    Promise.allSettled(state.animations.map(animation => animation.finished)).then(() => {
      if (state.revision === revision) delete nav.dataset.animating;
    });
  } else delete nav.dataset.animating;
}
