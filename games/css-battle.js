// CSS Battle (CSSBattle). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 8: CSS BATTLE
// ===================================

class CSSBattle {
    static ROUND_MARKS = [25, 35, 40]; // easy, medium, hard
    static W = 240;
    static H = 180;

    constructor(hub) {
        this.hub = hub;
        this.rounds = [];        // one random target per tier
        this.roundIndex = 0;
        this.marks = [];         // locked-in marks per round
        this.matches = [];       // locked-in match % per round
        this.pendingMarks = null;  // latest graded attempt (resubmit to improve)
        this.pendingMatch = null;
        this.codeLength = 0;
        this.ended = false;      // end sound already played for this battle
        this.scoreManager = new HighScoreManager('cssBattle');
    }

    get bank() { return window.CSS_TARGETS || []; }
    get totalScore() { return this.marks.reduce((a, b) => a + b, 0); }

    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch

        this.hub.container.innerHTML = `
            <div class="css-battle-game glass-effect">
                <div class="game-header">
                    <button class="btn-back" onclick="gameHub.backToMenu()">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <h3><i class="fas fa-palette"></i> CSS Battle</h3>
                    <div class="header-actions">
                        <button class="btn-player-name" id="btnSetName" title="Set your name">
                            <i class="fas fa-user-edit"></i>
                            <span id="playerNameDisplay">${this.scoreManager.getPlayerName() || 'Set Name'}</span>
                        </button>
                        <button class="game-close" onclick="gameHub.hide()">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                </div>

                <div class="game-content">
                    <div class="game-start-screen">
                        <div class="game-icon-large">
                            <i class="fas fa-palette"></i>
                        </div>
                        <h4>CSS Battle</h4>
                        <p class="game-description">Recreate 3 targets — easy, medium, hard — pixel by pixel.</p>

                        ${highScoreHTML}

                        <button class="btn-game-start" id="startCSSBattle">
                            <i class="fas fa-play"></i>
                            <span>Start Battle</span>
                        </button>
                        <div class="game-rules">
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>3 random rounds worth 25 / 35 / 40 marks (100 total)</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Marks = round marks × your pixel-match accuracy</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Resubmit as often as you like — Next Round locks it in</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        document.getElementById('startCSSBattle').addEventListener('click', () => this._beginGame());
        document.getElementById('btnSetName').addEventListener('click', () => {
            const name = this.scoreManager.promptForName();
            document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
        });
    }

    _pickTier(tier) {
        const pool = this.bank.filter(t => t.tier === tier);
        return pool[Math.floor(Math.random() * pool.length)];
    }

    _beginGame() {
        if (this.bank.length < 3) {
            alert('Target bank failed to load — refresh the page and try again.');
            return;
        }
        this.rounds = [this._pickTier(1), this._pickTier(2), this._pickTier(3)];
        this.roundIndex = 0;
        this.marks = [];
        this.matches = [];
        this.ended = false;
        this._renderRound();
    }

    _esc(s) {
        const d = document.createElement('div');
        d.textContent = String(s);
        return d.innerHTML;
    }

    _renderRound() {
        const t = this.rounds[this.roundIndex];
        const maxMarks = CSSBattle.ROUND_MARKS[this.roundIndex];
        this.pendingMarks = null;
        this.pendingMatch = null;
        this.codeLength = 0;

        this.hub.container.innerHTML = `
            <div class="css-battle-game glass-effect">
                <div class="game-header">
                    <button class="back-btn" onclick="gameHub.showMenu()">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                    <h2><i class="fas fa-palette"></i> Round ${this.roundIndex + 1}/3 · ${this._esc(t.title)}</h2>
                    <div class="css-score">Worth: ${maxMarks} marks · Total: <span id="cssScore">${this.totalScore}</span>/100</div>
                </div>

                <div class="css-challenge">
                    <h3>${['🟢 Easy', '🟡 Medium', '🔴 Hard'][this.roundIndex]}</h3>
                    <p>${this._esc(t.brief)}</p>
                    <button class="hint-btn" onclick="gameHub.games.cssbattle.showHint()">
                        <i class="fas fa-lightbulb"></i> Hint
                    </button>
                    <div class="inline-hint" id="cssHint"></div>
                </div>

