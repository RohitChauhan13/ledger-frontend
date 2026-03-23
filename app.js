'use strict';

const API = 'https://ledger-backend-rxgo.onrender.com';  

const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

function fmt(n) {
  return '₹ ' + parseFloat(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtDate(str) {
  if (!str) return '—';
  const d = new Date(str + (str.includes('T') ? '' : 'T00:00:00'));
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function setLoading(btn, loading) {
  const text = btn.querySelector('.btn-text');
  const loader = btn.querySelector('.btn-loader');
  btn.disabled = loading;
  if (text) text.style.display = loading ? 'none' : '';
  if (loader) loader.classList.toggle('hidden', !loading);
}

function showAlert(el, msg, type = 'error') {
  el.textContent = msg;
  el.className = type === 'error' ? 'alert-error' : 'alert-success';
}

function clearAlert(el) {
  el.textContent = '';
  el.className = 'hidden';
}

function clearFieldError(inputEl, errEl) {
  inputEl && inputEl.classList.remove('error');
  if (errEl) errEl.textContent = '';
}

function setFieldError(inputEl, errEl, msg) {
  inputEl && inputEl.classList.add('error');
  if (errEl) errEl.textContent = msg;
}

async function api(path, opts = {}) {
  try {
    const res = await fetch(API + path, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({ success: false, message: 'Invalid server response.' }));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { success: false, message: 'Network error. Please check your connection.' } };
  }
}

/* ── State ───────────────────────────────────────────────── */
let currentUser = null;
let selectedEntryId = null;
let currentEntries = [];

/* ══════════════════════════════════════════════════════════
   BOOT
   ══════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', async () => {
  setTopbarDate();
  bindGlobalEvents();
  await checkSession();
});

function setTopbarDate() {
  const el = $('#topbar-date');
  if (el) {
    el.textContent = new Date().toLocaleDateString('en-IN', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    });
  }
}

async function checkSession() {
  const { ok, data } = await api('/api/auth/me');
  if (ok && data.success) {
    currentUser = { id: data.userId, username: data.username };
    enterApp();
  } else {
    enterLogin();
  }
}

function enterLogin() {
  $('#page-login').classList.add('active');
  $('#page-app').classList.remove('active');
  setTimeout(() => $('#login-username').focus(), 50);
}

function enterApp() {
  $('#page-login').classList.remove('active');
  $('#page-app').classList.add('active');
  $('#sidebar-username').textContent = currentUser?.username || '';
  switchTab('entry');
}

/* ══════════════════════════════════════════════════════════
   GLOBAL EVENT BINDINGS
   ══════════════════════════════════════════════════════════ */
function bindGlobalEvents() {
  /* ── Login ── */
  $('#form-login').addEventListener('submit', handleLogin);

  /* ── Logout ── */
  $('#btn-logout').addEventListener('click', handleLogout);

  /* ── Sidebar toggle (mobile) ── */
  $('#btn-sidebar-open').addEventListener('click', () => {
    $('#sidebar').classList.add('open');
  });
  $('#btn-sidebar-close').addEventListener('click', () => {
    $('#sidebar').classList.remove('open');
  });
  // Close sidebar when clicking outside on mobile
  document.addEventListener('click', (e) => {
    const sidebar = $('#sidebar');
    const openBtn = $('#btn-sidebar-open');
    if (
      sidebar.classList.contains('open') &&
      !sidebar.contains(e.target) &&
      e.target !== openBtn
    ) {
      sidebar.classList.remove('open');
    }
  });

  /* ── Nav tabs ── */
  $$('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
      $('#sidebar').classList.remove('open');
    });
  });

  /* ── Entry form ── */
  $('#form-entry').addEventListener('submit', handleEntrySubmit);
  $('#btn-preview').addEventListener('click', handlePreview);

  // Show/hide "Other price" input dynamically
  $('#f-other').addEventListener('input', toggleOtherPrice);

  /* ── History ── */
  $('#btn-filter').addEventListener('click', () => loadHistory(true));
  $('#btn-filter-clear').addEventListener('click', () => {
    $('#h-start').value = '';
    $('#h-end').value = '';
    loadHistory(false);
  });

  /* ── Rates ── */
  $('#form-rates').addEventListener('submit', handleRatesSave);

  /* ── Modal ── */
  $('#btn-modal-close').addEventListener('click', closeModal);
  $('#btn-modal-cancel').addEventListener('click', closeModal);
  $('#modal-overlay').addEventListener('click', (e) => {
    if (e.target === $('#modal-overlay')) closeModal();
  });
  $('#btn-delete-entry').addEventListener('click', handleDeleteEntry);

  // ESC closes modal
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

