"use strict";

/* ---------- configuração do e-mail de acompanhamento de SPI ----------
   Ajuste os valores abaixo conforme necessário — nenhum outro trecho do
   arquivo precisa ser tocado para mudar cópias (CC) ou links. */

// Endereços que sempre entram em cópia (CC), independente da empresa do projeto.
var EMAIL_CC_ALWAYS = ['mcagnim@avalonhomes.com.br', 'planejamento@avalonhomes.com.br'];

// Endereço adicional de CC, de acordo com a empresa do projeto (d.company).
var EMAIL_CC_BY_COMPANY = {
  'JKA': 'lmauler@jkaconstructioninc.com',
  'Prestige': 'mramos@prestigeconstructiongrp.com'
};

// Endereços adicionais de CC só para um projeto específico (nome em d.project).
var EMAIL_CC_BY_PROJECT = {
  'Swansea Town Offices': ['mwertz@jkaconstructioninc.com'],
  'Riverhead': ['Tbaptista@jkaconstructioninc.com']
};

// Link do painel de acompanhamento de SPI (site de produção) de cada empresa,
// incluído discretamente no fim do corpo do e-mail.
var COMPANY_SPI_PANEL = {
  'JKA': 'https://spi-supabase-1.vercel.app/jka',
  'Prestige': 'https://spi-supabase-1.vercel.app/prestige'
};

/* ---------- login ----------
   Os usuários com senha (administradores) ficam no Supabase, na tabela
   private_admin, com a senha criptografada e sem leitura pública. O painel só
   conversa com ela pelas funções spi_login, spi_change_password etc. (mesmo
   processo do site dos dossiês). Aqui ficam só as visões somente leitura, que
   entram pelo link próprio, sem senha (companyScope restringe os dados). */
var AUTH_USERS = [
  { name: 'JKA Construction Inc.', role: 'viewer', companyScope: 'JKA' },
  { name: 'Prestige Construction Group', role: 'viewer', companyScope: 'Prestige' },
  // site geral.html: somente leitura, as duas empresas juntas (com filtro de
  // empresa), sem nada de e-mail aos PMs — SPI_FORCED_VIEW = 'Geral'.
  { name: 'JKA + Prestige', role: 'viewer', companyScope: null, generalView: true }
];
var AUTH_SESSION_KEY = 'spi-auth-user';
var AUTH_PW_KEY = 'spi-auth-pw';
var AUTH_LAST_KEY = 'spi-last-user';
var currentPassword = null; // só nesta aba: as funções de senha do Supabase conferem a cada chamada
// Até qual semana (formato "AAAA-SS", igual a d.week) os dados ficam visíveis
// para os sites somente leitura (JKA/Prestige) — ver publishWeek() e o filtro
// em boot(). null = sem corte (mostra tudo), estado só possível antes da
// primeira publicação feita pelo botão "Publicar semana".
var publishedWeek = null;
var SPI_FORCED_VIEW = (typeof window.SPI_FORCED_VIEW !== 'undefined' && window.SPI_FORCED_VIEW) || null; // "JKA"/"Prestige" nos sites dedicados de cada empresa (definido antes de app.js); null no site do Wesley Jacob
var currentUser = null;
var currentUserRole = 'admin';
var currentUserCompanyScope = null;
function isAdminUser(){ return currentUserRole === 'admin'; }

async function loadPublishedWeek(){
  publishedWeek = null;
  if (!supabaseClient) return;
  try {
    var res = await supabaseClient.from('app_state').select('published_week').eq('id', 'global').maybeSingle();
    publishedWeek = (res.data && res.data.published_week) || null;
  } catch (e) { /* sem corte carregado */ }
}
function authRpc(fn, args){
  if (!supabaseClient) return Promise.resolve({ data: null, error: { message: 'Supabase não configurado' } });
  return Promise.resolve(supabaseClient.rpc(fn, args)).catch(function(e){ return { data: null, error: { message: String((e && e.message) || e) } }; });
}
function restoreSavedSession(){
  try {
    var n = sessionStorage.getItem(AUTH_SESSION_KEY), p = sessionStorage.getItem(AUTH_PW_KEY);
    if (n && p) return { name: n, password: p };
  } catch (e) { /* sessionStorage indisponível — pede login sempre */ }
  return null;
}
function persistSession(name, password){
  try { sessionStorage.setItem(AUTH_SESSION_KEY, name); sessionStorage.setItem(AUTH_PW_KEY, password); } catch (e) { /* login vale só para esta visualização */ }
  try { localStorage.setItem(AUTH_LAST_KEY, name); } catch (e) { /* só lembra o último nome */ }
}
function clearSession(){
  try { sessionStorage.removeItem(AUTH_SESSION_KEY); sessionStorage.removeItem(AUTH_PW_KEY); } catch (e) { /* nada a limpar */ }
}
async function populateLoginUsers(){
  var sel = document.getElementById('loginUser');
  if (!sel) return;
  var last = null; try { last = localStorage.getItem(AUTH_LAST_KEY); } catch (e) { /* sem lembrança */ }
  var r = await authRpc('spi_login_users');
  if (r.error || !r.data || !r.data.length) return; // fica a lista fixa do HTML
  var chosen = sel.dataset.touched ? sel.value : (last || 'Wesley Jacob');
  sel.innerHTML = '';
  r.data.forEach(function(u){
    var opt = document.createElement('option'); opt.value = u; opt.textContent = u;
    sel.appendChild(opt);
  });
  if (r.data.indexOf(chosen) >= 0) sel.value = chosen;
}
function applyRolePermissions(){
  var admin = isAdminUser();
  var toHideForViewer = ['adminToolbarTop', 'headerAuthRow', 'weekActionsRow', 'btnAdvanceWeek', 'btnDeleteWeek', 'btnPublishWeek', 'publishWeekStatus', 'tableHeadActions', 'thActions'];
  toHideForViewer.forEach(function(id){
    var elm = document.getElementById(id);
    if (elm) elm.hidden = !admin;
  });
  var label = document.getElementById('id-block-label');
  if (label) label.textContent = admin ? 'lançamento direto' : 'somente leitura';

  // identificação da empresa, visível só nos painéis somente leitura (JKA /
  // Prestige); no login do Wesley Jacob o campo empresa continua abreviado
  // (coluna EMPRESA da tabela, pills etc.) — nada muda ali.
  var companyLine = document.getElementById('id-company-line');
  var companyNameEl = document.getElementById('id-company-name');
  if (companyLine && companyNameEl){
    if (!isAdminUser() && !currentUserCompanyScope){
      companyNameEl.textContent = 'Avalon (JKA + Prestige)';
      companyLine.hidden = false;
    } else if (currentUserCompanyScope){
      var scopedUser = AUTH_USERS.find(function(u){ return u.companyScope === currentUserCompanyScope; });
      companyNameEl.textContent = (scopedUser && scopedUser.name) || currentUserCompanyScope;
      companyLine.hidden = false;
    } else {
      companyLine.hidden = true;
    }
  }

  var companyGroup = document.getElementById('companyFilterGroup');
  if (companyGroup) companyGroup.hidden = !!currentUserCompanyScope;

  // nos sites de cada empresa (visão presa a uma única empresa) o card "SPI
  // por empresa" fica redundante — a empresa já aparece nos cards acima —
  // então some ele e deixa o card de faixa ocupar a linha toda.
  var companyBreakdownCard = document.getElementById('companyBreakdownCard');
  if (companyBreakdownCard) companyBreakdownCard.hidden = !!currentUserCompanyScope;
  var breakdownGrid = document.querySelector('.breakdown-grid');
  if (breakdownGrid) breakdownGrid.classList.toggle('single-col', !!currentUserCompanyScope);
}
function showDashboard(name){
  currentUser = name;
  var userRec = AUTH_USERS.find(function(u){ return u.name === name; });
  // só chega aqui sem registro em AUTH_USERS quem passou pela senha (administrador)
  currentUserRole = (userRec && userRec.role) || 'admin';
  currentUserCompanyScope = (userRec && userRec.companyScope) || null;
  var loginScreen = document.getElementById('loginScreen');
  var wrap = document.getElementById('dashWrap');
  if (loginScreen) loginScreen.hidden = true;
  if (wrap) wrap.hidden = false;
  var who = document.getElementById('loggedInAs');
  if (who) who.textContent = 'Logado como ' + name;
  // "Logado como" vai para a barra escura do topo, ao lado do botão Tela cheia
  var bar = document.querySelector('.shellbar');
  if (who && bar){ who.classList.add('sb-user'); var fs = bar.querySelector('.sb-fs'); if (fs) bar.insertBefore(who, fs); else bar.appendChild(who); }
  // Sair sempre visível no canto direito da barra do topo, depois do Tela cheia (mesmo estilo do site dos dossiês)
  if (bar && isAdminUser() && !window.SPI_FORCED_VIEW && !document.getElementById('btnTopLogout')){
    var lo = document.createElement('button'); lo.type = 'button'; lo.id = 'btnTopLogout'; lo.title = 'Sair (' + name + ')'; lo.setAttribute('aria-label', 'Sair');
    lo.style.cssText = 'background:transparent;border:0;color:inherit;font:inherit;font-size:12.5px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;padding:6px 8px;border-radius:4px';
    lo.innerHTML = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M6 2H3v12h3M10 5l3 3-3 3M13 8H6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Sair</span>';
    lo.addEventListener('click', logout);
    var fs2 = bar.querySelector('.sb-fs'); if (fs2) fs2.insertAdjacentElement('afterend', lo); else bar.appendChild(lo);   // o Tela cheia, se vier depois, entra antes do Sair
  }
  applyRolePermissions();
  boot();
  if (isAdminUser()) startPasswordHelpers();
}
function logout(){
  clearSession();
  location.reload();
}
async function initLogin(){
  await loadPublishedWeek();

  var btnLogout = document.getElementById('btnLogout');
  if (btnLogout) btnLogout.addEventListener('click', logout);
  initChangePasswordModal();

  // acesso das empresas: cada empresa tem seu próprio site publicado, com
  // SPI_FORCED_VIEW já fixado pela própria página (ex.: "JKA"), então entra direto nessa
  // visão, somente leitura, sem pedir login e sem depender de parâmetro de
  // URL (links publicados costumam rodar dentro de um iframe da própria
  // claude.ai, que nem sempre repassa a query string do link para a página).
  if (SPI_FORCED_VIEW){
    var forcedUser = AUTH_USERS.find(function(u){
      if (SPI_FORCED_VIEW.toLowerCase() === 'geral') return !!u.generalView;
      return u.companyScope && u.companyScope.toLowerCase() === SPI_FORCED_VIEW.toLowerCase();
    });
    if (forcedUser){ showDashboard(forcedUser.name); return; }
  }

  // mantido como reforço/compatibilidade: link com "?empresa=JKA" ou
  // "?empresa=Prestige" também entra direto, quando a query string chega
  // até a página (acesso direto ao HTML, fora do iframe da claude.ai).
  var viewParam = getViewParam();
  if (viewParam){
    var viewUser = AUTH_USERS.find(function(u){
      return u.companyScope && u.companyScope.toLowerCase() === viewParam.toLowerCase();
    });
    if (viewUser){ showDashboard(viewUser.name); return; }
  }

  populateLoginUsers();
  initLoginForms();
  var saved = restoreSavedSession();
  if (saved){
    var chk = await authRpc('spi_login', { p_user: saved.name, p_password: saved.password });
    if (!chk.error && chk.data){ currentPassword = saved.password; showDashboard(saved.name); return; }
    if (!chk.error) clearSession();
  }
}

/* ---------- tela de login: entrar, primeiro acesso e "Esqueci minha senha" ---------- */
function authEl(id){ return document.getElementById(id); }
function setFormError(id, msg){
  var e = authEl(id); if (!e) return;
  e.textContent = msg || ''; e.classList.toggle('show', !!msg);
}
function initLoginForms(){
  var form = authEl('loginForm'), forgot = authEl('forgotForm'), ask = authEl('askForm'), first = authEl('firstPwForm');
  if (!form || !forgot || !ask || !first) return;
  var sel = authEl('loginUser');
  sel.addEventListener('change', function(){ sel.dataset.touched = '1'; });
  function show(f, title, sub){
    [form, forgot, ask, first].forEach(function(x){ x.hidden = x !== f; });
    authEl('loginTitle').textContent = title; authEl('loginSub').textContent = sub;
  }
  function backToLogin(){
    forgot.reset(); first.reset(); setFormError('loginError', ''); authEl('loginPassword').value = '';
    show(form, 'Dashboard SPI', 'Entre com seu nome e senha para acessar o painel.');
    authEl('loginPassword').focus();
  }
  function enter(user, pw){
    currentPassword = pw; persistSession(user, pw);
    form.reset(); forgot.reset(); first.reset();
    showDashboard(user);
  }
  document.querySelectorAll('[data-lgback]').forEach(function(b){ b.addEventListener('click', backToLogin); });

  var provisional = null; // { user, pw } de quem entrou com senha provisória
  form.addEventListener('submit', async function(e){
    e.preventDefault();
    var user = sel.value, pw = authEl('loginPassword').value, bt = form.querySelector('[type=submit]');
    bt.disabled = true;
    var r = await authRpc('spi_login', { p_user: user, p_password: pw });
    var mc = (!r.error && r.data) ? await authRpc('spi_must_change', { p_user: user, p_password: pw }) : null;
    bt.disabled = false;
    if (r.error || (mc && mc.error)){ setFormError('loginError', 'Não consegui conferir a senha agora. Tente de novo.'); return; }
    if (!r.data){
      setFormError('loginError', 'Nome ou senha incorretos.');
      authEl('loginPassword').value = ''; authEl('loginPassword').focus();
      return;
    }
    setFormError('loginError', '');
    if (!mc.data){ enter(user, pw); return; }
    provisional = { user: user, pw: pw };
    first.reset(); setFormError('firstPwError', '');
    show(first, 'Crie sua senha', 'Olá, ' + user.split(' ')[0] + '! Você entrou com uma senha provisória. Escolha uma senha nova para continuar.');
    authEl('firstPw1').focus();
  });

  first.addEventListener('submit', async function(e){
    e.preventDefault();
    var n1 = authEl('firstPw1').value, n2 = authEl('firstPw2').value, bt = first.querySelector('[type=submit]');
    if (n1.length < 6){ setFormError('firstPwError', 'A nova senha precisa ter pelo menos 6 caracteres.'); return; }
    if (n1 !== n2){ setFormError('firstPwError', 'As duas senhas não são iguais.'); return; }
    if (n1 === provisional.pw){ setFormError('firstPwError', 'A nova senha precisa ser diferente da provisória.'); return; }
    bt.disabled = true;
    var r = await authRpc('spi_change_password', { p_user: provisional.user, p_old: provisional.pw, p_new: n1 });
    bt.disabled = false;
    if (r.error){ setFormError('firstPwError', 'Não consegui salvar a senha. Volte ao login e tente de novo.'); return; }
    enter(provisional.user, n1); showToast('Senha criada.', '');
  });

  var resetUser = null;
  authEl('btnForgot').addEventListener('click', function(){
    resetUser = sel.value; forgot.reset(); setFormError('forgotError', '');
    show(forgot, 'Esqueci minha senha', 'Digite o código de recuperação de ' + resetUser + ' e escolha a senha nova.');
    authEl('fgCode').focus();
  });
  forgot.addEventListener('submit', async function(e){
    e.preventDefault();
    var c = authEl('fgCode').value.trim(), n1 = authEl('fgNew1').value, n2 = authEl('fgNew2').value, bt = forgot.querySelector('[type=submit]');
    if (n1.length < 6){ setFormError('forgotError', 'A nova senha precisa ter pelo menos 6 caracteres.'); return; }
    if (n1 !== n2){ setFormError('forgotError', 'As duas senhas não são iguais.'); return; }
    if (n1 === c){ setFormError('forgotError', 'A nova senha precisa ser diferente do código.'); return; }
    setFormError('forgotError', ''); bt.disabled = true;
    var r = await authRpc('spi_recovery_reset', { p_user: resetUser, p_code: c, p_new: n1 });
    bt.disabled = false;
    if (r.error){ setFormError('forgotError', 'Não consegui trocar a senha. Tente de novo.'); return; }
    if (r.data === 'bloqueado'){ setFormError('forgotError', 'Muitas tentativas com código errado. Espere 30 minutos ou peça a liberação abaixo.'); return; }
    if (r.data !== 'ok'){ setFormError('forgotError', 'Código incorreto ou ainda não cadastrado.'); authEl('fgCode').select(); return; }
    enter(resetUser, n1); showToast('Senha trocada.', '');
  });

  var send = authEl('askSend');
  authEl('btnNoCode').addEventListener('click', function(){
    setFormError('askError', ''); send.hidden = false; send.disabled = false;
    show(ask, 'Pedir liberação', 'Vamos avisar o outro administrador que ' + resetUser + ' precisa de uma senha nova. Ele libera uma senha provisória pelo site e passa para você.');
    send.focus();
  });
  ask.addEventListener('submit', async function(e){
    e.preventDefault(); send.disabled = true; setFormError('askError', '');
    var r = await authRpc('spi_reset_request', { p_user: resetUser });
    send.disabled = false;
    if (r.error){ setFormError('askError', 'Não consegui enviar o pedido. Tente de novo.'); return; }
    send.hidden = true;
    authEl('loginSub').textContent = 'Pedido enviado. O aviso aparece para o outro administrador quando ele estiver no site. Fale com ele para receber a senha provisória, que vale por 24 horas. Ao entrar com ela, você cria a sua senha nova.';
    ask.querySelector('[data-lgback]').focus();
  });
}

/* ---------- senha e recuperação (já dentro do painel) ---------- */
function openChangePasswordModal(focusCode){
  ['passwordForm', 'recForm'].forEach(function(id){ var f = authEl(id); if (f) f.reset(); });
  setFormError('passwordError', ''); setFormError('recError', '');
  var who = authEl('passwordForUser'); if (who) who.textContent = currentUser || '';
  var o = authEl('passwordOverlay'); if (o) o.hidden = false;
  var target = authEl(focusCode === true ? 'recPw' : 'pwCurrent');
  if (target){ target.focus(); if (focusCode === true) authEl('recForm').scrollIntoView({ block: 'nearest' }); }
}
function closeChangePasswordModal(){
  var o = authEl('passwordOverlay'); if (o) o.hidden = true;
}
function initChangePasswordModal(){
  var btn = authEl('btnChangePassword');
  if (btn) btn.addEventListener('click', function(){ openChangePasswordModal(); });
  var closeBtn = authEl('passwordClose');
  if (closeBtn) closeBtn.addEventListener('click', closeChangePasswordModal);
  var cancelBtn = authEl('pwCancel');
  if (cancelBtn) cancelBtn.addEventListener('click', closeChangePasswordModal);
  var overlay = authEl('passwordOverlay');
  if (overlay) overlay.addEventListener('click', function(e){ if (e.target === overlay) closeChangePasswordModal(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && overlay && !overlay.hidden) closeChangePasswordModal(); });

  var form = authEl('passwordForm');
  if (form) form.addEventListener('submit', async function(e){
    e.preventDefault();
    var cur = authEl('pwCurrent').value, next = authEl('pwNew').value;
    if (next.length < 6){ setFormError('passwordError', 'A nova senha precisa ter pelo menos 6 caracteres.'); return; }
    if (next !== authEl('pwConfirm').value){ setFormError('passwordError', 'A confirmação não confere com a nova senha.'); return; }
    if (next === cur){ setFormError('passwordError', 'A nova senha precisa ser diferente da atual.'); return; }
    var r = await authRpc('spi_change_password', { p_user: currentUser, p_old: cur, p_new: next });
    if (r.error){ setFormError('passwordError', /invalid/i.test(r.error.message) ? 'Senha atual incorreta.' : 'Não consegui salvar a senha. Tente de novo.'); return; }
    currentPassword = next; persistSession(currentUser, next);
    closeChangePasswordModal();
    showToast('Senha de ' + currentUser + ' atualizada.', '');
  });

  var rec = authEl('recForm');
  if (rec) rec.addEventListener('submit', async function(e){
    e.preventDefault();
    var pw = authEl('recPw').value, c1 = authEl('recC1').value.trim(), c2 = authEl('recC2').value.trim();
    if (c1.length < 8){ setFormError('recError', 'O código precisa ter pelo menos 8 caracteres.'); return; }
    if (c1 !== c2){ setFormError('recError', 'Os dois códigos não são iguais.'); return; }
    if (c1 === pw){ setFormError('recError', 'O código precisa ser diferente da senha.'); return; }
    var r = await authRpc('spi_recovery_set', { p_user: currentUser, p_password: pw, p_code: c1 });
    if (r.error){ setFormError('recError', /invalida/i.test(r.error.message) ? 'Senha atual incorreta.' : 'Não consegui salvar o código. Tente de novo.'); return; }
    closeChangePasswordModal(); showToast('Código de recuperação salvo.', ''); checkRecoveryCode();
  });
}

// avisos discretos na barra do topo, sem nome (a tela é compartilhada nas
// reuniões): "Criar código" até a pessoa cadastrar o dela e "Pedido de senha"
// quando o outro administrador pediu liberação.
var pwResets = [];
function startPasswordHelpers(){
  checkRecoveryCode(); checkPwResets();
  setInterval(checkPwResets, 180000);
  document.addEventListener('visibilitychange', checkPwResets);
}
function topbarNotice(id, label, title, visible, onClick){
  var b = authEl(id), out = authEl('btnTopLogout');
  if (!visible || !out){ if (b) b.remove(); return; }
  if (b) return;
  b = document.createElement('button'); b.type = 'button'; b.id = id; b.className = 'sb-notice'; b.title = title;
  var dot = document.createElement('span'); dot.className = 'sb-notice-dot'; dot.setAttribute('aria-hidden', 'true');
  b.appendChild(dot); b.appendChild(document.createTextNode(label));
  b.addEventListener('click', onClick);
  var who = authEl('loggedInAs');
  (who && who.parentNode === out.parentNode ? who : out).insertAdjacentElement('beforebegin', b);
}
async function checkRecoveryCode(){
  var r = await authRpc('spi_recovery_has', { p_user: currentUser, p_password: currentPassword });
  if (r.error || r.data === null) return;
  var msg = authEl('recMsg');
  if (msg) msg.textContent = r.data ? 'Você já tem um código cadastrado. Para trocar, preencha abaixo.' : 'Você ainda não tem um código. Com ele, você cria uma senha nova sozinho em "Esqueci minha senha". Guarde em um lugar seguro, fora do site.';
  topbarNotice('btnRecNew', 'Criar código', 'Criar o código de recuperação da senha', !r.data, function(){ openChangePasswordModal(true); });
}
async function checkPwResets(){
  if (document.hidden) return;
  var r = await authRpc('spi_reset_pending', { p_user: currentUser, p_password: currentPassword });
  if (r.error) return;
  pwResets = r.data || []; drawPwResetNotice();
}
function drawPwResetNotice(){
  topbarNotice('btnPwReset', 'Pedido de senha', 'Outro administrador pediu uma senha nova', pwResets.length > 0, showPwResets);
}
function showPwResets(){
  var from = document.activeElement, ov = document.createElement('div'); ov.className = 'confirm-overlay';
  var box = document.createElement('div'); box.className = 'confirm-box pwr-box';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Pedido de senha nova');
  ov.appendChild(box);
  function add(parent, tag, cls, text){ var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; parent.appendChild(n); return n; }
  function button(parent, cls, text, fn){ var b = add(parent, 'button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function close(){ ov.remove(); if (from && from.isConnected) from.focus(); }
  function list(){
    if (!pwResets.length){ close(); return; }
    box.innerHTML = '';
    add(box, 'div', 'confirm-title', 'Pedido de senha nova');
    add(box, 'p', 'confirm-text', 'Antes de liberar, confirme com a pessoa que foi ela quem pediu. A senha atual dela deixa de funcionar.');
    pwResets.forEach(function(p){
      var row = add(box, 'div', 'pwr-row');
      add(row, 'b', '', p.username);
      add(row, 'span', 'pwr-when', 'Pedido em ' + new Date(p.requested_at).toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }));
      var act = add(row, 'div', 'pwr-act');
      button(act, 'btn primary', 'Liberar senha provisória', function(){ resolve(p, true); });
      button(act, 'btn ghost', 'Descartar pedido', function(){ resolve(p, false); });
    });
    button(add(box, 'div', 'pwr-act pwr-end'), 'btn ghost', 'Fechar', close);
    box.querySelector('button').focus();
  }
  async function resolve(p, ok){
    box.querySelectorAll('button').forEach(function(x){ x.disabled = true; });
    var r = await authRpc('spi_reset_resolve', { p_user: currentUser, p_password: currentPassword, p_target: p.username, p_ok: ok });
    if (r.error){ showToast('Não consegui concluir: ' + r.error.message, 'error'); await checkPwResets(); list(); return; }
    pwResets = pwResets.filter(function(x){ return x.username !== p.username; }); drawPwResetNotice();
    if (!ok){ showToast('Pedido descartado.', ''); list(); return; }
    box.innerHTML = '';
    add(box, 'div', 'confirm-title', 'Senha provisória de ' + p.username);
    add(box, 'div', 'pwr-pw', r.data);
    add(box, 'p', 'confirm-text', 'Passe para a pessoa em particular. Vale por 24 horas, e ela cria uma senha nova ao entrar. O código de recuperação dela também foi zerado, e o site vai pedir um novo. Depois de fechar, esta senha não aparece mais.');
    var act = add(box, 'div', 'pwr-act');
    button(act, 'btn primary', 'Copiar senha', async function(){
      try { await navigator.clipboard.writeText(r.data); this.textContent = 'Senha copiada'; } catch (e) { this.textContent = 'Selecione e use Ctrl+C'; }
    }).focus();
    button(act, 'btn ghost', 'Fechar', close);
  }
  document.body.appendChild(ov); list();
}

var SVGNS = 'http://www.w3.org/2000/svg';
var DATA = [];
var companies = [];
var scopes = [];
var weeks = [];
var excludedProjects = new Set();
// Projetos encerrados: { "Nome do projeto": "AAAA-SS" } — o projeto some do
// painel a partir dessa semana (inclusive), mas continua em todas as semanas
// anteriores (histórico, gráfico e SPI global dessas semanas não mudam).
// Diferente de excludedProjects, que remove o projeto de TODAS as semanas.
var endedProjects = {};
function isHiddenRow(d){
  if (excludedProjects.has(d.project)) return true;
  var endWeek = endedProjects[d.project];
  return !!(endWeek && d.week >= endWeek);
}
// Projeto encerrado guarda o histórico só até a semana anterior ao encerramento:
// lançamentos da semana de encerramento em diante são descartados (não voltam ao salvar).
function pruneEndedRows(data){
  return data.filter(function(d){ var endWeek = endedProjects[d.project]; return !(endWeek && d.week >= endWeek); });
}

var STATUS_COLOR = { good: 'var(--status-good)', warn: 'var(--status-warning-mark)', crit: 'var(--status-critical)' };

var state = {
  week: null,
  companies: new Set(),
  scopes: new Set(),
  sortKey: 'spi',
  sortDir: 'asc',
  isolatedProject: null,
  trendMode: false, // quando true, o gráfico principal mostra o histórico de SPI por semana do isolatedProject, em vez da dispersão
  companyStatusFilter: { good: true, warn: true, crit: true }, // quais status aparecem na grade de histórico
  companyGridView: false // true = grade com uma mini-linha de SPI ao longo do tempo por projeto (da seleção atual de Empresa/Escopo)
};

var editingKey = null;
var editingRow = null;

/* ---------- derived lists (recomputed whenever DATA changes) ---------- */
function recomputeDerivedLists(){
  var prevCompanies = companies;
  var prevScopes = scopes;
  companies = Array.from(new Set(DATA.map(function(d){ return d.company; }))).sort();
  scopes = Array.from(new Set(DATA.map(function(d){ return d.scope; }))).sort();
  weeks = Array.from(new Set(DATA.map(function(d){ return d.week; }))).sort();
  // só adiciona ao filtro ativo as empresas/escopos que passaram a existir agora
  // (novos, vindos de um lançamento recém-criado/editado) — assim uma seleção de
  // filtro já feita pelo usuário (ex.: uma única empresa) sobrevive a edições,
  // exclusões, avanço de semana etc., em vez de ser resetada para "Todas".
  companies.forEach(function(c){ if (prevCompanies.indexOf(c) === -1) state.companies.add(c); });
  scopes.forEach(function(s){ if (prevScopes.indexOf(s) === -1) state.scopes.add(s); });
  if (!state.week || weeks.indexOf(state.week) === -1){
    state.week = weeks.length ? weeks[weeks.length - 1] : null;
  }
}

function refreshFilterUI(){
  var cc = document.getElementById('companyPills');
  var sc = document.getElementById('scopePills');
  if (cc) buildPills(cc, companies, state.companies, null);
  if (sc) buildPills(sc, scopes, state.scopes, null);
  populateWeekOptions();
  populateDatalists();
}

/* ---------- small helpers ---------- */
function pad2(n){ return n < 10 ? '0' + n : '' + n; }
function round4(n){ return Math.round(n * 10000) / 10000; }
function fmtSpi(v){ return (typeof v === 'number' ? v : 0).toFixed(3).replace('.', ','); }
function fmtPct(v){ return Math.round((v || 0) * 100) + '%'; }
// Variação de prazo em dias inteiros, em texto (finish_variance > 0 = atraso; < 0 = adiantamento).
function fmtPrazo(v){
  var n = Math.round(Math.abs(Number(v) || 0));
  if (!n) return 'No prazo';
  return n + (n === 1 ? ' dia' : ' dias') + (v > 0 ? ' de atraso' : ' de adiantamento');
}
function statusOf(spi){ if (spi > 1) return 'good'; if (spi >= 0.85) return 'warn'; return 'crit'; }
var statusLabel = { good: 'Bom', warn: 'Atenção', crit: 'Crítico' };
var statusRange = { good: '> 1,00', warn: '0,85–1,00', crit: '< 0,85' };

/* ---------- PM e-mail / nome (per project) ---------- */
function pmEmailForProject(project){
  var matches = DATA.filter(function(d){ return d.project === project && d.pm_email; });
  if (!matches.length) return '';
  matches.sort(function(a, b){ return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
  return matches[0].pm_email;
}
function pmNameForProject(project){
  // nome do cadastro de PMs tem prioridade (assim, corrigir o nome no
  // cadastro já vale para a saudação dos e-mails de todos os projetos dele)
  var em = pmEmailForProject(project);
  var reg = em ? pmRegistryByEmail(em) : null;
  if (reg) return reg.name;
  var matches = DATA.filter(function(d){ return d.project === project && d.pm_name; });
  if (!matches.length) return '';
  matches.sort(function(a, b){ return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
  return matches[0].pm_name;
}

/* ---------- Prime do Controlador.ia (tabela spi_project_primes) ----------
   Prime de cada projeto (vínculo código do projeto ↔ prime do Controlador.ia).
   Só aparece na visão do admin, embaixo do código e nome do projeto na tabela;
   preenchido/alterado no campo "Prime" do formulário de lançamento. */
var PRIMES = {};
async function loadPrimes(){
  PRIMES = {};
  if (!supabaseClient) return;
  try {
    var res = await supabaseClient.from('spi_project_primes').select('*');
    if (res.error) throw res.error;
    (res.data || []).forEach(function(r){ PRIMES[r.project] = r; });
  } catch (err){ console.error('Falha ao carregar os primes:', err); }
}
function primeOf(project){ var r = PRIMES[project]; return r && r.prime ? r.prime : ''; }
async function savePrime(project, code, prime){
  if (!supabaseClient || !isAdminUser()) return;
  var cur = PRIMES[project];
  if ((cur ? cur.prime || '' : '') === prime && (!cur || cur.code === code || !prime)) return;
  var payload = { project: project, code: code, prime: prime, updated_at: new Date().toISOString() };
  var res = await supabaseClient.from('spi_project_primes').upsert(payload, { onConflict: 'project' }).select();
  if (res.error){ console.error('Falha ao salvar o prime:', res.error); showToast('Não consegui salvar o prime: ' + res.error.message, 'error'); return; }
  PRIMES[project] = Object.assign({}, cur || {}, payload);
}

/* ---------- Cadastro de PMs (tabela pm_registry) ----------
   Lista de PMs por empresa, usada no campo "PM" do formulário de
   lançamento (select filtrado pela empresa do projeto). O nome e o e-mail
   escolhidos continuam gravados em cada lançamento (pm_name / pm_email),
   como antes — o cadastro só alimenta a escolha. */
var PM_REGISTRY = [];
var pmRegEditingId = null;
var pmRegFromForm = false; // aberto pelo "+ Cadastrar novo PM…" do formulário de lançamento
async function loadPmRegistry(){
  if (!supabaseClient){ PM_REGISTRY = []; return; }
  try {
    var res = await supabaseClient.from('pm_registry').select('*').order('name', { ascending: true });
    if (res.error) throw res.error;
    PM_REGISTRY = res.data || [];
  } catch (err){
    console.error('Falha ao carregar o cadastro de PMs:', err);
    PM_REGISTRY = [];
  }
}
function sameCompany(a, b){ return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
function pmRegistryByEmail(email, company){
  var e = String(email || '').trim().toLowerCase();
  if (!e) return null;
  var list = PM_REGISTRY.filter(function(r){ return r.email.toLowerCase() === e; });
  if (company){ var c = list.filter(function(r){ return sameCompany(r.company, company); }); if (c.length) return c[0]; }
  return list[0] || null;
}
function pmRegistryFor(company, includeInactive){
  return PM_REGISTRY.filter(function(r){
    return (includeInactive || r.active) && (!company || sameCompany(r.company, company));
  }).sort(function(a, b){ return a.name.localeCompare(b.name); });
}
function pmRegistryCompanies(){
  var set = new Set(['JKA', 'Prestige']);
  companies.forEach(function(c){ if (c) set.add(c); });
  PM_REGISTRY.forEach(function(r){ set.add(r.company); });
  return Array.from(set).sort();
}

// monta o select "PM" do formulário a partir da empresa digitada e do
// PM já gravado no lançamento (fPmName/fPmEmail)
function syncPmSelect(){
  var sel = document.getElementById('fPmSelect');
  if (!sel) return;
  var company = (document.getElementById('fCompany').value || '').trim();
  var email = (document.getElementById('fPmEmail').value || '').trim();
  var name = (document.getElementById('fPmName').value || '').trim();
  var hint = document.getElementById('fPmHint');
  sel.innerHTML = '';
  function opt(parent, value, label){
    var o = document.createElement('option'); o.value = value; o.textContent = label; parent.appendChild(o); return o;
  }
  opt(sel, '', '— sem PM —');
  var known = false;
  function addList(parent, list){
    list.forEach(function(r){
      opt(parent, r.email.toLowerCase(), r.name);
      if (email && r.email.toLowerCase() === email.toLowerCase()) known = true;
    });
  }
  if (company){
    addList(sel, pmRegistryFor(company));
    if (hint) hint.textContent = pmRegistryFor(company).length ? 'PMs cadastrados da ' + company + '.' : 'Nenhum PM cadastrado para "' + company + '" — use "+ Cadastrar novo PM".';
  } else {
    pmRegistryCompanies().forEach(function(c){
      var list = pmRegistryFor(c);
      if (!list.length) return;
      var g = document.createElement('optgroup'); g.label = c; sel.appendChild(g);
      addList(g, list);
    });
    if (hint) hint.textContent = 'Preencha a empresa para ver só os PMs dela.';
  }
  if (email && !known){
    // PM gravado no lançamento mas fora do cadastro (ou de outra empresa/inativo): mantém visível
    opt(sel, email.toLowerCase(), (name || email) + ' (fora do cadastro)');
  }
  opt(sel, '__new__', '+ Cadastrar novo PM…');
  sel.value = email ? email.toLowerCase() : '';
}
function applyPmSelect(){
  var sel = document.getElementById('fPmSelect');
  var v = sel.value;
  var fName = document.getElementById('fPmName');
  var fEmail = document.getElementById('fPmEmail');
  if (v === '__new__'){
    var company = (document.getElementById('fCompany').value || '').trim();
    syncPmSelect(); // volta para o PM que estava escolhido
    openPmRegistry(company);
    pmRegFromForm = true;
    return;
  }
  if (!v){ fName.value = ''; fEmail.value = ''; return; }
  var reg = pmRegistryByEmail(v, document.getElementById('fCompany').value);
  if (reg){ fName.value = reg.name; fEmail.value = reg.email; }
}
function onFormCompanyChange(){
  var sel = document.getElementById('fPmSelect');
  if (!sel) return;
  var company = (document.getElementById('fCompany').value || '').trim();
  var email = (document.getElementById('fPmEmail').value || '').trim();
  // PM de outra empresa não combina com a empresa nova: limpa a escolha
  if (company && email){
    var reg = pmRegistryByEmail(email);
    if (reg && !sameCompany(pmRegistryByEmail(email, company).company, company)){
      document.getElementById('fPmName').value = '';
      document.getElementById('fPmEmail').value = '';
    }
  }
  syncPmSelect();
}

function renderPmRegistry(){
  var wrap = document.getElementById('pmRegList');
  if (!wrap) return;
  wrap.innerHTML = '';
  var usage = {};
  DATA.forEach(function(d){
    if (!d.pm_email) return;
    var k = d.pm_email.toLowerCase();
    (usage[k] = usage[k] || new Set()).add(d.project);
  });
  var cos = pmRegistryCompanies().filter(function(c){ return pmRegistryFor(c, true).length; });
  if (!cos.length){
    var e = document.createElement('div'); e.className = 'excluded-empty'; e.textContent = 'Nenhum PM cadastrado.';
    wrap.appendChild(e); return;
  }
  cos.forEach(function(c){
    var list = pmRegistryFor(c, true);
    var h = document.createElement('div'); h.className = 'pmreg-section';
    h.textContent = c + ' — ' + list.filter(function(r){ return r.active; }).length + ' ativos';
    wrap.appendChild(h);
    list.forEach(function(r){
      var row = document.createElement('div'); row.className = 'pmreg-row' + (r.active ? '' : ' inactive');
      var n = document.createElement('span'); n.className = 'pmreg-name'; n.textContent = r.name;
      var em = document.createElement('span'); em.className = 'pmreg-email'; em.textContent = r.email;
      var used = usage[r.email.toLowerCase()];
      var cnt = document.createElement('span'); cnt.className = 'pmreg-count';
      cnt.textContent = used ? used.size + (used.size === 1 ? ' projeto' : ' projetos') : 'sem projetos';
      if (used) cnt.title = Array.from(used).sort().join('\n');
      var bEdit = document.createElement('button'); bEdit.type = 'button'; bEdit.className = 'btn ghost small'; bEdit.textContent = 'Editar';
      bEdit.addEventListener('click', function(){ startPmEdit(r); });
      var bAct = document.createElement('button'); bAct.type = 'button'; bAct.className = 'btn ghost small';
      bAct.textContent = r.active ? 'Desativar' : 'Reativar';
      bAct.title = r.active ? 'Sai da lista do campo PM (os lançamentos já gravados não mudam)' : 'Volta para a lista do campo PM';
      bAct.addEventListener('click', function(){ savePmRegistry({ active: !r.active }, r.id); });
      var bDel = document.createElement('button'); bDel.type = 'button'; bDel.className = 'btn small danger-outline'; bDel.textContent = 'Excluir';
      if (used){ bDel.disabled = true; bDel.title = 'PM com projetos lançados — use "Desativar"'; }
      var armed = false, t = null;
      bDel.addEventListener('click', function(){
        if (!armed){ armed = true; bDel.textContent = 'Confirmar?'; t = setTimeout(function(){ armed = false; bDel.textContent = 'Excluir'; }, 4000); return; }
        clearTimeout(t); deletePmRegistry(r.id);
      });
      row.appendChild(n); row.appendChild(em); row.appendChild(cnt); row.appendChild(bEdit); row.appendChild(bAct); row.appendChild(bDel);
      wrap.appendChild(row);
    });
  });
}
function fillPmRegCompanies(selected){
  var sel = document.getElementById('pmRegCompany');
  if (!sel) return;
  sel.innerHTML = '';
  pmRegistryCompanies().forEach(function(c){
    var o = document.createElement('option'); o.value = c; o.textContent = c; sel.appendChild(o);
  });
  if (selected){
    var m = pmRegistryCompanies().find(function(c){ return sameCompany(c, selected); });
    if (m) sel.value = m;
  }
}
function resetPmRegForm(company){
  pmRegEditingId = null;
  fillPmRegCompanies(company || (document.getElementById('pmRegCompany') || {}).value);
  document.getElementById('pmRegName').value = '';
  document.getElementById('pmRegEmail').value = '';
  document.getElementById('pmRegSave').textContent = 'Adicionar';
  document.getElementById('pmRegCancel').hidden = true;
}
function startPmEdit(r){
  pmRegEditingId = r.id;
  fillPmRegCompanies(r.company);
  document.getElementById('pmRegName').value = r.name;
  document.getElementById('pmRegEmail').value = r.email;
  document.getElementById('pmRegSave').textContent = 'Atualizar';
  document.getElementById('pmRegCancel').hidden = false;
  document.getElementById('pmRegName').focus();
}
function openPmRegistry(company){
  pmRegFromForm = false;
  resetPmRegForm(company);
  renderPmRegistry();
  document.getElementById('pmRegistryOverlay').hidden = false;
  document.getElementById('pmRegName').focus();
}
function closePmRegistry(){
  document.getElementById('pmRegistryOverlay').hidden = true;
  syncPmSelect();
}
async function savePmRegistry(payload, id){
  if (!supabaseClient){ showToast('Supabase não configurado — cadastro não salvo.', 'warn'); return false; }
  try {
    var res = id != null
      ? await supabaseClient.from('pm_registry').update(payload).eq('id', id).select()
      : await supabaseClient.from('pm_registry').insert(payload).select();
    if (res.error) throw res.error;
    if (!res.data || !res.data.length) throw new Error('nenhuma linha gravada');
    await loadPmRegistry();
    renderPmRegistry();
    syncPmSelect();
    return true;
  } catch (err){
    console.error('Falha ao salvar PM:', err);
    var dup = err && (err.code === '23505' || /duplicate/i.test(err.message || ''));
    showToast(dup ? 'Esse e-mail já está cadastrado para essa empresa.' : 'Não foi possível salvar o PM.', 'warn');
    return false;
  }
}
async function deletePmRegistry(id){
  if (!supabaseClient) return;
  try {
    var res = await supabaseClient.from('pm_registry').delete().eq('id', id);
    if (res.error) throw res.error;
    if (pmRegEditingId === id) resetPmRegForm();
    await loadPmRegistry();
    renderPmRegistry();
    syncPmSelect();
    showToast('PM excluído do cadastro.');
  } catch (err){
    console.error('Falha ao excluir PM:', err);
    showToast('Não foi possível excluir o PM.', 'warn');
  }
}
function initPmRegistry(){
  var btn = document.getElementById('btnPmRegistry');
  var overlay = document.getElementById('pmRegistryOverlay');
  if (!overlay) return;
  if (btn) btn.addEventListener('click', function(){ openPmRegistry(); });
  document.getElementById('pmRegistryClose').addEventListener('click', closePmRegistry);
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closePmRegistry(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closePmRegistry(); });
  document.getElementById('pmRegCancel').addEventListener('click', function(){ resetPmRegForm(); });
  document.getElementById('pmRegForm').addEventListener('submit', async function(e){
    e.preventDefault();
    var company = document.getElementById('pmRegCompany').value.trim();
    var name = document.getElementById('pmRegName').value.trim();
    var email = document.getElementById('pmRegEmail').value.trim();
    if (!company || !name || !email){ showToast('Preencha empresa, nome e e-mail.', 'warn'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ showToast('E-mail inválido.', 'warn'); return; }
    var editing = pmRegEditingId;
    var ok = await savePmRegistry({ company: company, name: name, email: email }, editing);
    if (ok){
      showToast(editing != null ? 'PM atualizado.' : ('PM ' + name + ' cadastrado na ' + company + '.'));
      resetPmRegForm(company);
      // veio do formulário de lançamento: já escolhe o PM novo e volta pro formulário
      if (editing == null && pmRegFromForm && !document.getElementById('modalOverlay').hidden){
        var fCo = document.getElementById('fCompany');
        if (!fCo.value.trim()) fCo.value = company;
        if (sameCompany(fCo.value, company)){
          document.getElementById('fPmName').value = name;
          document.getElementById('fPmEmail').value = email;
        }
        closePmRegistry();
      }
    }
  });
  var sel = document.getElementById('fPmSelect');
  if (sel) sel.addEventListener('change', applyPmSelect);
  var fCompany = document.getElementById('fCompany');
  if (fCompany && sel){
    fCompany.addEventListener('change', onFormCompanyChange);
    fCompany.addEventListener('input', onFormCompanyChange);
  }
}

/* ---------- status-update e-mail generation (mirrors the e-mail templates doc) ---------- */
function emailFmtSpi(v){ return (typeof v === 'number' ? v : 0).toFixed(2).replace('.', ','); }
function emailFmtDate(iso){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return iso || '';
  return m[3] + '/' + m[2] + '/' + m[1];
}
function emailFmtDias(v){ return Math.round(Math.abs(v || 0)); }

// Assunto fixo por projeto, sem a faixa do SPI: os e-mails mensais e os
// lembretes vão como resposta na mesma thread, e o SPI muda de faixa ao
// longo da vida do projeto — um status no assunto ficaria desatualizado.
function buildEmailSubject(d){
  return d.id + ' — ' + emailProjectName(d) + ' | ' + d.scope + ' — Acompanhamento de SPI';
}
// Nome do projeto para o texto dos e-mails: tira o sufixo " - <escopo>" quando
// ele repete o escopo que já vem depois do "|" (ex.: "Eagle Hill - Siding |
// Siding" vira "Eagle Hill | Siding"). No painel o nome continua completo,
// porque é ele que diferencia o projeto de siding do de framing.
function emailProjectName(d){
  var name = String(d.project || '');
  var scope = String(d.scope || '').trim();
  if (!scope) return name;
  var re = new RegExp('\\s*[-–—]\\s*' + scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'i');
  var stripped = name.replace(re, '');
  return stripped || name;
}

function buildEmailQuestions(d){
  // Projeto que já tem resposta do PM registrada no histórico (pm_email_log):
  // no lugar das perguntas do primeiro e-mail, uma pergunta só, pedindo
  // ações/atualizações novas — para o PM não repetir a resposta anterior.
  var hist = pmEmailLogSummary[d.project];
  if (hist && hist.lastReply){
    return ['1. Temos mais alguma ação/atualização no projeto para recuperação do schedule?'];
  }
  var qs = [];
  if (d.pct_complete <= 0.90){
    qs.push('Quais ações podem ser realizadas para recuperar esse indicador?');
  }
  qs.push('Há alguma responsabilidade do GC associada a esse resultado que podemos desconsiderar no schedule do projeto?');
  return qs.map(function(q, i){ return (i + 1) + '. ' + q; });
}

function buildEmailBody(d){
  var st = statusOf(d.spi);
  var spiStr = emailFmtSpi(d.spi);
  var pctStr = fmtPct(d.pct_complete);
  var dataStr = emailFmtDate(d.date);
  var dias = emailFmtDias(d.finish_variance);
  var paras = [];

  var pmName = pmNameForProject(d.project);
  paras.push(pmName ? ('Prezado(a) ' + pmName + ',') : 'Prezado(a) Gerente de Contrato,');
  paras.push(
    'Este e-mail tem como objetivo informar a situação atual do indicador de SPI (Schedule Performance Index) do projeto ' +
    d.id + ' — ' + emailProjectName(d) + ' | ' + d.scope + ', sob execução da ' + d.company + '.'
  );
  paras.push(
    'O SPI (Schedule Performance Index) é o indicador que mede a eficiência do uso do tempo no projeto, comparando a ' +
    'duração planejada (baseline) com a duração real necessária para entregar o que já foi executado. Um SPI de 1,00 ' +
    'significa que o projeto está exatamente dentro do prazo planejado; valores abaixo de 1,00 indicam atraso em relação ' +
    'ao planejado, e valores acima de 1,00 indicam adiantamento.'
  );
  paras.push(
    'As faixas de classificação utilizadas são: Crítico (SPI abaixo de 0,85), Atenção (SPI entre 0,85 e 1,00) e Bom ' +
    '(SPI igual ou maior que 1,00).'
  );

  // SPI exatamente igual a 1,00 (mesmo caindo tecnicamente na faixa de
  // ATENÇÃO, já que "Bom" exige SPI > 1,00) não deve gerar as perguntas de
  // confirmação/variação — não há atraso real a questionar.
  var isExactlyOne = spiStr === '1,00';

  if (st === 'crit'){
    paras.push(
      'Na atualização de ' + dataStr + ', o projeto está com ' + pctStr + ' de execução física e SPI de ' + spiStr +
      ', valor abaixo de 0,85 e, portanto, classificado na faixa CRÍTICA de desempenho de schedule. Isso representa um ' +
      'atraso estimado de aproximadamente ' + dias + ' dias em relação ao prazo base.'
    );
    paras.push('Diante desse cenário, solicitamos retorno sobre os pontos abaixo:');
    paras.push(buildEmailQuestions(d).join('\n'));
    var jaRespondeu = pmEmailLogSummary[d.project] && pmEmailLogSummary[d.project].lastReply;
    paras.push(jaRespondeu
      ? 'Pedimos retorno o quanto antes para que possamos alinhar, em conjunto, os próximos passos para este projeto.'
      : 'Pedimos retorno o quanto antes para que possamos alinhar, em conjunto, um plano de recuperação de schedule para este projeto.');
  } else if (st === 'warn' && !isExactlyOne){
    paras.push(
      'Na atualização de ' + dataStr + ', o projeto está com ' + pctStr + ' de execução física e SPI de ' + spiStr +
      ', valor dentro da faixa de ATENÇÃO (entre 0,85 e 1,00). Isso indica um atraso de aproximadamente ' + dias +
      ' dias em relação ao prazo base, que merece acompanhamento para não evoluir para uma situação crítica.'
    );
    paras.push('Para isso, solicitamos retorno sobre os pontos abaixo:');
    paras.push(buildEmailQuestions(d).join('\n'));
    paras.push('Ficamos à disposição para alinhar o que for necessário.');
  } else if (st === 'warn' && isExactlyOne){
    // SPI = 1,00: informativo, sem perguntas de confirmação/variação.
    paras.push(
      'Na atualização de ' + dataStr + ', o projeto está com ' + pctStr + ' de execução física e SPI de ' + spiStr +
      ', exatamente na meta de schedule (SPI = 1,00).'
    );
    paras.push('Reforçamos a importância de manter o projeto na meta de SPI (≥ 1,00) até a sua conclusão, garantindo a aderência ao schedule planejado.');
  } else {
    var extra = '';
    if (d.finish_variance < -0.5){
      extra = ' O projeto está, inclusive, à frente do prazo base em aproximadamente ' + dias + ' dias.';
    }
    paras.push(
      'Na atualização de ' + dataStr + ', o projeto está com ' + pctStr + ' de execução física e SPI de ' + spiStr +
      ', dentro (ou acima) da meta de schedule (SPI ≥ 1,00).' + extra
    );
    paras.push('Reforçamos a importância de manter o projeto acima da meta de SPI (≥ 1,00) até a sua conclusão, garantindo a aderência ao schedule planejado.');
  }

  var panelUrl = COMPANY_SPI_PANEL[d.company];
  if (panelUrl){
    paras.push('Painel de acompanhamento de SPI: ' + panelUrl);
  }

  return paras.join('\n\n');
}

/* ---------- e-mail de lembrete ("Lembrar PM") ----------
   Segundo e-mail, enviado quando o PM ainda não respondeu ao e-mail de
   acompanhamento de SPI original (buildEmailBody acima). Só fica disponível
   depois que esse primeiro e-mail já foi gerado para o lançamento em questão
   (ver email_sent_at em recordToRow/rowToRecord e o botão "Lembrar PM"). */
function buildReminderSubject(d){
  return 'RE: ' + buildEmailSubject(d);
}
function buildReminderBody(d){
  var pmName = pmNameForProject(d.project);
  var paras = [];
  paras.push(pmName ? ('Prezado(a) ' + pmName + ',') : 'Prezado(a) Gerente de Contrato,');
  paras.push(
    'Este é um lembrete referente ao e-mail de acompanhamento de SPI (Schedule Performance Index) enviado sobre o ' +
    'projeto ' + d.id + ' — ' + emailProjectName(d) + ' | ' + d.scope + ', sob execução da ' + d.company + '. Até o momento, ' +
    'ainda não recebemos seu retorno.'
  );
  paras.push('Pedimos a gentileza de validar as informações e nos posicionar, para que possamos manter o acompanhamento do schedule deste projeto atualizado.');
  paras.push('Qualquer dúvida, ficamos à disposição.');
  var panelUrl = COMPANY_SPI_PANEL[d.company];
  if (panelUrl){
    paras.push('Painel de acompanhamento de SPI: ' + panelUrl);
  }
  return paras.join('\n\n');
}

// Monta a lista de CC: sempre os dois endereços fixos, mais o endereço
// específico da empresa do projeto (JKA ou Prestige) e os do próprio projeto,
// quando houver, sem duplicar.
function ccListForCompany(company, project){
  var list = EMAIL_CC_ALWAYS.slice();
  [EMAIL_CC_BY_COMPANY[company]].concat(EMAIL_CC_BY_PROJECT[project] || []).forEach(function(extra){
    if (extra && list.indexOf(extra) === -1) list.push(extra);
  });
  return list;
}

function openMailClient(d){
  var to = pmEmailForProject(d.project) || '';
  var cc = ccListForCompany(d.company, d.project).join(',');
  var subject = buildEmailSubject(d);
  var body = buildEmailBody(d);
  var url = 'mailto:' + to + '?cc=' + encodeURIComponent(cc) +
    '&subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  var a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// Mesmo mecanismo de openMailClient(), só que com o assunto/corpo do
// lembrete (buildReminderSubject/buildReminderBody) em vez do e-mail original.
function openReminderMailClient(d){
  var to = pmEmailForProject(d.project) || '';
  var cc = ccListForCompany(d.company, d.project).join(',');
  var subject = buildReminderSubject(d);
  var body = buildReminderBody(d);
  var url = 'mailto:' + to + '?cc=' + encodeURIComponent(cc) +
    '&subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  var a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/* ---------- imagem do histórico de SPI para colar no e-mail ----------
   O link mailto: só aceita corpo em texto puro — não existe forma de embutir
   uma imagem diretamente no corpo do e-mail por esse caminho, em nenhum
   cliente de e-mail. Por isso, em vez de baixar um arquivo (como era feito
   antes), a imagem do histórico de SPI do projeto é copiada para a área de
   transferência assim que o usuário confirma o envio, para colar (Ctrl+V) no
   corpo do e-mail antes da assinatura. A imagem é sempre o histórico do
   projeto do e-mail (independente do que estiver visível no <svg id="chart">
   da tela no momento), construída à parte para não depender do modo de
   visualização atual. */
function readCssVar(name, fallback){
  try {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name);
    return (v && v.trim()) ? v.trim() : fallback;
  } catch (e){ return fallback; }
}
function buildEmailChartSvg(project, opts){
  opts = opts || {};
  var trendRows = projectTrendRows(project);
  trendMax = trendYMax(trendRows);
  var svgNS = 'http://www.w3.org/2000/svg';
  var pad = 24, headerH = 78;
  var totalW = W + pad * 2;
  var extraB = 10; // espaço a mais embaixo: datas inclinadas (fonte 10) não encostam no título do eixo
  var totalH = H + headerH + pad * 2 + extraB;
  var fontFamily = 'system-ui, -apple-system, "Segoe UI", sans-serif';

  // cores resolvidas do tema atual (claro/escuro) — precisam ser valores
  // finais (não var(--x)) porque a imagem é servida via blob de um SVG
  // isolado, fora da cascata de CSS da página.
  var c = {
    bg: readCssVar('--surface-1', '#fcfcfb'),
    border: readCssVar('--border', 'rgba(11,11,11,0.10)'),
    textPrimary: readCssVar('--text-primary', '#0b0b0b'),
    textSecondary: readCssVar('--text-secondary', '#52514e'),
    textMuted: readCssVar('--text-muted', '#898781'),
    hairline: readCssVar('--hairline', '#e1e0d9'),
    baseline: readCssVar('--baseline', '#c3c2b7'),
    good: readCssVar('--status-good', '#0ca30c'),
    warnMark: readCssVar('--status-warning-mark', '#fab219'),
    crit: readCssVar('--status-critical', '#d03b3b'),
    goodWash: readCssVar('--status-good-wash', 'rgba(12,163,12,0.08)'),
    warnWash: readCssVar('--status-warning-wash', 'rgba(250,178,25,0.16)'),
    critWash: readCssVar('--status-critical-wash', 'rgba(208,59,59,0.07)')
  };

  var svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('xmlns', svgNS);
  svg.setAttribute('width', totalW);
  svg.setAttribute('height', totalH);
  svg.setAttribute('viewBox', '0 0 ' + totalW + ' ' + totalH);

  function node(tag, attrs, parent){
    var e = document.createElementNS(svgNS, tag);
    for (var k in attrs){ e.setAttribute(k, attrs[k]); }
    (parent || svg).appendChild(e);
    return e;
  }

  node('rect', { x: 0, y: 0, width: totalW, height: totalH, fill: c.bg });
  node('rect', { x: 0.5, y: 0.5, width: totalW - 1, height: totalH - 1, fill: 'none', stroke: c.border });

  // logo da empresa no fundo do gráfico (igual aos sites no modo claro) — só
  // nos e-mails de projetos novos (ver emailChartStyle)
  if (opts.logo && opts.logo.href){
    var lgW = Math.min(plotW * 0.62, 560), lgH = lgW * opts.logo.ratio;
    if (lgH > plotH * 0.92){ lgH = plotH * 0.92; lgW = lgH / opts.logo.ratio; }
    var lgImg = node('image', { x: pad + M.left + (plotW - lgW) / 2, y: headerH + M.top + (plotH - lgH) / 2, width: lgW, height: lgH, opacity: opts.logo.opacity, preserveAspectRatio: 'xMidYMid meet' });
    lgImg.setAttribute('href', opts.logo.href);
    lgImg.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', opts.logo.href);
  }

  var title = node('text', { x: pad, y: pad + 16, 'font-family': fontFamily, 'font-size': 18, 'font-weight': 700, fill: c.textPrimary });
  title.textContent = 'Histórico de SPI — ' + project;

  var note = node('text', { x: pad, y: pad + 34, 'font-family': fontFamily, 'font-size': 13, fill: c.textMuted });
  note.textContent = 'SPI de "' + project + '" em cada semana com avanço registrado (' + trendRows.length + ' semana(s)).';

  // legenda (mesmos textos/cores do painel)
  var legendItems = [
    { label: 'Bom — SPI > 1,00', color: c.good },
    { label: 'Atenção — SPI 0,85 a 1,00', color: c.warnMark },
    { label: 'Crítico — SPI < 0,85', color: c.crit }
  ];
  var lx = pad, ly = pad + 56;
  legendItems.forEach(function(it){
    node('circle', { cx: lx + 5, cy: ly - 4, r: 5, fill: it.color });
    var t = node('text', { x: lx + 15, y: ly, 'font-family': fontFamily, 'font-size': 13, 'font-weight': 500, fill: c.textSecondary });
    t.textContent = it.label;
    lx += 22 + it.label.length * 6.8;
  });
  node('line', { x1: lx, x2: lx + 20, y1: ly - 4, y2: ly - 4, stroke: c.textMuted, 'stroke-width': 2, 'stroke-dasharray': '3 4' });
  var dtxt = node('text', { x: lx + 28, y: ly, 'font-family': fontFamily, 'font-size': 13, 'font-weight': 500, fill: c.textSecondary });
  dtxt.textContent = 'Faixas de SPI (1,00 / 0,85)';

  // gráfico propriamente dito, deslocado abaixo do cabeçalho/legenda — mesma
  // geometria (W/H/M/xScale/yScale/trendXScale) do histórico exibido no painel.
  var g = node('g', { transform: 'translate(' + pad + ',' + headerH + ')' });

  node('rect', { x: M.left, y: tScale(trendMax), width: plotW, height: tScale(1) - tScale(trendMax), fill: c.goodWash }, g);
  node('rect', { x: M.left, y: tScale(1), width: plotW, height: tScale(0.85) - tScale(1), fill: c.warnWash }, g);
  node('rect', { x: M.left, y: tScale(0.85), width: plotW, height: tScale(yMin) - tScale(0.85), fill: c.critWash }, g);

  for (var yv = yMin; yv <= trendMax + 0.0001; yv += 0.1){
    var gy = tScale(yv);
    node('line', { x1: M.left, x2: M.left + plotW, y1: gy, y2: gy, stroke: c.hairline, 'stroke-width': 1 }, g);
    var t2 = node('text', { x: M.left - 10, y: gy + 3.5, 'text-anchor': 'end', 'font-family': fontFamily, 'font-size': 11, fill: c.textMuted }, g);
    t2.textContent = yv.toFixed(2);
  }

  var xLabelStep = trendRows.length > 1 ? Math.max(1, Math.ceil(26 / (plotW / (trendRows.length - 1)))) : 1;
  trendRows.forEach(function(d, i){
    if (i % xLabelStep !== 0 && i !== trendRows.length - 1) return;
    var x = trendXScale(i, trendRows.length);
    var y = M.top + plotH + 16;
    var xt = node('text', { x: x, y: y, 'text-anchor': 'end', 'font-family': fontFamily, 'font-size': 11, fill: c.textMuted,
      transform: 'rotate(-40 ' + x + ' ' + y + ')' }, g);
    xt.textContent = fmtDateMDY(d.date);
  });

  node('line', { x1: M.left, x2: M.left + plotW, y1: M.top + plotH, y2: M.top + plotH, stroke: c.baseline, 'stroke-width': 1 }, g);
  node('line', { x1: M.left, x2: M.left, y1: M.top, y2: M.top + plotH, stroke: c.baseline, 'stroke-width': 1 }, g);

  var ty = tScale(1);
  node('line', { x1: M.left, x2: M.left + plotW, y1: ty, y2: ty, stroke: c.textMuted, 'stroke-width': 1.5, 'stroke-dasharray': '3 4' }, g);
  var tp1 = targetLabelPos(trendRows, 1);
  var lbl = node('text', { x: tp1.x, y: tp1.y, 'text-anchor': tp1.anchor, 'font-family': fontFamily, 'font-size': 10, 'font-weight': 500, fill: c.textSecondary }, g);
  lbl.textContent = TARGET_TEXTS[1];

  var ty2 = tScale(0.85);
  node('line', { x1: M.left, x2: M.left + plotW, y1: ty2, y2: ty2, stroke: c.textMuted, 'stroke-width': 1.5, 'stroke-dasharray': '3 4' }, g);
  var tp2 = targetLabelPos(trendRows, 0.85);
  var lbl2 = node('text', { x: tp2.x, y: tp2.y, 'text-anchor': tp2.anchor, 'font-family': fontFamily, 'font-size': 10, 'font-weight': 500, fill: c.textSecondary }, g);
  lbl2.textContent = TARGET_TEXTS[0.85];

  var xt2 = node('text', { x: M.left + plotW / 2, y: H - 6 + extraB, 'text-anchor': 'middle', 'font-family': fontFamily, 'font-size': 11, fill: c.textMuted }, g);
  xt2.textContent = 'Data de referência';
  var yt2 = node('text', { x: -(M.top + plotH / 2), y: 16, 'text-anchor': 'middle', 'font-family': fontFamily, 'font-size': 11, fill: c.textMuted,
    transform: 'rotate(-90)' }, g);
  yt2.textContent = 'SPI (índice de desempenho de prazo)';

  if (trendRows.length){
    var pointsStr = trendRows.map(function(d, i){
      return trendXScale(i, trendRows.length) + ',' + tScale(Math.min(Math.max(d.spi, yMin), trendMax));
    }).join(' ');
    node('polyline', { points: pointsStr, fill: 'none', stroke: c.textSecondary, 'stroke-width': 2, opacity: 0.55 }, g);

    var showLbl = trendLabelIdx(trendRows);
    trendRows.forEach(function(d, i){
      var cx = trendXScale(i, trendRows.length);
      var cy = tScale(Math.min(Math.max(d.spi, yMin), trendMax));
      var st = statusOf(d.spi);
      var color = st === 'good' ? c.good : st === 'warn' ? c.warnMark : c.crit;
      node('circle', { cx: cx, cy: cy, r: 5, fill: color, stroke: c.bg, 'stroke-width': 2 }, g);
      if (showLbl[i] === undefined) return;
      var vt = node('text', { x: cx, y: cy + showLbl[i], 'text-anchor': 'middle', 'font-family': fontFamily, 'font-size': 10, 'font-weight': 600, fill: c.textSecondary }, g);
      vt.textContent = fmtSpi(d.spi);
    });
  }

  return { svg: svg, width: totalW, height: totalH };
}

function svgElementToPngBlob(svgEl, width, height, scale){
  return new Promise(function(resolve, reject){
    try {
      var svgString = new XMLSerializer().serializeToString(svgEl);
      var svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
      var url = URL.createObjectURL(svgBlob);
      var img = new Image();
      img.onload = function(){
        var s = scale || 2; // renderiza em 2x para colar com boa nitidez
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(width * s);
        canvas.height = Math.round(height * s);
        var ctx = canvas.getContext('2d');
        ctx.scale(s, s);
        ctx.drawImage(img, 0, 0, width, height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function(blob){
          if (blob) resolve(blob); else reject(new Error('Falha ao gerar PNG do gráfico.'));
        }, 'image/png');
      };
      img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('Falha ao carregar o SVG do gráfico.')); };
      img.src = url;
    } catch (e){ reject(e); }
  });
}

// Gera o PNG do histórico de SPI do projeto e copia para a área de
// transferência. Resolve para true se a cópia deu certo, false caso o
// navegador não suporte (ou algo falhe) — nesse caso o e-mail ainda é aberto
// normalmente, só sem a cópia automática.
/* Logos das empresas como data URL (o SVG do e-mail vira imagem via blob e não
   carrega arquivos externos). Carregadas no início para estarem prontas no
   clique — a cópia para a área de transferência precisa sair logo após o clique. */
var EMAIL_LOGOS = {};
(function preloadEmailLogos(){
  var files = { 'JKA': { src: 'brand/jka-logo.png', opacity: 0.055 }, 'Prestige': { src: 'brand/prestige-logo.png', opacity: 0.09 } };
  Object.keys(files).forEach(function(co){
    try {
      fetch(files[co].src).then(function(r){ return r.blob(); }).then(function(b){
        var fr = new FileReader();
        fr.onload = function(){
          var im = new Image();
          im.onload = function(){ EMAIL_LOGOS[co] = { href: fr.result, ratio: im.naturalHeight / im.naturalWidth, opacity: files[co].opacity }; };
          im.src = fr.result;
        };
        fr.readAsDataURL(b);
      }).catch(function(){});
    } catch (e){}
  });
})();
// Estilo do gráfico do e-mail: todos no modo claro, com a logo da empresa no
// fundo (igual aos sites). Antes de 24/11/2026 os e-mails saíam no escuro.
function emailChartStyle(project){ return 'light'; }
function projectCompany(project){
  for (var i = 0; i < DATA.length; i++){ if (DATA[i].project === project && DATA[i].company) return DATA[i].company; }
  return '';
}
// Largura com que a imagem aparece no e-mail (px) — o PNG sai nesse tamanho exato.
var EMAIL_CHART_DISPLAY_W = 840;
function copyProjectChartToClipboard(project){
  if (!navigator.clipboard || typeof window.ClipboardItem !== 'function'){
    return Promise.resolve(false);
  }
  try {
    var style = emailChartStyle(project), co = projectCompany(project);
    var themeWas = document.documentElement.getAttribute('data-theme'), coWas = document.documentElement.getAttribute('data-co');
    document.documentElement.setAttribute('data-theme', style);
    if (style === 'light' && co) document.documentElement.setAttribute('data-co', co); else document.documentElement.removeAttribute('data-co');
    var built;
    try { built = buildEmailChartSvg(project, { logo: style === 'light' ? EMAIL_LOGOS[co] : null }); }
    finally {
      if (themeWas) document.documentElement.setAttribute('data-theme', themeWas); else document.documentElement.removeAttribute('data-theme');
      if (coWas) document.documentElement.setAttribute('data-co', coWas); else document.documentElement.removeAttribute('data-co');
    }
    // o Outlook cola a imagem no tamanho em pixels dela (e reduzir lá dentro
    // borra o gráfico); por isso o PNG já sai exatamente no tamanho de
    // exibição, desenhado direto do vetor nesse tamanho (texto e linhas nítidos)
    var dispW = EMAIL_CHART_DISPLAY_W, dispH = Math.round(built.height * dispW / built.width);
    built.svg.setAttribute('width', dispW); built.svg.setAttribute('height', dispH);
    built.svg.setAttribute('text-rendering', 'geometricPrecision');
    var pngP = svgElementToPngBlob(built.svg, dispW, dispH, 1);
    return navigator.clipboard.write([ new ClipboardItem({ 'image/png': pngP }) ])
      .then(function(){ return true; })
      .catch(function(err){
        console.warn('Não foi possível copiar o gráfico de SPI para a área de transferência:', err);
        return pngP.then(function(blob){ return navigator.clipboard.write([ new ClipboardItem({ 'image/png': blob }) ]); })
          .then(function(){ return true; }).catch(function(){ return false; });
      });
  } catch (e){
    console.warn('Não foi possível gerar o gráfico de SPI para o e-mail:', e);
    return Promise.resolve(false);
  }
}

var pendingEmailRow = null;
function openEmailConfirm(d){
  pendingEmailRow = d;
  var to = pmEmailForProject(d.project);
  var text = 'Deseja gerar o e-mail de acompanhamento de SPI para ' + projectLabel(d) + '?';
  text += to ? (' Ele será enviado para ' + to + '.') : ' Nenhum e-mail de PM cadastrado para este projeto — o campo "Para" ficará em branco.';
  text += ' Em cópia: ' + ccListForCompany(d.company, d.project).join(', ') + '.';
  text += ' O gráfico de histórico de SPI do projeto será copiado para a área de transferência, para você colar (Ctrl+V) no corpo do e-mail antes da assinatura.';
  var textEl = document.getElementById('emailConfirmText');
  if (textEl) textEl.textContent = text;
  var overlay = document.getElementById('emailConfirmOverlay');
  if (overlay) overlay.hidden = false;
}
function closeEmailConfirm(){
  var overlay = document.getElementById('emailConfirmOverlay');
  if (overlay) overlay.hidden = true;
  pendingEmailRow = null;
}
function initEmailConfirm(){
  var overlay = document.getElementById('emailConfirmOverlay');
  if (!overlay) return;
  var noBtn = document.getElementById('emailConfirmNo');
  var yesBtn = document.getElementById('emailConfirmYes');
  if (noBtn) noBtn.addEventListener('click', closeEmailConfirm);
  if (yesBtn) yesBtn.addEventListener('click', function(){
    if (pendingEmailRow){
      var row = pendingEmailRow;
      copyProjectChartToClipboard(row.project).then(function(copied){
        // alerta bloqueante (em vez de um toast que some sozinho) — como o
        // app não tem como saber se a imagem foi realmente colada dentro do
        // Outlook (isso acontece em outro programa, fora do alcance da
        // página), o jeito de não deixar passar batido é forçar uma parada
        // aqui: só depois de você clicar OK é que o Outlook abre.
        if (copied){
          window.alert('Gráfico de SPI copiado!\n\nAntes de clicar em Enviar no Outlook, cole a imagem (Ctrl+V) no corpo do e-mail, logo antes da assinatura.');
        } else {
          window.alert('Não foi possível copiar o gráfico automaticamente (este navegador não suporta essa função).\n\nO e-mail vai abrir sem a imagem — cole ou anexe o gráfico manualmente antes de enviar, se precisar.');
        }
        openMailClient(row);
        logPmEmailEvent(row.company, row.project, 'email_sent', null, null, statusOf(row.spi), row.spi, row.date).then(function(){
          refreshPmEmailLogSummary().then(renderReminderAlert);
        });
        closeEmailConfirm(); // o diálogo ficava aberto atrás do alerta acima; fecha para liberar a tela (inclui "Lembrar PM")
        // marca este lançamento como "1º e-mail enviado" — é o que habilita
        // o botão "Lembrar PM" para ele (ver render() e email_sent_at em
        // recordToRow/rowToRecord). Se o Supabase não estiver configurado,
        // persistState() já mostra o aviso de sempre e retorna true (só não
        // grava fora desta visualização).
        var wasSent = !!row.email_sent_at;
        row.email_sent_at = new Date().toISOString();
        persistState().then(function(ok){
          if (!ok && !wasSent) row.email_sent_at = null;
          render();
        });
      });
    }
  });
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closeEmailConfirm(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closeEmailConfirm(); });
}

/* ---------- confirmação do lembrete ("Lembrar PM") ----------
   Um e-mail novo (via mailto:) nunca entra na mesma conversa do e-mail
   original no Outlook — o agrupamento por conversa depende de uma marcação
   interna que só é criada quando a própria pessoa usa "Responder" dentro do
   e-mail já enviado, não pelo texto do assunto batendo. Por isso, em vez de
   abrir um rascunho novo, o botão copia o texto do lembrete para a área de
   transferência (mesmo padrão do gráfico de SPI em copyProjectChartToClipboard)
   para colar dentro de uma resposta de verdade ao e-mail original. */
function copyTextToClipboard(text){
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function'){
    return Promise.resolve(false);
  }
  return navigator.clipboard.writeText(text).then(function(){ return true; }).catch(function(err){
    console.warn('Não foi possível copiar o texto do lembrete para a área de transferência:', err);
    return false;
  });
}

var pendingRemindRow = null;
function openRemindConfirm(d){
  pendingRemindRow = d;
  var text = 'Deseja copiar o texto do lembrete de SPI para ' + projectLabel(d) + '?';
  text += ' Depois é só abrir o e-mail original nos Enviados, clicar em Responder e colar (Ctrl+V) — assim o lembrete fica no mesmo histórico da conversa, em vez de virar um e-mail novo.';
  var textEl = document.getElementById('remindConfirmText');
  if (textEl) textEl.textContent = text;
  var previewEl = document.getElementById('remindConfirmPreview');
  if (previewEl) previewEl.textContent = buildReminderBody(d);
  var overlay = document.getElementById('remindConfirmOverlay');
  if (overlay) overlay.hidden = false;
}
function closeRemindConfirm(){
  var overlay = document.getElementById('remindConfirmOverlay');
  if (overlay) overlay.hidden = true;
  pendingRemindRow = null;
}
function initRemindConfirm(){
  var overlay = document.getElementById('remindConfirmOverlay');
  if (!overlay) return;
  var noBtn = document.getElementById('remindConfirmNo');
  var yesBtn = document.getElementById('remindConfirmYes');
  if (noBtn) noBtn.addEventListener('click', closeRemindConfirm);
  if (yesBtn) yesBtn.addEventListener('click', function(){
    var row = pendingRemindRow;
    if (!row){ closeRemindConfirm(); return; }
    var body = buildReminderBody(row);
    logPmEmailEvent(row.company, row.project, 'reminder_sent', null).then(function(){
      refreshPmEmailLogSummary().then(renderReminderAlert);
    });
    copyTextToClipboard(body).then(function(copied){
      if (copied){
        closeRemindConfirm();
        window.alert('Texto do lembrete copiado!\n\nAbra o e-mail original nos Enviados, clique em Responder e cole (Ctrl+V) o texto antes de enviar — assim ele fica no mesmo histórico da conversa.');
      } else {
        window.alert('Não foi possível copiar automaticamente (este navegador não suporta essa função).\n\nSelecione o texto do lembrete nesta janela e copie manualmente (Ctrl+C) antes de fechar.');
      }
    });
  });
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closeRemindConfirm(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closeRemindConfirm(); });
}

/* ---------- modal "Histórico de e-mails" ----------
   Mostra, para o projeto selecionado, a linha do tempo gravada em
   pm_email_log (e-mail enviado / lembrete enviado / resposta do PM) e
   permite colar uma nova resposta do PM, criando o histórico de
   justificativas pedido. */
var pmHistoryKindLabel = {
  email_sent: 'E-mail de acompanhamento enviado',
  reminder_sent: 'Lembrete enviado',
  pm_reply: 'Resposta do PM'
};
function formatHistoryDate(iso){
  try {
    var d = new Date(iso);
    return d.toLocaleDateString('en-US', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch (e){
    return iso || '';
  }
}
function dateValueFromIso(iso){
  // extrai só a parte YYYY-MM-DD (formato aceito por <input type="date">)
  var s = String(iso || '');
  var m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? m[1] : '';
}
function renderEmailHistoryList(entries){
  var list = document.getElementById('emailHistoryList');
  if (!list) return;
  list.innerHTML = '';
  if (!entries.length){
    var empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'Nenhum e-mail, lembrete ou resposta registrado ainda para este projeto.';
    list.appendChild(empty);
    return;
  }
  entries.forEach(function(ev){
    var item = document.createElement('div');
    item.className = 'history-item';
    var head = document.createElement('div');
    head.className = 'history-head';
    var kindEl = document.createElement('span');
    kindEl.className = 'history-kind ' + (ev.kind === 'pm_reply' ? 'reply' : (ev.kind === 'reminder_sent' ? 'reminder' : 'sent'));
    kindEl.textContent = pmHistoryKindLabel[ev.kind] || ev.kind;
    head.appendChild(kindEl);
    var dateEl = document.createElement('span');
    dateEl.className = 'history-date';
    dateEl.textContent = formatHistoryDate(ev.created_at);
    head.appendChild(dateEl);
    item.appendChild(head);
    // no e-mail original, mostra o SPI (valor e status) e a "data de
    // referência" do lançamento reportado naquele e-mail — congelados no
    // momento do envio (ver logPmEmailEvent), então continuam corretos
    // mesmo que o SPI do projeto mude depois. Só existe em envios feitos
    // depois que essa informação passou a ser gravada.
    if (ev.kind === 'email_sent' && (ev.spi_status || typeof ev.spi_value === 'number')){
      var spiParts = [];
      if (typeof ev.spi_value === 'number') spiParts.push('SPI ' + fmtSpi(ev.spi_value));
      if (ev.spi_status && statusLabel[ev.spi_status]) spiParts.push('(' + statusLabel[ev.spi_status] + ')');
      var spiLine = spiParts.join(' ');
      if (ev.ref_date) spiLine += (spiLine ? ' — ' : '') + 'Data de referência ' + fmtDateMDY(ev.ref_date);
      if (spiLine){
        var spiInfoEl = document.createElement('div');
        spiInfoEl.className = 'history-note history-spi-info';
        spiInfoEl.textContent = spiLine;
        item.appendChild(spiInfoEl);
      }
    }
    if (ev.note){
      var noteEl = document.createElement('div');
      noteEl.className = 'history-note';
      noteEl.textContent = ev.note;
      item.appendChild(noteEl);
    }
    // só dá pra editar/excluir uma resposta do PM que realmente é um
    // registro salvo (tem id) — a entrada sintética de "e-mail enviado"
    // (ver mergeSyntheticEmailSentEntry) não tem id e nunca é pm_reply.
    if (ev.kind === 'pm_reply' && ev.id != null){
      var actions = document.createElement('div');
      actions.className = 'history-actions';
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'history-action-btn';
      editBtn.textContent = 'Editar';
      editBtn.addEventListener('click', function(){ startEditPmReply(ev); });
      actions.appendChild(editBtn);
      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'history-action-btn danger';
      delBtn.textContent = 'Excluir';
      delBtn.addEventListener('click', function(){ deletePmReply(ev.id); });
      actions.appendChild(delBtn);
      item.appendChild(actions);
    }
    list.appendChild(item);
  });
}

var emailHistoryProject = null;
var emailHistoryCompany = null;
var emailHistoryRow = null;
var emailHistoryEditingId = null;
function nowAsDateValue(){
  var d = new Date();
  var pad = function(n){ return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function mergeSyntheticEmailSentEntry(entries, row){
  // Lançamentos cujo e-mail original foi enviado antes deste histórico
  // existir não têm registro em pm_email_log para esse envio — mas a data
  // já era guardada em email_sent_at (ver "Lembrar PM"). Se ainda não há um
  // evento "email_sent" na lista, completa com essa data para não perder o
  // início da linha do tempo.
  var hasEmailSent = entries.some(function(ev){ return ev.kind === 'email_sent'; });
  if (!hasEmailSent && row.email_sent_at){
    entries = entries.concat([{ kind: 'email_sent', created_at: row.email_sent_at, note: null }]);
    entries.sort(function(a, b){ return new Date(a.created_at) - new Date(b.created_at); });
  }
  return entries;
}
/* ---------- aviso "lembretes pendentes" (painel do Wesley) ----------
   Mostra, no topo do painel admin, os projetos cujo e-mail original foi
   enviado há 7+ dias sem lembrete e sem resposta do PM registrados desde
   então — para não depender de ele lembrar de checar caso a caso. Só faz
   sentido na visão admin (index.html); nas visões JKA/Prestige o elemento
   nem existe no HTML. */
var pmEmailLogSummary = {};
// Não cobra lembrete/resposta de e-mail que saiu com SPI Bom (> 1,00) ou com
// SPI exatamente 1,00 (e-mail só informativo, sem perguntas). O status gravado
// continua 'warn' (Atenção) para SPI 1,00 — só a regra de cobrança o ignora.
function noChargeAtSend(status, spiValue){
  if (status === 'good') return true;
  var v = (spiValue === null || spiValue === undefined || spiValue === '') ? NaN : Number(spiValue);
  return !isNaN(v) && emailFmtSpi(v) === '1,00';
}
async function refreshPmEmailLogSummary(){
  if (!supabaseClient) return;
  try {
    var res = await supabaseClient.from('pm_email_log').select('project, kind, created_at, spi_status, spi_value, ref_date').in('kind', ['email_sent', 'reminder_sent', 'pm_reply']);
    if (res.error) throw res.error;
    var summary = {};
    (res.data || []).forEach(function(ev){
      var s = summary[ev.project] || (summary[ev.project] = { lastReminder: null, lastReply: null, lastEmailSent: null, firstEmailSent: null, lastEmailSentStatus: null, lastEmailSentSpiValue: null, lastEmailSentRefDate: null });
      if (ev.kind === 'reminder_sent'){
        if (!s.lastReminder || new Date(ev.created_at) > new Date(s.lastReminder)) s.lastReminder = ev.created_at;
      } else if (ev.kind === 'pm_reply'){
        if (!s.lastReply || new Date(ev.created_at) > new Date(s.lastReply)) s.lastReply = ev.created_at;
      } else if (ev.kind === 'email_sent'){
        // guarda o status/valor/data de referência do SPI congelados no momento
        // deste envio — usado para não cobrar resposta de um e-mail que saiu
        // com SPI Bom, e para mostrar esses dados na lista de auditoria.
        if (!s.lastEmailSent || new Date(ev.created_at) > new Date(s.lastEmailSent)){
          s.lastEmailSent = ev.created_at;
          s.lastEmailSentStatus = ev.spi_status || null;
          s.lastEmailSentSpiValue = (ev.spi_value !== null && ev.spi_value !== undefined && ev.spi_value !== '' && !isNaN(Number(ev.spi_value))) ? Number(ev.spi_value) : null;
          s.lastEmailSentRefDate = ev.ref_date || null;
        }
        // primeiro e-mail original já enviado a este projeto — define o
        // "dia-âncora" do ciclo mensal (ver projectEmailDueInfo).
        if (!s.firstEmailSent || new Date(ev.created_at) < new Date(s.firstEmailSent)){
          s.firstEmailSent = ev.created_at;
        }
      }
    });
    pmEmailLogSummary = summary;
  } catch (err) {
    // o aviso de lembrete é um "bônus" do painel — se essa consulta falhar
    // (ex.: offline), simplesmente não mostra nada, sem travar o resto.
  }
}
// Para logs antigos de e-mail (anteriores às colunas spi_value/ref_date em
// pm_email_log, ou vindos do backfill da planilha), não dá pra saber o SPI/
// data de referência exatos gravados no momento do envio. Em vez de cair pro
// SPI/data ATUAIS do projeto (que já podem ter mudado bastante desde então,
// gerando uma linha incoerente tipo "SPI bom no envio" mostrando um SPI
// atual abaixo de 1), busca no próprio histórico de lançamentos (DATA) o
// registro mais recente com data <= data do envio — ou seja, o relatório que
// estava "valendo" quando aquele e-mail foi mandado.
function projectRowsAll(project){
  return DATA.filter(function(d){ return d.project === project; }).sort(function(a, b){
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
}
function historicalRowAtOrBefore(project, atDate){
  var rows = projectRowsAll(project);
  if (!rows.length) return null;
  var target = new Date(atDate);
  var chosen = null;
  for (var i = 0; i < rows.length; i++){
    var d = new Date(rows[i].date);
    if (isNaN(d.getTime())) continue;
    if (d <= target){ chosen = rows[i]; } else { break; }
  }
  if (!chosen) chosen = rows[0]; // e-mail enviado antes de qualquer lançamento salvo — usa o mais antigo como aproximação
  return chosen;
}
// Acha a semana (formato "AAAA-SS") do lançamento de um projeto numa data
// específica — usado para mostrar "semana do último envio" em vez da data,
// já que pm_email_log guarda só a data (ref_date), não a semana.
function weekForProjectDate(project, dateIso){
  var exact = DATA.find(function(d){ return d.project === project && d.date === dateIso; });
  if (exact) return exact.week;
  var hist = historicalRowAtOrBefore(project, dateIso);
  return hist ? hist.week : null;
}
/* empresa escolhida na aba E-mails ('' = todas): filtra os três cards e põe a logo da empresa */
var emailsCo = ''; try { emailsCo = localStorage.getItem('spi-emails-co') || ''; } catch (e){}
function emailsView(){ var w = document.getElementById('dashWrap'); return !!(w && w.getAttribute('data-view') === 'emails'); }
function setEmailsCo(co){
  emailsCo = co || ''; try { localStorage.setItem('spi-emails-co', emailsCo); } catch (e){}
  [].forEach.call(document.querySelectorAll('#emailsCoPills .pill'), function(b){ b.setAttribute('aria-pressed', String((b.getAttribute('data-co') || '') === emailsCo)); });
  try { renderEmailDueAlert(); } catch (e){}
  try { renderReminderAlert(); } catch (e){}
  try { renderNoReplyAlert(); } catch (e){}
  try { applyBrand(); } catch (e){}
}
function initEmailsCoBar(){
  var bar = document.getElementById('emailsCoBar'); if (!bar) return;
  if (currentUserCompanyScope){ bar.remove(); return; }
  bar.addEventListener('click', function(e){ var b = e.target.closest('.pill'); if (b) setEmailsCo(b.getAttribute('data-co')); });
  setEmailsCo(emailsCo);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initEmailsCoBar); else initEmailsCoBar();
function latestWeekRows(){
  if (!weeks.length) return [];
  var latest = weeks[weeks.length - 1];
  return DATA.filter(function(d){ return d.week === latest && !isHiddenRow(d) && (!emailsCo || d.company === emailsCo); });
}

/* ---------- ciclo mensal do e-mail original ("primeiro e-mail") ----------
   Cada projeto tem seu "dia-âncora" fixado pelo dia do mês do 1º e-mail
   original já enviado a ele (guardado em pmEmailLogSummary[project].
   firstEmailSent) — ex.: 1º envio dia 5, vence sempre dia 5 dos meses
   seguintes, mesmo que os envios reais aconteçam um pouco antes/depois.
   Usado para (a) liberar "Lembrar PM" nas semanas seguintes sem precisar
   reenviar o e-mail original toda semana, e (b) o card "E-mail original
   pendente". */
function isoDateOnly(d){
  var pad = function(n){ return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function daysInMonth(year, monthIndex0){ return new Date(year, monthIndex0 + 1, 0).getDate(); }
// Data (dentro do mês de refDate, ou do mês anterior, se o dia-âncora ainda
// não chegou neste mês) mais recente com dia == anchorDay que seja <=
// refDate — ajustada pro último dia do mês quando ele for mais curto que o
// dia-âncora (ex.: âncora dia 31 num mês de 30 dias vira dia 30).
function monthlyAnchorOnOrBefore(anchorDay, refDate){
  var y = refDate.getFullYear(), m = refDate.getMonth();
  var day = Math.min(anchorDay, daysInMonth(y, m));
  var candidate = new Date(y, m, day);
  if (candidate > refDate){
    m -= 1;
    if (m < 0){ m = 11; y -= 1; }
    day = Math.min(anchorDay, daysInMonth(y, m));
    candidate = new Date(y, m, day);
  }
  return candidate;
}
// Situação do e-mail original de um projeto: 'never' (nunca enviado),
// 'overdue' (já passou do dia-âncora deste ciclo sem um envio depois dele)
// ou 'ok' (enviado dentro do ciclo atual — "Lembrar PM" pode ser usado).
function projectEmailDueInfo(project){
  var s = pmEmailLogSummary[project];
  if (!s || !s.firstEmailSent) return { status: 'never' };
  var anchorDay = new Date(s.firstEmailSent).getDate();
  var cycleAnchor = monthlyAnchorOnOrBefore(anchorDay, new Date());
  var lastSent = s.lastEmailSent ? new Date(s.lastEmailSent) : null;
  if (!lastSent || lastSent < cycleAnchor) return { status: 'overdue', dueDate: cycleAnchor };
  return { status: 'ok' };
}

function reminderAlertLists(){
  // Separa em duas listas os projetos com e-mail original enviado há 7+ dias
  // e sem lembrete/resposta registrados depois: os que realmente precisam de
  // um "Lembrar PM" (needsReminder) e os que estão de fora dessa cobrança só
  // porque o SPI estava Bom no momento do envio (goodAtSend) — essa segunda
  // lista existe para dar transparência de por que o botão não aparece
  // nesses casos, em vez de simplesmente sumir com o projeto do aviso.
  var now = new Date();
  var dayMs = 24 * 60 * 60 * 1000;
  var seen = {};
  var needsReminder = [];
  var goodAtSend = [];
  latestWeekRows().forEach(function(row){
    if (seen[row.project]) return;
    var summary = pmEmailLogSummary[row.project];
    // Usa o último envio registrado no histórico por projeto (pm_email_log),
    // não o campo da semana atual — esse campo é por lançamento e não
    // "acompanha" o projeto quando a semana avança (ver e-mail mensal
    // abaixo), então sozinho fazia este aviso esquecer projetos com e-mail
    // enviado há mais de uma virada de semana. Cai pro campo antigo só se
    // não houver log nenhum (não deve acontecer daqui pra frente).
    var lastSentIso = (summary && summary.lastEmailSent) || row.email_sent_at;
    if (!lastSentIso) return;
    seen[row.project] = true;
    // Se o e-mail original já venceu o ciclo mensal, o card certo pra isso é
    // "E-mail original pendente" (reenviar o original) — não faz sentido
    // também cobrar "Lembrar PM" de um e-mail que já passou da validade.
    if (projectEmailDueInfo(row.project).status !== 'ok') return;
    // O que importa é o SPI de QUANDO o e-mail foi enviado, não o de hoje (um
    // projeto pode ter saído do "Bom" depois; nesse caso o certo é reenviar o
    // e-mail original no próximo ciclo, não cobrar lembrete deste).
    // lastEmailSentStatus vem congelado em logPmEmailEvent; na ausência dele
    // (log antigo sem essa informação), cai para o SPI atual como aproximação.
    var frozenStatus = summary && summary.lastEmailSentStatus ? summary.lastEmailSentStatus : statusOf(row.spi);
    var sentDate = new Date(lastSentIso);
    if (isNaN(sentDate.getTime())) return;
    var daysSince = Math.floor((now - sentDate) / dayMs);
    if (daysSince < 7) return;
    var lastReminder = summary && summary.lastReminder ? new Date(summary.lastReminder) : null;
    var lastReply = summary && summary.lastReply ? new Date(summary.lastReply) : null;
    if (lastReminder && lastReminder > sentDate) return; // já lembrou depois deste e-mail
    if (lastReply && lastReply > sentDate) return; // já tem resposta depois deste e-mail
    if (noChargeAtSend(frozenStatus, summary ? summary.lastEmailSentSpiValue : null)){
      var frozenSpiValue, frozenRefDate;
      if (summary && typeof summary.lastEmailSentSpiValue === 'number' && summary.lastEmailSentRefDate){
        frozenSpiValue = summary.lastEmailSentSpiValue;
        frozenRefDate = summary.lastEmailSentRefDate;
      } else {
        // log antigo sem spi_value/ref_date gravados — busca no histórico do
        // projeto o lançamento que valia na data em que ESTE e-mail foi
        // enviado (sentDate), em vez do lançamento atual/mais recente.
        var histRow = historicalRowAtOrBefore(row.project, sentDate);
        frozenSpiValue = histRow ? histRow.spi : row.spi;
        frozenRefDate = histRow ? histRow.date : row.date;
      }
      // pm_email_log guarda a data (ref_date), não a semana — acha a semana
      // correspondente procurando o lançamento com essa mesma data.
      var frozenWeek = weekForProjectDate(row.project, frozenRefDate);
      goodAtSend.push({ row: row, daysSince: daysSince, spiValue: frozenSpiValue, refDate: frozenRefDate, week: frozenWeek });
    } else {
      needsReminder.push({ row: row, daysSince: daysSince });
    }
  });
  needsReminder.sort(function(a, b){ return b.daysSince - a.daysSince; });
  goodAtSend.sort(function(a, b){ return b.daysSince - a.daysSince; });
  return { needsReminder: needsReminder, goodAtSend: goodAtSend };
}
// ---- Acessos aos sites das empresas (registro anônimo) ----
// Os sites JKA/Prestige gravam em site_access cada abertura (uma por sessão do
// navegador, para não contar recarregamentos): empresa, aparelho/navegador e um
// id aleatório do navegador (só para contar visitantes diferentes, sem
// identificar a pessoa). O painel admin mostra o resumo e os últimos acessos.
function describeDevice(){
  var ua = navigator.userAgent || '';
  var os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'outro sistema';
  var br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'outro navegador';
  return br + ' no ' + os;
}
async function logSiteAccess(){
  if (!SPI_FORCED_VIEW || !supabaseClient) return;
  try {
    var key = 'spi_access_logged_' + SPI_FORCED_VIEW;
    try { if (sessionStorage.getItem(key)) return; } catch (e){}
    var vid = null;
    try { vid = localStorage.getItem('spi_visitor'); } catch (e){}
    if (!vid){
      vid = Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem('spi_visitor', vid); } catch (e){}
    }
    var r = await supabaseClient.from('site_access').insert({ company: SPI_FORCED_VIEW, visitor: vid.slice(0, 64), device: describeDevice().slice(0, 80) });
    if (!r.error){ try { sessionStorage.setItem(key, '1'); } catch (e){} }
  } catch (e){ /* registro de acesso nunca atrapalha o site */ }
}
async function renderSiteAccess(){
  var card = document.getElementById('accessCard');
  if (!card || !supabaseClient) return;
  var since = new Date(Date.now() - 30 * 86400000).toISOString();
  var r = await supabaseClient.from('site_access').select('company,visitor,device,created_at').gte('created_at', since).order('created_at', { ascending: false }).limit(2000);
  if (r.error){ return; }
  var rows = r.data || [];
  card.hidden = false;
  var week = Date.now() - 7 * 86400000;
  var uniq = function(L){ var o = {}; L.forEach(function(x){ o[x.visitor || x.created_at] = 1; }); return Object.keys(o).length; };
  var add = function(box, text, sub){ var d = document.createElement('div'); d.textContent = text; if (sub){ var s2 = document.createElement('span'); s2.className = 'acc-sub'; s2.textContent = ' · ' + sub; d.appendChild(s2); } box.appendChild(d); };
  var sum = document.getElementById('accessSummary');
  sum.innerHTML = '';
  ['JKA', 'Prestige', 'Geral'].forEach(function(co){
    var all = rows.filter(function(x){ return x.company === co; });
    if (co === 'Geral' && !all.length) return;
    var w = all.filter(function(x){ return new Date(x.created_at).getTime() >= week; });
    add(sum, (co === 'Geral' ? 'Avalon' : co) + ': ' + w.length + ' na semana (' + uniq(w) + (uniq(w) === 1 ? ' navegador' : ' navegadores') + ')',
      all.length ? all.length + ' em 30 dias · último ' + formatAccessDate(all[0].created_at) : 'nenhum em 30 dias');
  });
  var lastW = rows.filter(function(x){ return new Date(x.created_at).getTime() >= week; }).length;
  document.getElementById('accessTitle').textContent = 'Acessos aos sites das empresas: ' + lastW + ' na semana';
  var list = document.getElementById('accessList');
  list.innerHTML = '';
  var last = rows.slice(0, 50);
  document.getElementById('accessListTitle').textContent = 'Últimos acessos (' + last.length + ')';
  if (!last.length){ add(list, 'Nenhum acesso registrado ainda.'); return; }
  last.forEach(function(x){ add(list, x.company + ' — ' + formatAccessDate(x.created_at), x.device || ''); });
}
function formatAccessDate(iso){
  try {
    var d = new Date(iso);
    return d.toLocaleDateString('en-US', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch (e){ return iso || ''; }
}

function renderReminderAlertItems(container, items, showButton, emptyMessage){
  container.innerHTML = '';
  if (!items.length){
    if (emptyMessage){
      var empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = emptyMessage;
      container.appendChild(empty);
    }
    return;
  }
  items.forEach(function(entry){
    var row = entry.row;
    var line = document.createElement('div');
    line.className = 'reminder-alert-item';
    var info = document.createElement('div');
    info.className = 'reminder-alert-info';
    var name = document.createElement('span');
    name.className = 'reminder-alert-project';
    if (!showButton && typeof entry.spiValue === 'number'){
      name.textContent = 'SPI ' + fmtSpi(entry.spiValue) + ' — ' + projectLabel(row);
    } else {
      name.textContent = projectLabel(row);
    }
    info.appendChild(name);
    var days = document.createElement('span');
    days.className = 'reminder-alert-days';
    days.textContent = showButton
      ? ('e-mail enviado há ' + entry.daysSince + ' dias, sem resposta registrada')
      : ('Semana de referência do último envio: ' + (entry.week || '—'));
    info.appendChild(days);
    line.appendChild(info);
    if (showButton){
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ghost small';
      btn.textContent = 'Lembrar PM';
      btn.addEventListener('click', function(){ openRemindConfirm(row); });
      line.appendChild(btn);
    }
    container.appendChild(line);
  });
}
function renderReminderAlert(){
  renderNoReplyAlert(); // card "Sem resposta do PM", também depende do pmEmailLogSummary
  renderEmailDueAlert(); // card independente ("E-mail original pendente"), mas atualizado junto por depender do mesmo pmEmailLogSummary
  var card = document.getElementById('reminderAlertCard');
  var list = document.getElementById('reminderAlertList');
  if (!card || !list) return;
  var lists = reminderAlertLists();
  // Só mostra o que exige ação ("Lembrar PM"). Os projetos com SPI ≥ 1,00 no
  // envio já aparecem na sublista do card "Sem resposta do PM" — não repete aqui.
  card.hidden = false;
  card.classList.toggle('no-action', !lists.needsReminder.length);
  renderReminderAlertItems(list, lists.needsReminder, true, 'Tudo em dia — nenhum projeto precisa de lembrete agora.');
}

/* ---------- aviso "e-mail original pendente" (painel do Wesley) ----------
   Lista, entre os projetos da semana mais recente, quem nunca recebeu o
   e-mail de acompanhamento de SPI (projeto novo ou esquecido) ou já passou
   do dia-âncora do ciclo mensal (ver projectEmailDueInfo) sem um reenvio
   depois dele. Ação aqui é sempre reenviar o e-mail ORIGINAL — diferente do
   card "Lembretes pendentes", que é sobre responder um e-mail já enviado
   dentro do ciclo atual. Só existe na visão admin (index.html). */
function emailDueAlertList(){
  var seen = {};
  var items = [];
  latestWeekRows().forEach(function(row){
    if (seen[row.project]) return;
    seen[row.project] = true;
    var info = projectEmailDueInfo(row.project);
    if (info.status !== 'never' && info.status !== 'overdue') return;
    var due = info.status === 'overdue' ? new Date(info.dueDate) : null;
    items.push({
      row: row,
      reason: info.status,
      dueDate: info.dueDate,
      // ordena o grupo do PM: quem nunca recebeu primeiro, depois o vencido há mais tempo
      daysSince: due ? Math.floor((new Date() - due) / (24 * 60 * 60 * 1000)) : Number.MAX_SAFE_INTEGER,
      pmName: row.pm_name || pmNameForProject(row.project) || '',
      pmEmail: row.pm_email || pmEmailForProject(row.project) || ''
    });
  });
  items.sort(function(a, b){
    if (a.reason !== b.reason) return a.reason === 'never' ? -1 : 1;
    return projectLabel(a.row).localeCompare(projectLabel(b.row));
  });
  return items;
}
function renderEmailDueAlert(){
  var card = document.getElementById('emailDueAlertCard');
  var list = document.getElementById('emailDueAlertList');
  if (!card || !list) return;
  var items = emailDueAlertList();
  card.hidden = !items.length;
  var countEl = document.getElementById('emailDueAlertCount');
  if (countEl) countEl.textContent = items.length ? '(' + items.length + ')' : '';
  list.innerHTML = '';
  // por empresa (JKA, depois Prestige) e, dentro dela, por PM como no card "Sem resposta do PM"
  var companies = [];
  items.forEach(function(e){ if (companies.indexOf(e.row.company) < 0) companies.push(e.row.company); });
  companies.sort(function(a, b){
    var ra = a === 'JKA' ? 0 : (a === 'Prestige' ? 1 : 2), rb = b === 'JKA' ? 0 : (b === 'Prestige' ? 1 : 2);
    return (ra - rb) || String(a).localeCompare(String(b));
  });
  companies.forEach(function(company){
   var ofCompany = items.filter(function(e){ return e.row.company === company; });
   var companyHead = document.createElement('div');
   companyHead.className = 'email-due-company';
   companyHead.textContent = company + ' — ' + ofCompany.length + (ofCompany.length === 1 ? ' projeto' : ' projetos');
   list.appendChild(companyHead);
   groupNoReplyByPm(ofCompany).forEach(function(g){
    var box = document.createElement('div');
    box.className = 'noreply-group';
    var head = document.createElement('div');
    head.className = 'noreply-group-head';
    var title = document.createElement('span');
    title.className = 'noreply-group-title';
    title.textContent = g.pmName + ' · ' + g.company + ' — ' + g.items.length + (g.items.length === 1 ? ' projeto' : ' projetos');
    head.appendChild(title);
    box.appendChild(head);
    g.items.forEach(function(entry){
      var row = entry.row;
      var line = document.createElement('div');
      line.className = 'reminder-alert-item';
      var info = document.createElement('div');
      info.className = 'reminder-alert-info';
      var name = document.createElement('span');
      name.className = 'reminder-alert-project';
      name.textContent = projectLabel(row);
      info.appendChild(name);
      var sub = document.createElement('span');
      sub.className = 'reminder-alert-days';
      sub.textContent = entry.reason === 'never'
        ? 'Nunca recebeu o e-mail de acompanhamento de SPI'
        : ('E-mail mensal venceu em ' + fmtDateMDY(isoDateOnly(entry.dueDate)));
      info.appendChild(sub);
      line.appendChild(info);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ghost small';
      btn.textContent = 'Enviar e-mail ao PM';
      btn.addEventListener('click', function(){ openEmailConfirm(row); });
      line.appendChild(btn);
      box.appendChild(line);
    });
    list.appendChild(box);
   });
  });
}

/* ---------- card "Sem resposta do PM" (painel do Wesley) ----------
   Lista, entre os projetos da semana mais recente (sem excluídos/encerrados),
   os que têm e-mail original de SPI enviado mas nenhuma resposta do PM
   registrada no histórico DEPOIS desse último envio — independente de já ter
   passado 1 semana ou de já ter mandado lembrete (diferente do card
   "Lembretes pendentes", que só mostra o que precisa de ação agora).
   Agrupado por PM (pelo e-mail do PM, para não misturar PMs de mesmo nome em
   empresas diferentes), com botão para copiar a mensagem informal de cobrança
   só com os projetos que realmente precisam de resposta. Projetos que saíram
   com SPI Bom no envio ficam numa lista separada, recolhida. */
function noReplyAlertLists(){
  var now = new Date();
  var dayMs = 24 * 60 * 60 * 1000;
  var seen = {};
  var needsReply = [];
  var goodAtSend = [];
  var answered = [];
  latestWeekRows().forEach(function(row){
    if (seen[row.project]) return;
    seen[row.project] = true;
    var s = pmEmailLogSummary[row.project];
    if (!s || !s.lastEmailSent) return;
    var sentDate = new Date(s.lastEmailSent);
    if (isNaN(sentDate.getTime())) return;
    // E-mail mensal vencido: o projeto já está no card "E-mail original
    // pendente" (a ação é reenviar o original) — fica só lá, tenha resposta
    // do PM ou não, para não aparecer em dois cards ao mesmo tempo.
    if (projectEmailDueInfo(row.project).status !== 'ok') return;
    var lastReply = s.lastReply ? new Date(s.lastReply) : null;
    if (lastReply && lastReply >= sentDate){
      // já respondeu depois do último envio — vai para a sublista "Respondidos".
      {
        answered.push({
          row: row,
          sentIso: isoDateOnly(sentDate),
          replyIso: isoDateOnly(lastReply),
          daysSince: Math.floor((now - sentDate) / dayMs),
          pmName: row.pm_name || pmNameForProject(row.project) || '',
          pmEmail: row.pm_email || pmEmailForProject(row.project) || ''
        });
      }
      return;
    }
    var frozenStatus = s.lastEmailSentStatus;
    var frozenSpi = s.lastEmailSentSpiValue;
    if (!frozenStatus){
      var hist = historicalRowAtOrBefore(row.project, sentDate);
      frozenSpi = hist ? hist.spi : row.spi;
      frozenStatus = statusOf(frozenSpi);
    }
    var lastReminder = s.lastReminder ? new Date(s.lastReminder) : null;
    var entry = {
      row: row,
      status: frozenStatus,
      sentIso: isoDateOnly(sentDate),
      reminderIso: (lastReminder && lastReminder > sentDate) ? isoDateOnly(lastReminder) : null,
      daysSince: Math.floor((now - sentDate) / dayMs),
      pmName: row.pm_name || pmNameForProject(row.project) || '',
      pmEmail: row.pm_email || pmEmailForProject(row.project) || ''
    };
    if (noChargeAtSend(frozenStatus, frozenSpi)) goodAtSend.push(entry); else needsReply.push(entry);
  });
  return { needsReply: needsReply, goodAtSend: goodAtSend, answered: answered };
}
function groupNoReplyByPm(entries){
  var groups = {};
  var order = [];
  entries.forEach(function(e){
    var key = (e.pmEmail || e.pmName || '(sem PM cadastrado)').toLowerCase();
    if (!groups[key]){
      groups[key] = { pmName: e.pmName || '(sem PM cadastrado)', company: e.row.company, items: [] };
      order.push(key);
    }
    groups[key].items.push(e);
  });
  var list = order.map(function(k){ return groups[k]; });
  list.forEach(function(g){
    g.items.sort(function(a, b){ return b.daysSince - a.daysSince; });
    // mesmo PM pode ter o nome digitado diferente em projetos diferentes
    // (ex.: "Wallce"/"Wallace") — usa o nome que mais aparece no grupo.
    var count = {};
    g.items.forEach(function(e){ if (e.pmName) count[e.pmName] = (count[e.pmName] || 0) + 1; });
    var best = Object.keys(count).sort(function(a, b){ return (count[b] - count[a]) || (b.length - a.length); })[0];
    if (best) g.pmName = best;
  });
  list.sort(function(a, b){
    var da = a.items[0].daysSince, db = b.items[0].daysSince;
    if (db !== da) return db - da;
    return a.pmName.localeCompare(b.pmName);
  });
  return list;
}
function noReplyChatMessage(group){
  var first = (group.pmName || '').split(' ')[0];
  var lines = [
    'Fala ' + first + ', bom dia!',
    'blz?',
    'Consegue da uma olhada fazendo favor nos e-mails que enviei do SPI dos projetos e me da um retorno?',
    'vlw!!',
    ''
  ];
  group.items.forEach(function(e){ lines.push('- ' + e.row.project); });
  return lines.join('\n');
}
function renderNoReplyGroups(container, groups, actionable){
  container.innerHTML = '';
  groups.forEach(function(g){
    var box = document.createElement('div');
    box.className = 'noreply-group';
    var head = document.createElement('div');
    head.className = 'noreply-group-head';
    var title = document.createElement('span');
    title.className = 'noreply-group-title';
    title.textContent = g.pmName + ' · ' + g.company + ' — ' + g.items.length + (g.items.length === 1 ? ' projeto' : ' projetos');
    head.appendChild(title);
    if (actionable){
      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn ghost small';
      copyBtn.textContent = 'Copiar cobrança';
      copyBtn.title = 'Copia a mensagem de cobrança (chat) para este PM com os projetos abaixo';
      copyBtn.addEventListener('click', function(){
        copyTextToClipboard(noReplyChatMessage(g)).then(function(ok){
          showToast(ok ? ('Mensagem para ' + g.pmName + ' copiada — é só colar no chat.') : 'Não foi possível copiar a mensagem neste navegador.', ok ? undefined : 'warn');
        });
      });
      head.appendChild(copyBtn);
    }
    box.appendChild(head);
    g.items.forEach(function(e){
      var line = document.createElement('div');
      line.className = 'reminder-alert-item';
      var info = document.createElement('div');
      info.className = 'reminder-alert-info';
      var name = document.createElement('span');
      name.className = 'reminder-alert-project';
      name.textContent = projectLabel(e.row);
      info.appendChild(name);
      var sub = document.createElement('span');
      sub.className = 'reminder-alert-days';
      if (e.replyIso){
        sub.textContent = 'E-mail enviado em ' + fmtDateMDY(e.sentIso) + ' · respondido em ' + fmtDateMDY(e.replyIso);
      } else {
        var statusTxt = e.status === 'crit' ? 'Crítico' : (e.status === 'warn' ? 'Atenção' : 'Bom');
        sub.textContent = 'E-mail enviado em ' + fmtDateMDY(e.sentIso) + ' (há ' + e.daysSince + (e.daysSince === 1 ? ' dia' : ' dias') + ')'
          + ' · SPI ' + statusTxt + ' no envio'
          + ' · ' + (e.reminderIso ? ('lembrete em ' + fmtDateMDY(e.reminderIso)) : 'sem lembrete');
      }
      info.appendChild(sub);
      line.appendChild(info);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ghost small';
      btn.textContent = 'Histórico de e-mails';
      btn.title = 'Abrir o histórico para colar a resposta do PM';
      btn.addEventListener('click', function(){ openEmailHistory(e.row); });
      line.appendChild(btn);
      box.appendChild(line);
    });
    container.appendChild(box);
  });
}
function renderNoReplyAlert(){
  var card = document.getElementById('noReplyAlertCard');
  var list = document.getElementById('noReplyAlertList');
  var titleEl = document.getElementById('noReplyAlertTitle');
  var goodSection = document.getElementById('noReplyAlertGoodSection');
  var goodList = document.getElementById('noReplyAlertGoodList');
  var goodTitle = document.getElementById('noReplyAlertGoodTitle');
  if (!card || !list) return;
  var answeredSection = document.getElementById('noReplyAlertAnsweredSection');
  var answeredList = document.getElementById('noReplyAlertAnsweredList');
  var answeredTitle = document.getElementById('noReplyAlertAnsweredTitle');
  var lists = noReplyAlertLists();
  var total = lists.needsReply.length + lists.goodAtSend.length + lists.answered.length;
  card.hidden = !total;
  if (!total){ list.innerHTML = ''; if (goodList) goodList.innerHTML = ''; if (answeredList) answeredList.innerHTML = ''; return; }
  if (answeredSection && answeredList){
    answeredSection.hidden = !lists.answered.length;
    if (answeredTitle){
      var a = lists.answered.length;
      answeredTitle.textContent = a + (a === 1 ? ' projeto respondido' : ' projetos respondidos') + ' após o último e-mail';
    }
    renderNoReplyGroups(answeredList, groupNoReplyByPm(lists.answered), false);
  }
  if (titleEl){
    var n = lists.needsReply.length;
    titleEl.textContent = 'Sem resposta do PM — ' + n + (n === 1 ? ' projeto' : ' projetos');
  }
  if (!lists.needsReply.length){
    list.innerHTML = '<div class="history-empty">Nenhum projeto com SPI em Atenção/Crítico aguardando resposta.</div>';
  } else {
    renderNoReplyGroups(list, groupNoReplyByPm(lists.needsReply), true);
  }
  if (goodSection && goodList){
    goodSection.hidden = !lists.goodAtSend.length;
    if (goodTitle){
      var g = lists.goodAtSend.length;
      goodTitle.textContent = g + (g === 1 ? ' projeto sem resposta' : ' projetos sem resposta') + ', mas com SPI ≥ 1,00 no envio';
    }
    renderNoReplyGroups(goodList, groupNoReplyByPm(lists.goodAtSend), false);
  }
}

async function refreshEmailHistory(){
  if (!emailHistoryProject) return;
  var project = emailHistoryProject;
  var entries = await fetchPmEmailHistory(project);
  entries = mergeSyntheticEmailSentEntry(entries, emailHistoryRow || {});
  if (emailHistoryProject === project) renderEmailHistoryList(entries);
  // uma resposta salva/editada/excluída pode tirar (ou não) este projeto do
  // aviso de "lembretes pendentes" no topo do painel — atualiza também.
  refreshPmEmailLogSummary().then(renderReminderAlert);
}
function cancelEditPmReply(){
  emailHistoryEditingId = null;
  var replyEl = document.getElementById('emailHistoryReply');
  if (replyEl) replyEl.value = '';
  var dateEl = document.getElementById('emailHistoryReplyDate');
  if (dateEl) dateEl.value = nowAsDateValue();
  var saveBtn = document.getElementById('btnSavePmReply');
  if (saveBtn) saveBtn.textContent = 'Salvar resposta';
  var cancelBtn = document.getElementById('emailHistoryCancelEdit');
  if (cancelBtn) cancelBtn.hidden = true;
}
function startEditPmReply(ev){
  var replyEl = document.getElementById('emailHistoryReply');
  if (replyEl) replyEl.value = ev.note || '';
  var dateEl = document.getElementById('emailHistoryReplyDate');
  if (dateEl) dateEl.value = dateValueFromIso(ev.created_at) || nowAsDateValue();
  emailHistoryEditingId = ev.id;
  var saveBtn = document.getElementById('btnSavePmReply');
  if (saveBtn) saveBtn.textContent = 'Atualizar resposta';
  var cancelBtn = document.getElementById('emailHistoryCancelEdit');
  if (cancelBtn) cancelBtn.hidden = false;
  if (replyEl) replyEl.focus();
}
async function deletePmReply(id){
  if (!supabaseClient || id == null) return;
  if (!window.confirm('Excluir esta resposta do histórico? Essa ação não pode ser desfeita.')) return;
  try {
    var delRes = await supabaseClient.from('pm_email_log').delete().eq('id', id);
    if (delRes.error) throw delRes.error;
    if (emailHistoryEditingId === id) cancelEditPmReply();
    await refreshEmailHistory();
    showToast('Resposta removida do histórico.', '');
  } catch (err) {
    showToast('Não foi possível excluir esse registro.', 'error');
  }
}
async function openEmailHistory(row){
  emailHistoryProject = row.project;
  emailHistoryCompany = row.company;
  emailHistoryRow = row;
  cancelEditPmReply();
  var titleEl = document.getElementById('emailHistoryProject');
  if (titleEl) titleEl.textContent = projectLabel(row);
  var list = document.getElementById('emailHistoryList');
  if (list) list.innerHTML = '<div class="history-empty">Carregando…</div>';
  var overlay = document.getElementById('emailHistoryOverlay');
  if (overlay) overlay.hidden = false;
  await refreshEmailHistory();
}
function closeEmailHistory(){
  var overlay = document.getElementById('emailHistoryOverlay');
  if (overlay) overlay.hidden = true;
  cancelEditPmReply();
  emailHistoryProject = null;
  emailHistoryCompany = null;
  emailHistoryRow = null;
}
function initEmailHistoryModal(){
  var overlay = document.getElementById('emailHistoryOverlay');
  if (!overlay) return;
  var closeBtn = document.getElementById('emailHistoryClose');
  if (closeBtn) closeBtn.addEventListener('click', closeEmailHistory);
  var closeBtn2 = document.getElementById('emailHistoryCloseBtn');
  if (closeBtn2) closeBtn2.addEventListener('click', closeEmailHistory);
  var cancelEditBtn = document.getElementById('emailHistoryCancelEdit');
  if (cancelEditBtn) cancelEditBtn.addEventListener('click', cancelEditPmReply);
  var saveBtn = document.getElementById('btnSavePmReply');
  if (saveBtn) saveBtn.addEventListener('click', async function(){
    var replyEl = document.getElementById('emailHistoryReply');
    var text = replyEl ? replyEl.value.trim() : '';
    if (!emailHistoryProject) return;
    if (!text){
      showToast('Escreva o texto da resposta antes de salvar.', 'warn');
      return;
    }
    var project = emailHistoryProject, company = emailHistoryCompany;
    var dateEl = document.getElementById('emailHistoryReplyDate');
    var createdAt = null;
    if (dateEl && dateEl.value){
      // meio-dia local evita o evento "pular" de dia ao converter para UTC
      var parsedDate = new Date(dateEl.value + 'T12:00:00');
      if (!isNaN(parsedDate.getTime())) createdAt = parsedDate.toISOString();
    }
    var editingId = emailHistoryEditingId;
    saveBtn.disabled = true;
    if (editingId != null){
      var ok = await updatePmEmailEvent(editingId, text, createdAt);
      if (ok) showToast('Resposta do PM atualizada.', '');
    } else {
      await logPmEmailEvent(company, project, 'pm_reply', text, createdAt);
      showToast('Resposta do PM registrada no histórico.', '');
    }
    cancelEditPmReply();
    await refreshEmailHistory();
    saveBtn.disabled = false;
  });
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closeEmailHistory(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closeEmailHistory(); });
}

function weekLabelFromInputValue(v){
  var m = /^(\d{4})-W(\d{2})$/.exec(v || '');
  if (!m) return null;
  return m[1] + '-' + m[2];
}
function inputValueFromWeekLabel(label){
  if (!label) return '';
  var parts = label.split('-');
  return parts[0] + '-W' + parts[1];
}
function fmtDateMDY(iso){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return iso || '';
  return m[2] + '/' + m[3] + '/' + m[1];
}
function dateFromWeekLabel(label){
  var m = /^(\d{4})-(\d{2})$/.exec(label || '');
  if (!m) return '';
  var year = +m[1], week = +m[2];
  var jan4 = new Date(Date.UTC(year, 0, 4));
  var jan4Day = (jan4.getUTCDay() + 6) % 7;
  var monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - jan4Day + (week - 1) * 7);
  var saturday = new Date(monday);
  saturday.setUTCDate(monday.getUTCDate() + 5);
  return saturday.toISOString().slice(0, 10);
}
function mondayOfWeekLabel(label){
  var m = /^(\d{4})-(\d{2})$/.exec(label || '');
  if (!m) return null;
  var year = +m[1], week = +m[2];
  var jan4 = new Date(Date.UTC(year, 0, 4));
  var jan4Day = (jan4.getUTCDay() + 6) % 7;
  var monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - jan4Day + (week - 1) * 7);
  return monday;
}
function weekLabelFromMonday(mondayDate){
  var year = mondayDate.getUTCFullYear();
  var candidates = [year + 1, year, year - 1];
  for (var i = 0; i < candidates.length; i++){
    var y = candidates[i];
    var m1 = mondayOfWeekLabel(y + '-01');
    var diffWeeks = Math.round((mondayDate - m1) / (7 * 24 * 3600 * 1000));
    if (diffWeeks >= 0 && diffWeeks <= 53) return y + '-' + pad2(diffWeeks + 1);
  }
  return year + '-01';
}
function nextWeekLabel(label){
  var monday = mondayOfWeekLabel(label);
  if (!monday) return null;
  var nextMonday = new Date(monday);
  nextMonday.setUTCDate(monday.getUTCDate() + 7);
  return weekLabelFromMonday(nextMonday);
}
// faixas de % concluído: calculadas sempre pelo % (o limite superior pertence à faixa: 90% fica em 45-90%, 95% em 90-95%)
var PCT_BANDS = ['0-45%', '45-90%', '90-95%', '95-100%'];
function bandOf(pct){ return pct <= 0.45 ? PCT_BANDS[0] : (pct <= 0.90 ? PCT_BANDS[1] : (pct <= 0.95 ? PCT_BANDS[2] : PCT_BANDS[3])); }
// coluna "band" do banco: continua no formato antigo de 3 faixas; nem o site nem o conector (spi-mcp) leem esse valor, os dois calculam pelo %
function dbBandOf(pct){ return pct <= 0.45 ? '0-45%' : (pct <= 0.90 ? '45-90%' : '90%+'); }
function projectLabel(d){ return d.id ? (d.id + ' — ' + d.project) : d.project; }
function newRowKey(){
  return (window.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : ('row' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
}

/* ---------- weekly rollover ("Avançar semana") ---------- */
// clique no botão só valida e pergunta, informando o número da próxima
// semana; a cópia de fato só acontece se a pessoa confirmar.
function advanceWeek(){
  if (!state.week) return;
  var rows = DATA.filter(function(d){ return d.week === state.week && !isHiddenRow(d); });
  if (!rows.length){ showToast('Não há projetos na semana atual para avançar.', 'warn'); return; }
  var nextLabel = nextWeekLabel(state.week);
  if (!nextLabel){ showToast('Não foi possível calcular a próxima semana.', 'error'); return; }
  openAdvanceConfirm(nextLabel, rows.length);
}
async function performAdvanceWeek(){
  var btn = document.getElementById('btnAdvanceWeek');
  if (!state.week) return;
  var rows = DATA.filter(function(d){ return d.week === state.week && !isHiddenRow(d); });
  if (!rows.length) return;
  var nextLabel = nextWeekLabel(state.week);
  if (!nextLabel) return;
  var nextDate = dateFromWeekLabel(nextLabel);
  var existingNext = new Set(DATA.filter(function(d){ return d.week === nextLabel; })
    .map(function(d){ return d.company + '||' + d.project; }));

  var added = [];
  rows.forEach(function(d){
    var key = d.company + '||' + d.project;
    if (existingNext.has(key)) return;
    var row = {
      rowKey: newRowKey(), id: d.id, company: d.company, project: d.project, scope: d.scope,
      cr: 0, baseline_duration: d.baseline_duration, finish_variance: d.finish_variance,
      schedule_duration: d.schedule_duration, spi: d.spi,
      week: nextLabel, date: nextDate,
      pct_complete: d.pct_complete, band: d.band
    };
    if (d.pm_email) row.pm_email = d.pm_email;
    if (d.pm_name) row.pm_name = d.pm_name;
    added.push(row);
  });

  if (!added.length){
    state.week = nextLabel;
    recomputeDerivedLists();
    refreshFilterUI();
    render();
    showToast('A semana ' + nextLabel + ' já tinha todos esses projetos lançados.', '');
    return;
  }

  if (btn) btn.disabled = true;
  var ok = await persistData(DATA.concat(added));
  if (btn) btn.disabled = false;
  if (!ok) return;

  state.week = nextLabel;
  recomputeDerivedLists();
  refreshFilterUI();
  render();
  showToast(added.length + ' projeto(s) copiados para a semana ' + nextLabel + '. Ajuste % concluído, variação de prazo e solicitações de mudança em cada um.', '');
}

function openAdvanceConfirm(nextLabel, count){
  var textEl = document.getElementById('advanceConfirmText');
  if (textEl) textEl.textContent = 'Isso copia ' + count + ' projeto(s) da semana ' + state.week + ' para a semana ' + nextLabel + '. Deseja avançar para a semana ' + nextLabel + '?';
  var overlay = document.getElementById('advanceConfirmOverlay');
  if (overlay) overlay.hidden = false;
}
function closeAdvanceConfirm(){
  var overlay = document.getElementById('advanceConfirmOverlay');
  if (overlay) overlay.hidden = true;
}
function initAdvanceConfirm(){
  var overlay = document.getElementById('advanceConfirmOverlay');
  if (!overlay) return;
  var noBtn = document.getElementById('advanceConfirmNo');
  var yesBtn = document.getElementById('advanceConfirmYes');
  if (noBtn) noBtn.addEventListener('click', closeAdvanceConfirm);
  if (yesBtn) yesBtn.addEventListener('click', function(){
    closeAdvanceConfirm();
    performAdvanceWeek();
  });
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closeAdvanceConfirm(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closeAdvanceConfirm(); });
}

/* ---------- excluir todos os lançamentos de uma semana (ex: semana incluída por engano) ---------- */
function btnDeleteWeekClick(){
  if (!state.week) return;
  var rows = DATA.filter(function(d){ return d.week === state.week && !isHiddenRow(d); });
  if (!rows.length){ showToast('Não há lançamentos nesta semana para excluir.', 'warn'); return; }
  openDeleteWeekConfirm(state.week, rows.length);
}
async function deleteWeek(weekLabel){
  var rows = DATA.filter(function(d){ return d.week === weekLabel && !isHiddenRow(d); });
  if (!rows.length) return;
  var btn = document.getElementById('btnDeleteWeek');
  if (btn) btn.disabled = true;
  var newData = DATA.filter(function(d){ return d.week !== weekLabel; });
  var ok = await persistData(newData);
  if (btn) btn.disabled = false;
  if (!ok) return;

  recomputeDerivedLists();
  refreshFilterUI();
  render();
  showToast(rows.length + ' lançamento(s) da semana ' + weekLabel + ' excluído(s).', '');
}
function openDeleteWeekConfirm(weekLabel, count){
  var textEl = document.getElementById('deleteWeekConfirmText');
  if (textEl) textEl.textContent = 'Isso apaga permanentemente ' + count + ' lançamento(s) da semana ' + weekLabel + '. Essa ação não pode ser desfeita — use isso quando a semana foi incluída por engano.';
  var overlay = document.getElementById('deleteWeekConfirmOverlay');
  if (overlay) overlay.hidden = false;
}
function closeDeleteWeekConfirm(){
  var overlay = document.getElementById('deleteWeekConfirmOverlay');
  if (overlay) overlay.hidden = true;
}
function initDeleteWeekConfirm(){
  var overlay = document.getElementById('deleteWeekConfirmOverlay');
  if (!overlay) return;
  var noBtn = document.getElementById('deleteWeekConfirmNo');
  var yesBtn = document.getElementById('deleteWeekConfirmYes');
  if (noBtn) noBtn.addEventListener('click', closeDeleteWeekConfirm);
  if (yesBtn) yesBtn.addEventListener('click', function(){
    var w = state.week;
    closeDeleteWeekConfirm();
    if (w) deleteWeek(w);
  });
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closeDeleteWeekConfirm(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closeDeleteWeekConfirm(); });
}

/* ---------- publicar semana (corte de visibilidade para JKA/Prestige) ----------
   Enquanto a semana selecionada ainda não foi publicada, ela só aparece no
   painel do admin — os sites somente leitura continuam presos à última
   semana publicada (ver publishedWeek e o filtro em boot()). Este botão só
   existe/é visível no painel do admin (index.html). */
function updatePublishWeekUI(){
  var label = document.getElementById('publishedWeekLabel');
  if (label) label.textContent = publishedWeek ? publishedWeek : 'nenhuma ainda';
  var btn = document.getElementById('btnPublishWeek');
  // Desabilitado também para qualquer semana ANTERIOR à já publicada (não só
  // a igual) — uma semana mais antiga selecionada só pra consulta já está
  // coberta pela publicação atual, então não faz sentido oferecer o botão.
  if (btn) btn.disabled = !state.week || (!!publishedWeek && state.week <= publishedWeek);
}
function btnPublishWeekClick(){
  if (!state.week) return;
  if (publishedWeek && state.week <= publishedWeek){
    showToast('A semana ' + state.week + ' já está publicada para JKA/Prestige.', '');
    return;
  }
  var rows = DATA.filter(function(d){ return d.week === state.week; });
  openPublishWeekConfirm(state.week, rows.length);
}
async function performPublishWeek(weekLabel){
  var btn = document.getElementById('btnPublishWeek');
  if (btn) btn.disabled = true;
  var ok = await publishWeek(weekLabel);
  if (btn) btn.disabled = false;
  if (!ok) return;
  updatePublishWeekUI();
  showToast('Semana ' + weekLabel + ' publicada — já visível para JKA/Prestige.', '');
}
function openPublishWeekConfirm(weekLabel, count){
  var textEl = document.getElementById('publishWeekConfirmText');
  if (textEl){
    textEl.textContent = 'Isso libera a semana ' + weekLabel + ' (' + count + ' lançamento(s)) para os sites da JKA e da Prestige — até agora eles só veem até a semana ' +
      (publishedWeek || 'nenhuma') + '. Use isso só quando terminar de lançar/conferir todos os projetos dessa semana. Deseja publicar a semana ' + weekLabel + '?';
  }
  var overlay = document.getElementById('publishWeekConfirmOverlay');
  if (overlay) overlay.hidden = false;
}
function closePublishWeekConfirm(){
  var overlay = document.getElementById('publishWeekConfirmOverlay');
  if (overlay) overlay.hidden = true;
}
function initPublishWeekConfirm(){
  var overlay = document.getElementById('publishWeekConfirmOverlay');
  if (!overlay) return;
  var noBtn = document.getElementById('publishWeekConfirmNo');
  var yesBtn = document.getElementById('publishWeekConfirmYes');
  if (noBtn) noBtn.addEventListener('click', closePublishWeekConfirm);
  if (yesBtn) yesBtn.addEventListener('click', function(){
    var w = state.week;
    closePublishWeekConfirm();
    if (w) performPublishWeek(w);
  });
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closePublishWeekConfirm(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closePublishWeekConfirm(); });
}

/* ---------- persistence (Supabase) ----------
   O banco de dados no Supabase é o registro dos dados: os lançamentos ficam
   na tabela spi_records, e os projetos excluídos + a senha alterada ficam
   numa linha única da tabela app_state (id = 'global'). Qualquer alteração
   passa por persistState(), que grava as duas tabelas. */
function showToast(message, kind){
  var stack = document.getElementById('toastStack');
  if (!stack) return;
  var t = document.createElement('div');
  t.className = 'toast' + (kind ? ' ' + kind : '');
  var dot = document.createElement('span'); dot.className = 't-dot';
  var span = document.createElement('span'); span.textContent = message;
  t.appendChild(dot); t.appendChild(span);
  stack.appendChild(t);
  setTimeout(function(){ t.remove(); }, 4200);
}

// ---------- Supabase: cliente e camada de dados ----------
// Configurado em config.js (SUPABASE_URL / SUPABASE_ANON_KEY). Sem essas
// chaves preenchidas, o painel funciona só nesta visualização (nada é salvo).
var supabaseClient = (function(){
  try {
    if (window.SUPABASE_URL && window.SUPABASE_ANON_KEY &&
        window.SUPABASE_URL.indexOf('COLE_AQUI') === -1 &&
        window.SUPABASE_ANON_KEY.indexOf('COLE_AQUI') === -1 &&
        window.supabase && typeof window.supabase.createClient === 'function'){
      return window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
    }
  } catch (e) { /* segue sem Supabase configurado */ }
  return null;
})();

// Lê "?empresa=JKA" / "?empresa=Prestige" da URL — mantido como reforço,
// já que cada site (jka.html/prestige.html) fixa SPI_FORCED_VIEW direto.
function getViewParam(){
  try {
    var params = new URLSearchParams(window.location.search);
    return params.get('empresa');
  } catch (e) {
    return null;
  }
}

function recordToRow(d){
  return {
    row_key: d.rowKey, id: d.id, company: d.company, project: d.project, scope: d.scope,
    cr: d.cr, baseline_duration: d.baseline_duration, finish_variance: d.finish_variance,
    schedule_duration: d.schedule_duration, spi: d.spi, week: d.week, date: d.date,
    pct_complete: d.pct_complete, band: dbBandOf(d.pct_complete),
    // pm_email/pm_name/email_sent_at precisam ser preservados aqui — sem
    // isso, todo save() (persistState apaga e reinsere a tabela inteira)
    // perdia esses campos.
    pm_email: d.pm_email || null, pm_name: d.pm_name || null,
    email_sent_at: d.email_sent_at || null,
    awaiting_review: !!d.awaiting_review,
    awaiting_note: d.awaiting_review && d.awaiting_note ? d.awaiting_note : null
  };
}
function rowToRecord(r){
  return {
    rowKey: r.row_key, id: r.id, company: r.company, project: r.project, scope: r.scope,
    cr: r.cr, baseline_duration: r.baseline_duration, finish_variance: r.finish_variance,
    schedule_duration: r.schedule_duration, spi: r.spi, week: r.week, date: r.date,
    pct_complete: r.pct_complete, band: bandOf(r.pct_complete),
    pm_email: r.pm_email || null, pm_name: r.pm_name || null,
    email_sent_at: r.email_sent_at || null,
    awaiting_review: !!r.awaiting_review,
    awaiting_note: r.awaiting_note || null
  };
}

// Ponto único de gravação: todo lançamento adicionado/editado/excluído, toda
// exclusão de projeto passam por aqui. Substitui a
// tabela spi_records inteira pelo estado atual em memória (mesma lógica do
// painel original, só que gravando no Supabase em vez de republicar o
// próprio HTML) e atualiza a linha única de app_state.
// Com mais de um administrador, uma aba aberta antes do salvamento do outro
// regravaria a tabela inteira com dados antigos. dbStamp guarda o updated_at
// de app_state de quando esta aba carregou; se mudou no banco, não grava.
var dbStamp = null;
var persistQueue = Promise.resolve();
function persistState(){
  var run = persistQueue.then(persistStateNow);
  persistQueue = run.catch(function(){});
  return run;
}
async function persistStateNow(){
  if (!supabaseClient){
    showToast('Supabase não configurado (config.js) — alteração aplicada só nesta visualização.', 'warn');
    return true;
  }
  if (!spiDataComplete){
    showToast('Gravação bloqueada: os lançamentos não foram carregados por completo. Recarregue a página (Ctrl+F5) antes de salvar.', 'error');
    return false;
  }
  try {
    // trava de segurança: nunca regrava a tabela com bem menos lançamentos do que existem no banco
    // (ex.: aba aberta com dados não carregados / vazios) — evita apagar o histórico inteiro
    var cntRes = await supabaseClient.from('spi_records').select('row_key', { count: 'exact', head: true });
    if (cntRes.error) throw cntRes.error;
    var dbCount = cntRes.count || 0, newCount = pruneEndedRows(DATA).length;
    if (dbCount > 0 && (newCount === 0 || newCount < dbCount * 0.8)){
      showToast('Gravação bloqueada: o painel tem ' + newCount + ' lançamento(s) carregados e o banco tem ' + dbCount + '. Recarregue a página (Ctrl+F5) antes de salvar.', 'error');
      return false;
    }
    var lockRes = await supabaseClient.from('app_state').update({ updated_at: new Date().toISOString() })
      .eq('id', 'global').eq('updated_at', dbStamp).select('updated_at');
    if (lockRes.error) throw lockRes.error;
    if (!lockRes.data || !lockRes.data.length){
      showToast('Não salvo: o painel foi atualizado em outra aba ou por outro usuário. Recarregue a página (Ctrl+F5) e refaça esta alteração.', 'error');
      return false;
    }
    dbStamp = lockRes.data[0].updated_at;
    var delRes = await supabaseClient.from('spi_records').delete().not('row_key', 'is', null);
    if (delRes.error) throw delRes.error;
    DATA = pruneEndedRows(DATA);
    var rows = DATA.map(recordToRow);
    for (var i = 0; i < rows.length; i += 500){
      var insRes = await supabaseClient.from('spi_records').insert(rows.slice(i, i + 500));
      if (insRes.error) throw insRes.error;
    }
    var stateRes = await supabaseClient.from('app_state').update({
      excluded_projects: Array.from(excludedProjects),
      ended_projects: endedProjects,
      updated_at: new Date().toISOString()
    }).eq('id', 'global').select('updated_at');
    if (stateRes.error) throw stateRes.error;
    if (stateRes.data && stateRes.data.length) dbStamp = stateRes.data[0].updated_at;
    return true;
  } catch (err) {
    showToast('Não foi possível salvar no Supabase agora. Tente novamente em instantes.', 'error');
    return false;
  }
}

// Grava o corte de publicação (até qual semana os sites JKA/Prestige podem
// ver) — separado de persistState() porque isso é uma decisão do admin, não
// algo derivado do DATA em memória, e não deve rodar (nem falhar) sempre que
// qualquer lançamento é salvo.
async function publishWeek(weekLabel){
  if (!supabaseClient){
    publishedWeek = weekLabel;
    showToast('Supabase não configurado (config.js) — "semana publicada" vale só nesta visualização.', 'warn');
    return true;
  }
  try {
    var res = await supabaseClient.from('app_state').update({
      published_week: weekLabel // sem mexer em updated_at: ele marca só a gravação dos lançamentos (ver dbStamp)
    }).eq('id', 'global');
    if (res.error) throw res.error;
    publishedWeek = weekLabel;
    return true;
  } catch (err) {
    showToast('Não foi possível publicar a semana agora. Tente novamente em instantes.', 'error');
    return false;
  }
}

// O Supabase devolve no máximo 1000 linhas por consulta: lê spi_records em páginas
// e confere o total com o banco antes de aceitar os dados.
var spiDataComplete = false; // só true quando todos os lançamentos do banco foram carregados
async function fetchAllSpiRecords(){
  var all = [], total = null;
  do {
    var res = await supabaseClient.from('spi_records').select('*', { count: 'exact' })
      .order('date', { ascending: true }).order('row_key', { ascending: true })
      .range(all.length, all.length + 999);
    if (res.error) throw res.error;
    total = res.count;
    var page = res.data || [];
    all = all.concat(page);
  } while (page.length && all.length < total);
  if (total === null || all.length !== total) throw new Error('Carga incompleta de spi_records: ' + all.length + ' de ' + total);
  return all;
}
async function loadData(){
  if (!supabaseClient){ DATA = []; return; }
  spiDataComplete = false;
  try {
    var stampRes = await supabaseClient.from('app_state').select('updated_at').eq('id', 'global').maybeSingle();
    if (stampRes.error || !stampRes.data) throw (stampRes.error || new Error('app_state sem registro'));
    dbStamp = stampRes.data.updated_at; // antes dos lançamentos: se alguém salvar no meio da carga, a gravação é barrada
    DATA = (await fetchAllSpiRecords()).map(rowToRecord);
    spiDataComplete = true;
  } catch (e) {
    showToast('Não foi possível carregar os dados do Supabase.', 'error');
    DATA = [];
  }
}

/* ---------- histórico de e-mails ao PM (tabela pm_email_log) ----------
   Registra, por projeto, cada e-mail de acompanhamento enviado, cada
   lembrete enviado, e a resposta do PM colada manualmente — para montar um
   histórico de "cobrança + justificativa" sem depender da caixa de e-mail.
   É uma tabela independente de spi_records, gravada direto a cada evento
   (não passa por persistState(), que apaga e reinsere spi_records inteira a
   cada lançamento salvo — se o histórico dependesse disso, seria perdido a
   cada save). Por isso também não tem FK para spi_records: a chave é só o
   nome do projeto (mesma convenção já usada por pmNameForProject/
   pmEmailForProject), então o histórico sobrevive a avançar semana, editar
   ou até excluir um lançamento específico. */
async function logPmEmailEvent(company, project, kind, note, createdAt, spiStatus, spiValue, refDate){
  if (!supabaseClient) return;
  try {
    var payload = { company: company, project: project, kind: kind, note: note || null };
    // createdAt permite registrar um evento com data retroativa (ex.: resposta
    // do PM que chegou há alguns dias e só está sendo colada agora) — sem
    // passar isso, o banco usa a data/hora atual (now()) como sempre foi.
    if (createdAt) payload.created_at = createdAt;
    // spiStatus/spiValue/refDate (só usados em kind === 'email_sent') congelam
    // como estava o SPI no momento do envio: status (projeto com SPI Bom não
    // gera cobrança de resposta, mesmo que degrade depois — ver
    // projectsNeedingReminder), o valor do SPI e a "data de referência" do
    // lançamento reportado naquele e-mail (que é diferente da data em que o
    // e-mail foi de fato enviado) — assim dá pra conferir isso depois no
    // histórico sem precisar confiar de memória.
    if (spiStatus) payload.spi_status = spiStatus;
    if (typeof spiValue === 'number' && !isNaN(spiValue)) payload.spi_value = spiValue;
    if (refDate) payload.ref_date = refDate;
    var insRes = await supabaseClient.from('pm_email_log').insert(payload);
    if (insRes.error) throw insRes.error;
  } catch (err) {
    showToast('Não foi possível registrar esse evento no histórico de e-mails.', 'warn');
  }
}
async function updatePmEmailEvent(id, note, createdAt){
  // usado para corrigir uma resposta do PM já salva (texto e/ou data
  // errados) sem duplicar a linha no histórico.
  if (!supabaseClient || id == null) return false;
  try {
    var payload = { note: note || null };
    if (createdAt) payload.created_at = createdAt;
    var updRes = await supabaseClient.from('pm_email_log').update(payload).eq('id', id);
    if (updRes.error) throw updRes.error;
    return true;
  } catch (err) {
    showToast('Não foi possível atualizar esse registro.', 'error');
    return false;
  }
}
async function fetchPmEmailHistory(project){
  if (!supabaseClient) return [];
  try {
    var res = await supabaseClient.from('pm_email_log').select('*').eq('project', project).order('created_at', { ascending: true });
    if (res.error) throw res.error;
    return res.data || [];
  } catch (err) {
    showToast('Não foi possível carregar o histórico de e-mails.', 'error');
    return [];
  }
}

// Updates the in-memory dataset whenever a lançamento is added, edited,
// deleted, or a week is advanced, and saves it to Supabase.
async function persistData(newData){
  DATA = newData;
  return await persistState();
}

/* ---------- export / import (for use as a downloaded, standalone file) ---------- */
// Quando o painel está aberto pelo link publicado (dentro do visualizador da
// Claude), um download disparado pela própria página não funciona sozinho —
// é preciso pedir através da capacidade "downloads", que mostra uma
// confirmação para quem está vendo a página. Fora desse visualizador (o
// arquivo .html baixado e aberto direto no navegador) window.claude nem
// existe, e o download tradicional funciona normalmente.
async function exportData(){
  var payload = { data: DATA, excludedProjects: Array.from(excludedProjects), endedProjects: endedProjects };
  var jsonStr = JSON.stringify(payload, null, 2);
  var filename = 'spi-lancamentos.json';

  if (window.claude && typeof window.claude.use === 'function'){
    var downloads = null;
    try { downloads = await window.claude.use('downloads'); } catch (e) { downloads = null; }
    if (downloads && typeof downloads.save === 'function'){
      try {
        await downloads.save({ filename: filename, data: jsonStr });
        showToast('Arquivo exportado. Use "Importar dados" na próxima vez que abrir o painel para continuar de onde parou.', '');
      } catch (err) {
        if (!err || err.code !== 'declined'){
          showToast('Não foi possível exportar o arquivo agora. Tente novamente em instantes.', 'error');
        }
      }
      return;
    }
  }

  var blob = new Blob([jsonStr], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  showToast('Arquivo exportado. Use "Importar dados" na próxima vez que abrir o painel para continuar de onde parou.', '');
}

function importDataFromFile(file){
  var reader = new FileReader();
  reader.onload = async function(e){
    var parsed, newData, newExcluded = null;
    try {
      parsed = JSON.parse(e.target.result);
      if (Array.isArray(parsed)){
        // formato antigo: só a lista de lançamentos, sem exclusões
        newData = parsed;
      } else if (parsed && Array.isArray(parsed.data)){
        newData = parsed.data;
        if (Array.isArray(parsed.excludedProjects)) newExcluded = parsed.excludedProjects;
        if (parsed.endedProjects && typeof parsed.endedProjects === 'object' && !Array.isArray(parsed.endedProjects)) endedProjects = parsed.endedProjects;
      } else {
        throw new Error('formato inválido');
      }
    } catch (err){
      showToast('Não foi possível importar: o arquivo não é um export válido deste painel.', 'error');
      return;
    }
    DATA = newData;
    if (newExcluded) excludedProjects = new Set(newExcluded);
    recomputeDerivedLists();
    refreshFilterUI();
    updateExcludedButtonLabel();
    render();
    await persistState();
    var msg = 'Dados importados: ' + newData.length + ' lançamento(s)';
    if (newExcluded) msg += ', ' + newExcluded.length + ' exclusão(ões)';
    showToast(msg + '.', '');
  };
  reader.onerror = function(){ showToast('Não foi possível ler o arquivo selecionado.', 'error'); };
  reader.readAsText(file, 'utf-8');
}

/* ---------- filter pills ---------- */
function updatePillStyle(btn, value, pressed, colorFor){
  if (pressed && value && colorFor) {
    var c = colorFor(value);
    btn.style.borderColor = c;
    btn.style.color = c;
  } else if (pressed && !value) {
    btn.style.borderColor = 'var(--text-muted)';
    btn.style.color = 'var(--text-primary)';
  } else {
    btn.style.borderColor = '';
    btn.style.color = '';
  }
  btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
}

function buildPills(container, values, stateSet, colorFor){
  function makePill(label, value){
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill';
    var dot = document.createElement('span'); dot.className = 'dot';
    if (value && colorFor) dot.style.background = colorFor(value);
    b.appendChild(dot);
    var txt = document.createElement('span'); txt.textContent = label;
    b.appendChild(txt);
    if (value) b.dataset.value = value;
    return b;
  }
  container.innerHTML = '';
  container.appendChild(makePill('Todas', ''));
  values.forEach(function(v){ container.appendChild(makePill(v, v)); });

  function sync(){
    var curValues = container._pillValues || values;
    var curSet = container._pillStateSet || stateSet;
    var allSelected = curValues.every(function(v){ return curSet.has(v); });
    Array.from(container.querySelectorAll('.pill')).forEach(function(btn){
      var v = btn.dataset.value;
      var pressed = v ? (curSet.has(v) && !allSelected) : allSelected;
      updatePillStyle(btn, v, pressed, colorFor);
    });
  }

  container._pillValues = values;
  container._pillStateSet = stateSet;

  if (!container._pillsBound){
    container._pillsBound = true;
    container.addEventListener('click', function(e){
      var btn = e.target.closest('.pill');
      if (!btn) return;
      var v = btn.dataset.value;
      var curValues = container._pillValues;
      var curSet = container._pillStateSet;
      if (!v){
        curSet.clear();
        curValues.forEach(function(x){ curSet.add(x); });
      } else if (curSet.has(v) && curSet.size === 1){
        curSet.clear();
        curValues.forEach(function(x){ curSet.add(x); });
      } else {
        curSet.clear();
        curSet.add(v);
      }
      container._pillsSync();
      render();
    });
  }
  container._pillsSync = sync;
  sync();
}

/* ---------- chart geometry ---------- */
var W = 920, H = 460;
var M = { top: 18, right: 26, bottom: 60, left: 54 };
var plotW = W - M.left - M.right;
var plotH = H - M.top - M.bottom;
var yMax = 1.10, yMin = 0.30;
function xScale(pct){ return M.left + pct * plotW; }
function yScale(spi){ return M.top + (yMax - spi) / (yMax - yMin) * plotH; }
// histórico de um projeto: o topo do eixo sobe quando o SPI passa de 1,10 (ex.: 1,488), para o ponto e o número
// não ficarem presos no topo do gráfico, encavalados com a legenda
var trendMax = yMax;
function trendYMax(rows){ var mx = 0; (rows || []).forEach(function(d){ if (d.spi > mx) mx = d.spi; }); return Math.max(yMax, Math.ceil((mx + 0.06) * 10) / 10); }
function tScale(spi){ return M.top + (trendMax - spi) / (trendMax - yMin) * plotH; }
// rótulos das linhas de meta (1,00 e 0,85): ficam no ponto da linha onde não há pontos do gráfico
// (direita, esquerda ou meio), para os números do SPI não ficarem por cima deles
var TARGET_TEXTS = { 1: 'Meta / limite bom (SPI = 1,00)', 0.85: 'Limite atenção / crítico (0,85)' };
function targetLabelPos(rows, val){
  var n = (rows || []).length, ty = tScale(val), w = TARGET_TEXTS[val].length * 5.2, top = ty - 16, bot = ty - 2;
  // acima da linha (direita, esquerda, meio) e, se os pontos ocuparem tudo (ex.: SPI = 1,00 por meses), abaixo dela
  var xs = [{ x: M.left + plotW, anchor: 'end', l: M.left + plotW - w, r: M.left + plotW },
            { x: M.left + 6, anchor: 'start', l: M.left + 6, r: M.left + 6 + w },
            { x: M.left + plotW / 2, anchor: 'middle', l: M.left + plotW / 2 - w / 2, r: M.left + plotW / 2 + w / 2 }];
  var cands = [];
  [[top, bot, ty - 6], [ty + 7, ty + 18, ty + 16]].forEach(function(v){ xs.forEach(function(c){ cands.push({ x: c.x, anchor: c.anchor, l: c.l, r: c.r, t: v[0], b: v[1], y: v[2] }); }); });
  var free = function(cd){ for (var i = 0; i < n; i++){ var x = trendXScale(i, n), y = tScale(Math.min(Math.max(rows[i].spi, yMin), trendMax));
    if (x > cd.l - 7 && x < cd.r + 7 && y > cd.t - 5 && y < cd.b + 5) return false; } return true; };
  var c = cands.find(free) || cands[0];
  return { x: c.x, y: c.y, anchor: c.anchor, box: { l: c.l, r: c.r, t: c.t, b: c.b } };
}
// todo ponto do histórico recebe o número do SPI. Para os números não se encostarem (muitas semanas ou SPI
// parecidos), cada um vai na primeira posição livre: logo acima ou abaixo do ponto e, se não couber, um pouco
// mais afastado; sem nenhuma posição livre, alterna acima/abaixo do ponto (nunca fica sem número)
function trendLabelIdx(rows){
  var n = rows.length, keep = {};
  if (!n) return keep;
  var pts = rows.map(function(d, i){ return { x: trendXScale(i, n), y: tScale(Math.min(Math.max(d.spi, yMin), trendMax)) }; });
  var boxes = [1, 0.85].map(function(v){ return targetLabelPos(rows, v).box; });
  var W0 = 26, H0 = 10;
  var lines = [1, 0.85].map(function(v){ return tScale(v); });
  var boxOf = function(i, dy){ var cy = pts[i].y + dy; return { l: pts[i].x - W0 / 2, r: pts[i].x + W0 / 2, t: cy - H0 + 2, b: cy + 2 }; };
  var hit = function(a, b){ return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t; };
  // os próprios pontos (raio 5) também contam como obstáculo
  var dots = pts.map(function(p){ return { l: p.x - 6, r: p.x + 6, t: p.y - 6, b: p.y + 6 }; });
  var placed = [];
  var ok = function(bx){
    if (bx.t < M.top || bx.b > M.top + plotH) return false;
    if (boxes.some(function(b){ return hit(bx, b); })) return false;
    // nem em cima das linhas tracejadas de 1,00 e 0,85 (com a escala ampliada
    // de projetos novos, um SPI de 0,99 fica colado na linha de 1,00)
    if (lines.some(function(ly){ return bx.t - 1 < ly && bx.b + 1 > ly; })) return false;
    if (dots.some(function(b){ return hit(bx, b); })) return false;
    if (placed.some(function(p){ return hit(bx, p); })) return false;
    return true;
  };
  var OFFS = [-12, 19, -23, 30, -34, 41];
  for (var i = 0; i < n; i++){
    var done = false;
    for (var k = 0; k < OFFS.length && !done; k++){
      var bx = boxOf(i, OFFS[k]);
      if (ok(bx)){ keep[i] = OFFS[k]; placed.push(bx); done = true; }
    }
    if (!done){
      // sem posição livre: alterna acima/abaixo, dentro da área do gráfico
      var dy = (i % 2 === 0) ? -12 : 19, fb = boxOf(i, dy);
      if (fb.t < M.top) dy = 19; else if (fb.b > M.top + plotH) dy = -12;
      keep[i] = dy; placed.push(boxOf(i, dy));
    }
  }
  return keep;
}

function el(tag, attrs, parent){
  var e = document.createElementNS(SVGNS, tag);
  for (var k in attrs){ e.setAttribute(k, attrs[k]); }
  if (parent) parent.appendChild(e);
  return e;
}

function buildStaticChart(){
  var svg = document.getElementById('chart');
  if (!svg) return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  el('rect', { x: M.left, y: yScale(yMax), width: plotW, height: yScale(1) - yScale(yMax), class: 'band-good' }, svg);
  el('rect', { x: M.left, y: yScale(1), width: plotW, height: yScale(0.85) - yScale(1), class: 'band-warn' }, svg);
  el('rect', { x: M.left, y: yScale(0.85), width: plotW, height: yScale(yMin) - yScale(0.85), class: 'band-crit' }, svg);

  for (var xv = 0; xv <= 1.0001; xv += 0.2){
    var gx = xScale(xv);
    el('line', { x1: gx, x2: gx, y1: M.top, y2: M.top + plotH, class: 'gridline' }, svg);
  }
  for (var yv = yMin; yv <= yMax + 0.0001; yv += 0.1){
    var gy = yScale(yv);
    el('line', { x1: M.left, x2: M.left + plotW, y1: gy, y2: gy, class: 'gridline' }, svg);
    var t = el('text', { x: M.left - 10, y: gy + 3.5, class: 'tick-label', 'text-anchor': 'end' }, svg);
    t.textContent = yv.toFixed(2);
  }

  [0, 0.2, 0.4, 0.6, 0.8, 1].forEach(function(v){
    var x = xScale(v);
    var t = el('text', { x: x, y: M.top + plotH + 20, class: 'tick-label', 'text-anchor': 'middle' }, svg);
    t.textContent = Math.round(v * 100) + '%';
  });

  el('line', { x1: M.left, x2: M.left + plotW, y1: M.top + plotH, y2: M.top + plotH, class: 'baseline' }, svg);
  el('line', { x1: M.left, x2: M.left, y1: M.top, y2: M.top + plotH, class: 'baseline' }, svg);

  var ty = yScale(1);
  el('line', { x1: M.left, x2: M.left + plotW, y1: ty, y2: ty, class: 'spi-target' }, svg);
  var lbl = el('text', { x: M.left + plotW, y: ty - 6, class: 'spi-target-label', 'text-anchor': 'end' }, svg);
  lbl.textContent = 'Meta / limite bom (SPI = 1,00)';

  var ty2 = yScale(0.85);
  el('line', { x1: M.left, x2: M.left + plotW, y1: ty2, y2: ty2, class: 'spi-target' }, svg);
  var lbl2 = el('text', { x: M.left + plotW, y: ty2 - 6, class: 'spi-target-label', 'text-anchor': 'end' }, svg);
  lbl2.textContent = 'Limite atenção / crítico (0,85)';

  var xt = el('text', { x: M.left + plotW / 2, y: H - 6, class: 'axis-label', 'text-anchor': 'middle' }, svg);
  xt.textContent = '% físico concluído';
  var yt = el('text', { x: -(M.top + plotH / 2), y: 16, class: 'axis-label', 'text-anchor': 'middle', transform: 'rotate(-90)' }, svg);
  yt.textContent = 'SPI (índice de desempenho de prazo)';
}

/* ---------- histórico de SPI por semana de um projeto (substitui a dispersão no próprio gráfico principal) ---------- */
function projectTrendRows(project){
  // só semanas em que o projeto realmente andou (% concluído > 0) — antes
  // disso o SPI é só um valor de espera (geralmente 1,00) sem significado,
  // e só polui o gráfico de histórico.
  return DATA.filter(function(d){ return d.project === project && d.pct_complete > 0; }).sort(function(a, b){
    return a.week < b.week ? -1 : a.week > b.week ? 1 : 0;
  });
}
function trendXScale(i, count){
  return count > 1 ? M.left + (i / (count - 1)) * plotW : M.left + plotW / 2;
}
// desenha o fundo do modo "histórico" (faixas de status, grade, linhas de meta e
// o eixo X com uma marca por semana) diretamente no <svg id="chart">, usando a
// mesma geometria (W/H/M) do gráfico de dispersão para a troca ser instantânea.
function buildTrendStaticChart(rows){
  trendMax = trendYMax(rows);
  var svg = document.getElementById('chart');
  if (!svg) return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  el('rect', { x: M.left, y: tScale(trendMax), width: plotW, height: tScale(1) - tScale(trendMax), class: 'band-good' }, svg);
  el('rect', { x: M.left, y: tScale(1), width: plotW, height: tScale(0.85) - tScale(1), class: 'band-warn' }, svg);
  el('rect', { x: M.left, y: tScale(0.85), width: plotW, height: tScale(yMin) - tScale(0.85), class: 'band-crit' }, svg);

  for (var yv = yMin; yv <= trendMax + 0.0001; yv += 0.1){
    var gy = tScale(yv);
    el('line', { x1: M.left, x2: M.left + plotW, y1: gy, y2: gy, class: 'gridline' }, svg);
    var t = el('text', { x: M.left - 10, y: gy + 3.5, class: 'tick-label', 'text-anchor': 'end' }, svg);
    t.textContent = yv.toFixed(2);
  }

  // com muitas semanas as marcas do eixo X ficam coladas umas nas outras; a
  // partir de um certo número de semanas, mostra só 1 a cada N (sempre incluindo
  // a última) e inclina o texto para caber sem sobrepor.
  var xLabelStep = rows.length > 1 ? Math.max(1, Math.ceil(26 / (plotW / (rows.length - 1)))) : 1;
  rows.forEach(function(d, i){
    if (i % xLabelStep !== 0 && i !== rows.length - 1) return;
    var x = trendXScale(i, rows.length);
    var y = M.top + plotH + 16;
    var xt = el('text', { x: x, y: y, class: 'tick-label', 'text-anchor': 'end',
      transform: 'rotate(-40 ' + x + ' ' + y + ')' }, svg);
    xt.textContent = fmtDateMDY(d.date);
  });

  el('line', { x1: M.left, x2: M.left + plotW, y1: M.top + plotH, y2: M.top + plotH, class: 'baseline' }, svg);
  el('line', { x1: M.left, x2: M.left, y1: M.top, y2: M.top + plotH, class: 'baseline' }, svg);

  var ty = tScale(1);
  el('line', { x1: M.left, x2: M.left + plotW, y1: ty, y2: ty, class: 'spi-target' }, svg);
  var tp1 = targetLabelPos(rows, 1);
  var lbl = el('text', { x: tp1.x, y: tp1.y, class: 'spi-target-label', 'text-anchor': tp1.anchor }, svg);
  lbl.textContent = TARGET_TEXTS[1];

  var ty2 = tScale(0.85);
  el('line', { x1: M.left, x2: M.left + plotW, y1: ty2, y2: ty2, class: 'spi-target' }, svg);
  var tp2 = targetLabelPos(rows, 0.85);
  var lbl2 = el('text', { x: tp2.x, y: tp2.y, class: 'spi-target-label', 'text-anchor': tp2.anchor }, svg);
  lbl2.textContent = TARGET_TEXTS[0.85];

  var xt2 = el('text', { x: M.left + plotW / 2, y: H - 6, class: 'axis-label', 'text-anchor': 'middle' }, svg);
  xt2.textContent = 'Data de referência';
  var yt2 = el('text', { x: -(M.top + plotH / 2), y: 16, class: 'axis-label', 'text-anchor': 'middle', transform: 'rotate(-90)' }, svg);
  yt2.textContent = 'SPI (índice de desempenho de prazo)';
}
// desenha a linha e os pontos do histórico por cima do fundo montado acima.
function drawTrendSeries(rows){
  trendMax = trendYMax(rows);
  var svg = document.getElementById('chart');
  if (!svg || !rows.length) return;
  var pointsStr = rows.map(function(d, i){
    return trendXScale(i, rows.length) + ',' + tScale(Math.min(Math.max(d.spi, yMin), trendMax));
  }).join(' ');
  el('polyline', { points: pointsStr, class: 'trend-line' }, svg);

  var showLbl = trendLabelIdx(rows);
  rows.forEach(function(d, i){
    var cx = trendXScale(i, rows.length);
    var cy = tScale(Math.min(Math.max(d.spi, yMin), trendMax));
    var color = STATUS_COLOR[statusOf(d.spi)];

    var hit = el('circle', { class: 'dot-hit', cx: cx, cy: cy, r: 13, tabindex: '0', role: 'img',
      'aria-label': fmtDateMDY(d.date) + ', SPI ' + fmtSpi(d.spi) }, svg);
    var titleEl = el('title', {}, hit);
    titleEl.textContent = fmtDateMDY(d.date) + ' — SPI ' + fmtSpi(d.spi) + ' (' + fmtPct(d.pct_complete) + ' concluído)';
    el('circle', { class: 'dot-mark', cx: cx, cy: cy, r: 5, fill: color }, svg);

    if (showLbl[i] === undefined) return;   // o valor continua no balão ao passar o mouse no ponto
    var vt = el('text', { x: cx, y: cy + showLbl[i], class: 'trend-point-label', 'text-anchor': 'middle' }, svg);
    vt.textContent = fmtSpi(d.spi);
  });
}

// alterna o título/nota acima do gráfico e o botão de voltar, conforme o modo:
// null/false = dispersão, 'project' = histórico de 1 projeto, 'grid' = grade
// com o histórico de SPI de cada projeto da seleção atual (empresa/escopo).
function updateChartHeading(mode, name, count){
  var titleEl = document.getElementById('chartCardTitle');
  var noteEl = document.getElementById('chartCardNote');
  var backBtn = document.getElementById('btnBackToScatter');
  var gridBtn = document.getElementById('btnCompanyGridToggle');
  var statusPills = document.getElementById('companyStatusPills');
  var svg = document.getElementById('chart');
  if (mode === 'project'){
    if (titleEl) titleEl.textContent = 'Histórico de SPI — ' + name;
    if (noteEl) noteEl.textContent = 'SPI de "' + name + '" em cada semana com avanço registrado (' + count + ' semana(s)).';
    if (backBtn) backBtn.hidden = false;
    if (gridBtn) gridBtn.hidden = true;
    if (statusPills) statusPills.hidden = true;
    if (svg) svg.setAttribute('aria-label', 'Gráfico de SPI por semana para ' + name);
  } else if (mode === 'isolated'){
    // dispersão normal, mas recortada para um único projeto (isolado pela tabela,
    // não pelo clique no ponto do gráfico) — mesmo assim precisa do botão de
    // voltar, senão não há como sair do recorte a não ser pela tabela. Esconde
    // os outros botões (grade / status), igual ao modo de histórico, para que
    // o botão de voltar sempre fique sozinho no mesmo canto do cabeçalho do
    // gráfico, na mesma posição, em qualquer um dos modos em que ele aparece.
    if (titleEl) titleEl.textContent = 'Dispersão — SPI por % físico concluído';
    if (noteEl) noteEl.textContent = 'mostrando apenas "' + name + '". Clique em "Ver todos os projetos" para voltar à seleção completa.';
    if (backBtn) backBtn.hidden = false;
    if (gridBtn) gridBtn.hidden = true;
    if (statusPills) statusPills.hidden = true;
    if (svg) svg.setAttribute('aria-label', 'Gráfico de dispersão de SPI por percentual concluído, projeto isolado: ' + name);
  } else if (mode === 'grid'){
    if (titleEl) titleEl.textContent = 'SPI ao longo do tempo — por projeto';
    if (noteEl) noteEl.textContent = 'SPI de cada projeto da seleção atual, por semana com avanço registrado (' + count + ' projeto(s)). Clique num card para ver o histórico completo do projeto.';
    if (backBtn) backBtn.hidden = true;
    if (gridBtn) gridBtn.hidden = false;
    if (statusPills) statusPills.hidden = false;
    if (svg) svg.setAttribute('aria-label', 'Grade com o histórico de SPI por semana de cada projeto da seleção atual');
  } else {
    if (titleEl) titleEl.textContent = 'Dispersão — SPI por % físico concluído';
    if (noteEl) noteEl.textContent = 'cada ponto = um projeto na semana selecionada. Clique em um ponto para ver o histórico de SPI por semana. Use os botões de status para ocultar pontos e recalcular o SPI Global só com os projetos exibidos.';
    if (backBtn) backBtn.hidden = true;
    if (gridBtn) gridBtn.hidden = false;
    if (statusPills) statusPills.hidden = false;
    if (svg) svg.setAttribute('aria-label', 'Gráfico de dispersão de SPI por percentual concluído, por projeto');
  }
}
function exitTrendMode(){
  state.isolatedProject = null;
  state.trendMode = false;
  state.companyGridView = false;
  state.companyStatusFilter = { good: true, warn: true, crit: true };
  var gridBtn = document.getElementById('btnCompanyGridToggle');
  if (gridBtn) gridBtn.textContent = 'Ver em grade';
  var statusPills = document.getElementById('companyStatusPills');
  if (statusPills) statusPills.querySelectorAll('.pill').forEach(function(b){ b.setAttribute('aria-pressed', 'true'); });
  render();
}

/* ---------- histórico de SPI por semana de todos os projetos da seleção atual ---------- */
// agrupa os lançamentos por projeto, respeitando os filtros de Empresa e Escopo
// da tela (mas não o filtro de semana — a grade mostra o histórico completo) e
// os projetos excluídos.
function filteredTrendGroups(){
  // só semanas com avanço físico real (% concluído > 0) — antes disso o SPI
  // é só um valor de espera, sem significado, e um projeto sem nenhuma
  // semana assim simplesmente não aparece (não há o que comparar).
  var rows = DATA.filter(function(d){
    return state.companies.has(d.company) && state.scopes.has(d.scope) && !isHiddenRow(d) && d.pct_complete > 0;
  });
  var byProject = {};
  rows.forEach(function(d){
    if (!byProject[d.project]) byProject[d.project] = [];
    byProject[d.project].push(d);
  });
  var weekSet = {};
  rows.forEach(function(d){ weekSet[d.week] = true; });
  var weekList = Object.keys(weekSet).sort();
  var groups = Object.keys(byProject).sort(function(a, b){ return a.localeCompare(b); }).map(function(project){
    var prows = byProject[project].slice().sort(function(a, b){ return a.week < b.week ? -1 : a.week > b.week ? 1 : 0; });
    var latest = prows[prows.length - 1];
    return { project: project, rows: prows, latest: latest, status: statusOf(latest.spi) };
  });
  return { weeks: weekList, groups: groups };
}
// versão "small multiples" do histórico por empresa: uma mini-linha por
// projeto, lado a lado, em vez de todas sobrepostas no mesmo gráfico — mais
// fácil de comparar quando há muitos projetos. Ordenado do pior para o
// melhor (crítico > atenção > bom; dentro do mesmo status, SPI mais baixo
// primeiro), para os projetos que mais precisam de atenção aparecerem primeiro.
function renderCompanyGrid(companyData){
  var container = document.getElementById('companyGrid');
  if (!container) return;
  container.innerHTML = '';
  if (!companyData.groups.length){
    var empty = document.createElement('div'); empty.className = 'grid-empty';
    empty.textContent = 'Nenhum projeto para esta seleção de status.';
    container.appendChild(empty);
    return;
  }
  var weekList = companyData.weeks;
  var order = { crit: 0, warn: 1, good: 2 };
  var sorted = companyData.groups.slice().sort(function(a, b){
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    return a.latest.spi - b.latest.spi;
  });

  var GW = 260, GH = 130;
  var gM = { left: 4, right: 4, top: 8, bottom: 4 };
  var gPlotW = GW - gM.left - gM.right, gPlotH = GH - gM.top - gM.bottom;
  function gY(spi){ return gM.top + (yMax - Math.min(Math.max(spi, yMin), yMax)) / (yMax - yMin) * gPlotH; }
  function gX(week){
    var idx = weekList.indexOf(week);
    return weekList.length > 1 ? gM.left + (idx / (weekList.length - 1)) * gPlotW : gM.left + gPlotW / 2;
  }

  sorted.forEach(function(p){
    var card = document.createElement('div');
    card.className = 'grid-card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', p.project + ', SPI atual ' + fmtSpi(p.latest.spi) + ', status ' + statusLabel[p.status] + '. Clique para ver o histórico completo.');

    var head = document.createElement('div'); head.className = 'grid-card-head';
    var name = document.createElement('span'); name.className = 'grid-card-name'; name.textContent = p.project; name.title = p.project;
    var val = document.createElement('span'); val.className = 'grid-card-spi ' + p.status; val.textContent = fmtSpi(p.latest.spi);
    head.appendChild(name); head.appendChild(val);
    card.appendChild(head);

    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + GW + ' ' + GH);
    svg.setAttribute('class', 'grid-card-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'SPI de ' + p.project + ' por semana');

    el('rect', { x: gM.left, y: gY(yMax), width: gPlotW, height: gY(1) - gY(yMax), class: 'band-good' }, svg);
    el('rect', { x: gM.left, y: gY(1), width: gPlotW, height: gY(0.85) - gY(1), class: 'band-warn' }, svg);
    el('rect', { x: gM.left, y: gY(0.85), width: gPlotW, height: gY(yMin) - gY(0.85), class: 'band-crit' }, svg);
    el('line', { x1: gM.left, x2: gM.left + gPlotW, y1: gY(1), y2: gY(1), class: 'spi-target' }, svg);
    el('line', { x1: gM.left, x2: gM.left + gPlotW, y1: gY(0.85), y2: gY(0.85), class: 'spi-target' }, svg);

    var pts = p.rows.map(function(d){ return gX(d.week) + ',' + gY(d.spi); }).join(' ');
    var color = STATUS_COLOR[p.status];
    el('polyline', { points: pts, class: 'spi-line', stroke: color, style: 'opacity:1' }, svg);
    var lastCx = gX(p.latest.week), lastCy = gY(p.latest.spi);
    el('circle', { cx: lastCx, cy: lastCy, r: 3.5, fill: color, class: 'spi-dot', style: 'opacity:1' }, svg);

    card.appendChild(svg);

    var foot = document.createElement('div'); foot.className = 'grid-card-foot';
    foot.textContent = p.rows.length + ' semana(s) com avanço · até ' + fmtDateMDY(dateFromWeekLabel(p.latest.week));
    card.appendChild(foot);

    function drill(){
      state.companyGridView = false;
      state.isolatedProject = p.project;
      state.trendMode = true;
      render();
    }
    card.addEventListener('click', drill);
    card.addEventListener('keydown', function(e){ if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); drill(); } });

    container.appendChild(card);
  });
}
function initTrendMode(){
  var backBtn = document.getElementById('btnBackToScatter');
  if (backBtn) backBtn.addEventListener('click', exitTrendMode);

  var gridBtn = document.getElementById('btnCompanyGridToggle');
  if (gridBtn) gridBtn.addEventListener('click', function(){
    state.companyGridView = !state.companyGridView;
    gridBtn.textContent = state.companyGridView ? 'Ver dispersão' : 'Ver em grade';
    render();
  });

  var statusPills = document.getElementById('companyStatusPills');
  if (statusPills) statusPills.querySelectorAll('.pill').forEach(function(btn){
    btn.addEventListener('click', function(){
      var s = btn.getAttribute('data-status');
      state.companyStatusFilter[s] = !state.companyStatusFilter[s];
      btn.setAttribute('aria-pressed', String(state.companyStatusFilter[s]));
      render();
    });
  });
}

/* Labels every point with its project name using real collision detection
   (each label's measured bounding box vs. every label already placed), not
   just a per-side vertical stack — so labels don't overlap even when many
   points cluster close together in both x and y, and it re-solves itself on
   every render, so it keeps working as projects are added, removed or
   isolated. A short leader line is drawn whenever a label had to move away
   from its dot to find a free spot. */
function placeDirectLabels(rows, svg){
  var labelH = 10;   // altura aproximada de uma linha de rótulo (fonte 8px)
  var vGap = 2;       // espaço mínimo entre rótulos vizinhos
  var hPad = 8;       // distância entre o ponto e o rótulo, na posição natural
  var maxSteps = 40;   // quantos "degraus" verticais tenta antes de desistir
  var top = M.top + 5, bottom = M.top + plotH - 3;

  // 1) cria (e já anexa, para poder medir a largura real com o CSS aplicado)
  //    um <text> por projeto, na posição natural do ponto.
  var firstTextNode = null;
  var items = rows.map(function(d){
    var cx = xScale(Math.min(Math.max(d.pct_complete, 0), 1));
    var cy = yScale(Math.min(Math.max(d.spi, yMin), yMax));
    var label = d.project; // no gráfico mostra só o nome do projeto, sem o código — o código completo continua na tabela e no tooltip
    var t = el('text', { class: 'direct-label', x: cx, y: cy }, svg);
    t.textContent = label;
    if (!firstTextNode) firstTextNode = t;
    var width = 0;
    try { width = t.getComputedTextLength(); } catch (e) { /* segue com 0 e usa a estimativa abaixo */ }
    if (!width) width = label.length * 4.6;
    return { d: d, cx: cx, cy: cy, width: width, textEl: t };
  });

  // 2) ordem estável e previsível (esquerda→direita, depois cima→baixo) —
  //    assim o layout muda pouco de uma atualização para a outra quando um
  //    projeto novo entra ou sai da seleção.
  items.sort(function(a, b){ return (a.cx - b.cx) || (a.cy - b.cy); });

  // trata os rótulos fixos das linhas de meta/limite como obstáculos, para
  // que os rótulos de projeto também desviem deles, não só uns dos outros.
  var placed = Array.from(svg.querySelectorAll('.spi-target-label')).map(function(lbl){
    var b = lbl.getBBox();
    return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height };
  });
  function boxFor(anchorX, anchorY, width, side){
    var left = side === 'right' ? anchorX : anchorX - width;
    return { left: left, top: anchorY - labelH / 2, right: left + width, bottom: anchorY + labelH / 2 };
  }
  function overlapScore(box){
    var score = 0;
    for (var i = 0; i < placed.length; i++){
      var p = placed[i];
      if (!(box.right + vGap <= p.left || box.left >= p.right + vGap || box.bottom + vGap <= p.top || box.top >= p.bottom + vGap)) score++;
    }
    return score;
  }
  function verticalSteps(){
    var steps = [0];
    for (var s = 1; s <= maxSteps; s++){
      var mag = Math.ceil(s / 2) * (labelH + vGap);
      steps.push(s % 2 ? mag : -mag);
    }
    return steps;
  }
  var dySteps = verticalSteps();
  var leaderLines = [];

  items.forEach(function(it){
    var preferredSide = (it.cx - M.left) > plotW / 2 ? 'left' : 'right';
    var sides = [preferredSide, preferredSide === 'right' ? 'left' : 'right'];
    var chosen = null;
    var best = null; // melhor tentativa vista até agora, mesmo que ainda sobreponha algo

    for (var si = 0; si < sides.length && !chosen; si++){
      var side = sides[si];
      var anchorX = side === 'right' ? (it.cx + hPad) : (it.cx - hPad);
      for (var di = 0; di < dySteps.length; di++){
        var anchorY = Math.min(Math.max(it.cy + dySteps[di], top), bottom);
        var box = boxFor(anchorX, anchorY, it.width, side);
        var score = overlapScore(box);
        if (score === 0){
          chosen = { side: side, anchorX: anchorX, anchorY: anchorY, box: box };
          break;
        }
        if (!best || score < best.score){
          best = { side: side, anchorX: anchorX, anchorY: anchorY, box: box, score: score };
        }
      }
    }
    // aglomerado extremo, sem nenhum degrau totalmente livre: fica com a
    // tentativa que sobrepõe o menor número de rótulos, em vez de empilhar
    // tudo na posição natural do ponto.
    if (!chosen) chosen = best;
    placed.push(chosen.box);

    it.textEl.setAttribute('x', chosen.anchorX);
    it.textEl.setAttribute('y', chosen.anchorY + 2.8);
    it.textEl.setAttribute('text-anchor', chosen.side === 'right' ? 'start' : 'end');

    if (Math.abs(chosen.anchorY - it.cy) > 2.5 || chosen.side !== preferredSide){
      leaderLines.push({
        x1: it.cx + (chosen.side === 'right' ? 5 : -5), y1: it.cy,
        x2: chosen.anchorX + (chosen.side === 'right' ? -2 : 2), y2: chosen.anchorY
      });
    }
  });

  // as linhas guia são inseridas antes do primeiro rótulo, para ficarem
  // visualmente atrás do texto de todos os projetos, não só do seu próprio.
  leaderLines.forEach(function(l){
    var line = el('line', { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, class: 'label-leader' }, null);
    if (firstTextNode) svg.insertBefore(line, firstTextNode);
    else svg.appendChild(line);
  });
}

function showTooltip(cx, cy, d, pinned){
  var tooltip = document.getElementById('tooltip');
  tooltip.innerHTML = '';
  var st = statusOf(d.spi);
  var name = document.createElement('div'); name.className = 't-name'; name.textContent = projectLabel(d);
  var sub = document.createElement('div'); sub.className = 't-sub'; sub.textContent = d.company + ' · ' + d.scope;
  tooltip.appendChild(name); tooltip.appendChild(sub);
  [['% concluído', fmtPct(d.pct_complete)], ['SPI', fmtSpi(d.spi)], ['Status', statusLabel[st]], ['Prazo', fmtPrazo(d.finish_variance)], ['Data de referência', fmtDateMDY(d.date)]].forEach(function(pair){
    var row = document.createElement('div'); row.className = 't-row';
    var key = document.createElement('span'); key.className = 't-key'; key.textContent = pair[0];
    var val = document.createElement('span'); val.className = 't-val'; val.textContent = pair[1];
    row.appendChild(key); row.appendChild(val);
    tooltip.appendChild(row);
  });
  tooltip.classList.add('show');
  positionTooltip(cx, cy, pinned);
}
function positionTooltip(cx, cy, pinned){
  var tooltip = document.getElementById('tooltip');
  var svg = document.getElementById('chart');
  var shell = document.getElementById('chartShell');
  var svgRect = svg.getBoundingClientRect();
  var shellRect = shell.getBoundingClientRect();
  var scale = svgRect.width / W;
  var x = svgRect.left - shellRect.left + cx * scale;
  var y = svgRect.top - shellRect.top + cy * scale;
  tooltip.style.left = x + 'px';
  tooltip.style.top = y + 'px';

  var w = tooltip.offsetWidth;
  var h = tooltip.offsetHeight;
  var gap = 14;

  // Horizontal bounds for the tooltip: keep it within the plotted area
  // itself, not the whole shell — the shell also contains the y-axis tick
  // labels (left of M.left) and a bit of margin on the right, and letting the
  // tooltip spill into those makes it overlap the axis text.
  var plotLeftBound = svgRect.left - shellRect.left + M.left * scale;
  var plotRightBound = svgRect.left - shellRect.left + (M.left + plotW) * scale;
  // Same idea vertically: stay within the plotted area, not the whole shell —
  // the shell also contains the x-axis tick labels and axis title below the
  // plot (in the M.bottom margin), so letting the tooltip spill down there
  // makes it overlap that text too.
  var plotTopBound = svgRect.top - shellRect.top + M.top * scale;
  var plotBottomBound = svgRect.top - shellRect.top + (M.top + plotH) * scale;

  // Ao passar o mouse, o card fica sempre colado no ponto: acima dele, ou abaixo
  // quando não cabe em cima, deslizando na horizontal só para não sair do gráfico.
  // O desvio dos rótulos abaixo vale apenas para o card fixo (projeto isolado),
  // pois com tantos nomes no gráfico ele jogava o card para longe do ponto.
  if (!pinned){
    var hoverTy = (y - gap - h >= plotTopBound) ? -(h + gap) : gap;
    var hoverLeft = Math.max(plotLeftBound, Math.min(x - w / 2, plotRightBound - w));
    tooltip.style.transform = 'translate(' + (hoverLeft - x) + 'px, ' + hoverTy + 'px)';
    return;
  }

  function rectsOverlap(a, b){
    return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
  }
  // avoid both the fixed reference-line labels and the chart's own per-point
  // direct labels (the small project-name text next to each dot) — the
  // latter matter most in isolation view, where the tooltip must not cover
  // the very label naming the point it describes.
  var labelEls = document.querySelectorAll('.spi-target-label, .direct-label');
  var labelPad = 6; // inflate label rects so the tooltip keeps a visible breathing gap, not just a technical non-overlap
  var labelRects = Array.from(labelEls).map(function(el){
    var lr = el.getBoundingClientRect();
    return {
      left: lr.left - shellRect.left - labelPad, top: lr.top - shellRect.top - labelPad,
      right: lr.right - shellRect.left + labelPad, bottom: lr.bottom - shellRect.top + labelPad
    };
  });

  var txCenter = -(w / 2);

  // For a given vertical placement, try a short list of horizontal offsets
  // and accept the first one that is genuinely free of collisions against
  // EVERY label (not just the ones that happened to trigger the offset) —
  // so a fix aimed at one label can never quietly reintroduce an overlap
  // with another. Candidates: centered on the point, and fully left/right of
  // whatever labels share this row, tried closest-to-centered first.
  function solveForTy(ty){
    var top = y + ty, bottom = top + h;
    if (top < plotTopBound || bottom > plotBottomBound) return null; // doesn't fit vertically at all

    function fullyClear(tx){
      var left = x + tx, right = left + w;
      if (left < plotLeftBound || right > plotRightBound) return false;
      var rect = { left: left, top: top, right: right, bottom: bottom };
      for (var i = 0; i < labelRects.length; i++){
        if (rectsOverlap(rect, labelRects[i])) return false;
      }
      return true;
    }

    var rowLabels = labelRects.filter(function(l){ return !(bottom <= l.top || top >= l.bottom); });
    var candidates = [txCenter];
    // a shell-clamped variant of center, in case the point sits close enough
    // to the plot's left/right edge that the centered box would spill out
    // even with no labels in the way.
    var leftC = x + txCenter, rightC = leftC + w, txClamped = txCenter;
    if (leftC < plotLeftBound) txClamped += (plotLeftBound - leftC);
    else if (rightC > plotRightBound) txClamped -= (rightC - plotRightBound);
    if (txClamped !== txCenter) candidates.push(txClamped);
    if (rowLabels.length){
      var minLeft = Math.min.apply(null, rowLabels.map(function(l){ return l.left; }));
      var maxRight = Math.max.apply(null, rowLabels.map(function(l){ return l.right; }));
      candidates.push(minLeft - w - x);  // tooltip fully left of every label on this row
      candidates.push(maxRight - x);     // tooltip fully right of every label on this row
    }
    candidates.sort(function(a, b){ return Math.abs(a - txCenter) - Math.abs(b - txCenter); });

    for (var i = 0; i < candidates.length; i++){
      if (fullyClear(candidates[i])) return { ty: ty, tx: candidates[i], shift: Math.abs(candidates[i] - txCenter) };
    }
    return null;
  }

  var tyAbove = -(h + gap);
  var tyBelow = gap;
  var solAbove = solveForTy(tyAbove);
  var solBelow = solveForTy(tyBelow);

  var chosen;
  if (solAbove && solBelow) chosen = (solAbove.shift <= solBelow.shift) ? solAbove : solBelow;
  else chosen = solAbove || solBelow;

  if (!chosen){
    // Neither side has room to fully clear the labels within the shell —
    // extremely rare (very tall tooltip, dense chart). Fall back to
    // whichever vertical side has more open room, clamped horizontally.
    var ty = (y < shellRect.height / 2) ? tyBelow : tyAbove;
    var top = y + ty, bottom = top + h;
    if (top < plotTopBound) ty += (plotTopBound - top);
    else if (bottom > plotBottomBound) ty -= (bottom - plotBottomBound);
    var tx = txCenter;
    var left = x + tx, right = left + w;
    if (left < plotLeftBound) tx += (plotLeftBound - left);
    else if (right > plotRightBound) tx -= (right - plotRightBound);
    chosen = { ty: ty, tx: tx };
  }

  tooltip.style.transform = 'translate(' + chosen.tx + 'px, ' + chosen.ty + 'px)';
}
function hideTooltip(){
  if (state.isolatedProject && !state.trendMode) return; // keep the tooltip pinned open while a project is isolated (scatter mode only)
  var t = document.getElementById('tooltip'); if (t) t.classList.remove('show');
}

function renderLegend(){
  var legend = document.getElementById('legend');
  if (!legend) return;
  legend.innerHTML = '';
  function addItem(label, color){
    var item = document.createElement('div'); item.className = 'legend-item';
    var sw = document.createElement('span'); sw.className = 'legend-swatch'; sw.style.background = color;
    var txt = document.createElement('span'); txt.textContent = label;
    item.appendChild(sw); item.appendChild(txt);
    legend.appendChild(item);
  }
  addItem('Bom — SPI > 1,00', STATUS_COLOR.good);
  addItem('Atenção — SPI 0,85 a 1,00', STATUS_COLOR.warn);
  addItem('Crítico — SPI < 0,85', STATUS_COLOR.crit);
  var lineItem = document.createElement('div'); lineItem.className = 'legend-item';
  var line = document.createElement('span'); line.className = 'legend-line';
  var ltxt = document.createElement('span'); ltxt.textContent = 'Faixas de SPI (1,00 / 0,85)';
  lineItem.appendChild(line); lineItem.appendChild(ltxt);
  legend.appendChild(lineItem);
}

function populateDatalists(){
  function fill(id, values){
    var dl = document.getElementById(id);
    if (!dl) return;
    dl.innerHTML = '';
    values.forEach(function(v){ var o = document.createElement('option'); o.value = v; dl.appendChild(o); });
  }
  fill('companyList', companies);
  fill('scopeList', scopes);
  fill('projectList', Array.from(new Set(DATA.map(function(d){ return d.project; }))).sort());
  fill('projectCodeList', Array.from(new Set(DATA.map(function(d){ return d.id; }))).filter(Boolean).sort());
}

function currentRows(){
  return DATA.filter(function(d){
    return d.week === state.week && state.companies.has(d.company) && state.scopes.has(d.scope) && !isHiddenRow(d);
  });
}

/* ---------- exclusão de projetos (reversível, vale para todas as semanas) ---------- */
async function loadExcluded(){
  if (!supabaseClient){ excludedProjects = new Set(); endedProjects = {}; return; }
  try {
    var res = await supabaseClient.from('app_state').select('excluded_projects, ended_projects').eq('id', 'global').maybeSingle();
    var arr = (res.data && Array.isArray(res.data.excluded_projects)) ? res.data.excluded_projects : [];
    excludedProjects = new Set(arr);
    var ended = res.data && res.data.ended_projects;
    endedProjects = (ended && typeof ended === 'object' && !Array.isArray(ended)) ? ended : {};
  } catch (e) {
    excludedProjects = new Set();
    endedProjects = {};
  }
}
async function persistExcluded(){
  return await persistState();
}
function updateExcludedButtonLabel(){
  var btn = document.getElementById('btnManageExcluded');
  if (!btn) return;
  var n = excludedProjects.size + Object.keys(endedProjects).length;
  btn.textContent = n ? ('Projetos excluídos / encerrados (' + n + ')') : 'Projetos excluídos / encerrados';
}
async function excludeProject(project){
  excludedProjects.add(project);
  if (state.isolatedProject === project){ state.isolatedProject = null; state.trendMode = false; }
  await persistExcluded();
  updateExcludedButtonLabel();
  render();
  showToast('"' + project + '" foi excluído do painel em todas as semanas. Use "Projetos excluídos" para reincluí-lo.', '');
}
async function endProject(project, fromWeek){
  endedProjects[project] = fromWeek;
  var before = DATA.length;
  DATA = pruneEndedRows(DATA);
  if (DATA.length !== before){ await persistState(); recomputeDerivedLists(); refreshFilterUI(); }
  if (state.isolatedProject === project){ state.isolatedProject = null; state.trendMode = false; }
  await persistExcluded();
  updateExcludedButtonLabel();
  render();
  showToast('"' + project + '" foi encerrado a partir da semana ' + fromWeek + '. O histórico fica até a semana anterior; lançamentos dessa semana em diante foram removidos.', '');
}
async function reopenProject(project){
  delete endedProjects[project];
  await persistExcluded();
  updateExcludedButtonLabel();
  renderExcludedList();
  render();
  showToast('"' + project + '" voltou a aparecer em todas as semanas.', '');
}
async function includeProject(project){
  excludedProjects.delete(project);
  await persistExcluded();
  updateExcludedButtonLabel();
  renderExcludedList();
  render();
  showToast('"' + project + '" foi reincluído no painel.', '');
}

/* ---------- confirmação antes de excluir um projeto ---------- */
var pendingExcludeProject = null;
var pendingExcludeMode = 'exclude';   // 'exclude' (todas as semanas) | 'end' (desta semana em diante)
var pendingEndWeek = null;
function setExcludeConfirmTexts(title, text, yesLabel){
  var titleEl = document.getElementById('excludeConfirmTitle');
  var textEl = document.getElementById('excludeConfirmText');
  var yesBtn = document.getElementById('excludeConfirmYes');
  if (titleEl) titleEl.textContent = title;
  if (textEl) textEl.textContent = text;
  if (yesBtn) yesBtn.textContent = yesLabel;
}
function openExcludeConfirm(project){
  pendingExcludeProject = project;
  pendingExcludeMode = 'exclude';
  setExcludeConfirmTexts(
    'Excluir projeto de todas as semanas?',
    'O projeto "' + project + '" será removido do gráfico, da tabela e dos indicadores em TODAS as semanas, inclusive as anteriores — o histórico e o SPI global das semanas passadas também mudam. Se o projeto só terminou ou saiu do acompanhamento, use "Encerrar" em vez disso. Você pode reincluí-lo depois em "Projetos excluídos / encerrados".',
    'Sim, excluir de todas'
  );
  var overlay = document.getElementById('excludeConfirmOverlay');
  if (overlay) overlay.hidden = false;
}
function openEndConfirm(project, fromWeek){
  pendingExcludeProject = project;
  pendingExcludeMode = 'end';
  pendingEndWeek = fromWeek;
  setExcludeConfirmTexts(
    'Encerrar projeto a partir desta semana?',
    'O projeto "' + project + '" deixa de aparecer a partir da semana ' + fromWeek + ' (inclusive). As semanas anteriores continuam iguais no gráfico, no histórico e no SPI global. Você pode desfazer depois em "Projetos excluídos / encerrados".',
    'Sim, encerrar'
  );
  var overlay = document.getElementById('excludeConfirmOverlay');
  if (overlay) overlay.hidden = false;
}
function closeExcludeConfirm(){
  var overlay = document.getElementById('excludeConfirmOverlay');
  if (overlay) overlay.hidden = true;
  pendingExcludeProject = null;
  pendingEndWeek = null;
}
function initExcludeConfirm(){
  var overlay = document.getElementById('excludeConfirmOverlay');
  if (!overlay) return;
  var noBtn = document.getElementById('excludeConfirmNo');
  var yesBtn = document.getElementById('excludeConfirmYes');
  if (noBtn) noBtn.addEventListener('click', closeExcludeConfirm);
  if (yesBtn) yesBtn.addEventListener('click', function(){
    var p = pendingExcludeProject, mode = pendingExcludeMode, wk = pendingEndWeek;
    closeExcludeConfirm();
    if (!p) return;
    if (mode === 'end' && wk) endProject(p, wk);
    else excludeProject(p);
  });
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closeExcludeConfirm(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !overlay.hidden) closeExcludeConfirm(); });
}
function renderExcludedList(){
  var wrap = document.getElementById('excludedList');
  if (!wrap) return;
  wrap.innerHTML = '';
  var list = Array.from(excludedProjects).sort();
  var endedList = Object.keys(endedProjects).sort();
  if (!list.length && !endedList.length){
    var e = document.createElement('div'); e.className = 'excluded-empty'; e.textContent = 'Nenhum projeto excluído ou encerrado.';
    wrap.appendChild(e);
    return;
  }
  function sectionHead(txt){
    var h = document.createElement('div'); h.className = 'excluded-section'; h.textContent = txt;
    wrap.appendChild(h);
  }
  if (endedList.length){
    sectionHead('Encerrados (somem só a partir da semana indicada)');
    endedList.forEach(function(p){
      var row = document.createElement('div'); row.className = 'excluded-row';
      var name = document.createElement('span'); name.className = 'excluded-name';
      name.textContent = p + ' — a partir de ' + endedProjects[p];
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn small'; btn.textContent = 'Desfazer';
      btn.addEventListener('click', function(){ reopenProject(p); });
      row.appendChild(name); row.appendChild(btn);
      wrap.appendChild(row);
    });
  }
  if (list.length) sectionHead('Excluídos (removidos de todas as semanas)');
  list.forEach(function(p){
    var row = document.createElement('div'); row.className = 'excluded-row';
    var name = document.createElement('span'); name.className = 'excluded-name'; name.textContent = p;
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn small'; btn.textContent = 'Reincluir';
    btn.addEventListener('click', function(){ includeProject(p); });
    row.appendChild(name); row.appendChild(btn);
    wrap.appendChild(row);
  });
}
function openExcludedModal(){
  renderExcludedList();
  var o = document.getElementById('excludedOverlay');
  if (o) o.hidden = false;
}
function closeExcludedModal(){
  var o = document.getElementById('excludedOverlay');
  if (o) o.hidden = true;
}
function initExcludedModal(){
  var btn = document.getElementById('btnManageExcluded');
  if (btn) btn.addEventListener('click', openExcludedModal);
  var closeBtn = document.getElementById('excludedClose');
  if (closeBtn) closeBtn.addEventListener('click', closeExcludedModal);
  var overlay = document.getElementById('excludedOverlay');
  if (overlay) overlay.addEventListener('click', function(e){ if (e.target === overlay) closeExcludedModal(); });
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && overlay && !overlay.hidden) closeExcludedModal();
  });
}

/* ---------- SPI por faixa / por empresa (respeita os filtros e a semana atuais) ---------- */
// nome do projeto + empresa, para os avisos do relatório semanal (ex.: "Swansea Town Offices (JKA)")
function reportProjectWithCompany(d){
  return d.company ? d.project + ' (' + d.company + ')' : d.project;
}
function weightedSpi(list){
  var sumBase = list.reduce(function(a, d){ return a + (Number(d.baseline_duration) || 0); }, 0);
  var sumSched = list.reduce(function(a, d){ return a + (Number(d.schedule_duration) || 0); }, 0);
  return sumSched > 0 ? sumBase / sumSched : null;
}
function spiCell(list){
  var td = document.createElement('td'); td.className = 'num';
  var spi = weightedSpi(list);
  if (spi === null){
    td.textContent = '—';
  } else {
    var span = document.createElement('span'); span.className = 'bd-val ' + statusOf(spi);
    span.textContent = fmtSpi(spi);
    td.appendChild(span);
  }
  return td;
}
/* ---------- relatório semanal (semana atual x semana anterior) ---------- */
function previousWeekOf(weekLabel){
  var idx = weeks.indexOf(weekLabel);
  if (idx <= 0) return null;
  return weeks[idx - 1];
}
function rowsForWeek(weekLabel){
  return DATA.filter(function(d){
    return d.week === weekLabel && state.companies.has(d.company) && state.scopes.has(d.scope) && !isHiddenRow(d);
  });
}
var SPI_EPSILON = 0.0005;
// variação percentual relativa ao SPI anterior: (atual - anterior) / anterior
function pctChange(delta, prev){
  var p = Number(prev);
  if (delta === null || delta === undefined || !p) return null;
  return delta / p * 100;
}
// % físico (pct_complete guardado como fração 0–1): variação em pontos percentuais
function fmtPhysPct(v){
  var n = Number(v);
  if (v === null || v === undefined || isNaN(n)) return '—';
  return Math.round(n * 100) + '%';
}
function fmtPhysDelta(prev, cur){
  var a = Number(prev), b = Number(cur);
  if (prev === null || prev === undefined || cur === null || cur === undefined || isNaN(a) || isNaN(b)) return '—';
  var d = Math.round(b * 100) - Math.round(a * 100);
  return (d > 0 ? '+' : '') + d + ' p.p.';
}
function physLine(item){
  return '% físico: ' + fmtPhysPct(item.prevPct) + ' → ' + fmtPhysPct(item.curPct) + ' (' + fmtPhysDelta(item.prevPct, item.curPct) + ')';
}
function fmtPctChange(delta, prev){
  var pc = pctChange(delta, prev);
  if (pc === null) return '—';
  return (pc > 0 ? '+' : '') + pc.toFixed(1).replace('.', ',') + '%';
}
var REPORT_COMPANY_ORDER = ['JKA', 'Prestige'];
function reportCompanyRank(company){
  var i = REPORT_COMPANY_ORDER.indexOf(String(company || '').trim());
  return i === -1 ? REPORT_COMPANY_ORDER.length : i;
}
function computeWeeklyComparison(currentWeek, previousWeek){
  var curRows = rowsForWeek(currentWeek);
  var prevRows = previousWeek ? rowsForWeek(previousWeek) : [];
  var prevByProject = {};
  prevRows.forEach(function(d){ prevByProject[d.project] = d; });
  var curByProject = {};
  curRows.forEach(function(d){ curByProject[d.project] = d; });

  var improved = [], worsened = [], unchanged = [], onlyInCurrent = [], onlyInPrevious = [];
  curRows.forEach(function(d){
    var prev = prevByProject[d.project];
    if (!prev){ onlyInCurrent.push(d); return; }
    var delta = (Number(d.spi) || 0) - (Number(prev.spi) || 0);
    var item = { project: d.project, company: d.company, prevSpi: prev.spi, curSpi: d.spi, delta: delta, prevPct: prev.pct_complete, curPct: d.pct_complete };
    if (delta > SPI_EPSILON) improved.push(item);
    else if (delta < -SPI_EPSILON) worsened.push(item);
    else unchanged.push(item);
  });
  prevRows.forEach(function(d){
    if (!curByProject[d.project]) onlyInPrevious.push(d);
  });
  // agrupa por empresa (JKA primeiro, depois Prestige, depois outras); dentro de cada empresa, maior variação primeiro
  improved.sort(function(a, b){ return (reportCompanyRank(a.company) - reportCompanyRank(b.company)) || (b.delta - a.delta); });
  worsened.sort(function(a, b){ return (reportCompanyRank(a.company) - reportCompanyRank(b.company)) || (a.delta - b.delta); });

  var curSpi = weightedSpi(curRows);
  var prevSpi = previousWeek ? weightedSpi(prevRows) : null;
  var globalDelta = (curSpi !== null && prevSpi !== null) ? (curSpi - prevSpi) : null;

  // SPI por faixa de % físico (semana anterior x atual) e projetos que mudaram de faixa
  var BAND_ORDER = PCT_BANDS;
  var bandRank = function(b){ var i = BAND_ORDER.indexOf(b); return i < 0 ? 9 : i; };
  var bandChanges = [];
  curRows.forEach(function(d){
    var prev = prevByProject[d.project];
    if (prev && prev.band && d.band && prev.band !== d.band){
      bandChanges.push({ project: d.project, company: d.company, prevBand: prev.band, curBand: d.band, prevSpi: prev.spi, curSpi: d.spi, prevPct: prev.pct_complete, curPct: d.pct_complete });
    }
  });
  bandChanges.sort(function(a, b){ return (reportCompanyRank(a.company) - reportCompanyRank(b.company)) || (bandRank(a.curBand) - bandRank(b.curBand)) || String(a.project).localeCompare(String(b.project)); });
  var bands = BAND_ORDER.map(function(band){
    var cur = curRows.filter(function(d){ return d.band === band; });
    var prv = prevRows.filter(function(d){ return d.band === band; });
    var cs = weightedSpi(cur), ps = previousWeek ? weightedSpi(prv) : null;
    return {
      band: band, curCount: cur.length, prevCount: prv.length, curSpi: cs, prevSpi: ps,
      delta: (cs !== null && ps !== null) ? cs - ps : null,
      entered: bandChanges.filter(function(c){ return c.curBand === band; }).map(function(c){ return c.project; }),
      left: bandChanges.filter(function(c){ return c.prevBand === band; }).map(function(c){ return c.project; })
    };
  });

  return {
    currentWeek: currentWeek,
    previousWeek: previousWeek,
    bands: bands,
    bandChanges: bandChanges,
    curSpi: curSpi,
    prevSpi: prevSpi,
    globalDelta: globalDelta,
    improved: improved,
    worsened: worsened,
    unchanged: unchanged,
    onlyInCurrent: onlyInCurrent,
    onlyInPrevious: onlyInPrevious
  };
}
var lastReport = null;
function renderWeeklyReport(report){
  lastReport = report;
  var subEl = document.getElementById('reportSub');
  if (subEl){
    subEl.textContent = report.previousWeek
      ? 'Comparando a semana ' + report.previousWeek + ' (anterior) com a semana ' + report.currentWeek + ' (atual). Respeita os filtros de empresa/escopo e os projetos excluídos.'
      : 'Não há semana anterior à semana ' + report.currentWeek + ' para comparar.';
  }

  var kpiPrev = document.getElementById('reportKpiPrev');
  var kpiCur = document.getElementById('reportKpiCur');
  var kpiDelta = document.getElementById('reportKpiDelta');
  if (kpiPrev) kpiPrev.textContent = report.prevSpi !== null ? fmtSpi(report.prevSpi) : '—';
  if (kpiCur) kpiCur.textContent = report.curSpi !== null ? fmtSpi(report.curSpi) : '—';
  if (kpiDelta){
    kpiDelta.className = 'report-kpi-value';
    if (report.globalDelta === null){
      kpiDelta.textContent = '—';
    } else {
      var sign = report.globalDelta > 0 ? '+' : '';
      kpiDelta.textContent = sign + fmtSpi(report.globalDelta) + ' (' + fmtPctChange(report.globalDelta, report.prevSpi) + ')';
      if (report.globalDelta > SPI_EPSILON) kpiDelta.classList.add('good');
      else if (report.globalDelta < -SPI_EPSILON) kpiDelta.classList.add('crit');
    }
  }

  var summaryEl = document.getElementById('reportSummary');
  if (summaryEl){
    summaryEl.className = 'report-summary';
    var headline;
    if (report.globalDelta === null){
      summaryEl.classList.add('neutral');
      headline = 'Ainda não há semana anterior para comparar o indicador global.';
    } else if (report.globalDelta > SPI_EPSILON){
      summaryEl.classList.add('good');
      headline = 'O SPI global MELHOROU: de ' + fmtSpi(report.prevSpi) + ' para ' + fmtSpi(report.curSpi) + ' (+' + fmtSpi(report.globalDelta) + ' | ' + fmtPctChange(report.globalDelta, report.prevSpi) + ').';
    } else if (report.globalDelta < -SPI_EPSILON){
      summaryEl.classList.add('crit');
      headline = 'O SPI global PIOROU: de ' + fmtSpi(report.prevSpi) + ' para ' + fmtSpi(report.curSpi) + ' (' + fmtSpi(report.globalDelta) + ' | ' + fmtPctChange(report.globalDelta, report.prevSpi) + ').';
    } else {
      headline = 'O SPI global se manteve estável em ' + fmtSpi(report.curSpi) + '.';
    }
    summaryEl.innerHTML = '';
    var summaryTitle = document.createElement('div');
    summaryTitle.className = 'report-summary-headline';
    summaryTitle.textContent = headline;
    var summarySub = document.createElement('div');
    summarySub.className = 'report-summary-sub';
    summarySub.textContent = report.improved.length + ' projeto(s) melhoraram, ' + report.worsened.length + ' projeto(s) pioraram, ' + report.unchanged.length + ' sem mudança.';
    summaryEl.appendChild(summaryTitle);
    summaryEl.appendChild(summarySub);
  }

  function renderList(containerId, titleId, list, labelWord, cls){
    var titleEl = document.getElementById(titleId);
    if (titleEl) titleEl.textContent = labelWord + ' (' + list.length + ')';
    var wrap = document.getElementById(containerId);
    if (!wrap) return;
    wrap.innerHTML = '';
    if (!list.length){
      var e = document.createElement('div'); e.className = 'report-empty'; e.textContent = 'Nenhum projeto.';
      wrap.appendChild(e);
      return;
    }
    var lastCompany = null;
    list.forEach(function(item){
      if (item.company !== lastCompany){
        lastCompany = item.company;
        var count = list.filter(function(x){ return x.company === item.company; }).length;
        var head = document.createElement('div');
        head.className = 'report-company-head';
        head.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--text-muted);padding:10px 0 4px;border-bottom:1px solid var(--border, rgba(127,127,127,.25));';
        head.textContent = (item.company || 'Sem empresa') + ' (' + count + ')';
        wrap.appendChild(head);
      }
      var row = document.createElement('div'); row.className = 'report-row';
      var name = document.createElement('span'); name.className = 'report-row-name'; name.textContent = item.project + ' (' + item.company + ')';
      var vals = document.createElement('span'); vals.className = 'report-row-vals'; vals.style.textAlign = 'right';
      var sign = item.delta > 0 ? '+' : '';
      vals.innerHTML = fmtSpi(item.prevSpi) + ' <span class="report-arrow">&rarr;</span> ' + fmtSpi(item.curSpi) + ' <span class="report-delta ' + cls + '">(' + sign + fmtSpi(item.delta) + ' | ' + fmtPctChange(item.delta, item.prevSpi) + ')</span>';
      var physEl = document.createElement('span');
      physEl.className = 'report-row-phys';
      physEl.style.cssText = 'display:block;font-size:11px;color:var(--text-muted);text-align:right;margin-top:2px;';
      physEl.textContent = physLine(item);
      vals.appendChild(physEl);
      row.appendChild(name); row.appendChild(vals);
      wrap.appendChild(row);
    });
  }
  renderList('reportImprovedList', 'reportImprovedTitle', report.improved, 'Melhoraram', 'good');
  renderList('reportWorsenedList', 'reportWorsenedTitle', report.worsened, 'Pioraram', 'crit');

  renderReportBands(report);

  var notesEl = document.getElementById('reportNotes');
  if (notesEl){
    var notes = [];
    if (report.onlyInCurrent.length) notes.push(report.onlyInCurrent.length + ' projeto(s) novo(s) nesta semana (sem SPI anterior para comparar): ' + report.onlyInCurrent.map(reportProjectWithCompany).join(', ') + '.');
    if (report.onlyInPrevious.length) notes.push(report.onlyInPrevious.length + ' projeto(s) da semana anterior não aparecem nesta semana: ' + report.onlyInPrevious.map(reportProjectWithCompany).join(', ') + '.');
    notesEl.textContent = notes.join(' ');
    notesEl.hidden = !notes.length;
  }
}
function fmtSignedSpi(v){ return v === null || v === undefined ? '—' : (v > 0 ? '+' : '') + fmtSpi(v); }
// bloco "SPI por faixa de % físico" + "Projetos que mudaram de faixa" no modal do relatório
function renderReportBands(report){
  var box = document.getElementById('reportBands');
  if (!box){
    box = document.createElement('div');
    box.id = 'reportBands';
    box.style.cssText = 'margin-top:18px;';
    var cols = document.querySelector('#reportOverlay .report-columns');
    if (cols && cols.parentNode) cols.parentNode.insertBefore(box, cols.nextSibling);
    else return;
  }
  box.innerHTML = '';
  var esc = function(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var spiSpan = function(v){ return v === null || v === undefined ? '—' : '<span class="bd-val ' + statusOf(v) + '">' + fmtSpi(v) + '</span>'; };
  var deltaSpan = function(d, prev){
    if (d === null || d === undefined) return '—';
    var cls = d > SPI_EPSILON ? 'good' : (d < -SPI_EPSILON ? 'crit' : '');
    return '<span class="report-delta ' + cls + '">' + fmtSignedSpi(d) + ' (' + fmtPctChange(d, prev) + ')</span>';
  };
  var html = '<div class="report-col-title">SPI por faixa de % físico concluído</div>'
    + '<table class="mini-table" style="width:100%"><thead><tr><th>Faixa</th><th class="num">Proj. ant.</th><th class="num">SPI ant.</th><th class="num">Proj. atual</th><th class="num">SPI atual</th><th class="num">Variação</th></tr></thead><tbody>';
  report.bands.forEach(function(b){
    var moves = [];
    if (b.entered.length) moves.push('entraram: ' + b.entered.map(esc).join(', '));
    if (b.left.length) moves.push('saíram: ' + b.left.map(esc).join(', '));
    html += '<tr><td>' + esc(b.band) + '</td><td class="num">' + (report.previousWeek ? b.prevCount : '—') + '</td><td class="num">' + spiSpan(b.prevSpi) + '</td><td class="num">' + b.curCount + '</td><td class="num">' + spiSpan(b.curSpi) + '</td><td class="num">' + deltaSpan(b.delta, b.prevSpi) + '</td></tr>';
    if (moves.length) html += '<tr><td colspan="6" style="font-size:11px;color:var(--text-muted);padding-top:0">' + moves.join(' · ') + '</td></tr>';
  });
  html += '</tbody></table>';
  html += '<div class="report-col-title" style="margin-top:16px">Projetos que mudaram de faixa (' + report.bandChanges.length + ')</div>';
  if (!report.bandChanges.length){
    html += '<div class="report-empty">Nenhum projeto mudou de faixa.</div>';
  } else {
    html += '<div class="report-list">';
    report.bandChanges.forEach(function(c){
      var d = (Number(c.curSpi) || 0) - (Number(c.prevSpi) || 0);
      html += '<div class="report-row"><span class="report-row-name">' + esc(c.project) + ' (' + esc(c.company) + ')<span style="display:block;font-size:11px;color:var(--text-muted);margin-top:2px">' + esc(c.prevBand) + ' &rarr; ' + esc(c.curBand) + '</span></span>'
        + '<span class="report-row-vals" style="text-align:right">' + fmtSpi(c.prevSpi) + ' <span class="report-arrow">&rarr;</span> ' + fmtSpi(c.curSpi) + ' ' + deltaSpan(d, c.prevSpi)
        + '<span style="display:block;font-size:11px;color:var(--text-muted);margin-top:2px">' + esc(physLine(c)) + '</span></span></div>';
    });
    html += '</div>';
  }
  box.innerHTML = html;
}
function buildReportText(report){
  var lines = [];
  lines.push('RELATÓRIO SEMANAL — SPI');
  lines.push('Semana atual: ' + report.currentWeek + (report.previousWeek ? ' | Semana anterior: ' + report.previousWeek : ' | Sem semana anterior para comparar'));
  lines.push('');
  if (report.globalDelta === null){
    lines.push('SPI global atual: ' + (report.curSpi !== null ? fmtSpi(report.curSpi) : '—') + ' (sem semana anterior para comparar)');
  } else {
    var trend = report.globalDelta > SPI_EPSILON ? 'MELHOROU' : (report.globalDelta < -SPI_EPSILON ? 'PIOROU' : 'ESTÁVEL');
    lines.push('Indicador global: ' + trend);
    lines.push('SPI semana anterior: ' + fmtSpi(report.prevSpi));
    lines.push('SPI semana atual: ' + fmtSpi(report.curSpi));
    lines.push('Variação: ' + (report.globalDelta > 0 ? '+' : '') + fmtSpi(report.globalDelta) + ' (' + fmtPctChange(report.globalDelta, report.prevSpi) + ')');
  }
  lines.push('');
  lines.push('RESUMO: ' + report.improved.length + ' projeto(s) melhoraram, ' + report.worsened.length + ' projeto(s) pioraram, ' + report.unchanged.length + ' sem mudança.');
  lines.push('');
  lines.push('PROJETOS QUE MELHORARAM (' + report.improved.length + ')');
  if (!report.improved.length) lines.push('  Nenhum.');
  report.improved.forEach(function(item){
    lines.push('  - ' + item.project + ' (' + item.company + '): ' + fmtSpi(item.prevSpi) + ' -> ' + fmtSpi(item.curSpi) + ' (+' + fmtSpi(item.delta) + ' | ' + fmtPctChange(item.delta, item.prevSpi) + ') | ' + physLine(item));
  });
  lines.push('');
  lines.push('PROJETOS QUE PIORARAM (' + report.worsened.length + ')');
  if (!report.worsened.length) lines.push('  Nenhum.');
  report.worsened.forEach(function(item){
    lines.push('  - ' + item.project + ' (' + item.company + '): ' + fmtSpi(item.prevSpi) + ' -> ' + fmtSpi(item.curSpi) + ' (' + fmtSpi(item.delta) + ' | ' + fmtPctChange(item.delta, item.prevSpi) + ') | ' + physLine(item));
  });
  if (report.bands){
    lines.push('');
    lines.push('SPI POR FAIXA DE % FÍSICO');
    report.bands.forEach(function(b){
      lines.push('  - ' + b.band + ': ' + (b.prevSpi !== null ? fmtSpi(b.prevSpi) : '—') + ' (' + b.prevCount + ' proj.) -> ' + (b.curSpi !== null ? fmtSpi(b.curSpi) : '—') + ' (' + b.curCount + ' proj.) | Variação: ' + fmtSignedSpi(b.delta) + ' (' + fmtPctChange(b.delta, b.prevSpi) + ')'
        + (b.entered.length ? ' | Entraram: ' + b.entered.join(', ') : '') + (b.left.length ? ' | Saíram: ' + b.left.join(', ') : ''));
    });
    lines.push('');
    lines.push('PROJETOS QUE MUDARAM DE FAIXA (' + report.bandChanges.length + ')');
    if (!report.bandChanges.length) lines.push('  Nenhum.');
    report.bandChanges.forEach(function(c){
      var d = (Number(c.curSpi) || 0) - (Number(c.prevSpi) || 0);
      lines.push('  - ' + c.project + ' (' + c.company + '): ' + c.prevBand + ' -> ' + c.curBand + ' | SPI ' + fmtSpi(c.prevSpi) + ' -> ' + fmtSpi(c.curSpi) + ' (' + fmtSignedSpi(d) + ') | ' + physLine(c));
    });
  }
  if (report.onlyInCurrent.length){
    lines.push('');
    lines.push('PROJETOS NOVOS NESTA SEMANA (sem SPI anterior): ' + report.onlyInCurrent.map(reportProjectWithCompany).join(', '));
  }
  if (report.onlyInPrevious.length){
    lines.push('');
    lines.push('PROJETOS DA SEMANA ANTERIOR NÃO PRESENTES NESTA SEMANA: ' + report.onlyInPrevious.map(reportProjectWithCompany).join(', '));
  }
  lines.push('');
  lines.push('Gerado em ' + new Date().toLocaleString('pt-BR') + '.');
  return lines.join('\n');
}
/* ---------- geração do .xlsx do relatório (zip minimalista, sem bibliotecas externas) ---------- */
function xmlEscape(s){
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function colLetter(idx){
  var s = '';
  idx = idx + 1;
  while (idx > 0){
    var rem = (idx - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    idx = Math.floor((idx - 1) / 26);
  }
  return s;
}
function crc32(bytes){
  var table = crc32._table;
  if (!table){
    table = [];
    for (var n = 0; n < 256; n++){
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    crc32._table = table;
  }
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xFF];
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function dosDateTime(d){
  var year = Math.max(d.getFullYear(), 1980);
  var time = ((d.getHours() & 0x1F) << 11) | ((d.getMinutes() & 0x3F) << 5) | (Math.floor(d.getSeconds() / 2) & 0x1F);
  var date = (((year - 1980) & 0x7F) << 9) | (((d.getMonth() + 1) & 0xF) << 5) | (d.getDate() & 0x1F);
  return { time: time & 0xFFFF, date: date & 0xFFFF };
}
function u16le(n){ return [n & 0xFF, (n >>> 8) & 0xFF]; }
function u32le(n){ return [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF]; }
function makeZip(entries){
  var encoder = new TextEncoder();
  var chunks = [];
  var centralChunks = [];
  var offset = 0;
  var dt = dosDateTime(new Date());

  entries.forEach(function(entry){
    var nameBytes = encoder.encode(entry.name);
    var dataBytes = encoder.encode(entry.text);
    var crc = crc32(dataBytes);

    var local = [].concat(
      [0x50, 0x4B, 0x03, 0x04],
      u16le(20), u16le(0), u16le(0),
      u16le(dt.time), u16le(dt.date),
      u32le(crc), u32le(dataBytes.length), u32le(dataBytes.length),
      u16le(nameBytes.length), u16le(0)
    );
    var localHeader = new Uint8Array(local);
    chunks.push(localHeader, nameBytes, dataBytes);

    var central = [].concat(
      [0x50, 0x4B, 0x01, 0x02],
      u16le(20), u16le(20), u16le(0), u16le(0),
      u16le(dt.time), u16le(dt.date),
      u32le(crc), u32le(dataBytes.length), u32le(dataBytes.length),
      u16le(nameBytes.length), u16le(0), u16le(0),
      u16le(0), u16le(0), u32le(0),
      u32le(offset)
    );
    centralChunks.push(new Uint8Array(central), nameBytes);

    offset += localHeader.length + nameBytes.length + dataBytes.length;
  });

  var centralStart = offset;
  var centralSize = 0;
  centralChunks.forEach(function(c){ centralSize += c.length; });

  var end = new Uint8Array([].concat(
    [0x50, 0x4B, 0x05, 0x06],
    u16le(0), u16le(0),
    u16le(entries.length), u16le(entries.length),
    u32le(centralSize), u32le(centralStart),
    u16le(0)
  ));

  var all = chunks.concat(centralChunks, [end]);
  return new Blob(all, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function xlsxRow(rowIndex, values){
  var cells = values.map(function(v, i){
    var ref = colLetter(i) + rowIndex;
    if (v === null || v === undefined || v === '') return '<c r="' + ref + '"/>';
    return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(v) + '</t></is></c>';
  }).join('');
  return '<row r="' + rowIndex + '">' + cells + '</row>';
}
function buildReportXlsxBlob(report){
  var rows = [];
  function addRow(cells){ rows.push(cells); }
  addRow(['RELATÓRIO SEMANAL — SPI']);
  addRow(['Semana atual', report.currentWeek]);
  addRow(['Semana anterior', report.previousWeek || '—']);
  addRow([]);
  if (report.globalDelta === null){
    addRow(['SPI global atual', report.curSpi !== null ? fmtSpi(report.curSpi) : '—']);
    addRow(['Observação', 'Sem semana anterior para comparar']);
  } else {
    var trend = report.globalDelta > SPI_EPSILON ? 'MELHOROU' : (report.globalDelta < -SPI_EPSILON ? 'PIOROU' : 'ESTÁVEL');
    addRow(['Indicador global', trend]);
    addRow(['SPI semana anterior', fmtSpi(report.prevSpi)]);
    addRow(['SPI semana atual', fmtSpi(report.curSpi)]);
    addRow(['Variação', (report.globalDelta > 0 ? '+' : '') + fmtSpi(report.globalDelta)]);
    addRow(['Variação %', fmtPctChange(report.globalDelta, report.prevSpi)]);
  }
  addRow([]);
  addRow(['Resumo', report.improved.length + ' melhoraram, ' + report.worsened.length + ' pioraram, ' + report.unchanged.length + ' sem mudança']);
  addRow([]);
  addRow(['Projetos que melhoraram (' + report.improved.length + ')']);
  addRow(['Projeto', 'Empresa', 'SPI anterior', 'SPI atual', 'Variação', 'Variação %', '% físico anterior', '% físico atual', 'Variação % físico']);
  if (!report.improved.length) addRow(['Nenhum']);
  report.improved.forEach(function(item){
    addRow([item.project, item.company, fmtSpi(item.prevSpi), fmtSpi(item.curSpi), '+' + fmtSpi(item.delta), fmtPctChange(item.delta, item.prevSpi), fmtPhysPct(item.prevPct), fmtPhysPct(item.curPct), fmtPhysDelta(item.prevPct, item.curPct)]);
  });
  addRow([]);
  addRow(['Projetos que pioraram (' + report.worsened.length + ')']);
  addRow(['Projeto', 'Empresa', 'SPI anterior', 'SPI atual', 'Variação', 'Variação %', '% físico anterior', '% físico atual', 'Variação % físico']);
  if (!report.worsened.length) addRow(['Nenhum']);
  report.worsened.forEach(function(item){
    addRow([item.project, item.company, fmtSpi(item.prevSpi), fmtSpi(item.curSpi), fmtSpi(item.delta), fmtPctChange(item.delta, item.prevSpi), fmtPhysPct(item.prevPct), fmtPhysPct(item.curPct), fmtPhysDelta(item.prevPct, item.curPct)]);
  });
  if (report.bands){
    addRow([]);
    addRow(['SPI por faixa de % físico']);
    addRow(['Faixa', 'Projetos ant.', 'SPI anterior', 'Projetos atual', 'SPI atual', 'Variação', 'Variação %', 'Entraram', 'Saíram']);
    report.bands.forEach(function(b){
      addRow([b.band, String(b.prevCount), b.prevSpi !== null ? fmtSpi(b.prevSpi) : '—', String(b.curCount), b.curSpi !== null ? fmtSpi(b.curSpi) : '—', fmtSignedSpi(b.delta), fmtPctChange(b.delta, b.prevSpi), b.entered.join(', '), b.left.join(', ')]);
    });
    addRow([]);
    addRow(['Projetos que mudaram de faixa (' + report.bandChanges.length + ')']);
    addRow(['Projeto', 'Empresa', 'Faixa anterior', 'Faixa atual', 'SPI anterior', 'SPI atual', 'Variação', '% físico anterior', '% físico atual']);
    if (!report.bandChanges.length) addRow(['Nenhum']);
    report.bandChanges.forEach(function(c){
      var d = (Number(c.curSpi) || 0) - (Number(c.prevSpi) || 0);
      addRow([c.project, c.company, c.prevBand, c.curBand, fmtSpi(c.prevSpi), fmtSpi(c.curSpi), fmtSignedSpi(d), fmtPhysPct(c.prevPct), fmtPhysPct(c.curPct)]);
    });
  }
  if (report.onlyInCurrent.length){
    addRow([]);
    addRow(['Projetos novos nesta semana (sem SPI anterior)']);
    report.onlyInCurrent.forEach(function(d){ addRow([d.project, d.company]); });
  }
  if (report.onlyInPrevious.length){
    addRow([]);
    addRow(['Projetos da semana anterior não presentes nesta semana']);
    report.onlyInPrevious.forEach(function(d){ addRow([d.project, d.company]); });
  }
  addRow([]);
  addRow(['Gerado em', new Date().toLocaleString('pt-BR')]);

  var sheetXml = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'];
  rows.forEach(function(cells, i){ sheetXml.push(xlsxRow(i + 1, cells)); });
  sheetXml.push('</sheetData></worksheet>');

  var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>';
  var rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  var workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="Relatório" sheetId="1" r:id="rId1"/></sheets></workbook>';
  var workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';
  var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  return makeZip([
    { name: '[Content_Types].xml', text: contentTypes },
    { name: '_rels/.rels', text: rootRels },
    { name: 'xl/workbook.xml', text: workbook },
    { name: 'xl/_rels/workbook.xml.rels', text: workbookRels },
    { name: 'xl/styles.xml', text: styles },
    { name: 'xl/worksheets/sheet1.xml', text: sheetXml.join('') }
  ]);
}
async function exportReport(){
  if (!lastReport) return;
  var xlsxFilename = 'relatorio-semanal-spi-' + lastReport.currentWeek + '.xlsx';

  // O recurso "downloads" do Artifact só libera uma lista fixa de extensões, e
  // .xlsx não está nela — então, quando o painel roda dentro dessa visualização,
  // caímos para o relatório em texto (sempre permitido) em vez do Excel.
  if (window.claude && typeof window.claude.use === 'function'){
    var downloads = null;
    try { downloads = await window.claude.use('downloads'); } catch (e) { downloads = null; }
    if (downloads && typeof downloads.save === 'function'){
      try {
        await downloads.save({ filename: 'relatorio-semanal-spi-' + lastReport.currentWeek + '.txt', data: buildReportText(lastReport) });
        showToast('Este modo de visualização não libera o formato Excel; o relatório foi exportado em texto.', 'warn');
      } catch (err) {
        if (!err || err.code !== 'declined'){
          showToast('Não foi possível exportar o relatório agora. Tente novamente em instantes.', 'error');
        }
      }
      return;
    }
  }

  var blob = buildReportXlsxBlob(lastReport);
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = xlsxFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  showToast('Relatório exportado em Excel (.xlsx).', '');
}
function openWeeklyReport(){
  if (!state.week){ showToast('Selecione uma semana para gerar o relatório.', 'warn'); return; }
  var prevWeek = previousWeekOf(state.week);
  var report = computeWeeklyComparison(state.week, prevWeek);
  renderWeeklyReport(report);
  var overlay = document.getElementById('reportOverlay');
  if (overlay) overlay.hidden = false;
}
function closeWeeklyReport(){
  var overlay = document.getElementById('reportOverlay');
  if (overlay) overlay.hidden = true;
}
function initWeeklyReport(){
  var btn = document.getElementById('btnWeeklyReport');
  if (btn) btn.addEventListener('click', openWeeklyReport);
  var closeBtn = document.getElementById('reportClose');
  if (closeBtn) closeBtn.addEventListener('click', closeWeeklyReport);
  var closeBtn2 = document.getElementById('reportCloseBtn');
  if (closeBtn2) closeBtn2.addEventListener('click', closeWeeklyReport);
  var exportBtn = document.getElementById('btnExportReport');
  if (exportBtn) exportBtn.addEventListener('click', exportReport);
  var overlay = document.getElementById('reportOverlay');
  if (overlay) overlay.addEventListener('click', function(e){ if (e.target === overlay) closeWeeklyReport(); });
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && overlay && !overlay.hidden) closeWeeklyReport();
  });
}

/* ---------- Análise de impacto no SPI ----------
   Mostra quais projetos geraram a variação do SPI Global entre a semana escolhida e a anterior.
   SPI Global = Σ baseline ÷ Σ duração do schedule. A contribuição de cada projeto é
     ((baseline atual − baseline anterior) − SPI Global anterior × (duração atual − duração anterior)) ÷ Σ duração atual
   (projeto ausente numa das semanas conta como 0), e a soma das contribuições é exatamente a variação do Global.
   Visão Geral (todas as empresas) ou por empresa; ignora os filtros do painel e respeita projetos excluídos/encerrados. */
var IMPACT_WEEK_DAYS = 5; // dias úteis em uma semana de schedule
var impactState = { week: null, company: 'Geral' };
/* PM do projeto na Análise de impacto: nome do cadastro de PMs (pelo e-mail do lançamento mais recente); sem cadastro, o
   nome gravado no lançamento. Aparece na linha de baixo do nome do projeto, junto da empresa na visão Todas. */
function impactPmOf(project){
  var rows = DATA.filter(function(d){ return d.project === project && (d.pm_email || d.pm_name); })
    .sort(function(a, b){ return String(b.week).localeCompare(String(a.week)); });
  if (!rows.length) return '';
  var r = rows[0], e = String(r.pm_email || '').trim().toLowerCase();
  var reg = e ? PM_REGISTRY.filter(function(p){ return String(p.email || '').trim().toLowerCase() === e; })[0] : null;
  return (reg && reg.name) || r.pm_name || '';
}
function impactSubline(i, showCo){
  var pm = impactPmOf(i.project), parts = [];
  if (showCo) parts.push(impactEsc(i.company));
  if (pm) parts.push('PM: ' + impactEsc(pm));
  return parts.length ? '<div class="ir-muted">' + parts.join(' · ') + '</div>' : '';
}
function impactEsc(t){ return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function impactNum(v, dec){ return (Math.abs(v) < Math.pow(10, -dec) / 2 ? 0 : v).toFixed(dec).replace('.', ','); }
function impactSigned(v, dec){ var s = impactNum(Math.abs(v), dec); return (v > 0 && s !== impactNum(0, dec) ? '+' : (v < 0 && s !== impactNum(0, dec) ? '−' : '')) + s; }
function impactDays(v){ var r = Math.round(v * 10) / 10; return impactSigned(r, r % 1 === 0 ? 0 : 1); }
function impactPct(v){ return v === null || v === undefined || isNaN(v) ? '—' : Math.round(v * 100) + '%'; }
function impactStatusLabel(spi){ var s = statusOf(spi); return s === 'good' ? 'Bom' : (s === 'warn' ? 'Atenção' : 'Crítico'); }
function impactRows(week, company){
  return DATA.filter(function(d){ return d.week === week && !isHiddenRow(d) && (company === 'Geral' || d.company === company); });
}
function impactRefDate(week){
  var cnt = {}, ref = '';
  DATA.forEach(function(d){ if (d.week === week && d.date){ cnt[d.date] = (cnt[d.date] || 0) + 1; if (!ref || cnt[d.date] > cnt[ref]) ref = d.date; } });
  return ref ? fmtDateMDY(ref) : '';
}
function impactCompanies(){
  var set = {};
  DATA.forEach(function(d){ if (d.company) set[d.company] = true; });
  return Object.keys(set).sort(function(a, b){ return (reportCompanyRank(a) - reportCompanyRank(b)) || a.localeCompare(b); });
}
function computeImpact(week, company){
  var prevWeek = previousWeekOf(week);
  var cur = impactRows(week, company);
  var prev = prevWeek ? impactRows(prevWeek, company) : [];
  var sum = function(list, k){ return list.reduce(function(a, d){ return a + (Number(d[k]) || 0); }, 0); };
  var Bp = sum(prev, 'baseline_duration'), Sp = sum(prev, 'schedule_duration');
  var Bc = sum(cur, 'baseline_duration'), Sc = sum(cur, 'schedule_duration');
  var Gp = Sp > 0 ? Bp / Sp : null, Gc = Sc > 0 ? Bc / Sc : null;
  var res = { week: week, prevWeek: prevWeek, company: company, Gp: Gp, Gc: Gc, dG: (Gp !== null && Gc !== null) ? Gc - Gp : null, curCount: cur.length, items: [] };
  if (res.dG === null) return res;
  var byP = {}, byC = {};
  prev.forEach(function(d){ byP[d.project] = d; });
  cur.forEach(function(d){ byC[d.project] = d; });
  var names = Object.keys(byP).concat(Object.keys(byC).filter(function(n){ return !byP[n]; }));
  names.forEach(function(n){
    var p = byP[n], c = byC[n];
    var bP = p ? Number(p.baseline_duration) || 0 : 0, sP = p ? Number(p.schedule_duration) || 0 : 0;
    var bC = c ? Number(c.baseline_duration) || 0 : 0, sC = c ? Number(c.schedule_duration) || 0 : 0;
    var it = {
      project: n, company: (c || p).company, kind: !p ? 'new' : (!c ? 'left' : 'common'),
      spiP: p ? Number(p.spi) : null, spiC: c ? Number(c.spi) : null,
      pctP: p ? Number(p.pct_complete) : null, pctC: c ? Number(c.pct_complete) : null,
      bP: bP, bC: bC, sP: sP, sC: sC,
      dB: (p && c) ? bC - bP : 0, dS: (p && c) ? sC - sP : 0,
      impact: ((bC - bP) - Gp * (sC - sP)) / Sc
    };
    it.dSpi = (p && c) ? it.spiC - it.spiP : null;
    it.dPP = (p && c) ? Math.round(it.pctC * 100) - Math.round(it.pctP * 100) : null;
    // rebaseline puro (baseline e término andaram juntos): não é prazo escorregando nem recuperado
    it.rebase = it.kind === 'common' && Math.abs(it.dB) > 0.005 && Math.abs(it.dB - it.dS) < 0.05;
    it.slipImpact = it.kind === 'common' && !it.rebase ? -Gp * it.dS / Sc : 0;
    it.baseImpact = it.kind === 'common' ? (it.rebase ? it.impact : it.dB / Sc) : 0;
    it.diag = impactDiagnosis(it, Gp);
    res.items.push(it);
  });
  var common = res.items.filter(function(i){ return i.kind === 'common'; });
  var moved = common.filter(function(i){ return !i.rebase && Math.abs(i.dS) >= 0.05; });
  res.slipDays = moved.reduce(function(a, i){ return a + Math.max(i.dS, 0); }, 0);
  res.recDays = moved.reduce(function(a, i){ return a + Math.min(i.dS, 0); }, 0);
  res.slipCount = moved.filter(function(i){ return i.dS > 0; }).length;
  res.recCount = moved.filter(function(i){ return i.dS < 0; }).length;
  res.slipPart = common.reduce(function(a, i){ return a + i.slipImpact; }, 0);
  res.basePart = common.reduce(function(a, i){ return a + i.baseImpact; }, 0);
  res.changedBase = common.filter(function(i){ return Math.abs(i.dB) > 0.005; });
  res.entered = res.items.filter(function(i){ return i.kind === 'new'; });
  res.left = res.items.filter(function(i){ return i.kind === 'left'; });
  res.compPart = res.entered.concat(res.left).reduce(function(a, i){ return a + i.impact; }, 0);
  res.comp = res.entered.concat(res.left).sort(function(a, b){ return Math.abs(b.impact) - Math.abs(a.impact); });
  // desempenho = só os projetos presentes nas duas semanas (sem o efeito de quem entrou/saiu do cálculo)
  res.perfPart = common.reduce(function(a, i){ return a + i.impact; }, 0);
  // mudanças de faixa (Bom / Atenção / Crítico) entre as duas semanas, só projetos presentes nas duas
  var bandRank = { good: 0, warn: 1, crit: 2 };
  res.bandChanges = common.filter(function(i){ return statusOf(i.spiP) !== statusOf(i.spiC); }).map(function(i){
    i.bandFrom = statusOf(i.spiP); i.bandTo = statusOf(i.spiC); i.bandDir = bandRank[i.bandTo] - bandRank[i.bandFrom];
    return i;
  }).sort(function(x, y){
    var wx = x.bandDir > 0 ? 0 : 1, wy = y.bandDir > 0 ? 0 : 1;
    return (wx - wy) || (wx === 0 ? (bandRank[y.bandTo] - bandRank[x.bandTo]) || (y.bandDir - x.bandDir) : (bandRank[x.bandTo] - bandRank[y.bandTo]) || (x.bandDir - y.bandDir)) || (x.dSpi - y.dSpi) || x.project.localeCompare(y.project);
  });
  // mesma régua dos términos: mudança de término menor que 0,05 dia (arredonda para 0 d) não conta como piora/melhora
  var spiMoved = common.filter(function(i){ return Math.abs(i.dS) >= 0.05 || Math.abs(i.dB) > 0.005; });
  // números exibidos com 3 casas (padrão do SPI) e que fecham a soma: total = desempenho + entradas/saídas
  var r3 = function(v){ return Math.round(v * 1000) / 1000; };
  res.dShow = r3(r3(Gc) - r3(Gp));
  res.compShow = r3(res.compPart);
  res.perfShow = r3(res.dShow - res.compShow);
  res.baseShow = r3(res.basePart);
  res.slipShow = r3(res.perfShow - res.baseShow);
  res.worse = spiMoved.filter(function(i){ return i.dSpi < -SPI_EPSILON; }).length;
  res.better = spiMoved.filter(function(i){ return i.dSpi > SPI_EPSILON; }).length;
  // direção principal = a do desempenho dos projetos acompanhados nas duas semanas (queda, se praticamente estável);
  // entradas/saídas do cálculo ficam num quadro à parte, porque não são desempenho de prazo
  var down = res.perfPart <= SPI_EPSILON;
  var EPS = 0.000005;
  var main = common.filter(function(i){ return down ? i.impact < -EPS : i.impact > EPS; }).sort(function(a, b){ return Math.abs(b.impact) - Math.abs(a.impact); });
  var mainTotal = main.reduce(function(a, i){ return a + i.impact; }, 0);
  var top = [], acc = 0;
  main.forEach(function(i){
    if (top.length < 3 || (top.length < 10 && Math.abs(acc) < Math.abs(mainTotal) * 0.7)){ top.push(i); acc += i.impact; }
  });
  res.down = down;
  res.top = top;
  res.gross = mainTotal; // queda (ou alta) bruta: soma só dos projetos que puxaram na direção do Global
  res.topShare = Math.abs(mainTotal) > EPS ? acc / mainTotal : null;
  res.rest = main.slice(top.length);
  res.opposite = common.filter(function(i){ return down ? i.impact > EPS : i.impact < -EPS; }).sort(function(a, b){ return Math.abs(b.impact) - Math.abs(a.impact); });
  res.neutral = common.filter(function(i){ return Math.abs(i.impact) <= EPS; });
  // projetos que mais pesam no SPI Global pelo atraso ACUMULADO (não pela variação da semana):
  // ganho = quanto o Global subiria se o término do projeto voltasse para a baseline (duração do schedule = baseline)
  res.drag = cur.map(function(d){
    var b = Number(d.baseline_duration) || 0, sd = Number(d.schedule_duration) || 0, gap = sd - b;
    if (gap <= 0.005) return null;
    var it = res.items.filter(function(i){ return i.project === d.project; })[0] || {};
    return { project: d.project, company: d.company, spi: Number(d.spi), pct: Number(d.pct_complete), gap: gap, dS: it.kind === 'common' ? it.dS : null,
      gain: Bc / (Sc - gap) - Gc };
  }).filter(Boolean).sort(function(a, b){ return b.gain - a.gain; });
  res.dragTotalGap = res.drag.reduce(function(a, x){ return a + x.gap; }, 0);
  res.dragTop = res.drag.slice(0, 10);
  var topGap = res.dragTop.reduce(function(a, x){ return a + x.gap; }, 0);
  res.dragTopGlobal = Sc - topGap > 0 ? Bc / (Sc - topGap) : null;
  // reta final: projetos Críticos da faixa 95-100% de físico — quanto o Global mudaria se já estivessem concluídos (saíssem do cálculo).
  // Contribuição de cada um = (Global atual × duração do schedule − baseline) ÷ (Σ duração − Σ duração dos projetos da reta final):
  // é aditiva, então a soma das contribuições é exatamente a variação do Global sem esses projetos.
  var tailRows = cur.filter(function(d){ return impactIsTail(d) && statusOf(Number(d.spi)) === 'crit'; });
  var tB = sum(tailRows, 'baseline_duration'), tS = sum(tailRows, 'schedule_duration');
  res.tail = null;
  if (tailRows.length && Sc - tS > 0){
    var Gt = (Bc - tB) / (Sc - tS);
    var r3t = function(v){ return Math.round(v * 1000) / 1000; };
    var titems = tailRows.map(function(d){
      var b = Number(d.baseline_duration) || 0, sd = Number(d.schedule_duration) || 0;
      return { project: d.project, company: d.company, spi: Number(d.spi), pct: Number(d.pct_complete), b: b, s: sd, gap: sd - b,
        contrib: (Gc * sd - b) / (Sc - tS), stuck: impactWeeksStuck(d.project, week, company) };
    });
    // números com 3 casas que fecham a soma (maior resto vai para o maior impacto)
    var tShow = r3t(r3t(Gt) - r3t(Gc));
    titems.forEach(function(x){ x.show = r3t(x.contrib); });
    var resid = r3t(tShow - titems.reduce(function(a, x){ return a + x.show; }, 0));
    if (Math.abs(resid) >= 0.0005){
      var big = titems.slice().sort(function(a, b){ return Math.abs(b.contrib) - Math.abs(a.contrib); })[0];
      big.show = r3t(big.show + resid);
    }
    var groups = impactCompanies().map(function(co){
      var list = titems.filter(function(x){ return x.company === co; }).sort(function(a, b){ return b.show - a.show || b.pct - a.pct || a.project.localeCompare(b.project); });
      if (!list.length) return null;
      var pc = cur.filter(function(d){ return d.company === co; });
      var cB = sum(pc, 'baseline_duration'), cS = sum(pc, 'schedule_duration');
      var lB = list.reduce(function(a, x){ return a + x.b; }, 0), lS = list.reduce(function(a, x){ return a + x.s; }, 0);
      return { company: co, items: list, show: r3t(list.reduce(function(a, x){ return a + x.show; }, 0)),
        spiCo: cS > 0 ? cB / cS : null, spiCoWithout: cS - lS > 0 ? (cB - lB) / (cS - lS) : null, countCo: pc.length };
    }).filter(Boolean);
    res.tail = { Gt: Gt, show: tShow, count: titems.length, groups: groups, spiTail: tS > 0 ? tB / tS : null, tB: tB, tS: tS, gap: titems.reduce(function(a, x){ return a + Math.max(x.gap, 0); }, 0),
      stuckCount: titems.filter(function(x){ return x.stuck >= 1; }).length };
  }
  // todos os projetos da faixa 95-100% (qualquer status): SPI de cada um e SPI do grupo (Σ baseline ÷ Σ duração do schedule)
  var allTail = cur.filter(function(d){ return impactIsTail(d); });
  res.tailAll = null;
  if (allTail.length){
    var aB = sum(allTail, 'baseline_duration'), aS = sum(allTail, 'schedule_duration');
    res.tailAll = { spi: aS > 0 ? aB / aS : null, b: aB, s: aS, count: allTail.length, Gwithout: Sc - aS > 0 ? (Bc - aB) / (Sc - aS) : null,
      items: allTail.map(function(d){ return { project: d.project, company: d.company, spi: Number(d.spi), pct: Number(d.pct_complete) }; })
        .sort(function(a, b){ return a.spi - b.spi || a.project.localeCompare(b.project); }) };
  }
  if (company === 'Geral'){
    res.byCompany = impactCompanies().map(function(co){
      var list = res.items.filter(function(i){ return i.company === co; });
      if (!list.length) return null;
      var pc = cur.filter(function(d){ return d.company === co; }), pp = prev.filter(function(d){ return d.company === co; });
      var s1 = sum(pc, 'schedule_duration'), s0 = sum(pp, 'schedule_duration');
      return {
        company: co, count: pc.length,
        spiP: s0 > 0 ? sum(pp, 'baseline_duration') / s0 : null,
        spiC: s1 > 0 ? sum(pc, 'baseline_duration') / s1 : null,
        contrib: list.reduce(function(a, i){ return a + i.impact; }, 0),
        days: list.reduce(function(a, i){ return a + (i.rebase ? 0 : i.dS); }, 0)
      };
    }).filter(Boolean);
  }
  return res;
}
// reta final = faixa 95-100% do painel (acima de 95%; quem está em 95% fica na faixa 90-95%, como em bandOf)
var IMPACT_TAIL_BAND = PCT_BANDS[3];
function impactIsTail(d){ return bandOf(Math.round((Number(d.pct_complete) || 0) * 100) / 100) === IMPACT_TAIL_BAND; }
// quadro "todos os projetos da faixa 95-100%" (qualquer status), com o SPI de cada um e o SPI do grupo
function impactDaysAbs(v){ var r = Math.round(v * 10) / 10; return r.toLocaleString('pt-BR', { minimumFractionDigits: r % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 }); }
function impactTailAllHtml(r, showCo){
  var A = r.tailAll; if (!A) return '';
  // bloco único: no PDF o título não se separa da tabela na quebra de página
  var h = '<div style="break-inside:avoid;page-break-inside:avoid"><h4 style="margin:16px 0 4px">Todos os projetos da faixa ' + IMPACT_TAIL_BAND + ' <span class="ir-h-note">' + A.count + ' projeto' + (A.count === 1 ? '' : 's') + ' · qualquer status</span></h4>'
    + '<div class="ir-tw"><table class="ir-table ir-fixed"><colgroup><col style="width:46%"><col style="width:18%"><col style="width:18%"><col style="width:18%"></colgroup>'
    + '<thead><tr><th>Projeto</th><th class="num">% avanço</th><th class="num">SPI</th><th class="num">Status</th></tr></thead><tbody>';
  var lbl = { good: 'Bom', warn: 'Atenção', crit: 'Crítico' };
  A.items.forEach(function(x){
    var st = statusOf(x.spi);
    h += '<tr class="ir-main"><td><div class="ir-proj">' + impactEsc(x.project) + '</div>' + (showCo ? '<div class="ir-muted">' + impactEsc(x.company) + '</div>' : '') + '</td>'
      + '<td class="num">' + impactPct(x.pct) + '</td><td class="num"><span class="ir-spi ' + st + '">' + fmtSpi(x.spi) + '</span></td><td class="num ' + st + '"' + '>' + lbl[st] + '</td></tr>';
  });
  var sa = A.spi !== null ? statusOf(A.spi) : '';
  h += '<tr class="ir-group"><td colspan="2"><b>SPI do grupo</b> <span class="ir-muted">· ' + impactDaysAbs(A.b) + ' dias de baseline ÷ ' + impactDaysAbs(A.s) + ' dias de schedule</span></td>'
    + '<td class="num"><b class="' + sa + '">' + (A.spi !== null ? fmtSpi(A.spi) : '—') + '</b></td><td class="num ' + sa + '"' + '>' + (sa ? lbl[sa] : '') + '</td></tr>';
  if (A.Gwithout !== null && r.Gc !== null){
    var dW = Math.round(A.Gwithout * 1000) / 1000 - Math.round(r.Gc * 1000) / 1000, cW = dW > 0.0005 ? 'good' : (dW < -0.0005 ? 'crit' : '');
    h += '<tr class="ir-group"><td colspan="2"><b>SPI Global sem os ' + A.count + ' projeto' + (A.count === 1 ? '' : 's') + '</b> <span class="ir-muted">· se saíssem do acompanhamento: ' + fmtSpi(r.Gc) + ' → ' + fmtSpi(A.Gwithout) + '</span></td>'
      + '<td class="num"><b class="' + statusOf(A.Gwithout) + '">' + fmtSpi(A.Gwithout) + '</b></td><td class="num"><b class="' + cW + '">' + impactSigned(dW, 3) + '</b></td></tr>';
  }
  return h + '</tbody></table></div>'
    + (A.Gwithout !== null ? '<p class="ir-muted" style="margin:6px 0 0">Se os ' + A.count + ' projetos da faixa ' + IMPACT_TAIL_BAND + ' saíssem do acompanhamento (fora do cálculo), o SPI Global ' + (showCo ? '' : 'de ' + impactEsc(r.company) + ' ') + 'iria de ' + fmtSpi(r.Gc) + ' para <b>' + fmtSpi(A.Gwithout) + '</b>.</p>' : '') + '</div>';
}
// semanas seguidas, antes da semana analisada, em que o % físico do projeto ficou igual ao atual (não avançou)
function impactWeeksStuck(project, week, company){
  var idx = weeks.indexOf(week); if (idx < 0) return 0;
  var rowOf = function(w){ return impactRows(w, company).filter(function(d){ return d.project === project; })[0]; };
  var cur = rowOf(week); if (!cur) return 0;
  var p = Math.round((Number(cur.pct_complete) || 0) * 100), n = 0;
  for (var i = idx - 1; i >= 0; i--){
    var d = rowOf(weeks[i]);
    if (!d || Math.round((Number(d.pct_complete) || 0) * 100) !== p) break;
    n++;
  }
  return n;
}
function impactDiagnosis(it, Gp){
  if (it.kind === 'new'){
    return 'Entrou no cálculo nesta semana com SPI ' + fmtSpi(it.spiC) + ', ' + (it.spiC < Gp ? 'abaixo' : 'acima') + ' do SPI Global anterior (' + fmtSpi(Gp) + ') — por isso puxou o Global para ' + (it.impact < 0 ? 'baixo' : 'cima') + '.';
  }
  if (it.kind === 'left'){
    return 'Saiu do cálculo nesta semana (encerrado ou sem lançamento). Tinha SPI ' + fmtSpi(it.spiP) + ', ' + (it.spiP < Gp ? 'abaixo' : 'acima') + ' do Global — sua saída puxou o Global para ' + (it.impact < 0 ? 'baixo' : 'cima') + '.';
  }
  var parts = [];
  var pp = it.dPP, ppTxt = (pp > 0 ? '+' : '') + pp + ' p.p.';
  var dayWord = function(v){ return impactDays(v) + (Math.abs(Math.round(v * 10) / 10) === 1 ? ' dia' : ' dias'); };
  var days = dayWord(it.dS).replace(/ dias?$/, '');
  if (Math.abs(it.dB) > 0.005 && Math.abs(it.dB - it.dS) < 0.05){
    // baseline e término andaram juntos: rebaseline puro, o prazo do projeto não mudou em relação à baseline
    parts.push('Rebaseline: baseline e término mudaram juntos em ' + dayWord(it.dB) + ' (' + impactNum(it.bP, it.bP % 1 ? 1 : 0) + ' → ' + impactNum(it.bC, it.bC % 1 ? 1 : 0) + ' dias) — o atraso do projeto não mudou'
      + (pp > 0 ? '; avançou ' + ppTxt : '') + '.');
    if (it.spiP !== null && it.spiC !== null && statusOf(it.spiP) !== statusOf(it.spiC)) parts.push('Mudou de status: ' + impactStatusLabel(it.spiP) + ' → ' + impactStatusLabel(it.spiC) + '.');
    return parts.join(' ');
  }
  if (Math.abs(it.dS) < 0.05) it = Object.assign({}, it, { dS: 0 });
  if (Math.abs(it.dB) > 0.005){
    parts.push('Baseline alterada de ' + impactNum(it.bP, it.bP % 1 ? 1 : 0) + ' para ' + impactNum(it.bC, it.bC % 1 ? 1 : 0) + ' dias (' + impactDays(it.dB) + ' dias) — rebaseline ' + (it.dB > 0 ? 'aumenta' : 'reduz') + ' o SPI do projeto.');
  }
  if (it.dS > 0.005){
    if (it.pctC >= 0.9){
      parts.push('Reta final (' + impactPct(it.pctC) + ' concluído): término reprogramado em ' + dayWord(it.dS) + (it.dS >= IMPACT_WEEK_DAYS - 0.5
        ? ' — indica que o saldo final (pendências, punch, retrabalho) foi reprogramado, não baixa produção. Vale perguntar ao PM o que está travando o fechamento.'
        : ' — cauda longa: o fechamento continua se estendendo.'));
    } else if (it.dS >= IMPACT_WEEK_DAYS - 0.5 && pp <= 1){
      parts.push('Término empurrou ' + dayWord(it.dS) + ' (≈ 1 semana útil) com avanço de ' + ppTxt + ': o schedule ficou praticamente parado — o prazo final deslizou o mesmo tanto que o tempo passou.');
    } else if (it.bC <= 40 && it.pctC < 0.25){
      parts.push('Projeto no início (' + impactPct(it.pctC) + '), com baseline curta (' + impactNum(it.bC, 0) + ' dias): ' + dayWord(it.dS) + ' já mexem muito no SPI do projeto, mas pesam pouco no Global.');
    } else if (pp >= 7){
      parts.push('Avançou bem (' + ppTxt + '), mas abaixo do ritmo que o schedule exigia — o término ainda escorregou ' + dayWord(it.dS) + '.');
    } else if (it.dS >= IMPACT_WEEK_DAYS - 0.5){
      parts.push('Término empurrou ' + dayWord(it.dS) + ' (≈ 1 semana útil ou mais) com avanço de só ' + ppTxt + '.');
    } else {
      parts.push('Término escorregou ' + dayWord(it.dS) + ', com avanço de ' + ppTxt + '.');
    }
  } else if (it.dS < -0.005){
    parts.push('Recuperou ' + impactNum(-it.dS, Math.abs(it.dS) % 1 ? 1 : 0) + (Math.abs(it.dS + 1) < 0.005 ? ' dia' : ' dias') + ' no término' + (pp > 0 ? ', com avanço de ' + ppTxt : '') + '.');
  } else if (!parts.length){
    parts.push(pp > 0 ? 'Prazo final mantido; avançou ' + ppTxt + '.' : 'Sem mudança no schedule nem no avanço.');
  }
  if (it.spiP !== null && it.spiC !== null && statusOf(it.spiP) !== statusOf(it.spiC)){
    parts.push('Mudou de status: ' + impactStatusLabel(it.spiP) + ' → ' + impactStatusLabel(it.spiC) + '.');
  }
  return parts.join(' ').replace(/\.\.(\s|$)/g, '.$1');
}
function impactSummaryText(r){
  var t = [];
  var dir = r.dG < -SPI_EPSILON ? 'caiu' : (r.dG > SPI_EPSILON ? 'subiu' : 'ficou praticamente estável');
  t.push('O SPI Global ' + dir + (Math.abs(r.dG) > SPI_EPSILON ? ' de ' + fmtSpi(r.Gp) + ' para ' + fmtSpi(r.Gc) + ' (' + impactSigned(r.dShow, 3) + ')' : ' em ' + fmtSpi(r.Gc)) + '.');
  var f3 = function(v){ return impactSigned(v, 3); };
  if (r.comp && r.comp.length){
    var who2 = [];
    if (r.entered.length) who2.push((r.entered.length === 1 ? 'entrou ' : 'entraram ') + r.entered.map(function(i){ return i.project; }).join(', '));
    if (r.left.length) who2.push((r.left.length === 1 ? 'saiu ' : 'saíram ') + r.left.map(function(i){ return i.project; }).join(', '));
    t.push('Essa variação de ' + f3(r.dShow) + ' é a soma de dois efeitos: o desempenho dos projetos acompanhados nas duas semanas (' + f3(r.perfShow) + ') e a mudança na lista de projetos — '
      + who2.join('; ') + ' (' + f3(r.compShow) + '). Ou seja: ' + f3(r.perfShow) + ' ' + (r.compShow < 0 ? '− ' + impactNum(-r.compShow, 3) : '+ ' + impactNum(r.compShow, 3)) + ' = ' + f3(r.dShow) + '.');
  }
  if (!r.changedBase.length && !(r.comp && r.comp.length)){
    t.push('Nenhum projeto entrou ou saiu e nenhuma baseline mudou: a variação vem inteira da mudança na duração prevista dos schedules.');
  } else if (r.changedBase.length){
    var names = r.changedBase.map(function(i){ return i.project; }).join(', ');
    t.push(Math.abs(r.baseShow) < 0.0005
      ? 'As rebaselines da semana (' + names + ') praticamente não mexeram no Global (menos de 0,001): o desempenho de ' + f3(r.perfShow) + ' vem dos términos que andaram.'
      : 'Dentro do desempenho (' + f3(r.perfShow) + '): ' + f3(r.slipShow) + ' dos términos que andaram e ' + f3(r.baseShow) + ' de rebaseline/mudança de baseline (' + names + ').');
  }
  var net = r.slipDays + r.recDays;
  t.push('Somando os projetos, os términos empurraram ' + impactDays(r.slipDays) + ' dias (' + r.slipCount + ' projeto' + (r.slipCount === 1 ? '' : 's') + ')'
    + (r.recCount ? ' e ' + r.recCount + ' projeto' + (r.recCount === 1 ? ' recuperou ' : 's recuperaram ') + impactNum(-r.recDays, Math.abs(r.recDays) % 1 ? 1 : 0) + ' dias' : ' e nenhum projeto recuperou prazo')
    + ', saldo de ' + impactDays(net) + ' dias na semana.');
  if (r.bandChanges && r.bandChanges.length){
    var nW = r.bandChanges.filter(function(i){ return i.bandDir > 0; }).length, nB = r.bandChanges.length - nW;
    var toCrit = r.bandChanges.filter(function(i){ return i.bandTo === 'crit'; }).map(function(i){ return i.project; });
    t.push('Mudança de status: ' + r.bandChanges.length + ' projeto' + (r.bandChanges.length === 1 ? ' mudou' : 's mudaram') + ' de status'
      + ' (' + nW + ' para pior, ' + nB + ' para melhor)'
      + (toCrit.length ? '; ' + (toCrit.length === 1 ? 'entrou' : 'entraram') + ' no Crítico: ' + toCrit.join(', ') : '') + '.');
  } else {
    t.push('Nenhum projeto mudou de status (Bom / Atenção / Crítico) em relação à semana anterior.');
  }
  if (r.top.length && r.topShare !== null){
    t.push((r.top.length === 1 ? 'O projeto abaixo responde' : 'Os ' + r.top.length + ' projetos abaixo respondem') + ' por cerca de ' + Math.round(Math.abs(r.topShare) * 100) + '% da ' + (r.down ? 'queda' : 'alta') + ' por desempenho.');
  }
  return t;
}
function renderImpactReport(){
  var box = document.getElementById('impactReport');
  if (!box) return;
  var r = computeImpact(impactState.week, impactState.company);
  var scopeName = impactState.company === 'Geral' ? 'Todas (JKA + Prestige)' : impactState.company;
  var showCo = impactState.company === 'Geral';
  var h = '';
  h += '<header class="ir-head"><div><div class="ir-eyebrow">Análise de impacto no SPI</div><h2 class="ir-title">' + impactEsc(scopeName) + '</h2>'
    + '<div class="ir-sub">Semana ' + impactEsc(r.week) + (impactRefDate(r.week) ? ' (' + impactRefDate(r.week) + ')' : '')
    + (r.prevWeek ? ' comparada com ' + impactEsc(r.prevWeek) + (impactRefDate(r.prevWeek) ? ' (' + impactRefDate(r.prevWeek) + ')' : '') : '') + '</div></div>'
    + '<div class="ir-gen">Gerado em ' + impactEsc(new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })) + '</div></header>';
  if (r.dG === null){
    box.innerHTML = h + '<p class="ir-empty">' + (r.prevWeek ? 'Não há lançamentos ' + (showCo ? '' : 'de ' + impactEsc(r.company) + ' ') + 'nas duas semanas para comparar.' : 'Não há semana anterior a ' + impactEsc(r.week) + ' para comparar.') + '</p>';
    return;
  }
  var dCls = r.dG < -SPI_EPSILON ? 'crit' : (r.dG > SPI_EPSILON ? 'good' : '');
  var kpi = function(label, val, cls, sub){ return '<div class="kpi"><div class="label">' + label + '</div><div class="value ' + (cls || '') + '">' + val + '</div><div class="sub">' + (sub || '&nbsp;') + '</div></div>'; };
  h += '<section class="kpis">'
    + kpi('SPI ' + impactEsc(r.prevWeek), fmtSpi(r.Gp), statusOf(r.Gp), impactStatusLabel(r.Gp))
    + kpi('SPI ' + impactEsc(r.week), fmtSpi(r.Gc), statusOf(r.Gc), impactStatusLabel(r.Gc) + ' · ' + r.curCount + ' projeto' + (r.curCount === 1 ? '' : 's'))
    + kpi('Variação', impactSigned(r.dShow, 3), dCls, String(fmtPctChange(r.dG, r.Gp)).replace(/^-/, '−') + ' em relação à semana anterior')
    + kpi('Términos empurrados', impactDays(r.slipDays) + ' dias', r.slipDays > 0 ? 'crit' : '', r.slipCount + ' projeto' + (r.slipCount === 1 ? '' : 's'))
    + kpi('Recuperados', impactDays(r.recDays) + ' dias', r.recDays < 0 ? 'good' : '', r.recCount + ' projeto' + (r.recCount === 1 ? '' : 's'))
    + kpi('SPI dos projetos', r.worse + (r.worse === 1 ? ' piorou' : ' pioraram'), '', r.better + (r.better === 1 ? ' melhorou' : ' melhoraram'))
    + '</section>';
  h += '<section class="ir-sec"><h3>O que gerou a variação</h3><div class="ir-summary ir-lead ' + dCls + '">' + impactSummaryText(r).map(function(p){ return '<p>' + impactEsc(p) + '</p>'; }).join('') + '</div></section>';
  // escala das barras: só os projetos acompanhados nas duas semanas (entradas/saídas têm o próprio quadro e escala)
  var maxAbs = r.items.filter(function(i){ return i.kind === 'common'; }).reduce(function(a, i){ return Math.max(a, Math.abs(i.impact)); }, 0) || 1;
  var maxComp = (r.comp || []).reduce(function(a, i){ return Math.max(a, Math.abs(i.impact)); }, 0) || 1;
  var table = function(list, withDiag, opp){
    var s = '<div class="ir-tw"><table class="ir-table ir-fixed"><colgroup><col style="width:27%"><col style="width:15%"><col style="width:8%"><col style="width:11%"><col style="width:8%">' + (opp ? '<col style="width:17%"><col style="width:14%">' : '<col style="width:22%"><col style="width:9%">') + '</colgroup><thead><tr><th>Projeto</th><th class="num">SPI</th><th class="num">Δ SPI</th><th class="num">% avanço</th><th class="num">Término</th><th class="ir-imp-h">Impacto no Global</th><th class="num">' + (opp ? 'Compensou' : '% da ' + (r.down ? 'queda' : 'alta')) + '</th></tr></thead><tbody>';
    list.forEach(function(i){
      var spiTxt = i.kind === 'new' ? '<span class="ir-muted">novo →</span> <span class="ir-spi ' + statusOf(i.spiC) + '">' + fmtSpi(i.spiC) + '</span>'
        : (i.kind === 'left' ? '<span class="ir-spi ' + statusOf(i.spiP) + '">' + fmtSpi(i.spiP) + '</span> <span class="ir-muted">→ saiu</span>'
        : fmtSpi(i.spiP) + ' <span class="ir-muted">→</span> <span class="ir-spi ' + statusOf(i.spiC) + '">' + fmtSpi(i.spiC) + '</span>');
      var dSpi = i.dSpi === null ? '—' : '<span class="' + (i.dSpi < -SPI_EPSILON ? 'crit' : (i.dSpi > SPI_EPSILON ? 'good' : '')) + '">' + impactSigned(i.dSpi, 3) + '</span>';
      var pct = i.kind === 'common' ? impactPct(i.pctP) + ' → ' + impactPct(i.pctC) + '<div class="ir-muted">' + (i.dPP > 0 ? '+' : '') + i.dPP + ' p.p.</div>' : impactPct(i.kind === 'new' ? i.pctC : i.pctP);
      var term = i.kind === 'common' ? (i.rebase ? '<span class="ir-muted">rebaseline</span>' : Math.abs(i.dS) >= 0.05 ? '<span class="' + (i.dS > 0 ? 'crit' : 'good') + '">' + impactDays(i.dS) + ' d</span>' : '0 d') : '—';
      var w = Math.max(2, Math.round(Math.abs(i.impact) / maxAbs * 100));
      var share = Math.abs(r.gross) > 0.000005 ? (opp ? Math.abs(Math.round(i.impact / r.gross * 100)) + '% da ' + (r.down ? 'queda' : 'alta') : Math.round(i.impact / r.gross * 100) + '%') : '—';
      s += '<tr class="ir-main"><td><div class="ir-proj">' + impactEsc(i.project) + '</div>' + impactSubline(i, showCo) + '</td>'
        + '<td class="num nw">' + spiTxt + '</td><td class="num">' + dSpi + '</td><td class="num nw">' + pct + '</td><td class="num nw">' + term + '</td>'
        + '<td class="ir-imp"><div class="ir-bar-wrap"><span class="ir-bar ' + (i.impact < 0 ? 'crit' : 'good') + '" style="width:' + w + '%"></span></div><span class="ir-imp-v ' + (i.impact < 0 ? 'crit' : 'good') + '">' + impactSigned(i.impact, 3) + '</span></td>'
        + '<td class="num' + (opp ? ' nw' : '') + '">' + share + '</td></tr>';
      if (withDiag) s += '<tr class="ir-diag"><td colspan="7">' + impactEsc(i.diag) + '</td></tr>';
    });
    return s + '</tbody></table></div>';
  };
  if (r.top.length){
    h += '<section class="ir-sec"><h3>' + (r.down ? 'Projetos que puxaram a queda' : 'Projetos que puxaram a alta') + (r.comp && r.comp.length ? ' <span class="ir-h-note">desempenho · projetos acompanhados nas duas semanas</span>' : '') + '</h3>' + table(r.top, true) + '</section>';
  }
  if (r.rest.length){
    var restSum = r.rest.reduce(function(a, i){ return a + i.impact; }, 0);
    h += '<section class="ir-sec"><h3>Demais projetos ' + (r.down ? 'que puxaram para baixo' : 'que puxaram para cima') + ' <span class="ir-h-note">' + r.rest.length + ' projeto' + (r.rest.length === 1 ? '' : 's') + ' · ' + impactSigned(restSum, 3) + '</span></h3>' + table(r.rest, true) + '</section>';
  }
  if (r.opposite.length){
    var oppSum = r.opposite.reduce(function(a, i){ return a + i.impact; }, 0);
    h += '<section class="ir-sec"><h3>' + (r.down ? 'Compensaram parcialmente (puxaram para cima)' : 'Puxaram para baixo') + ' <span class="ir-h-note">' + impactSigned(oppSum, 3) + (Math.abs(r.gross) > 0.000005 ? ' · compensaram ' + Math.abs(Math.round(oppSum / r.gross * 100)) + '% da ' + (r.down ? 'queda' : 'alta') + ': sem eles, o desempenho teria ' + (r.down ? 'derrubado ' : 'subido ') + 'o Global em ' + impactSigned(r.perfShow - Math.round(oppSum * 1000) / 1000, 3) + ' em vez de ' + impactSigned(r.perfShow, 3) : '') + '</span></h3>' + table(r.opposite, true, true) + '</section>';
  }
  if (r.comp && r.comp.length){
    h += '<section class="ir-sec"><h3>Entraram / saíram do cálculo <span class="ir-h-note">' + impactSigned(r.compPart, 3) + ' no Global · não é desempenho de prazo</span></h3>'
      + '<div class="ir-tw"><table class="ir-table ir-compact"><thead><tr><th>Projeto</th><th>Movimento</th><th class="num">SPI</th><th class="num">% avanço</th><th class="ir-imp-h">Impacto no Global</th></tr></thead><tbody>';
    r.comp.forEach(function(i){
      var spi = i.kind === 'new' ? i.spiC : i.spiP, w = Math.max(2, Math.round(Math.abs(i.impact) / maxComp * 100));
      h += '<tr class="ir-main"><td><div class="ir-proj">' + impactEsc(i.project) + '</div>' + impactSubline(i, showCo) + '</td>'
        + '<td class="nw">' + (i.kind === 'new' ? 'Entrou' : 'Saiu (encerrado ou sem lançamento)') + '</td>'
        + '<td class="num"><span class="ir-spi ' + statusOf(spi) + '">' + fmtSpi(spi) + '</span></td><td class="num">' + impactPct(i.kind === 'new' ? i.pctC : i.pctP) + '</td>'
        + '<td class="ir-imp"><div class="ir-bar-wrap"><span class="ir-bar ' + (i.impact < 0 ? 'crit' : 'good') + '" style="width:' + w + '%"></span></div><span class="ir-imp-v ' + (i.impact < 0 ? 'crit' : 'good') + '">' + impactSigned(i.impact, 3) + '</span></td></tr>'
        + '<tr class="ir-diag"><td colspan="5">' + impactEsc(i.diag) + '</td></tr>';
    });
    h += '</tbody></table></div></section>';
  }
  if (r.byCompany && r.byCompany.length > 1){
    h += '<section class="ir-sec"><h3>Por empresa</h3><div class="ir-tw"><table class="ir-table ir-compact"><thead><tr><th>Empresa</th><th class="num">Projetos</th><th class="num">SPI ' + impactEsc(r.prevWeek) + '</th><th class="num">SPI ' + impactEsc(r.week) + '</th><th class="num">Términos (dias)</th></tr></thead><tbody>';
    r.byCompany.forEach(function(c){
      h += '<tr><td><b>' + impactEsc(c.company) + '</b></td><td class="num">' + c.count + '</td><td class="num">' + (c.spiP !== null ? '<span class="ir-spi ' + statusOf(c.spiP) + '">' + fmtSpi(c.spiP) + '</span>' : '—') + '</td><td class="num">' + (c.spiC !== null ? '<span class="ir-spi ' + statusOf(c.spiC) + '">' + fmtSpi(c.spiC) + '</span>' : '—') + '</td>'
        + '<td class="num">' + impactDays(c.days) + '</td></tr>';
    });
    h += '</tbody></table></div></section>';
  }
  if (r.bandChanges){
    var bandLbl = { good: 'Bom', warn: 'Atenção', crit: 'Crítico' };
    var bandTag = function(k){ return '<span class="ir-spi ' + k + '">' + bandLbl[k] + '</span>'; };
    h += '<section class="ir-sec"><h3>Mudanças de status <span class="ir-h-note">' + r.bandChanges.length + ' projeto' + (r.bandChanges.length === 1 ? '' : 's') + '</span></h3>';
    if (r.bandChanges.length){
      h += '<div class="ir-tw"><table class="ir-table ir-compact"><thead><tr><th>Projeto</th><th>Mudança</th><th class="num">SPI</th><th class="num">Δ SPI</th><th class="num">% avanço</th><th class="num">Término</th></tr></thead><tbody>';
      r.bandChanges.forEach(function(i){
        var worse = i.bandDir > 0;
        var term = Math.abs(i.dS) > 0.005 ? '<span class="' + (i.dS > 0 ? 'crit' : 'good') + '">' + impactDays(i.dS) + ' d</span>' : '0 d';
        h += '<tr><td><div class="ir-proj">' + impactEsc(i.project) + '</div>' + impactSubline(i, showCo) + '</td>'
          + '<td class="nw">' + bandTag(i.bandFrom) + ' <span class="ir-muted">→</span> ' + bandTag(i.bandTo) + ' <span class="' + (worse ? 'crit' : 'good') + '">' + (worse ? '▼ piorou' : '▲ melhorou') + '</span></td>'
          + '<td class="num nw">' + fmtSpi(i.spiP) + ' <span class="ir-muted">→</span> ' + fmtSpi(i.spiC) + '</td>'
          + '<td class="num"><span class="' + (i.dSpi < 0 ? 'crit' : 'good') + '">' + impactSigned(i.dSpi, 3) + '</span></td>'
          + '<td class="num nw">' + impactPct(i.pctP) + ' → ' + impactPct(i.pctC) + '</td><td class="num nw">' + term + '</td></tr>';
      });
      h += '</tbody></table></div>';
    } else {
      h += '<p class="ir-empty">Nenhum projeto mudou de status em relação à semana anterior.</p>';
    }
    h += '</section>';
  }
  if (r.dragTop && r.dragTop.length){
    h += '<section class="ir-sec"><h3>Projetos que mais pesam no SPI Global (atraso acumulado) <span class="ir-h-note">' + r.dragTop.length + ' de ' + r.drag.length + ' projetos atrasados · ' + impactDays(r.dragTotalGap) + ' dias de atraso no total</span></h3>'
      + '<div class="ir-summary"><p>Independente da semana: são os projetos cujo atraso no término (duração do schedule acima da baseline) mais derruba o SPI Global.'
      + (r.dragTopGlobal !== null ? ' Se estes ' + r.dragTop.length + ' estivessem no prazo, o SPI Global ' + (showCo ? '' : 'de ' + impactEsc(r.company) + ' ') + 'iria de ' + fmtSpi(r.Gc) + ' para ' + fmtSpi(r.dragTopGlobal) + ' (' + impactSigned(r.dragTopGlobal - r.Gc, 3) + ').' : '') + '</p></div>'
      + '<div class="ir-tw"><table class="ir-table ir-fixed"><colgroup><col style="width:30%"><col style="width:10%"><col style="width:11%"><col style="width:13%"><col style="width:11%"><col style="width:16%"><col style="width:9%"></colgroup><thead><tr><th>Projeto</th><th class="num">SPI</th><th class="num">% avanço</th><th class="num">Atraso no término</th><th class="num">Na semana</th><th class="ir-imp-h">Global sem o atraso</th><th class="num">% do atraso</th></tr></thead><tbody>';
    var maxG = r.dragTop[0].gain || 1;
    r.dragTop.forEach(function(x){
      var w = Math.max(2, Math.round(x.gain / maxG * 100));
      var wk = x.dS === null ? '<span class="ir-muted">novo</span>' : (Math.abs(x.dS) > 0.005 ? '<span class="' + (x.dS > 0 ? 'crit' : 'good') + '">' + impactDays(x.dS) + ' d</span>' : '0 d');
      var note = x.pct >= 0.9
        ? 'Reta final (' + impactPct(x.pct) + '): o atraso já está praticamente consolidado — o peso só sai do Global quando o projeto for encerrado.'
        : 'Em andamento (' + impactPct(x.pct) + '): recuperar prazo aqui ainda melhora o Global — cada 10 dias recuperados valem cerca de ' + impactSigned(x.gain / x.gap * 10, 3) + ' no Global.';
      h += '<tr class="ir-main"><td><div class="ir-proj">' + impactEsc(x.project) + '</div>' + impactSubline(x, showCo) + '</td>'
        + '<td class="num"><span class="ir-spi ' + statusOf(x.spi) + '">' + fmtSpi(x.spi) + '</span></td><td class="num">' + impactPct(x.pct) + '</td>'
        + '<td class="num"><span class="crit">' + impactDays(x.gap) + ' d</span></td><td class="num nw">' + wk + '</td>'
        + '<td class="ir-imp"><div class="ir-bar-wrap"><span class="ir-bar crit" style="width:' + w + '%"></span></div><span class="ir-imp-v crit">' + impactSigned(x.gain, 3) + '</span></td>'
        + '<td class="num">' + (r.dragTotalGap ? Math.round(x.gap / r.dragTotalGap * 100) + '%' : '—') + '</td></tr>'
        + '<tr class="ir-diag"><td colspan="7">' + impactEsc(note) + '</td></tr>';
    });
    h += '</tbody></table></div><p class="ir-muted" style="margin:6px 0 0">"Global sem o atraso" = quanto o SPI Global subiria só com este projeto no prazo. "Na semana" = quanto o término andou desde a semana anterior.</p></section>';
  }
  if (r.tail){
    var T = r.tail;
    var tCls = T.show > 0.0005 ? 'good' : (T.show < -0.0005 ? 'crit' : '');
    h += '<section class="ir-sec"><h3>Reta final — projetos críticos da faixa ' + IMPACT_TAIL_BAND + ' <span class="ir-h-note">' + T.count + ' projeto' + (T.count === 1 ? '' : 's') + ' · ' + impactDays(T.gap) + ' dias de atraso no término</span></h3>'
      + '<div class="ir-summary"><p>Projetos em status Crítico que chegam ao fim e não fecham os últimos 5%: continuam no cálculo com o atraso já consolidado. '
      + 'Se ' + (T.count === 1 ? 'este projeto já estivesse concluído' : 'estes ' + T.count + ' projetos já estivessem concluídos') + ' (fora do cálculo), o SPI Global ' + (showCo ? '' : 'de ' + impactEsc(r.company) + ' ')
      + 'iria de ' + fmtSpi(r.Gc) + ' para <b>' + fmtSpi(T.Gt) + '</b> (<span class="' + tCls + '">' + impactSigned(T.show, 3) + '</span>).'
      + (T.spiTail !== null ? ' SPI ' + (T.count === 1 ? 'deste projeto' : 'destes ' + T.count + ' projetos juntos') + ': <b><span class="crit">' + fmtSpi(T.spiTail) + '</span></b> (' + impactDaysAbs(T.tB) + ' dias de baseline ÷ ' + impactDaysAbs(T.tS) + ' dias de schedule).' : '')
      + (T.stuckCount ? ' ' + (T.count === 1 ? 'Ele não avançou' : T.stuckCount + ' de ' + T.count + (T.stuckCount === 1 ? ' não avançou' : ' não avançaram')) + ' o físico desde a semana anterior.' : '') + '</p></div>';
    var maxT = 0; T.groups.forEach(function(g){ g.items.forEach(function(x){ maxT = Math.max(maxT, Math.abs(x.show)); }); }); maxT = maxT || 1;
    h += '<div class="ir-tw"><table class="ir-table ir-fixed"><colgroup><col style="width:30%"><col style="width:10%"><col style="width:10%"><col style="width:13%"><col style="width:14%"><col style="width:23%"></colgroup>'
      + '<thead><tr><th>Projeto</th><th class="num">SPI</th><th class="num">% avanço</th><th class="num">Atraso no término</th><th class="num">Físico parado</th><th class="ir-imp-h">Impacto no Global se concluído</th></tr></thead><tbody>';
    T.groups.forEach(function(g){
      h += '<tr class="ir-group"><td colspan="5"><b>' + impactEsc(g.company) + '</b> <span class="ir-muted">· ' + g.items.length + ' projeto' + (g.items.length === 1 ? '' : 's')
        + (showCo && g.spiCo !== null && g.spiCoWithout !== null ? ' · SPI ' + impactEsc(g.company) + ' ' + fmtSpi(g.spiCo) + ' → ' + fmtSpi(g.spiCoWithout) + ' sem eles' : '') + '</span></td>'
        + '<td class="num"><b class="' + (g.show > 0.0005 ? 'good' : (g.show < -0.0005 ? 'crit' : '')) + '">' + impactSigned(g.show, 3) + '</b></td></tr>';
      g.items.forEach(function(x){
        var w = Math.max(2, Math.round(Math.abs(x.show) / maxT * 100)), c = x.show < 0 ? 'crit' : 'good';
        var gapTxt = x.gap > 0.005 ? '<span class="crit">' + impactDays(x.gap) + ' d</span>' : (x.gap < -0.005 ? '<span class="good">' + impactDays(x.gap) + ' d</span>' : '0 d');
        var stuckTxt = x.stuck >= 1 ? '<span class="crit">' + x.stuck + ' sem.</span>' : '<span class="ir-muted">avançou</span>';
        h += '<tr class="ir-main"><td><div class="ir-proj">' + impactEsc(x.project) + '</div>' + impactSubline(x, false) + '</td>'
          + '<td class="num"><span class="ir-spi ' + statusOf(x.spi) + '">' + fmtSpi(x.spi) + '</span></td><td class="num">' + impactPct(x.pct) + '</td>'
          + '<td class="num nw">' + gapTxt + '</td><td class="num nw">' + stuckTxt + '</td>'
          + '<td class="ir-imp"><div class="ir-bar-wrap"><span class="ir-bar ' + c + '" style="width:' + w + '%"></span></div><span class="ir-imp-v ' + c + '">' + impactSigned(x.show, 3) + '</span></td></tr>';
      });
    });
    h += '<tr class="ir-group"><td colspan="5"><b>Total</b> <span class="ir-muted">·' + (T.spiTail !== null ? ' SPI dos críticos ' + fmtSpi(T.spiTail) + ' ·' : '') + ' SPI Global ' + fmtSpi(r.Gc) + ' → ' + fmtSpi(T.Gt) + '</span></td><td class="num"><b class="' + tCls + '">' + impactSigned(T.show, 3) + '</b></td></tr>';
    h += '</tbody></table></div><p class="ir-muted" style="margin:6px 0 0">"Impacto no Global se concluído" = parte de cada projeto na variação do SPI Global se todos os projetos críticos da reta final saíssem do cálculo; a soma é a variação total. "Físico parado" = semanas seguidas, antes desta, com o mesmo % de avanço. Faixa ' + IMPACT_TAIL_BAND + ' = avanço acima de 95% (projeto em 95% fica na faixa 90-95%). Projetos com SPI abaixo do Global puxam o Global para baixo enquanto não são concluídos.</p>' + impactTailAllHtml(r, showCo) + '</section>';
  } else if (r.tailAll){
    h += '<section class="ir-sec"><h3>Projetos da faixa ' + IMPACT_TAIL_BAND + '</h3>' + impactTailAllHtml(r, showCo) + '</section>';
  }
  if (r.neutral.length){
    // projetos cujo término e baseline não mudaram desde a semana anterior: não mexeram na VARIAÇÃO do Global nesta semana,
    // mas os que já estão atrasados continuam pesando no nível do Global (quadro de atraso acumulado acima)
    var dragBy = {}; (r.drag || []).forEach(function(x){ dragBy[x.project] = x; });
    var nLate = r.neutral.filter(function(i){ return dragBy[i.project]; }).length;
    h += '<section class="ir-sec"><h3>Sem variação na semana <span class="ir-h-note">' + r.neutral.length + ' projeto' + (r.neutral.length === 1 ? '' : 's') + '</span></h3>'
      + '<div class="ir-summary"><p>O término previsto e a baseline destes projetos não mudaram desde a semana anterior, então eles não contribuíram para a variação do SPI Global '
      + (r.down ? '(nem para a queda, nem para a alta)' : '(nem para a alta, nem para a queda)') + '. Isso não significa que estejam no prazo'
      + (nLate ? ': ' + (nLate === 1 ? 'o que está marcado com atraso continua' : 'os ' + nLate + ' marcados com atraso continuam') + ' pesando no SPI Global pelo atraso acumulado (quadro acima).' : '.') + '</p></div>'
      + '<p class="ir-neutral">'
      + r.neutral.map(function(i){
          var d = dragBy[i.project];
          return '<b>' + impactEsc(i.project) + '</b> (SPI ' + fmtSpi(i.spiC !== null ? i.spiC : i.spiP) + (i.dPP ? ', ' + (i.dPP > 0 ? '+' : '') + i.dPP + ' p.p. de avanço' : '')
            + (d ? ', <span class="crit">' + String(impactDays(d.gap)).replace(/^\+/, '') + ' d de atraso acumulado</span>' : '') + ')';
        }).join(' · ') + '</p></section>';
  }
  h += '<footer class="ir-foot">Impacto no Global = ((baseline atual − anterior) − SPI Global anterior × (duração do schedule atual − anterior)) ÷ Σ duração atual. A soma dos impactos é igual à variação do SPI Global. "Término" = variação da duração prevista no schedule (dias). Considera todos os escopos e ignora projetos excluídos/encerrados.</footer>';
  box.innerHTML = h;
}
function fillImpactControls(){
  var sel = document.getElementById('impactWeek');
  if (sel){
    sel.innerHTML = '';
    weeks.slice().reverse().forEach(function(w){
      var o = document.createElement('option'); o.value = w;
      var ref = impactRefDate(w);
      o.textContent = w + (ref ? ' (' + ref + ')' : '');
      sel.appendChild(o);
    });
    sel.value = impactState.week;
  }
  var seg = document.getElementById('impactCompany');
  if (seg){
    seg.innerHTML = '';
    ['Geral'].concat(impactCompanies()).forEach(function(co){
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-company', co);
      b.className = 'pill' + (co === 'Geral' ? ' all' : '');
      b.innerHTML = '<span class="dot"></span><span>' + impactEsc(co === 'Geral' ? 'Todas' : co) + '</span>';
      b.setAttribute('aria-pressed', co === impactState.company ? 'true' : 'false');
      seg.appendChild(b);
    });
  }
}
function openImpactReport(){
  if (!weeks.length){ showToast('Ainda não há lançamentos para analisar.', 'warn'); return; }
  impactState.week = (state.week && weeks.indexOf(state.week) !== -1) ? state.week : weeks[weeks.length - 1];
  fillImpactControls();
  renderImpactReport();
  var ov = document.getElementById('impactOverlay');
  if (ov){ ov.hidden = false; document.body.classList.add('impact-open'); }
  try { applyBrand(); } catch (e){}
  var sc = document.querySelector('#impactOverlay .impact-scroll'); if (sc) sc.scrollTop = 0;
}
function closeImpactReport(){
  var ov = document.getElementById('impactOverlay');
  if (ov) ov.hidden = true;
  document.body.classList.remove('impact-open');
  try { applyBrand(); } catch (e){}
}
// PDF da Análise de impacto no padrão dos documentos da Avalon Homes (AVH-POP): cabeçalho com faixa azul + bloco cinza e a logo
// da Avalon, rodapé com os dados do relatório, fonte Calibri em preto (nítida no PDF) e a logo da empresa de marca d'água no fundo
var IMPACT_WATERMARK = { Geral: 'brand/avalon-logo.png', JKA: 'brand/jka-logo.png', Prestige: 'brand/prestige-logo.png' };
function buildImpactPrint(){
  var co = impactState.company;
  var scope = co === 'Geral' ? 'Todas (JKA + Prestige)' : co;
  var refW = impactRefDate(impactState.week), prevW = previousWeekOf(impactState.week), refP = prevW ? impactRefDate(prevW) : '';
  return buildReportPrint({
    srcId: 'impactReport', company: co, title: 'Análise de<br>Impacto SPI', footTitle: ['Relatório Semanal', 'Análise de Impacto SPI'],
    intro: 'Relatório semanal de impacto no SPI Global — ' + scope + '. Semana ' + impactState.week + (refW ? ' (' + refW + ')' : '')
      + (prevW ? ', comparada com a semana ' + prevW + (refP ? ' (' + refP + ')' : '') : '') + '. Mostra quais projetos geraram a variação do SPI Global e quanto cada um pesou.',
    field2: ['SEMANA:', impactState.week + (refW ? ' (' + refW + ')' : '')]
  });
}
// monta o PDF (padrão AVH-POP) a partir de um relatório na tela: o = { srcId, company, title, footTitle[2], intro, field2[label, valor] }
function buildReportPrint(o){
  var old = document.getElementById('impactPrint'); if (old) old.remove();
  var src = document.getElementById(o.srcId); if (!src) return null;
  var body = src.cloneNode(true); body.removeAttribute('id'); body.className = 'ip-body';
  var head = body.querySelector('.ir-head'); if (head) head.remove();
  var co = o.company;
  var today = new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  var intro = document.createElement('p'); intro.className = 'ip-intro';
  intro.textContent = o.intro;
  body.insertBefore(intro, body.firstChild);
  var wrap = document.createElement('div'); wrap.id = 'impactPrint';
  var wm = IMPACT_WATERMARK[co] || IMPACT_WATERMARK.Geral;
  wrap.innerHTML =
    '<div class="ip-water"><img src="' + wm + '" alt=""></div>'
    + '<div class="ip-header"><svg class="ip-hsvg" viewBox="0 0 210 36" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">'
    + '<rect x="0" y="0" width="210" height="8.2" fill="#002060"/>'
    + '<polygon points="61.6,0.6 210,0.6 210,35.9 89.8,35.9" fill="#000" fill-opacity=".10"/><polygon points="61.3,0.3 210,0.3 210,35.5 89.4,35.5" fill="#000" fill-opacity=".10"/>'
    + '<polygon points="61,0 210,0 210,35 89,35" fill="#bfbfbf"/></svg>'
    + '<div class="ip-title">' + o.title + '</div>'
    + '<img class="ip-logo" src="brand/avalon-logo-cor.png" alt="Avalon Homes"></div>'
    + '<div class="ip-footer"><svg class="ip-fsvg" viewBox="0 0 210 31" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">'
    + '<polygon points="0,1.4 107.4,1.4 134.6,31 0,31" fill="#000" fill-opacity=".10"/><polygon points="0,1.7 107,1.7 134.2,31 0,31" fill="#000" fill-opacity=".10"/>'
    + '<polygon points="0,2 106.6,2 133.7,31 0,31" fill="#bfbfbf"/>'
    + '<polygon points="125.3,22.5 210,22.5 210,31 133.3,31" fill="#002060"/></svg>'
    + '<div class="ip-fline"></div>'
    + '<div class="ip-fcol ip-f1"><div>' + impactEsc(o.footTitle[0]) + '</div><div>' + impactEsc(o.footTitle[1]) + '</div></div>'
    + '<div class="ip-fcol ip-f2"><div class="ip-fl">DATA:</div><div>' + impactEsc(today) + '</div></div>'
    + '<div class="ip-fcol ip-f3"><div class="ip-fl">' + impactEsc(o.field2[0]) + '</div><div>' + impactEsc(o.field2[1]) + '</div></div>'
    + '<div class="ip-fcol ip-f4"><div class="ip-fl">EMPRESA:</div><div>' + impactEsc(co === 'Geral' ? 'TODAS (JKA + PRESTIGE)' : co.toUpperCase()) + '</div></div></div>'
    + '<table class="ip-frame"><thead><tr><td><div class="ip-hspace"></div></td></tr></thead>'
    + '<tfoot><tr><td><div class="ip-fspace"></div></td></tr></tfoot><tbody><tr><td class="ip-cell"></td></tr></tbody></table>';
  wrap.querySelector('.ip-cell').appendChild(body);
  document.body.appendChild(wrap);
  return wrap;
}
function printImpactReport(){
  var oldTitle = document.title;
  // o título vira o nome sugerido do arquivo PDF
  document.title = 'Analise de impacto SPI - ' + (impactState.company === 'Geral' ? 'Todas' : impactState.company) + ' - ' + impactState.week;
  var wrap = buildImpactPrint();
  document.body.classList.add('printing-impact');
  var done = function(){ document.body.classList.remove('printing-impact'); document.title = oldTitle; var w = document.getElementById('impactPrint'); if (w) w.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  // espera as imagens (logos) carregarem antes de abrir a impressão
  var imgs = wrap ? [].slice.call(wrap.querySelectorAll('img')) : [];
  Promise.all(imgs.map(function(im){ return im.complete ? 1 : new Promise(function(r){ im.onload = im.onerror = r; }); })).then(function(){
    setTimeout(function(){ window.print(); setTimeout(done, 1500); }, 80);
  });
}

/* Últimos e-mails de SPI (só admin): por empresa, o último e-mail enviado a cada projeto ativo, com o status, % de avanço e SPI
   do lançamento que foi no e-mail (data de referência) — na tela e em PDF */
var emailsRepState = { company: 'Geral', rows: [], hidden: [] };
// projetos tirados deste relatório pelo botão "×" (ficam salvos em app_state.emails_report_hidden; voltam pelo "Ocultos")
async function loadEmailsHidden(){
  var r = await supabaseClient.from('app_state').select('emails_report_hidden').eq('id', 'global').maybeSingle();
  emailsRepState.hidden = (r && r.data && Array.isArray(r.data.emails_report_hidden)) ? r.data.emails_report_hidden : [];
}
async function saveEmailsHidden(list){
  var prev = emailsRepState.hidden;
  emailsRepState.hidden = list; renderLastEmailsReport();
  var r = await supabaseClient.from('app_state').update({ emails_report_hidden: list }).eq('id', 'global');
  if (r && r.error){ emailsRepState.hidden = prev; renderLastEmailsReport(); showToast('Não foi possível salvar a alteração.', 'warn'); }
}
async function loadLastEmailsData(){
  var res = await supabaseClient.from('pm_email_log').select('project, company, created_at, spi_status, spi_value, ref_date').eq('kind', 'email_sent').order('created_at', { ascending: false });
  if (res.error) throw res.error;
  var lastWeek = weeks[weeks.length - 1];
  var active = {};
  DATA.forEach(function(d){ if (d.week === lastWeek && !isHiddenRow(d)) active[d.project] = d; });
  var seen = {}, out = [];
  (res.data || []).forEach(function(l){
    if (seen[l.project]) return; seen[l.project] = true;
    var cur = active[l.project]; if (!cur) return;   // só projetos ativos na semana mais recente (fora encerrados/excluídos)
    var rows = projectRowsAll(l.project), row = null;
    if (l.ref_date) row = rows.filter(function(d){ return d.date === l.ref_date; })[0] || null;
    if (!row) row = historicalRowAtOrBefore(l.project, l.ref_date || l.created_at);
    var spi = (l.spi_value !== null && l.spi_value !== undefined) ? Number(l.spi_value) : (row ? Number(row.spi) : null);
    var st = l.spi_status || (spi !== null ? statusOf(spi) : '');
    if (st === 'good' || (spi !== null && Math.round(spi * 1000) >= 1000)) return;   // projetos com status Bom ou SPI = 1,000 não entram neste relatório
    out.push({ project: l.project, company: l.company || cur.company, label: projectLabel(row || cur), prime: primeOf(l.project),
      scope: (row || cur).scope, pct: row ? row.pct_complete : null, spi: spi, status: st,
      ref: l.ref_date || (row ? row.date : ''), sent: l.created_at });
  });
  return out;
}
function fmtMDYdt(v){ var d = new Date(v); return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' }); }
function renderLastEmailsReport(){
  var box = document.getElementById('emailsReport'); if (!box) return;
  var co = emailsRepState.company;
  var hid = emailsRepState.hidden || [];
  var all = emailsRepState.rows.filter(function(r){ return co === 'Geral' || r.company === co; });
  var list = all.filter(function(r){ return hid.indexOf(r.project) === -1; });
  var hiddenHere = all.filter(function(r){ return hid.indexOf(r.project) !== -1; });
  var comps = co === 'Geral' ? impactCompanies() : [co];
  var today = new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  var h = '<header class="ir-head"><div><div class="ir-eyebrow">Últimos e-mails de SPI enviados</div><h2 class="ir-title">' + impactEsc(co === 'Geral' ? 'Todas (JKA + Prestige)' : co) + '</h2>'
    + '<div class="ir-sub">Último e-mail de cada projeto ativo com SPI abaixo de 1,000 (Atenção ou Crítico) · status, % de avanço e SPI do lançamento que foi no e-mail</div></div>'
    + '<div class="ir-gen">Gerado em ' + impactEsc(today) + '</div></header>';
  if (hiddenHere.length){
    h += '<div class="em-hidden">Fora deste relatório: ' + hiddenHere.map(function(r){
      return '<span class="em-hchip">' + impactEsc(r.project) + ' <button type="button" class="em-restore" data-project="' + impactEsc(r.project) + '" title="Voltar com este projeto para o relatório">voltar</button></span>';
    }).join(' ') + '</div>';
  }
  if (!list.length){ box.innerHTML = h + '<p class="ir-empty">Nenhum projeto ativo com SPI abaixo de 1,000 e e-mail de SPI registrado.</p>'; return; }
  comps.forEach(function(c){
    var items = list.filter(function(r){ return r.company === c; }).sort(function(a, b){ return (a.spi - b.spi) || a.project.localeCompare(b.project); });
    if (!items.length) return;
    var cnt = { crit: 0, warn: 0, good: 0 }; items.forEach(function(r){ if (cnt[r.status] !== undefined) cnt[r.status]++; });
    h += '<section class="ir-sec"><h3>' + impactEsc(c) + ' <span class="ir-h-note">' + items.length + ' projeto' + (items.length === 1 ? '' : 's')
      + ' · ' + cnt.crit + ' Crítico · ' + cnt.warn + ' Atenção</span></h3>'
      + '<div class="ir-tw"><table class="ir-table ir-fixed"><colgroup><col style="width:37%"><col style="width:10%"><col style="width:9%"><col style="width:8%"><col style="width:22%"><col style="width:14%"></colgroup>'
      + '<thead><tr><th>Projeto</th><th style="text-align:center">Escopo</th><th style="text-align:center">% Concl.</th><th style="text-align:center">SPI</th><th style="text-align:center">Status</th><th style="text-align:center">E-mail em</th></tr></thead><tbody>';
    items.forEach(function(r){
      var st = r.status;
      h += '<tr class="ir-main"><td><button type="button" class="em-hide" data-project="' + impactEsc(r.project) + '" title="Tirar este projeto do relatório">×</button><div class="ir-proj">' + impactEsc(r.label) + '</div>' + (r.prime ? '<div class="ir-muted">Prime ' + impactEsc(r.prime) + '</div>' : '') + '</td>'
        + '<td style="text-align:center">' + impactEsc(r.scope || '') + '</td>'
        + '<td style="text-align:center">' + impactPct(r.pct) + '</td>'
        + '<td style="text-align:center">' + (r.spi !== null ? fmtSpi(r.spi) : '—') + '</td>'
        + '<td style="white-space:nowrap;text-align:center"><span class="' + st + '">' + (st ? statusLabel[st] + ' · ' + statusRange[st] : '—') + '</span></td>'
        + '<td style="text-align:center">' + impactEsc(fmtMDYdt(r.sent)) + '</td></tr>';
    });
    h += '</tbody></table></div></section>';
  });
  box.innerHTML = h;
}
function fillEmailsCompany(){
  var seg = document.getElementById('emailsCompany'); if (!seg) return;
  seg.innerHTML = '';
  ['Geral'].concat(impactCompanies()).forEach(function(c){
    var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-company', c); b.className = 'pill' + (c === 'Geral' ? ' all' : '');
    b.innerHTML = '<span class="dot"></span><span>' + impactEsc(c === 'Geral' ? 'Todas' : c) + '</span>';
    b.setAttribute('aria-pressed', c === emailsRepState.company ? 'true' : 'false');
    seg.appendChild(b);
  });
}
async function openLastEmailsReport(){
  var ov = document.getElementById('emailsOverlay'); if (!ov) return;
  fillEmailsCompany();
  document.getElementById('emailsReport').innerHTML = '<p class="ir-empty">Carregando…</p>';
  ov.hidden = false; document.body.classList.add('impact-open');
  try { await loadEmailsHidden(); } catch (e){ emailsRepState.hidden = []; }
  try { emailsRepState.rows = await loadLastEmailsData(); }
  catch (e){ emailsRepState.rows = []; showToast('Não foi possível carregar o histórico de e-mails.', 'warn'); }
  renderLastEmailsReport();
}
function closeLastEmailsReport(){
  var ov = document.getElementById('emailsOverlay'); if (ov) ov.hidden = true;
  document.body.classList.remove('impact-open');
}
function printLastEmailsReport(){
  var co = emailsRepState.company, oldTitle = document.title;
  var today = new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  document.title = 'Ultimos e-mails SPI - ' + (co === 'Geral' ? 'Todas' : co) + ' - ' + today.replace(/\//g, '-');
  var wrap = buildReportPrint({ srcId: 'emailsReport', company: co, title: 'Últimos<br>E-mails SPI', footTitle: ['Relatório', 'Últimos E-mails SPI'],
    intro: 'Último e-mail de SPI enviado a cada projeto ativo com SPI abaixo de 1,000 (projetos com status Bom ou SPI = 1,000 ficam de fora) — ' + (co === 'Geral' ? 'Todas (JKA + Prestige)' : co) + '. Status, % de avanço e SPI são os do lançamento que foi no e-mail (data de referência).',
    field2: ['PROJETOS:', String(emailsRepState.rows.filter(function(r){ return (co === 'Geral' || r.company === co) && (emailsRepState.hidden || []).indexOf(r.project) === -1; }).length)] });
  document.body.classList.add('printing-impact');
  var done = function(){ document.body.classList.remove('printing-impact'); document.title = oldTitle; var w = document.getElementById('impactPrint'); if (w) w.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  var imgs = wrap ? [].slice.call(wrap.querySelectorAll('img')) : [];
  Promise.all(imgs.map(function(im){ return im.complete ? 1 : new Promise(function(r){ im.onload = im.onerror = r; }); })).then(function(){
    setTimeout(function(){ window.print(); setTimeout(done, 1500); }, 80);
  });
}
function initLastEmailsReport(){
  var btn = document.getElementById('btnLastEmails'); if (!btn) return;
  btn.addEventListener('click', openLastEmailsReport);
  document.getElementById('emailsClose').addEventListener('click', closeLastEmailsReport);
  document.getElementById('emailsPdf').addEventListener('click', printLastEmailsReport);
  document.getElementById('emailsReport').addEventListener('click', function(e){
    var hb = e.target.closest('button.em-hide'), rb = e.target.closest('button.em-restore');
    var hid = (emailsRepState.hidden || []).slice();
    if (hb){ var p = hb.getAttribute('data-project'); if (hid.indexOf(p) === -1) hid.push(p); saveEmailsHidden(hid); }
    else if (rb){ var q = rb.getAttribute('data-project'); saveEmailsHidden(hid.filter(function(x){ return x !== q; })); }
  });
  document.getElementById('emailsCompany').addEventListener('click', function(e){
    var b = e.target.closest('button[data-company]'); if (!b) return;
    emailsRepState.company = b.getAttribute('data-company');
    [].forEach.call(this.querySelectorAll('button'), function(x){ x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    renderLastEmailsReport();
  });
  document.addEventListener('keydown', function(e){
    var ov = document.getElementById('emailsOverlay');
    if (e.key === 'Escape' && ov && !ov.hidden) closeLastEmailsReport();
  });
}

/* Projetos finalizados (só admin): projetos que saíram do painel (encerrados ou sem lançamento na semana mais recente),
   com os dados do último lançamento; clicar no projeto abre o histórico semana a semana — na tela e em PDF */
var finishedState = { company: 'Geral', open: {} };
function finishedProjects(){
  var lastWeek = weeks[weeks.length - 1], by = {};
  DATA.forEach(function(d){
    if (excludedProjects.has(d.project)) return;
    (by[d.project] = by[d.project] || []).push(d);
  });
  return Object.keys(by).filter(function(p){
    return !by[p].some(function(d){ return d.week === lastWeek && !isHiddenRow(d); });
  }).map(function(p){
    var rows = by[p].filter(function(d){ return !isHiddenRow(d); }).sort(function(a, b){ return a.week < b.week ? -1 : (a.week > b.week ? 1 : 0); });
    if (!rows.length) return null;
    var last = rows[rows.length - 1], pct = null, pm = '';
    // dados finais = último lançamento com avanço: em alguns projetos antigos, depois dos 100%, o % voltou a zero (e o SPI a 1,000)
    rows.forEach(function(d){ if (Number(d.pct_complete) > 0){ last = d; pct = Number(d.pct_complete); } if (d.pm_name) pm = d.pm_name; });
    var sched = Number(last.schedule_duration) || 0;
    return { project: p, company: last.company, label: projectLabel(last), scope: last.scope, prime: primeOf(p), pm: pm, rows: rows, last: last, pct: pct,
      base: Number(last.baseline_duration) || 0, sched: sched, fv: Number(last.finish_variance) || 0, spi: sched > 0 ? Number(last.spi) : null };
  }).filter(Boolean).sort(function(a, b){ return a.last.week < b.last.week ? 1 : (a.last.week > b.last.week ? -1 : a.project.localeCompare(b.project)); });
}
function finishedDur(v){ var r = Math.round(v * 10) / 10; return impactNum(r, r % 1 === 0 ? 0 : 1); }
function finishedList(){ return finishedProjects().filter(function(r){ return finishedState.company === 'Geral' || r.company === finishedState.company; }); }
function renderFinishedReport(){
  var box = document.getElementById('finishedReport'); if (!box) return;
  var co = finishedState.company, list = finishedList();
  var today = new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  var h = '<header class="ir-head"><div><div class="ir-eyebrow">Projetos finalizados</div><h2 class="ir-title">' + impactEsc(co === 'Geral' ? 'Todas (JKA + Prestige)' : co) + '</h2>'
    + '<div class="ir-sub">Projetos que saíram do painel, com os dados do último lançamento com avanço · clique no projeto para ver o histórico por semana</div></div>'
    + '<div class="ir-gen">Gerado em ' + impactEsc(today) + '</div></header>';
  if (!list.length){ box.innerHTML = h + '<p class="ir-empty">Nenhum projeto finalizado.</p>'; return; }
  var c8 = 'style="text-align:center"';
  (co === 'Geral' ? impactCompanies() : [co]).forEach(function(c){
    var items = list.filter(function(r){ return r.company === c; }); if (!items.length) return;
    var cnt = { crit: 0, warn: 0, good: 0 }, b = 0, s = 0;
    items.forEach(function(r){ if (r.spi !== null && r.pct !== null){ cnt[statusOf(r.spi)]++; b += r.base; s += r.sched; } });
    items.sort(function(x, y){ return (x.pct === null) - (y.pct === null); });
    h += '<section class="ir-sec"><h3>' + impactEsc(c) + ' <span class="ir-h-note">' + items.length + ' projeto' + (items.length === 1 ? '' : 's')
      + (s > 0 ? ' · SPI conjunto ' + fmtSpi(b / s) : '') + ' · ' + cnt.good + ' Bom · ' + cnt.warn + ' Atenção · ' + cnt.crit + ' Crítico</span></h3>'
      + '<div class="ir-tw"><table class="ir-table ir-fixed"><colgroup><col style="width:30%"><col style="width:9%"><col style="width:13%"><col style="width:8%"><col style="width:9%"><col style="width:10%"><col style="width:11%"><col style="width:10%"></colgroup>'
      + '<thead><tr><th>Projeto</th><th ' + c8 + '>Escopo</th><th ' + c8 + '>Semana final</th><th ' + c8 + '>% Concl.</th><th ' + c8 + '>SPI final</th><th ' + c8 + '>Status</th><th ' + c8 + ' title="Duração do baseline e duração final do schedule, em dias">Baseline / Final</th><th ' + c8 + ' title="Diferença do término contra o baseline, em dias (+ = atraso)">Término (dias)</th></tr></thead><tbody>';
    items.forEach(function(r){
      var st = r.spi !== null ? statusOf(r.spi) : '', open = !!finishedState.open[r.project];
      var meta = [r.prime ? 'Prime ' + r.prime : '', r.pm ? 'PM ' + r.pm : '', r.pct === null ? 'sem avanço registrado (fora do SPI conjunto)' : ''].filter(Boolean).join(' · ');
      h += '<tr class="fp-row"><td><button type="button" class="fp-toggle" data-project="' + impactEsc(r.project) + '" aria-expanded="' + open + '"><span class="fp-arrow" aria-hidden="true">' + (open ? '▾' : '▸') + '</span>' + impactEsc(r.label) + '</button>'
        + (meta ? '<div class="ir-muted fp-meta">' + impactEsc(meta) + '</div>' : '') + '</td>'
        + '<td ' + c8 + '>' + impactEsc(r.scope || '') + '</td>'
        + '<td ' + c8 + '>' + impactEsc(r.last.week) + '<div class="ir-muted">' + impactEsc(fmtDateMDY(r.last.date)) + '</div></td>'
        + '<td ' + c8 + '>' + impactPct(r.pct) + '</td>'
        + '<td ' + c8 + '><b>' + (r.spi !== null ? fmtSpi(r.spi) : '—') + '</b></td>'
        + '<td ' + c8 + '>' + (st ? '<span class="' + st + '">' + statusLabel[st] + '</span>' : '—') + '</td>'
        + '<td ' + c8 + '>' + (r.spi !== null ? finishedDur(r.base) + ' / ' + finishedDur(r.sched) : '—') + '</td>'
        + '<td ' + c8 + '>' + (r.spi !== null ? impactDays(r.fv) : '—') + '</td></tr>';
      if (open){
        h += '<tr class="fp-detail"><td colspan="8"><table class="fp-hist"><thead><tr><th>Semana</th><th>Data de referência</th><th>% Concl.</th><th>SPI</th><th>Status</th><th>Baseline</th><th>Schedule</th><th>Término (dias)</th></tr></thead><tbody>'
          + r.rows.slice().reverse().map(function(d){
            var ok = Number(d.schedule_duration) > 0, ds = ok ? statusOf(Number(d.spi)) : '';
            return '<tr><td>' + impactEsc(d.week) + '</td><td>' + impactEsc(fmtDateMDY(d.date)) + '</td><td>' + (Number(d.pct_complete) > 0 ? impactPct(d.pct_complete) : '—') + '</td><td>' + (ok ? fmtSpi(Number(d.spi)) : '—') + '</td><td>'
              + (ds ? '<span class="' + ds + '">' + statusLabel[ds] + '</span>' : '—') + '</td><td>' + (ok ? finishedDur(Number(d.baseline_duration) || 0) : '—') + '</td><td>' + (ok ? finishedDur(Number(d.schedule_duration)) : '—') + '</td><td>' + (ok ? impactDays(Number(d.finish_variance) || 0) : '—') + '</td></tr>';
          }).join('') + '</tbody></table></td></tr>';
      }
    });
    h += '</tbody></table></div></section>';
  });
  box.innerHTML = h;
}
function openFinishedReport(){
  var ov = document.getElementById('finishedOverlay'), seg = document.getElementById('finishedCompany'); if (!ov) return;
  seg.innerHTML = ['Geral'].concat(impactCompanies()).map(function(c){
    return '<button type="button" data-company="' + impactEsc(c) + '" class="pill' + (c === 'Geral' ? ' all' : '') + '" aria-pressed="' + (c === finishedState.company) + '"><span class="dot"></span><span>' + impactEsc(c === 'Geral' ? 'Todas' : c) + '</span></button>';
  }).join('');
  renderFinishedReport();
  ov.hidden = false; document.body.classList.add('impact-open');
  try { applyBrand(); } catch (e){}
}
function closeFinishedReport(){
  var ov = document.getElementById('finishedOverlay'); if (ov) ov.hidden = true;
  document.body.classList.remove('impact-open');
  try { applyBrand(); } catch (e){}
}
function printFinishedReport(){
  var co = finishedState.company, oldTitle = document.title, scope = co === 'Geral' ? 'Todas (JKA + Prestige)' : co;
  var today = new Date().toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  document.title = 'Projetos finalizados SPI - ' + (co === 'Geral' ? 'Todas' : co) + ' - ' + today.replace(/\//g, '-');
  var wrap = buildReportPrint({ srcId: 'finishedReport', company: co, title: 'Projetos<br>Finalizados SPI', footTitle: ['Relatório', 'Projetos Finalizados SPI'],
    intro: 'Projetos que saíram do painel de SPI — ' + scope + '. % concluído, SPI, durações e término são os do último lançamento com avanço de cada projeto.',
    field2: ['PROJETOS:', String(finishedList().length)] });
  document.body.classList.add('printing-impact');
  var done = function(){ document.body.classList.remove('printing-impact'); document.title = oldTitle; var w = document.getElementById('impactPrint'); if (w) w.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  var imgs = wrap ? [].slice.call(wrap.querySelectorAll('img')) : [];
  Promise.all(imgs.map(function(im){ return im.complete ? 1 : new Promise(function(r){ im.onload = im.onerror = r; }); })).then(function(){
    setTimeout(function(){ window.print(); setTimeout(done, 1500); }, 80);
  });
}
function initFinishedReport(){
  var btn = document.getElementById('btnFinished'); if (!btn) return;
  btn.addEventListener('click', openFinishedReport);
  document.getElementById('finishedClose').addEventListener('click', closeFinishedReport);
  document.getElementById('finishedPdf').addEventListener('click', printFinishedReport);
  document.getElementById('finishedReport').addEventListener('click', function(e){
    var b = e.target.closest('button.fp-toggle'); if (!b) return;
    var p = b.getAttribute('data-project');
    finishedState.open[p] = !finishedState.open[p];
    renderFinishedReport();
    [].forEach.call(this.querySelectorAll('button.fp-toggle'), function(x){ if (x.getAttribute('data-project') === p) x.focus(); });
  });
  document.getElementById('finishedCompany').addEventListener('click', function(e){
    var b = e.target.closest('button[data-company]'); if (!b) return;
    finishedState.company = b.getAttribute('data-company');
    [].forEach.call(this.querySelectorAll('button'), function(x){ x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    renderFinishedReport();
    try { applyBrand(); } catch (e){}
  });
  document.addEventListener('keydown', function(e){
    var ov = document.getElementById('finishedOverlay');
    if (e.key === 'Escape' && ov && !ov.hidden) closeFinishedReport();
  });
}

/* Anotações da reunião (só admin): itens levantados na reunião para fazer/atualizar antes da próxima — tabela meeting_notes */
var meetingNotes = [], meetingNoteEditId = null;
function mnEsc(s){ return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function mnDate(ts){ if (!ts) return ''; var d = new Date(ts); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' }); }
async function loadMeetingNotes(){
  if (!supabaseClient) return;
  try {
    var res = await supabaseClient.from('meeting_notes').select('*').order('created_at', { ascending: true });
    if (res.error) throw res.error;
    meetingNotes = res.data || [];
  } catch (e){ console.warn('meeting_notes', e); }
  renderMeetingNotes();
}
function updateMeetingNotesBadge(){
  var b = document.getElementById('meetingNotesBadge'); if (!b) return;
  var n = meetingNotes.filter(function(x){ return !x.done; }).length;
  b.textContent = n; b.hidden = !n;
}
function meetingNoteProjectOptions(){
  var sel = document.getElementById('meetingNoteProject'); if (!sel) return;
  var cur = sel.value;
  var lastWeek = weeks.length ? weeks[weeks.length - 1] : null;
  var byP = {};
  DATA.forEach(function(d){ if (!isHiddenRow(d) && (!lastWeek || d.week === lastWeek)) byP[d.project] = d.company; });
  meetingNotes.forEach(function(x){ if (x.project && !byP[x.project]) byP[x.project] = x.company || ''; });
  var names = Object.keys(byP).sort(function(a, b){ return (reportCompanyRank(byP[a]) - reportCompanyRank(byP[b])) || a.localeCompare(b); });
  sel.innerHTML = '<option value="">Geral (sem projeto)</option>' + names.map(function(n){ return '<option value="' + mnEsc(n) + '" data-co="' + mnEsc(byP[n]) + '">' + mnEsc(n) + (byP[n] ? ' — ' + mnEsc(byP[n]) : '') + '</option>'; }).join('');
  sel.value = cur && byP[cur] !== undefined ? cur : '';
}
function renderMeetingNotes(){
  updateMeetingNotesBadge();
  var pend = document.getElementById('meetingNotesPending'), done = document.getElementById('meetingNotesDone');
  if (!pend || !done) return;
  var item = function(x){
    return '<div class="mn-item' + (x.done ? ' done' : '') + '" data-id="' + x.id + '">'
      + '<input type="checkbox" class="mn-check"' + (x.done ? ' checked' : '') + ' title="' + (x.done ? 'Reabrir' : 'Marcar como feito') + '">'
      + '<div class="mn-body"><div class="mn-text">' + mnEsc(x.text) + '</div><div class="mn-meta">'
      + (x.project ? '<span class="mn-proj">' + mnEsc(x.project) + (x.company ? ' · ' + mnEsc(x.company) : '') + '</span> · ' : '<span class="mn-proj">Geral</span> · ')
      + 'anotado em ' + mnDate(x.created_at) + (x.done && x.done_at ? ' · feito em ' + mnDate(x.done_at) : '') + '</div></div>'
      + '<div class="mn-actions">' + (x.done ? '' : '<button type="button" class="history-action-btn mn-edit">Editar</button>') + '<button type="button" class="history-action-btn danger mn-del">Excluir</button></div></div>';
  };
  var p = meetingNotes.filter(function(x){ return !x.done; });
  var d = meetingNotes.filter(function(x){ return x.done; }).sort(function(a, b){ return String(b.done_at || '').localeCompare(String(a.done_at || '')); });
  pend.innerHTML = p.length ? p.map(item).join('') : '<div class="mn-empty">Nenhum item pendente.</div>';
  done.innerHTML = d.length ? d.map(item).join('') : '<div class="mn-empty">Nenhum item concluído.</div>';
  document.getElementById('meetingNotesPendingTitle').textContent = 'Pendentes (' + p.length + ')';
  document.getElementById('meetingNotesDoneTitle').textContent = 'Concluídos (' + d.length + ')';
}
function resetMeetingNoteForm(){
  meetingNoteEditId = null;
  document.getElementById('meetingNoteText').value = '';
  document.getElementById('meetingNoteProject').value = '';
  document.getElementById('meetingNoteSave').textContent = 'Adicionar';
  document.getElementById('meetingNoteCancel').hidden = true;
}
async function saveMeetingNote(){
  var txt = document.getElementById('meetingNoteText').value.trim();
  if (!txt){ showToast('Escreva o item antes de salvar.', 'warn'); return; }
  var sel = document.getElementById('meetingNoteProject');
  var opt = sel.options[sel.selectedIndex];
  var payload = { text: txt, project: sel.value || null, company: sel.value ? (opt.getAttribute('data-co') || null) : null, updated_at: new Date().toISOString() };
  var res = meetingNoteEditId
    ? await supabaseClient.from('meeting_notes').update(payload).eq('id', meetingNoteEditId).select()
    : await supabaseClient.from('meeting_notes').insert(payload).select();
  if (res.error || !res.data || !res.data.length){ showToast('Não foi possível salvar a anotação.', 'error'); console.warn(res.error); return; }
  showToast(meetingNoteEditId ? 'Anotação atualizada.' : 'Anotação adicionada.');
  resetMeetingNoteForm();
  await loadMeetingNotes();
}
function openMeetingNotes(){
  meetingNoteProjectOptions(); resetMeetingNoteForm(); renderMeetingNotes();
  document.getElementById('meetingNotesOverlay').hidden = false;
  setTimeout(function(){ document.getElementById('meetingNoteText').focus(); }, 30);
  loadMeetingNotes();
}
function closeMeetingNotes(){ document.getElementById('meetingNotesOverlay').hidden = true; }
function initMeetingNotes(){
  var btn = document.getElementById('btnMeetingNotes'), ov = document.getElementById('meetingNotesOverlay');
  if (!btn || !ov) return;
  if (!isAdminUser()){ btn.hidden = true; return; }
  btn.addEventListener('click', openMeetingNotes);
  document.getElementById('meetingNotesClose').addEventListener('click', closeMeetingNotes);
  ov.addEventListener('click', function(e){ if (e.target === ov) closeMeetingNotes(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && !ov.hidden) closeMeetingNotes(); });
  document.getElementById('meetingNoteSave').addEventListener('click', saveMeetingNote);
  document.getElementById('meetingNoteCancel').addEventListener('click', resetMeetingNoteForm);
  document.getElementById('meetingNoteText').addEventListener('keydown', function(e){ if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); saveMeetingNote(); } });
  ov.addEventListener('click', async function(e){
    var row = e.target.closest('.mn-item'); if (!row) return;
    var id = Number(row.getAttribute('data-id')), x = meetingNotes.filter(function(n){ return n.id === id; })[0]; if (!x) return;
    if (e.target.classList.contains('mn-check')){
      var nd = e.target.checked;
      var r = await supabaseClient.from('meeting_notes').update({ done: nd, done_at: nd ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', id).select();
      if (r.error || !r.data || !r.data.length){ showToast('Não foi possível atualizar o item.', 'error'); e.target.checked = !nd; return; }
      await loadMeetingNotes();
    } else if (e.target.classList.contains('mn-edit')){
      meetingNoteEditId = id;
      document.getElementById('meetingNoteText').value = x.text;
      meetingNoteProjectOptions(); document.getElementById('meetingNoteProject').value = x.project || '';
      document.getElementById('meetingNoteSave').textContent = 'Atualizar';
      document.getElementById('meetingNoteCancel').hidden = false;
      document.getElementById('meetingNoteText').focus();
    } else if (e.target.classList.contains('mn-del')){
      if (!window.confirm('Excluir esta anotação? Essa ação não pode ser desfeita.')) return;
      var d = await supabaseClient.from('meeting_notes').delete().eq('id', id);
      if (d.error){ showToast('Não foi possível excluir o item.', 'error'); return; }
      if (meetingNoteEditId === id) resetMeetingNoteForm();
      await loadMeetingNotes();
    }
  });
  loadMeetingNotes();
}
function initImpactReport(){
  var btn = document.getElementById('btnImpactReport');
  if (!btn) return;
  btn.addEventListener('click', openImpactReport);
  document.getElementById('impactClose').addEventListener('click', closeImpactReport);
  document.getElementById('impactPdf').addEventListener('click', printImpactReport);
  document.getElementById('impactWeek').addEventListener('change', function(e){ impactState.week = e.target.value; renderImpactReport(); });
  document.getElementById('impactCompany').addEventListener('click', function(e){
    var b = e.target.closest('button[data-company]'); if (!b) return;
    impactState.company = b.getAttribute('data-company');
    [].forEach.call(this.querySelectorAll('button'), function(x){ x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
    renderImpactReport();
    try { applyBrand(); } catch (e){}
  });
  document.addEventListener('keydown', function(e){
    var ov = document.getElementById('impactOverlay');
    if (e.key === 'Escape' && ov && !ov.hidden) closeImpactReport();
  });
}

/* clique no número de projetos (faixa ou empresa): abre, logo abaixo da linha, a lista dos projetos
   com SPI e % físico; clicar no nome abre o histórico de SPI do projeto no gráfico */
var bdOpen = { band: null, company: null };
function ensureBdCss(){
  if (document.getElementById('bdListCss')) return;
  var st = document.createElement('style'); st.id = 'bdListCss';
  st.textContent = '.bd-count{ font:inherit; font-weight:600; color: var(--accent, var(--text-primary)); background:none; border:none; padding:1px 4px; margin:-1px -4px; border-radius:4px; cursor:pointer; text-decoration:none; }'
    + '.bd-count:hover, .bd-count[aria-expanded="true"]{ background: var(--surface-2, rgba(127,127,127,.12)); text-decoration:none; }'
    + '.bd-count[disabled]{ cursor:default; text-decoration:none; color:inherit; opacity:.6; }'
    + 'tr.bd-list-row > td{ padding:0 0 8px !important; border-top:none !important; }'
    + '.bd-list{ display:flex; flex-direction:column; gap:1px; padding:6px 8px; border-radius:6px; background: var(--surface-2, rgba(127,127,127,.08)); max-height:260px; overflow:auto; }'
    + '.bd-li{ display:flex; align-items:center; gap:8px; font-size:12.5px; padding:3px 2px; }'
    + '.bd-li .bd-name{ flex:1; min-width:0; text-align:left; font:inherit; color: var(--text-primary); background:none; border:none; padding:0; cursor:pointer; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }'
    + '.bd-li .bd-name:hover{ text-decoration:underline; }'
    + '.bd-li .bd-co{ font-size:11px; color: var(--text-muted); }'
    + '.bd-li .bd-pct{ font-size:11.5px; color: var(--text-muted); min-width:34px; text-align:right; }'
    + '.bd-li .bd-val{ min-width:42px; text-align:right; }';
  document.head.appendChild(st);
}
function bdCountCell(list, kind, key, tbody, tr, cols){
  var td = document.createElement('td'); td.className = 'num';
  var b = document.createElement('button'); b.type = 'button'; b.className = 'bd-count'; b.textContent = list.length;
  if (!list.length){ b.disabled = true; td.appendChild(b); return td; }
  b.title = 'Ver os projetos (' + list.length + ')';
  var open = bdOpen[kind] === key;
  b.setAttribute('aria-expanded', open ? 'true' : 'false');
  b.addEventListener('click', function(){ bdOpen[kind] = (bdOpen[kind] === key) ? null : key; render(); });
  td.appendChild(b);
  if (open){
    // a linha da lista entra logo depois da linha do número (depois que ela for inserida)
    setTimeout(function(){
      var lr = document.createElement('tr'); lr.className = 'bd-list-row';
      var ltd = document.createElement('td'); ltd.colSpan = cols;
      var box = document.createElement('div'); box.className = 'bd-list';
      // lista da faixa: agrupada por empresa (JKA, depois Prestige) e, dentro de cada empresa, menor SPI primeiro
      // lista da empresa: maior % físico primeiro (empate: menor SPI primeiro)
      list.slice().sort(function(a, c){
        if (kind === 'company') return (Number(c.pct_complete) || 0) - (Number(a.pct_complete) || 0) || (Number(a.spi) || 0) - (Number(c.spi) || 0) || String(a.project).localeCompare(String(c.project));
        return String(a.company || '').localeCompare(String(c.company || '')) || (Number(a.spi) || 0) - (Number(c.spi) || 0) || String(a.project).localeCompare(String(c.project));
      }).forEach(function(d){
        var li = document.createElement('div'); li.className = 'bd-li';
        var nm = document.createElement('button'); nm.type = 'button'; nm.className = 'bd-name'; nm.textContent = d.project;
        nm.title = 'Ver o histórico de SPI de ' + d.project;
        nm.addEventListener('click', function(){ state.isolatedProject = d.project; state.trendMode = true; render(); var c = document.getElementById('chart'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
        var co = document.createElement('span'); co.className = 'bd-co'; co.textContent = kind === 'band' ? d.company : (d.band || '');
        var pc = document.createElement('span'); pc.className = 'bd-pct'; pc.textContent = fmtPct(d.pct_complete); pc.title = '% físico concluído';
        var sv = document.createElement('span'); sv.className = 'bd-val ' + statusOf(d.spi); sv.textContent = fmtSpi(d.spi);
        li.appendChild(nm); li.appendChild(co); li.appendChild(pc); li.appendChild(sv);
        box.appendChild(li);
      });
      ltd.appendChild(box); lr.appendChild(ltd);
      if (tr.parentNode === tbody) tbody.insertBefore(lr, tr.nextSibling);
    }, 0);
  }
  return td;
}
function renderBandBreakdown(rows){
  var tbody = document.getElementById('bandBreakdownBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  var order = PCT_BANDS;
  order.forEach(function(band){
    var list = rows.filter(function(d){ return d.band === band; });
    var tr = document.createElement('tr');
    var tdB = document.createElement('td'); tdB.textContent = band; tr.appendChild(tdB);
    ensureBdCss();
    tr.appendChild(bdCountCell(list, 'band', band, tbody, tr, 3));
    tr.appendChild(spiCell(list));
    tbody.appendChild(tr);
  });
}
function renderCompanyBreakdown(rows){
  var tbody = document.getElementById('companyBreakdownBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  var present = Array.from(new Set(rows.map(function(d){ return d.company; }))).sort();
  if (!present.length){
    var tr0 = document.createElement('tr');
    var td0 = document.createElement('td'); td0.colSpan = 3; td0.className = 'bd-empty'; td0.textContent = 'Nenhum projeto para esta seleção.';
    tr0.appendChild(td0); tbody.appendChild(tr0);
    return;
  }
  present.forEach(function(company){
    var list = rows.filter(function(d){ return d.company === company; });
    var tr = document.createElement('tr');

    var tdC = document.createElement('td'); tdC.textContent = company; tr.appendChild(tdC);

    ensureBdCss();
    tr.appendChild(bdCountCell(list, 'company', company, tbody, tr, 3));
    tr.appendChild(spiCell(list));
    tbody.appendChild(tr);
  });
}

/* ---------- evolução do SPI global por semana (só existe no index.html, visão admin) ---------- */
function computeSpiEvolution(){
  var out = [];
  weeks.forEach(function(w){
    var list = rowsForWeek(w);
    var spi = weightedSpi(list);
    if (spi === null) return;
    // data de referência da semana = a data dos lançamentos (a mais frequente), igual ao histórico do projeto
    var cnt = {}, ref = '';
    list.forEach(function(d){ if (d.date){ cnt[d.date] = (cnt[d.date] || 0) + 1; if (!ref || cnt[d.date] > cnt[ref]) ref = d.date; } });
    out.push({ week: w, ref: fmtDateMDY(ref || dateFromWeekLabel(w)), spi: spi, n: list.length });
  });
  out.forEach(function(r, i){
    var prev = i > 0 ? out[i - 1] : null;
    r.delta = prev ? r.spi - prev.spi : null;
    r.pct = prev ? pctChange(r.delta, prev.spi) : null;
  });
  return out;
}
function evoDeltaClass(d){
  if (d === null || d === undefined) return 'flat';
  return d > SPI_EPSILON ? 'good' : (d < -SPI_EPSILON ? 'crit' : 'flat');
}
function fmtSignedSpi(d){
  if (d === null || d === undefined) return '—';
  if (Math.abs(d) <= SPI_EPSILON) return '0,000';
  return (d > 0 ? '+' : '−') + fmtSpi(Math.abs(d));
}
function fmtSignedPct(p){
  if (p === null || p === undefined) return '—';
  if (Math.abs(p) < 0.05) return '0,0%';
  return (p > 0 ? '+' : '−') + Math.abs(p).toFixed(1).replace('.', ',') + '%';
}
var evoResizeT = null;
window.addEventListener('resize', function(){ clearTimeout(evoResizeT); evoResizeT = setTimeout(function(){ try { renderSpiEvolution(); } catch (e){} }, 200); });
function renderSpiEvolution(){
  var card = document.getElementById('spiEvolutionCard');
  var body = document.getElementById('spiEvolutionBody');
  var box = document.getElementById('spiEvolutionChart');
  if (!card || !body || !box) return;
  var data = computeSpiEvolution();

  // tabela (semana mais recente primeiro)
  body.innerHTML = '';
  if (!data.length){
    body.innerHTML = '<tr><td colspan="5" class="bd-empty">Nenhum dado para a seleção atual.</td></tr>';
    box.innerHTML = '';
    return;
  }
  data.slice().reverse().forEach(function(r){
    var tr = document.createElement('tr');
    if (r.week === state.week) tr.className = 'sel';
    tr.setAttribute('data-week', r.week);
    var c = evoDeltaClass(r.delta);
    var arrow = c === 'good' ? '▲ ' : (c === 'crit' ? '▼ ' : '');
    tr.innerHTML = '<td title="Semana ' + escapeHtmlEvo(r.week) + '">' + escapeHtmlEvo(r.ref) + '</td>'
      + '<td class="num">' + r.n + '</td>'
      + '<td class="num"><span class="bd-val ' + statusOf(r.spi) + '">' + fmtSpi(r.spi) + '</span></td>'
      + '<td class="num"><span class="evo-delta ' + c + '">' + (r.delta === null ? '—' : arrow + fmtSignedSpi(r.delta)) + '</span></td>'
      + '<td class="num"><span class="evo-delta ' + c + '">' + fmtSignedPct(r.pct) + '</span></td>';
    body.appendChild(tr);
  });

  // gráfico: linha do SPI global (em cima) + barras da variação semana a semana (embaixo)
  // desenha na largura real do quadro: fontes ficam no tamanho certo (11 px) e não "incham" ao esticar
  var W = Math.max(480, Math.round(box.clientWidth || 760)), padL = 44, padR = 12, top = 24, h1 = 190, gap = 40, h2 = 70, bottom = 30;
  var H = top + h1 + gap + h2 + bottom;
  var n = data.length;
  var step = n > 1 ? (W - padL - padR) / (n - 1) : 0;
  var xAt = function(i){ return n > 1 ? padL + i * step : padL + (W - padL - padR) / 2; };
  var vals = data.map(function(r){ return r.spi; });
  var lo = Math.min.apply(null, vals.concat([1])), hi = Math.max.apply(null, vals.concat([1]));
  var stepY = (hi - lo) > 0.4 ? 0.1 : 0.05;
  lo = Math.floor((lo - 0.01) / stepY) * stepY; hi = Math.ceil((hi + 0.01) / stepY) * stepY;
  var yAt = function(v){ return top + (hi - v) / (hi - lo) * h1; };
  var deltas = data.map(function(r){ return r.delta || 0; });
  var dmax = Math.max.apply(null, deltas.map(Math.abs).concat([0.001]));
  var y0 = top + h1 + gap + h2 / 2;
  var yD = function(d){ return y0 - d / dmax * (h2 / 2 - 4); };
  var bw = Math.max(3, Math.min(9, (n > 1 ? step : 60) * 0.45));
  var color = { good: 'var(--status-good)', warn: 'var(--status-warning-text)', crit: 'var(--status-critical)', flat: 'var(--text-muted)' };
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Evolução do SPI global por semana">';
  // painel 1
  s += '<text class="evo-panel-label" x="' + padL + '" y="' + (top - 8) + '">SPI Global</text>';
  for (var v = lo; v <= hi + 1e-9; v += stepY){
    var y = yAt(v);
    s += '<line class="evo-axis" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>'
      + '<text x="' + (padL - 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end">' + v.toFixed(2).replace('.', ',') + '</text>';
  }
  if (1 >= lo && 1 <= hi) s += '<line class="evo-ref" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + yAt(1) + '" y2="' + yAt(1) + '"/><text class="evo-reflab" x="' + (W - padR) + '" y="' + (yAt(1) - 5) + '" text-anchor="end">meta 1,00</text>';
  // linha suavizada (curva monotônica, não "passa" dos pontos) + área clara abaixo
  var pts = data.map(function(r, i){ return [xAt(i), yAt(r.spi)]; });
  var path = evoSmoothPath(pts);
  if (pts.length > 1) s += '<path class="evo-area" d="' + path + ' L' + pts[pts.length - 1][0].toFixed(1) + ',' + (top + h1) + ' L' + pts[0][0].toFixed(1) + ',' + (top + h1) + ' Z"/>';
  s += '<path class="evo-line" d="' + path + '"/>';
  // painel 2
  s += '<text class="evo-panel-label" x="' + padL + '" y="' + (top + h1 + gap - 10) + '">Variação vs. semana anterior</text>';
  s += '<line class="evo-axis" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y0 + '" y2="' + y0 + '"/>';
  s += '<text x="' + (padL - 8) + '" y="' + (y0 + 3.5) + '" text-anchor="end">0</text>';
  // um grupo por semana (ponto + barra + destaque ao passar o mouse): a coluna inteira
  // da semana é área de hover, com linha-guia vertical, ponto/barra realçados e os valores.
  var colW = n > 1 ? step : (W - padL - padR);
  data.forEach(function(r, i){
    var x = xAt(i), py = yAt(r.spi), isSel = r.week === state.week;
    var wkLab = evoWeekLabel(r.week);
    var tip = wkLab + ' · ' + escapeHtmlEvo(r.ref) + ' — SPI ' + fmtSpi(r.spi) + (r.delta === null ? '' : ' (' + fmtSignedSpi(r.delta) + ' · ' + fmtSignedPct(r.pct) + ')') + ' — ' + r.n + ' projeto(s)';
    var g = '<g class="evo-week" data-week="' + escapeHtmlEvo(r.week) + '">';
    g += '<line class="evo-guide" x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + top + '" y2="' + (H - bottom) + '"/>';
    if (r.delta !== null){
      var c = evoDeltaClass(r.delta), y = yD(r.delta);
      var yTop = Math.min(y, y0), hh = Math.max(Math.abs(y - y0), 1.5);
      g += '<rect class="evo-bar" x="' + (x - bw / 2).toFixed(1) + '" y="' + yTop.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hh.toFixed(1) + '" rx="1.5" fill="' + color[c] + '"' + (isSel ? '' : ' opacity="0.55"') + '/>';
      var ly = r.delta >= 0 ? yTop - 6 : yTop + hh + 13;
      g += '<text class="evo-hl evo-hl-bar" x="' + x.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" style="fill:' + color[c] + '">' + fmtSignedSpi(r.delta) + ' (' + fmtSignedPct(r.pct) + ')</text>';
    }
    if (isSel) g += '<circle class="evo-sel-ring" cx="' + x.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="7"/>';
    g += '<circle class="evo-hl-ring" cx="' + x.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="9" style="stroke:' + color[statusOf(r.spi)] + '"/>';
    g += '<circle class="evo-dot' + (isSel ? ' sel' : '') + '" cx="' + x.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + (isSel ? 3.5 : 2.4) + '" fill="' + color[statusOf(r.spi)] + '"/>';
    var anc = n > 1 && i === 0 ? 'start' : (n > 1 && i === n - 1 ? 'end' : 'middle');
    g += '<text class="evo-hl evo-hl-spi" x="' + x.toFixed(1) + '" y="' + (py - 14).toFixed(1) + '" text-anchor="' + anc + '" style="fill:' + color[statusOf(r.spi)] + '">' + fmtSpi(r.spi) + '</text>';
    g += '<text class="evo-hl evo-hl-date" x="' + x.toFixed(1) + '" y="' + (H - bottom + 18) + '" text-anchor="' + anc + '">' + wkLab + ' · ' + escapeHtmlEvo(r.ref) + '</text>';
    g += '<rect class="evo-hit" x="' + (x - colW / 2).toFixed(1) + '" y="' + top + '" width="' + colW.toFixed(1) + '" height="' + (H - bottom - top + 24) + '"><title>' + tip + '</title></rect>';
    g += '</g>';
    s += g;
  });
  // eixo x (semanas) — rótulos espaçados para não sobrepor
  var every = Math.max(1, Math.ceil(n / Math.max(4, Math.floor((W - padL - padR) / 95))));
  var shortRef = function(s){ return String(s || '').replace(/^(\d{2}\/\d{2}\/)\d{2}(\d{2})$/, '$1$2'); };
  data.forEach(function(r, i){
    if (i !== n - 1 && (i % every || n - 1 - i < every)) return;
    var anc = n > 1 && i === 0 ? 'start' : (n > 1 && i === n - 1 ? 'end' : 'middle');
    var xx = anc === 'start' ? xAt(i) - 4 : (anc === 'end' ? xAt(i) + 4 : xAt(i));
    s += '<text class="evo-xlab" x="' + xx.toFixed(1) + '" y="' + (H - bottom + 18) + '" text-anchor="' + anc + '">' + escapeHtmlEvo(shortRef(r.ref)) + '</text>';
  });
  s += '</svg>';
  box.innerHTML = s;
  wireEvoHover(box, body);
}
// realce ao passar o mouse: a semana sob o mouse fica em destaque (guia, ponto, barra e valores)
// e as demais esmaecem; a linha correspondente na tabela abaixo também é destacada.
function wireEvoHover(box, body){
  var svg = box.querySelector('svg'); if (!svg) return;
  var cur = null;
  function set(g){
    if (g === cur) return;
    if (cur) cur.classList.remove('hover');
    Array.prototype.forEach.call(body.querySelectorAll('tr.hl'), function(tr){ tr.classList.remove('hl'); });
    cur = g;
    svg.classList.toggle('has-hover', !!g);
    if (!g) return;
    g.classList.add('hover');
    var wk = g.getAttribute('data-week');
    Array.prototype.forEach.call(body.querySelectorAll('tr[data-week]'), function(tr){ if (tr.getAttribute('data-week') === wk) tr.classList.add('hl'); });
  }
  svg.addEventListener('mouseover', function(e){ set(e.target.closest ? e.target.closest('.evo-week') : null); });
  svg.addEventListener('mouseleave', function(){ set(null); });
}
function evoSmoothPath(p){
  if (!p.length) return '';
  var f = function(v){ return v.toFixed(1); };
  if (p.length < 3) return 'M' + p.map(function(q){ return f(q[0]) + ',' + f(q[1]); }).join(' L');
  // Fritsch–Carlson (monotone cubic)
  var n = p.length, dx = [], m = [], t = [];
  for (var i = 0; i < n - 1; i++){ dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (i = 1; i < n - 1; i++) t[i] = (m[i - 1] * m[i] <= 0) ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  var d = 'M' + f(p[0][0]) + ',' + f(p[0][1]);
  for (i = 0; i < n - 1; i++){
    var h = dx[i] / 3;
    d += ' C' + f(p[i][0] + h) + ',' + f(p[i][1] + t[i] * h) + ' ' + f(p[i + 1][0] - h) + ',' + f(p[i + 1][1] - t[i + 1] * h) + ' ' + f(p[i + 1][0]) + ',' + f(p[i + 1][1]);
  }
  return d;
}
// "2026-42" → "Semana 42/2026" (rótulo da semana no hover do gráfico de evolução)
function evoWeekLabel(w){ var m = String(w || '').match(/^(\d{4})-(\d{1,2})$/); return m ? 'Semana ' + m[2] + '/' + m[1] : escapeHtmlEvo(w); }
function escapeHtmlEvo(v){ return String(v === null || v === undefined ? '' : v).replace(/[&<>"]/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

/* ---------- main render ---------- */
/* tela cheia (sem abas, barra de endereços e favoritos do navegador): botão no canto direito da barra do topo */
(function(){
  function add(){
    var bar = document.querySelector('.shellbar'); if (!bar || !document.documentElement.requestFullscreen || bar.querySelector('.sb-fs')) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'sb-fs';
    b.style.cssText = 'margin-left:auto;background:transparent;border:0;color:inherit;font:inherit;font-size:12.5px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;padding:6px 8px;border-radius:4px';
    var ON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    var OFF = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    function upd(){ var on = !!document.fullscreenElement; b.innerHTML = (on ? OFF : ON) + '<span>' + (on ? 'Sair da tela cheia' : 'Tela cheia') + '</span>'; b.title = on ? 'Sair da tela cheia (Esc)' : 'Ver em tela cheia, sem as barras do navegador'; }
    b.addEventListener('click', function(){ if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function(){}); });
    document.addEventListener('fullscreenchange', upd); upd();
    var lo = document.getElementById('btnTopLogout'); if (lo) bar.insertBefore(b, lo); else bar.appendChild(b);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();
/* marca da empresa: só quando a visão é de uma empresa (site da empresa ou filtro de uma só); visão geral fica neutra */
var BRAND = { JKA: ['JKA', 'CONSTRUCTION INC.', 'brand/jka-simbolo-branco.png'], Prestige: ['PRESTIGE', 'CONSTRUCTION GROUP', 'brand/prestige-simbolo-branco.png'],
  Avalon: ['AVALON', 'HOMES', 'brand/avalon-simbolo-branco.png'] };   // Avalon Homes: gestão das obras das duas empresas (visão com todas as empresas)
var shellTxt0 = null;
function applyBrand(){
  var co = currentUserCompanyScope || null;
  var impOv = document.getElementById('impactOverlay'), finOv = document.getElementById('finishedOverlay');
  if (!co && impOv && !impOv.hidden) co = (impactState && impactState.company !== 'Geral') ? impactState.company : null;   // Análise de impacto: cor da empresa escolhida no próprio relatório
  else if (!co && finOv && !finOv.hidden) co = finishedState.company !== 'Geral' ? finishedState.company : null;   // Projetos finalizados: idem
  else if (!co && emailsView()) co = emailsCo || null;
  else if (!co && state.companies && state.companies.size === 1){
    var all = {}; (DATA || []).forEach(function(d){ if (d && d.company) all[d.company] = 1; });
    if (Object.keys(all).length > 1) co = Array.from(state.companies)[0];
  }
  if (!BRAND[co]) co = null;
  // todas as empresas (sem filtro de uma empresa só): marca da Avalon Homes, que faz a gestão das obras da JKA e da Prestige
  if (!co && !currentUserCompanyScope && !(window.SPI_FORCED_VIEW && BRAND[window.SPI_FORCED_VIEW])) co = 'Avalon';
  var root = document.documentElement;
  if (co) root.setAttribute('data-co', co); else root.removeAttribute('data-co');
  var t = document.querySelector('.shellbar .sb-title'), sub = document.querySelector('.shellbar .sb-sub');
  if (!t) return;
  if (!shellTxt0) shellTxt0 = { t: t.innerHTML, s: sub ? sub.innerHTML : '' };
  if (!co){ t.innerHTML = shellTxt0.t; if (sub) sub.innerHTML = shellTxt0.s; return; }
  var b = BRAND[co];
  // Avalon Homes: mesmo logo da barra do site dos dossiês (símbolo + nome empilhados, em branco)
  t.innerHTML = co === 'Avalon' ? '<img class="sb-avalon-full" src="brand/avalon-logo-branco-40@2x.png" srcset="brand/avalon-logo-branco-40@1x.png 1x, brand/avalon-logo-branco-40@2x.png 2x, brand/avalon-logo-branco-40@3x.png 3x" alt="Avalon Homes" style="height:40px;width:auto;display:block">'
    : '<img class="sb-mark" src="' + b[2] + '" alt=""><span class="sb-co">' + b[0] + '</span><span class="sb-co2">' + b[1] + '</span>';
  if (sub) sub.textContent = 'Dashboard SPI';
}
function render(){
  try { applyBrand(); } catch (e){}
  var rows = currentRows();
  updateWeekDateBox();
  var svg = document.getElementById('chart');

  var idCount = document.getElementById('id-count');
  var idWeek = document.getElementById('id-week');
  if (idCount) idCount.textContent = rows.length;
  if (idWeek) idWeek.textContent = state.week || '—';
  updatePublishWeekUI();

  var btnEmailHead = document.getElementById('btnEmailHead');
  var isolatedRow = state.isolatedProject ? rows.find(function(d){ return d.project === state.isolatedProject; }) : null;
  if (btnEmailHead){
    btnEmailHead.disabled = !isolatedRow;
    btnEmailHead.title = isolatedRow ? 'Enviar e-mail de acompanhamento de SPI para ' + projectLabel(isolatedRow) : 'Clique no nome de um projeto na tabela para selecioná-lo';
  }
  var btnRemindHead = document.getElementById('btnRemindHead');
  if (btnRemindHead){
    // Habilitado com base no histórico do PROJETO (pm_email_log), não no
    // lançamento da semana atual — assim continua liberado nas semanas
    // seguintes ao envio original, dentro do ciclo mensal (ver
    // projectEmailDueInfo), em vez de exigir reenviar toda semana.
    var dueInfo = isolatedRow ? projectEmailDueInfo(isolatedRow.project) : null;
    if (!isolatedRow){
      btnRemindHead.disabled = true;
      btnRemindHead.title = 'Clique no nome de um projeto na tabela para selecioná-lo';
    } else if (!dueInfo || dueInfo.status !== 'ok'){
      btnRemindHead.disabled = true;
      btnRemindHead.title = (dueInfo && dueInfo.status === 'overdue')
        ? ('O e-mail mensal deste projeto venceu em ' + fmtDateMDY(isoDateOnly(dueInfo.dueDate)) + ' — envie "Enviar e-mail ao PM" de novo antes de lembrar.')
        : 'Envie primeiro o e-mail de acompanhamento de SPI ("Enviar e-mail ao PM") para este projeto.';
    } else {
      btnRemindHead.disabled = false;
      btnRemindHead.title = 'Enviar lembrete de retorno de SPI para ' + projectLabel(isolatedRow);
    }
  }
  var btnEmailHistoryHead = document.getElementById('btnEmailHistoryHead');
  if (btnEmailHistoryHead){
    btnEmailHistoryHead.disabled = !isolatedRow;
    btnEmailHistoryHead.title = isolatedRow ? 'Ver histórico de e-mails/lembretes/respostas de ' + projectLabel(isolatedRow) : 'Clique no nome de um projeto na tabela para selecioná-lo';
  }

  var withSpi = rows.filter(function(d){ return typeof d.spi === 'number' && d.pct_complete > 0; });
  // SPI Global = Σ Duração Base / Σ Duração Programada (ponderado pelo porte de cada
  // projeto, não a média simples dos SPIs individuais) — mesma fórmula da planilha de origem.
  // Os botões de status (Bom/Atenção/Crítico) também recortam este cálculo: entra no SPI só quem continua exibido no gráfico.
  var statusOn = ['good', 'warn', 'crit'].filter(function(k){ return state.companyStatusFilter[k]; });
  var spiFiltered = statusOn.length < 3;
  var sumOf = function(list, k){ return list.reduce(function(a, d){ return a + (Number(d[k]) || 0); }, 0); };
  var spiRows = spiFiltered ? rows.filter(function(d){ return state.companyStatusFilter[statusOf(d.spi)]; }) : rows;
  var sumBase = sumOf(spiRows, 'baseline_duration');
  var sumSched = sumOf(spiRows, 'schedule_duration');
  var spiGlobal = sumSched > 0 ? sumBase / sumSched : 0;
  var good = rows.filter(function(d){ return d.pct_complete > 0 && statusOf(d.spi) === 'good'; }).length;
  var warn = rows.filter(function(d){ return d.pct_complete > 0 && statusOf(d.spi) === 'warn'; }).length;
  var crit = rows.filter(function(d){ return d.pct_complete > 0 && statusOf(d.spi) === 'crit'; }).length;
  var notStarted = rows.filter(function(d){ return d.pct_complete === 0; }).length;

  var kpiAvgSpiEl = document.getElementById('kpiAvgSpi');
  kpiAvgSpiEl.textContent = sumSched > 0 ? fmtSpi(spiGlobal) : '—';
  // cor do SPI Global conforme a faixa (Bom > 1,00 · Atenção 0,85–1,00 · Crítico < 0,85), mesma regra de statusOf
  kpiAvgSpiEl.classList.remove('good', 'warn', 'crit');
  if (sumSched > 0) kpiAvgSpiEl.classList.add(statusOf(spiGlobal));
  // com filtro ligado, o texto diz o que entrou na conta e mantém o SPI de todos à vista, para não ser lido como o SPI oficial da semana
  var schedAll = sumOf(rows, 'schedule_duration');
  document.getElementById('kpiAvgSpiSub').textContent = !spiFiltered
    ? 'ponderado por duração · ' + rows.length + ' projeto(s)'
    : (statusOn.length ? 'só ' + statusOn.map(function(k){ return statusLabel[k]; }).join(' + ') + ' · ' + spiRows.length + ' de ' + rows.length + ' projetos' : 'nenhum status selecionado')
      + (schedAll > 0 ? ' · todos: ' + fmtSpi(sumOf(rows, 'baseline_duration') / schedAll) : '');
  document.getElementById('kpiGood').textContent = good;
  document.getElementById('kpiGoodSub').textContent = withSpi.length ? Math.round(good / withSpi.length * 100) + '% da seleção' : ' ';
  document.getElementById('kpiWarn').textContent = warn;
  document.getElementById('kpiWarnSub').textContent = withSpi.length ? Math.round(warn / withSpi.length * 100) + '% da seleção' : ' ';
  document.getElementById('kpiCrit').textContent = crit;
  var critParts = [];
  if (withSpi.length) critParts.push(Math.round(crit / withSpi.length * 100) + '% da seleção');
  if (notStarted) critParts.push(notStarted + ' ainda não iniciado(s)');
  document.getElementById('kpiCritSub').textContent = critParts.length ? critParts.join(' · ') : ' ';

  renderBandBreakdown(rows);
  renderCompanyBreakdown(rows);
  try { renderSpiEvolution(); } catch (e){ console.warn("Evolução do SPI", e); }

  var chartRows = state.isolatedProject
    ? rows.filter(function(d){ return d.project === state.isolatedProject; })
    : rows;

  // por padrão o gráfico (SVG) fica visível e a grade de empresa escondida;
  // só o modo "histórico por empresa" em grade inverte isso, abaixo.
  var chartShellEl = document.getElementById('chartShell');
  var legendEl = document.getElementById('legend');
  var companyGridEl = document.getElementById('companyGrid');
  if (chartShellEl) chartShellEl.hidden = false;
  if (legendEl) legendEl.hidden = false;
  if (companyGridEl) companyGridEl.hidden = true;

  if (state.trendMode && state.isolatedProject){
    // modo "histórico": o gráfico principal vira uma linha de SPI por semana
    // do projeto isolado, em vez da dispersão por % concluído.
    hideTooltip();
    var trendRows = projectTrendRows(state.isolatedProject);
    updateChartHeading('project', state.isolatedProject, trendRows.length);
    buildTrendStaticChart(trendRows);
    drawTrendSeries(trendRows);
  } else if (state.companyGridView){
    // grade com uma mini-linha de SPI ao longo do tempo por projeto, para os
    // projetos da seleção atual de Empresa/Escopo. O filtro de status (Bom/
    // Atenção/Crítico) recorta quais projetos aparecem.
    hideTooltip();
    var gridData = filteredTrendGroups();
    var visibleGroups = gridData.groups.filter(function(g){ return state.companyStatusFilter[g.status]; });
    updateChartHeading('grid', null, visibleGroups.length);
    if (chartShellEl) chartShellEl.hidden = true;
    if (legendEl) legendEl.hidden = true;
    if (companyGridEl) companyGridEl.hidden = false;
    renderCompanyGrid({ weeks: gridData.weeks, groups: visibleGroups });
  } else {
    if (state.isolatedProject) updateChartHeading('isolated', state.isolatedProject);
    else updateChartHeading(null, null);
    buildStaticChart();

    // os botões de status (Bom/Atenção/Crítico) também recortam a dispersão:
    // desmarcar um deles esconde os pontos (e rótulos) daquele status aqui.
    var statusFilteredRows = chartRows.filter(function(d){ return state.companyStatusFilter[statusOf(d.spi)]; });

    // draw highest-SPI (safest) dots first, lowest-SPI (most critical) last, so
    // critical points render on top when markers overlap.
    var byRenderOrder = statusFilteredRows.slice().sort(function(a, b){ return b.spi - a.spi; });
    byRenderOrder.forEach(function(d){
      var cx = xScale(Math.min(Math.max(d.pct_complete, 0), 1));
      var cy = yScale(Math.min(Math.max(d.spi, yMin), yMax));
      var color = STATUS_COLOR[statusOf(d.spi)];
      var hit = el('circle', { class: 'dot-hit', cx: cx, cy: cy, r: 13, tabindex: '0', role: 'img',
        'aria-label': projectLabel(d) + ', ' + d.company + ', ' + fmtPct(d.pct_complete) + ' concluído, SPI ' + fmtSpi(d.spi) }, svg);
      el('circle', { class: 'dot-mark', cx: cx, cy: cy, r: 5, fill: color }, svg);
      hit.addEventListener('pointerenter', function(){ showTooltip(cx, cy, d); });
      hit.addEventListener('pointermove', function(){ showTooltip(cx, cy, d); });
      hit.addEventListener('pointerleave', hideTooltip);
      hit.addEventListener('focus', function(){ showTooltip(cx, cy, d); });
      hit.addEventListener('blur', hideTooltip);
      hit.addEventListener('click', function(){
        state.isolatedProject = d.project;
        state.trendMode = true;
        render();
      });
      hit.addEventListener('keydown', function(e){
        if (e.key === 'Enter' || e.key === ' '){
          e.preventDefault();
          state.isolatedProject = d.project;
          state.trendMode = true;
          render();
        }
      });
    });

    // direct-label every point in the current selection, decluttered so long
    // project names don't stack on top of each other. Placed before the pinned
    // tooltip below so positionTooltip() can see the real label elements (and
    // steer clear of them) when it runs.
    placeDirectLabels(statusFilteredRows, svg);

    // when a single project is isolated, pin its tooltip open (no hover needed)
    // so the chart can be screenshotted/copied with the project's data visible —
    // e.g. to paste into an e-mail.
    if (state.isolatedProject && statusFilteredRows.length === 1){
      var iso = statusFilteredRows[0];
      var isoCx = xScale(Math.min(Math.max(iso.pct_complete, 0), 1));
      var isoCy = yScale(Math.min(Math.max(iso.spi, yMin), yMax));
      showTooltip(isoCx, isoCy, iso, true);
    } else {
      hideTooltip();
    }
  }

  var sorted = rows.slice().sort(function(a, b){
    var k = state.sortKey;
    var av = k === 'status' ? statusOf(a.spi) : a[k];
    var bv = k === 'status' ? statusOf(b.spi) : b[k];
    if (typeof av === 'string'){ av = av.toLowerCase(); bv = bv.toLowerCase(); }
    var cmp = av < bv ? -1 : av > bv ? 1 : 0;
    return state.sortDir === 'asc' ? cmp : -cmp;
  });

  var tbody = document.getElementById('tableBody');
  tbody.innerHTML = '';
  var awCount = document.getElementById('awaitingCount');
  if (awCount){
    var nAw = isAdminUser() ? sorted.filter(function(d){ return d.awaiting_review; }).length : 0;
    awCount.hidden = nAw === 0;
    awCount.textContent = nAw + (nAw === 1 ? ' aguardando revisão' : ' aguardando revisão');
  }
  if (!sorted.length){
    var tr0 = document.createElement('tr'); tr0.className = 'empty-row';
    var td0 = document.createElement('td'); td0.colSpan = isAdminUser() ? 7 : 6; td0.textContent = 'Nenhum lançamento para esta seleção.';
    tr0.appendChild(td0); tbody.appendChild(tr0);
  }
  sorted.forEach(function(d){
    var tr = document.createElement('tr');
    if (state.isolatedProject === d.project) tr.classList.add('row-isolated');
    if (isAdminUser() && d.awaiting_review) tr.classList.add('row-awaiting');

    var tdProj = document.createElement('td');
    var projLink = document.createElement('span');
    projLink.className = 'project-pick';
    projLink.textContent = projectLabel(d);
    projLink.tabIndex = 0;
    projLink.setAttribute('role', 'button');
    var isolating = state.isolatedProject === d.project;
    projLink.setAttribute('aria-pressed', isolating ? 'true' : 'false');
    projLink.setAttribute('aria-label', (isolating ? 'Remover destaque de ' : 'Mostrar apenas ') + projectLabel(d) + ' no gráfico');
    projLink.addEventListener('click', function(e){
      e.stopPropagation();
      state.isolatedProject = (state.isolatedProject === d.project) ? null : d.project;
      state.trendMode = false;
      render();
    });
    projLink.addEventListener('keydown', function(e){
      if (e.key === 'Enter' || e.key === ' '){
        e.preventDefault(); e.stopPropagation();
        state.isolatedProject = (state.isolatedProject === d.project) ? null : d.project;
        state.trendMode = false;
        render();
      }
    });
    tdProj.appendChild(projLink);
    // Prime do Controlador.ia embaixo do código e nome — só na visão do admin
    if (isAdminUser() && primeOf(d.project)){
      var pr = document.createElement('div'); pr.className = 'prime-sub';
      pr.textContent = 'Prime ' + primeOf(d.project);
      tdProj.appendChild(pr);
    }
    if (isAdminUser() && d.awaiting_review){
      var aw = document.createElement('div'); aw.className = 'awaiting-tag';
      aw.textContent = 'Aguardando revisão';
      aw.title = 'Schedule com pendência — abra o lançamento para ver o que verificar';
      tdProj.appendChild(aw);
    }
    tr.appendChild(tdProj);

    var tdCo = document.createElement('td'); tdCo.textContent = d.company; tr.appendChild(tdCo);

    var tdScope = document.createElement('td'); tdScope.textContent = d.scope; tr.appendChild(tdScope);
    var tdPct = document.createElement('td'); tdPct.className = 'num'; tdPct.textContent = fmtPct(d.pct_complete); tr.appendChild(tdPct);
    var tdSpi = document.createElement('td'); tdSpi.className = 'num'; tdSpi.textContent = fmtSpi(d.spi); tr.appendChild(tdSpi);

    var tdStatus = document.createElement('td');
    var st = statusOf(d.spi);
    var pill = document.createElement('span'); pill.className = 'status-pill ' + st;
    pill.textContent = statusLabel[st] + ' · ' + statusRange[st];
    tdStatus.appendChild(pill); tr.appendChild(tdStatus);

    if (isAdminUser()){
      var tdActions = document.createElement('td');
      var excludeBtn = document.createElement('button');
      excludeBtn.type = 'button';
      excludeBtn.className = 'btn ghost small exclude-row';
      var endBtn = document.createElement('button');
      endBtn.type = 'button';
      endBtn.className = 'btn ghost small exclude-row';
      endBtn.textContent = 'Encerrar';
      endBtn.title = 'Esconde "' + d.project + '" a partir da semana ' + d.week + ' — as semanas anteriores continuam no painel';
      endBtn.addEventListener('click', function(e){
        e.stopPropagation();
        openEndConfirm(d.project, d.week);
      });
      tdActions.appendChild(endBtn);
      excludeBtn.textContent = 'Excluir projeto';
      excludeBtn.title = 'Remove "' + d.project + '" do painel em TODAS as semanas, inclusive as anteriores (reversível em "Projetos excluídos / encerrados")';
      excludeBtn.addEventListener('click', function(e){
        e.stopPropagation();
        openExcludeConfirm(d.project);
      });
      excludeBtn.style.marginLeft = '6px';
      tdActions.appendChild(excludeBtn);
      tr.appendChild(tdActions);

      tr.classList.add('clickable');
      tr.tabIndex = 0;
      tr.setAttribute('role', 'button');
      tr.setAttribute('aria-label', 'Editar lançamento de ' + projectLabel(d));
      tr.addEventListener('click', function(){ openModal('edit', d); });
      tr.addEventListener('keydown', function(e){
        if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); openModal('edit', d); }
      });
    }

    tbody.appendChild(tr);
  });

  Array.from(document.querySelectorAll('thead th[data-key]')).forEach(function(th){
    th.querySelectorAll('.arrow').forEach(function(a){ a.remove(); });
    if (th.dataset.key === state.sortKey){
      var arrow = document.createElement('span'); arrow.className = 'arrow';
      arrow.textContent = state.sortDir === 'asc' ? '▲' : '▼';
      th.appendChild(arrow);
    }
  });
}

/* ---------- add / edit modal ---------- */
function openModal(mode, row){
  editingKey = mode === 'edit' ? row.rowKey : null;
  editingRow = mode === 'edit' ? row : null;
  document.getElementById('modalTitle').textContent = mode === 'edit' ? 'Edit entry' : 'New entry';
  var errEl = document.getElementById('formError'); errEl.classList.remove('show'); errEl.textContent = '';
  var f = document.getElementById('entryForm'); f.reset();

  if (mode === 'edit'){
    document.getElementById('fCode').value = row.id || '';
    document.getElementById('fProject').value = row.project;
    document.getElementById('fCompany').value = row.company;
    document.getElementById('fScope').value = row.scope;
    document.getElementById('fWeek').value = inputValueFromWeekLabel(row.week);
    document.getElementById('fCr').value = row.cr;
    document.getElementById('fBaseline').value = row.baseline_duration;
    document.getElementById('fVariance').value = row.finish_variance;
    document.getElementById('fPct').value = Math.round(row.pct_complete * 100);
    document.getElementById('fPmEmail').value = row.pm_email || pmEmailForProject(row.project) || '';
    var fPmNameEdit = document.getElementById('fPmName');
    if (fPmNameEdit) fPmNameEdit.value = row.pm_name || pmNameForProject(row.project) || '';
    var fPrimeEdit = document.getElementById('fPrime');
    if (fPrimeEdit) fPrimeEdit.value = primeOf(row.project);
    var fAwaitEdit = document.getElementById('fAwaitingReview');
    if (fAwaitEdit) fAwaitEdit.checked = !!row.awaiting_review;
    var fAwaitNoteEdit = document.getElementById('fAwaitingNote');
    if (fAwaitNoteEdit) fAwaitNoteEdit.value = row.awaiting_note || '';
  } else {
    document.getElementById('fWeek').value = inputValueFromWeekLabel(state.week);
    document.getElementById('fCr').value = 0;
    document.getElementById('fVariance').value = 0;
    if (state.companies.size === 1) document.getElementById('fCompany').value = Array.from(state.companies)[0];
    if (state.scopes.size === 1) document.getElementById('fScope').value = Array.from(state.scopes)[0];
  }
  var delBtn = document.getElementById('btnDelete');
  resetDeleteButton();
  delBtn.hidden = mode !== 'edit';
  delBtn.disabled = false;

  updatePreview();
  syncPmSelect();
  syncAwaitingNote();
  document.getElementById('modalOverlay').hidden = false;
  document.getElementById('fProject').focus();
}
function closeModal(){
  document.getElementById('modalOverlay').hidden = true;
  editingKey = null;
  editingRow = null;
  resetDeleteButton();
}
function setFormBusy(b){
  document.getElementById('btnSave').disabled = b;
  document.getElementById('btnCancel').disabled = b;
  document.getElementById('btnDelete').disabled = b;
}

var deleteConfirming = false;
var deleteTimer = null;
function resetDeleteButton(){
  deleteConfirming = false;
  clearTimeout(deleteTimer);
  var b = document.getElementById('btnDelete');
  b.textContent = 'Excluir lançamento';
  b.classList.remove('danger'); b.classList.add('danger-outline');
}
// campo de descrição só aparece com "Aguardando revisão" marcado
function syncAwaitingNote(){
  var cb = document.getElementById('fAwaitingReview');
  var wrap = document.getElementById('fAwaitingNoteWrap');
  if (!cb || !wrap) return;
  wrap.hidden = !cb.checked;
}
function updatePreview(){
  var base = parseFloat(document.getElementById('fBaseline').value) || 0;
  var variance = parseFloat(document.getElementById('fVariance').value) || 0;
  var sched = base + variance;
  var spi = sched > 0 ? base / sched : 0;
  var pct = Math.max(0, Math.min(100, parseFloat(document.getElementById('fPct').value) || 0)) / 100;
  document.getElementById('prevSched').textContent = sched.toFixed(1) + ' d';
  document.getElementById('prevSpi').textContent = fmtSpi(spi);
  document.getElementById('prevBand').textContent = bandOf(pct);
}

function initFormListeners(){
  var fAwaitCb = document.getElementById('fAwaitingReview');
  if (fAwaitCb) fAwaitCb.addEventListener('change', function(){
    syncAwaitingNote();
    var n = document.getElementById('fAwaitingNote');
    if (fAwaitCb.checked && n) n.focus();
  });
  ['fBaseline', 'fVariance', 'fPct'].forEach(function(id){
    document.getElementById(id).addEventListener('input', updatePreview);
  });
  // auto-fill the PM e-mail from an existing entry of the same project, so
  // it only has to be typed once per project.
  var fProject = document.getElementById('fProject');
  if (fProject) fProject.addEventListener('change', function(){
    if (editingKey) return;
    var fPmEmail = document.getElementById('fPmEmail');
    if (fPmEmail && !fPmEmail.value.trim()){
      var known = pmEmailForProject(fProject.value.trim());
      if (known) fPmEmail.value = known;
    }
    var fPmName = document.getElementById('fPmName');
    if (fPmName && !fPmName.value.trim()){
      var knownName = pmNameForProject(fProject.value.trim());
      if (knownName) fPmName.value = knownName;
    }
    syncPmSelect();
  });
  var fCode = document.getElementById('fCode');
  if (fCode) fCode.addEventListener('change', function(){
    if (editingKey) return;
    var code = fCode.value.trim();
    if (!code) return;
    var match = DATA.find(function(d){ return d.id === code; });
    // código compartilhado por mais de um projeto (ex.: 231048 = Lakeside Phase 1A/1B/2; 250315 = Curtis 2A/2H/2K):
    // preenche só a empresa e deixa o projeto para escolher na lista
    var sameCode = DATA.filter(function(d){ return d.id === code; }).map(function(d){ return d.project; })
      .filter(function(v, i, l){ return l.indexOf(v) === i; });
    if (match && sameCode.length > 1){
      document.getElementById('fCompany').value = match.company;
      var fp = document.getElementById('fProject');
      if (sameCode.indexOf(fp.value.trim()) < 0){ fp.value = ''; fp.focus(); }
      showToast('O código ' + code + ' tem ' + sameCode.length + ' projetos (' + sameCode.join(', ') + ') — escolha o projeto.', '');
      return;
    }
    if (match){
      document.getElementById('fProject').value = match.project;
      document.getElementById('fCompany').value = match.company;
      document.getElementById('fScope').value = match.scope;
      var fPmEmail = document.getElementById('fPmEmail');
      if (fPmEmail && !fPmEmail.value.trim() && match.pm_email) fPmEmail.value = match.pm_email;
      var fPmName = document.getElementById('fPmName');
      if (fPmName && !fPmName.value.trim() && match.pm_name) fPmName.value = match.pm_name;
      var fPrimeC = document.getElementById('fPrime');
      if (fPrimeC && !fPrimeC.value.trim()) fPrimeC.value = primeOf(match.project);
      syncPmSelect();
    }
  });
  var btnAdd = document.getElementById('btnAdd');
  if (btnAdd) btnAdd.addEventListener('click', function(){ openModal('add'); });
  var btnAdvanceWeek = document.getElementById('btnAdvanceWeek');
  if (btnAdvanceWeek) btnAdvanceWeek.addEventListener('click', advanceWeek);
  var btnDeleteWeek = document.getElementById('btnDeleteWeek');
  if (btnDeleteWeek) btnDeleteWeek.addEventListener('click', btnDeleteWeekClick);
  var btnPublishWeek = document.getElementById('btnPublishWeek');
  if (btnPublishWeek) btnPublishWeek.addEventListener('click', btnPublishWeekClick);
  var btnExportData = document.getElementById('btnExportData');
  if (btnExportData) btnExportData.addEventListener('click', exportData);
  var btnImportData = document.getElementById('btnImportData');
  var importFileInput = document.getElementById('importFileInput');
  if (btnImportData && importFileInput){
    btnImportData.addEventListener('click', function(){ importFileInput.click(); });
    importFileInput.addEventListener('change', function(){
      if (importFileInput.files && importFileInput.files[0]) importDataFromFile(importFileInput.files[0]);
      importFileInput.value = '';
    });
  }
  var btnEmailHead = document.getElementById('btnEmailHead');
  if (btnEmailHead) btnEmailHead.addEventListener('click', function(){
    if (!state.isolatedProject) return;
    var row = currentRows().find(function(d){ return d.project === state.isolatedProject; });
    if (row) openEmailConfirm(row);
  });
  var btnRemindHead = document.getElementById('btnRemindHead');
  if (btnRemindHead) btnRemindHead.addEventListener('click', function(){
    if (!state.isolatedProject) return;
    var row = currentRows().find(function(d){ return d.project === state.isolatedProject; });
    if (row && row.email_sent_at) openRemindConfirm(row);
  });
  var btnEmailHistoryHead = document.getElementById('btnEmailHistoryHead');
  if (btnEmailHistoryHead) btnEmailHistoryHead.addEventListener('click', function(){
    if (!state.isolatedProject) return;
    var row = currentRows().find(function(d){ return d.project === state.isolatedProject; });
    if (row) openEmailHistory(row);
  });
  document.getElementById('modalClose').addEventListener('click', closeModal);
  document.getElementById('btnCancel').addEventListener('click', closeModal);
  document.getElementById('modalOverlay').addEventListener('click', function(e){
    if (e.target === document.getElementById('modalOverlay')) closeModal();
  });
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && !document.getElementById('modalOverlay').hidden) closeModal();
  });

  document.getElementById('btnDelete').addEventListener('click', async function(){
    if (!editingKey) return;
    var btn = document.getElementById('btnDelete');
    if (!deleteConfirming){
      deleteConfirming = true;
      btn.textContent = 'Confirmar exclusão';
      btn.classList.remove('danger-outline'); btn.classList.add('danger');
      deleteTimer = setTimeout(resetDeleteButton, 3500);
      return;
    }
    clearTimeout(deleteTimer);
    setFormBusy(true);
    var newData = DATA.filter(function(d){ return d.rowKey !== editingKey; });
    var ok = await persistData(newData);
    setFormBusy(false);
    if (ok){
      resetDeleteButton();
      recomputeDerivedLists();
      refreshFilterUI();
      closeModal();
      render();
      showToast('Lançamento excluído.', '');
    } else {
      resetDeleteButton();
    }
  });

  document.getElementById('entryForm').addEventListener('submit', async function(e){
    e.preventDefault();

    var code = document.getElementById('fCode').value.trim();
    var project = document.getElementById('fProject').value.trim();
    var company = document.getElementById('fCompany').value.trim();
    var scope = document.getElementById('fScope').value.trim();
    var weekLabel = weekLabelFromInputValue(document.getElementById('fWeek').value);
    var cr = parseFloat(document.getElementById('fCr').value) || 0;
    var base = parseFloat(document.getElementById('fBaseline').value);
    var variance = parseFloat(document.getElementById('fVariance').value) || 0;
    var pctRaw = parseFloat(document.getElementById('fPct').value);
    var pmEmail = document.getElementById('fPmEmail').value.trim();
    var pmNameEl = document.getElementById('fPmName');
    var pmName = pmNameEl ? pmNameEl.value.trim() : '';
    var primeEl = document.getElementById('fPrime');
    var primeVal = primeEl ? primeEl.value.trim() : null;
    var awaitEl = document.getElementById('fAwaitingReview');
    var awaitingReview = awaitEl ? awaitEl.checked : false;
    var awaitNoteEl = document.getElementById('fAwaitingNote');
    var awaitingNote = awaitingReview && awaitNoteEl ? awaitNoteEl.value.trim() : '';

    var errEl = document.getElementById('formError');
    if (!code || !project || !company || !scope || !weekLabel || isNaN(base) || base < 0 || isNaN(pctRaw)){
      errEl.textContent = 'Fill in project code, project, company, scope, week (format YYYY-Www), baseline duration and % complete.';
      errEl.classList.add('show');
      return;
    }
    errEl.classList.remove('show');

    // impede lançamento duplicado: já existe um registro para a mesma
    // empresa/projeto/escopo/semana? (ignora o próprio registro, se estiver
    // editando um já existente).
    var duplicate = DATA.some(function(d){
      return d.rowKey !== editingKey && d.company === company && d.project === project &&
        d.scope === scope && d.week === weekLabel;
    });
    if (duplicate){
      errEl.textContent = 'Já existe um lançamento para "' + project + '" (' + scope + ') na semana ' + weekLabel + '. Edite o lançamento existente em vez de criar um novo.';
      errEl.classList.add('show');
      return;
    }

    var sched = base + variance;
    var spi = sched > 0 ? base / sched : 0;
    var pct = Math.max(0, Math.min(100, pctRaw)) / 100;

    var rowKey = editingKey || newRowKey();
    var id = code;

    var row = {
      rowKey: rowKey, id: id, company: company, project: project, scope: scope,
      cr: cr, baseline_duration: round4(base), finish_variance: round4(variance),
      schedule_duration: round4(sched), spi: round4(spi),
      week: weekLabel, date: dateFromWeekLabel(weekLabel),
      pct_complete: round4(pct), band: bandOf(pct), pm_email: pmEmail, pm_name: pmName,
      // preserva o "1º e-mail enviado" deste lançamento ao editar (senão o
      // botão "Lembrar PM" voltaria a ficar bloqueado a cada edição comum).
      email_sent_at: editingKey && editingRow ? (editingRow.email_sent_at || null) : null,
      // "Aguardando revisão": schedule com pendência a confirmar com o responsável
      awaiting_review: awaitingReview,
      awaiting_note: awaitingNote || null
    };

    var newData = editingKey ? DATA.map(function(d){ return d.rowKey === editingKey ? row : d; }) : DATA.concat([row]);
    var wasEditing = !!editingKey;

    setFormBusy(true);
    var ok = await persistData(newData);
    setFormBusy(false);
    if (ok){
      if (primeVal !== null) await savePrime(project, code, primeVal);
      recomputeDerivedLists();
      refreshFilterUI();
      closeModal();
      render();
      showToast(wasEditing ? 'Lançamento atualizado.' : 'Lançamento adicionado.', '');
    }
  });
}

/* ---------- table sort header ---------- */
function initSortHeaders(){
  Array.from(document.querySelectorAll('thead th[data-key]')).forEach(function(th){
    th.addEventListener('click', function(){
      var key = th.dataset.key;
      if (state.sortKey === key){ state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc'; }
      else { state.sortKey = key; state.sortDir = 'asc'; }
      render();
    });
  });
}

/* ---------- week select ---------- */
function populateWeekOptions(){
  var sel = document.getElementById('weekSelect');
  if (!sel) return;
  sel.innerHTML = '';
  weeks.forEach(function(w){
    var opt = document.createElement('option'); opt.value = w; opt.textContent = w;
    sel.appendChild(opt);
  });
  sel.value = state.week || '';
}
// data de referência da semana = a data mais frequente dos lançamentos dela (igual ao histórico/evolução)
function weekRefDate(w){
  var cnt = {}, ref = '';
  DATA.forEach(function(d){ if (d.week === w && d.date){ cnt[d.date] = (cnt[d.date] || 0) + 1; if (!ref || cnt[d.date] > cnt[ref]) ref = d.date; } });
  return ref || (w ? dateFromWeekLabel(w) : '');
}
// caixa "Date" ao lado da semana: lista as datas de referência de cada semana; escolher uma data seleciona
// a semana correspondente (e trocar a semana atualiza a data) — os dois filtros andam juntos
function updateWeekDateBox(){
  var box = document.getElementById('weekDateBox');
  if (!box) return;
  var sig = weeks.join('|') + '#' + DATA.length;
  if (box.getAttribute('data-sig') !== sig){
    box.innerHTML = '';
    weeks.forEach(function(w){
      var ref = weekRefDate(w);
      var opt = document.createElement('option'); opt.value = w; opt.textContent = ref ? fmtDateMDY(ref) : w;
      box.appendChild(opt);
    });
    box.setAttribute('data-sig', sig);
  }
  box.value = state.week || '';
}
function initWeekSelect(){
  var sel = document.getElementById('weekSelect');
  if (sel && !document.getElementById('weekDateBox')){
    var lbl = document.createElement('span'); lbl.className = 'filter-label'; lbl.textContent = 'Date'; lbl.style.marginLeft = '4px';
    var box = document.createElement('select'); box.id = 'weekDateBox'; box.className = 'wk';
    box.title = 'Data de referência da semana — escolher uma data seleciona a semana dela';
    box.addEventListener('change', function(){ state.week = box.value; if (sel) sel.value = box.value; render(); });
    sel.parentNode.insertBefore(box, sel.nextSibling);
    sel.parentNode.insertBefore(lbl, box);
  }
  populateWeekOptions();
  sel.addEventListener('change', function(){ state.week = sel.value; render(); });
}

/* ---------- theme ---------- */
function getSystemTheme(){
  return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
}
function currentTheme(){
  var attr = document.documentElement.getAttribute('data-theme');
  return attr || getSystemTheme();
}
function updateThemeToggleLabel(){
  var btn = document.getElementById('themeToggle');
  if (!btn) return;
  btn.textContent = currentTheme() === 'dark' ? 'Modo claro' : 'Modo escuro';
}
function initTheme(){
  // o painel abre sempre no modo claro (visual do site dos dossiês); o botão continua alternando para o escuro
  document.documentElement.setAttribute('data-theme', 'light');
  updateThemeToggleLabel();
  var btn = document.getElementById('themeToggle');
  if (btn){
    btn.addEventListener('click', function(){
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      updateThemeToggleLabel();
      buildStaticChart();
      render();
    });
  }
}

/* ---------- boot ---------- */
async function boot(){
  initTheme();
  buildStaticChart();
  renderLegend();
  initEmailConfirm();
  initRemindConfirm();
  initEmailHistoryModal();
  initExcludeConfirm();
  initAdvanceConfirm();
  initDeleteWeekConfirm();
  initPublishWeekConfirm();
  initTrendMode();

  await loadData();
  if (currentUserCompanyScope){
    DATA = DATA.filter(function(d){ return d.company === currentUserCompanyScope; });
  }
  // Corte de publicação: enquanto o Wesley Jacob está lançando/ajustando uma
  // semana nova, os sites somente leitura (JKA/Prestige) continuam mostrando
  // só até a última semana publicada — em vez de já exibir lançamentos ainda
  // em edição. Comparação de string funciona porque week é sempre "AAAA-SS"
  // com 2 dígitos na semana. Não afeta o painel do admin (vê tudo sempre).
  if (!isAdminUser() && publishedWeek){
    DATA = DATA.filter(function(d){ return d.week <= publishedWeek; });
  }
  await loadExcluded();
  if (isAdminUser()){ await loadPmRegistry(); await loadPrimes(); }
  recomputeDerivedLists();

  populateDatalists();
  buildPills(document.getElementById('companyPills'), companies, state.companies, null);
  buildPills(document.getElementById('scopePills'), scopes, state.scopes, null);
  initWeekSelect();
  initSortHeaders();
  initFormListeners();
  initExcludedModal();
  initPmRegistry();
  initWeeklyReport();
  initImpactReport();
  initLastEmailsReport();
  initFinishedReport();
  initMeetingNotes();
  updateExcludedButtonLabel();
  render();
  if (isAdminUser()){
    refreshPmEmailLogSummary().then(renderReminderAlert);
  }
  // sites das empresas registram a abertura; o painel do Wesley Jacob mostra os acessos
  if (SPI_FORCED_VIEW) logSiteAccess();
  else if (isAdminUser()) renderSiteAccess();
  if (!supabaseClient && isAdminUser()){
    showToast('Supabase não configurado (config.js) — as alterações valem só para esta visualização.', 'warn');
  }
}
initLogin();