                <div class="css-workspace">
                    <div class="css-editor">
                        <h4>Your CSS (style the provided &lt;div class="box"&gt;):</h4>
                        <div class="cb-editor">
                            <div class="cb-gutter" id="cbGutter" aria-hidden="true">1</div>
                            <textarea id="cssCode" class="css-code-input" spellcheck="false" wrap="off" placeholder=".box {
    position: absolute;
    left: 80px; top: 50px;
    width: 80px; height: 80px;
    background: #e53935;
}"></textarea>
                        </div>
                        <div class="css-controls">
                            <span>Characters: <span id="cssLength">0</span></span>
                            <button class="update-btn" onclick="gameHub.games.cssbattle.updatePreview()">
                                <i class="fas fa-sync"></i> Preview
                            </button>
                            <button class="submit-btn" onclick="gameHub.games.cssbattle.submitSolution()">
                                <i class="fas fa-check"></i> Submit for Grading
                            </button>
                        </div>
                    </div>

                    <div class="css-previews">
                        <div class="preview-panel">
                            <h4>Target (240×180):</h4>
                            <div class="preview-box target-preview"><img class="css-stage" id="targetStage" alt="target"></div>
                        </div>
                        <div class="preview-panel">
                            <h4>Your Result: <span class="cb-match-badge" id="cbMatchBadge" title="Last graded match" hidden></span></h4>
                            <div class="preview-box your-preview"><img class="css-stage" id="yourStage" alt="your result"></div>
                        </div>
                    </div>
                </div>

                <div id="cssFeedback" class="css-feedback"></div>
            </div>
        `;

        this._renderStage(document.getElementById('targetStage'), t.html);
        this._renderStage(document.getElementById('yourStage'), '');

        const codeInput = document.getElementById('cssCode');
        codeInput.addEventListener('input', () => {
            this.codeLength = codeInput.value.length;
            document.getElementById('cssLength').textContent = this.codeLength;
        });
        codeInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                this.updatePreview();
            }
        });
        // Editor line-number gutter (display only).
        const gutter = document.getElementById('cbGutter');
        const paintGutter = () => {
            const lines = codeInput.value.split('\n').length;
            if (+gutter.dataset.lines === lines) return;
            gutter.dataset.lines = lines;
            gutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
        };
        codeInput.addEventListener('input', paintGutter);
        codeInput.addEventListener('scroll', () => { gutter.scrollTop = codeInput.scrollTop; });
        paintGutter();
        codeInput.focus();
    }

    // Both panes render through the same SVG rasterizer, so the preview IS the grader's view.
    _stageUrl(userCssOrHtml, isUserCss) {
        const inner = isUserCss
            ? `<style>${userCssOrHtml}</style><div class="box"></div>`
            : userCssOrHtml;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CSSBattle.W}" height="${CSSBattle.H}">` +
            `<foreignObject width="100%" height="100%">` +
            `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${CSSBattle.W}px;height:${CSSBattle.H}px;background:#ffffff;position:relative;overflow:hidden;margin:0">${inner}</div>` +
            `</foreignObject></svg>`;
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    _renderStage(imgEl, html) {
        if (imgEl) imgEl.src = this._stageUrl(html, false);
    }

    updatePreview() {
        const css = document.getElementById('cssCode').value;
        const img = document.getElementById('yourStage');
        if (img) img.src = this._stageUrl(css, true);
    }

    async _rasterize(url) {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = () => reject(new Error('render failed'));
            img.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = CSSBattle.W;
        canvas.height = CSSBattle.H;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, CSSBattle.W, CSSBattle.H);
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, CSSBattle.W, CSSBattle.H).data;
    }

    // Ink-based compare: mismatches over the union of painted areas, normalized
    // by the target's painted area. Blank canvas = 0, perfect copy = 1.
    _gradePixels(t, u) {
        let targetInk = 0, mismatch = 0;
        for (let i = 0; i < t.length; i += 4) {
            const tInk = t[i] < 246 || t[i + 1] < 246 || t[i + 2] < 246;
            const uInk = u[i] < 246 || u[i + 1] < 246 || u[i + 2] < 246;
            if (tInk) targetInk++;
            if (tInk || uInk) {
                const diff = Math.abs(t[i] - u[i]) + Math.abs(t[i + 1] - u[i + 1]) + Math.abs(t[i + 2] - u[i + 2]);
                if (diff > 60) mismatch++;
            }
        }
        if (!targetInk) return 1;
        return Math.max(0, 1 - mismatch / targetInk);
    }

    async submitSolution() {
        const t = this.rounds[this.roundIndex];
        const maxMarks = CSSBattle.ROUND_MARKS[this.roundIndex];
        const feedback = document.getElementById('cssFeedback');
        const css = document.getElementById('cssCode').value;

        this.updatePreview(); // grade exactly what the player sees
        feedback.className = 'css-feedback hint';
        feedback.innerHTML = '<div class="hint"><i class="fas fa-spinner fa-spin"></i> Comparing pixels…</div>';

        try {
            const [targetData, userData] = await Promise.all([
                this._rasterize(this._stageUrl(t.html, false)),
                this._rasterize(this._stageUrl(css, true))
            ]);
            const match = this._gradePixels(targetData, userData);
            this.pendingMatch = Math.round(match * 1000) / 10; // one decimal
            this.pendingMarks = Math.round(maxMarks * match);
            const badge = document.getElementById('cbMatchBadge');
            if (badge) {
                badge.textContent = `${this.pendingMatch}%`;
                badge.hidden = false;
            }

            const good = match >= 0.9;
            feedback.className = `css-feedback ${good ? 'success' : 'hint'}`;
            feedback.innerHTML = `
                <div class="${good ? 'success' : 'hint'}">
                    <i class="fas fa-${good ? 'check-circle' : 'crosshairs'}"></i>
                    Pixel match: <strong class="cb-match-pct">${this.pendingMatch}%</strong> → <strong>${this.pendingMarks}/${maxMarks}</strong> marks
                    <div>Tweak and resubmit to improve, or lock it in.</div>
                    <button class="btn btn-primary" style="margin-top:0.6rem" onclick="gameHub.games.cssbattle.nextRound()">
                        ${this.roundIndex < 2 ? 'Lock In & Next Round' : 'Lock In & Finish'} <i class="fas fa-arrow-right"></i>
                    </button>
                </div>
            `;
            if (this.hub.currentGame === this) GameKit.sfx(good ? 'correct' : 'select'); // under 90% is a score, not a miss
        } catch (err) {
            feedback.className = 'css-feedback hint';
            feedback.innerHTML = `
                <div class="hint">
                    <i class="fas fa-triangle-exclamation"></i> Couldn't rasterize your CSS for grading (${this._esc(err.message)}).
                    Check the syntax and try again.
                </div>
            `;
            if (this.hub.currentGame === this) GameKit.sfx('wrong');
        }
    }

    nextRound() {
        if (this.pendingMarks === null) return;
        this.marks.push(this.pendingMarks);
        this.matches.push(this.pendingMatch);
        if (this.roundIndex < 2) {
            this.roundIndex++;
            this._renderRound();
        } else {
            this.showVictory();
        }
    }

    showHint() {
        const t = this.rounds[this.roundIndex];
        const el = document.getElementById('cssHint');
        if (el) el.innerHTML = `<i class="fas fa-lightbulb"></i> ${this._esc(t.hint)}`;
    }

    showVictory() {
        const total = this.totalScore;
        if (!this.ended) { // one end sound per battle
            this.ended = true;
            this.hub.endSound(total > 0);
        }
        const isNewRecord = this.scoreManager.saveLocalHighScore(total);

        this.scoreManager.submitGlobalScore(total)
            .then(success => {
                if (success) {
                    console.log('✅ Score submitted to global leaderboard');
                }
            })
            .catch(err => {
                console.warn('⚠️ Failed to submit score:', err);
            });

        this.hub.container.innerHTML = `
            <div class="game-over glass-effect">
                ${isNewRecord ? `
                    <div class="new-record-banner">
                        <i class="fas fa-trophy"></i>
                        <span>NEW PERSONAL RECORD!</span>
                        <i class="fas fa-star"></i>
                    </div>
                ` : ''}
                <h2><i class="fas fa-trophy"></i> Battle Complete!</h2>
                <div class="final-score">
                    <div class="score-value">${total}</div>
                    <div class="score-label">out of 100</div>
                    <div class="score-breakdown">
                        ${this.rounds.map((r, i) => `
                            <div>${['🟢', '🟡', '🔴'][i]} ${this._esc(r.title)}: ${this.matches[i]}% match → ${this.marks[i]}/${CSSBattle.ROUND_MARKS[i]}</div>
                        `).join('')}
                    </div>
                    <div>${this.getCSSRating(total)}</div>
                </div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.cssbattle.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                    <button class="btn btn-primary play-again-btn" onclick="gameHub.games.cssbattle._beginGame()">
                        <span>Play Again</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
    }

    getCSSRating(score) {
        if (score >= 90) return '🏆 Pixel-Perfect Artist!';
        if (score >= 70) return '⚡ Layout Surgeon!';
        if (score >= 45) return '👍 Style Apprentice!';
        return '💪 Keep Painting!';
    }

    cleanup() {
        this.pendingMarks = null; // stale grades must not carry into a new session
    }
}

// Battle-arena look: charcoal editor with a line gutter, framed target/output stages, amber accents.
(() => {
    const S = '#typingGame[data-game="cssbattle"]';
    const mono = "ui-monospace, Consolas, 'Courier New', monospace";
    const solid = 'background: linear-gradient(180deg, #ffc233, #ff9d1a); color: #1b1408; border: 0; box-shadow: 0 2px 0 #b35f00;';
    const outline = 'background: transparent; color: var(--cb-amber); border: 1px solid rgba(255, 179, 0, 0.6);';
    window.GameKit.style('cssbattle-theme', `
        ${S} { background: radial-gradient(120% 80% at 50% 0%, #2a2314 0%, #121317 55%); }
        body.light-theme ${S} { background: linear-gradient(180deg, #eceef2, #dcdfe6); }
        ${S} .css-battle-game, ${S} .game-over {
            --cb-bg: #1e1f26; --cb-panel: #262832; --cb-deep: #15161b; --cb-line: #3a3c48;
            --cb-text: #ececf1; --cb-muted: #b4b7c3; --cb-amber: #ffb300; --cb-orange: #ff8c1a;
            width: 100%; max-width: 1180px; margin: 1rem auto; padding: 1.25rem;
            background: var(--cb-bg); color: var(--cb-text); border: 1px solid var(--cb-line); border-radius: 14px;
            box-shadow: inset 0 3px 0 var(--cb-amber), 0 20px 50px rgba(0, 0, 0, 0.45);
            backdrop-filter: none; -webkit-backdrop-filter: none;
        }
        body.light-theme ${S} .css-battle-game, body.light-theme ${S} .game-over { box-shadow: inset 0 3px 0 var(--cb-amber), 0 16px 40px rgba(20, 22, 30, 0.3); }
        ${S} .game-over { max-width: 640px; padding: 2rem 1.5rem; text-align: center; }
        ${S} button:focus-visible, ${S} .cb-editor:focus-within { outline: 2px solid var(--cb-amber); outline-offset: 2px; }
        ${S} .cb-editor:focus-within { outline-offset: -2px; }
        ${S} .game-header { flex-wrap: wrap; gap: 0.75rem; margin-bottom: 1rem; padding-bottom: 0.85rem; border-bottom: 1px solid var(--cb-line); }
        ${S} .game-header h2, ${S} .game-header h3 {
            flex: 1 1 240px; min-width: 0; margin: 0; color: var(--cb-text);
            font: 700 clamp(1.05rem, 2.6vw, 1.4rem)/1.25 'Rajdhani', system-ui, sans-serif; letter-spacing: 0.3px;
        }
        ${S} .game-header h2 i, ${S} .game-header h3 i { color: var(--cb-amber); }
        ${S} .back-btn, ${S} .btn-back, ${S} .game-close, ${S} .btn-player-name {
            display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; min-width: 40px; min-height: 40px; padding: 0 0.9rem;
            background: var(--cb-panel); color: var(--cb-text); border: 1px solid var(--cb-line); border-radius: 8px;
            font: 600 0.95rem/1 'Rajdhani', system-ui, sans-serif; transform: none;
        }
        ${S} .btn-back, ${S} .game-close { width: 40px; padding: 0; }
        ${S} .back-btn:hover, ${S} .btn-back:hover, ${S} .game-close:hover, ${S} .btn-player-name:hover {
            background: #2d2f3a; color: var(--cb-amber); border-color: var(--cb-amber); transform: none;
        }
        ${S} .btn-player-name i { color: var(--cb-amber); }
        ${S} .css-score {
            padding: 0.45rem 0.85rem; border-radius: 999px; background: var(--cb-deep); border: 1px solid rgba(255, 179, 0, 0.45);
            color: var(--cb-amber); font: 0.95rem/1.2 'Share Tech Mono', ${mono};
        }
        ${S} #cssScore { color: #fff; font-weight: 700; }
        ${S} .css-challenge {
            display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; margin: 0 0 1rem; padding: 0.85rem 1rem;
            background: var(--cb-panel); border: 1px solid var(--cb-line); border-left: 4px solid var(--cb-amber); border-radius: 10px;
        }
        ${S} .css-challenge h3 {
            margin: 0; color: var(--cb-amber); font: 700 0.95rem/1.2 'Orbitron', 'Rajdhani', sans-serif; letter-spacing: 1px; text-transform: uppercase;
        }
        ${S} .css-challenge p { flex: 1 1 260px; margin: 0; color: var(--cb-text); }
        ${S} .hint-btn, ${S} .hint-btn:hover {
            min-height: 40px; padding: 0 0.9rem; border-radius: 8px; font-weight: 600; transform: none; ${outline}
        }
        ${S} .hint-btn:hover, ${S} .update-btn:hover, ${S} .btn-view-leaderboard:hover, ${S} .game-over .btn-secondary:hover { background: rgba(255, 179, 0, 0.12); }
        ${S} .inline-hint { flex-basis: 100%; margin: 0; padding: 0.5rem 0.75rem; background: var(--cb-deep); border-radius: 6px; color: #ffd27a; font-size: 0.9rem; }
        ${S} .css-workspace { display: grid; grid-template-columns: minmax(280px, 0.8fr) minmax(0, 1.6fr); gap: 1rem; align-items: start; margin-bottom: 1rem; }
        ${S} .css-editor { gap: 0; overflow: hidden; background: var(--cb-deep); border: 1px solid var(--cb-line); border-radius: 10px; }
        ${S} .css-editor h4 {
            display: flex; align-items: center; gap: 0.5rem; margin: 0; padding: 0.55rem 0.9rem;
            background: #202129; border-bottom: 1px solid var(--cb-line); color: var(--cb-muted); font: 600 0.8rem/1.3 ${mono};
        }
        ${S} .css-editor h4::before { content: ''; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--cb-amber); box-shadow: 13px 0 0 var(--cb-orange); margin-right: 13px; }
        ${S} .cb-editor { display: flex; align-items: stretch; }
        ${S} .cb-gutter, ${S} .css-code-input { font: 0.95rem/1.6 ${mono}; tab-size: 4; }
        ${S} .cb-gutter {
            flex: none; min-width: 3.2em; padding: 12px 10px 40px 8px; overflow: hidden; white-space: pre; text-align: right;
            background: #191a20; border-right: 1px solid #2c2e38; color: #8a8d99; user-select: none; -webkit-user-select: none;
        }
        ${S} .css-code-input, ${S} .css-code-input:focus {
            flex: 1; min-width: 0; height: 300px; margin: 0; padding: 12px; overflow: auto; white-space: pre; resize: vertical;
            background: var(--cb-deep); color: #f1f1f4; caret-color: var(--cb-amber); border: 0; border-radius: 0; box-shadow: none; outline: none;
        }
        ${S} .css-code-input::placeholder { color: #8a8d99; }
        ${S} .css-code-input::selection { background: rgba(255, 179, 0, 0.35); }
        ${S} .css-controls { flex-wrap: wrap; gap: 0.5rem; padding: 0.6rem 0.75rem; background: #202129; border-top: 1px solid var(--cb-line); }
        ${S} .css-controls > span { flex: 1 1 auto; color: var(--cb-muted); font: 0.85rem/1.2 'Share Tech Mono', ${mono}; }
        ${S} #cssLength { color: var(--cb-amber); }
        ${S} .update-btn, ${S} .submit-btn {
            min-height: 40px; padding: 0 1rem; border-radius: 8px; transform: none;
            font: 700 0.9rem/1 'Rajdhani', system-ui, sans-serif; letter-spacing: 0.5px; text-transform: uppercase;
        }
        ${S} .update-btn { ${outline} }
        ${S} .update-btn:hover { transform: none; }
        ${S} .submit-btn, ${S} .submit-btn:hover { ${solid} transform: none; }
        ${S} .submit-btn:hover, ${S} .btn-game-start:hover, ${S} .css-feedback .btn-primary:hover, ${S} .game-over .btn-primary:hover { filter: brightness(1.08); }
        ${S} .css-previews { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
        ${S} .preview-panel { min-width: 0; padding: 0.7rem; background: var(--cb-panel); border: 1px solid var(--cb-line); border-radius: 10px; }
        ${S} .preview-panel h4 {
            display: flex; align-items: center; gap: 0.5rem; min-height: 1.6rem; margin: 0 0 0.6rem; color: var(--cb-muted);
            font: 700 0.75rem/1.3 'Orbitron', 'Rajdhani', sans-serif; letter-spacing: 1.2px; text-transform: uppercase;
        }
        ${S} .preview-panel h4::before { content: ''; flex: none; width: 10px; height: 10px; border-radius: 2px; background: var(--cb-amber); }
        ${S} .preview-panel + .preview-panel h4::before { border-radius: 50%; background: var(--cb-orange); }
        ${S} .preview-box {
            width: 100%; height: auto; aspect-ratio: 4 / 3; padding: 0; overflow: hidden;
            background: #fff; border: 0; border-radius: 3px; box-shadow: 0 0 0 4px var(--cb-deep), 0 0 0 5px rgba(255, 179, 0, 0.7);
        }
        ${S} .your-preview { box-shadow: 0 0 0 4px var(--cb-deep), 0 0 0 5px rgba(255, 140, 26, 0.7); }
        ${S} .preview-box img.css-stage { width: 100%; height: 100%; margin: 0; border-radius: 0; image-rendering: auto; }
        ${S} .cb-match-badge {
            margin-left: auto; padding: 0.2rem 0.55rem; border-radius: 999px; background: var(--cb-amber); color: #1b1408;
            font: 700 0.85rem/1.2 'Share Tech Mono', ${mono}; letter-spacing: 0;
        }
        ${S} .cb-match-badge[hidden], ${S} .css-feedback:empty { display: none; }
        ${S} .css-feedback { margin: 0; padding: 0; border: 0; background: none; color: var(--cb-text); text-align: left; font-size: 1rem; }
        ${S} .css-feedback.success, ${S} .css-feedback.hint {
            padding: 1rem 1.15rem; background: var(--cb-panel); color: var(--cb-text);
            border: 1px solid var(--cb-line); border-left: 4px solid var(--cb-amber); border-radius: 10px;
        }
        ${S} .css-feedback.success { border-left-color: #7ee787; }
        ${S} .css-feedback .hint, ${S} .css-feedback .success, ${S} .css-feedback div { color: var(--cb-text); }
        ${S} .css-feedback i { margin-right: 0.35rem; color: var(--cb-amber); }
        ${S} .css-feedback.success > div > i { color: #7ee787; }
        ${S} .css-feedback strong { color: #fff; }
        ${S} .css-feedback .cb-match-pct {
            display: inline-block; margin: 0 0.15rem; vertical-align: middle; color: var(--cb-amber);
            font: 900 clamp(2rem, 6vw, 3rem)/1 'Orbitron', 'Rajdhani', sans-serif; text-shadow: 0 0 18px rgba(255, 179, 0, 0.35);
        }
        ${S} .css-feedback .btn-primary, ${S} .game-over .btn-primary { ${solid} }
        ${S} .css-feedback .btn-primary { display: inline-flex; min-height: 42px; padding: 0 1.2rem; border-radius: 8px; }
        ${S} .css-feedback .btn-primary i { margin: 0 0 0 0.35rem; color: #1b1408; }
        ${S} .css-feedback .btn-primary:hover, ${S} .game-over .btn-primary:hover { transform: none; }
        ${S} .submit-btn:active, ${S} .css-feedback .btn-primary:active { transform: translateY(1px); box-shadow: 0 1px 0 #b35f00; }
        ${S} .game-start-screen { padding: 1.5rem 0.5rem 1rem; }
        ${S} .game-icon-large { color: var(--cb-amber); text-shadow: 0 0 24px rgba(255, 179, 0, 0.35); }
        ${S} .game-start-screen h4 { color: #fff; font-family: 'Orbitron', 'Rajdhani', sans-serif; letter-spacing: 2px; text-transform: uppercase; }
        ${S} .game-description { color: var(--cb-muted); }
        ${S} .highscore-preview { background: var(--cb-deep); border: 1px solid var(--cb-line); border-radius: 12px; }
        ${S} .score-preview-item { background: var(--cb-panel); border: 1px solid var(--cb-line); color: var(--cb-text); }
        ${S} .score-preview-item.personal .score-preview-icon, ${S} .score-preview-item.personal .score-preview-value { color: var(--cb-amber); }
        ${S} .score-preview-item.global .score-preview-icon, ${S} .score-preview-item.global .score-preview-value { color: var(--cb-orange); }
        ${S} .score-preview-label, ${S} .score-preview-name, ${S} .score-preview-empty, ${S} .score-preview-empty p { color: var(--cb-muted); opacity: 1; }
        ${S} .score-preview-label { font-weight: 700; }
        ${S} .score-preview-empty p { color: var(--cb-text); font-weight: 600; font-size: 0.95rem; }
        ${S} .score-preview-empty i { color: var(--cb-amber); opacity: 0.85; }
        ${S} .btn-view-leaderboard, ${S} .btn-view-leaderboard:hover { min-height: 42px; border-radius: 8px; box-shadow: none; transform: none; ${outline} }
        ${S} .btn-view-leaderboard:hover { background: rgba(255, 179, 0, 0.12); }
        ${S} .btn-game-start, ${S} .btn-game-start:hover {
            min-height: 48px; border-radius: 10px; font-family: 'Orbitron', 'Rajdhani', sans-serif; font-weight: 700; letter-spacing: 1px; transform: none;
            ${solid} box-shadow: 0 3px 0 #b35f00, 0 8px 24px rgba(255, 157, 26, 0.25);
        }
        ${S} .rule-item { color: var(--cb-text); }
        ${S} .rule-item i { color: var(--cb-amber); }
        ${S} .new-record-banner { color: #1b1408; border-radius: 10px; }
        ${S} .game-over > h2 { margin: 0 0 0.5rem; color: #fff; font: 700 clamp(1.3rem, 4vw, 1.7rem)/1.2 'Orbitron', 'Rajdhani', sans-serif; letter-spacing: 1px; }
        ${S} .game-over > h2 i { color: var(--cb-amber); }
        ${S} .final-score { margin: 1.25rem 0; color: var(--cb-text); }
        ${S} .score-value { color: var(--cb-amber); font: 900 clamp(3rem, 12vw, 4.5rem)/1.1 'Orbitron', 'Rajdhani', sans-serif; text-shadow: 0 0 24px rgba(255, 179, 0, 0.35); }
        ${S} .score-label { color: var(--cb-muted); letter-spacing: 2px; }
        ${S} .score-breakdown {
            max-width: 460px; margin: 1rem auto; padding: 0.75rem 1rem; text-align: left; color: var(--cb-text);
            background: var(--cb-deep); border: 1px solid var(--cb-line); border-radius: 8px; font: 0.9rem/1.7 'Share Tech Mono', ${mono};
        }
        ${S} .game-over .btn { min-height: 44px; padding: 0 1.2rem; border-radius: 8px; }
        ${S} .game-over .btn-secondary { ${outline} }
        ${S} .game-over .btn-secondary:hover { box-shadow: none; }
        @media (max-width: 1000px) {
            ${S} .css-workspace { grid-template-columns: 1fr; }
        }
        @media (max-width: 560px) {
            ${S} .css-battle-game, ${S} .game-over { margin: 0.25rem auto; padding: 0.8rem; border-radius: 10px; }
            ${S} .css-previews { grid-template-columns: 1fr; }
            ${S} .css-code-input, ${S} .css-code-input:focus { height: 220px; }
            ${S} .css-score { font-size: 0.85rem; }
        }
        @media (prefers-reduced-motion: reduce) {
            ${S} .game-icon-large, ${S} .new-record-banner, ${S} .new-record-banner i { animation: none; }
        }
    `);
})();

window.CSSBattle = CSSBattle;
window.GameKit.register('cssbattle', CSSBattle);
