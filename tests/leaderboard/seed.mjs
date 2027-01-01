// Adds or removes the leaderboard TEST records (records.json) in Firestore with the Admin SDK.
//
//   node seed.mjs                      dry run: checks every record and prints what would be written
//   node seed.mjs --apply              writes the records (create-only: an existing doc is never overwritten)
//   node seed.mjs --cleanup            dry run: lists the test records that would be removed
//   node seed.mjs --cleanup --apply    removes them
//
// Needs a service-account key OUTSIDE this repo: set GOOGLE_APPLICATION_CREDENTIALS to its path
// (Firebase console -> Project settings -> Service accounts -> Generate new private key).
// Only documents that carry all three test markers are ever written or deleted:
//   doc id starts with 'test-', userId starts with 'test-seed-', gameVersion is 'test-seed'.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const cleanup = args.has('--cleanup');
const KNOWN = new Set([...args].filter(a => !['--apply', '--cleanup'].includes(a)));
if (KNOWN.size) {
    console.error(`Unknown option(s): ${[...KNOWN].join(' ')}`);
    process.exit(1);
}

const { records, meta } = JSON.parse(readFileSync(path.join(HERE, 'records.json'), 'utf8'));
const { gameVersion: MARKER, userIdPrefix, docIdPrefix } = meta.marker;
const isTestDoc = (id, data) => id.startsWith(docIdPrefix) && String(data.userId ?? '').startsWith(userIdPrefix) && data.gameVersion === MARKER;

for (const r of records) {
    if (!isTestDoc(r.id, r.data)) {
        console.error(`Refusing to run: ${r.game}/${r.id} is missing a test marker.`);
        process.exit(1);
    }
}
const games = [...new Set(records.map(r => r.game))];

function summary(list) {
    const per = {};
    for (const r of list) per[r.game] = (per[r.game] ?? 0) + 1;
    return Object.entries(per).map(([g, n]) => `  ${g.padEnd(16)} ${n}`).join('\n');
}

async function connect() {
    const key = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (!key) throw new Error('Set GOOGLE_APPLICATION_CREDENTIALS to the path of your service-account key.');
    const rel = path.relative(REPO, path.resolve(key));
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('Keep the service-account key outside this repository so it can never be committed.');
    const projectId = /projectId:\s*["']([^"']+)["']/.exec(readFileSync(path.join(REPO, 'firebase-config.js'), 'utf8'))?.[1];
    if (!projectId) throw new Error('Could not read projectId from firebase-config.js');
    const { initializeApp, applicationDefault } = await import('firebase-admin/app');
    const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
    initializeApp({ credential: applicationDefault(), projectId });
    console.log(`Connected to project ${projectId}`);
    return { db: getFirestore(), Timestamp };
}

const scores = (db, game) => db.collection('leaderboards').doc(game).collection('scores');
const ALREADY_EXISTS = 6;

async function seed() {
    console.log(`${records.length} test records for ${games.length} games${apply ? '' : ' (dry run, nothing is written)'}:\n${summary(records)}`);
    if (!apply) return console.log('\nRe-run with --apply to write them.');
    const { db, Timestamp } = await connect();
    const writer = db.bulkWriter();
    writer.onWriteError(err => err.code !== ALREADY_EXISTS && err.failedAttempts < 5);
    let created = 0, skipped = 0, failed = 0;
    await Promise.all(records.map(r =>
        writer.create(scores(db, r.game).doc(r.id), { ...r.data, timestamp: Timestamp.fromDate(new Date(r.data.timestamp)) })
            .then(() => { created++; }, err => {
                if (err.code === ALREADY_EXISTS) skipped++;
                else { failed++; console.error(`${r.game}/${r.id}: ${err.message}`); }
            })));
    await writer.close();
    console.log(`Created ${created}, already existed (left untouched) ${skipped}, failed ${failed}.`);
    if (failed) process.exitCode = 1;
}

async function remove() {
    if (!apply) {
        console.log(`Dry run. With --apply this deletes the test records (doc id test-*, userId test-seed-*, gameVersion ${MARKER}) in:\n${summary(records)}`);
        return console.log('\nRe-run with --cleanup --apply to delete them. Real player records are never matched.');
    }
    const { db } = await connect();
    const writer = db.bulkWriter();
    let removed = 0;
    for (const game of games) {
        const snap = await scores(db, game).where('gameVersion', '==', MARKER).get();
        for (const doc of snap.docs) {
            if (!isTestDoc(doc.id, doc.data())) continue;
            writer.delete(doc.ref);
            removed++;
        }
    }
    await writer.close();
    console.log(`Deleted ${removed} test records.`);
}

await (cleanup ? remove() : seed());
