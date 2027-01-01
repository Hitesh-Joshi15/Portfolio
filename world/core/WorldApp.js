// ===================================
// WORLD — APP ORCHESTRATOR (Slice 1)
// Renderer + scene + placeholder room, wired to CameraRig / InputManager /
// StateMachine / Hud. Opens seated at the desk; Esc or the toggle stands you
// up to walk with WASD. Real models & interactables arrive in later slices.
// ===================================

import { CameraRig } from './CameraRig.js';
import { InputManager } from './InputManager.js';
import { TouchJoystick } from './TouchJoystick.js';
import { StateMachine, State } from './StateMachine.js';
import { Interactables } from './Interactables.js';
import { AssetLoader } from './AssetLoader.js';
import { PerfMonitor } from './PerfMonitor.js';
import { Hud } from '../ui/Hud.js';
import { InfoPanel } from '../ui/InfoPanel.js';
import { creditsPanel } from '../ui/creditsPanel.js';
import { TextProxy } from '../ui/TextProxy.js';
import { RoomScene } from '../scenes/RoomScene.js';
import { COLORS, FOV, TUNING } from '../config/theme.js';
import { CAMERA_PRESETS } from '../config/layout.js';

const THREE = window.THREE;

export class WorldApp {
    constructor(container, { onExit } = {}) {
        this.container = container;
        this.onExit = onExit;
        this._disposables = [];
        this._running = false;
        this._raf = null;

        this._initRenderer();
        this._initScene();

        // ?touch=1 forces touch mode for desktop testing.
        this.isTouch = window.matchMedia('(pointer: coarse)').matches ||
            new URLSearchParams(window.location.search).has('touch');

        // Joystick preference is remembered; defaults to on for touch devices only.
        const savedJoy = localStorage.getItem('world_joystick_enabled');
        this.joystickEnabled = savedJoy === null ? this.isTouch : savedJoy === '1';

        this.rig = new CameraRig(this.camera);
        this.input = new InputManager(this.renderer.domElement);
        this.state = new StateMachine(State.SEATED);
        this.hud = new Hud(this.container, {
            onExit: () => this._exit(),
            onToggleMode: () => this._back(),
            onToggleLight: () => {
                if (this.room) this.hud.setLightState(this.room.toggleTubeLight());
            },
            onToggleJoystick: () => this._toggleJoystick(),
            onCredits: () => this.infoPanel.open(creditsPanel()),
            onTidy: () => {
                if (!this.room) return;
                this.room.tidyUp();
                this.hud.showHint('Everything is back where it was.', 2200);
            },
            isTouch: this.isTouch,
        });

        // Created on every device — the HUD toggle decides (touchscreen laptops work too).
        this.joystick = new TouchJoystick(this.container);
        this.input.attachJoystick(this.joystick);
        this.container.classList.toggle('world-joystick-on', this.joystickEnabled);
        this.hud.setJoystickState(this.joystickEnabled);

        if (this.isTouch) {
            this.container.classList.add('world-touch'); // CSS hook: rotate-to-landscape overlay
            // Fullscreen + orientation lock need a user gesture; try once on first touch.
            this._onFirstTouch = () => {
                this.container.removeEventListener('pointerdown', this._onFirstTouch);
                this._tryLandscape();
            };
            this.container.addEventListener('pointerdown', this._onFirstTouch);
        }

        this.interactables = new Interactables(this.camera, this.container, () => this.state.current);
        this.textProxy = new TextProxy(this.container, { isTouch: this.isTouch });
        this.infoPanel = new InfoPanel(this.container, {
            onOpen: () => {
                this.input.enabled = false;
                this.input.resetKeys();
            },
            onClose: () => { this.input.enabled = true; },
        });
        this.zoomed = null;   // which desk screen the camera is zoomed onto

        this.input.onEscape = () => this._back();
        // Grabs: balls (pick up / throw), the TV (steer) and zoomed screens (scroll).
        this.input.onPress = (ndc) => this.interactables.press(ndc);
        this.input.onGrabMove = (ndc, _e, samples) => this.interactables.grabMove(ndc, samples);
        this.input.onGrabEnd = (ndc, info) => this.interactables.grabEnd(ndc, info);
        // Resolve clicks inside the pointer event, so a screen's text box can open
        // the phone keyboard and links can open (both need a user gesture).
        this.input.onPointerRelease = () => this.interactables.update(this.input);
        this.input.onWheel = (dy) => this.interactables.wheel(dy, this.input);
        this.input.keyHandler = (e, down) => !!(this.state.is(State.TV) && this.room && this.room.arcade && this.room.arcade.key(e, down));
        this.state.onChange((next) => {
            this.hud.setState(next);
            this._refreshJoystick(next);
        });
        this.hud.setState(State.SEATED);

        this._clock = new THREE.Clock();
        this._onResize = this._onResize.bind(this);
        this._onVisibility = this._onVisibility.bind(this);
        window.addEventListener('resize', this._onResize);
        document.addEventListener('visibilitychange', this._onVisibility);

        document.body.classList.add('world-open');
    }

