let metaDraftItems = [];
let metaViewCache = { metas: {}, progress: {}, users: {} };
let metaAssignableUsers = {};
let currentMetaProgressContext = null;
let currentMetaAdminContext = null;

const getMetaContextOrgId = () => isAdminUser(currentUserData) ? getAdminShadowOrganizationId() : getEffectiveOrganizationId(currentUserData);
const userHasMetaAccess = (userData = null) => {
  const tag = displayUserTag(userData?.tag);
  return tag !== 'visitante' && tag !== 'admin';
};
const getMetaContextUsers = (usersMap = {}) => Object.fromEntries(Object.entries(usersMap || {}).filter(([_, data]) => userHasMetaAccess(data)));
const renderMetaAdminContextSelector = async () => {
  if (!els.metaSummary || !isAdminUser(currentUserData)) return;
  let orgs = {};
  try { const snap = await get(ref(db, MANAGED_ORG_PATH)); if (snap.exists()) orgs = snap.val() || {}; } catch {}
  const options = Object.entries(orgs).map(([id, data]) => ({ id: normalizeOrganizationId(id), nome: data?.nome || id })).filter(item => item.id);
  const current = getMetaContextOrgId();
  const wrap = document.createElement('div');
  wrap.className = 'meta-admin-context';
  wrap.innerHTML = `<label><strong>Organização em foco</strong><select id="metaAdminOrgSelect"><option value="">Selecione uma organização</option>${options.map(item => `<option value="${item.id}" ${item.id===current?'selected':''}>${item.nome}</option>`).join('')}</select></label>`;
  els.metaSummary.prepend(wrap);
  const select = wrap.querySelector('#metaAdminOrgSelect');
  select.onchange = () => { setAdminShadowOrganizationId(select.value || ''); loadMetasView(); };
};

const metaStatusLabel = (meta, progress = null) => {
  const pct = metaProgressPercent(meta, progress || {});
  if (progress?.completedAt || pct >= 100) return 'Realizou';
  if (pct > 0) return 'Incompleto';
  return 'Nada feito';
};

const formatDateBr = (ts) => {
  if (!ts) return '—';
  try { return new Date(ts).toLocaleString('pt-BR'); } catch { return '—'; }
};

const deadlineText = (meta) => {
  const deadline = (meta?.createdAt || 0) + ((Number(meta?.prazoDias || 0) || 0) * 86400000);
  if (!deadline) return 'Sem prazo';
  const diff = deadline - Date.now();
  const days = Math.ceil(diff / 86400000);
  if (days < 0) return `${Math.abs(days)} dia(s) de atraso`;
  if (days === 0) return 'Prazo termina hoje';
  return `${days} dia(s) restantes`;
};

const ensureMetaItemsArray = (meta) => {
  const raw = meta?.items || {};
  if (Array.isArray(raw)) return raw.filter(Boolean);
  return Object.entries(raw).map(([id, value]) => ({ id, ...(value || {}) }));
};

const ensureMetaImagesArray = (images) => {
  if (!images) return [];
  if (Array.isArray(images)) return images.filter(Boolean);
  return Object.values(images).filter(Boolean);
};

const metaImagesToObject = (images) => {
  const list = ensureMetaImagesArray(images);
  const result = {};
  list.forEach((src, index) => {
    result[`img_${index + 1}`] = src;
  });
  return result;
};

const normalizeMetaTargetType = (value) => {
  const raw = String(value || 'all').trim().toLowerCase();
  if (raw === 'organization' || raw === 'users') return raw;
  return 'all';
};

const normalizeMetaTargetOrganization = (value) => normalizeOrganizationId(value || '');

const normalizeMetaTargetUsersObject = (value) => {
  const result = {};
  if (!value) return result;
  if (Array.isArray(value)) {
    value.forEach(uid => {
      if (uid) result[String(uid)] = true;
    });
    return result;
  }
  Object.entries(value).forEach(([uid, enabled]) => {
    if (enabled === true) result[uid] = true;
  });
  return result;
};

const getMetaTargetRoleId = (meta) => String(meta?.targetHierarchyRoleId || '').trim();
const getMetaTargetRoleLabel = (meta) => String(meta?.targetHierarchyRoleTitle || '').trim();
const renderMetaRoleOptions = async (orgId = null) => {
  if (!els.metaTargetRoleInput) return;
  const normalizedOrg = normalizeOrganizationId(orgId || els.metaTargetOrgInput?.value || getMetaContextOrgId());
  els.metaTargetRoleInput.innerHTML = '<option value="">Todos os cargos da organização</option>';
  if (!normalizedOrg) return;
  try {
    const snap = await get(ref(db, `organizacaoHierarquia/${normalizedOrg}`));
    if (!snap.exists()) return;
    const roles = Object.entries(snap.val() || {}).map(([id, data]) => ({ id, ...(data || {}) }))
      .sort((a,b) => Number(a.ordem||0) - Number(b.ordem||0));
    els.metaTargetRoleInput.innerHTML += roles.map(role => `<option value="${role.id}">${role.titulo || role.nome || role.id}</option>`).join('');
  } catch {}
};

