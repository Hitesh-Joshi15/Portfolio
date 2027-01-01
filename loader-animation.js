// ===================================
// NAME LOADER ANIMATION ENGINE
// Edge Scatter -> Logo -> Hitesh Joshi
// ===================================

const NAME_TEXT = 'Hitesh Joshi';
const NAME_FONT = '"Dancing Script", "Segoe Script", "Brush Script MT", cursive';

class LoaderAnimation {
    constructor() {
        this.canvas = document.getElementById('loaderCanvas');
        this.loaderEl = document.getElementById('loader');

        if (!this.canvas || !this.loaderEl) return;

        this.ctx = this.canvas.getContext('2d', { alpha: false }) || this.canvas.getContext('2d');

        if (!this.ctx) {
            return;
        }

        this.done = false;
        this.started = false;
        this.assetsReady = false;
        this.transitionStarted = false;
        this.isVisible = !document.hidden;

        this.width = 0;
        this.height = 0;
        this.centerX = 0;
        this.centerY = 0;
        this.dpr = 1;

        this.now = 0;
        this.lastFrameTime = 0;
        this.sequenceStartTime = 0;
        this.elapsed = 0;

        this.rafId = null;
        this.logoImage = null;
        this.initTime = performance.now();
        this.assetHardTimeoutMs = 3500; // slow disk/net must not stall the show
        this.logoLoadFailed = false;
        this.logoGateBypassed = false; // skip-click may jump the logo gate
        this.liteMode = false; // flips on when frames run long (low-spec machines)
        this.frameCostAccum = 0;
        this.frameCostSamples = 0;
        // Adaptive particle quality: measured over the first ~40 frames of the show.
        const cores = navigator.hardwareConcurrency || 8;
        const memory = navigator.deviceMemory || 8;
        this.lowEndDevice = cores <= 4 || memory <= 4;
        this.qualityScale = 1;
        this.activeCount = 0; // particles currently simulated/drawn (first N of the buffers)
        this.keepCount = 0; // particles beyond this index are shrinking out
        this.retireFade = 1;
        this.adaptFrames = 0;
        this.adaptAccum = 0;
        this.adaptRounds = 0;
        this.frameCount = 0;
        this.lastAudioUpdateAt = 0;
        // Sand sound follows only grains the cursor is pushing: summed speed per simulated grain
        // (a slow hover ≈ 0.002, a sweep through the name ≈ 0.05+). Formation itself is silent.
        this.audioDisturbScale = 0.03;
        this.disturbSpeed = 0;
        this.disturbX = 0;

        this.phaseDurations = [1500, 700, 760, 7600];
        this.sequenceDuration = this.phaseDurations.reduce((acc, ms) => acc + ms, 0);
        this.transitionDuration = 1300;
        this.logoHoldDuration = this.phaseDurations[1];
        this.finalSettleMs = 520;
        this.normalNameHoldMs = 1500;
        this.reformedNameHoldMs = 500;
        this.finalDissolveMs = 1700;
        this.finalFadeDelayMs = 700;
        this.logoPostFormHoldMs = 500; // hold the finished logo this long before morphing to the name
        this.logoPinStartedAt = 0;
        this.logoPinMaxMs = 6000; // safety valve: never pin forever on a struggling machine
        this.logoFormationThresholdSq = 72;
        this.logoStableFrameTarget = 14;
        this.logoAvgTighten = 0.7;
        this.logoCoverageTarget = 0.94;
        this.logoPointToleranceMultiplier = 1.8;
        this.logoStableFrames = 0;
        this.logoIsStable = false;
        this.logoFullyFormedAt = 0;
        this.finalStageEnteredAt = 0;
        this.nameFullyFormedAt = 0;
        this.nameFormationStableFrames = 0;
        this.nameFormationThresholdSq = 42;
        this.nameIsStable = false;
        this.wasDisruptedInFinalStage = false;
        this.finalHoldAccumMs = 0;
        this.lastHoldUpdateAt = 0;
        this.dissolveStartAt = Infinity;

        this.currentStage = -1;
        this.stageProgress = 0;

        this.primaryColor = [0, 240, 255];
        this.secondaryColor = [82, 0, 255];
        this.bgColor = [10, 10, 15];
        this.textSecondaryColor = [184, 184, 209];

        this.particleCount = 0;
        this.fov = 560;
        this.cameraZ = 700;
        this.repelRadius = 126;
        this.repelRadius2 = this.repelRadius * this.repelRadius;
        this.repelForce = 11.2;
        this.springScatter = 0.02;
        this.springForm = 0.022;
        this.springLogo = 0.046;
        this.particleFriction = 0.82;
        this.logoFriction = 0.66;
        this.mouseX = -9999;
        this.mouseY = -9999;
        this.mouseActive = false;

        this.px = null;
        this.py = null;
        this.pz = null;
        this.vx = null;
        this.vy = null;
        this.vz = null;
        this.size = null;
        this.seedMix = null;
        this.seedPhase = null;
        this.offsetX = null;
        this.offsetY = null;
        this.offsetZ = null;

        // Fine-sand grain variation + batched drawing buffers.
        this.push = null;
        this.spin = null;
        this.dragMul = null;
        this.springMul = null;
        this.sparkPhase = null;
        this.screenX = null;
        this.screenY = null;
        this.screenS = null;
        this.drawOrder = null;
        this.bucketStart = null;
        this.colorBuckets = 8;
        this.alphaLevels = [0.62, 0.86, 1];
        this.coreStyles = [];
        this.haloStyles = [];
        this.sparkStyle = '#ffffff';
        this.bgCache = null;

        // Legibility of the formed logo/name: grains that have locked onto their
        // target grow to fill their cell, go full alpha and sit over a faint glow.
        this.lock = null;
        this.essentialShare = 0.8; // grains spread evenly over the shape; the rest are random fill
        this.lockedSideMax = 3.4;
        this.glowLayers = { logo: null, name: null };
        this.glowStyles = ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'];
        this.glowLogo = 0;
        this.glowName = 0;

        this.startX = null;
        this.startY = null;
        this.startZ = null;

        this.targets = {
            logo: null,
            name: null
        };

        this.ambient = [];
        this.webNodes = [];
        this.webSquares = [];

        this.handleResize = this.handleResize.bind(this);
        this.handleVisibility = this.handleVisibility.bind(this);
        this.handleSkipClick = this.handleSkipClick.bind(this);
        this.handleThemeMutation = this.handleThemeMutation.bind(this);
        this.handlePointerDown = this.handlePointerDown.bind(this);
        this.handlePointerMove = this.handlePointerMove.bind(this);
        this.handlePointerLeave = this.handlePointerLeave.bind(this);

        this.init();
    }

    init() {
        this.applyPersistedThemeClass();
        this.refreshThemePalette();

        document.body.classList.add('loading-active');

        this.resizeCanvas();
        this.initParticleBuffers();
        this.initAmbientParticles();
        this.initWebElements();

        window.addEventListener('resize', this.handleResize);
        document.addEventListener('visibilitychange', this.handleVisibility);
        this.loaderEl.addEventListener('click', this.handleSkipClick);
        this.canvas.addEventListener('pointerdown', this.handlePointerDown);
        this.canvas.addEventListener('pointermove', this.handlePointerMove);
        this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
        this.canvas.addEventListener('pointercancel', this.handlePointerLeave);
        this.loaderEl.addEventListener('pointerdown', this.handlePointerDown);
        this.loaderEl.addEventListener('pointermove', this.handlePointerMove);
        this.loaderEl.addEventListener('pointerleave', this.handlePointerLeave);

        this.themeObserver = new MutationObserver(this.handleThemeMutation);
        this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

        // Start sequence only after logo target is ready (or timeout fallback),
        // so particles do not jump between temporary and final shapes.
        this.loadAssets();
        this.loadNameFont();

        this.lastFrameTime = performance.now();
        this.animate();
        if (window.portfolioLoaderSkipRequested) {
            window.portfolioLoaderSkipRequested = false;
            queueMicrotask(() => this.startTransition());
        }
    }

    applyPersistedThemeClass() {
        window.portfolioMode.attachBody();
    }

    refreshThemePalette() {
        const styles = getComputedStyle(document.body);
        this.primaryColor = this.parseColor(styles.getPropertyValue('--primary-color').trim(), [0, 240, 255]);
        this.secondaryColor = this.parseColor(styles.getPropertyValue('--secondary-color').trim(), [82, 0, 255]);
        this.bgColor = this.parseColor(styles.getPropertyValue('--bg-primary').trim(), [10, 10, 15]);
        this.textSecondaryColor = this.parseColor(styles.getPropertyValue('--text-secondary').trim(), [184, 184, 209]);
        this.buildParticleStyles();
        this.bgCache = null;
    }

