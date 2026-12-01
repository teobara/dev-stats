import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { formatMoney } from '../format.js';

const emptyForm = { name: '', role: '', email: '', monthly_cost: '' };

export default function Developers() {
  const [developers, setDevelopers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [expensesInput, setExpensesInput] = useState('');
  const [expensesNoteInput, setExpensesNoteInput] = useState('');
  const [expensesDivisorInput, setExpensesDivisorInput] = useState('');
  const [savedOverheadShare, setSavedOverheadShare] = useState(0);
  const [savingExpenses, setSavingExpenses] = useState(false);

  function load() {
    setLoading(true);
    api
      .getDevelopers()
      .then(setDevelopers)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  // Cheltuielile fixe lunare (suma / nota / impartitor) - setari globale, nu tin
  // de luna. Mutate aici din Dashboard; Dashboard le citeste la fiecare incarcare.
  useEffect(() => {
    api
      .getSettings()
      .then((res) => {
        setExpensesInput(String(res.fixed_monthly_expenses ?? 0));
        setExpensesNoteInput(res.fixed_expenses_note ?? '');
        setExpensesDivisorInput(String(res.fixed_expenses_divisor ?? 1));
        setSavedOverheadShare(
          (res.fixed_monthly_expenses || 0) / Math.max(1, res.fixed_expenses_divisor || 1)
        );
      })
      .catch((err) => setError(err.message));
  }, []);

  async function handleExpensesSubmit(e) {
    e.preventDefault();
    setSavingExpenses(true);
    try {
      const settings = await api.updateSettings({
        fixed_monthly_expenses: Number(expensesInput) || 0,
        fixed_expenses_note: expensesNoteInput,
        fixed_expenses_divisor: Number(expensesDivisorInput) || 1,
      });
      setExpensesInput(String(settings.fixed_monthly_expenses ?? 0));
      setExpensesNoteInput(settings.fixed_expenses_note ?? '');
      setExpensesDivisorInput(String(settings.fixed_expenses_divisor ?? 1));
      setSavedOverheadShare(
        (settings.fixed_monthly_expenses || 0) / Math.max(1, settings.fixed_expenses_divisor || 1)
      );
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingExpenses(false);
    }
  }

  // Suma costurilor lunare ale tuturor programatorilor din lista (aceeasi suma
  // ca "Salarii" din Dashboard; fara cheltuielile fixe).
  const totalMonthlyCost = developers.reduce((sum, d) => sum + (Number(d.monthly_cost) || 0), 0);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      await api.createDeveloper({
        ...form,
        monthly_cost: Number(form.monthly_cost) || 0,
      });
      setForm(emptyForm);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(dev) {
    if (!window.confirm(`Stergi programatorul "${dev.name}"? Se sterg si alocarile si veniturile lui.`)) return;
    try {
      await api.deleteDeveloper(dev.id);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Programatori</h1>
      </div>

      {error && <p className="error-text">{error}</p>}

      <div className="card">
        <h2>Cheltuieli fixe lunare</h2>
        <form onSubmit={handleExpensesSubmit}>
          <input
            placeholder="Descriere (ex: cheltuieli fixe + salarii ...)"
            value={expensesNoteInput}
            onChange={(e) => setExpensesNoteInput(e.target.value)}
            style={{ width: '100%', marginBottom: '0.6rem' }}
          />
          <div className="inline-form">
            <input
              type="number"
              placeholder="Suma (EUR)"
              value={expensesInput}
              onChange={(e) => setExpensesInput(e.target.value)}
              style={{ width: '10rem' }}
              required
            />
            <span className="muted">impartita la</span>
            <input
              type="number"
              min="1"
              step="1"
              placeholder="Nr. programatori"
              value={expensesDivisorInput}
              onChange={(e) => setExpensesDivisorInput(e.target.value)}
              style={{ width: '7rem' }}
              required
            />
            <button type="submit" className="btn-primary" disabled={savingExpenses}>
              {savingExpenses ? 'Se salveaza...' : 'Salveaza'}
            </button>
            <span className="muted">= {formatMoney(savedOverheadShare)} / programator</span>
          </div>
        </form>
      </div>

      <div className="card">
        <h2>Adauga programator</h2>
        <form className="inline-form" onSubmit={handleSubmit}>
          <input
            placeholder="Nume"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <input
            placeholder="Rol / tehnologie (optional)"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
          />
          <input
            placeholder="Email (optional)"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          <input
            type="number"
            placeholder="Cost lunar (EUR)"
            value={form.monthly_cost}
            onChange={(e) => setForm({ ...form, monthly_cost: e.target.value })}
            style={{ width: '9rem' }}
          />
          <button type="submit" className="btn-primary">
            Adauga
          </button>
        </form>
      </div>

      <div className="card">
        {loading && <p>Se incarca...</p>}
        {!loading && developers.length === 0 && (
          <p className="muted">Nu ai adaugat inca niciun programator.</p>
        )}
        {!loading && developers.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nume</th>
                  <th>Cost lunar</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {developers.map((dev) => (
                  <tr key={dev.id}>
                    <td>
                      <Link to={`/developers/${dev.id}`}>{dev.name}</Link>
                    </td>
                    <td>{formatMoney(dev.monthly_cost)}</td>
                    <td className="actions-cell">
                      <button type="button" className="btn-danger-ghost" onClick={() => remove(dev)}>
                        Sterge
                      </button>
                    </td>
                  </tr>
                ))}
                <tr className="total-row">
                  <td>Total cost lunar</td>
                  <td>{formatMoney(totalMonthlyCost)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
