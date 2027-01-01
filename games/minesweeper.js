// Minesweeper (Minesweeper). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 10: MINESWEEPER
// ===================================

class Minesweeper {
    constructor(hub) {
        this.hub = hub;
        this.grid = [];
        this.gridSize = 10;
        this.mineCount = 15;
        this.revealedCount = 0;
        this.flaggedCount = 0;
        this.clickCount = 0;
        this.difficulty = 'medium'; // easy, medium, hard
        this.gameState = 'playing'; // playing, won, lost
        this.ended = false; // this run already finished (score saved, end sound played)
        this.startTime = null; // set on the first reveal, when the clock starts
        this.timer = null;
        this.overTimer = null; // delay before the game-over screen replaces the board
        this.session = 0; // bumped on every start/new game so a stale start() fetch can't redraw
        this.highScoreHTML = null; // Store for start screen
        this.scoreManager = new HighScoreManager('minesweeper');
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        this.resetRun();
        const session = this.session;
        
        // Get high scores (async because it fetches from Firebase)
        this.highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this || session !== this.session) return; // player left or started a board during the fetch
        
        this.showGame();
    }
    
    // Fresh board straight away (Start button, smiley, New Game, Play Again).
    newGame() {
        this.resetRun();
        this.highScoreHTML = null;
        this.showGame();
        this.initializeGrid();
    }
    
    resetRun() {
        this.clearTimers();
        this.session++;
        this.grid = [];
        this.revealedCount = 0;
        this.flaggedCount = 0;
        this.clickCount = 0;
        this.difficulty = 'medium';
        this.gameState = 'playing';
        this.ended = false;
        this.startTime = null;
    }
    
    clearTimers() {
        clearInterval(this.timer);
        clearTimeout(this.overTimer);
        this.timer = null;
        this.overTimer = null;
    }
    
    // Three-digit counter text like the classic LED displays ("015", "-03"); capped at -99..999.
    ledText(value) {
        const n = Math.max(-99, Math.min(999, Math.trunc(value)));
        return n < 0 ? `-${String(-n).padStart(2, '0')}` : String(n).padStart(3, '0');
    }
    
    showGame() {
        // Only show start screen with scoreboard if highScoreHTML is available (first time)
        if (this.highScoreHTML) {
            this.hub.container.innerHTML = `
                <div class="minesweeper-game glass-effect">
                    <div class="game-header">
                        <button class="btn-back" onclick="gameHub.backToMenu()">
                            <i class="fas fa-arrow-left"></i>
                        </button>
                        <h3><i class="fas fa-bomb"></i> Minesweeper</h3>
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
                                <i class="fas fa-bomb"></i>
                            </div>
                            <h4>Minesweeper Challenge</h4>
                            <p class="game-description">Classic game with bitwise operations</p>
                            
                            ${this.highScoreHTML}
                            
                            <button class="btn-game-start" id="startMinesweeper">
                                <i class="fas fa-play"></i>
                                <span>Start Game</span>
                            </button>
                        </div>
                    </div>
                </div>
            `;
            
            document.getElementById('startMinesweeper').addEventListener('click', () => this.newGame());
            document.getElementById('btnSetName').addEventListener('click', () => {
                const name = this.scoreManager.promptForName();
                document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
            });
            return;
        }
        
        this.hub.container.innerHTML = `
            <div class="minesweeper-game ms-board glass-effect" style="--ms-cols: ${this.gridSize}">
                <div class="game-header">
                    <button class="back-btn" onclick="gameHub.showMenu()">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                    <h2><i class="fas fa-bomb"></i> Minesweeper</h2>
                </div>
                
                <div class="minesweeper-stats ms-panel">
                    <div class="ms-led" title="Mines left">
                        <span class="ms-sr">Mines left: </span><span id="msMinesLeft">${this.ledText(this.mineCount)}</span>
                    </div>
                    <button class="ms-face" type="button" onclick="gameHub.games.minesweeper.newGame()" aria-label="New game" title="New game"></button>
                    <div class="ms-led" title="Time (seconds)">
                        <span class="ms-sr">Time: </span><span id="timeCount">${this.ledText(0)}</span><span class="ms-sr"> seconds</span>
                    </div>
                </div>
                
                <div class="minesweeper-grid" id="mineGrid"></div>
                
                <div class="ms-statusbar">
                    <div class="stat-box">
                        <i class="fas fa-bomb" aria-hidden="true"></i>
                        <span id="mineCount">${this.mineCount}</span> mines
                    </div>
                    <div class="stat-box">
                        <i class="fas fa-flag" aria-hidden="true"></i>
                        <span id="flagCount">0</span> flags
                    </div>
                </div>
                
                <div class="minesweeper-info">
                    <p><strong>Left Click:</strong> Reveal cell | <strong>Right Click:</strong> Flag/Unflag</p>
                    <p><strong>Bitwise Mode:</strong> Cells use binary flags (revealed=0x01, flagged=0x02, mine=0x04)</p>
                </div>
                
                <div class="minesweeper-controls">
                    <button class="new-game-btn" onclick="gameHub.games.minesweeper.newGame()">
                        <i class="fas fa-redo"></i> New Game
                    </button>
                </div>
            </div>
        `;
        
        // The smiley shows 😮 while a cell is being pressed, like the classic game.
        const board = this.hub.container.querySelector('.minesweeper-game');
        const gridEl = document.getElementById('mineGrid');
        const press = on => board.classList.toggle('ms-pressing', on);
        gridEl.addEventListener('pointerdown', e => {
            if (e.button === 0 && this.gameState === 'playing' && e.target.closest('.mine-cell:not(.revealed):not(.flagged)')) press(true);
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => gridEl.addEventListener(type, () => press(false)));
    }
    
    initializeGrid() {
        // Create cells
        for (let y = 0; y < this.gridSize; y++) {
            this.grid[y] = [];
            for (let x = 0; x < this.gridSize; x++) {
                this.grid[y][x] = {
                    isMine: false,
                    isRevealed: false,
                    isFlagged: false,
                    neighborMines: 0,
                    bitwise: 0 // 0x01=revealed, 0x02=flagged, 0x04=mine
                };
            }
        }
        
        // Place mines randomly
        let minesPlaced = 0;
        while (minesPlaced < this.mineCount) {
            const x = Math.floor(Math.random() * this.gridSize);
            const y = Math.floor(Math.random() * this.gridSize);
            
            if (!this.grid[y][x].isMine) {
                this.grid[y][x].isMine = true;
                this.grid[y][x].bitwise |= 0x04; // Set mine bit
                minesPlaced++;
            }
        }
        
        // Calculate neighbor counts
        for (let y = 0; y < this.gridSize; y++) {
            for (let x = 0; x < this.gridSize; x++) {
                if (!this.grid[y][x].isMine) {
                    this.grid[y][x].neighborMines = this.countNeighborMines(x, y);
                }
            }
        }
        
        this.renderGrid();
    }
    
    countNeighborMines(x, y) {
        let count = 0;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nx = x + dx;
                const ny = y + dy;
                if (nx >= 0 && nx < this.gridSize && ny >= 0 && ny < this.gridSize) {
                    if (this.grid[ny][nx].isMine) count++;
                }
            }
        }
        return count;
    }
    
    renderGrid() {
        const gridEl = document.getElementById('mineGrid');
        if (!gridEl) return; // start screen is showing — grid renders after Start
        gridEl.style.gridTemplateColumns = `repeat(${this.gridSize}, var(--ms-cell, 40px))`;
        gridEl.innerHTML = '';
        const minesLeft = document.getElementById('msMinesLeft');
        if (minesLeft) minesLeft.textContent = this.ledText(this.mineCount - this.flaggedCount);
        
        for (let y = 0; y < this.gridSize; y++) {
            for (let x = 0; x < this.gridSize; x++) {
                const cell = document.createElement('div');
                cell.className = 'mine-cell';
                cell.dataset.x = x;
                cell.dataset.y = y;
                
                const cellData = this.grid[y][x];
                
                if (cellData.isRevealed) {
                    cell.classList.add('revealed');
                    if (cellData.isMine) {
                        cell.innerHTML = '<i class="fas fa-bomb"></i>';
                        cell.classList.add('mine');
                        if (cellData.exploded) cell.classList.add('exploded');
                    } else if (cellData.neighborMines > 0) {
                        cell.textContent = cellData.neighborMines;
                        cell.classList.add(`number-${cellData.neighborMines}`);
                    }
                } else if (cellData.isFlagged) {
                    cell.innerHTML = '<i class="fas fa-flag"></i>';
                    cell.classList.add('flagged');
                }
                
                cell.addEventListener('click', () => this.clickCell(x, y));
                cell.addEventListener('contextmenu', (e) => {
                    e.preventDefault();
                    this.toggleFlag(x, y);
                });
                
                gridEl.appendChild(cell);
            }
        }
    }
    
    // One sound per click, however far the opening floods: 'reveal' for safe ground, 'explode' for a mine.
    clickCell(x, y) {
        const cell = this.grid[y][x];
        if (this.gameState !== 'playing' || cell.isRevealed || cell.isFlagged) return;
        GameKit.sfx(cell.isMine ? 'explode' : 'reveal');
        this.revealCell(x, y);
    }
    
    revealCell(x, y) {
        if (this.gameState !== 'playing') return;
        
        const cell = this.grid[y][x];
        if (cell.isRevealed || cell.isFlagged) return;
        
        if (this.startTime === null) this.startTimer(); // the clock starts on the first reveal
        this.clickCount++; // Track clicks for efficiency scoring
        
        cell.isRevealed = true;
        cell.bitwise |= 0x01; // Set revealed bit
        this.revealedCount++;
        
        if (cell.isMine) {
            cell.exploded = true; // the mine that was clicked is drawn on red
            this.gameOver(false);
            return;
        }
        
        // If no neighbor mines, reveal neighbors recursively
        if (cell.neighborMines === 0) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;
                    const nx = x + dx;
                    const ny = y + dy;
                    if (nx >= 0 && nx < this.gridSize && ny >= 0 && ny < this.gridSize) {
                        this.revealCell(nx, ny);
                    }
                }
            }
        }
        
        this.renderGrid();
        this.checkWin();
    }
    
    toggleFlag(x, y) {
        if (this.gameState !== 'playing') return;
        
        const cell = this.grid[y][x];
        if (cell.isRevealed) return;
        
        cell.isFlagged = !cell.isFlagged;
        if (cell.isFlagged) {
            cell.bitwise |= 0x02; // Set flagged bit
            this.flaggedCount++;
        } else {
            cell.bitwise &= ~0x02; // Clear flagged bit (bitwise NOT and AND)
            this.flaggedCount--;
        }
        GameKit.sfx('flag', { pitch: cell.isFlagged ? 1 : 0.8 });
        
        document.getElementById('flagCount').textContent = this.flaggedCount;
        this.renderGrid();
    }
    
    checkWin() {
        if (this.gameState !== 'playing') return; // a cascade reaches here once per recursion level
        const totalCells = this.gridSize * this.gridSize;
        const safeCells = totalCells - this.mineCount;
        
        if (this.revealedCount === safeCells) {
            this.gameOver(true);
        }
    }
    
    gameOver(won) {
        if (this.ended) return; // one result, one save and one end sound per run
        this.ended = true;
        this.gameState = won ? 'won' : 'lost';
        this.clearTimers();
        
        // Reveal all mines
        for (let y = 0; y < this.gridSize; y++) {
            for (let x = 0; x < this.gridSize; x++) {
                if (this.grid[y][x].isMine) {
                    this.grid[y][x].isRevealed = true;
                }
            }
        }
        
        this.renderGrid();
        const board = this.hub.container.querySelector('.minesweeper-game');
        board?.classList.remove('ms-pressing');
        board?.classList.add(won ? 'ms-won' : 'ms-lost');
        this.hub.endSound(won);
        
        const elapsed = this.startTime ? Math.floor((Date.now() - this.startTime) / 1000) : 0;
        
        // Calculate score (only if won)
        let calculatedScore = 0;
        if (won) {
            // Base score for winning
            const baseScore = 100;
            
            // Time bonus: (300 - seconds) points, max 300, min 0
            const timeBonus = Math.max(0, Math.min(300, 300 - elapsed));
            
            // Difficulty multiplier: medium = 1.5x (could be easy=1x, hard=2x in future)
            const difficultyMultiplier = this.difficulty === 'hard' ? 2.0 : this.difficulty === 'easy' ? 1.0 : 1.5;
            
            // Efficiency bonus: fewer clicks = better (maxCells - clicks) × 2
            const maxCells = this.gridSize * this.gridSize;
            const efficiencyBonus = Math.max(0, (maxCells - this.clickCount) * 2);
            
            // Calculate final score
            calculatedScore = Math.floor((baseScore + timeBonus + efficiencyBonus) * difficultyMultiplier);
            
            // Save local high score
            const isNewRecord = this.scoreManager.saveLocalHighScore(calculatedScore);
            
            // Submit to global leaderboard
            this.scoreManager.submitGlobalScore(calculatedScore)
                .then(success => {
                    if (success) {
                        console.log('✅ Score submitted to global leaderboard');
                    }
                })
                .catch(err => {
                    console.warn('⚠️ Failed to submit score:', err);
                });
        }
        
        this.overTimer = setTimeout(() => {
            this.overTimer = null;
            this.hub.container.innerHTML = `
                <div class="game-over glass-effect">
                    <h2><i class="fas fa-${won ? 'trophy' : 'bomb'}"></i> ${won ? 'Victory!' : 'Game Over'}</h2>
                    <div class="final-stats">
                        ${won ? `<div class="stat-item">
                            <i class="fas fa-trophy"></i>
                            <div>
                                <div class="stat-label">Final Score</div>
                                <div class="stat-value">${calculatedScore}</div>
                            </div>
                        </div>` : ''}
                        <div class="stat-item">
                            <i class="fas fa-clock"></i>
                            <div>
                                <div class="stat-label">Time</div>
                                <div class="stat-value">${elapsed}s</div>
                            </div>
                        </div>
                        <div class="stat-item">
                            <i class="fas fa-mouse-pointer"></i>
                            <div>
                                <div class="stat-label">Clicks</div>
                                <div class="stat-value">${this.clickCount}</div>
                            </div>
                        </div>
                        <div class="stat-item">
                            <i class="fas fa-flag"></i>
                            <div>
                                <div class="stat-label">Flags Used</div>
                                <div class="stat-value">${this.flaggedCount}</div>
                            </div>
                        </div>
                    </div>
                    <div class="rating">${won ? '🏆 Mine Defused!' : '💣 Try Again!'}</div>
                    <div class="game-actions">
                        <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                            <i class="fas fa-trophy"></i>
                            <span>View Leaderboard</span>
                        </button>
                        <button class="btn btn-secondary" onclick="gameHub.games.minesweeper.start()">
                            <i class="fas fa-home"></i>
                            <span>Back to Home</span>
                        </button>
                        <button class="btn btn-primary play-again-btn" onclick="gameHub.games.minesweeper.newGame()">
                            <span>Play Again</span>
                            <i class="fas fa-redo"></i>
                        </button>
                    </div>
                </div>
            `;
        }, won ? 1000 : 500);
    }
    
    startTimer() {
        clearInterval(this.timer);
        this.startTime = Date.now();
        this.timer = setInterval(() => {
            const display = document.getElementById('timeCount');
            if (!display) { // board was replaced (game over screen, menu)
                clearInterval(this.timer);
                this.timer = null;
                return;
            }
            display.textContent = this.ledText(Math.floor((Date.now() - this.startTime) / 1000));
        }, 1000);
    }
    
    cleanup() {
        this.session++; // a pending start() fetch must not redraw over the menu
        this.clearTimers();
    }
}

