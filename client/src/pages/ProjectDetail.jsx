import { Fragment, useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { formatMoney, monthLabel } from '../format.js';

const now = new Date();
const emptyRevenueForm = {
  developer_id: '',
  fromYear: now.getFullYear(),
  fromMonth: now.getMonth() + 1,
  toYear: now.getFullYear(),
  toMonth: now.getMonth() + 1,
  amount: '',
  note: '',
};

// Enumera toate lunile (an, luna) intre start si sfarsit, inclusiv - util cand
// un proiect are aceeasi suma lunara pe mai multe luni la rand, ca sa nu le
// introduci una cate una. Plafonat la 36 de luni, ca protectie.
function monthsInRange(fromYear, fromMonth, toYear, toMonth) {
  const months = [];
  let y = fromYear;
  let m = fromMonth;
  while ((y < toYear || (y === toYear && m <= toMonth)) && months.length < 36) {
    months.push({ year: y, month: m });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export default function ProjectDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [allDevelopers, setAllDevelopers] = useState([]);
  const [error, setError] = useState('');

  const [assignDeveloperId, setAssignDeveloperId] = useState('');
  const [revenueForm, setRevenueForm] = useState(emptyRevenueForm);
  const [editingEntry, setEditingEntry] = useState(null);

  function load() {
    api.getProject(id).then(setProject).catch((err) => setError(err.message));
    api.getDevelopers().then(setAllDevelopers).catch((err) => setError(err.message));
  }

  useEffect(load, [id]);

  const unassignedDevelopers = allDevelopers.filter(
    (d) => !project?.developers.some((pd) => pd.id === d.id)
  );

  // Grupam istoricul pe luna, ca sa aratam si un total incasat de proiect in luna aia
  // (suma tuturor programatorilor), pe langa fiecare suma individuala.
  const revenueByMonth = useMemo(() => {
    if (!project) return [];
    const groups = new Map();
    for (const r of project.revenue) {
      const key = `${r.year}-${r.month}`;
      if (!groups.has(key)) groups.set(key, { year: r.year, month: r.month, entries: [], total: 0 });
      const g = groups.get(key);
      g.entries.push(r);
      g.total += r.amount;
    }
    return Array.from(groups.values());
  }, [project]);

  async function handleAssign(e) {
    e.preventDefault();
    if (!assignDeveloperId) return;
    try {
      await api.assignDeveloper(id, Number(assignDeveloperId));
      setAssignDeveloperId('');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeAssignment(developerId) {
    if (!window.confirm('Elimini acest programator de pe proiect? Istoricul lui de venituri pe acest proiect ramane.')) return;
    try {
      await api.removeAssignment(id, developerId);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRevenueSubmit(e) {
    e.preventDefault();
    if (!revenueForm.developer_id) {
      setError('Alege un programator.');
      return;
    }

    const { fromYear, fromMonth, toYear, toMonth } = revenueForm;
    if (toYear < fromYear || (toYear === fromYear && toMonth < fromMonth)) {
      setError('Luna de sfarsit e inainte de luna de inceput.');
      return;
    }

    const months = monthsInRange(fromYear, fromMonth, toYear, toMonth);
    const developerId = Number(revenueForm.developer_id);
    const amount = Number(revenueForm.amount) || 0;

    try {
      // Aceeasi suma, pentru fiecare luna din interval, una cate una. Fiecare e o
      // inregistrare NOUA - o suma existenta in aceeasi luna ramane neschimbata.
      // La editare, prima luna actualizeaza suma editata (nu se dubleaza); lunile
      // in plus din interval se adauga ca sume noi.
      for (const [i, { year, month }] of months.entries()) {
        const payload = {
          developer_id: developerId,
          year,
          month,
          amount,
          note: revenueForm.note,
        };
        if (editingEntry && i === 0) {
          await api.updateProjectRevenue(id, editingEntry.id, payload);
        } else {
          await api.addProjectRevenue(id, payload);
        }
      }
      // Pastram acelasi interval selectat - util cand mai adaugi un programator
      // pentru aceleasi luni (doar schimbi programatorul si suma).
      setRevenueForm({ ...emptyRevenueForm, fromYear, fromMonth, toYear, toMonth });
      setEditingEntry(null);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  // Reumple formularul de mai sus cu valorile unei sume deja existente, ca s-o
  // poti schimba (suma si/sau durata - extinzi "pana la" ca sa adaugi luni in
  // plus la aceeasi suma; ca sa scurtezi, stergi individual lunile in plus).
  function startEdit(entry) {
    setRevenueForm({
      developer_id: String(entry.developer_id),
      fromYear: entry.year,
      fromMonth: entry.month,
      toYear: entry.year,
      toMonth: entry.month,
      amount: String(entry.amount),
      note: entry.note || '',
    });
    setEditingEntry(entry);
    setError('');
    document.getElementById('revenue-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function cancelEdit() {
    setRevenueForm(emptyRevenueForm);
    setEditingEntry(null);
  }

  async function removeRevenue(entryId) {
    if (!window.confirm('Stergi aceasta suma?')) return;
    try {
      await api.deleteProjectRevenue(id, entryId);
      if (editingEntry && editingEntry.id === entryId) cancelEdit();
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeProject() {
    if (!window.confirm(`Stergi proiectul "${project.name}"?`)) return;
    try {
      await api.deleteProject(id);
      navigate('/projects');
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleRecurring() {
    try {
      await api.updateProject(id, { is_recurring: project.is_recurring ? 0 : 1 });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!project) {
    return <div className="page">{error ? <p className="error-text">{error}</p> : <p>Se incarca...</p>}</div>;
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>{project.name}</h1>
        <div className="inline-form">
          <label className="checkbox-label">
            <input type="checkbox" checked={Boolean(project.is_recurring)} onChange={toggleRecurring} />
            Recurent (mentenanta / incasari care se repeta)
          </label>
          <button type="button" className="btn-danger-ghost" onClick={removeProject}>
            Sterge proiect
          </button>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}

      <div className="card">
        <h2>Programatori alocati</h2>
        <p className="muted">
          Fiecare programator alocat aici poate primi propria suma, separata, in fiecare luna (mai
          jos). Un proiect cu mai multi programatori are o suma pentru fiecare dintre ei.
        </p>
        {project.developers.length === 0 && <p className="muted">Niciun programator alocat inca.</p>}
        {project.developers.length > 0 && (
          <ul className="plain-list">
            {project.developers.map((d) => (
              <li key={d.id} className="list-row">
                <span>{d.name}</span>
                <button type="button" className="btn-danger-ghost" onClick={() => removeAssignment(d.id)}>
                  Elimina
                </button>
              </li>
            ))}
          </ul>
        )}

        {unassignedDevelopers.length > 0 && (
          <form className="inline-form" onSubmit={handleAssign} style={{ marginTop: '1rem' }}>
            <select
              value={assignDeveloperId}
              onChange={(e) => setAssignDeveloperId(e.target.value)}
              required
            >
              <option value="">Alege programator...</option>
              {unassignedDevelopers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-primary">
              Aloca pe proiect
            </button>
          </form>
        )}
      </div>

      <div className="card" id="revenue-form-card">
        <h2>{editingEntry ? 'Editeaza suma lunara' : 'Adauga suma lunara'}</h2>
        <p className="muted">
          {editingEntry ? (
            <>
              Modifici suma lui <strong>{editingEntry.developer_name}</strong> pentru{' '}
              {monthLabel(editingEntry.month)} {editingEntry.year}. Extinde "pana la" ca sa adaugi
              si lunile urmatoare cu aceeasi suma; ca sa scurtezi un interval, sterge individual
              lunile in plus mai jos.
            </>
          ) : (
            <>
              Suma incasata datorita acestui programator, pe acest proiect. Poti alege un interval
              de mai multe luni (de la / pana la) daca proiectul are aceeasi suma in fiecare luna
              din interval - se adauga cate o inregistrare pentru fiecare luna. Poti adauga mai
              multe sume pentru acelasi programator in aceeasi luna: o suma noua nu o inlocuieste
              pe cea existenta (ca s-o schimbi, foloseste "Editeaza" din istoric).
            </>
          )}
        </p>
        {project.developers.length === 0 ? (
          <p className="muted">Aloca mai intai un programator pe proiect, ca sa poti adauga o suma.</p>
        ) : (
          <form className="inline-form" onSubmit={handleRevenueSubmit}>
            <select
              value={revenueForm.developer_id}
              onChange={(e) => setRevenueForm({ ...revenueForm, developer_id: e.target.value })}
              required
            >
              <option value="">Programator...</option>
              {project.developers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <span className="muted">de la</span>
            <select
              value={revenueForm.fromMonth}
              onChange={(e) => setRevenueForm({ ...revenueForm, fromMonth: Number(e.target.value) })}
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={revenueForm.fromYear}
              onChange={(e) => setRevenueForm({ ...revenueForm, fromYear: Number(e.target.value) })}
              style={{ width: '6rem' }}
            />
            <span className="muted">pana la</span>
            <select
              value={revenueForm.toMonth}
              onChange={(e) => setRevenueForm({ ...revenueForm, toMonth: Number(e.target.value) })}
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={revenueForm.toYear}
              onChange={(e) => setRevenueForm({ ...revenueForm, toYear: Number(e.target.value) })}
              style={{ width: '6rem' }}
            />
            <input
              type="number"
              placeholder="Suma (EUR)"
              value={revenueForm.amount}
              onChange={(e) => setRevenueForm({ ...revenueForm, amount: e.target.value })}
              required
            />
            <input
              placeholder="Nota (optional)"
              value={revenueForm.note}
              onChange={(e) => setRevenueForm({ ...revenueForm, note: e.target.value })}
            />
            <button type="submit" className="btn-primary">
              {editingEntry ? 'Actualizeaza' : 'Salveaza'}
            </button>
            {editingEntry && (
              <button type="button" className="btn-link" onClick={cancelEdit}>
                Anuleaza
              </button>
            )}
          </form>
        )}
      </div>

      <div className="card">
        <h2>Istoric venituri</h2>
        {revenueByMonth.length === 0 && <p className="muted">Nu exista inca venituri inregistrate.</p>}
        {revenueByMonth.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Luna</th>
                  <th>Programator</th>
                  <th>Suma</th>
                  <th>Nota</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {revenueByMonth.map((group) => (
                  <Fragment key={`${group.year}-${group.month}`}>
                    {group.entries.map((r, idx) => (
                      <tr key={r.id}>
                        <td>{idx === 0 ? `${monthLabel(group.month)} ${group.year}` : ''}</td>
                        <td>{r.developer_name}</td>
                        <td>{formatMoney(r.amount)}</td>
                        <td className="muted">{r.note || '-'}</td>
                        <td className="actions-cell">
                          <button type="button" className="btn-link" onClick={() => startEdit(r)}>
                            Editeaza
                          </button>
                          <button
                            type="button"
                            className="btn-danger-ghost"
                            onClick={() => removeRevenue(r.id)}
                          >
                            Sterge
                          </button>
                        </td>
                      </tr>
                    ))}
                    {group.entries.length > 1 && (
                      <tr key={`${group.year}-${group.month}-total`} className="total-row">
                        <td></td>
                        <td>Total luna</td>
                        <td>{formatMoney(group.total)}</td>
                        <td></td>
                        <td></td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
