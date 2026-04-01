let currentHierarchyOrgId = '';
let currentHierarchyOrgMap = {};
let currentHierarchyUsersMap = {};
let currentHierarchyRowsCache = [];
let currentHierarchyFocusRoleId = '';

const hierarchyEsc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const hierarchyCanEdit = (orgId = null) => canManageOwnOrganization(currentUserData, orgId) && userCan('manageHierarchy');
const hierarchyCanCreateOwnOrg = () => isManagerUser(currentUserData) && !getUserOrganizationId(currentUserData);

const defaultHierarchyTemplates = {
  aguias_mc: [
    { titulo: 'Presidência', nome: 'Define a visão da organização e coordena as decisões principais.', ordem: 1, canCompleteMeta: true },
    { titulo: 'Diretoria', nome: 'Acompanha as operações, metas e organização interna.', ordem: 2, canCompleteMeta: true },
    { titulo: 'Coordenação', nome: 'Organiza membros, distribui funções e supervisiona a equipe.', ordem: 3, canCompleteMeta: false },
    { titulo: 'Base operacional', nome: 'Membros ativos da organização no dia a dia.', ordem: 4, canCompleteMeta: false }
  ]
};

const hierarchyDefaultRows = (orgId) => {
  const normalized = normalizeOrganizationId(orgId);
  const template = defaultHierarchyTemplates[normalized] || [
    { titulo: 'Liderança', nome: 'Responsável principal pela organização.', ordem: 1, canCompleteMeta: true },
    { titulo: 'Gestão', nome: 'Acompanha metas, membros e andamento interno.', ordem: 2, canCompleteMeta: true },
    { titulo: 'Operacional', nome: 'Executa ações e mantém a organização em movimento.', ordem: 3, canCompleteMeta: false },
    { titulo: 'Membros', nome: 'Base ativa da organização.', ordem: 4, canCompleteMeta: false }
  ];
  return template.map((item, index) => ({
    id: `row_${Date.now()}_${index}`,
    titulo: item.titulo,
    nome: item.nome,
    ordem: item.ordem,
    canCompleteMeta: !!item.canCompleteMeta
  }));
};

const hierarchyGetOrgVisual = (orgId, orgData = null) => {
  const data = orgData || currentHierarchyOrgMap[normalizeOrganizationId(orgId)] || {};
  const nome = String(data?.nome || data?.organizacaoNome || orgId || '').trim() || 'Organização';
  return {
    id: normalizeOrganizationId(orgId || data?.id || nome),
    nome,
    logoUrl: String(data?.logoUrl || data?.fotoUrl || '').trim(),
    cor: String(data?.cor || data?.accent || '').trim()
  };
};

const hierarchyBuildOrgOptions = async () => {
  const orgSnap = await get(ref(db, MANAGED_ORG_PATH)).catch(() => ({ exists: () => false, val: () => ({}) }));
  const orgMap = orgSnap.exists() ? (orgSnap.val() || {}) : {};
  const ownOrg = getUserOrganizationId(currentUserData);
  if (ownOrg && !orgMap[ownOrg]) {
    orgMap[ownOrg] = { nome: getOrganizationLabel(currentUserData, ownOrg) };
  }
  let list = Object.entries(orgMap).map(([id, data]) => ({
    id: normalizeOrganizationId(id || data?.nome || ''),
    nome: String(data?.nome || data?.organizacaoNome || id).trim() || id,
    logoUrl: String(data?.logoUrl || data?.fotoUrl || '').trim(),
    cor: String(data?.cor || data?.accent || '').trim()
  })).filter(item => item.id);
  if (isManagerUser(currentUserData) && !isAdminUser(currentUserData)) {
    list = list.filter(item => item.id === ownOrg);
  }
  list.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  currentHierarchyOrgMap = Object.fromEntries(list.map(item => [item.id, item]));
  return list;
};

