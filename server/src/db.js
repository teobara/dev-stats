const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'dev.sqlite');
const dbPath = process.env.DB_PATH || DEFAULT_DB_PATH;

// Avertisment explicit daca DB_PATH nu e setat: inseamna ca baza de date sta pe
// discul efemer al containerului si se va pierde la urmatorul deploy/restart.
// Vezi acest mesaj in log-urile de deploy de pe Railway ca sa confirmi ce cale se foloseste.
if (!process.env.DB_PATH) {
  console.warn(
    'ATENTIE: variabila DB_PATH nu e setata. Baza de date NU e persistenta ' +
      `si se va pierde la urmatorul deploy/restart. Foloseste calea implicita: ${dbPath}`
  );
} else {
  console.log(`DB_PATH setat - se foloseste: ${dbPath}`);
}

// Ne asiguram ca directorul in care va sta fisierul .sqlite exista
// (util mai ales pe Railway, unde DB_PATH poate indica spre un volume montat, ex: /data/dev.sqlite)
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const dbFileExistedBefore = fs.existsSync(dbPath);
console.log(
  dbFileExistedBefore
    ? `Fisier baza de date existent, gasit la: ${dbPath}`
    : `Niciun fisier existent la ${dbPath} - se creeaza o baza de date noua, goala.`
);

// Folosim modulul SQLite integrat in Node.js (node:sqlite, stabil incepand cu Node 22.5+)
// in loc de un pachet extern precum better-sqlite3, ca sa evitam compilarea nativa
// (node-gyp/Python/Visual Studio Build Tools) la instalare pe orice masina sau pe Railway.
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS developers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT,
    email TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- monthly_cost e adaugata separat mai jos (ALTER TABLE), ca sa mearga si pe
  -- o baza de date creata cu un schema mai vechi, fara aceasta coloana.

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    client TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS project_developers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    developer_id INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
    share_percent REAL NOT NULL DEFAULT 100,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(project_id, developer_id)
  );

  -- Vechi (nu se mai scrie): un singur venit total per proiect/luna, impartit
  -- dupa share_percent. Pastrat doar pentru migrarea datelor vechi, mai jos.
  CREATE TABLE IF NOT EXISTS project_revenue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    note TEXT,
    UNIQUE(project_id, year, month)
  );

  -- Model curent: suma introdusa manual, separat pentru fiecare programator
  -- alocat pe proiect, in fiecare luna. Un proiect cu mai multi programatori
  -- are mai multe randuri (unul per programator) pentru aceeasi luna.
  CREATE TABLE IF NOT EXISTS project_developer_revenue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    developer_id INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    note TEXT,
    paid INTEGER NOT NULL DEFAULT 0
  );

  -- Vechi (nu se mai scrie): cost diferit per luna. Inlocuit cu developers.monthly_cost,
  -- un singur cost fix per programator. Pastrat doar pentru migrarea datelor vechi.
  CREATE TABLE IF NOT EXISTS developer_cost (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    developer_id INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    note TEXT,
    UNIQUE(developer_id, year, month)
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );

  -- Un singur rand (id=1): setari globale ale aplicatiei, nu per programator/proiect.
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    fixed_monthly_expenses REAL NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_pd_project ON project_developers(project_id);
  CREATE INDEX IF NOT EXISTS idx_pd_developer ON project_developers(developer_id);
  CREATE INDEX IF NOT EXISTS idx_pr_project_period ON project_revenue(project_id, year, month);
  CREATE INDEX IF NOT EXISTS idx_dc_developer_period ON developer_cost(developer_id, year, month);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_pdr_project_period ON project_developer_revenue(project_id, year, month);
  CREATE INDEX IF NOT EXISTS idx_pdr_developer_period ON project_developer_revenue(developer_id, year, month);
