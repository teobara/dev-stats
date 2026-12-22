import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { formatMoney, monthLabel } from '../format.js';

const emptyForm = { name: '', role: '', email: '', monthly_cost: '' };

export default function Developers() {
  const [developers, setDevelopers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const now = new Date();
  const [costs, setCosts] = useState([]);
  const [costAmount, setCostAmount] = useState('');
  const [costYear, setCostYear] = useState(now.getFullYear());
  const [costMonth, setCostMonth] = useState(now.getMonth() + 1);
  const [savingCost, setSavingCost] = useState(false);

  function load() {
    setLoading(true);
    api
      .getDevelopers()
      .then(setDevelopers)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  // Cost total manual, cu luna de la care intra in vigoare.
  useEffect(() => {
    api.getTotalCosts().then(setCosts).catch((err) => setError(err.message));
  }, []);

  async function handleCostSubmit(e) {
    e.preventDefault();
    setSavingCost(true);
    try {
      setCosts(
        await api.setTotalCost({ year: costYear, month: costMonth, amount: Number(costAmount) || 0 })
      );
      setCostAmount('');
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingCost(false);
    }
  }

  async function removeCost(c) {
    try {
      setCosts(await api.deleteTotalCost(c.id));
    } catch (err) {
      setError(err.message);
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
        <h2>Cost total lunar</h2>
        <p className="muted">
          Costul total se aplica de la luna aleasa si ramane valabil in lunile urmatoare, pana la
          urmatoarea valoare introdusa. Lunile fara nicio valoare folosesc calculul vechi.
        </p>
        <form className="inline-form" onSubmit={handleCostSubmit}>
          <input
            type="number"
            min="0"
            placeholder="Cost total (EUR)"
            value={costAmount}
            onChange={(e) => setCostAmount(e.target.value)}
            style={{ width: '10rem' }}
            required
          />
          <span className="muted">de la</span>
          <select value={costMonth} onChange={(e) => setCostMonth(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {monthLabel(i + 1)}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="2000"
            max="2100"
            value={costYear}
            onChange={(e) => setCostYear(Number(e.target.value))}
            style={{ width: '6rem' }}
            required
          />
          <button type="submit" className="btn-primary" disabled={savingCost}>
            {savingCost ? 'Se salveaza...' : 'Salveaza'}
          </button>
        </form>
        {costs.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>In vigoare din</th>
                  <th>Cost total</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {costs.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {monthLabel(c.month)} {c.year}
                    </td>
                    <td>{formatMoney(c.amount)}</td>
                    <td className="actions-cell">
                      <button type="button" className="btn-danger-ghost" onClick={() => removeCost(c)}>
                        Sterge
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
