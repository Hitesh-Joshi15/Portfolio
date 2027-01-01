// ===================================
// WORLD — HUD (persistent overlay UI)
// Exit pill, sit/stand toggle, control hints. Purely DOM; styled by
// world.css. Communicates with WorldApp via callbacks.
// ===================================

import { State } from '../core/StateMachine.js';

export class Hud {
    constructor(container, { onExit, onToggleMode, onToggleLight, onToggleJoystick, onTidy, onCredits, isTouch = false }) {
        this.container = container;
        this.onExit = onExit;
        this.onToggleMode = onToggleMode;
        this.onToggleLight = onToggleLight;
        this.onToggleJoystick = onToggleJoystick;
        this.onTidy = onTidy;
        this.onCredits = onCredits;
        this.isTouch = isTouch;
        this._tidyNeeded = false;
        this._hintTimer = null;
        this._build();
    }

    _build() {
        const root = document.createElement('div');
        root.className = 'world-hud';

        // Exit (top-left) — always visible, never trap the user.
        this.exitBtn = document.createElement('button');
        this.exitBtn.className = 'world-pill world-exit';
        this.exitBtn.innerHTML = '<i class="fas fa-arrow-left"></i><span>Exit 3D</span>';
        this.exitBtn.addEventListener('click', () => this.onExit && this.onExit());

        // Model credits (top-left, under Exit).
        this.creditsBtn = document.createElement('button');
        this.creditsBtn.className = 'world-pill world-credits-btn';
        this.creditsBtn.innerHTML = '<i class="fas fa-heart"></i><span>Credits</span>';
        this.creditsBtn.addEventListener('click', () => this.onCredits && this.onCredits());

        // Mode toggle (bottom-center).
        this.modeBtn = document.createElement('button');
        this.modeBtn.className = 'world-pill world-mode-btn';
        this.modeBtn.addEventListener('click', () => this.onToggleMode && this.onToggleMode());

        // Light switch (top-right).
        this.lightBtn = document.createElement('button');
        this.lightBtn.className = 'world-pill world-light-btn';
        this.lightBtn.addEventListener('click', () => this.onToggleLight && this.onToggleLight());

        // Joystick toggle (top-right, under the light switch).
        this.joystickBtn = document.createElement('button');
        this.joystickBtn.className = 'world-pill world-joystick-btn';
        this.joystickBtn.addEventListener('click', () => this.onToggleJoystick && this.onToggleJoystick());

        // "Tidy up" (top-right, under the joystick button): only while something has been moved.
        this.tidyBtn = document.createElement('button');
        this.tidyBtn.className = 'world-pill world-tidy-btn';
        this.tidyBtn.innerHTML = '<i class="fas fa-broom"></i><span>Tidy up</span>';
        this.tidyBtn.style.display = 'none';
        this.tidyBtn.addEventListener('click', () => this.onTidy && this.onTidy());

        // Control legend (bottom-left).
        this.legend = document.createElement('div');
        this.legend.className = 'world-legend';

        // Transient hint (center-top).
        this.hint = document.createElement('div');
        this.hint.className = 'world-hint';

        // Rotate-to-landscape overlay — CSS shows it only on portrait touch devices.
        this.rotate = document.createElement('div');
        this.rotate.className = 'world-rotate';
        this.rotate.innerHTML = `
            <i class="fas fa-mobile-screen-button"></i>
            <p>Rotate your device</p>
            <span>The room plays best in landscape.</span>`;
        const rotateExit = document.createElement('button');
        rotateExit.className = 'world-pill world-rotate-exit';
        rotateExit.innerHTML = '<i class="fas fa-arrow-left"></i><span>Exit 3D</span>';
        rotateExit.addEventListener('click', () => this.onExit && this.onExit());
        this.rotate.appendChild(rotateExit);

        root.appendChild(this.exitBtn);
        root.appendChild(this.creditsBtn);
        root.appendChild(this.modeBtn);
        root.appendChild(this.lightBtn);
        root.appendChild(this.joystickBtn);
        root.appendChild(this.tidyBtn);
        root.appendChild(this.legend);
        root.appendChild(this.hint);
        root.appendChild(this.rotate);
        this.container.appendChild(root);
        this.root = root;
    }

    /** Update the light-switch label/state. */
    setLightState(on) {
        if (!this.lightBtn) return;
        this.lightBtn.innerHTML = on
            ? '<i class="fas fa-lightbulb"></i><span>Light: On</span>'
            : '<i class="far fa-lightbulb"></i><span>Light: Off</span>';
        this.lightBtn.classList.toggle('is-off', !on);
    }

    /** Show "Tidy up" while something has been moved (and you can reach the room's things). */
    setTidyNeeded(needed) {
        this._tidyNeeded = !!needed;
        this._syncTidy();
    }

    _syncTidy() {
        if (!this.tidyBtn) return;
        const canReach = this._lastState === State.WALKING || this._lastState === State.SEATED;
        this.tidyBtn.style.display = this._tidyNeeded && canReach ? '' : 'none';
    }

