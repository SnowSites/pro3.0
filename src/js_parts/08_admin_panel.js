const deleteUser = (uid, displayName) => {
    if (confirm(`ATENÇÃO:\n\nTem certeza que deseja apagar o usuário "${displayName}"?\n\nIsso removerá o registro dele do banco de dados (e suas permissões).\n\nIMPORTANTE: Para apagar o LOGIN dele permanentemente, você ainda precisará ir ao painel "Authentication" do Firebase.`)) {
        
        const userRef = ref(db, `usuarios/${uid}`);
        remove(userRef)
            .then(async () => {
                await adminLogAction('delete_user', { targetUid: uid, targetName: displayName });
                showToast(`Usuário "${displayName}" apagado do banco de dados.`, 'success');
                loadAdminPanel();
            })
            .catch((error) => {
                showToast(`Erro ao apagar usuário: ${error.message}`, 'error');
            });
    }
};

/**
 * Carrega a lista de usuários e incorpora o status online.
 * @param {boolean} fetchStatus - Indica se deve buscar o status online se ainda não tiver.
 */
const computeAdminStats = async (usersList = null) => {
    try {
        const [vendasSnap, dossiesSnap, orgsSnap] = await Promise.all([
            get(ref(db, "vendas")),
            get(ref(db, "dossies")),
            get(ref(db, "organizacoes"))
        ]);
        const users = usersList || [];
        const totalUsers = users.length;
        const admins = users.filter(u => displayUserTag(u.tag) === "admin").length;
        const aguias = users.filter(u => displayUserTag(u.tag) === "aguias").length;
        const lideres = users.filter(u => displayUserTag(u.tag) === "lider").length;
        const gerentes = users.filter(u => displayUserTag(u.tag) === "gerente").length;
        const visitantes = users.filter(u => displayUserTag(u.tag) === "visitante").length;
        const onlineUsers = Object.values(globalOnlineStatus || {}).filter(s => s.isOnline).length;
        let totalDossies = 0;
        if (dossiesSnap.exists()) dossiesSnap.forEach(org => { org.forEach(() => totalDossies++); });
        let totalOrgs = 0;
        if (orgsSnap.exists()) orgsSnap.forEach(() => totalOrgs++);
        let totalVendas = 0;
        if (vendasSnap.exists()) vendasSnap.forEach(() => totalVendas++);

        if (els.statTotalUsers) els.statTotalUsers.textContent = totalUsers;
        if (els.statAdmins) els.statAdmins.textContent = admins;
        if (els.statÁguias) els.statÁguias.textContent = aguias + lideres + gerentes;
        if (els.statVisitantes) els.statVisitantes.textContent = visitantes;
        if (els.statOnlineUsers) els.statOnlineUsers.textContent = onlineUsers;
        if (els.statVendas) els.statVendas.textContent = totalVendas;
        if (els.statDossies) els.statDossies.textContent = totalDossies;
        if (els.statOrganizacoes) els.statOrganizacoes.textContent = totalOrgs;
    } catch (err) {
        console.warn("Falha ao montar dashboard admin:", err.message);
    }
};

const renderAdminLogs = (items = []) => {
    if (!els.adminLogsList) return;
    if (!items.length) {
        els.adminLogsList.innerHTML = '<p class="small">Nenhum log administrativo encontrado.</p>';
        return;
    }
    els.adminLogsList.innerHTML = items.map(item => {
        const actionLabel = adminActionLabelMap[item.action] || capitalizeText(String(item.action || 'ação').replace(/_/g, ' '));
        const detailPairs = Object.entries(item.details || {}).slice(0, 6).map(([k,v]) => {
            const keyLabel = adminDetailLabelMap[k] || capitalizeText(String(k).replace(/_/g, ' '));
            const value = typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v);
            return `<span><strong>${keyLabel}:</strong> ${value}</span>`;
        }).join('');
        return `
            <article class="admin-log-item">
                <div class="admin-log-top">
                    <strong>${actionLabel}</strong>
                    <span>${new Date(item.createdAt || Date.now()).toLocaleString('pt-BR')}</span>
                </div>
                <div class="admin-log-meta">${item.actorName || 'Gestão interna'} • ${publicRoleLabel(item.actorTag || 'admin')}</div>
                <div class="admin-log-details">${detailPairs || '<span>Sem detalhes adicionais.</span>'}</div>
            </article>
        `;
    }).join('');
};

const loadAdminLogs = async () => {
    if (!els.adminLogsList || !userCan('viewAuditLogs')) return;
    setContainerLoading(els.adminLogsList, 'Carregando logs...');
    try {
        const snap = await get(ref(db, 'adminLogs'));
        const items = [];
        if (snap.exists()) {
            snap.forEach(child => items.push({ id: child.key, ...child.val() }));
        }
        items.sort((a,b) => (b.createdAt || 0) - (a.createdAt || 0));
        renderAdminLogs(items.slice(0, 30));
    } catch (error) {
        els.adminLogsList.innerHTML = `<p class="small">Erro ao carregar logs: ${error.message}</p>`;
    }
};


const ensureAdminOrganizationDatalist = (usersList = [], orgMap = {}) => {
    const datalistId = 'adminOrganizationOptions';
    let listEl = document.getElementById(datalistId);
    if (!listEl) {
        listEl = document.createElement('datalist');
        listEl.id = datalistId;
        document.body.appendChild(listEl);
    }
    const combined = new Map();
    Object.entries(orgMap || {}).forEach(([id, data]) => {
        if (data?.autoInvestigacao) return;
        const orgId = normalizeOrganizationId(id || data?.id || data?.nome || '');
        if (!orgId) return;
        combined.set(orgId, {
            id: orgId,
            nome: String(data?.nome || data?.organizacaoNome || orgId).trim(),
            fotoUrl: String(data?.fotoUrl || data?.logoUrl || data?.imageUrl || '').trim(),
            cor: String(data?.cor || data?.accent || '').trim()
        });
    });
    (usersList || []).forEach(user => {
        const orgId = getUserOrganizationId(user);
        const nome = getOrganizationLabel(user, '').trim();
        if (!orgId && !nome) return;
        const finalId = orgId || normalizeOrganizationId(nome);
        if (!finalId) return;
        const current = combined.get(finalId) || { id: finalId, nome: nome || finalId, fotoUrl: '', cor: '' };
        combined.set(finalId, { ...current, nome: current.nome || nome || finalId });
    });
    const organizations = Array.from(combined.values()).sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
    listEl.innerHTML = organizations.map(org => `<option value="${(org.nome || '').replace(/"/g, '&quot;')}"></option>`).join('');
    return { datalistId, organizations };
};

