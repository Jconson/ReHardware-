'use strict';

const state = {
  token: localStorage.getItem('rehardware_token') || null,
  user: null,
  meta: null,
  currentView: 'catalogo',
  uploadedImageDataUrl: ''
};

const CATEGORY_ICONS = {
  NOTEBOOK: '💻',
  DESKTOP: '🖥️',
  SMARTPHONE: '📱',
  MONITOR_TV: '📺',
  MEMORIA_ARMAZENAMENTO: '💾',
  PLACA_FONTE: '🔌',
  PERIFERICO: '⌨️',
  OUTROS: '🔧'
};

function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

// Cliente HTTP único (DRY)
async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || 'Não foi possível concluir a operação.';
    throw new Error(msg);
  }
  return data;
}

function populateSelect(selectEl, entries, includeEmptyLabel = null) {
  const html = [];
  if (includeEmptyLabel !== null) {
    html.push(`<option value="">${esc(includeEmptyLabel)}</option>`);
  }
  for (const [val, label] of entries) {
    html.push(`<option value="${esc(val)}">${esc(label)}</option>`);
  }
  selectEl.innerHTML = html.join('');
}

function updateWeightHint() {
  const catId = document.getElementById('itemCategory').value;
  const cat = state.meta?.CATEGORY_MAP?.[catId];
  const hint = document.getElementById('weightReferenceHint');
  if (cat && hint) {
    hint.textContent = `Referência média para ${cat.label}: ${cat.referenceWeightKg} kg (usada caso deixe em branco).`;
  }
}

function updateAuthUI() {
  const isLogged = Boolean(state.user);
  document.getElementById('guestActions').classList.toggle('hidden', isLogged);
  document.getElementById('userActions').classList.toggle('hidden', !isLogged);
  document.querySelectorAll('.auth-only').forEach((el) => el.classList.toggle('hidden', !isLogged));

  if (isLogged) {
    document.getElementById('userGreeting').textContent = `Olá, ${state.user.name.split(' ')[0]}`;
  } else {
    document.getElementById('navBadge').classList.add('hidden');
  }
}

async function navigateTo(view) {
  if ((view === 'anunciar' || view === 'minha-area') && !state.user) {
    openAuthModal('login');
    showToast('Faça login ou crie sua conta gratuita para continuar.', 'info');
    return;
  }

  state.currentView = view;
  document.querySelectorAll('.view-section').forEach((sec) => sec.classList.add('hidden'));
  const target = document.getElementById(`view-${view}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.main-nav .nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === view);
  });

  if (view === 'catalogo') {
    await Promise.all([loadCatalog(), loadHeroStats()]);
  } else if (view === 'dashboard') {
    await loadDashboard();
  } else if (view === 'minha-area') {
    await loadWorkspace();
  } else if (view === 'anunciar' && !document.getElementById('itemIdInput').value) {
    resetItemForm();
  }
}

// ==================== CATÁLOGO (RF04, RF05) ====================

async function loadHeroStats() {
  try {
    const data = await api('/api/dashboard');
    document.getElementById('heroRepaired').textContent = data.indicators.repairedEquipmentCount;
    document.getElementById('heroComponents').textContent = data.indicators.reusedComponentsCount;
    document.getElementById('heroMass').textContent = `${data.indicators.reclaimedMassKg} kg`;
  } catch {
    // silencioso
  }
}

async function loadCatalog() {
  const params = new URLSearchParams();
  const search = document.getElementById('filterSearch').value.trim();
  const category = document.getElementById('filterCategory').value;
  const availabilityType = document.getElementById('filterAvailability').value;
  const conditionState = document.getElementById('filterCondition').value;
  const status = document.getElementById('filterStatus').value;

  if (search) params.set('search', search);
  if (category) params.set('category', category);
  if (availabilityType) params.set('availabilityType', availabilityType);
  if (conditionState) params.set('conditionState', conditionState);
  if (status) params.set('status', status);

  const { items } = await api(`/api/items?${params.toString()}`);
  const grid = document.getElementById('catalogGrid');
  document.getElementById('catalogCountTitle').textContent = `Anúncios encontrados (${items.length})`;

  if (items.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <p><strong>Nenhum equipamento ou componente encontrado para estes filtros.</strong></p>
        <p class="mt-xs">Tente limpar os filtros ou seja o primeiro a doar um equipamento para reparo!</p>
      </div>`;
    return;
  }

  grid.innerHTML = items
    .map((item) => {
      const icon = CATEGORY_ICONS[item.category] || '🔧';
      const brandModel = [item.brand, item.model].filter(Boolean).join(' • ');
      return `
        <article class="item-card">
          <div class="item-thumb">
            ${
              item.imageUrl
                ? `<img src="${esc(item.imageUrl)}" alt="${esc(item.title)}" loading="lazy" />`
                : `<span class="item-thumb-placeholder" aria-hidden="true">${icon}</span>`
            }
            <div class="item-badges-top">
              <span class="badge badge-${esc(item.status)}">${esc(item.statusLabel)}</span>
              <span class="badge badge-free">Gratuito</span>
            </div>
          </div>
          <div class="item-body">
            <div class="item-meta-line">${esc(item.categoryLabel)}</div>
            <h3>${esc(item.title)}</h3>
            ${brandModel ? `<div class="muted" style="font-size:0.8rem;">${esc(brandModel)}</div>` : ''}
            <p class="item-desc">${esc(item.defectDescription)}</p>
            <div class="item-tags">
              <span class="tag">${esc(item.availabilityLabel)}</span>
              <span class="tag">${esc(item.conditionLabel)}</span>
              <span class="tag">~${esc(item.estimatedWeightKg)} kg${item.weightIsReference ? ' (est.)' : ''}</span>
            </div>
          </div>
          <div class="item-footer">
            <span>📍 ${esc(item.ownerLocation || 'Local a combinar')} • Por ${esc(item.ownerName)}</span>
            <button type="button" class="btn btn-secondary btn-sm" data-open-item="${item.id}">
              Detalhes
            </button>
          </div>
        </article>`;
    })
    .join('');
}