const getMetaAudienceLabel = (meta) => {
  const type = normalizeMetaTargetType(meta?.targetType);
  if (type === 'organization') { const base = meta?.targetOrganizationName || normalizeMetaTargetOrganization(meta?.targetOrganization) || 'sem organização'; const roleLabel = getMetaTargetRoleLabel(meta); return roleLabel ? `Organização: ${base} • Cargo: ${roleLabel}` : `Organização: ${base}`; }
  if (type === 'users') {
    const count = Object.keys(normalizeMetaTargetUsersObject(meta?.targetUsers)).length;
    return count ? `${count} usuário(s) específico(s)` : 'Usuários específicos';
  }
  return 'Todos os usuários';
};

const metaAppliesToUser = (meta, uid, userData = null) => {
  const type = normalizeMetaTargetType(meta?.targetType);
  if (type === 'users') {
    const targetUsers = normalizeMetaTargetUsersObject(meta?.targetUsers);
    return !!targetUsers[uid];
  }
  if (!userHasMetaAccess(userData)) return false;
  if (type === 'organization') {
    if (getUserOrganizationId(userData) !== normalizeMetaTargetOrganization(meta?.targetOrganization)) return false;
    const roleId = getMetaTargetRoleId(meta);
    return !roleId || String(userData?.hierarchyRoleId || '') === roleId;
  }
  return true;
};

const getEligibleUsersForMeta = (meta, usersMap = {}) => {
  const entries = Object.entries(getMetaContextUsers(usersMap || {}));
  const type = normalizeMetaTargetType(meta?.targetType);
  if (type === 'users') {
    const targetUsers = normalizeMetaTargetUsersObject(meta?.targetUsers);
    return entries.filter(([uid]) => !!targetUsers[uid]).map(([uid, data]) => ({ uid, ...(data || {}) }));
  }
  if (type === 'organization') {
    const orgId = normalizeMetaTargetOrganization(meta?.targetOrganization);
    const roleId = getMetaTargetRoleId(meta);
    return entries.filter(([, data]) => getUserOrganizationId(data) === orgId && (!roleId || String(data?.hierarchyRoleId || '') === roleId)).map(([uid, data]) => ({ uid, ...(data || {}) }));
  }
  return entries.map(([uid, data]) => ({ uid, ...(data || {}) }));
};

const renderMetaOrganizationOptions = async () => {
  if (!els.metaTargetOrgInput) return;
  let orgs = {};
  try {
    const snap = await get(ref(db, MANAGED_ORG_PATH));
    if (snap.exists()) orgs = snap.val() || {};
  } catch {}
  const ownOrg = getUserOrganizationId(currentUserData);
  if (ownOrg && !orgs[ownOrg]) orgs[ownOrg] = { nome: getOrganizationLabel(currentUserData, ownOrg) };
  const options = Object.entries(orgs).map(([id, data]) => ({ id: normalizeOrganizationId(id), nome: data?.nome || id })).filter(item => item.id);
  const filtered = isAdminUser(currentUserData) ? options : ((isManagerUser(currentUserData) && !isAdminUser(currentUserData)) ? options.filter(item => item.id === ownOrg) : options);
  els.metaTargetOrgInput.innerHTML = filtered.map(item => `<option value="${item.id}">${item.nome}</option>`).join('') || `<option value="${ownOrg || 'aguias_mc'}">${getOrganizationLabel(currentUserData, ownOrg || 'Organização')}</option>`;
  await renderMetaRoleOptions(els.metaTargetOrgInput.value || ownOrg);
};

const renderMetaTargetUsersList = (filterText = '') => {
  if (!els.metaTargetUsersList) return;
  const users = Object.entries(metaAssignableUsers || {}).map(([uid, data]) => ({ uid, ...(data || {}) }));
  const search = String(filterText || '').trim().toLowerCase();
  const filtered = users.filter(user => {
    const hay = `${user.displayName || ''} ${user.email || ''} ${displayUserTag(user.tag)} ${getOrganizationLabel(user,'')}`.toLowerCase();
    return !search || hay.includes(search);
  }).sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '', 'pt-BR'));
  if (!filtered.length) {
    els.metaTargetUsersList.innerHTML = '<p class="small">Nenhum usuário encontrado.</p>';
    return;
  }
  els.metaTargetUsersList.innerHTML = filtered.map(user => `
    <label class="meta-target-user-option">
      <input type="checkbox" data-meta-target-user="${user.uid}">
      <span>
        <strong>${user.displayName || user.email || user.uid}</strong>
        <small>${displayUserTag(user.tag)}${getOrganizationLabel(user,'') ? ` • ${getOrganizationLabel(user,'')}` : ''}${user.email ? ` • ${user.email}` : ''}</small>
      </span>
    </label>
  `).join('');
};

const syncMetaTargetModeUI = () => {
  const mode = normalizeMetaTargetType(els.metaTargetTypeInput?.value);
  if (els.metaTargetOrgWrap) els.metaTargetOrgWrap.style.display = mode === 'organization' ? 'block' : 'none';
  if (els.metaTargetRoleWrap) els.metaTargetRoleWrap.style.display = mode === 'organization' ? 'block' : 'none';
  if (els.metaTargetUsersWrap) els.metaTargetUsersWrap.style.display = mode === 'users' ? 'block' : 'none';
};