function toggleOtherPrice() {
  const val = parseFloat($('#f-other').value) || 0;
  const wrap = $('#other-price-wrap');
  wrap.style.display = val > 0 ? '' : 'none';
  if (val <= 0) {
    $('#f-other-price').value = '';
    clearFieldError($('#f-other-price'), $('#err-other-price'));
  }
}

/* ══════════════════════════════════════════════════════════
   AUTH
   ══════════════════════════════════════════════════════════ */
async function handleLogin(e) {
  e.preventDefault();

  const usernameEl = $('#login-username');
  const passwordEl = $('#login-password');
  const errU = $('#err-login-username');
  const errP = $('#err-login-password');
  const globalErr = $('#login-global-error');
  const btn = $('#btn-login');

  clearFieldError(usernameEl, errU);
  clearFieldError(passwordEl, errP);
  clearAlert(globalErr);

  let valid = true;
  if (!usernameEl.value.trim()) {
    setFieldError(usernameEl, errU, 'Username is required.');
    valid = false;
  }
  if (!passwordEl.value) {
    setFieldError(passwordEl, errP, 'Password is required.');
    valid = false;
  }
  if (!valid) return;

  setLoading(btn, true);

  const { ok, data } = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      username: usernameEl.value.trim(),
      password: passwordEl.value,
    }),
  });

  setLoading(btn, false);

  if (ok && data.success) {
    currentUser = { username: data.username };
    passwordEl.value = '';
    enterApp();
  } else {
    showAlert(globalErr, data.message || 'Login failed. Please try again.');
  }
}

async function handleLogout() {
  await api('/api/auth/logout', { method: 'POST' });
  currentUser = null;
  enterLogin();
}

/* ══════════════════════════════════════════════════════════
   TAB SWITCHING
   ══════════════════════════════════════════════════════════ */
function switchTab(tab) {
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));

  const titles = { entry: 'New Entry', history: 'History', rates: 'Rates Config' };
  $('#topbar-title').textContent = titles[tab] || tab;

  if (tab === 'history') loadHistory(false);
  if (tab === 'rates') loadRatesForm();
}

/* ══════════════════════════════════════════════════════════
   ENTRY FORM
   ══════════════════════════════════════════════════════════ */
function getEntryPayload() {
  return {
    start_date: $('#start-date').value,
    end_date: $('#end-date').value,
    awak: $('#f-awak').value || 0,
    jawak: $('#f-jawak').value || 0,
    varning: $('#f-varning').value || 0,
    dock_awak: $('#f-dock-awak').value || 0,
    dock_jawak: $('#f-dock-jawak').value || 0,
    checkbox_flag: $('#f-checkbox').value || 0,
    panni: $('#f-panni').value || 0,
    potti_5: $('#f-potti5').value || 0,
    potti_10: $('#f-potti10').value || 0,
    solapur: $('#f-solapur').value || 0,
    kishan_dock_awak: $('#f-kishan').value || 0,
    other_value: $('#f-other').value || 0,
    other_price: $('#f-other-price').value || null,
  };
}

// Map of [dataKey, inputSelector, errorSelector]
const ENTRY_NUMERIC_MAP = [
  ['awak', '#f-awak', '#err-awak'],
  ['jawak', '#f-jawak', '#err-jawak'],
  ['varning', '#f-varning', '#err-varning'],
  ['dock_awak', '#f-dock-awak', '#err-dock-awak'],
  ['dock_jawak', '#f-dock-jawak', '#err-dock-jawak'],
  ['checkbox_flag', '#f-checkbox', '#err-checkbox'],
  ['panni', '#f-panni', '#err-panni'],
  ['potti_5', '#f-potti5', '#err-potti5'],
  ['potti_10', '#f-potti10', '#err-potti10'],
  ['solapur', '#f-solapur', '#err-solapur'],
  ['kishan_dock_awak', '#f-kishan', '#err-kishan'],
  ['other_value', '#f-other', '#err-other'],
];

