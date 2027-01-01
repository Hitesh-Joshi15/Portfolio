// Reflex Tester (ReactionGame). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 3: REACTION TEST
// ===================================

class ReactionGame {
    constructor(hub) {
        this.hub = hub;
        this.score = 0;
        this.round = 0;
        this.startTime = 0;
        this.times = [];
        this.waiting = false;
        this.timeout = null;
        this.earlyClicks = 0; // Track early click penalties
        this.scoreManager = new HighScoreManager('reactionGame', 'lower');
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        
        // Get high scores (async because it fetches from Firebase)
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch
        
        this.hub.container.innerHTML = `
            <div class="reaction-game glass-effect">
                <div class="game-header">
                    <button class="btn-back" onclick="gameHub.backToMenu()">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <h3><i class="fas fa-bolt"></i> Reaction Test</h3>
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
                        <i class="fas fa-stopwatch"></i>
                        <div>
                            <div class="stat-value" id="avgTime">0</div>
                            <div class="stat-label">Avg (ms)</div>
                        </div>
                    </div>
                    <div class="stat-box">
                        <i class="fas fa-bullseye"></i>
                        <div>
                            <div class="stat-value" id="roundNum">0</div>
                            <div class="stat-label">Round</div>
                        </div>
                    </div>
                </div>
                
                <div class="game-content" id="reactionContent">
                    <div class="game-start-screen">
                        <div class="game-icon-large">
                            <i class="fas fa-bolt"></i>
                        </div>
                        <h4>Reaction Speed Test</h4>
                        <p class="game-description">Click as fast as you can when the screen turns green!</p>
                        
                        ${highScoreHTML}
                        
                        <button class="btn-game-start" id="startReaction">
                            <i class="fas fa-play"></i>
                            <span>Start Test</span>
                        </button>
                        <div class="game-rules">
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Wait for green screen</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>Click immediately</span>
                            </div>
                            <div class="rule-item">
                                <i class="fas fa-check-circle"></i>
                                <span>5 rounds to complete</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        document.getElementById('startReaction').addEventListener('click', () => this.startGame());
        document.getElementById('btnSetName').addEventListener('click', () => {
            const name = this.scoreManager.promptForName();
            document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
        });
    }
    
    startGame() {
        this.score = 0;
        this.round = 0;
        this.times = [];
        this.earlyClicks = 0; // Reset early click counter
        this.ended = false;
        this.nextRound();
    }
    
    nextRound() {
        if (this.round >= 5) {
            this.endGame();
            return;
        }
        
        this.round++;
        this.updateStats();
        
        const content = document.getElementById('reactionContent');
        content.innerHTML = `
            <div class="reaction-box waiting" id="reactionBox">
                <div class="reaction-text">
                    <i class="fas fa-hourglass-half"></i>
                    <h4>Wait for green...</h4>
                    <p>Round ${this.round} of 5</p>
                </div>
            </div>
        `;
        
        const box = document.getElementById('reactionBox');
        const delay = 2000 + Math.random() * 3000;
        
        this.waiting = true;
        this.timeout = setTimeout(() => {
            this.startTime = Date.now();
            this.waiting = false;
            box.className = 'reaction-box ready';
            box.innerHTML = `
                <div class="reaction-text">
                    <i class="fas fa-mouse-pointer"></i>
                    <h4>CLICK NOW!</h4>
                </div>
            `;
            GameKit.sfx('go');
        }, delay);
        
        box.addEventListener('click', () => this.handleClick());
    }
    
    handleClick() {
        if (this.waiting) {
            clearTimeout(this.timeout);
            this.earlyClicks++;
            this.round++; // Count this as a completed round
            
            // Add penalty: 5000ms for early click (very bad score)
            this.times.push(5000);
            
            const content = document.getElementById('reactionContent');
            content.innerHTML = `
                <div class="reaction-box too-soon">
                    <div class="reaction-text">
                        <i class="fas fa-exclamation-triangle"></i>
                        <h4>Too Soon!</h4>
                        <p>Wait for green screen</p>
                        <p class="rt-penalty">⚠️ Penalty: 5000ms added</p>
                        <button class="btn btn-primary" id="continueBtn">Continue (${this.round}/5)</button>
                    </div>
                </div>
            `;
            GameKit.sfx('wrong');
            document.getElementById('continueBtn').addEventListener('click', () => this.nextRound());
            this.updateStats();
            return;
        }
        
        const reactionTime = Date.now() - this.startTime;
        this.times.push(reactionTime);
        
        const content = document.getElementById('reactionContent');
        content.innerHTML = `
            <div class="reaction-box result">
                <div class="reaction-text">
                    <i class="fas fa-check-circle"></i>
                    <div class="reaction-time">${reactionTime}ms</div>
                    <p>${this.getRating(reactionTime)}</p>
                    <button class="btn btn-primary" id="nextRound">
                        ${this.round < 5 ? 'Next Round' : 'See Results'}
                        <i class="fas fa-arrow-right"></i>
                    </button>
                </div>
            </div>
        `;
        
        GameKit.sfx('correct');
        this.updateStats();
        
        document.getElementById('nextRound').addEventListener('click', () => this.nextRound());
    }
    
    getRating(time) {
        if (time < 200) return '🚀 Lightning Fast!';
        if (time < 300) return '⚡ Very Quick!';
        if (time < 400) return '👍 Good!';
        return '👌 Nice try!';
    }
    
    updateStats() {
        const avg = this.times.length > 0 
            ? Math.round(this.times.reduce((a, b) => a + b, 0) / this.times.length)
            : 0;
        document.getElementById('avgTime').textContent = avg;
        document.getElementById('roundNum').textContent = this.round;
    }
    
    endGame() {
        // Don't allow submission if player didn't complete any valid rounds
        if (this.times.length === 0) {
            const content = document.getElementById('reactionContent');
            content.innerHTML = `
                <div class="game-end">
                    <div class="game-icon">
                        <i class="fas fa-exclamation-triangle"></i>
                    </div>
                    <h4>Game Invalid</h4>
                    <p>No valid rounds completed. Score not submitted.</p>
                    <div class="game-actions">
                        <button class="btn btn-secondary" onclick="gameHub.games.reaction.start()">
                            <i class="fas fa-home"></i>
                            <span>Back to Home</span>
                        </button>
                        <button class="btn btn-primary" onclick="gameHub.games.reaction.startGame()">
                            <span>Try Again</span>
                            <i class="fas fa-redo"></i>
                        </button>
                    </div>
                </div>
            `;
            if (!this.ended) {
                this.ended = true;
                this.hub.endSound(false);
            }
            return;
        }
        
        const avg = Math.round(this.times.reduce((a, b) => a + b, 0) / this.times.length);
        const best = Math.min(...this.times);
        const validRounds = this.times.filter(t => t < 5000).length; // Rounds without penalties
        
        // For reaction game, lower time is better
        const calculatedScore = avg; // Use average time directly (lower is better)
        const isNewRecord = this.scoreManager.saveLocalHighScore(calculatedScore);
        const personalBest = this.scoreManager.getLocalHighScore();
        
        const content = document.getElementById('reactionContent');
        content.innerHTML = `
            <div class="game-end">
                ${isNewRecord ? `
                    <div class="new-record-banner">
                        <i class="fas fa-trophy"></i>
                        <span>NEW PERSONAL RECORD!</span>
                        <i class="fas fa-star"></i>
                    </div>
                ` : ''}
                <div class="game-icon success">
                    <i class="fas fa-trophy"></i>
                </div>
                <h4>Test Complete!</h4>
                <div class="final-stats-grid">
                    <div class="stat-item">
                        <div class="stat-value">${avg}ms</div>
                        <div class="stat-label">Average Time</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-value">${best}ms</div>
                        <div class="stat-label">Best Time</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-value">${validRounds}/5</div>
                        <div class="stat-label">Valid Rounds</div>
                    </div>
                </div>
                <ol class="rt-rounds">
                    ${this.times.map((t, i) => `
                        <li class="${t === 5000 ? 'rt-bad' : i === this.times.indexOf(best) ? 'rt-best' : ''}">
                            <span>Round ${i + 1}</span>
                            <span>${t === 5000 ? 'Too soon (+5000 ms)' : `${t} ms`}</span>
                        </li>
                    `).join('')}
                </ol>
                ${this.earlyClicks > 0 ? `
                    <div class="score-rating rt-warn">
                        <i class="fas fa-exclamation-triangle"></i> ${this.earlyClicks} early ${this.earlyClicks === 1 ? 'click' : 'clicks'} penalized
                    </div>
                ` : `<div class="score-rating">${this.getFinalRating(avg)}</div>`}
                ${personalBest > 0 && !isNewRecord ? `
                    <div class="highscore-info">
                        <i class="fas fa-medal"></i> Best Score: ${personalBest}ms (Fastest Average)
                    </div>
                ` : ''}
                <div class="game-actions">
                    <button class="btn btn-secondary" id="viewLeaderboardBtn" disabled style="opacity: 0.5;">
                        <i class="fas fa-spinner fa-spin"></i>
                        <span>Submitting...</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.reaction.start()">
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
        if (!this.ended) {
            this.ended = true;
            this.hub.endSound(validRounds > 0);
        }
        
        // Submit to global leaderboard AFTER showing UI
        this.scoreManager.submitGlobalScore(calculatedScore)
            .then(success => {
                const btn = document.getElementById('viewLeaderboardBtn');
                if (btn) {
                    btn.disabled = false;
                    btn.style.opacity = '1';
                    if (success) {
                        console.log('✅ Reaction Game: Score submitted to global leaderboard');
                        btn.innerHTML = '<i class="fas fa-trophy"></i> <span>View Leaderboard</span>';
                        btn.onclick = () => window.currentScoreManager?.showLeaderboard(true);
                    } else {
                        console.warn('⚠️ Reaction Game: Score submission failed');
                        btn.innerHTML = '<i class="fas fa-exclamation-triangle"></i> <span>View Leaderboard</span>';
                        btn.onclick = () => window.currentScoreManager?.showLeaderboard(false);
                    }
                }
            })
            .catch(err => {
                console.error('❌ Reaction Game: Failed to submit score:', err);
                const btn = document.getElementById('viewLeaderboardBtn');
                if (btn) {
                    btn.disabled = false;
                    btn.style.opacity = '1';
                    btn.innerHTML = '<i class="fas fa-exclamation-triangle"></i> <span>View Leaderboard</span>';
                    btn.onclick = () => window.currentScoreManager?.showLeaderboard(false);
                }
            });
    }
    
