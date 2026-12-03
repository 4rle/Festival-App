/* Select-only Material field. Options stay in the DOM; no native picker is opened. */
let selectId = 0;
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[character]);
const chevron = '<svg class="md-select-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const check = '<svg class="md-select-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg>';

export function materialSelect(label, name, options = [], value = '') {
  const choices = options.map(option => Array.isArray(option)
    ? [String(option[0] ?? ''), String(option[1] ?? '')]
    : [String(option ?? ''), String(option ?? '')]);
  const selected = choices.find(option => option[0] === String(value ?? '')) || choices[0];
  const id = 'material-select-' + ++selectId;
  return '<material-select class="field md-select" name="'+escapeText(name)+'" value="'+escapeText(selected?.[0] || '')+'">'+
    '<span class="md-select-label" id="'+id+'-label">'+escapeText(label)+'</span>'+
    '<button type="button" class="md-select-trigger" aria-haspopup="listbox" aria-expanded="false" aria-controls="'+id+'-menu" aria-labelledby="'+id+'-label '+id+'-value" popovertarget="'+id+'-menu"'+(!choices.length?' disabled':'')+'>'+
      '<span class="md-select-value" id="'+id+'-value">'+escapeText(selected?.[1] ?? '選択肢がありません')+'</span>'+chevron+
    '</button><div class="md-select-menu" id="'+id+'-menu" popover="auto" role="listbox" aria-labelledby="'+id+'-label" tabindex="-1">'+
      choices.map(([key, text]) => '<div class="md-select-option" role="option" data-value="'+escapeText(key)+'" aria-selected="'+String(key === selected?.[0])+'" tabindex="-1"><span class="md-select-option-label">'+escapeText(text)+'</span>'+check+'</div>').join('')+
    '</div></material-select>';
}

