import {OAuth2Client} from "google-auth-library";
import pg from "pg";
import {RequestError} from "./services.mjs";
import {stages} from "./jobs.js";

let pool;
const client = new OAuth2Client();
export async function sync({credential, jobs, version}) {
  const audience = process.env.GOOGLE_CLIENT_ID;
  const configured = audience && process.env.DATABASE_URL;
  if (!credential) return {clientId: configured ? audience : null};
  if (!configured) throw new RequestError("Sync unavailable",503);
  let user;
  try {
    const ticket = await client.verifyIdToken({idToken: credential, audience});
    user = ticket.getPayload().sub;
  } catch {}
  if (!user) throw new RequestError("Sign in again",401);
  pool ??= new pg.Pool({connectionString:process.env.DATABASE_URL, max:2,connectionTimeoutMillis:5000});
  return snapshot(pool,user,jobs,version);
}

export async function snapshot(db,user,jobs,version) {
  await db.query("CREATE TABLE IF NOT EXISTS pipeline (owner text PRIMARY KEY, version int NOT NULL, jobs jsonb NOT NULL)");
  if (jobs === undefined) {
    const result = await db.query("SELECT version,jobs FROM pipeline WHERE owner=$1",[user]);
    return result.rows[0] || {version:0,jobs:[]};
  }
  if (!Number.isSafeInteger(version) || version<0 || !Array.isArray(jobs) || jobs.length>500)
    throw new RequestError("Invalid snapshot");
  const clean = jobs.map(j=>{
    if (!j || !stages.includes(j.stage) || ![j.title,j.company].every(v=>typeof v==="string" && v.trim().length && v.length<=160))
      throw new RequestError("Invalid listing");
    return {title:j.title,company:j.company,stage:j.stage};
  });
  const result = await db.query(version===0 ?
    "INSERT INTO pipeline VALUES ($1,1,$2) ON CONFLICT DO NOTHING RETURNING version" :
    "UPDATE pipeline SET jobs=$2,version=version+1 WHERE owner=$1 AND version=$3 RETURNING version",
    [user,JSON.stringify(clean),...(version?[version]:[])]);
  if (!result.rowCount) throw new RequestError("Newer snapshot exists. Sign in again to review.",409);
  return result.rows[0];
}