const hierarchyRenderOrgCards = (orgs = []) => {
  if (!els.hierarchyOrgCards) return;
  els.hierarchyOrgCards.innerHTML = '';
  if (!orgs.length) return;
  const wrap = document.createElement('div');
  wrap.className = 'hierarchy-org-card-grid';
  wrap.innerHTML = orgs.map(org => `
    <button type="button" class="hierarchy-org-card ${currentHierarchyOrgId === org.id ? 'is-active' : ''}" data-org-pick="${hierarchyEsc(org.id)}" style="${org.cor ? `--hier-org-accent:${org.cor};` : ''}">
      <div class="hierarchy-org-card-media">${org.logoUrl ? `<img src="${hierarchyEsc(org.logoUrl)}" alt="${hierarchyEsc(org.nome)}">` : `<span>${hierarchyEsc(org.nome.slice(0,2).toUpperCase())}</span>`}</div>
      <div class="hierarchy-org-card-copy">
        <strong>${hierarchyEsc(org.nome)}</strong>
        <small>${currentHierarchyOrgId === org.id ? 'Selecionada agora' : 'Abrir organização'}</small>
      </div>
    </button>
  `).join('');
  els.hierarchyOrgCards.appendChild(wrap);
  wrap.querySelectorAll('[data-org-pick]').forEach(btn => {
    btn.onclick = () => {
      currentHierarchyOrgId = normalizeOrganizationId(btn.dataset.orgPick || '');
      if (els.hierarchyOrgSelect) els.hierarchyOrgSelect.value = currentHierarchyOrgId;
      loadHierarchyView();
    };
  });
};

const hierarchyGetMembersForOrg = (orgId) => Object.entries(currentHierarchyUsersMap || {})
  .map(([uid, data]) => ({ uid, ...(data || {}) }))
  .filter(user => getUserOrganizationId(user) === normalizeOrganizationId(orgId));

const hierarchyGetAvailableUsers = () => Object.entries(currentHierarchyUsersMap || {})
  .map(([uid, data]) => ({ uid, ...(data || {}) }))
  .filter(user => {
    if (isAdminUser(user)) return false;
    return !getUserOrganizationId(user);
  })
  .sort((a, b) => String(a.gameName || a.displayName || '').localeCompare(String(b.gameName || b.displayName || ''), 'pt-BR'));

const hierarchyCollectRows = () => ([...(els.hierarchyList?.querySelectorAll('.hierarchy-role-card') || [])]
  .map((card, idx) => ({
    id: card.dataset.hierarchyId || `row_${idx + 1}`,
    titulo: card.querySelector('[data-hierarchy-field="titulo"]')?.value?.trim() || '',
    nome: card.querySelector('[data-hierarchy-field="nome"]')?.value?.trim() || '',
    ordem: idx + 1,
    canCompleteMeta: !!card.querySelector('[data-hierarchy-field="canCompleteMeta"]')?.checked
  }))
  .filter(item => item.titulo));

const hierarchyMoveRow = (rowId, direction) => {
  const rows = hierarchyCollectRows();
  const index = rows.findIndex(item => String(item.id) === String(rowId));
  if (index < 0) return;
  const nextIndex = direction === 'up' ? index - 1 : index + 1;
  if (nextIndex < 0 || nextIndex >= rows.length) return;
  const [moved] = rows.splice(index, 1);
  rows.splice(nextIndex, 0, moved);
  currentHierarchyFocusRoleId = rowId;
  hierarchyRenderBoard(rows, hierarchyCanEdit(currentHierarchyOrgId), hierarchyGetMembersForOrg(currentHierarchyOrgId), hierarchyGetAvailableUsers(), currentHierarchyOrgMap[currentHierarchyOrgId] || null);
};

const hierarchyRoleStats = (row, members) => {
  const total = members.length;
  const subtitle = row.canCompleteMeta ? 'Pode concluir metas' : 'Conclusão restrita';
  return { total, subtitle };
};

const hierarchyMemberCard = (member, canEdit, rowId) => `
  <article class="hierarchy-member-card">
    <div class="hierarchy-member-head">
      <div>
        <strong>${hierarchyEsc(member.gameName || member.displayName || 'Usuário')}</strong>
        <div class="hierarchy-member-login">${hierarchyEsc(member.displayName || 'Sem login definido')}</div>
      </div>
      <span class="hierarchy-member-tag">${hierarchyEsc(publicRoleLabel(member.tag, member.role))}</span>
    </div>
    <div class="hierarchy-member-info-grid">
      <div><span>ID jogo</span><strong>${hierarchyEsc(member.gameId || '—')}</strong></div>
      <div><span>Número</span><strong>${hierarchyEsc(member.gameNumber || '—')}</strong></div>
    </div>
    <div class="hierarchy-member-resp">${member.responsabilidade ? `Responsabilidade: ${hierarchyEsc(member.responsabilidade)}` : 'Sem responsabilidade definida'}</div>
    ${canEdit ? `<div class="hierarchy-member-actions"><button type="button" class="danger action-btn hierarchy-unassign-btn" data-user-id="${hierarchyEsc(member.uid)}" data-role-id="${hierarchyEsc(rowId)}">Remover</button></div>` : ''}
  </article>`;