const loadMetaAssignableUsers = async () => {
  if (!(isAdminUser(currentUserData) || isManagerUser(currentUserData))) return {};
  const snap = await get(ref(db, 'usuarios'));
  metaAssignableUsers = snap.exists() ? getMetaContextUsers(snap.val() || {}) : {};
  if (isAdminUser(currentUserData)) {
    const shadowOrg = getMetaContextOrgId();
    if (shadowOrg) metaAssignableUsers = Object.fromEntries(Object.entries(metaAssignableUsers).filter(([_, data]) => getUserOrganizationId(data) === shadowOrg));
  } else if (isManagerUser(currentUserData) && !isAdminUser(currentUserData)) {
    const ownOrg = getUserOrganizationId(currentUserData);
    metaAssignableUsers = Object.fromEntries(Object.entries(metaAssignableUsers).filter(([_, data]) => getUserOrganizationId(data) === ownOrg));
  }
  metaViewCache.users = metaAssignableUsers;
  return metaAssignableUsers;
};

const getWeekRangeFromDate = (timestamp) => {
  const base = new Date(timestamp || Date.now());
  const currentDay = base.getDay();
  const diffToMonday = currentDay === 0 ? -6 : 1 - currentDay;
  const start = new Date(base);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() + diffToMonday);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    startTs: start.getTime(),
    endTs: end.getTime(),
    key: `${start.getFullYear()}-W${pad(Math.ceil((((start - new Date(start.getFullYear(),0,1)) / 86400000) + new Date(start.getFullYear(),0,1).getDay()+1)/7))}`,
    label: `Semana ${pad(start.getDate())}/${pad(start.getMonth()+1)} até ${pad(end.getDate())}/${pad(end.getMonth()+1)}`
  };
};

const metaProgressPercent = (meta, progress) => {
  const items = ensureMetaItemsArray(meta);
  if (!items.length) return 0;
  let total = 0;
  items.forEach(item => {
    const target = Number(item.quantidade || 0) || 0;
    const actual = Number(progress?.items?.[item.id]?.atual || 0) || 0;
    total += target > 0 ? Math.min(actual / target, 1) : 0;
  });
  return Math.round((total / items.length) * 100);
};

const metaItemProgressData = (meta, progress, item) => {
  const target = Number(item?.quantidade || 0) || 0;
  const actual = Number(progress?.items?.[item?.id]?.atual || 0) || 0;
  const percent = target > 0 ? Math.max(0, Math.min(Math.round((actual / target) * 100), 100)) : 0;
  const remaining = Math.max(target - actual, 0);
  const done = target > 0 && actual >= target;
  return { target, actual, percent, remaining, done };
};

const metaIsFullyCompleted = (meta, progress) => {
  const items = ensureMetaItemsArray(meta);
  if (!items.length) return false;
  return items.every(item => metaItemProgressData(meta, progress, item).done);
};

const renderMetaItemCounter = (meta, progress, item) => {
  const data = metaItemProgressData(meta, progress, item);
  return `
    <div class="meta-item-counter ${data.done ? 'done' : ''}">
      <div class="meta-item-counter-top">
        <strong>${item.nome}</strong>
        <span>${data.actual}/${data.target}</span>
      </div>
      <div class="meta-item-counter-bar"><span style="width:${data.percent}%"></span></div>
      <div class="meta-item-counter-bottom">
        <small>${data.done ? 'Meta batida' : `Faltam ${data.remaining}`}</small>
        <small>${data.percent}%</small>
      </div>
    </div>
  `;
};

const closeMetaCreateModal = () => {
  if (els.metaCreateOverlay) els.metaCreateOverlay.style.display = 'none';
  if (els.metaCreateModal) els.metaCreateModal.style.display = 'none';
};
const closeMetaProgressModal = () => {
  if (els.metaProgressOverlay) els.metaProgressOverlay.style.display = 'none';
  if (els.metaProgressModal) els.metaProgressModal.style.display = 'none';
  currentMetaProgressContext = null;
  if (els.metaProgressImages) els.metaProgressImages.value = '';
};
const closeMetaAdminModal = () => {
  if (els.metaAdminOverlay) els.metaAdminOverlay.style.display = 'none';
  if (els.metaAdminModal) els.metaAdminModal.style.display = 'none';
  currentMetaAdminContext = null;
};

const renderMetaDraftItems = () => {
  if (!els.metaCreateItemsList) return;
  if (!metaDraftItems.length) {
    els.metaCreateItemsList.innerHTML = '<p class="small">Nenhum item adicionado ainda.</p>';
    return;
  }
  els.metaCreateItemsList.innerHTML = metaDraftItems.map((item, idx) => `
    <div class="meta-item-row">
      <div>
        <strong>${item.nome}</strong>
        <div class="small">Meta: ${item.quantidade}</div>
      </div>
      <button class="danger action-btn" data-meta-draft-remove="${idx}">Remover</button>
    </div>
  `).join('');
  els.metaCreateItemsList.querySelectorAll('[data-meta-draft-remove]').forEach(btn => {
    btn.onclick = () => {
      metaDraftItems.splice(Number(btn.dataset.metaDraftRemove), 1);
      renderMetaDraftItems();
    };
  });
};

