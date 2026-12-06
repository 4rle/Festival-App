import { Splide } from '@splidejs/splide';
import { AutoScroll } from '@splidejs/splide-extension-auto-scroll';
import '@splidejs/splide/dist/css/splide-core.min.css';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const preferences = new Map();

export function mountGenreRails(body) {
  const cleanups = [];
  for (const section of body.querySelectorAll('.congestion-genre')) {
    const root = section.querySelector('.splide');
    if (root.querySelectorAll('.splide__slide').length < 2) continue;
    const controls = section.querySelector('.rail-controls');
    const toggle = controls.querySelector('[data-motion]');
    const key = section.dataset.genre;
    const events = new AbortController();
    const listen = (target, event, callback) => target.addEventListener(event, callback, { signal: events.signal });
    let visible = false;
    let mounted = false;
    const rail = new Splide(root, {
      autoWidth: true, gap: '12px', drag: 'free', perMove: 1, omitEnd: true,
      arrows: false, pagination: false, rewind: true, live: false,
      autoScroll: { autoStart: false, speed: 0.55, rewind: true, pauseOnFocus: false, pauseOnHover: false },
      i18n: { carousel: '横スクロールの企画一覧', slide: '企画', slideLabel: '%s件目（全%s件）' },
    });
    const enabled = () => preferences.get(key) ?? !reducedMotion.matches;
    function sync() {
      if (!mounted) return;
      const hasMore = root.classList.contains('is-overflow');
      controls.hidden = !hasMore;
      toggle.textContent = enabled() ? '一時停止' : '自動再生';
      toggle.setAttribute('aria-label', toggle.textContent+' · '+section.querySelector('h2').textContent + 'の自動スクロールを' + (enabled() ? '停止' : '開始'));
      const reading = root.contains(document.activeElement) ||
        (matchMedia('(hover: hover)').matches && root.matches(':hover'));
      if (visible && hasMore && enabled() && !document.hidden && !reading) rail.Components.AutoScroll.play();
      else rail.Components.AutoScroll.pause();
    }
    rail.on('overflow', () => queueMicrotask(sync));
    rail.mount({ AutoScroll });
    mounted = true;
    listen(toggle, 'click', () => { preferences.set(key, !enabled()); sync(); });
    for (const button of controls.querySelectorAll('[data-step]')) {
      listen(button, 'click', () => {
        preferences.set(key, false);
        sync();
        rail.go(button.dataset.step);
      });
    }
    rail.on('drag', () => { preferences.set(key, false); sync(); });
    listen(root, 'focusin', sync);
    listen(root, 'focusout', () => queueMicrotask(sync));
    listen(root, 'mouseenter', sync);
    listen(root, 'mouseleave', sync);
    listen(document, 'visibilitychange', sync);
    listen(reducedMotion, 'change', sync);
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    observer.observe(root);
    sync();
    cleanups.push(() => {
      mounted = false;
      observer.disconnect();
      events.abort();
      rail.destroy();
    });
  }
  return () => cleanups.forEach(cleanup => cleanup());
}