    /** Update the joystick-toggle label/state. */
    setJoystickState(on) {
        if (!this.joystickBtn) return;
        this.joystickOn = on;
        this.joystickBtn.innerHTML = on
            ? '<i class="fas fa-gamepad"></i><span>Joystick: On</span>'
            : '<i class="fas fa-gamepad"></i><span>Joystick: Off</span>';
        this.joystickBtn.classList.toggle('is-off', !on);
        if (this._lastState === State.WALKING) this.legend.innerHTML = this._walkingLegend();
    }

    _walkingLegend() {
        if (this.joystickOn) {
            return this.isTouch
                ? '<b>Joystick</b> to walk &nbsp;·&nbsp; drag to look &nbsp;·&nbsp; tap the chair to sit'
                : '<b>W A S D</b> or <b>joystick</b> to move &nbsp;·&nbsp; drag to look &nbsp;·&nbsp; click the chair to sit';
        }
        return this.isTouch
            ? 'Joystick is off — toggle it on (top right) to walk &nbsp;·&nbsp; tap the chair to sit'
            : '<b>W A S D</b> move &nbsp;·&nbsp; <b>Shift</b> sprint &nbsp;·&nbsp; drag to look &nbsp;·&nbsp; click the chair to sit';
    }

    /** Update labels + hints for the current state. */
    setState(state) {
        this._lastState = state;
        if (state === State.SEATED) {
            this.modeBtn.style.display = '';
            this.legend.style.display = '';
            this.joystickBtn.style.display = '';
            this.modeBtn.innerHTML = this.isTouch
                ? '<i class="fas fa-person-walking"></i><span>Stand Up</span>'
                : '<i class="fas fa-person-walking"></i><span>Stand Up (Esc)</span>';
            this.legend.innerHTML = this.isTouch
                ? 'Drag to look &nbsp;·&nbsp; tap the screens to use them &nbsp;·&nbsp; double-tap one to zoom in'
                : 'Drag to look &nbsp;·&nbsp; click the screens to use them &nbsp;·&nbsp; double-click one to zoom in';
            this.showHint(this.isTouch
                ? 'You\'re at the desk — the screens work: tap them, or stand up to explore.'
                : 'You\'re at the desk — the screens work: click them, or stand up to explore.');
        } else if (state === State.WALKING) {
            this.modeBtn.style.display = 'none';
            this.legend.style.display = '';
            this.joystickBtn.style.display = '';
            this.legend.innerHTML = this._walkingLegend();
            this.showHint(this.isTouch
                ? (this.joystickOn
                    ? 'Use the joystick to walk around. Tap the chair to sit back down.'
                    : 'Tap the Joystick button (top right) to enable walking controls.')
                : 'Walk with W A S D. Click the chair to sit back down at the desk.');
        } else if (state === State.MONITOR) {
            // Zoomed in on a desk screen.
            this._backButton();
            this.legend.style.display = '';
            this.joystickBtn.style.display = 'none';
            this.legend.innerHTML = this.isTouch
                ? 'Tap the screen to use it &nbsp;·&nbsp; drag to scroll &nbsp;·&nbsp; double-tap to zoom out'
                : 'Click the screen to use it &nbsp;·&nbsp; scroll with the wheel &nbsp;·&nbsp; double-click or <b>Esc</b> to zoom out';
        } else if (state === State.LYING) {
            this.modeBtn.style.display = '';
            this.legend.style.display = '';
            this.joystickBtn.style.display = 'none';
            this.modeBtn.innerHTML = this.isTouch
                ? '<i class="fas fa-person-walking"></i><span>Get Up</span>'
                : '<i class="fas fa-person-walking"></i><span>Get Up (Esc)</span>';
            this.legend.innerHTML = 'Drag to look around &nbsp;·&nbsp; tap the moon or the bedside lamps';
            this.showHint('Lights out — watch the stars for a while.');
        } else if (state === State.TV) {
            this._backButton();
            this.legend.style.display = '';
            this.joystickBtn.style.display = 'none';
            this.legend.innerHTML = this.isTouch
                ? 'Tap a game &nbsp;·&nbsp; swipe or drag to play'
                : '<b>Arrows</b> / <b>W A S D</b> play &nbsp;·&nbsp; <b>Space</b> pause &nbsp;·&nbsp; mouse works too &nbsp;·&nbsp; <b>Power</b> button (top right) turns the TV off &nbsp;·&nbsp; <b>Esc</b> to step back';
        }
        this._syncTidy();
    }

    _backButton() {
        this.modeBtn.style.display = '';
        this.modeBtn.innerHTML = this.isTouch
            ? '<i class="fas fa-arrow-left"></i><span>Back</span>'
            : '<i class="fas fa-arrow-left"></i><span>Back (Esc)</span>';
    }

    showHint(text, duration = 4200) {
        this.hint.textContent = text;
        this.hint.classList.add('visible');
        clearTimeout(this._hintTimer);
        this._hintTimer = setTimeout(() => this.hint.classList.remove('visible'), duration);
    }

    dispose() {
        clearTimeout(this._hintTimer);
        this.root?.remove();
    }
}
