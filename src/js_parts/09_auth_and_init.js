let authMode = 'login';
const syncAuthModeUI = (mode = 'login') => {
    authMode = mode;
    const isLogin = mode === 'login';
    if (els.authScreen) els.authScreen.classList.toggle('auth-register-active', !isLogin);
    if (els.authModeLoginBtn) els.authModeLoginBtn.classList.toggle('is-active', isLogin);
    if (els.authModeRegisterBtn) els.authModeRegisterBtn.classList.toggle('is-active', !isLogin);
    if (els.loginBtn) els.loginBtn.style.display = isLogin ? 'inline-flex' : 'none';
    if (els.registerUserBtn) els.registerUserBtn.style.display = isLogin ? 'none' : 'inline-flex';
    if (els.authModeCopy) els.authModeCopy.textContent = isLogin
      ? 'Use seu nome no jogo e sua senha para entrar no sistema.'
      : 'Crie sua conta com nome no jogo, ID e número para facilitar a hierarquia.';
    const showRegisterFields = !isLogin;
    if (els.authGameId?.closest('.auth-extra-grid')) els.authGameId.closest('.auth-extra-grid').style.display = showRegisterFields ? 'grid' : 'none';
    if (els.forgotPasswordLink) els.forgotPasswordLink.style.display = isLogin ? 'inline-flex' : 'none';
};

const collectAuthExtraData = () => ({
    gameId: String(els.authGameId?.value || '').trim(),
    gameNumber: String(els.authGameNumber?.value || '').trim()
});

const handleAuthAction = (isLogin, creds) => {
    const email = creds.username.trim() + "@ha.com";
    const password = creds.password;
    const displayName = toTitleCase(creds.username);

    if ((isLogin && (!email || password.length < 6)) || (!isLogin && (!displayName || password.length < 6))) {
        showToast("Verifique os campos. A senha precisa ter no mínimo 6 caracteres.", "error");
        return;
    }

    const actionBtn = isLogin ? els.loginBtn : els.registerUserBtn;
    setButtonLoading(actionBtn, true);

    if (isLogin) {
        signInWithEmailAndPassword(auth, email, password)
            .then(async (userCredential) => {
                const extraData = collectAuthExtraData();
                if (extraData.gameId || extraData.gameNumber) {
                    await update(ref(db, `usuarios/${userCredential.user.uid}`), {
                        ...(extraData.gameId ? { gameId: extraData.gameId } : {}),
                        ...(extraData.gameNumber ? { gameNumber: extraData.gameNumber } : {})
                    }).catch(() => null);
                }
                showToast("Login realizado com sucesso!", "success");
            })
            .catch((error) => {
                const code = error.code;
                let msg = `Erro: ${code}`;
                if (code === 'auth/invalid-credential') msg = "Usuário ou senha incorretos.";
                else if (code === 'auth/too-many-requests') msg = "Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.";
                showToast(msg, "error");
            })
            .finally(() => setButtonLoading(actionBtn, false));
    } else {
        createUserWithEmailAndPassword(auth, email, password)
            .then(userCredential => {
                const user = userCredential.user;
                return updateProfile(user, { displayName: displayName })
                    .then(() => {
                        const extraData = collectAuthExtraData();
                        const userRef = ref(db, `usuarios/${user.uid}`);
                        const newUserProfile = {
                            displayName: displayName,
                            email: user.email,
                            tag: 'visitante',
                            role: 'user',
                            gameName: displayName,
                            gameId: extraData.gameId || null,
                            gameNumber: extraData.gameNumber || null
                        };
                        return update(userRef, newUserProfile);
                    });
            })
            .catch((error) => {
                const code = error.code;
                const msg = code === 'auth/email-already-in-use' ? "Nome de usuário já existe." : `Erro: ${code}`;
                showToast(msg, "error");
            })
            .finally(() => setButtonLoading(actionBtn, false));
    }
};

const authAction = (isLogin) => handleAuthAction(isLogin, {username: toTitleCase(els.username.value), password: els.password.value});

