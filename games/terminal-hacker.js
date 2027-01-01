// Terminal Hacker (TerminalHacker). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 6: TERMINAL HACKER
// ===================================

class TerminalHacker {
    constructor(hub) {
        this.hub = hub;
        this.mode = null;          // 'tutorial' | 'hacker'
        this.task = null;          // active task from the banks
        this.currentPath = '/';
        this.commandsUsed = 0;     // scoring commands only (help/hint excluded)
        this.hintsUsed = 0;
        this.done = false;
        this.ended = false;        // end sound plays once per run
        this.scoreManager = new HighScoreManager('terminalHacker');
    }

    get tutorials() { return window.TERMINAL_TUTORIALS || []; }
    get missions() { return window.TERMINAL_MISSIONS || []; }

    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch

        this.hub.container.innerHTML = `
            <div class="terminal-game glass-effect">
                <div class="game-header">
                    <button class="btn-back" onclick="gameHub.backToMenu()">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <h3><i class="fas fa-terminal"></i> Terminal Hacker</h3>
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
                            <i class="fas fa-terminal"></i>
                        </div>
                        <h4>Terminal Hacker</h4>
                        <p class="game-description">Learn the terminal, then hack like you mean it.</p>

                        ${highScoreHTML}

                        <div class="game-mode-selector">
                            <h5>Select Mode:</h5>
                            <div class="mode-buttons">
                                <button class="mode-btn" id="terminalTutorialBtn">
                                    <i class="fas fa-graduation-cap"></i>
                                    <span>Tutorial</span>
                                    <small>One random lesson · learn the commands · unscored</small>
                                </button>
                                <button class="mode-btn" id="terminalHackerBtn">
                                    <i class="fas fa-user-secret"></i>
                                    <span>Hacker Mission</span>
                                    <small>One random mission · fewer commands = higher score</small>
                                </button>
                            </div>
                        </div>

                        <div class="game-rules">
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Mission score starts at 100: beat it in par commands to keep it all</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Every command over par costs 8 points, every hint costs 15</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Smart tools (find, grep -r, absolute paths) are how you hit par</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        document.getElementById('terminalTutorialBtn').addEventListener('click', () => this.startRound('tutorial'));
        document.getElementById('terminalHackerBtn').addEventListener('click', () => this.startRound('hacker'));
        document.getElementById('btnSetName').addEventListener('click', () => {
            const name = this.scoreManager.promptForName();
            document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
        });
    }

    startRound(mode) {
        const bank = mode === 'tutorial' ? this.tutorials : this.missions;
        if (!bank.length) {
            alert('Task bank failed to load — refresh the page and try again.');
            return;
        }
        this.mode = mode;
        this.task = bank[Math.floor(Math.random() * bank.length)];
        this.currentPath = this.task.startPath || '/';
        this.commandsUsed = 0;
        this.hintsUsed = 0;
        this.done = false;
        this.ended = false;
        this.renderTerminal();
    }

    renderTerminal() {
        const t = this.task;
        const isHacker = this.mode === 'hacker';
        this.hub.container.innerHTML = `
            <div class="terminal-game glass-effect">
                <div class="terminal-header">
                    <button class="back-btn" onclick="gameHub.games.terminal.start()">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                    <h2><i class="fas fa-${isHacker ? 'user-secret' : 'graduation-cap'}"></i> ${t.title}</h2>
                    <div class="terminal-score">${isHacker
                        ? `Par: ${t.par} · Used: <span id="terminalUsed">0</span>`
                        : `Practice · Used: <span id="terminalUsed">0</span>`}</div>
                </div>

                <div class="terminal-objective">
                    <i class="fas fa-bullseye"></i> ${t.objective}
                    <button class="hint-btn" onclick="gameHub.games.terminal.giveHint()">
                        <i class="fas fa-lightbulb"></i> Hint${isHacker ? ' (-15)' : ''}
                    </button>
                    <div class="inline-hint" id="terminalHint"></div>
                </div>

                <div class="terminal-window">
                    <div class="terminal-output" id="terminalOutput">
                        <div class="terminal-line">Terminal Hacker v2.0 — ${isHacker ? 'MISSION MODE' : 'TUTORIAL MODE'}</div>
                        ${t.lesson ? `<div class="terminal-line">📘 ${t.lesson}</div>` : ''}
                        <div class="terminal-line">Type 'help' for your toolkit. help/hint are free${isHacker ? '; everything else counts' : ''}.</div>
                        <div class="terminal-line"></div>
                    </div>