function validateEntryForm(payload) {
  // Clear all errors first
  clearFieldError($('#start-date'), $('#err-start-date'));
  clearFieldError($('#end-date'), $('#err-end-date'));
  ENTRY_NUMERIC_MAP.forEach(([, inp, err]) => clearFieldError($(inp), $(err)));
  clearFieldError($('#f-other-price'), $('#err-other-price'));

  let valid = true;

  // Dates
  if (!payload.start_date) {
    setFieldError($('#start-date'), $('#err-start-date'), 'Start date is required.');
    valid = false;
  }
  if (!payload.end_date) {
    setFieldError($('#end-date'), $('#err-end-date'), 'End date is required.');
    valid = false;
  }
  if (
    payload.start_date && payload.end_date &&
    new Date(payload.end_date) < new Date(payload.start_date)
  ) {
    setFieldError($('#end-date'), $('#err-end-date'), 'End date must be on or after start date.');
    valid = false;
  }

  // Numerics
  ENTRY_NUMERIC_MAP.forEach(([key, inp, err]) => {
    const raw = payload[key];
    if (raw !== '' && raw !== null && raw !== undefined && raw !== 0 && raw !== '0') {
      const n = parseFloat(raw);
      if (isNaN(n) || n < 0) {
        setFieldError($(inp), $(err), 'Must be ≥ 0.');
        valid = false;
      }
    }
  });

  // Other price (optional but must be valid number if given)
  if (parseFloat(payload.other_value) > 0 && payload.other_price !== null && payload.other_price !== '') {
    const n = parseFloat(payload.other_price);
    if (isNaN(n) || n < 0) {
      setFieldError($('#f-other-price'), $('#err-other-price'), 'Must be a non-negative number.');
      valid = false;
    }
  }

  return valid;
}

