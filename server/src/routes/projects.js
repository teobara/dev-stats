const express = require('express');
const db = require('../db');

const router = express.Router();

function getProjectOr404(req, res) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Proiectul nu a fost gasit.' });
    return null;
  }
  return project;
}

function revenueByDeveloper(projectId, year, month) {
  const params = [projectId];
  let periodClause = '';
  if (year !== undefined && month !== undefined) {
    periodClause = 'AND pdr.year = ? AND pdr.month = ?';
    params.push(year, month);
  }
  return db
    .prepare(
      `SELECT d.id, d.name, SUM(pdr.amount) AS amount
       FROM project_developer_revenue pdr
       JOIN developers d ON d.id = pdr.developer_id
       WHERE pdr.project_id = ? ${periodClause}
       GROUP BY d.id
       ORDER BY d.name ASC`
    )
    .all(...params);
}

function attachDevelopers(project) {
  const developers = db
    .prepare(
      `SELECT d.id, d.name, d.role
       FROM project_developers pd
       JOIN developers d ON d.id = pd.developer_id
       WHERE pd.project_id = ?
       ORDER BY d.name ASC`
    )
    .all(project.id);

  const now = new Date();
  const totalByDeveloper = revenueByDeveloper(project.id);
  const currentMonthByDeveloper = revenueByDeveloper(project.id, now.getFullYear(), now.getMonth() + 1);

  const totalRevenue = totalByDeveloper.reduce((sum, row) => sum + row.amount, 0);
  const currentMonthRevenue = currentMonthByDeveloper.reduce((sum, row) => sum + row.amount, 0);

  return {
    ...project,
    developers,
    total_revenue: totalRevenue,
    total_revenue_by_developer: totalByDeveloper,
    current_month_revenue: currentMonthRevenue,
    current_month_revenue_by_developer: currentMonthByDeveloper,
  };
}

function isDeveloperAssigned(projectId, developerId) {
  return Boolean(
    db
      .prepare('SELECT 1 FROM project_developers WHERE project_id = ? AND developer_id = ?')
      .get(projectId, developerId)
  );
}

router.get('/', (req, res) => {
  const projects = db.prepare('SELECT * FROM projects ORDER BY status ASC, name ASC').all();
  res.json(projects.map(attachDevelopers));
});

router.post('/', (req, res) => {
  const { name, client, description, is_recurring } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Numele proiectului este obligatoriu.' });
  }
  const info = db
    .prepare('INSERT INTO projects (name, client, description, is_recurring) VALUES (?, ?, ?, ?)')
    .run(name.trim(), client || null, description || null, is_recurring ? 1 : 0);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(attachDevelopers(project));
});

router.get('/:id', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;

  const revenue = db
    .prepare(
      `SELECT pdr.*, d.name AS developer_name
       FROM project_developer_revenue pdr
       JOIN developers d ON d.id = pdr.developer_id
       WHERE pdr.project_id = ?
       ORDER BY pdr.year DESC, pdr.month DESC, d.name ASC, pdr.id ASC`
    )
    .all(project.id);

  res.json({ ...attachDevelopers(project), revenue });
});

router.put('/:id', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;

  const { name, client, description, status, is_recurring } = req.body;
  db.prepare(
    `UPDATE projects SET name = ?, client = ?, description = ?, status = ?, is_recurring = ? WHERE id = ?`
  ).run(
    name !== undefined ? name.trim() : project.name,
    client !== undefined ? client : project.client,
    description !== undefined ? description : project.description,
    status !== undefined ? status : project.status,
    is_recurring !== undefined ? (is_recurring ? 1 : 0) : project.is_recurring,
    project.id
  );

  res.json(attachDevelopers(db.prepare('SELECT * FROM projects WHERE id = ?').get(project.id)));
});

router.delete('/:id', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;
  db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
  res.status(204).end();
});

// POST /:id/developers - aloca un programator pe proiect (fara procent - fiecare
// isi are propriile sume, introduse manual la /revenue)
router.post('/:id/developers', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;

  const { developer_id } = req.body;
  const developer = db.prepare('SELECT * FROM developers WHERE id = ?').get(developer_id);
  if (!developer) {
    return res.status(400).json({ error: 'Programatorul nu exista.' });
  }

  try {
    db.prepare('INSERT INTO project_developers (project_id, developer_id) VALUES (?, ?)').run(
      project.id,
      developer.id
    );
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Programatorul este deja alocat pe acest proiect.' });
    }
    throw err;
  }

  res.status(201).json(attachDevelopers(project));
});