const hierarchyCandidateCard = (member, roleId) => `
  <article class="hierarchy-candidate-card">
    <div class="hierarchy-candidate-main">
      <strong>${hierarchyEsc(member.gameName || member.displayName || 'Usuário')}</strong>
      <small>${hierarchyEsc(member.displayName || 'Sem login definido')}</small>
    </div>
    <div class="hierarchy-candidate-pills">
      <span>ID ${hierarchyEsc(member.gameId || '—')}</span>
      <span>Número ${hierarchyEsc(member.gameNumber || '—')}</span>
    </div>
    ${member.responsabilidade ? `<div class="hierarchy-candidate-resp">${hierarchyEsc(member.responsabilidade)}</div>` : ''}
    <button type="button" class="primary action-btn hierarchy-assign-btn" data-role-id="${hierarchyEsc(roleId)}" data-user-id="${hierarchyEsc(member.uid)}">Adicionar ao cargo</button>
  </article>`;

const hierarchyStudio = (selectedRole, availableUsers, canEdit) => {
  if (!canEdit || !selectedRole) return '';
  return `
    <section class="hierarchy-studio-card">
      <div class="hierarchy-studio-head">
        <div>
          <span class="hierarchy-section-kicker">Painel criativo</span>
          <h4>${hierarchyEsc(selectedRole.titulo || 'Cargo selecionado')}</h4>
          <p>Escolha pessoas livres do sistema para entrar neste cargo. Usuários já ligados a alguma organização não aparecem aqui.</p>
        </div>
      </div>
      <div class="hierarchy-candidate-grid">
        ${availableUsers.length ? availableUsers.map(user => hierarchyCandidateCard(user, selectedRole.id)).join('') : '<div class="hierarchy-empty-card">Nenhum usuário livre disponível no momento.</div>'}
      </div>
    </section>`;
};

