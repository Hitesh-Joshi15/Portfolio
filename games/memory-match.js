// Memory Match (MemoryGame). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 2: MEMORY MATCH
// ===================================

class MemoryGame {
    constructor(hub) {
        this.hub = hub;
        this.score = 0;
        this.moves = 0;
        this.firstCard = null;
        this.secondCard = null;
        this.lockBoard = false;
        this.matchedPairs = 0;
        this.ended = false; // board completed: end sound played for this run
        this.flipTimer = null; // turns a mismatched pair face down again
        this.endTimer = null; // short pause before the results screen
        this.scoreManager = new HighScoreManager('memoryGame', 'lower');
        
        // Generic solid icons (no brand logos); the name after "fa-" is what screen readers hear.
        this.icons = [
            'fa-code', 'fa-terminal', 'fa-bug', 'fa-database',
            'fa-server', 'fa-cloud', 'fa-microchip', 'fa-code-branch'
        ];
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        
        // Get high scores (async because it fetches from Firebase)
        const highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch
        
        this.hub.container.innerHTML = `
            <div class="memory-game glass-effect">
                <div class="game-header">
                    <button class="btn-back" onclick="gameHub.backToMenu()">
                        <i class="fas fa-arrow-left"></i>
                    </button>
                    <h3><i class="fas fa-brain"></i> Memory Match</h3>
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
                            <div class="stat-value" id="memoryScore">0</div>
                            <div class="stat-label">Pairs</div>
                        </div>
                    </div>
                    <div class="stat-box">
                        <i class="fas fa-mouse-pointer"></i>
                        <div>
                            <div class="stat-value" id="memoryMoves">0</div>
                            <div class="stat-label">Moves</div>
                        </div>
                    </div>
                </div>
                
                <div class="game-content" id="memoryContent">
                    <div class="game-start-screen">
                        <div class="game-icon-large">
                            <i class="fas fa-brain"></i>
                        </div>
                        <h4>Memory Challenge</h4>
                        <p class="game-description">Match pairs of developer icons</p>
                        
                        ${highScoreHTML}
                        
                        <button class="btn-game-start" id="startMemory">
                            <i class="fas fa-play"></i>
                            <span>Start Game</span>
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        document.getElementById('startMemory').addEventListener('click', () => this.startGame());
        document.getElementById('btnSetName').addEventListener('click', () => {
            const name = this.scoreManager.promptForName();
            document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
        });
    }
    
    startGame() {
        this.clearTimers();
        this.resetBoard();
        this.score = 0;
        this.moves = 0;
        this.matchedPairs = 0;
        this.ended = false;
        this.updateStats();
        
        const cards = this.createCards();
        const content = document.getElementById('memoryContent');
        content.innerHTML = `
            <div class="memory-grid">
                ${cards.map((icon, index) => `
                    <div class="memory-card" role="button" tabindex="0" data-icon="${icon}" data-index="${index}" aria-label="Card ${index + 1}, face down">
                        <div class="card-front" aria-hidden="true"></div>
                        <div class="card-back suit-${this.icons.indexOf(icon) % 2 ? 'red' : 'black'}" aria-hidden="true">
                            <span class="card-pip"><i class="fas ${icon}"></i></span>
                            <i class="fas ${icon}"></i>
                            <span class="card-pip card-pip-end"><i class="fas ${icon}"></i></span>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
        
        content.querySelectorAll('.memory-card').forEach(card => {
            card.addEventListener('click', () => this.flipCard(card));
            card.addEventListener('keydown', e => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                this.flipCard(card);
            });
        });
    }
    
    labelCard(card) {
        const position = `Card ${Number(card.dataset.index) + 1}`;
        const name = card.dataset.icon.replace(/^fa-/, '').replace(/-/g, ' ');
        if (card.classList.contains('matched')) {
            card.setAttribute('aria-label', `${position}, ${name}, matched`);
            card.setAttribute('aria-disabled', 'true');
        } else {
            card.setAttribute('aria-label', card.classList.contains('flipped') ? `${position}, ${name}` : `${position}, face down`);
        }
    }
    
    createCards() {
        const doubled = [...this.icons, ...this.icons];
        return doubled.sort(() => Math.random() - 0.5);
    }
    
    flipCard(card) {
        if (this.lockBoard) return;
        if (card === this.firstCard) return;
        if (card.classList.contains('flipped')) return;
        
        card.classList.add('flipped');
        this.labelCard(card);
        GameKit.sfx('flip');
        
        if (!this.firstCard) {
            this.firstCard = card;
            return;
        }
        
        this.secondCard = card;
        this.moves++;
        this.updateStats();
        this.checkMatch();
    }
    
    checkMatch() {
        const isMatch = this.firstCard.dataset.icon === this.secondCard.dataset.icon;
        
        if (isMatch) {
            this.disableCards();
            this.score++;
            this.matchedPairs++;
            
            if (this.matchedPairs === this.icons.length) {
                if (!this.ended) { // the board is complete: one end sound per run
                    this.ended = true;
                    this.hub.endSound(true);
                }
                this.endTimer = setTimeout(() => this.endGame(), 500);
            } else {
                GameKit.sfx('match');
            }
        } else {
            this.unflipCards();
            GameKit.sfx('mismatch');
        }
    }
    
    disableCards() {
        this.firstCard.classList.add('matched');
        this.secondCard.classList.add('matched');
        this.labelCard(this.firstCard);
        this.labelCard(this.secondCard);
        this.resetBoard();
    }
    
    unflipCards() {
        this.lockBoard = true;
        const [first, second] = [this.firstCard, this.secondCard];
        this.flipTimer = setTimeout(() => {
            this.flipTimer = null;
            [first, second].forEach(card => {
                card.classList.remove('flipped');
                this.labelCard(card);
            });
            this.resetBoard();
        }, 1000);
    }
    
    resetBoard() {
        [this.firstCard, this.secondCard, this.lockBoard] = [null, null, false];
    }
    
    clearTimers() {
        clearTimeout(this.flipTimer);
        clearTimeout(this.endTimer);
        this.flipTimer = null;
        this.endTimer = null;
    }
    
    updateStats() {
        const score = document.getElementById('memoryScore');
        const moves = document.getElementById('memoryMoves');
        if (score) score.textContent = this.score;
        if (moves) moves.textContent = this.moves;
    }
    
    endGame() {
        this.endTimer = null;
        const content = document.getElementById('memoryContent');
        const rating = this.moves <= 12 ? '🏆 Perfect!' : this.moves <= 20 ? '⭐ Great!' : '👍 Good!';
        
        // For Memory Game, lower moves is better
        const calculatedScore = this.moves; // Use moves directly (lower is better)
        const isNewRecord = this.scoreManager.saveLocalHighScore(calculatedScore);
        const personalBest = this.scoreManager.getLocalHighScore();
        
        if (!content) { // board already gone: the finished run is still recorded
            this.scoreManager.submitGlobalScore(calculatedScore)
                .catch(err => console.error('❌ Memory Game: Failed to submit score:', err));
            return;
        }
        
        // Show initial content with loading indicator for leaderboard button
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
                <h4>Congratulations!</h4>
                <div class="final-stats-grid">
                    <div class="stat-item">
                        <div class="stat-value">${this.score}</div>
                        <div class="stat-label">Pairs Matched</div>
                    </div>
                    <div class="stat-item">
                        <div class="stat-value">${this.moves}</div>
                        <div class="stat-label">Total Moves</div>
                    </div>
                </div>
                <div class="score-rating">${rating}</div>
                ${personalBest > 0 && !isNewRecord ? `
                    <div class="highscore-info">
                        <i class="fas fa-medal"></i> Best Score: ${personalBest} (Fewest Moves)
                    </div>
                ` : ''}
                <div class="game-actions">
                    <button class="btn btn-secondary" id="viewLeaderboardBtn" disabled style="opacity: 0.5;">
                        <i class="fas fa-spinner fa-spin"></i>
                        <span>Submitting...</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.memory.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                    <button class="btn btn-primary" id="playAgain">
                        <span>Play Again</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
        
        document.getElementById('playAgain').addEventListener('click', () => this.startGame());
        
        // Submit to global leaderboard AFTER showing UI
        this.scoreManager.submitGlobalScore(calculatedScore)
            .then(success => {
                const btn = document.getElementById('viewLeaderboardBtn');
                if (btn) {
                    btn.disabled = false;
                    btn.style.opacity = '1';
                    if (success) {
                        console.log('✅ Memory Game: Score submitted to global leaderboard');
                        btn.innerHTML = '<i class="fas fa-trophy"></i> <span>View Leaderboard</span>';
                        btn.onclick = () => window.currentScoreManager?.showLeaderboard(true);
                    } else {
                        console.warn('⚠️ Memory Game: Score submission failed');
                        btn.innerHTML = '<i class="fas fa-exclamation-triangle"></i> <span>Submission Failed</span>';
                        btn.onclick = () => window.currentScoreManager?.showLeaderboard(false);
                    }
                }
            })
            .catch(err => {
                console.error('❌ Memory Game: Failed to submit score:', err);
                const btn = document.getElementById('viewLeaderboardBtn');
                if (btn) {
                    btn.disabled = false;
                    btn.style.opacity = '1';
                    btn.innerHTML = '<i class="fas fa-exclamation-triangle"></i> <span>View Leaderboard</span>';
                    btn.onclick = () => window.currentScoreManager?.showLeaderboard(false);
                }
            });
    }
    
    cleanup() {
        const finished = this.endTimer !== null; // board completed but results not shown yet
        this.clearTimers();
        this.resetBoard();
        if (finished) this.endGame(); // still save/submit the completed run
    }
}

// Classic "concentration" card table: green felt with a wooden rail and red lattice card backs in Creative,
// a maple tabletop with blue card backs in Formal. Cards flip in 3D (instant with reduced motion);
// matched cards stay face up with a ring.
(() => {
    const S = '#typingGame[data-game="memory"]';
    const serif = "Georgia, 'Times New Roman', serif";
    const chips = `${S} .btn-back, ${S} .game-close, ${S} .btn-player-name`;
    window.GameKit.style('memory-theme', `
        ${S} {
            --mm-felt-a: #136640; --mm-felt-b: #0a3d25; --mm-rail-a: #6b3f1d; --mm-rail-b: #3d2210;
            --mm-ink: #f5f0e1; --mm-muted: #d9d2bd; --mm-gold: #f2c94c; --mm-focus: #ffd54f; --mm-match: #f2c94c;
            --mm-panel: rgba(0, 0, 0, 0.28); --mm-line: rgba(245, 240, 225, 0.3);
            --mm-back-a: #b3202a; --mm-back-b: #861820; --mm-face: #fbf8ef; --mm-red: #b3202a; --mm-black: #1d1d1f;
            --mm-btn: #f2c94c; --mm-btn-ink: #2a1a05; --mm-shadow: rgba(0, 0, 0, 0.45);
            background: radial-gradient(120% 90% at 50% 0%, #1b2a22 0%, #0b120e 70%);
        }
        body.light-theme ${S} {
            --mm-felt-a: #f1dfc0; --mm-felt-b: #e4c89c; --mm-rail-a: #8a5a2b; --mm-rail-b: #5e3b1a;
            --mm-ink: #3a2614; --mm-muted: #5c4128; --mm-gold: #6b4500; --mm-focus: #1d4ed8; --mm-match: #2f7d32;
            --mm-panel: rgba(255, 255, 255, 0.55); --mm-line: rgba(90, 60, 30, 0.35);
            --mm-back-a: #1f4e9c; --mm-back-b: #173b78;
            --mm-btn: #1f4e9c; --mm-btn-ink: #ffffff; --mm-shadow: rgba(60, 40, 20, 0.25);
            background: linear-gradient(180deg, #f6efe3, #eadfcb);
        }
        ${S} .memory-game {
            width: min(100%, 640px); max-width: 640px; margin: 1rem auto; padding: 1.1rem 1.25rem;
            color: var(--mm-ink); border: 10px solid transparent; border-radius: 24px;
            background:
                repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.025) 0 2px, transparent 2px 5px) padding-box,
                radial-gradient(120% 90% at 50% 35%, var(--mm-felt-a), var(--mm-felt-b)) padding-box,
                repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.07) 0 2px, transparent 2px 11px) border-box,
                linear-gradient(180deg, var(--mm-rail-a), var(--mm-rail-b)) border-box;
            box-shadow: inset 0 0 0 2px rgba(0, 0, 0, 0.2), inset 0 0 50px rgba(0, 0, 0, 0.3), 0 18px 40px var(--mm-shadow);
            backdrop-filter: none; -webkit-backdrop-filter: none;
        }
        body.light-theme ${S} .memory-game {
            background:
                repeating-linear-gradient(90deg, rgba(120, 80, 40, 0.06) 0 1px, transparent 1px 7px) padding-box,
                linear-gradient(180deg, var(--mm-felt-a), var(--mm-felt-b)) padding-box,
                repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.08) 0 2px, transparent 2px 11px) border-box,
                linear-gradient(180deg, var(--mm-rail-a), var(--mm-rail-b)) border-box;
            box-shadow: inset 0 0 0 1px rgba(90, 60, 30, 0.25), 0 16px 34px var(--mm-shadow);
        }
        ${S} button:focus-visible { outline: 3px solid var(--mm-focus); outline-offset: 2px; }

        /* Header and counters */
        ${S} .game-header { flex-wrap: wrap; gap: 0.6rem; margin-bottom: 0.9rem; padding-bottom: 0.75rem; border-bottom: 1px solid var(--mm-line); }
        ${S} .game-header h3 { flex: 1 1 auto; min-width: 0; margin: 0; color: var(--mm-ink); font: 700 clamp(1.15rem, 3.4vw, 1.45rem)/1.2 ${serif}; }
        ${S} .game-header h3 i { color: var(--mm-gold); }
        ${chips} {
            display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; min-width: 40px; min-height: 40px; padding: 0 0.85rem;
            background: var(--mm-panel); color: var(--mm-ink); border: 1px solid var(--mm-line); border-radius: 999px; transform: none;
            font: 600 0.9rem/1 system-ui, sans-serif;
        }
        ${S} .btn-back, ${S} .game-close { width: 40px; padding: 0; }
        ${S} .btn-back:hover, ${S} .game-close:hover, ${S} .btn-player-name:hover { background: var(--mm-panel); color: var(--mm-ink); border-color: var(--mm-gold); transform: none; }
        ${S} .btn-player-name i { color: var(--mm-gold); }
        ${S} .game-stats-row { flex-direction: row; gap: 0.6rem; margin-bottom: 0.9rem; }
        ${S} .game-stats-row .stat-box {
            flex: 1 1 0; gap: 0.7rem; padding: 0.5rem 0.85rem; background: var(--mm-panel); border: 1px solid var(--mm-line); border-radius: 12px;
        }
        ${S} .stat-box i { font-size: 1.15rem; color: var(--mm-gold); }
        ${S} .stat-value { color: var(--mm-ink); font: 700 1.45rem/1 ${serif}; }
        ${S} .stat-label { color: var(--mm-muted); font: 600 0.8rem/1.2 system-ui, sans-serif; letter-spacing: 0.08em; }

        /* Cards */
        ${S} .memory-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(6px, 1.6vw, 14px); padding: 0;
            width: min(100%, clamp(240px, calc((100vh - 290px) * 0.75), 460px)); margin: 0.25rem auto 0.5rem;
        }
        ${S} .memory-card {
            aspect-ratio: 3 / 4; background: transparent; border: 0; border-radius: 10px; perspective: 900px;
            font-size: clamp(1.1rem, min(calc((100vh - 290px) * 0.075), 8vw), 2.6rem);
        }
        ${S} .card-front, ${S} .card-back {
            border: 0; border-radius: 10px; font-size: inherit; -webkit-backface-visibility: hidden; backface-visibility: hidden;
            transition: transform 0.45s cubic-bezier(0.2, 0.7, 0.3, 1), box-shadow 0.2s ease;
            box-shadow: 0 2px 5px rgba(0, 0, 0, 0.35);
        }
        ${S} .card-front {
            background:
                repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.16) 0 2px, transparent 2px 9px),
                repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.16) 0 2px, transparent 2px 9px),
                linear-gradient(135deg, var(--mm-back-a), var(--mm-back-b));
            box-shadow: inset 0 0 0 4px var(--mm-face), inset 0 0 0 5px rgba(0, 0, 0, 0.2), 0 2px 5px rgba(0, 0, 0, 0.35);
        }
        ${S} .card-back { background: var(--mm-face); box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12), 0 2px 5px rgba(0, 0, 0, 0.35); }
        ${S} .card-back.suit-red { color: var(--mm-red); }
        ${S} .card-back.suit-black { color: var(--mm-black); }
        ${S} .card-pip { position: absolute; top: 7%; left: 9%; font-size: 0.36em; line-height: 1; }
        ${S} .card-pip-end { top: auto; left: auto; bottom: 7%; right: 9%; transform: rotate(180deg); }
        ${S} .memory-card:hover:not(.flipped):not(.matched) .card-front {
            box-shadow: inset 0 0 0 4px var(--mm-face), inset 0 0 0 5px rgba(0, 0, 0, 0.2), 0 6px 14px rgba(0, 0, 0, 0.45);
        }
        ${S} .memory-card:focus-visible { outline: 3px solid var(--mm-focus); outline-offset: 3px; }
        ${S} .memory-card.matched { opacity: 1; }
        ${S} .memory-card.matched .card-back { box-shadow: 0 0 0 3px var(--mm-match), 0 0 14px rgba(242, 201, 76, 0.35); }
        body.light-theme ${S} .memory-card.matched .card-back { box-shadow: 0 0 0 3px var(--mm-match), 0 2px 6px rgba(0, 0, 0, 0.2); }
        ${S} .memory-card.matched::after {
            content: '\\f00c'; content: '\\f00c' / ''; position: absolute; top: -7px; right: -7px; z-index: 2; display: grid; place-items: center;
            width: 20px; height: 20px; border-radius: 50%; background: var(--mm-match); color: var(--mm-btn-ink);
            font: 900 0.65rem/1 'Font Awesome 6 Free', 'Font Awesome 5 Free'; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
        }
        body.light-theme ${S} .memory-card.matched::after { color: #ffffff; }

        /* Start and results screens */
        ${S} .game-start-screen { padding: 1rem 0.5rem 1.25rem; color: var(--mm-ink); }
        ${S} .game-icon-large { margin-bottom: 0.75rem; font-size: 3.6rem; color: var(--mm-gold); }
        ${S} .game-start-screen h4, ${S} .game-end h4 { margin-bottom: 0.4rem; color: var(--mm-ink); font: 700 clamp(1.4rem, 4vw, 1.8rem)/1.2 ${serif}; }
        ${S} .game-start-screen .game-description { margin-bottom: 1.1rem; color: var(--mm-muted); }
        ${S} .highscore-preview { margin: 0 0 1rem; background: var(--mm-panel); border: 1px solid var(--mm-line); border-radius: 14px; }
        ${S} .score-preview-item, ${S} .score-preview-item:hover { background: var(--mm-face); color: #1d1d1f; border: 0; transform: none; box-shadow: 0 2px 5px rgba(0, 0, 0, 0.3); }
        ${S} .score-preview-item.personal .score-preview-icon, ${S} .score-preview-item.personal .score-preview-value { color: #1d1d1f; }
        ${S} .score-preview-item.global .score-preview-icon, ${S} .score-preview-item.global .score-preview-value { color: #9b1b24; }
        ${S} .score-preview-icon { opacity: 1; }
        ${S} .score-preview-label, ${S} .score-preview-name { color: #4a4a4a; opacity: 1; }
        ${S} .score-preview-label { font-weight: 700; }
        ${S} .score-preview-empty { opacity: 1; }
        ${S} .score-preview-empty p { color: var(--mm-ink); font-weight: 600; }
        ${S} .score-preview-empty i { color: var(--mm-gold); opacity: 1; }
        ${S} .btn-view-leaderboard, ${S} .btn-view-leaderboard:hover, ${S} .game-end .btn-secondary, ${S} .game-end .btn-secondary:hover {
            min-height: 44px; background: var(--mm-panel); color: var(--mm-ink); border: 1px solid var(--mm-ink); border-radius: 999px; box-shadow: none; transform: none;
        }
        ${S} .btn-view-leaderboard, ${S} .btn-game-start, ${S} .game-end .btn { font: 600 0.95rem/1.1 system-ui, sans-serif; letter-spacing: normal; text-transform: none; }
        ${S} .btn-view-leaderboard { margin-bottom: 1.1rem; }
        ${S} .btn-view-leaderboard i, ${S} .game-end .btn-secondary i { color: var(--mm-gold); }
        ${S} .btn-game-start, ${S} .btn-game-start:hover, ${S} .game-end .btn-primary, ${S} .game-end .btn-primary:hover {
            min-height: 46px; background: var(--mm-btn); color: var(--mm-btn-ink); border: 0; border-radius: 999px;
            box-shadow: 0 4px 12px var(--mm-shadow); transform: none;
        }
        ${S} .btn-view-leaderboard:hover, ${S} .game-end .btn-secondary:hover, ${S} .btn-game-start:hover, ${S} .game-end .btn-primary:hover { filter: brightness(1.08); }
        ${S} .game-end .btn { padding: 0 1.3rem; }
        ${S} .game-end .btn::before { display: none; }
        ${S} .game-end { padding: 1rem 0.5rem; }
        ${S} .game-icon.success { width: 84px; height: 84px; background: var(--mm-panel); border: 3px solid var(--mm-gold); animation: none; box-shadow: 0 0 0 6px rgba(242, 201, 76, 0.18); }
        ${S} .game-icon.success i { font-size: 2.4rem; color: var(--mm-gold); }
        ${S} .final-stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; margin: 1rem 0; }
        ${S} .final-stats-grid .stat-item { padding: 0.9rem; background: var(--mm-panel); border: 1px solid var(--mm-line); border-radius: 12px; }
        ${S} .score-rating { margin: 1rem 0; color: var(--mm-ink); font-family: ${serif}; }
        ${S} .highscore-info { background: var(--mm-panel); color: var(--mm-ink); border: 1px solid var(--mm-line); }
        ${S} .highscore-info i { color: var(--mm-gold); }

        @media (max-width: 480px) {
            ${S} .memory-game { padding: 0.75rem; border-width: 7px; border-radius: 18px; }
            ${S} .card-pip { display: none; }
            ${S} .stat-value { font-size: 1.25rem; }
        }
        @media (prefers-reduced-motion: reduce) {
            ${S} .card-front, ${S} .card-back { transition: none; }
            ${S} .game-icon-large, ${S} .new-record-banner { animation: none; }
        }
    `);
})();

window.MemoryGame = MemoryGame;
window.GameKit.register('memory', MemoryGame);
