import { randomUUID } from 'node:crypto';
import { withDatabase } from '../src/database.ts';
import { migrate } from './migrate.ts';
import { seedCompany } from './seed.ts';

// Only use against a test-only Postgres cluster with role/database creation.
// The fixture owns a random database and owner role; no shared data is changed.
export async function createFixture(admin:string,sql?:string[]) {
  const suffix=randomUUID().replaceAll('-','');
  const name=`step06_test_${suffix}`, owner=`step06_owner_${suffix}`;
  const password=randomUUID().replaceAll('-','');
  const ownerUrl=new URL(admin); ownerUrl.pathname=`/${name}`; ownerUrl.username=owner; ownerUrl.password=password;
  const connectorUrl=new URL(ownerUrl); connectorUrl.username='stockroom_step06_connector';
  const cleanup=async()=>withDatabase(admin,async c=>{
    await c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await c.query(`DROP ROLE IF EXISTS "${owner}"`);
  });
  try {
    await withDatabase(admin,async c=>{
      await c.query(`CREATE ROLE "${owner}" LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS PASSWORD '${password}'`);
      await c.query(`CREATE DATABASE "${name}" OWNER "${owner}"`);
    });
    await withDatabase(ownerUrl.href,async c=>{
      if(sql) { for(const statement of sql) await c.query(statement); }
      else await migrate(c);
    });
    // Password is local-test-only, assigned after SQL creates the limited role.
    await withDatabase(admin,c=>c.query(`ALTER ROLE stockroom_step06_connector PASSWORD '${password}'`));
    return {owner:ownerUrl.href,connector:connectorUrl.href,cleanup,
      seed:(org:string)=>withDatabase(ownerUrl.href,c=>seedCompany(c,org))};
  } catch(error) { await cleanup(); throw error; }
}
