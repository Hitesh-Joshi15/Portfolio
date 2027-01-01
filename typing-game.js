// ===================================
// DEVELOPER MINI GAMES COLLECTION
// ===================================


// Note: HighScoreManager class is now in highscore-manager.js
// This allows it to be shared across all games

// Every game lives in /games (Word Tetris and the data files stay in the site root) and is
// fetched the first time it is opened, after games/kit.js. Games are played on tools/play.html;
// paths are resolved from this script's own URL.
const GAME_VERSION = '20261231d';
const SCRIPT_URL = (document.currentScript && document.currentScript.src) || document.baseURI;
const GAMES_BASE = new URL('games/', SCRIPT_URL).href;
const GAMES_PAGE = new URL('tools/games.html', SCRIPT_URL).href;
const GAME_FILES = Object.freeze({
    typing: ['code-typing.js'],
    memory: ['memory-match.js'],
    reaction: ['reflex-tester.js'],
    quiz: ['../quiz-questions.js', 'code-quiz.js'],
    wordtetris: ['../word-tetris.js'],
    terminal: ['../terminal-tasks.js', 'terminal-hacker.js'],
    sqldetective: ['../sql-cases.js', 'sql-detective.js'],
    binary: ['binary-converter.js'],
    cssbattle: ['../css-targets.js', 'css-battle.js'],
    regex: ['regex-golf.js'],
    minesweeper: ['minesweeper.js'],
    pathfinder: ['path-finder.js'],
    tictac: ['tic-tac-overflow.js'],
    snake: ['snake.js'],
    breakout: ['breakout.js'],
    bugninja: ['bug-ninja.js'],
    pipeline: ['pipeline-runner.js'],
    fridaydeploy: ['friday-deploy.js']
});

// ===================================
// GAME HUB
// ===================================
class GameHub {
    constructor() {
        this.container = document.getElementById('typingGame');
        if (!this.container) {
            console.error('Game container not found!');
            return;
        }
        
        this.currentGame = null;
        this.gameIds = Object.keys(GAME_FILES);
        this.games = {};
        
        this.init();
    }
    
