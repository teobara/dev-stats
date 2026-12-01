import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { formatMoney } from '../format.js';

const emptyForm = { name: '', client: '', description: '', is_recurring: false };

// Litere mici, fara diacritice (ă/â/î/ș/ț) - ca "mentenanta" sa gaseasca "Mentenanță".
function normalizeText(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Suma totala, plus - daca a contribuit mai mult de un programator - cine cat
// a adus, intre paranteze. Cu un singur programator (sau zero), doar suma.
function revenueLine(label, total, byDeveloper) {
  const breakdown =
    byDeveloper.length > 1
      ? ` (${byDeveloper.map((d) => `${d.name} ${formatMoney(d.amount)}`).join(', ')})`
      : '';
  return (
    <div className="project-total">
      {label}: {formatMoney(total)}
      {breakdown}
    </div>
  );
}

export default function Projects() {
  const [projects, setProjects] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  function load() {
    setLoading(true);
    api
      .getProjects()
      .then(setProjects)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  // Filtrare pe masura ce scrii: fara diferenta intre litere mari/mici si fara
  // diacritice; cauta in numele proiectului, client, descriere si programatori.
  const filteredProjects = useMemo(() => {
    const q = normalizeText(search.trim());
    if (!q) return projects;
    return projects.filter((p) =>
      normalizeText(
        [p.name, p.client, p.description, ...p.developers.map((d) => d.name)].filter(Boolean).join(' ')
      ).includes(q)
    );
  }, [projects, search]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      await api.createProject(form);
      setForm(emptyForm);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(project) {
    if (!window.confirm(`Stergi proiectul "${project.name}"? Se sterg si alocarile si veniturile lui.`)) return;
    try {
      await api.deleteProject(project.id);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Proiecte</h1>
      </div>

      {error && <p className="error-text">{error}</p>}

      <div className="card">
        <h2>Adauga proiect</h2>
        <form className="inline-form" onSubmit={handleSubmit}>
          <input
            placeholder="Nume proiect"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <input
            placeholder="Client (optional)"
            value={form.client}
            onChange={(e) => setForm({ ...form, client: e.target.value })}
          />
          <input
            placeholder="Descriere (optional)"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={form.is_recurring}
              onChange={(e) => setForm({ ...form, is_recurring: e.target.checked })}
            />
            Recurent
          </label>
          <button type="submit" className="btn-primary">
            Adauga
          </button>
        </form>
      </div>

      <div className="card">
        {loading && <p>Se incarca...</p>}
        {!loading && projects.length === 0 && <p className="muted">Nu ai adaugat inca niciun proiect.</p>}
        {!loading && projects.length > 0 && (
          <input
            type="search"
            className="list-search"
            placeholder="Cauta proiect (nume, client, programator)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Cauta proiect"
          />
        )}
        {!loading && projects.length > 0 && filteredProjects.length === 0 && (
          <p className="muted">Niciun proiect nu se potriveste cu „{search.trim()}”.</p>
        )}
        {!loading && filteredProjects.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Proiect</th>
                  <th>Programatori</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredProjects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link to={`/projects/${p.id}`}>{p.name}</Link>
                      {Boolean(p.is_recurring) && <span className="badge badge-active">Recurent</span>}
                      {revenueLine('Luna aceasta', p.current_month_revenue, p.current_month_revenue_by_developer)}
                      {revenueLine('Total', p.total_revenue, p.total_revenue_by_developer)}
                    </td>
                    <td className="muted">
                      {p.developers.length === 0 ? '-' : p.developers.map((d) => d.name).join(', ')}
                    </td>
                    <td className="actions-cell">
                      <button type="button" className="btn-danger-ghost" onClick={() => remove(p)}>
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
    </div>
  );
}