const hierarchyRenderBoard = (rows = [], canEdit = false, members = [], availableUsers = [], orgData = null) => {
  if (!els.hierarchyList) return;
  currentHierarchyRowsCache = [...rows].sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0));
  const org = hierarchyGetOrgVisual(currentHierarchyOrgId, orgData);
  const focusRole = currentHierarchyRowsCache.find(item => String(item.id) === String(currentHierarchyFocusRoleId)) || currentHierarchyRowsCache[0] || null;
  currentHierarchyFocusRoleId = focusRole?.id || '';

  const banner = currentHierarchyOrgId ? `
    <section class="hierarchy-hero-card" style="${org.cor ? `--hier-org-accent:${org.cor};` : ''}">
      <div class="hierarchy-hero-media">${org.logoUrl ? `<img src="${hierarchyEsc(org.logoUrl)}" alt="${hierarchyEsc(org.nome)}">` : `<span>${hierarchyEsc(org.nome.slice(0,2).toUpperCase())}</span>`}</div>
      <div class="hierarchy-hero-copy">
        <span class="hierarchy-section-kicker">Estrutura da organização</span>
        <h3>${hierarchyEsc(org.nome)}</h3>
        <p>${canEdit ? 'Monte a estrutura da sua organização com clareza. Crie cargos, distribua membros e mantenha tudo bonito, legível e confortável de usar.' : 'Visualização oficial da estrutura da sua organização.'}</p>
      </div>
      ${canEdit ? `<div class="hierarchy-hero-actions"><button type="button" class="muted action-btn hierarchy-edit-org-btn">Editar organização</button><button type="button" class="danger action-btn hierarchy-delete-org-btn">Apagar organização</button></div>` : ''}<div class="hierarchy-hero-stats">
        <div><strong>${currentHierarchyRowsCache.length}</strong><span>Cargos</span></div>
        <div><strong>${members.length}</strong><span>Membros</span></div>
        <div><strong>${currentHierarchyRowsCache.filter(item => item.canCompleteMeta).length}</strong><span>Podem concluir meta</span></div>
      </div>
    </section>` : '';

  const board = currentHierarchyRowsCache.length ? `
    <div class="hierarchy-role-grid">
      ${currentHierarchyRowsCache.map((row, idx) => {
        const roleMembers = members.filter(member => String(member.hierarchyRoleId || '') === String(row.id));
        const stats = hierarchyRoleStats(row, roleMembers);
        const focused = String(currentHierarchyFocusRoleId) === String(row.id);
        return `
          <article class="hierarchy-role-card ${focused ? 'is-focused' : ''}" data-hierarchy-id="${hierarchyEsc(row.id)}">
            <div class="hierarchy-role-topbar">
              <span class="hierarchy-role-order">${idx + 1}</span>
              <div class="hierarchy-role-pills">
                <span class="hierarchy-role-pill">${stats.total} membro${stats.total === 1 ? '' : 's'}</span>
                <span class="hierarchy-role-pill ${row.canCompleteMeta ? 'is-success' : ''}">${hierarchyEsc(stats.subtitle)}</span>
              </div>
            </div>
            <div class="hierarchy-role-editor ${canEdit ? 'is-editable' : 'is-readonly'}">
              ${canEdit ? `
                <label>
                  <span>Nome do cargo</span>
                  <input class="hierarchy-input" data-hierarchy-field="titulo" value="${hierarchyEsc(row.titulo || '')}" placeholder="Ex: Diretor operacional">
                </label>
                <label>
                  <span>Função do cargo</span>
                  <textarea class="hierarchy-textarea" data-hierarchy-field="nome" rows="2" placeholder="Explique rapidamente o papel desse cargo">${hierarchyEsc(row.nome || '')}</textarea>
                </label>
                <label class="hierarchy-toggle-line">
                  <input type="checkbox" data-hierarchy-field="canCompleteMeta" ${row.canCompleteMeta ? 'checked' : ''}>
                  <span>Esse cargo pode concluir metas</span>
                </label>
              ` : `
                <h4>${hierarchyEsc(row.titulo || 'Cargo sem nome')}</h4>
                <p>${hierarchyEsc(row.nome || 'Sem descrição adicional para este cargo.')}</p>
              `}
            </div>
            ${canEdit ? `
              <div class="hierarchy-role-actions">
                <button type="button" class="muted action-btn hierarchy-focus-btn" data-hierarchy-focus="${hierarchyEsc(row.id)}">${focused ? 'Selecionado' : 'Gerenciar pessoas'}</button>
                <button type="button" class="muted action-btn hierarchy-move-btn" data-hierarchy-move="up" data-hierarchy-id="${hierarchyEsc(row.id)}">↑</button>
                <button type="button" class="muted action-btn hierarchy-move-btn" data-hierarchy-move="down" data-hierarchy-id="${hierarchyEsc(row.id)}">↓</button>
                <button type="button" class="danger action-btn hierarchy-remove-btn" data-hierarchy-remove="${hierarchyEsc(row.id)}">Remover</button>
              </div>
            ` : ''}
            <div class="hierarchy-people-wrap">
              <div class="hierarchy-people-title">Pessoas nesse cargo</div>
              <div class="hierarchy-people-grid">
                ${roleMembers.length ? roleMembers.map(member => hierarchyMemberCard(member, canEdit, row.id)).join('') : '<div class="hierarchy-empty-card">Nenhum usuário atribuído a este cargo.</div>'}
              </div>
            </div>
          </article>`;
      }).join('')}
    </div>
    ${hierarchyStudio(focusRole, availableUsers, canEdit)}` : '<div class="hierarchy-empty-card hierarchy-empty-board">Nenhum cargo cadastrado ainda. Crie o primeiro cargo para começar sua estrutura.</div>';

  els.hierarchyList.innerHTML = banner + board;

  els.hierarchyList.querySelectorAll('.hierarchy-focus-btn').forEach(btn => {
    btn.onclick = () => {
      currentHierarchyFocusRoleId = btn.dataset.hierarchyFocus || '';
      hierarchyRenderBoard(hierarchyCollectRows(), canEdit, members, availableUsers, orgData);
    };
  });
  els.hierarchyList.querySelectorAll('.hierarchy-remove-btn').forEach(btn => {
    btn.onclick = () => {
      const rowId = btn.dataset.hierarchyRemove || '';
      const nextRows = hierarchyCollectRows().filter(item => String(item.id) !== String(rowId));
      if (String(currentHierarchyFocusRoleId) === String(rowId)) currentHierarchyFocusRoleId = nextRows[0]?.id || '';
      hierarchyRenderBoard(nextRows, canEdit, members, availableUsers, orgData);
    };
  });
  els.hierarchyList.querySelectorAll('.hierarchy-move-btn').forEach(btn => {
    btn.onclick = () => hierarchyMoveRow(btn.dataset.hierarchyId || '', btn.dataset.hierarchyMove || 'up');
  });
  els.hierarchyList.querySelectorAll('.hierarchy-assign-btn').forEach(btn => {
    btn.onclick = async () => assignUserToHierarchyRole(btn.dataset.userId || '', btn.dataset.roleId || '');
  });
  els.hierarchyList.querySelectorAll('.hierarchy-unassign-btn').forEach(btn => {
    btn.onclick = async () => assignUserToHierarchyRole(btn.dataset.userId || '', null);
  });
  const editOrgBtn = els.hierarchyList.querySelector('.hierarchy-edit-org-btn');
  if (editOrgBtn) editOrgBtn.onclick = () => editOrganizationDetails(currentHierarchyOrgId);
  const deleteOrgBtn = els.hierarchyList.querySelector('.hierarchy-delete-org-btn');
  if (deleteOrgBtn) deleteOrgBtn.onclick = () => deleteOrganizationEverywhere(currentHierarchyOrgId);
};

