import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// Amplify reads migrations before running the build. Stage a clean source tree
// outside the checkout so local secrets and stale build files cannot be uploaded.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
if (execFileSync('git', ['branch','--show-current'], {encoding:'utf8'}).trim() !== 'aws-amplify') throw Error('Expected aws-amplify');
const destination = mkdtempSync(join(tmpdir(), 'matchply-aws-preview-'));
const paths = ['.amplifyignore','amplify.jsonc','next.config.js','package.json','package-lock.json','next-env.d.ts',
  'src','public','scripts/build-workers.mjs','tsconfig.json','drizzle','drizzle.config.ts',
  ...readdirSync('.').filter(file=>/^(tailwind\.config\.|postcss\.config\.|\.eslintrc)/.test(file))];
const archive = execFileSync('git',['archive','HEAD',...paths],{maxBuffer:128*1024*1024});
execFileSync('tar',['-xf','-','-C',destination],{input:archive});
if (process.argv.includes('--public-web')) {
  const file = join(destination, 'amplify.jsonc');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  config.name = 'matchply';
  config.deploy.build = 'npm run build:amplify';
  delete config.backend;
  writeFileSync(file, JSON.stringify(config, null, 2));
  console.log(destination);
  process.exit(0);
}
const journal = JSON.parse(readFileSync(join(destination,'drizzle/meta/_journal.json'),'utf8'));
const migrations = join(destination,'migrations');
mkdirSync(migrations);
for (const {idx,tag} of journal.entries) {
  // Stable, ordered timestamps independent of local clock and Drizzle edits.
  const stamp = new Date(Date.UTC(2026,11,29,0,0,idx < 48 ? idx : idx + 1)).toISOString().replace(/\D/g,'').slice(0,14);
  const sql = readFileSync(join(destination,'drizzle',tag+'.sql'),'utf8');
  writeFileSync(join(migrations,stamp+'_'+tag+'.sql'),sql);
}
writeFileSync(join(migrations,'20261229000048_restrict_data_api.sql'),`
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
`);
console.log(destination);
