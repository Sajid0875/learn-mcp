import { withDatabase } from "../src/database.ts";
import { migrate } from "./migrate.ts";

const urls = [process.env.DATABASE_URL_SHARED, process.env.DATABASE_URL_ENTERPRISE];
if (urls.some((url) => !url)) throw new Error("Set DATABASE_URL_SHARED and DATABASE_URL_ENTERPRISE to owner migration URLs.");

for (const url of urls as string[]) {
  await withDatabase(url, migrate);
}
console.log("Sales migrations applied and verified for shared and enterprise databases.");