const assignUserToHierarchyRole = async (uid, roleId = null) => {
  if (!uid) return;
  if (!currentHierarchyOrgId) return showToast('Selecione ou crie uma organização primeiro.', 'error');
  if (!hierarchyCanEdit(currentHierarchyOrgId)) return showToast('Você não pode alterar essa hierarquia.', 'error');
  const rows = hierarchyCollectRows();
  const role = rows.find(item => String(item.id) === String(roleId));
  const currentUser = currentHierarchyUsersMap[uid] || {};
  const patch = role ? {
    hierarchyRoleId: role.id,
    hierarchyRoleTitle: role.titulo,
    organizacaoId: currentHierarchyOrgId,
    organizacaoNome: currentHierarchyOrgMap[currentHierarchyOrgId]?.nome || currentHierarchyOrgId,
    tag: displayUserTag(currentUser.tag) === 'visitante' ? 'aguias' : displayUserTag(currentUser.tag || 'aguias'),
    role: normalizeUserRole(currentUser.role, displayUserTag(currentUser.tag) === 'visitante' ? 'aguias' : currentUser.tag)
  } : {
    hierarchyRoleId: null,
    hierarchyRoleTitle: null,
    organizacaoId: null,
    organizacaoNome: null,
    tag: isAdminUser(currentUser) || isManagerUser(currentUser) ? currentUser.tag : 'visitante',
    role: isAdminUser(currentUser) || isManagerUser(currentUser) ? normalizeUserRole(currentUser.role, currentUser.tag) : 'user'
  };
  try {
    await update(ref(db, `usuarios/${uid}`), patch);
    await adminLogAction(role ? 'assign_hierarchy_role' : 'remove_hierarchy_role', {
      targetUid: uid,
      hierarchyOrg: currentHierarchyOrgId,
      hierarchyRoleId: role?.id || null,
      hierarchyRoleTitle: role?.titulo || null
    });
    showToast(role ? 'Pessoa adicionada ao cargo com sucesso.' : 'Pessoa removida da organização.', 'success');
    await loadHierarchyView();
  } catch (error) {
    showToast(`Erro ao atualizar cargo: ${error.message}`, 'error');
  }
};