    // Pre-built fill styles so the frame loop never builds colour strings.
    buildParticleStyles() {
        const buckets = this.colorBuckets;
        const levels = this.alphaLevels;
        this.coreStyles = [];
        this.haloStyles = [];
        for (let c = 0; c < buckets; c++) {
            const color = this.mixColor(this.primaryColor, this.secondaryColor, 0.15 + ((c + 0.5) / buckets) * 0.72);
            const rgb = `${color[0]}, ${color[1]}, ${color[2]}`;
            this.haloStyles.push(`rgba(${rgb}, 0.08)`);
            for (let a = 0; a < levels.length; a++) {
                this.coreStyles.push(`rgba(${rgb}, ${levels[a]})`);
            }
        }
        const spark = this.mixColor(this.primaryColor, [255, 255, 255], 0.6);
        this.sparkStyle = `rgba(${spark[0]}, ${spark[1]}, ${spark[2]}, 0.95)`;
        const glow = this.mixColor(this.primaryColor, this.secondaryColor, 0.4);
        this.glowStyles = [`rgba(${glow[0]}, ${glow[1]}, ${glow[2]}, 0.2)`, `rgba(${glow[0]}, ${glow[1]}, ${glow[2]}, 0.06)`];
    }

    parseColor(value, fallback) {
        if (!value) return fallback;

        const hex = value.replace('#', '').trim();
        if (/^[0-9a-fA-F]{3}$/.test(hex)) {
            return [
                parseInt(hex[0] + hex[0], 16),
                parseInt(hex[1] + hex[1], 16),
                parseInt(hex[2] + hex[2], 16)
            ];
        }

        if (/^[0-9a-fA-F]{6}$/.test(hex)) {
            return [
                parseInt(hex.slice(0, 2), 16),
                parseInt(hex.slice(2, 4), 16),
                parseInt(hex.slice(4, 6), 16)
            ];
        }

        const rgbMatch = value.match(/rgba?\(([^)]+)\)/i);
        if (rgbMatch) {
            const parts = rgbMatch[1].split(',').map((n) => parseFloat(n.trim()));
            if (parts.length >= 3) {
                return [
                    Math.max(0, Math.min(255, Math.round(parts[0]))),
                    Math.max(0, Math.min(255, Math.round(parts[1]))),
                    Math.max(0, Math.min(255, Math.round(parts[2])))
                ];
            }
        }

