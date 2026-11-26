const tg = window.Telegram?.WebApp;
const $ = (id) => document.getElementById(id);
const inTelegram = Boolean(tg?.initData);

tg?.ready();
tg?.expand();

// ---- API: every request carries the signed initData ----------------------
async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `tma ${tg?.initData ?? ''}`, ...options.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('sesiunea Telegram e invalidă sau a expirat. Închide și redeschide aplicația.');
  if (res.status === 403) throw Object.assign(new Error(body.error), { blocked: body.error });
  if (!res.ok) throw new Error(body.error ?? `eroare HTTP ${res.status}`);
  return body;
}

// Romanian plural: 1 zi, 2–19 zile, 20+ de zile (and 101 zile, 120 de zile).
function plural(n, one, many) {
  if (n === 1) return `1 ${one}`;
  const r = n % 100;
  return r === 0 && n !== 0 || r >= 20 ? `${n} de ${many}` : `${n} ${many}`;
}

// ---- Date helpers (local calendar dates, no time zones involved) ---------
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const startOfToday = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };

function birthdayInfo(iso) {
  const birth = fromISO(iso);
  const today = startOfToday();
  let age = today.getFullYear() - birth.getFullYear();
  const thisYear = new Date(today.getFullYear(), birth.getMonth(), birth.getDate());
  if (today < thisYear) age--;
  let next = thisYear < today ? new Date(today.getFullYear() + 1, birth.getMonth(), birth.getDate()) : thisYear;
  const days = Math.round((next - today) / 86_400_000);
  return { birth, age, days, turning: age + (days === 0 ? 0 : 1) };
}

// ---- Day / month / year pickers -------------------------------------------
const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
  'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
const daysInMonth = (y, m) => new Date(y, m, 0).getDate(); // m is 1-based

function fillSelect(sel, items) {
  const placeholder = sel.options[0];
  sel.replaceChildren(placeholder, ...items.map(([value, label]) => new Option(label, value)));
}

function setupPickers() {
  const thisYear = new Date().getFullYear();
  fillSelect($('month'), MONTHS.map((name, i) => [i + 1, name]));
  fillSelect($('year'), Array.from({ length: thisYear - 1900 + 1 }, (_, i) => thisYear - i).map((y) => [y, y]));
  refreshDays();
}

// Day list follows the chosen month/year (31, 30, 29 or 28 days).
function refreshDays() {
  const m = Number($('month').value) || 1;
  const y = Number($('year').value) || 2000; // leap year, so 29 Feb stays available until a year is picked
  const max = $('month').value ? daysInMonth(y, m) : 31;
  const keep = Number($('day').value);
  fillSelect($('day'), Array.from({ length: max }, (_, i) => [i + 1, i + 1]));
  if (keep && keep <= max) $('day').value = String(keep);
}

/** @returns {{ iso: string } | { error: string }} */
function readDate() {
  const d = Number($('day').value), m = Number($('month').value), y = Number($('year').value);
  if (!d || !m || !y) return { error: 'Alege ziua, luna și anul.' };
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  if (fromISO(iso) > startOfToday()) return { error: 'Data nașterii nu poate fi în viitor.' };
  return { iso };
}

function writeDate(iso) {
  const [y, m, d] = iso ? iso.split('-').map(Number) : ['', '', ''];
  $('year').value = String(y);
  $('month').value = String(m);
  refreshDays();
  $('day').value = String(d);
}

setupPickers();

// ---- Views ---------------------------------------------------------------
const show = (id) => ['loading', 'ask', 'done', 'upcoming', 'blocked'].forEach((v) => ($(v).hidden = v !== id));

const BLOCKED = {
  no_group: ['Aproape gata!', 'Mai am nevoie de un pas: un administrator trebuie să mă adauge în grupul bisericii și să scrie acolo /setgroup. Revino puțin mai târziu! 🙂'],
  group_not_linked: ['Grupul nu folosește încă aplicația', 'Un administrator al acestui grup trebuie să scrie /setgroup în grup. Până atunci îți poți vedea data din conversația privată cu botul. 🙂'],
  not_member: ['Ne pare rău!', 'Aplicația e făcută pentru membrii grupului bisericii. Dacă faci parte din comunitate, roagă pe cineva să te adauge în grup și apoi revino. 🙏'],
};

function showBlocked(code) {
  show('blocked');
  tg?.MainButton.hide();
  tg?.BackButton.hide();
  const [title, text] = BLOCKED[code] ?? ['Acces restricționat', code];
  $('blocked-title').textContent = title;
  $('blocked-text').textContent = text;
}

function whenText(days) {
  if (days === 0) return 'azi 🎂';
  if (days === 1) return 'mâine';
  return `în ${plural(days, 'zi', 'zile')}`;
}

function personRow(p) {
  const li = document.createElement('li');
  if (p.daysUntil === 0) li.className = 'today';
  li.innerHTML = '<span class="who"><span class="name"></span><span class="date"></span></span><span class="when"></span>';
  li.querySelector('.name').textContent = p.isMe ? `${p.name} (tu)` : p.name;
  li.querySelector('.date').textContent = `${p.day} ${MONTHS[p.month - 1]}`;
  li.querySelector('.when').textContent = whenText(p.daysUntil);
  return li;
}

