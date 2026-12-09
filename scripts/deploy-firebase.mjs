import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const project = 'tasksapp-c603f'
const cli = 'npx --yes firebase-tools@15'
const run = (cmd, opts = {}) => execSync(cmd, { cwd: root, stdio: 'inherit', shell: true, ...opts })

const raw = execSync(`${cli} firestore:databases:get "(default)" --project ${project} --json`, { cwd: root, shell: true, encoding: 'utf8' })
const location = JSON.parse(raw.slice(raw.indexOf('{'))).result?.locationId
if (!location) throw new Error('Nie udało się odczytać lokalizacji bazy Firestore')
const region = { nam5: 'us-central1', eur3: 'europe-west1' }[location] || location
console.log(`Firestore: ${location}, funkcja: ${region}`)

writeFileSync(new URL('../functions/.env', import.meta.url), `REGION=${region}\n`)
run('npm install', { cwd: new URL('../functions', import.meta.url) })
run(`${cli} deploy --only functions,firestore:rules --project ${project} --force`)
