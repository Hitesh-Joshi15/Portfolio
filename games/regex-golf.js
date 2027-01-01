// Regex Golf (RegexGolf). Loaded on demand by GameHub (typing-game.js) the first time it is opened.
// ===================================
// GAME 9: REGEX GOLF
// ===================================

class RegexGolf {
    static TIER_LABELS = ['Warm-up', 'Easy', 'Medium', 'Hard', 'Expert'];

    constructor(hub) {
        this.hub = hub;
        this.score = 0;
        this.currentHole = 0;
        this.holeStartTime = null;
        this.highScoreHTML = null; // Store for start screen
        this.scoreManager = new HighScoreManager('regexGolf');
        this.holes = []; // dealt per game: one random puzzle per tier, 1..5
        this.ended = false; // end sound plays once per run

        // Puzzle pool — tier 1 (easiest) .. 5 (hardest), 4 per tier.
        // A game deals ONE random puzzle from each tier = always 5 holes.
        this.holePool = [
            // ---- Tier 1 ----
            { tier: 1, name: 'Digit Hunt', description: 'Match all lines containing at least one digit', matches: ['abc123', 'test5', '999', 'number1'], nonMatches: ['hello', 'world', 'code', 'tests'], hint: '\\d matches any digit', par: 2 },
            { tier: 1, name: 'Zed Alert', description: 'Match all lines containing the letter z', matches: ['zebra', 'buzz', 'zoo', 'lazy'], nonMatches: ['hello', 'world', 'cat', 'dog'], hint: 'A plain letter matches itself — the whole pattern can be one character', par: 1 },
            { tier: 1, name: 'Double O', description: 'Match all lines containing two o\u2019s in a row', matches: ['moon', 'book', 'floor', 'cool'], nonMatches: ['mon', 'bok', 'flor', 'clean'], hint: 'Literal characters in sequence: oo', par: 2 },
            { tier: 1, name: 'Gerund Spotter', description: 'Match all lines that END with ing', matches: ['coding', 'running', 'typing', 'sing'], nonMatches: ['ringer', 'code', 'run', 'tip'], hint: '$ anchors the match to the end of the line', par: 4 },
            // ---- Tier 2 ----
            { tier: 2, name: 'Capital Start', description: 'Match all lines starting with a CAPITAL letter', matches: ['Hello', 'World', 'Alpha', 'Zeta'], nonMatches: ['hello', 'world', 'alpha', 'zeta'], hint: '^ anchors to the start; [A-Z] is the capital range', par: 6 },
            { tier: 2, name: 'Three Exactly', description: 'Match all lines that are EXACTLY 3 characters long', matches: ['cat', 'dog', 'sun', 'map'], nonMatches: ['cats', 'at', 'sunny', 'a'], hint: 'Anchor both ends: ^ start, $ end, one . per character', par: 5 },
            { tier: 2, name: 'Vowel Pair', description: 'Match all lines containing two vowels in a row', matches: ['rain', 'boat', 'seed', 'loud'], nonMatches: ['rhythm', 'sky', 'dry', 'myth'], hint: '[aeiou] is a vowel class — repeat it with {2}', par: 10 },
            { tier: 2, name: 'Pure Numbers', description: 'Match all lines made of digits ONLY', matches: ['123', '9', '42', '2024'], nonMatches: ['12a', 'a1', 'code', '1.5'], hint: 'Anchor ^ and $ around \\d+ so nothing else sneaks in', par: 7 },
            // ---- Tier 3 ----
            { tier: 3, name: 'Email-ish', description: 'Match valid email-like strings', matches: ['test@email.com', 'user@domain.org', 'hello@site.net'], nonMatches: ['notanemail', '@test.com', 'test@', 'test.com'], hint: 'Require a word char on BOTH sides of the @', par: 5 },
            { tier: 3, name: 'Phone Pattern', description: 'Match phone numbers (XXX-XXX-XXXX format)', matches: ['123-456-7890', '999-888-7777', '555-123-4567'], nonMatches: ['1234567890', '123-45-6789', 'abc-def-ghij'], hint: '\\d{3} is three digits — the dashes are the giveaway', par: 9 },
            { tier: 3, name: 'Hex Colors', description: 'Match hex color codes (#RGB or #RRGGBB)', matches: ['#fff', '#000', '#a1b2c3', '#FF00FF'], nonMatches: ['fff', '#gg', '#12345', 'color'], hint: 'A hex digit is [\\da-fA-F]; group 3 of them and allow the group once or twice, anchored', par: 23 },
            { tier: 3, name: 'Clock Time', description: 'Match times containing digits around a colon (like 09:30)', matches: ['09:30', '23:59', '7:05', '12:00'], nonMatches: ['1230', ':30', '12:', 'ab:cd'], hint: 'A digit, a colon, a digit — in that exact order', par: 5 },
            // ---- Tier 4 ----
            { tier: 4, name: 'Twins', description: 'Match all lines with the SAME character twice in a row', matches: ['book', 'happy', 'jazz', 'coffee'], nonMatches: ['cat', 'dog', 'sun', 'ride'], hint: 'Capture (\\w) then demand it again with the backreference \\1', par: 6 },
            { tier: 4, name: 'Mini Palindrome', description: 'Match 3-letter palindromes (first letter = last letter)', matches: ['mom', 'dad', 'eye', 'pop'], nonMatches: ['cat', 'dog', 'sun', 'map'], hint: 'Anchored: capture the first char, any middle, then \\1', par: 8 },
            { tier: 4, name: 'Binary Purist', description: 'Match lines made ONLY of 0s and 1s', matches: ['1010', '0011', '111', '1000001'], nonMatches: ['102', 'abc', '10a2', '2001'], hint: 'The class [01] repeated, anchored both ends', par: 7 },
            { tier: 4, name: 'Bookends', description: 'Match words that START and END with the same letter', matches: ['level', 'stats', 'rotor', 'sees'], nonMatches: ['cat', 'dog', 'start', 'pine'], hint: 'Capture the first char, allow anything, end on \\1: anchors required', par: 9 },
            // ---- Tier 5 ----
            { tier: 5, name: 'ABC Everywhere', description: 'Match lines containing a, b AND c (any order)', matches: ['abc', 'cab', 'bca', 'xaybzc'], nonMatches: ['ab', 'bc', 'ac', 'xyz'], hint: 'Three lookaheads: (?=.*a)(?=.*b)(?=.*c)', par: 21 },
            { tier: 5, name: 'Letter-Digit Waltz', description: 'Match lines that strictly alternate letter-digit pairs (a1b2...)', matches: ['a1b2', 'x9y8', 'm3n4', 'p5'], nonMatches: ['a12b', '1a2b', 'ab12', 'abc'], hint: 'One pair is [a-z]\\d — repeat the GROUP with + and anchor it', par: 12 },
            { tier: 5, name: 'No E Allowed', description: 'Match all lines that do NOT contain the letter e', matches: ['sky', 'dry', 'gym', 'world'], nonMatches: ['hello', 'test', 'code', 'tree'], hint: '[^e] means "any char except e" — anchor a run of them', par: 8 },
            { tier: 5, name: 'Strong Password', description: 'Match lines containing a digit AND a capital letter', matches: ['Pass1', 'A1b2', 'Zip9', 'R2d2'], nonMatches: ['password', '1234', 'abcd', 'code'], hint: 'Two lookaheads: (?=.*\\d)(?=.*[A-Z])', par: 19 }
        ];
    }
    