if (els.authModeLoginBtn) els.authModeLoginBtn.onclick = () => syncAuthModeUI('login');
if (els.authModeRegisterBtn) els.authModeRegisterBtn.onclick = () => syncAuthModeUI('register');
els.loginBtn.onclick = () => authAction(true);
els.registerUserBtn.onclick = () => authAction(false);
els.logoutBtn.onclick = () => signOut(auth);

if (els.adminModeBtn) {
    els.adminModeBtn.onclick = () => {
        if (!isAdminUser(currentUserData)) return;
        const next = !isAdminTestMode();
        setAdminTestMode(next);
        if (!next) setAdminShadowOrganizationId('');
        els.adminModeBtn.textContent = `🧪 Modo Admin: ${next ? 'ON' : 'OFF'}`;
        showToast(next ? 'Modo Admin ativado. Tudo que você fizer ficará isolado para testes.' : 'Modo Admin desativado.', 'success');
        window.location.reload();
    };
}

els.password.addEventListener('keydown', (e) => { if(e.key === 'Enter') authAction(true); });
if (els.username) {
    els.username.addEventListener('blur', () => { els.username.value = toTitleCase(els.username.value); });
}

if (els.togglePasswordBtn) {
    els.togglePasswordBtn.onclick = () => {
        const isHidden = els.password.type === 'password';
        els.password.type = isHidden ? 'text' : 'password';
        els.togglePasswordBtn.textContent = isHidden ? '🙈' : '👁️';
    };
}

els.forgotPasswordLink.onclick = async () => {
    const username = prompt("Digite seu nome de usuário para enviar um pedido ao admin:");
    if (!username) return;

    const normalizedUsername = username.toLowerCase().trim();
    if (!normalizedUsername) {
        showToast("Informe um nome de usuário válido.", "error");
        return;
    }

    try {
        const usersSnap = await get(ref(db, 'usuarios'));
        let found = null;
        if (usersSnap.exists()) {
            usersSnap.forEach((child) => {
                const val = child.val() || {};
                const candidate = String(val.displayName || '').trim().toLowerCase();
                if (!found && candidate === normalizedUsername) {
                    found = { uid: child.key, ...val };
                }
            });
        }
        if (!found?.email) {
            showToast('Usuário não encontrado ou sem email cadastrado.', 'error');
            return;
        }
        await push(ref(db, 'passwordResetRequests'), {
            uid: found.uid,
            username: normalizedUsername,
            displayName: found.displayName || normalizedUsername,
            email: found.email,
            createdAt: Date.now(),
            status: 'pendente'
        });
        await adminLogAction('request_password_reset', { targetUid: found.uid, targetName: found.displayName || normalizedUsername, email: found.email, username: normalizedUsername });
        showToast('Pedido enviado ao painel admin. Assim que aprovarem, o email de redefinição será liberado.', 'success');
    } catch (error) {
        showToast(`Erro ao solicitar redefinição: ${error.message}`, 'error');
    }
};