        return fallback;
    }

    mixColor(a, b, t) {
        const clamped = Math.max(0, Math.min(1, t));
        return [
            Math.round(a[0] * (1 - clamped) + b[0] * clamped),
            Math.round(a[1] * (1 - clamped) + b[1] * clamped),
            Math.round(a[2] * (1 - clamped) + b[2] * clamped)
        ];
    }

    handleThemeMutation() {
        this.refreshThemePalette();
    }

    handleResize() {
        this.resizeCanvas();
        this.initParticleBuffers();
        this.initAmbientParticles();
        this.initWebElements();

        if (this.assetsReady) {
            this.buildTargetSets();
        }
    }

    handlePointerDown() {
        // Unlock audio context silently on first user gesture.
        if (window.soundSystem && typeof window.soundSystem.unlockAudio === 'function') {
            window.soundSystem.unlockAudio();
        }
    }

    handlePointerMove(e) {
        this.mouseActive = true;
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
    }

    handlePointerLeave() {
        this.mouseActive = false;
        this.mouseX = -9999;
        this.mouseY = -9999;
    }

    handleVisibility() {
        this.isVisible = !document.hidden;

        if (!this.isVisible) {
            return;
        }

        const now = performance.now();
        this.lastFrameTime = now;

        if (this.started) {
            this.sequenceStartTime = now - this.elapsed;
        }

        this.animate();
    }

    handleSkipClick(e) {
        if (this.transitionStarted || this.done) return;

        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }

        this.startTransition();
    }

    resizeCanvas() {
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        this.centerX = this.width / 2;
        this.centerY = this.height / 2;
        this.repelRadius = Math.max(96, Math.min(165, Math.min(this.width, this.height) * 0.135));
        this.repelRadius2 = this.repelRadius * this.repelRadius;
        this.logoFormationThresholdSq = this.width < 768 ? 90 : 72;
        this.nameFormationThresholdSq = this.width < 768 ? 54 : 42;

        this.dpr = this.liteMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.75);
        this.canvas.width = Math.floor(this.width * this.dpr);
        this.canvas.height = Math.floor(this.height * this.dpr);
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.bgCache = null;

        this.particleCount = this.getParticleBudget();
    }

    getParticleBudget() {
        const mobileLike = this.width < 768;
        let budget = 6000;

        if (mobileLike) {
            budget = this.width * this.height < 400000 ? 2400 : 3000;
        }

        // Fewer, still fine grains on low-core / low-memory devices.
        if (this.lowEndDevice) budget = Math.round(budget * 0.7);
        return budget;
    }

    initParticleBuffers() {
        const n = this.particleCount;
        const edgePad = Math.max(60, Math.min(140, Math.min(this.width, this.height) * 0.12));

        this.px = new Float32Array(n);
        this.py = new Float32Array(n);
        this.pz = new Float32Array(n);
        this.vx = new Float32Array(n);
        this.vy = new Float32Array(n);
        this.vz = new Float32Array(n);
        this.size = new Float32Array(n);
        this.seedMix = new Float32Array(n);
        this.seedPhase = new Float32Array(n);
        this.offsetX = new Float32Array(n);
        this.offsetY = new Float32Array(n);
        this.offsetZ = new Float32Array(n);

        this.startX = new Float32Array(n);
        this.startY = new Float32Array(n);
        this.startZ = new Float32Array(n);

        this.push = new Float32Array(n);
        this.spin = new Float32Array(n);
        this.dragMul = new Float32Array(n);
        this.springMul = new Float32Array(n);
        this.sparkPhase = new Uint8Array(n);
        this.screenX = new Float32Array(n);
        this.screenY = new Float32Array(n);
        this.screenS = new Float32Array(n);
        this.lock = new Float32Array(n);
        const bucketOf = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
            let sx = 0;
            let sy = 0;

            // 25% start from corners, rest from edges.
            if (Math.random() < 0.25) {
                const cx = Math.random() < 0.5 ? -edgePad : this.width + edgePad;
                const cy = Math.random() < 0.5 ? -edgePad : this.height + edgePad;
                sx = cx + (Math.random() - 0.5) * edgePad * 0.6;
                sy = cy + (Math.random() - 0.5) * edgePad * 0.6;
            } else {
                const side = Math.floor(Math.random() * 4);
                if (side === 0) {
                    sx = -edgePad;
                    sy = Math.random() * this.height;
                } else if (side === 1) {
                    sx = this.width + edgePad;
                    sy = Math.random() * this.height;
                } else if (side === 2) {
                    sx = Math.random() * this.width;
                    sy = -edgePad;
                } else {
                    sx = Math.random() * this.width;
                    sy = this.height + edgePad;
                }

                sx += (Math.random() - 0.5) * edgePad * 0.4;
                sy += (Math.random() - 0.5) * edgePad * 0.4;
            }

            const sz = (Math.random() - 0.5) * 360;

            this.startX[i] = sx - this.centerX;
            this.startY[i] = sy - this.centerY;
            this.startZ[i] = sz;

            this.px[i] = this.startX[i];
            this.py[i] = this.startY[i];
            this.pz[i] = this.startZ[i];

            this.vx[i] = 0;
            this.vy[i] = 0;
            this.vz[i] = 0;

            // Fine sand: mostly tiny grains with the odd larger one.
            const grain = Math.random();
            this.size[i] = 0.6 + grain * grain * 0.8;
            this.seedMix[i] = Math.random();
            this.seedPhase[i] = Math.random() * Math.PI * 2;
            this.offsetX[i] = 0;
            this.offsetY[i] = 0;
            this.offsetZ[i] = 0;

            // Per-grain mass/drag/spring/deflection so pushed or dispersing grains fan out.
            const mass = 0.7 + grain * grain * 0.4 + Math.random() * 0.35;
            this.push[i] = (0.75 + Math.random() * 0.5) / mass;
            this.spin[i] = (Math.random() - 0.5) * 0.7;
            this.dragMul[i] = 0.965 + Math.random() * 0.06;
            this.springMul[i] = 0.88 + Math.random() * 0.24;
            this.sparkPhase[i] = (Math.random() * 256) | 0;

            const colorBucket = Math.min(this.colorBuckets - 1, Math.floor(this.seedMix[i] * this.colorBuckets));
            const shade = Math.random();
            const alphaLevel = shade < 0.22 ? 0 : (shade < 0.72 ? 1 : 2);
            bucketOf[i] = colorBucket * this.alphaLevels.length + alphaLevel;
        }

        // Group grains by fill style once (counting sort) so drawing needs ~30 style changes.
        const bucketCount = this.colorBuckets * this.alphaLevels.length;
        this.bucketStart = new Int32Array(bucketCount + 1);
        for (let i = 0; i < n; i++) this.bucketStart[bucketOf[i] + 1]++;
        for (let b = 0; b < bucketCount; b++) this.bucketStart[b + 1] += this.bucketStart[b];
        const fill = this.bucketStart.slice(0, bucketCount);
        this.drawOrder = new Uint32Array(n);
        for (let i = 0; i < n; i++) this.drawOrder[fill[bucketOf[i]]++] = i;

        this.activeCount = Math.max(1, Math.floor(n * this.qualityScale));
        this.keepCount = this.activeCount;
        this.retireFade = 1;
    }

    initAmbientParticles() {
        this.ambient = [];
        const count = this.width < 768 ? 42 : 70;

        for (let i = 0; i < count; i++) {
            const mix = 0.2 + Math.random() * 0.7;
            const color = this.mixColor(this.primaryColor, this.secondaryColor, mix);
            this.ambient.push({
                x: Math.random() * this.width,
                y: Math.random() * this.height,
                vx: (Math.random() - 0.5) * 0.22,
                vy: (Math.random() - 0.5) * 0.22,
                size: 0.8 + Math.random() * 1.7,
                alpha: 0.1 + Math.random() * 0.24,
                pulse: Math.random() * Math.PI * 2,
                color
            });
        }
    }

    initWebElements() {
        this.webNodes = [];
        this.webSquares = [];

        const nodeCount = this.width < 768 ? 22 : 38;
        const squareCount = this.width < 768 ? 24 : 48;

        for (let i = 0; i < nodeCount; i++) {
            const mix = Math.random();
            this.webNodes.push({
                x: Math.random() * this.width,
                y: Math.random() * this.height,
                vx: (Math.random() - 0.5) * 0.08,
                vy: (Math.random() - 0.5) * 0.08,
                pulse: Math.random() * Math.PI * 2,
                mix,
                size: 1.6 + Math.random() * 2.4
            });
        }

        for (let i = 0; i < squareCount; i++) {
            const mix = Math.random();
            this.webSquares.push({
                x: Math.random() * this.width,
                y: Math.random() * this.height,
                vx: (Math.random() - 0.5) * 0.14,
                vy: (Math.random() - 0.5) * 0.14,
                size: 2 + Math.random() * 4,
                alpha: 0.2 + Math.random() * 0.42,
                mix,
                twinkle: Math.random() * Math.PI * 2
            });
        }
    }

    loadAssets() {
        const sources = ['images/loader-logo.png', 'images/apple-touch-icon.png', 'images/favicon-32.png'];
        this.logoLoadFailed = false;

        const tryLoad = (index) => {
            if (this.done) return;
            if (index >= sources.length) {
                this.logoLoadFailed = true;
                return;
            }

            const img = new Image();
            img.decoding = 'async';
            img.onload = () => {
                if (this.done) return;
                this.logoImage = img;
                this.logoLoadFailed = false;
                if (!this.assetsReady) {
                    this.buildTargetSets();
                    this.startSequence();
                }
            };
            img.onerror = () => {
                tryLoad(index + 1);
            };
            img.src = sources[index];
        };

        tryLoad(0);
    }

    startSequence() {
        if (this.started || this.done) return;
        this.assetsReady = true;
        this.started = true;
        this.sequenceStartTime = performance.now();
        this.elapsed = 0;
    }

    buildTargetSets() {
        const logoPoints = this.logoImage
            ? this.sampleLogoPointsFromImage(this.logoImage)
            : this.createFallbackLogoPoints();

        const safeLogoPoints = logoPoints.length > 0 ? logoPoints : this.createFallbackLogoPoints();

        this.targets.logo = this.buildTargetSet(safeLogoPoints, 3.2);
        this.buildNameTargets();
        this.buildGlowLayers();
    }

    buildNameTargets() {
        const points = this.sampleTextPoints(NAME_TEXT, {
            maxWidthRatio: 0.78,
            maxHeightRatio: 0.24,
            weight: 700,
            family: NAME_FONT,
            yOffset: 0
        });
        this.targets.name = this.buildTargetSet(points, 1.8);
    }

    // Cursive name face (subset to the name's glyphs only). Until it arrives the name is
    // sampled from a system script font; if it lands before the name stage, re-sample.
    loadNameFont() {
        if (!document.fonts || typeof document.fonts.load !== 'function') return;

        const apply = () => {
            document.fonts.load(`700 64px ${NAME_FONT}`, NAME_TEXT).then((faces) => {
                if (this.done || !faces || !faces.length || !this.targets.name || this.currentStage >= 2) return;
                this.buildNameTargets();
                this.glowLayers.name = this.buildGlowLayer(this.targets.name);
            }).catch(() => {});
        };

        if (document.querySelector('link[data-loader-font]')) {
            apply();
            return;
        }

        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = `https://fonts.googleapis.com/css2?family=Dancing+Script:wght@700&display=swap&text=${encodeURIComponent(NAME_TEXT)}`;
        link.dataset.loaderFont = '1';
        link.onload = apply;
        document.head.appendChild(link);
    }

    sampleLogoPointsFromImage(image) {
        const sampleSize = 240;
        const off = document.createElement('canvas');
        off.width = sampleSize;
        off.height = sampleSize;

        const c = off.getContext('2d');
        c.clearRect(0, 0, sampleSize, sampleSize);
        c.drawImage(image, 0, 0, sampleSize, sampleSize);

        const imageData = c.getImageData(0, 0, sampleSize, sampleSize).data;
        const step = this.width < 900 ? 2 : 1;

        const scanAlpha = (alphaThreshold) => {
            const scanned = [];
            for (let y = 0; y < sampleSize; y += step) {
                for (let x = 0; x < sampleSize; x += step) {
                    const idx = (y * sampleSize + x) * 4;
                    if (imageData[idx + 3] >= alphaThreshold) {
                        scanned.push({ x, y });
                    }
                }
            }
            return scanned;
        };

        let points = scanAlpha(24);
        if (points.length < 300) {
            points = scanAlpha(8);
        }

        if (points.length === 0) return [];

        const logoSize = Math.min(this.width, this.height) * 0.44;
        return this.normalizePoints(points, sampleSize, sampleSize, logoSize, logoSize);
    }

    createFallbackLogoPoints() {
        return this.sampleTextPoints('HJ', {
            maxWidthRatio: 0.42,
            maxHeightRatio: 0.3,
            weight: 800,
            family: 'Orbitron, Rajdhani, Arial Black, sans-serif',
            italic: false,
            yOffset: 0
        });
    }

    sampleTextPoints(text, options) {
        const maxWidth = this.width * options.maxWidthRatio;
        const maxHeight = this.height * options.maxHeightRatio;

        const offW = Math.max(320, Math.floor(this.width * 0.9));
        const offH = Math.max(220, Math.floor(this.height * 0.5));

        const off = document.createElement('canvas');
        off.width = offW;
        off.height = offH;
        const c = off.getContext('2d');

        const family = options.family || 'Orbitron, Rajdhani, Arial, sans-serif';
        const style = options.italic ? 'italic ' : '';
        const weight = options.weight || 900;

        let fontSize = Math.min(maxHeight, this.width * 0.23);
        while (fontSize > 16) {
            c.font = `${style}${weight} ${fontSize}px ${family}`;
            const width = c.measureText(text).width;
            if (width <= maxWidth) break;
            fontSize -= 2;
        }

        c.clearRect(0, 0, offW, offH);
        c.fillStyle = '#ffffff';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = `${style}${weight} ${fontSize}px ${family}`;
        c.fillText(text, offW / 2, offH / 2 + (options.yOffset || 0));

        const data = c.getImageData(0, 0, offW, offH).data;
        const points = [];
        const step = 1;

        for (let y = 0; y < offH; y += step) {
            for (let x = 0; x < offW; x += step) {
                if (data[(y * offW + x) * 4 + 3] > 90) {
                    points.push({ x, y });
                }
            }
        }

        return this.normalizePoints(points, offW, offH, maxWidth, maxHeight);
    }

    normalizePoints(points, sourceW, sourceH, targetW, targetH) {
        if (!points.length) return [];

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        }

        const boundsW = Math.max(1, maxX - minX);
        const boundsH = Math.max(1, maxY - minY);
        const scale = Math.min(targetW / boundsW, targetH / boundsH);

        const result = new Array(points.length);
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;

        for (let i = 0; i < points.length; i++) {
            const p = points[i];
            result[i] = {
                x: (p.x - cx) * scale,
                y: (p.y - cy) * scale
            };
        }

        return result;
    }

    // Even ("stratified") target assignment: the shape is cut into cells sized so that
    // ~80% of the grains get one cell each, handed out coarse-to-fine (Bayer order) so any
    // prefix of grains still covers the whole shape evenly. The remaining grains are random
    // fill at the end of the index range, so adaptive quality retires them first and the
    // logo/name never thins out.
    buildTargetSet(points, depthSpan) {
        const n = this.particleCount;
        const outX = new Float32Array(n);
        const outY = new Float32Array(n);
        const outZ = new Float32Array(n);
        const total = points.length;

        for (let i = 0; i < n; i++) {
            outZ[i] = (this.seedMix[i] - 0.5) * depthSpan;
        }
        if (!total) return { x: outX, y: outY, z: outZ, spacing: 0, essential: 0 };

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (let j = 0; j < total; j++) {
            const p = points[j];
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        }
        const spanX = Math.max(1e-3, maxX - minX);
        const spanY = Math.max(1e-3, maxY - minY);
        const want = Math.max(1, Math.min(total, Math.floor(n * this.essentialShare)));

        // Size the cells so that about `want` of them contain ink.
        let cell = Math.sqrt((spanX * spanY) / want);
        for (let iter = 0; iter < 8; iter++) {
            const gw = Math.floor(spanX / cell) + 1;
            const seen = new Uint8Array(gw * (Math.floor(spanY / cell) + 1));
            let occupied = 0;
            for (let j = 0; j < total; j++) {
                const p = points[j];
                const g = Math.floor((p.y - minY) / cell) * gw + Math.floor((p.x - minX) / cell);
                if (!seen[g]) {
                    seen[g] = 1;
                    occupied++;
                }
            }
            if (Math.abs(occupied - want) <= want * 0.02) break;
            if (occupied < want && occupied >= total * 0.98) break; // every point already has its own cell
            const next = cell * Math.max(0.6, Math.min(1.6, Math.sqrt(occupied / want)));
            if ((spanX / next) * (spanY / next) > 3000000) break;
            cell = next;
        }

        // One point per cell: the one nearest a slightly jittered cell centre.
        const gw = Math.floor(spanX / cell) + 1;
        const gh = Math.floor(spanY / cell) + 1;
        const cells = gw * gh;
        const best = new Int32Array(cells).fill(-1);
        const bestD = new Float32Array(cells);
        const jit = new Float32Array(cells * 2);
        for (let g = 0; g < jit.length; g++) jit[g] = (Math.random() - 0.5) * 0.44;
        for (let j = 0; j < total; j++) {
            const p = points[j];
            const gx = Math.floor((p.x - minX) / cell);
            const gy = Math.floor((p.y - minY) / cell);
            const g = gy * gw + gx;
            const dx = p.x - (minX + (gx + 0.5 + jit[g * 2]) * cell);
            const dy = p.y - (minY + (gy + 0.5 + jit[g * 2 + 1]) * cell);
            const d = dx * dx + dy * dy;
            if (best[g] < 0 || d < bestD[g]) {
                best[g] = j;
                bestD[g] = d;
            }
        }

        // Coarse-to-fine order (4x4 Bayer rank), shuffled within each rank.
        const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
        const rankStart = new Int32Array(17);
        let occupied = 0;
        for (let g = 0; g < cells; g++) {
            if (best[g] < 0) continue;
            rankStart[bayer[(Math.floor(g / gw) & 3) * 4 + ((g % gw) & 3)] + 1]++;
            occupied++;
        }
        for (let r = 0; r < 16; r++) rankStart[r + 1] += rankStart[r];
        const fillAt = rankStart.slice(0, 16);
        const order = new Int32Array(occupied);
        for (let g = 0; g < cells; g++) {
            if (best[g] < 0) continue;
            order[fillAt[bayer[(Math.floor(g / gw) & 3) * 4 + ((g % gw) & 3)]]++] = g;
        }
        for (let r = 0; r < 16; r++) {
            const from = rankStart[r];
            for (let k = rankStart[r + 1] - 1; k > from; k--) {
                const swap = from + Math.floor(Math.random() * (k - from + 1));
                const tmp = order[k];
                order[k] = order[swap];
                order[swap] = tmp;
            }
        }

        const essential = Math.min(n, occupied);
        for (let i = 0; i < essential; i++) {
            const p = points[best[order[i]]];
            outX[i] = p.x;
            outY[i] = p.y;
        }
        for (let i = essential; i < n; i++) {
            const p = points[Math.floor(Math.random() * total)];
            outX[i] = p.x;
            outY[i] = p.y;
        }

        return { x: outX, y: outY, z: outZ, spacing: cell, essential };
    }

    // Faint glow plate under the formed logo/name: two batched path fills (a wide faint
    // pass and a tighter one) at the coarse lattice of the target cells. The first quarter
    // of the even cover (Bayer ranks 0-3) is a lattice at 2x the grain spacing and the
    // first sixteenth (rank 0) one at 4x, so a few hundred rects cover the whole shape.
    buildGlowLayers() {
        this.glowLayers.logo = this.buildGlowLayer(this.targets.logo);
        this.glowLayers.name = this.buildGlowLayer(this.targets.name);
    }

    buildGlowLayer(set) {
        if (!set || !set.x || !(set.spacing > 0) || !set.essential) return null;

        const count = Math.max(1, Math.floor(set.essential / 4));
        const xs = new Float32Array(count);
        const ys = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            const scale = this.fov / (set.z[i] + this.cameraZ);
            xs[i] = this.centerX + set.x[i] * scale;
            ys[i] = this.centerY + set.y[i] * scale;
        }

        const spacing = set.spacing * (this.fov / this.cameraZ); // grain spacing on screen (CSS px)
        return {
            x: xs,
            y: ys,
            count,
            outerCount: Math.max(1, Math.floor(count / 4)),
            inner: spacing * 3,
            outer: spacing * 6.5
        };
    }

    getStageData(elapsedMs) {
        let consumed = 0;

        for (let i = 0; i < this.phaseDurations.length; i++) {
            const duration = this.phaseDurations[i];
            if (elapsedMs < consumed + duration) {
                return {
                    stage: i,
                    progress: Math.max(0, Math.min(1, (elapsedMs - consumed) / duration))
                };
            }
            consumed += duration;
        }

        return { stage: this.phaseDurations.length - 1, progress: 1 };
    }

    update(dt) {
        if (!this.assetsReady && (this.logoLoadFailed || this.now - this.initTime > this.assetHardTimeoutMs)) {
            try {
                this.logoImage = null;
                this.buildTargetSets();
                this.startSequence();
            } catch (err) {
                console.warn('Loader timed fallback failed', err);
                this.startTransition();
            }
        }

        if (!this.assetsReady) {
            this.updateAmbient(dt);
            return;
        }

        this.elapsed = this.now - this.sequenceStartTime;

        // GATE: the timeline may not cross the logo-stage boundary until the
        // logo is fully formed AND has been held for logoPostFormHoldMs.
        // Absolute pin (not dt-based) so slow machines can't leak past it.
        const logoBoundary = this.phaseDurations[0] + this.phaseDurations[1] - 1;
        const logoHoldDone = this.logoIsStable && this.logoFullyFormedAt > 0 &&
            (this.now - this.logoFullyFormedAt >= this.logoPostFormHoldMs);
        if (this.currentStage <= 1 && !this.logoGateBypassed && !logoHoldDone && this.elapsed > logoBoundary) {
            if (!this.logoPinStartedAt) this.logoPinStartedAt = this.now;
            if (this.now - this.logoPinStartedAt < this.logoPinMaxMs) {
                this.sequenceStartTime = this.now - logoBoundary;
                this.elapsed = logoBoundary;
            }
        }

        const stageData = this.getStageData(this.elapsed);
        const previousStage = this.currentStage;
        this.currentStage = stageData.stage;
        this.stageProgress = stageData.progress;

        const stage = this.currentStage;
        const progress = this.stageProgress;
        const finalStageIndex = this.phaseDurations.length - 1;
        const interactionStage = stage >= finalStageIndex && this.mouseActive;
        const stepMul = Math.max(0.65, Math.min(1.8, dt / 16.666));
        const spring = stage === 0 ? this.springScatter : (stage === 1 ? this.springLogo : this.springForm);
        const friction = stage === 1 ? this.logoFriction : this.particleFriction;
        const damping = Math.pow(friction, stepMul);

        if (stage === 1 && previousStage !== 1) {
            this.logoStableFrames = 0;
            this.logoIsStable = false;
            this.logoFullyFormedAt = 0;
            this.logoPinStartedAt = 0;

            // Reduce carry-over momentum so logo can lock quickly and cleanly.
            for (let i = 0; i < this.activeCount; i++) {
                this.vx[i] *= 0.35;
                this.vy[i] *= 0.35;
                this.vz[i] *= 0.35;
            }
        } else if (stage !== 1) {
            this.logoStableFrames = 0;
            this.logoIsStable = false;
            this.logoFullyFormedAt = 0;
            this.logoPinStartedAt = 0;
        }

        if (stage === finalStageIndex && previousStage !== finalStageIndex) {
            this.finalStageEnteredAt = this.now;
            this.nameFullyFormedAt = 0;
            this.nameFormationStableFrames = 0;
            this.nameIsStable = false;
            this.wasDisruptedInFinalStage = false;
            this.finalHoldAccumMs = 0;
            this.lastHoldUpdateAt = this.now;
            this.dissolveStartAt = Infinity;
        } else if (stage !== finalStageIndex) {
            this.finalStageEnteredAt = 0;
            this.nameFullyFormedAt = 0;
            this.nameFormationStableFrames = 0;
            this.nameIsStable = false;
            this.wasDisruptedInFinalStage = false;
            this.finalHoldAccumMs = 0;
            this.lastHoldUpdateAt = 0;
            this.dissolveStartAt = Infinity;
        }

        const logo = this.targets.logo;
        const name = this.targets.name;
        let repelApplied = false;
        const count = this.activeCount;
        // Per-grain variation is skipped while the logo locks so the mark stays crisp.
        const vary = stage !== 1;
        const morphK = stage === 2 ? this.easeInOutCubic(progress) : 0;
        const dissolving = stage === finalStageIndex && Number.isFinite(this.dissolveStartAt) && this.now > this.dissolveStartAt;
        const dissolveD = dissolving ? Math.min(1, (this.now - this.dissolveStartAt) / Math.max(1, this.finalDissolveMs)) : 0;
        const vx = this.vx;
        const vy = this.vy;
        const vz = this.vz;
        const px = this.px;
        const py = this.py;
        const pz = this.pz;
        const lock = this.lock;
        const lockRise = Math.min(1, 0.12 * stepMul);
        const lockFall = Math.min(1, 0.3 * stepMul);
        const settleName = stage === finalStageIndex && !dissolving;
        let lockSum = 0;
        let disturbSpeed = 0;
        let disturbX = 0;

        for (let i = 0; i < count; i++) {
            let tx = 0;
            let ty = 0;
            let tz = 0;

            if (stage === 0) {
                tx = logo.x[i];
                ty = logo.y[i];
                tz = logo.z[i];
            } else if (stage === 1) {
                tx = logo.x[i];
                ty = logo.y[i];
                tz = logo.z[i];
            } else if (stage === 2) {
                const k = morphK;
                tx = logo.x[i] * (1 - k) + name.x[i] * k;
                ty = logo.y[i] * (1 - k) + name.y[i] * k;
                tz = logo.z[i] * (1 - k) + name.z[i] * k;
            } else {
                tx = name.x[i];
                ty = name.y[i];
                tz = name.z[i];

                if (dissolving) {
                    const d = dissolveD;
                    const radial = 0.22 + this.seedMix[i] * 0.28;
                    tx += name.x[i] * radial * d;
                    ty += name.y[i] * radial * d;
                    tx += Math.cos(this.seedPhase[i] + d * 8) * 140 * d;
                    ty += Math.sin(this.seedPhase[i] + d * 8) * 110 * d;
                    tz += (this.seedMix[i] - 0.5) * 260 * d + 220 * d * d;
                }
            }

            // ParticleText-style spring attraction toward current target.
            const dx = tx - px[i];
            const dy = ty - py[i];
            const onTarget = !dissolving && dx * dx + dy * dy < 6.25 && vx[i] * vx[i] + vy[i] * vy[i] < 1;
            let pushed = false;
            const k = vary ? spring * this.springMul[i] * stepMul : spring * stepMul;
            vx[i] += dx * k;
            vy[i] += dy * k;
            vz[i] += (tz - pz[i]) * k;

            if (interactionStage) {
                const zPos = pz[i] + this.cameraZ;
                if (zPos > 20) {
                    const scale = this.fov / (this.fov + zPos);
                    const sx = this.centerX + px[i] * scale;
                    const sy = this.centerY + py[i] * scale;

                    const rdx = sx - this.mouseX;
                    const rdy = sy - this.mouseY;
                    const d2 = rdx * rdx + rdy * rdy;

                    if (d2 > 1 && d2 < this.repelRadius2) {
                        const d = Math.sqrt(d2);
                        const mag = this.repelForce * (1 - d / this.repelRadius) * 5 * this.push[i] * stepMul;
                        const nx = rdx / d;
                        const ny = rdy / d;
                        const sp = this.spin[i];
                        // Radial push plus a per-grain sideways deflection so grains fan out.
                        vx[i] += (nx - ny * sp) * mag;
                        vy[i] += (ny + nx * sp) * mag;
                        repelApplied = true;
                        pushed = true;
                    }
                }
            }

            const damp = vary ? Math.min(0.97, damping * this.dragMul[i]) : damping;
            vx[i] *= damp;
            vy[i] *= damp;
            vz[i] *= damp;

            if (pushed) {
                const speed = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
                disturbSpeed += speed;
                disturbX += px[i] * speed;
            }

            if (vary) {
                // Fast grains get a tiny random kick, scaled by speed, to break up blobs.
                const sp2 = vx[i] * vx[i] + vy[i] * vy[i];
                if (sp2 > 4) {
                    const j = Math.sqrt(sp2) * 0.08;
                    vx[i] += (Math.random() - 0.5) * j;
                    vy[i] += (Math.random() - 0.5) * j;
                }
            }

            // Grains resting on their target "lock in": they grow to fill their cell and
            // go full alpha (see drawParticles); moving or pushed grains stay fine sand.
            const locked = onTarget && !pushed;
            let L = lock[i];
            L += ((locked ? 1 : 0) - L) * (locked ? lockRise : lockFall);
            lock[i] = L;
            lockSum += L;

            if (settleName && locked) {
                // Tighter final settle for the name: less residual wobble, crisper letters.
                vx[i] *= 0.8;
                vy[i] *= 0.8;
                px[i] += dx * 0.1;
                py[i] += dy * 0.1;
            }

            px[i] += vx[i] * stepMul;
            py[i] += vy[i] * stepMul;
            pz[i] += vz[i] * stepMul;
        }

        if (this.keepCount < this.activeCount) {
            // Adaptive quality: shrink surplus grains out, then stop simulating them.
            this.retireFade -= 0.06 * stepMul;
            if (this.retireFade <= 0) {
                this.activeCount = this.keepCount;
                this.retireFade = 1;
            }
        }

        // The glow under the logo/name follows how many grains have locked in.
        this.disturbSpeed = disturbSpeed;
        this.disturbX = disturbX;
        const formed = count > 0 ? Math.max(0, Math.min(1, (lockSum / count - 0.35) / 0.5)) : 0;
        this.glowLogo = this.easeLevel(this.glowLogo, stage <= 1 ? formed : 0, stepMul);
        this.glowName = this.easeLevel(this.glowName, settleName ? formed : 0, stepMul);

        if (stage === 1) {
            this.updateLogoFormationState(logo);

            if (this.logoIsStable) {
                // Snap onto exact logo positions so the mark is unmistakably formed.
                const snap = 0.34;
                for (let i = 0; i < this.activeCount; i++) {
                    this.px[i] += (logo.x[i] - this.px[i]) * snap;
                    this.py[i] += (logo.y[i] - this.py[i]) * snap;
                    this.pz[i] += (logo.z[i] - this.pz[i]) * snap;
                    this.vx[i] *= 0.55;
                    this.vy[i] *= 0.55;
                    this.vz[i] *= 0.55;
                }
            }

            const logoHoldSatisfied = this.logoIsStable && this.logoFullyFormedAt > 0 && (this.now - this.logoFullyFormedAt >= this.logoPostFormHoldMs);
            if (logoHoldSatisfied) {
                this.logoPinStartedAt = 0; // gate released — timeline flows into the morph
            }
        }

        if (stage === finalStageIndex) {
            this.updateNameFormationState(name);

            // If user is actively repelling during final name stage, force a full re-form + hold.
            const disruptedByUser = this.mouseActive && repelApplied;
            if (disruptedByUser) {
                this.wasDisruptedInFinalStage = true;
                this.nameFullyFormedAt = 0;
                this.nameFormationStableFrames = 0;
                this.nameIsStable = false;
                this.finalHoldAccumMs = 0;
                this.lastHoldUpdateAt = this.now;
                this.dissolveStartAt = Infinity;
            }

            if (this.nameIsStable) {
                if (this.lastHoldUpdateAt <= 0) {
                    this.lastHoldUpdateAt = this.now;
                }

                const holdDelta = Math.max(0, this.now - this.lastHoldUpdateAt);
                const activeHoldMs = this.wasDisruptedInFinalStage ? this.reformedNameHoldMs : this.normalNameHoldMs;
                this.finalHoldAccumMs = Math.min(activeHoldMs, this.finalHoldAccumMs + holdDelta);
                this.lastHoldUpdateAt = this.now;

                if (this.finalHoldAccumMs >= activeHoldMs && !Number.isFinite(this.dissolveStartAt)) {
                    this.dissolveStartAt = this.now;
                }
            } else {
                this.finalHoldAccumMs = 0;
                this.lastHoldUpdateAt = this.now;
                this.dissolveStartAt = Infinity;
            }
        }

        // Start loader fade while particles are still dissolving for a smooth handoff.
        if (!this.transitionStarted && stage === finalStageIndex && Number.isFinite(this.dissolveStartAt) && this.now >= this.dissolveStartAt + this.finalFadeDelayMs) {
            this.startTransition();
        }

        this.updateMotionAudio();
        this.updateAmbient(dt);
    }

    // Feeds the soft "sand" blend from the grains the cursor is pushing (≤30 Hz), so the
    // sound starts when the pointer disturbs the name and fades out when it stops.
    updateMotionAudio() {
        const loaderAudio = window.soundSystem && window.soundSystem.loader;
        if (!loaderAudio || this.transitionStarted || this.now - this.lastAudioUpdateAt < 33) return;
        this.lastAudioUpdateAt = this.now;

        const sum = this.disturbSpeed;
        const level = 1 - Math.exp(-(sum / Math.max(1, this.activeCount)) / this.audioDisturbScale);
        const energy = Math.max(0, (level - 0.05) / 0.95);
        const pan = sum > 0 ? Math.max(-1, Math.min(1, this.disturbX / sum / Math.max(1, this.width * 0.5))) : 0;
        loaderAudio.update(energy, pan);
    }

    updateAmbient(dt) {
        const move = dt * 0.04;

        for (let i = 0; i < this.ambient.length; i++) {
            const p = this.ambient[i];
            p.x += p.vx * move;
            p.y += p.vy * move;

            if (p.x < -10) p.x = this.width + 10;
            if (p.x > this.width + 10) p.x = -10;
            if (p.y < -10) p.y = this.height + 10;
            if (p.y > this.height + 10) p.y = -10;
        }

        const webMove = dt * 0.05;
        for (let i = 0; i < this.webNodes.length; i++) {
            const n = this.webNodes[i];
            n.x += n.vx * webMove;
            n.y += n.vy * webMove;

            if (n.x < -20) n.x = this.width + 20;
            if (n.x > this.width + 20) n.x = -20;
            if (n.y < -20) n.y = this.height + 20;
            if (n.y > this.height + 20) n.y = -20;
        }

        const squareMove = dt * 0.08;
        for (let i = 0; i < this.webSquares.length; i++) {
            const s = this.webSquares[i];
            s.x += s.vx * squareMove;
            s.y += s.vy * squareMove;

            if (s.x < -10) s.x = this.width + 10;
            if (s.x > this.width + 10) s.x = -10;
            if (s.y < -10) s.y = this.height + 10;
            if (s.y > this.height + 10) s.y = -10;
        }
    }

    getParticleAlpha() {
        const stage = this.currentStage;
        const t = this.stageProgress;
        const finalStageIndex = this.phaseDurations.length - 1;
        const dissolveStarted = this.now >= this.dissolveStartAt;

        if (stage < 0) return 0.62;
        if (stage === 0) return 0.35 + 0.65 * t;
        if (stage === 1) return 1;
        if (stage === 2) return 0.98;

        if (!dissolveStarted) return 0.98;
        const d = Math.min(1, (this.now - this.dissolveStartAt) / Math.max(1, this.finalDissolveMs));
        // Keep some alpha while the container opacity fades out to avoid abrupt vanish.
        return Math.max(0.28, 0.98 * (1 - d * 0.75));
    }

    updateNameFormationState(nameTarget) {
        if (!nameTarget || !this.px) return;

        const stride = Math.max(1, Math.floor(this.activeCount / 180));
        let sumDistSq = 0;
        let samples = 0;

        for (let i = 0; i < this.activeCount; i += stride) {
            const dx = this.px[i] - nameTarget.x[i];
            const dy = this.py[i] - nameTarget.y[i];
            const dz = this.pz[i] - nameTarget.z[i];
            sumDistSq += dx * dx + dy * dy + dz * dz;
            samples++;
        }

        if (samples === 0) return;

        const avgDistSq = sumDistSq / samples;
        if (avgDistSq <= this.nameFormationThresholdSq) {
            this.nameFormationStableFrames++;
            if (this.nameFormationStableFrames >= 12) {
                this.nameIsStable = true;
            }
            if (!this.nameFullyFormedAt && this.nameIsStable) {
                this.nameFullyFormedAt = this.now;
            }
        } else {
            this.nameFormationStableFrames = Math.max(0, this.nameFormationStableFrames - 1);
            if (this.nameFormationStableFrames < 12) {
                this.nameIsStable = false;
            }
        }
    }

    updateLogoFormationState(logoTarget) {
        if (!logoTarget || !this.px) return;

        const stride = Math.max(1, Math.floor(this.activeCount / 280));
        let sumDistSq = 0;
        let inToleranceCount = 0;
        let samples = 0;

        for (let i = 0; i < this.activeCount; i += stride) {
            const dx = this.px[i] - logoTarget.x[i];
            const dy = this.py[i] - logoTarget.y[i];
            const dz = this.pz[i] - logoTarget.z[i];
            const distSq = dx * dx + dy * dy + dz * dz;
            sumDistSq += distSq;
            if (distSq <= this.logoFormationThresholdSq * this.logoPointToleranceMultiplier) {
                inToleranceCount++;
            }
            samples++;
        }

        if (samples === 0) return;

        // The longer the gate has pinned the timeline, the more lenient the
        // "formed" test gets — weak machines still get their lock + hold.
        const pinAge = this.logoPinStartedAt ? this.now - this.logoPinStartedAt : 0;
        const relaxed = pinAge > 2500;
        const coverageTarget = relaxed ? 0.82 : this.logoCoverageTarget;
        const avgTighten = relaxed ? 1.7 : this.logoAvgTighten;
        const stableTarget = relaxed ? 7 : this.logoStableFrameTarget;

        const avgDistSq = sumDistSq / samples;
        const avgThresholdSq = this.logoFormationThresholdSq * avgTighten;
        const coverage = inToleranceCount / samples;
        const isFullyFormed = avgDistSq <= avgThresholdSq && coverage >= coverageTarget;

        if (isFullyFormed) {
            this.logoStableFrames++;
            if (this.logoStableFrames >= stableTarget) {
                this.logoIsStable = true;
                if (!this.logoFullyFormedAt) {
                    this.logoFullyFormedAt = this.now;
                }
            }
        } else {
            this.logoStableFrames = Math.max(0, this.logoStableFrames - 2);
            if (this.logoStableFrames < stableTarget) {
                this.logoIsStable = false;
                this.logoFullyFormedAt = 0;
            }
        }
    }

    drawBackground() {
        const ctx = this.ctx;
        // Gradients are rebuilt only on resize/theme change, not every frame.
        if (!this.bgCache) {
            const gradA = ctx.createRadialGradient(this.width * 0.2, this.height * 0.16, 0, this.width * 0.2, this.height * 0.16, this.width * 0.8);
            gradA.addColorStop(0, `rgba(${this.primaryColor[0]}, ${this.primaryColor[1]}, ${this.primaryColor[2]}, 0.12)`);
            gradA.addColorStop(1, 'rgba(0,0,0,0)');
            const gradB = ctx.createRadialGradient(this.width * 0.82, this.height * 0.84, 0, this.width * 0.82, this.height * 0.84, this.width * 0.9);
            gradB.addColorStop(0, `rgba(${this.secondaryColor[0]}, ${this.secondaryColor[1]}, ${this.secondaryColor[2]}, 0.1)`);
            gradB.addColorStop(1, 'rgba(0,0,0,0)');
            this.bgCache = {
                base: `rgb(${this.bgColor[0]}, ${this.bgColor[1]}, ${this.bgColor[2]})`,
                gradA,
                gradB
            };
        }

        ctx.fillStyle = this.bgCache.base;
        ctx.fillRect(0, 0, this.width, this.height);
        ctx.fillStyle = this.bgCache.gradA;
        ctx.fillRect(0, 0, this.width, this.height);
        ctx.fillStyle = this.bgCache.gradB;
        ctx.fillRect(0, 0, this.width, this.height);
    }

    drawAmbient() {
        const ctx = this.ctx;
        const time = this.now;

        for (let i = 0; i < this.ambient.length; i++) {
            const p = this.ambient[i];
            const pulse = 0.58 + 0.42 * Math.sin(time * 0.001 + p.pulse);
            const alpha = p.alpha * pulse;

            ctx.fillStyle = `rgba(${p.color[0]}, ${p.color[1]}, ${p.color[2]}, ${alpha})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    drawWebElements() {
        const ctx = this.ctx;
        const time = this.now;
        const maxDist = this.width < 768 ? 170 : 240;

        // Link network.
        ctx.lineWidth = 0.9;
        for (let i = 0; i < this.webNodes.length; i++) {
            const a = this.webNodes[i];
            for (let j = i + 1; j < this.webNodes.length; j++) {
                const b = this.webNodes[j];
                const dx = a.x - b.x;
                const dy = a.y - b.y;
                const d = Math.sqrt(dx * dx + dy * dy);
                if (d > maxDist) continue;

                const fade = 1 - d / maxDist;
                const mix = (a.mix + b.mix) * 0.5;
                const color = this.mixColor(this.primaryColor, this.secondaryColor, mix);
                const aLine = 0.03 + fade * 0.14;

                ctx.strokeStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${aLine})`;
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
            }
        }

        // Node points.
        for (let i = 0; i < this.webNodes.length; i++) {
            const n = this.webNodes[i];
            const pulse = 0.55 + 0.45 * Math.sin(time * 0.0012 + n.pulse);
            const color = this.mixColor(this.primaryColor, this.secondaryColor, n.mix);
            const alpha = 0.16 + pulse * 0.32;

            ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
            ctx.beginPath();
            ctx.arc(n.x, n.y, n.size, 0, Math.PI * 2);
            ctx.fill();
        }

        // Floating square accents.
        for (let i = 0; i < this.webSquares.length; i++) {
            const s = this.webSquares[i];
            const twinkle = 0.65 + 0.35 * Math.sin(time * 0.0015 + s.twinkle);
            const color = this.mixColor(this.primaryColor, this.secondaryColor, s.mix);
            const alpha = s.alpha * twinkle;

            ctx.fillStyle = `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
            ctx.fillRect(s.x, s.y, s.size, s.size);
        }
    }

    // World-space cell size of the shape the grains are locking onto. Widened when
    // adaptive quality has retired grains so the logo/name stays solid.
    getLockedSpacing() {
        const logo = this.targets.logo;
        const name = this.targets.name;
        if (!logo || !name) return 0;

        let spacing = logo.spacing;
        let essential = logo.essential;
        if (this.currentStage === 2) {
            const k = this.easeInOutCubic(this.stageProgress);
            spacing = logo.spacing + (name.spacing - logo.spacing) * k;
            essential = k < 0.5 ? logo.essential : name.essential;
        } else if (this.currentStage >= 3) {
            spacing = name.spacing;
            essential = name.essential;
        }

        const effective = this.keepCount + (this.activeCount - this.keepCount) * this.retireFade;
        if (effective > 0 && effective < essential) {
            spacing *= Math.min(1.5, Math.sqrt(essential / effective));
        }
        return spacing;
    }

    drawGlowLayer(layer, level, alpha) {
        if (!layer || level <= 0.01) return;
        const ctx = this.ctx;
        const xs = layer.x;
        const ys = layer.y;
        ctx.globalAlpha = Math.min(1, level * alpha);

        let s = layer.outer;
        let h = s * 0.5;
        ctx.beginPath();
        for (let i = 0; i < layer.outerCount; i++) ctx.rect(xs[i] - h, ys[i] - h, s, s);
        ctx.fillStyle = this.glowStyles[1];
        ctx.fill();

        s = layer.inner;
        h = s * 0.5;
        ctx.beginPath();
        for (let i = 0; i < layer.count; i++) ctx.rect(xs[i] - h, ys[i] - h, s, s);
        ctx.fillStyle = this.glowStyles[0];
        ctx.fill();
    }

    drawParticles() {
        if (!this.px || !this.drawOrder) return;

        const ctx = this.ctx;
        const alpha = this.getParticleAlpha();
        if (alpha <= 0.01) return;

        const count = this.activeCount;
        const keep = this.keepCount;
        const fade = this.retireFade;
        const px = this.px;
        const py = this.py;
        const pz = this.pz;
        const size = this.size;
        const lock = this.lock;
        const sxs = this.screenX;
        const sys = this.screenY;
        const sss = this.screenS;
        const maxX = this.width + 20;
        const maxY = this.height + 20;
        const lockedK = this.getLockedSpacing();
        const lockedMax = this.lockedSideMax;

        this.drawGlowLayer(this.glowLayers.logo, this.glowLogo, alpha);
        this.drawGlowLayer(this.glowLayers.name, this.glowName, alpha);

        // Projection pass (screenS = 0 marks culled grains).
        for (let i = 0; i < count; i++) {
            const zPos = pz[i] + this.cameraZ;
            if (zPos <= 10) {
                sss[i] = 0;
                continue;
            }

            const scale = this.fov / zPos;
            const sx = this.centerX + px[i] * scale;
            const sy = this.centerY + py[i] * scale;

            if (sx < -20 || sy < -20 || sx > maxX || sy > maxY) {
                sss[i] = 0;
                continue;
            }

            // Square with the same area as the grain's disc (side = r * sqrt(pi)).
            let side = size[i] * (scale > 0.55 ? scale : 0.55) * 1.77;
            const L = lock[i];
            if (L > 0.02 && lockedK > 0) {
                // Locked grains grow to ~0.8-1.1x their cell so the shape reads as solid.
                let full = lockedK * scale * (0.78 + (size[i] - 0.6) * 0.375);
                if (full > lockedMax) full = lockedMax;
                if (full > side) side += (full - side) * L;
            }
            if (i >= keep) side *= fade;
            sxs[i] = sx;
            sys[i] = sy;
            sss[i] = side;
        }

        // Batched fills: one path per colour/brightness bucket instead of per-grain arcs.
        // Locked grains skip the dim levels and join the full-alpha path of their colour.
        const order = this.drawOrder;
        const starts = this.bucketStart;
        const levels = this.alphaLevels.length;
        const top = levels - 1;
        const haloEvery = this.liteMode ? 21 : 7;
        ctx.globalAlpha = Math.min(1, alpha);

        for (let c = 0; c < this.colorBuckets; c++) {
            const from = starts[c * levels];
            const to = starts[(c + 1) * levels];

            // Faint halo on a few grains keeps the original soft glow.
            ctx.beginPath();
            for (let k = from; k < to; k++) {
                const i = order[k];
                if (i >= count || i % haloEvery !== 0) continue;
                const s = sss[i];
                if (s <= 0) continue;
                const h = s * 2.6;
                ctx.rect(sxs[i] - h * 0.5, sys[i] - h * 0.5, h, h);
            }
            ctx.fillStyle = this.haloStyles[c];
            ctx.fill();

            for (let a = 0; a < levels; a++) {
                const b = c * levels + a;
                ctx.beginPath();
                const bucketFrom = a === top ? from : starts[b];
                for (let k = bucketFrom, end = starts[b + 1]; k < end; k++) {
                    const i = order[k];
                    if (i >= count) continue;
                    const s = sss[i];
                    if (s <= 0) continue;
                    if (k < starts[b] ? lock[i] <= 0.5 : (a !== top && lock[i] > 0.5)) continue;
                    ctx.rect(sxs[i] - s * 0.5, sys[i] - s * 0.5, s, s);
                }
                ctx.fillStyle = this.coreStyles[b];
                ctx.fill();
            }
        }

        // Sand sparkle: a rotating ~1% of grains catch the light for a few frames.
        const tick = this.frameCount >> 2;
        const spark = this.sparkPhase;
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
            if (((spark[i] + tick) & 127) !== 0) continue;
            const s = sss[i];
            if (s <= 0) continue;
            ctx.rect(sxs[i] - s * 0.5, sys[i] - s * 0.5, s, s);
        }
        ctx.fillStyle = this.sparkStyle;
        ctx.fill();

        ctx.globalAlpha = 1;
    }

    drawRepelField() {
        if (!this.mouseActive || this.currentStage < 1) return;

        const ctx = this.ctx;
        const r = this.repelRadius;
        const isLight = document.body.classList.contains('light-theme');
        const coreColor = isLight ? 'rgba(8,14,26,0.94)' : 'rgba(255,255,255,0.94)';
        const ringColor = isLight ? 'rgba(8,14,26,0.62)' : 'rgba(255,255,255,0.68)';
        const field = ctx.createRadialGradient(this.mouseX, this.mouseY, 0, this.mouseX, this.mouseY, r);
        field.addColorStop(0, 'rgba(255,255,255,0.05)');
        field.addColorStop(0.35, `rgba(${this.primaryColor[0]},${this.primaryColor[1]},${this.primaryColor[2]},0.08)`);
        field.addColorStop(1, 'rgba(255,255,255,0)');

        ctx.fillStyle = field;
        ctx.beginPath();
        ctx.arc(this.mouseX, this.mouseY, r, 0, Math.PI * 2);
        ctx.fill();

        // High-contrast pointer marker so cursor remains visible in light and dark themes.
        ctx.save();
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 1.8;
        ctx.shadowColor = isLight ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(this.mouseX, this.mouseY, 8, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = coreColor;
        ctx.beginPath();
        ctx.arc(this.mouseX, this.mouseY, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    draw() {
        this.drawBackground();
        this.drawWebElements();
        this.drawAmbient();
        this.drawParticles();
        this.drawRepelField();
    }

    pause() {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
        if (window.portfolioMode.mode === 'light' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            this.done = true;
            this.loaderEl.classList.add('hidden');
            document.body.classList.remove('loading-active');
            this.cleanup();
        }
    }

    resume() {
        if (!this.done) this.animate();
    }

    animate() {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
        if (this.done || !this.isVisible) return;

        if (this.loaderEl.classList.contains('hidden')) {
            this.done = true;
            this.cleanup();
            return;
        }

        this.now = performance.now();
        const rawDt = this.now - this.lastFrameTime;
        const dt = Math.min(34, Math.max(8, rawDt));
        this.lastFrameTime = this.now;

        this.update(dt);
        this.draw();
        this._notePerf(rawDt);
        this._adaptQuality(rawDt);
        this.frameCount++;

        this.rafId = requestAnimationFrame(() => this.animate());
    }

    // Adaptive particle quality: if the first ~40 frames of the show average
    // more than 20 ms, simulate/draw fewer grains (surplus grains shrink out).
    _adaptQuality(rawDt) {
        if (this.adaptRounds < 0 || !this.assetsReady || this.transitionStarted || rawDt > 100) return;
        if (this.keepCount < this.activeCount) return; // let a running retire finish first

        this.adaptFrames++;
        if (this.adaptFrames <= 4) return; // warm-up frames
        this.adaptAccum += rawDt;
        if (this.adaptFrames < 40) return;

        const avg = this.adaptAccum / (this.adaptFrames - 4);
        this.adaptFrames = 0;
        this.adaptAccum = 0;

        if (avg <= 20) {
            this.adaptRounds = -1; // fast enough: stop measuring
            return;
        }

        this.adaptRounds = this.adaptRounds >= 1 ? -1 : this.adaptRounds + 1;
        const factor = Math.max(0.6, Math.min(0.85, 16.7 / avg));
        this.qualityScale = Math.max(0.45, this.qualityScale * factor);
        const target = Math.max(Math.min(600, this.particleCount), Math.floor(this.particleCount * this.qualityScale));
        if (target < this.keepCount) {
            this.keepCount = target;
            this.retireFade = 1;
        }
    }

    // Rolling frame-cost check: consistently slow frames flip on lite mode
    // (1x resolution + thinner decoration) instead of letting the show crawl.
    _notePerf(rawDt) {
        if (this.liteMode || this.transitionStarted || rawDt > 250) return; // ignore tab-switch spikes
        this.frameCostAccum += rawDt;
        this.frameCostSamples++;
        if (this.frameCostSamples >= 40) {
            if (this.frameCostAccum / this.frameCostSamples > 27) {
                this._enableLiteMode();
            }
            this.frameCostAccum = 0;
            this.frameCostSamples = 0;
        }
    }

    _enableLiteMode() {
        this.liteMode = true;
        this.dpr = 1;
        this.canvas.width = this.width;
        this.canvas.height = this.height;
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        // Thin the decorative layers only — the name/logo particles stay intact.
        this.ambient = this.ambient.filter((_, i) => i % 2 === 0);
        this.webNodes = this.webNodes.filter((_, i) => i % 2 === 0);
        this.webSquares = this.webSquares.filter((_, i) => i % 2 === 0);
    }

    startTransition() {
        if (this.transitionStarted || this.done) return;

        this.transitionStarted = true;
        window.soundSystem?.loader?.stop?.();

        this.loaderEl.classList.add('loader-dissolving');

        window.setTimeout(() => {
            this.loaderEl.classList.add('hidden');
            document.body.classList.remove('loading-active');
            this.done = true;
            this.cleanup();
        }, this.transitionDuration);
    }

    cleanup() {
        window.soundSystem?.loader?.stop?.();

        if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }

        window.removeEventListener('resize', this.handleResize);
        document.removeEventListener('visibilitychange', this.handleVisibility);

        if (this.loaderEl) {
            this.loaderEl.removeEventListener('click', this.handleSkipClick);
        }

        if (this.canvas) {
            this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
            this.canvas.removeEventListener('pointermove', this.handlePointerMove);
            this.canvas.removeEventListener('pointerleave', this.handlePointerLeave);
            this.canvas.removeEventListener('pointercancel', this.handlePointerLeave);
        }

        if (this.loaderEl) {
            this.loaderEl.removeEventListener('pointerdown', this.handlePointerDown);
            this.loaderEl.removeEventListener('pointermove', this.handlePointerMove);
            this.loaderEl.removeEventListener('pointerleave', this.handlePointerLeave);
        }

        if (this.themeObserver) {
            this.themeObserver.disconnect();
            this.themeObserver = null;
        }

        this.ambient = [];
        this.webNodes = [];
        this.webSquares = [];
        this.targets.logo = null;
        this.targets.name = null;

        this.px = null;
        this.py = null;
        this.pz = null;
        this.vx = null;
        this.vy = null;
        this.vz = null;
        this.size = null;
        this.seedMix = null;
        this.seedPhase = null;
        this.offsetX = null;
        this.offsetY = null;
        this.offsetZ = null;
        this.startX = null;
        this.startY = null;
        this.startZ = null;
        this.push = null;
        this.spin = null;
        this.dragMul = null;
        this.springMul = null;
        this.sparkPhase = null;
        this.screenX = null;
        this.screenY = null;
        this.screenS = null;
        this.lock = null;
        this.glowLayers = { logo: null, name: null };
        this.drawOrder = null;
        this.bucketStart = null;
        this.bgCache = null;
    }

    easeLevel(value, goal, stepMul) {
        const rate = goal > value ? 0.07 : 0.16;
        return value + (goal - value) * Math.min(1, rate * stepMul);
    }

    easeInOutCubic(t) {
        return t < 0.5
            ? 4 * t * t * t
            : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }
}

window.portfolioMode.registerEffect('intro-loader', () => {
    window.loaderAnimation = new LoaderAnimation();
    return window.loaderAnimation;
});
