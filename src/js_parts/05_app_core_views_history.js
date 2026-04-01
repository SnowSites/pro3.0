let currentHistoryOrgFilter = '';

const canManageSaleEntry = (venda) => {
  if (!currentUserData) return false;
  if (isAdminUser(currentUserData)) return true;
  const userOrg = getUserOrganizationId(currentUserData);
  const saleOrg = normalizeOrganizationId(venda?.organizacao || '');
  if (isManagerUser(currentUserData)) return !!userOrg && userOrg === saleOrg;
  return venda?.registradoPorId === currentUser?.uid;
};

const shouldUseHistoryOrganizationPicker = () => !!(currentUserData && (isAdminUser(currentUserData) || userCan('viewDashboard')) && !isAdminTestMode());
const buildHistoryOrganizationOptions = () => {
  const orgMap = new Map();
  Object.entries(currentHierarchyOrgMap || {}).forEach(([orgId, data]) => orgMap.set(orgId, data?.nome || orgId));
  vendas.forEach(v => {
    const orgId = normalizeOrganizationId(v.organizacao || '');
    if (orgId && !orgMap.has(orgId)) orgMap.set(orgId, v.organizacao || orgId);
  });
  return [...orgMap.entries()].map(([id, nome]) => ({ id, nome })).sort((a,b)=> String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
};
const syncHistoryOrganizationPicker = () => {
  if (!els.historyOrgPickerWrap || !els.historyOrgSelect) return;
  const usePicker = shouldUseHistoryOrganizationPicker();
  els.historyOrgPickerWrap.style.display = usePicker ? 'flex' : 'none';
  if (!usePicker) return;
  const orgs = buildHistoryOrganizationOptions();
  const placeholder = '<option value="">Selecione a organização...</option>';
  els.historyOrgSelect.innerHTML = placeholder + orgs.map(org => `<option value="${org.id}">${org.nome}</option>`).join('');
  if (currentHistoryOrgFilter && orgs.some(org => org.id === currentHistoryOrgFilter)) els.historyOrgSelect.value = currentHistoryOrgFilter;
};
const getFilteredHistoryData = (history = vendas) => {
  if (!currentUserData) return [];
  let filtered = [...(history || [])];
  if (isAdminTestMode()) return filtered;
  if (isAdminUser(currentUserData)) {
    if (currentHistoryOrgFilter) filtered = filtered.filter(v => normalizeOrganizationId(v.organizacao || '') === currentHistoryOrgFilter);
    else filtered = [];
    return filtered;
  }
  if (isManagerUser(currentUserData)) {
    const ownOrg = getUserOrganizationId(currentUserData);
    return filtered.filter(v => normalizeOrganizationId(v.organizacao || '') === ownOrg);
  }
  if (isGroupUser(currentUserData)) {
    const ownOrg = getUserOrganizationId(currentUserData);
    return filtered.filter(v => normalizeOrganizationId(v.organizacao || '') === ownOrg);
  }
  return filtered.filter(v => v.registradoPorId === currentUser?.uid);
};


const buildProductSummary = (saleLike) => {
    const source = saleLike?.qtyByProduct && Object.keys(saleLike.qtyByProduct).length
        ? saleLike.qtyByProduct
        : {
            tickets: saleLike?.qtyTickets || 0,
            tablets: saleLike?.qtyTablets || 0,
            nitro: saleLike?.qtyNitro || 0,
        };

    return Object.entries(source)
        .filter(([, qty]) => Number(qty) > 0)
        .map(([productKey, qty]) => `${prettyProductName(productKey)} (${Number(qty)})`);
};

// =================================================================

const registerVenda = async () => {
  const { qtyByProduct, qtyTickets, qtyTablets, qtyNitro, totalValue, tipoValor, hasQuantities } = calculate();
  if (!hasQuantities) {
    showToast("É necessário calcular a venda antes de registrar.", "error");
    return;
  }
  if (!validateFields()) {
      showToast("Preencha os campos obrigatórios (marcados em vermelho).", "error");
      return;
  }
  if (!currentUser || !currentUser.displayName) {
      showToast("Erro: Usuário não autenticado.", "error");
      return;
  }
  
  const carro = els.carroVeiculo.value.trim();
  const placas = els.placaVeiculo.value.trim().toUpperCase();
  
  const newVenda = {
    timestamp: vendaEmEdicaoId ? vendaOriginalTimestamp : Date.now(), 
    dataHora: vendaEmEdicaoId ? vendaOriginalDataHora : new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
    cliente: els.nomeCliente.value.trim(),
    organizacao: els.organizacao.value.trim(),
    organizacaoTipo: els.organizacaoTipo.value,
    telefone: els.telefone.value.trim(),
    negociador: els.negociadoras.value.trim(),
    vendaValorObs: els.vendaValorObs.value.trim(),
    carro: carro, 
    placas: placas,
    qtyByProduct: qtyByProduct || {},
    qtyTickets, qtyTablets, qtyNitro,
    valorTotal: totalValue,
    tipoValor,
    registradoPor: vendaEmEdicaoId ? vendaOriginalRegistradoPor : currentUser.displayName,
    registradoPorId: vendaEmEdicaoId ? vendaOriginalRegistradoPorId : currentUser.uid 
  };
  
  
  let dossierOrgDestino = '';
  if (newVenda.organizacaoTipo === 'CPF') {
      dossierOrgDestino = 'CPF';
  } else if (newVenda.organizacaoTipo === 'OUTROS') {
      dossierOrgDestino = 'Outros';
  } else { 
      dossierOrgDestino = newVenda.organizacao.trim();
  }
  
  let dadosAntigosParaMover = null;
  
  if (!vendaEmEdicaoId && dossierOrgDestino !== '' && newVenda.cliente !== '') {
      try {
          const existingEntry = await findDossierEntryGlobal(newVenda.cliente);
          
          if (existingEntry && existingEntry.oldOrg !== dossierOrgDestino) {
              
              dadosAntigosParaMover = { ...existingEntry.personData };
              
              await remove(ref(db, `dossies/${existingEntry.oldOrg}/${existingEntry.personId}`));
              
              showToast(`"${newVenda.cliente}" movido de "${existingEntry.oldOrg}" para "${dossierOrgDestino}".`, "default", 4000);
          }
      } catch (e) {
          if (e.code !== "PERMISSION_DENIED") {
              showToast(`Erro ao verificar dossiê global: ${e.message}`, "error");
          }
      }
  }
  

  const salesBasePath = getSalesBasePath();
  const operation = vendaEmEdicaoId ? set(ref(db, `${salesBasePath}/${vendaEmEdicaoId}`), newVenda) : push(ref(db, salesBasePath), newVenda);
  
  operation
      .then(() => {
          showToast(`Venda ${vendaEmEdicaoId ? 'atualizada' : 'registrada'} com sucesso!`, "success");
          
          const dossierVendaData = { ...newVenda }; 
          dossierVendaData.organizacao = dossierOrgDestino;

          if (dossierOrgDestino !== '') {
              if (vendaEmEdicaoId) {
                  updateDossierEntryOnEdit(vendaOriginalCliente, vendaOriginalDossierOrg, dossierVendaData);
              } else {
                  addDossierEntry(dossierVendaData, dadosAntigosParaMover);
              }
          }
          
          clearAllFields();
      })
      .catch((error) => {
          showToast(`Erro ao registrar venda: ${error.message}`, "error");
      });
};

const editVenda = (id) => {
    const venda = vendas.find(v => v.id === id);
    if (!venda) return;
    
    els.nomeCliente.value = venda.cliente || '';
    els.organizacao.value = venda.organizacao || '';
    els.organizacaoTipo.value = venda.organizacaoTipo || 'CNPJ';
    els.telefone.value = venda.telefone || '';
    els.negociadoras.value = venda.negociadoras || '';
    els.vendaValorObs.value = venda.vendaValorObs || '';
    els.tipoValor.value = venda.tipoValor || 'limpo';
    
    els.carroVeiculo.value = venda.carro || ''; 
    els.placaVeiculo.value = venda.placas || ''; 
    
    // Quantidades (novo: dinâmico via qtyByProduct)
    if (els.productsContainer) {
        // zera todos
        els.productsContainer.querySelectorAll('input.product-qty-input').forEach(inp => inp.value = '');
        const q = venda.qtyByProduct || {};
        Object.entries(q).forEach(([k, v]) => {
            const inp = els.productsContainer.querySelector(`input.product-qty-input[data-product="${k}"]`);
            if (inp) inp.value = v;
        });
    } else {
        // fallback antigo
        els.qtyTickets.value = venda.qtyTickets || 0;
        els.qtyTablets.value = venda.qtyTablets || 0;
        els.qtyNitro.value = venda.qtyNitro || 0;
    }
    
    calculate(); 
    
    vendaEmEdicaoId = id;
    vendaOriginalRegistradoPor = venda.registradoPor;
    vendaOriginalRegistradoPorId = venda.registradoPorId;
    vendaOriginalTimestamp = venda.timestamp;
    vendaOriginalDataHora = venda.dataHora;
    
    vendaOriginalCliente = venda.cliente;
    vendaOriginalOrganizacao = venda.organizacao; 
    
    if (venda.organizacaoTipo === 'CPF') {
        vendaOriginalDossierOrg = 'CPF';
    } else if (venda.organizacaoTipo === 'OUTROS') {
        vendaOriginalDossierOrg = 'Outros';
    } else {
        vendaOriginalDossierOrg = venda.organizacao;
    }
    
    els.registerBtn.textContent = 'Atualizar Venda';
    toggleView('main'); 
    showToast(`Editando venda de ${venda.cliente}`, "default");
};

const removeVenda = (id) => {
    const venda = vendas.find(v => v.id === id);
    if (!venda) return;
    if (!canManageSaleEntry(venda)) {
        showToast('Você não tem permissão para apagar esse histórico.', 'error');
        return;
    }
    if (confirm(`Tem certeza que deseja remover o histórico de ${venda.cliente || 'este registro'}?`)) {
        remove(ref(db, `${getSalesBasePath()}/${id}`))
            .then(() => {
                showToast('Histórico removido.', 'success');
            })
            .catch((error) => {
                showToast(`Erro ao remover: ${error.message}`, 'error');
            });
    }
};

const copyToClipboard = async (text) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API indisponível');
      }
      showToast("Mensagem copiada para o Discord!", "success");
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) showToast("Mensagem copiada para o Discord!", "success");
      else showToast("Não foi possível copiar automaticamente.", "error");
    }
};