async function loadUpcoming() {
  try {
    const { groups } = await api('/api/birthdays');
    const cards = groups.map((g) => {
      const card = document.createElement('section');
      card.className = 'card';
      const h2 = document.createElement('h2');
      // With several groups, name each one; with one, the plain heading is enough.
      h2.textContent = groups.length > 1 ? `Zilele de naștere · ${g.title}` : 'Zilele de naștere care urmează';
      const ul = document.createElement('ul');
      ul.className = 'people';
      if (g.list.length) ul.replaceChildren(...g.list.map(personRow));
      else ul.innerHTML = '<li class="empty">Deocamdată ești doar tu aici! 🎉 Ceilalți vor apărea pe măsură ce își adaugă ziua.</li>';
      card.append(h2, ul);
      return card;
    });
    $('upcoming').replaceChildren(...cards);
    $('upcoming').hidden = false;
  } catch (err) {
    if (err.blocked) showBlocked(err.blocked);
  }
}

function showAsk(current) {
  show('ask');
  $('ask-title').textContent = current ? 'Schimbă data nașterii' : 'Când te-ai născut?';
  writeDate(current);
  $('error').textContent = '';
  if (current) tg?.BackButton.show();
  updateSaveButton();
  if (!inTelegram) $('save').hidden = false;
}

function showDone(iso) {
  show('done');
  tg?.MainButton.hide();
  tg?.BackButton.hide();
  const { birth, age, days } = birthdayInfo(iso);
  const name = tg?.initDataUnsafe?.user?.first_name;
  if (days === 0) {
    $('done-emoji').textContent = '🥳';
    $('countdown').textContent = `La mulți ani${name ? ', ' + name : ''}!`;
  } else {
    $('done-emoji').textContent = '🎂';
    $('countdown').textContent = days === 1 ? 'Mâine e ziua ta! 🎉' : `Mai sunt ${plural(days, 'zi', 'zile')} până la ziua ta`;
  }
  // Only on the birthday itself; other days show just the countdown.
  $('age').textContent = days === 0 ? `Azi împlinești ${plural(age, 'an', 'ani')}. Să ai o zi minunată! 💐` : '';
  $('age').hidden = days !== 0;
  $('born').textContent = `Data nașterii: ${birth.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  loadUpcoming();
}

// ---- Saving --------------------------------------------------------------
let savedDate = null;

function updateSaveButton() {
  const valid = 'iso' in readDate();
  if (!tg?.MainButton || !inTelegram) return;
  tg.MainButton.setText('Salvează');
  tg.MainButton.show();
  valid ? tg.MainButton.enable() : tg.MainButton.disable();
  tg.MainButton.color = valid ? tg.themeParams.button_color : tg.themeParams.hint_color;
}

async function save() {
  const picked = readDate();
  if (picked.error) {
    $('error').textContent = picked.error;
    tg?.HapticFeedback?.notificationOccurred('error');
    return;
  }
  const value = picked.iso;
  $('error').textContent = '';
  tg?.MainButton.showProgress();
  try {
    const { birthDate } = await api('/api/birthdate', { method: 'PUT', body: JSON.stringify({ birthDate: value }) });
    savedDate = birthDate;
    tg?.HapticFeedback?.notificationOccurred('success');
    showDone(birthDate);
  } catch (err) {
    if (err.blocked) return showBlocked(err.blocked);
    $('error').textContent = `Nu am putut salva: ${err.message}`;
    tg?.HapticFeedback?.notificationOccurred('error');
  } finally {
    tg?.MainButton.hideProgress();
  }
}

for (const id of ['day', 'month', 'year']) {
  $(id).addEventListener('change', () => {
    if (id !== 'day') refreshDays();
    const picked = readDate();
    // Warn about a future date as soon as all three are chosen; otherwise clear old errors.
    $('error').textContent = picked.error && $('day').value && $('month').value && $('year').value ? picked.error : '';
    tg?.HapticFeedback?.selectionChanged();
    updateSaveButton();
  });
}
$('form').addEventListener('submit', (e) => { e.preventDefault(); save(); });
tg?.MainButton.onClick(save);
$('change').onclick = () => showAsk(savedDate);
tg?.BackButton.onClick(() => savedDate && showDone(savedDate));

// ---- Start ---------------------------------------------------------------
if (!inTelegram) {
  showAsk(null);
  $('error').textContent = 'Deschide această pagină din botul de Telegram ca să-ți salvezi data nașterii.';
} else {
  api('/api/birthdate')
    .then(({ birthDate }) => {
      savedDate = birthDate;
      birthDate ? showDone(birthDate) : showAsk(null);
    })
    .catch((err) => {
      if (err.blocked) return showBlocked(err.blocked);
      showAsk(null);
      $('error').textContent = `Nu am putut încărca datele: ${err.message}`;
    });
}