const buildOrganizationQuickCards = (organizations = [], currentValue = '', onPick = null) => {
    const wrap = document.createElement('div');
    wrap.className = 'admin-org-card-grid';
    organizations.slice(0, 6).forEach(org => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'admin-org-card';
        if (normalizeOrganizationId(org.id || org.nome) === normalizeOrganizationId(currentValue)) {
            card.classList.add('active');
        }
        if (org.cor) card.style.setProperty('--org-accent', org.cor);

        const media = document.createElement('div');
        media.className = 'admin-org-card-media';
        if (org.fotoUrl) {
            const img = document.createElement('img');
            img.src = org.fotoUrl;
            img.alt = org.nome || 'Organização';
            img.onerror = () => {
                img.remove();
                media.classList.add('is-fallback');
                media.textContent = (org.nome || 'ORG').slice(0, 2).toUpperCase();
            };
            media.appendChild(img);
        } else {
            media.classList.add('is-fallback');
            media.textContent = (org.nome || 'ORG').slice(0, 2).toUpperCase();
        }

        const body = document.createElement('div');
        body.className = 'admin-org-card-body';
        const title = document.createElement('strong');
        title.textContent = org.nome || org.id;
        const small = document.createElement('small');
        small.textContent = org.id || normalizeOrganizationId(org.nome);
        body.appendChild(title);
        body.appendChild(small);

        card.appendChild(media);
        card.appendChild(body);
        card.addEventListener('click', () => onPick && onPick(org.nome || org.id));
        wrap.appendChild(card);
    });
    return wrap;
};

