const express = require('express');
const db = require('../db');

const router = express.Router();

router.get('/', (req, res) => {
  const settings = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json(settings);
});

router.put('/', (req, res) => {
  const current = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  const { fixed_monthly_expenses, fixed_expenses_note, fixed_expenses_divisor } = req.body;

  db.prepare(
    `UPDATE settings
     SET fixed_monthly_expenses = ?, fixed_expenses_note = ?, fixed_expenses_divisor = ?
     WHERE id = 1`
  ).run(
    fixed_monthly_expenses !== undefined ? Number(fixed_monthly_expenses) || 0 : current.fixed_monthly_expenses,
    fixed_expenses_note !== undefined ? fixed_expenses_note : current.fixed_expenses_note,
    // Minim 1, ca sa nu impartim vreodata la 0.
    fixed_expenses_divisor !== undefined
      ? Math.max(1, Number(fixed_expenses_divisor) || 1)
      : current.fixed_expenses_divisor
  );

  const settings = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json(settings);
});

// Cost total lunar manual, cu luna de la care intra in vigoare.
router.get('/total-cost', (req, res) => {
  res.json(
    db.prepare('SELECT id, year, month, amount FROM total_cost_periods ORDER BY year DESC, month DESC').all()
  );
});

router.put('/total-cost', (req, res) => {
  const year = Number(req.body.year);
  const month = Number(req.body.month);
  const amount = Number(req.body.amount);
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    return res.status(400).json({ error: 'Luna sau anul invalid.' });
  }
  if (!Number.isFinite(amount) || amount < 0) {
    return res.status(400).json({ error: 'Suma invalida.' });
  }
  db.prepare(
    `INSERT INTO total_cost_periods (year, month, amount) VALUES (?, ?, ?)
     ON CONFLICT(year, month) DO UPDATE SET amount = excluded.amount`
  ).run(year, month, amount);
  res.json(
    db.prepare('SELECT id, year, month, amount FROM total_cost_periods ORDER BY year DESC, month DESC').all()
  );
});

router.delete('/total-cost/:id', (req, res) => {
  db.prepare('DELETE FROM total_cost_periods WHERE id = ?').run(req.params.id);
  res.json(
    db.prepare('SELECT id, year, month, amount FROM total_cost_periods ORDER BY year DESC, month DESC').all()
  );
});

module.exports = router;
