import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const manifest = readJson('manifest.json');
const jsonPaths = manifest.files.filter(file => file.path.endsWith('.json')).map(file => file.path);
const documents = jsonPaths.map(file => [file, readJson(file)]);
const allIds = new Map();

for (const [file, document] of documents) collectIds(document, file);

const training = readJsonLines('training/intents.jsonl');
const evaluation = readJsonLines('evaluation/questions.jsonl');
for (const record of [...training, ...evaluation]) registerId(record.id, record.sourceFile);

for (const record of training) validateRefs(record.targetRefs, record.sourceFile);
for (const record of evaluation) validateRefs(record.expectedRefs, record.sourceFile);
for (const [file, document] of documents) walkRefs(document, file);

const counts = {
  experience: readJson('experience.json').records.length,
  education: readJson('education.json').records.length,
  projects: readJson('projects.json').projects.length,
  skills: readJson('skills.json').skills.length,
  recognitions: readJson('credentials.json').recognitions.length,
  credentials: readJson('credentials.json').credentials.length,
  faq: readJson('faq.json').entries.length,
  training: training.length,
  evaluation: evaluation.length
};

const expected = { experience: 2, education: 4, projects: 6, skills: 37, recognitions: 3, credentials: 7 };
for (const [name, count] of Object.entries(expected)) {
  if (counts[name] !== count) fail(`${name} count is ${counts[name]}, expected ${count}`);
}

console.log('Chatbot data is valid.');
console.log(JSON.stringify(counts, null, 2));

function readJson(relativePath) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
  } catch (error) {
    fail(`${relativePath}: ${error.message}`);
  }
}

function readJsonLines(relativePath) {
  const sourceFile = relativePath;
  return fs.readFileSync(path.join(root, relativePath), 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line, index) => {
      try {
        return { ...JSON.parse(line), sourceFile: `${relativePath}:${index + 1}` };
      } catch (error) {
        fail(`${relativePath}:${index + 1}: ${error.message}`);
      }
    });
}

function collectIds(value, file) {
  if (Array.isArray(value)) {
    value.forEach(item => collectIds(item, file));
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (typeof value.id === 'string') registerId(value.id, file);
  Object.values(value).forEach(child => collectIds(child, file));
}

function registerId(id, file) {
  if (!/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(id)) fail(`${file}: invalid id ${id}`);
  if (allIds.has(id)) fail(`${file}: duplicate id ${id}; first declared in ${allIds.get(id)}`);
  allIds.set(id, file);
}

function walkRefs(value, file) {
  if (Array.isArray(value)) {
    value.forEach(item => walkRefs(item, file));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key.endsWith('Refs') && Array.isArray(child)) validateRefs(child, file);
    else if (key.endsWith('Ref') && typeof child === 'string') validateRefs([child], file);
    walkRefs(child, file);
  }
}

function validateRefs(refs = [], file) {
  for (const ref of refs) {
    if (!allIds.has(ref)) fail(`${file}: unresolved reference ${ref}`);
  }
}

function fail(message) {
  console.error(`Chatbot data validation failed: ${message}`);
  process.exit(1);
}
