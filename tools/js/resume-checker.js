import {
    initPage, setStatus, setProgress, setupDropzone, errorMessage, formatBytes
} from './common.js';
import { createEmbedder, readDocument } from './ai-client.js';
import {
    analyzeResume, analyzeJob, compareKeywords, compareSemantic, buildReport, SAMPLES
} from './resume-analysis.js';

initPage();

const $ = id => document.getElementById(id);

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MIN_RESUME_WORDS = 30;
const MIN_JOB_WORDS = 20;
const MAX_KEYWORD_ROWS = 40;

const LEVEL_TEXT = { required: 'Required', standard: 'Mentioned', preferred: 'Nice to have' };
const STATUS_TEXT = { pass: 'Good', warn: 'Could be better', fail: 'Needs work' };

const els = {
    drop: $('drop'),
    fileInfo: $('fileInfo'),
    resume: $('resumeText'),
    job: $('jobText'),
    semantic: $('useSemantic'),
    run: $('run'),
    status: $('status'),
    progress: $('progress'),
    results: $('results')
};

let resumePages = null;
let busy = false;

const embedder = createEmbedder({ status: els.status, progress: els.progress });

const countWords = text => (text.match(/\S+/g) ?? []).length;
const clip = (text, limit) => (text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text);

function node(tag, text = '', className = '') {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
}

function fillTable(table, rows) {
    const body = table.tBodies[0];
    body.replaceChildren();
    for (const cells of rows) {
        const row = document.createElement('tr');
        for (const cell of cells) {
            const td = document.createElement('td');
            if (cell instanceof Node) td.append(cell);
            else td.textContent = cell;
            row.append(td);
        }
        body.append(row);
    }
}

function verdictFor(total, hasJob) {
    if (!hasJob) return total >= 80 ? 'A well-structured resume' : total >= 60 ? 'A solid base with room to improve' : 'The structure needs work';
    return total >= 80 ? 'Strong match' : total >= 60 ? 'Good match with room to improve' : total >= 40 ? 'Partial match' : 'Weak match';
}

function renderParts(report) {
    fillTable($('partsTable'), report.parts.map(part => [
        part.label,
        part.score == null ? 'Not scored' : `${part.score}/100`,
        part.score == null ? '-' : `${Math.round(part.weight)}%`,
        part.score == null ? '-' : String(part.points)
    ]));
}

function renderFixes(report) {
    const list = $('fixes');
    list.replaceChildren();
    if (!report.fixes.length) {
        list.append(node('li', 'Nothing significant to fix. Re-read the structure checks below for small improvements.'));
        return;
    }
    for (const fix of report.fixes) {
        const item = document.createElement('li');
        item.append(node('strong', fix.title));
        if (fix.detail) item.append(node('div', fix.detail, 't-hint'));
        item.append(node('div', `Could add about ${fix.impact} point${fix.impact === 1 ? '' : 's'}.`, 't-hint'));
        list.append(item);
    }
}

function renderKeywords(keywords) {
    const card = $('keywordCard');
    card.hidden = !keywords?.available;
    if (!keywords?.available) return;
    const skillText = keywords.skillRows.length
        ? `${keywords.matched} of ${keywords.skillRows.length} skills found, ${keywords.missing} missing${keywords.listedOnly ? `, ${keywords.listedOnly} only listed in a skills section` : ''}.`
        : 'No known skills were recognised in the job description, so wording from the posting was compared instead.';
    $('keywordSummary').textContent = skillText;
    const rows = [
        ...keywords.skillRows.map(row => [
            row.name,
            LEVEL_TEXT[row.level] ?? row.level,
            node('span', row.found ? (row.evidence ? 'Yes' : 'Listed only') : 'Missing', row.found ? (row.evidence ? 't-pass' : 't-warn') : 't-fail')
        ]),
        ...keywords.termRows.map(row => [
            `“${row.term}”`,
            `Repeated ${row.count} times in the posting`,
            node('span', row.found ? 'Yes' : 'Missing', row.found ? 't-pass' : 't-fail')
        ])
    ].slice(0, MAX_KEYWORD_ROWS);
    fillTable($('keywordTable'), rows);
}

function renderSemantic(semantic) {
    const card = $('semanticCard');
    card.hidden = !semantic;
    if (!semantic) return;
    $('semanticSummary').textContent = `${semantic.strong} clearly covered, ${semantic.partial} partly covered, ${semantic.none} without a clear match.`;
    fillTable($('semanticTable'), semantic.rows.map(row => [
        clip(row.requirement, 160),
        row.best ? clip(row.best.unit.text, 160) : '-',
        node('span', `${row.label} (${row.similarity.toFixed(2)})`, row.label === 'Strong' ? 't-pass' : row.label === 'Partial' ? 't-warn' : 't-fail')
    ]));
}

function renderChecks(resume) {
    fillTable($('checksTable'), resume.checks.map(item => [
        node('span', `${item.label}: ${STATUS_TEXT[item.status]}`, `t-${item.status}`),
        `${item.points}/${item.max}`,
        item.detail
    ]));
    const list = $('weakList');
    list.replaceChildren();
    for (const bullet of resume.weakBullets) {
        const reasons = [
            bullet.verb === 'weak' ? 'starts with a weak phrase' : bullet.verb === 'other' ? 'does not start with a strong action verb' : '',
            bullet.quantified ? '' : 'has no number or result',
            bullet.long ? 'is long' : ''
        ].filter(Boolean);
        const item = document.createElement('li');
        item.append(node('span', `“${clip(bullet.text, 160)}”`), node('div', `This bullet ${reasons.join(', ')}.`, 't-hint'));
        list.append(item);
    }
    $('weakBullets').hidden = !resume.weakBullets.length;
}