const loadAdminPanel = async (fetchStatus = true) => {
    setButtonLoading(els.adminRefreshBtn, true);
    
    // 1. Garante que os dados de status online estejam disponíveis
    if (fetchStatus) {
        const statusSnapshot = await get(ref(db, 'onlineStatus'));
        const now = Date.now();
        globalOnlineStatus = {}; 
        
        if (statusSnapshot.exists()) {
            statusSnapshot.forEach(child => {
                const userStatus = child.val();
                const inactivity = now - userStatus.lastActive;
                const isOnline = inactivity < 60000; 
                
                globalOnlineStatus[child.key] = {
                    isOnline: isOnline,
                    inactivity: inactivity
                };
            });
        }
    }
    
    // CORREÇÃO: Colspan de 4 para 2
    els.adminUserListBody.innerHTML = '<tr><td colspan="2" style="text-align: center;">Carregando...</td></tr>';
    if (els.adminLogsRefreshBtn) els.adminLogsRefreshBtn.disabled = true;
    
    try {
        const [usersSnapshot, organizationsSnapshot] = await Promise.all([
            get(ref(db, 'usuarios')),
            get(ref(db, MANAGED_ORG_PATH)).catch(() => ({ exists: () => false }))
        ]);
        if (!usersSnapshot.exists()) {
            // CORREÇÃO: Colspan de 4 para 2
            els.adminUserListBody.innerHTML = '<tr><td colspan="2" style="text-align: center;">Nenhum usuário encontrado.</td></tr>';
            return;
        }
        
        const usersList = [];
        usersSnapshot.forEach(userSnap => {
            const userData = userSnap.val() || {};
            const normalizedTag = displayUserTag(userData.tag);
            const normalizedRole = normalizeUserRole(userData.role, normalizedTag);
            if (userData.displayName && userData.displayName.toLowerCase() === 'snow') {
                return;
            }
            usersList.push({ uid: userSnap.key, ...userData, tag: normalizedTag, role: normalizedRole });
        });
        const organizationsMap = organizationsSnapshot && organizationsSnapshot.exists() ? (organizationsSnapshot.val() || {}) : {};
        lastLoadedUsersMap = Object.fromEntries(usersList.map(user => [user.uid, user]));
        const ownOrgId = getUserOrganizationId(currentUserData);
        const isScopedManager = !isAdminUser(currentUserData) && isManagerUser(currentUserData) && !!ownOrgId;
        const scopedUsers = isScopedManager ? usersList.filter(user => {
            const userOrgId = getUserOrganizationId(user);
            return !userOrgId || userOrgId === ownOrgId;
        }) : usersList;
        const scopedOrganizationsMap = isScopedManager ? Object.fromEntries(Object.entries(organizationsMap).filter(([orgId]) => normalizeOrganizationId(orgId) === ownOrgId)) : organizationsMap;
        const { datalistId: adminOrganizationDatalistId, organizations: knownOrganizations } = ensureAdminOrganizationDatalist(scopedUsers, scopedOrganizationsMap);

        // Re-ordena: Online (Águias/Admin) > Offline (Águias/Admin) > Visitante
        const tagOrder = { 'ADMIN': 1, 'LIDER': 2, 'VISITANTE': 3, 'AGUIAS': 3, 'GERENTE': 2 };
        
        usersList.sort((a, b) => {
            const statusA = globalOnlineStatus[a.uid] || { isOnline: false, inactivity: Infinity };
            const statusB = globalOnlineStatus[b.uid] || { isOnline: false, inactivity: Infinity };
            
            // 1. Ordem por Online vs Offline
            if (statusA.isOnline !== statusB.isOnline) {
                return statusA.isOnline ? -1 : 1; 
            }
            
            // 2. Ordem por Tag (Admin/Águias/Visitante)
            const tagA = (tagOrder[displayUserTag(a.tag).toUpperCase()] || 4);
            const tagB = (tagOrder[displayUserTag(b.tag).toUpperCase()] || 4);
            if (tagA !== tagB) {
                return tagA - tagB;
            }
            
            // 3. Ordem por Inatividade (Menos inativo primeiro)
            if (statusA.inactivity !== statusB.inactivity) {
                return statusA.inactivity - statusB.inactivity;
            }

            // 4. Ordem alfabética (fallback)
            return (a.displayName || '').localeCompare(b.displayName || '');
        });

        els.adminUserListBody.innerHTML = '';
        
        const queryText = (els.adminUserSearch?.value || "").trim().toLowerCase();
        const filteredUsers = scopedUsers.filter(user => {
            if (!queryText) return true;
            const hay = `${user.displayName || ""} ${user.email || ""} ${displayUserTag(user.tag)} ${getOrganizationLabel(user, '')} ${user.gameId || ''} ${user.gameNumber || ''} ${user.responsabilidade || ''}`.toLowerCase();
            return hay.includes(queryText);
        });

        await computeAdminStats(scopedUsers);

        if (!filteredUsers.length) {
            els.adminUserListBody.innerHTML = '<tr><td colspan="2" style="text-align:center;">Nenhum usuário encontrado para o filtro atual.</td></tr>';
            return;
        }

        filteredUsers.forEach(user => {
            const uid = user.uid;
            const userData = user;
            const status = globalOnlineStatus[uid] || { isOnline: false, inactivity: Infinity };
            
            const row = els.adminUserListBody.insertRow();
            row.dataset.uid = uid;
            
            // --- INÍCIO DA MODIFICAÇÃO (AGRUPAMENTO) ---
            // CÉLULA PRINCIPAL (Nome, Atividade, Tag)
            const mainCell = row.insertCell();
            mainCell.style.verticalAlign = 'top'; // Alinha no topo para a pilha
            mainCell.style.padding = '8px 6px'; // Espaçamento padrão

            // 1. Nome (com status dot)
            const nameDiv = document.createElement('div');
            nameDiv.style.display = 'flex';
            nameDiv.style.alignItems = 'center';
            nameDiv.style.fontWeight = '700';
            nameDiv.style.fontSize = '16px'; // Destaque para o nome
            nameDiv.style.marginBottom = '4px'; // Espaço abaixo do nome
            
            const statusDotClass = status.isOnline ? 'status-online' : 'status-offline';
            const displayNameText = userData.displayName || '(Sem nome)';
            
            const avatar = document.createElement('img');
            avatar.className = 'user-avatar';
            avatar.alt = displayNameText;
            avatar.src = userData.photoURL || 'assets/img/logo-aguias-mc.png?v=4';
            avatar.onerror = () => { avatar.src = 'assets/img/logo-aguias-mc.png?v=4'; };

            const dot = document.createElement('span');
            dot.className = `status-dot ${statusDotClass}`;
            dot.title = status.isOnline ? 'Online' : 'Inativo';
            dot.style.flexShrink = '0';

            const titleWrap = document.createElement('div');
            titleWrap.className = 'user-row-block';
            const titleSpan = document.createElement('span');
            titleSpan.textContent = displayNameText;
            titleWrap.appendChild(titleSpan);
            const metaSpan = document.createElement('span');
            metaSpan.className = 'user-meta';
            metaSpan.textContent = userData.email || 'Sem email';
            titleWrap.appendChild(metaSpan);

            nameDiv.appendChild(avatar);
            nameDiv.appendChild(dot);
            nameDiv.appendChild(titleWrap);
            mainCell.appendChild(nameDiv);

            // 2. Atividade
            const activitySpan = document.createElement('span');
            activitySpan.style.fontSize = '13px';
            activitySpan.style.display = 'block'; // Empilha abaixo do nome
            activitySpan.style.marginLeft = '20px'; // Indenta (abaixo do nome, alinhado com o texto)
            activitySpan.style.marginBottom = '8px'; // Espaço abaixo da atividade
            
            const statusText = status.isOnline 
                                ? `Ativo (agora)` 
                                : `Inativo há ${formatInactivityTime(status.inactivity)}`;
            activitySpan.textContent = statusText;

            if (status.isOnline) {
                activitySpan.style.color = '#00b33c';
            } else {
                activitySpan.style.color = 'var(--cor-erro)';
            }
            
            if (!status.isOnline && status.inactivity > 60000 * 60 * 24) { // Mais de 24h
                 activitySpan.textContent = 'Inativo há muito tempo';
                 activitySpan.style.color = '#888';
            }
            mainCell.appendChild(activitySpan);
            
            // 3. Cargo e organização
            const tagContainer = document.createElement('div');
            tagContainer.className = 'admin-role-org-panel';

            const currentRoleLabel = capitalizeText(displayUserTag(userData.tag));
            const currentOrgLabel = getOrganizationLabel(userData, 'Sem organização');

            if (uid === currentUser.uid) {
                const selfBadges = document.createElement('div');
                selfBadges.className = 'admin-badge-row';
                selfBadges.innerHTML = `
                    <span class="admin-role-badge is-${displayUserTag(userData.tag)}">${currentRoleLabel} (você)</span>
                    <span class="admin-org-badge">${currentOrgLabel}</span>
                    ${userData.gameId ? `<span class="admin-org-badge">ID ${userData.gameId}</span>` : ''}
                    ${userData.gameNumber ? `<span class="admin-org-badge">Nº ${userData.gameNumber}</span>` : ''}
                    ${userData.responsabilidade ? `<span class="admin-org-badge is-responsibility">${userData.responsabilidade}</span>` : ''}
                `;
                tagContainer.appendChild(selfBadges);
            } else {
                const roleField = document.createElement('div');
                roleField.className = 'admin-inline-field';
                const roleLabel = document.createElement('span');
                roleLabel.className = 'admin-inline-label';
                roleLabel.textContent = 'Cargo';
                const select = document.createElement('select');
                select.className = 'admin-role-select';
                select.dataset.uid = uid;
                [
                    ['Visitante', 'Visitante'],
                    ['LIDER', 'Líder'],
                    ['ADMIN', 'Gestão']
                ].forEach(([value, label]) => {
                    const opt = document.createElement('option');
                    opt.value = value;
                    opt.textContent = label;
                    select.appendChild(opt);
                });
                const currentTag = displayUserTag(userData.tag).toUpperCase();
                select.value = currentTag === 'LIDER' || currentTag === 'GERENTE' ? 'LIDER' : (currentTag === 'ADMIN' ? 'ADMIN' : 'Visitante');
                select.onchange = (e) => updateUserTag(e.target.dataset.uid, e.target.value);
                roleField.appendChild(roleLabel);
                roleField.appendChild(select);
                tagContainer.appendChild(roleField);

                const orgField = document.createElement('div');
                orgField.className = 'admin-inline-field admin-org-field';
                const orgLabel = document.createElement('span');
                orgLabel.className = 'admin-inline-label';
                orgLabel.textContent = 'Organização';
                const orgInputWrap = document.createElement('div');
                orgInputWrap.className = 'admin-org-input-wrap';
                const orgInput = document.createElement('input');
                orgInput.type = 'text';
                orgInput.className = 'admin-org-input';
                orgInput.placeholder = 'Escolha ou digite a organização';
                orgInput.value = userData.organizacaoNome || userData.organizacaoId || '';
                orgInput.setAttribute('list', adminOrganizationDatalistId);
                orgInputWrap.appendChild(orgInput);
                const orgSaveBtn = document.createElement('button');
                orgSaveBtn.type = 'button';
                orgSaveBtn.className = 'admin-org-save';
                orgSaveBtn.textContent = 'Salvar';
                orgSaveBtn.addEventListener('click', () => updateUserOrganization(uid, orgInput.value));
                orgInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        updateUserOrganization(uid, orgInput.value);
                    }
                });
                const orgRemoveBtn = document.createElement('button');
                orgRemoveBtn.type = 'button';
                orgRemoveBtn.className = 'admin-org-remove';
                orgRemoveBtn.textContent = 'Retirar';
                orgRemoveBtn.addEventListener('click', () => updateUserOrganization(uid, ''));
                orgInputWrap.appendChild(orgRemoveBtn);
                orgField.appendChild(orgLabel);
                orgField.appendChild(orgInputWrap);
                const orgHint = document.createElement('small');
                orgHint.className = 'admin-org-helper';
                orgHint.textContent = 'Clique em uma organização abaixo para preencher automaticamente.';
                orgField.appendChild(orgHint);
                orgField.appendChild(buildOrganizationQuickCards(knownOrganizations, orgInput.value, (picked) => {
                    orgInput.value = picked;
                    updateUserOrganization(uid, picked);
                }));
                tagContainer.appendChild(orgField);


                const identityField = document.createElement('div');
                identityField.className = 'admin-inline-field admin-org-field';
                const identityLabel = document.createElement('span');
                identityLabel.className = 'admin-inline-label';
                identityLabel.textContent = 'Dados do jogo';
                const identityMeta = document.createElement('div');
                identityMeta.className = 'admin-badge-row';
                identityMeta.innerHTML = `
                    <span class="admin-org-badge">Nome: ${userData.gameName || userData.displayName || '—'}</span>
                    <span class="admin-org-badge">ID: ${userData.gameId || '—'}</span>
                    <span class="admin-org-badge">Número: ${userData.gameNumber || '—'}</span>
                `;
                identityField.appendChild(identityLabel);
                identityField.appendChild(identityMeta);
                tagContainer.appendChild(identityField);

                const respField = document.createElement('div');
                respField.className = 'admin-inline-field admin-org-field';
                const respLabel = document.createElement('span');
                respLabel.className = 'admin-inline-label';
                respLabel.textContent = 'Responsabilidade';
                const respInputWrap = document.createElement('div');
                respInputWrap.className = 'admin-org-input-wrap';
                const respInput = document.createElement('input');
                respInput.type = 'text';
                respInput.className = 'admin-org-input';
                respInput.placeholder = 'Ex: Financeiro, Recrutamento, Cobrança';
                respInput.value = userData.responsabilidade || '';
                respInputWrap.appendChild(respInput);
                const respSaveBtn = document.createElement('button');
                respSaveBtn.type = 'button';
                respSaveBtn.className = 'admin-org-save';
                respSaveBtn.textContent = 'Salvar';
                respSaveBtn.addEventListener('click', () => updateUserResponsibility(uid, respInput.value));
                respInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        updateUserResponsibility(uid, respInput.value);
                    }
                });
                respInputWrap.appendChild(respSaveBtn);
                respField.appendChild(respLabel);
                respField.appendChild(respInputWrap);
                const respHint = document.createElement('small');
                respHint.className = 'admin-org-helper';
                respHint.textContent = 'Essa informação aparece na hierarquia da organização.';
                respField.appendChild(respHint);
                tagContainer.appendChild(respField);
            }
            mainCell.appendChild(tagContainer);

            const permissions = getUserPermissions(userData);
            const permissionsWrap = document.createElement('div');
            permissionsWrap.className = 'user-inline-actions';
            [
                ['viewDashboard', permissionLabelMap.viewDashboard],
                ['manageUsers', permissionLabelMap.manageUsers],
                ['manageCatalog', permissionLabelMap.manageCatalog],
                ['manageDossies', permissionLabelMap.manageDossies],
                ['exportData', permissionLabelMap.exportData],
                ['manageLayout', permissionLabelMap.manageLayout],
                ['sendNotifications', permissionLabelMap.sendNotifications],
                ['viewAuditLogs', permissionLabelMap.viewAuditLogs]
            ].forEach(([key, label]) => {
                const lbl = document.createElement('label');
                const chk = document.createElement('input');
                chk.type = 'checkbox';
                chk.checked = !!permissions[key];
                chk.disabled = uid === currentUser.uid;
                chk.onchange = () => update(ref(db, `usuarios/${uid}/permissoes`), { [key]: chk.checked })
                    .then(async () => {
                        await adminLogAction('update_permission', { targetUid: uid, targetName: userData.displayName || '', permission: key, enabled: chk.checked });
                        showToast('Permissão avançada atualizada.', 'success');
                    })
                    .catch((error) => showToast(`Erro ao atualizar permissão: ${error.message}`, 'error'));
                lbl.appendChild(chk);
                lbl.appendChild(document.createTextNode(label));
                permissionsWrap.appendChild(lbl);
            });
            mainCell.appendChild(permissionsWrap);
            // --- FIM DA MODIFICAÇÃO (AGRUPAMENTO) ---

            
            // CÉLULA DE AÇÕES (Agora é a segunda célula)
            const actionsCell = row.insertCell();
            actionsCell.style.textAlign = 'center';
            actionsCell.style.verticalAlign = 'middle';
            
            if (uid === currentUser.uid) {
                actionsCell.textContent = '---';
            } else {
                const deleteBtn = document.createElement('button');
                deleteBtn.textContent = '❌';
                deleteBtn.className = 'danger action-btn'; 
                deleteBtn.style.padding = '5px 8px';
                deleteBtn.style.fontSize = '14px';
                deleteBtn.style.lineHeight = '1';
                
                deleteBtn.addEventListener('click', () => {
                    deleteUser(uid, userData.displayName);
                });
                
                actionsCell.appendChild(deleteBtn);
            }
        });
        
    } catch (error) {
        showToast(`Erro ao carregar usuários: ${error.message}`, 'error');
        // CORREÇÃO: Colspan de 4 para 2
        els.adminUserListBody.innerHTML = `<tr><td colspan="2" style="text-align: center;">Erro ao carregar. ${error.message}</td></tr>`;
    }
    
    try {
        const layoutSnapshot = await get(ref(db, 'configuracoesGlobais/layout'));
        if (layoutSnapshot.exists()) {
            const settings = layoutSnapshot.val();
            els.layoutToggleNightMode.checked = settings.enableNightMode;
            els.layoutToggleBottomPanel.checked = settings.enableBottomPanel;
            els.bottomPanelText.value = settings.bottomPanelText || '';
        }
    } catch (error) {
        if(error.code !== "PERMISSION_DENIED") {
            showToast(`Erro ao carregar configurações de layout: ${error.message}`, 'error');
        }
    }

    const adminOnly = isAdminUser(currentUserData);
    if (els.passwordResetRequestsList?.parentElement) els.passwordResetRequestsList.parentElement.style.display = adminOnly ? '' : 'none';
    if (els.adminLogsList?.parentElement) els.adminLogsList.parentElement.style.display = adminOnly ? '' : 'none';
    if (adminOnly) {
        await loadPasswordResetRequests();
        await loadAdminLogs();
    }
    setButtonLoading(els.adminRefreshBtn, false);
    if (els.adminLogsRefreshBtn) els.adminLogsRefreshBtn.disabled = false;
};

