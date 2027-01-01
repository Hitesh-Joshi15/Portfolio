// SQL Detective (SQLDetective). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 6b: SQL DETECTIVE
// ===================================

class SQLDetective {
    constructor(hub) {
        this.hub = hub;
        this.mode = null;        // 'tutorial' | 'case'
        this.task = null;
        this.queriesUsed = 0;
        this.hintsUsed = 0;
        this.wrongGuesses = 0;
        this.done = false;
        this.ended = false;      // end sound plays once per run
        this.scoreManager = new HighScoreManager('sqlDetective');
    }

    get tutorials() { return window.SQL_TUTORIALS || []; }
    get cases() { return window.SQL_CASES || []; }

    _esc(s) {
        const d = document.createElement('div');
        d.textContent = String(s);
        return d.innerHTML;
    }

    async start() {
        window.currentScoreManager = this.scoreManager;
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch

        this.hub.container.innerHTML = `
            <div class="terminal-game glass-effect">
                <div class="game-header">
                    <button class="btn-back" onclick="gameHub.backToMenu()">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <h3><i class="fas fa-database"></i> SQL Detective</h3>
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
                            <i class="fas fa-magnifying-glass"></i>
                        </div>
                        <h4>SQL Detective</h4>
                        <p class="game-description">Interrogate the database. Follow the leads. Name the culprit.</p>

                        ${highScoreHTML}

                        <div class="game-mode-selector">
                            <h5>Select Mode:</h5>
                            <div class="mode-buttons">
                                <button class="mode-btn" id="sqlTutorialBtn">
                                    <i class="fas fa-graduation-cap"></i>
                                    <span>SQL Academy</span>
                                    <small>One random lesson · learn SELECT step by step · unscored</small>
                                </button>
                                <button class="mode-btn" id="sqlCaseBtn">
                                    <i class="fas fa-user-secret"></i>
                                    <span>Case File</span>
                                    <small>One random mystery · fewer queries = higher score</small>
                                </button>
                            </div>
                        </div>

                        <div class="game-rules">
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Case score starts at 100: solve at par queries to keep it all</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Every query over par −8 · hints −15 · wrong accusations −10</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Sharp WHERE / LIKE filters are how you hit par</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        document.getElementById('sqlTutorialBtn').addEventListener('click', () => this.startRound('tutorial'));
        document.getElementById('sqlCaseBtn').addEventListener('click', () => this.startRound('case'));
        document.getElementById('btnSetName').addEventListener('click', () => {
            const name = this.scoreManager.promptForName();
            document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
        });
    }

    startRound(mode) {
        const bank = mode === 'tutorial' ? this.tutorials : this.cases;
        if (!bank.length) {
            alert('Case files failed to load — refresh the page and try again.');
            return;
        }
        this.mode = mode;
        this.task = bank[Math.floor(Math.random() * bank.length)];
        this.queriesUsed = 0;
        this.hintsUsed = 0;
        this.wrongGuesses = 0;
        this.done = false;
        this.ended = false;
        this.renderGame();
    }

    renderGame() {
        const t = this.task;
        const isCase = this.mode === 'case';
        const fileNo = String((isCase ? this.cases : this.tutorials).indexOf(t) + 1).padStart(3, '0');
        this.hub.container.innerHTML = `
            <div class="terminal-game glass-effect">
                <div class="terminal-header">
                    <button class="back-btn" onclick="gameHub.games.sqldetective.start()">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                    <h2><i class="fas fa-${isCase ? 'user-secret' : 'graduation-cap'}"></i> ${this._esc(t.title)} <span class="sd-stamp">${isCase ? 'Case' : 'Lesson'} #${fileNo}</span></h2>
                    <div class="terminal-score">${isCase
                        ? `Par: ${t.par} · Queries: <span id="sqlUsed">0</span>`
                        : `Practice · Queries: <span id="sqlUsed">0</span>`}</div>
                </div>

                <div class="terminal-objective">
                    <i class="fas fa-${isCase ? 'file-lines' : 'bullseye'}"></i> ${this._esc(t.brief)}
                    <button class="hint-btn" onclick="gameHub.games.sqldetective.giveHint()">
                        <i class="fas fa-lightbulb"></i> Hint${isCase ? ' (-15)' : ''}
                    </button>
                    <div class="inline-hint" id="sqlHint"></div>
                </div>
                ${t.lesson ? `<div class="sql-lesson">📘 ${this._esc(t.lesson)}</div>` : ''}

                <div class="sql-layout">
                    <aside class="sql-side">
                        <h5><i class="fas fa-table"></i> Tables</h5>
                        <div class="sql-table-chips">
                            ${Object.keys(t.tables).map(name =>
                                `<button class="sql-table-chip" data-table="${this._esc(name)}">${this._esc(name)}</button>`).join('')}
                        </div>
                        <div class="sql-schema" id="sqlSchema">Click a table to inspect its columns.</div>
                    </aside>

                    <main class="sql-main">
                        <div class="sd-console">
                            <span class="sd-console-label" aria-hidden="true">Interrogation console</span>
                            <textarea id="sqlEditor" class="sql-editor" rows="3" spellcheck="false" aria-label="SQL query"
                                placeholder="SELECT * FROM ${Object.keys(t.tables)[0]} WHERE ..."></textarea>
                            <div class="sql-actions">
                                <button class="btn btn-primary" id="sqlRunBtn">
                                    <i class="fas fa-play"></i> Run Query (Ctrl+Enter)
                                </button>
                            </div>
                        </div>
                        <div class="sql-results" id="sqlResults">Results appear here.</div>
                    </main>
                </div>

                <div class="sql-accuse">
                    <label for="sqlAnswer"><i class="fas fa-gavel"></i> ${this._esc(t.question)}</label>
                    <input type="text" id="sqlAnswer" autocomplete="off" spellcheck="false" placeholder="Your answer...">
                    <button class="btn btn-primary" id="sqlAccuseBtn">Solve${isCase ? ' (wrong: -10)' : ''}</button>
                    <span class="sql-accuse-msg" id="sqlAccuseMsg"></span>
                </div>
            </div>
        `;

        document.querySelectorAll('.sql-table-chip').forEach(chip => {
            chip.addEventListener('click', () => this.showSchema(chip.dataset.table));
        });
        document.getElementById('sqlRunBtn').addEventListener('click', () => this.runEditor());
        const editor = document.getElementById('sqlEditor');
        editor.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                this.runEditor();
            }
        });
        const answer = document.getElementById('sqlAnswer');
        answer.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.submitAnswer();
            }
        });
        document.getElementById('sqlAccuseBtn').addEventListener('click', () => this.submitAnswer());
        editor.focus();
    }

    showSchema(name) {
        const table = this.task.tables[name];
        const el = document.getElementById('sqlSchema');
        if (!table || !el) return;
        el.innerHTML = `
            <div class="sql-schema-name">${this._esc(name)}</div>
            ${table.columns.map(c => `<div class="sql-schema-col"><i class="fas fa-grip-lines-vertical"></i>${this._esc(c)}</div>`).join('')}
            <div class="sql-schema-rows">${table.rows.length} rows</div>
        `;
    }

    // ---- mini SQL engine: SELECT cols FROM t [WHERE ...] [ORDER BY c [DIR]] [LIMIT n]
    _query(sql) {
        const t = this.task;
        const q = sql.trim().replace(/;+\s*$/, '');
        const m = q.match(/^select\s+(.+?)\s+from\s+([a-z_]\w*)(?:\s+where\s+(.+?))?(?:\s+order\s+by\s+(\w+)(?:\s+(asc|desc))?)?(?:\s+limit\s+(\d+))?\s*$/i);
        if (!m) throw new Error("Couldn't parse that. Supported: SELECT cols FROM table [WHERE ...] [ORDER BY col [DESC]] [LIMIT n]");
        const [, colsRaw, tableRaw, whereRaw, orderCol, orderDir, limitRaw] = m;

        const tableName = Object.keys(t.tables).find(k => k.toLowerCase() === tableRaw.toLowerCase());
        if (!tableName) throw new Error(`Table '${tableRaw}' not found. Tables: ${Object.keys(t.tables).join(', ')}`);
        const table = t.tables[tableName];
        const colIdx = (name) => {
            const i = table.columns.findIndex(c => c.toLowerCase() === name.toLowerCase());
            if (i === -1) throw new Error(`Column '${name}' not in ${tableName} (has: ${table.columns.join(', ')})`);
            return i;
        };

        let rows = table.rows.slice();
        if (whereRaw) {
            const parts = whereRaw.split(/\s+(and|or)\s+/i); // curated data never contains ' and '/' or ' inside values
            const evalCond = (row, cond) => {
                const cm = cond.trim().match(/^(\w+)\s*(!=|<>|>=|<=|=|>|<|like)\s*(.+)$/i);
                if (!cm) throw new Error(`Bad condition: "${cond.trim()}" (use col = value, col > n, col LIKE '%x%')`);
                const [, col, opRaw, valRaw] = cm;
                const op = opRaw.toLowerCase();
                const cell = row[colIdx(col)];
                let val = valRaw.trim();
                if (/^'.*'$/.test(val)) val = val.slice(1, -1);
                else if (!isNaN(parseFloat(val)) && /^[\d.]+$/.test(val)) val = parseFloat(val);
                else throw new Error(`Text values need quotes: '${val}'`);
                if (op === 'like') {
                    const rx = new RegExp('^' + String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i');
                    return rx.test(String(cell));
                }
                const numeric = typeof cell === 'number' && typeof val === 'number';
                const a = numeric ? cell : String(cell).toLowerCase();
                const b = numeric ? val : String(val).toLowerCase();
                switch (op) {
                    case '=': return a === b;
                    case '!=': case '<>': return a !== b;
                    case '>': return a > b;
                    case '<': return a < b;
                    case '>=': return a >= b;
                    case '<=': return a <= b;
                }
            };
            rows = rows.filter(row => {
                let acc = evalCond(row, parts[0]);
                for (let i = 1; i < parts.length; i += 2) {
                    const rhs = evalCond(row, parts[i + 1]);
                    acc = parts[i].toLowerCase() === 'and' ? (acc && rhs) : (acc || rhs);
                }
                return acc;
            });
        }
        if (orderCol) {
            const oi = colIdx(orderCol);
            const dir = (orderDir || 'asc').toLowerCase() === 'desc' ? -1 : 1;
            rows.sort((r1, r2) => {
                const a = r1[oi], b = r2[oi];
                return (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))) * dir;
            });
        }
        if (limitRaw) rows = rows.slice(0, parseInt(limitRaw, 10));

        let outIdx;
        if (colsRaw.trim() === '*') outIdx = table.columns.map((_, i) => i);
        else outIdx = colsRaw.split(',').map(s => colIdx(s.trim()));
        return { columns: outIdx.map(i => table.columns[i]), rows: rows.map(r => outIdx.map(i => r[i])) };
    }

    runEditor() {
        if (this.done) return;
        const editor = document.getElementById('sqlEditor');
        const sql = editor.value.trim();
        if (!sql) return;

        this.queriesUsed++; // every run counts — errors included, like real investigation time
        const usedEl = document.getElementById('sqlUsed');
        if (usedEl) usedEl.textContent = this.queriesUsed;

        const results = document.getElementById('sqlResults');
        try {
            const { columns, rows } = this._query(sql);
            if (!rows.length) {
                results.innerHTML = '<div class="sql-empty">0 rows — the lead went cold. Adjust your filters.</div>';
                return;
            }
            results.innerHTML = `
                <table class="sql-table">
                    <thead><tr>${columns.map(c => `<th>${this._esc(c)}</th>`).join('')}</tr></thead>
                    <tbody>${rows.map(r => `<tr>${r.map(v => `<td>${this._esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>
                </table>
                <div class="sql-rowcount">${rows.length} row${rows.length === 1 ? '' : 's'}</div>
            `;
            GameKit.sfx('select');
        } catch (err) {
            results.innerHTML = `<div class="sql-error"><i class="fas fa-triangle-exclamation"></i> ${this._esc(err.message)}</div>`;
            GameKit.sfx('wrong');
        }
    }

    giveHint() {
        if (this.done) return;
        if (this.mode === 'case') this.hintsUsed++;
        const el = document.getElementById('sqlHint');
        if (el) el.innerHTML = `💡 ${this._esc(this.task.hint)}`;
    }

    submitAnswer() {
        if (this.done) return;
        const input = document.getElementById('sqlAnswer');
        const msg = document.getElementById('sqlAccuseMsg');
        const guess = (input.value || '').trim().toLowerCase();
        if (!guess) return;
        const correct = String(this.task.answer).trim().toLowerCase();

        if (guess === correct) {
            this.done = true;
            if (!this.ended) {
                this.ended = true;
                this.hub.endSound(true); // a run only ends by naming the right answer
            }
            setTimeout(() => (this.mode === 'case' ? this._showCaseResult() : this._showTutorialResult()), 400);
        } else {
            if (this.mode === 'case') this.wrongGuesses++;
            msg.textContent = this.mode === 'case' ? 'Not them. −10 points.' : 'Not quite — run another query.';
            input.classList.add('shake');
            setTimeout(() => input.classList.remove('shake'), 500);
            GameKit.sfx('wrong');
        }
    }

    // Score = 100 − 8/query over par − 15/hint − 10/wrong accusation, floor 10.
    _calcScore() {
        const over = Math.max(0, this.queriesUsed - this.task.par);
        return Math.max(10, 100 - over * 8 - this.hintsUsed * 15 - this.wrongGuesses * 10);
    }

    _proSolution() {
        return this.task.parQueries.join('  →  ');
    }

    _showTutorialResult() {
        const t = this.task;
        this.hub.container.innerHTML = `
            <div class="game-over glass-effect">
                <h2><i class="fas fa-graduation-cap"></i> Lesson Complete!</h2>
                <div class="final-score">
                    <div class="score-value"><i class="fas fa-check-circle"></i></div>
                    <div class="score-label">${this._esc(t.title)}</div>
                    <div class="score-breakdown">
                        <div>Queries used: ${this.queriesUsed}</div>
                        <div>Pro solution (${t.par}): ${this._esc(this._proSolution())}</div>
                    </div>
                    <div>Academy sessions are practice — no score, no pressure.</div>
                </div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="gameHub.games.sqldetective.startRound('tutorial')">
                        <i class="fas fa-book-open"></i>
                        <span>Another Lesson</span>
                    </button>
                    <button class="btn btn-primary" onclick="gameHub.games.sqldetective.startRound('case')">
                        <span>Take a Case</span>
                        <i class="fas fa-user-secret"></i>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.sqldetective.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                </div>
            </div>
        `;
    }

    _showCaseResult() {
        const t = this.task;
        const score = this._calcScore();
        const over = Math.max(0, this.queriesUsed - t.par);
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
                <h2><i class="fas fa-user-secret"></i> Case Closed!</h2>
                <div class="final-score">
                    <div class="score-value">${score}</div>
                    <div class="score-label">Detective Score</div>
                    <div class="score-breakdown">
                        <div>${this._esc(t.title)} — culprit: ${this._esc(t.answer)}</div>
                        <div>Queries: ${this.queriesUsed} (par ${t.par}) ${over ? `→ −${over * 8}` : '→ on par, no penalty!'}</div>
                        <div>Hints: ${this.hintsUsed} ${this.hintsUsed ? `→ −${this.hintsUsed * 15}` : '→ none, nice'}</div>
                        <div>Wrong accusations: ${this.wrongGuesses} ${this.wrongGuesses ? `→ −${this.wrongGuesses * 10}` : '→ none'}</div>
                        <div>Pro solution: ${this._esc(this._proSolution())}</div>
                    </div>
                    <div>${this.getDetectiveRank(score)}</div>
                </div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.sqldetective.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                    <button class="btn btn-primary play-again-btn" onclick="gameHub.games.sqldetective.startRound('case')">
                        <span>Next Case</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
    }

    getDetectiveRank(score) {
        if (score >= 95) return '🏆 Sherlock of SQL';
        if (score >= 80) return '⚡ Chief Inspector';
        if (score >= 60) return '🔎 Field Detective';
        return '👍 Rookie — study the pro solution!';
    }

    cleanup() {
        this.done = true;
    }
}

// Theme: noir case file on a lamp-lit desk — manila folder with a tab, red rubber stamps,
// typed memo brief, sticky-note lessons, a dark query console clipped on, green-bar ledger results.
// The folder looks the same in both site modes; only the desk behind it changes.
window.GameKit.style('sqldetective-theme', `
    #typingGame[data-game="sqldetective"] {
        --sd-paper: linear-gradient(180deg, #eddcaf, #dfc78f); --sd-sheet: #fffdf5; --sd-edge: #b99c5c;
        --sd-ink: #2a2014; --sd-ink2: #4a3b26; --sd-red: #9e1c14; --sd-blue: #1d3f8a; --sd-amber: #ffb547;
        --sd-type: 'Courier New', Courier, monospace; --sd-serif: Georgia, 'Times New Roman', serif;
        --sd-mono: ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
        --sd-pad: 1.25rem;
        background:
            repeating-linear-gradient(-12deg, rgba(255, 236, 190, 0.05) 0 28px, transparent 28px 64px),
            radial-gradient(ellipse 60% 50% at 28% 0%, rgba(255, 214, 150, 0.22), transparent 70%),
            linear-gradient(180deg, #1c1712, #0b0908);
        -webkit-backdrop-filter: none; backdrop-filter: none;
    }
    body.light-theme #typingGame[data-game="sqldetective"] {
        background:
            repeating-linear-gradient(-12deg, rgba(255, 255, 255, 0.3) 0 28px, transparent 28px 64px),
            radial-gradient(ellipse 60% 50% at 28% 0%, rgba(255, 244, 214, 0.75), transparent 70%),
            linear-gradient(180deg, #cdbf9f, #a8977a);
    }
    #typingGame[data-game="sqldetective"] .terminal-game,
    #typingGame[data-game="sqldetective"] .game-over {
        position: relative; width: 100%; max-width: 940px; margin: 2.6rem auto 1.5rem; padding: var(--sd-pad);
        background: radial-gradient(circle at 18% 8%, rgba(255, 255, 255, 0.35), transparent 45%), var(--sd-paper);
        border: 1px solid var(--sd-edge); border-radius: 4px 10px 10px 10px;
        box-shadow: 5px 5px 0 -1px #cdb27a, 5px 5px 0 0 #a88a4e, 0 30px 60px rgba(0, 0, 0, 0.55);
        -webkit-backdrop-filter: none; backdrop-filter: none; color: var(--sd-ink); font-family: var(--sd-serif);
    }
    #typingGame[data-game="sqldetective"] .terminal-game::before,
    #typingGame[data-game="sqldetective"] .game-over::before {
        content: 'Case files \\2014  confidential'; position: absolute; bottom: 100%; left: 1.5rem;
        padding: 0.45rem 1.25rem 0.35rem; background: #ead8a6; border: 1px solid var(--sd-edge); border-bottom: 0; border-radius: 8px 8px 0 0;
        color: var(--sd-ink); font: 700 0.75rem var(--sd-type); letter-spacing: 0.18em; text-transform: uppercase; white-space: nowrap;
    }
    #typingGame[data-game="sqldetective"] .game-over { max-width: 760px; text-align: center; }
    #typingGame[data-game="sqldetective"] button:focus-visible,
    #typingGame[data-game="sqldetective"] input:focus-visible { outline: 3px solid var(--sd-red); outline-offset: 2px; }

    /* Folder header */
    #typingGame[data-game="sqldetective"] .game-header,
    #typingGame[data-game="sqldetective"] .terminal-header {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.6rem 1rem;
        margin: 0 0 1rem; padding: 0 0 0.75rem; background: none; border: 0; border-bottom: 3px double var(--sd-ink);
    }
    #typingGame[data-game="sqldetective"] .game-header h3,
    #typingGame[data-game="sqldetective"] .terminal-header h2 {
        flex: 1 1 14rem; min-width: 0; margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem 0.75rem;
        font: 700 clamp(1.05rem, 3.2vw, 1.45rem) var(--sd-type); letter-spacing: 0.04em; text-transform: uppercase; color: var(--sd-ink);
    }
    #typingGame[data-game="sqldetective"] .game-header h3 { justify-content: center; }
    #typingGame[data-game="sqldetective"] .game-header h3 i,
    #typingGame[data-game="sqldetective"] .terminal-header h2 i { color: var(--sd-red); }
    #typingGame[data-game="sqldetective"] .sd-stamp {
        display: inline-block; padding: 0.1rem 0.55rem; border: 3px double var(--sd-red); border-radius: 3px; transform: rotate(-6deg);
        color: var(--sd-red); font: 700 0.8rem var(--sd-type); letter-spacing: 0.14em; white-space: nowrap; mix-blend-mode: multiply;
    }
    #typingGame[data-game="sqldetective"] .terminal-score {
        padding: 0.35rem 0.65rem; background: var(--sd-sheet); border: 1px solid var(--sd-edge); border-radius: 2px;
        color: var(--sd-ink); font: 700 0.85rem var(--sd-type); white-space: nowrap;
    }
    #typingGame[data-game="sqldetective"] .btn-back,
    #typingGame[data-game="sqldetective"] .game-close,
    #typingGame[data-game="sqldetective"] .btn-player-name,
    #typingGame[data-game="sqldetective"] .back-btn {
        min-height: 40px; min-width: 40px; background: var(--sd-sheet); border: 1px solid #8f7444; border-radius: 3px;
        color: var(--sd-ink); font-family: var(--sd-type); font-weight: 700; cursor: pointer;
    }
    #typingGame[data-game="sqldetective"] .back-btn { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0 0.8rem; }
    #typingGame[data-game="sqldetective"] .btn-back:hover,
    #typingGame[data-game="sqldetective"] .game-close:hover,
    #typingGame[data-game="sqldetective"] .btn-player-name:hover,
    #typingGame[data-game="sqldetective"] .back-btn:hover { background: var(--sd-ink); border-color: var(--sd-ink); color: #fff6dc; transform: none; }

    /* Brief = typed memo with a paperclip; lesson = sticky note */
    #typingGame[data-game="sqldetective"] .terminal-objective {
        position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 0.5rem 0.75rem;
        margin: 0 0 1rem; padding: 1rem 1rem 0.9rem 1.1rem; background: linear-gradient(180deg, #fffdf5, #f7f0dc);
        border: 1px solid #cdbd92; border-radius: 2px; box-shadow: 2px 3px 0 rgba(90, 70, 30, 0.18);
        color: #1f1a12; font: 0.98rem/1.5 var(--sd-type);
    }
    #typingGame[data-game="sqldetective"] .terminal-objective::before {
        content: ''; position: absolute; top: -12px; right: 2.25rem; width: 12px; height: 38px; transform: rotate(8deg);
        border: 3px solid #7d858c; border-radius: 7px; box-shadow: inset 2px 0 0 rgba(255, 255, 255, 0.5);
    }
    #typingGame[data-game="sqldetective"] .terminal-objective > i { color: var(--sd-red); }
    #typingGame[data-game="sqldetective"] .hint-btn {
        min-height: 40px; padding: 0 0.85rem; background: transparent; border: 1px dashed #6b5530; border-radius: 3px;
        color: #5a4214; font: italic 600 0.92rem var(--sd-serif); white-space: nowrap;
    }
    #typingGame[data-game="sqldetective"] .hint-btn:hover { background: #fff3c2; transform: none; }
    #typingGame[data-game="sqldetective"] .inline-hint {
        grid-column: 1 / -1; margin: 0; padding-top: 0.45rem; border-top: 1px dashed #cdbd92;
        color: var(--sd-blue); font: italic 1rem var(--sd-serif);
    }
    #typingGame[data-game="sqldetective"] .sql-lesson {
        margin: 0 0 1rem; padding: 0.75rem 1rem; background: #fff3a3; border: 0; border-radius: 0;
        box-shadow: 0 8px 12px -8px rgba(0, 0, 0, 0.45); color: #2a2410; font: 0.95rem/1.5 var(--sd-serif); transform: rotate(-0.4deg);
    }

    /* Evidence: index card with tagged tables */
    #typingGame[data-game="sqldetective"] .sql-layout { grid-template-columns: 210px minmax(0, 1fr); gap: 1.1rem; margin: 0 0 1rem; min-height: 0; }
    #typingGame[data-game="sqldetective"] .sql-side {
        align-self: start; padding: 0.75rem; background: var(--sd-sheet); border: 1px solid #cdbd92; border-top: 3px solid var(--sd-red);
        box-shadow: 2px 3px 0 rgba(90, 70, 30, 0.18);
    }
    #typingGame[data-game="sqldetective"] .sql-side h5 {
        margin-bottom: 0.6rem; color: var(--sd-red); font: 700 0.8rem var(--sd-type); letter-spacing: 0.14em;
    }
    #typingGame[data-game="sqldetective"] .sql-table-chip {
        position: relative; min-height: 40px; padding: 0.35rem 0.75rem 0.35rem 1.55rem; background: #f3e3b5; border: 1px solid #a8894c;
        border-radius: 3px 8px 8px 3px; color: var(--sd-ink); font: 700 0.85rem var(--sd-type); transition: transform 0.15s ease;
    }
    #typingGame[data-game="sqldetective"] .sql-table-chip::before {
        content: ''; position: absolute; left: 0.55rem; top: 50%; width: 7px; height: 7px; margin-top: -3.5px; border-radius: 50%;
        background: #3b2f1e; box-shadow: 0 0 0 2px #fff6d9;
    }
    #typingGame[data-game="sqldetective"] .sql-table-chip:hover { background: #ffe9a8; border-color: var(--sd-ink); box-shadow: none; transform: rotate(-2deg); }
    #typingGame[data-game="sqldetective"] .sql-schema {
        min-height: 7.5rem; padding: 0.5rem 0.6rem; border: 0; border-radius: 0; color: var(--sd-ink); font: 0.85rem/1.5rem var(--sd-type);
        background: repeating-linear-gradient(180deg, transparent 0 calc(1.5rem - 1px), rgba(70, 110, 180, 0.28) calc(1.5rem - 1px) 1.5rem) 0 0.5rem;
    }
    #typingGame[data-game="sqldetective"] .sql-schema-name { margin: 0; color: var(--sd-red); font-weight: 700; text-transform: uppercase; }
    #typingGame[data-game="sqldetective"] .sql-schema-col { padding: 0; }
    #typingGame[data-game="sqldetective"] .sql-schema-rows { margin: 0; opacity: 1; color: var(--sd-ink2); font-size: 0.8rem; font-style: italic; }

    /* Query console clipped to the folder */
    #typingGame[data-game="sqldetective"] .sd-console {
        position: relative; margin-top: 14px; padding: 1.6rem 0.75rem 0.75rem; background: #15171c; border: 1px solid #000; border-radius: 6px;
        box-shadow: 0 10px 24px -10px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.06);
    }
    #typingGame[data-game="sqldetective"] .sd-console::before {
        content: ''; position: absolute; top: -12px; left: 50%; width: 76px; height: 22px; margin-left: -38px;
        background: linear-gradient(180deg, #4a4e55, #1d1f23); clip-path: polygon(10% 0, 90% 0, 100% 100%, 0 100%);
    }
    #typingGame[data-game="sqldetective"] .sd-console::after {
        content: ''; position: absolute; top: -27px; left: 50%; width: 48px; height: 18px; margin-left: -24px;
        border: 3px solid #a3aab1; border-bottom: 0; border-radius: 12px 12px 0 0;
    }
    #typingGame[data-game="sqldetective"] .sd-console-label {
        position: absolute; top: 0.45rem; left: 0.8rem; right: 0.8rem; color: var(--sd-amber);
        font: 700 0.68rem var(--sd-mono); letter-spacing: 0.18em; text-transform: uppercase;
    }
    #typingGame[data-game="sqldetective"] .sd-console-label::after { content: '\\25CF  rec'; float: right; color: #ff6b5e; }
    #typingGame[data-game="sqldetective"] .sql-editor {
        display: block; min-height: 5.5rem; background: #0e0f12; border: 1px solid #2c2f36; border-radius: 4px;
        color: #f1e6c8; font: 0.95rem/1.5 var(--sd-mono); caret-color: var(--sd-amber);
    }
    #typingGame[data-game="sqldetective"] .sql-editor::placeholder { color: #8b8f98; }
    #typingGame[data-game="sqldetective"] .sql-editor:focus { border-color: var(--sd-amber); box-shadow: 0 0 0 3px rgba(255, 181, 71, 0.3); }
    #typingGame[data-game="sqldetective"] .sql-actions { margin: 0.6rem 0 0; display: flex; justify-content: flex-end; }
    #typingGame[data-game="sqldetective"] .sd-console .btn-primary {
        background: var(--sd-amber); border: 0; border-radius: 4px; color: #1b1205; font: 700 0.9rem var(--sd-mono);
    }
    #typingGame[data-game="sqldetective"] .sd-console .btn-primary:hover { background: #ffc978; color: #1b1205; }
    #typingGame[data-game="sqldetective"] .sd-console :focus-visible { outline-color: var(--sd-amber); }

    /* Results = green-bar ledger printout with tractor-feed holes */
    #typingGame[data-game="sqldetective"] .sql-results {
        max-height: 260px; margin-top: 1rem; padding: 0.5rem 1.7rem; border: 1px solid #c9c4ad; border-radius: 2px;
        background-color: #fbfbf4;
        background-image:
            radial-gradient(circle at 0.7rem 0.75rem, #cdb37a 0 0.2rem, rgba(0, 0, 0, 0.3) 0.2rem 0.26rem, transparent 0.27rem),
            radial-gradient(circle at calc(100% - 0.7rem) 0.75rem, #cdb37a 0 0.2rem, rgba(0, 0, 0, 0.3) 0.2rem 0.26rem, transparent 0.27rem),
            linear-gradient(90deg, transparent 1.35rem, rgba(0, 0, 0, 0.14) 1.35rem calc(1.35rem + 1px), transparent calc(1.35rem + 1px) calc(100% - 1.35rem - 1px), rgba(0, 0, 0, 0.14) calc(100% - 1.35rem - 1px) calc(100% - 1.35rem), transparent calc(100% - 1.35rem));
        background-size: 100% 1.5rem, 100% 1.5rem, 100% 100%; background-repeat: repeat-y, repeat-y, no-repeat; background-attachment: local;
        box-shadow: 0 8px 18px -8px rgba(0, 0, 0, 0.45); color: #4b5a4b; font: 0.85rem var(--sd-mono);
    }
    #typingGame[data-game="sqldetective"] .sql-table th {
        background: #fbfbf4; border-bottom: 3px double #1d241d; color: #1d241d; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
    }
    #typingGame[data-game="sqldetective"] .sql-table td { border-bottom: 0; border-right: 1px solid rgba(158, 28, 20, 0.25); color: #1d241d; }
    #typingGame[data-game="sqldetective"] .sql-table td:last-child { border-right: 0; }
    #typingGame[data-game="sqldetective"] .sql-table tbody tr:nth-child(4n + 1),
    #typingGame[data-game="sqldetective"] .sql-table tbody tr:nth-child(4n + 2) { background: #dcebd8; }
    #typingGame[data-game="sqldetective"] .sql-rowcount,
    #typingGame[data-game="sqldetective"] .sql-empty { opacity: 1; color: #4b5a4b; font-style: italic; }
    #typingGame[data-game="sqldetective"] .sql-error { color: #a3150b; font-weight: 700; }

    /* Accusation line */
    #typingGame[data-game="sqldetective"] .sql-accuse { gap: 0.6rem 0.8rem; margin: 0; padding-top: 1rem; border-top: 3px double var(--sd-ink); }
    #typingGame[data-game="sqldetective"] .sql-accuse label { color: var(--sd-ink); font: 700 1rem var(--sd-type); }
    #typingGame[data-game="sqldetective"] .sql-accuse label i { color: var(--sd-red); }
    #typingGame[data-game="sqldetective"] .sql-accuse input {
        min-height: 44px; padding: 0.4rem 0.3rem; background: transparent; border: 0; border-bottom: 2px solid var(--sd-ink); border-radius: 0;
        color: var(--sd-ink); font: 1.05rem var(--sd-type);
    }
    #typingGame[data-game="sqldetective"] .sql-accuse input::placeholder { color: #5c4b2e; }
    #typingGame[data-game="sqldetective"] .sql-accuse input:focus { border-bottom-color: var(--sd-red); background: rgba(255, 255, 255, 0.35); }
    #typingGame[data-game="sqldetective"] .sql-accuse input.shake { animation: sd-shake 0.45s ease; }
    @keyframes sd-shake { 20%, 60% { transform: translateX(-5px); } 40%, 80% { transform: translateX(5px); } }
    #typingGame[data-game="sqldetective"] #sqlAccuseBtn {
        background: transparent; border: 4px double var(--sd-red); border-radius: 4px; transform: rotate(-2deg);
        color: var(--sd-red); font: 700 1rem var(--sd-type); letter-spacing: 0.12em; text-transform: uppercase;
    }
    #typingGame[data-game="sqldetective"] #sqlAccuseBtn:hover { background: var(--sd-red); color: #fff3e0; box-shadow: none; }
    #typingGame[data-game="sqldetective"] .sql-accuse-msg { color: var(--sd-red); font: italic 700 0.95rem var(--sd-serif); }

    /* Start screen */
    #typingGame[data-game="sqldetective"] .game-start-screen { padding: 1rem 0.25rem; color: var(--sd-ink); }
    #typingGame[data-game="sqldetective"] .game-icon-large {
        width: 6rem; height: 6rem; margin: 0.5rem auto 1.25rem; display: grid; place-items: center; animation: none;
        border: 4px double var(--sd-red); border-radius: 50%; transform: rotate(-8deg); color: var(--sd-red); font-size: 2.6rem; mix-blend-mode: multiply;
    }
    #typingGame[data-game="sqldetective"] .game-start-screen h4 {
        font: 700 clamp(1.6rem, 5vw, 2.2rem) var(--sd-type); letter-spacing: 0.12em; text-transform: uppercase; color: var(--sd-ink);
    }
    #typingGame[data-game="sqldetective"] .game-description { color: var(--sd-ink2); font: italic 1.1rem var(--sd-serif); }
    #typingGame[data-game="sqldetective"] .game-mode-selector h5 { color: var(--sd-ink); font: 700 1rem var(--sd-type); text-transform: uppercase; letter-spacing: 0.1em; }
    #typingGame[data-game="sqldetective"] .mode-buttons { gap: 1rem; }
    #typingGame[data-game="sqldetective"] .mode-btn {
        max-width: 270px; min-height: 44px; background: var(--sd-sheet); border: 1px solid var(--sd-edge); border-top: 3px solid var(--sd-red);
        border-radius: 2px; box-shadow: 3px 3px 0 rgba(90, 70, 30, 0.25); color: var(--sd-ink2); transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    #typingGame[data-game="sqldetective"] .mode-btn i { color: var(--sd-red); font-size: 1.7rem; }
    #typingGame[data-game="sqldetective"] .mode-btn span { color: var(--sd-ink); font: 700 1.05rem var(--sd-type); text-transform: uppercase; }
    #typingGame[data-game="sqldetective"] .mode-btn small { color: var(--sd-ink2); font: 0.85rem var(--sd-serif); }
    #typingGame[data-game="sqldetective"] .mode-btn:hover,
    #typingGame[data-game="sqldetective"] .mode-btn:focus-visible {
        background: #fffbe9; border-color: var(--sd-ink); border-top-color: var(--sd-red); box-shadow: 5px 6px 0 rgba(90, 70, 30, 0.3); transform: translateY(-2px) rotate(-1deg);
    }
    #typingGame[data-game="sqldetective"] .rule-item { color: var(--sd-ink2); font-family: var(--sd-serif); }
    #typingGame[data-game="sqldetective"] .rule-item i { color: var(--sd-red); }
    #typingGame[data-game="sqldetective"] .highscore-preview { background: rgba(255, 255, 255, 0.3); border: 1px dashed #8f7444; border-radius: 3px; }
    #typingGame[data-game="sqldetective"] .score-preview-item { background: var(--sd-sheet); border: 1px solid var(--sd-edge); border-radius: 2px; color: var(--sd-ink); }
    #typingGame[data-game="sqldetective"] .score-preview-item:hover { transform: none; }
    #typingGame[data-game="sqldetective"] .score-preview-item .score-preview-icon,
    #typingGame[data-game="sqldetective"] .score-preview-item .score-preview-value { color: var(--sd-ink); font-family: var(--sd-type); }
    #typingGame[data-game="sqldetective"] .score-preview-item.global .score-preview-icon,
    #typingGame[data-game="sqldetective"] .score-preview-item.global .score-preview-value { color: var(--sd-red); }
    #typingGame[data-game="sqldetective"] .score-preview-label,
    #typingGame[data-game="sqldetective"] .score-preview-name,
    #typingGame[data-game="sqldetective"] .score-preview-empty { opacity: 1; color: var(--sd-ink2); }
    #typingGame[data-game="sqldetective"] .score-preview-empty p { color: inherit; font-style: italic; }
    #typingGame[data-game="sqldetective"] .score-preview-empty i { opacity: 0.6; color: var(--sd-red); }
    #typingGame[data-game="sqldetective"] .btn-view-leaderboard {
        min-height: 44px; background: transparent; border: 2px solid var(--sd-ink); border-radius: 3px; color: var(--sd-ink); font-family: var(--sd-type);
    }
    #typingGame[data-game="sqldetective"] .btn-view-leaderboard:hover { background: var(--sd-ink); color: #fff6dc; transform: none; box-shadow: none; }

    /* Result: "case closed" stamp over a typed report */
    #typingGame[data-game="sqldetective"] .game-over h2 {
        display: inline-flex; align-items: center; gap: 0.6rem; margin: 0.5rem auto 1rem; padding: 0.35rem 1rem;
        border: 5px double var(--sd-red); border-radius: 4px; transform: rotate(-4deg); mix-blend-mode: multiply;
        color: var(--sd-red); font: 700 clamp(1.35rem, 5vw, 2.2rem) var(--sd-type); letter-spacing: 0.12em; text-transform: uppercase;
    }
    #typingGame[data-game="sqldetective"] .final-score {
        margin: 1rem 0; padding: 1.25rem 1.5rem; text-align: left; background: var(--sd-sheet); border: 1px solid #cdbd92;
        box-shadow: 2px 3px 0 rgba(90, 70, 30, 0.18); color: #1f1a12; font: 0.95rem/1.6 var(--sd-type);
    }
    #typingGame[data-game="sqldetective"] .final-score .score-value { text-align: center; color: var(--sd-ink); font: 700 3rem var(--sd-type); text-shadow: none; }
    #typingGame[data-game="sqldetective"] .final-score .score-label { text-align: center; color: var(--sd-ink2); letter-spacing: 0.2em; }
    #typingGame[data-game="sqldetective"] .score-breakdown { margin: 1rem 0 0.75rem; padding-top: 0.75rem; border-top: 1px dashed #b9a777; overflow-wrap: anywhere; }
    #typingGame[data-game="sqldetective"] .score-breakdown div::before { content: '\\25AA  '; color: var(--sd-red); }
    #typingGame[data-game="sqldetective"] .new-record-banner {
        background: transparent; border: 3px double var(--sd-red); border-radius: 3px; box-shadow: none; animation: none;
        color: var(--sd-red); font-family: var(--sd-type); mix-blend-mode: multiply;
    }
    #typingGame[data-game="sqldetective"] .new-record-banner i { animation: none; }
    #typingGame[data-game="sqldetective"] .btn {
        display: inline-flex; justify-content: center; min-height: 44px; padding: 0.6rem 1.1rem; border-radius: 3px;
        font-family: var(--sd-type); font-weight: 700; font-size: 0.95rem; text-transform: uppercase; letter-spacing: 0.06em;
    }
    #typingGame[data-game="sqldetective"] .btn::before { display: none; }
    #typingGame[data-game="sqldetective"] .btn-secondary { background: var(--sd-sheet); border: 2px solid var(--sd-ink); color: var(--sd-ink); }
    #typingGame[data-game="sqldetective"] .btn-primary { background: var(--sd-ink); border: 2px solid var(--sd-ink); color: #fff6dc; }
    #typingGame[data-game="sqldetective"] .game-actions .btn:hover { background: var(--sd-red); border-color: var(--sd-red); color: #fff3e0; transform: none; box-shadow: none; }

    @media (max-width: 768px) {
        #typingGame[data-game="sqldetective"] .sql-layout { grid-template-columns: minmax(0, 1fr); }
    }
    @media (max-width: 600px) {
        #typingGame[data-game="sqldetective"] { --sd-pad: 0.85rem; }
        #typingGame[data-game="sqldetective"] .terminal-game::before,
        #typingGame[data-game="sqldetective"] .game-over::before { left: 0.75rem; letter-spacing: 0.1em; }
        #typingGame[data-game="sqldetective"] .terminal-objective { grid-template-columns: auto minmax(0, 1fr); }
        #typingGame[data-game="sqldetective"] .hint-btn { grid-column: 1 / -1; justify-self: start; }
        #typingGame[data-game="sqldetective"] .sql-accuse input { flex-basis: 100%; }
    }
    @media (prefers-reduced-motion: reduce) {
        #typingGame[data-game="sqldetective"] *,
        #typingGame[data-game="sqldetective"] *::before,
        #typingGame[data-game="sqldetective"] *::after { animation: none !important; transition: none !important; }
        #typingGame[data-game="sqldetective"] .mode-btn:hover,
        #typingGame[data-game="sqldetective"] .sql-table-chip:hover { transform: none; }
    }
`);

window.SQLDetective = SQLDetective;
window.GameKit.register('sqldetective', SQLDetective);