const createOwnOrganization = async () => {
  if (!hierarchyCanCreateOwnOrg()) return showToast('Somente liderança sem organização pode criar uma organização aqui.', 'error');
  const orgName = String(els.hierarchyCreateOrgName?.value || '').trim();
  const logoUrl = String(els.hierarchyCreateOrgLogo?.value || '').trim();
  if (!orgName) return showToast('Informe o nome da organização.', 'error');
  const orgId = normalizeOrganizationId(orgName);
  if (!orgId) return showToast('Informe um nome válido.', 'error');
  try {
    setButtonLoading(els.hierarchyCreateOrgBtn, true, 'Criando...');
    await update(ref(db, `${MANAGED_ORG_PATH}/${orgId}`), {
      nome: orgName,
      logoUrl: logoUrl || null,
      fotoUrl: logoUrl || null,
      criadoPorUid: currentUser?.uid || null,
      criadoPorNome: currentUserData?.displayName || currentUser?.displayName || 'Liderança',
      criadoEm: Date.now()
    });
    const initialRows = hierarchyDefaultRows(orgId).reduce((acc, row) => {
      acc[row.id] = {
        titulo: row.titulo,
        nome: row.nome,
        ordem: row.ordem,
        canCompleteMeta: !!row.canCompleteMeta,
        updatedAt: Date.now(),
        updatedBy: currentUser?.uid || null
      };
      return acc;
    }, {});
    await set(ref(db, `organizacaoHierarquia/${orgId}`), initialRows);
    const orgPatch = { organizacaoId: orgId, organizacaoNome: orgName };
    if (!isAdminUser(currentUserData)) { orgPatch.tag = 'lider'; orgPatch.role = 'lider'; }
    await update(ref(db, `usuarios/${currentUser.uid}`), orgPatch);
    await adminLogAction('create_organization_from_hierarchy', { hierarchyOrg: orgId, organizationName: orgName });
    if (els.hierarchyCreateOrgName) els.hierarchyCreateOrgName.value = '';
    if (els.hierarchyCreateOrgLogo) els.hierarchyCreateOrgLogo.value = '';
    currentHierarchyOrgId = orgId;
    showToast('Organização criada com sucesso.', 'success');
    await loadHierarchyView();
  } catch (error) {
    showToast(`Erro ao criar organização: ${error.message}`, 'error');
  } finally {
    setButtonLoading(els.hierarchyCreateOrgBtn, false);
  }
};

const saveHierarchy = async () => {
  if (!currentHierarchyOrgId) return showToast('Selecione ou crie uma organização.', 'error');
  if (!hierarchyCanEdit(currentHierarchyOrgId)) return showToast('Você não pode editar essa hierarquia.', 'error');
  const rows = hierarchyCollectRows();
  if (!rows.length) return showToast('Adicione pelo menos um cargo.', 'error');
  const payload = rows.reduce((acc, row, idx) => {
    acc[row.id] = {
      titulo: row.titulo,
      nome: row.nome,
      ordem: idx + 1,
      canCompleteMeta: !!row.canCompleteMeta,
      updatedAt: Date.now(),
      updatedBy: currentUser?.uid || null
    };
    return acc;
  }, {});
  try {
    setButtonLoading(els.hierarchySaveBtn, true, 'Salvando...');
    await set(ref(db, `organizacaoHierarquia/${currentHierarchyOrgId}`), payload);
    const updates = {};
    hierarchyGetMembersForOrg(currentHierarchyOrgId).forEach(member => {
      const found = rows.find(item => String(item.id) === String(member.hierarchyRoleId));
      updates[`usuarios/${member.uid}/hierarchyRoleTitle`] = found ? found.titulo : null;
    });
    if (Object.keys(updates).length) await update(ref(db), updates);
    await adminLogAction('save_hierarchy', { hierarchyOrg: currentHierarchyOrgId, roleCount: rows.length });
    showToast('Hierarquia salva com sucesso.', 'success');
    await loadHierarchyView();
  } catch (error) {
    showToast(`Erro ao salvar hierarquia: ${error.message}`, 'error');
  } finally {
    setButtonLoading(els.hierarchySaveBtn, false);
  }
};

