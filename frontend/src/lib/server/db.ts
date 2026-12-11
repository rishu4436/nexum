import "server-only";

import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { ChainName, ProjectDescription, SaleTerms, VestingTerms } from "../domain";

let connection: DatabaseSync | undefined;

function db() {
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
  `);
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
  db().prepare("UPDATE projects SET vesting_tx = ?, vesting_index = ?, updated = ? WHERE id = ?")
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
  saleId?: string;
  projectId?: string;
  receipt?: string;
  campaign?: string;
  campaignPoints?: number;
  principal?: string;
  lots?: string;
  output?: { index: number; address: string; unit?: string; quantity?: string; lovelace?: string; datum?: string };
}

export interface Intent {
  id: string;
  hash: string;
  network: ChainName;
  owner: string;
  action: string;
  cbor: string;
  evidence: IntentEvidence;
  expires: number;
  status: "prepared" | "submitting" | "submitted" | "confirmed" | "failed";
}

type IntentRow = Omit<Intent, "evidence"> & { evidence: string };
const intentsSelect = "SELECT id, txhash as hash, network, owner, action, unsigned as cbor, evidence, expires, status FROM transactions";

function intentFrom(row?: IntentRow) {
  return row ? { ...row, evidence: JSON.parse(row.evidence) as IntentEvidence } : undefined;
}

export function saveIntent(input: Omit<Intent, "id" | "status">) {
  const id = opaque();
  db().prepare("DELETE FROM transactions WHERE status = 'prepared' AND expires < ?").run(Date.now());
  db().prepare("INSERT INTO transactions VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'prepared')")
    .run(id, input.hash, input.network, input.owner, input.action, input.cbor, JSON.stringify(input.evidence), input.expires);
  return id;
}

export function intentById(id: string) {
  return intentFrom(db().prepare(`${intentsSelect} WHERE id = ?`).get(id) as IntentRow | undefined);
}

export function intentByHash(hash: string) {
  return intentFrom(db().prepare(`${intentsSelect} WHERE txhash = ?`).get(hash) as IntentRow | undefined);
}

export function discardReview(id: string) {
  db().prepare("DELETE FROM transactions WHERE id = ? AND status = 'prepared'").run(id);
}

export function pendingProjectIntent(project: string, action: string) {
  return Boolean(db().prepare(`SELECT 1 FROM transactions WHERE json_extract(evidence,'$.projectId') = ? AND action = ?
    AND (status IN ('submitting','submitted') OR (status = 'prepared' AND expires > ?)) LIMIT 1`).get(project, action, Date.now()));
}

export function markSubmitting(id: string) {
  return db().prepare("UPDATE transactions SET status = 'submitting' WHERE id = ? AND status = 'prepared' AND expires >= ?")
    .run(id, Date.now()).changes === 1;
}

export function updateIntent(id: string, status: Intent["status"]) {
  db().prepare("UPDATE transactions SET status = ? WHERE id = ? AND status != 'confirmed'").run(status, id);
}

export function userIntents(address: string, network: ChainName) {
  return (db().prepare(`${intentsSelect} WHERE owner = ? AND network = ? AND status IN ('submitting','submitted','confirmed') ORDER BY rowid DESC LIMIT 100`)
    .all(address, network) as unknown as IntentRow[]).map((row) => intentFrom(row)!);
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
  return db().prepare(`SELECT credits.network, txhash as hash, receipt, campaign, buyer, principal, credits.points FROM credits
    INNER JOIN campaigns ON credits.campaign = campaigns.id WHERE campaigns.project_id = ? LIMIT 1000`).all(project) as unknown as Credit[];
}