    _dealHoles() {
        this.holes = [1, 2, 3, 4, 5].map(tier => {
            const pool = this.holePool.filter(h => h.tier === tier);
            return pool[Math.floor(Math.random() * pool.length)];
        });
    }
    
    async start() {
        // Make scoreManager globally accessible for leaderboard button
        window.currentScoreManager = this.scoreManager;
        
        // Get high scores (async because it fetches from Firebase)
        this.highScoreHTML = await this.scoreManager.getStartScreenHTML();
        if (this.hub.currentGame !== this) return; // player left during the fetch
        
        this.score = 0;
        this.currentHole = 0;
        this.ended = false;
        this.holeStartTime = Date.now();
        this.showHole();
    }
    
    showHole() {
        // Only show start screen with scoreboard on first hole (hole 0)
        if (this.currentHole === 0 && this.highScoreHTML) {
            this.hub.container.innerHTML = `
                <div class="regex-game glass-effect">
                    <div class="game-header">
                        <button class="btn-back" onclick="gameHub.backToMenu()">
                            <i class="fas fa-arrow-left"></i>
                        </button>
                        <h3><i class="fas fa-code"></i> Regex Golf</h3>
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
                                <i class="fas fa-code"></i>
                            </div>
                            <h4>Regex Golf Challenge</h4>
                            <p class="game-description">A 5-hole course, warm-up to expert — random holes every round.</p>
                            
                            ${this.highScoreHTML}
                            
                            <button class="btn-game-start" id="startRegex">
                                <i class="fas fa-play"></i>
                                <span>Start Challenge</span>
                            </button>
                            <div class="game-rules">
                                <div class="rule-item">
                                    <i class="fas fa-check-circle"></i>
                                    <span>5 holes per round, difficulty rises each hole</span>
                                </div>
                                <div class="rule-item">
                                    <i class="fas fa-check-circle"></i>
                                    <span>Per hole: +100 correct, up to +100 for brevity, up to +50 for speed</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;
            
            document.getElementById('startRegex').addEventListener('click', () => {
                this.highScoreHTML = null; // Clear it so we don't show start screen again
                this._dealHoles();
                this.showHole();
            });
            document.getElementById('btnSetName').addEventListener('click', () => {
                const name = this.scoreManager.promptForName();
                document.getElementById('playerNameDisplay').textContent = name || 'Set Name';
            });
            return;
        }
        
        const hole = this.holes[this.currentHole];
        this.holeStartTime = Date.now();
        
        this.hub.container.innerHTML = `
            <div class="regex-game glass-effect">
                <div class="game-header">
                    <button class="back-btn" onclick="gameHub.showMenu()">
                        <i class="fas fa-arrow-left"></i> Back
                    </button>
                    <h2><i class="fas fa-flag"></i> Hole ${this.currentHole + 1} of 5 · ${hole.name}</h2>
                    <div class="regex-score">Score: <span id="regexScore">${this.score}</span></div>
                </div>
                
                <ol class="rx-card" aria-hidden="true">
                    ${this.holes.map((h, i) => `<li class="${i < this.currentHole ? 'is-done' : (i === this.currentHole ? 'is-current' : '')}"><b>${i + 1}</b><span>Par ${h.par}</span></li>`).join('')}
                </ol>
                
                <div class="regex-challenge">
                    <p><span class="regex-tier">${RegexGolf.TIER_LABELS[this.currentHole]}</span> ${hole.description}</p>
                    <div class="regex-par">Par: ${hole.par} characters</div>
                    <button class="hint-btn" onclick="gameHub.games.regex.showHint()">
                        <i class="fas fa-lightbulb"></i> Hint
                    </button>
                    <div class="inline-hint" id="regexHint"></div>
                </div>
                
                <div class="regex-test-strings">
                    <div class="test-column">
                        <h4>✓ Must Match:</h4>
                        <div class="test-list" id="mustMatch">
                            ${hole.matches.map(str => `<div class="test-string">${str}</div>`).join('')}
                        </div>
                    </div>
                    <div class="test-column">
                        <h4>✗ Must NOT Match:</h4>
                        <div class="test-list" id="mustNotMatch">
                            ${hole.nonMatches.map(str => `<div class="test-string">${str}</div>`).join('')}
                        </div>
                    </div>
                </div>
                
                <div class="regex-input-area">
                    <div class="regex-input-wrapper">
                        <span class="regex-slash">/</span>
                        <input type="text" id="regexInput" class="regex-input" placeholder="Enter your regex..." autocomplete="off" spellcheck="false" aria-label="Regular expression" autofocus>
                        <span class="regex-slash">/</span><span class="rx-flags" title="global flag">g</span>
                    </div>
                    <div class="regex-stats">
                        <span>Strokes: <span id="regexLength">0</span></span>
                        <span>Par: ${hole.par}</span>
                    </div>
                    <button class="test-regex-btn" onclick="gameHub.games.regex.testRegex()">
                        <i class="fas fa-play"></i> Test Pattern
                    </button>
                    <button class="submit-btn" onclick="gameHub.games.regex.submitSolution()">
                        <i class="fas fa-check"></i> Submit
                    </button>
                </div>
                
                <div id="regexFeedback" class="regex-feedback"></div>
                
                <div class="regex-quick-ref">
                    <h4>Quick Reference:</h4>
                    <div class="ref-grid">
                        <code>\\d</code> = digit
                        <code>\\w</code> = word char
                        <code>\\s</code> = whitespace
                        <code>.</code> = any char
                        <code>*</code> = 0+ times
                        <code>+</code> = 1+ times
                        <code>?</code> = 0 or 1
                        <code>[abc]</code> = a/b/c
                        <code>^</code> = start
                        <code>$</code> = end
                        <code>{n}</code> = exactly n
                        <code>(x|y)</code> = x or y
                    </div>
                </div>
            </div>
        `;
        
        const input = document.getElementById('regexInput');
        input.addEventListener('input', () => {
            document.getElementById('regexLength').textContent = input.value.length;
        });
    }
    
    testRegex() {
        const pattern = document.getElementById('regexInput').value;
        const hole = this.holes[this.currentHole];
        const feedback = document.getElementById('regexFeedback');
        
        if (!pattern) {
            feedback.innerHTML = '<div class="warning">Please enter a regex pattern</div>';
            feedback.className = 'regex-feedback warning';
            return;
        }
        
        try {
            const regex = new RegExp(pattern, 'g');
            
            // Test matches
            const mustMatchElements = document.querySelectorAll('#mustMatch .test-string');
            const mustNotMatchElements = document.querySelectorAll('#mustNotMatch .test-string');
            
            let allCorrect = true;
            
            mustMatchElements.forEach((el, i) => {
                const str = hole.matches[i];
                const matches = str.match(regex);
                el.innerHTML = this._highlight(str, regex);
                if (matches) {
                    el.classList.add('match-success');
                    el.classList.remove('match-fail');
                } else {
                    el.classList.add('match-fail');
                    el.classList.remove('match-success');
                    allCorrect = false;
                }
            });
            
            mustNotMatchElements.forEach((el, i) => {
                const str = hole.nonMatches[i];
                const matches = str.match(regex);
                el.innerHTML = this._highlight(str, regex);
                if (!matches) {
                    el.classList.add('match-success');
                    el.classList.remove('match-fail');
                } else {
                    el.classList.add('match-fail');
                    el.classList.remove('match-success');
                    allCorrect = false;
                }
            });
            
            if (allCorrect) {
                feedback.innerHTML = '<div class="success">✓ All tests passed! Click Submit when ready.</div>';
                feedback.className = 'regex-feedback success';
            } else {
                feedback.innerHTML = '<div class="error">✗ Some tests failed. Check highlighted strings.</div>';
                feedback.className = 'regex-feedback error';
            }
        } catch (error) {
            feedback.className = 'regex-feedback error';
            feedback.innerHTML = '<div class="error"></div>';
            feedback.firstElementChild.textContent = `Invalid regex: ${error.message}`; // message echoes the user's pattern
        }
    }
    
    submitSolution() {
        const pattern = document.getElementById('regexInput').value;
        const hole = this.holes[this.currentHole];
        const feedback = document.getElementById('regexFeedback');
        
        if (!pattern) {
            feedback.innerHTML = '<div class="warning">Please enter a regex pattern</div>';
            feedback.className = 'regex-feedback warning';
            return;
        }
        
        try {
            const regex = new RegExp(pattern, 'g');
            
            // Verify all matches
            const allMatch = hole.matches.every(str => str.match(regex));
            const noneMatch = hole.nonMatches.every(str => !str.match(regex));
            
            if (allMatch && noneMatch) {
                // Calculate score
                const regexLength = pattern.length;
                const par = hole.par;
                
                // Pattern correctness: +100 for matching all correctly
                const correctnessPoints = 100;
                
                // Regex brevity: shorter is better (100 - length, capped at 100)
                const brevityPoints = Math.max(0, Math.min(100, 100 - regexLength));
                
                // Time bonus: faster completion = more points (max 50 for < 10 seconds)
                const timeElapsed = (Date.now() - this.holeStartTime) / 1000;
                const timeBonus = Math.max(0, Math.floor(Math.min(50, (10 - timeElapsed) * 5)));
                
                const points = correctnessPoints + brevityPoints + timeBonus;
                
                this.score += points;
                document.getElementById('regexScore').textContent = this.score;
                
                const performance = regexLength <= par ? 'Under Par! 🏆' : regexLength === par ? 'Par! 👍' : 'Over Par';
                
                feedback.innerHTML = `
                    <div class="success">
                        <i class="fas fa-check-circle"></i> 
                        Hole Complete! +${points} points<br>
                        ${performance} (${regexLength}/${par} chars) | Time: ${timeElapsed.toFixed(1)}s<br>
                        Correctness: +${correctnessPoints} | Brevity: +${brevityPoints} | Speed: +${timeBonus}
                    </div>
                `;
                feedback.className = 'regex-feedback success';
                
                if (this.currentHole >= this.holes.length - 1) {
                    if (!this.ended) {
                        this.ended = true;
                        this.hub.endSound(true); // last hole sunk: the course is finished
                    }
                } else {
                    GameKit.sfx('correct');
                }
                
                setTimeout(() => {
                    if (this.currentHole < this.holes.length - 1) {
                        this.currentHole++;
                        this.showHole();
                    } else {
                        this.showVictory();
                    }
                }, 2000);
            } else {
                feedback.innerHTML = '<div class="error">✗ Solution does not match all test cases. Click Test Pattern first.</div>';
                feedback.className = 'regex-feedback error';
                GameKit.sfx('wrong');
            }
        } catch (error) {
            feedback.className = 'regex-feedback error';
            feedback.innerHTML = '<div class="error"></div>';
            feedback.firstElementChild.textContent = `Invalid regex: ${error.message}`; // message echoes the user's pattern
            GameKit.sfx('wrong');
        }
    }
    
    showHint() {
        const hole = this.holes[this.currentHole];
        const el = document.getElementById('regexHint');
        if (el) el.innerHTML = `<i class="fas fa-lightbulb"></i> ${hole.hint}`;
    }
    
    // Regex-tester style highlighting: each match becomes a chip (zero-width matches get a thin marker).
    _highlight(str, regex) {
        const esc = window.GameKit.escape;
        let out = '';
        let last = 0;
        for (const m of str.matchAll(regex)) {
            out += esc(str.slice(last, m.index));
            out += m[0] ? `<mark class="rx-hit">${esc(m[0])}</mark>` : '<mark class="rx-hit rx-zero"></mark>';
            last = m.index + m[0].length;
        }
        return out + esc(str.slice(last));
    }
    
    showVictory() {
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
                <h2><i class="fas fa-trophy"></i> All 5 Holes Complete!</h2>
                <div class="final-score">
                    <div>Total Score: ${this.score}</div>
                    <div>${this.getRegexRating(this.score)}</div>
                </div>
                <div class="game-actions">
                    <button class="btn btn-secondary" onclick="window.currentScoreManager?.showLeaderboard()">
                        <i class="fas fa-trophy"></i>
                        <span>View Leaderboard</span>
                    </button>
                    <button class="btn btn-secondary" onclick="gameHub.games.regex.start()">
                        <i class="fas fa-home"></i>
                        <span>Back to Home</span>
                    </button>
                    <button class="btn btn-primary play-again-btn" onclick="gameHub.games.regex.start()">
                        <span>Play Again</span>
                        <i class="fas fa-redo"></i>
                    </button>
                </div>
            </div>
        `;
    }
    
    getRegexRating(score) {
        if (score >= 500) return '🏆 Regex Master - Code Golf Pro!';
        if (score >= 400) return '⚡ Regex Expert!';
        if (score >= 300) return '👍 Pattern Matcher!';
        return '💪 Keep Practicing Regex!';
    }
    
    cleanup() {
        // Cleanup if needed
    }
}

// Theme: regex tester (delimited pattern field, match chips, pass/fail gutters) on a putting green.
window.GameKit.style('regex-theme', `
    #typingGame[data-game="regex"] {
        --rx-bg: #0d1117; --rx-panel: #161b22; --rx-field: #010409; --rx-line: #30363d;
        --rx-ink: #e6edf3; --rx-muted: #9da7b3; --rx-head: #f0f6fc;
        --rx-green: #3fb950; --rx-felt: #1e7b3c; --rx-felt-hi: #186a33; --rx-on-felt: #ffffff;
        --rx-bad: #f85149; --rx-bad-ink: #ffa198; --rx-bad-bg: rgba(248, 81, 73, 0.12); --rx-ok-bg: rgba(63, 185, 80, 0.13);
        --rx-warn: #d29922; --rx-warn-ink: #f2cc60; --rx-warn-bg: rgba(210, 153, 34, 0.12);
        --rx-hit: rgba(56, 139, 253, 0.38); --rx-hit-edge: #58a6ff; --rx-hit2: rgba(163, 113, 247, 0.4); --rx-hit2-edge: #bc8cff;
        --rx-focus: #58a6ff;
        --rx-mono: ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
        --rx-sans: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        background:
            radial-gradient(ellipse 70% 45% at 50% 112%, rgba(46, 160, 67, 0.35), transparent 70%),
            repeating-linear-gradient(90deg, rgba(63, 185, 80, 0.045) 0 56px, transparent 56px 112px),
            linear-gradient(180deg, #0a0f0d, #05080a);
        -webkit-backdrop-filter: none; backdrop-filter: none;
    }
    body.light-theme #typingGame[data-game="regex"] {
        --rx-bg: #ffffff; --rx-panel: #f6f8fa; --rx-field: #ffffff; --rx-line: #d0d7de;
        --rx-ink: #1f2328; --rx-muted: #57606a; --rx-head: #1f2328;
        --rx-green: #1a7f37; --rx-felt: #1a7f37; --rx-felt-hi: #116329;
        --rx-bad: #cf222e; --rx-bad-ink: #82071e; --rx-bad-bg: #ffebe9; --rx-ok-bg: #dafbe1;
        --rx-warn: #9a6700; --rx-warn-ink: #7d4e00; --rx-warn-bg: #fff8c5;
        --rx-hit: rgba(84, 174, 255, 0.4); --rx-hit-edge: #0969da; --rx-hit2: rgba(194, 151, 255, 0.45); --rx-hit2-edge: #8250df;
        --rx-focus: #0969da;
        background:
            radial-gradient(ellipse 70% 45% at 50% 112%, rgba(45, 164, 78, 0.28), transparent 70%),
            repeating-linear-gradient(90deg, rgba(26, 127, 55, 0.06) 0 56px, transparent 56px 112px),
            linear-gradient(180deg, #f3f8f3, #dcebdd);
    }
    #typingGame[data-game="regex"] .regex-game,
    #typingGame[data-game="regex"] .game-over {
        width: 100%; max-width: 980px; margin: 0 auto; padding: 1.5rem;
        background: var(--rx-bg); border: 1px solid var(--rx-line); border-top: 4px solid var(--rx-felt); border-radius: 10px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5); -webkit-backdrop-filter: none; backdrop-filter: none;
        color: var(--rx-ink); font-family: var(--rx-sans);
    }
    body.light-theme #typingGame[data-game="regex"] .regex-game,
    body.light-theme #typingGame[data-game="regex"] .game-over { box-shadow: 0 18px 50px rgba(20, 60, 30, 0.18); }
    #typingGame[data-game="regex"] .game-over { max-width: 680px; text-align: center; }
    #typingGame[data-game="regex"] button:focus-visible { outline: 3px solid var(--rx-focus); outline-offset: 2px; }

    #typingGame[data-game="regex"] .game-header {
        flex-wrap: wrap; gap: 0.6rem 1rem; margin: 0 0 1rem; padding: 0 0 0.9rem; border-bottom: 1px solid var(--rx-line);
    }
    #typingGame[data-game="regex"] .game-header h3,
    #typingGame[data-game="regex"] .game-header h2 {
        min-width: 0; margin: 0; display: flex; align-items: center; gap: 0.5rem;
        color: var(--rx-head); font: 700 clamp(1.05rem, 3vw, 1.35rem) var(--rx-sans);
    }
    #typingGame[data-game="regex"] .game-header h2 { flex: 1 1 16rem; }
    #typingGame[data-game="regex"] .game-header h3 i,
    #typingGame[data-game="regex"] .game-header h2 i { color: var(--rx-green); }
    #typingGame[data-game="regex"] .btn-back,
    #typingGame[data-game="regex"] .game-close,
    #typingGame[data-game="regex"] .btn-player-name,
    #typingGame[data-game="regex"] .back-btn {
        min-height: 40px; min-width: 40px; background: var(--rx-panel); border: 1px solid var(--rx-line); border-radius: 6px;
        color: var(--rx-ink); font: 600 0.9rem var(--rx-sans); cursor: pointer; transform: none;
    }
    #typingGame[data-game="regex"] .back-btn { display: inline-flex; align-items: center; gap: 0.45rem; padding: 0 0.85rem; }
    #typingGame[data-game="regex"] .btn-player-name { font-family: var(--rx-mono); }
    #typingGame[data-game="regex"] .btn-back:hover,
    #typingGame[data-game="regex"] .btn-player-name:hover,
    #typingGame[data-game="regex"] .back-btn:hover { background: var(--rx-panel); border-color: var(--rx-green); color: var(--rx-green); transform: none; }
    #typingGame[data-game="regex"] .game-close:hover { background: var(--rx-panel); border-color: var(--rx-bad); color: var(--rx-bad); transform: none; }
    #typingGame[data-game="regex"] .regex-score {
        padding: 0.35rem 0.8rem; background: var(--rx-panel); border: 1px solid var(--rx-line); border-radius: 999px;
        color: var(--rx-muted); font: 600 0.95rem var(--rx-mono); white-space: nowrap;
    }
    #typingGame[data-game="regex"] #regexScore { color: var(--rx-green); font-weight: 700; }

    /* Course scorecard */
    #typingGame[data-game="regex"] .rx-card {
        display: grid; grid-template-columns: auto repeat(5, minmax(0, 1fr)); margin: 0 0 1rem; padding: 0; list-style: none;
        border: 1px solid var(--rx-line); border-radius: 6px; overflow: hidden; font: 0.8rem/1.6 var(--rx-mono); text-align: center;
    }
    #typingGame[data-game="regex"] .rx-card::before {
        content: 'Hole\\A Par'; white-space: pre; padding: 0.3rem 0.7rem; background: var(--rx-felt); color: var(--rx-on-felt);
        font: 700 0.72rem/1.78 var(--rx-sans); letter-spacing: 0.1em; text-transform: uppercase; text-align: left;
    }
    #typingGame[data-game="regex"] .rx-card li { display: grid; padding: 0.3rem 0.2rem; border-left: 1px solid var(--rx-line); color: var(--rx-muted); white-space: nowrap; }
    #typingGame[data-game="regex"] .rx-card b { color: var(--rx-ink); }
    #typingGame[data-game="regex"] .rx-card .is-done { background: var(--rx-ok-bg); }
    #typingGame[data-game="regex"] .rx-card .is-done b::after { content: ' \\2713'; color: var(--rx-green); }
    #typingGame[data-game="regex"] .rx-card .is-current { background: var(--rx-panel); box-shadow: inset 0 -3px 0 var(--rx-green); }
    #typingGame[data-game="regex"] .rx-card .is-current b { color: var(--rx-green); }

    /* Brief with a flagstick par marker */
    #typingGame[data-game="regex"] .regex-challenge {
        display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem 0.75rem; margin: 0 0 1rem; padding: 1rem 1.1rem;
        background: var(--rx-panel); border: 1px solid var(--rx-line); border-left: 4px solid var(--rx-green); border-radius: 6px;
    }
    #typingGame[data-game="regex"] .regex-challenge p { flex: 1 1 100%; margin: 0; color: var(--rx-ink); font-size: 1.05rem; line-height: 1.5; }
    #typingGame[data-game="regex"] .regex-tier {
        display: inline-block; margin-right: 0.5rem; padding: 0.1rem 0.6rem; background: var(--rx-ok-bg); border: 1px solid var(--rx-green); border-radius: 999px;
        color: var(--rx-green); font: 700 0.72rem var(--rx-mono); letter-spacing: 0.06em; text-transform: uppercase; vertical-align: 0.12em;
    }
    #typingGame[data-game="regex"] .regex-par {
        position: relative; margin: 0; padding: 0.45rem 0.8rem 0.45rem 1.7rem; background: var(--rx-bg); border: 1px solid var(--rx-line); border-radius: 6px;
        color: var(--rx-ink); font: 600 0.9rem var(--rx-mono);
    }
    #typingGame[data-game="regex"] .regex-par::before { content: ''; position: absolute; left: 0.7rem; top: 0.4rem; bottom: 0.4rem; width: 2px; background: var(--rx-muted); }
    #typingGame[data-game="regex"] .regex-par::after {
        content: ''; position: absolute; left: calc(0.7rem + 2px); top: 0.4rem;
        border-left: 0.6rem solid var(--rx-bad); border-top: 0.3rem solid transparent; border-bottom: 0.3rem solid transparent;
    }
    #typingGame[data-game="regex"] .hint-btn {
        min-height: 40px; padding: 0 0.9rem; background: transparent; border: 1px solid var(--rx-warn); border-radius: 6px;
        color: var(--rx-warn-ink); font: 600 0.9rem var(--rx-sans);
    }
    #typingGame[data-game="regex"] .hint-btn:hover { background: var(--rx-warn-bg); transform: none; }
    #typingGame[data-game="regex"] .inline-hint {
        flex: 1 1 100%; margin: 0; padding: 0.5rem 0.75rem; background: var(--rx-warn-bg); border-radius: 4px;
        color: var(--rx-warn-ink); font: 0.95rem/1.5 var(--rx-mono);
    }

    /* Test strings: numbered gutter, pass/fail marks and match chips */
    #typingGame[data-game="regex"] .regex-test-strings { gap: 1rem; margin: 0 0 1rem; }
    #typingGame[data-game="regex"] .test-column { min-width: 0; background: var(--rx-panel); border: 1px solid var(--rx-line); border-radius: 6px; overflow: hidden; }
    #typingGame[data-game="regex"] .test-column h4 {
        margin: 0; padding: 0.55rem 0.85rem; border-bottom: 1px solid var(--rx-line);
        color: var(--rx-green); font: 700 0.78rem var(--rx-sans); letter-spacing: 0.08em; text-transform: uppercase;
    }
    #typingGame[data-game="regex"] .test-column + .test-column h4 { color: var(--rx-bad); }
    #typingGame[data-game="regex"] .test-list { gap: 0; padding: 0.35rem 0; counter-reset: rx-line; }
    #typingGame[data-game="regex"] .test-string {
        position: relative; min-height: 2.3rem; padding: 0.4rem 0.85rem 0.4rem 3.5rem; background: transparent;
        border: 0; border-left: 3px solid transparent; border-radius: 0; color: var(--rx-ink); font: 1rem/1.5 var(--rx-mono);
        overflow-wrap: anywhere; counter-increment: rx-line;
    }
    #typingGame[data-game="regex"] .test-string::before {
        content: counter(rx-line); position: absolute; left: 0.4rem; top: 0.45rem; width: 1.2rem; text-align: right; color: var(--rx-muted); font-size: 0.8rem;
    }
    #typingGame[data-game="regex"] .test-string::after { content: '\\00B7'; position: absolute; left: 2.1rem; top: 0.4rem; color: var(--rx-muted); font-weight: 700; }
    #typingGame[data-game="regex"] .test-string.match-success { background: var(--rx-ok-bg); border-left-color: var(--rx-green); }
    #typingGame[data-game="regex"] .test-string.match-success::after { content: '\\2713'; color: var(--rx-green); }
    #typingGame[data-game="regex"] .test-string.match-fail { background: var(--rx-bad-bg); border-left-color: var(--rx-bad); }
    #typingGame[data-game="regex"] .test-string.match-fail::after { content: '\\2717'; color: var(--rx-bad); }
    #typingGame[data-game="regex"] .rx-hit {
        padding: 0.05rem 0; background: var(--rx-hit); border-radius: 3px; box-shadow: inset 0 -2px 0 var(--rx-hit-edge); color: inherit;
    }
    #typingGame[data-game="regex"] .rx-hit:nth-of-type(even) { background: var(--rx-hit2); box-shadow: inset 0 -2px 0 var(--rx-hit2-edge); }
    #typingGame[data-game="regex"] .rx-hit.rx-zero {
        display: inline-block; width: 2px; height: 1.15em; margin: 0 1px; padding: 0; vertical-align: -0.2em; background: var(--rx-hit-edge); box-shadow: none;
    }

    /* Pattern field: /pattern/flags */
    #typingGame[data-game="regex"] .regex-input-area {
        display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; margin: 0 0 1rem; padding: 0.85rem 1rem 1rem;
        background: var(--rx-panel); border: 1px solid var(--rx-line); border-radius: 6px;
    }
    #typingGame[data-game="regex"] .regex-input-area::before {
        content: 'Regular expression'; flex: 1 1 100%; color: var(--rx-muted); font: 700 0.72rem var(--rx-sans); letter-spacing: 0.12em; text-transform: uppercase;
    }
    #typingGame[data-game="regex"] .regex-input-wrapper {
        box-sizing: border-box; flex: 1 1 100%; min-width: 0; gap: 0; margin: 0; padding: 0 0.85rem; background: var(--rx-field); border: 1px solid var(--rx-line); border-radius: 6px;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    #typingGame[data-game="regex"] .regex-input-wrapper:focus-within { border-color: var(--rx-green); box-shadow: 0 0 0 3px rgba(63, 185, 80, 0.4); }
    #typingGame[data-game="regex"] .regex-slash,
    #typingGame[data-game="regex"] .rx-flags { color: var(--rx-muted); font: 1.35rem var(--rx-mono); }
    #typingGame[data-game="regex"] .rx-flags { padding-left: 0.1rem; color: var(--rx-green); font-weight: 700; }
    #typingGame[data-game="regex"] .regex-input,
    #typingGame[data-game="regex"] .regex-input:focus {
        flex: 1 1 auto; min-width: 0; min-height: 3rem; padding: 0.6rem 0.35rem; background: transparent; border: 0; border-radius: 0; box-shadow: none;
        color: var(--rx-ink); font: 1.3rem var(--rx-mono); caret-color: var(--rx-green);
    }
    #typingGame[data-game="regex"] .regex-input::placeholder { color: var(--rx-muted); opacity: 1; }
    #typingGame[data-game="regex"] .regex-stats { flex: 1 1 auto; flex-wrap: wrap; gap: 0.5rem; margin: 0; color: var(--rx-muted); font: 0.9rem var(--rx-mono); }
    #typingGame[data-game="regex"] .regex-stats > span { padding: 0.3rem 0.7rem; background: var(--rx-bg); border: 1px solid var(--rx-line); border-radius: 999px; }
    #typingGame[data-game="regex"] #regexLength { color: var(--rx-ink); font-weight: 700; }
    #typingGame[data-game="regex"] .test-regex-btn,
    #typingGame[data-game="regex"] .submit-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 44px; margin: 0; padding: 0 1.2rem;
        border-radius: 6px; font: 600 0.95rem var(--rx-sans); transition: background-color 0.15s ease, border-color 0.15s ease;
    }
    #typingGame[data-game="regex"] .test-regex-btn { background: var(--rx-bg); border: 1px solid var(--rx-line); color: var(--rx-ink); }
    #typingGame[data-game="regex"] .test-regex-btn:hover { background: var(--rx-bg); border-color: var(--rx-green); color: var(--rx-green); transform: none; }
    #typingGame[data-game="regex"] .submit-btn { background: var(--rx-felt); border: 1px solid rgba(0, 0, 0, 0.25); color: var(--rx-on-felt); }
    #typingGame[data-game="regex"] .submit-btn:hover { background: var(--rx-felt-hi); color: var(--rx-on-felt); transform: none; box-shadow: none; }

    #typingGame[data-game="regex"] .regex-feedback {
        margin: 0 0 1rem; padding: 0.75rem 1rem; border: 1px solid transparent; border-radius: 6px; font: 0.95rem/1.6 var(--rx-mono); text-align: left;
        animation: rx-drop 0.25s ease-out;
    }
    #typingGame[data-game="regex"] .regex-feedback:empty { display: none; }
    #typingGame[data-game="regex"] .regex-feedback.success { background: var(--rx-felt); border-color: var(--rx-felt); color: var(--rx-on-felt); }
    #typingGame[data-game="regex"] .regex-feedback.error { background: var(--rx-bad-bg); border-color: var(--rx-bad); color: var(--rx-bad-ink); }
    #typingGame[data-game="regex"] .regex-feedback.warning { background: var(--rx-warn-bg); border-color: var(--rx-warn); color: var(--rx-warn-ink); }
    @keyframes rx-drop { from { opacity: 0; transform: translateY(-4px); } }

    /* Cheat sheet */
    #typingGame[data-game="regex"] .regex-quick-ref { padding: 0.85rem 1rem 1rem; background: var(--rx-panel); border: 1px solid var(--rx-line); border-radius: 6px; color: var(--rx-muted); }
    #typingGame[data-game="regex"] .regex-quick-ref h4 {
        margin: 0 0 0.75rem; color: var(--rx-muted); font: 700 0.72rem var(--rx-sans); letter-spacing: 0.12em; text-transform: uppercase;
    }
    #typingGame[data-game="regex"] .ref-grid {
        grid-template-columns: repeat(auto-fill, minmax(4rem, max-content) minmax(6.5rem, 1fr)); gap: 0.4rem 0.6rem; align-items: center;
        color: var(--rx-muted); font-size: 0.88rem;
    }
    #typingGame[data-game="regex"] .ref-grid code {
        padding: 0.2rem 0.45rem; background: var(--rx-field); border: 1px solid var(--rx-line); border-radius: 4px;
        color: var(--rx-green); font: 600 0.9rem var(--rx-mono); text-align: center;
    }
    body.light-theme #typingGame[data-game="regex"] .regex-quick-ref,
    body.light-theme #typingGame[data-game="regex"] .regex-quick-ref h4,
    body.light-theme #typingGame[data-game="regex"] .ref-grid { color: var(--rx-muted) !important; }
    body.light-theme #typingGame[data-game="regex"] .ref-grid code {
        background: var(--rx-field) !important; border: 1px solid var(--rx-line) !important; color: var(--rx-green) !important; font-weight: 600 !important;
    }

    /* Start screen: putting green with a flagstick */
    #typingGame[data-game="regex"] .game-start-screen { padding: 1rem 0.5rem; color: var(--rx-ink); }
    #typingGame[data-game="regex"] .game-icon-large {
        position: relative; width: 9rem; height: 4.5rem; margin: 3rem auto 1.5rem; border-radius: 50%; animation: none;
        background:
            radial-gradient(ellipse 0.9rem 0.38rem at 58% 64%, #08200f 80%, transparent 100%),
            radial-gradient(ellipse at 50% 30%, #46c064, #1e7b3c 62%, #145a2a);
        box-shadow: 0 0 0 4px rgba(63, 185, 80, 0.18), 0 10px 22px rgba(0, 0, 0, 0.3);
    }
    #typingGame[data-game="regex"] .game-icon-large i { display: none; }
    #typingGame[data-game="regex"] .game-icon-large::before {
        content: ''; position: absolute; left: calc(58% - 1.5px); bottom: 36%; width: 3px; height: 5rem; border-radius: 2px;
        background: linear-gradient(90deg, #ffffff, #aeb4bb);
    }
    #typingGame[data-game="regex"] .game-icon-large::after {
        content: '.*'; position: absolute; left: calc(58% + 1.5px); bottom: calc(36% + 3.2rem); width: 3rem; height: 1.8rem; padding-left: 0.45rem;
        background: #c9252d; clip-path: polygon(0 0, 100% 0, 80% 50%, 100% 100%, 0 100%);
        color: #ffffff; font: 700 1rem/1.8rem var(--rx-mono); text-align: left;
    }
    #typingGame[data-game="regex"] .game-start-screen h4 { color: var(--rx-head); font: 800 clamp(1.45rem, 5vw, 2.1rem) var(--rx-sans); }
    #typingGame[data-game="regex"] .game-start-screen h4::before,
    #typingGame[data-game="regex"] .game-start-screen h4::after { content: '/'; color: var(--rx-muted); font-family: var(--rx-mono); font-weight: 400; }
    #typingGame[data-game="regex"] .game-start-screen h4::after { content: '/g'; }
    #typingGame[data-game="regex"] .game-description { color: var(--rx-muted); }
    #typingGame[data-game="regex"] .btn-game-start {
        min-height: 48px; padding: 0.8rem 2.4rem; background: var(--rx-felt); border: 1px solid rgba(0, 0, 0, 0.25); border-radius: 999px;
        box-shadow: 0 6px 18px rgba(30, 123, 60, 0.35); color: var(--rx-on-felt); font: 700 1.1rem var(--rx-sans);
    }
    #typingGame[data-game="regex"] .btn-game-start:hover { background: var(--rx-felt-hi); transform: none; box-shadow: 0 6px 18px rgba(30, 123, 60, 0.45); }
    #typingGame[data-game="regex"] .rule-item { color: var(--rx-muted); }
    #typingGame[data-game="regex"] .rule-item i { color: var(--rx-green); }
    #typingGame[data-game="regex"] .highscore-preview { background: var(--rx-panel); border: 1px solid var(--rx-line); border-radius: 8px; }
    #typingGame[data-game="regex"] .score-preview-item {
        background: var(--rx-bg); border: 1px solid var(--rx-line); border-top: 3px solid var(--rx-green); border-radius: 6px; color: var(--rx-ink);
    }
    #typingGame[data-game="regex"] .score-preview-item.global { border-top-color: var(--rx-hit-edge); }
    #typingGame[data-game="regex"] .score-preview-item:hover { transform: none; }
    #typingGame[data-game="regex"] .score-preview-item .score-preview-icon,
    #typingGame[data-game="regex"] .score-preview-item .score-preview-value { color: var(--rx-green); font-family: var(--rx-mono); }
    #typingGame[data-game="regex"] .score-preview-item.global .score-preview-icon,
    #typingGame[data-game="regex"] .score-preview-item.global .score-preview-value { color: var(--rx-hit-edge); }
    #typingGame[data-game="regex"] .score-preview-label,
    #typingGame[data-game="regex"] .score-preview-name,
    #typingGame[data-game="regex"] .score-preview-empty { opacity: 1; color: var(--rx-muted); }
    #typingGame[data-game="regex"] .score-preview-empty p { color: inherit; }
    #typingGame[data-game="regex"] .score-preview-empty i { opacity: 0.6; color: var(--rx-green); }
    #typingGame[data-game="regex"] .btn-view-leaderboard {
        min-height: 44px; background: var(--rx-bg); border: 1px solid var(--rx-line); border-radius: 6px; color: var(--rx-ink); font: 600 0.95rem var(--rx-sans);
    }
    #typingGame[data-game="regex"] .btn-view-leaderboard:hover { background: var(--rx-bg); border-color: var(--rx-green); color: var(--rx-green); transform: none; box-shadow: none; }

    /* Result: scorecard total */
    #typingGame[data-game="regex"] .game-over h2 {
        display: flex; align-items: center; justify-content: center; gap: 0.6rem; margin: 0.25rem 0 1rem;
        color: var(--rx-head); font: 800 clamp(1.3rem, 4.5vw, 1.9rem) var(--rx-sans);
    }
    #typingGame[data-game="regex"] .game-over h2 i { color: var(--rx-warn); }
    #typingGame[data-game="regex"] .final-score {
        display: grid; margin: 1rem 0; border: 1px solid var(--rx-line); border-radius: 6px; overflow: hidden; color: var(--rx-ink); text-align: center;
    }
    #typingGame[data-game="regex"] .final-score > div:first-child { padding: 1rem; background: var(--rx-felt); color: var(--rx-on-felt); font: 700 clamp(1.4rem, 5vw, 2rem) var(--rx-mono); }
    #typingGame[data-game="regex"] .final-score > div + div { padding: 0.75rem 1rem; background: var(--rx-panel); font: 600 1.05rem var(--rx-sans); }
    #typingGame[data-game="regex"] .game-actions { gap: 0.75rem; }
    #typingGame[data-game="regex"] .btn {
        display: inline-flex; justify-content: center; min-height: 44px; padding: 0.6rem 1.2rem; border-radius: 6px; font: 600 0.95rem var(--rx-sans);
    }
    #typingGame[data-game="regex"] .btn::before { display: none; }
    #typingGame[data-game="regex"] .btn-secondary { background: var(--rx-panel); border: 1px solid var(--rx-line); color: var(--rx-ink); }
    #typingGame[data-game="regex"] .btn-primary { background: var(--rx-felt); border: 1px solid rgba(0, 0, 0, 0.25); color: var(--rx-on-felt); }
    #typingGame[data-game="regex"] .btn-secondary:hover { background: var(--rx-panel); border-color: var(--rx-green); color: var(--rx-green); transform: none; box-shadow: none; }
    #typingGame[data-game="regex"] .btn-primary:hover { background: var(--rx-felt-hi); color: var(--rx-on-felt); transform: none; box-shadow: none; }

    @media (max-width: 640px) {
        #typingGame[data-game="regex"] .regex-game,
        #typingGame[data-game="regex"] .game-over { padding: 1rem 0.85rem; }
        #typingGame[data-game="regex"] .rx-card { font-size: 0.72rem; }
        #typingGame[data-game="regex"] .rx-card::before { padding: 0.3rem 0.45rem; letter-spacing: 0.04em; }
        #typingGame[data-game="regex"] .regex-test-strings { grid-template-columns: 1fr; }
        #typingGame[data-game="regex"] .regex-input-wrapper { padding: 0 0.6rem; }
        #typingGame[data-game="regex"] .regex-input { font-size: 1.1rem; }
        #typingGame[data-game="regex"] .test-regex-btn,
        #typingGame[data-game="regex"] .submit-btn { flex: 1 1 8rem; padding: 0 0.6rem; font-size: 0.9rem; white-space: nowrap; }
    }
    @media (prefers-reduced-motion: reduce) {
        #typingGame[data-game="regex"] *,
        #typingGame[data-game="regex"] *::before,
        #typingGame[data-game="regex"] *::after { animation: none !important; transition: none !important; }
    }
`);

window.RegexGolf = RegexGolf;
window.GameKit.register('regex', RegexGolf);
