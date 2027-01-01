// ===================================
// WORLD — TEXT PROXY
// The desk screens are canvas textures, so they can't host a real text box.
// This keeps one real <input> in the page: keystrokes land in it and the
// screen app mirrors its value (with a caret). On touch devices it shows as a
// small bar above the keyboard so people can see what they type.
// ===================================

export class TextProxy {
    /**
     * @param {HTMLElement} container
     * @param {{ isTouch?: boolean }} opts
     */
    constructor(container, { isTouch = false } = {}) {
        this.isTouch = isTouch;
        this._owner = null;

        this.root = document.createElement('form');
        this.root.className = 'world-textproxy';
        this.root.setAttribute('autocomplete', 'off');
        this.input = document.createElement('input');
        this.input.type = 'text';
        this.input.className = 'world-textproxy-input';
        this.input.setAttribute('aria-label', 'Type a message');
        this.input.setAttribute('enterkeyhint', 'send');
        this.input.spellcheck = true;
        this.send = document.createElement('button');
        this.send.type = 'submit';
        this.send.className = 'world-textproxy-send';
        this.send.setAttribute('aria-label', 'Send');
        this.send.innerHTML = '<i class="fas fa-paper-plane" aria-hidden="true"></i>';
        this.root.append(this.input, this.send);
        container.appendChild(this.root);

        const emit = () => {
            if (this._owner && this._owner.onInput) {
                this._owner.onInput(this.input.value, this.input.selectionStart ?? this.input.value.length);
            }
        };
        this.input.addEventListener('input', emit);
        this.input.addEventListener('keyup', emit);
        this.input.addEventListener('select', emit);
        this.root.addEventListener('submit', (e) => {
            e.preventDefault();
            if (this._owner && this._owner.onSubmit) this._owner.onSubmit(this.input.value);
        });
        this.input.addEventListener('blur', () => {
            // Tapping the send button on touch blurs first; let the submit land.
            setTimeout(() => {
                if (document.activeElement === this.input || document.activeElement === this.send) return;
                this.root.classList.remove('is-visible');
                const owner = this._owner;
                this._owner = null;
                if (owner && owner.onBlur) owner.onBlur();
            }, 0);
        });
    }

    get active() {
        return !!this._owner && document.activeElement === this.input;
    }

    /**
     * Start typing for `owner` = { onInput(value, caret), onSubmit(value), onBlur() }.
     * Must run inside a user gesture so mobile keyboards open.
     */
    focus(owner, { value = '', placeholder = '', maxLength = 2000 } = {}) {
        this._owner = owner;
        this.input.maxLength = maxLength;
        this.input.placeholder = placeholder;
        this.input.value = value;
        if (this.isTouch) this.root.classList.add('is-visible');
        this.input.focus({ preventScroll: true });
        const end = this.input.value.length;
        try { this.input.setSelectionRange(end, end); } catch { /* some input types refuse */ }
        if (owner.onInput) owner.onInput(this.input.value, end);
    }

    setValue(value) {
        this.input.value = value;
        if (this._owner && this._owner.onInput) this._owner.onInput(value, value.length);
    }

    blur() {
        if (document.activeElement === this.input) this.input.blur();
    }

    dispose() {
        this.root.remove();
    }
}