const updateUserTag = (uid, newTag) => {
    const normalizedTag = normalizeUserTag(newTag);
    const nextRole = normalizeUserRole(newTag, normalizedTag);
    const userRef = ref(db, `usuarios/${uid}`);
    const targetUser = lastLoadedUsersMap[uid] || {};

    const finalTag = displayUserTag(normalizedTag);
    const patch = { tag: finalTag, role: nextRole };
    if (!isAdminUser(currentUserData) && isManagerUser(currentUserData)) {
        const ownOrgId = getUserOrganizationId(currentUserData);
        const ownOrgName = currentUserData?.organizacaoNome || currentHierarchyOrgMap?.[ownOrgId]?.nome || ownOrgId || null;
        if (finalTag !== 'visitante' && ownOrgId && !getUserOrganizationId(targetUser)) {
            patch.organizacaoId = ownOrgId;
            patch.organizacaoNome = ownOrgName;
        }
        if (finalTag === 'visitante') {
            patch.organizacaoId = null;
            patch.organizacaoNome = null;
            patch.hierarchyRoleId = null;
            patch.hierarchyRoleTitle = null;
            patch.responsabilidade = null;
        }
    }
    update(userRef, patch)
        .then(async () => {
            await adminLogAction('update_tag', { targetUid: uid, tag: finalTag, role: nextRole });
            showToast("Perfil do usuário atualizado!", 'success');
        })
        .catch((error) => {
            showToast(`Erro ao atualizar tag: ${error.message}`, 'error');
        });
};

const updateUserOrganization = (uid, rawOrganization) => {
    const cleanedOrganization = String(rawOrganization || '').trim();
    const organizacaoId = normalizeOrganizationId(cleanedOrganization);
    const targetUser = lastLoadedUsersMap[uid] || {};
    const patch = {
        organizacaoId: organizacaoId || null,
        organizacaoNome: cleanedOrganization || null
    };
    if (!organizacaoId) {
        patch.hierarchyRoleId = null;
        patch.hierarchyRoleTitle = null;
        patch.responsabilidade = null;
        if (!isAdminUser(targetUser) && !isManagerUser(targetUser)) {
            patch.tag = 'visitante';
            patch.role = 'user';
        }
    }
    update(ref(db, `usuarios/${uid}`), patch)
        .then(async () => {
            await adminLogAction('update_user_org', { targetUid: uid, organizacaoId, organizacaoNome: cleanedOrganization || null });
            showToast('Organização do usuário atualizada!', 'success');
            loadAdminPanel(false);
        })
        .catch((error) => showToast(`Erro ao atualizar organização: ${error.message}`, 'error'));
};