    getFinalRating(avg) {
        if (avg < 250) return '🏆 Superhuman Reflexes!';
        if (avg < 350) return '⚡ Lightning Fast!';
        if (avg < 450) return '👍 Above Average!';
        return '👌 Good Job!';
    }
    
    cleanup() {
        if (this.timeout) clearTimeout(this.timeout);
    }
}

// Theme: classic online reaction-test look: one big full-width panel that is calm blue while idle,
// red while you wait, green when it's time to click, with large clean millisecond numbers.
window.GameKit.style('reaction-theme', `
    #typingGame[data-game="reaction"] {
        --rt-page: #14171c; --rt-surface: #1d2128; --rt-hover: #272c35; --rt-line: rgba(255, 255, 255, 0.09);
        --rt-text: #e8ebf0; --rt-muted: #a6adb8; --rt-accent: #5aa9ee;
        --rt-blue: #2576c0; --rt-red: #ce2636; --rt-green: #178f3f; --rt-ink: #1d5fa0;
        --rt-sans: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        background: var(--rt-page);
        -webkit-backdrop-filter: none;
        backdrop-filter: none;
        scrollbar-color: var(--rt-hover) transparent;
    }
    body.light-theme #typingGame[data-game="reaction"] {
        --rt-page: #eef1f5; --rt-surface: #ffffff; --rt-hover: #e3e8ef; --rt-line: rgba(0, 0, 0, 0.09);
        --rt-text: #1b2330; --rt-muted: #566070; --rt-accent: #1d64a8;
    }
    #typingGame[data-game="reaction"] .reaction-game {
        max-width: 960px; padding: 1rem 1.25rem 1.25rem; background: transparent; border: 0; box-shadow: none;
        -webkit-backdrop-filter: none; backdrop-filter: none; color: var(--rt-text); font-family: var(--rt-sans);
        scrollbar-color: var(--rt-hover) transparent;
    }
    #typingGame[data-game="reaction"] .game-header { flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1rem; padding-bottom: 0.75rem; border-bottom-color: var(--rt-line); }
    #typingGame[data-game="reaction"] .game-header h3 { font-family: var(--rt-sans); font-size: clamp(1.05rem, 3.2vw, 1.35rem); font-weight: 700; color: var(--rt-text); }
    #typingGame[data-game="reaction"] .game-header h3 i,
    #typingGame[data-game="reaction"] .stat-box i { color: var(--rt-accent); }
    #typingGame[data-game="reaction"] .btn-back,
    #typingGame[data-game="reaction"] .game-close,
    #typingGame[data-game="reaction"] .btn-player-name {
        min-width: 44px; min-height: 44px; border: 1px solid var(--rt-line); border-radius: 10px; background: var(--rt-surface);
        color: var(--rt-text); font-family: var(--rt-sans); font-weight: 600; transform: none; transition: background-color 0.15s ease;
    }
    #typingGame[data-game="reaction"] .btn-back:hover,
    #typingGame[data-game="reaction"] .game-close:hover,
    #typingGame[data-game="reaction"] .btn-player-name:hover { background: var(--rt-hover); border-color: var(--rt-line); color: var(--rt-text); transform: none; }
    #typingGame[data-game="reaction"] button:focus-visible { outline: 3px solid var(--rt-accent); outline-offset: 2px; }
    #typingGame[data-game="reaction"] #reactionContent button:focus-visible { outline-color: #fff; }
    #typingGame[data-game="reaction"] .game-stats-row { flex-direction: row; gap: 0.75rem; margin-bottom: 1rem; }
    #typingGame[data-game="reaction"] .stat-box {
        flex: 1 1 0; min-width: 0; gap: 0.75rem; padding: 0.75rem 1rem;
        background: var(--rt-surface); border: 1px solid var(--rt-line); border-radius: 10px;
    }
    #typingGame[data-game="reaction"] .stat-box i { font-size: 1.25rem; }
    #typingGame[data-game="reaction"] .stat-value { font-family: var(--rt-sans); font-size: 1.75rem; font-weight: 700; color: var(--rt-text); font-variant-numeric: tabular-nums; }
    #typingGame[data-game="reaction"] .stat-label { color: var(--rt-muted); font-size: 0.78rem; letter-spacing: 0.03em; }
    #typingGame[data-game="reaction"] #reactionContent > .game-start-screen,
    #typingGame[data-game="reaction"] #reactionContent > .reaction-box,
    #typingGame[data-game="reaction"] #reactionContent > .game-end {
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        width: 100%; height: auto; min-height: clamp(320px, 56vh, 480px); padding: 2rem 1.25rem;
        border: 0; border-radius: 12px; background: var(--rt-blue); box-shadow: none;
        color: #fff; font-family: var(--rt-sans); text-align: center; transition: none; animation: none; transform: none;
    }
    #typingGame[data-game="reaction"] #reactionContent > .reaction-box.waiting { background: var(--rt-red); }
    #typingGame[data-game="reaction"] #reactionContent > .reaction-box.ready { background: var(--rt-green); }
    #typingGame[data-game="reaction"] .reaction-text { max-width: 640px; }
    #typingGame[data-game="reaction"] .reaction-text > i { font-size: clamp(2.5rem, 8vw, 3.5rem); margin-bottom: 0.75rem; color: #fff; }
    #typingGame[data-game="reaction"] .reaction-text h4 {
        margin: 0 0 0.5rem; font-size: clamp(2rem, 7vw, 3.25rem); font-weight: 700; line-height: 1.1; letter-spacing: -0.01em; color: #fff;
    }
    #typingGame[data-game="reaction"] .reaction-text p { margin: 0; font-size: 1.15rem; color: #fff; }
    #typingGame[data-game="reaction"] .reaction-time {
        margin: 0.25rem 0 0.75rem; font: 700 clamp(3.25rem, 13vw, 6rem)/1 var(--rt-sans);
        letter-spacing: -0.02em; color: #fff; text-shadow: none; font-variant-numeric: tabular-nums;
    }
    #typingGame[data-game="reaction"] .rt-penalty,
    #typingGame[data-game="reaction"] .rt-warn {
        display: inline-block; padding: 0.4rem 0.85rem; border-radius: 6px; background: rgba(0, 0, 0, 0.25); color: #fff; font-weight: 600;
    }
    #typingGame[data-game="reaction"] .reaction-text .rt-penalty { margin: 1rem 0 0; }
    #typingGame[data-game="reaction"] .reaction-text .btn { margin: 1.5rem auto 0; }
    #typingGame[data-game="reaction"] .reaction-text .btn i { display: inline-block; margin: 0; font-size: 1em; }
    #typingGame[data-game="reaction"] .btn-game-start,
    #typingGame[data-game="reaction"] .btn-view-leaderboard,
    #typingGame[data-game="reaction"] #reactionContent .btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 44px; padding: 0.7rem 1.5rem;
        border: 2px solid #fff; border-radius: 8px; background: #fff; color: var(--rt-ink); box-shadow: none; transform: none;
        font: 600 1rem/1.2 var(--rt-sans); transition: background-color 0.15s ease, color 0.15s ease;
    }
    #typingGame[data-game="reaction"] .btn-view-leaderboard,
    #typingGame[data-game="reaction"] #reactionContent .btn-secondary { background: rgba(0, 0, 0, 0.12); color: #fff; }
    #typingGame[data-game="reaction"] .btn::before { display: none; }
    #typingGame[data-game="reaction"] .btn-game-start:hover,
    #typingGame[data-game="reaction"] #reactionContent .btn-primary:hover { background: #e6f0fa; border-color: #e6f0fa; color: var(--rt-ink); transform: none; box-shadow: none; }
    #typingGame[data-game="reaction"] .btn-view-leaderboard:hover,
    #typingGame[data-game="reaction"] #reactionContent .btn-secondary:hover { background: rgba(0, 0, 0, 0.25); border-color: #fff; color: #fff; transform: none; box-shadow: none; }
    #typingGame[data-game="reaction"] .btn-game-start { margin-top: 0.75rem; padding: 0.85rem 2.25rem; font-size: 1.1rem; }
    #typingGame[data-game="reaction"] .game-icon-large { margin-bottom: 0.75rem; font-size: clamp(2.75rem, 9vw, 3.75rem); color: #fff; animation: none; }
    #typingGame[data-game="reaction"] .game-start-screen h4,
    #typingGame[data-game="reaction"] .game-end h4 {
        margin-bottom: 0.5rem; font-family: var(--rt-sans); font-size: clamp(1.75rem, 6vw, 2.75rem); font-weight: 700; line-height: 1.15; color: #fff;
    }
    #typingGame[data-game="reaction"] .game-description,
    #typingGame[data-game="reaction"] .game-end p { margin-bottom: 1rem; color: #fff; font-size: 1.15rem; }
    #typingGame[data-game="reaction"] .highscore-preview { margin: 0.75rem 0; padding: 0; background: none; border: 0; }
    #typingGame[data-game="reaction"] .score-preview-item { background: rgba(0, 0, 0, 0.2); border: 0; border-radius: 10px; transform: none; }
    #typingGame[data-game="reaction"] .score-preview-icon,
    #typingGame[data-game="reaction"] .score-preview-value,
    #typingGame[data-game="reaction"] .score-preview-label,
    #typingGame[data-game="reaction"] .score-preview-name,
    #typingGame[data-game="reaction"] .score-preview-empty,
    #typingGame[data-game="reaction"] .score-preview-empty p,
    #typingGame[data-game="reaction"] .score-preview-empty i { color: #fff; opacity: 1; }
    #typingGame[data-game="reaction"] .score-preview-value { font-family: var(--rt-sans); font-variant-numeric: tabular-nums; }
    #typingGame[data-game="reaction"] .game-rules { margin-top: 1.5rem; }
    #typingGame[data-game="reaction"] .rule-item,
    #typingGame[data-game="reaction"] .rule-item i { color: #fff; }
    #typingGame[data-game="reaction"] .game-icon { width: 72px; height: 72px; margin-bottom: 1rem; background: rgba(255, 255, 255, 0.16); border: 0; box-shadow: none; animation: none; }
    #typingGame[data-game="reaction"] .game-icon i { font-size: 2rem; color: #fff; }
    #typingGame[data-game="reaction"] .new-record-banner {
        padding: 0.6rem 1.25rem; border-radius: 8px; background: #fff; color: var(--rt-ink); box-shadow: none; font-size: 1rem;
    }
    #typingGame[data-game="reaction"] .final-stats-grid { display: flex; flex-direction: column; gap: 0.4rem; width: 100%; max-width: 420px; margin: 0.75rem auto; }
    #typingGame[data-game="reaction"] .final-stats-grid .stat-item {
        display: flex; flex-direction: row-reverse; justify-content: space-between; align-items: baseline; gap: 1rem;
        padding: 0.6rem 1rem; border: 0; border-radius: 8px; background: rgba(0, 0, 0, 0.18);
    }
    #typingGame[data-game="reaction"] .final-stats-grid .stat-value { font-size: 1.35rem; color: #fff; }
    #typingGame[data-game="reaction"] .final-stats-grid .stat-item:first-child .stat-value { font-size: 2rem; }
    #typingGame[data-game="reaction"] .final-stats-grid .stat-label { color: #fff; font-size: 0.95rem; text-transform: none; letter-spacing: 0; }
    #typingGame[data-game="reaction"] .rt-rounds {
        display: flex; flex-direction: column; gap: 2px; width: 100%; max-width: 420px; margin: 0 auto 0.75rem; padding: 0;
        list-style: none; border-radius: 8px; overflow: hidden;
    }
    #typingGame[data-game="reaction"] .rt-rounds li {
        display: flex; justify-content: space-between; gap: 1rem; padding: 0.45rem 1rem;
        background: rgba(0, 0, 0, 0.1); color: #fff; font-size: 0.95rem; font-variant-numeric: tabular-nums;
    }
    #typingGame[data-game="reaction"] .rt-rounds li.rt-bad { background: rgba(0, 0, 0, 0.28); }
    #typingGame[data-game="reaction"] .rt-rounds li.rt-best { background: #fff; color: var(--rt-ink); font-weight: 700; }
    #typingGame[data-game="reaction"] .rt-rounds li.rt-best span:first-child::after { content: ' \\00B7  best'; font-weight: 600; }
    #typingGame[data-game="reaction"] .score-rating { margin: 0.5rem 0; color: #fff; font-size: 1.2rem; font-weight: 600; }
    #typingGame[data-game="reaction"] .highscore-info { margin: 0.5rem 0; background: rgba(0, 0, 0, 0.2); border: 0; border-radius: 8px; color: #fff; }
    #typingGame[data-game="reaction"] .highscore-info i { color: #fff; }
    #typingGame[data-game="reaction"] .game-actions { gap: 0.6rem; margin-top: 1rem; }
    @media (max-width: 480px) {
        #typingGame[data-game="reaction"] .reaction-game { padding: 0.75rem; }
        #typingGame[data-game="reaction"] .stat-box { padding: 0.6rem 0.75rem; gap: 0.5rem; }
        #typingGame[data-game="reaction"] .stat-value { font-size: 1.4rem; }
        #typingGame[data-game="reaction"] #reactionContent > .game-start-screen,
        #typingGame[data-game="reaction"] #reactionContent > .reaction-box,
        #typingGame[data-game="reaction"] #reactionContent > .game-end { min-height: clamp(280px, 50vh, 420px); padding: 1.5rem 0.9rem; }
        #typingGame[data-game="reaction"] #reactionContent .game-actions .btn { flex: 1 1 100%; }
    }
    @media (prefers-reduced-motion: reduce) {
        #typingGame[data-game="reaction"] .reaction-game,
        #typingGame[data-game="reaction"] .new-record-banner,
        #typingGame[data-game="reaction"] .new-record-banner i { animation: none; }
        #typingGame[data-game="reaction"] * { transition: none; }
    }
`);

window.ReactionGame = ReactionGame;
window.GameKit.register('reaction', ReactionGame);
