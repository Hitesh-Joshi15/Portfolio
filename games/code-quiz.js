// Code Quiz (CodeQuiz). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 4: CODE QUIZ
// ===================================

class CodeQuiz {
    static ROUND_SIZE = 11;

    constructor(hub) {
        this.hub = hub;
        this.score = 0;
        this.currentQuestion = 0;
        this.scoreManager = new HighScoreManager('codeQuiz');
        this.round = []; // built fresh each game from the question bank
        this.history = []; // per-question right/wrong, drives the ladder
        this.ended = false; // end sound plays once per run
        this.nextTimer = null;
    }

    // Question bank lives in quiz-questions.js (options[0] = correct there).
    get bank() {
        return window.QUIZ_QUESTIONS || [];
    }

    _shuffle(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    _esc(s) {
        const d = document.createElement('div');
        d.textContent = s;
        return d.innerHTML;
    }

    // Pick ROUND_SIZE questions round-robin across shuffled categories so every
    // language is represented, then shuffle play order and each option list.
    _buildRound() {
        const byCat = new Map();
        this.bank.forEach((q) => {
            if (!byCat.has(q.cat)) byCat.set(q.cat, []);
            byCat.get(q.cat).push(q);
        });
        const cats = this._shuffle([...byCat.keys()]);
        byCat.forEach((pool) => this._shuffle(pool));

        const picked = [];
        let guard = 0;
        while (picked.length < CodeQuiz.ROUND_SIZE && guard < 1000) {
            const pool = byCat.get(cats[guard % cats.length]);
            if (pool && pool.length) picked.push(pool.pop());
            guard++;
        }
        this._shuffle(picked);

        this.round = picked.map((src) => {
            const options = this._shuffle([...src.options]);
            return {
                cat: src.cat,
                question: src.q,
                options,
                correct: options.indexOf(src.options[0])
            };
        });
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        
        // Get high scores (async because it fetches from Firebase)
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch
        
        this.hub.container.innerHTML = `
            <div class="quiz-game glass-effect">
                <div class="game-header">
                    <button class="btn-back" onclick="gameHub.backToMenu()">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <h3><i class="fas fa-question-circle"></i> Code Quiz</h3>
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
                        <i class="fas fa-trophy"></i>
                        <div>
                            <div class="stat-value" id="quizScore">0</div>
                            <div class="stat-label">Score</div>
                        </div>
                    </div>
                    <div class="stat-box">
                        <i class="fas fa-list-ol"></i>
                        <div>
                            <div class="stat-value" id="quizProgress">0/${CodeQuiz.ROUND_SIZE}</div>
                            <div class="stat-label">Progress</div>
                        </div>
                    </div>
                </div>
                
                <div class="game-content" id="quizContent">
                    <div class="game-start-screen">
                        <div class="game-icon-large">
                            <i class="fas fa-graduation-cap"></i>
                        </div>
                        <h4>Programming Quiz</h4>
                        <p class="game-description">HTML, CSS, JavaScript, Python, C, C++, Java, AI &amp; ML — a fresh mix every round!</p>
                        
                        ${highScoreHTML}
                        
                        <button class="btn-game-start" id="startQuiz">
                            <i class="fas fa-play"></i>
                            <span>Start Quiz</span>
                        </button>
                        <div class="quiz-info">
                            <p><i class="fas fa-check-circle"></i> ${CodeQuiz.ROUND_SIZE} random questions from a pool of ${this.bank.length}</p>
                            <p><i class="fas fa-check-circle"></i> Every major language, every round</p>
                            <p><i class="fas fa-check-circle"></i> Answer positions shuffle each game</p>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        document.getElementById('startQuiz').addEventListener('click', () => this.startGame());
        document.getElementById('btnSetName').addEventListener('click', () => {
            const name = this.scoreManager.promptForName();
            document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
        });
    }
    
    startGame() {
        if (!this.bank.length) {
            document.getElementById('quizContent').innerHTML =
                '<p class="game-description">Question bank failed to load — refresh the page and try again.</p>';
            return;
        }
        this.score = 0;
        this.currentQuestion = 0;
        this.history = [];
        this.ended = false;
        this._buildRound();
        this.showQuestion();
    }
    
    showQuestion() {
        if (this.currentQuestion >= this.round.length) {
            this.endGame();
            return;
        }
        
        const q = this.round[this.currentQuestion];
        const content = document.getElementById('quizContent');
        const rungs = this.round.map((_, i) => {
            const state = i < this.currentQuestion ? (this.history[i] ? 'is-won' : 'is-lost')
                : (i === this.currentQuestion ? 'is-current' : '');
            return `<li class="${state}" data-rung="${i}"><span>Q${i + 1}</span><b></b></li>`;
        }).reverse().join('');
        
        content.innerHTML = `
            <div class="qz-stage">
                <div class="quiz-question">
                    <div class="question-number">Question ${this.currentQuestion + 1} of ${this.round.length} &middot; ${this._esc(q.cat)}</div>
                    <h4 class="question-text">${this._esc(q.question)}</h4>
                    <div class="quiz-options">
                        ${q.options.map((option, index) => `
                            <button class="quiz-option" data-index="${index}">
                                <span class="option-letter">${String.fromCharCode(65 + index)}</span>
                                <span class="option-text">${this._esc(option)}</span>
                            </button>
                        `).join('')}
                    </div>
                </div>
                <ol class="qz-ladder" aria-hidden="true">${rungs}</ol>
            </div>
        `;
        
        document.querySelectorAll('.quiz-option').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const selectedIndex = parseInt(e.currentTarget.dataset.index);
                this.checkAnswer(selectedIndex, e.currentTarget);
            });
        });
        
        this.updateStats();
    }
    
    checkAnswer(selected, button) {
        const correct = this.round[this.currentQuestion].correct;
        const isCorrect = selected === correct;
        
        button.classList.add('selected'); // theme shows a gold "locked in" beat before the reveal
        this.history[this.currentQuestion] = isCorrect;
        const rung = document.querySelector(`.qz-ladder [data-rung="${this.currentQuestion}"]`);
        if (rung) rung.classList.add(isCorrect ? 'is-won' : 'is-lost');
        
        document.querySelectorAll('.quiz-option').forEach(btn => {
            btn.disabled = true;
            const index = parseInt(btn.dataset.index);
            if (index === correct) {
                btn.classList.add('correct');
            } else if (index === selected && !isCorrect) {
                btn.classList.add('incorrect');
            }
        });
        
        if (isCorrect) {
            this.score++;
            GameKit.sfx('correct');
        } else {
            GameKit.sfx('wrong');
        }
        
        this.updateStats();
        
        this.nextTimer = setTimeout(() => {
            this.currentQuestion++;
            this.showQuestion();
        }, 1500);
    }
    
    updateStats() {
        document.getElementById('quizScore').textContent = this.score;
        document.getElementById('quizProgress').textContent = `${this.currentQuestion}/${this.round.length}`;
    }
    
    endGame() {
        this.updateStats(); // show 11/11 instead of freezing at 10/11
        if (!this.ended) {
            this.ended = true;
            this.hub.endSound(this.score > 0);
        }
        const percentage = Math.round((this.score / this.round.length) * 100);
        const isNewRecord = this.scoreManager.saveLocalHighScore(this.score);
        const personalBest = this.scoreManager.getLocalHighScore();
        
        // Submit to global leaderboard
        this.scoreManager.submitGlobalScore(this.score)
            .then(success => {
                if (success) {
                    console.log('✅ Score submitted to global leaderboard');
                }
            })
            .catch(err => {
                console.warn('⚠️ Failed to submit score:', err);
            });
        
        const content = document.getElementById('quizContent');
        
        content.innerHTML = `
            <div class="game-end">
                ${isNewRecord ? `
                    <div class="new-record-banner">
                        <i class="fas fa-trophy"></i>
                        <span>NEW PERSONAL RECORD!</span>
                        <i class="fas fa-star"></i>
                    </div>
                ` : ''}
                <div class="game-icon ${percentage >= 70 ? 'success' : ''}">
                    <i class="fas fa-${percentage >= 70 ? 'trophy' : 'medal'}"></i>
                </div>
                <h4>Quiz Complete!</h4>
                <div class="quiz-result">
                    <div class="result-circle">
                        <svg width="150" height="150">
                            <circle cx="75" cy="75" r="65" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="10"/>
                            <circle cx="75" cy="75" r="65" fill="none" stroke="var(--primary-color)" stroke-width="10"
                                stroke-dasharray="${2 * Math.PI * 65}" 
                                stroke-dashoffset="${2 * Math.PI * 65 * (1 - percentage/100)}"
                                transform="rotate(-90 75 75)"/>
                        </svg>
                        <div class="result-percentage">${percentage}%</div>
                    </div>
                </div>
                <div class="final-stats-grid">
                    <div class="stat-item">
                        <div class="stat-value">${this.score}</div>
                        <div class="stat-label">Correct</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-value">${this.round.length - this.score}</div>
                        <div class="stat-label">Wrong</div>
                    </div>
                </div>
                <div class="score-rating">${this.getRating(percentage)}</div>
                ${personalBest > 0 && !isNewRecord ? `
                    <div class="highscore-info">
                        <i class="fas fa-medal"></i> Personal Best: ${personalBest} correct
                    </div>
                ` : ''}
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.quiz.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                    <button class="btn btn-primary" id="playAgain">
                        <span>Try Again</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
        
        document.getElementById('playAgain').addEventListener('click', () => this.startGame());
    }
    
    getRating(percentage) {
        if (percentage === 100) return '🏆 Perfect Score!';
        if (percentage >= 80) return '⭐ Excellent!';
        if (percentage >= 60) return '👍 Good Job!';
        if (percentage >= 40) return '👌 Not Bad!';
        return '💪 Keep Learning!';
    }
    
    cleanup() {
        // A pending "next question" must not finish the run after the player left.
        clearTimeout(this.nextTimer);
    }
}

// Theme: TV quiz-show stage — spotlit studio, lozenge answer panels on a rail,
// gold "locked in" beat before the green/red reveal, money-ladder progress column.
window.GameKit.style('quiz-theme', `
    #typingGame[data-game="quiz"] {
        --qz-ink: #f4f1ff; --qz-muted: #c3bdec; --qz-accent: #ffc94a; --qz-head: #ffffff; --qz-focus: #ffc531;
        --qz-panel: linear-gradient(180deg, rgba(18, 13, 66, 0.92), rgba(6, 5, 30, 0.95)); --qz-panel-line: rgba(170, 160, 255, 0.35);
        --qz-card: rgba(0, 0, 0, 0.3); --qz-card-line: rgba(255, 201, 74, 0.45);
        --qz-gold: #ffc531; --qz-gold-hi: #ffe58a; --qz-on-gold: #1a1200;
        --qz-gold-fill: linear-gradient(180deg, #ffe58a, #ffc531 55%, #e9a400);
        --qz-navy-fill: linear-gradient(180deg, #1d1d78, #0b0b3d 55%, #14145a);
        --qz-rail: rgba(186, 196, 255, 0.55); --qz-rail-x: 14px; --qz-tip: 22px;
        --qz-edge: linear-gradient(180deg, #e3e7ff, #7c86e6 50%, #3b3f9e);
        --qz-fill: var(--qz-navy-fill);
        --qz-sans: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        --qz-show: 'Rajdhani', system-ui, 'Segoe UI', sans-serif;
        background:
            radial-gradient(ellipse 55% 40% at 50% -6%, rgba(150, 130, 255, 0.5), transparent 70%),
            repeating-conic-gradient(from 90deg at 50% -12%, rgba(255, 255, 255, 0.035) 0deg 3deg, transparent 3deg 11deg),
            radial-gradient(ellipse 80% 50% at 50% 115%, rgba(80, 40, 190, 0.55), transparent 70%),
            linear-gradient(180deg, #140b40, #05041a);
        -webkit-backdrop-filter: none; backdrop-filter: none;
    }
    body.light-theme #typingGame[data-game="quiz"] {
        --qz-ink: #1b1446; --qz-muted: #463f7a; --qz-accent: #7a4a00; --qz-head: #22176b; --qz-focus: #5b2fd6;
        --qz-panel: linear-gradient(180deg, rgba(255, 255, 255, 0.95), rgba(244, 240, 255, 0.95)); --qz-panel-line: #c9bdf0;
        --qz-card: #ffffff; --qz-card-line: #c8b6f0; --qz-rail: rgba(60, 64, 150, 0.45);
        background:
            radial-gradient(ellipse 55% 40% at 50% -6%, #ffffff, transparent 70%),
            repeating-conic-gradient(from 90deg at 50% -12%, rgba(90, 70, 200, 0.05) 0deg 3deg, transparent 3deg 11deg),
            linear-gradient(180deg, #ece8ff, #cdc4f3);
    }
    #typingGame[data-game="quiz"] .quiz-game {
        max-width: 940px; background: var(--qz-panel); border: 1px solid var(--qz-panel-line); border-radius: 18px;
        box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08);
        color: var(--qz-ink); font-family: var(--qz-sans); scrollbar-color: rgba(255, 197, 49, 0.55) transparent;
    }
    body.light-theme #typingGame[data-game="quiz"] .quiz-game { box-shadow: 0 24px 60px rgba(50, 30, 140, 0.25); }
    #typingGame[data-game="quiz"] .quiz-game::-webkit-scrollbar-thumb { background: rgba(255, 197, 49, 0.55); }
    #typingGame[data-game="quiz"] button:focus-visible { outline: 3px solid var(--qz-focus); outline-offset: 3px; }

    #typingGame[data-game="quiz"] .game-header {
        flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.25rem; border-bottom: 0;
        background: linear-gradient(90deg, transparent, var(--qz-gold), transparent) bottom / 100% 1px no-repeat;
    }
    #typingGame[data-game="quiz"] .game-header h3 {
        font-family: var(--qz-show); font-weight: 700; font-size: clamp(1.15rem, 3.4vw, 1.6rem);
        text-transform: uppercase; letter-spacing: 0.12em; color: var(--qz-head);
    }
    #typingGame[data-game="quiz"] .game-header h3 i,
    #typingGame[data-game="quiz"] .quiz-info i { color: var(--qz-accent); }
    #typingGame[data-game="quiz"] .btn-back,
    #typingGame[data-game="quiz"] .game-close,
    #typingGame[data-game="quiz"] .btn-player-name {
        min-height: 40px; background: var(--qz-card); border: 1px solid var(--qz-card-line); color: var(--qz-ink); font-family: var(--qz-sans);
    }
    #typingGame[data-game="quiz"] .btn-back:hover,
    #typingGame[data-game="quiz"] .game-close:hover,
    #typingGame[data-game="quiz"] .btn-player-name:hover { background: var(--qz-gold); border-color: var(--qz-gold); color: var(--qz-on-gold); transform: none; }

    #typingGame[data-game="quiz"] .game-stats-row { gap: 0.75rem; margin-bottom: 1.25rem; }
    #typingGame[data-game="quiz"] .stat-box,
    #typingGame[data-game="quiz"] .stat-item,
    #typingGame[data-game="quiz"] .score-preview-item {
        background: linear-gradient(180deg, #1c1c6e, #0a0a36); border: 1px solid rgba(255, 201, 74, 0.6);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12); color: #fff;
    }
    #typingGame[data-game="quiz"] .stat-box { border-radius: 999px; padding: 0.5rem 1.25rem; }
    #typingGame[data-game="quiz"] .stat-box i { color: var(--qz-gold); font-size: 1.25rem; }
    #typingGame[data-game="quiz"] .stat-value { font-family: var(--qz-show); font-size: 1.6rem; color: #fff; }
    #typingGame[data-game="quiz"] .stat-label { font-family: var(--qz-show); font-weight: 600; letter-spacing: 0.14em; color: #cfcaf5; }

    #typingGame[data-game="quiz"] .game-start-screen { padding: 1.25rem 0.5rem; color: var(--qz-ink); }
    #typingGame[data-game="quiz"] .game-icon-large,
    #typingGame[data-game="quiz"] .game-icon,
    #typingGame[data-game="quiz"] .game-icon.success {
        width: 6.5rem; height: 6.5rem; margin: 0 auto 1.25rem; display: grid; place-items: center; border-radius: 50%;
        font-size: 2.8rem; color: var(--qz-gold-hi); animation: none;
        background: radial-gradient(circle at 35% 30%, #2c2c96, #0a0a36 70%); border: 3px solid var(--qz-gold);
        box-shadow: 0 0 0 6px rgba(255, 197, 49, 0.15), 0 0 40px rgba(130, 110, 255, 0.55);
    }
    #typingGame[data-game="quiz"] .game-icon i { font-size: 2.6rem; color: var(--qz-gold-hi); }
    #typingGame[data-game="quiz"] .game-start-screen h4,
    #typingGame[data-game="quiz"] .game-end h4 {
        font-family: var(--qz-show); font-weight: 700; font-size: clamp(1.6rem, 5vw, 2.2rem);
        text-transform: uppercase; letter-spacing: 0.14em; color: var(--qz-head);
    }
    #typingGame[data-game="quiz"] .game-description,
    #typingGame[data-game="quiz"] .quiz-info p { color: var(--qz-muted); }
    #typingGame[data-game="quiz"] .highscore-preview { background: var(--qz-card); border: 1px solid var(--qz-card-line); border-radius: 14px; }
    #typingGame[data-game="quiz"] .score-preview-item { border-radius: 999px; }
    #typingGame[data-game="quiz"] .score-preview-item:hover { transform: none; }
    #typingGame[data-game="quiz"] .score-preview-item .score-preview-icon,
    #typingGame[data-game="quiz"] .score-preview-item .score-preview-value { color: var(--qz-gold-hi); }
    #typingGame[data-game="quiz"] .score-preview-label { opacity: 1; color: #cfcaf5; }
    #typingGame[data-game="quiz"] .score-preview-name { opacity: 1; color: #e4e1ff; }
    #typingGame[data-game="quiz"] .score-preview-empty { opacity: 1; color: var(--qz-muted); }
    #typingGame[data-game="quiz"] .score-preview-empty p { color: inherit; }
    #typingGame[data-game="quiz"] .score-preview-empty i { opacity: 0.6; color: var(--qz-accent); }
    #typingGame[data-game="quiz"] .btn-view-leaderboard {
        min-height: 44px; background: transparent; border: 2px solid var(--qz-gold); border-radius: 999px; color: var(--qz-gold-hi);
        font-family: var(--qz-show); font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em;
    }
    body.light-theme #typingGame[data-game="quiz"] .btn-view-leaderboard { background: #fff8e1; border-color: #c08a00; color: #6b4200; }
    #typingGame[data-game="quiz"] .btn-view-leaderboard:hover { background: var(--qz-gold); border-color: var(--qz-gold); color: var(--qz-on-gold); transform: none; }

    /* Lozenge panels: clip only the pseudo layers so focus outlines stay visible; the element's own
       background draws the rail line that runs out of both tips. */
    #typingGame[data-game="quiz"] .quiz-option,
    #typingGame[data-game="quiz"] .question-text,
    #typingGame[data-game="quiz"] .btn-game-start {
        --qz-shape: polygon(0 50%, var(--qz-tip) 0, calc(100% - var(--qz-tip)) 0, 100% 50%, calc(100% - var(--qz-tip)) 100%, var(--qz-tip) 100%);
        position: relative; isolation: isolate; border: 0; border-radius: 0; box-shadow: none; transform: none; animation: none; color: #fff;
        background: linear-gradient(var(--qz-rail), var(--qz-rail)) center / 100% 2px no-repeat;
    }
    #typingGame[data-game="quiz"] .quiz-option::before,
    #typingGame[data-game="quiz"] .question-text::before,
    #typingGame[data-game="quiz"] .btn-game-start::before,
    #typingGame[data-game="quiz"] .quiz-option::after,
    #typingGame[data-game="quiz"] .question-text::after,
    #typingGame[data-game="quiz"] .btn-game-start::after {
        content: ''; position: absolute; z-index: -1; clip-path: var(--qz-shape); pointer-events: none;
    }
    #typingGame[data-game="quiz"] .quiz-option::before,
    #typingGame[data-game="quiz"] .question-text::before,
    #typingGame[data-game="quiz"] .btn-game-start::before { inset: 0 var(--qz-rail-x); background: var(--qz-edge); }
    #typingGame[data-game="quiz"] .quiz-option::after,
    #typingGame[data-game="quiz"] .question-text::after,
    #typingGame[data-game="quiz"] .btn-game-start::after { inset: 2px calc(var(--qz-rail-x) + 2px); background: var(--qz-fill); }

    #typingGame[data-game="quiz"] .btn-game-start {
        --qz-rail-x: 0px; --qz-tip: 18px; --qz-edge: linear-gradient(180deg, #fff3c4, #ffc531 50%, #b07a00);
        min-height: 3.25rem; padding: 0.8rem 3rem; background: none; filter: drop-shadow(0 0 12px rgba(255, 197, 49, 0.35));
        font-family: var(--qz-show); font-weight: 700; font-size: 1.2rem; text-transform: uppercase; letter-spacing: 0.14em;
    }
    #typingGame[data-game="quiz"] .btn-game-start:hover,
    #typingGame[data-game="quiz"] .btn-game-start:focus-visible { --qz-fill: var(--qz-gold-fill); color: var(--qz-on-gold); transform: none; }

    #typingGame[data-game="quiz"] .qz-stage { display: grid; grid-template-columns: minmax(0, 1fr) 150px; gap: 1.25rem; align-items: start; }
    #typingGame[data-game="quiz"] .quiz-question { padding: 0.25rem 0 0; background: none; border: 0; color: inherit; }
    #typingGame[data-game="quiz"] .question-number {
        text-align: center; margin-bottom: 0.75rem; font-family: var(--qz-show); font-weight: 600; font-size: 0.95rem;
        letter-spacing: 0.16em; color: var(--qz-accent);
    }
    #typingGame[data-game="quiz"] .question-text {
        --qz-tip: 30px; display: flex; align-items: center; justify-content: center; min-height: 5rem; margin: 0 0 1.25rem;
        padding: 1rem calc(var(--qz-rail-x) + var(--qz-tip) + 0.5rem); text-align: center;
        font-family: var(--qz-sans); font-size: clamp(1.05rem, 2.6vw, 1.3rem); font-weight: 600; line-height: 1.4;
    }
    #typingGame[data-game="quiz"] .quiz-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 0; row-gap: 0.85rem; }
    #typingGame[data-game="quiz"] .quiz-option {
        display: flex; align-items: center; gap: 0.6rem; min-height: 3.5rem; text-align: left;
        padding: 0.7rem calc(var(--qz-rail-x) + var(--qz-tip) + 0.35rem); font-family: var(--qz-sans); transition: color 0.2s ease;
    }
    #typingGame[data-game="quiz"] .option-letter {
        width: auto; height: auto; background: none; border-radius: 0; flex-shrink: 0;
        color: var(--qz-gold); font-family: var(--qz-show); font-size: 1.15rem; font-weight: 700;
    }
    #typingGame[data-game="quiz"] .option-letter::after { content: ':'; }
    #typingGame[data-game="quiz"] .option-text { color: inherit; font-size: 1.02rem; line-height: 1.35; overflow-wrap: anywhere; }
    #typingGame[data-game="quiz"] .quiz-option:hover:not(:disabled),
    #typingGame[data-game="quiz"] .quiz-option:focus-visible {
        --qz-edge: linear-gradient(180deg, #fff3c4, #ffc531 50%, #b07a00);
        --qz-fill: linear-gradient(180deg, #2a2aa0, #12125a 55%, #1d1d7a);
    }
    #typingGame[data-game="quiz"] .quiz-option:disabled { cursor: default; }
    #typingGame[data-game="quiz"] .quiz-option:disabled:not(.correct):not(.incorrect) { opacity: 0.55; }
    #typingGame[data-game="quiz"] .quiz-option.correct {
        --qz-edge: linear-gradient(180deg, #c9ffd9, #3ccf6e 50%, #0d5a28);
        --qz-fill: linear-gradient(180deg, #23a34f, #137a37 55%, #0e652c);
    }
    #typingGame[data-game="quiz"] .quiz-option.incorrect {
        --qz-edge: linear-gradient(180deg, #ffd0d0, #ff5b5b 50%, #7a0f0f);
        --qz-fill: linear-gradient(180deg, #d83a3a, #b01f1f 55%, #951818); animation: none;
    }
    #typingGame[data-game="quiz"] .quiz-option.correct .option-letter,
    #typingGame[data-game="quiz"] .quiz-option.incorrect .option-letter { background: none; color: #fff; }
    /* Final answer: hold gold for a beat, then reveal; the right answer waits in navy meanwhile. */
    #typingGame[data-game="quiz"] .quiz-option.selected::before { animation: qz-lock-edge 0.8s both; }
    #typingGame[data-game="quiz"] .quiz-option.selected::after { animation: qz-lock-fill 0.8s both; }
    #typingGame[data-game="quiz"] .quiz-option.selected,
    #typingGame[data-game="quiz"] .quiz-option.selected .option-letter { animation: qz-lock-ink 0.8s both; }
    #typingGame[data-game="quiz"] .quiz-option.correct:not(.selected)::before { animation: qz-wait-edge 0.8s both; }
    #typingGame[data-game="quiz"] .quiz-option.correct:not(.selected)::after { animation: qz-wait-fill 0.8s both; }
    @keyframes qz-lock-fill { 0%, 85% { background: linear-gradient(180deg, #ffe58a, #ffc531 55%, #e9a400); } }
    @keyframes qz-lock-edge { 0%, 85% { background: linear-gradient(180deg, #fffbe8, #ffffff 50%, #b07a00); } }
    @keyframes qz-lock-ink { 0%, 85% { color: #1a1200; } }
    @keyframes qz-wait-fill { 0%, 85% { background: linear-gradient(180deg, #1d1d78, #0b0b3d 55%, #14145a); } }
    @keyframes qz-wait-edge { 0%, 85% { background: linear-gradient(180deg, #e3e7ff, #7c86e6 50%, #3b3f9e); } }

    #typingGame[data-game="quiz"] .qz-ladder {
        list-style: none; margin: 0.25rem 0 0; padding: 0.55rem; display: flex; flex-direction: column; gap: 2px;
        border-radius: 12px; background: linear-gradient(180deg, #13134f, #07072a); border: 1px solid rgba(160, 170, 255, 0.4);
        box-shadow: inset 0 0 24px rgba(0, 0, 0, 0.5); font-family: var(--qz-show);
    }
    #typingGame[data-game="quiz"] .qz-ladder li {
        display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.12rem 0.7rem;
        border-radius: 999px; color: #c9cdf7; font-size: 0.95rem; font-weight: 600; letter-spacing: 0.06em; line-height: 1.5;
    }
    #typingGame[data-game="quiz"] .qz-ladder li:nth-last-child(5n) { color: #fff; font-weight: 700; }
    #typingGame[data-game="quiz"] .qz-ladder li:first-child { color: var(--qz-gold-hi); }
    #typingGame[data-game="quiz"] .qz-ladder b { min-width: 1ch; text-align: center; }
    #typingGame[data-game="quiz"] .qz-ladder li.is-won b::after { content: '◆'; color: var(--qz-gold); }
    #typingGame[data-game="quiz"] .qz-ladder li.is-lost { color: #ff9e9e; }
    #typingGame[data-game="quiz"] .qz-ladder li.is-lost b::after { content: '✕'; }
    #typingGame[data-game="quiz"] .qz-ladder li.is-current { background: var(--qz-gold-fill); color: var(--qz-on-gold); }
    #typingGame[data-game="quiz"] .qz-ladder li.is-current b::after { color: inherit; }

    #typingGame[data-game="quiz"] .game-end { padding: 1.25rem 0.5rem; }
    #typingGame[data-game="quiz"] .result-circle { border-radius: 50%; background: radial-gradient(circle closest-side, #16165c 0 80%, transparent 81%); }
    #typingGame[data-game="quiz"] .result-circle circle:first-child { stroke: rgba(130, 120, 230, 0.3); }
    #typingGame[data-game="quiz"] .result-circle circle:last-child { stroke: var(--qz-gold); stroke-linecap: round; }
    #typingGame[data-game="quiz"] .result-percentage { font-family: var(--qz-show); color: #fff; }
    #typingGame[data-game="quiz"] .final-stats-grid { gap: 0.75rem; margin: 1.25rem 0; }
    #typingGame[data-game="quiz"] .stat-item { border-radius: 14px; padding: 1rem; }
    #typingGame[data-game="quiz"] .score-rating { font-family: var(--qz-show); letter-spacing: 0.06em; color: var(--qz-head); }
    #typingGame[data-game="quiz"] .highscore-info { background: var(--qz-card); border: 1px solid var(--qz-card-line); border-radius: 999px; color: var(--qz-accent); }
    #typingGame[data-game="quiz"] .new-record-banner { border-radius: 999px; font-family: var(--qz-show); letter-spacing: 0.1em; color: var(--qz-on-gold); }
    #typingGame[data-game="quiz"] .btn {
        display: inline-flex; justify-content: center; min-height: 44px; padding: 0.7rem 1.4rem; border-radius: 999px;
        font-family: var(--qz-show); font-weight: 700; font-size: 1rem; text-transform: uppercase; letter-spacing: 0.08em;
    }
    #typingGame[data-game="quiz"] .btn::before { display: none; }
    #typingGame[data-game="quiz"] .btn-primary { background: var(--qz-gold-fill); color: var(--qz-on-gold); border: 0; }
    #typingGame[data-game="quiz"] .btn-secondary { background: linear-gradient(180deg, #1c1c6e, #0a0a36); color: #fff; border: 2px solid rgba(255, 201, 74, 0.7); }
    #typingGame[data-game="quiz"] .btn:hover { transform: translateY(-1px); filter: brightness(1.12); box-shadow: 0 6px 20px rgba(255, 197, 49, 0.3); }

    @media (max-width: 720px) {
        #typingGame[data-game="quiz"] .qz-stage { grid-template-columns: minmax(0, 1fr); gap: 0.75rem; }
        #typingGame[data-game="quiz"] .qz-ladder { order: -1; flex-direction: row-reverse; gap: 3px; margin: 0; padding: 0.35rem; }
        #typingGame[data-game="quiz"] .qz-ladder li {
            flex: 1 1 0; min-width: 0; justify-content: center; padding: 0.2rem 0; border-radius: 6px; font-size: 0.72rem; letter-spacing: 0;
        }
        #typingGame[data-game="quiz"] .qz-ladder b { display: none; }
        #typingGame[data-game="quiz"] .qz-ladder li.is-won:not(.is-current) { background: rgba(255, 197, 49, 0.2); color: var(--qz-gold-hi); }
        #typingGame[data-game="quiz"] .qz-ladder li.is-lost:not(.is-current) { text-decoration: line-through; }
    }
    @media (max-width: 640px) {
        #typingGame[data-game="quiz"] { --qz-tip: 16px; --qz-rail-x: 8px; }
        #typingGame[data-game="quiz"] .question-text { --qz-tip: 20px; min-height: 4.25rem; }
        #typingGame[data-game="quiz"] .quiz-options { grid-template-columns: minmax(0, 1fr); row-gap: 0.6rem; }
        #typingGame[data-game="quiz"] .btn-game-start { padding: 0.75rem 2.25rem; }
    }
    @media (prefers-reduced-motion: reduce) {
        #typingGame[data-game="quiz"] *,
        #typingGame[data-game="quiz"] *::before,
        #typingGame[data-game="quiz"] *::after { animation: none !important; transition: none !important; }
    }
`);

window.CodeQuiz = CodeQuiz;
window.GameKit.register('quiz', CodeQuiz);