                    <div class="terminal-input-line">
                        <span class="terminal-prompt" id="terminalPrompt">user@target:${this.currentPath}$</span>
                        <input type="text" class="terminal-input" id="terminalInput" autocomplete="off" spellcheck="false" placeholder=" " aria-label="Terminal command" autofocus>
                    </div>
                </div>

                <div class="terminal-commands">
                    <span>Toolkit:</span>
                    ${t.allowedCommands.filter(c => c !== 'help').map(c =>
                        `<button onclick="gameHub.games.terminal.prefill('${c}')">${c}</button>`).join('')}
                </div>
            </div>
        `;

        const input = document.getElementById('terminalInput');
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                const command = input.value.trim();
                if (command) {
                    this.executeCommand(command);
                    input.value = '';
                }
            }
        });
        input.focus();
    }

    prefill(cmd) {
        const input = document.getElementById('terminalInput');
        if (!input) return;
        input.value = cmd + ' ';
        input.focus();
    }

    // ---- virtual filesystem helpers ----
    _resolve(arg) {
        if (!arg || arg === '/') return '/';
        let path = arg.startsWith('/') ? arg : (this.currentPath === '/' ? '/' + arg : this.currentPath + '/' + arg);
        const parts = [];
        for (const seg of path.split('/')) {
            if (!seg || seg === '.') continue;
            if (seg === '..') parts.pop();
            else parts.push(seg);
        }
        return '/' + parts.join('/');
    }

    _isDir(path) { return Object.prototype.hasOwnProperty.call(this.task.tree, path); }
    _isFile(path) { return Object.prototype.hasOwnProperty.call(this.task.contents, path); }

    _print(text, cls = '') {
        const output = document.getElementById('terminalOutput');
        if (!output) return;
        const line = document.createElement('div');
        line.className = `terminal-line ${cls}`;
        line.style.whiteSpace = 'pre-wrap';
        line.textContent = text;
        output.appendChild(line);
        output.scrollTop = output.scrollHeight;
    }

    executeCommand(command) {
        if (this.done) return;
        GameKit.sfx('key');
        const t = this.task;
        const output = document.getElementById('terminalOutput');

        const commandLine = document.createElement('div');
        commandLine.className = 'terminal-line command';
        commandLine.innerHTML = `<span class="terminal-prompt">user@target:${this.currentPath}$</span> `;
        commandLine.appendChild(document.createTextNode(command));
        output.appendChild(commandLine);
        output.scrollTop = output.scrollHeight;

        const parts = command.split(/\s+/);
        const cmd = parts[0].toLowerCase();
        const args = parts.slice(1);

        if (cmd === 'help') {
            this._print(`Toolkit: ${t.allowedCommands.join(', ')}\nhelp and hint are free.`);
            return;
        }
        if (cmd === 'hint') {
            this.giveHint();
            return;
        }
        if (!t.allowedCommands.includes(cmd)) {
            this._print(`bash: ${cmd}: command not found (toolkit: ${t.allowedCommands.join(', ')})`);
            GameKit.sfx('wrong');
            this.commandsUsed++; // typos and wrong tools cost moves too
            this._updateUsed();
            return;
        }

        this.commandsUsed++;
        this._updateUsed();

        switch (cmd) {
            case 'pwd':
                this._print(this.currentPath);
                break;

            case 'ls': {
                const showHidden = args.includes('-a');
                const target = args.find(a => !a.startsWith('-'));
                const dir = target ? this._resolve(target) : this.currentPath;
                if (!this._isDir(dir)) { this._print(`ls: ${target}: no such directory`); break; }
                const entries = this.task.tree[dir] || [];
                const visible = showHidden ? entries : entries.filter(f => !f.startsWith('.'));
                this._print(visible.length ? visible.join('  ') : '(empty)');
                break;
            }

            case 'cd': {
                const dest = args.length ? this._resolve(args[0]) : '/';
                if (this._isDir(dest)) {
                    this.currentPath = dest;
                    const promptEl = document.getElementById('terminalPrompt');
                    if (promptEl) promptEl.textContent = `user@target:${this.currentPath}$`;
                } else {
                    this._print(`cd: ${args[0] || '/'}: no such directory`);
                }
                break;
            }

            case 'cat': {
                if (!args.length) { this._print('cat: missing file operand'); break; }
                const file = this._resolve(args[0]);
                if (this._isFile(file)) {
                    this._print(this.task.contents[file]);
                    if (file === t.target) this._complete();
                } else if (this._isDir(file)) {
                    this._print(`cat: ${args[0]}: is a directory`);
                } else {
                    this._print(`cat: ${args[0]}: no such file`);
                }
                break;
            }

            case 'find': {
                const needle = args.find(a => !a.startsWith('-'));
                if (!needle) { this._print('usage: find <name>'); break; }
                const hits = [];
                for (const [dir, entries] of Object.entries(this.task.tree)) {
                    for (const entry of entries) {
                        if (entry.toLowerCase().includes(needle.toLowerCase())) {
                            hits.push(dir === '/' ? '/' + entry : `${dir}/${entry}`);
                        }
                    }
                }
                this._print(hits.length ? hits.join('\n') : `find: no matches for '${needle}'`);
                break;
            }

            case 'grep': {
                const recursive = args.includes('-r');
                const rest = args.filter(a => !a.startsWith('-'));
                const pattern = rest[0];
                if (!pattern) { this._print('usage: grep <pattern> <file>  |  grep -r <pattern>'); break; }
                if (recursive) {
                    const hits = [];
                    for (const [file, text] of Object.entries(this.task.contents)) {
                        text.split('\n').forEach(line => {
                            if (line.toLowerCase().includes(pattern.toLowerCase())) hits.push(`${file}: ${line.trim()}`);
                        });
                    }
                    this._print(hits.length ? hits.join('\n') : `grep: no matches for '${pattern}'`);
                } else {
                    if (!rest[1]) { this._print('usage: grep <pattern> <file>  |  grep -r <pattern>'); break; }
                    const file = this._resolve(rest[1]);
                    if (!this._isFile(file)) { this._print(`grep: ${rest[1]}: no such file`); break; }
                    const hits = this.task.contents[file].split('\n')
                        .filter(line => line.toLowerCase().includes(pattern.toLowerCase()));
                    this._print(hits.length ? hits.join('\n') : `grep: no matches in ${rest[1]}`);
                }
                break;
            }
        }
    }

    giveHint() {
        if (this.done) return;
        if (this.mode === 'hacker') this.hintsUsed++;
        const el = document.getElementById('terminalHint');
        if (el) el.textContent = `💡 ${this.task.hint}`;
    }

    _updateUsed() {
        const el = document.getElementById('terminalUsed');
        if (el) el.textContent = this.commandsUsed;
    }

    // Score = 100 − 8/extra command over par − 15/hint, floor 10 (finishing still pays).
    _calcScore() {
        const over = Math.max(0, this.commandsUsed - this.task.par);
        return Math.max(10, 100 - over * 8 - this.hintsUsed * 15);
    }

    _complete() {
        this.done = true;
        if (!this.ended) {
            this.ended = true;
            this.hub.endSound(true); // both tutorial and mission runs only end by reaching the target
        }
        this._print('🎉 TARGET ACQUIRED — objective complete!');
        setTimeout(() => (this.mode === 'hacker' ? this._showMissionResult() : this._showTutorialResult()), 1200);
    }

    _showTutorialResult() {
        const t = this.task;
        this.hub.container.innerHTML = `
            <div class="game-over glass-effect">
                <h2><i class="fas fa-graduation-cap"></i> Lesson Complete!</h2>
                <div class="final-score">
                    <div class="score-value"><i class="fas fa-check-circle"></i></div>
                    <div class="score-label">${t.title}</div>
                    <div class="score-breakdown">
                        <div>Commands used: ${this.commandsUsed}</div>
                        <div>Pro solution (${t.par} commands): ${t.parSolution}</div>
                    </div>
                    <div>Tutorials are practice — no score, no pressure.</div>
                </div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="gameHub.games.terminal.startRound('tutorial')">
                        <i class="fas fa-book-open"></i>
                        <span>Another Lesson</span>
                    </button>
                    <button class="btn btn-primary" onclick="gameHub.games.terminal.startRound('hacker')">
                        <span>Try a Mission</span>
                        <i class="fas fa-user-secret"></i>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.terminal.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                </div>
            </div>
        `;
    }

    _showMissionResult() {
        const t = this.task;
        const score = this._calcScore();
        const over = Math.max(0, this.commandsUsed - t.par);
        const isNewRecord = this.scoreManager.saveLocalHighScore(score);

        this.scoreManager.submitGlobalScore(score)
            .then(ok => { if (ok) console.log('✅ Score submitted to global leaderboard'); })
            .catch(err => console.warn('⚠️ Failed to submit score:', err));

        this.hub.container.innerHTML = `
            <div class="game-over glass-effect">
                ${isNewRecord ? `
                    <div class="new-record-banner">
                        <i class="fas fa-trophy"></i>
                        <span>NEW PERSONAL RECORD!</span>
                        <i class="fas fa-star"></i>
                    </div>
                ` : ''}
                <h2><i class="fas fa-user-secret"></i> Mission Complete!</h2>
                <div class="final-score">
                    <div class="score-value">${score}</div>
                    <div class="score-label">Efficiency Score</div>
                    <div class="score-breakdown">
                        <div>${t.title}</div>
                        <div>Commands: ${this.commandsUsed} (par ${t.par}) ${over ? `→ −${over * 8}` : '→ on par, no penalty!'}</div>
                        <div>Hints: ${this.hintsUsed} ${this.hintsUsed ? `→ −${this.hintsUsed * 15}` : '→ none, nice'}</div>
                        <div>Pro solution: ${t.parSolution}</div>
                    </div>
                    <div>${this.getHackerRank(score)}</div>
                </div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.terminal.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                    <button class="btn btn-primary play-again-btn" onclick="gameHub.games.terminal.startRound('hacker')">
                        <span>Next Mission</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
    }

    getHackerRank(score) {
        if (score >= 95) return '🏆 Ghost in the Machine';
        if (score >= 80) return '⚡ Elite Operator';
        if (score >= 60) return '💻 Field Agent';
        return '👍 Script Kiddie — study the pro solution!';
    }

    cleanup() {
        this.done = true;
    }
}