    init() {
        this.container.setAttribute('role', 'dialog');
        this.container.setAttribute('aria-label', 'Developer games');
        this.container.tabIndex = -1;
        document.addEventListener('keydown', event => {
            if (!this.container.classList.contains('active')) return;
            const leaderboard = document.getElementById('leaderboardModal');
            const dialog = leaderboard || this.container;
            if (event.key === 'Escape') {
                event.preventDefault();
                if (leaderboard) {
                    leaderboard.remove();
                    (this.container.querySelector('.btn-view-leaderboard') || this.container).focus();
                } else {
                    this.hide();
                }
                return;
            }
            if (event.key !== 'Tab') return;
            const controls = Array.from(dialog.querySelectorAll('a[href], button, input, select, textarea, [tabindex="0"]'))
                .filter(control => !control.matches(':disabled') && control.getClientRects().length);
            const first = controls[0];
            const last = controls[controls.length - 1];
            const focused = document.activeElement;
            if (!first) {
                event.preventDefault();
                this.container.focus();
            } else if (focused === this.container || !dialog.contains(focused)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            } else if ((event.shiftKey && focused === first) || (!event.shiftKey && focused === last)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
        });
    }
    
    // The games list is its own page (tools/games.html). In-game Back/Close buttons and Escape all
    // land here; stop the running game first so its timers don't tick while the page unloads.
    showMenu() {
        if (this.currentGame) {
            this.currentGame.cleanup();
            this.currentGame = null;
        }
        location.assign(GAMES_PAGE);
    }
    
    hasGame(gameType) {
        return Object.prototype.hasOwnProperty.call(GAME_FILES, gameType);
    }
    
    startGame(gameType) {
        if (!this.hasGame(gameType) || this.askName(gameType)) return;
        if (!Object.prototype.hasOwnProperty.call(this.games, gameType)) {
            this.loadGame(gameType);
            return;
        }
        this.currentGame = this.games[gameType];
        // Lets each game's own theme (scoped CSS in its file) style the shared modal.
        this.container.dataset.game = gameType;
        this.currentGame.start();
        if (window.soundSystem) window.soundSystem.play('whoosh');
    }
    
    // Every game calls this exactly once when a run ends (GameKit.finish does it for kit games).
    endSound(won) {
        if (window.soundSystem) window.soundSystem.play(won ? 'gameWin' : 'gameOver');
    }

    // Players name themselves once, before their first game; the name is kept in this browser and
    // shared by every game (headers keep a button to change it). Returns true while the form is up.
    askName(gameType) {
        if (this.named || typeof HighScoreManager !== 'function') return false;
        const names = this.names ||= new HighScoreManager('players');
        if (names.getPlayerName()) return false;
        this.fetchGameFiles(gameType).catch(() => {}); // download while the player types
        if (this.currentGame) this.currentGame.cleanup();
        this.currentGame = null;
        delete this.container.dataset.game;
        this.container.innerHTML = `
            <form class="game-hub glass-effect game-name-gate" novalidate>
                <h2><i class="fas fa-user-astronaut" aria-hidden="true"></i> Who's playing?</h2>
                <p>Your name goes on the leaderboards and is remembered in this browser for every game.</p>
                <label for="gameNameGate">Player name</label>
                <input id="gameNameGate" type="text" maxlength="30" autocomplete="nickname" spellcheck="false" required aria-describedby="gameNameGateError">
                <p id="gameNameGateError" class="game-name-error" role="alert"></p>
                <div class="game-name-actions">
                    <button type="button" class="btn btn-secondary" data-back><i class="fas fa-arrow-left" aria-hidden="true"></i> Games</button>
                    <button type="submit" class="btn btn-primary"><i class="fas fa-play" aria-hidden="true"></i> Start</button>
                </div>
            </form>
        `;
        const form = this.container.querySelector('form');
        const input = form.querySelector('input');
        const error = form.querySelector('.game-name-error');
        form.addEventListener('submit', event => {
            event.preventDefault();
            const { name, error: problem } = names.checkName(input.value);
            if (!name) {
                error.textContent = problem;
                input.setAttribute('aria-invalid', 'true');
                input.focus();
                return;
            }
            names.useName(name);
            this.named = true; // even if storage is blocked, don't ask again on this page
            this.startGame(gameType);
        });
        form.querySelector('[data-back]').addEventListener('click', () => this.backToMenu());
        setTimeout(() => input.focus(), 0); // after play.html reveals the hidden modal
        return true;
    }

    fetchGameFiles(gameType) {
        return GAME_FILES[gameType].reduce(
            (loaded, file) => loaded.then(() => this.loadScriptOnce(new URL(`${file}?v=${GAME_VERSION}`, GAMES_BASE).href)),
            this.loadScriptOnce(`${GAMES_BASE}kit.js?v=${GAME_VERSION}`));
    }
    
    // Fetches games/kit.js, then the game's data and code files in order, once. A placeholder
    // currentGame lets Back/Close cancel the load like any running game.
    async loadGame(gameType) {
        if (this.currentGame) this.currentGame.cleanup();
        const pending = { cleanup() {} };
        this.currentGame = pending;
        this.container.innerHTML = `
            <div class="game-hub glass-effect" role="status" style="text-align:center;max-width:420px">
                <p style="margin:1rem 0"><i class="fas fa-spinner fa-spin"></i> Loading game...</p>
            </div>
        `;
        try {
            await this.fetchGameFiles(gameType);
            const GameClass = window.GameRegistry && window.GameRegistry[gameType];
            if (typeof GameClass !== 'function') throw new Error(`Game "${gameType}" did not register`);
            if (!Object.prototype.hasOwnProperty.call(this.games, gameType)) this.games[gameType] = new GameClass(this);
        } catch (error) {
            console.error('Could not load game:', error);
            if (this.currentGame !== pending) return;
            this.container.innerHTML = `
                <div class="game-hub glass-effect" role="alert" style="text-align:center;max-width:420px">
                    <p style="margin:1rem 0"><i class="fas fa-triangle-exclamation"></i> This game couldn't load. Check your connection and try again.</p>
                    <button type="button" class="btn btn-secondary"><i class="fas fa-arrow-left"></i> Back to games</button>
                </div>
            `;
            const back = this.container.querySelector('button');
            back.addEventListener('click', () => this.backToMenu());
            back.focus();
            return;
        }
        if (this.currentGame !== pending) return;
        this.currentGame = null;
        this.startGame(gameType);
    }
    
    loadScriptOnce(src) {
        this.scriptLoads ||= new Map();
        if (this.scriptLoads.has(src)) return this.scriptLoads.get(src);
        const loading = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = () => resolve();
            script.onerror = () => {
                script.remove();
                this.scriptLoads.delete(src);
                reject(new Error(`Could not load ${src}`));
            };
            document.head.appendChild(script);
        });
        this.scriptLoads.set(src, loading);
        return loading;
    }
    
    backToMenu() {
        this.showMenu();
    }
    
    show() {
        this.container.setAttribute('aria-modal', 'true');
        this.container.classList.add('active');
        this.container.focus();
    }
    
    hide() {
        this.showMenu();
    }
}

window.GameHub = GameHub;

// Created by tools/play.html.
let gameHub;
window.initializeGameHub = function () {
    gameHub ||= new GameHub();
    return gameHub;
};