`);

// Migrare unica (aditiva, sigura): modelul vechi avea o singura suma de venit
// per proiect/luna, impartita intre programatori dupa share_percent. Convertim
// orice date vechi in noul model (suma separata per programator), fara sa
// stergem nimic din tabelele vechi. E sigur sa ruleze la fiecare pornire -
// INSERT OR IGNORE + cheia unica (proiect, programator, an, luna) fac ca o
// inregistrare deja migrata (sau introdusa manual) sa nu fie niciodata suprascrisa.
const oldRevenueRows = db.prepare('SELECT * FROM project_revenue').all();
if (oldRevenueRows.length > 0) {
  // Un programator poate avea mai multe sume in aceeasi luna (fara cheie unica),
  // deci idempotenta o asiguram explicit: nu inseram daca exista deja ceva pentru
  // aceeasi (proiect, programator, an, luna).
  const insertMigrated = db.prepare(
    `INSERT INTO project_developer_revenue (project_id, developer_id, year, month, amount, note)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE NOT EXISTS (
       SELECT 1 FROM project_developer_revenue
       WHERE project_id = ?1 AND developer_id = ?2 AND year = ?3 AND month = ?4
     )`
  );
  const getAssignments = db.prepare(
    'SELECT developer_id, share_percent FROM project_developers WHERE project_id = ?'
  );

  let migratedCount = 0;
  for (const row of oldRevenueRows) {
    for (const a of getAssignments.all(row.project_id)) {
      const amount = row.amount * (a.share_percent / 100);
      if (amount > 0) {
        const info = insertMigrated.run(
          row.project_id,
          a.developer_id,
          row.year,
          row.month,
          amount,
          row.note
        );
        // info.changes e 0 daca randul exista deja (INSERT OR IGNORE) - numaram
        // doar insertiile chiar noi, ca sa nu raportam aceleasi date la fiecare pornire.
        if (info.changes > 0) migratedCount += 1;
      }
    }
  }
  if (migratedCount > 0) {
    console.log(`Migrare: ${migratedCount} venituri vechi convertite la noul model (suma per programator).`);
  }
}

// Migrare unica: adauga coloana developers.monthly_cost, daca nu exista deja
// (baza de date creata cu un schema mai vechi). Costul nu se mai seteaza pe
// luna - e o singura valoare fixa per programator, editabila oricand.
// Se ruleaza o singura data: la pornirile urmatoare, coloana deja exista si
// blocul intreg e sarit, deci nu suprascrie niciodata o valoare setata manual.
const developerColumns = db.prepare('PRAGMA table_info(developers)').all();
const hasMonthlyCost = developerColumns.some((c) => c.name === 'monthly_cost');
if (!hasMonthlyCost) {
  db.exec('ALTER TABLE developers ADD COLUMN monthly_cost REAL NOT NULL DEFAULT 0');

  // Ca valoare initiala, preluam cel mai recent cost lunar introdus manual
  // (din vechiul model, per programator), daca exista.
  const developerIds = db.prepare('SELECT id FROM developers').all();
  const getLatestCost = db.prepare(
    'SELECT amount FROM developer_cost WHERE developer_id = ? ORDER BY year DESC, month DESC LIMIT 1'
  );
  const setInitialCost = db.prepare('UPDATE developers SET monthly_cost = ? WHERE id = ?');

  let seeded = 0;
  for (const { id } of developerIds) {
    const latest = getLatestCost.get(id);
    if (latest) {
      setInitialCost.run(latest.amount, id);
      seeded += 1;
    }
  }
  console.log(
    `Migrare: adaugata coloana developers.monthly_cost` +
      (seeded > 0 ? ` (preluata din istoric pentru ${seeded} programatori).` : '.')
  );
}

// Migrare unica: prag lunar de venit din proiecte, per programator (implicit
// 8000 EUR - DEFAULT-ul din ALTER TABLE completeaza automat aceasta valoare
// si pentru programatorii deja existenti). Editabil oricand, per programator.
const hasRevenueTarget = developerColumns.some((c) => c.name === 'monthly_revenue_target');
if (!hasRevenueTarget) {
  db.exec('ALTER TABLE developers ADD COLUMN monthly_revenue_target REAL NOT NULL DEFAULT 8000');
  console.log('Migrare: adaugata coloana developers.monthly_revenue_target (implicit 8000 EUR).');
}

// Cost total lunar introdus manual, cu luna de la care intra in vigoare.
// Pentru o luna conteaza cea mai recenta intrare cu (an, luna) <= luna respectiva.
db.exec(`
  CREATE TABLE IF NOT EXISTS total_cost_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    UNIQUE (year, month)
  )
