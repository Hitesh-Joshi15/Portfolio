// A small rule-based syntax highlighter. Every rule is a sticky regex tried in order at the
// current position; rules typed 'word' are classified by the language's classify() function.

export const LANGUAGES = [
    { id: 'javascript', label: 'JavaScript' },
    { id: 'typescript', label: 'TypeScript' },
    { id: 'python', label: 'Python' },
    { id: 'html', label: 'HTML' },
    { id: 'css', label: 'CSS' },
    { id: 'json', label: 'JSON' },
    { id: 'sql', label: 'SQL' },
    { id: 'bash', label: 'Bash' },
    { id: 'plain', label: 'Plain text' }
];

const words = (list) => new Set(list.split(' '));
const CALL = /\s*\(/y;
const isCall = (src, end) => {
    CALL.lastIndex = end;
    return CALL.test(src);
};

const DQ = /"(?:[^"\\\n]|\\[\s\S])*(?:"|(?=\n)|$)/;
const SQ = /'(?:[^'\\\n]|\\[\s\S])*(?:'|(?=\n)|$)/;
const WS = { t: 'plain', re: /\s+/y };
const either = (...parts) => new RegExp(parts.map((p) => p.source).join('|'), 'y');

const JS_KEYWORDS = words('as async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield true false null undefined NaN Infinity');
const TS_KEYWORDS = words('abstract declare enum implements interface keyof namespace override private protected public readonly satisfies type infer is');
const TS_TYPES = words('string number boolean any unknown never object symbol bigint');
const JS_BUILTINS = words('console Math JSON Promise Object Array String Number Boolean Date RegExp Map Set WeakMap WeakSet Symbol Error TypeError window document globalThis process require module exports fetch setTimeout setInterval clearTimeout clearInterval parseInt parseFloat isNaN Intl URL Buffer');
const REGEX_AFTER = words('return typeof case in of delete void throw new else do yield await');

const regexAllowed = (prev) => !prev
    || prev.type === 'operator'
    || (prev.type === 'punct' && !/^[)\]}]$/.test(prev.text))
    || (prev.type === 'keyword' && REGEX_AFTER.has(prev.text));

function jsClassify(extraKeywords) {
    return (w, { prev, src, end }) => {
        const call = isCall(src, end);
        if (prev?.text === '.') return call ? 'function' : 'property';
        if (JS_KEYWORDS.has(w) || extraKeywords?.has(w)) return 'keyword';
        if (TS_TYPES.has(w) && extraKeywords) return 'type';
        if (JS_BUILTINS.has(w)) return 'builtin';
        if (prev?.text === 'new') return 'type';
        if (call) return 'function';
        return /^[A-Z]/.test(w) ? 'type' : 'variable';
    };
}

