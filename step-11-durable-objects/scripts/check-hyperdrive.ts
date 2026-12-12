import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';

// Checks every Hyperdrive binding (shared and enterprise): each must use the
// limited step 11 connector role and have query caching disabled, because a cache
// keyed only on SQL text cannot see the company set inside the transaction.
const config=JSON.parse(await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const bindings:{binding:string;id:string}[]=config.hyperdrive;
for(const {binding,id} of bindings) {
  if(!/^[0-9a-f]{32}$/.test(id)||/^0+$/.test(id)) {
    console.error(`${binding}: replace the placeholder ID after provisioning this step.`); process.exitCode=1; continue;
  }
  try {
    // Capture output: a config can contain origin details that should not be logged.
    const raw=execFileSync('wrangler',['hyperdrive','get',id],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const remote=JSON.parse(raw.slice(raw.indexOf('{')));
    if(remote.caching?.disabled!==true||remote.origin?.user!=='stockroom_step11_connector') throw new Error('unsafe');
    console.log(`${binding}: uses the connector role and query caching is disabled.`);
  } catch { console.error(`${binding}: check failed. Verify login, binding ID, connector user and caching.disabled=true.`); process.exitCode=1; }
}