const openMetaCreateModal = async () => {
  metaDraftItems = [];
  if (els.metaTituloInput) els.metaTituloInput.value = '';
  if (els.metaDescricaoInput) els.metaDescricaoInput.value = '';
  if (els.metaPrazoInput) els.metaPrazoInput.value = 7;
  if (els.metaTargetTypeInput) els.metaTargetTypeInput.value = isManagerUser(currentUserData) && !isAdminUser(currentUserData) ? 'organization' : 'all';
  if (els.metaTargetOrgInput) els.metaTargetOrgInput.value = getMetaContextOrgId() || getUserOrganizationId(currentUserData) || 'aguias_mc';
  if (els.metaTargetRoleInput) els.metaTargetRoleInput.value = '';
  if (els.metaTargetUserSearch) els.metaTargetUserSearch.value = '';
  if (els.metaItemNomeInput) els.metaItemNomeInput.value = '';
  if (els.metaItemQtdInput) els.metaItemQtdInput.value = '';
  renderMetaDraftItems();
  await renderMetaOrganizationOptions();
  syncMetaTargetModeUI();
  if (isManagerUser(currentUserData) && !isAdminUser(currentUserData) && els.metaTargetTypeInput) {
    els.metaTargetTypeInput.value = 'organization';
    els.metaTargetTypeInput.disabled = true;
    syncMetaTargetModeUI();
  } else if (els.metaTargetTypeInput) {
    els.metaTargetTypeInput.disabled = false;
  }
  if (isAdminUser(currentUserData) || isManagerUser(currentUserData)) {
    await loadMetaAssignableUsers();
    renderMetaTargetUsersList('');
  }
  if (els.metaCreateOverlay) els.metaCreateOverlay.style.display = 'block';
  if (els.metaCreateModal) els.metaCreateModal.style.display = 'block';
};

const saveMetaDefinition = async () => {
  const titulo = els.metaTituloInput?.value?.trim();
  const descricao = els.metaDescricaoInput?.value?.trim() || '';
  const prazoDias = Number(els.metaPrazoInput?.value || 7);
  let targetType = normalizeMetaTargetType(els.metaTargetTypeInput?.value);
  const targetOrganization = normalizeMetaTargetOrganization(els.metaTargetOrgInput?.value || getMetaContextOrgId() || getUserOrganizationId(currentUserData));
  const targetHierarchyRoleId = String(els.metaTargetRoleInput?.value || '').trim();
  const targetHierarchyRoleTitle = targetHierarchyRoleId ? (els.metaTargetRoleInput?.selectedOptions?.[0]?.textContent || targetHierarchyRoleId) : null;
  if (isManagerUser(currentUserData) && !isAdminUser(currentUserData)) targetType = 'organization';
  const targetUsers = {};
  if (targetType === 'users') {
    [...(els.metaTargetUsersList?.querySelectorAll('[data-meta-target-user]') || [])].forEach(input => {
      if (input.checked) targetUsers[input.dataset.metaTargetUser] = true;
    });
  }
  if (!titulo) return showToast('Informe um título para a meta.', 'error');
  if (!metaDraftItems.length) return showToast('Adicione pelo menos um item/objetivo.', 'error');
  if (!prazoDias || prazoDias < 1) return showToast('Informe um prazo válido em dias.', 'error');
  if (targetType === 'users' && !Object.keys(targetUsers).length) return showToast('Selecione pelo menos um usuário para essa meta.', 'error');
  if (targetType === 'organization' && !targetOrganization) return showToast('Informe uma organização para essa meta.', 'error');
  try {
    setButtonLoading(els.metaSaveBtn, true, 'Salvando meta...');
    const metaRef = push(ref(db, getMetasBasePath()));
    const createdAt = Date.now();
    const weekRange = getWeekRangeFromDate(createdAt);
    const payload = {
      titulo,
      descricao,
      prazoDias,
      createdAt,
      weekKey: weekRange.key,
      weekLabel: weekRange.label,
      weekStartsAt: weekRange.startTs,
      weekEndsAt: weekRange.endTs,
      createdByUid: currentUser.uid,
      createdByName: currentUser.displayName || currentUserData?.displayName || 'Administrador',
      status: 'ativa',
      targetType,
      targetOrganization: targetType === 'organization' ? targetOrganization : null,
      targetOrganizationName: targetType === 'organization' ? (els.metaTargetOrgInput?.selectedOptions?.[0]?.textContent || targetOrganization) : null,
      targetHierarchyRoleId: targetType === 'organization' ? (targetHierarchyRoleId || null) : null,
      targetHierarchyRoleTitle: targetType === 'organization' ? targetHierarchyRoleTitle : null,
      targetUsers: targetType === 'users' ? targetUsers : {},
      items: metaDraftItems.reduce((acc, item, index) => {
        const itemId = item.id || `item_${index + 1}`;
        acc[itemId] = { id: itemId, nome: item.nome, quantidade: item.quantidade };
        return acc;
      }, {})
    };
    await set(metaRef, payload);
    await adminLogAction('create_meta', { title: titulo, deadlineDays: prazoDias, itemCount: metaDraftItems.length, targetType, organizacaoId: targetOrganization || null });
    showToast('Meta criada com sucesso.', 'success');
    closeMetaCreateModal();
    loadMetasView();
  } catch (error) {
    showToast(`Erro ao criar meta: ${error.message}`, 'error');
  } finally {
    setButtonLoading(els.metaSaveBtn, false);
  }
};

const compressImageFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxSide = 1280;
      let { width, height } = img;
      if (width > height && width > maxSide) {
        height = Math.round(height * (maxSide / width));
        width = maxSide;
      } else if (height >= width && height > maxSide) {
        width = Math.round(width * (maxSide / height));
        height = maxSide;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = reject;
    img.src = reader.result;
  };
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