const openSimpleDialog = ({ title = 'Editar', subtitle = '', fields = [], danger = false, confirmLabel = 'Salvar' } = {}) => new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay org-dialog-overlay is-open';
    const modal = document.createElement('div');
    modal.className = `card modal-content org-dialog-modal ${danger ? 'is-danger' : ''}`;
    modal.innerHTML = `
      <div class="org-dialog-head">
        <div>
          <span class="org-dialog-kicker">Organização interna</span>
          <h3>${title}</h3>
          ${subtitle ? `<p>${subtitle}</p>` : ''}
        </div>
      </div>
      <div class="org-dialog-body"></div>
      <div class="actions org-dialog-actions">
        <button type="button" class="muted org-dialog-cancel">Cancelar</button>
        <button type="button" class="${danger ? 'danger' : 'primary'} org-dialog-confirm">${confirmLabel}</button>
      </div>`;
    const body = modal.querySelector('.org-dialog-body');
    const inputs = {};
    fields.forEach(field => {
      const wrap = document.createElement('label');
      wrap.className = 'org-dialog-field';
      wrap.innerHTML = `<span>${field.label}</span>`;
      const input = document.createElement(field.multiline ? 'textarea' : 'input');
      if (!field.multiline) input.type = field.type || 'text';
      if (field.placeholder) input.placeholder = field.placeholder;
      input.value = field.value || '';
      if (field.multiline) input.rows = field.rows || 3;
      wrap.appendChild(input);
      body.appendChild(wrap);
      inputs[field.name] = input;
    });
    const close = (result) => { overlay.remove(); modal.remove(); resolve(result); };
    overlay.addEventListener('click', () => close(null));
    modal.querySelector('.org-dialog-cancel').onclick = () => close(null);
    modal.querySelector('.org-dialog-confirm').onclick = () => {
      const result = Object.fromEntries(Object.entries(inputs).map(([k, input]) => [k, input.value]));
      close(result);
    };
    document.body.appendChild(overlay);
    document.body.appendChild(modal);
    setTimeout(() => inputs[fields[0]?.name || '']?.focus?.(), 20);
  });

const openConfirmDialog = ({ title = 'Confirmar', message = '', confirmLabel = 'Confirmar', danger = true } = {}) => new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay org-dialog-overlay is-open';
    const modal = document.createElement('div');
    modal.className = `card modal-content org-dialog-modal ${danger ? 'is-danger' : ''}`;
    modal.innerHTML = `
      <div class="org-dialog-head">
        <div>
          <span class="org-dialog-kicker">Confirmação</span>
          <h3>${title}</h3>
          <p>${message}</p>
        </div>
      </div>
      <div class="actions org-dialog-actions">
        <button type="button" class="muted org-dialog-cancel">Cancelar</button>
        <button type="button" class="${danger ? 'danger' : 'primary'} org-dialog-confirm">${confirmLabel}</button>
      </div>`;
    const close = (result) => { overlay.remove(); modal.remove(); resolve(result); };
    overlay.addEventListener('click', () => close(false));
    modal.querySelector('.org-dialog-cancel').onclick = () => close(false);
    modal.querySelector('.org-dialog-confirm').onclick = () => close(true);
    document.body.appendChild(overlay);
    document.body.appendChild(modal);
  });

const editOrganizationDetails = async (orgId) => {
    const normalizedOrgId = normalizeOrganizationId(orgId);
    if (!normalizedOrgId) return;
    const currentOrg = currentHierarchyOrgMap[normalizedOrgId] || {};
    const values = await openSimpleDialog({
        title: 'Editar organização',
        subtitle: 'Atualize o nome e a logo da organização em um painel mais limpo e confortável.',
        confirmLabel: 'Salvar organização',
        fields: [
          { name: 'nome', label: 'Nome da organização', value: currentOrg.nome || normalizedOrgId, placeholder: 'Ex: Águias MC' },
          { name: 'logo', label: 'Logo (URL opcional)', value: currentOrg.logoUrl || currentOrg.fotoUrl || '', placeholder: 'https://...' }
        ]
    });
    if (!values) return;
    const cleanedName = String(values.nome || '').trim();
    if (!cleanedName) return showToast('Informe um nome válido para a organização.', 'error');
    const nextLogo = String(values.logo || '').trim();
    try {
        const persistedLogo = nextLogo ? await persistImageUrlWithCloudinary(nextLogo, 'organizacoes') : '';
        await update(ref(db, `${MANAGED_ORG_PATH}/${normalizedOrgId}`), {
            nome: cleanedName,
            logoUrl: persistedLogo || null,
            fotoUrl: persistedLogo || null,
            atualizadoEm: Date.now(),
            atualizadoPor: currentUser?.uid || null
        });
        const users = lastLoadedUsersMap || {};
        const updates = {};
        Object.values(users).forEach(user => {
            if (getUserOrganizationId(user) === normalizedOrgId) {
                updates[`usuarios/${user.uid}/organizacaoNome`] = cleanedName;
            }
        });
        if (Object.keys(updates).length) await update(ref(db), updates);
        await adminLogAction('edit_organization', { organizationId: normalizedOrgId, organizationName: cleanedName });
        showToast('Organização atualizada com sucesso.', 'success');
        if (typeof loadAdminPanel === 'function') await loadAdminPanel(false);
        if (typeof loadHierarchyView === 'function') await loadHierarchyView();
    } catch (error) {
        showToast(`Erro ao editar organização: ${error.message}`, 'error');
    }
};

const deleteOrganizationEverywhere = async (orgId) => {
    const normalizedOrgId = normalizeOrganizationId(orgId);
    if (!normalizedOrgId) return;
    const orgLabel = currentHierarchyOrgMap?.[normalizedOrgId]?.nome || normalizedOrgId;
    const confirmed = await openConfirmDialog({
        title: 'Apagar organização',
        message: `A organização ${orgLabel} será removida e os membros serão retirados dela. Essa ação não pode ser desfeita.`,
        confirmLabel: 'Apagar agora'
    });
    if (!confirmed) return;
    try {
        const updates = {};
        Object.values(lastLoadedUsersMap || {}).forEach(user => {
            if (getUserOrganizationId(user) === normalizedOrgId) {
                updates[`usuarios/${user.uid}/organizacaoId`] = null;
                updates[`usuarios/${user.uid}/organizacaoNome`] = null;
                updates[`usuarios/${user.uid}/hierarchyRoleId`] = null;
                updates[`usuarios/${user.uid}/hierarchyRoleTitle`] = null;
                updates[`usuarios/${user.uid}/responsabilidade`] = null;
                if (!isAdminUser(user) && !isManagerUser(user)) {
                    updates[`usuarios/${user.uid}/tag`] = 'visitante';
                    updates[`usuarios/${user.uid}/role`] = 'user';
                }
            }
        });
        updates[`${MANAGED_ORG_PATH}/${normalizedOrgId}`] = null;
        updates[`organizacaoHierarquia/${normalizedOrgId}`] = null;
        await update(ref(db), updates);
        await adminLogAction('delete_organization', { organizationId: normalizedOrgId, organizationName: orgLabel });
        showToast('Organização excluída com sucesso.', 'success');
        if (typeof loadAdminPanel === 'function') await loadAdminPanel(false);
        if (typeof loadHierarchyView === 'function') await loadHierarchyView();
    } catch (error) {
        showToast(`Erro ao excluir organização: ${error.message}`, 'error');
    }
};

