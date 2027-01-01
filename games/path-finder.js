// Path Finder (PathFinder). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 11: PATH FINDER VISUALIZER
// ===================================

class PathFinder {
    constructor(hub) {
        this.hub = hub;
        this.grid = [];
        this.gridSize = 20;
        this.startCell = null;
        this.endCell = null;
        this.walls = new Set();
        this.algorithm = 'astar';
        this.isDrawing = false;
        this.drawMode = 'wall'; // wall, start, end
        this.isRunning = false;
        this.score = 0;
        this.pathsFound = 0;
        this._lastScoredMaze = null;
        this.highScoreHTML = null; // Store for start screen
        this.scoreManager = new HighScoreManager('pathFinder');
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        
        // Get high scores (async because it fetches from Firebase)
        this.highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch
        
        this.grid = [];
        this.startCell = { x: 5, y: 10 };
        this.endCell = { x: 15, y: 10 };
        this.walls = new Set();
        this.isRunning = false;
        this.score = 0;
        this.pathsFound = 0;
        this._lastScoredMaze = null;
        this.showGame();
        this.initializeGrid();
    }
    
    showGame() {
        // Only show start screen with scoreboard if highScoreHTML is available (first time)
        if (this.highScoreHTML) {
            this.hub.container.innerHTML = `
                <div class="pathfinder-game glass-effect">
                    <div class="game-header">
                        <button class="btn-back" onclick="gameHub.backToMenu()">
                            <i class="fas fa-arrow-left"></i>
                        </button>
                        <h3><i class="fas fa-route"></i> Path Finder</h3>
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
                                <i class="fas fa-route"></i>
                            </div>
                            <h4>Path Finder Visualizer</h4>
                            <p class="game-description">Visualize A*, Dijkstra, BFS algorithms</p>
                            
                            ${this.highScoreHTML}
                            
                            <button class="btn-game-start" id="startPathFinder">
                                <i class="fas fa-play"></i>
                                <span>Start Visualizer</span>
                            </button>
                            <div class="game-rules">
                                <div class="rule-item">
                                    <i class="fas fa-check-circle"></i>
                                    <span>Draw a maze, then let an algorithm solve it — each solved run scores</span>
                                </div>
                                <div class="rule-item">
                                    <i class="fas fa-check-circle"></i>
                                    <span>Scoring: 10 pts per wall + 5 pts per path cell + (walls × path ÷ 10) difficulty bonus</span>
                                </div>
                                <div class="rule-item">
                                    <i class="fas fa-check-circle"></i>
                                    <span>Harder mazes with longer paths = bigger scores</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            
            document.getElementById('startPathFinder').addEventListener('click', () => {
                this.highScoreHTML = null; // Clear it so we don't show start screen again
                this.showGame();
                // Use setTimeout to ensure DOM is ready
                setTimeout(() => this.initializeGrid(), 10);
            });
            document.getElementById('btnSetName').addEventListener('click', () => {
                const name = this.scoreManager.promptForName();
                document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
            });
            return;
        }
        
        this.hub.container.innerHTML = `
            <div class="pathfinder-game glass-effect">
                <div class="game-header">
                    <button class="back-btn" onclick="gameHub.showMenu()">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                    <h2><i class="fas fa-route"></i> Path Finder Visualizer</h2>
                    <div class="pathfinder-score">Score: <span id="pathfinderScore">0</span></div>
                </div>
                
                <div class="pathfinder-controls">
                    <div class="algorithm-selector">
                        <label>Algorithm:</label>
                        <select id="algorithmSelect" onchange="gameHub.games.pathfinder.setAlgorithm(this.value)">
                            <option value="astar">A* (A-Star)</option>
                            <option value="dijkstra">Dijkstra</option>
                            <option value="bfs">BFS (Breadth-First)</option>
                            <option value="dfs">DFS (Depth-First)</option>
                        </select>
                    </div>
                    
                    <button class="visualize-btn" onclick="gameHub.games.pathfinder.visualize()">
                        <i class="fas fa-play"></i> Visualize
                    </button>
                    <button class="clear-path-btn" onclick="gameHub.games.pathfinder.clearPath()">
                        <i class="fas fa-eraser"></i> Clear Path
                    </button>
                    <button class="clear-all-btn" onclick="gameHub.games.pathfinder.clearAll()">
                        <i class="fas fa-trash"></i> Clear All
                    </button>
                </div>
                
                <div class="pathfinder-legend">
                    <div class="legend-item"><div class="legend-box start"></div> Start</div>
                    <div class="legend-item"><div class="legend-box end"></div> End</div>
                    <div class="legend-item"><div class="legend-box wall"></div> Wall (Draw)</div>
                    <div class="legend-item"><div class="legend-box visited"></div> Visited</div>
                    <div class="legend-item"><div class="legend-box path"></div> Shortest Path</div>
                </div>
                
                <div class="pathfinder-grid" id="pathGrid"></div>
                
                <div class="pathfinder-info">
                    <p><strong>Instructions:</strong> Click and drag to draw walls. Algorithm will find shortest path from green to red.</p>
                    <p><strong>Scoring:</strong> each solved run earns <strong>walls × 10</strong> + <strong>path length × 5</strong> + difficulty bonus (<strong>walls × path ÷ 10</strong>) — build harder mazes for bigger scores!</p>
                </div>
            </div>
        `;
    }
    
    initializeGrid() {
        const gridEl = document.getElementById('pathGrid');
        if (!gridEl) return; // start screen is showing — grid renders after Start
        gridEl.style.gridTemplateColumns = `repeat(${this.gridSize}, 30px)`;
        gridEl.innerHTML = '';
        
        for (let y = 0; y < this.gridSize; y++) {
            for (let x = 0; x < this.gridSize; x++) {
                const cell = document.createElement('div');
                cell.className = 'path-cell';
                cell.dataset.x = x;
                cell.dataset.y = y;
                
                if (this.startCell && x === this.startCell.x && y === this.startCell.y) {
                    cell.classList.add('start');
                } else if (this.endCell && x === this.endCell.x && y === this.endCell.y) {
                    cell.classList.add('end');
                } else if (this.walls.has(`${x},${y}`)) {
                    cell.classList.add('wall');
                }
                
                cell.addEventListener('mousedown', () => {
                    if (this.isRunning) return;
                    this.isDrawing = true;
                    this.handleCellClick(x, y);
                });
                
                cell.addEventListener('mouseenter', () => {
                    if (this.isDrawing && !this.isRunning) {
                        this.handleCellClick(x, y);
                    }
                });
                
                cell.addEventListener('mouseup', () => {
                    this.isDrawing = false;
                });
                
                gridEl.appendChild(cell);
            }
        }
        
        // initializeGrid re-runs on every wall toggle — the document listener
        // must be added exactly once and removed in cleanup().
        if (!this._boundStopDrawing) {
            this._boundStopDrawing = () => { this.isDrawing = false; };
            document.addEventListener('mouseup', this._boundStopDrawing);
        }
    }
    
    handleCellClick(x, y) {
        const key = `${x},${y}`;
        
        // Toggle wall
        if (this.walls.has(key)) {
            this.walls.delete(key);
            GameKit.sfx('select', { pitch: 0.75 });
        } else {
            // Don't allow walls on start/end
            if ((this.startCell && x === this.startCell.x && y === this.startCell.y) ||
                (this.endCell && x === this.endCell.x && y === this.endCell.y)) {
                return;
            }
            this.walls.add(key);
            GameKit.sfx('select');
        }
        
        this.initializeGrid();
    }
    
    setAlgorithm(algo) {
        this.algorithm = algo;
    }
    
    _showNote(text) {
        let el = document.getElementById('pathfinderNote');
        if (!el) {
            const info = document.querySelector('.pathfinder-info');
            if (!info) return;
            el = document.createElement('p');
            el.id = 'pathfinderNote';
            el.style.color = 'var(--primary-color)';
            info.appendChild(el);
        }
        el.textContent = text;
    }
    
    async visualize() {
        if (this.isRunning) return;
        if (!this.startCell || !this.endCell) return;
        
        this.isRunning = true;
        this.clearPath();
        
        let result;
        switch(this.algorithm) {
            case 'astar':
                result = await this.aStar();
                break;
            case 'dijkstra':
                result = await this.dijkstra();
                break;
            case 'bfs':
                result = await this.bfs();
                break;
            case 'dfs':
                result = await this.dfs();
                break;
        }
        
        if (result && result.length > 0) {
            await this.animatePath(result);
            
            // Same maze re-runs visualize fine, but only NEW mazes score —
            // otherwise one wall layout could be farmed forever.
            const mazeKey = [...this.walls].sort().join('|');
            if (mazeKey === this._lastScoredMaze) {
                this._showNote('Same maze — redraw the walls to earn more points!');
                if (this.hub.currentGame === this) GameKit.sfx('correct'); // solved, but unscored: no end-of-run sound
                this.isRunning = false;
                return;
            }
            this._lastScoredMaze = mazeKey;
            this._showNote('');
            
            // Calculate score after successful pathfinding
            const obstacles = this.walls.size;
            const pathLength = result.length;
            
            // Base points: obstacles × 10
            const basePoints = obstacles * 10;
            
            // Path length bonus: longer successful paths = more points
            const pathLengthBonus = pathLength * 5;
            
            // Difficulty bonus: more obstacles with longer path = multiplier
            const difficultyBonus = Math.floor(obstacles * pathLength / 10);
            
            const earnedPoints = basePoints + pathLengthBonus + difficultyBonus;
            this.score += earnedPoints;
            this.pathsFound++;
            
            // Update score display if element exists
            const scoreEl = document.getElementById('pathfinderScore');
            if (scoreEl) {
                scoreEl.textContent = this.score;
            }
            
            // Save and submit score after each successful path
            this.scoreManager.saveLocalHighScore(this.score);
            this.scoreManager.submitGlobalScore(this.score)
                .then(success => {
                    if (success) {
                        console.log('✅ PathFinder score submitted to global leaderboard');
                    }
                })
                .catch(err => {
                    console.warn('⚠️ Failed to submit PathFinder score:', err);
                });
            // Each newly scored maze is a finished run.
            this.hub.endSound(true);
        } else if (this.hub.currentGame === this) {
            this.hub.endSound(false);
        }
        
        this.isRunning = false;
    }
    
    async aStar() {
        const visited = new Set();
        const queue = [{ x: this.startCell.x, y: this.startCell.y, g: 0, h: this.heuristic(this.startCell), path: [] }];
        
        while (queue.length > 0) {
            queue.sort((a, b) => (a.g + a.h) - (b.g + b.h));
            const current = queue.shift();
            const key = `${current.x},${current.y}`;
            
            if (visited.has(key)) continue;
            visited.add(key);
            
            await this.animateVisit(current.x, current.y);
            
            if (current.x === this.endCell.x && current.y === this.endCell.y) {
                return [...current.path, { x: current.x, y: current.y }];
            }
            
            const neighbors = this.getNeighbors(current.x, current.y);
            for (const neighbor of neighbors) {
                const nKey = `${neighbor.x},${neighbor.y}`;
                if (!visited.has(nKey)) {
                    queue.push({
                        x: neighbor.x,
                        y: neighbor.y,
                        g: current.g + 1,
                        h: this.heuristic(neighbor),
                        path: [...current.path, { x: current.x, y: current.y }]
                    });
                }
            }
        }
        
        return [];
    }
    
    async dijkstra() {
        const visited = new Set();
        const distances = {};
        const previous = {};
        const queue = [];
        
        // Initialize
        for (let y = 0; y < this.gridSize; y++) {
            for (let x = 0; x < this.gridSize; x++) {
                const key = `${x},${y}`;
                distances[key] = Infinity;
                previous[key] = null;
            }
        }
        
        const startKey = `${this.startCell.x},${this.startCell.y}`;
        distances[startKey] = 0;
        queue.push({ x: this.startCell.x, y: this.startCell.y, dist: 0 });
        
        while (queue.length > 0) {
            queue.sort((a, b) => a.dist - b.dist);
            const current = queue.shift();
            const key = `${current.x},${current.y}`;
            
            if (visited.has(key)) continue;
            visited.add(key);
            
            await this.animateVisit(current.x, current.y);
            
            if (current.x === this.endCell.x && current.y === this.endCell.y) {
                return this.reconstructPath(previous);
            }
            
            const neighbors = this.getNeighbors(current.x, current.y);
            for (const neighbor of neighbors) {
                const nKey = `${neighbor.x},${neighbor.y}`;
                const altDist = distances[key] + 1;
                
                if (altDist < distances[nKey]) {
                    distances[nKey] = altDist;
                    previous[nKey] = key;
                    queue.push({ x: neighbor.x, y: neighbor.y, dist: altDist });
                }
            }
        }
        
        return [];
    }
    
    async bfs() {
        const visited = new Set();
        const queue = [{ x: this.startCell.x, y: this.startCell.y, path: [] }];
        
        while (queue.length > 0) {
            const current = queue.shift();
            const key = `${current.x},${current.y}`;
            
            if (visited.has(key)) continue;
            visited.add(key);
            
            await this.animateVisit(current.x, current.y);
            
            if (current.x === this.endCell.x && current.y === this.endCell.y) {
                return [...current.path, { x: current.x, y: current.y }];
            }
            
            const neighbors = this.getNeighbors(current.x, current.y);
            for (const neighbor of neighbors) {
                const nKey = `${neighbor.x},${neighbor.y}`;
                if (!visited.has(nKey)) {
                    queue.push({
                        x: neighbor.x,
                        y: neighbor.y,
                        path: [...current.path, { x: current.x, y: current.y }]
                    });
                }
            }
        }
        
        return [];
    }
    
    async dfs() {
        const visited = new Set();
        const stack = [{ x: this.startCell.x, y: this.startCell.y, path: [] }];
        
        while (stack.length > 0) {
            const current = stack.pop();
            const key = `${current.x},${current.y}`;
            
            if (visited.has(key)) continue;
            visited.add(key);
            
            await this.animateVisit(current.x, current.y);
            
            if (current.x === this.endCell.x && current.y === this.endCell.y) {
                return [...current.path, { x: current.x, y: current.y }];
            }
            
            const neighbors = this.getNeighbors(current.x, current.y);
            for (const neighbor of neighbors.reverse()) {
                const nKey = `${neighbor.x},${neighbor.y}`;
                if (!visited.has(nKey)) {
                    stack.push({
                        x: neighbor.x,
                        y: neighbor.y,
                        path: [...current.path, { x: current.x, y: current.y }]
                    });
                }
            }
        }
        
        return [];
    }
    
    heuristic(cell) {
        // Manhattan distance
        return Math.abs(cell.x - this.endCell.x) + Math.abs(cell.y - this.endCell.y);
    }
    
    getNeighbors(x, y) {
        const neighbors = [];
        const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // Up, Right, Down, Left
        
        for (const [dx, dy] of directions) {
            const nx = x + dx;
            const ny = y + dy;
            
            if (nx >= 0 && nx < this.gridSize && ny >= 0 && ny < this.gridSize) {
                if (!this.walls.has(`${nx},${ny}`)) {
                    neighbors.push({ x: nx, y: ny });
                }
            }
        }
        
        return neighbors;
    }
    
    reconstructPath(previous) {
        const path = [];
        let current = `${this.endCell.x},${this.endCell.y}`;
        
        while (current && current !== `${this.startCell.x},${this.startCell.y}`) {
            const [x, y] = current.split(',').map(Number);
            path.unshift({ x, y });
            current = previous[current];
        }
        
        return path;
    }
    
    async animateVisit(x, y) {
        const cell = document.querySelector(`.path-cell[data-x="${x}"][data-y="${y}"]`);
        if (cell && !cell.classList.contains('start') && !cell.classList.contains('end')) {
            cell.classList.add('visited');
        }
        await this.sleep(10);
    }
    
    async animatePath(path) {
        for (const cell of path) {
            const cellEl = document.querySelector(`.path-cell[data-x="${cell.x}"][data-y="${cell.y}"]`);
            if (cellEl && !cellEl.classList.contains('start') && !cellEl.classList.contains('end')) {
                cellEl.classList.add('path');
            }
            await this.sleep(30);
        }
    }
    
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    clearPath() {
        document.querySelectorAll('.path-cell').forEach(cell => {
            cell.classList.remove('visited', 'path');
        });
    }
    
    clearAll() {
        this.walls.clear();
        this.clearPath();
        this.initializeGrid();
    }
    
    cleanup() {
        this.isRunning = false;
        if (this._boundStopDrawing) {
            document.removeEventListener('mouseup', this._boundStopDrawing);
            this._boundStopDrawing = null;
        }
    }
}

// Algorithm-visualizer look: map-paper board, dark wall blocks, blue-to-purple search wave,
// highlighter-yellow route and map-pin start/end markers. Light paper in Formal, navy chart in Creative.
(() => {
    const S = '#typingGame[data-game="pathfinder"]';
    const ctrlBtns = `${S} .visualize-btn, ${S} .clear-path-btn, ${S} .clear-all-btn`;
    const chips = `${S} .back-btn, ${S} .btn-back, ${S} .game-close, ${S} .btn-player-name`;
    window.GameKit.style('pathfinder-theme', `
        ${S} { background: radial-gradient(110% 80% at 50% 0%, #12233f 0%, #060b16 60%); }
        body.light-theme ${S} { background: linear-gradient(180deg, #eef2f6, #dfe6ee); }
        ${S} .pathfinder-game {
            --pf-bg: #0b1426; --pf-field: #13233f; --pf-ink: #e5ecf6; --pf-muted: #a8b6cc; --pf-frame: #2e4a7a;
            --pf-paper: #10203d; --pf-fine: rgba(120, 160, 220, 0.14); --pf-coarse: rgba(120, 160, 220, 0.34);
            --pf-wall: #02060e; --pf-wall-edge: #6f86b8;
            --pf-visit-a: #38bdf8; --pf-visit-b: #8b5cf6; --pf-visited: #4b3a9a;
            --pf-path: #ffd60a; --pf-path-edge: #fff0a0; --pf-gold: #ffd60a;
            --pf-accent: #4cc2ff; --pf-accent-text: #04101f; --pf-accent-ink: #7dd3fc; --pf-shadow: rgba(0, 0, 0, 0.45);
            width: 100%; max-width: 760px; margin: 1rem auto; padding: 1.25rem;
            background: var(--pf-bg); color: var(--pf-ink); border: 1px solid var(--pf-frame); border-radius: 14px;
            box-shadow: 0 18px 44px var(--pf-shadow); backdrop-filter: none; -webkit-backdrop-filter: none;
        }
        body.light-theme ${S} .pathfinder-game {
            --pf-bg: #fbfaf6; --pf-field: #ffffff; --pf-ink: #1f2937; --pf-muted: #4b5563; --pf-frame: #8a99ad;
            --pf-paper: #f4f0e2; --pf-fine: rgba(60, 100, 150, 0.16); --pf-coarse: rgba(60, 100, 150, 0.4);
            --pf-wall: #263142; --pf-wall-edge: #111827;
            --pf-visit-a: #7dd3fc; --pf-visit-b: #a78bfa; --pf-visited: #cdbefc;
            --pf-path: #ffd60a; --pf-path-edge: #a88600; --pf-gold: #8a5a00;
            --pf-accent: #1d4ed8; --pf-accent-text: #ffffff; --pf-accent-ink: #1d4ed8; --pf-shadow: rgba(31, 41, 55, 0.16);
        }
        ${S} button:focus-visible, ${S} select:focus-visible { outline: 2px solid var(--pf-accent-ink); outline-offset: 2px; }
        ${S} .game-header { flex-wrap: wrap; gap: 0.75rem; margin-bottom: 1rem; padding-bottom: 0.8rem; border-bottom: 1px dashed var(--pf-frame); }
        ${S} .game-header h2, ${S} .game-header h3 {
            flex: 1 1 220px; min-width: 0; margin: 0; color: var(--pf-ink); font: 700 clamp(1.1rem, 3vw, 1.45rem)/1.2 'Rajdhani', system-ui, sans-serif;
        }
        ${S} .game-header h2 i, ${S} .game-header h3 i, ${S} .game-icon-large, ${S} .rule-item i { color: var(--pf-accent-ink); }
        ${chips} {
            display: inline-flex; align-items: center; justify-content: center; gap: 0.45rem; min-width: 40px; min-height: 40px; padding: 0 0.9rem;
            background: var(--pf-field); color: var(--pf-ink); border: 1px solid var(--pf-frame); border-radius: 8px;
            font: 600 0.95rem/1 'Rajdhani', system-ui, sans-serif; transform: none;
        }
        ${S} .btn-back, ${S} .game-close { width: 40px; padding: 0; }
        ${S} .back-btn:hover, ${S} .btn-back:hover, ${S} .game-close:hover, ${S} .btn-player-name:hover {
            background: var(--pf-field); color: var(--pf-accent-ink); border-color: var(--pf-accent-ink); transform: none;
        }
        ${S} .btn-player-name i { color: var(--pf-accent-ink); }
        ${S} .pathfinder-score {
            padding: 0.4rem 0.85rem; border-radius: 999px; background: var(--pf-path); color: #1a1400;
            box-shadow: inset 0 0 0 1px var(--pf-path-edge); font: 700 0.95rem/1.2 'Share Tech Mono', ui-monospace, Consolas, monospace;
        }
        ${S} .pathfinder-controls { gap: 0.6rem; margin-bottom: 1rem; }
        ${S} .algorithm-selector label { color: var(--pf-muted); font-weight: 600; }
        ${S} .algorithm-selector select, ${S} .algorithm-selector select:focus {
            min-height: 42px; padding: 0 0.8rem; background: var(--pf-field); color: var(--pf-ink);
            border: 1px solid var(--pf-frame); border-radius: 8px; box-shadow: none; font: 600 0.95rem system-ui, sans-serif;
            cursor: pointer !important;
        }
        ${ctrlBtns} {
            min-height: 42px; padding: 0 1rem; border-radius: 8px; box-shadow: none; transform: none;
            font: 700 0.95rem/1 'Rajdhani', system-ui, sans-serif; letter-spacing: 0.3px;
        }
        ${S} .visualize-btn, ${S} .visualize-btn:hover { background: var(--pf-accent); color: var(--pf-accent-text); border: 1px solid var(--pf-accent); }
        ${S} .clear-path-btn, ${S} .clear-all-btn, ${S} .clear-path-btn:hover, ${S} .clear-all-btn:hover {
            background: var(--pf-field); color: var(--pf-ink); border: 1px solid var(--pf-frame);
        }
        ${S} .visualize-btn:hover, ${S} .clear-path-btn:hover, ${S} .clear-all-btn:hover { transform: none; box-shadow: 0 3px 10px var(--pf-shadow); filter: brightness(1.06); }
        ${S} .pathfinder-legend { gap: 0.5rem 1.1rem; margin-bottom: 1rem; }
        ${S} .legend-item { color: var(--pf-muted); font-size: 0.88rem; }
        ${S} .legend-box { position: relative; width: 20px; height: 20px; border: 1px solid var(--pf-frame); border-radius: 3px; background: var(--pf-paper); }
        ${S} .legend-box.wall { background: var(--pf-wall); border-color: var(--pf-wall-edge); }
        ${S} .legend-box.visited { background: linear-gradient(135deg, var(--pf-visit-a), var(--pf-visit-b)); border-color: transparent; }
        ${S} .legend-box.path { background: var(--pf-path); border-color: var(--pf-path-edge); }
        ${S} .legend-box.start, ${S} .path-cell.start { --pin: #16a34a; }
        ${S} .legend-box.end, ${S} .path-cell.end { --pin: #dc2626; }
        ${S} .legend-box.start, ${S} .legend-box.end {
            width: 18px; height: 18px; border: 0; border-radius: 50% 50% 50% 0; transform: rotate(-45deg);
            background: var(--pin); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
        }
        ${S} .legend-box.start::after, ${S} .legend-box.end::after { content: ''; position: absolute; inset: 31%; border-radius: 50%; background: #fff; }
        ${S} .pathfinder-grid {
            grid-template-columns: repeat(20, minmax(0, 1fr)) !important;
            width: min(100%, 620px); aspect-ratio: 1; margin: 0.4rem auto 1.1rem; padding: 0; gap: 0; border-radius: 2px;
            border: 2px solid var(--pf-frame); box-shadow: 0 0 0 4px var(--pf-bg), 0 0 0 5px var(--pf-frame);
            background-color: var(--pf-paper);
            background-image:
                linear-gradient(to right, var(--pf-coarse) 1px, transparent 1px),
                linear-gradient(to bottom, var(--pf-coarse) 1px, transparent 1px),
                linear-gradient(to right, var(--pf-fine) 1px, transparent 1px),
                linear-gradient(to bottom, var(--pf-fine) 1px, transparent 1px);
            background-size: 25% 25%, 25% 25%, 5% 5%, 5% 5%;
        }
        ${S} .path-cell {
            width: auto; height: auto; min-width: 0; aspect-ratio: 1; background: transparent; border: 0; border-radius: 0;
            transition: background-color 0.12s ease; cursor: crosshair !important;
        }
        ${S} .path-cell:not(.wall):not(.start):not(.end):not(.visited):hover { background: rgba(125, 160, 220, 0.25); }
        ${S} .path-cell.wall { background: var(--pf-wall); box-shadow: inset 0 0 0 1px var(--pf-wall-edge), inset 0 2px 0 rgba(255, 255, 255, 0.08); }
        ${S} .path-cell.visited { background: var(--pf-visited); animation: pf-visit 0.6s ease-out; }
        ${S} .path-cell.path { background: var(--pf-path); box-shadow: inset 0 0 0 1px var(--pf-path-edge); animation: pf-path 0.4s ease-out; }
        ${S} .path-cell.start, ${S} .path-cell.end { position: relative; z-index: 1; overflow: visible; background: transparent; border: 0; }
        ${S} .path-cell.start::before, ${S} .path-cell.end::before {
            content: ''; position: absolute; left: 50%; top: 42%; width: 76%; height: 76%;
            border-radius: 50% 50% 50% 0; transform: translate(-50%, -50%) rotate(-45deg);
            background: var(--pin); box-shadow: 0 2px 3px rgba(0, 0, 0, 0.4), inset 0 0 0 1px rgba(0, 0, 0, 0.25);
        }
        ${S} .path-cell.start::after, ${S} .path-cell.end::after {
            content: ''; position: absolute; left: 50%; top: 42%; width: 28%; height: 28%; border-radius: 50%;
            transform: translate(-50%, -50%); background: #fff;
        }
        @keyframes pf-visit {
            0% { transform: scale(0.3); border-radius: 50%; background: var(--pf-visit-a); }
            55% { transform: scale(1.12); border-radius: 30%; background: var(--pf-visit-b); }
            100% { transform: scale(1); border-radius: 0; background: var(--pf-visited); }
        }
        @keyframes pf-path {
            0% { transform: scale(0.5); }
            60% { transform: scale(1.22); }
            100% { transform: scale(1); }
        }
        ${S} .pathfinder-info {
            padding: 0.85rem 1rem; text-align: left; background: var(--pf-field); color: var(--pf-muted);
            border: 1px solid var(--pf-frame); border-left: 4px solid var(--pf-path); border-radius: 8px; font-size: 0.9rem;
        }
        ${S} .pathfinder-info p { margin: 0; color: var(--pf-muted); }
        ${S} .pathfinder-info p + p { margin-top: 0.4rem; }
        ${S} .pathfinder-info strong { color: var(--pf-ink); }
        ${S} #pathfinderNote { color: var(--pf-accent-ink) !important; font-weight: 600; }
        ${S} .game-start-screen h4 { color: var(--pf-ink); }
        ${S} .game-description, ${S} .rule-item { color: var(--pf-muted); }
        ${S} .highscore-preview { background: var(--pf-paper); border: 1px solid var(--pf-frame); border-radius: 12px; }
        ${S} .score-preview-item, ${S} .score-preview-item:hover { background: var(--pf-field); border: 1px solid var(--pf-frame); color: var(--pf-ink); }
        ${S} .score-preview-item.personal .score-preview-icon, ${S} .score-preview-item.personal .score-preview-value { color: var(--pf-accent-ink); }
        ${S} .score-preview-item.global .score-preview-icon, ${S} .score-preview-item.global .score-preview-value { color: var(--pf-gold); }
        ${S} .score-preview-label, ${S} .score-preview-name, ${S} .score-preview-empty, ${S} .score-preview-empty p { color: var(--pf-muted); opacity: 1; }
        ${S} .score-preview-label { font-weight: 700; }
        ${S} .score-preview-empty p { color: var(--pf-ink); font-weight: 600; font-size: 0.95rem; }
        ${S} .score-preview-empty i { color: var(--pf-accent-ink); opacity: 0.8; }
        ${S} .btn-view-leaderboard, ${S} .btn-view-leaderboard:hover {
            min-height: 42px; border-radius: 8px; background: var(--pf-field); color: var(--pf-gold); border: 1px solid var(--pf-gold); box-shadow: none; transform: none;
        }
        ${S} .btn-game-start, ${S} .btn-game-start:hover {
            min-height: 48px; border-radius: 10px; background: var(--pf-accent); color: var(--pf-accent-text);
            box-shadow: 0 6px 18px var(--pf-shadow); transform: none;
        }
        @media (max-width: 560px) {
            ${S} .pathfinder-game { margin: 0.25rem auto; padding: 0.75rem; border-radius: 10px; }
            ${S} .pathfinder-controls > * { flex: 1 1 auto; justify-content: center; }
            ${S} .pathfinder-legend { gap: 0.4rem 0.8rem; }
        }
        @media (prefers-reduced-motion: reduce) {
            ${S} .path-cell.visited, ${S} .path-cell.path, ${S} .game-icon-large { animation: none; }
            ${S} .path-cell { transition: none; }
        }
    `);
})();

window.PathFinder = PathFinder;
window.GameKit.register('pathfinder', PathFinder);