const renderMetaProgressImages = (images = []) => {
  if (!els.metaProgressExistingImages) return;
  if (!images.length) {
    els.metaProgressExistingImages.innerHTML = '<p class="small">Nenhuma imagem enviada ainda.</p>';
    return;
  }
  els.metaProgressExistingImages.innerHTML = images.map((src, idx) => `
    <div class="meta-image-card">
      <img src="${src}" alt="Prova da meta ${idx + 1}">
      <button class="danger action-btn" data-remove-meta-image="${idx}">Remover</button>
    </div>
  `).join('');
  els.metaProgressExistingImages.querySelectorAll('[data-remove-meta-image]').forEach(btn => {
    btn.onclick = () => {
      if (!currentMetaProgressContext) return;
      currentMetaProgressContext.images.splice(Number(btn.dataset.removeMetaImage), 1);
      renderMetaProgressImages(currentMetaProgressContext.images);
    };
  });
};

const openMetaProgressModal = async (metaId) => {
  const meta = metaViewCache.metas?.[metaId];
  if (!meta || !currentUser) return;
  const snap = await get(ref(db, `${getMetaProgressBasePath()}/${metaId}/${currentUser.uid}`));
  const progress = snap.exists() ? (snap.val() || {}) : {};
  const canConclude = await canCurrentUserConcludeMeta();
  currentMetaProgressContext = {
    metaId,
    meta,
    progress,
    canConclude,
    images: ensureMetaImagesArray(progress.images)
  };
  if (els.metaProgressTitle) els.metaProgressTitle.textContent = `Atualizar meta: ${meta.titulo}`;
  if (els.metaProgressInfo) els.metaProgressInfo.textContent = `Prazo: ${meta.prazoDias} dia(s) • ${deadlineText(meta)}`;
  const items = ensureMetaItemsArray(meta);
  els.metaProgressItems.innerHTML = items.map(item => {
    const data = metaItemProgressData(meta, progress, item);
    return `
    <div class="meta-progress-row" data-meta-progress-row="${item.id}">
      <div class="meta-progress-row-info">
        <strong>${item.nome}</strong>
        <div class="small">Meta da semana: ${item.quantidade}</div>
        <div class="meta-item-counter-bar"><span style="width:${data.percent}%"></span></div>
        <div class="meta-progress-inline-stats">
          <span data-meta-progress-current="${item.id}">${data.actual}</span>/<span>${data.target}</span>
          <small data-meta-progress-remaining="${item.id}">${data.done ? 'Meta batida' : `Faltam ${data.remaining}`}</small>
        </div>
      </div>
      <input type="number" min="0" data-meta-progress-item="${item.id}" data-meta-progress-target="${data.target}" value="${data.actual}">
    </div>
  `}).join('');
  els.metaProgressItems.querySelectorAll('[data-meta-progress-item]').forEach(input => {
    input.oninput = () => {
      const target = Number(input.dataset.metaProgressTarget || 0) || 0;
      const current = Number(input.value || 0) || 0;
      const percent = target > 0 ? Math.max(0, Math.min(Math.round((current / target) * 100), 100)) : 0;
      const row = input.closest('[data-meta-progress-row]');
      const bar = row?.querySelector('.meta-item-counter-bar span');
      const currentEl = row?.querySelector(`[data-meta-progress-current="${input.dataset.metaProgressItem}"]`);
      const remainingEl = row?.querySelector(`[data-meta-progress-remaining="${input.dataset.metaProgressItem}"]`);
      if (bar) bar.style.width = `${percent}%`;
      if (currentEl) currentEl.textContent = String(current);
      if (remainingEl) remainingEl.textContent = current >= target ? 'Meta batida' : `Faltam ${Math.max(target - current, 0)}`;
      row?.classList.toggle('done', target > 0 && current >= target);
    };
  });
  els.metaProgressNotes.value = progress.notes || '';
  renderMetaProgressImages(currentMetaProgressContext.images);
  if (els.metaCompleteBtn) els.metaCompleteBtn.style.display = canConclude ? 'inline-block' : 'none';
  if (els.metaProgressInfo) {
    els.metaProgressInfo.textContent += canConclude ? ' • Você pode concluir esta meta.' : ' • Apenas líder/gerente ou cargos autorizados podem concluir.';
  }
  els.metaProgressOverlay.style.display = 'block';
  els.metaProgressModal.style.display = 'block';
};

