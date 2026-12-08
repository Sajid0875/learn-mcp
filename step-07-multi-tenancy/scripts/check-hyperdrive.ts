import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
const config=JSON.parse(await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const id:string=config.hyperdrive[0].id;
if(/^0+$/.test(id)) throw new Error('Replace the Hyperdrive placeholder ID after provisioning this step.');
try {
  // Capture output: a config can contain origin details that should not be logged.
  const raw=execFileSync('wrangler',['hyperdrive','get',id],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const remote=JSON.parse(raw.slice(raw.indexOf('{')));
  if(remote.caching?.disabled!==true||remote.origin?.user!=='stockroom_step07_connector')
    throw new Error('Unsafe Hyperdrive configuration');
  console.log('Hyperdrive uses the connector role and query caching is disabled.');
} catch { console.error('Hyperdrive check failed. Verify login, binding ID, connector user and caching.disabled=true.'); process.exitCode=1; }