const jsRules = [
    WS,
    { t: 'comment', re: /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y },
    { t: 'string', re: either(DQ, SQ, /`(?:[^`\\]|\\[\s\S])*(?:`|$)/) },
    { t: 'string', re: /\/(?![*/])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/y, when: (s, prev) => regexAllowed(prev) },
    { t: 'number', re: /0[xX][\da-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?/y },
    { t: 'meta', re: /@[\p{L}_$][\p{L}\p{N}_$.]*/uy },
    { t: 'word', re: /[\p{L}_$][\p{L}\p{N}_$]*/uy },
    { t: 'operator', re: /=>|\.\.\.|[+\-*%=&|^~<>!?:]+|\//y },
    { t: 'punct', re: /[{}()[\];,.]/y }
];

const PY_KEYWORDS = words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case True False None');
const PY_BUILTINS = words('print len range int str float list dict set tuple bool type isinstance open super self cls enumerate zip map filter sorted sum min max abs any all input repr id hash iter next object Exception ValueError TypeError KeyError');

const pyStringBody = /"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\[\s\S])*(?:"|(?=\n)|$)|'(?:[^'\\\n]|\\[\s\S])*(?:'|(?=\n)|$)/;

const pyRules = [
    WS,
    { t: 'comment', re: /#[^\n]*/y },
    { t: 'string', re: new RegExp(`[rRbBfFuU]{0,2}(?:${pyStringBody.source})`, 'y') },
    { t: 'number', re: /0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?[jJ]?/y },
    { t: 'meta', re: /@[\p{L}_][\p{L}\p{N}_.]*/uy },
    { t: 'word', re: /[\p{L}_][\p{L}\p{N}_]*/uy },
    { t: 'operator', re: /->|\*\*=?|\/\/=?|[+\-*/%=&|^~<>!:@]+/y },
    { t: 'punct', re: /[{}()[\];,.]/y }
];

const cssRules = [
    WS,
    { t: 'comment', re: /\/\*[\s\S]*?(?:\*\/|$)/y },
    { t: 'string', re: either(DQ, SQ) },
    { t: 'keyword', re: /@[\w-]+|!\s*important/y },
    { t: 'number', re: /#[\da-fA-F]{3,8}(?![\w-])/y, when: (s) => s.depth > 0 },
    { t: 'number', re: /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:%|[A-Za-z]+)?/y, when: (s) => s.depth > 0 || s.paren > 0 },
    { t: 'property', re: /--[\w-]+|[\w-]+(?=\s*:)/y, when: (s) => s.paren > 0 },
    { t: 'property', re: /--[\w-]+|[\w-]+(?=\s*:[^;{}]*[;}])/y, when: (s) => s.depth > 0 },
    { t: 'function', re: /#[\w-]+/y },
    { t: 'type', re: /\.[\w-]+/y },
    { t: 'builtin', re: /::?[\w-]+(?=[^;{}]*\{)/y, when: (s) => s.paren === 0 },
    { t: 'tag', re: /[\w-]+(?=[^;{}]*\{)/y, when: (s) => s.depth > 0 && s.paren === 0 },
    { t: 'word', re: /[\w-]+/y },
    { t: 'punct', re: /[{}()[\];,:>+~*=|^$]/y }
];

const jsonRules = [
    WS,
    { t: 'comment', re: /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y },
    { t: 'property', re: /"(?:[^"\\\n]|\\.)*"(?=\s*:)/y },
    { t: 'string', re: either(DQ) },
    { t: 'number', re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y },
    { t: 'keyword', re: /\b(?:true|false|null)\b/y },
    { t: 'punct', re: /[{}[\],:]/y }
];

const SQL_KEYWORDS = words('SELECT FROM WHERE AND OR NOT NULL IS IN LIKE ILIKE BETWEEN EXISTS AS ON JOIN INNER LEFT RIGHT FULL OUTER CROSS NATURAL USING GROUP BY ORDER HAVING LIMIT OFFSET FETCH FIRST NEXT ROWS ONLY DISTINCT ALL UNION INTERSECT EXCEPT INSERT INTO VALUES UPDATE SET DELETE CREATE ALTER DROP TABLE VIEW INDEX UNIQUE PRIMARY KEY FOREIGN REFERENCES CONSTRAINT DEFAULT CHECK ADD COLUMN RENAME TO TRUNCATE BEGIN COMMIT ROLLBACK TRANSACTION WITH RECURSIVE CASE WHEN THEN ELSE END ASC DESC OVER PARTITION WINDOW RETURNING IF CASCADE TRUE FALSE DATABASE SCHEMA GRANT REVOKE EXPLAIN ANALYZE VACUUM TEMP TEMPORARY REPLACE MERGE MATCHED');
const SQL_TYPES = words('INT INTEGER BIGINT SMALLINT TINYINT SERIAL BIGSERIAL DECIMAL NUMERIC FLOAT REAL DOUBLE PRECISION BOOLEAN BOOL CHAR VARCHAR TEXT DATE TIME TIMESTAMP TIMESTAMPTZ DATETIME INTERVAL UUID JSON JSONB BLOB BYTEA');

const sqlRules = [
    WS,
    { t: 'comment', re: /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y },
    { t: 'string', re: /'(?:[^']|'')*(?:'|$)/y },
    { t: 'variable', re: /"(?:[^"]|"")*(?:"|$)|`[^`]*`?/y },
    { t: 'number', re: /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+/y },
    { t: 'meta', re: /[:@$][\p{L}\p{N}_]+|\?/uy },
    { t: 'word', re: /[\p{L}_][\p{L}\p{N}_$]*/uy },
    { t: 'operator', re: /[=<>!+\-*/%|&^~]+/y },
    { t: 'punct', re: /[()[\];,.:]/y }
];

const BASH_KEYWORDS = words('if then else elif fi for while until do done case esac in function select time return exit break continue local export readonly declare unset source alias set shift trap eval exec');
const BASH_FLOW = /^(?:then|do|else|elif|if|while|until|time)$/;
const afterSpace = (src, pos) => pos === 0 || /[\s;&|(]/.test(src[pos - 1]);

const bashRules = [
    WS,
    { t: 'meta', re: /#![^\n]*/y, when: (s, p, src, pos) => pos === 0 },
    { t: 'comment', re: /#[^\n]*/y, when: (s, p, src, pos) => afterSpace(src, pos) },
    { t: 'string', re: /"(?:[^"\\]|\\[\s\S])*(?:"|$)|'[^']*(?:'|$)/y },
    { t: 'variable', re: /\$(?:\{[^}\n]*\}?|\(\(?|[A-Za-z_]\w*|[0-9@*#?$!-])/y },
    { t: 'variable', re: /[A-Za-z_]\w*(?==)/y },
    { t: 'attr', re: /--?[A-Za-z][\w-]*/y, when: (s, p, src, pos) => afterSpace(src, pos) },
    { t: 'number', re: /\d+(?:\.\d+)?(?![\w.-])/y },
    { t: 'word', re: /[\w./~:@%+,-]+/y },
    { t: 'operator', re: /\\\n?|[|&;<>=!*?]+/y },
    { t: 'punct', re: /[()[\]{}]/y }
];

const LANGS = {
    javascript: { rules: jsRules, classify: jsClassify() },
    typescript: { rules: jsRules, classify: jsClassify(TS_KEYWORDS) },
    python: {
        rules: pyRules,
        classify: (w, { prev, src, end }) => {
            if (prev?.text === '.') return isCall(src, end) ? 'function' : 'property';
            if (PY_KEYWORDS.has(w)) return 'keyword';
            if (prev?.text === 'def') return 'function';
            if (prev?.text === 'class') return 'type';
            if (PY_BUILTINS.has(w)) return 'builtin';
            if (isCall(src, end)) return /^[A-Z]/.test(w) ? 'type' : 'function';
            return /^[A-Z]/.test(w) ? 'type' : 'variable';
        }
    },
    css: {
        rules: cssRules,
        init: () => ({ depth: 0, paren: 0 }),
        classify: (w, { state, src, end }) => {
            if (isCall(src, end)) return 'function';
            return state.depth === 0 && state.paren === 0 ? 'tag' : 'variable';
        },
        after: (t, s) => {
            if (t.type !== 'punct') return;
            if (t.text === '{') s.depth++;
            else if (t.text === '}') s.depth = Math.max(0, s.depth - 1);
            else if (t.text === '(') s.paren++;
            else if (t.text === ')') s.paren = Math.max(0, s.paren - 1);
        }
    },
    json: { rules: jsonRules },
    sql: {
        rules: sqlRules,
        classify: (w, { src, end }) => {
            const up = w.toUpperCase();
            if (SQL_KEYWORDS.has(up)) return 'keyword';
            if (SQL_TYPES.has(up)) return 'type';
            return isCall(src, end) ? 'function' : 'variable';
        }
    },
    bash: {
        rules: bashRules,
        init: () => ({ cmd: true, assign: '' }),
        classify: (w, { state }) => {
            if (state.assign === 'value') return 'plain';
            if (BASH_KEYWORDS.has(w)) return 'keyword';
            return state.cmd ? 'function' : 'plain';
        },
        after: (t, s) => {
            if (s.assign === 'value') {
                s.assign = '';
            } else if (t.type === 'plain') {
                if (t.text.includes('\n')) s.cmd = true;
            } else if (t.type === 'variable' && s.cmd && !t.text.startsWith('$')) {
                s.assign = 'name';
            } else if (s.assign === 'name') {
                s.assign = t.text === '=' ? 'value' : '';
            } else if (t.type === 'keyword') {
                s.cmd = BASH_FLOW.test(t.text);
            } else if (t.type === 'operator') {
                if (/[;|&]/.test(t.text)) s.cmd = true;
                else if (!t.text.startsWith('\\')) s.cmd = false;
            } else if (t.type !== 'comment') {
                s.cmd = false;
            }
        }
    }
};

function scan(src, lang, out = []) {
    const state = lang.init?.() ?? {};
    let prev = null;
    let pos = 0;
    const push = (type, text) => {
        const last = out[out.length - 1];
        if (type === 'plain' && last?.type === 'plain') last.text += text;
        else out.push({ type, text });
    };
    while (pos < src.length) {
        let hit = null;
        for (const rule of lang.rules) {
            if (rule.when && !rule.when(state, prev, src, pos)) continue;
            rule.re.lastIndex = pos;
            const m = rule.re.exec(src);
            if (m?.[0]) {
                hit = { rule, text: m[0] };
                break;
            }
        }
        if (!hit) {
            push('plain', src[pos]);
            pos++;
            continue;
        }
        const end = pos + hit.text.length;
        const type = hit.rule.t === 'word' ? lang.classify(hit.text, { prev, state, src, end }) : hit.rule.t;
        const tok = { type, text: hit.text };
        push(type, hit.text);
        lang.after?.(tok, state);
        if (type !== 'plain' && type !== 'comment') prev = tok;
        pos = end;
    }
    return out;
}

const TAG_OPEN = /<(\/?)([A-Za-z][\w:.-]*)/y;
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/y;
const HTML_DOCTYPE = /<![^>]*>?/y;
const HTML_ENTITY = /&[#\w]+;?/y;
const HTML_TEXT = /[^<&]+|[<&]/y;
const ATTR_NAME = /[^\s=/>"']+/y;
const ATTR_VALUE = /"[^"]*"?|'[^']*'?|[^\s>"']+/y;

const WS_RUN = /\s+/y;
const JSON_SCRIPT = /type\s*=\s*["']?(?:application\/(?:ld\+)?json|importmap)/i;

function match(re, src, pos) {
    re.lastIndex = pos;
    return re.exec(src);
}

const sticky = (re, src, pos) => match(re, src, pos)?.[0] ?? null;

// Scans one tag starting at "<"; script and style bodies are highlighted as JS, JSON or CSS.
function scanTag(src, start, out) {
    const [full, slash, name] = match(TAG_OPEN, src, start);
    out.push({ type: 'punct', text: `<${slash}` }, { type: 'tag', text: name });
    let pos = start + full.length;
    const bodyStart = pos;
    let selfClosed = false;
    while (pos < src.length) {
        const c = src[pos];
        let m;
        if (c === '>' || (c === '/' && src[pos + 1] === '>')) {
            selfClosed = c === '/';
            const text = selfClosed ? '/>' : '>';
            out.push({ type: 'punct', text });
            pos += text.length;
            break;
        }
        if (c === '=') {
            out.push({ type: 'operator', text: '=' });
            pos++;
            if ((m = sticky(WS_RUN, src, pos))) {
                out.push({ type: 'plain', text: m });
                pos += m.length;
            }
            if ((m = sticky(ATTR_VALUE, src, pos))) {
                out.push({ type: 'string', text: m });
                pos += m.length;
            }
            continue;
        }
        if ((m = sticky(WS_RUN, src, pos))) out.push({ type: 'plain', text: m });
        else if ((m = sticky(ATTR_NAME, src, pos))) out.push({ type: 'attr', text: m });
        else {
            m = c;
            out.push({ type: 'plain', text: c });
        }
        pos += m.length;
    }
    if (slash || selfClosed || !/^(?:script|style)$/i.test(name)) return pos;

    const close = src.slice(pos).search(new RegExp(`</${name}`, 'i'));
    const body = close === -1 ? src.slice(pos) : src.slice(pos, pos + close);
    const isStyle = name.toLowerCase() === 'style';
    const isJson = JSON_SCRIPT.test(src.slice(bodyStart, pos));
    scan(body, isStyle ? LANGS.css : isJson ? LANGS.json : LANGS.javascript, out);
    return pos + body.length;
}

function scanHtml(src) {
    const out = [];
    let pos = 0;
    while (pos < src.length) {
        const ch = src[pos];
        let m = null;
        let type = 'plain';
        if (ch === '<' && (m = sticky(HTML_COMMENT, src, pos))) type = 'comment';
        else if (ch === '<' && src[pos + 1] === '!' && (m = sticky(HTML_DOCTYPE, src, pos))) type = 'meta';
        else if (ch === '<' && match(TAG_OPEN, src, pos)) {
            pos = scanTag(src, pos, out);
            continue;
        } else if (ch === '&' && (m = sticky(HTML_ENTITY, src, pos))) type = 'builtin';
        else m = sticky(HTML_TEXT, src, pos);
        out.push({ type, text: m });
        pos += m.length;
    }
    return out;
}

export function tokenize(code, language) {
    let flat;
    if (language === 'html') flat = scanHtml(code);
    else if (LANGS[language]) flat = scan(code, LANGS[language]);
    else flat = [{ type: 'plain', text: code }];

    const lines = [[]];
    for (const { type, text } of flat) {
        text.split('\n').forEach((part, i) => {
            if (i) lines.push([]);
            if (part) lines[lines.length - 1].push({ type, text: part });
        });
    }
    for (const line of lines) {
        while (line.length && !line[line.length - 1].text.trim()) line.pop();
        const last = line[line.length - 1];
        if (last) last.text = last.text.trimEnd();
    }
    return lines;
}