const configurarInterfacePorTag = (tag, role = 'user') => {
  const normalizedTag = displayUserTag(tag);
  const normalizedRole = normalizeUserRole(role, normalizedTag);
  const tagUpper = normalizedRole === 'admin' ? 'ADMIN' : normalizedTag.toUpperCase();
  
  const userStatusEl = els.userStatus;
  if (currentUser && userStatusEl) {
      
      if (currentUser.displayName.toLowerCase() === 'snow') {
          userStatusEl.style.display = 'none';
      } else {
          const organizationLabel = getOrganizationLabel(currentUserData, 'Sem organização');
          const visibleRole = publicRoleLabel(tag, role);
          userStatusEl.textContent = `${currentUser.displayName} • ${visibleRole}${organizationLabel ? ` • ${organizationLabel}` : ''}`;
          userStatusEl.className = 'user-status-display';
          if (normalizedRole === 'lider' || normalizedRole === 'gerente') {
              userStatusEl.classList.add('tag-admin');
          } else if (normalizedTag === 'aguias') {
              userStatusEl.classList.add('tag-aguias');
          } else {
              userStatusEl.classList.add('tag-visitante');
          }
          userStatusEl.style.display = 'block';
      }
  }

  if (tagUpper === 'ADMIN') {
    els.clearHistoryBtn.style.display = 'inline-block';
    els.adminPanelBtn.style.display = 'inline-block';
    if (els.adminPanelBtn) els.adminPanelBtn.textContent = 'Painel Central';
  } else {
    els.clearHistoryBtn.style.display = 'none';
    els.adminPanelBtn.style.display = 'none';
  }
  
  if (tagUpper === 'ADMIN' || tagUpper === 'LIDER' || getUserOrganizationId(currentUserData)) {
      els.investigacaoBtn.style.display = 'block';
      if (els.metaBtn) els.metaBtn.style.display = 'inline-block';
      if (els.hierarchyBtn) els.hierarchyBtn.style.display = 'inline-block';
  } else {
      els.investigacaoBtn.style.display = 'none';
      if (els.metaBtn) els.metaBtn.style.display = 'none';
      if (els.hierarchyBtn) els.hierarchyBtn.style.display = 'none';
  }

  if (els.metaOpenCreateBtn) els.metaOpenCreateBtn.style.display = (tagUpper === 'ADMIN' || tagUpper === 'LIDER') ? 'inline-block' : 'none';

  if (els.profileBtn) els.profileBtn.style.display = currentUser ? 'inline-block' : 'none';
  if (els.tutorialBtn) els.tutorialBtn.style.display = currentUser ? 'inline-block' : 'none';
  if (els.themeBtn) els.themeBtn.style.display = currentUser ? 'inline-block' : 'none';
  if (els.adminModeBtn) {
      els.adminModeBtn.style.display = isAdminUser(currentUserData) ? 'inline-block' : 'none';
      els.adminModeBtn.textContent = `🧪 Modo Admin: ${isAdminTestMode() ? 'ON' : 'OFF'}`;
  }
  if (els.notificationsBtn) els.notificationsBtn.style.display = 'none';
  if (els.notificationsDrawer) els.notificationsDrawer.style.display = 'none';
  
  if (tagUpper !== 'ADMIN' && !userCan('manageUsers')) {
      els.adminPanel.style.display = 'none';
  }
};


let vendasListener = null; 