const updateUserResponsibility = (uid, rawResponsibility) => {
    const cleanedResponsibility = String(rawResponsibility || '').trim();
    update(ref(db, `usuarios/${uid}`), {
        responsabilidade: cleanedResponsibility || null
    })
        .then(async () => {
            await adminLogAction('update_user_responsibility', { targetUid: uid, responsibility: cleanedResponsibility || null });
            showToast('Responsabilidade do usuário atualizada!', 'success');
            loadAdminPanel(false);
        })
        .catch((error) => showToast(`Erro ao atualizar responsabilidade: ${error.message}`, 'error'));
};

const updateGlobalLayout = (key, value) => {
    const layoutRef = ref(db, `configuracoesGlobais/layout/${key}`);
    return set(layoutRef, value)
        .then(() => adminLogAction('update_layout', { key, value }))
        .catch((error) => {
            showToast(`Erro ao salvar configuração: ${error.message}`, 'error');
            throw error;
        });
};


const requestPasswordResetForUser = async (requestId, requestData, approve = true) => {
    if (!requestId || !requestData) return;
    try {
        if (approve) {
            await sendPasswordResetEmail(auth, requestData.email);
            await update(ref(db, `passwordResetRequests/${requestId}`), {
                status: 'aprovado',
                resolvedAt: Date.now(),
                resolvedBy: currentUser?.uid || '',
                resolvedByName: currentUser?.displayName || currentUserData?.displayName || 'Admin'
            });
            await push(ref(db, `notifications/${requestData.uid}`), {
                title: 'Redefinição aprovada',
                message: 'Seu pedido foi aprovado. Abra o email cadastrado para redefinir a senha.',
                createdAt: Date.now(),
                read: false,
                type: 'senha'
            }).catch(() => null);
            await adminLogAction('approve_password_reset', { targetUid: requestData.uid, targetName: requestData.displayName || requestData.username || '', email: requestData.email, requestId });
            showToast('Pedido aprovado e e-mail de redefinição enviado.', 'success');
        } else {
            await update(ref(db, `passwordResetRequests/${requestId}`), {
                status: 'recusado',
                resolvedAt: Date.now(),
                resolvedBy: currentUser?.uid || '',
                resolvedByName: currentUser?.displayName || currentUserData?.displayName || 'Admin'
            });
            await push(ref(db, `notifications/${requestData.uid}`), {
                title: 'Redefinição recusada',
                message: 'Seu pedido de redefinição foi recusado. Fale com um administrador.',
                createdAt: Date.now(),
                read: false,
                type: 'senha'
            }).catch(() => null);
            await adminLogAction('deny_password_reset', { targetUid: requestData.uid, targetName: requestData.displayName || requestData.username || '', requestId });
            showToast('Pedido recusado.', 'default');
        }
        loadPasswordResetRequests();
    } catch (error) {
        const msg = error.code === 'auth/too-many-requests'
          ? 'Muitas solicitações para esse email. Aguarde um pouco e tente aprovar novamente.'
          : `Erro ao processar pedido: ${error.message}`;
        showToast(msg, 'error');
    }
};

const renderPasswordResetRequests = (items = []) => {
    if (!els.passwordResetRequestsList) return;
    if (!items.length) {
        els.passwordResetRequestsList.innerHTML = '<p class="small">Nenhum pedido de redefinição pendente.</p>';
        return;
    }
    els.passwordResetRequestsList.innerHTML = items.map(item => `
      <article class="admin-log-item">
        <div class="admin-log-top">
          <strong>${item.displayName || item.username || 'Usuário sem nome'}</strong>
          <span>${new Date(item.createdAt || Date.now()).toLocaleString('pt-BR')}</span>
        </div>
        <div class="admin-log-meta">${item.email || '-'} • status: ${item.status || 'pendente'}</div>
        <div class="admin-log-details">
          <span><strong>Usuário:</strong> ${item.username || '-'}</span>
          <span><strong>UID:</strong> ${item.uid || '-'}</span>
        </div>
        <div class="actions" style="margin-top:10px; padding-top:0; border-top:none;">
          <button class="success action-btn approve-reset-btn" data-id="${item.id}">Aprovar e enviar email</button>
          <button class="danger action-btn deny-reset-btn" data-id="${item.id}">Recusar</button>
        </div>
      </article>
    `).join('');
    items.forEach(item => {
      els.passwordResetRequestsList.querySelector(`.approve-reset-btn[data-id="${item.id}"]`)?.addEventListener('click', () => requestPasswordResetForUser(item.id, item, true));
      els.passwordResetRequestsList.querySelector(`.deny-reset-btn[data-id="${item.id}"]`)?.addEventListener('click', () => requestPasswordResetForUser(item.id, item, false));
    });
};

const loadPasswordResetRequests = async () => {
    if (!els.passwordResetRequestsList || !userCan('manageUsers')) return;
    setContainerLoading(els.passwordResetRequestsList, 'Carregando pedidos...');
    try {
      const snap = await get(ref(db, 'passwordResetRequests'));
      const items = [];
      if (snap.exists()) snap.forEach(child => items.push({ id: child.key, ...child.val() }));
      const filtered = items.filter(item => !item.status || item.status === 'pendente').sort((a,b) => (b.createdAt||0)-(a.createdAt||0));
      renderPasswordResetRequests(filtered);
    } catch (error) {
      els.passwordResetRequestsList.innerHTML = `<p class="small">Erro ao carregar pedidos: ${error.message}</p>`;
    }
};

els.adminPanelBtn.onclick = () => { toggleView('admin'); renderCatalogTextarea(); loadCatalogFromDB(); };
els.layoutToggleNightMode.onchange = (e) => updateGlobalLayout('enableNightMode', e.target.checked);
els.layoutToggleBottomPanel.onchange = (e) => updateGlobalLayout('enableBottomPanel', e.target.checked);




// ----------------------------
// CATÁLOGO (Produtos e Materiais) - Admin
// ----------------------------
// ================================
// CATÁLOGO: Editor visual (sem JSON)
// ================================
const cloneObj = (o) => structuredClone(o || {});
const buildCatalogDraft = () => ({
    labels: cloneObj(productLabels),
    perUnit: cloneObj(perUnit),
    valores: cloneObj(valores),
});

const ensurePriceShape = (obj) => ({
    limpo: Number(obj?.limpo ?? 0) || 0,
    sujo: Number(obj?.sujo ?? 0) || 0,
    limpo_alianca: Number(obj?.limpo_alianca ?? 0) || 0,
    sujo_alianca: Number(obj?.sujo_alianca ?? 0) || 0,
});

const catalogKeySanitize = (raw) => String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');

