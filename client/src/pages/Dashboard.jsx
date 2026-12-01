import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { formatMoney, formatSignedMoney, monthLabel } from '../format.js';
import MonthPicker from '../components/MonthPicker.jsx';
import StatCard from '../components/StatCard.jsx';

const now = new Date();

export default function Dashboard() {
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [expensesInput, setExpensesInput] = useState('');
  const [expensesNoteInput, setExpensesNoteInput] = useState('');
  const [expensesDivisorInput, setExpensesDivisorInput] = useState('');
  const [savingExpenses, setSavingExpenses] = useState(false);

  // Totaluri pe anul curent (toate lunile cu date) - independent de luna aleasa mai jos.
  const [yearData, setYearData] = useState(null);
  const currentYear = now.getFullYear();

  function loadYearSummary() {
    api
      .getYearSummary(currentYear)
      .then(setYearData)
      .catch((err) => setError(err.message));
  }

  // Luna afisata acum - ca un raspuns intarziat pentru alta luna sa nu fie aplicat.
  const periodRef = useRef({ year, month });
  periodRef.current = { year, month };

  function loadSummary() {
    let cancelled = false;
    setLoading(true);
    api
      .getMonthlySummary(year, month)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError('');
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }

  useEffect(loadSummary, [year, month]);
  // Reincarcam si totalul anual cand se schimba luna (ex: ai adaugat date intre timp).
  useEffect(loadYearSummary, [year, month]);

  // Cheltuielile fixe (suma/nota/impartitorul) nu tin de luna selectata pe
  // Dashboard - le incarcam o singura data, separat, ca sa nu se resetaze la
  // navigarea intre luni ce ai scris dar n-ai apucat inca sa salvezi.
  useEffect(() => {
    api
      .getSettings()
      .then((res) => {
        setExpensesInput(String(res.fixed_monthly_expenses ?? 0));
        setExpensesNoteInput(res.fixed_expenses_note ?? '');
        setExpensesDivisorInput(String(res.fixed_expenses_divisor ?? 1));
      })
      .catch((err) => setError(err.message));
  }, []);

  // Seteaza starea "incasat" a unei sume direct in datele afisate, fara sa
  // atingem restul paginii (nu trecem prin "Se incarca...").
  function setEntryPaidLocally(entryId, paid) {
    setData((prev) =>
      prev && {
        ...prev,
        rows: prev.rows.map((row) => ({
          ...row,
          entries: row.entries.map((e) => (e.id === entryId ? { ...e, paid } : e)),
        })),
      }
    );
  }

  // Bifa se schimba imediat (optimist), apoi cererea merge in fundal si cifrele
  // (incasat / profit realizat) se actualizeaza din raspunsul serverului, fara
  // reincarcarea paginii. Daca cererea esueaza, bifa revine la starea anterioara.
  async function togglePaid(entry) {
    const nextPaid = !entry.paid;
    setEntryPaidLocally(entry.id, nextPaid);
    try {
      await api.setRevenuePaid(entry.project_id, entry.id, nextPaid);
      const [fresh, freshYear] = await Promise.all([
        api.getMonthlySummary(year, month),
        api.getYearSummary(currentYear),
      ]);
      // Ignoram raspunsul daca intre timp ai schimbat luna afisata.
      if (periodRef.current.year === year && periodRef.current.month === month) {
        setData(fresh);
      }
      setYearData(freshYear);
      setError('');
    } catch (err) {
      setEntryPaidLocally(entry.id, entry.paid);
      setError(err.message);
    }
  }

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
      loadSummary();
      loadYearSummary();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingExpenses(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Dashboard lunar</h1>
        <MonthPicker
          year={year}
          month={month}
          onChange={(y, m) => {
            setYear(y);
            setMonth(m);
          }}
        />
      </div>

      {error && <p className="error-text">{error}</p>}
      {loading && <p>Se incarca...</p>}

      {data && !loading && (
        <>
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
                <span className="muted">= {formatMoney(data.overhead_share)} / programator</span>
              </div>
            </form>
          </div>

          {yearData && (
            <div className="card year-card">
              <h2>
                Total {yearData.year}{' '}
                <span className="muted year-card-sub">
                  (
                  {yearData.through_month >= 1
                    ? `pana la ${monthLabel(yearData.through_month)}, ${yearData.months_count} ${yearData.months_count === 1 ? 'luna' : 'luni'} cu date`
                    : 'nicio luna incheiata inca'}
                  )
                </span>
              </h2>
              <div className="year-card-values">
                <StatCard
                  label="Profit total proiectat"
                  value={formatMoney(yearData.profit)}
                  tone={yearData.profit >= 0 ? 'positive' : 'negative'}
                />
                <StatCard
                  label="Profit total realizat"
                  value={formatMoney(yearData.realized_profit)}
                  tone={yearData.realized_profit >= 0 ? 'positive' : 'negative'}
                />
              </div>
            </div>
          )}

          <div className="stat-row">
            <StatCard
              label="Venit total"
              value={formatMoney(data.totals.income)}
              note={`Din care ${formatMoney(data.recurring_income)} din mentenanta/incasari recurente`}
            />
            <StatCard
              label="Fata de tinta (total)"
              value={formatSignedMoney(data.totals.income_deficit)}
              tone={data.totals.income_deficit < 0 ? 'negative' : 'positive'}
              note="Sunt adunate doar sumele sub tinta (minusurile) - surplusurile nu se scad din total."
            />
            <StatCard
              label="Cost total"
              value={formatMoney(data.totals.cost)}
              note={`${formatMoney(data.totals.salary_cost)} salarii + ${formatMoney(data.fixed_monthly_expenses)} cheltuieli fixe (o singura data, nu per programator).`}
            />
            <StatCard
              label="Profit total proiectat"
              value={formatMoney(data.totals.profit)}
              tone={data.totals.profit >= 0 ? 'positive' : 'negative'}
            />
            <StatCard
              label="Profit total realizat"
              value={formatMoney(data.totals.realized_profit)}
              tone={data.totals.realized_profit >= 0 ? 'positive' : 'negative'}
              note={`${formatMoney(data.totals.collected)} incasat din ${formatMoney(data.totals.income)}, minus costul total.`}
            />
          </div>

          <div className="card">
            <h2>Detaliu pe programatori</h2>
            {data.rows.length === 0 ? (
              <p className="muted">Adauga programatori si proiecte ca sa vezi cifre aici.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Programator</th>
                      <th>Venit atribuit</th>
                      <th>Peste tinta</th>
                      <th>Sub tinta</th>
                      <th>Salariu</th>
                      <th>Cheltuieli fixe</th>
                      <th>Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <tr key={row.developer_id}>
                        <td>
                          <Link to={`/developers/${row.developer_id}`}>{row.name}</Link>
                          {row.entries.length > 0 && (
                            <div className="dev-project-list">
                              {row.entries.map((e) => (
                                <label key={e.id} className="paid-entry">
                                  <input
                                    type="checkbox"
                                    checked={e.paid}
                                    onChange={() => togglePaid(e)}
                                    title={e.paid ? 'Incasat - click pentru a debifa' : 'Bifeaza cand e incasat'}
                                  />
                                  <Link to={`/projects/${e.project_id}`}>{e.project_name}</Link>
                                  <span className="muted">{formatMoney(e.amount)}</span>
                                  {e.paid && <span className="text-positive">✓</span>}
                                </label>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="text-bold">{formatMoney(row.income)}</td>
                        <td
                          className={row.income_surplus > 0 ? 'text-positive' : 'muted'}
                          title={`Tinta: ${formatMoney(row.income_target)}`}
                        >
                          {formatSignedMoney(row.income_surplus)}
                        </td>
                        <td
                          className={row.income_deficit < 0 ? 'text-negative' : 'muted'}
                          title={`Tinta: ${formatMoney(row.income_target)}`}
                        >
                          {formatSignedMoney(row.income_deficit)}
                        </td>
                        <td>{formatMoney(row.salary_cost)}</td>
                        <td>{formatMoney(row.overhead_share)}</td>
                        <td className={row.profit >= 0 ? 'text-positive' : 'text-negative'}>
                          {formatMoney(row.profit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