router.delete('/:id/developers/:developerId', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;
  db.prepare(
    'DELETE FROM project_developers WHERE project_id = ? AND developer_id = ?'
  ).run(project.id, req.params.developerId);
  res.status(204).end();
});

// GET /:id/revenue - istoric venituri, cate un rand per (programator, luna)
router.get('/:id/revenue', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;
  const rows = db
    .prepare(
      `SELECT pdr.*, d.name AS developer_name
       FROM project_developer_revenue pdr
       JOIN developers d ON d.id = pdr.developer_id
       WHERE pdr.project_id = ?
       ORDER BY pdr.year DESC, pdr.month DESC, d.name ASC, pdr.id ASC`
    )
    .all(project.id);
  res.json(rows);
});

const revenueRowSql = `SELECT pdr.*, d.name AS developer_name
   FROM project_developer_revenue pdr
   JOIN developers d ON d.id = pdr.developer_id
   WHERE pdr.id = ?`;

// Valideaza corpul (programator/an/luna/suma); intoarce { error } sau valorile curate.
function parseRevenueBody(project, body) {
  const devId = Number(body.developer_id);
  const y = Number(body.year);
  const m = Number(body.month);
  const a = Number(body.amount);

  if (!Number.isInteger(devId)) return { error: 'Alege un programator.' };
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12 || Number.isNaN(a)) {
    return { error: 'An/luna/suma invalide.' };
  }
  if (!isDeveloperAssigned(project.id, devId)) {
    return { error: 'Programatorul nu este alocat pe acest proiect.' };
  }
  return { devId, y, m, a, note: body.note || null };
}

function getRevenueEntryOr404(project, req, res) {
  const entry = db
    .prepare('SELECT * FROM project_developer_revenue WHERE id = ? AND project_id = ?')
    .get(Number(req.params.entryId), project.id);
  if (!entry) {
    res.status(404).json({ error: 'Suma nu a fost gasita.' });
    return null;
  }
  return entry;
}

// POST /:id/revenue - adauga o suma noua pentru un programator, intr-o luna. Un
// programator poate avea mai multe sume pe acelasi proiect in aceeasi luna: nu
// se inlocuieste nimic, se adauga un rand nou.
router.post('/:id/revenue', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;

  const v = parseRevenueBody(project, req.body);
  if (v.error) return res.status(400).json({ error: v.error });

  const info = db
    .prepare(
      `INSERT INTO project_developer_revenue (project_id, developer_id, year, month, amount, note)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(project.id, v.devId, v.y, v.m, v.a, v.note);

  res.status(201).json(db.prepare(revenueRowSql).get(info.lastInsertRowid));
});

// PUT /:id/revenue/:entryId - modifica o suma existenta (bifa "incasat" ramane)
router.put('/:id/revenue/:entryId', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;
  const entry = getRevenueEntryOr404(project, req, res);
  if (!entry) return;

  const v = parseRevenueBody(project, req.body);
  if (v.error) return res.status(400).json({ error: v.error });

  db.prepare(
    `UPDATE project_developer_revenue
     SET developer_id = ?, year = ?, month = ?, amount = ?, note = ?
     WHERE id = ?`
  ).run(v.devId, v.y, v.m, v.a, v.note, entry.id);

  res.json(db.prepare(revenueRowSql).get(entry.id));
});

// PATCH /:id/revenue/:entryId/paid - bifeaza/debifeaza incasarea
router.patch('/:id/revenue/:entryId/paid', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;
  const entry = getRevenueEntryOr404(project, req, res);
  if (!entry) return;

  const paid = req.body.paid ? 1 : 0;
  db.prepare('UPDATE project_developer_revenue SET paid = ? WHERE id = ?').run(paid, entry.id);
  res.json({ paid });
});

// DELETE /:id/revenue/:entryId
router.delete('/:id/revenue/:entryId', (req, res) => {
  const project = getProjectOr404(req, res);
  if (!project) return;
  const entry = getRevenueEntryOr404(project, req, res);
  if (!entry) return;
  db.prepare('DELETE FROM project_developer_revenue WHERE id = ?').run(entry.id);
  res.status(204).end();
});

module.exports = router;
