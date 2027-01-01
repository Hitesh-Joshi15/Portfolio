import { retargetAvatarClip } from './avatar-animation.js';
import { FooterTextFlow } from './footer-text-flow.js?v=20260909e';

class ProfessionalCharacter {
    constructor(stage) {
        this.stage = stage;
        this.canvas = stage.querySelector('canvas');
        this.status = document.getElementById('characterStatus');
        this.frame = null;
        this.state = 'idle';
        this.visible = true;
        this.ready = false;
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.actions = {};
        this.renderCount = 0;
        this.nextGreeting = 'wave';
        this.textFlow = new FooterTextFlow(stage);
        this.onMode = () => {
            this.pause();
            if (window.portfolioMode.mode !== 'light') this.textFlow.reset();
            else if (this.canRender()) this.resize();
        };
        this.onPointer = event => {
            if (!this.canRender()) return;
            if (event.target.closest('a, button, input, textarea, summary') || window.getSelection()?.toString()) return;
            const bounds = this.canvas.getBoundingClientRect();
            const target = ((event.clientX - bounds.left) / bounds.width - 0.5) * this.viewWidth;
            if (Math.abs(target - this.actor.position.x) < 0.55) this.greet();
            else this.walkTo(target);
        };
        this.onKey = event => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                this.command(event.key === 'ArrowLeft' ? 'left' : 'right');
            } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                this.greet();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                this.command('pause');
            }
        };
    }

    async init() {
        const gltf = await new THREE.GLTFLoader().loadAsync('images/avatars/formal_model.glb');
        this.model = gltf.scene;
        const boneMap = {};
        this.model.traverse(node => {
            if (node.isBone) boneMap[node.name.replace(/^mixamorig[:\.]?/i, '').toLowerCase()] = node.name;
            if (node.isMesh) {
                node.frustumCulled = false;
                node.castShadow = true;
                const materials = Array.isArray(node.material) ? node.material : [node.material];
                materials.forEach(material => {
                    if (material.map) material.map.encoding = THREE.sRGBEncoding;
                });
            }
        });
        const files = { idle: 'Idle.fbx', walk: 'walk-formal.fbx', wave: 'wave.fbx', bow: 'bow.fbx' };
        const optional = new Set(['wave', 'bow']);
        const clips = (await Promise.all(Object.entries(files).map(async ([name, file]) => {
            try {
                const motion = await new THREE.FBXLoader().loadAsync(`images/avatars/${file}`);
                const clip = retargetAvatarClip(motion.animations[0], boneMap);
                if (!clip.tracks.length) throw new Error(`No usable tracks for ${name}`);
                clip.name = name;
                return [name, clip];
            } catch (error) {
                // Greetings are extras: the character still works without them.
                if (optional.has(name)) return null;
                throw error;
            }
        }))).filter(Boolean);
        await document.fonts.ready;

        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        this.renderer.outputEncoding = THREE.sRGBEncoding;
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.scene = new THREE.Scene();
        this.camera = new THREE.OrthographicCamera(-5, 5, 1.5, -1.5, 0.1, 30);
        this.camera.position.set(0, 1.15, 7);
        this.camera.lookAt(0, 1.15, 0);
        this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a98ac, 1.15));
        const key = new THREE.DirectionalLight(0xffffff, 1.5);
        key.position.set(2, 5, 4);
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        key.shadow.camera.left = -6;
        key.shadow.camera.right = 6;
        key.shadow.camera.top = 6;
        key.shadow.camera.bottom = -6;
        this.scene.add(key);
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 10), new THREE.ShadowMaterial({ opacity: 0.14 }));
        floor.rotation.x = -Math.PI / 2;
        floor.receiveShadow = true;
        this.scene.add(floor);
        this.actor = new THREE.Group();
        const bounds = new THREE.Box3().setFromObject(this.model);
        const height = bounds.max.y - bounds.min.y;
        if (!Number.isFinite(height) || height <= 0) throw new Error('Invalid character size');
        this.model.scale.setScalar(2.25 / height);
        const fitted = new THREE.Box3().setFromObject(this.model);
        this.model.position.y -= fitted.min.y;
        this.model.position.x -= (fitted.max.x + fitted.min.x) / 2;
        this.actor.add(this.model);
        this.scene.add(this.actor);
        this.mixer = new THREE.AnimationMixer(this.model);
        clips.forEach(([name, clip]) => { this.actions[name] = this.mixer.clipAction(clip); });
        this.measureMotionBounds();
        this.mixer.addEventListener('finished', () => this.stand());
        this.ready = true;
        this.stand();
        this.stage.addEventListener('click', this.onPointer);
        this.canvas.addEventListener('keydown', this.onKey);
        window.addEventListener('portfolio:modechange', this.onMode);
        document.addEventListener('visibilitychange', this.onMode);
        this.reducedMotion.addEventListener('change', this.onMode);
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.stage);
        this.visibilityObserver = new IntersectionObserver(entries => {
            this.visible = entries[0].isIntersecting;
            if (this.visible) this.resize(); else this.pause();
        });
        this.visibilityObserver.observe(this.stage);
        this.stage.classList.add('character-ready');
        this.resize();
        return this;
    }

    measureMotionBounds() {
        this.motionBounds = {};
        const vertex = new THREE.Vector3();
        const meshes = [];
        this.model.traverse(node => { if (node.isMesh && node.geometry.attributes.position) meshes.push(node); });
        for (const [name, action] of Object.entries(this.actions)) {
            const bounds = new THREE.Box3();
            this.mixer.stopAllAction();
            action.reset().play();
            action.paused = true;
            const samples = name === 'idle' ? 1 : 16;
            for (let sample = 0; sample < samples; sample++) {
                action.time = name === 'idle' ? 0.4 : action.getClip().duration * sample / (samples - 1);
                this.mixer.update(0);
                this.scene.updateMatrixWorld(true);
                for (const mesh of meshes) {
                    mesh.skeleton?.update();
                    const positions = mesh.geometry.attributes.position;
                    for (let index = 0; index < positions.count; index++) {
                        vertex.fromBufferAttribute(positions, index);
                        if (mesh.isSkinnedMesh) mesh.boneTransform(index, vertex);
                        vertex.applyMatrix4(mesh.matrixWorld);
                        bounds.expandByPoint(vertex);
                    }
                }
            }
            this.motionBounds[name] = bounds;
        }
        const idle = this.motionBounds.idle;
        const walking = this.motionBounds.walk;
        this.travelBounds = {
            left: Math.min(idle.min.x, walking.min.z, -walking.max.z),
            right: Math.max(idle.max.x, walking.max.z, -walking.min.z)
        };
    }

    horizontalLimits(bounds = this.travelBounds) {
        const inset = 8 * this.viewWidth / this.stageWidth;
        return {
            min: -this.viewWidth / 2 - bounds.left + inset,
            max: this.viewWidth / 2 - bounds.right - inset
        };
    }

    initialPosition() {
        const sections = this.stage.querySelectorAll('.footer-section');
        if (sections.length < 3) return 0;
        const quickLinks = sections[1].getBoundingClientRect();
        const connect = sections[2].getBoundingClientRect();
        const canvasLeft = this.stage.getBoundingClientRect().left + this.canvasOffsetX;
        const gapCenter = (quickLinks.right + connect.left) / 2;
        return ((gapCenter - canvasLeft) / this.stageWidth - 0.5) * this.viewWidth;
    }

    canRender() {
        if (!this.ready || document.hidden || window.portfolioMode.mode !== 'light') return false;
        const bounds = this.stage.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.top < window.innerHeight;
    }

    resize() {
        if (!this.canRender()) return;
        const stageBounds = this.stage.getBoundingClientRect();
        const footerBounds = this.stage.closest('footer').getBoundingClientRect();
        const left = Math.max(0, footerBounds.left);
        const width = Math.min(document.documentElement.clientWidth, footerBounds.right) - left;
        const height = stageBounds.height;
        if (!width || !height) return;
        this.canvasOffsetX = left - stageBounds.left;
        this.canvas.style.left = `${this.canvasOffsetX}px`;
        this.canvas.style.width = `${width}px`;
        this.canvas.style.height = `${height}px`;
        this.stageWidth = width;
        this.stageHeight = height;
        const characterHeight = parseFloat(getComputedStyle(this.stage).getPropertyValue('--footer-character-height')) || 150;
        this.viewHeight = height * 2.25 / characterHeight;
        this.viewWidth = this.viewHeight * width / height;
        this.floorY = parseFloat(getComputedStyle(this.stage).getPropertyValue('--footer-character-floor')) || 220;
        this.camera.position.y = (this.floorY - height / 2) * this.viewHeight / height;
        this.camera.lookAt(0, this.camera.position.y, 0);
        this.camera.left = -this.viewWidth / 2;
        this.camera.right = this.viewWidth / 2;
        this.camera.top = this.viewHeight / 2;
        this.camera.bottom = -this.viewHeight / 2;
        this.camera.updateProjectionMatrix();
        const limits = this.horizontalLimits();
        this.minPositionX = limits.min;
        this.maxPositionX = limits.max;
        this.limit = Math.min(-limits.min, limits.max);
        const resting = this.motionBounds.idle;
        const positionLimits = this.state === 'idle' ? this.horizontalLimits({ left: resting.min.x, right: resting.max.x }) : limits;
        if (!this.initialPositioned) {
            this.actor.position.x = this.initialPosition();
            this.targetX = this.actor.position.x;
            this.initialPositioned = true;
        }
        this.actor.position.x = THREE.MathUtils.clamp(this.actor.position.x, positionLimits.min, positionLimits.max);
        this.targetX = THREE.MathUtils.clamp(this.targetX ?? this.actor.position.x, positionLimits.min, positionLimits.max);
        this.renderer.setSize(width, height, false);
        this.render();
    }

    render() {
        if (!this.canRender()) return;
        this.renderer.render(this.scene, this.camera);
        const scale = this.stageHeight / this.viewHeight;
        const centerX = (this.actor.position.x / this.viewWidth + 0.5) * this.stageWidth + this.canvasOffsetX;
        this.obstacle = {
            left: centerX - scale * 0.85 - 14,
            right: centerX + scale * 0.85 + 14,
            top: this.floorY - 2.4 * scale - 12,
            bottom: this.floorY + 12
        };
        this.textFlow.layout(this.obstacle);
        this.renderCount++;
    }

    greet() {
        this.play(this.nextGreeting);
        this.nextGreeting = this.nextGreeting === 'wave' ? 'bow' : 'wave';
    }

    stand() {
        this.state = 'idle';
        this.actor.rotation.y = 0;
        this.mixer.stopAllAction();
        const idle = this.actions.idle;
        idle.reset().play();
        idle.time = 0.4;
        idle.paused = true;
        this.mixer.update(0);
        this.status.textContent = '';
    }

    play(name) {
        if (!this.canRender() || !this.actions[name]) return;
        cancelAnimationFrame(this.frame);
        this.frame = null;
        this.mixer.stopAllAction();
        const action = this.actions[name];
        action.reset().setLoop(name === 'walk' ? THREE.LoopRepeat : THREE.LoopOnce, name === 'walk' ? Infinity : 1);
        action.clampWhenFinished = name !== 'walk';
        action.play();
        this.state = name;
        if (name !== 'walk') {
            this.actor.rotation.y = 0;
            const bounds = this.motionBounds[name];
            const limits = this.horizontalLimits({ left: bounds.min.x, right: bounds.max.x });
            this.actor.position.x = THREE.MathUtils.clamp(this.actor.position.x, limits.min, limits.max);
        }
        this.status.textContent = name === 'wave' ? 'Hi there!' : name === 'bow' ? 'A pleasure to meet you.' : 'Walking';
        if (this.reducedMotion.matches) {
            action.time = action.getClip().duration * 0.4;
            action.paused = true;
            this.mixer.update(0);
            this.state = 'idle';
            this.render();
            return;
        }
        this.lastTime = performance.now();
        this.frame = requestAnimationFrame(time => this.tick(time));
    }

    walkTo(position) {
        if (!this.canRender()) return;
        const limits = this.horizontalLimits();
        this.edgeDestination = position <= limits.min ? 'left' : position >= limits.max ? 'right' : null;
        this.targetX = THREE.MathUtils.clamp(position, limits.min, limits.max);
        if (Math.abs(this.targetX - this.actor.position.x) < 0.02) return;
        if (this.reducedMotion.matches) {
            this.actor.position.x = this.targetX;
            this.finishWalk();
            this.render();
            return;
        }
        this.walkStartX = this.actor.position.x;
        this.walkStartedAt = performance.now();
        this.walkDuration = Math.abs(this.targetX - this.walkStartX) / 1.4 * 1000;
        this.actor.rotation.y = this.targetX > this.actor.position.x ? Math.PI / 2 : -Math.PI / 2;
        this.play('walk');
    }

    finishWalk() {
        this.actor.position.x = this.targetX;
        this.stand();
        if (!this.edgeDestination) return;
        const bounds = this.motionBounds.idle;
        const limits = this.horizontalLimits({ left: bounds.min.x, right: bounds.max.x });
        this.actor.position.x = this.edgeDestination === 'left' ? limits.min : limits.max;
        this.targetX = this.actor.position.x;
        this.edgeDestination = null;
    }

    command(name) {
        if (name === 'left' || name === 'right') this.walkTo(this.actor.position.x + (name === 'left' ? -1.3 : 1.3));
        else if (name === 'pause') { this.pause(); this.render(); }
        else this.play(name);
    }

    tick(time) {
        this.frame = null;
        if (!this.canRender()) { this.pause(); return; }
        const delta = Math.min((time - this.lastTime) / 1000, 0.05);
        this.lastTime = time;
        if (this.state === 'walk') {
            const progress = Math.min(1, (time - this.walkStartedAt) / this.walkDuration);
            this.actor.position.x = THREE.MathUtils.lerp(this.walkStartX, this.targetX, progress);
            if (progress >= 1) this.finishWalk();
        }
        this.mixer.update(delta);
        this.render();
        if (this.state !== 'idle') this.frame = requestAnimationFrame(next => this.tick(next));
    }

    pause() {
        cancelAnimationFrame(this.frame);
        this.frame = null;
        this.edgeDestination = null;
        if (this.ready) this.stand();
    }

    dispose() {
        this.pause();
        this.textFlow.reset();
        this.ready = false;
        this.stage.removeEventListener('click', this.onPointer);
        this.canvas.removeEventListener('keydown', this.onKey);
        window.removeEventListener('portfolio:modechange', this.onMode);
        document.removeEventListener('visibilitychange', this.onMode);
        this.reducedMotion.removeEventListener('change', this.onMode);
        this.resizeObserver?.disconnect();
        this.visibilityObserver?.disconnect();
        this.mixer?.uncacheRoot(this.model);
        (this.scene || this.model)?.traverse(node => {
            node.geometry?.dispose();
            const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
            materials.forEach(material => {
                Object.values(material).forEach(value => { if (value?.isTexture) value.dispose(); });
                material.dispose();
            });
        });
        this.renderer?.dispose();
    }
}

window.createProfessionalCharacter = async stage => {
    if (window.professionalCharacter) return window.professionalCharacter;
    const character = new ProfessionalCharacter(stage);
    try {
        await character.init();
        window.professionalCharacter = character;
        return character;
    } catch (error) {
        character.dispose();
        throw error;
    }
};