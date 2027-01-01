/** Capture-group names in numbering order (null for unnamed groups). */
function groupNames(pattern) {
    const names = [];
    let inClass = false;
    for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === '\\') {
            i++;
        } else if (inClass) {
            if (c === ']') inClass = false;
        } else if (c === '[') {
            inClass = true;
        } else if (c === '(') {
            if (pattern[i + 1] !== '?') {
                names.push(null);
            } else if (pattern[i + 2] === '<' && pattern[i + 3] !== '=' && pattern[i + 3] !== '!') {
                names.push(pattern.slice(i + 3, pattern.indexOf('>', i + 3)));
            }
        }
    }
    return names;
}

function runRegex({ pattern, flags, text, replacement, limit }) {
    const re = new RegExp(pattern, flags);
    const found = re.global ? text.matchAll(re) : [re.exec(text)];
    const matches = [];
    let truncated = false;
    for (const m of found) {
        if (!m) break;
        if (matches.length >= limit) {
            truncated = true;
            break;
        }
        matches.push({
            index: m.index,
            length: m[0].length,
            groups: Array.prototype.slice.call(m, 1),
            spans: m.indices ? m.indices.slice(1).map((span) => span ?? null) : null,
        });
    }
    return {
        matches,
        truncated,
        names: groupNames(pattern),
        replaced: text.replace(new RegExp(pattern, flags), replacement),
    };
}

// The page terminates this worker if a pattern backtracks for too long.
self.onmessage = ({ data }) => {
    try {
        self.postMessage({ id: data.id, ...runRegex(data) });
    } catch (error) {
        self.postMessage({ id: data.id, error: error.message });
    }
};