// ==================== DETALHE DO ITEM & AÇÕES (RF06, RF07, RF08, RF09) ====================

function renderStepper(status) {
  const order = ['DISPONIVEL', 'EM_ANDAMENTO', 'AGUARDANDO_CONFIRMACAO', 'CONCLUIDO'];
  const labels = [
    '1. Publicado',
    '2. Interesse Aceito',
    '3. Reparo / Peças',
    '4. Confirmado'
  ];
  const idx = order.indexOf(status);
  return `
    <div class="stepper">
      ${labels
        .map((label, i) => {
          let cls = '';
          if (status === 'CONCLUIDO' || i < idx) cls = 'done';
          else if (i === idx) cls = 'current';
          return `<div class="step-pill ${cls}">${label}</div>`;
        })
        .join('')}
    </div>`;
}

async function openItemModal(itemId) {
  try {
    const { item } = await api(`/api/items/${itemId}`);
    const isOwner = state.user && state.user.id === item.ownerId;
    const brandModel = [item.brand, item.model].filter(Boolean).join(' • ');

    document.getElementById('modalItemTitle').textContent = item.title;
    const html = [];

    html.push(renderStepper(item.status));

    html.push(`
      <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.75rem;">
        <span class="badge badge-${esc(item.status)}">${esc(item.statusLabel)}</span>
        <span class="tag">${esc(item.itemTypeLabel)}</span>
        <span class="tag">${esc(item.categoryLabel)}</span>
        <span class="tag">${esc(item.availabilityLabel)}</span>
        <span class="tag">Massa: ${esc(item.estimatedWeightKg)} kg ${
          item.weightIsReference ? '(média de referência)' : '(informada)'
        }</span>
      </div>
    `);

    if (item.imageUrl) {
      html.push(
        `<img src="${esc(item.imageUrl)}" alt="${esc(item.title)}" style="width:100%; max-height:260px; object-fit:cover; border-radius:8px; margin-bottom:0.85rem;" />`
      );
    }

    html.push(`
      <p><strong>Estado de conservação:</strong> ${esc(item.conditionLabel)}</p>
      ${brandModel ? `<p><strong>Marca / Modelo:</strong> ${esc(brandModel)}</p>` : ''}
      <p><strong>Anunciante:</strong> ${esc(item.ownerName)} (${esc(item.ownerLocation || 'Local a combinar')})</p>
      <div class="card mt-md" style="background:var(--surface-alt); box-shadow:none;">
        <strong>Descrição do defeito / componentes:</strong>
        <p class="mt-xs">${esc(item.defectDescription)}</p>
      </div>
    `);

    // Contato liberado para o interessado aceito
    if (!isOwner && item.ownerContact) {
      html.push(`
        <div class="contact-box">
          <strong>🎉 Sua solicitação foi aceita! Combine a retirada gratuita:</strong><br/>
          Contato do doador: <strong>${esc(item.ownerContact.contactInfo)}</strong> | E-mail: <strong>${esc(
            item.ownerContact.email
          )}</strong>
        </div>
      `);
    }

    // Resultado de reparo / reaproveitamento se existir
    if (item.outcome) {
      html.push(`
        <div class="${item.outcome.confirmed ? 'contact-box' : 'alert-box'}">
          <strong>${
            item.outcome.confirmed
              ? '✅ Resultado Confirmado e Contabilizado no Dashboard:'
              : '⏳ Resultado Registrado (Aguardando Confirmação do Proprietário):'
          }</strong>
          <p class="mt-xs"><strong>Desfecho:</strong> ${esc(item.outcome.outcomeLabel)}</p>
          ${
            item.outcome.reusedComponentsCount > 0
              ? `<p><strong>Componentes reutilizados:</strong> ${esc(item.outcome.reusedComponentsCount)} peça(s)</p>`
              : ''
          }
          <p><strong>Relato técnico (${esc(item.outcome.reporterName)}):</strong> ${esc(item.outcome.notes)}</p>
          ${
            isOwner && !item.outcome.confirmed
              ? `<div class="mt-md" style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                   <button type="button" class="btn btn-primary btn-sm" data-confirm-outcome="${item.id}">
                     Confirmar Conclusão (RF09)
                   </button>
                   <button type="button" class="btn btn-danger btn-sm" data-contest-outcome="${item.id}">
                     Solicitar Correção
                   </button>
                 </div>`
              : ''
          }
        </div>
      `);
    }

    // Se visitante
    if (!state.user && item.status === 'DISPONIVEL') {
      html.push(`
        <div class="mt-lg" style="text-align:right;">
          <button type="button" class="btn btn-primary" data-prompt-login="1">
            Faça Login para Manifestar Interesse Gratuito
          </button>
        </div>
      `);
    }

    // Se usuário logado (não proprietário)
    if (state.user && !isOwner) {
      if (item.myInterest) {
        html.push(`
          <div class="card mt-md" style="box-shadow:none;">
            <strong>Sua manifestação de interesse:</strong>
            <span class="badge badge-${item.myInterest.status === 'ACEITO' ? 'DISPONIVEL' : 'CONCLUIDO'}">
              ${esc(item.myInterest.status)}
            </span>
            <p class="muted mt-xs">"${esc(item.myInterest.message)}"</p>
          </div>
        `);

        // Formulário para registrar reparo/reaproveitamento quando ACEITO e ainda não confirmado (RF08)
        if (item.myInterest.status === 'ACEITO' && item.status !== 'CONCLUIDO') {
          html.push(renderOutcomeFormHtml(item));
        }
      } else if (item.status === 'DISPONIVEL') {
        html.push(`
          <form id="modalInterestForm" data-item-id="${item.id}" class="card mt-md" style="box-shadow:none;">
            <h4>Tenho interesse gratuito neste item</h4>
            <p class="muted">Conte ao doador como pretende consertar o equipamento ou aproveitar suas peças.</p>
            <div class="form-field mt-xs">
              <textarea id="interestMessage" rows="3" required minlength="5"
                placeholder="Ex.: Sou estudante de eletrônica, gostaria de substituir o conector de carga e usar nos estudos."></textarea>
            </div>
            <div class="form-footer">
              <button type="submit" class="btn btn-primary">Enviar Solicitação de Interesse</button>
            </div>
          </form>
        `);
      }
    }

    // Se proprietário: gerenciar anúncio + solicitações recebidas (RF03, RF07, RF08)
    if (isOwner) {
      if (item.status !== 'CONCLUIDO') {
        html.push(`
          <div class="mt-md" style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" data-edit-item="${item.id}">Editar Anúncio</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete-item="${item.id}">Excluir Anúncio</button>
          </div>
        `);
      }

      html.push(`<div class="mt-lg"><h4>Solicitações de Interesse Recebidas (${item.interests?.length || 0})</h4>`);
      if (!item.interests || item.interests.length === 0) {
        html.push(`<p class="muted mt-xs">Ainda não há solicitações para este anúncio.</p>`);
      } else {
        for (const ir of item.interests) {
          html.push(`
            <div class="interest-row">
              <div>
                <strong>${esc(ir.userName)}</strong>
                <span class="muted">(${esc(ir.userLocation || 'Sem local')})</span>
                <span class="badge">${esc(ir.status)}</span>
                <p class="mt-xs">"${esc(ir.message)}"</p>
                ${
                  ir.status === 'ACEITO'
                    ? `<small style="color:var(--primary); font-weight:600;">Contato do interessado: ${esc(
                        ir.userContact
                      )} | ${esc(ir.userEmail)}</small>`
                    : ''
                }
              </div>
              ${
                item.status !== 'CONCLUIDO'
                  ? `<div style="display:flex; gap:0.4rem;">
                      ${
                        ir.status !== 'ACEITO'
                          ? `<button type="button" class="btn btn-primary btn-sm" data-decide-interest="${ir.id}" data-decision="ACEITO">Aceitar</button>`
                          : ''
                      }
                      ${
                        ir.status !== 'RECUSADO'
                          ? `<button type="button" class="btn btn-danger btn-sm" data-decide-interest="${ir.id}" data-decision="RECUSADO">Recusar</button>`
                          : ''
                      }
                    </div>`
                  : ''
              }
            </div>
          `);
        }
      }
      html.push(`</div>`);

      const hasAccepted = item.interests?.some((i) => i.status === 'ACEITO');
      if (hasAccepted && !item.outcome && item.status !== 'CONCLUIDO') {
        html.push(renderOutcomeFormHtml(item));
      }
    }

    document.getElementById('modalItemBody').innerHTML = html.join('');
    document.getElementById('itemModal').classList.remove('hidden');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderOutcomeFormHtml(item) {
  const outcomeOptions = Object.entries(state.meta.OUTCOME_TYPES)
    .map(([k, v]) => `<option value="${esc(k)}" ${item.outcome?.outcomeType === k ? 'selected' : ''}>${esc(v)}</option>`)
    .join('');

  return `
    <form id="modalOutcomeForm" data-item-id="${item.id}" class="card mt-md" style="box-shadow:none;">
      <h4>${item.outcome ? 'Atualizar Registro de Resultado (RF08)' : 'Registrar Resultado do Reparo / Reúso (RF08)'}</h4>
      <p class="muted">Informe o desfecho obtido após receber o item para que o doador confirme.</p>
      <div class="form-grid">
        <div class="form-field">
          <label for="outcomeTypeSelect">Resultado obtido *</label>
          <select id="outcomeTypeSelect" required>${outcomeOptions}</select>
        </div>
        <div class="form-field">
          <label for="outcomeComponentsCount">Qtd. de componentes reutilizados</label>
          <input type="number" id="outcomeComponentsCount" min="0" max="500"
            value="${item.outcome?.reusedComponentsCount ?? 0}" />
          <small class="field-hint">Obrigatório (mín. 1) quando selecionar reaproveitamento de peças.</small>
        </div>
        <div class="form-field span-2">
          <label for="outcomeNotes">Relato do reparo ou peças reaproveitadas *</label>
          <textarea id="outcomeNotes" rows="3" required minlength="5"
            placeholder="Descreva o que foi consertado, quais peças foram aproveitadas ou o diagnóstico final...">${esc(
              item.outcome?.notes || ''
            )}</textarea>
        </div>
      </div>
      <div class="form-footer">
        <button type="submit" class="btn btn-primary">Salvar Resultado</button>
      </div>
    </form>
  `;
}

// ==================== DASHBOARD AMBIENTAL (RF10) ====================

async function loadDashboard() {
  const data = await api('/api/dashboard');
  const ind = data.indicators;

  document.getElementById('kpiRepaired').textContent = ind.repairedEquipmentCount;
  document.getElementById('kpiComponents').textContent = ind.reusedComponentsCount;
  document.getElementById('kpiMass').textContent = `${ind.reclaimedMassKg} kg`;
  document.getElementById('kpiRate').textContent = `${ind.recoveryRatePercent}%`;
  document.getElementById('kpiUnrecovered').textContent = ind.unrecoveredCount;

  document.getElementById('dashAvailableCount').textContent = data.catalogOverview.availableCount;
  document.getElementById('dashInProgressCount').textContent = data.catalogOverview.inProgressCount;
  document.getElementById('dashConfirmedCount').textContent = ind.totalConfirmedCases;
  document.getElementById('dashMethodology').textContent = data.methodologyNote;

  const catContainer = document.getElementById('dashboardCategories');
  if (data.byCategory.length === 0) {
    catContainer.innerHTML = `<p class="muted">Nenhum caso confirmado ainda.</p>`;
  } else {
    const maxMass = Math.max(...data.byCategory.map((c) => c.massKg), 0.1);
    catContainer.innerHTML = data.byCategory
      .map((c) => {
        const pct = Math.min(100, Math.round((c.massKg / maxMass) * 100));
        return `
          <div class="cat-bar-row">
            <div class="cat-bar-header">
              <strong>${esc(c.categoryLabel)}</strong>
              <span>${esc(c.confirmedCount)} caso(s) • ${esc(c.massKg)} kg</span>
            </div>
            <div class="cat-bar-track">
              <div class="cat-bar-fill" style="width:${pct}%"></div>
            </div>
          </div>`;
      })
      .join('');
  }

  const recentContainer = document.getElementById('dashboardRecent');
  if (data.recentConfirmed.length === 0) {
    recentContainer.innerHTML = `<p class="muted">Ainda não há registros confirmados.</p>`;
  } else {
    recentContainer.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Equipamento / Componente</th>
            <th>Categoria</th>
            <th>Resultado Confirmado</th>
            <th>Peças Reutilizadas</th>
            <th>Massa</th>
            <th>Doador → Destino</th>
          </tr>
        </thead>
        <tbody>
          ${data.recentConfirmed
            .map(
              (r) => `
            <tr>
              <td><strong>${esc(r.itemTitle)}</strong><br/><small class="muted">${esc(r.notes)}</small></td>
              <td>${esc(r.categoryLabel)}</td>
              <td><span class="badge badge-DISPONIVEL">${esc(r.outcomeLabel)}</span></td>
              <td>${esc(r.reusedComponentsCount)}</td>
              <td>${esc(r.estimatedWeightKg)} kg${r.weightIsReference ? '*' : ''}</td>
              <td>${esc(r.donorName)} → ${esc(r.recipientName)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`;
  }
}

// ==================== MINHA ÁREA ====================

async function loadWorkspace() {
  if (!state.user) return;
  const { myItems, myInterests } = await api('/api/me/workspace');

  document.getElementById('countMyItems').textContent = myItems.length;
  document.getElementById('countMyInterests').textContent = myInterests.length;

  // Calcula pendências de ação do usuário para badge
  let pendingNotifications = 0;
  for (const item of myItems) {
    if (item.status === 'AGUARDANDO_CONFIRMACAO') pendingNotifications += 1;
    pendingNotifications += (item.interests || []).filter((i) => i.status === 'PENDENTE').length;
  }
  for (const ir of myInterests) {
    if (ir.interestStatus === 'ACEITO' && !ir.outcome) pendingNotifications += 1;
  }
  const badge = document.getElementById('navBadge');
  badge.textContent = pendingNotifications;
  badge.classList.toggle('hidden', pendingNotifications === 0);

  const myItemsContainer = document.getElementById('myItemsList');
  if (myItems.length === 0) {
    myItemsContainer.innerHTML = `
      <div class="empty-state">
        <p>Você ainda não publicou nenhum anúncio.</p>
        <button type="button" class="btn btn-primary mt-md" data-nav="anunciar">Publicar Primeiro Anúncio</button>
      </div>`;
  } else {
    myItemsContainer.innerHTML = myItems
      .map((item) => {
        const pendingCount = (item.interests || []).filter((i) => i.status === 'PENDENTE').length;
        return `
          <div class="workspace-item">
            <div class="workspace-item-top">
              <div>
                <span class="badge badge-${esc(item.status)}">${esc(item.statusLabel)}</span>
                <strong style="font-size:1.05rem; margin-left:0.4rem;">${esc(item.title)}</strong>
                <p class="muted mt-xs">${esc(item.categoryLabel)} • ${esc(item.availabilityLabel)} • ${
                  item.interests?.length || 0
                } interessado(s)</p>
              </div>
              <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" data-open-item="${item.id}">
                  Gerenciar${pendingCount > 0 ? ` (${pendingCount} novo)` : ''}
                </button>
                ${
                  item.status !== 'CONCLUIDO'
                    ? `<button type="button" class="btn btn-outline btn-sm" data-edit-item="${item.id}">Editar</button>
                       <button type="button" class="btn btn-danger btn-sm" data-delete-item="${item.id}">Excluir</button>`
                    : ''
                }
              </div>
            </div>
            ${
              item.status === 'AGUARDANDO_CONFIRMACAO' && item.outcome
                ? `<div class="alert-box">
                     <strong>Ação necessária:</strong> ${esc(
                       item.outcome.reporterName
                     )} registrou "${esc(item.outcome.outcomeLabel)}".
                     <button type="button" class="btn btn-primary btn-sm" style="margin-left:0.6rem;" data-confirm-outcome="${
                       item.id
                     }">Confirmar Conclusão</button>
                   </div>`
                : ''
            }
          </div>`;
      })
      .join('');
  }

  const myInterestsContainer = document.getElementById('myInterestsList');
  if (myInterests.length === 0) {
    myInterestsContainer.innerHTML = `
      <div class="empty-state">
        <p>Você ainda não manifestou interesse em nenhum equipamento ou componente.</p>
      </div>`;
  } else {
    myInterestsContainer.innerHTML = myInterests
      .map((entry) => {
        const it = entry.item;
        return `
          <div class="workspace-item">
            <div class="workspace-item-top">
              <div>
                <span class="badge badge-${entry.interestStatus === 'ACEITO' ? 'DISPONIVEL' : 'CONCLUIDO'}">
                  Solicitação: ${esc(entry.interestStatus)}
                </span>
                <strong style="font-size:1.05rem; margin-left:0.4rem;">${esc(it.title)}</strong>
                <p class="muted mt-xs">Doador: ${esc(it.ownerName)} • Status do item: ${esc(it.statusLabel)}</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-open-item="${it.id}">
                ${
                  entry.interestStatus === 'ACEITO' && it.status !== 'CONCLUIDO'
                    ? 'Ver Contato / Registrar Reparo'
                    : 'Abrir Anúncio'
                }
              </button>
            </div>
            ${
              entry.ownerContact
                ? `<div class="contact-box">
                     <strong>Contato liberado:</strong> ${esc(entry.ownerContact.contactInfo)} (${esc(
                       entry.ownerContact.email
                     )})
                   </div>`
                : ''
            }
          </div>`;
      })
      .join('');
  }
}

// ==================== CADASTRO E EDIÇÃO DE ANÚNCIO (RF02, RF03) ====================

function resetItemForm() {
  document.getElementById('itemForm').reset();
  document.getElementById('itemIdInput').value = '';
  state.uploadedImageDataUrl = '';
  document.getElementById('itemFormTitle').textContent = 'Cadastrar Equipamento ou Componente Gratuito';
  document.getElementById('btnSubmitItem').textContent = 'Publicar Anúncio Gratuito';
  updateWeightHint();
}

async function startEditItem(itemId) {
  try {
    const { item } = await api(`/api/items/${itemId}`);
    document.getElementById('itemModal').classList.add('hidden');
    document.getElementById('itemIdInput').value = item.id;
    document.getElementById('itemTitle').value = item.title;
    document.getElementById('itemType').value = item.itemType;
    document.getElementById('itemCategory').value = item.category;
    document.getElementById('itemBrand').value = item.brand;
    document.getElementById('itemModel').value = item.model;
    document.getElementById('itemCondition').value = item.conditionState;
    document.getElementById('itemAvailability').value = item.availabilityType;
    document.getElementById('itemWeight').value = item.weightIsReference ? '' : item.estimatedWeightKg;
    document.getElementById('itemImageUrl').value = item.imageUrl.startsWith('http') ? item.imageUrl : '';
    state.uploadedImageDataUrl = item.imageUrl.startsWith('data:image') ? item.imageUrl : '';
    document.getElementById('itemDescription').value = item.defectDescription;

    document.getElementById('itemFormTitle').textContent = `Editar Anúncio: ${item.title}`;
    document.getElementById('btnSubmitItem').textContent = 'Salvar Alterações';
    updateWeightHint();
    await navigateTo('anunciar');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==================== AUTENTICAÇÃO MODAL ====================

function openAuthModal(mode = 'login') {
  const isLogin = mode === 'login';
  document.getElementById('loginForm').classList.toggle('hidden', !isLogin);
  document.getElementById('registerForm').classList.toggle('hidden', isLogin);
  document.getElementById('tabLoginBtn').classList.toggle('active', isLogin);
  document.getElementById('tabRegisterBtn').classList.toggle('active', !isLogin);
  document.getElementById('authModalTitle').textContent = isLogin
    ? 'Entrar no ReHardware'
    : 'Criar Conta Gratuita';
  document.getElementById('authModal').classList.remove('hidden');
}

function setSession(user, token) {
  state.user = user;
  state.token = token;
  if (token) localStorage.setItem('rehardware_token', token);
  else localStorage.removeItem('rehardware_token');
  updateAuthUI();
}

// ==================== INICIALIZAÇÃO & EVENTOS ====================

async function init() {
  try {
    state.meta = await api('/api/meta');
    const catEntries = state.meta.CATEGORIES.map((c) => [c.id, c.label]);
    const availEntries = Object.entries(state.meta.AVAILABILITIES);
    const condEntries = Object.entries(state.meta.CONDITIONS);
    const typeEntries = Object.entries(state.meta.ITEM_TYPES);

    populateSelect(document.getElementById('filterCategory'), catEntries, 'Todas as categorias');
    populateSelect(document.getElementById('filterAvailability'), availEntries, 'Todas');
    populateSelect(document.getElementById('filterCondition'), condEntries, 'Todos os estados');

    populateSelect(document.getElementById('itemType'), typeEntries);
    populateSelect(document.getElementById('itemCategory'), catEntries);
    populateSelect(document.getElementById('itemCondition'), condEntries);
    populateSelect(document.getElementById('itemAvailability'), availEntries);
    updateWeightHint();

    if (state.token) {
      try {
        const { user } = await api('/api/auth/me');
        state.user = user;
      } catch {
        setSession(null, null);
      }
    }
    updateAuthUI();
    if (state.user) loadWorkspace().catch(() => {});
    await navigateTo('catalogo');
  } catch (err) {
    showToast(`Erro ao inicializar aplicação: ${err.message}`, 'error');
  }
}

document.addEventListener('click', async (e) => {
  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) {
    e.preventDefault();
    await navigateTo(navBtn.dataset.nav);
    return;
  }

  const closeBtn = e.target.closest('[data-close-modal]');
  if (closeBtn) {
    document.getElementById(closeBtn.dataset.closeModal).classList.add('hidden');
    return;
  }
  if (e.target.classList.contains('modal-backdrop')) {
    e.target.classList.add('hidden');
    return;
  }

  const openItemBtn = e.target.closest('[data-open-item]');
  if (openItemBtn) {
    await openItemModal(Number(openItemBtn.dataset.openItem));
    return;
  }

  if (e.target.closest('[data-prompt-login]')) {
    document.getElementById('itemModal').classList.add('hidden');
    openAuthModal('login');
    return;
  }

  const demoBtn = e.target.closest('[data-demo-email]');
  if (demoBtn) {
    document.getElementById('loginEmail').value = demoBtn.dataset.demoEmail;
    document.getElementById('loginPassword').value = '123456';
    document.getElementById('loginForm').requestSubmit();
    return;
  }

  const editBtn = e.target.closest('[data-edit-item]');
  if (editBtn) {
    await startEditItem(Number(editBtn.dataset.editItem));
    return;
  }

  const delBtn = e.target.closest('[data-delete-item]');
  if (delBtn) {
    const itemId = Number(delBtn.dataset.deleteItem);
    if (!window.confirm('Deseja realmente excluir este anúncio?')) return;
    try {
      await api(`/api/items/${itemId}`, { method: 'DELETE' });
      document.getElementById('itemModal').classList.add('hidden');
      showToast('Anúncio excluído com sucesso.', 'success');
      await navigateTo(state.currentView);
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  const decideBtn = e.target.closest('[data-decide-interest]');
  if (decideBtn) {
    try {
      const interestId = Number(decideBtn.dataset.decideInterest);
      const decision = decideBtn.dataset.decision;
      const { item } = await api(`/api/interests/${interestId}`, {
        method: 'PATCH',
        body: { decision }
      });
      showToast(
        decision === 'ACEITO'
          ? 'Interesse aceito! Dados de contato liberados para ambos.'
          : 'Solicitação atualizada.',
        'success'
      );
      await openItemModal(item.id);
      if (state.currentView === 'minha-area') await loadWorkspace();
      else await loadCatalog();
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  const confirmBtn = e.target.closest('[data-confirm-outcome]');
  if (confirmBtn) {
    try {
      const itemId = Number(confirmBtn.dataset.confirmOutcome);
      await api(`/api/items/${itemId}/outcome/confirm`, { method: 'POST' });
      showToast('Conclusão confirmada! Indicadores ambientais atualizados.', 'success');
      if (!document.getElementById('itemModal').classList.contains('hidden')) {
        await openItemModal(itemId);
      }
      if (state.currentView === 'minha-area') await loadWorkspace();
      await loadHeroStats();
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  const contestBtn = e.target.closest('[data-contest-outcome]');
  if (contestBtn) {
    try {
      const itemId = Number(contestBtn.dataset.contestOutcome);
      await api(`/api/items/${itemId}/outcome/contest`, { method: 'POST' });
      showToast('Solicitação de revisão enviada. O item voltou para Em Andamento.', 'info');
      await openItemModal(itemId);
      if (state.currentView === 'minha-area') await loadWorkspace();
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  const subtabBtn = e.target.closest('[data-subtab]');
  if (subtabBtn) {
    const targetTab = subtabBtn.dataset.subtab;
    document.querySelectorAll('.workspace-tabs .subtab-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.subtab === targetTab)
    );
    document.getElementById('subtab-meus-anuncios').classList.toggle('hidden', targetTab !== 'meus-anuncios');
    document.getElementById('subtab-meus-interesses').classList.toggle('hidden', targetTab !== 'meus-interesses');
  }
});

document.getElementById('heroBtnAnnounce').addEventListener('click', () => navigateTo('anunciar'));
document.getElementById('btnOpenLogin').addEventListener('click', () => openAuthModal('login'));
document.getElementById('btnOpenRegister').addEventListener('click', () => openAuthModal('register'));
document.getElementById('tabLoginBtn').addEventListener('click', () => openAuthModal('login'));
document.getElementById('tabRegisterBtn').addEventListener('click', () => openAuthModal('register'));

document.getElementById('btnLogout').addEventListener('click', async () => {
  setSession(null, null);
  showToast('Sessão encerrada.', 'info');
  await navigateTo('catalogo');
});

document.getElementById('itemCategory').addEventListener('change', updateWeightHint);

document.getElementById('itemImageFile').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) {
    state.uploadedImageDataUrl = '';
    return;
  }
  if (file.size > 1_200_000) {
    showToast('Escolha uma imagem de até 1.2 MB.', 'error');
    e.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    state.uploadedImageDataUrl = String(reader.result || '');
  };
  reader.readAsDataURL(file);
});

document.getElementById('filterForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await loadCatalog();
});

document.getElementById('btnClearFilters').addEventListener('click', async () => {
  document.getElementById('filterForm').reset();
  document.getElementById('filterStatus').value = 'DISPONIVEL';
  await loadCatalog();
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    const { user, token } = await api('/api/auth/login', {
      method: 'POST',
      body: { email, password }
    });
    setSession(user, token);
    document.getElementById('authModal').classList.add('hidden');
    showToast(`Bem-vindo(a), ${user.name}!`, 'success');
    await loadWorkspace();
    await navigateTo(state.currentView);
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const body = {
      name: document.getElementById('regName').value,
      email: document.getElementById('regEmail').value,
      password: document.getElementById('regPassword').value,
      contactInfo: document.getElementById('regContact').value,
      location: document.getElementById('regLocation').value
    };
    const { user, token } = await api('/api/auth/register', { method: 'POST', body });
    setSession(user, token);
    document.getElementById('authModal').classList.add('hidden');
    showToast('Conta criada com sucesso!', 'success');
    await navigateTo('catalogo');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('itemForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const editingId = document.getElementById('itemIdInput').value;
    const body = {
      title: document.getElementById('itemTitle').value,
      itemType: document.getElementById('itemType').value,
      category: document.getElementById('itemCategory').value,
      brand: document.getElementById('itemBrand').value,
      model: document.getElementById('itemModel').value,
      conditionState: document.getElementById('itemCondition').value,
      availabilityType: document.getElementById('itemAvailability').value,
      estimatedWeightKg: document.getElementById('itemWeight').value,
      imageUrl: state.uploadedImageDataUrl || document.getElementById('itemImageUrl').value,
      defectDescription: document.getElementById('itemDescription').value
    };

    if (editingId) {
      await api(`/api/items/${editingId}`, { method: 'PUT', body });
      showToast('Anúncio atualizado com sucesso!', 'success');
    } else {
      await api('/api/items', { method: 'POST', body });
      showToast('Anúncio gratuito publicado no catálogo!', 'success');
    }
    resetItemForm();
    await navigateTo('minha-area');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('btnCancelItemForm').addEventListener('click', () => {
  resetItemForm();
  navigateTo('catalogo');
});

document.getElementById('btnEditProfile').addEventListener('click', () => {
  if (!state.user) return;
  document.getElementById('profName').value = state.user.name;
  document.getElementById('profContact').value = state.user.contactInfo;
  document.getElementById('profLocation').value = state.user.location || '';
  document.getElementById('profileCard').classList.remove('hidden');
});

document.getElementById('btnCloseProfile').addEventListener('click', () => {
  document.getElementById('profileCard').classList.add('hidden');
});

document.getElementById('profileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const { user } = await api('/api/auth/me', {
      method: 'PUT',
      body: {
        name: document.getElementById('profName').value,
        contactInfo: document.getElementById('profContact').value,
        location: document.getElementById('profLocation').value
      }
    });
    state.user = user;
    updateAuthUI();
    document.getElementById('profileCard').classList.add('hidden');
    showToast('Perfil atualizado!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'modalInterestForm') {
    e.preventDefault();
    try {
      const itemId = Number(e.target.dataset.itemId);
      const message = document.getElementById('interestMessage').value;
      await api(`/api/items/${itemId}/interests`, { method: 'POST', body: { message } });
      showToast('Interesse registrado! Aguarde a resposta do doador.', 'success');
      await openItemModal(itemId);
      await loadCatalog();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  if (e.target.id === 'modalOutcomeForm') {
    e.preventDefault();
    try {
      const itemId = Number(e.target.dataset.itemId);
      const body = {
        outcomeType: document.getElementById('outcomeTypeSelect').value,
        reusedComponentsCount: Number(document.getElementById('outcomeComponentsCount').value || 0),
        notes: document.getElementById('outcomeNotes').value
      };
      await api(`/api/items/${itemId}/outcome`, { method: 'POST', body });
      showToast('Resultado registrado! O proprietário foi notificado para confirmar.', 'success');
      await openItemModal(itemId);
      if (state.currentView === 'minha-area') await loadWorkspace();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
});

init();