const saveMetaProgress = async (markComplete = false) => {
  if (!currentMetaProgressContext || !currentUser) return;
  if (markComplete && !currentMetaProgressContext.canConclude) return showToast('Seu cargo não pode concluir metas. Apenas líder, gerente ou cargos autorizados.', 'error');
  try {
    setButtonLoading(els.metaSaveProgressBtn, true, 'Salvando...');
    if (markComplete) setButtonLoading(els.metaCompleteBtn, true, 'Concluindo...');
    const itemInputs = [...els.metaProgressItems.querySelectorAll('[data-meta-progress-item]')];
    const itemsPayload = {};
    itemInputs.forEach(input => {
      itemsPayload[input.dataset.metaProgressItem] = { atual: Number(input.value || 0) || 0 };
    });
    const files = [...(els.metaProgressImages?.files || [])];
    if (files.length) {
      const encoded = await Promise.all(files.map(compressImageFile));
      currentMetaProgressContext.images.push(...encoded);
    }
    const nextProgress = { items: itemsPayload };
    const autoCompleted = currentMetaProgressContext.canConclude && metaIsFullyCompleted(currentMetaProgressContext.meta, nextProgress);
    const completedAt = (markComplete || autoCompleted)
      ? (currentMetaProgressContext.progress?.completedAt || Date.now())
      : (currentMetaProgressContext.progress?.completedAt || null);
    const payload = {
      uid: currentUser.uid,
      displayName: currentUser.displayName || currentUserData?.displayName || 'Usuário',
      tag: displayUserTag(currentUserData?.tag),
      notes: els.metaProgressNotes.value.trim(),
      updatedAt: Date.now(),
      startedAt: currentMetaProgressContext.progress?.startedAt || Date.now(),
      items: itemsPayload,
      images: metaImagesToObject(currentMetaProgressContext.images),
      completedAt,
      status: (markComplete || autoCompleted) ? 'concluida' : 'em_andamento'
    };
    await update(ref(db, `${getMetaProgressBasePath()}/${currentMetaProgressContext.metaId}/${currentUser.uid}`), payload);
    showToast((markComplete || autoCompleted) ? 'Meta concluída com sucesso.' : 'Progresso salvo com sucesso.', 'success');
    closeMetaProgressModal();
    loadMetasView();
  } catch (error) {
    showToast(`Erro ao salvar progresso: ${error.message}`, 'error');
  } finally {
    setButtonLoading(els.metaSaveProgressBtn, false);
    setButtonLoading(els.metaCompleteBtn, false);
  }
};

const openMetaAdminModal = async (metaId) => {
  const meta = metaViewCache.metas?.[metaId];
  if (!meta) return;
  currentMetaAdminContext = { metaId, meta };
  const [progressSnap, usersSnap] = await Promise.all([
    get(ref(db, `${getMetaProgressBasePath()}/${metaId}`)),
    Object.keys(metaViewCache.users || {}).length ? Promise.resolve({ exists: () => true, val: () => metaViewCache.users }) : get(ref(db, 'usuarios'))
  ]);
  const progressMap = progressSnap.exists() ? (progressSnap.val() || {}) : {};
  const usersMap = usersSnap.exists ? (usersSnap.exists() ? (usersSnap.val() || {}) : {}) : (metaViewCache.users || {});
  metaViewCache.users = usersMap;
  const audienceUsers = getEligibleUsersForMeta(meta, usersMap);
  const rows = audienceUsers.map(user => [user.uid, progressMap[user.uid] || null, user]).sort((a,b) => ((b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0)) || ((a[2]?.displayName || '').localeCompare(b[2]?.displayName || '', 'pt-BR')));
  els.metaAdminTitle.textContent = `Progresso geral • ${meta.titulo}`;
  const completedCount = rows.filter(([, progress]) => !!progress?.completedAt).length;
  const pendingCount = Math.max(rows.length - completedCount, 0);
  if (!rows.length) {
    els.metaAdminBody.innerHTML = '<p>Nenhum usuário elegível para essa meta ainda.</p>';
  } else {
    const summaryHtml = `
      <div class="meta-summary" style="margin-bottom:16px;">
        <div class="meta-summary-card"><span>Destinatários</span><strong>${rows.length}</strong></div>
        <div class="meta-summary-card"><span>Concluídas</span><strong>${completedCount}</strong></div>
        <div class="meta-summary-card"><span>Não concluídas</span><strong>${pendingCount}</strong></div>
      </div>`;
    els.metaAdminBody.innerHTML = summaryHtml + rows.map(([uid, progress, user]) => {
      const status = metaStatusLabel(meta, progress);
      const pct = metaProgressPercent(meta, progress || {});
      const items = ensureMetaItemsArray(meta).map(item => renderMetaItemCounter(meta, progress || {}, item)).join('');
      const images = ensureMetaImagesArray(progress?.images).map(src => `<a class="meta-proof-link" href="${src}" target="_blank">Abrir print</a>`).join(' ');
      return `
        <div class="meta-admin-user-card status-${status.toLowerCase().normalize('NFD').replace(/[^a-z]/g,'')}">
          <div class="meta-admin-user-top">
            <div>
              <strong>${user.displayName || progress?.displayName || uid}</strong>
              <div class="small">${publicRoleLabel(user.tag || progress?.tag || 'visitante', user.role)} • Atualizado em ${formatDateBr(progress?.updatedAt)}${user.hierarchyRoleTitle ? ` • Cargo: ${user.hierarchyRoleTitle}` : ''}</div>
            </div>
            <span class="meta-status-pill ${status.toLowerCase().normalize('NFD').replace(/[^a-z]/g,'')}">${status}</span>
          </div>
          <div class="meta-progress-bar"><span style="width:${pct}%"></span></div>
          <div class="small" style="margin: 8px 0 10px;">${pct}% concluído • ${progress?.completedAt ? `Concluiu em ${formatDateBr(progress.completedAt)}` : deadlineText(meta)}</div>
          <div class="small">${meta.weekLabel || 'Meta semanal'} • ${getMetaAudienceLabel(meta)}</div>
          <div class="meta-item-list compact">${items}</div>
          ${progress?.notes ? `<p><strong>Observações:</strong> ${progress.notes}</p>` : ''}
          ${images ? `<div class="meta-proof-links">${images}</div>` : '<p class="small">Sem prints anexados.</p>'}
        </div>
      `;
    }).join('');
  }
  els.metaAdminOverlay.style.display = 'block';
  els.metaAdminModal.style.display = 'block';
};