// Classic desktop Minesweeper look: grey bevelled window on a teal desktop, red LED counters,
// smiley face button (😮 while pressing, 😎 on a win, 😵 on a loss) and raised/sunken cell bevels with
// the traditional number colours. Creative mode keeps the same bevels on a darker grey palette.
(() => {
    const S = '#typingGame[data-game="minesweeper"]';
    const raised = 'inset -1px -1px var(--ms-dk), inset 1px 1px var(--ms-hi), inset -2px -2px var(--ms-lo), inset 2px 2px var(--ms-face-hi)';
    const pressed = 'inset 1px 1px var(--ms-dk), inset -1px -1px var(--ms-hi), inset 2px 2px var(--ms-lo), inset -2px -2px var(--ms-face-hi)';
    const sunken = 'inset 1px 1px var(--ms-lo), inset -1px -1px var(--ms-hi), inset 2px 2px var(--ms-dk), inset -2px -2px var(--ms-face-hi)';
    const ui = "Tahoma, Verdana, 'Segoe UI', system-ui, sans-serif";
    const emoji = "'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif";
    const btnList = ['.back-btn', '.btn-back', '.game-close', '.btn-player-name', '.new-game-btn', '.btn-game-start', '.btn-view-leaderboard', '.game-over .btn'];
    const btns = suffix => btnList.map(b => `${S} ${b}${suffix}`).join(', ');
    window.GameKit.style('minesweeper-theme', `
        ${S} {
            --ms-face: #3d4149; --ms-face-hi: #4f545e; --ms-hi: #6b717d; --ms-lo: #24272c; --ms-dk: #0d0e10;
            --ms-open: #2a2d33; --ms-grid: #1c1e22; --ms-ink: #eceff4; --ms-muted: #c3c8d2;
            --ms-n1: #7aa7ff; --ms-n2: #5fd35f; --ms-n3: #ff6b6b; --ms-n4: #a5a5ff; --ms-n5: #ffa07a; --ms-n6: #4fd1c5; --ms-n7: #f2f2f2; --ms-n8: #b3b3b3;
            --ms-flag: #ff5c5c; --ms-mine: #f2f2f2; --ms-exploded: #d32f2f; --ms-exploded-ink: #111111;
            --ms-field: #24272c; --ms-tip: #2f333a; --ms-accent: #9dc1ff; --ms-accent-2: #ffb4a0;
            --ms-title-a: #1d2b4f; --ms-title-b: #34507e; --ms-led: #ff2a1a; --ms-led-off: #3b0a06; --ms-drop: rgba(0, 0, 0, 0.5);
            background: radial-gradient(120% 90% at 50% 0%, #134848 0%, #072626 70%);
        }
        body.light-theme ${S} {
            --ms-face: #c0c0c0; --ms-face-hi: #dfdfdf; --ms-hi: #ffffff; --ms-lo: #808080; --ms-dk: #0a0a0a;
            --ms-open: #dcdcdc; --ms-grid: #8f8f8f; --ms-ink: #111111; --ms-muted: #3c3c3c;
            --ms-n1: #0000ff; --ms-n2: #006b00; --ms-n3: #c00000; --ms-n4: #000080; --ms-n5: #800000; --ms-n6: #006666; --ms-n7: #000000; --ms-n8: #5a5a5a;
            --ms-flag: #c00000; --ms-mine: #000000; --ms-exploded: #ff0000; --ms-exploded-ink: #000000;
            --ms-field: #ffffff; --ms-tip: #ffffe1; --ms-accent: #000080; --ms-accent-2: #800000;
            --ms-title-a: #000080; --ms-title-b: #1659a8; --ms-drop: rgba(0, 0, 0, 0.35);
            background: linear-gradient(180deg, #0f8a8a, #007373);
        }
        ${S} .minesweeper-game, ${S} .game-over {
            margin: 1rem auto; padding: 4px; max-height: none; overflow: visible;
            background: var(--ms-face); color: var(--ms-ink); border: 0; border-radius: 0;
            box-shadow: ${raised}, 6px 6px 0 var(--ms-drop); backdrop-filter: none; -webkit-backdrop-filter: none;
            font-family: ${ui};
        }
        ${S} .minesweeper-game:not(.ms-board) { width: min(100%, 560px); max-width: 560px; }
        ${S} .ms-board {
            --ms-cell: clamp(24px, calc((100vw - 72px) / var(--ms-cols, 10)), 40px);
            display: grid; grid-template-columns: 4px calc(var(--ms-cell) * var(--ms-cols, 10) + 6px) 4px; row-gap: 10px;
            width: fit-content; max-width: 100%; padding: 4px 4px 12px;
        }
        ${S} .ms-board > * { grid-column: 2; min-width: 0; margin: 0; }
        ${S} .ms-board > .game-header { grid-column: 1 / -1; }
        ${S} button:focus-visible { outline: 2px dotted var(--ms-ink); outline-offset: -6px; }
        ${S} .ms-sr {
            position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden;
            clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; border: 0;
        }

        /* Title bar */
        ${S} .game-header {
            display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; padding: 4px 4px 4px 8px; min-height: 48px;
            border: 0; background: linear-gradient(90deg, var(--ms-title-a), var(--ms-title-b)); color: #ffffff;
        }
        ${S} .game-header h2, ${S} .game-header h3 {
            display: flex; align-items: center; gap: 0.45rem; flex: 1 1 auto; min-width: 0; margin: 0;
            color: #ffffff; font: 700 1rem/1.2 ${ui}; letter-spacing: 0; text-shadow: none;
        }
        ${S} .game-header h2 i, ${S} .game-header h3 i { color: #ffffff; }
        ${S} .ms-board .game-header h2 { order: -1; }
        ${S} .header-actions { gap: 6px; }

        /* Classic push buttons */
        ${btns('')} {
            display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-width: 40px; min-height: 40px;
            padding: 0 1rem; background: var(--ms-face); color: var(--ms-ink); border: 0; border-radius: 0; box-shadow: ${raised};
            font: 700 0.95rem/1 ${ui}; letter-spacing: 0; text-transform: none; text-shadow: none; transform: none; transition: none;
        }
        ${btns(':hover')} { background: var(--ms-face); color: var(--ms-ink); border: 0; box-shadow: ${raised}; transform: none; filter: none; }
        ${btns(':active')} { box-shadow: ${pressed}; }
        ${S} .btn-back, ${S} .game-close { width: 40px; padding: 0; }
        ${S} .btn-player-name i, ${S} .game-over .btn i, ${S} .new-game-btn i { color: var(--ms-ink); }
        ${S} .btn-game-start, ${S} .btn-game-start:hover { min-height: 46px; padding: 0 1.75rem; box-shadow: 0 0 0 1px var(--ms-dk), ${raised}; font-size: 1.05rem; }
        ${S} .btn-game-start:active { box-shadow: 0 0 0 1px var(--ms-dk), ${pressed}; }
        ${S} .btn::before { display: none; }

        /* Counter panel: LED displays and the smiley */
        ${S} .ms-panel {
            display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0; padding: 7px 8px;
            background: var(--ms-face); box-shadow: ${sunken};
        }
        ${S} .ms-led {
            position: relative; display: inline-grid; place-items: center; padding: 3px 4px; background: #000000;
            box-shadow: inset 1px 1px var(--ms-lo), inset -1px -1px var(--ms-hi);
            color: var(--ms-led); font: 700 1.75rem/1 Consolas, 'Lucida Console', 'Courier New', monospace;
            letter-spacing: 1px; font-variant-numeric: tabular-nums; text-shadow: 0 0 6px rgba(255, 42, 26, 0.55);
        }
        ${S} .ms-led::before { content: '888'; content: '888' / ''; grid-area: 1 / 1; color: var(--ms-led-off); text-shadow: none; }
        ${S} .ms-led > span:not(.ms-sr) { grid-area: 1 / 1; position: relative; }
        ${S} .ms-face {
            display: grid; place-items: center; flex: 0 0 auto; width: 44px; height: 44px; padding: 0;
            background: var(--ms-face); border: 0; border-radius: 0; box-shadow: 0 0 0 1px var(--ms-lo), ${raised};
            font: 1.55rem/1 ${emoji}; cursor: pointer !important;
        }
        ${S} .ms-face::before { content: '\\1F642'; content: '\\1F642' / ''; }
        ${S} .ms-pressing .ms-face::before { content: '\\1F62E'; content: '\\1F62E' / ''; }
        ${S} .ms-won .ms-face::before { content: '\\1F60E'; content: '\\1F60E' / ''; }
        ${S} .ms-lost .ms-face::before { content: '\\1F635'; content: '\\1F635' / ''; }
        ${S} .ms-face:active { box-shadow: 0 0 0 1px var(--ms-lo), ${pressed}; }
        ${S} .ms-face:active::before { transform: translate(1px, 1px); }

        /* Minefield */
        ${S} .minesweeper-grid {
            display: grid; gap: 0; justify-content: start; margin: 0; padding: 0; border-radius: 0;
            background: var(--ms-open); border: 3px solid; border-color: var(--ms-lo) var(--ms-hi) var(--ms-hi) var(--ms-lo);
            touch-action: manipulation;
        }
        ${S} .mine-cell {
            display: flex; align-items: center; justify-content: center; width: var(--ms-cell); height: var(--ms-cell);
            background: var(--ms-face); color: var(--ms-ink); border: 3px solid; border-color: var(--ms-hi) var(--ms-lo) var(--ms-lo) var(--ms-hi);
            border-radius: 0; font: 700 calc(var(--ms-cell) * 0.55)/1 ${ui}; text-shadow: none; transform: none; transition: none;
            user-select: none; -webkit-user-select: none;
        }
        ${S} .mine-cell:not(.revealed) { cursor: pointer !important; }
        ${S} .mine-cell:hover:not(.revealed) { background: var(--ms-face); transform: none; }
        ${S} .mine-cell i { font-size: calc(var(--ms-cell) * 0.45); }
        ${S} .mine-cell.revealed, ${S} .mine-cell:not(.revealed):not(.flagged):active {
            background: var(--ms-open); border-width: 1px 0 0 1px; border-color: var(--ms-grid);
        }
        ${S} .mine-cell.flagged { background: var(--ms-face); border-color: var(--ms-hi) var(--ms-lo) var(--ms-lo) var(--ms-hi); }
        ${S} .mine-cell.flagged i { color: var(--ms-flag); }
        ${S} .mine-cell.mine { background: var(--ms-open); border-color: var(--ms-grid); }
        ${S} .mine-cell.mine i { color: var(--ms-mine); }
        ${S} .mine-cell.mine.exploded { background: var(--ms-exploded); }
        ${S} .mine-cell.mine.exploded i { color: var(--ms-exploded-ink); }
        ${S} .ms-won .mine-cell.mine {
            background: var(--ms-face); border-width: 3px; border-color: var(--ms-hi) var(--ms-lo) var(--ms-lo) var(--ms-hi);
        }
        ${S} .ms-won .mine-cell.mine i { color: var(--ms-flag); }
        ${S} .ms-won .mine-cell.mine i::before { content: '\\f024'; }
        ${S} .mine-cell.number-1 { color: var(--ms-n1); }
        ${S} .mine-cell.number-2 { color: var(--ms-n2); }
        ${S} .mine-cell.number-3 { color: var(--ms-n3); }
        ${S} .mine-cell.number-4 { color: var(--ms-n4); }
        ${S} .mine-cell.number-5 { color: var(--ms-n5); }
        ${S} .mine-cell.number-6 { color: var(--ms-n6); }
        ${S} .mine-cell.number-7 { color: var(--ms-n7); }
        ${S} .mine-cell.number-8 { color: var(--ms-n8); }

        /* Status bar, tip box and New Game */
        ${S} .ms-statusbar { display: flex; gap: 4px; }
        ${S} .ms-statusbar .stat-box {
            flex: 1 1 0; display: flex; align-items: center; gap: 0.45rem; margin: 0; padding: 5px 8px;
            background: var(--ms-face); color: var(--ms-ink); border: 0; border-radius: 0;
            box-shadow: inset 1px 1px var(--ms-lo), inset -1px -1px var(--ms-hi); font: 400 0.85rem/1.2 ${ui};
        }
        ${S} .ms-statusbar .stat-box i { font-size: 0.85rem; color: var(--ms-ink); }
        ${S} .ms-statusbar .stat-box .fa-flag { color: var(--ms-flag); }
        ${S} .minesweeper-info {
            padding: 8px 10px; text-align: left; background: var(--ms-tip); border: 1px solid var(--ms-dk); border-radius: 0;
            font: 0.82rem/1.45 ${ui};
        }
        ${S} .minesweeper-info p { margin: 0; color: var(--ms-ink); }
        ${S} .minesweeper-info p + p { margin-top: 0.3rem; }
        ${S} .minesweeper-info strong { color: var(--ms-ink); }
        ${S} .minesweeper-controls { text-align: center; }

        /* Start screen */
        ${S} .game-content { padding: 10px; }
        ${S} .game-start-screen { padding: 1.25rem 0.75rem 1.5rem; color: var(--ms-ink); }
        ${S} .game-icon-large { margin-bottom: 0.75rem; font-size: 3.5rem; color: var(--ms-ink); }
        ${S} .game-start-screen h4 { margin-bottom: 0.4rem; color: var(--ms-ink); font: 700 1.5rem/1.2 ${ui}; }
        ${S} .game-start-screen .game-description { margin-bottom: 1rem; color: var(--ms-muted); font: 0.95rem/1.4 ${ui}; }
        ${S} .highscore-preview { margin: 0 0 1rem; padding: 10px; gap: 8px; background: var(--ms-field); border: 0; border-radius: 0; box-shadow: ${sunken}; }
        ${S} .score-preview-item, ${S} .score-preview-item:hover {
            background: var(--ms-face); color: var(--ms-ink); border: 0; border-radius: 0; box-shadow: ${raised}; transform: none;
        }
        ${S} .score-preview-item.personal .score-preview-icon, ${S} .score-preview-item.personal .score-preview-value { color: var(--ms-accent); }
        ${S} .score-preview-item.global .score-preview-icon, ${S} .score-preview-item.global .score-preview-value { color: var(--ms-accent-2); }
        ${S} .score-preview-icon { opacity: 1; }
        ${S} .score-preview-label, ${S} .score-preview-name { color: var(--ms-muted); opacity: 1; }
        ${S} .score-preview-label { font-weight: 700; }
        ${S} .score-preview-empty { opacity: 1; color: var(--ms-ink); }
        ${S} .score-preview-empty p { color: var(--ms-ink); font-weight: 700; }
        ${S} .score-preview-empty i { color: var(--ms-accent); opacity: 1; }
        ${S} .btn-view-leaderboard { margin: 0 auto 1.25rem; }
        ${S} .btn-view-leaderboard i { color: var(--ms-accent-2); }

        /* Game over dialog */
        ${S} .game-over { width: min(100%, 440px); padding: 4px 4px 14px; text-align: center; }
        ${S} .game-over > h2 {
            display: flex; align-items: center; gap: 0.5rem; margin: 0 0 12px; padding: 10px; text-align: left;
            background: linear-gradient(90deg, var(--ms-title-a), var(--ms-title-b)); color: #ffffff; font: 700 1rem/1.2 ${ui};
        }
        ${S} .game-over > h2 i { color: #ffffff; }
        ${S} .final-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0 10px 12px; color: var(--ms-ink); }
        ${S} .final-stats .stat-item {
            display: flex; align-items: center; gap: 10px; min-width: 0; padding: 8px 10px; text-align: left;
            background: var(--ms-field); border: 0; border-radius: 0; box-shadow: ${sunken};
        }
        ${S} .final-stats .stat-item i { width: 1.2em; text-align: center; color: var(--ms-accent); }
        ${S} .final-stats .stat-label { color: var(--ms-muted); font: 700 0.7rem/1.2 ${ui}; letter-spacing: 0.04em; }
        ${S} .final-stats .stat-value { color: var(--ms-ink); font: 700 1.25rem/1.15 Consolas, 'Lucida Console', monospace; }
        ${S} .game-over .rating { margin: 0 10px; color: var(--ms-ink); font: 700 1rem/1.3 ${ui}; }
        ${S} .game-over .game-actions { gap: 8px; margin: 12px 10px 0; }
        ${S} .game-over .btn-primary { box-shadow: 0 0 0 1px var(--ms-dk), ${raised}; }
        ${S} .game-over .btn-primary:active { box-shadow: 0 0 0 1px var(--ms-dk), ${pressed}; }

        @media (max-width: 480px) {
            ${S} .minesweeper-game, ${S} .game-over { margin: 0.5rem auto; box-shadow: ${raised}; }
            ${S} .ms-led { font-size: 1.4rem; }
            ${S} .ms-face { width: 40px; height: 40px; font-size: 1.35rem; }
            ${S} .game-header h2, ${S} .game-header h3 { font-size: 0.95rem; }
            ${S} .final-stats { gap: 6px; margin-inline: 6px; }
            ${S} .final-stats .stat-item { padding: 6px 8px; gap: 8px; }
            ${S} .game-over .game-actions .btn { flex: 1 1 100%; }
        }
        @media (prefers-reduced-motion: reduce) {
            ${S} .game-icon-large { animation: none; }
            ${S} .ms-face:active::before { transform: none; }
        }
    `);
})();

window.Minesweeper = Minesweeper;
window.GameKit.register('minesweeper', Minesweeper);