async function handlePreview() {
  const payload = getEntryPayload();
  clearAlert($('#entry-global-error'));

  const btn = $('#btn-preview');
  setLoading(btn, true);

  const { ok, data } = await api('/api/entries/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  setLoading(btn, false);

  if (ok && data.success) {
    $('#prev-private').textContent = fmt(data.data.private_total);
    $('#prev-public').textContent = fmt(data.data.public_total);
    $('#prev-commission').textContent = fmt(data.data.commission_total);
    $('#preview-card').style.display = '';
  } else {
    const msg = data.errors
      ? data.errors.map(er => er.msg).join(' • ')
      : (data.message || 'Preview failed.');
    showAlert($('#entry-global-error'), msg);
    $('#preview-card').style.display = 'none';
  }
}

async function handleEntrySubmit(e) {
  e.preventDefault();

  clearAlert($('#entry-global-error'));
  clearAlert($('#entry-success'));

  const payload = getEntryPayload();
  if (!validateEntryForm(payload)) return;

  const btn = $('#btn-submit-entry');
  setLoading(btn, true);

  const { ok, data } = await api('/api/entries', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  setLoading(btn, false);

  if (ok && data.success) {
    const d = data.data;
    showAlert(
      $('#entry-success'),
      `Entry saved successfully! — Private: ${fmt(d.private_total)} | Public: ${fmt(d.public_total)} | Commission: ${fmt(d.commission_total)}`,
      'success'
    );
    resetEntryForm();
    setTimeout(() => clearAlert($('#entry-success')), 6000);
  } else {
    const msg = data.errors
      ? data.errors.map(er => er.msg).join(' • ')
      : (data.message || 'Failed to save entry.');
    showAlert($('#entry-global-error'), msg);
  }
}

function resetEntryForm() {
  $('#form-entry').reset();
  $('#other-price-wrap').style.display = 'none';
  $('#preview-card').style.display = 'none';
  // Clear all field errors
  ENTRY_NUMERIC_MAP.forEach(([, inp, err]) => clearFieldError($(inp), $(err)));
  clearFieldError($('#start-date'), $('#err-start-date'));
  clearFieldError($('#end-date'), $('#err-end-date'));
}

/* ══════════════════════════════════════════════════════════
   HISTORY
   ══════════════════════════════════════════════════════════ */
async function loadHistory(useFilter) {
  const list = $('#history-list');
  const loading = $('#history-loading');
  const empty = $('#history-empty');

  list.innerHTML = '';
  loading.classList.remove('hidden');
  empty.classList.add('hidden');

  let url = '/api/entries';
  if (useFilter) {
    const s = $('#h-start').value;
    const e = $('#h-end').value;
    if (s && e) {
      url += `?start_date=${encodeURIComponent(s)}&end_date=${encodeURIComponent(e)}`;
    }
  }

  const { ok, data } = await api(url);
  loading.classList.add('hidden');

  if (!ok || !data.success) {
    list.innerHTML = `<div class="alert-error">${data.message || 'Failed to load entries.'}</div>`;
    return;
  }

  currentEntries = data.data || [];

  if (currentEntries.length === 0) {
    empty.classList.remove('hidden');
    return;
  }

  const fragment = document.createDocumentFragment();
  currentEntries.forEach(entry => {
    const card = createEntryCard(entry);
    fragment.appendChild(card);
  });
  list.appendChild(fragment);
}

function createEntryCard(entry) {
  const card = document.createElement('div');
  card.className = 'entry-card';
  card.dataset.id = entry.id;

  card.innerHTML = `
    <div>
      <div class="entry-dates">${fmtDate(entry.start_date)} &rarr; ${fmtDate(entry.end_date)}</div>
      <div class="entry-meta">Recorded on ${fmtDate(entry.created_at)}</div>
    </div>
    <div class="entry-totals">
      <div class="entry-total-chip chip-private">
        <span class="chip-label">Private</span>
        <span class="chip-value">${fmt(entry.private_total)}</span>
      </div>
      <div class="entry-total-chip chip-public">
        <span class="chip-label">Public</span>
        <span class="chip-value">${fmt(entry.public_total)}</span>
      </div>
      <div class="entry-total-chip chip-comm">
        <span class="chip-label">Commission</span>
        <span class="chip-value">${fmt(entry.commission_total)}</span>
      </div>
    </div>
  `;

  card.addEventListener('click', () => openEntryModal(entry));
  return card;
}

/* ══════════════════════════════════════════════════════════
   ENTRY DETAIL MODAL
   ══════════════════════════════════════════════════════════ */
function openEntryModal(entry) {
  selectedEntryId = entry.id;

  const valueFields = [
    ['Awak', entry.awak],
    ['Jawak', entry.jawak],
    ['Varning', entry.varning],
    ['Dock Awak', entry.dock_awak],
    ['Dock Jawak', entry.dock_jawak],
    ['Checkbox', entry.checkbox_flag],
    ['Panni', entry.panni],
    ['Potti (Rs. 5)', entry.potti_5],
    ['Potti (Rs. 10)', entry.potti_10],
    ['Solapur', entry.solapur],
    ['Kishan Dock Awak', entry.kishan_dock_awak],
    ['Other Value', entry.other_value],
    ['Other Price/unit', entry.other_price != null ? fmt(entry.other_price).replace('₹ ', '₹') : '— (use rate)'],
  ];

  $('#modal-body-content').innerHTML = `
    <div class="detail-section">
      <div class="detail-section-title">Date Range</div>
      <div class="detail-row" style="max-width:340px;">
        <span class="detail-key">Period</span>
        <span class="detail-val">${fmtDate(entry.start_date)} → ${fmtDate(entry.end_date)}</span>
      </div>
      <div class="detail-row mt-1" style="max-width:340px;">
        <span class="detail-key">Created</span>
        <span class="detail-val">${fmtDate(entry.created_at)}</span>
      </div>
    </div>

    <div class="detail-section">
      <div class="detail-section-title">Entered Values</div>
      <div class="detail-grid">
        ${valueFields.map(([k, v]) => `
          <div class="detail-row">
            <span class="detail-key">${k}</span>
            <span class="detail-val">${v !== null && v !== undefined ? v : '—'}</span>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="detail-section">
      <div class="detail-section-title">Calculated Totals</div>
      <div class="detail-totals">
        <div class="total-item total-private">
          <div class="total-label">Private Total</div>
          <div class="total-value">${fmt(entry.private_total)}</div>
        </div>
        <div class="total-item total-public">
          <div class="total-label">Public Total</div>
          <div class="total-value">${fmt(entry.public_total)}</div>
        </div>
        <div class="total-item total-commission">
          <div class="total-label">Commission</div>
          <div class="total-value">${fmt(entry.commission_total)}</div>
        </div>
      </div>
    </div>
  `;

  $('#modal-overlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  $('#modal-overlay').classList.add('hidden');
  document.body.style.overflow = '';
  selectedEntryId = null;
}

async function handleDeleteEntry() {
  if (!selectedEntryId) return;

  if (!confirm('Delete this entry permanently? This action cannot be undone.')) return;

  const btn = $('#btn-delete-entry');
  setLoading(btn, true);

  const { ok, data } = await api(`/api/entries/${selectedEntryId}`, { method: 'DELETE' });

  setLoading(btn, false);

  if (ok && data.success) {
    closeModal();
    loadHistory(false);
  } else {
    alert(data.message || 'Delete failed. Please try again.');
  }
}

/* ══════════════════════════════════════════════════════════
   RATES
   ══════════════════════════════════════════════════════════ */
const RATE_FIELDS = [
  { key: 'awak', label: 'Awak' },
  { key: 'jawak', label: 'Jawak' },
  { key: 'varning', label: 'Varning' },
  { key: 'dock_awak', label: 'Dock Awak' },
  { key: 'dock_jawak', label: 'Dock Jawak' },
  { key: 'checkbox_flag', label: 'Checkbox' },
  { key: 'panni', label: 'Panni' },
  { key: 'potti_5', label: 'Potti (Rs. 5)' },
  { key: 'potti_10', label: 'Potti (Rs. 10)' },
  { key: 'solapur', label: 'Solapur' },
  { key: 'kishan_dock_awak', label: 'Kishan Dock Awak' },
  { key: 'other', label: 'Other' },
];

async function loadRatesForm() {
  const loading = $('#rates-loading');
  const form = $('#form-rates');

  loading.classList.remove('hidden');
  loading.innerHTML = '<div class="spinner"></div>';
  form.style.display = 'none';

  const { ok, data } = await api('/api/rates');
  loading.classList.add('hidden');

  if (!ok || !data.success) {
    loading.innerHTML = `<div class="alert-error">${data.message || 'Failed to load rates.'}</div>`;
    loading.classList.remove('hidden');
    return;
  }

  renderRatesForm(data.data);
  form.style.display = '';
}

function renderRatesForm(rates) {
  const container = $('#rates-fields-container');

  container.innerHTML = `
    <div class="card">
      <div class="card-title">Rate Table — value × rate = total</div>
      <div class="rates-col-header">
        <span>Field</span>
        <span>Private Rate</span>
        <span>Public Rate</span>
        <span>Commission Rate</span>
      </div>
      ${RATE_FIELDS.map(f => `
        <div class="rates-field-group">
          <div class="rates-field-name">${f.label}</div>

          <div>
            <label class="field-label" style="display:block;margin-bottom:4px;font-size:0.69rem;color:var(--blue);">Private</label>
            <input
              type="number"
              class="field-input rate-input"
              data-field="${f.key}_private_rate"
              value="${parseFloat(rates[`${f.key}_private_rate`] || 0)}"
              min="0" step="any"
              placeholder="0"
            />
          </div>

          <div>
            <label class="field-label" style="display:block;margin-bottom:4px;font-size:0.69rem;color:var(--green);">Public</label>
            <input
              type="number"
              class="field-input rate-input"
              data-field="${f.key}_public_rate"
              value="${parseFloat(rates[`${f.key}_public_rate`] || 0)}"
              min="0" step="any"
              placeholder="0"
            />
          </div>

          <div>
            <label class="field-label" style="display:block;margin-bottom:4px;font-size:0.69rem;color:var(--accent);">Commission</label>
            <input
              type="number"
              class="field-input rate-input"
              data-field="${f.key}_commission_rate"
              value="${parseFloat(rates[`${f.key}_commission_rate`] || 0)}"
              min="0" step="any"
              placeholder="0"
            />
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

async function handleRatesSave(e) {
  e.preventDefault();

  const errEl = $('#rates-global-error');
  const sucEl = $('#rates-success');
  clearAlert(errEl);
  clearAlert(sucEl);

  const inputs = $$('.rate-input');
  const payload = {};
  let valid = true;

  inputs.forEach(inp => {
    inp.classList.remove('error');
    const val = inp.value.trim();
    const n = parseFloat(val);
    if (val === '' || isNaN(n) || n < 0) {
      inp.classList.add('error');
      valid = false;
    } else {
      payload[inp.dataset.field] = n;
    }
  });

  if (!valid) {
    showAlert(errEl, 'All rate values must be valid non-negative numbers. Please correct the highlighted fields.');
    return;
  }

  const btn = $('#btn-save-rates');
  setLoading(btn, true);

  const { ok, data } = await api('/api/rates', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

  setLoading(btn, false);

  if (ok && data.success) {
    showAlert(sucEl, 'Rates updated and saved successfully.', 'success');
    // Re-render with fresh server values
    renderRatesForm(data.data);
    setTimeout(() => clearAlert(sucEl), 5000);
  } else {
    const msg = data.errors
      ? data.errors.map(er => er.msg).join(' • ')
      : (data.message || 'Failed to save rates.');
    showAlert(errEl, msg);
  }
}
