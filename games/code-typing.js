// Code Typing (TypingGame). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 1: CODE TYPING
// ===================================

class TypingGame {
    constructor(hub) {
        this.hub = hub;
        this.score = 0;
        this.timeLeft = 60;
        this.isPlaying = false;
        this.currentCode = '';
        this.currentIndex = 0;
        this.timer = null;
        this.accuracy = 100;
        this.totalTyped = 0;
        this.errors = 0;
        this.scoreManager = new HighScoreManager('typingGame');
        this.deck = []; // shuffled snippet order, refilled when exhausted
        
        this.codeSnippets = [
            'function hello() { return "world"; }',
            'const array = [1, 2, 3].map(x => x * 2);',
            'class Component extends React.Component { }',
            'async function fetchData() { await api.get(); }',
            'let value = a > b ? a : b;',
            'document.querySelector(".className");',
            'const { name, age } = person;',
            'arr.filter(x => x > 5).sort((a,b) => a-b);',
            'const promise = new Promise(resolve => {});',
            'export default function App() { return <div/>; }',
            'import React, { useState } from "react";',
            'npm install --save-dev package-name',
            'git commit -m "feat: add new feature"',
            'console.log("Hello, World!");',
            'setTimeout(() => { console.log("tick"); }, 1000);',
            'const sum = numbers.reduce((a, b) => a + b, 0);',
            'try { riskyOperation(); } catch(e) { }',
            'for (let i = 0; i < 10; i++) { }',
            'while (condition) { doSomething(); }',
            'const obj = { ...spread, key: value };',
            'const [count, setCount] = useState(0);',
            'fetch(url).then(res => res.json());',
            'const unique = [...new Set(items)];',
            'if (x !== null && x !== undefined) { }',
            'localStorage.setItem("theme", "dark");',
            'const sorted = [...arr].sort((a, b) => a - b);',
            'window.addEventListener("resize", onResize);',
            'const { data } = await axios.get("/api/users");',
            'element.classList.toggle("active");',
            'return items.find(item => item.id === id);',
            'JSON.stringify(payload, null, 2);',
            'const total = price * qty * (1 + taxRate);',
            'def greet(name): return f"Hello, {name}"',
            'for i in range(10): print(i * i)',
            'squares = [x ** 2 for x in range(20)]',
            'with open("data.csv") as f: rows = f.readlines()',
            'from sklearn.model_selection import train_test_split',
            'model.fit(training_features, training_labels)',
            'SELECT name, email FROM users WHERE active = 1;',
            'UPDATE orders SET status = \'shipped\' WHERE id = 42;',
            'git checkout -b feature/login-page',
            'git rebase -i HEAD~3',
            'docker run -p 8080:80 nginx:latest',
            'npx create-react-app my-app --template typescript',
            '<button class="btn" onclick="save()">Save</button>',
            '<img src="logo.png" alt="Company logo" />',
            '.container { display: flex; gap: 1rem; }',
            '@media (max-width: 768px) { .nav { display: none; } }',
            'body { margin: 0; font-family: sans-serif; }',
            'public static void main(String[] args) { }'
        ];
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        
        // Get high scores (async because it fetches from Firebase)
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch
        
        this.hub.container.innerHTML = `
            <div class="typing-game glass-effect">
                <div class="game-header">
                    <button class="btn-back" onclick="gameHub.backToMenu()">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <h3><i class="fas fa-keyboard"></i> Code Typing Challenge</h3>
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
                
                <div class="game-stats-row">  
                    <div class="stat-box">
                        <i class="fas fa-star"></i>
                        <div>
                            <div class="stat-value" id="gameScore">0</div>
                            <div class="stat-label">Score</div>
                        </div>
                    </div>
                    <div class="stat-box">
                        <i class="fas fa-clock"></i>
                        <div>
                            <div class="stat-value" id="gameTime">60</div>
                            <div class="stat-label">Seconds</div>
                        </div>
                    </div>
                    <div class="stat-box">
                        <i class="fas fa-crosshairs"></i>
                        <div>
                            <div class="stat-value" id="gameAccuracy">100</div>
                            <div class="stat-label">Accuracy%</div>
                        </div>
                    </div>
                </div>
                
                <div class="game-content" id="gameContent">
                    <div class="game-start-screen">
                        <div class="game-icon-large">
                            <i class="fas fa-code"></i>
                        </div>
                        <h4>Speed Typing Challenge</h4>
                        <p class="game-description">Type code snippets as fast and accurately as you can!</p>
                        
                        ${highScoreHTML}
                        
                        <button class="btn-game-start" id="startTyping">
                            <i class="fas fa-play"></i>
                            <span>Start Challenge</span>
                        </button>
                        <div class="game-rules">
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Type exactly as shown</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Longer snippets are worth more points</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>60 seconds on the clock</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        document.getElementById('startTyping').addEventListener('click', () => this.startGame());
        document.getElementById('btnSetName').addEventListener('click', () => {
            const name = this.scoreManager.promptForName();
            document.getElementById('playerNameDisplay').textContent = name;
        });
    }
    
    startTimer() {
        clearInterval(this.timer); // never let two clocks run at once
        this.timer = setInterval(() => {
            this.timeLeft--;
            document.getElementById('gameTime').textContent = Math.max(0, this.timeLeft);
            
            if (this.timeLeft <= 0) {
                this.endGame();
            } else if (this.timeLeft <= 10) {
                document.getElementById('gameTime').style.color = '#ff0000';
            }
        }, 1000);
    }
    
    // Deal snippets from a shuffled deck so lines don't repeat until all 50 are used.
    _nextSnippet() {
        if (this.deck.length === 0) {
            this.deck = [...this.codeSnippets.keys()];
            for (let i = this.deck.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
            }
            // fresh deck must not open with the line just played
            if (this.codeSnippets[this.deck[this.deck.length - 1]] === this.currentCode) {
                this.deck.unshift(this.deck.pop());
            }
        }
        return this.codeSnippets[this.deck.pop()];
    }
    
    // Editor tab name for the snippet's language (display only).
    _fileName(code) {
        if (/^(SELECT|UPDATE)\b/.test(code)) return 'query.sql';
        if (/^(git|npm|npx|docker)\b/.test(code)) return 'terminal.sh';
        if (/^(def|for i in|squares|with open|from|model\.)/.test(code)) return 'main.py';
        if (code.startsWith('<')) return 'index.html';
        if (/^([.@]|body\b)/.test(code)) return 'styles.css';
        if (code.startsWith('public ')) return 'Main.java';
        return 'snippet.js';
    }
    
    loadNextCode() {
        this.currentCode = this._nextSnippet();
        this.currentIndex = 0;
        this.typoSounded = false;
        this.lineNo = (this.lineNo || 0) + 1;
        
        const content = document.getElementById('gameContent');
        content.innerHTML = `
            <div class="game-active">
                <div class="code-display">
                    <div class="tt-tabs" aria-hidden="true">
                        <span class="tt-tab"><i class="fas fa-file-code"></i> ${this._fileName(this.currentCode)}</span>
                    </div>
                    <div class="tt-editor">
                        <div class="tt-gutter" aria-hidden="true">${this.lineNo}</div>
                        <div class="code-text" id="codeText"></div>
                    </div>
                </div>
                <input 
                    type="text" 
                    class="code-input" 
                    id="codeInput" 
                    placeholder="Start typing..."
                    autocomplete="off"
                    spellcheck="false"
                >
                <div class="game-progress">
                    <div class="progress-bar">
                        <div class="progress-fill" id="progressFill"></div>
                    </div>
                </div>
            </div>
        `;
        
        this.updateCodeDisplay();
        
        const input = document.getElementById('codeInput');
        input.focus();
        input.addEventListener('input', (e) => this.handleInput(e));
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.checkCode();
            }
        });
    }
    
    // `typed` > currentIndex means the input has gone wrong from currentIndex on: those chars show as errors.
    updateCodeDisplay(typed = this.currentIndex) {
        const display = document.getElementById('codeText');
        if (!display) return;
        
        let html = '';
        for (let i = 0; i < this.currentCode.length; i++) {
            const char = this.currentCode[i];
            if (i < this.currentIndex) {
                html += `<span class="char-correct">${char}</span>`;
            } else if (i < typed) {
                html += `<span class="char-error">${char}</span>`;
            } else if (i === typed) {
                html += `<span class="char-current">${char}</span>`;
            } else {
                html += `<span class="char-pending">${char}</span>`;
            }
        }
        
        display.innerHTML = html;
    }
    
    handleInput(e) {
        const input = e.target.value;
        
        if (input === this.currentCode.substring(0, input.length)) {
            this.currentIndex = input.length;
            this.typoSounded = false;
            this.updateCodeDisplay();
            this.updateProgress();
            
            if (input === this.currentCode) {
                this.checkCode();
            } else if (input.length > 0) {
                GameKit.sfx('key');
            }
        } else {
            // Wrong character
            this.updateCodeDisplay(input.length);
            if (!this.typoSounded) GameKit.sfx('wrong'); // once per slip, not on every key typed past it
            this.typoSounded = true;
            e.target.classList.add('shake');
            setTimeout(() => e.target.classList.remove('shake'), 500);
        }
    }
    
    updateProgress() {
        const progress = (this.currentIndex / this.currentCode.length) * 100;
        const fill = document.getElementById('progressFill');
        if (fill) fill.style.width = `${progress}%`;
    }
    
    checkCode() {
        const input = document.getElementById('codeInput');
        if (input.value === this.currentCode) {
            // longer snippets pay more (~1 pt per 3 chars, min 5)
            this.score += Math.max(5, Math.round(this.currentCode.length / 3));
            this.updateScore();
            GameKit.sfx('correct');
            
            input.classList.add('correct-flash');
            setTimeout(() => {
                input.classList.remove('correct-flash');
                if (this.isPlaying) this.loadNextCode(); // clock may have run out mid-flash
            }, 300);
        }
    }
    
    updateScore() {
        document.getElementById('gameScore').textContent = this.score;
    }
    
    endGame() {
        if (!this.isPlaying) return; // a stray tick must not rebuild this screen
        this.isPlaying = false;
        clearInterval(this.timer);
        this.timer = null;
        
        // Partial credit: a clean prefix of the unfinished line earns its share
        // of that line's points; any wrong character in the box earns nothing.
        this.lastPartial = 0;
        const inputEl = document.getElementById('codeInput');
        if (inputEl && this.currentCode) {
            const typed = inputEl.value;
            if (typed.length > 0 && typed.length < this.currentCode.length &&
                typed === this.currentCode.substring(0, typed.length)) {
                const full = Math.max(5, Math.round(this.currentCode.length / 3));
                this.lastPartial = Math.round(full * typed.length / this.currentCode.length);
                this.score += this.lastPartial;
                this.updateScore();
            }
        }
        
        // Save local high score
        const isNewRecord = this.scoreManager.saveLocalHighScore(this.score);
        const personalBest = this.scoreManager.getLocalHighScore();
        
        // Submit to global leaderboard (async, but we don't wait for it)
        this.scoreManager.submitGlobalScore(this.score).then(success => {
            if (success) {
                console.log('✅ Score submitted to global leaderboard!');
            }
        });
        
        const content = document.getElementById('gameContent');
        content.innerHTML = `
            <div class="game-end">
                ${isNewRecord ? `
                    <div class="new-record-banner">
                        <i class="fas fa-trophy"></i>
                        <span>NEW PERSONAL RECORD!</span>
                        <i class="fas fa-star"></i>
                    </div>
                ` : ''}
                <div class="game-icon ${this.score > 50 ? 'success' : ''}">
                    <i class="fas fa-${this.score > 50 ? 'trophy' : 'flag-checkered'}"></i>
                </div>
                <h4>Game Over!</h4>
                <div class="final-score">
                    <div class="score-value">${this.score}</div>
                    <div class="score-label">Your Score</div>
                </div>
                ${this.lastPartial > 0 ? `
                    <div class="highscore-info">
                        <i class="fas fa-battery-half"></i>
                        <span>Includes +${this.lastPartial} partial credit for your last line</span>
                    </div>
                ` : ''}
                ${personalBest && !isNewRecord ? `
                    <div class="highscore-info">
                        <i class="fas fa-medal"></i> 
                        <span>Personal Best: ${personalBest.score} by ${personalBest.name}</span>
                    </div>
                ` : ''}
                <div class="score-rating">
                    ${this.getRating()}
                </div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>
                    <button class="btn btn-primary" id="playAgain">
                        <span>Play Again</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
        
        document.getElementById('playAgain')?.addEventListener('click', () => this.start());
        
        this.hub.endSound(this.score > 0);
    }
    
