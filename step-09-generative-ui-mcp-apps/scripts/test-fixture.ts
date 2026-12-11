import { createHash, randomUUID } from 'node:crypto';
import { withDatabase } from '../src/database.ts';
import { migrate } from './migrate.ts';
import { seedCompany } from './seed.ts';

// Only use against a test-only Postgres cluster with role/database creation.
// The fixture owns a random database and owner role; no shared data is changed.
//
// The connector role belongs to the whole cluster (as roles belong to a whole
// Neon branch), and several fixtures can exist at once: the shared-tier and
// enterprise-tier databases of the tenancy suite, and test files that run in
// parallel. So every fixture in a run gives the connector the same local-only
// password (derived from the admin URL, never written in code), and setup is
// serialized with an advisory lock so two migrations never race to create it.
export async function createFixture(admin:string,sql?:string[]) {
  const suffix=randomUUID().replaceAll('-','');
  const name=`step09_test_${suffix}`, owner=`step09_owner_${suffix}`;
  const password=randomUUID().replaceAll('-','');
  const connectorPassword=createHash('sha256').update(`step09-connector:${admin}`).digest('hex').slice(0,32);
  const ownerUrl=new URL(admin); ownerUrl.pathname=`/${name}`; ownerUrl.username=owner; ownerUrl.password=password;
  const connectorUrl=new URL(ownerUrl); connectorUrl.username='stockroom_step09_connector'; connectorUrl.password=connectorPassword;
  const cleanup=async()=>withDatabase(admin,async c=>{
    await c.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await c.query(`DROP ROLE IF EXISTS "${owner}"`);
  });
  try {
    await withDatabase(admin,async lock=>{
      // Advisory locks are per database: every fixture's admin session joins
      // the same admin database, so this one lock serializes them all.
      await lock.query("SELECT pg_advisory_lock(hashtext('step09-test-fixture'))");
      try {
        await withDatabase(admin,async c=>{
          await c.query(`CREATE ROLE "${owner}" LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS PASSWORD '${password}'`);
          await c.query(`CREATE DATABASE "${name}" OWNER "${owner}"`);
        });
        // pgvector is created by the admin (a superuser on a test cluster), as
        // Neon's owner role would; migration 010's CREATE EXTENSION is then a no-op.
        const vectorDb=new URL(admin); vectorDb.pathname=`/${name}`;
        await withDatabase(vectorDb.href,c=>c.query('CREATE EXTENSION IF NOT EXISTS vector'));
        await withDatabase(ownerUrl.href,async c=>{
          if(sql) { for(const statement of sql) await c.query(statement); }
          else await migrate(c);
        });
        // Password is local-test-only, assigned after SQL creates the limited role.
        await withDatabase(admin,c=>c.query(`ALTER ROLE stockroom_step09_connector PASSWORD '${connectorPassword}'`));
      } finally {
        await lock.query("SELECT pg_advisory_unlock(hashtext('step09-test-fixture'))");
      }
    });
    return {owner:ownerUrl.href,connector:connectorUrl.href,cleanup,
      seed:(org:string)=>withDatabase(ownerUrl.href,c=>seedCompany(c,org))};
  } catch(error) { await cleanup(); throw error; }
}
