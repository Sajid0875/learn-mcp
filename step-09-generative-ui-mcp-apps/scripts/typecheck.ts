import { spawnSync } from 'node:child_process';
const env={...process.env,
  CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SHARED:'postgresql://typegen:typegen@127.0.0.1:1/typegen',
  CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_ENTERPRISE:'postgresql://typegen:typegen@127.0.0.1:1/typegen'};
// Type generation needs a syntactically valid local binding, never a real DB.
for(const command of ['wrangler','tsc']) {
  const run=spawnSync(command,command==='wrangler'?['types']:[],{stdio:'inherit',env,shell:process.platform==='win32'});
  if(run.error||run.status!==0) process.exit(run.status??1);
}