// Theme: terminal emulator window around a phosphor-green CRT (scanlines, glow, vignette, block cursor).
// Formal mode switches to a flat light terminal profile (cream background, no glow or scanlines).
window.GameKit.style('terminal-theme', `
    #typingGame[data-game="terminal"] {
        --th-fg: #39ff7a; --th-bright: #d6ffe2; --th-prompt: #8dffb0; --th-dim: #9fd9b0; --th-amber: #ffb000; --th-amber-text: #ffc340;
        --th-on-fg: #031a0b; --th-on-amber: #1a1000; --th-glow: 0 0 4px rgba(57, 255, 122, 0.55);
        --th-screen: radial-gradient(ellipse at 50% 40%, #0b2c16 0%, #041409 60%, #010703 100%); --th-bezel: #1b1d1c;
        --th-panel: #0c0f0d; --th-panel-line: #2a2f2b; --th-card: #0d120f; --th-line: rgba(57, 255, 122, 0.4);
        --th-chrome: linear-gradient(180deg, #3b3e3c, #262826); --th-chrome-ink: #dfe4e0; --th-chrome-btn: rgba(255, 255, 255, 0.07); --th-chrome-line: #4a4f4b;
        --th-dots: radial-gradient(circle at 6px 50%, #ff5f56 5px, transparent 5.5px), radial-gradient(circle at 24px 50%, #ffbd2e 5px, transparent 5.5px), radial-gradient(circle at 42px 50%, #27c93f 5px, transparent 5.5px);
        --th-mono: ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
        --th-pad: 1.25rem;
        background: radial-gradient(ellipse at 50% 25%, #0e1d13, #030604 70%);
        -webkit-backdrop-filter: none; backdrop-filter: none;
    }
    body.light-theme #typingGame[data-game="terminal"] {
        --th-fg: #2b3a3f; --th-bright: #073642; --th-prompt: #3d6b00; --th-dim: #4d6168; --th-amber: #8a4b00; --th-amber-text: #8a4b00;
        --th-on-fg: #fdf6e3; --th-on-amber: #ffffff; --th-glow: none;
        --th-screen: #fdf6e3; --th-bezel: #d9cfb3;
        --th-panel: #eee8d5; --th-panel-line: #d3cbb3; --th-card: #fdf6e3; --th-line: #b8ad8c;
        --th-chrome: linear-gradient(180deg, #f6f3ec, #e3ded1); --th-chrome-ink: #2b3a3f; --th-chrome-btn: #fdf6e3; --th-chrome-line: #c9bf9f;
        background: linear-gradient(180deg, #e9e5da, #d6d0bf);
    }
    #typingGame[data-game="terminal"] .terminal-game,
    #typingGame[data-game="terminal"] .game-over {
        width: 100%; max-width: 920px; margin: 1rem auto; padding: 0 var(--th-pad) var(--th-pad); overflow: hidden;
        background: var(--th-panel); border: 1px solid var(--th-panel-line); border-radius: 10px;
        box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6); -webkit-backdrop-filter: none; backdrop-filter: none;
        color: var(--th-dim); font-family: var(--th-mono);
    }
    body.light-theme #typingGame[data-game="terminal"] .terminal-game,
    body.light-theme #typingGame[data-game="terminal"] .game-over { box-shadow: 0 20px 50px rgba(60, 50, 20, 0.25); }
    #typingGame[data-game="terminal"] .game-over { max-width: 760px; text-align: center; }
    #typingGame[data-game="terminal"] button:focus-visible,
    #typingGame[data-game="terminal"] .mode-btn:focus-visible { outline: 2px solid var(--th-amber); outline-offset: 2px; }

    /* Title bar */
    #typingGame[data-game="terminal"] .game-header,
    #typingGame[data-game="terminal"] .terminal-header {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 0.75rem;
        margin: 0 calc(-1 * var(--th-pad)) var(--th-pad); padding: 0.45rem 0.75rem; border: 0; border-bottom: 1px solid #111;
        background: var(--th-chrome); color: var(--th-chrome-ink);
    }
    body.light-theme #typingGame[data-game="terminal"] .game-header,
    body.light-theme #typingGame[data-game="terminal"] .terminal-header { border-bottom-color: #cfc8b6; }
    #typingGame[data-game="terminal"] .game-header::before,
    #typingGame[data-game="terminal"] .terminal-header::before { content: ''; flex: none; width: 48px; height: 12px; background: var(--th-dots); }
    #typingGame[data-game="terminal"] .game-header h3,
    #typingGame[data-game="terminal"] .terminal-header h2 {
        flex: 1 1 10rem; min-width: 0; margin: 0; justify-content: center; text-align: center;
        font-family: var(--th-mono); font-size: 0.95rem; font-weight: 600; color: var(--th-chrome-ink);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #typingGame[data-game="terminal"] .game-header h3 i,
    #typingGame[data-game="terminal"] .terminal-header h2 i { color: var(--th-prompt); margin-right: 0.35rem; }
    body.light-theme #typingGame[data-game="terminal"] .terminal-header h2 i,
    body.light-theme #typingGame[data-game="terminal"] .game-header h3 i { color: var(--th-prompt); }
    #typingGame[data-game="terminal"] .btn-back,
    #typingGame[data-game="terminal"] .game-close,
    #typingGame[data-game="terminal"] .btn-player-name,
    #typingGame[data-game="terminal"] .back-btn {
        min-height: 40px; min-width: 40px; background: var(--th-chrome-btn); border: 1px solid var(--th-chrome-line); border-radius: 6px;
        color: var(--th-chrome-ink); font-family: var(--th-mono); font-size: 0.85rem; cursor: pointer;
    }
    #typingGame[data-game="terminal"] .back-btn { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0 0.75rem; }
    #typingGame[data-game="terminal"] .btn-back:hover,
    #typingGame[data-game="terminal"] .game-close:hover,
    #typingGame[data-game="terminal"] .btn-player-name:hover,
    #typingGame[data-game="terminal"] .back-btn:hover { background: var(--th-chrome-ink); color: var(--th-panel); border-color: var(--th-chrome-ink); transform: none; }
    #typingGame[data-game="terminal"] .terminal-score { font-family: var(--th-mono); font-size: 0.85rem; color: var(--th-chrome-ink); white-space: nowrap; }
    #typingGame[data-game="terminal"] .terminal-score span { font-weight: 700; }

    /* Brief + toolkit around the screen */
    #typingGame[data-game="terminal"] .terminal-objective {
        display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 0.5rem 0.75rem;
        margin-bottom: 1rem; padding: 0.65rem 0.85rem; background: var(--th-card); border: 1px dashed var(--th-line); border-radius: 4px;
        color: var(--th-bright); font-size: 0.92rem; line-height: 1.45;
    }
    #typingGame[data-game="terminal"] .terminal-objective > i { color: var(--th-amber-text); }
    #typingGame[data-game="terminal"] .hint-btn {
        min-height: 40px; padding: 0 0.85rem; background: transparent; border: 1px solid var(--th-amber); border-radius: 4px;
        color: var(--th-amber-text); font-family: var(--th-mono); font-size: 0.85rem; white-space: nowrap;
    }
    #typingGame[data-game="terminal"] .hint-btn:hover { background: var(--th-amber); color: var(--th-on-amber); transform: none; }
    #typingGame[data-game="terminal"] .inline-hint { grid-column: 1 / -1; margin: 0; color: var(--th-amber-text); font-family: var(--th-mono); }
    #typingGame[data-game="terminal"] .terminal-commands {
        margin-top: 1rem; padding: 0.5rem; gap: 0.4rem; background: var(--th-card); border: 1px solid var(--th-panel-line); border-radius: 6px;
    }
    #typingGame[data-game="terminal"] .terminal-commands span { color: var(--th-dim); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.1em; padding: 0 0.25rem; }
    #typingGame[data-game="terminal"] .terminal-commands button {
        min-height: 40px; min-width: 3.25rem; padding: 0 0.8rem; background: transparent; border: 1px solid var(--th-line); border-radius: 3px;
        color: var(--th-fg); font-family: var(--th-mono); font-size: 0.9rem; transition: none;
    }
    #typingGame[data-game="terminal"] .terminal-commands button:hover { background: var(--th-fg); color: var(--th-on-fg); border-color: var(--th-fg); transform: none; }

    /* CRT screen */
    #typingGame[data-game="terminal"] .terminal-window,
    #typingGame[data-game="terminal"] .final-score {
        position: relative; isolation: isolate; overflow: hidden;
        background: var(--th-screen); border: 10px solid var(--th-bezel); border-radius: 18px / 22px;
        box-shadow: 0 0 0 1px #000, 0 0 0 3px #2c2f2d, inset 0 0 60px rgba(0, 0, 0, 0.85), inset 0 0 14px rgba(57, 255, 122, 0.12);
        font-family: var(--th-mono); color: var(--th-fg); text-shadow: var(--th-glow);
    }
    #typingGame[data-game="terminal"] .terminal-window { margin: 0; padding: 1rem 1.15rem; min-height: 360px; max-height: min(500px, 64vh); }
    #typingGame[data-game="terminal"] .terminal-window::after,
    #typingGame[data-game="terminal"] .final-score::after {
        content: ''; position: absolute; inset: 0; z-index: 2; pointer-events: none; border-radius: inherit;
        background:
            repeating-linear-gradient(180deg, rgba(0, 0, 0, 0.22) 0 1px, transparent 1px 3px),
            radial-gradient(ellipse at center, transparent 60%, rgba(0, 0, 0, 0.45) 100%);
    }
    #typingGame[data-game="terminal"] .terminal-window::before {
        content: ''; position: absolute; left: 0; right: 0; top: -30%; height: 30%; z-index: 2; pointer-events: none;
        background: linear-gradient(180deg, transparent, rgba(57, 255, 122, 0.05), transparent);
        animation: th-roll 9s linear infinite;
    }
    @keyframes th-roll { to { transform: translateY(440%); } }
    body.light-theme #typingGame[data-game="terminal"] .terminal-window,
    body.light-theme #typingGame[data-game="terminal"] .final-score {
        border: 1px solid var(--th-bezel); border-radius: 6px; box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.08);
    }
    body.light-theme #typingGame[data-game="terminal"] .terminal-window::before,
    body.light-theme #typingGame[data-game="terminal"] .terminal-window::after,
    body.light-theme #typingGame[data-game="terminal"] .final-score::after { display: none; }
    #typingGame[data-game="terminal"] .terminal-output {
        margin: 0 0 0.5rem; padding-right: 0.25rem; background: transparent; color: var(--th-fg);
        scrollbar-color: var(--th-line) transparent;
    }
    #typingGame[data-game="terminal"] .terminal-output::-webkit-scrollbar-thumb { background: var(--th-line); }
    #typingGame[data-game="terminal"] .terminal-line { margin-bottom: 0.2rem; color: var(--th-fg); font-size: 0.95rem; line-height: 1.45; overflow-wrap: anywhere; }
    #typingGame[data-game="terminal"] .terminal-line.command { color: var(--th-bright); }
    #typingGame[data-game="terminal"] .terminal-prompt { margin-right: 0; color: var(--th-prompt); font-weight: 700; white-space: nowrap; }
    #typingGame[data-game="terminal"] .terminal-line .terminal-prompt { white-space: normal; }
    #typingGame[data-game="terminal"] .terminal-input-line {
        flex-wrap: wrap; gap: 0 0.6rem; padding-top: 0.5rem; border-top: 1px dashed var(--th-line); box-shadow: inset 0 -2px 0 transparent;
    }
    #typingGame[data-game="terminal"] .terminal-input-line:focus-within { box-shadow: inset 0 -2px 0 var(--th-fg); }
    #typingGame[data-game="terminal"] .terminal-input {
        flex: 1 1 8rem; min-width: 8rem; min-height: 2.5rem; padding: 0; background: transparent; border: 0; border-radius: 0;
        color: var(--th-bright); font-family: var(--th-mono); font-size: 1rem; text-shadow: var(--th-glow);
        caret-color: var(--th-fg); caret-shape: block;
    }
    /* Blinking block cursor while the line is empty (native caret takes over once typing starts). */
    @supports selector(:has(a)) {
        #typingGame[data-game="terminal"] .terminal-input:focus:placeholder-shown { caret-color: transparent; }
        #typingGame[data-game="terminal"] .terminal-input-line:has(.terminal-input:focus:placeholder-shown) .terminal-prompt::after {
            content: ''; display: inline-block; width: 0.6em; height: 1.15em; margin-left: 0.6rem; vertical-align: -0.2em;
            background: var(--th-fg); box-shadow: var(--th-glow); animation: th-blink 1.06s steps(1) infinite;
        }
    }
    @keyframes th-blink { 50% { opacity: 0; } }

    /* Start screen */
    #typingGame[data-game="terminal"] .game-start-screen { padding: 1rem 0.25rem; color: var(--th-dim); }
    #typingGame[data-game="terminal"] .game-icon-large {
        width: 6rem; height: 4.75rem; margin: 0 auto 1.25rem; display: grid; place-items: center; animation: none;
        background: var(--th-screen); border: 6px solid var(--th-bezel); border-radius: 12px / 14px;
        box-shadow: 0 0 0 1px #000, inset 0 0 18px rgba(0, 0, 0, 0.8); color: var(--th-fg); font-size: 2.1rem; text-shadow: var(--th-glow);
    }
    #typingGame[data-game="terminal"] .game-start-screen h4 {
        font-family: var(--th-mono); font-size: clamp(1.4rem, 4.5vw, 2rem); font-weight: 700; color: var(--th-bright); text-shadow: var(--th-glow);
    }
    #typingGame[data-game="terminal"] .game-start-screen h4::before { content: '$ '; color: var(--th-prompt); }
    #typingGame[data-game="terminal"] .game-start-screen h4::after {
        content: ''; display: inline-block; width: 0.55em; height: 1em; margin-left: 0.3rem; vertical-align: -0.12em;
        background: var(--th-fg); animation: th-blink 1.06s steps(1) infinite;
    }
    #typingGame[data-game="terminal"] .game-description { color: var(--th-dim); font-size: 1rem; }
    #typingGame[data-game="terminal"] .game-mode-selector h5 { font-family: var(--th-mono); color: var(--th-bright); }
    #typingGame[data-game="terminal"] .game-mode-selector h5::before { content: '# '; color: var(--th-dim); }
    #typingGame[data-game="terminal"] .mode-buttons { gap: 0.75rem; }
    #typingGame[data-game="terminal"] .mode-btn {
        max-width: 280px; min-height: 44px; background: var(--th-card); border: 1px solid var(--th-line); border-radius: 4px;
        color: var(--th-dim); font-family: var(--th-mono); transition: none;
    }
    #typingGame[data-game="terminal"] .mode-btn i { color: var(--th-fg); font-size: 1.6rem; }
    #typingGame[data-game="terminal"] .mode-btn span { font-family: var(--th-mono); font-weight: 700; color: var(--th-bright); }
    #typingGame[data-game="terminal"] .mode-btn small { color: var(--th-dim); }
    #typingGame[data-game="terminal"] .mode-btn:hover,
    #typingGame[data-game="terminal"] .mode-btn:focus-visible { background: var(--th-fg); border-color: var(--th-fg); box-shadow: none; transform: none; }
    #typingGame[data-game="terminal"] .mode-btn:hover *,
    #typingGame[data-game="terminal"] .mode-btn:focus-visible * { color: var(--th-on-fg); }
    #typingGame[data-game="terminal"] .rule-item { color: var(--th-dim); font-size: 0.9rem; }
    #typingGame[data-game="terminal"] .rule-item i { color: var(--th-fg); }
    #typingGame[data-game="terminal"] .highscore-preview { background: var(--th-card); border: 1px dashed var(--th-line); border-radius: 4px; }
    #typingGame[data-game="terminal"] .score-preview-item { background: transparent; border: 1px solid var(--th-line); border-radius: 4px; color: var(--th-dim); }
    #typingGame[data-game="terminal"] .score-preview-item:hover { transform: none; }
    #typingGame[data-game="terminal"] .score-preview-item .score-preview-icon,
    #typingGame[data-game="terminal"] .score-preview-item .score-preview-value { color: var(--th-fg); font-family: var(--th-mono); }
    #typingGame[data-game="terminal"] .score-preview-item.global .score-preview-icon,
    #typingGame[data-game="terminal"] .score-preview-item.global .score-preview-value { color: var(--th-amber-text); }
    #typingGame[data-game="terminal"] .score-preview-label,
    #typingGame[data-game="terminal"] .score-preview-name,
    #typingGame[data-game="terminal"] .score-preview-empty { opacity: 1; color: var(--th-dim); }
    #typingGame[data-game="terminal"] .score-preview-empty p { color: inherit; }
    #typingGame[data-game="terminal"] .score-preview-empty i { opacity: 0.55; }
    #typingGame[data-game="terminal"] .btn-view-leaderboard {
        min-height: 44px; background: transparent; border: 1px solid var(--th-amber); border-radius: 4px; color: var(--th-amber-text); font-family: var(--th-mono);
    }
    #typingGame[data-game="terminal"] .btn-view-leaderboard:hover { background: var(--th-amber); color: var(--th-on-amber); transform: none; box-shadow: none; }

    /* Result screens: the panel gets a title bar, the score sits on its own CRT */
    #typingGame[data-game="terminal"] .game-over::before {
        content: 'report.log \\2014  bash'; display: block; margin: 0 calc(-1 * var(--th-pad)) var(--th-pad); padding: 0.75rem 1rem 0.75rem 4.25rem;
        background: var(--th-dots), var(--th-chrome); background-position: 14px 50%, 0 0; background-size: 48px 12px, auto; background-repeat: no-repeat;
        border-bottom: 1px solid var(--th-panel-line); color: var(--th-chrome-ink); font-size: 0.85rem; font-weight: 600;
    }
    #typingGame[data-game="terminal"] .game-over h2 { font-family: var(--th-mono); font-size: clamp(1.25rem, 4vw, 1.75rem); color: var(--th-bright); }
    #typingGame[data-game="terminal"] .game-over h2 i { color: var(--th-prompt); }
    #typingGame[data-game="terminal"] .final-score { margin: 1rem 0; padding: 1.25rem 1.4rem; text-align: left; line-height: 1.5; }
    #typingGame[data-game="terminal"] .final-score .score-value { text-align: center; font-family: var(--th-mono); font-size: 3.25rem; color: var(--th-bright); text-shadow: var(--th-glow); }
    #typingGame[data-game="terminal"] .final-score .score-label { text-align: center; color: var(--th-fg); letter-spacing: 0.2em; }
    #typingGame[data-game="terminal"] .score-breakdown { margin: 1rem 0 0.75rem; padding-top: 0.75rem; border-top: 1px dashed var(--th-line); overflow-wrap: anywhere; }
    #typingGame[data-game="terminal"] .score-breakdown div::before { content: '> '; color: var(--th-prompt); }
    #typingGame[data-game="terminal"] .new-record-banner {
        margin: 0 0 1rem; border-radius: 4px; background: var(--th-amber); color: var(--th-on-amber); box-shadow: none; animation: none; font-family: var(--th-mono);
    }
    #typingGame[data-game="terminal"] .new-record-banner i { animation: none; }
    #typingGame[data-game="terminal"] .btn {
        display: inline-flex; justify-content: center; min-height: 44px; padding: 0.6rem 1.1rem; border-radius: 4px;
        background: transparent; border: 1px solid var(--th-line); color: var(--th-fg); font-family: var(--th-mono); font-size: 0.95rem; font-weight: 600;
    }
    #typingGame[data-game="terminal"] .btn::before { display: none; }
    #typingGame[data-game="terminal"] .btn-primary { background: var(--th-fg); border-color: var(--th-fg); color: var(--th-on-fg); }
    #typingGame[data-game="terminal"] .btn:hover { background: var(--th-bright); border-color: var(--th-bright); color: var(--th-on-fg); transform: none; box-shadow: none; }
    body.light-theme #typingGame[data-game="terminal"] .btn-primary { background: #3d6b00; border-color: #3d6b00; color: #ffffff; }
    body.light-theme #typingGame[data-game="terminal"] .btn:hover { background: #073642; border-color: #073642; color: #fdf6e3; }

    @media (max-width: 600px) {
        #typingGame[data-game="terminal"] { --th-pad: 0.75rem; }
        #typingGame[data-game="terminal"] .terminal-header h2 { order: 3; flex-basis: 100%; }
        #typingGame[data-game="terminal"] .terminal-window { min-height: 300px; border-width: 6px; padding: 0.75rem; }
        #typingGame[data-game="terminal"] .terminal-objective { grid-template-columns: auto minmax(0, 1fr); }
        #typingGame[data-game="terminal"] .hint-btn { grid-column: 1 / -1; justify-self: start; }
    }
    @media (prefers-reduced-motion: reduce) {
        #typingGame[data-game="terminal"] .terminal-window::before { display: none; }
        #typingGame[data-game="terminal"] *,
        #typingGame[data-game="terminal"] *::before,
        #typingGame[data-game="terminal"] *::after { animation: none !important; transition: none !important; }
    }
`);

window.TerminalHacker = TerminalHacker;
window.GameKit.register('terminal', TerminalHacker);