const loadHierarchyView = async () => {
  if (!currentUser) return;
  const orgs = await hierarchyBuildOrgOptions();
  const fallbackOrg = getUserOrganizationId(currentUserData) || orgs[0]?.id || '';
  currentHierarchyOrgId = normalizeOrganizationId(els.hierarchyOrgSelect?.value || currentHierarchyOrgId || fallbackOrg);
  if (els.hierarchyCreateOrgWrap) els.hierarchyCreateOrgWrap.style.display = hierarchyCanCreateOwnOrg() ? 'block' : 'none';
  if (els.hierarchyOrgSelect) {
    els.hierarchyOrgSelect.innerHTML = orgs.length ? orgs.map(org => `<option value="${hierarchyEsc(org.id)}">${hierarchyEsc(org.nome)}</option>`).join('') : '<option value="">Sem organização</option>';
    if (currentHierarchyOrgId) els.hierarchyOrgSelect.value = currentHierarchyOrgId;
  }
  hierarchyRenderOrgCards(orgs);
  const canEdit = hierarchyCanEdit(currentHierarchyOrgId);
  if (els.hierarchyAddRowBtn) els.hierarchyAddRowBtn.style.display = canEdit ? 'inline-flex' : 'none';
  if (els.hierarchySaveBtn) els.hierarchySaveBtn.style.display = canEdit ? 'inline-flex' : 'none';
  if (els.hierarchyTitle) els.hierarchyTitle.textContent = currentHierarchyOrgId ? `Hierarquia • ${currentHierarchyOrgMap[currentHierarchyOrgId]?.nome || currentHierarchyOrgId}` : 'Hierarquia da organização';
  if (els.hierarchySubtitle) els.hierarchySubtitle.textContent = canEdit ? 'Monte os cargos, distribua os membros e deixe a estrutura da organização bonita, clara e fácil de usar.' : 'Visualização oficial da estrutura da sua organização em cards.';

  if (!currentHierarchyOrgId) {
    return hierarchyRenderBoard([], false, [], [], null);
  }

  try {
    setContainerLoading(els.hierarchyList, 'Carregando hierarquia...');
    const [hierSnap, usersSnap] = await Promise.all([
      get(ref(db, `organizacaoHierarquia/${currentHierarchyOrgId}`)).catch(() => ({ exists: () => false, val: () => ({}) })),
      get(ref(db, 'usuarios')).catch(() => ({ exists: () => false, val: () => ({}) }))
    ]);
    currentHierarchyUsersMap = usersSnap.exists() ? (usersSnap.val() || {}) : {};
    const rows = hierSnap.exists() ? Object.entries(hierSnap.val() || {}).map(([id, data]) => ({ id, ...(data || {}) })) : (canEdit ? hierarchyDefaultRows(currentHierarchyOrgId) : []);
    const members = hierarchyGetMembersForOrg(currentHierarchyOrgId);
    const availableUsers = canEdit ? hierarchyGetAvailableUsers() : [];
    hierarchyRenderBoard(rows, canEdit, members, availableUsers, currentHierarchyOrgMap[currentHierarchyOrgId] || null);
  } catch (error) {
    els.hierarchyList.innerHTML = `<div class="hierarchy-empty-card hierarchy-empty-board">Erro ao carregar hierarquia: ${hierarchyEsc(error.message)}</div>`;
  }
};

if (els.hierarchyBtn) els.hierarchyBtn.onclick = () => toggleView('hierarchy');
if (els.toggleCalcBtnHierarchy) els.toggleCalcBtnHierarchy.onclick = () => toggleView('main');
if (els.hierarchyRefreshBtn) els.hierarchyRefreshBtn.onclick = () => loadHierarchyView();
if (els.hierarchyOrgSelect) els.hierarchyOrgSelect.onchange = () => {
  currentHierarchyOrgId = normalizeOrganizationId(els.hierarchyOrgSelect.value || '');
  currentHierarchyFocusRoleId = '';
  loadHierarchyView();
};
if (els.hierarchyAddRowBtn) els.hierarchyAddRowBtn.onclick = () => {
  const rows = hierarchyCollectRows();
  const id = `row_${Date.now()}`;
  rows.push({ id, titulo: '', nome: '', ordem: rows.length + 1, canCompleteMeta: false });
  currentHierarchyFocusRoleId = id;
  hierarchyRenderBoard(rows, true, hierarchyGetMembersForOrg(currentHierarchyOrgId), hierarchyGetAvailableUsers(), currentHierarchyOrgMap[currentHierarchyOrgId] || null);
};
if (els.hierarchySaveBtn) els.hierarchySaveBtn.onclick = () => saveHierarchy();
if (els.hierarchyCreateOrgBtn) els.hierarchyCreateOrgBtn.onclick = () => createOwnOrganization();
