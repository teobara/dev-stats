// Daca variabilele BOOTSTRAP_USERNAME / BOOTSTRAP_PASSWORD sunt setate si acel
// utilizator nu exista inca, il creeaza automat la pornirea serverului (rol admin).
// La fel BOOTSTRAP_RESTRICTED_USERNAME / BOOTSTRAP_RESTRICTED_PASSWORD, dar cu
// rolul 'restricted' (fara cartoanele de totaluri din Dashboard, fara pagina
// Programatori, setari si backup).
//
// Util pe Railway (sau orice mediu fara acces usor la o consola/CLI ca sa rulezi
// manual set-password.js) - setezi variabilele din dashboard, faci
// (re)deploy, si utilizatorii sunt creati automat. Parolele ajung doar in
// variabilele de mediu, nu in cod/git.
//
// E sigur sa lasi variabilele setate permanent dupa aceea: daca utilizatorul deja
// exista, functia nu face nimic - nu ii reseteaza parola sau rolul la fiecare restart.
const db = require('./db');
const { hashPassword } = require('./lib/passwords');

function ensureUser(username, password, role, label) {
  if (!username || !password) return;

  const existing = db
    .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
    .get(username);
  if (existing) return;

  const { hash, salt } = hashPassword(password);
  db.prepare(
    'INSERT INTO users (username, password_hash, password_salt, role) VALUES (?, ?, ?, ?)'
  ).run(username, hash, salt, role);

  console.log(`Utilizator ${label} creat: "${username}" (rol: ${role}).`);
}

function runBootstrap() {
  ensureUser(process.env.BOOTSTRAP_USERNAME, process.env.BOOTSTRAP_PASSWORD, 'admin', 'bootstrap');
  ensureUser(
    process.env.BOOTSTRAP_RESTRICTED_USERNAME,
    process.env.BOOTSTRAP_RESTRICTED_PASSWORD,
    'restricted',
    'bootstrap restrictionat'
  );
}

module.exports = { runBootstrap };