function render({ resume, job, keywords, semantic, report, note }) {
    els.results.hidden = false;
    $('resultsHeading').textContent = report.jobTitle ? `Your result for “${clip(report.jobTitle, 80)}”` : 'Your result';
    $('total').textContent = String(report.total);
    $('meter').style.width = `${report.total}%`;
    $('verdict').firstElementChild.textContent = verdictFor(report.total, Boolean(job));
    const renorm = $('renormNote');
    const parts = [];
    if (report.renormalized) {
        parts.push(job
            ? 'Some parts could not be scored, so the weights of the other parts were scaled up to total 100.'
            : 'Without a job description only the resume structure is scored. Add one to see how well you match a role.');
    }
    if (note) parts.push(note);
    renorm.textContent = parts.join(' ');
    renorm.hidden = !parts.length;
    renderParts(report);
    renderFixes(report);
    renderKeywords(keywords);
    renderSemantic(semantic);
    renderChecks(resume);
    els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function compareMeaning(resume, job) {
    if (!els.semantic.checked || !job || !job.requirements.length || !resume.units.length) return { semantic: null, note: '' };
    try {
        await embedder.load();
        const progress = label => (done, total) => {
            setStatus(els.status, `${label}: ${done} of ${total}…`);
            setProgress(els.progress, total ? done / total : null);
        };
        const requirementVectors = await embedder.embed(job.requirements.map(item => item.text), progress('Reading the job requirements'));
        const unitVectors = await embedder.embed(resume.units.map(item => item.text), progress('Reading your resume'));
        return { semantic: compareSemantic(job.requirements, resume.units, requirementVectors, unitVectors), note: '' };
    } catch (error) {
        return { semantic: null, note: `The meaning match was skipped because the AI model could not run (${errorMessage(error)}). Keyword and structure scores are still shown.` };
    }
}

async function run() {
    if (busy) return;
    const resumeText = els.resume.value.trim();
    const jobText = els.job.value.trim();
    if (countWords(resumeText) < MIN_RESUME_WORDS) {
        setStatus(els.status, `Add your resume first (at least ${MIN_RESUME_WORDS} words).`, 'error');
        els.resume.focus();
        return;
    }
    if (jobText && countWords(jobText) < MIN_JOB_WORDS) {
        setStatus(els.status, `The job description is too short (at least ${MIN_JOB_WORDS} words), or clear it to score the resume on its own.`, 'error');
        els.job.focus();
        return;
    }
    busy = true;
    els.run.disabled = true;
    try {
        setStatus(els.status, 'Analysing…');
        const resume = analyzeResume(resumeText, { pages: resumePages });
        const job = jobText ? analyzeJob(jobText) : null;
        const keywords = job ? compareKeywords(resume, job) : null;
        const { semantic, note } = await compareMeaning(resume, job);
        const report = buildReport({ resume, job, keywords, semantic });
        render({ resume, job, keywords, semantic, report, note });
        setStatus(els.status, `Done. Your score is ${report.total} out of 100.`, 'ok');
    } catch (error) {
        setStatus(els.status, `Something went wrong: ${errorMessage(error)}`, 'error');
    } finally {
        busy = false;
        els.run.disabled = false;
        setProgress(els.progress, null);
    }
}

async function loadFile(file) {
    if (file.size > MAX_FILE_BYTES) {
        setStatus(els.status, `That file is ${formatBytes(file.size)}. Please choose one under ${formatBytes(MAX_FILE_BYTES)}.`, 'error');
        return;
    }
    try {
        setStatus(els.status, 'Reading the file…');
        const parsed = await readDocument(file);
        if (!parsed.text) throw new Error('the file has no text in it. Scanned resumes need the Image to Text (OCR) tool first');
        els.resume.value = parsed.text;
        resumePages = parsed.pages ? parsed.pages.length : null;
        els.fileInfo.textContent = `${file.name} (${formatBytes(file.size)})`;
        setStatus(els.status, 'Resume loaded. Check the extracted text below, then press “Check my resume”.', 'ok');
    } catch (error) {
        setStatus(els.status, `Could not read that file: ${errorMessage(error)}.`, 'error');
    }
}

setupDropzone(els.drop, {
    onFiles: files => loadFile(files[0]),
    onReject: () => setStatus(els.status, 'Please choose a PDF, Word (.docx), TXT or Markdown file.', 'error')
});

els.resume.addEventListener('input', () => { resumePages = null; });
els.run.addEventListener('click', run);

$('sampleResume').addEventListener('click', () => { els.resume.value = SAMPLES.resume; resumePages = null; });
$('sampleJob').addEventListener('click', () => { els.job.value = SAMPLES.jobMatch; });
$('sampleOther').addEventListener('click', () => { els.job.value = SAMPLES.jobOther; });
$('clearResume').addEventListener('click', () => {
    els.resume.value = '';
    resumePages = null;
    els.fileInfo.textContent = 'PDF, Word (.docx), TXT or Markdown. Or paste the text below.';
});
$('clearJob').addEventListener('click', () => { els.job.value = ''; });