const buildDiscordMessage = (vendaData) => {
    const { cliente, data, orgTipo, org, tel, produtos, valor, obs, negociador, cargo } = vendaData;
    const linhas = [
      `Nome: ${cliente || '-'}`,
      `Data: ${data || '-'}`,
      `Organização: ${orgTipo || '-'} - ${org || '-'}`,
      `Telefone: ${tel || '-'}`,
      cargo ? `Cargo: ${cargo}` : null,
      `Produto (Unidade): ${produtos || 'Nenhum produto'}`,
      `Venda Valor: ${valor || '-'}${obs ? ` (${obs})` : ''}`,
      `Negociador: ${negociador || '-'}`
    ].filter(Boolean);
    return `\`\`\`\n${linhas.join('\n')}\n\`\`\``;
};


const getProdutosList = (vendaOrQtyByProduct) => {
    // Aceita um objeto venda (com qtyByProduct) ou um objeto qtyByProduct direto
    const qtyByProduct = vendaOrQtyByProduct?.qtyByProduct ?? vendaOrQtyByProduct ?? {};
    const entries = Object.entries(qtyByProduct || {}).filter(([,q]) => (Number(q) || 0) > 0);
    if (entries.length) {
        return entries.map(([k,q]) => `${capitalizeText(String(k).replace(/_/g, ' '))} (${q})`).join(', ');
    }
    // fallback legado
    const v = vendaOrQtyByProduct || {};
    return buildProductSummary(v).join(', ');
};