const deleteMetaDefinition = async () => {
  if (!currentMetaAdminContext) return;
  if (!confirm(`Excluir a meta "${currentMetaAdminContext.meta.titulo}"? O progresso de todos os usuários também será apagado.`)) return;
  try {
    await remove(ref(db, `${getMetasBasePath()}/${currentMetaAdminContext.metaId}`));
    await remove(ref(db, `${getMetaProgressBasePath()}/${currentMetaAdminContext.metaId}`));
    await adminLogAction('delete_meta', { title: currentMetaAdminContext.meta.titulo, metaId: currentMetaAdminContext.metaId });
    showToast('Meta excluída.', 'success');
    closeMetaAdminModal();
    loadMetasView();
  } catch (error) {
    showToast(`Erro ao excluir meta: ${error.message}`, 'error');
  }
};

const renderMetaSummary = (metas, progressMap) => {
  if (!els.metaSummary) return;
  const isAdmin = isAdminUser(currentUserData);
  const isManager = isAdmin || isManagerUser(currentUserData);
  const contextOrgId = getMetaContextOrgId();
  const visibleList = Object.entries(metas || {}).filter(([metaId, meta]) => {
    if (isAdmin) {
      if (!contextOrgId) return false;
      return normalizeMetaTargetType(meta?.targetType) === 'organization' && normalizeMetaTargetOrganization(meta?.targetOrganization) === contextOrgId;
    }
    return isManager || metaAppliesToUser(meta, currentUser?.uid, currentUserData);
  });
  const total = visibleList.length;
  let concluidas = 0;
  let atrasadas = 0;
  let naoConcluidas = 0;
  visibleList.forEach(([metaId, meta]) => {
    const progress = progressMap?.[metaId]?.[currentUser?.uid] || null;
    const status = metaStatusLabel(meta, progress);
    if (status === 'Realizou') concluidas += 1;
    if (status === 'Nada feito') atrasadas += 1;
    if (status !== 'Realizou') naoConcluidas += 1;
  });
  els.metaSummary.innerHTML = `
    <div class="meta-summary-card"><span>Total de metas</span><strong>${total}</strong></div>
    <div class="meta-summary-card"><span>Concluídas</span><strong>${concluidas}</strong></div>
    <div class="meta-summary-card"><span>Não concluídas</span><strong>${naoConcluidas}</strong></div>
    <div class="meta-summary-card"><span>Atrasadas</span><strong>${atrasadas}</strong></div>
  `;
};

const renderMetaList = (metas, progressMap) => {
  if (!els.metaList) return;
  const isAdmin = isAdminUser(currentUserData);
  const isManager = isAdminUser(currentUserData) || isManagerUser(currentUserData);
  const contextOrgId = getMetaContextOrgId();
  const entries = Object.entries(metas || {})
.filter(([, meta]) => {
  if (isAdmin) {
    if (!contextOrgId) return false;
    return normalizeMetaTargetType(meta?.targetType) === 'organization' && normalizeMetaTargetOrganization(meta?.targetOrganization) === contextOrgId;
  }
  return isManager || metaAppliesToUser(meta, currentUser?.uid, currentUserData);
})
    .sort((a,b) => (b[1]?.createdAt || 0) - (a[1]?.createdAt || 0));
  if (!entries.length) {
    els.metaList.innerHTML = '<div class="empty-state">Nenhuma meta disponível para você no momento.</div>';
    return;
  }
  els.metaList.innerHTML = entries.map(([metaId, meta]) => {
    const progress = progressMap?.[metaId]?.[currentUser?.uid] || null;
    const status = metaStatusLabel(meta, progress);
    const pct = metaProgressPercent(meta, progress);
    const statusClass = status.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
    const itemsHtml = ensureMetaItemsArray(meta).map(item => renderMetaItemCounter(meta, progress, item)).join('');
    const eligibleUsers = getEligibleUsersForMeta(meta, metaViewCache.users || {});
    const doneCount = eligibleUsers.filter(user => !!progressMap?.[metaId]?.[user.uid]?.completedAt).length;
    const pendingCount = Math.max(eligibleUsers.length - doneCount, 0);
    return `
      <article class="meta-card-view status-${statusClass}">
        <div class="meta-card-top">
          <div>
            <h3>${meta.titulo}</h3>
            <p>${meta.descricao || 'Meta criada pela liderança para acompanhamento de desempenho.'}</p>
          </div>
          <span class="meta-status-pill ${statusClass}">${status}</span>
        </div>
        <div class="meta-progress-bar"><span style="width:${pct}%"></span></div>
        <div class="meta-meta-row">
          <span><strong>Prazo:</strong> ${meta.prazoDias} dia(s)</span>
          <span><strong>Semana:</strong> ${meta.weekLabel || 'Sem semana definida'}</span>
          <span><strong>Alvo:</strong> <span class="meta-target-pill">${getMetaAudienceLabel(meta)}</span></span>
          <span><strong>Criada por:</strong> ${meta.createdByName || 'Admin'}</span>
        </div>
        <div class="meta-item-list">${itemsHtml}</div>
        <div class="meta-card-footer">
          <div class="small">${pct}% concluído por você • ${status === 'Realizou' ? 'verde: realizou' : (status === 'Incompleto' ? 'amarelo: incompleto' : 'vermelho: nada feito')}</div>
          <div class="actions" style="margin:0;">
            <button class="primary" data-open-meta-progress="${metaId}">Atualizar progresso</button>
            ${isManager ? `<button class="muted" data-open-meta-admin="${metaId}">Ver andamento (${doneCount} concluídas / ${pendingCount} não concluídas)</button>` : ''}
          </div>
        </div>
      </article>
    `;
  }).join('');

  els.metaList.querySelectorAll('[data-open-meta-progress]').forEach(btn => btn.onclick = () => openMetaProgressModal(btn.dataset.openMetaProgress));
  els.metaList.querySelectorAll('[data-open-meta-admin]').forEach(btn => btn.onclick = () => openMetaAdminModal(btn.dataset.openMetaAdmin));
};