onAuthStateChanged(auth, (user) => {
    if (user) {
        currentUser = user; 
        const userRef = ref(db, `usuarios/${user.uid}`);
        
        // Inicia os listeners globais
        monitorOnlineStatus();
        listenCatalogConfig();
        
        loadSavedAccentColor(currentUserData?.themeSettings || null);
        if (els.tutorialBtn) els.tutorialBtn.style.display = 'inline-block';
        if (els.themeBtn) els.themeBtn.style.display = 'inline-block';
        if (els.notificationsBtn) els.notificationsBtn.style.display = 'none';
        if (els.notificationsDrawer) els.notificationsDrawer.style.display = 'none';

        onValue(userRef, (snapshot) => {
            if (snapshot.exists()) {
                currentUserData = snapshot.val() || {};
                const normalizedTag = displayUserTag(currentUserData.tag);
                const normalizedRole = normalizeUserRole(currentUserData.role, normalizedTag);
                const profilePatch = {};

                if (currentUser.displayName && currentUser.displayName !== currentUserData.displayName) {
                    profilePatch.displayName = currentUser.displayName;
                }
                if (currentUser.email && currentUser.email !== currentUserData.email) {
                    profilePatch.email = currentUser.email;
                }
                if (displayUserTag(currentUserData.tag) !== normalizedTag) {
                    profilePatch.tag = normalizedTag;
                }
                if (normalizeUserRole(currentUserData.role, currentUserData.tag) !== normalizedRole) {
                    profilePatch.role = normalizedRole;
                }
                if (!currentUserData.gameName && currentUser.displayName) {
                    profilePatch.gameName = currentUser.displayName;
                }

                if (Object.keys(profilePatch).length) {
                    update(userRef, profilePatch).catch((e) => console.warn('Falha ao normalizar perfil do usuário:', e.message));
                }

                currentUserData = { ...currentUserData, ...profilePatch, tag: normalizedTag, role: normalizedRole };
                loadSavedAccentColor(currentUserData?.themeSettings || null);
                updateUserActivity();
            } else {
                const newUserProfile = {
                    displayName: user.displayName,
                    email: user.email,
                    tag: 'visitante',
                    role: 'user',
                    gameName: user.displayName,
                    themeSettings: defaultThemeSettings
                };
                update(userRef, newUserProfile);
                currentUserData = newUserProfile;
                updateUserActivity(); 
            }
            
            configurarInterfacePorTag(currentUserData.tag, currentUserData.role);
             
            if(vendasListener) vendasListener(); 
            
            let vendasRef;
            const userTagUpper = displayUserTag(currentUserData.tag).toUpperCase();
            const salesBasePath = getSalesBasePath();

            if (isAdminTestMode()) {
                vendasRef = ref(db, salesBasePath);
            } else if (userTagUpper === 'ADMIN' || userTagUpper === 'LIDER' || getUserOrganizationId(currentUserData)) {
                vendasRef = ref(db, salesBasePath);
            } else {
                vendasRef = query(ref(db, salesBasePath), orderByChild('registradoPorId'), equalTo(currentUser.uid));
            }

            vendasListener = onValue(vendasRef, (vendasSnapshot) => {
                vendas = [];
                vendasSnapshot.forEach((child) => {
                    vendas.push({ id: child.key, ...child.val() });
                });
                if (els.historyCard.style.display !== 'none') {
                    displaySalesHistory(vendas);
                }
            }, (error) => {
                console.error("Erro ao carregar vendas: ", error);
                if(error.code !== "PERMISSION_DENIED") {
                    showToast("Erro de permissão ao carregar histórico.", "error");
                }
            });
        }, (error) => {
            console.error("Erro ao ler dados do usuário:", error);
            showToast("Erro fatal ao ler permissões do usuário.", "error");
            configurarInterfacePorTag('visitante', 'user'); 
        });

        els.authScreen.style.display = 'none';
        toggleView('main');

    } else {
        currentUser = null;
        currentUserData = null;
        vendaOriginalCliente = null; 
        vendaOriginalOrganizacao = null; 
        if (vendasListener) vendasListener(); 
        vendas = []; 
        
        els.authScreen.style.display = 'block';
        syncAuthModeUI('login');
        els.mainCard.style.display = 'none';
        els.historyCard.style.display = 'none';
        els.adminPanel.style.display = 'none'; 
        els.dossierCard.style.display = 'none';
        if (els.metaCard) els.metaCard.style.display = 'none';
        if (els.hierarchyCard) els.hierarchyCard.style.display = 'none';
        if(els.userStatus) els.userStatus.style.display = 'none';
        if(els.investigacaoBtn) els.investigacaoBtn.style.display = 'none';
        if(els.metaBtn) els.metaBtn.style.display = 'none';
        if(els.hierarchyBtn) els.hierarchyBtn.style.display = 'none';
        if(els.profileBtn) els.profileBtn.style.display = 'none';
        if(els.notificationsBtn) els.notificationsBtn.style.display = 'none';
        if (els.notificationsDrawer) els.notificationsDrawer.style.display = 'none';
        if (notificationsUnsubscribe) { notificationsUnsubscribe(); notificationsUnsubscribe = null; }
        currentNotifications = [];
        renderNotifications();
        loadSavedAccentColor(defaultThemeSettings);
    }
});

// --- Inicialização da UI ---
const savedTheme = localStorage.getItem('theme') || 'light';
if(savedTheme === 'dark') {
    document.body.classList.add('dark');
}
updateLogoAndThemeButton(savedTheme === 'dark');

if (localStorage.getItem('hasVisited')) {
    els.welcomeScreen.style.display = 'none';
} else {
    els.welcomeScreen.classList.add('show');
    els.authScreen.style.display = 'none';
    els.mainCard.style.display = 'none';
}

els.enterBtn.onclick = () => {
    localStorage.setItem('hasVisited', 'true');
    els.welcomeScreen.classList.add('hidden');
    setTimeout(() => {
        els.welcomeScreen.style.display = 'none';
    }, 500);
};


syncAuthModeUI("login");