const copyDiscordMessage = (isFromHistory = false, venda = null) => {
    let messageData;
    if (isFromHistory) {
        messageData = {
            cliente: venda.cliente,
            data: String(venda.dataHora || '').split(', ')[0],
            orgTipo: venda.organizacaoTipo,
            org: venda.organizacao,
            tel: venda.telefone,
            cargo: venda.vendaValorObs || '',
            produtos: getProdutosList(venda),
            valor: formatCurrency(venda.valorTotal || 0),
            obs: valorDescricao[venda.tipoValor] || '',
            negociador: venda.negociadoras
        };
    } else {
        const { qtyByProduct, totalValue, tipoValor, hasQuantities } = calculate();
        if (!hasQuantities) { showToast("Calcule uma venda antes de copiar.", "error"); return; }
        if (!validateFields()) { showToast("Preencha os dados da venda antes de copiar.", "error"); return; }
        const dataAtual = new Date().toLocaleDateString('pt-BR');

        messageData = {
            cliente: els.nomeCliente.value.trim(),
            data: dataAtual,
            orgTipo: els.organizacaoTipo.value,
            org: els.organizacao.value.trim(),
            tel: els.telefone.value.trim(),
            cargo: els.vendaValorObs.value.trim() || '',
            produtos: getProdutosList(qtyByProduct),
            valor: formatCurrency(totalValue),
            obs: valorDescricao[tipoValor] || '',
            negociador: els.negociadoras.value.trim()
        };
    }
    copyToClipboard(buildDiscordMessage(messageData));
};

