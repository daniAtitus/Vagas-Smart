// ── Configuração ────────────────────────────────────────────────────────────
const API_BASE    = '';          
const POLL_MS     = 15_000;     
const COLS_PER_ROW = 10;        

let vagas    = [];   
let selected = null; // idVaga selecionada

const ACCESSIBLE_IDS = new Set([
]);

function normalizar(v) {

  let status;
  if (ACCESSIBLE_IDS.has(v.idVaga))  status = 'accessible';
  else if (v.ocupado)                 status = 'occupied';
  else if (v.reservado)               status = 'reserved';
  else                                status = 'free';

  const placa  = v.ocupado ? (v.placa ?? null) : (v.reserva?.placa ?? null);
  const nome   = v.reserva?.nome  ?? null;

  let since = null;
  if (v.horario) {
    const diff = Math.max(0, Date.now() - new Date(v.horario).getTime());
    const h = Math.floor(diff / 3_600_000);
    const m = Math.floor((diff % 3_600_000) / 60_000);
    since = h > 0 ? `${h}h ${m}min` : `${m}min`;
  }

  let expiresAt = v.reserva?.expiresAt ?? null;

  return { id: v.idVaga, status, placa, nome, since, expiresAt, _raw: v };
}

async function fetchVagas() {
  try {
    const resp = await fetch(`${API_BASE}/vagas`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    vagas = data.map(normalizar);
    buildMap();
    updateStats();
    if (selected) selectSlot(selected); 
    setStatus('ok');
  } catch (err) {
    console.error('[fetchVagas]', err);
    setStatus('err');
  }
}

function setStatus(state) {
  const dot   = document.querySelector('.live-dot');
  const badge = document.querySelector('.live-badge');
  if (state === 'err') {
    dot.style.background   = '#e53e3e';
    badge.style.color      = '#e53e3e';
    badge.style.background = '#fff1f0';
    badge.childNodes[1].textContent = 'Offline';
  } else {
    dot.style.background   = '';
    badge.style.color      = '';
    badge.style.background = '';
    badge.childNodes[1].textContent = 'Ao vivo';
  }
}


function buildMap() {
  const map = document.getElementById('slotMap');
  map.innerHTML = '';

  const totalCols = COLS_PER_ROW;
  const rows = [];
  for (let i = 0; i < vagas.length; i += totalCols) {
    rows.push(vagas.slice(i, i + totalCols));
  }

  const rowLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  rows.forEach((rowSlots, r) => {
    const rowEl = document.createElement('div');
    rowEl.className = 'slot-row';

    const rl = document.createElement('div');
    rl.className = 'row-label';
    rl.textContent = rowLetters[r] ?? (r + 1);
    rowEl.appendChild(rl);

    const grid = document.createElement('div');
    grid.className = 'slots-grid';

    rowSlots.forEach(s => {
      const el = document.createElement('div');
      el.className = 'slot ' + s.status + (selected === s.id ? ' selected' : '');
      el.title = s.id;

      if (s.status === 'accessible') {
        const ic = document.createElement('i');
        ic.className = 'ti ti-wheelchair acc-icon';
        ic.setAttribute('aria-hidden', 'true');
        el.appendChild(ic);
      }

      if (s.status === 'occupied' || s.status === 'reserved') {
        const car = document.createElement('div');
        car.className = 'car-icon';
        car.style.cssText = s.status === 'occupied'
          ? 'background:#F0997B;border:1.5px solid #D85A30;'
          : 'background:#EF9F27;border:1.5px solid #BA7517;';
        el.appendChild(car);
      }

      const num = document.createElement('span');
      num.className = 'slot-num';
      num.textContent = s.id;
      el.appendChild(num);

      el.addEventListener('click', () => selectSlot(s.id));
      grid.appendChild(el);
    });

    rowEl.appendChild(grid);
    map.appendChild(rowEl);

    if (r < rows.length - 1) {
      const dr = document.createElement('div');
      dr.className = 'divider-road';
      dr.innerHTML = '<div class="road-line"></div>';
      map.appendChild(dr);
    }
  });
}

function updateStats() {
  const counts = { free: 0, occupied: 0, reserved: 0, accessible: 0 };
  vagas.forEach(s => {
    if (s.status === 'accessible') counts.accessible++;
    else counts[s.status] = (counts[s.status] ?? 0) + 1;
  });
  document.getElementById('countFree').textContent = counts.free;
  document.getElementById('countOcc').textContent  = counts.occupied;
  document.getElementById('countRes').textContent  = counts.reserved;
  document.getElementById('countAcc').textContent  = counts.accessible;
}

function selectSlot(id) {
  selected = id;
  const s = vagas.find(x => x.id === id);
  if (!s) return;

  const labels = { free: 'Livre', occupied: 'Ocupada', reserved: 'Reservada', accessible: 'Acessível' };
  const badges = { free: 'badge-free', occupied: 'badge-occ', reserved: 'badge-res', accessible: 'badge-acc' };

  let html = `
    <div class="info-row"><span>Vaga</span><span><b>${s.id}</b></span></div>
    <div class="info-row"><span>Status</span><span><span class="info-badge ${badges[s.status]}">${labels[s.status]}</span></span></div>
  `;

  if (s.placa) html += `<div class="info-row"><span>Placa</span><span>${s.placa}</span></div>`;
  if (s.nome)  html += `<div class="info-row"><span>Nome</span><span>${s.nome}</span></div>`;
  if (s.since) html += `<div class="info-row"><span>Tempo</span><span>${s.since}</span></div>`;
  if (s.expiresAt) {
    const exp = new Date(s.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    html += `<div class="info-row"><span>Expira às</span><span>${exp}</span></div>`;
  }

  if (s.status === 'free' || s.status === 'accessible') {
    html += `<button class="action-btn primary" onclick="openReserveModal('${s.id}')">
      <i class="ti ti-bookmark" aria-hidden="true"></i> Reservar vaga
    </button>`;
  } else if (s.status === 'reserved') {
    html += `<button class="action-btn" onclick="cancelReserve('${s.id}')">
      <i class="ti ti-bookmark-off" aria-hidden="true"></i> Cancelar reserva
    </button>`;
  } else if (s.status === 'occupied') {
    html += `<button class="action-btn" onclick="sendPrompt && sendPrompt('Como posso liberar a vaga ${s.id}?')">
      <i class="ti ti-arrow-up-right" aria-hidden="true"></i> Perguntar ao assistente ↗
    </button>`;
  }

  document.getElementById('slotInfo').innerHTML = html;
  buildMap();
}

function openReserveModal(id) {
  document.getElementById('reserveModal')?.remove();

  const modal = document.createElement('div');
  modal.id = 'reserveModal';
  modal.style.cssText = `
    position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;
    align-items:center;justify-content:center;z-index:9999;
  `;
  modal.innerHTML = `
    <div style="background:var(--color-background-primary,#fff);border-radius:12px;
                padding:20px;width:300px;box-shadow:0 8px 32px rgba(0,0,0,.18);">
      <div style="font-size:14px;font-weight:600;margin-bottom:14px;color:var(--color-text-primary);">
        <i class="ti ti-bookmark"></i> Reservar vaga ${id}
      </div>
      <label style="font-size:12px;color:var(--color-text-secondary);">Placa do veículo *</label>
      <input id="modalPlaca" placeholder="Ex: ABC-1234" maxlength="8"
        style="width:100%;margin:4px 0 10px;padding:7px 10px;border-radius:6px;
               border:1px solid var(--color-border-secondary,#ccc);font-size:13px;outline:none;">
      <label style="font-size:12px;color:var(--color-text-secondary);">Nome (opcional)</label>
      <input id="modalNome" placeholder="Ex: João Silva"
        style="width:100%;margin:4px 0 14px;padding:7px 10px;border-radius:6px;
               border:1px solid var(--color-border-secondary,#ccc);font-size:13px;outline:none;">
      <div id="modalErr" style="font-size:11px;color:#c53030;margin-bottom:8px;display:none;"></div>
      <div style="display:flex;gap:8px;">
        <button onclick="document.getElementById('reserveModal').remove()"
          style="flex:1;padding:8px;border-radius:6px;border:1px solid var(--color-border-secondary,#ccc);
                 background:var(--color-background-secondary,#f5f5f5);font-size:12px;cursor:pointer;">
          Cancelar
        </button>
        <button onclick="submitReserve('${id}')"
          style="flex:1;padding:8px;border-radius:6px;border:none;
                 background:#185FA5;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">
          Confirmar
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('modalPlaca').focus();
}

async function submitReserve(id) {
  const placa = document.getElementById('modalPlaca').value.trim();
  const nome  = document.getElementById('modalNome').value.trim();
  const errEl = document.getElementById('modalErr');

  if (!placa) {
    errEl.textContent = 'Informe a placa do veículo.';
    errEl.style.display = 'block';
    return;
  }

  try {
    const resp = await fetch(`${API_BASE}/vagas/${encodeURIComponent(id)}/reservar`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ placa, nome: nome || undefined }),
    });

    if (resp.status === 409) {
      const data = await resp.json();
      errEl.textContent = data.erro ?? 'Vaga já reservada ou ocupada.';
      errEl.style.display = 'block';
      return;
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    document.getElementById('reserveModal').remove();
    await fetchVagas();
    selectSlot(id);
  } catch (err) {
    errEl.textContent = 'Erro ao reservar. Tente novamente.';
    errEl.style.display = 'block';
    console.error('[submitReserve]', err);
  }
}

async function cancelReserve(id) {
  try {
    const resp = await fetch(`${API_BASE}/vagas/${encodeURIComponent(id)}/reservar`, {
      method: 'DELETE',
    });
    if (!resp.ok && resp.status !== 404) throw new Error(`HTTP ${resp.status}`);
    await fetchVagas();
    selectSlot(id);
  } catch (err) {
    console.error('[cancelReserve]', err);
    alert('Erro ao cancelar reserva.');
  }
}

fetchVagas();
setInterval(fetchVagas, POLL_MS);