const loadMetasView = async () => {
  if (!currentUser) return;
  try {
    setContainerLoading(els.metaList, 'Carregando metas...');
    const reads = [get(ref(db, getMetasBasePath())), get(ref(db, getMetaProgressBasePath()))];
    if (isAdminUser(currentUserData) || isManagerUser(currentUserData)) reads.push(get(ref(db, 'usuarios')));
    const responses = await Promise.all(reads);
    const metasSnap = responses[0];
    const progressSnap = responses[1];
    const usersSnap = responses[2];
    const metas = metasSnap.exists() ? (metasSnap.val() || {}) : {};
    const progress = progressSnap.exists() ? (progressSnap.val() || {}) : {};
    const users = usersSnap && usersSnap.exists() ? getMetaContextUsers(usersSnap.val() || {}) : (currentUser ? { [currentUser.uid]: currentUserData || {} } : {});
    metaViewCache = { metas, progress, users };
    renderMetaSummary(metas, progress);
    await renderMetaAdminContextSelector();
    renderMetaList(metas, progress);
    if (isAdminUser(currentUserData) && !getMetaContextOrgId()) { els.metaList.innerHTML = '<div class="empty-state">Selecione uma organização para acompanhar as metas sem aparecer nelas.</div>'; }
  } catch (error) {
    els.metaList.innerHTML = `<div class="empty-state">Erro ao carregar metas: ${error.message}</div>`;
  }
};

if (els.metaBtn) els.metaBtn.onclick = () => toggleView('meta');
if (els.toggleCalcBtnMeta) els.toggleCalcBtnMeta.onclick = () => toggleView('main');
if (els.metaRefreshBtn) els.metaRefreshBtn.onclick = () => loadMetasView();
if (els.metaOpenCreateBtn) els.metaOpenCreateBtn.onclick = () => openMetaCreateModal();
if (els.metaTargetTypeInput) els.metaTargetTypeInput.onchange = () => syncMetaTargetModeUI();
if (els.metaTargetUserSearch) els.metaTargetUserSearch.oninput = () => renderMetaTargetUsersList(els.metaTargetUserSearch.value);
if (els.metaCancelCreateBtn) els.metaCancelCreateBtn.onclick = () => closeMetaCreateModal();
if (els.metaCreateOverlay) els.metaCreateOverlay.onclick = () => closeMetaCreateModal();
if (els.metaCloseProgressBtn) els.metaCloseProgressBtn.onclick = () => closeMetaProgressModal();
if (els.metaProgressOverlay) els.metaProgressOverlay.onclick = () => closeMetaProgressModal();
if (els.metaCloseAdminBtn) els.metaCloseAdminBtn.onclick = () => closeMetaAdminModal();
if (els.metaAdminOverlay) els.metaAdminOverlay.onclick = () => closeMetaAdminModal();
if (els.metaDeleteBtn) els.metaDeleteBtn.onclick = () => deleteMetaDefinition();
if (els.metaAddItemBtn) els.metaAddItemBtn.onclick = () => {
  const nome = els.metaItemNomeInput.value.trim();
  const quantidade = Number(els.metaItemQtdInput.value || 0);
  if (!nome || quantidade <= 0) return showToast('Informe nome e quantidade válidos para o item.', 'error');
  metaDraftItems.push({ id: `item_${Date.now()}`, nome, quantidade });
  els.metaItemNomeInput.value = '';
  els.metaItemQtdInput.value = '';
  renderMetaDraftItems();
};
if (els.metaSaveBtn) els.metaSaveBtn.onclick = () => saveMetaDefinition();
if (els.metaSaveProgressBtn) els.metaSaveProgressBtn.onclick = () => saveMetaProgress(false);
if (els.metaCompleteBtn) els.metaCompleteBtn.onclick = () => saveMetaProgress(true);

if (els.metaTargetOrgInput) els.metaTargetOrgInput.onchange = async () => { await renderMetaRoleOptions(els.metaTargetOrgInput.value || ''); await loadMetaAssignableUsers(); if (els.metaTargetUsersWrap?.style.display !== 'none') renderMetaTargetUsersList(els.metaTargetUserSearch?.value || ''); };