const toggleView = (viewName) => {
    els.mainCard.style.display = 'none';
    els.historyCard.style.display = 'none';
    els.adminPanel.style.display = 'none';
    els.dossierCard.style.display = 'none';
    if (els.metaCard) els.metaCard.style.display = 'none';
    if (els.hierarchyCard) els.hierarchyCard.style.display = 'none';
    
    document.body.classList.remove('history-view-active', 'dossier-view-active');

    if (viewName === 'history') {
        document.body.classList.add('history-view-active');
        els.historyCard.style.display = 'block';
        els.historyImg.src = historyBackgroundSrc;
        els.filtroHistorico.value = ''; 
        syncHistoryOrganizationPicker();
        displaySalesHistory(vendas); 
    } else if (viewName === 'admin') {
        els.adminPanel.style.display = 'block';
        monitorOnlineStatus(); // Inicia o monitoramento de status
        loadAdminPanel(true); // Garante que a lista de usuários seja carregada
    } else if (viewName === 'dossier') {
        document.body.classList.add('dossier-view-active');
        els.dossierCard.style.display = 'block';
        showDossierOrgs(); 
    } else if (viewName === 'meta') {
        if (els.metaCard) els.metaCard.style.display = 'block';
        if (typeof loadMetasView === 'function') loadMetasView();
    } else if (viewName === 'hierarchy') {
        if (els.hierarchyCard) els.hierarchyCard.style.display = 'block';
        if (typeof loadHierarchyView === 'function') loadHierarchyView();
    } else {
        els.mainCard.style.display = 'block';
        if (typeof clearAllFields === 'function') clearAllFields();
        if (els.filtroHistorico) els.filtroHistorico.value = '';
        if (els.filtroDossierOrgs) els.filtroDossierOrgs.value = '';
        if (els.filtroDossierPeople) els.filtroDossierPeople.value = '';
        if (els.dossierOrgGrid) els.dossierOrgGrid.innerHTML = '';
        if (els.dossierPeopleGrid) els.dossierPeopleGrid.innerHTML = '';
    }
};

const displaySalesHistory = (history) => {
    els.salesHistory.innerHTML = '';
    if (!currentUserData) return;

    const vendasFiltradas = getFilteredHistoryData(history);

    if (shouldUseHistoryOrganizationPicker() && !currentHistoryOrgFilter) {
        const row = els.salesHistory.insertRow();
        row.insertCell().colSpan = 9;
        row.cells[0].textContent = 'Selecione uma organização acima para visualizar o histórico.';
        row.cells[0].style.textAlign = 'center';
        row.cells[0].style.padding = '20px';
        return;
    }

    if (vendasFiltradas.length === 0) {
        const row = els.salesHistory.insertRow();
        row.insertCell().colSpan = 9;
        row.cells[0].textContent = 'Nenhuma venda para exibir.';
        row.cells[0].style.textAlign = 'center';
        row.cells[0].style.padding = '20px';
        return;
    }

    vendasFiltradas.sort((a, b) => b.timestamp - a.timestamp);

    vendasFiltradas.forEach(venda => {
        const row = els.salesHistory.insertRow();
        const [data, hora] = String(venda.dataHora || '').split(', ');
        row.insertCell().innerHTML = `<span class="history-datetime-line">${data || '—'}</span><span class="history-datetime-line">${hora || ''}</span>`;
        row.insertCell().textContent = capitalizeText(venda.cliente);
        row.insertCell().textContent = `${capitalizeText(venda.organizacao)} (${venda.organizacaoTipo})`;
        row.insertCell().textContent = venda.telefone;
        row.insertCell().textContent = capitalizeText(buildProductSummary(venda).join(', '));

        const valorCell = row.insertCell();
        valorCell.className = 'valor-total-cell';
        valorCell.innerHTML = `<span>${formatCurrency(venda.valorTotal || 0)}</span><span class="valor-obs-text">(${valorDescricao[venda.tipoValor] || 'N/A'})`;
        row.insertCell().textContent = capitalizeText(venda.negociadoras);

        const registradoPorCell = row.insertCell();
        registradoPorCell.textContent = venda.registradoPor || 'Desconhecido';

        const actionsCell = row.insertCell();
        actionsCell.className = 'history-actions-cell';
        const podeModificar = canManageSaleEntry(venda);
        actionsCell.innerHTML = `
            <button class="action-btn muted edit-btn" ${!podeModificar ? 'disabled' : ''}>Editar</button>
            <button class="action-btn danger delete-btn" ${!podeModificar ? 'disabled' : ''}>Deletar</button>
            <button class="action-btn muted discord-btn">Discord</button>
        `;
        if (podeModificar) {
            actionsCell.querySelector('.edit-btn').onclick = () => editVenda(venda.id);
            actionsCell.querySelector('.delete-btn').onclick = () => removeVenda(venda.id);
        }
        actionsCell.querySelector('.discord-btn').onclick = () => copyDiscordMessage(true, venda);
    });
    syncHistoryHorizontalScroll();
};

