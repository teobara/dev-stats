// Script optional: adauga date de test ca sa poti vedea aplicatia functionand imediat.
// Ruleaza cu: npm run seed (din radacina proiectului)
require('dotenv').config();
const db = require('./db');

function upsertDeveloper(name, role, email, monthlyCost) {
  const existing = db.prepare('SELECT * FROM developers WHERE name = ?').get(name);
  if (existing) return existing;
  const info = db
    .prepare('INSERT INTO developers (name, role, email, monthly_cost) VALUES (?, ?, ?, ?)')
    .run(name, role, email, monthlyCost);
  return db.prepare('SELECT * FROM developers WHERE id = ?').get(info.lastInsertRowid);
}

function upsertProject(name, client, description) {
  const existing = db.prepare('SELECT * FROM projects WHERE name = ?').get(name);
  if (existing) return existing;
  const info = db
    .prepare('INSERT INTO projects (name, client, description) VALUES (?, ?, ?)')
    .run(name, client, description);
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid);
}

function assign(projectId, developerId) {
  db.prepare(
    `INSERT INTO project_developers (project_id, developer_id)
     VALUES (?, ?)
     ON CONFLICT(project_id, developer_id) DO NOTHING`
  ).run(projectId, developerId);
}

function setRevenue(projectId, developerId, year, month, amount) {
  // Seed-ul trebuie sa fie repetabil: inlocuim suma existenta pentru aceeasi cheie
  // (tabela permite mai multe sume pe luna, deci nu mai exista ON CONFLICT).
  db.prepare(
    'DELETE FROM project_developer_revenue WHERE project_id = ? AND developer_id = ? AND year = ? AND month = ?'
  ).run(projectId, developerId, year, month);
  db.prepare(
    `INSERT INTO project_developer_revenue (project_id, developer_id, year, month, amount)
     VALUES (?, ?, ?, ?, ?)`
  ).run(projectId, developerId, year, month, amount);
}

// Costul e fix per programator (nu se mai seteaza pe luna).
const ana = upsertDeveloper('Ana Popescu', 'Frontend (React)', 'ana@example.com', 4500);
const mihai = upsertDeveloper('Mihai Ionescu', 'Backend (Node.js)', 'mihai@example.com', 5000);
const radu = upsertDeveloper('Radu Stan', 'Full-stack', 'radu@example.com', 4800);

const magazin = upsertProject('Magazin online ACME', 'ACME SRL', 'Platforma de e-commerce');
const crm = upsertProject('CRM Beta', 'Beta Consulting', 'Aplicatie interna de CRM');
const site = upsertProject('Site prezentare Gamma', 'Gamma SA', 'Website de prezentare');

// Magazinul are doi programatori alocati - exact cazul cu sume multiple pe
// acelasi proiect, fiecare cu suma lui separata.
assign(magazin.id, ana.id);
assign(magazin.id, mihai.id);
assign(crm.id, radu.id);
assign(site.id, ana.id);

const now = new Date();
for (let i = 2; i >= 0; i--) {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
  const year = d.getFullYear();
  const month = d.getMonth() + 1;

  setRevenue(magazin.id, ana.id, year, month, 7000);
  setRevenue(magazin.id, mihai.id, year, month, 5000);
  setRevenue(crm.id, radu.id, year, month, 6000);
  setRevenue(site.id, ana.id, year, month, 2500);
}

console.log('Date de test adaugate cu succes.');
