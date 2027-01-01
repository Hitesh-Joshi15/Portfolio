// Binary Converter (BinaryConverter). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 7: BINARY CONVERTER CHALLENGE
// ===================================

class BinaryConverter {
    constructor(hub) {
        this.hub = hub;
        this.score = 0;
        this.streak = 0;
        this.maxStreak = 0;
        this.timeLeft = 60;
        this.currentQuestion = null;
        this.timer = null;
        this.isPlaying = false;
        this.totalQuestions = 0;
        this.correctAnswers = 0;
        this.questionStartTime = null;
        this.modes = ['decimal', 'binary', 'hexadecimal'];
        this.scoreManager = new HighScoreManager('binaryConverter');
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        
        // Get high scores (async because it fetches from Firebase)
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch
        
        this.score = 0;
        this.streak = 0;
        this.maxStreak = 0;
        this.timeLeft = 60;
        this.totalQuestions = 0;
        this.correctAnswers = 0;
        this.questionStartTime = Date.now();
        this.isPlaying = false;
        
        // Store highScoreHTML for use in showGame
        this.highScoreHTML = highScoreHTML;
        
        this.showGame(); // clock starts on the Start click, not behind the start screen
    }
    
    showGame() {
        // Only show start screen with scoreboard if highScoreHTML is available (first time)
        if (this.highScoreHTML) {
            this.hub.container.innerHTML = `
                <div class="binary-game glass-effect">
                    <div class="game-header">
                        <button class="btn-back" onclick="gameHub.backToMenu()">
                            <i class="fas fa-arrow-left"></i>
                        </button>
                        <h3><i class="fas fa-microchip"></i> Binary Converter</h3>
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
                                <i class="fas fa-microchip"></i>
                            </div>
                            <h4>Binary Converter Challenge</h4>
                            <p class="game-description">Speed challenge: convert numbers instantly</p>
                            
                            ${this.highScoreHTML}
                            
                            <button class="btn-game-start" id="startBinary">
                                <i class="fas fa-play"></i>
                                <span>Start Challenge</span>
                            </button>
                        </div>
                    </div>
                </div>
            `;
            
            document.getElementById('startBinary').addEventListener('click', () => {
                this.highScoreHTML = null; // Clear it so we don't show start screen again
                this.isPlaying = true;
                this.showGame();
                this.generateQuestion(); // Generate first question
                this.startTimer(); // Start timer
            });
            document.getElementById('btnSetName').addEventListener('click', () => {
                const name = this.scoreManager.promptForName();
                document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
            });
            return;
        }
        
        this.hub.container.innerHTML = `
            <div class="binary-game glass-effect">
                <div class="game-header">
                    <button class="back-btn" onclick="gameHub.showMenu()">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                    <h2><i class="fas fa-microchip"></i> Binary Converter</h2>
                    <div class="game-stats">
                        <span><i class="fas fa-clock"></i> <span id="binaryTime">60</span>s</span>
                        <span><i class="fas fa-fire"></i> <span id="binaryStreak">0</span>x</span>
                    </div>
                </div>
                
                <div class="binary-score">Score: <span id="binaryScore">0</span></div>
                
                <div class="binary-question-container">
                    <div class="bc-leds" aria-hidden="true"><span>Streak</span><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
                    <div class="binary-question" id="binaryQuestion">
                        Loading...
                    </div>
                    
                    <div class="binary-input-container">
                        <input type="text" id="binaryInput" class="binary-input" placeholder="Enter answer..." autocomplete="off" autofocus>
                        <button class="submit-btn" id="binarySubmit">
                            <i class="fas fa-check"></i> Submit
                        </button>
                    </div>
                    
                    <div class="binary-feedback" id="binaryFeedback"></div>
                </div>
                
                <div class="binary-reference">
                    <h4>Quick Reference:</h4>
                    <div class="reference-grid">
                        <div><strong>Decimal:</strong> 0-9</div>
                        <div><strong>Binary:</strong> 0-1</div>
                        <div><strong>Hex:</strong> 0-9, A-F</div>
                    </div>
                </div>
            </div>
        `;
        
        const input = document.getElementById('binaryInput');
        const submit = document.getElementById('binarySubmit');
        
        const handleSubmit = () => this.checkAnswer();
        
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') handleSubmit();
        });
        
        submit.addEventListener('click', handleSubmit);
    }
    
    generateQuestion() {
        const fromBase = this.modes[Math.floor(Math.random() * this.modes.length)];
        let toBase;
        do {
            toBase = this.modes[Math.floor(Math.random() * this.modes.length)];
        } while (toBase === fromBase);
        
        const number = Math.floor(Math.random() * 256); // 0-255
        
        let questionText;
        let correctAnswer;
        
        switch(fromBase) {
            case 'decimal':
                questionText = number;
                if (toBase === 'binary') {
                    correctAnswer = number.toString(2);
                } else {
                    correctAnswer = number.toString(16).toUpperCase();
                }
                break;
            case 'binary':
                questionText = number.toString(2);
                if (toBase === 'decimal') {
                    correctAnswer = number.toString(10);
                } else {
                    correctAnswer = number.toString(16).toUpperCase();
                }
                break;
            case 'hexadecimal':
                questionText = number.toString(16).toUpperCase();
                if (toBase === 'decimal') {
                    correctAnswer = number.toString(10);
                } else {
                    correctAnswer = number.toString(2);
                }
                break;
        }
        
        this.currentQuestion = {
            from: fromBase,
            to: toBase,
            question: questionText,
            answer: correctAnswer,
            number: number
        };
        
        const questionEl = document.getElementById('binaryQuestion');
        questionEl.innerHTML = `
            <div class="conversion-task">
                <div class="from-base">
                    <span class="base-label">${fromBase.toUpperCase()}</span>
                    <span class="number-display">${questionText}</span>
                </div>
                <i class="fas fa-arrow-right conversion-arrow"></i>
                <div class="to-base">
                    <span class="base-label">${toBase.toUpperCase()}</span>
                    <span class="number-display">?</span>
                </div>
            </div>
        `;
        
        document.getElementById('binaryInput').value = '';
        document.getElementById('binaryInput').focus();
        this.questionStartTime = Date.now();
    }
    
    checkAnswer() {
        if (!this.isPlaying) return;
        const input = document.getElementById('binaryInput');
        const userAnswer = input.value.trim().toUpperCase();
        const correctAnswer = this.currentQuestion.answer.toUpperCase();
        const feedback = document.getElementById('binaryFeedback');
        
        // Calculate time taken for this question
        const timeTaken = (Date.now() - this.questionStartTime) / 1000;
        
        this.totalQuestions++;
        
        if (userAnswer === correctAnswer) {
            this.correctAnswers++;
            this.streak++;
            this.maxStreak = Math.max(this.maxStreak, this.streak);
            
            // Base points: +10 per correct answer
            let points = 10;
            
            // Speed bonus: +5 if answered within 5 seconds
            if (timeTaken <= 5) {
                points += 5;
            }
            
            // Streak bonus: 3+ correct = +10, 5+ correct = +25
            if (this.streak >= 5) {
                points += 25;
            } else if (this.streak >= 3) {
                points += 10;
            }
            
            this.score += points;
            
            const bonusText = timeTaken <= 5 ? ' (Speed bonus!)' : this.streak >= 3 ? ' (Streak bonus!)' : '';
            feedback.innerHTML = `<div class="correct"><i class="fas fa-check-circle"></i> Correct! +${points} points${bonusText}</div>`;
            feedback.className = 'binary-feedback correct';
            
            GameKit.sfx('correct');
        } else {
            this.streak = 0;
            feedback.innerHTML = `<div class="incorrect"><i class="fas fa-times-circle"></i> Wrong! Answer: ${correctAnswer}</div>`;
            feedback.className = 'binary-feedback incorrect';
            
            GameKit.sfx('wrong');
        }
        
        document.getElementById('binaryScore').textContent = this.score;
        document.getElementById('binaryStreak').textContent = this.streak;
        document.querySelectorAll('.bc-leds i').forEach((led, i) => led.classList.toggle('on', i < this.streak));
        
        setTimeout(() => {
            if (!this.isPlaying) return; // round may have ended during the pause
            const fb = document.getElementById('binaryFeedback');
            if (fb) fb.innerHTML = '';
            this.generateQuestion();
        }, 1500);
    }
    
    startTimer() {
        clearInterval(this.timer); // never let two clocks run at once
        this.timer = setInterval(() => {
            this.timeLeft--;
            const el = document.getElementById('binaryTime');
            if (el) el.textContent = Math.max(0, this.timeLeft);
            
            if (this.timeLeft <= 0) {
                this.gameOver();
            } else if (this.timeLeft <= 5) {
                GameKit.sfx('tick'); // final countdown
            }
        }, 1000);
    }
    
    gameOver() {
        if (!this.isPlaying) return; // a stray tick must not rebuild this screen
        this.isPlaying = false;
        clearInterval(this.timer);
        this.timer = null;
        const accuracy = this.totalQuestions > 0 ? Math.round((this.correctAnswers / this.totalQuestions) * 100) : 0;
        
        // Save local high score
        const isNewRecord = this.scoreManager.saveLocalHighScore(this.score);
        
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
        
        this.hub.container.innerHTML = `
            <div class="game-over glass-effect">
                <h2><i class="fas fa-flag-checkered"></i> Time's Up!</h2>
                <div class="final-stats">
                    <div class="stat-item">
                        <i class="fas fa-trophy"></i>
                        <div>
                            <div class="stat-label">Final Score</div>
                            <div class="stat-value">${this.score}</div>
                        </div>
                    </div>
                    <div class="stat-item">
                        <i class="fas fa-check"></i>
                        <div>
                            <div class="stat-label">Accuracy</div>
                            <div class="stat-value">${accuracy}%</div>
                        </div>
                    </div>
                    <div class="stat-item">
                        <i class="fas fa-fire"></i>
                        <div>
                            <div class="stat-label">Best Streak</div>
                            <div class="stat-value">${this.maxStreak}x</div>
                        </div>
                    </div>
                </div>
                <div class="rating">${this.getRating(this.score)}</div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.binary.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                    <button class="btn btn-primary play-again-btn" onclick="gameHub.games.binary.start()">
                        <span>Play Again</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
        this.hub.endSound(this.score > 0);
    }
    
    getRating(score) {
        if (score >= 500) return '🏆 Binary Master!';
        if (score >= 300) return '⚡ Quick Converter!';
        if (score >= 150) return '👍 Good Skills!';
        return '💪 Keep Practicing!';
    }
    
    cleanup() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this.isPlaying = false;
    }
}

// Theme: retro LED scientific calculator (graphite body, bevelled keys, glowing LED digits,
// LCD message strip). One classic look in both site modes; only the desk behind it changes.
window.GameKit.style('binary-theme', `
    #typingGame[data-game="binary"] {
        --bc-silk: #e4e1d7; --bc-dim: #b3b0a6; --bc-led: #ff4a3d; --bc-vfd: #5dffa8; --bc-amber: #ffb648;
        --bc-led-font: 'Share Tech Mono', ui-monospace, Consolas, monospace;
        --bc-print: Orbitron, system-ui, -apple-system, 'Segoe UI', sans-serif;
        background: radial-gradient(ellipse at 50% 0%, #2b2c31 0%, #121316 72%);
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        scrollbar-color: #5a5d63 transparent;
    }
    body.light-theme #typingGame[data-game="binary"] { background: radial-gradient(ellipse at 50% 0%, #f6f4ee 0%, #d6d2c7 78%); }
    #typingGame[data-game="binary"] .binary-game,
    #typingGame[data-game="binary"] .game-over {
        position: relative; width: 100%; max-width: 640px; margin: 1rem auto; padding: 3.4rem 1.5rem 1.6rem;
        border: 1px solid #0d0e10; border-radius: 22px 22px 34px 34px;
        background: linear-gradient(160deg, #3b3d42 0%, #2b2d31 45%, #1e1f23 100%);
        box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.12), inset 0 -5px 0 rgba(0, 0, 0, 0.45), 0 2px 0 #4a4d53, 0 22px 44px rgba(0, 0, 0, 0.5);
        -webkit-backdrop-filter: none; backdrop-filter: none;
        color: var(--bc-silk); font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }
    #typingGame[data-game="binary"] .binary-game::before,
    #typingGame[data-game="binary"] .game-over::before {
        content: 'BC-8 \\00B7  BASE CONVERTER'; position: absolute; top: 1.35rem; left: 1.6rem;
        font: 700 0.7rem/1 var(--bc-print); letter-spacing: 0.18em; color: var(--bc-silk);
    }
    #typingGame[data-game="binary"] .binary-game::after,
    #typingGame[data-game="binary"] .game-over::after {
        content: ''; position: absolute; top: 1rem; right: 1.6rem; width: 96px; height: 22px; border-radius: 4px;
        background: repeating-linear-gradient(90deg, #3d2b24 0 22px, #17110e 22px 24px);
        box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.85), 0 1px 0 rgba(255, 255, 255, 0.1);
    }
    #typingGame[data-game="binary"] .game-header {
        flex-wrap: wrap; gap: 0.6rem; margin-bottom: 1.1rem; padding-bottom: 0.9rem; border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    #typingGame[data-game="binary"] .game-header h2,
    #typingGame[data-game="binary"] .game-header h3 {
        margin: 0; font-family: var(--bc-print); font-size: clamp(0.85rem, 2.8vw, 1.05rem); font-weight: 700;
        letter-spacing: 0.1em; text-transform: uppercase; color: var(--bc-silk);
    }
    #typingGame[data-game="binary"] .game-header h2 i,
    #typingGame[data-game="binary"] .game-header h3 i { color: var(--bc-amber); }
    #typingGame[data-game="binary"] .btn-back,
    #typingGame[data-game="binary"] .back-btn,
    #typingGame[data-game="binary"] .game-close,
    #typingGame[data-game="binary"] .btn-player-name,
    #typingGame[data-game="binary"] .btn-view-leaderboard,
    #typingGame[data-game="binary"] .btn-game-start,
    #typingGame[data-game="binary"] .submit-btn,
    #typingGame[data-game="binary"] .game-actions .btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem;
        min-width: 44px; min-height: 44px; padding: 0.55rem 0.9rem;
        border: 1px solid #111214; border-radius: 9px;
        background: linear-gradient(180deg, #5d6066 0%, #45484d 100%); color: #f4f2ea;
        font: 600 0.9rem/1.1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; letter-spacing: 0.02em;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 3px 0 #141517, 0 4px 6px rgba(0, 0, 0, 0.35);
        transform: none; transition: transform 0.06s ease, box-shadow 0.06s ease, filter 0.15s ease;
    }
    #typingGame[data-game="binary"] .btn-game-start,
    #typingGame[data-game="binary"] .submit-btn,
    #typingGame[data-game="binary"] .game-actions .btn-primary {
        background: linear-gradient(180deg, #f8a35c 0%, #e07a2c 100%); color: #1a1206; border-color: #5a2b08;
    }
    #typingGame[data-game="binary"] .game-close { background: linear-gradient(180deg, #cf4c40 0%, #a5342b 100%); color: #fff; border-color: #3d0f0b; }
    #typingGame[data-game="binary"] .btn::before { display: none; }
    #typingGame[data-game="binary"] .btn-back:hover,
    #typingGame[data-game="binary"] .back-btn:hover,
    #typingGame[data-game="binary"] .game-close:hover,
    #typingGame[data-game="binary"] .btn-player-name:hover,
    #typingGame[data-game="binary"] .btn-view-leaderboard:hover,
    #typingGame[data-game="binary"] .btn-game-start:hover,
    #typingGame[data-game="binary"] .submit-btn:hover,
    #typingGame[data-game="binary"] .game-actions .btn:hover { filter: brightness(1.12); border-color: #111214; }
    #typingGame[data-game="binary"].game-modal button:active {
        transform: translateY(2px); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15), 0 1px 0 #141517;
    }
    #typingGame[data-game="binary"] button:focus-visible { outline: 3px solid var(--bc-amber); outline-offset: 3px; }
    #typingGame[data-game="binary"] .game-stats { gap: 0.5rem; margin-left: auto; font-family: var(--bc-led-font); }
    #typingGame[data-game="binary"] .game-stats > span {
        gap: 0.4rem; padding: 0.4rem 0.7rem; border-radius: 6px; background: #031208; border: 1px solid #000;
        box-shadow: inset 0 2px 5px rgba(0, 0, 0, 0.85); font-size: 1.15rem; font-variant-numeric: tabular-nums;
    }
    #typingGame[data-game="binary"] .game-stats span { color: var(--bc-vfd); text-shadow: 0 0 6px rgba(93, 255, 168, 0.45); }
    #typingGame[data-game="binary"] .game-stats span span { display: inline; padding: 0; background: none; border: 0; box-shadow: none; }
    #typingGame[data-game="binary"] .binary-score {
        display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; margin-bottom: 1rem; padding: 0.45rem 1rem;
        background: #031208; border: 1px solid #000; border-radius: 8px; box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.85);
        font: 700 0.75rem/1 var(--bc-print); letter-spacing: 0.16em; text-transform: uppercase; color: #8fd9b0; text-align: left;
    }
    #typingGame[data-game="binary"] #binaryScore {
        font: 400 2rem/1.1 var(--bc-led-font); letter-spacing: 0.06em; color: var(--bc-vfd);
        font-variant-numeric: tabular-nums; text-shadow: 0 0 8px rgba(93, 255, 168, 0.55);
    }
    #typingGame[data-game="binary"] .binary-question-container {
        margin-bottom: 1.25rem; padding: 0.9rem 1rem 1rem; border: 1px solid #000; border-radius: 14px; background: #0c0d0f;
        box-shadow: inset 0 3px 12px rgba(0, 0, 0, 0.9), 0 1px 0 rgba(255, 255, 255, 0.08);
    }
    #typingGame[data-game="binary"] .bc-leds {
        display: flex; align-items: center; justify-content: flex-end; gap: 0.45rem; margin-bottom: 0.4rem;
        font: 700 0.62rem/1 var(--bc-print); letter-spacing: 0.16em; text-transform: uppercase; color: var(--bc-dim);
    }
    #typingGame[data-game="binary"] .bc-leds span { margin-right: 0.3rem; }
    #typingGame[data-game="binary"] .bc-leds i {
        width: 10px; height: 10px; border-radius: 50%; background: #2a2c30;
        box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.8); transition: background-color 0.15s ease, box-shadow 0.15s ease;
    }
    #typingGame[data-game="binary"] .bc-leds i.on { background: #39ff88; box-shadow: 0 0 6px #39ff88, inset 0 -1px 1px rgba(0, 0, 0, 0.3); }
    #typingGame[data-game="binary"] .bc-leds i.on:nth-of-type(n+3) { background: var(--bc-amber); box-shadow: 0 0 6px var(--bc-amber), inset 0 -1px 1px rgba(0, 0, 0, 0.3); }
    #typingGame[data-game="binary"] .bc-leds i.on:nth-of-type(n+5) { background: var(--bc-led); box-shadow: 0 0 7px var(--bc-led), inset 0 -1px 1px rgba(0, 0, 0, 0.3); }
    #typingGame[data-game="binary"] .binary-question { margin-bottom: 0.75rem; color: var(--bc-dim); font-family: var(--bc-led-font); }
    #typingGame[data-game="binary"] .conversion-task { gap: 0.9rem; padding: 0.25rem 0; }
    #typingGame[data-game="binary"] .from-base,
    #typingGame[data-game="binary"] .to-base { flex: 1 1 0; min-width: 0; align-items: stretch; gap: 0.35rem; }
    #typingGame[data-game="binary"] .base-label {
        font: 700 0.66rem/1 var(--bc-print); letter-spacing: 0.16em; color: var(--bc-dim); text-align: left;
    }
    #typingGame[data-game="binary"] .number-display {
        position: relative; z-index: 0; overflow: hidden; min-width: 0; padding: 0.55rem 0.8rem;
        border: 1px solid #000; border-radius: 6px; background: linear-gradient(180deg, #1c0707 0%, #120404 100%);
        box-shadow: inset 0 2px 7px rgba(0, 0, 0, 0.9);
        font-family: var(--bc-led-font); font-size: clamp(1.6rem, 5vw, 2.3rem); line-height: 1.15; letter-spacing: 0.08em;
        font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap;
        color: var(--bc-led); text-shadow: 0 0 6px rgba(255, 74, 61, 0.7), 0 0 16px rgba(255, 40, 30, 0.35);
    }
    #typingGame[data-game="binary"] .number-display::before {
        content: '88888888'; position: absolute; inset: 0; z-index: -1; padding: inherit; text-align: right;
        color: rgba(255, 74, 61, 0.1); text-shadow: none;
    }
    #typingGame[data-game="binary"] .conversion-arrow { align-self: flex-end; margin-bottom: 0.9rem; font-size: 1.4rem; color: var(--bc-dim); animation: none; }
    #typingGame[data-game="binary"] .binary-input-container { gap: 0.6rem; }
    #typingGame[data-game="binary"] .binary-input {
        min-width: 0; min-height: 50px; padding: 0.5rem 0.9rem; border: 1px solid #000; border-radius: 8px; background: #031208;
        box-shadow: inset 0 2px 7px rgba(0, 0, 0, 0.9); color: var(--bc-vfd); caret-color: var(--bc-vfd);
        font-family: var(--bc-led-font); font-size: 1.6rem; letter-spacing: 0.08em; text-align: right; text-transform: uppercase;
        text-shadow: 0 0 6px rgba(93, 255, 168, 0.45);
    }
    #typingGame[data-game="binary"] .binary-input::placeholder { color: #4fa77a; opacity: 1; text-transform: none; letter-spacing: 0.02em; text-shadow: none; }
    #typingGame[data-game="binary"] .binary-input:focus { border-color: #000; box-shadow: inset 0 2px 7px rgba(0, 0, 0, 0.9); outline: 2px solid var(--bc-vfd); outline-offset: 2px; }
    #typingGame[data-game="binary"] .submit-btn { flex: 0 0 auto; min-height: 50px; padding: 0.55rem 1.1rem; }
    #typingGame[data-game="binary"] .binary-feedback {
        display: flex; align-items: center; justify-content: center; min-height: 2.9rem; margin-top: 0.75rem; padding: 0.5rem 0.8rem;
        border: 1px solid #000; border-radius: 6px; background: linear-gradient(180deg, #bccaa5 0%, #a3b08b 100%);
        box-shadow: inset 0 2px 5px rgba(0, 0, 0, 0.45); color: #1d2a12;
        font-family: var(--bc-led-font); font-size: 1rem; font-weight: 400; letter-spacing: 0.04em; text-transform: uppercase; text-align: center;
    }
    #typingGame[data-game="binary"] .binary-feedback:empty::before { content: 'Ready'; color: #2f3a22; }
    #typingGame[data-game="binary"] .binary-feedback.correct,
    #typingGame[data-game="binary"] .binary-feedback.incorrect { background: linear-gradient(180deg, #bccaa5 0%, #a3b08b 100%); border-color: #000; color: #1d2a12; }
    #typingGame[data-game="binary"] .binary-feedback.incorrect { color: #6e0b0b; }
    #typingGame[data-game="binary"] .binary-feedback div { padding: 0; background: none; border: 0; color: inherit; }
    #typingGame[data-game="binary"] .binary-reference {
        padding: 0.85rem 1rem; border: 1px solid #121316; border-radius: 10px; background: #232529;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06); color: var(--bc-silk);
    }
    #typingGame[data-game="binary"] .binary-reference h4 {
        margin-bottom: 0.6rem; font: 700 0.7rem/1 var(--bc-print); letter-spacing: 0.16em; text-transform: uppercase; color: var(--bc-amber) !important;
    }
    #typingGame[data-game="binary"] .reference-grid { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 0.5rem; }
    #typingGame[data-game="binary"] .reference-grid div {
        padding: 0.5rem 0.7rem; border: 1px solid #141518; border-radius: 6px; background: #2d2f34; color: var(--bc-silk); font-size: 0.9rem;
    }
    #typingGame[data-game="binary"] .reference-grid strong { color: var(--bc-amber); font-weight: 600; }
    #typingGame[data-game="binary"] .game-start-screen { padding: 1.25rem 0.5rem 0.75rem; color: var(--bc-silk); }
    #typingGame[data-game="binary"] .game-icon-large {
        font-size: 3.4rem; margin-bottom: 1rem; color: var(--bc-led); animation: none;
        text-shadow: 0 0 10px rgba(255, 74, 61, 0.6), 0 0 22px rgba(255, 40, 30, 0.3);
    }
    #typingGame[data-game="binary"] .game-start-screen h4 {
        font-family: var(--bc-print); font-size: clamp(1.05rem, 4vw, 1.45rem); letter-spacing: 0.08em; text-transform: uppercase; color: var(--bc-silk);
    }
    #typingGame[data-game="binary"] .game-description { color: var(--bc-dim); font-size: 1rem; }
    #typingGame[data-game="binary"] .highscore-preview {
        margin: 1.25rem 0; padding: 0.9rem; border: 1px solid #000; border-radius: 12px; background: #0c0d0f;
        box-shadow: inset 0 3px 10px rgba(0, 0, 0, 0.9);
    }
    #typingGame[data-game="binary"] .score-preview-item { background: #031208; border: 1px solid #1d2a22; border-radius: 8px; transform: none; }
    #typingGame[data-game="binary"] .score-preview-icon { color: var(--bc-amber); opacity: 1; }
    #typingGame[data-game="binary"] .score-preview-value {
        font-family: var(--bc-led-font); font-weight: 400; color: var(--bc-vfd); text-shadow: 0 0 6px rgba(93, 255, 168, 0.5);
    }
    #typingGame[data-game="binary"] .score-preview-label,
    #typingGame[data-game="binary"] .score-preview-name,
    #typingGame[data-game="binary"] .score-preview-empty { color: var(--bc-dim); opacity: 1; }
    #typingGame[data-game="binary"] .score-preview-empty p {
        color: var(--bc-vfd); font-family: var(--bc-led-font); font-size: 1rem; letter-spacing: 0.04em; text-shadow: 0 0 6px rgba(93, 255, 168, 0.45);
    }
    #typingGame[data-game="binary"] .score-preview-empty i { color: var(--bc-amber); opacity: 1; text-shadow: 0 0 8px rgba(255, 182, 72, 0.45); }
    #typingGame[data-game="binary"] .btn-game-start { min-height: 52px; margin-top: 0.5rem; padding: 0.7rem 2rem; font-size: 1.05rem; font-family: var(--bc-print); letter-spacing: 0.06em; }
    #typingGame[data-game="binary"] .game-over { text-align: center; }
    #typingGame[data-game="binary"] .game-over h2 {
        margin: 0 0 1rem; padding: 0.75rem 1rem; border: 1px solid #000; border-radius: 8px;
        background: linear-gradient(180deg, #1c0707 0%, #120404 100%); box-shadow: inset 0 2px 7px rgba(0, 0, 0, 0.9);
        font: 400 clamp(1.4rem, 5vw, 2rem)/1.2 var(--bc-led-font); letter-spacing: 0.08em; text-transform: uppercase;
        color: var(--bc-led); text-shadow: 0 0 8px rgba(255, 74, 61, 0.65);
    }
    #typingGame[data-game="binary"] .final-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.6rem; margin-bottom: 1rem; }
    #typingGame[data-game="binary"] .final-stats .stat-item {
        display: flex; flex-direction: column; align-items: center; gap: 0.35rem; padding: 0.8rem 0.4rem;
        border: 1px solid #000; border-radius: 8px; background: #031208; box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.85);
    }
    #typingGame[data-game="binary"] .final-stats .stat-item i { color: var(--bc-amber); font-size: 1rem; }
    #typingGame[data-game="binary"] .final-stats .stat-label { color: #8fd9b0; font: 700 0.62rem/1.2 var(--bc-print); letter-spacing: 0.12em; }
    #typingGame[data-game="binary"] .final-stats .stat-value {
        margin-top: 0.3rem; font: 400 clamp(1.4rem, 5vw, 2rem)/1 var(--bc-led-font); color: var(--bc-vfd);
        font-variant-numeric: tabular-nums; text-shadow: 0 0 6px rgba(93, 255, 168, 0.5);
    }
    #typingGame[data-game="binary"] .rating { margin: 0.5rem 0 0.25rem; color: var(--bc-silk); font-size: 1.15rem; font-weight: 600; }
    #typingGame[data-game="binary"] .game-actions { gap: 0.7rem; margin-top: 1.25rem; }
    @media (max-width: 560px) {
        #typingGame[data-game="binary"] .conversion-task { flex-direction: column; align-items: stretch; gap: 0.35rem; }
        #typingGame[data-game="binary"] .conversion-arrow { align-self: center; margin: 0; transform: rotate(90deg); }
    }
    @media (max-width: 480px) {
        #typingGame[data-game="binary"] .binary-game,
        #typingGame[data-game="binary"] .game-over { margin: 0.25rem auto; padding: 3rem 0.85rem 1.1rem; border-radius: 18px 18px 26px 26px; }
        #typingGame[data-game="binary"] .binary-game::before,
        #typingGame[data-game="binary"] .game-over::before { content: 'BC-8'; top: 1.15rem; left: 1rem; }
        #typingGame[data-game="binary"] .binary-game::after,
        #typingGame[data-game="binary"] .game-over::after { top: 0.85rem; right: 1rem; width: 64px; }
        #typingGame[data-game="binary"] .binary-question-container { padding: 0.75rem; }
        #typingGame[data-game="binary"] .final-stats .stat-label { font-size: 0.56rem; letter-spacing: 0.06em; }
        #typingGame[data-game="binary"] .game-actions .btn { flex: 1 1 100%; }
    }
    @media (prefers-reduced-motion: reduce) {
        #typingGame[data-game="binary"] *,
        #typingGame[data-game="binary"] *::before { animation: none; transition: none; }
        #typingGame[data-game="binary"].game-modal button:active { transform: none; }
    }
`);

window.BinaryConverter = BinaryConverter;
window.GameKit.register('binary', BinaryConverter);
