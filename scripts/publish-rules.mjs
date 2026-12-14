// npm run rules: compiles firestore.rules and makes it the live Firestore rules of the Firebase project,
// using the Google account gcloud is signed in to (it must own the project). Prints compile errors instead.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PROJECT = 'playlist-hub-cbb15';
const token = execSync('gcloud auth print-access-token', { encoding: 'utf8', shell: true }).trim();
const H = { authorization: `Bearer ${token}`, 'x-goog-user-project': PROJECT, 'content-type': 'application/json' };
const API = `https://firebaserules.googleapis.com/v1/projects/${PROJECT}`;
const source = { files: [{ name: 'firestore.rules', content: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') }] };

const test = await (await fetch(`${API}:test`, { method: 'POST', headers: H, body: JSON.stringify({ source }) })).json();
const errors = (test.issues || []).filter((i) => i.severity === 'ERROR');
if (errors.length) {
  for (const i of errors) console.error(`line ${i.sourcePosition.line}:${i.sourcePosition.column} ${i.description}`);
  console.error('(Words such as key and service are reserved: write d[\'key\'], not d.key.)');
  process.exit(1);
}
const rs = await (await fetch(`${API}/rulesets`, { method: 'POST', headers: H, body: JSON.stringify({ source }) })).json();
if (!rs.name) { console.error(rs); process.exit(1); }
const rel = await (await fetch(`${API}/releases/cloud.firestore`, { method: 'PATCH', headers: H,
  body: JSON.stringify({ release: { name: `projects/${PROJECT}/releases/cloud.firestore`, rulesetName: rs.name } }) })).json();
console.log(rel.rulesetName === rs.name ? `Published ${rs.name}` : rel);