const openCatalogEditor = async () => {
    // Carrega do banco antes de abrir (garante que o admin edita a versão atual)
    try {
        const snap = await get(ref(db, 'config/catalog'));
        applyCatalogConfig(snap.exists() ? snap.val() : null);
    } catch (e) {
        // se falhar, abre com o que já está em memória
    }

    const existing = document.getElementById('catalogEditorModal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'catalogEditorModal';
    modal.style.position = 'fixed';
    modal.style.inset = '0';
    modal.style.zIndex = '99999';
    modal.style.background = 'var(--cor-overlay)';
    modal.style.display = 'flex';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.innerHTML = `
      <div style="width:min(1100px, 95vw); height:min(720px, 92vh); background: var(--cor-card); border:1px solid var(--cor-borda); color: var(--cor-texto); border-radius: 18px; overflow:hidden; box-shadow: 0 20px 60px rgba(0,0,0,.5); display:flex; flex-direction:column;">
        <div style="padding:14px 16px; display:flex; gap:10px; align-items:center; justify-content:space-between; border-bottom:1px solid var(--cor-borda);">
          <div>
            <div style="font-weight:800; letter-spacing:.2px;">Alterar Calculadora</div>
            <div style="opacity:.75; font-size:12px;">Edite nomes, materiais e preços. Sem JSON.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <button id="catCloseBtn" class="muted">Fechar</button>
          </div>
        </div>

        <div style="flex:1; display:flex; min-height:0;">
          <div style="width: 340px; border-right:1px solid var(--cor-borda); padding:12px; display:flex; flex-direction:column; gap:10px; min-height:0;">
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input id="catNewKey" placeholder="chave (ex: c4)" style="flex:1; min-width: 140px; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
              <input id="catNewLabel" placeholder="nome (ex: C4)" style="flex:1; min-width: 140px; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
              <button id="catAddBtn" class="muted" style="width:100%;">Adicionar produto</button>
            </div>

            <div style="display:flex; gap:8px;">
              <input id="catSearch" placeholder="buscar..." style="flex:1; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </div>

            <div id="catList" style="flex:1; overflow:auto; padding-right:4px;"></div>
          </div>

          <div style="flex:1; padding:14px; overflow:auto;" id="catEditorPane"></div>
        </div>

        <div style="padding:12px 16px; display:flex; gap:10px; justify-content:flex-end; border-top:1px solid rgba(255,255,255,.10); flex-wrap:wrap;">
          <button id="catReloadBtn" class="muted">Recarregar do Banco</button>
          <button id="catResetBtn" class="muted">Resetar sem produtos</button>
          <button id="catSaveBtn" class="success">Salvar no Banco</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    let draft = buildCatalogDraft();
    let selectedKey = null;

    const listEl = modal.querySelector('#catList');
    const paneEl = modal.querySelector('#catEditorPane');
    const searchEl = modal.querySelector('#catSearch');

    const getAllKeys = () => {
        const setKeys = new Set([
            ...Object.keys(draft.perUnit || {}),
            ...Object.keys(draft.valores || {}),
            ...Object.keys(draft.labels || {})
        ]);
        return Array.from(setKeys).filter(Boolean).sort((a,b)=>a.localeCompare(b));
    };

    const labelOf = (k) => (draft.labels && draft.labels[k]) ? String(draft.labels[k]) : capitalizeText(String(k).replace(/_/g,' '));

    const renderList = () => {
        const q = String(searchEl.value || '').trim().toLowerCase();
        const keys = getAllKeys().filter(k => {
            if (!q) return true;
            return k.includes(q) || labelOf(k).toLowerCase().includes(q);
        });

        if (!keys.length) {
            listEl.innerHTML = `<div style="opacity:.7; font-size:13px; padding:10px;">Nenhum produto.</div>`;
            return;
        }

        listEl.innerHTML = keys.map(k => {
            const active = k === selectedKey;
            return `
              <button data-key="${k}" style="width:100%; text-align:left; padding:10px 12px; border-radius:12px; border:1px solid var(--cor-borda); background:${active ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.12)'}; color:inherit; margin-bottom:8px;">
                <div style="font-weight:700;">${labelOf(k)}</div>
                <div style="opacity:.7; font-size:12px;">${k}</div>
              </button>
            `;
        }).join('');

        listEl.querySelectorAll('button[data-key]').forEach(b => {
            b.onclick = () => {
                selectedKey = b.dataset.key;
                renderList();
                renderEditor();
            };
        });
    };

    const renderMaterialsTable = (k) => {
        const mats = draft.perUnit?.[k] || {};
        const rows = Object.entries(mats).sort((a,b)=>a[0].localeCompare(b[0])).map(([mk, mv]) => `
          <tr>
            <td style="padding:8px 6px;">
              <input class="catMatKey" data-old="${mk}" value="${mk}" style="width:100%; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </td>
            <td style="padding:8px 6px; width:140px;">
              <input class="catMatVal" data-key="${mk}" type="number" min="0" value="${Number(mv)||0}" style="width:100%; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </td>
            <td style="padding:8px 6px; width:90px; text-align:right;">
              <button class="muted catMatRemove" data-key="${mk}">Remover</button>
            </td>
          </tr>
        `).join('');

        return `
          <table style="width:100%; border-collapse:collapse;">
            <thead>
              <tr>
                <th style="text-align:left; padding:6px; opacity:.8; font-size:12px;">Material</th>
                <th style="text-align:left; padding:6px; opacity:.8; font-size:12px;">Qtd</th>
                <th style="padding:6px;"></th>
              </tr>
            </thead>
            <tbody>
              ${rows || `<tr><td colspan="3" style="padding:10px; opacity:.7;">Sem materiais ainda.</td></tr>`}
            </tbody>
          </table>
          <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
            <input id="catNewMatKey" placeholder="novo_material (ex: cobre)" style="flex:1; min-width:200px; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            <input id="catNewMatVal" placeholder="qtd" type="number" min="0" value="0" style="width:140px; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            <button id="catAddMatBtn" class="muted">Adicionar material</button>
          </div>
        `;
    };

    const renderEditor = () => {
        if (!selectedKey) {
            paneEl.innerHTML = `
              <div style="opacity:.8; padding:14px; border:1px dashed rgba(255,255,255,.18); border-radius:16px;">
                Selecione um produto à esquerda para editar.
              </div>
            `;
            return;
        }

        draft.perUnit = draft.perUnit || {};
        draft.valores = draft.valores || {};
        draft.labels = draft.labels || {};
        if (!draft.perUnit[selectedKey]) draft.perUnit[selectedKey] = {};
        if (!draft.valores[selectedKey]) draft.valores[selectedKey] = ensurePriceShape({});
        else draft.valores[selectedKey] = ensurePriceShape(draft.valores[selectedKey]);
        if (!draft.labels[selectedKey]) draft.labels[selectedKey] = labelOf(selectedKey);

        const v = draft.valores[selectedKey];

        paneEl.innerHTML = `
          <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <div>
              <div style="font-weight:800; font-size:18px;">${labelOf(selectedKey)}</div>
              <div style="opacity:.7; font-size:12px;">Chave: <span style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;">${selectedKey}</span></div>
            </div>
            <div>
              <button id="catRemoveProductBtn" class="muted">Remover produto</button>
            </div>
          </div>

          <div style="margin-top:14px; display:grid; grid-template-columns: 1fr 1fr; gap:10px;">
            <div style="grid-column: 1 / -1;">
              <label style="opacity:.8; font-size:12px;">Nome do produto</label>
              <input id="catLabelInp" value="${String(draft.labels[selectedKey]||'')}" style="width:100%; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </div>

            <div>
              <label style="opacity:.8; font-size:12px;">Preço (Limpo)</label>
              <input id="catP_limbo" type="number" min="0" value="${v.limpo}" style="width:100%; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </div>
            <div>
              <label style="opacity:.8; font-size:12px;">Preço (Sujo)</label>
              <input id="catP_sujo" type="number" min="0" value="${v.sujo}" style="width:100%; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </div>
            <div>
              <label style="opacity:.8; font-size:12px;">Preço (Limpo - Aliança)</label>
              <input id="catP_la" type="number" min="0" value="${v.limpo_alianca}" style="width:100%; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </div>
            <div>
              <label style="opacity:.8; font-size:12px;">Preço (Sujo - Aliança)</label>
              <input id="catP_sa" type="number" min="0" value="${v.sujo_alianca}" style="width:100%; padding:10px; border-radius:12px; border:1px solid var(--cor-borda); background:var(--cor-input-fundo); color: var(--cor-texto);">
            </div>
          </div>

          <div style="margin-top:16px; padding-top:12px; border-top:1px solid rgba(255,255,255,.10);">
            <div style="font-weight:800; margin-bottom:8px;">Materiais por unidade</div>
            ${renderMaterialsTable(selectedKey)}
          </div>
        `;

        // Bind
        paneEl.querySelector('#catLabelInp').oninput = (e) => {
            draft.labels[selectedKey] = String(e.target.value || '').trim();
            renderList();
        };

        const readPrice = (id) => Number(paneEl.querySelector(id).value) || 0;
        const syncPrices = () => {
            draft.valores[selectedKey] = ensurePriceShape({
                limpo: readPrice('#catP_limbo'),
                sujo: readPrice('#catP_sujo'),
                limpo_alianca: readPrice('#catP_la'),
                sujo_alianca: readPrice('#catP_sa'),
            });
        };
        ['#catP_limbo','#catP_sujo','#catP_la','#catP_sa'].forEach(sel => {
            paneEl.querySelector(sel).addEventListener('input', syncPrices);
        });

        // Materials edits
        paneEl.querySelectorAll('input.catMatVal').forEach(inp => {
            inp.oninput = () => {
                const k = inp.dataset.key;
                draft.perUnit[selectedKey][k] = Number(inp.value) || 0;
            };
        });
        paneEl.querySelectorAll('button.catMatRemove').forEach(btn => {
            btn.onclick = () => {
                const mk = btn.dataset.key;
                delete draft.perUnit[selectedKey][mk];
                renderEditor();
            };
        });
        paneEl.querySelectorAll('input.catMatKey').forEach(inp => {
            inp.onchange = () => {
                const oldK = inp.dataset.old;
                const newK = catalogKeySanitize(inp.value);
                if (!newK) { inp.value = oldK; return; }
                if (newK !== oldK) {
                    const val = draft.perUnit[selectedKey][oldK];
                    delete draft.perUnit[selectedKey][oldK];
                    draft.perUnit[selectedKey][newK] = Number(val) || 0;
                    renderEditor();
                }
            };
        });

        const addMatBtn = paneEl.querySelector('#catAddMatBtn');
        addMatBtn.onclick = () => {
            const mk = catalogKeySanitize(paneEl.querySelector('#catNewMatKey').value);
            const mv = Number(paneEl.querySelector('#catNewMatVal').value) || 0;
            if (!mk) { showToast('Digite o nome do material.', 'error'); return; }
            draft.perUnit[selectedKey][mk] = mv;
            renderEditor();
        };

        paneEl.querySelector('#catRemoveProductBtn').onclick = () => {
            if (!confirm(`Remover "${labelOf(selectedKey)}" (${selectedKey})?`)) return;
            delete draft.perUnit[selectedKey];
            delete draft.valores[selectedKey];
            delete draft.labels[selectedKey];
            selectedKey = null;
            renderList();
            renderEditor();
        };
    };

    const saveDraftToDB = async () => {
        // Normaliza e salva no formato compatível
        const payload = normalizeCatalogConfig({
            perUnit: draft.perUnit,
            valores: draft.valores,
            labels: draft.labels,
        });

        try {
            await set(ref(db, 'config/catalog'), payload);
            applyCatalogConfig(payload);
            showToast('Calculadora atualizada e salva no banco!', 'success');
            // Mantém aberto
        } catch (e) {
            showToast(`Erro ao salvar: ${e.message}`, 'error');
        }
    };

    modal.querySelector('#catCloseBtn').onclick = () => modal.remove();
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

    modal.querySelector('#catAddBtn').onclick = () => {
        const key = catalogKeySanitize(modal.querySelector('#catNewKey').value);
        const label = String(modal.querySelector('#catNewLabel').value || '').trim();

        if (!key) { showToast('Digite a chave do produto (ex: c4).', 'error'); return; }
        if (draft.perUnit?.[key] || draft.valores?.[key] || draft.labels?.[key]) {
            showToast('Esse produto já existe.', 'error'); return;
        }

        draft.perUnit[key] = {};
        draft.valores[key] = ensurePriceShape({});
        draft.labels[key] = label || capitalizeText(key.replace(/_/g,' '));

        modal.querySelector('#catNewKey').value = '';
        modal.querySelector('#catNewLabel').value = '';

        selectedKey = key;
        renderList();
        renderEditor();
        showToast(`Produto "${draft.labels[key]}" adicionado.`, 'success');
    };

    modal.querySelector('#catSaveBtn').onclick = saveDraftToDB;

    modal.querySelector('#catReloadBtn').onclick = async () => {
        try {
            const snap = await get(ref(db, 'config/catalog'));
            applyCatalogConfig(snap.exists() ? snap.val() : null);
            draft = buildCatalogDraft();
            selectedKey = null;
            renderList();
            renderEditor();
            showToast('Recarregado do banco.', 'success');
        } catch (e) {
            showToast(`Erro ao recarregar: ${e.message}`, 'error');
        }
    };

    modal.querySelector('#catResetBtn').onclick = () => {
        if (!confirm('Resetar a calculadora para sem produtos? (Você ainda precisa clicar em "Salvar no Banco" para aplicar)')) return;
        draft = {
            labels: {},
            perUnit: {},
            valores: {},
        };
        selectedKey = null;
        renderList();
        renderEditor();
        showToast('Editor limpo. Nenhum produto ficará salvo após clicar em "Salvar no Banco".', 'success');
    };

    searchEl.oninput = renderList;

    // Primeiro render
    renderList();
    renderEditor();
};

// Botões (podem não existir para não-admins)
if (els.catalogOpenEditorBtn) els.catalogOpenEditorBtn.onclick = openCatalogEditor;



if (els.adminUserSearch) els.adminUserSearch.addEventListener('input', () => { if (els.adminPanel.style.display !== 'none') loadAdminPanel(false); });
if (els.adminRefreshBtn) els.adminRefreshBtn.onclick = () => loadAdminPanel(true);

if (els.adminLogsRefreshBtn) els.adminLogsRefreshBtn.onclick = () => loadAdminLogs();

if (els.passwordResetRefreshBtn) els.passwordResetRefreshBtn.onclick = () => loadPasswordResetRequests();
