import "server-only";
import {studioConnection,useHostedStudio} from "./studio-snapshot";
import type { Design, Totals } from "../distribution";

import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Transaction, TxCBOR } from "@meshsdk/core-cst";

import type { ChainName, Position, ProjectDescription, SaleTerms, VestingTerms } from "../domain";

let connection: DatabaseSync | undefined;

function db() {
  const hosted=studioConnection();
  if(hosted)return hosted;
  if(useHostedStudio())throw new Error("Missing Studio database scope");
  if (connection) return connection;
  const configured = process.env.NEXUM_DATA_DIR?.trim();
  const directory = configured ? resolve(/* turbopackIgnore: true */ configured) : resolve(process.cwd(), ".nexum");
  mkdirSync(directory, { recursive: true });
  const database = new DatabaseSync(resolve(directory, "nexum.sqlite"));
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 2500;
    CREATE TABLE IF NOT EXISTS challenges (
      id TEXT PRIMARY KEY, address TEXT NOT NULL, network TEXT NOT NULL,
      message TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, address TEXT NOT NULL, network TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, network TEXT NOT NULL, metadata TEXT NOT NULL,
      terms TEXT NOT NULL, vesting TEXT, launch_id TEXT UNIQUE, mint_tx TEXT, vesting_tx TEXT,
      vesting_index INTEGER, published INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL,
      channel TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL, points INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS brand_settings (
      project TEXT NOT NULL REFERENCES projects(id), campaign TEXT NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (project,campaign)
    );
    CREATE TABLE IF NOT EXISTS campaign_sessions (
      project TEXT NOT NULL REFERENCES projects(id), campaign TEXT NOT NULL, visitor TEXT NOT NULL,
      quoted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (project,campaign,visitor)
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY, txhash TEXT UNIQUE NOT NULL, network TEXT NOT NULL, owner TEXT NOT NULL,
      action TEXT NOT NULL, unsigned TEXT NOT NULL, evidence TEXT NOT NULL, expires INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('prepared','submitting','submitted','confirmed','failed'))
    );
    CREATE TABLE IF NOT EXISTS credits (
      network TEXT NOT NULL, txhash TEXT NOT NULL, receipt TEXT NOT NULL, campaign TEXT NOT NULL REFERENCES campaigns(id),
      buyer TEXT NOT NULL, principal TEXT NOT NULL, points INTEGER NOT NULL,
      PRIMARY KEY (network, txhash, receipt)
    );
    CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner, network);
    CREATE INDEX IF NOT EXISTS tx_owner ON transactions(owner, network, status);
    CREATE INDEX IF NOT EXISTS credits_buyer ON credits(buyer);
    CREATE TABLE IF NOT EXISTS positions (
      network TEXT NOT NULL, sale_id TEXT NOT NULL, receipt TEXT NOT NULL, buyer TEXT NOT NULL, snapshot TEXT NOT NULL,
      PRIMARY KEY (network, sale_id, receipt)
    );
    CREATE INDEX IF NOT EXISTS position_buyer ON positions(network, buyer);
  `);
  migrateTransactions(database);
  connection = database;
  return database;
}

const secretHash = (token: string) => createHash("sha256").update(token).digest("hex");
const opaque = () => randomBytes(32).toString("hex");

export interface Session { address: string; network: ChainName }

export function challenge(address: string, network: ChainName, origin: string) {
  const id = opaque();
  const expires = Date.now() + 300_000;
  const message = `NEXUM Studio authentication\nOrigin: ${origin}\nAddress: ${address}\nNetwork: ${network}\nNonce: ${id}\nExpires: ${new Date(expires).toISOString()}`;
  db().prepare("DELETE FROM challenges WHERE expires < ?").run(Date.now());
  db().prepare("INSERT INTO challenges VALUES (?, ?, ?, ?, ?)").run(secretHash(id), address, network, message, expires);
  return { id, message, expires };
}

export function consumeChallenge(id: string) {
  return db().prepare("DELETE FROM challenges WHERE id = ? AND expires >= ? RETURNING address, network, message")
    .get(secretHash(id), Date.now()) as (Session & { message: string }) | undefined;
}

export function openSession(user: Session) {
  const token = opaque();
  db().prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
  db().prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").run(secretHash(token), user.address, user.network, Date.now() + 7_200_000);
  return token;
}

export function readSession(token?: string) {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return;
  return db().prepare("SELECT address, network FROM sessions WHERE token = ? AND expires > ?")
    .get(secretHash(token), Date.now()) as Session | undefined;
}

export function closeSession(token?: string) {
  if (token) db().prepare("DELETE FROM sessions WHERE token = ?").run(secretHash(token));
}

export interface Project {
  id: string;
  owner: string;
  network: ChainName;
  metadata: ProjectDescription;
  terms: SaleTerms;
  vesting: VestingTerms | null;
  launchId: string | null;
  mintTx: string | null;
  vestingTx: string | null;
  vestingIndex: number | null;
  published: boolean;
}

type ProjectRow = Omit<Project, "metadata" | "terms" | "vesting" | "published"> & { metadata: string; terms: string; vesting: string | null; published: number };

const projectsSelect = `SELECT id, owner, network, metadata, terms, vesting, launch_id as launchId,
  mint_tx as mintTx, vesting_tx as vestingTx, vesting_index as vestingIndex, published FROM projects`;

function projectFrom(row: ProjectRow): Project {
  return { ...row, metadata: JSON.parse(row.metadata), terms: JSON.parse(row.terms), vesting: row.vesting ? JSON.parse(row.vesting) : null, published: row.published === 1 };
}

export function readProject(id: string) {
  const row = db().prepare(`${projectsSelect} WHERE id = ?`).get(id) as ProjectRow | undefined;
  return row && projectFrom(row);
}

export function ownedProjects(user: Session) {
  return (db().prepare(`${projectsSelect} WHERE owner = ? AND network = ? ORDER BY updated DESC LIMIT 60`).all(user.address, user.network) as unknown as ProjectRow[]).map(projectFrom);
}

export function publishedProjects(network: ChainName) {
  return (db().prepare(`${projectsSelect} WHERE published = 1 AND network = ? ORDER BY updated DESC LIMIT 30`).all(network) as unknown as ProjectRow[]).map(projectFrom);
}

export function beneficiaryProjects(network: ChainName, address: string) {
  return (db().prepare(`${projectsSelect} WHERE network = ? AND vesting_tx IS NOT NULL AND json_extract(vesting,'$.beneficiary') = ?
    ORDER BY updated DESC LIMIT 30`).all(network, address) as unknown as ProjectRow[]).map(projectFrom);
}

export function projectForLaunch(id: string, published = true) {
  const row = db().prepare(`${projectsSelect} WHERE launch_id = ? ${published ? "AND published = 1" : ""}`).get(id) as ProjectRow | undefined;
  return row && projectFrom(row);
}

export function createProject(user: Session, input: { metadata: ProjectDescription; terms: SaleTerms; vesting?: VestingTerms }) {
  const id = randomUUID();
  db().prepare("INSERT INTO projects (id, owner, network, metadata, terms, vesting, updated) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, user.address, user.network, JSON.stringify(input.metadata), JSON.stringify(input.terms), input.vesting ? JSON.stringify(input.vesting) : null, Date.now());
  return readProject(id)!;
}

export function editMetadata(id: string, metadata: ProjectDescription) {
  db().prepare("UPDATE projects SET metadata = ?, updated = ? WHERE id = ?").run(JSON.stringify(metadata), Date.now(), id);
}

export function linkMint(id: string, launch: string, tx: string) {
  db().prepare("UPDATE projects SET launch_id = ?, mint_tx = ?, updated = ? WHERE id = ? AND mint_tx IS NULL")
    .run(launch, tx, Date.now(), id);
}

export function linkVesting(id: string, tx: string, index: number) {
  db().prepare("UPDATE projects SET vesting_tx = ?, vesting_index = ?, updated = ? WHERE id = ? AND vesting_tx IS NULL")
    .run(tx, index, Date.now(), id);
}

export function publishProject(id: string) {
  db().prepare("UPDATE projects SET published = 1, updated = ? WHERE id = ? AND mint_tx IS NOT NULL")
    .run(Date.now(), id);
}

export interface Campaign { id: string; projectId: string; name: string; channel: string; starts: number; ends: number; points: number }

const campaignsSelect = "SELECT id, project_id as projectId, name, channel, starts, ends, points FROM campaigns";

export function projectCampaigns(id: string) {
  return db().prepare(`${campaignsSelect} WHERE project_id = ? ORDER BY starts DESC LIMIT 100`).all(id) as unknown as Campaign[];
}

export function getCampaign(id: string) {
  return db().prepare(`${campaignsSelect} WHERE id = ?`).get(id) as Campaign | undefined;
}

export function createCampaign(projectId: string, input: Omit<Campaign, "projectId" | "id">) {
  const id = `c-${randomBytes(9).toString("hex")}`;
  db().prepare("INSERT INTO campaigns VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, projectId, input.name, input.channel, input.starts, input.ends, input.points);
  return getCampaign(id)!;
}

export interface IntentEvidence {
  swap?: import("../swap").SwapReview;
  saleId?: string;
  projectId?: string;
  receipt?: string;
  campaign?: string;
  campaignPoints?: number;
  principal?: string;
  lots?: string;
  requiredKeys?: string[];
  output?: { index: number; address: string; unit?: string; quantity?: string; lovelace?: string; datum?: string };
}

export type IntentStatus = "prepared" | "submitting" | "uncertain" | "submitted" | "confirmed" | "rejected" | "expired" | "unknown";
export type Observation = "pending" | "indexed" | "missing" | "unavailable" | "mismatch" | "rolled-back";

export interface Intent {
  id: string;
  hash: string;
  network: ChainName;
  owner: string;
  action: string;
  cbor: string;
  evidence: IntentEvidence;
  expires: number;
  status: IntentStatus;
  ledgerStart: number | null;
  ledgerEnd: number | null;
  signed: string | null;
  submittedAt: number | null;
  acceptedAt: number | null;
  observation: Observation | null;
  observedAt: number | null;
  confirmedSlot: number | null;
}

type IntentRow = Omit<Intent, "evidence"> & { evidence: string };
const intentsSelect = `SELECT id, txhash as hash, network, owner, action, unsigned as cbor, evidence, expires, phase as status,
  ledger_start as ledgerStart, ledger_end as ledgerEnd, signed, submitted_at as submittedAt, accepted_at as acceptedAt, observation, observed_at as observedAt,
  confirmed_slot as confirmedSlot FROM transactions`;

// Extend the alpha.2 table in place. Its original CHECK constraint and rows remain readable.
export function migrateTransactions(database: DatabaseSync) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const columns = new Set(database.prepare("PRAGMA table_info(transactions)").all().map(({ name }) => name));
    for (const definition of ["phase TEXT", "ledger_start INTEGER", "ledger_end INTEGER", "signed TEXT", "submitted_at INTEGER",
      "lease_until INTEGER", "lease_token TEXT", "operation_key TEXT", "observation TEXT", "observed_at INTEGER", "confirmed_slot INTEGER", "accepted_at INTEGER"]) {
      if (!columns.has(definition.split(" ")[0])) database.exec("ALTER TABLE transactions ADD COLUMN " + definition);
    }
    database.exec(`UPDATE transactions SET confirmed_slot = -1 WHERE phase IS NULL AND status = 'confirmed';
      UPDATE transactions SET phase = CASE status
      WHEN 'submitting' THEN 'uncertain' WHEN 'failed' THEN 'unknown' ELSE status END WHERE phase IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS tx_single_project_operation ON transactions(operation_key)
        WHERE operation_key IS NOT NULL AND phase IN ('prepared','submitting','uncertain','submitted','confirmed','unknown');
      CREATE INDEX IF NOT EXISTS tx_operation_lookup ON transactions(action, json_extract(evidence,'$.projectId'));
      CREATE INDEX IF NOT EXISTS tx_receipt_lookup ON transactions(network, json_extract(evidence,'$.saleId'), json_extract(evidence,'$.receipt'));`);
    if (!columns.has("accepted_at")) {
      database.exec("UPDATE transactions SET accepted_at = COALESCE(observed_at, submitted_at, 0) WHERE phase IN ('submitted','confirmed') OR confirmed_slot IS NOT NULL");
      const writeBounds = database.prepare("UPDATE transactions SET ledger_start = COALESCE(ledger_start, ?), ledger_end = COALESCE(ledger_end, ?) WHERE id = ?");
      for (const row of database.prepare("SELECT id, txhash, unsigned FROM transactions WHERE ledger_end IS NULL").iterate()) {
        try {
          const tx = Transaction.fromCbor(TxCBOR(String(row.unsigned)));
          if (tx.getId() === row.txhash) writeBounds.run(tx.body().validityStartInterval() ?? null, tx.body().ttl() ?? null, row.id);
        } catch { /* Keep unreadable or unbounded historical transactions recoverable. */ }
      }
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function intentFrom(row?: IntentRow) {
  return row ? { ...row, evidence: JSON.parse(row.evidence) as IntentEvidence } : undefined;
}

export function saveIntent(input: Pick<Intent, "hash" | "network" | "owner" | "action" | "cbor" | "evidence" | "expires" | "ledgerStart" | "ledgerEnd">) {
  const id = opaque();
  const operation = input.evidence.projectId && ["initialize", "vesting-lock"].includes(input.action)
    ? [input.network, input.evidence.projectId, input.action].join(":") : null;
  db().prepare("DELETE FROM transactions WHERE phase = 'prepared' AND expires < ?").run(Date.now());
  const written = db().prepare(`INSERT INTO transactions (id, txhash, network, owner, action, unsigned, evidence, expires, status, phase, ledger_start, ledger_end, operation_key)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'prepared', 'prepared', ?, ?, ?) ON CONFLICT DO NOTHING`)
    .run(id, input.hash, input.network, input.owner, input.action, input.cbor, JSON.stringify(input.evidence), input.expires, input.ledgerStart, input.ledgerEnd, operation);
  if (written.changes !== 1) return;
  return id;
}

export function intentById(id: string) {
  return intentFrom(db().prepare(`${intentsSelect} WHERE id = ?`).get(id) as IntentRow | undefined);
}

export function intentByHash(hash: string) {
  return intentFrom(db().prepare(`${intentsSelect} WHERE txhash = ?`).get(hash) as IntentRow | undefined);
}

export function discardReview(id: string) {
  db().prepare("DELETE FROM transactions WHERE id = ? AND phase = 'prepared'").run(id);
}

export function pendingProjectIntents(project: string, action: string) {
  return (db().prepare(`${intentsSelect} WHERE json_extract(evidence,'$.projectId') = ? AND action = ?
    AND (phase IN ('submitting','uncertain','submitted','confirmed','unknown') OR (phase = 'prepared' AND expires > ?))
    ORDER BY rowid DESC LIMIT 10`).all(project, action, Date.now()) as unknown as IntentRow[]).map((row) => intentFrom(row)!);
}

export function acquireSubmission(id: string, signed?: string, now = Date.now(), leaseMs = 30_000) {
  const lease = opaque();
  const result = db().prepare(`UPDATE transactions SET phase = 'submitting', signed = COALESCE(signed, ?),
      submitted_at = COALESCE(submitted_at, ?), lease_until = ?, lease_token = ?
    WHERE id = ? AND (lease_until IS NULL OR lease_until <= ?)
      AND ((phase = 'prepared' AND expires > ? AND ? IS NOT NULL)
           OR (phase IN ('submitting','uncertain','submitted','unknown') AND signed IS NOT NULL))
    RETURNING signed`).get(signed ?? null, now, now + leaseMs, lease, id, now, now, signed ?? null) as { signed: string } | undefined;
  return result && { ...result, lease };
}

export function finishSubmission(id: string, lease: string, status: "submitted" | "uncertain" | "rejected") {
  return db().prepare(`UPDATE transactions SET phase = ?, lease_until = NULL, lease_token = NULL,
      signed = CASE WHEN ? = 'rejected' THEN NULL ELSE signed END,
      accepted_at = CASE WHEN ? = 'submitted' THEN COALESCE(accepted_at, ?) ELSE accepted_at END
    WHERE id = ? AND lease_token = ? AND phase = 'submitting'`)
    .run(status, status, status, Date.now(), id, lease).changes === 1;
}

export function recordObservation(intent: Intent, status: IntentStatus, observation: Observation, confirmedSlot?: number, present = false) {
  const now = Date.now();
  return db().prepare(`UPDATE transactions SET phase = ?, observation = ?, observed_at = ?, confirmed_slot = COALESCE(?, confirmed_slot),
    accepted_at = CASE WHEN ? THEN COALESCE(accepted_at, ?) ELSE accepted_at END,
    signed = CASE WHEN ? IN ('expired','rejected') THEN NULL ELSE signed END,
    lease_until = CASE WHEN ? IN ('expired','confirmed','rejected') THEN NULL ELSE lease_until END,
    lease_token = CASE WHEN ? IN ('expired','confirmed','rejected') THEN NULL ELSE lease_token END
    WHERE id = ? AND (phase = ? OR ? = 'confirmed')
      AND (? NOT IN ('expired','rejected') OR ? = 'mismatch' OR accepted_at IS NULL)
      AND (? NOT IN ('expired','rejected') OR lease_until IS NULL OR lease_until <= ?)`)
    .run(status, observation, now, confirmedSlot ?? null, Number(present), now, status, status, status,
      intent.id, intent.status, status, status, observation, status, now).changes === 1;
}

export function commitConfirmation(intent: Intent, slot: number, tip: number, outputIndex: number) {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    if (recordObservation(intent, "confirmed", "indexed", slot, true)) {
      const { projectId, saleId } = intent.evidence;
      if (intent.action === "initialize" && projectId && saleId) linkMint(projectId, saleId, intent.hash);
      if (intent.action === "vesting-lock" && projectId) linkVesting(projectId, intent.hash, outputIndex);
      if (intent.action === "contribute") credit(intent);
      if (intent.ledgerEnd !== null && tip >= intent.ledgerEnd) database.prepare("UPDATE transactions SET signed = NULL WHERE id = ?").run(intent.id);
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function userIntents(address: string, network: ChainName) {
  return (db().prepare(`${intentsSelect} WHERE owner = ? AND network = ? AND phase != 'prepared' ORDER BY rowid DESC LIMIT 100`)
    .all(address, network) as unknown as IntentRow[]).map((row) => intentFrom(row)!);
}

export function contributionIntent(network: ChainName, sale: string, receipt: string) {
  return intentFrom(db().prepare(`${intentsSelect} WHERE network = ? AND action = 'contribute' AND phase != 'prepared'
    AND json_extract(evidence,'$.saleId') = ? AND json_extract(evidence,'$.receipt') = ? ORDER BY rowid DESC LIMIT 1`)
    .get(network, sale, receipt) as IntentRow | undefined);
}

export function readPositionSnapshot(network: ChainName, sale: string, receipt: string) {
  const row = db().prepare("SELECT snapshot FROM positions WHERE network = ? AND sale_id = ? AND receipt = ?").get(network, sale, receipt);
  return row && JSON.parse(String(row.snapshot)) as Position;
}

export function savePositionSnapshot(network: ChainName, position: Position) {
  db().prepare(`INSERT INTO positions (network, sale_id, receipt, buyer, snapshot) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(network, sale_id, receipt) DO UPDATE SET snapshot = excluded.snapshot, buyer = excluded.buyer`)
    .run(network, position.launchId, position.receipt, position.buyer, JSON.stringify(position));
}

export function buyerPositionSnapshots(network: ChainName, buyer: string) {
  return db().prepare("SELECT snapshot FROM positions WHERE network = ? AND buyer = ? ORDER BY rowid DESC LIMIT 40")
    .all(network, buyer).map(({ snapshot }) => JSON.parse(String(snapshot)) as Position);
}

export interface Credit { network: ChainName; hash: string; receipt: string; campaign: string; buyer: string; principal: string; points: number }

export function credit(intent: Intent) {
  const { receipt, campaign, campaignPoints, principal } = intent.evidence;
  if (!receipt || !campaign || campaignPoints === undefined || !principal) return;
  db().prepare("INSERT OR IGNORE INTO credits VALUES (?, ?, ?, ?, ?, ?, ?)").run(intent.network, intent.hash, receipt, campaign, intent.owner, principal, campaignPoints);
}

export function creditsForBuyer(address: string, network: ChainName) {
  return db().prepare("SELECT network, txhash as hash, receipt, campaign, buyer, principal, points FROM credits WHERE buyer = ? AND network = ? LIMIT 100")
    .all(address, network) as unknown as Credit[];
}

export function creditsForProject(project: string) {
  return db().prepare(`SELECT c.network, c.txhash as hash, c.receipt, c.campaign, c.buyer, c.principal, c.points FROM credits c
    INNER JOIN transactions t ON t.txhash = c.txhash AND t.network = c.network AND t.phase = 'confirmed'
    INNER JOIN campaigns ON c.campaign = campaigns.id WHERE campaigns.project_id = ? LIMIT 1000`).all(project) as unknown as Credit[];
}

// Keep the original attribution and principal even if a failed sale voids its points.
export function qualifyCampaign(outcome: "open" | "successful" | "failed" | "unknown", credits: Credit[], stats: Totals[]) {
  const eligible = outcome === "open" || outcome === "successful";
  return {
    credits: credits.map(entry => ({ ...entry, points: eligible ? entry.points : 0,
      status: eligible ? "confirmed" : outcome === "failed" ? "failed sale" : "unknown" })),
    stats: eligible ? stats : stats.map(entry => ({ ...entry, points: 0 })),
  };
}

export function campaignBelongs(project:string, campaign:string) {
  return !campaign || getCampaign(campaign)?.projectId===project;
}
export function saveDesign(project:string,campaign:string,design:Design) {
  if(!campaignBelongs(project,campaign))throw new Error("Unrelated campaign");
  db().prepare("INSERT OR REPLACE INTO brand_settings VALUES (?,?,?)").run(project,campaign,JSON.stringify(design));
}
export function designFor(project:string,campaign:string):Design|null {
  const row=db().prepare("SELECT data FROM brand_settings WHERE project=? AND campaign IN (?, '') ORDER BY length(campaign) DESC LIMIT 1")
    .get(project,campaign) as {data:string}|undefined;
  return row?JSON.parse(row.data):null;
}
export function noteVisit(project:string,campaign:string,session:string,quote:boolean) {
  if(!campaignBelongs(project,campaign))return;
  const visitor=secretHash(project+"/"+campaign+"/"+session);
  db().prepare(`INSERT INTO campaign_sessions VALUES(?,?,?,?) ON CONFLICT(project,campaign,visitor)
    DO UPDATE SET quoted=MAX(quoted,excluded.quoted)`).run(project,campaign,visitor,quote?1:0);
}
export function campaignStats(project:string,launch:string):Totals[] {
  const visits=db().prepare("SELECT campaign, COUNT(*) AS visits, SUM(quoted) AS quotes FROM campaign_sessions WHERE project=? GROUP BY campaign")
    .all(project) as unknown as Pick<Totals,"campaign"|"visits"|"quotes">[];
  const rows=new Map<string,Totals>();
  const buyers=new Map<string,Set<string>>();
  function row(id:string) {
    if(!rows.has(id))rows.set(id,{campaign:id,visits:0,quotes:0,receipts:0,wallets:0,principal:"0",points:0});
    return rows.get(id)!;
  }
  row("");
  for(const v of visits)Object.assign(row(v.campaign),v);
  // Attribute economic outcomes exclusively from confirmed intents, never a browser event.
  for(const r of db().prepare(`SELECT owner,json_extract(evidence,'$.principal') AS principal,
     COALESCE(c.campaign,'') AS campaign,COALESCE(c.points,0) AS points FROM transactions t
     LEFT JOIN credits c ON t.txhash=c.txhash AND t.network=c.network
     WHERE t.phase='confirmed' AND t.action='contribute' AND json_extract(t.evidence,'$.saleId')=?`).iterate(launch)){
    const id=String(r.campaign), item=row(id);
    const seen=buyers.get(id)??new Set<string>();
    seen.add(String(r.owner)); buyers.set(id,seen);
    item.wallets=seen.size;item.receipts++;item.points+=Number(r.points);
    item.principal=String(BigInt(item.principal)+BigInt(String(r.principal??0)));
  }
  return [...rows.values()];
}

// Local Preprod uses the same optimistic concurrency contract as hosted private Blob.
export function localExchangeLedger(key:string) {
  const database=db();
  database.exec("CREATE TABLE IF NOT EXISTS exchange_accounts (account TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL)");
  return database.prepare("SELECT revision,data FROM exchange_accounts WHERE account=?").get(key) as {revision:number;data:string}|undefined;
}
export function saveLocalExchangeLedger(key:string,revision:number|undefined,data:string) {
  const database=db();
  return revision===undefined
    ? database.prepare("INSERT OR IGNORE INTO exchange_accounts VALUES (?,1,?)").run(key,data).changes===1
    : database.prepare("UPDATE exchange_accounts SET revision=revision+1,data=? WHERE account=? AND revision=?").run(data,key,revision).changes===1;
}