const syncHistoryHorizontalScroll = () => {
    if (!els.historyTableWrapper || !els.historyScrollTop || !els.historyScrollTopInner) return;
    const table = document.getElementById('historicoVendas');
    const width = table ? table.scrollWidth : 0;
    els.historyScrollTopInner.style.width = `${width}px`;
    els.historyScrollTop.style.display = width > els.historyTableWrapper.clientWidth ? 'block' : 'none';
};

const filterHistory = () => {
    const query = els.filtroHistorico.value.toLowerCase().trim();
    const base = getFilteredHistoryData(vendas);
    const filteredVendas = base.filter(v => 
        Object.values(v).some(val => String(val).toLowerCase().includes(query)) ||
        (v.qtyTickets > 0 && `tickets`.includes(query)) ||
        (v.qtyTablets > 0 && `tablets`.includes(query)) ||
        (v.qtyNitro > 0 && `nitro`.includes(query))
    );
    displaySalesHistory(query ? filteredVendas : base);
};

const exportToCsv = () => {
    showToast('Exportação CSV removida desta versão.', 'default');
    return;

    if (vendas.length === 0) {
        showToast("Nenhum dado para exportar.", "error");
        return;
    }
    const headers = ["Data/Hora", "Cliente", "Organização", "Tipo", "Telefone", "Negociador", "Cargo", "Carro", "Placas", "Qtde Tickets", "Qtde Tablets", "Qtde Nitro", "Valor Total", "Tipo Valor", "Registrado Por"];
    const csvRows = vendas.map(v => [`"${v.dataHora}"`, `"${v.cliente}"`, `"${v.organizacao}"`, `"${v.organizacaoTipo}"`, `"${v.telefone}"`, `"${v.negociador}"`, `"${v.vendaValorObs}"`, `"${v.carro || ''}"`, `"${v.placas || ''}"`, v.qtyTickets, v.qtyTablets, v.qtyNitro, v.valorTotal, `"${valorDescricao[v.tipoValor]}"`, `"${v.registradoPor}"`].join(','));
    const csvContent = [headers.join(','), ...csvRows].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }));
    link.download = `historico_vendas_HA_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    showToast("Histórico exportado para CSV!", "success");
};

const clearHistory = async () => {
    const canClear = isAdminUser(currentUserData) || isManagerUser(currentUserData);
    if (!canClear) {
        showToast('Você não tem permissão para apagar este histórico.', 'error');
        return;
    }
    const targetOrg = isAdminUser(currentUserData) ? currentHistoryOrgFilter : getUserOrganizationId(currentUserData);
    if (!targetOrg && !isAdminTestMode()) {
        showToast('Selecione uma organização antes de apagar o histórico.', 'error');
        return;
    }
    const orgLabel = targetOrg ? (currentHierarchyOrgMap?.[targetOrg]?.nome || targetOrg) : 'Modo Admin';
    if (!confirm(`ATENÇÃO: deseja apagar todo o histórico de ${orgLabel}?`)) return;
    try {
        const updates = {};
        getFilteredHistoryData(vendas).forEach(item => { updates[`${getSalesBasePath()}/${item.id}`] = null; });
        if (!Object.keys(updates).length) return showToast('Nenhum histórico encontrado para apagar.', 'default');
        await update(ref(db), updates);
        showToast('Histórico apagado com sucesso.', 'success');
    } catch(e) {
        showToast(`Erro: ${e.message}`, 'error');
    }
};


if (els.historyOrgSelect) els.historyOrgSelect.onchange = () => { currentHistoryOrgFilter = normalizeOrganizationId(els.historyOrgSelect.value || ''); displaySalesHistory(vendas); };