`);

// Ne asiguram ca exista randul unic de setari (id=1), cu valori implicite.
db.prepare('INSERT OR IGNORE INTO settings (id, fixed_monthly_expenses) VALUES (1, 0)').run();

// Migrare unica: nota libera de sub cheltuielile fixe lunare - text editabil
// direct din Dashboard, nu mai e nevoie sa se schimbe codul ca sa se modifice.
// Default-ul pastreaza textul care era scris direct in cod pana acum.
const settingsColumns = db.prepare('PRAGMA table_info(settings)').all();
const hasExpensesNote = settingsColumns.some((c) => c.name === 'fixed_expenses_note');
if (!hasExpensesNote) {
  db.exec(
    `ALTER TABLE settings ADD COLUMN fixed_expenses_note TEXT NOT NULL DEFAULT 'Cheltuieli fixe + salarii Adi, Alex, Teo'`
  );
  console.log('Migrare: adaugata coloana settings.fixed_expenses_note.');
}

// Migrare unica: numarul de "capete" la care se imparte suma cheltuielilor
// fixe, ales manual (nu mai e neaparat numarul de programatori activi din
// sistem - poate include si oameni care nu sunt tinuti evidenta ca "programator",
// de-asta era nevoie si de nota libera de mai sus). Default-ul, la migrare,
// e numarul curent de programatori activi, ca sa nu se schimbe nimic vizual.
const hasExpensesDivisor = settingsColumns.some((c) => c.name === 'fixed_expenses_divisor');
if (!hasExpensesDivisor) {
  const currentActiveCount =
    db.prepare('SELECT COUNT(*) AS n FROM developers WHERE active = 1').get().n || 1;
  db.exec(
    `ALTER TABLE settings ADD COLUMN fixed_expenses_divisor INTEGER NOT NULL DEFAULT ${Math.max(1, currentActiveCount)}`
  );
  console.log(
    `Migrare: adaugata coloana settings.fixed_expenses_divisor (implicit ${Math.max(1, currentActiveCount)}, dupa numarul curent de programatori activi).`
  );
}

// Migrare unica: marcaj "proiect recurent" (mentenanta/incasari care se repeta),
// folosit ca sa aratam separat, pe Dashboard, cat din venitul total vine din
// astfel de proiecte.
const projectColumns = db.prepare('PRAGMA table_info(projects)').all();
const hasIsRecurring = projectColumns.some((c) => c.name === 'is_recurring');
if (!hasIsRecurring) {
  db.exec('ALTER TABLE projects ADD COLUMN is_recurring INTEGER NOT NULL DEFAULT 0');
  console.log('Migrare: adaugata coloana projects.is_recurring.');
}

// Migrare unica: marcaj "incasat" pe fiecare suma lunara per programator/proiect.
// Implicit 0 (neincasat) - datele existente nu se schimba. Editarea sumei nu reseteaza bifa.
let pdrColumns = db.prepare('PRAGMA table_info(project_developer_revenue)').all();
if (!pdrColumns.some((c) => c.name === 'paid')) {
  db.exec('ALTER TABLE project_developer_revenue ADD COLUMN paid INTEGER NOT NULL DEFAULT 0');
  console.log('Migrare: adaugata coloana project_developer_revenue.paid.');
}

// Migrare unica: un programator poate avea MAI MULTE sume pe acelasi proiect in
// aceeasi luna. Vechea constrangere UNIQUE(project_id, developer_id, year, month)
// nu poate fi scoasa cu ALTER TABLE in SQLite, deci reconstruim tabela (aceleasi
// randuri, aceleasi id-uri, fara cheia unica). Ruleaza o singura data - doar daca
// tabela mai are constrangerea; totul intr-o tranzactie, deci e totul-sau-nimic.
const pdrDef = db
  .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'project_developer_revenue'")
  .get();
if (pdrDef && /UNIQUE\s*\(/i.test(pdrDef.sql)) {
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE project_developer_revenue_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        developer_id INTEGER NOT NULL REFERENCES developers(id) ON DELETE CASCADE,
        year INTEGER NOT NULL,
        month INTEGER NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        note TEXT,
        paid INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO project_developer_revenue_new (id, project_id, developer_id, year, month, amount, note, paid)
        SELECT id, project_id, developer_id, year, month, amount, note, paid FROM project_developer_revenue;
      DROP TABLE project_developer_revenue;
      ALTER TABLE project_developer_revenue_new RENAME TO project_developer_revenue;
      CREATE INDEX IF NOT EXISTS idx_pdr_project_period ON project_developer_revenue(project_id, year, month);
      CREATE INDEX IF NOT EXISTS idx_pdr_developer_period ON project_developer_revenue(developer_id, year, month);
    `);
    db.exec('COMMIT');
    console.log('Migrare: project_developer_revenue permite acum mai multe sume pe aceeasi luna.');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Migrare unica: rol per utilizator. 'admin' = acces complet (implicit, deci
// utilizatorii existenti nu isi pierd nimic); 'restricted' = nu vede cartoanele
// de totaluri din Dashboard, pagina Programatori, setarile si backup-ul.
const userColumns = db.prepare('PRAGMA table_info(users)').all();
if (!userColumns.some((c) => c.name === 'role')) {
  db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'");
  console.log("Migrare: adaugata coloana users.role (implicit 'admin').");
}

module.exports = db;