    /**
     * Async setup: load textures + models into the RoomScene, reporting
     * progress (0..1). Call once, right after construction.
     */
    async init(onProgress) {
        this.loader = new AssetLoader();
        this.perf = new PerfMonitor({
            onTier: () => this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.perf.pixelRatioCap)),
        });
        this.room = new RoomScene(this.scene, this.loader, this.interactables, {
            onMonitor: () => this._zoomScreen('desktop'),
            onScreenZoom: (id) => this._zoomScreen(id),
            isZoomed: (id) => this.state.is(State.MONITOR) && this.zoomed === id,
            onTv: () => this._enterTv(),
            isTv: () => this.state.is(State.TV),
            onTvPower: (on) => {
                if (!on && this.state.is(State.TV)) this._back();
            },
            onTidyChange: (dirty) => this.hud.setTidyNeeded(dirty),
            isWalking: () => this.state.is(State.WALKING) && !this.rig.isTweening,
            isSeated: () => this.state.is(State.SEATED) && !this.rig.isTweening,
            getWalker: () => (this.state.is(State.WALKING) && !this.rig.isTweening ? this.rig.position : null),
            pushWalker: (dx, dz) => this.rig.nudge(dx, dz),
            getObstacles: () => this.rig.obstacles,
            onBed: () => this._lieDown(),
            onPanel: async (content) => {
                const p = await content;
                if (p) this.infoPanel.open(p);
            },
            onConfirm: (opts) => this.infoPanel.confirm(opts),
            onExitRoom: () => this._exit(),
            textProxy: this.textProxy,
            onChair: () => this._sitFromWalk(),
            onServer: () => this.hud.showHint('Motherboard City — coming soon.', 2600),
            onComputerPower: (on) => {
                if (on) return;
                this.textProxy.blur();
                if (this.state.is(State.MONITOR)) this._back();
            },
            onBalconyOpen: (gapMin, gapMax) => this.rig.setBalcony(true, gapMin, gapMax),
            onBalconyClose: () => this.rig.setBalcony(false),
            onObstacle: (box) => this.rig.addObstacle(box),
            onNotice: (text) => this.hud.showHint(text, 1800),
        });
        await this.room.build(onProgress);
        this.rig.seatProvider = () => this.room.chairSeat();
        this._applySeatedView();
        this._applyCamParam();
        this.hud.setLightState(this.room.tubeOn);
        this.start();
        requestAnimationFrame(() => this._onResize());
    }

    /** ?cam=x,y,z[,yawDeg,pitchDeg] drops the walker at a fixed spot (testing / sharing a view). */
    _applyCamParam() {
        const raw = new URLSearchParams(window.location.search).get('cam');
        if (!raw) return;
        const [x, y, z, yaw = 0, pitch = 0] = raw.split(',').map(Number);
        if (![x, y, z, yaw, pitch].every(Number.isFinite)) return;
        this.state.transition(State.WALKING);
        this.rig.mode = 'walking';
        this.rig.position.set(x, y, z);
        this.rig.yaw = THREE.MathUtils.degToRad(yaw);
        this.rig.pitch = THREE.MathUtils.degToRad(pitch);
        this.rig._commit();
    }

    /** Re-aim the seated camera at the real monitor (loaded model heights vary). */
    _applySeatedView() {
        const sv = this.room && this.room.seatedView;
        if (!sv) return;
        CAMERA_PRESETS.seated.position = { ...sv.eye };
        CAMERA_PRESETS.seated.lookAt = { ...sv.look };
        CAMERA_PRESETS.monitorFocus.position = { x: sv.look.x, y: sv.look.y, z: sv.look.z + 0.8 };
        CAMERA_PRESETS.monitorFocus.lookAt = { ...sv.look };
        this.rig.reseat();
    }

    // ---- setup ----
    _getSize() {
        // Fall back to the viewport if the container has not been laid out yet
        // (guards the very first boot before styles are fully applied).
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        return { w, h };
    }

    _initRenderer() {
        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        const { w, h } = this._getSize();
        this.renderer.setSize(w, h);
        if ('outputEncoding' in this.renderer) this.renderer.outputEncoding = THREE.sRGBEncoding;
        this.renderer.domElement.classList.add('world-canvas');
        this.container.appendChild(this.renderer.domElement);
    }

    _initScene() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(COLORS.bgPrimary);

        const { w, h } = this._getSize();
        this.camera = new THREE.PerspectiveCamera(FOV, w / h, 0.1, 100);
        // All lighting (main tube light, star/moon glow, bedside lamps) lives in RoomScene.
    }

    // ---- transitions ----
    _toggleMode() {
        if (this.rig.isTweening) return;
        this.input.resetKeys();
        if (this.state.is(State.SEATED)) {
            this.state.transition(State.WALKING);
            this.rig.stand();
        } else if (this.state.is(State.WALKING)) {
            this.state.transition(State.SEATED);
            this.rig.sit();
        }
    }

    /** Best-effort fullscreen + landscape lock (Android); iOS falls back to the CSS rotate overlay. */
    async _tryLandscape() {
        try {
            if (!document.fullscreenElement && this.container.requestFullscreen) {
                await this.container.requestFullscreen({ navigationUI: 'hide' });
            }
        } catch { /* blocked or unsupported — fine */ }
        try {
            await screen.orientation?.lock?.('landscape');
        } catch { /* iOS / not fullscreen — the rotate overlay handles portrait */ }
    }

    _toggleJoystick() {
        this.joystickEnabled = !this.joystickEnabled;
        localStorage.setItem('world_joystick_enabled', this.joystickEnabled ? '1' : '0');
        this.container.classList.toggle('world-joystick-on', this.joystickEnabled);
        this.hud.setJoystickState(this.joystickEnabled);
        this._refreshJoystick();
    }

    _refreshJoystick(state = this.state.current) {
        this.joystick?.setVisible(this.joystickEnabled && state === State.WALKING);
    }

    /** Esc / the HUD Back button: step out of whatever you're in. */
    _back() {
        if (this.rig.isTweening) return;
        this.input.resetKeys();
        if (this.state.is(State.MONITOR)) {
            this.zoomed = null;
            this.textProxy.blur();
            this.state.back();
            this.rig.sit();
        } else if (this.state.is(State.TV)) {
            if (this.room && this.room.arcade) this.room.arcade.deactivate();
            this.state.back();
            this.rig.goTo(this._tvReturn || CAMERA_PRESETS.standing, 'walking');
        } else if (this.state.is(State.LYING)) {
            this._getUp();
        } else {
            this.textProxy.blur();
            this._toggleMode();
        }
    }

    /** Camera spot that fits a flat screen `{ center, normal, width, height }` in view. */
    _screenPreset(info, margin = 1.08) {
        const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
        const d = Math.min(4.5, Math.max(info.height / 2 / t, info.width / 2 / (t * this.camera.aspect)) * margin);
        const c = info.center;
        return {
            position: { x: c.x + info.normal.x * d, y: c.y + info.normal.y * d, z: c.z + info.normal.z * d },
            lookAt: { x: c.x, y: c.y, z: c.z },
        };
    }

    /** Seated: zoom onto a desk screen. Zoomed: another screen switches, the same one zooms out. */
    _zoomScreen(id) {
        if (this.rig.isTweening) return;
        const s = this.room && this.room.screens[id];
        if (!s || !this.room.computerOn) return;
        if (this.state.is(State.MONITOR)) {
            if (this.zoomed === id) {
                this._back();
                return;
            }
        } else if (this.state.is(State.SEATED)) {
            this.input.resetKeys();
            this.state.transition(State.MONITOR);
        } else {
            return;
        }
        this.zoomed = id;
        this.rig.goTo(this._screenPreset(s.info), 'monitor');
    }

    /** Walk up to the wall TV and play. */
    _enterTv() {
        if (this.rig.isTweening || !this.state.is(State.WALKING)) return;
        const info = this.room && this.room.tvScreen;
        if (!info) return;
        this.input.resetKeys();
        this._tvReturn = this.rig.snapshot();
        this.state.transition(State.TV);
        this.room.arcade.activate();
        this.rig.goTo(this._screenPreset(info, 1.15), 'focus');
    }

    /** Lie on the bed with the main light off, looking at the ceiling stars. */
    _lieDown() {
        const view = this.room && this.room.bedView;
        if (this.rig.isTweening || !this.state.is(State.WALKING) || !view) return;
        this.input.resetKeys();
        this._lightsBeforeBed = { tube: this.room.tubeOn, stars: this.room.starsOn };
        this.state.transition(State.LYING);
        this.room.setTubeLight(false);
        this.room.setStarGlow(true);
        this.hud.setLightState(false);
        this.rig.goTo(view.lie, 'lying');
    }

    _getUp() {
        const view = this.room.bedView;
        const saved = this._lightsBeforeBed;
        this.state.back();
        this.rig.goTo(view.getUp, 'walking');
        if (saved) {
            this.hud.setLightState(this.room.setTubeLight(saved.tube));
            // Starlight goes back to how it was, unless it was switched off on the bed.
            if (this.room.starsOn) this.room.setStarGlow(saved.stars);
        }
        this._lightsBeforeBed = null;
    }

    _sitFromWalk() {
        if (this.rig.isTweening || !this.state.is(State.WALKING)) return;
        this.input.resetKeys();
        this.state.transition(State.SEATED);
        this.room.chairRollHome?.(TUNING.transitionDuration);
        this.rig.sit();
    }

    // ---- loop ----
    start() {
        if (this._running) return;
        this._running = true;
        this._clock.start();
        const animate = () => {
            if (!this._running) return;
            this._raf = requestAnimationFrame(animate);
            const dt = Math.min(this._clock.getDelta(), 0.05);
            this.perf?.sample(dt);
            this.rig.update(dt, this.input);
            this.room?.update?.(dt);
            this.interactables.update(this.input);
            this.renderer.render(this.scene, this.camera);
        };
        animate();
    }

    stop() {
        this._running = false;
        if (this._raf) cancelAnimationFrame(this._raf);
        this._raf = null;
    }

    _onVisibility() {
        if (document.hidden) {
            this.stop();
        } else if (!this._running) {
            this.start();
        }
    }

    _onResize() {
        const { w, h } = this._getSize();
        if (!w || !h) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }

    // ---- teardown ----
    _exit() {
        if (typeof this.onExit === 'function') this.onExit();
    }

    dispose() {
        this.stop();
        window.removeEventListener('resize', this._onResize);
        document.removeEventListener('visibilitychange', this._onVisibility);
        if (this._onFirstTouch) this.container.removeEventListener('pointerdown', this._onFirstTouch);
        if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {});
        this.container.classList.remove('world-touch', 'world-joystick-on');
        this.joystick?.dispose();
        this.input?.dispose();
        this.interactables?.dispose();
        this.infoPanel?.dispose();
        this.textProxy?.dispose();
        this.hud?.dispose();
        this.room?.dispose();

        this.scene?.traverse((obj) => {
            if (obj.isMesh) {
                obj.geometry?.dispose?.();
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach((m) => {
                    if (!m) return;
                    m.map?.dispose?.();
                    m.dispose?.();
                });
            }
        });
        this._disposables.forEach((d) => d.dispose?.());
        this._disposables = [];

        this.renderer?.dispose?.();
        this.renderer?.domElement?.remove();
        document.body.classList.remove('world-open');
    }
}
