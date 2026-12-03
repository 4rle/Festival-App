const filters = document.querySelector('.filters');
const cards = [...document.querySelectorAll('[data-category]')];
filters.hidden = false;
filters.addEventListener('click', event => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  const selected = button.dataset.filter;
  for (const item of filters.querySelectorAll('button')) {
    item.setAttribute('aria-pressed', String(item === button));
  }
  for (const card of cards) card.hidden = selected !== 'すべて' && card.dataset.category !== selected;
  document.getElementById('filter-count').textContent = cards.filter(card => !card.hidden).length + '件の記事を表示しています';
});