    getRating() {
        if (this.score >= 100) return '🏆 Master Coder!';
        if (this.score >= 70) return '⭐ Expert!';
        if (this.score >= 50) return '👍 Great Job!';
        if (this.score >= 30) return '👌 Good Effort!';
        return '💪 Keep Practicing!';
    }
    
    startGame() {
        this.score = 0;
        this.timeLeft = 60;
        this.isPlaying = true;
        this.errors = 0;
        this.totalTyped = 0;
        this.accuracy = 100;
        this.deck = []; // reshuffle the snippet order each game
        this.lineNo = 0;
        
        this.updateScore();
        this.loadNextCode();
        this.startTimer();
    }
    
    cleanup() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.isPlaying = false;
    }
}

// Theme: minimal typing-test look (dim untyped text, blinking caret) inside a code-editor pane.
// Light palette in Formal mode, dark palette in Creative mode.
window.GameKit.style('typing-theme', `
    #typingGame[data-game="typing"] {
        --tt-bg: #323437; --tt-editor: #2a2c2f; --tt-tabbar: #252729; --tt-btn: #3a3d41; --tt-btn-hover: #46494e;
        --tt-text: #d1d0c5; --tt-bright: #f4f3ec; --tt-sub: #a3a5aa; --tt-dim: #9a9ca1;
        --tt-accent: #e2b714; --tt-accent-text: #e2b714; --tt-on-accent: #1d1e20; --tt-caret: #e2b714;
        --tt-err: #f7768e; --tt-err-bg: rgba(247, 118, 142, 0.14); --tt-line: rgba(255, 255, 255, 0.08); --tt-gutter: #e8e6dc;
        --tt-mono: ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
        --tt-sans: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        background: var(--tt-bg);
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        scrollbar-color: var(--tt-btn-hover) transparent;
    }
    body.light-theme #typingGame[data-game="typing"] {
        --tt-bg: #e1e1e3; --tt-editor: #ffffff; --tt-tabbar: #ececee; --tt-btn: #d1d1d5; --tt-btn-hover: #b9b9be;
        --tt-text: #323437; --tt-bright: #18191b; --tt-sub: #55575c; --tt-dim: #6c6e73;
        --tt-accent-text: #7a5c00; --tt-caret: #b58900;
        --tt-err: #c62828; --tt-err-bg: rgba(198, 40, 40, 0.1); --tt-line: rgba(0, 0, 0, 0.1); --tt-gutter: #0b216f;
    }
    #typingGame[data-game="typing"] .typing-game {
        max-width: 920px; background: transparent; border: 0; box-shadow: none;
        -webkit-backdrop-filter: none; backdrop-filter: none;
        color: var(--tt-text); font-family: var(--tt-mono); scrollbar-color: var(--tt-btn-hover) transparent;
    }
    #typingGame[data-game="typing"] .game-header { flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.5rem; border-bottom-color: var(--tt-line); }
    #typingGame[data-game="typing"] .game-header h3 { font-family: var(--tt-mono); font-size: clamp(1rem, 3.2vw, 1.25rem); font-weight: 600; color: var(--tt-text); }
    #typingGame[data-game="typing"] .game-header h3 i,
    #typingGame[data-game="typing"] .game-icon-large,
    #typingGame[data-game="typing"] .rule-item i,
    #typingGame[data-game="typing"] .stat-value { color: var(--tt-accent-text); }
    #typingGame[data-game="typing"] .btn-back,
    #typingGame[data-game="typing"] .game-close,
    #typingGame[data-game="typing"] .btn-player-name {
        min-width: 40px; min-height: 40px; border: 0; border-radius: 8px; background: transparent;
        color: var(--tt-sub); font-family: var(--tt-mono); transform: none;
        transition: background-color 0.15s ease, color 0.15s ease;
    }
    #typingGame[data-game="typing"] .btn-back:hover,
    #typingGame[data-game="typing"] .game-close:hover,
    #typingGame[data-game="typing"] .btn-player-name:hover { background: var(--tt-btn); color: var(--tt-text); transform: none; }
    #typingGame[data-game="typing"] .btn-game-start,
    #typingGame[data-game="typing"] .btn-view-leaderboard,
    #typingGame[data-game="typing"] .game-actions .btn {
        min-height: 44px; padding: 0.7rem 1.5rem; border: 0; border-radius: 8px; box-shadow: none; transform: none;
        background: var(--tt-btn); color: var(--tt-text); font-family: var(--tt-mono); font-size: 1rem; font-weight: 500;
        transition: background-color 0.15s ease, color 0.15s ease;
    }
    #typingGame[data-game="typing"] .btn-game-start { margin-top: 0.5rem; padding: 0.85rem 2.25rem; }
    #typingGame[data-game="typing"] .btn::before { display: none; }
    #typingGame[data-game="typing"] .btn-game-start:hover,
    #typingGame[data-game="typing"] .btn-view-leaderboard:hover,
    #typingGame[data-game="typing"] .game-actions .btn:hover { background: var(--tt-text); color: var(--tt-bg); transform: none; box-shadow: none; }
    #typingGame[data-game="typing"] button:focus-visible { outline: 2px solid var(--tt-caret); outline-offset: 2px; }
    #typingGame[data-game="typing"] .game-stats-row { flex-direction: row; flex-wrap: wrap; gap: 0.75rem 2.5rem; margin-bottom: 1.5rem; }
    #typingGame[data-game="typing"] .stat-box { flex: 0 0 auto; gap: 0.75rem; padding: 0; background: none; border: 0; border-radius: 0; font-family: var(--tt-mono); }
    #typingGame[data-game="typing"] .stat-box i { font-size: 1rem; color: var(--tt-sub); }
    #typingGame[data-game="typing"] .stat-value { font-family: var(--tt-mono); font-size: 2rem; font-weight: 500; font-variant-numeric: tabular-nums; }
    #typingGame[data-game="typing"] .stat-label { color: var(--tt-sub); font-size: 0.75rem; letter-spacing: 0.04em; text-transform: lowercase; }
    #typingGame[data-game="typing"] #gameTime[style*="color"] { color: var(--tt-err) !important; }
    #typingGame[data-game="typing"] .game-start-screen { padding: 1.5rem 0.5rem; color: var(--tt-text); }
    #typingGame[data-game="typing"] .game-icon-large { font-size: 3.25rem; margin-bottom: 1rem; animation: none; }
    #typingGame[data-game="typing"] .game-start-screen h4,
    #typingGame[data-game="typing"] .game-end h4 { font-family: var(--tt-mono); font-size: clamp(1.35rem, 4vw, 1.75rem); font-weight: 600; color: var(--tt-text); }
    #typingGame[data-game="typing"] .game-description,
    #typingGame[data-game="typing"] .rule-item { color: var(--tt-sub); font-size: 1rem; }
    #typingGame[data-game="typing"] .highscore-preview { margin: 1.5rem 0 0.5rem; padding: 0; background: none; border: 0; }
    #typingGame[data-game="typing"] .score-preview-item { background: var(--tt-editor); border: 1px solid var(--tt-line); border-radius: 8px; transform: none; }
    #typingGame[data-game="typing"] .score-preview-icon { color: var(--tt-sub); opacity: 1; }
    #typingGame[data-game="typing"] .score-preview-value { color: var(--tt-accent-text); font-family: var(--tt-mono); font-weight: 500; }
    #typingGame[data-game="typing"] .score-preview-label,
    #typingGame[data-game="typing"] .score-preview-name,
    #typingGame[data-game="typing"] .score-preview-empty { color: var(--tt-sub); opacity: 1; }
    #typingGame[data-game="typing"] .score-preview-empty p { color: var(--tt-sub); font-family: var(--tt-mono); }
    #typingGame[data-game="typing"] .score-preview-empty i { color: var(--tt-accent-text); opacity: 1; }
    #typingGame[data-game="typing"] .game-active { gap: 1rem; }
    #typingGame[data-game="typing"] .code-display { padding: 0; min-height: 0; overflow: hidden; background: var(--tt-editor); border: 1px solid var(--tt-line); border-radius: 10px; }
    #typingGame[data-game="typing"] .tt-tabs { display: flex; background: var(--tt-tabbar); border-bottom: 1px solid var(--tt-line); }
    #typingGame[data-game="typing"] .tt-tab {
        display: inline-flex; align-items: center; gap: 0.45rem; margin-bottom: -1px; padding: 0.5rem 1rem;
        background: var(--tt-editor); border-top: 2px solid var(--tt-caret); color: var(--tt-text); font: 0.8rem/1.2 var(--tt-sans);
    }
    #typingGame[data-game="typing"] .tt-tab i { color: var(--tt-accent-text); }
    #typingGame[data-game="typing"] .tt-editor { display: flex; align-items: flex-start; padding: 1.25rem 1.25rem 1.5rem 0; }
    #typingGame[data-game="typing"] .tt-gutter,
    #typingGame[data-game="typing"] .code-text { font-family: var(--tt-mono); font-size: clamp(1.05rem, 2.8vw, 1.55rem); line-height: 1.75; }
    #typingGame[data-game="typing"] .tt-gutter { flex: 0 0 3.5rem; padding-right: 1.25rem; text-align: right; color: var(--tt-gutter); user-select: none; }
    #typingGame[data-game="typing"] .code-text { flex: 1; min-width: 0; color: var(--tt-dim); white-space: pre-wrap; overflow-wrap: anywhere; }
    #typingGame[data-game="typing"] .char-pending { color: var(--tt-dim); background: none; }
    #typingGame[data-game="typing"] .char-correct { color: var(--tt-bright); background: none; }
    #typingGame[data-game="typing"] .char-error {
        color: var(--tt-err); background: var(--tt-err-bg); border-radius: 2px;
        text-decoration-line: underline; text-decoration-color: var(--tt-err); text-decoration-thickness: 2px; text-underline-offset: 0.22em;
    }
    #typingGame[data-game="typing"] .char-current { position: relative; color: var(--tt-dim); background: none; animation: none; }
    #typingGame[data-game="typing"] .char-current::before {
        content: ''; position: absolute; left: -1px; top: 0.2em; bottom: 0.2em; width: 2px; border-radius: 2px;
        background: var(--tt-caret); animation: tt-caret 1s step-end infinite;
    }
    @keyframes tt-caret { 50% { opacity: 0; } }
    #typingGame[data-game="typing"] .code-input {
        min-height: 48px; padding: 0.75rem 1rem; background: var(--tt-editor); border: 1px solid var(--tt-line); border-radius: 8px;
        color: var(--tt-text); caret-color: var(--tt-caret); font-family: var(--tt-mono); font-size: 1.05rem; box-shadow: none;
    }
    #typingGame[data-game="typing"] .code-input::placeholder { color: var(--tt-dim); opacity: 1; }
    #typingGame[data-game="typing"] .code-input:focus { outline: none; border-color: var(--tt-caret); box-shadow: 0 0 0 1px var(--tt-caret); }
    #typingGame[data-game="typing"] .code-input.correct-flash { animation: tt-ok 0.3s ease; }
    @keyframes tt-ok { 50% { box-shadow: 0 0 0 4px var(--tt-caret); } }
    #typingGame[data-game="typing"] .progress-bar { height: 4px; background: var(--tt-line); border-radius: 2px; }
    #typingGame[data-game="typing"] .progress-fill { background: var(--tt-caret); transition: width 0.15s linear; }
    #typingGame[data-game="typing"] .game-end { padding: 1.5rem 0.5rem; }
    #typingGame[data-game="typing"] .game-icon { width: 72px; height: 72px; background: var(--tt-editor); border: 1px solid var(--tt-line); box-shadow: none; animation: none; }
    #typingGame[data-game="typing"] .game-icon i { font-size: 2rem; color: var(--tt-sub); }
    #typingGame[data-game="typing"] .game-icon.success i { color: var(--tt-accent-text); }
    #typingGame[data-game="typing"] .final-score { margin: 1rem 0; }
    #typingGame[data-game="typing"] .score-value {
        font-family: var(--tt-mono); font-size: clamp(3.5rem, 12vw, 5.5rem); font-weight: 500; line-height: 1;
        color: var(--tt-accent-text); text-shadow: none;
    }
    #typingGame[data-game="typing"] .score-label { color: var(--tt-sub); font-size: 0.95rem; text-transform: lowercase; }
    #typingGame[data-game="typing"] .score-rating { color: var(--tt-text); font-size: 1.1rem; font-weight: 500; }
    #typingGame[data-game="typing"] .highscore-info { background: var(--tt-editor); border: 1px solid var(--tt-line); border-radius: 8px; color: var(--tt-text); font-weight: 500; }
    #typingGame[data-game="typing"] .highscore-info i { color: var(--tt-accent-text); }
    #typingGame[data-game="typing"] .new-record-banner {
        background: var(--tt-accent); color: var(--tt-on-accent); box-shadow: none; border-radius: 8px; font-family: var(--tt-mono); font-size: 1rem;
    }
    @media (max-width: 480px) {
        #typingGame[data-game="typing"] .typing-game { padding: 0.75rem; }
        #typingGame[data-game="typing"] .game-stats-row { gap: 0.5rem 1.25rem; }
        #typingGame[data-game="typing"] .stat-value { font-size: 1.5rem; }
        #typingGame[data-game="typing"] .tt-editor { padding: 1rem 0.75rem 1.1rem 0; }
        #typingGame[data-game="typing"] .tt-gutter { flex-basis: 2.25rem; padding-right: 0.75rem; }
        #typingGame[data-game="typing"] .game-actions .btn { flex: 1 1 100%; justify-content: center; }
    }
    @media (prefers-reduced-motion: reduce) {
        #typingGame[data-game="typing"] .typing-game,
        #typingGame[data-game="typing"] .game-end,
        #typingGame[data-game="typing"] .char-current::before,
        #typingGame[data-game="typing"] .code-input,
        #typingGame[data-game="typing"] .new-record-banner,
        #typingGame[data-game="typing"] .new-record-banner i { animation: none; }
        #typingGame[data-game="typing"] * { transition: none; }
    }
`);

window.TypingGame = TypingGame;
window.GameKit.register('typing', TypingGame);