if (globalThis.customElements && !customElements.get('material-select')) {
  customElements.define('material-select', class extends HTMLElement {
    static formAssociated = true;
    #internals = this.attachInternals?.();
    #defaultValue;
    #formDisabled = false;
    #fallback;
    static observedAttributes = ['value', 'disabled'];
    #controller;
    #trigger;
    #menu;
    #options = [];
    #index = -1;
    #expanded = false;
    #native = false;
    #mounted = false;
    #requestedIndex;
    #positioned = false;
    #anchorRect;
    #search = '';
    #lastKey = 0;

    get value() { return this.getAttribute('value') || ''; }
    set value(value) { this.setAttribute('value', String(value ?? '')); }
    get name() { return this.getAttribute('name') || ''; }
    get disabled() { return this.hasAttribute('disabled'); }
    set disabled(value) { this.toggleAttribute('disabled', Boolean(value)); }

    formDisabledCallback(disabled) {
      this.#formDisabled = disabled;
      if (this.#mounted) this.#sync();
    }
    formResetCallback() { this.value = this.#defaultValue ?? ''; }
    formStateRestoreCallback(value) { if (typeof value === 'string') this.value = value; }

    connectedCallback() {
      // innerHTML upgrades can connect the host before the parser adds its children.
      queueMicrotask(() => { if (this.isConnected && !this.#mounted) this.#connect(); });
    }

    disconnectedCallback() {
      this.#close(false);
      this.#controller?.abort();
      this.#controller = undefined;
      this.#mounted = false;
    }

    attributeChangedCallback() { if (this.#mounted) this.#sync(); }

    #connect() {
      this.#trigger = this.querySelector('.md-select-trigger');
      this.#menu = this.querySelector('.md-select-menu');
      if (!this.#trigger || !this.#menu) return;
      this.#options = [...this.#menu.querySelectorAll('[role=option]')];
      this.#native = typeof this.#menu.showPopover === 'function';
      this.#controller = new AbortController();
      const signal = this.#controller.signal;
      this.#mounted = true;
      this.#defaultValue ??= this.value;
      if (!this.#internals?.setFormValue && !this.#fallback) {
        this.#fallback = document.createElement('input');
        this.#fallback.type = 'hidden';
        this.#fallback.name = this.name;
        this.append(this.#fallback);
      }
      if (!this.#native) {
        this.#menu.removeAttribute('popover');
        this.#trigger.removeAttribute('popovertarget');
      }
      if (Object.prototype.hasOwnProperty.call(this, 'value')) {
        const value = this.value;
        delete this.value;
        this.value = value;
      }
      this.#sync();
      this.#trigger.addEventListener('click', event => {
        if (this.#native) return; // The real invoker provides native light dismissal.
        event.preventDefault();
        this.#expanded ? this.#close(false) : this.#open();
      }, {signal});
      this.addEventListener('keydown', event => this.#keydown(event), {signal});
      this.#menu.addEventListener('pointerdown', event => {
        const option = event.target.closest('[role=option]');
        if (!option || !this.#menu.contains(option) || event.button > 0) return;
        // Keep focus inside the list until click commits; some browsers otherwise
        // focus the body first, causing focusout dismissal before the click arrives.
        event.preventDefault();
        this.#index = this.#options.indexOf(option);
        option.focus({preventScroll:true});
      }, {signal});
      this.#menu.addEventListener('click', event => {
        const option = event.target.closest('[role=option]');
        if (!option || !this.#menu.contains(option)) return;
        event.stopPropagation();
        this.#choose(this.#options.indexOf(option));
      }, {signal});
      this.#menu.addEventListener('beforetoggle', event => {
        this.#expanded = event.newState === 'open';
        this.#positioned = false;
        if (this.#expanded) {
          this.#anchorRect = this.#anchor().getBoundingClientRect();
          this.#menu.style.visibility = 'hidden';
        }
        this.#trigger.setAttribute('aria-expanded', String(this.#expanded));
        if (!this.#expanded) this.#requestedIndex = undefined;
      }, {signal});
      this.#menu.addEventListener('toggle', () => {
        if (!this.#native) return;
        this.#expanded = this.#menu.matches(':popover-open');
        this.#trigger.setAttribute('aria-expanded', String(this.#expanded));
        // Native invoker clicks finish opening after beforetoggle dispatch. Measure
        // and focus only once the actual top-layer state is observable here.
        if (this.#expanded && !this.#positioned && this.isConnected) {
          const index = this.#requestedIndex;
          this.#requestedIndex = undefined;
          this.#opened(index);
        }
      }, {signal});
      document.addEventListener('pointerdown', event => {
        if (!this.#native && this.#expanded && !this.contains(event.target)) this.#close(false);
      }, {capture:true, signal});
      document.addEventListener('scroll', event => {
        if (!this.#expanded || this.#menu.contains(event.target) || !this.#anchorRect) return;
        // Focusing an off-screen trigger can deliver a queued scroll after it opens.
        const anchor = this.#anchor().getBoundingClientRect();
        if (Math.abs(anchor.top - this.#anchorRect.top) > 1 ||
            Math.abs(anchor.left - this.#anchorRect.left) > 1) this.#close(false);
      }, {capture:true, signal});
      this.addEventListener('focusout', () => queueMicrotask(() => {
        if (this.#expanded && !this.contains(document.activeElement)) this.#close(false);
      }), {signal});
      const dismiss = () => { if (this.#expanded) this.#close(false); };
      window.addEventListener('resize', dismiss, {signal});
      window.addEventListener('blur', dismiss, {signal});
      window.visualViewport?.addEventListener('resize', dismiss, {signal});
      window.visualViewport?.addEventListener('scroll', dismiss, {signal});
    }

    #sync() {
      const option = this.#options.find(option => option.dataset.value === this.value) || this.#options[0];
      if (option && this.value !== option.dataset.value) { this.value = option.dataset.value; return; }
      const text = option?.querySelector('.md-select-option-label')?.textContent || '選択肢がありません';
      this.querySelector('.md-select-value').textContent = text;
      this.#trigger.title = text;
      this.#trigger.disabled = this.disabled || this.#formDisabled || !option;
      if (this.#fallback) {
        this.#fallback.value = this.value;
        this.#fallback.disabled = this.#trigger.disabled;
      } else {
        this.#internals.setFormValue(this.#trigger.disabled ? null : this.value);
      }
      for (const item of this.#options) item.setAttribute('aria-selected', String(item === option));
      if (this.#trigger.disabled) this.#close(false);
    }

    #open(index) {
      if (this.#trigger.disabled) return;
      if (!this.#expanded) {
        if (this.#native) {
          this.#requestedIndex = index;
          this.#menu.showPopover();
          if (this.#menu.matches(':popover-open')) this.#opened(index);
        } else {
          this.#expanded = true;
          this.#menu.dataset.open = '';
          this.#trigger.setAttribute('aria-expanded', 'true');
          this.#opened(index);
        }
      } else if (index !== undefined) this.#focus(index);
    }

    #opened(index) {
      if (!this.#position()) return;
      this.#positioned = true;
      const selected = this.#options.findIndex(option => option.dataset.value === this.value);
      this.#focus(index ?? Math.max(0, selected));
    }

    #close(restoreFocus) {
      if (!this.#menu) return;
      this.#expanded = false;
      this.#trigger?.setAttribute('aria-expanded', 'false');
      if (this.#native) {
        try { if (this.#menu.matches(':popover-open')) this.#menu.hidePopover(); } catch {}
      } else delete this.#menu.dataset.open;
      if (restoreFocus && this.isConnected) this.#trigger.focus({preventScroll:true});
    }

    #anchor() {
      return this.closest('.floor-split') || this.#trigger;
    }

    #position() {
      const anchor = this.#anchor().getBoundingClientRect();
      this.#anchorRect = anchor;
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
      const width = viewport?.width || document.documentElement.clientWidth;
      const height = viewport?.height || window.innerHeight;
      const belowControl = this.matches('[name=mapFloor], [name=scheduleDate]') && !!this.closest('.visitor-main');
      const edge = 8, gap = belowControl ? 4 : 8;
      if (anchor.bottom <= top || anchor.top >= top + height) { this.#close(false); return false; }
      const availableWidth = Math.max(0, width - edge * 2);
      this.#menu.style.maxWidth = availableWidth + 'px';
      this.#menu.style.minWidth = Math.min(anchor.width, availableWidth) + 'px';
      this.#menu.style.width = 'max-content';
      this.#menu.style.maxHeight = 'none';
      const preferredWidth = belowControl ? anchor.width : Math.max(anchor.width, this.#menu.getBoundingClientRect().width);
      const menuWidth = Math.min(availableWidth, preferredWidth);
      this.#menu.style.width = menuWidth + 'px';
      const desiredHeight = Math.min(480, Math.ceil(this.#menu.getBoundingClientRect().height));
      const below = Math.max(0, top + height - edge - anchor.bottom - gap);
      const above = Math.max(0, anchor.top - gap - top - edge);
      const down = belowControl || below >= desiredHeight || (above < desiredHeight && below >= above);
      const menuHeight = Math.min(desiredHeight, down ? below : above);
      this.#menu.style.maxHeight = menuHeight + 'px';
      this.#menu.style.left = Math.min(Math.max(anchor.left, left + edge), left + width - edge - menuWidth) + 'px';
      this.#menu.style.top = (down ? anchor.bottom + gap : anchor.top - gap - menuHeight) + 'px';
      this.#menu.dataset.side = down ? 'below' : 'above';
      this.#menu.style.visibility = '';
      return true;
    }

    #focus(index) {
      this.#index = Math.max(0, Math.min(this.#options.length - 1, index));
      const option = this.#options[this.#index];
      if (!option) return;
      option.focus({preventScroll:true});
      const menuRect = this.#menu.getBoundingClientRect(), rect = option.getBoundingClientRect();
      if (rect.top < menuRect.top + 8) this.#menu.scrollTop -= menuRect.top + 8 - rect.top;
      else if (rect.bottom > menuRect.bottom - 8) this.#menu.scrollTop += rect.bottom - menuRect.bottom + 8;
    }

    #choose(index) {
      const option = this.#options[index];
      if (!option) return;
      const changed = this.value !== option.dataset.value;
      this.value = option.dataset.value;
      this.#close(true);
      if (changed) {
        this.dispatchEvent(new Event('input', {bubbles:true}));
        this.dispatchEvent(new Event('change', {bubbles:true}));
      }
    }

    #keydown(event) {
      if (this.#trigger.disabled) return;
      if (this.#native && this.#expanded && !this.#positioned) this.#opened(this.#requestedIndex);
      if (event.key === 'Tab') {
        if (this.#expanded) this.#close(true);
        return; // Continue the page's normal tab order from the invoker.
      }
      if (event.key === 'Escape') {
        if (!this.#expanded) return;
        event.preventDefault(); event.stopPropagation(); this.#close(true); return;
      }
      if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
        const now = performance.now();
        this.#search = (now - this.#lastKey < 700 ? this.#search : '') + event.key.toLocaleLowerCase();
        this.#lastKey = now;
        const index = this.#options.findIndex(item => item.textContent.trim().toLocaleLowerCase().startsWith(this.#search));
        if (index >= 0) {
          event.preventDefault();
          if (this.#expanded) this.#focus(index);
          else this.#open(index);
        }
        return;
      }
      if (!['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Enter' || event.key === ' ') {
        if (this.#expanded) this.#choose(this.#index);
        else this.#open();
        return;
      }
      const end = this.#options.length - 1;
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? end : this.#expanded
        ? this.#index + (event.key === 'ArrowDown' ? 1 : -1)
        : Math.max(0, this.#options.findIndex(option => option.dataset.value === this.value));
      this.#expanded ? this.#focus(index) : this.#open(index);
    }
  });
}
