// MLF BRASIL · Central Remota (Mini App do Telegram) — Central 4.4: resposta no Telegram de quem tocou (convidado) · 4.3: manual de montagem no caso do ML · 4.2: Resolver por tópicos · 4.1: login do MLF Sistema separado por bot (4.0: extensão 5.96.0+)
// Central 4.0: 4 abas (Início, Resolver, Lojas, Controle) e dados AO VIVO de todas as contas, lidos do Firebase do
// próprio usuário (login do MLF Sistema). Cada extensão grava 1 resumo em usuarios/{uid}/central/{conta} e um índice
// em usuarios/{uid}/central/_idx. A Central lê o índice (1 leitura) e só baixa a conta que mudou; com a tela aberta,
// confere o índice no máximo a cada 2 min (e nunca em segundo plano). As ações vão para usuarios/{uid}/centralCmd
// (um documento por ação) e a extensão daquela conta executa em até 1 min.
// Sem login: funciona como antes (dados no link do botão, ações pelo Telegram.WebApp.sendData).
// Histórico: 3.8 histórico de respostas · 3.7 data forte · 3.6 casos do ML · 3.5 médico · 3.4 pedidos · 3.3 anúncios.
(function () {
  const tg = window.Telegram && window.Telegram.WebApp;
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => 'R$ ' + (+v || 0).toFixed(2).replace('.', ',');
  const money0 = (v) => 'R$ ' + Math.round(+v || 0).toLocaleString('pt-BR');
  let D = null; // dados da conta em uso (as telas de detalhe leem daqui)
  let atual = null; // { tipo, item }
  let CONTAS = []; // [{ id, nome, at, rev, ver, D }]
  let CX = 0; // conta em uso
  let MODO = 'link'; // 'link' (dados no link) ou 'fb' (Firebase)
  const ONLINE_MIN = 45; // a extensão grava pelo menos a cada 30 min

  // ---------- enviar ação ----------
  const ROT = { caso: 'Caso', dev: 'Devolução', vid: 'Vídeo', x: 'Aprovação', refresh: 'Atualizar dados', panel: 'Painel', ctl: 'Controle' };
  function sendRaw(obj, rotulo) {
    const payload = Object.assign({ v: 1 }, obj);
    if (MODO === 'fb' && CONTAS[CX]) return filaEnviar(payload, rotulo || (payload.command ? '"' + String(payload.command).slice(0, 40) + '"' : (ROT[payload.action] || 'Ação') + (payload.op ? ' · ' + payload.op : '')), CX);
    if (!tg || typeof tg.sendData !== 'function') { alert('Abra esta Central pelo botão "🖥️ Abrir Central MLF" do teclado do robô no Telegram, ou entre com o login do MLF Sistema (aba Início).'); return; }
    const s = JSON.stringify(payload);
    if (s.length > 4096) { alert('Texto grande demais. Encurte e tente de novo.'); return; }
    tg.sendData(s);
  }
  const send = (command) => { command = String(command || '').trim(); if (command) sendRaw({ command }); };
  function confirma(msg, fn) {
    if (tg && typeof tg.showConfirm === 'function') { try { return tg.showConfirm(msg, (ok) => { if (ok) fn(); }); } catch (e) { /* versão antiga */ } }
    if (window.confirm(msg)) fn();
  }
  const haptic = () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred('light'); } catch (e) { /* opcional */ } };
  function toast(t, ms = 3500) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), ms); }

  // ---------- dados compactados (link ou Firebase) ----------
  async function abrirZ(z) {
    const tipo = z[0];
    let s = decodeURIComponent(z.slice(1)).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    if (tipo === 'z') {
      if (typeof DecompressionStream === 'undefined') throw new Error('Atualize o aplicativo do Telegram para ver os dados aqui.');
      return JSON.parse(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
    }
    return JSON.parse(new TextDecoder().decode(u8));
  }
  async function lerDados() { const m = /[#&]d=([^&]+)/.exec(location.hash || ''); return m ? abrirZ(m[1]) : null; }

  // ---------- Firebase do usuário (login do MLF Sistema) ----------
  const FB = { key: 'AIzaSyBv78q2fiMNGzoYilq4OqaHGYxZvP0iBHU', proj: 'mlf-decor' };
  const FBK = 'mlfCentralFbLogin';
  const AN = { tok: null, exp: 0, lojas: null, loja: null, itens: null, q: '' };
  // Central 4.1: o login fica no armazenamento do PRÓPRIO BOT (Telegram.WebApp.CloudStorage, separado por bot e por
  // usuário). Assim, dois bots no mesmo Telegram podem ter cada um a sua conta do MLF Sistema. Telegram antigo (sem
  // CloudStorage) ou fora do Telegram: guarda na memória da página, como antes.
  const CS = tg && tg.CloudStorage && (typeof tg.isVersionAtLeast !== 'function' || tg.isVersionAtLeast('6.9')) ? tg.CloudStorage : null;
  const CSK = 'mlfLogin';
  let LOGIN = null;
  const lsLocalG = () => { try { return JSON.parse(localStorage.getItem(FBK) || 'null'); } catch (e) { return null; } };
  const lsLocalS = (v) => { try { if (v) localStorage.setItem(FBK, JSON.stringify(v)); else localStorage.removeItem(FBK); } catch (e) { /* sem armazenamento */ } };
  const csG = (k) => new Promise((ok) => { try { CS.getItem(k, (err, v) => ok(err ? undefined : v || '')); setTimeout(() => ok(undefined), 3000); } catch (e) { ok(undefined); } });
  const csS = (k, v) => new Promise((ok) => { try { if (v) CS.setItem(k, v, () => ok()); else CS.removeItem(k, () => ok()); setTimeout(ok, 3000); } catch (e) { ok(); } });
  async function carregarLogin() {
    if (!CS) { LOGIN = lsLocalG(); return; }
    const v = await csG(CSK);
    if (v === undefined) { LOGIN = lsLocalG(); return; } // o Telegram não respondeu: usa a memória da página
    if (v) { try { LOGIN = JSON.parse(v); } catch (e) { LOGIN = null; } return; }
    // primeira vez neste bot: aproveita o login antigo da página (de antes da 4.1) e o tira de lá, para o outro bot não herdar
    const velho = lsLocalG();
    if (velho && velho.r) { LOGIN = velho; await csS(CSK, JSON.stringify(velho)); lsLocalS(null); }
  }
  const lsG = () => LOGIN;
  const lsS = (v) => { LOGIN = v || null; if (CS) csS(CSK, v ? JSON.stringify(v) : ''); else lsLocalS(v); };
  async function post(url, body, form) {
    const r = await fetch(url, form ? { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const c = (j.error && j.error.message) || 'HTTP ' + r.status; const e = new Error(/INVALID_LOGIN|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_EMAIL/.test(c) ? 'E-mail ou senha incorretos.' : /TOO_MANY/.test(c) ? 'Muitas tentativas. Espere alguns minutos.' : /TOKEN_EXPIRED|INVALID_REFRESH|USER_NOT_FOUND/.test(c) ? 'O login venceu. Entre de novo.' : c); e.auth = r.status === 400; throw e; }
    return j;
  }
  async function fbLogin(email, senha) {
    const j = await post('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + FB.key, { email, password: senha, returnSecureToken: true });
    lsS({ r: j.refreshToken, uid: j.localId, email: j.email });
    AN.tok = j.idToken; AN.exp = Date.now() + (+j.expiresIn || 3600) * 1000 - 60e3;
  }
  async function fbTok() {
    if (AN.tok && Date.now() < AN.exp) return AN.tok;
    const s = lsG(); if (!s || !s.r) return null;
    try {
      const j = await post('https://securetoken.googleapis.com/v1/token?key=' + FB.key, { grant_type: 'refresh_token', refresh_token: s.r }, true);
      if (j.refresh_token && j.refresh_token !== s.r) lsS({ ...s, r: j.refresh_token });
      AN.tok = j.id_token; AN.exp = Date.now() + (+j.expires_in || 3600) * 1000 - 60e3;
      return AN.tok;
    } catch (e) { if (e.auth) lsS(null); throw e; }
  }
  const dec = (v) => (!v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? +v.doubleValue : 'booleanValue' in v ? v.booleanValue : 'nullValue' in v ? null : 'arrayValue' in v ? ((v.arrayValue.values) || []).map(dec) : 'mapValue' in v ? campos(v.mapValue.fields || {}) : null);
  const campos = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, dec(v)]));
  const docsUrl = (path) => `https://firestore.googleapis.com/v1/projects/${FB.proj}/databases/(default)/documents/${path}`;
  async function fbGet(path, q) {
    const tok = await fbTok(); if (!tok) throw new Error('login');
    const r = await fetch(docsUrl(path) + (q ? '?' + q : ''), { headers: { Authorization: 'Bearer ' + tok } });
    if (r.status === 404) return null;
    if (r.status === 403) throw new Error('O Firebase não deixou ler "' + path.split('/').slice(2).join('/') + '" (regras do Firebase).');
    if (!r.ok) throw new Error('Firebase: HTTP ' + r.status);
    return r.json();
  }
  async function fbAdd(colecao, obj) {
    const tok = await fbTok(); if (!tok) throw new Error('login');
    const f = {}; for (const [k, v] of Object.entries(obj)) f[k] = typeof v === 'number' ? { integerValue: String(Math.round(v)) } : { stringValue: String(v) };
    const r = await fetch(docsUrl(colecao), { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) });
    if (r.status === 403) throw new Error('O Firebase não deixou gravar a ação (regras do Firebase: usuarios/{uid}/centralCmd).');
    if (!r.ok) throw new Error('Firebase: HTTP ' + r.status);
    const j = await r.json(); return String(j.name || '').split('/').pop();
  }

  // ---------- leitura econômica: índice primeiro, conta só quando mudou ----------
  const CK = 'mlfC4:'; // cópia local de cada conta (rev + dados)
  const cacheG = (id) => { try { return JSON.parse(localStorage.getItem(CK + id) || 'null'); } catch (e) { return null; } };
  const cacheS = (id, v) => { try { localStorage.setItem(CK + id, JSON.stringify(v)); } catch (e) { /* cheio: lê de novo na próxima */ } };
  let lidoEm = 0, lendo = null, LEITURAS = 0;
  async function carregarFb() {
    if (lendo) return lendo;
    lendo = (async () => {
      const s = lsG(); if (!s || !s.uid) return false;
      const idx = await fbGet(`usuarios/${s.uid}/central/_idx`); LEITURAS++;
      lidoEm = Date.now();
      const c = (idx && campos(idx.fields).c) || {};
      const nov = [];
      for (const [id, m] of Object.entries(c)) {
        let ca = cacheG(id);
        if (!ca || ca.rev !== m.rev || !ca.D) {
          const doc = await fbGet(`usuarios/${s.uid}/central/${id}`); LEITURAS++;
          if (!doc) continue;
          const f = campos(doc.fields);
          try { ca = { rev: f.rev, at: f.at, nome: f.nome, ver: f.ver, D: await abrirZ(f.z) }; cacheS(id, ca); } catch (e) { continue; }
        }
        nov.push({ id, nome: m.nome || ca.nome, at: m.at || ca.at, rev: m.rev, ver: m.ver || ca.ver, D: ca.D });
      }
      nov.sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
      const antes = CONTAS[CX] && CONTAS[CX].id;
      CONTAS = nov; MODO = 'fb';
      CX = Math.max(0, CONTAS.findIndex((x) => x.id === antes));
      D = CONTAS[CX] ? CONTAS[CX].D : null;
      conferirResultados();
      return true;
    })().finally(() => { lendo = null; });
    return lendo;
  }
  // com a tela aberta e visível: confere o índice a cada 2 min (e logo depois de mandar uma ação)
  let extras = [];
  function agendarLeituras(segs) { extras.forEach(clearTimeout); extras = segs.map((t) => setTimeout(() => { if (document.visibilityState === 'visible') atualizar(); }, t * 1000)); }
  setInterval(() => { if (MODO === 'fb' && document.visibilityState === 'visible' && Date.now() - lidoEm > 120e3) atualizar(); }, 20e3);
  document.addEventListener('visibilitychange', () => { if (MODO === 'fb' && document.visibilityState === 'visible' && Date.now() - lidoEm > 60e3) atualizar(); });
  async function atualizar() { try { await carregarFb(); if (TABS.includes(pilha[pilha.length - 1])) render(); else badge(); } catch (e) { if (e.message !== 'login') toast('⚠️ ' + e.message); } }

  // ---------- fila de ações (Firebase) ----------
  const PK = 'mlfC4pend';
  const pendG = () => { try { return JSON.parse(localStorage.getItem(PK) || '[]'); } catch (e) { return []; } };
  const pendS = (l) => { try { localStorage.setItem(PK, JSON.stringify(l.slice(0, 30))); } catch (e) { /* ok */ } };
  // v4.4: quem está usando o Mini App (responsável ou convidado do robô). A extensão manda a continuação no Telegram
  // (etiquetas, rascunhos, confirmações) para o chat dessa pessoa — só se ela for um chat autorizado do robô.
  const quemTg = () => { try { const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user; return u && u.id ? String(u.id) : ''; } catch (e) { return ''; } };
  async function filaEnviar(payload, rotulo, ci) {
    const ct = CONTAS[ci]; const s = lsG();
    if (!ct || !s) return;
    try {
      const id = await fbAdd(`usuarios/${s.uid}/centralCmd`, { conta: ct.id, p: JSON.stringify(payload).slice(0, 6000), at: Date.now(), t: String(rotulo || '').slice(0, 80), tc: quemTg() });
      pendS([{ id, t: rotulo, at: Date.now(), c: ct.id, n: ct.nome }, ...pendG()]);
      haptic(); toast(`📨 Enviado para ${ct.nome}. O computador faz em até 1 minuto.`);
      agendarLeituras([35, 70, 110]);
      render();
    } catch (e) { toast('⚠️ ' + e.message, 6000); }
  }
  function conferirResultados() {
    const l = pendG(); if (!l.length) return;
    const fica = [];
    for (const p of l) {
      const ct = CONTAS.find((c) => c.id === p.c);
      const r = ct && ct.D && (ct.D.res || []).find((x) => x.id === p.id);
      if (r) toast(`${r.ok ? '✅' : '⚠️'} ${p.t}: ${r.msg}`, 7000);
      else if (Date.now() - p.at < 30 * 60e3) fica.push(p);
    }
    pendS(fica);
  }

  // ---------- navegação: 4 abas + listas e detalhes ----------
  const TABS = ['vInicio', 'vResolver', 'vLojas', 'vControle'];
  const views = [...TABS, 'vList', 'vDet'];
  let ABA = 'vInicio';
  let pilha = [ABA];
  function mostra(id, push = true) {
    views.forEach((v) => $(v).classList.toggle('on', v === id));
    if (TABS.includes(id)) { ABA = id; pilha = [id]; } else if (push && pilha[pilha.length - 1] !== id) pilha.push(id);
    document.querySelectorAll('#tabbar [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === ABA));
    window.scrollTo(0, 0);
    if (tg && tg.BackButton) { if (TABS.includes(id)) tg.BackButton.hide(); else tg.BackButton.show(); }
  }
  function voltar() { pilha.pop(); const v = pilha[pilha.length - 1] || ABA; mostra(v, false); if (TABS.includes(v)) render(); }
  function usarConta(ci) { if (CONTAS[ci]) { CX = ci; D = CONTAS[ci].D; } }

  const RECENTE = 20 * 36e5;
  function pendPlano() {
    const pl = (D && D.pl) || {};
    return (pl.spN || 0) + (pl.est || []).reduce((t, c) => t + (c.t || []).filter((x) => x.m === 'aprovar' && !(x.u && Date.now() - x.u.at < RECENTE)).length, 0);
  }
  const quando = (t) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
  const ha = (t) => { if (!t) return '—'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`; };
  const it = (attr, titulo, dir, sub, msg) => `<button class="item" ${attr}><div class="t"><span>${esc(titulo)}</span><span style="font-weight:600;font-size:10px;color:#8ea6b8">${esc(dir || '')}</span></div>${sub ? `<div class="s">${sub}</div>` : ''}${msg ? `<div class="m">${esc(msg)}</div>` : ''}</button>`;
  const sec = (t) => `<div class="sec">${esc(t)}</div>`;
  const vazio = (t) => `<div class="empty">${t}</div>`;
  const velha = () => vazio('Atualize a extensão MLF BRASIL e toque em "Atualizar dados".');

  // ---------- listas ----------
  function lista(tipo) {
    const casos = (D && D.casos) || [], dev = (D && D.dev) || [];
    const novo = !!(D && D.v >= 2);
    if (tipo === 'atd') {
      const a = (D && D.atd) || {};
      $('lEye').textContent = '1 · ATENDIMENTO'; $('lTitle').textContent = 'Aguardando sua aprovação';
      let h = '';
      const mla = a.mla;
      if (mla) h += `<div class="card"><h3>RESPOSTAS AUTOMÁTICAS DO MERCADO LIVRE</h3><p>${[['q', 'Perguntas'], ['p', 'Pós-venda'], ['c', 'Reclamações']].map(([k, n]) => `${mla[k] ? '✅' : '⏸'} ${n}`).join(' · ')}</p><p class="hint2">${mla.par ? '⛔ O Mercado Livre está parado (botão Parar ML).' : mla.at ? 'Última rodada ' + esc(quando(mla.at)) + (mla.env ? ' · ' + mla.env + ' resposta(s) enviada(s)' : '') : 'Ainda não rodou.'} Mesmo banco e mesmas regras do Atendente Duoke; o que a IA não souber ou depender de você aparece nos casos abaixo.</p>${mla.q && mla.p && mla.c ? '<button class="btn s" data-a="mloff" style="width:100%">⏸ Desligar as respostas automáticas do ML</button>' : '<button class="btn ok" data-a="mlon" style="width:100%">🤖 Ligar tudo: perguntas, pós-venda e reclamações</button>'}</div>`;
      if (casos.length) h += sec('CASOS PARA VOCÊ (DUOKE E MERCADO LIVRE)') + casos.map((c, i) => it(`data-caso="${i}"`, c.cl, c.dt, `${tagMk(c)}${c.hj ? '<span class="tag w">HOJE</span>' : ''}${c.ra ? '<span class="tag g">RASCUNHO PRONTO</span>' : ''}🏪 ${esc(c.lj)}`, '⚠️ ' + c.mo)).join('');
      if ((a.duv || []).length) h += sec('DÚVIDAS DO ATENDENTE (ELE PRECISA DA SUA RESPOSTA)') + a.duv.map((x, i) => it(`data-duv="${i}"`, x.q, x.n > 1 ? x.n + ' conversas' : '', `${x.lj ? '🏪 ' + esc(x.lj) : ''}${x.pr ? ' · ' + esc(x.pr) : ''}`, x.ex ? '👤 "' + x.ex + '"' : '')).join('');
      if ((a.rev || []).length) h += sec(`RESPOSTAS DE AVALIAÇÕES · SHOPEE${a.revN > a.rev.length ? ` (${a.rev.length} de ${a.revN})` : ''}`) + a.rev.map((x, i) => it(`data-rev="${i}"`, x.p || 'Avaliação', '★'.repeat(x.e || 0), `${x.st === 'revisar' ? '<span class="tag w">REVISAR</span>' : '<span class="tag g">RESPOSTA PRONTA</span>'}${esc(x.lj)}`, x.c ? '👤 "' + x.c + '"' : '(sem comentário)')).join('');
      if ((a.ml || []).length) h += sec(`MERCADO LIVRE · O ROBÔ DEIXOU PARA VOCÊ${a.mlN > a.ml.length ? ` (${a.ml.length} de ${a.mlN})` : ''}`) + a.ml.map((x) => it('data-info="ml"', x.tp === 'q' ? 'Pergunta ' + x.id : 'Conversa ' + x.id, quando(x.at), '<span class="tag">RESPONDA NO MERCADO LIVRE</span>', x.r)).join('');
      $('lBody').innerHTML = h || (D && !novo && !casos.length ? velha() : vazio('✅ Nenhum atendimento esperando a sua aprovação.'));
      return mostra('vList');
    }
    if (tipo === 'pre' || tipo === 'cam') {
      const o = (D && D[tipo]) || {};
      $('lEye').textContent = tipo === 'pre' ? '2 · PREÇOS' : '3 · CAMPANHAS E ANÚNCIOS'; $('lTitle').textContent = 'Aguardando aprovação';
      let h = '';
      if ((o.cmd || []).length) h += sec('COMANDOS DO GERENTE') + o.cmd.map((x, i) => it(`data-cmd="${tipo}:${i}"`, '"' + x.tx + '"', quando(x.at), `${x.rf ? '<span class="tag w">SÓ NO COMPUTADOR</span>' : ''}${x.it ? x.it + ' anúncio(s)' : ''}${x.ob ? ' · ' + esc(x.ob) : ''}`, x.d)).join('');
      if (tipo === 'pre' && o.mlp) h += sec('MERCADO LIVRE · ANÁLISE DIÁRIA DE PREÇOS') + it('data-mlp="1"', `${o.mlp.n} ajuste(s) recomendados`, quando(o.mlp.at), o.mlp.ok ? '<span class="tag g">PRESERVA A ENTRADA</span>' : '<span class="tag r">CATÁLOGO DESATUALIZADO</span>', o.mlp.it.slice(0, 3).map((x) => `${x.t}: ${money(x.de)} → ${money(x.para)}`).join(' · '));
      if (tipo === 'cam') {
        const df = o.df;
        if (df) h = sec(df.st === 'a' ? '📣 MODO DATA FORTE · LIGADO' : '📣 MODO DATA FORTE · ESPERANDO SUA APROVAÇÃO') + it('data-df="1"', `Shopee Ads +${df.pct}% em ${df.n} campanha(s)`, df.st === 'a' ? 'LIGADO' : '', `<span class="tag ${df.st === 'a' ? 'g' : 'w'}">${df.st === 'a' ? 'ATÉ ' + esc(quando(df.fim)) : 'APROVAR'}</span>até ${money(df.ex)} a mais por dia`, df.m.slice(0, 3).map((x) => x[0]).join(' · ')) + h;
        if ((o.lot || []).length) h += sec('PULVERIZAÇÃO · LOTES DE ANÚNCIOS NOVOS') + o.lot.map((x, i) => it(`data-lot="${i}"`, `${x.n} anúncio(s) novo(s)`, x.j != null ? x.j + 'h' : '', `<span class="tag ${x.lj === 'ml' ? '' : 'g'}">${x.lj === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'}</span>`, (x.it || []).slice(0, 3).join(' · '))).join('');
        if ((o.tit || []).length) h += sec(`TÍTULOS E DESCRIÇÕES · SHOPEE${o.titN > o.tit.length ? ` (${o.tit.length} de ${o.titN})` : ''}`) + o.tit.map((x, i) => it(`data-tit="${i}"`, x.de || 'Anúncio', quando(x.at), `${x.ok ? '' : '<span class="tag w">REVISAR NO COMPUTADOR</span>'}${x.para ? 'título novo' : ''}${x.para && x.ds ? ' + ' : ''}${x.ds ? 'descrição nova' : ''}${x.lj ? ' · ' + esc(x.lj) : ''}`, x.para ? '→ ' + x.para : '')).join('');
      }
      $('lBody').innerHTML = h || (D && !novo ? velha() : vazio('✅ Nada aguardando a sua aprovação.'));
      return mostra('vList');
    }
    if (tipo === 'pl') {
      const pl = (D && D.pl) || {};
      $('lEye').textContent = '4 · GERENTE'; $('lTitle').textContent = 'Plano de ação';
      let h = '';
      (pl.est || []).forEach((c, ci) => {
        h += sec(`${c.lj === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'} · ${c.nm} · ${c.eg}`) + (c.ob ? `<p class="hint2">🎯 ${esc(c.ob)}${c.ex ? '' : ' · ⚠️ esta conta não está aberta neste computador'}</p>` : '');
        h += (c.t || []).map((t, ti) => { const feito = t.u && Date.now() - t.u.at < RECENTE; return it(`data-est="${ci}:${ti}"`, `${t.o}. ${t.t}`, t.p, `${t.m === 'auto' ? '<span class="tag g">AUTOMÁTICA</span>' : t.m === 'aprovar' ? '<span class="tag w">PRECISA DO SEU OK</span>' : '<span class="tag">VOCÊ FAZ</span>'}${feito ? `<span class="tag ${t.u.ok ? 'g' : 'r'}">${t.u.ok ? 'FEITA HOJE' : 'FALHOU'}</span>` : ''}${t.q ? t.q + ' anúncio(s)' : ''}`, t.r); }).join('');
      });
      if ((pl.sp || []).length) h += sec(`PLANO ESTRATÉGICO · SHOPEE${pl.spN > pl.sp.length ? ` (${pl.sp.length} de ${pl.spN})` : ''}`) + pl.sp.map((x, i) => it(`data-spt="${i}"`, x.t, x.sc ? x.sc + ' pts' : '', `${x.b ? '<span class="tag r">BLOQUEADA</span>' : '<span class="tag w">PLANEJADA</span>'}${esc(x.p)}${x.lj ? ' · ' + esc(x.lj) : ''}`, x.b || x.r)).join('');
      $('lBody').innerHTML = h || (D && !novo ? velha() : vazio('O gerente ainda não montou um plano. Defina o estágio das contas no computador (Gerente → Estágio da conta).'));
      return mostra('vList');
    }
    if (tipo === 'nt') {
      const nt = (D && D.nt) || [];
      const IC = ['🔴', '🟠', '🟡', '🔵', '📌'];
      $('lEye').textContent = '8 · AVISOS'; $('lTitle').textContent = 'Notificações importantes';
      $('lBody').innerHTML = nt.length ? nt.map((t) => it('data-info="nt"', `${IC[t.l] || '•'} ${t.lj}`, t.l <= 1 ? 'URGENTE' : '', '', t.t)).join('') : (D && !novo ? velha() : vazio('✅ Nenhum aviso importante agora.'));
      return mostra('vList');
    }
    if (tipo === 'rs') return resumoDia();
    if (tipo === 'anc') return anuncios();
    if (tipo === 'hist') {
      const ap = D && D.apr;
      $('lEye').textContent = 'ATENDENTE · DUOKE E MERCADO LIVRE'; $('lTitle').textContent = 'Histórico de respostas';
      if (!ap) { $('lBody').innerHTML = velha(); return mostra('vList'); }
      let h = `<p class="hint2">${ap.on ? '🎓 Cada resposta que você manda num caso vira aprendizado no banco do Atendente.' : '⏸ "Aprender com as minhas respostas" está desligado nas Configurações.'} Toque numa resposta do robô para corrigir: ele aprende o jeito certo para as próximas.</p>`;
      h += sec('O QUE ELE APRENDEU COM VOCÊ') + (ap.a.length ? ap.a.map((x, i) => it(`data-apr="${i}"`, x.q, quando(x.at), `${x.d ? '<span class="tag">DESFEITO</span>' : x.t === 'correcao' ? '<span class="tag w">CORREÇÃO</span>' : '<span class="tag g">DA SUA RESPOSTA</span>'}${x.ml ? '<span class="tag">ML</span>' : ''}${esc(x.lj)}`, x.r ? '💬 ' + x.r : '')).join('') : vazio('Ainda nada. Responda um caso ou corrija uma resposta abaixo.'));
      h += sec('ÚLTIMAS RESPOSTAS DO ROBÔ') + (ap.h.length ? ap.h.map((x, i) => it(`data-hst="${i}"`, x.cl, quando(x.dt), `${x.cor ? '<span class="tag g">CORRIGIDA</span>' : ''}${x.voce ? '<span class="tag">VOCÊ</span>' : x.e ? '' : '<span class="tag w">NÃO ENVIADA</span>'}${x.ml ? '<span class="tag">ML</span>' : ''}${esc(x.lj)}`, '🤖 ' + x.r)).join('') : vazio('Sem respostas no histórico ainda.'));
      $('lBody').innerHTML = h;
      atual = { tipo: 'histl', item: ap };
      return mostra('vList');
    }
    if (tipo === 'med') {
      const md = D && D.med;
      $('lEye').textContent = 'MÉDICO DO SISTEMA'; $('lTitle').textContent = 'Consertos e paradas';
      if (!md) { $('lBody').innerHTML = velha(); return mostra('vList'); }
      let h = `<div class="acts" style="margin:0 0 6px"><div class="row2"><button class="btn" data-a="mdr">🩺 Rodar o médico agora</button><button class="btn s" data-a="mdv">✔️ Marcar como vista</button></div></div>`;
      h += sec(md.pr.length ? `PARADO AGORA (${md.pr.length})` : 'PARADO AGORA') + (md.pr.length ? md.pr.map((p) => it('data-info="md"', p.t, p.n ? 'ERRO' : 'AVISO', `<span class="tag ${p.n ? 'r' : 'w'}">${p.n ? 'PRECISA DE ATENÇÃO' : 'AVISO'}</span>${p.lj ? esc(p.lj) : ''}`, p.c ? '🔧 ' + p.c : '')).join('') : vazio('✅ Nada parado na última conferência' + (md.at ? ' (' + esc(quando(md.at)) + ')' : '') + '.'));
      h += sec('CONSERTOS E AVISOS') + (md.l.length ? md.l.map((x) => it('data-info="md"', x.t, quando(x.at), `${x.at > (md.vistos || 0) ? '<span class="tag w">NOVO</span>' : ''}${x.k === 'p' ? '<span class="tag r">PAROU</span>' : x.ok ? '<span class="tag g">CONSERTADO</span>' : '<span class="tag r">NÃO CONSEGUIU</span>'}`, x.r ? '→ ' + x.r : '')).join('') : vazio('Nenhum conserto registrado ainda.'));
      $('lBody').innerHTML = h + '<p class="hint2">O médico confere o sistema sozinho e conserta o que dá. Os avisos dele ficam só aqui (não chegam mais como mensagem).</p>';
      atual = { tipo: 'med', item: md };
      return mostra('vList');
    }
    if (tipo === 'ped') {
      const pd = D && D.ped, l = (pd && pd.l) || [];
      $('lEye').textContent = 'SHOPEE · A ENVIAR'; $('lTitle').textContent = 'Últimos pedidos pendentes';
      const proc = l.filter((x) => x.st === 'p');
      $('lBody').innerHTML = !pd ? velha() : pd.erro && !l.length ? vazio('⚠️ ' + esc(pd.erro)) : !l.length ? vazio('✅ Nenhum pedido pendente na Shopee.')
        : (proc.length ? `<div class="acts" style="margin:0 0 6px"><button class="btn" data-a="pedtodas">🏷 Receber as ${proc.length} etiqueta(s) processada(s) num PDF</button></div>` : '')
          + l.map((x, i) => it(`data-ped="${i}"`, x.sn, quando(x.at), `${x.st === 'p' ? (x.et ? '<span class="tag g">ETIQUETA IMPRESSA</span>' : '<span class="tag w">ETIQUETA POR IMPRIMIR</span>') : '<span class="tag">ORGANIZAR ENVIO</span>'}${money(x.v)}${x.tr ? ' · ' + esc(x.tr) : ''}`, x.it.map(([k, q]) => `${k} x${q}`).join(' · ') || x.nm)).join('')
          + `<p class="hint2">Os ${l.length} pedidos mais recentes entre os ${pd.total} esperando envio. A etiqueta chega aqui no chat em PDF, cortada em 10 × 15 cm e com o SKU no rodapé.</p>`;
      atual = { tipo: 'pedl', item: proc };
      return mostra('vList');
    }
    if (tipo === 'casos') {
      $('lEye').textContent = 'ATENDENTE DUOKE'; $('lTitle').textContent = 'Casos para você';
      $('lBody').innerHTML = casos.length ? casos.map((c, i) => `<button class="item" data-caso="${i}"><div class="t"><span>${esc(c.cl)}</span><span style="font-weight:600;font-size:10px;color:#8ea6b8">${esc(c.dt)}</span></div><div class="s">${c.hj ? '<span class="tag w">HOJE</span>' : ''}${c.ra ? '<span class="tag g">RASCUNHO PRONTO</span>' : ''}🏪 ${esc(c.lj)}</div><div class="m">⚠️ ${esc(c.mo)}</div></button>`).join('') : '<div class="empty">✅ Nenhum caso do Atendente Duoke esperando você.</div>';
    } else if (tipo === 'vid') {
      const vid = (D && D.vid) || [];
      $('lEye').textContent = 'SHOPEE · VÍDEOS'; $('lTitle').textContent = 'Vídeos com erro';
      $('lBody').innerHTML = vid.length ? vid.map((v, i) => `<button class="item" data-vid="${i}"><div class="t"><span>${esc(v.n || v.pid)}</span><span style="font-weight:600;font-size:10px;color:#8ea6b8">${v.at ? esc(new Date(v.at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })) : ''}</span></div><div class="s">${/resolu/i.test(v.d) ? '<span class="tag w">RESOLUÇÃO</span>' : v.st === 'invalido' ? '<span class="tag w">ARQUIVO</span>' : '<span class="tag r">ERRO</span>'}${v.sku ? 'SKU ' + esc(v.sku) : ''}${v.lj ? ' · ' + esc(v.lj) : ''}</div><div class="m">⚠️ ${esc(v.d)}</div></button>`).join('') : '<div class="empty">✅ Nenhum vídeo com erro.</div>';
    } else if (tipo === 'cop') {
      const cop = (D && D.cop) || [];
      $('lEye').textContent = 'HOJE'; $('lTitle').textContent = 'Cópias criadas hoje';
      $('lBody').innerHTML = cop.length ? cop.map((x, i) => `<button class="item" data-cop="${i}"><div class="t"><span>${esc(x.t || '(sem título)')}</span><span style="font-weight:600;font-size:10px;color:#8ea6b8">${esc(x.h || '')}</span></div><div class="s"><span class="tag ${x.o === 'ml' ? '' : 'g'}">${x.o === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'}</span>${x.ok ? '' : '<span class="tag r">ERRO</span>'}${x.lj ? esc(x.lj) + ' · ' : ''}${x.p ? money(x.p) + ' · ' : ''}${x.para ? 'cópia ' + esc(x.para) : ''}</div>${x.er ? `<div class="m">⚠️ ${esc(x.er)}</div>` : x.de ? `<div class="m">original ${esc(x.de)}${x.para ? ' · toque para abrir a cópia' : ''}</div>` : ''}</button>`).join('') : '<div class="empty">Nenhuma cópia criada hoje.</div>';
    } else {
      $('lEye').textContent = 'SHOPEE'; $('lTitle').textContent = 'Devoluções e reembolsos';
      $('lBody').innerHTML = dev.length ? dev.map((d, i) => { const h = d.pz ? Math.round((d.pz - Date.now()) / 36e5) : null; return `<button class="item" data-dev="${i}"><div class="t"><span>${esc(d.co || d.pe)}</span><span>${money(d.rv)}</span></div><div class="s">${h != null ? `<span class="tag ${h < 48 ? 'r' : ''}">${h <= 0 ? 'VENCIDO' : h < 48 ? 'VENCE EM ' + h + ' H' : 'PRAZO ' + Math.round(h / 24) + ' DIAS'}</span>` : ''}${d.sr ? '<span class="tag w">SEM DEVOLVER</span>' : ''}${d.pp ? '<span class="tag g">PROPOSTA</span>' : ''}pedido ${esc(d.pe)}</div><div class="m">❓ ${esc(d.mo)}${d.tx ? ' — "' + esc(d.tx) + '"' : ''}</div></button>`; }).join('') : `<div class="empty">${D && D.devErr ? '⚠️ ' + esc(D.devErr) : '✅ Nenhuma devolução esperando a sua ação.'}</div>`;
    }
    mostra('vList');
  }

  const MK = { pergunta: 'ML · PERGUNTA', posvenda: 'ML · PÓS-VENDA', reclamacao: 'ML · RECLAMAÇÃO', ml: 'MERCADO LIVRE' };
  // v3.7.1: caso do ML reconhecido também pelo motivo (dados de extensões antigas não traziam o canal)
  const mkDe = (c) => c.mk || (/^Mercado Livre/i.test(String(c.mo || '')) ? 'ml' : '');
  const tagMk = (c) => (mkDe(c) ? `<span class="tag ${mkDe(c) === 'reclamacao' ? 'r' : ''}">${MK[mkDe(c)] || 'MERCADO LIVRE'}</span>` : '');
  const destino = (c) => (mkDe(c) ? 'no Mercado Livre' : 'pelo Duoke');
  const verNum = (v) => String(v || '0').split('.').map(Number).reduce((t, x, i) => t + (x || 0) * [1e6, 1e3, 1][i], 0);
  // v4.3: manual de montagem (PDF/imagem cadastrado por SKU na extensão) — pós-venda e reclamação do ML
  const podeManual = (c) => mkDe(c) === 'posvenda' || mkDe(c) === 'reclamacao' || !!c.mn;
  const extAntigaMl = () => !D || !D.ver || verNum(D.ver) < verNum('5.88.0');
  // ---------- caso do Duoke ----------
  const QUEM = { c: '👤 Cliente', l: '🏪 Loja', a: '🤖 Automática' };
  function caso(c) {
    atual = { tipo: 'caso', item: c };
    const prods = (c.pr || []).map((p) => `<p>• ${esc(p[0] || '(produto)')}${p[1] ? ' — ' + esc(p[1]) : ''}${p[2] ? ' — SKU ' + esc(p[2]) : ''}${p[3] ? ' — x' + esc(p[3]) : ''}${p[4] ? ' <span style="color:#8ea6b8">(pedido ' + esc(p[4]) + ')</span>' : ''}</p>`).join('') || '<p>Nenhum pedido apareceu no painel do Duoke.</p>';
    const conv = (c.cv || []).map((m) => `<div class="bub ${m[0]}"><small>${QUEM[m[0]] || ''}${m[1] ? ' · ' + esc(m[1]) : ''}</small>${esc(m[2])}</div>`).join('') || (c.um ? `<div class="bub c"><small>👤 Cliente</small>${esc(c.um)}</div>` : '<p>Sem mensagens.</p>');
    const at = c.at ? `<p>${c.at[0] ? '✉️ O Atendente respondeu (enviado):' : '✉️ O Atendente sugeriu, mas NÃO enviou:'}</p><div class="bub l">${esc(c.at[1])}</div>` : '<p>✉️ O Atendente ainda não respondeu este cliente.</p>';
    const rasc = c.ra ? `<div class="card" style="border-color:#1f9d6b"><h3>RASCUNHO PRONTO</h3><div class="bub l">${esc(c.ra)}</div>
      <div class="acts" style="margin:10px 0 0"><button class="btn ok" data-a="enviar">✅ Enviar este rascunho ao cliente ${destino(c)}</button>
      <textarea class="f" id="fAjuste" placeholder="O que mudar? Ex.: mais curta, sem prometer prazo"></textarea>
      <div class="row2"><button class="btn s" data-a="ajuste">✍️ Ajustar com a IA</button><button class="btn s" data-a="cancelar">✖️ Descartar</button></div></div></div>` : '';
    $('dBody').innerHTML = `
      <div class="card"><h3>${mkDe(c) ? esc(MK[mkDe(c)] || 'MERCADO LIVRE') : 'CASO · ATENDENTE DUOKE'}</h3>${mkDe(c) && extAntigaMl() ? '<p>⚠️ Atualize a extensão MLF BRASIL para a 5.90.1 ou mais nova e toque em "Atualizar dados": a versão que montou esta lista ainda manda a resposta pelo Duoke, não pelo Mercado Livre.</p>' : ''}<div class="big">${esc(c.cl)}</div><p>🏪 ${esc(c.lj)}${c.dt ? ' · ' + esc(c.dt) : ''}</p><p>⚠️ <b>Por que veio para você:</b> ${esc(c.mo)}</p></div>
      <div class="card"><h3>PEDIDO</h3>${prods}</div>
      <div class="card"><h3>CONVERSA</h3>${conv}</div>
      <div class="card"><h3>RESPOSTA DO ATENDENTE</h3>${at}</div>
      ${rasc}
      <div class="card"><h3>COMO RESOLVER?</h3>
        <textarea class="f" id="fComo" maxlength="1200" placeholder="Ex.: pede desculpa e diz que vamos reenviar a peça em até 5 dias úteis"></textarea>
        <p class="hint2">"IA escreve" monta a mensagem com a sua orientação e manda o rascunho no chat para você conferir e enviar (o caso sai da lista depois do envio). "Enviar exatamente" manda o seu texto direto ao cliente ${mkDe(c) ? 'no Mercado Livre (sem links, telefone ou e-mail; até ' + (mkDe(c) === 'pergunta' ? '2.000' : '350') + ' caracteres)' : 'pelo Duoke (até 600 caracteres)'}.</p>
        <div class="acts" style="margin:6px 0 0">
          <div class="row2"><button class="btn" data-a="como">🤖 IA escreve com isso</button><button class="btn w" data-a="texto">📨 Enviar exatamente</button></div>
          <button class="btn s" data-a="sug">💡 Sugira uma resposta (sem orientação)</button>
          ${podeManual(c) ? `<button class="btn ${c.mn ? 'ok' : 's'}" data-a="manual">📘 Enviar manual de montagem${c.mn ? '' : ' (se houver)'}</button>` : ''}
          <button class="btn s" data-a="ok">✔️ Já resolvi (tirar da lista)</button>
        </div></div>`;
    mostra('vDet');
  }
  function acaoCaso(a) {
    const c = atual.item, code = c.c;
    if (a === 'sug') return confirma(`Pedir uma sugestão de resposta para ${c.cl}? O rascunho chega no chat.`, () => sendRaw({ action: 'caso', op: 'sug', code }));
    if (a === 'como') { const t = ($('fComo').value || '').trim(); if (!t) return alert('Escreva como devo resolver.'); return confirma(`A IA vai escrever a mensagem com a sua orientação e mandar o RASCUNHO aqui no chat. Lá você toca em "${mkDe(c) ? 'Enviar no Mercado Livre' : 'Enviar ao cliente'}" e o caso sai da lista. Continuar?`, () => sendRaw({ action: 'caso', op: 'como', code, texto: t })); }
    if (a === 'texto') { const t = ($('fComo').value || '').trim(); if (!t) return alert('Escreva a mensagem para o cliente.'); const mk = mkDe(c); const lim = mk === 'pergunta' ? 2000 : mk ? 350 : 600; if (t.length > lim) return alert(`A mensagem tem ${t.length} caracteres. O limite é ${lim}.`); if (mk && /https?:\/\/|www\./i.test(t)) return alert('O Mercado Livre não aceita links nas mensagens (a mensagem seria recusada). Tire o link: explique em poucas palavras ou diga que o vídeo está na página do anúncio.'); if (mk && extAntigaMl()) return alert('Atualize a extensão MLF BRASIL (5.90.1 ou mais nova) e toque em "Atualizar dados": a versão atual ainda mandaria pelo Duoke.'); return confirma(`Enviar EXATAMENTE este texto para ${c.cl} ${destino(c)}?\n\n"${t.slice(0, 300)}${t.length > 300 ? '…' : ''}"`, () => sendRaw({ action: 'caso', op: 'texto', code, texto: t })); }
    if (a === 'ok') return confirma(`Marcar o caso de ${c.cl} como resolvido e tirar da lista?`, () => sendRaw({ action: 'caso', op: 'ok', code }));
    if (a === 'enviar') return confirma(`Enviar o rascunho para ${c.cl} ${destino(c)}?`, () => sendRaw({ action: 'caso', op: 'enviar', code }));
    if (a === 'ajuste') { const t = ($('fAjuste').value || '').trim(); if (!t) return alert('Escreva o que mudar.'); return sendRaw({ action: 'caso', op: 'ajuste', code, texto: t }); }
    if (a === 'cancelar') return confirma('Descartar o rascunho?', () => sendRaw({ action: 'caso', op: 'cancelar', code }));
    if (a === 'manual') { const t = ($('fComo').value || '').trim(); if (t.length > 350) return alert(`O texto tem ${t.length} caracteres. O limite é 350.`); if (/https?:\/\/|www\./i.test(t)) return alert('O Mercado Livre não aceita links.'); return confirma(`Enviar para ${c.cl} no pós-venda do Mercado Livre o manual de montagem cadastrado para o SKU do pedido?${t ? '\nTexto: "' + t + '"' : '\n(o texto da caixa acima vai junto; vazia = mensagem padrão)'}`, () => sendRaw({ action: 'caso', op: 'manual', code, texto: t })); }
  }

  // ---------- devolução ----------
  const NOME = { ac: '✅ Aceitar o reembolso', pa: '💸 Reembolso parcial', di: '⚖️ Disputar (contestar)', ag: '📦 Aguardar a devolução', ap: '🤝 Aceitar a proposta do comprador', dd: '↩️ Desistir da disputa', de: '⏭️ Deixar para depois' };
  function dev(d) {
    atual = { tipo: 'dev', item: d };
    const h = d.pz ? Math.round((d.pz - Date.now()) / 36e5) : null;
    const prazo = d.pz ? `${new Date(d.pz).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (${h <= 0 ? 'VENCIDO' : h < 48 ? 'em ' + h + ' h' : 'em ' + Math.round(h / 24) + ' dias'})` : '';
    const itens = (d.it || []).map((x) => `<p>• ${esc(x[0])} × ${esc(x[1])}${x[2] ? ' — SKU ' + esc(x[2]) : ''}</p>`).join('') || '<p>—</p>';
    const dk = d.dk ? `<p style="color:#8ea6b8">${esc(d.dk.f)}${d.dk.ca ? ' · há caso aberto no Duoke' : ''}</p>${d.dk.m.map((m) => `<div class="bub c"><small>👤 ${esc(m[0])}</small>${esc(m[1])}</div>`).join('')}${d.dk.rl ? `<div class="bub l"><small>🏪 Última resposta da loja</small>${esc(d.dk.rl)}</div>` : ''}` : '<p>Nenhuma mensagem deste cliente no Atendente Duoke.</p>';
    const btns = (d.ac || []).map((a) => a === 'pa' ? '' : `<button class="btn ${a === 'ac' || a === 'ap' ? 'ok' : a === 'di' || a === 'dd' ? 'w' : 's'}" data-a="${a}">${NOME[a]}</button>`).join('');
    const parcial = (d.ac || []).includes('pa') ? `<div class="card"><h3>REEMBOLSO PARCIAL</h3><input class="f" id="fValor" inputmode="decimal" placeholder="Valor em R$ (menor que ${money(d.rv)})"><p class="hint2">O comprador fica com o produto e pode aceitar ou recusar a oferta.</p><button class="btn" data-a="pa" style="width:100%">💸 Oferecer reembolso parcial</button></div>` : '';
    $('dBody').innerHTML = `
      <div class="card"><h3>DEVOLUÇÃO · SHOPEE</h3><div class="big">${money(d.rv)}</div><p>📄 ${esc(d.sn)} · pedido ${esc(d.pe)}${d.co ? ' · 👤 ' + esc(d.co) : ''}</p>
        ${d.sr ? '<p><span class="tag w">SEM DEVOLVER O PRODUTO</span> o comprador quer o reembolso sem mandar o produto de volta</p>' : ''}${d.pc ? '<p><span class="tag">DEVOLUÇÃO PARCIAL</span></p>' : ''}
        ${d.cu != null ? `<p>📉 Se aceitar sem o produto voltar, você perde a Entrada: <b>${money(d.cu)}</b></p>` : ''}</div>
      <div class="card"><h3>ITENS</h3>${itens}</div>
      <div class="card"><h3>MOTIVO</h3><p>${esc(d.mo)}</p>${d.tx ? `<div class="bub c"><small>👤 Comprador</small>${esc(d.tx)}</div>` : ''}</div>
      <div class="card"><h3>SITUAÇÃO</h3><p>📍 ${esc(d.stt)}</p>${prazo ? `<p>⏰ Prazo para responder: <b>${esc(prazo)}</b></p>` : ''}${(d.pd || []).map((p) => `<p>⚠️ ${esc(p)}</p>`).join('')}${d.pp ? '<p>🤝 O comprador fez uma proposta e está esperando a sua resposta.</p>' : ''}</div>
      <div class="card"><h3>MENSAGENS NO DUOKE</h3>${dk}</div>
      ${parcial}
      <div class="acts">${btns}</div>`;
    mostra('vDet');
  }
  function acaoDev(a) {
    const d = atual.item, code = d.c;
    if (a === 'ac') return confirma(`Aceitar o reembolso de ${money(d.rv)} da devolução ${d.sn} (pedido ${d.pe})?${d.sr ? '\n\nATENÇÃO: o comprador NÃO vai devolver o produto.' : ''}\n\nIsso é feito na Shopee agora.`, () => sendRaw({ action: 'dev', op: 'ac', code }));
    if (a === 'pa') {
      const v = +String(($('fValor') || {}).value || '').replace(/[^\d,\.]/g, '').replace(',', '.');
      if (!(v > 0)) return alert('Informe o valor do reembolso parcial.');
      if (v >= d.rv) return alert(`O parcial precisa ser menor que ${money(d.rv)}. Para o valor inteiro, use "Aceitar o reembolso".`);
      return confirma(`Oferecer ${money(v)} de reembolso parcial na devolução ${d.sn}? O comprador fica com o produto e pode aceitar ou recusar.`, () => sendRaw({ action: 'dev', op: 'pa', code, valor: String(v) }));
    }
    if (a === 'di') return confirma(`Contestar a devolução ${d.sn}? A Shopee decide. O motivo (e o e-mail, se faltar) são escolhidos no chat, com confirmação.`, () => sendRaw({ action: 'dev', op: 'di', code }));
    if (a === 'ag') return confirma(`Aguardar a devolução do produto (${d.sn})? Ela sai da lista até a situação mudar.`, () => sendRaw({ action: 'dev', op: 'ag', code }));
    if (a === 'ap') return confirma(`Aceitar a proposta do comprador na devolução ${d.sn}? Isso é feito na Shopee agora.`, () => sendRaw({ action: 'dev', op: 'ap', code }));
    if (a === 'dd') return confirma(`Desistir da disputa da devolução ${d.sn}? Isso é feito na Shopee agora.`, () => sendRaw({ action: 'dev', op: 'dd', code }));
    if (a === 'de') return sendRaw({ action: 'dev', op: 'de', code });
  }

  // ---------- v3.2: detalhes das aprovações ----------
  const x2 = (op, key, s, texto) => sendRaw(Object.assign({ action: 'x', op, key: String(key), s: String(s || '') }, texto ? { texto } : {}));
  function det(tipo, item, html) { atual = { tipo, item }; $('dBody').innerHTML = html; mostra('vDet'); }
  function duvida(x) {
    det('duv', x, `<div class="card"><h3>DÚVIDA DO ATENDENTE DUOKE</h3><div class="big" style="font-size:16px">${esc(x.q)}</div><p>${x.lj ? '🏪 ' + esc(x.lj) : ''}${x.pr ? ' · ' + esc(x.pr) : ''}${x.n > 1 ? ' · apareceu em ' + x.n + ' conversas' : ''}</p>${x.ex ? `<div class="bub c"><small>👤 Cliente</small>${esc(x.ex)}</div>` : ''}</div>
      <div class="card"><h3>SUA RESPOSTA</h3><textarea class="f" id="fResp" maxlength="1200" placeholder="Ex.: sim, a peça vai montada; só encaixar as prateleiras"></textarea><p class="hint2">Fica salva no banco do Atendente e ele passa a usar nas próximas conversas.</p></div>
      <div class="acts"><button class="btn ok" data-a="dr">💾 Salvar resposta</button></div>`);
  }
  function avaliacao(x) {
    det('rev', x, `<div class="card"><h3>AVALIAÇÃO · SHOPEE</h3><div class="big" style="font-size:16px">${'★'.repeat(x.e || 0)}${'☆'.repeat(5 - (x.e || 0))}</div><p>📦 ${esc(x.p)}${x.lj ? ' · ' + esc(x.lj) : ''}</p><div class="bub c"><small>👤 Comprador</small>${esc(x.c || '(sem comentário)')}</div>${x.pb ? `<p>⚠️ ${esc(x.pb)}</p>` : ''}</div>
      <div class="card"><h3>RESPOSTA DA LOJA (PODE EDITAR)</h3><textarea class="f" id="fResp" maxlength="1000">${esc(x.t)}</textarea></div>
      <div class="acts"><button class="btn ok" data-a="ra">✅ Aprovar esta resposta</button><button class="btn s" data-a="rd">🗑️ Descartar</button></div>`);
  }
  function comando(tipo, x) {
    det('cmd', x, `<div class="card"><h3>COMANDO DO GERENTE</h3><div class="big" style="font-size:16px">"${esc(x.tx)}"</div><p>🎯 ${esc(x.ob)}${x.it ? ' · ' + x.it + ' anúncio(s) aptos' : ''}</p><p>🕒 ${esc(quando(x.at))} · vale por 12 h</p></div>
      <div class="card"><h3>O QUE VAI SER FEITO</h3>${String(x.d || '').split('\n').filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('') || '<p>Veja os detalhes no computador (Gerente → Comandos).</p>'}</div>
      <div class="acts">${x.rf ? `<p class="hint2">⚠️ Plano com ${esc(x.rf)}: por segurança, a aprovação é só no computador (Gerente → Comandos), com confirmação reforçada.</p>` : '<button class="btn ok" data-a="ca">🚀 Aprovar e executar</button>'}<button class="btn s" data-a="cc">✖️ Cancelar comando</button></div>`);
  }
  function precoMl(o) {
    det('mlp', o, `<div class="card"><h3>MERCADO LIVRE · PREÇOS</h3><div class="big">${o.n} ajuste(s)</div><p>Análise de ${esc(quando(o.at))}. Sempre com líquido igual ou maior que a Entrada do SKU; o frete não muda.</p>${o.ok ? '' : '<p>⚠️ O catálogo MLF Sistema está desatualizado: sincronize no computador antes de aplicar.</p>'}</div>
      <div class="card"><h3>ANÚNCIOS</h3>${o.it.map((x) => `<div class="kv"><span>${esc(x.t)}<br><small style="color:#8ea6b8">${esc(x.id)} · ${esc(x.a)}</small></span><b>${money(x.de)} → ${money(x.para)}</b></div>`).join('')}${o.n > o.it.length ? `<p class="hint2">… e mais ${o.n - o.it.length}.</p>` : ''}</div>
      <div class="acts">${o.ok ? `<button class="btn ok" data-a="mp">💲 Aplicar os ${o.n} ajuste(s)</button>` : ''}</div>`);
  }
  function lote(x) {
    det('lot', x, `<div class="card"><h3>PULVERIZAÇÃO · ${x.lj === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'}</h3><div class="big">${x.n} anúncio(s) novo(s)</div><p>Criados por duplicação, na fila que já existe. Janela das ${x.j}h.</p></div>
      <div class="card"><h3>PRODUTOS</h3>${(x.it || []).map((n) => `<p>• ${esc(n)}</p>`).join('')}${x.n > (x.it || []).length ? `<p class="hint2">… e mais ${x.n - x.it.length}.</p>` : ''}</div>
      <div class="acts"><button class="btn ok" data-a="la">🌱 Aprovar o lote</button><button class="btn s" data-a="lr">✖️ Recusar</button></div>`);
  }
  function titulo(x) {
    det('tit', x, `<div class="card"><h3>TÍTULO E DESCRIÇÃO · SHOPEE</h3><p>Atual:</p><div class="bub c">${esc(x.de)}</div>${x.para ? `<p>Novo título:</p><div class="bub l">${esc(x.para)}</div>` : ''}${x.ds ? '<p>📝 Inclui uma descrição nova (veja o texto inteiro no computador, aba Títulos).</p>' : ''}${x.ok ? '' : '<p>⚠️ O texto tem problema: revise no computador (aba Títulos).</p>'}</div>
      <div class="acts">${x.ok ? '<button class="btn ok" data-a="ta">✅ Aprovar</button>' : ''}<button class="btn s" data-a="tr">✖️ Rejeitar</button></div>`);
  }
  function tarefa(c, t) {
    const feito = t.u && Date.now() - t.u.at < RECENTE;
    det('est', { c, t }, `<div class="card"><h3>${c.lj === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'} · ${esc(c.nm)} · ${esc(c.eg)}</h3><div class="big" style="font-size:16px">${t.o}. ${esc(t.t)}</div><p>Prioridade ${esc(t.p)}${t.q ? ' · ' + t.q + ' anúncio(s)' : ''}</p></div>
      <div class="card"><h3>POR QUÊ</h3><p>${esc(t.r)}</p>${t.er ? `<p>🤖 Quem faz: <b>${esc(t.er)}</b></p>` : ''}${t.u ? `<p>${t.u.ok ? '✅' : '⚠️'} Última vez (${esc(quando(t.u.at))}): ${esc(t.u.m)}</p>` : ''}</div>
      <div class="acts">${t.m !== 'manual' ? (c.ex ? `<button class="btn ${feito ? 's' : 'ok'}" data-a="ee">▶️ ${feito ? 'Executar de novo' : 'Executar'}: ${esc(t.er || 'tarefa')}</button>` : '<p class="hint2">⚠️ Esta conta não está aberta no computador principal: abra a loja lá para executar.</p>') : '<p class="hint2">🖥️ Esta tarefa é feita por você no computador.</p>'}<button class="btn s" data-a="ei">🙈 Deixar de lado por 7 dias</button></div>`);
  }
  function tarefaSp(x) {
    det('spt', x, `<div class="card"><h3>PLANO ESTRATÉGICO · SHOPEE</h3><div class="big" style="font-size:16px">${esc(x.t)}</div><p>${esc(x.p)}${x.lj ? ' · ' + esc(x.lj) : ''}${x.sc ? ' · ' + x.sc + ' pts' : ''}</p></div>
      <div class="card"><h3>RECOMENDAÇÃO</h3><p>${esc(x.r || '—')}</p>${x.b ? `<p>⛔ Bloqueada: ${esc(x.b)}</p>` : ''}</div>
      <div class="acts">${x.b ? '' : '<button class="btn ok" data-a="pa">✅ Aprovar estratégia</button>'}<button class="btn s" data-a="pr">✖️ Rejeitar</button></div>`);
  }
  function acaoX(a) {
    const { tipo, item: x } = atual;
    const txt = () => (($('fResp') || {}).value || '').trim();
    if (tipo === 'duv' && a === 'dr') { const t = txt(); if (t.length < 2) return alert('Escreva a resposta.'); return x2('dr', x.id, '', t); }
    if (tipo === 'rev') { if (a === 'ra') { const t = txt(); if (!t) return alert('A resposta está vazia.'); return confirma('Aprovar esta resposta da avaliação? Ela é publicada na próxima rodada.', () => x2('ra', x.k, x.s, t)); } return confirma('Descartar esta resposta?', () => x2('rd', x.k, x.s)); }
    if (tipo === 'cmd') return a === 'ca' ? confirma(`Aprovar e executar o comando "${x.tx}"? Isso mexe na loja agora (dá para desfazer em Gerente → Comandos).`, () => x2('ca', x.id)) : confirma('Cancelar este comando?', () => x2('cc', x.id));
    if (tipo === 'mlp') return confirma(`Aplicar ${x.n} ajuste(s) de preço no Mercado Livre agora?`, () => x2('mp', 'ml'));
    if (tipo === 'lot') return a === 'la' ? confirma(`Aprovar o lote de ${x.n} anúncio(s) novo(s)? Ele entra na fila de duplicação.`, () => x2('la', x.id, x.c)) : confirma('Recusar este lote?', () => x2('lr', x.id, x.c));
    if (tipo === 'tit') return a === 'ta' ? confirma('Aprovar a proposta de título/descrição?', () => x2('ta', x.k, x.s)) : confirma('Rejeitar a proposta?', () => x2('tr', x.k, x.s));
    if (tipo === 'est') return a === 'ee' ? confirma(`Executar "${x.t.t}" agora?`, () => x2('ee', x.t.k, x.c.id)) : confirma('Deixar esta tarefa de lado por 7 dias?', () => x2('ei', x.t.k, x.c.id));
    if (tipo === 'spt') return a === 'pa' ? confirma(`Aprovar a estratégia "${x.t}"?`, () => x2('pa', x.k, x.s)) : confirma('Rejeitar esta estratégia?', () => x2('pr', x.k, x.s));
  }
  // ---------- 9. resumo diário ----------
  function resumoDia() {
    const r = D && D.rs;
    const pct = (a, b) => (b > 0 ? `<span class="${a >= b ? 'up' : 'dn'}">${a >= b ? '+' : ''}${Math.round((a / b - 1) * 100)}%</span>` : '');
    const sem = (p, nome) => (p ? `<div class="kv"><span>${nome} · 7 dias</span><b>${money(p.r)} ${pct(p.r, p.ra)}</b></div><div class="kv"><span>pedidos 7 dias</span><b>${p.o} ${pct(p.o, p.oa)}</b></div>` : '');
    atual = null;
    if (!r) { $('dBody').innerHTML = D && !(D.v >= 2) ? velha() : vazio('Sem leitura do resumo agora. Toque em Atualizar dados.'); return mostra('vDet'); }
    const pend = { atd: ((D.casos || []).length + ((D.atd || {}).duv || []).length + ((D.atd || {}).revN || 0)), pre: ((D.pre || {}).cmd || []).length + ((D.pre || {}).mlp ? 1 : 0), cam: ((D.cam || {}).cmd || []).length + ((D.cam || {}).lot || []).length + ((D.cam || {}).titN || 0), pl: pendPlano() };
    $('dBody').innerHTML = `<div class="card"><h3>9 · RESUMO DIÁRIO DA OPERAÇÃO</h3><p>${esc(new Date(D.at).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))} · ${esc(new Date(D.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</p></div>
      <div class="card"><h3>VENDAS</h3>
        <div class="kv"><span>🟡 Mercado Livre hoje</span><b>${r.ml ? `${r.ml.v} venda(s) · ${money(r.ml.t)}` : r.mlOn ? '—' : 'desconectado'}</b></div>
        <div class="kv"><span>🟠 Shopee ${r.sp ? '(' + r.sp.d.slice(8) + '/' + r.sp.d.slice(5, 7) + ')' : ''}</span><b>${r.sp ? `${r.sp.o} pedido(s) · ${money(r.sp.r)}` : 'sem coleta ainda'}</b></div>
        ${sem(r.ml7, 'ML')}${sem(r.sp7, 'Shopee')}</div>
      <div class="card"><h3>ATENDIMENTO</h3>
        <div class="kv"><span>Perguntas sem resposta (ML)</span><b>${r.q == null ? '—' : r.q}</b></div>
        <div class="kv"><span>Mensagens de pós-venda (ML)</span><b>${r.un == null ? '—' : r.un}</b></div>
        <div class="kv"><span>Reclamações abertas (ML)</span><b>${r.cl == null ? '—' : r.cl}</b></div>
        <div class="kv"><span>Duoke: casos · dúvidas</span><b>${r.dk ? r.dk.c + ' · ' + r.dk.d : '—'}</b></div></div>
      <div class="card"><h3>SHOPEE ADS E ROBÔS</h3>
        <div class="kv"><span>Ads</span><b>${r.ads ? `ROAS ${String(r.ads.roas).replace('.', ',')} · gasto ${money(r.ads.c)} · vendas ${money(r.ads.g)}` : 'ainda sem rodada'}</b></div>
        <div class="kv"><span>Bot Ads</span><b>${esc(r.bot || '—')}</b></div>
        <div class="kv"><span>Rotina do dia</span><b>${r.rot ? r.rot.f + ' de ' + r.rot.t + ' blocos' : 'desligada / sem rotina hoje'}</b></div>
        <div class="kv"><span>Médico do sistema</span><b>${r.med ? r.med + ' parada(s)' : 'sem paradas'}</b></div></div>
      <div class="card"><h3>ESPERANDO VOCÊ</h3>
        <div class="kv"><span>Atendimento</span><b>${pend.atd}</b></div><div class="kv"><span>Preços</span><b>${pend.pre}</b></div><div class="kv"><span>Campanhas e anúncios</span><b>${pend.cam}</b></div><div class="kv"><span>Plano do gerente</span><b>${pend.pl}</b></div>
        <div class="kv"><span>Devoluções</span><b>${(D.dev || []).length}</b></div><div class="kv"><span>Vídeos com erro</span><b>${(D.vid || []).length}</b></div><div class="kv"><span>Cópias de hoje</span><b>${(D.cop || []).filter((x) => x.ok).length}</b></div></div>
      <div class="acts"><button class="btn s" data-command="painel">▦ Mandar o painel completo no chat</button></div>`;
    mostra('vDet');
  }

  // ---------- histórico: corrigir / desfazer ----------
  function respostaHist(x) {
    atual = { tipo: 'hst', item: x };
    $('dBody').innerHTML = `<div class="card"><h3>${x.ml ? 'MERCADO LIVRE' : 'DUOKE · SHOPEE'} · ${esc(x.lj)}</h3><div class="big" style="font-size:16px">${esc(x.cl)}</div><p>🕒 ${esc(quando(x.dt))}${x.cor ? ' · ✅ já corrigida' : ''}</p></div>
      <div class="card"><h3>CONVERSA</h3>${x.c ? `<div class="bub c"><small>👤 Cliente</small>${esc(x.c)}</div>` : ''}<div class="bub l"><small>🤖 ${x.voce ? 'Você (pelo robô)' : 'Robô'}${x.e ? '' : ' · não enviada'}</small>${esc(x.r)}</div></div>
      <div class="card"><h3>COMO ELE DEVIA TER RESPONDIDO?</h3><textarea class="f" id="fCor" maxlength="800" placeholder="Escreva a resposta certa (ou o que ele devia fazer). Ex.: Oi! A peça vai em até 3 dias úteis; me confirma o endereço?"></textarea><p class="hint2">Vira um caso ensinado no banco do Atendente: nas próximas conversas parecidas ele responde assim (Duoke e Mercado Livre). Não manda nada para este cliente.</p></div>
      <div class="acts"><button class="btn ok" data-a="hc">🎓 Corrigir e ensinar</button></div>`;
    mostra('vDet');
  }
  function aprendido(x) {
    atual = { tipo: 'apr', item: x };
    $('dBody').innerHTML = `<div class="card"><h3>${x.t === 'correcao' ? 'CORREÇÃO SUA' : 'APRENDIDO DA SUA RESPOSTA'} · ${esc(x.lj)}</h3><p>🕒 ${esc(quando(x.at))}${x.s ? ' · substituiu o que ele sabia' : ''}</p></div>
      <div class="card"><h3>QUANDO ACONTECE</h3><p>${esc(x.q)}</p><h3>O QUE ELE FAZ</h3><p>${esc(x.a || '—')}</p><h3>RESPOSTA MODELO</h3><div class="bub l">${esc(x.r || '—')}</div>${x.an ? `<h3>ANTES ELE TINHA RESPONDIDO</h3><div class="bub c">${esc(x.an)}</div>` : ''}</div>
      <div class="acts">${x.d ? '<p class="hint2">Este aprendizado já foi desfeito.</p>' : '<button class="btn s" data-a="ad">↩️ Desfazer (tirar do banco)</button>'}</div>`;
    mostra('vDet');
  }

  // ---------- modo data forte ----------
  function dataForte(df) {
    atual = { tipo: 'df', item: df };
    $('dBody').innerHTML = `<div class="card"><h3>MODO DATA FORTE · SHOPEE ADS</h3><div class="big">+${df.pct}% de orçamento</div><p>${df.n} campanha(s) que dão retorno · até <b>${money(df.ex)}</b> a mais por dia (teto ${money(df.teto)})</p><p>⏰ ${df.st === 'a' ? 'Ligado até' : 'Vai até'} ${esc(quando(df.fim))}; depois volta tudo ao normal e chega o resultado.</p></div>
      <div class="card"><h3>CAMPANHAS</h3>${df.m.map((x) => `<div class="kv"><span>${esc(x[0])}<br><small style="color:#8ea6b8">ROAS ${String(x[1]).replace('.', ',')}${x[4] ? ' · meta ROAS → ' + String(x[4]).replace('.', ',') : ''}${x[5] ? ' · a Shopee não aceitou' : ''}</small></span><b>${money(x[2])} → ${money(x[3])}</b></div>`).join('')}${df.n > df.m.length ? `<p class="hint2">… e mais ${df.n - df.m.length}.</p>` : ''}</div>
      <div class="card"><h3>E MAIS</h3><p>• ${df.fr} campanha(s) fracas ficam como estão.</p><p>• Bot Ads a cada 30 min durante o modo.</p>${df.top ? `<p>• Impulso nos ${df.top} mais vendidos.</p>` : ''}${df.roas ? '<p>⚠️ Muda a meta de ROAS (a Shopee tira a Proteção ROAS quando a meta muda 2 vezes).</p>' : ''}</div>
      <div class="acts">${df.st === 'a' ? '<button class="btn w" data-a="dfe">⏹ Encerrar agora e voltar ao normal</button>' : '<button class="btn ok" data-a="dfa">📣 Aprovar e ligar</button><button class="btn s" data-a="dfc">✖️ Cancelar</button>'}</div>`;
    mostra('vDet');
  }

  // ---------- pedido pendente ----------
  function pedido(x) {
    atual = { tipo: 'ped', item: x };
    const h = x.pz ? Math.round((x.pz - Date.now()) / 36e5) : null;
    $('dBody').innerHTML = `<div class="card"><h3>PEDIDO SHOPEE</h3><div class="big">${esc(x.sn)}</div><p>🕒 ${esc(quando(x.at))} · ${money(x.v)}${x.tr ? ' · 🚚 ' + esc(x.tr) : ''}</p>${x.pz ? `<p>⏰ Enviar até ${esc(quando(x.pz))}${h != null && h < 24 ? ` <span class="tag r">${h <= 0 ? 'ATRASADO' : 'EM ' + h + ' H'}</span>` : ''}</p>` : ''}</div>
      <div class="card"><h3>PRODUTOS</h3>${x.it.map(([k, q]) => `<div class="kv"><span>${esc(k)}</span><b>x${q}</b></div>`).join('') || `<p>${esc(x.nm)}</p>`}</div>
      <div class="card"><h3>ETIQUETA</h3>${x.st === 'p' ? `<p>${x.et ? '✅ Já foi impressa em ' + esc(quando(x.et)) + '. Dá para receber de novo.' : '🏷 Ainda não foi impressa.'}</p>` : '<p>📦 O envio deste pedido ainda não foi organizado (coleta ou postagem). Organize na Shopee para a etiqueta sair; se já organizou, toque abaixo.</p>'}</div>
      <div class="acts"><button class="btn ${x.st === 'p' ? 'ok' : 's'}" data-a="pedet">🏷 Receber a etiqueta aqui no chat (PDF)</button></div>`;
    mostra('vDet');
  }

  // ---------- Meus anúncios (Firebase do usuário, MLF Sistema): login e leitura ficam lá em cima ----------
  function telaLogin(msg, email) {
    $('lEye').textContent = 'MLF SISTEMA'; $('lTitle').textContent = 'Meus anúncios';
    $('lBody').innerHTML = `<div class="card"><h3>ENTRAR NO MLF SISTEMA</h3><p>Os anúncios vêm do SEU Firebase (o mesmo login do MLF Sistema). A senha não fica guardada: só a chave de acesso, neste celular.</p>
      <input class="f" id="fbEmail" type="email" autocomplete="username" placeholder="e-mail" value="${esc(email || (lsG() || {}).email || '')}" style="margin:6px 0">
      <input class="f" id="fbSenha" type="password" autocomplete="current-password" placeholder="senha" style="margin:0 0 8px">
      ${msg ? `<p>⚠️ ${esc(msg)}</p>` : ''}<button class="btn" data-fb="entrar" style="width:100%">Entrar</button></div>`;
    mostra('vList');
  }
  async function anuncios() {
    $('lEye').textContent = 'SHOPEE E MERCADO LIVRE'; $('lTitle').textContent = 'Meus anúncios';
    const s = lsG();
    if (!s || !s.r) return telaLogin();
    $('lBody').innerHTML = vazio('Lendo as suas lojas no Firebase…'); mostra('vList');
    try {
      const j = await fbGet(`usuarios/${s.uid}/anunciosLojas`, 'pageSize=50');
      AN.lojas = ((j && j.documents) || []).map((d) => campos(d.fields)).filter((x) => x.loja && x.conta).sort((a, b) => (a.loja + a.nome).localeCompare(b.loja + b.nome));
    } catch (e) { return e.message === 'login' ? telaLogin() : ($('lBody').innerHTML = vazio('⚠️ ' + esc(e.message))); }
    $('lBody').innerHTML = (AN.lojas.length ? AN.lojas.map((l, i) => it(`data-anl="${i}"`, `${l.loja === 'ml' ? '🟡 Mercado Livre' : '🟠 Shopee'} · ${l.nome || l.conta}`, l.total + ' anúncio(s)', `busca completa ${esc(quando(l.full))} · conferido ${esc(quando(l.check))}`, '')).join('')
      : vazio('Ainda não há anúncios no seu Firebase. A extensão MLF BRASIL 5.85.0+ com o MLF Sistema conectado envia a cópia sozinha (1 vez por dia, e as alterações a cada 2 horas).'))
      + `<p class="hint2">Conectado como ${esc(s.email || '')} · <button class="textbtn" data-fb="sair">sair</button></p>`;
  }
  async function abrirLoja(l) {
    AN.loja = l; AN.itens = null; AN.q = '';
    $('lEye').textContent = l.loja === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'; $('lTitle').textContent = l.nome || l.conta;
    $('lBody').innerHTML = vazio('Carregando ' + l.total + ' anúncio(s)…'); mostra('vList');
    try {
      const s = lsG(), lk = l.loja + '_' + String(l.conta).replace(/[^A-Za-z0-9_-]/g, '');
      const ps = await Promise.all([...Array(+l.partes || 1).keys()].map((i) => fbGet(`usuarios/${s.uid}/anunciosCache/${lk}_${i}`)));
      AN.itens = ps.flatMap((d) => { try { return d ? JSON.parse(campos(d.fields).j || '[]') : []; } catch (e) { return []; } }).map((x) => (l.loja === 'ml'
        ? { id: x.id, t: x.title, sku: x.sku || '', p: x.price, e: x.available_quantity, v: x.sold_quantity, img: x.secure_thumbnail, st: x.status === 'active' ? 'ATIVO' : 'PAUSADO', link: x.permalink, vr: (x.variations || []).map((y) => [y.nm, y.seller_custom_field, y.price, y.available_quantity]) }
        : { id: x.id, t: x.name, sku: x.parentSku || '', p: x.priceMin, e: x.stock, v: x.sold, img: x.img, st: x.status === 'NORMAL' ? 'ATIVO' : 'PAUSADO', link: `https://shopee.com.br/product/${l.conta}/${x.id}`, vr: (x.models || []).map((m) => [m.name, m.sku, m.price, m.stock]), vid: x.video }))
        .sort((a, b) => (b.v || 0) - (a.v || 0));
    } catch (e) { $('lBody').innerHTML = vazio('⚠️ ' + esc(e.message)); return; }
    listaItens();
  }
  function listaItens() {
    const q = AN.q.trim().toLowerCase();
    const l = AN.itens.filter((x) => !q || String(x.t).toLowerCase().includes(q) || String(x.id).toLowerCase().includes(q) || String(x.sku).toLowerCase().includes(q) || x.vr.some((v) => String(v[1] || '').toLowerCase().includes(q)));
    const mostra2 = l.slice(0, 150);
    $('lBody').innerHTML = `<input class="f" id="anQ" type="search" placeholder="Buscar por título, SKU ou ID" value="${esc(AN.q)}"><p class="hint2">${l.length} de ${AN.itens.length} anúncio(s) · cópia de ${esc(quando(AN.loja.check || AN.loja.full))}</p>`
      + mostra2.map((x, i) => it(`data-ani="${AN.itens.indexOf(x)}"`, x.t, money(x.p), `${x.st === 'ATIVO' ? '' : '<span class="tag w">PAUSADO</span>'}${x.e ? '' : '<span class="tag r">SEM ESTOQUE</span>'}${x.vid === false ? '<span class="tag w">SEM VÍDEO</span>' : ''}${esc(x.sku)}${x.sku ? ' · ' : ''}estoque ${x.e} · ${x.v || 0} venda(s)`, '')).join('')
      + (l.length > mostra2.length ? `<p class="hint2">Mostrando 150 de ${l.length}. Use a busca.</p>` : '');
    const inp = $('anQ'); inp.addEventListener('input', () => { AN.q = inp.value; const pos = inp.selectionStart; listaItens(); const n = $('anQ'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ok */ } });
  }
  function anuncio(x) {
    atual = { tipo: 'anc', item: x };
    $('dBody').innerHTML = `<div class="card"><h3>${AN.loja.loja === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'} · ${esc(AN.loja.nome || AN.loja.conta)}</h3>${x.img ? `<img src="${esc(x.img)}" alt="" style="width:96px;height:96px;object-fit:cover;border-radius:10px;float:right;margin-left:8px">` : ''}<div class="big" style="font-size:16px">${esc(x.t)}</div><p>🆔 ${esc(x.id)}${x.sku ? ' · SKU ' + esc(x.sku) : ''}</p><p>💲 ${money(x.p)} · 📦 estoque ${x.e} · 🛒 ${x.v || 0} venda(s) · ${esc(x.st)}</p>${x.vid === false ? '<p>🎞️ sem vídeo</p>' : ''}</div>
      ${x.vr.length ? `<div class="card"><h3>VARIAÇÕES (${x.vr.length})</h3>${x.vr.slice(0, 60).map((v) => `<div class="kv"><span>${esc(v[0] || '—')}<br><small style="color:#8ea6b8">${esc(v[1] || '')}</small></span><b>${money(v[2])} · ${v[3]} un.</b></div>`).join('')}</div>` : ''}
      <div class="acts"><button class="btn" data-a="abrir">↗ Abrir o anúncio</button></div>`;
    mostra('vDet');
  }

  // ---------- vídeo com erro ----------
  function video(v) {
    atual = { tipo: 'vid', item: v };
    const res = /resolu/i.test(v.d);
    $('dBody').innerHTML = `
      <div class="card"><h3>VÍDEO COM ERRO · SHOPEE</h3><div class="big" style="font-size:16px">${esc(v.n || v.pid)}</div><p>🆔 anúncio ${esc(v.pid)}${v.sku ? ' · SKU ' + esc(v.sku) : ''}${v.lj ? ' · ' + esc(v.lj) : ''}</p><p>🎞️ ${esc(v.f || '')}</p></div>
      <div class="card"><h3>O QUE ACONTECEU</h3><p>⚠️ ${esc(v.d)}</p>${res ? '<p>💡 A Shopee aceita no máximo 1280 × 1280. Um vídeo 1080 × 1920 (vertical Full HD) precisa ser exportado em 720 × 1280. Troque o arquivo na pasta de vídeos e rode a busca de vídeos de novo.</p>' : ''}${v.st === 'invalido' ? '<p>💡 O arquivo está fora das regras da Shopee: troque o arquivo na pasta de vídeos.</p>' : ''}</div>
      <div class="acts">${v.st === 'erro' ? '<button class="btn" data-a="vr">🔁 Tentar de novo</button>' : ''}<button class="btn s" data-a="vi">🚫 Ignorar este vídeo</button></div>`;
    mostra('vDet');
  }
  function acaoVid(a) {
    const v = atual.item;
    if (a === 'vr') return confirma(`Colocar o vídeo de "${v.n}" de volta na fila de envio?`, () => sendRaw({ action: 'vid', op: 'vr', key: v.k, s: v.s }));
    if (a === 'vi') return confirma(`Ignorar o vídeo de "${v.n}"? Ele sai da lista e não é enviado.`, () => sendRaw({ action: 'vid', op: 'vi', key: v.k, s: v.s }));
  }
  function abrirCopia(x) {
    if (!x.para) return;
    const url = x.o === 'ml' ? 'https://produto.mercadolivre.com.br/' + String(x.para).replace(/^([A-Z]{3})(\d+)$/, '$1-$2') : `https://shopee.com.br/product/${encodeURIComponent(x.s || '')}/${encodeURIComponent(x.para)}`;
    if (tg && typeof tg.openLink === 'function') tg.openLink(url); else window.open(url, '_blank');
  }

  // =================== CENTRAL 4.0: as 4 abas ===================
  let REG = []; // ações dos itens desenhados (data-r)
  const reg = (fn, ci) => { REG.push({ fn, ci }); return `data-r="${REG.length - 1}"`; };
  const contas = () => (CONTAS.length ? CONTAS : D ? [{ id: 'link', nome: 'Este computador', at: D.at, D }] : []);
  const online = (ct) => Date.now() - (ct.at || 0) < ONLINE_MIN * 60e3;
  const verNum2 = (v) => String(v || '0').split('.').map(Number).reduce((t, x, i) => t + (x || 0) * [1e6, 1e3, 1][i], 0);
  const novaExt = (ct) => verNum2(ct.ver || (ct.D && ct.D.ver)) >= verNum2('5.96.0') && !!(ct.D && ct.D.rb);

  // ---------- fila única por urgência ----------
  function fila() {
    const out = [];
    contas().forEach((ct, ci) => {
      const d = ct.D || {};
      let tp = 'atd';
      const add = (u, tit, dir, sub, msg, fn, prazo) => out.push({ u, tit, dir, sub, msg, fn, ci, prazo: prazo || 0, nome: ct.nome, tp });
      for (const c of d.casos || []) { tp = mkDe(c) === 'reclamacao' ? 'rec' : 'atd'; add(mkDe(c) === 'reclamacao' ? 0 : 1, c.cl, c.dt, `${tagMk(c)}${c.ra ? '<span class="tag g">RASCUNHO PRONTO</span>' : ''}${c.hj ? '<span class="tag w">HOJE</span>' : ''}🏪 ${esc(c.lj)}`, '⚠️ ' + c.mo, () => caso(c)); }
      tp = 'dev';
      for (const x of d.dev || []) { const h = x.pz ? (x.pz - Date.now()) / 36e5 : 999; add(h < 48 ? 0 : 1, 'Devolução · ' + (x.co || x.pe), money(x.rv), `<span class="tag ${h < 48 ? 'r' : ''}">${h <= 0 ? 'VENCIDA' : h < 48 ? 'VENCE EM ' + Math.round(h) + ' H' : 'PRAZO ' + Math.round(h / 24) + ' DIAS'}</span>SHOPEE`, '❓ ' + x.mo, () => dev(x), x.pz); }
      const a = d.atd || {};
      tp = 'atd';
      for (const x of a.duv || []) add(1, 'Dúvida do atendente', x.n > 1 ? x.n + ' conversas' : '', `${x.lj ? '🏪 ' + esc(x.lj) : ''}`, x.q, () => duvida(x));
      tp = 'ava';
      for (const x of a.rev || []) add(2, 'Resposta de avaliação ' + '★'.repeat(x.e || 0), '', `${x.st === 'revisar' ? '<span class="tag w">REVISAR</span>' : '<span class="tag g">PRONTA</span>'}${esc(x.lj || '')}`, x.c ? '👤 "' + x.c + '"' : x.p, () => avaliacao(x));
      for (const t of ['pre', 'cam']) for (const x of (d[t] || {}).cmd || []) { tp = t; add(1, 'Comando: "' + x.tx + '"', quando(x.at), `<span class="tag w">APROVAR</span>${x.it ? x.it + ' anúncio(s)' : ''}`, x.d, () => comando(t, x)); }
      tp = 'pre';
      if (d.pre && d.pre.mlp) add(1, `${d.pre.mlp.n} ajuste(s) de preço no ML`, quando(d.pre.mlp.at), '<span class="tag w">APROVAR</span>', '', () => precoMl(d.pre.mlp));
      const cm = d.cam || {};
      tp = 'cam';
      if (cm.df && cm.df.st === 'p') add(1, `Modo data forte: Ads +${cm.df.pct}%`, '', '<span class="tag w">APROVAR</span>SHOPEE ADS', '', () => dataForte(cm.df));
      for (const x of cm.lot || []) add(1, `Lote de ${x.n} anúncio(s) novo(s)`, '', `<span class="tag w">APROVAR</span>${x.lj === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'}`, (x.it || []).slice(0, 3).join(' · '), () => lote(x));
      for (const x of cm.tit || []) add(2, 'Título/descrição novos', quando(x.at), '<span class="tag">SHOPEE</span>', x.para ? '→ ' + x.para : '', () => titulo(x));
      const pl = d.pl || {};
      tp = 'pl';
      for (const c of pl.est || []) for (const t of (c.t || []).filter((y) => y.m === 'aprovar' && !(y.u && Date.now() - y.u.at < RECENTE))) add(1, `${t.o}. ${t.t}`, t.p, `<span class="tag w">PLANO DO GERENTE</span>${esc(c.nm)}`, t.r, () => tarefa(c, t));
      for (const x of pl.sp || []) if (!x.b) add(2, 'Estratégia: ' + x.t, x.sc ? x.sc + ' pts' : '', '<span class="tag">PLANO SHOPEE</span>', x.r, () => tarefaSp(x));
      const md = d.med;
      tp = 'sis';
      if (md && (md.pr || []).length) add(md.pr.some((p) => p.n) ? 0 : 1, `${md.pr.length} parada(s) no sistema`, '', '<span class="tag r">MÉDICO</span>', md.pr.map((p) => p.t).join(' · '), () => lista('med'));
      const pd = d.ped; const nEt = pd ? (pd.l || []).filter((x) => x.st === 'p' && !x.et).length : 0;
      tp = 'ped';
      if (nEt) add(1, `${nEt} etiqueta(s) por imprimir`, '', '<span class="tag w">SHOPEE</span>', `${pd.total} pedido(s) esperando envio`, () => lista('ped'));
      tp = 'sis';
      if ((d.vid || []).length) add(2, `${d.vid.length} vídeo(s) com erro`, '', '<span class="tag">SHOPEE</span>', '', () => lista('vid'));
      tp = 'av';
      for (const t of (d.nt || []).filter((x) => x.l <= 1)) add(t.l, t.lj, '', '<span class="tag">AVISO</span>', t.t, null);
    });
    return out.sort((a, b) => a.u - b.u || (a.prazo && b.prazo ? a.prazo - b.prazo : a.prazo ? -1 : b.prazo ? 1 : 0));
  }

  // ---------- Início ----------
  function loginCard(msg) {
    const s = lsG();
    return `<div class="card"><h3>VER TODAS AS CONTAS AO VIVO</h3><p>Entre com o login do <b>MLF Sistema</b>: a Central passa a mostrar todas as suas contas (todos os computadores), sempre atualizada, e as ações vão direto para o computador certo, sem fechar esta tela.</p>
      <input class="f" id="fbEmail" type="email" autocomplete="username" placeholder="e-mail" value="${esc((s || {}).email || '')}" style="margin:6px 0">
      <input class="f" id="fbSenha" type="password" autocomplete="current-password" placeholder="senha" style="margin:0 0 8px">
      ${msg ? `<p>⚠️ ${esc(msg)}</p>` : ''}<button class="btn" data-fb="entrar" style="width:100%">Entrar</button><p class="hint2">A senha não fica guardada: só a chave de acesso, neste celular.</p></div>`;
  }
  let loginMsg = '';
  function grafico(cs) {
    const dias = {};
    for (const ct of cs) for (const h of (ct.D && ct.D.h14) || []) { const x = dias[h.d] || (dias[h.d] = { ml: 0, sp: 0 }); x.ml += +h.mt || 0; x.sp += +h.sr || 0; }
    const ks = Object.keys(dias).sort().slice(-7);
    if (ks.length < 2) return `<p class="hint2">O gráfico dos 7 dias vai enchendo conforme os dias passam (a extensão guarda 1 ponto por dia).</p>`;
    const mx = Math.max(1, ...ks.map((k) => dias[k].ml + dias[k].sp));
    const W = 300, H = 110, bw = W / ks.length;
    const bars = ks.map((k, i) => { const x = dias[k]; const hm = (x.ml / mx) * (H - 22), hs = (x.sp / mx) * (H - 22); const X = i * bw + 6, w = bw - 12; return `<rect x="${X}" y="${H - 16 - hs}" width="${w}" height="${hs}" rx="3" fill="#f45a43"/><rect x="${X}" y="${H - 16 - hs - hm}" width="${w}" height="${hm}" rx="3" fill="#f8cf43"/><text x="${X + w / 2}" y="${H - 3}" text-anchor="middle" font-size="9" fill="#8ea6b8">${k.slice(8)}/${k.slice(5, 7)}</text>`; }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Faturamento dos últimos dias">${bars}</svg><p class="hint2"><span style="color:#f8cf43">■</span> Mercado Livre <span style="color:#f45a43">■</span> Shopee · faturamento por dia · maior dia ${money0(mx)}</p>`;
  }
  function inicio() {
    const cs = contas();
    let h = '';
    if (MODO !== 'fb') h += loginCard(loginMsg);
    const quem = () => { const s0 = lsG(); return MODO === 'fb' && s0 ? `<p class="hint2">Conectado como ${esc(s0.email || '')} · <button class="textbtn" data-fb="sair">sair</button></p>` : ''; };
    if (!cs.length) { $('vInicio').innerHTML = h + vazio(MODO === 'fb' ? 'Nenhuma conta mandou dados ainda. Atualize a extensão MLF BRASIL para a 5.96.0 em cada computador: em até 10 minutos as contas aparecem aqui.' : 'Sem dados: entre com o login acima ou abra pelo botão "🖥️ Abrir Central MLF" do robô.') + quem(); return; }
    // semáforo
    const niv = cs.map((ct) => (MODO === 'fb' && !online(ct) ? 2 : ((ct.D && ct.D.sd) || { n: 0 }).n));
    const g = Math.max(0, ...niv);
    const COR = ['#3ed6a0', '#f5c56b', '#ff6b6b'], TIT = ['Tudo funcionando', 'Atenção', 'Precisa de você agora'];
    h += `<div class="card sem"><div class="semtop"><i style="background:${COR[g]}"></i><div><div class="big" style="font-size:18px">${TIT[g]}</div><small>${cs.length} computador(es) · toque numa conta para ver os detalhes</small></div></div>`
      + cs.map((ct, ci) => { const sd = (ct.D && ct.D.sd) || { n: 0, it: [] }; const off = MODO === 'fb' && !online(ct); const n = off ? 2 : sd.n; return `<button class="semrow" ${reg(() => { usarConta(ci); mostra('vControle'); render(); }, ci)}><i style="background:${COR[n]}"></i><span><b>${esc(ct.nome)}</b><small>${off ? '⚠️ sem sinal ' + ha(ct.at) + ': computador desligado ou Chrome fechado' : (sd.it || []).slice(0, 2).map((x) => x.t).join(' · ') || 'tudo certo'} · ${ha(ct.at)}</small></span><b>›</b></button>`; }).join('') + '</div>';
    // números de hoje
    let mv = 0, mt = 0, so = 0, sr = 0, ac = 0, ag = 0, spd = '';
    for (const ct of cs) { const r = (ct.D && ct.D.rs) || {}; if (r.ml) { mv += +r.ml.v || 0; mt += +r.ml.t || 0; } if (r.sp) { so += +r.sp.o || 0; sr += +r.sp.r || 0; spd = spd || r.sp.d; } if (r.ads) { ac += +r.ads.c || 0; ag += +r.ads.g || 0; } }
    h += `<div class="kpis"><div class="kpi"><small>🟡 Mercado Livre hoje</small><b>${money0(mt)}</b><span>${mv} venda(s)</span></div><div class="kpi"><small>🟠 Shopee ${spd ? spd.slice(8) + '/' + spd.slice(5, 7) : ''}</small><b>${money0(sr)}</b><span>${so} pedido(s)</span></div><div class="kpi"><small>📣 Shopee Ads</small><b>${ac ? 'ROAS ' + (ag / ac).toFixed(1).replace('.', ',') : '—'}</b><span>${ac ? 'gasto ' + money0(ac) : 'sem rodada'}</span></div></div>`;
    h += `<div class="card"><h3>ÚLTIMOS 7 DIAS</h3>${grafico(cs)}</div>`;
    const f = fila(), urg = f.filter((x) => x.u === 0).length, ap = f.filter((x) => x.u === 1).length;
    h += `<button class="need" data-tab="vResolver"><span class="n">${urg + ap}</span><span><b>Precisa de você</b><small>${urg ? urg + ' urgente(s) · ' : ''}${ap} para aprovar/resolver${f.length > urg + ap ? ' · ' + (f.length - urg - ap) + ' podem esperar' : ''}</small></span><b>›</b></button>`;
    h += `<div class="upd"><span>${MODO === 'fb' ? `Ao vivo · conferido ${ha(lidoEm)}` : D ? `Dados do link · ${quando(D.at)}${D.cut ? ' · resumido' : ''}` : ''}</span><button data-a2="refresh" type="button">↻ Atualizar dados</button></div>`;
    h += quem();
    $('vInicio').innerHTML = h;
  }

  // ---------- Resolver ----------
  // Central 4.2: Resolver organizado por TÓPICOS (dentro de cada um, o mais urgente primeiro)
  const TOPICOS = {
    rec: ['⚖️', 'Reclamações e mediações', 'Mercado Livre'], dev: ['↩️', 'Devoluções e reembolsos', 'Shopee'],
    atd: ['💬', 'Atendimento', 'casos do Duoke e do ML, dúvidas do atendente'], ava: ['⭐', 'Avaliações', 'respostas para aprovar'],
    pre: ['💲', 'Preços', 'comandos e ajustes para aprovar'], cam: ['📣', 'Campanhas e anúncios', 'Ads, data forte, lotes, títulos'],
    pl: ['🧭', 'Plano do gerente', 'tarefas e estratégias'], ped: ['📦', 'Pedidos e etiquetas', 'Shopee'],
    sis: ['🩺', 'Sistema', 'paradas e vídeos com erro'], av: ['🔔', 'Avisos', 'o que o sistema notou'],
  };
  const DOT = ['🔴', '🟠', '⚪'];
  const ABERTO = new Set();
  let SO_URG = false;
  function resolver() {
    const todos = fila();
    const f = SO_URG ? todos.filter((x) => x.u === 0) : todos;
    const pend = pendG().filter((p) => contas().some((c) => c.id === p.c)); // só as desta conta do MLF Sistema
    const multi = contas().length > 1;
    const nU = todos.filter((x) => x.u === 0).length, nA = todos.filter((x) => x.u === 1).length, nE = todos.filter((x) => x.u === 2).length;
    let h = `<div class="head"><div><div class="eyebrow">POR TÓPICO</div><h2>Resolver</h2></div></div>`;
    h += `<div class="chips"><button class="chip ${SO_URG ? '' : 'on'}" data-fu="0">Tudo (${todos.length})</button><button class="chip ${SO_URG ? 'on' : ''}" data-fu="1">🔴 Só urgentes (${nU})</button></div>`;
    h += `<p class="hint2">🔴 ${nU} urgente(s) · 🟠 ${nA} para aprovar/resolver · ⚪ ${nE} podem esperar</p>`;
    if (pend.length) h += `<div class="card" style="border-color:#2386d0"><h3>ENVIADO, ESPERANDO O COMPUTADOR</h3>${pend.slice(0, 5).map((p) => `<p>⏳ ${esc(p.t)} · ${esc(p.n)} · ${ha(p.at)}</p>`).join('')}</div>`;
    const grupos = Object.keys(TOPICOS).map((k) => ({ k, l: f.filter((x) => x.tp === k) })).filter((g) => g.l.length)
      .sort((a, b) => Math.min(...a.l.map((x) => x.u)) - Math.min(...b.l.map((x) => x.u)) || b.l.length - a.l.length);
    for (const g of grupos) {
      const [ic, nome, sub] = TOPICOS[g.k];
      const u = Math.min(...g.l.map((x) => x.u));
      const urg = g.l.filter((x) => x.u === 0).length;
      const aberto = ABERTO.has(g.k) || (!ABERTO.has('-' + g.k) && (u === 0 || g.l.length <= 3 || grupos.length === 1));
      h += `<div class="topico ${aberto ? 'on' : ''}"><button class="tophead" data-top="${g.k}"><span class="ti">${ic}</span><span class="tt"><b>${esc(nome)}</b><small>${esc(sub)}</small></span>${urg ? `<span class="tag r">${urg} URGENTE${urg > 1 ? 'S' : ''}</span>` : ''}<span class="tn">${g.l.length}</span><span class="tc">${aberto ? '▾' : '▸'}</span></button>`;
      if (aberto) h += `<div class="topbody">${g.l.map((x) => it(x.fn ? reg(x.fn, x.ci) : 'data-info="1"', `${DOT[x.u]} ${x.tit}`, x.dir, (multi ? `<span class="tag">${esc(x.nome)}</span>` : '') + (x.sub || ''), x.msg)).join('')}</div>`;
      h += '</div>';
    }
    if (!f.length) h += vazio(SO_URG ? '✅ Nada urgente agora.' : '✅ Nada esperando você agora.');
    h += sec('ATENDENTE') + it(reg(() => lista('hist'), CX), 'Histórico de respostas', '', 'corrigir e ensinar o robô', '');
    $('vResolver').innerHTML = h;
  }

  // ---------- Lojas ----------
  function lojasDe(ct) {
    const d = ct.D || {}, r = d.rs || {};
    const l = d.ct && d.ct.lj && d.ct.lj.length ? d.ct.lj : [r.mlOn ? { lj: 'ml', nm: 'Mercado Livre' } : null, r.sp || r.bot ? { lj: 'sp', nm: 'Shopee' } : null].filter(Boolean);
    return l;
  }
  function lojas() {
    let h = `<div class="head"><div><div class="eyebrow">POR CONTA</div><h2>Lojas</h2></div></div>`;
    contas().forEach((ct, ci) => {
      const d = ct.D || {}, r = d.rs || {};
      h += sec(`${ct.nome}${MODO === 'fb' && !online(ct) ? ' · SEM SINAL' : ''}`);
      for (const l of lojasDe(ct)) {
        if (l.lj === 'ml') h += `<button class="loja" ${reg(() => lojaDet(ci, l), ci)}><span class="mark ml">ML</span><span><strong>${esc(l.nm)}</strong><small>${r.ml ? `${r.ml.v} venda(s) hoje · ${money(r.ml.t)}` : 'sem leitura'} · ${r.q == null ? '—' : r.q} pergunta(s) · ${r.cl || 0} reclamação(ões)${r.cld ? ' (' + r.cld + ' em mediação)' : ''}${r.mod ? ' · ' + r.mod + ' moderado(s)' : ''}</small></span><b>›</b></button>`;
        else h += `<button class="loja" ${reg(() => lojaDet(ci, l), ci)}><span class="mark sp">S</span><span><strong>${esc(l.nm)}</strong><small>${r.sp ? `${r.sp.o} pedido(s) · ${money(r.sp.r)} (${r.sp.d.slice(8)}/${r.sp.d.slice(5, 7)})` : 'sem coleta'} · ${d.ped ? d.ped.total + ' a enviar' : '—'}${r.ads ? ' · ROAS ' + String(r.ads.roas).replace('.', ',') : ''}${d.nfe && d.nfe.on ? ' · 🧾 NF-e ligada' : ''}${r.viol ? ' · ' + r.viol + ' violação(ões)' : ''}</small></span><b>›</b></button>`;
      }
      if (!lojasDe(ct).length) h += vazio('Nenhuma loja conectada neste computador.');
    });
    h += sec('ANÚNCIOS') + it('data-go="anc"', 'Meus anúncios', '', 'Shopee e Mercado Livre · cópia diária no Firebase', '');
    $('vLojas').innerHTML = h;
  }
  function lojaDet(ci, l) {
    usarConta(ci);
    const d = D || {}, r = d.rs || {}, ct = contas()[ci];
    $('lEye').textContent = (l.lj === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE') + ' · ' + ct.nome; $('lTitle').textContent = l.nm;
    let h = '';
    if (l.lj === 'ml') {
      h += `<div class="card"><h3>HOJE</h3><div class="kv"><span>Vendas</span><b>${r.ml ? r.ml.v + ' · ' + money(r.ml.t) : '—'}</b></div><div class="kv"><span>Perguntas sem resposta</span><b>${r.q == null ? '—' : r.q}${r.qold ? ' · a mais antiga ' + ha(r.qold) : ''}</b></div><div class="kv"><span>Mensagens de pós-venda</span><b>${r.un == null ? '—' : r.un}</b></div><div class="kv"><span>Reclamações abertas</span><b>${r.cl || 0}${r.cld ? ' · ' + r.cld + ' em mediação' : ''}</b></div><div class="kv"><span>Anúncios moderados</span><b>${r.mod || 0}</b></div>${r.ml7 ? `<div class="kv"><span>7 dias</span><b>${money(r.ml7.r)} · ${r.ml7.o} pedido(s)</b></div>` : ''}</div>`;
      h += it(reg(() => lista('atd'), ci), 'Atendimento esperando você', '', 'casos do ML, dúvidas e respostas automáticas', '');
      h += it(reg(() => lista('cop'), ci), 'Cópias criadas hoje', String((d.cop || []).filter((x) => x.o === 'ml' && x.ok).length), '', '');
    } else {
      const nf = d.nfe;
      h += `<div class="card"><h3>HOJE</h3><div class="kv"><span>Pedidos ${r.sp ? '(' + r.sp.d.slice(8) + '/' + r.sp.d.slice(5, 7) + ')' : ''}</span><b>${r.sp ? r.sp.o + ' · ' + money(r.sp.r) : '—'}</b></div><div class="kv"><span>A enviar</span><b>${d.ped ? d.ped.total : '—'}</b></div><div class="kv"><span>Shopee Ads</span><b>${r.ads ? 'ROAS ' + String(r.ads.roas).replace('.', ',') + ' · gasto ' + money(r.ads.c) : '—'}</b></div><div class="kv"><span>Bot Ads</span><b>${esc(r.bot || '—')}</b></div>${r.sp7 ? `<div class="kv"><span>7 dias</span><b>${money(r.sp7.r)} · ${r.sp7.o} pedido(s)</b></div>` : ''}</div>`;
      if (nf) h += `<div class="card"><h3>🧾 NF-E PELA SHOPEE</h3><p>${nf.on ? 'Ligada nesta conta' : 'Desligada nesta conta (ligue no computador: Pedidos e envio)'}${nf.on ? (nf.dp ? ' · depois organiza o envio e gera a etiqueta' : '') : ''}</p>${nf.u ? `<p>${nf.u.ok ? '✅' : '⚠️'} ${esc(quando(nf.u.at))}: ${esc(nf.u.m)}</p>` : ''}${nf.up ? `<p>🚚 ${esc(quando(nf.up.at))}: ${esc(nf.up.m)}</p>` : ''}${nf.on ? `<div class="row2" style="margin-top:8px"><button class="btn" data-qa="nfe">🧾 Gerar notas</button><button class="btn s" data-qa="desp">🚚 Despachar e etiquetar</button></div>` : ''}</div>`;
      h += it(reg(() => lista('ped'), ci), 'Pedidos a enviar e etiquetas', d.ped ? String(d.ped.total) : '', '', '');
      h += it(reg(() => lista('dev'), ci), 'Devoluções e reembolsos', String((d.dev || []).length), '', '');
      h += it(reg(() => lista('vid'), ci), 'Vídeos com erro', String((d.vid || []).length), '', '');
      h += it(reg(() => lista('cop'), ci), 'Cópias criadas hoje', String((d.cop || []).filter((x) => x.o === 'sp' && x.ok).length), '', '');
    }
    h += it('data-go="anc"', 'Anúncios desta loja', '', 'pela cópia diária no Firebase', '');
    $('lBody').innerHTML = h;
    mostra('vList');
  }

  // ---------- Controle ----------
  function controle() {
    const cs = contas();
    let h = `<div class="head"><div><div class="eyebrow">ROBÔS, AGENDA E AÇÕES</div><h2>Controle</h2></div></div>`;
    if (!cs.length) { $('vControle').innerHTML = h + vazio('Sem dados ainda.'); return; }
    if (cs.length > 1) h += `<div class="chips">${cs.map((ct, i) => `<button class="chip ${i === CX ? 'on' : ''}" data-cx="${i}">${esc(ct.nome)}</button>`).join('')}</div>`;
    const ct = cs[CX] || cs[0]; const d = ct.D || {};
    if (MODO !== 'fb' || !novaExt(ct)) {
      h += `<div class="card"><h3>CONTROLE COMPLETO</h3><p>${MODO !== 'fb' ? 'Entre com o login do MLF Sistema (aba Início) para ligar e desligar robôs, ver a agenda e mandar ações sem fechar a Central.' : 'Atualize a extensão deste computador para a 5.96.0 ou mais nova.'}</p></div>`;
      h += `<div class="qa">${[['painel', '▦ Painel no chat'], ['robos', '🤖 Robôs'], ['rotina', '◷ Rotina'], ['resultados', '📈 Resultados']].map(([c, t]) => `<button class="btn s" data-command="${c}">${t}</button>`).join('')}</div>`;
      $('vControle').innerHTML = h; return;
    }
    const rb = d.rb || { it: [] };
    // emergência
    h += `<div class="card"><h3>EMERGÊNCIA</h3><div class="row2"><button class="btn ${rb.mlk ? 'ok' : 'r'}" data-emg="mlk:${rb.mlk ? 'religar' : 'parar'}">${rb.mlk ? '▶ Religar Mercado Livre' : '⏹ Parar Mercado Livre'}</button><button class="btn ${rb.spk ? 'ok' : 'r'}" data-emg="spk:${rb.spk ? '0' : '1'}">${rb.spk ? '▶ Retomar Shopee' : '⛔ Parar Shopee'}</button></div><p class="hint2">Parar ML desliga todas as rotinas do Mercado Livre e pausa as cópias. Parar Shopee é o botão de emergência da Gestão Shopee.</p></div>`;
    // ações rápidas
    const qa = [d.nfe && d.nfe.on ? ['nfe', '🧾 Gerar NF-e'] : null, d.nfe && d.nfe.on ? ['desp', '🚚 Despachar e etiquetar'] : null, ['etq', '🏷 Etiquetas no chat'], ['olist', '🧾 Rodar o Olist'], ['med', '🩺 Rodar o médico']].filter(Boolean);
    h += sec('AÇÕES RÁPIDAS') + `<div class="qa">${qa.map(([k, t]) => `<button class="btn s" data-qa="${k}">${t}</button>`).join('')}<button class="btn s" data-command="painel">▦ Painel no chat</button></div>`;
    // agenda
    const ag = d.ag || [];
    h += sec(`AGENDA DO GERENTE (${ag.length})`) + (ag.length ? ag.map((t) => `<div class="card agrow"><div class="t"><b>${esc(t.h)}</b> · ${esc(t.t)}</div><small>${esc(String(t.q || '').replace(/ às .*$/, ''))} · ${t.a ? 'próxima ' + esc(quando(t.p)) : 'pausada'}${t.u ? ` · última ${t.u.ok ? '✅' : '⚠️'} ${esc(quando(t.u.at))}` : ''}</small>${t.u && t.u.r ? `<div class="m">${esc(t.u.r)}</div>` : ''}<div class="row3"><button class="btn s" data-ag="${esc(t.i)}:rodar">▶ Agora</button><button class="btn s" data-ag="${esc(t.i)}:${t.a ? 'pausar' : 'retomar'}">${t.a ? '⏸ Pausar' : '⏵ Retomar'}</button><button class="btn s" data-ag="${esc(t.i)}:apagar">🗑</button></div></div>`).join('') : vazio('Nenhuma tarefa agendada.'))
      + `<div class="card"><textarea class="f" id="fAg" rows="2" placeholder='Ex.: rode o olist todo dia às 07:00 e às 14:00'></textarea><button class="btn" data-a2="agc" style="width:100%;margin-top:8px">⏰ Agendar</button></div>`;
    // robôs
    const grupos = {};
    for (const a of rb.it || []) (grupos[a.g] = grupos[a.g] || []).push(a);
    h += sec(`ROBÔS (${(rb.it || []).filter((a) => a.o).length} de ${(rb.it || []).length} ligados)`) + Object.entries(grupos).map(([g, l]) => `<div class="card"><h3>${esc(g.toUpperCase())}</h3>${l.map((a) => `<button class="sw ${a.o ? 'on' : ''}" data-au="${esc(a.i)}" data-on="${a.o}"><span>${esc(a.n)}${a.r ? ' <span class="tag w">MEXE NA LOJA</span>' : ''}</span><i></i></button>`).join('')}</div>`).join('');
    // assistente
    h += sec('ASSISTENTE') + `<div class="card"><textarea class="f" id="fCmd" rows="2" maxlength="1000" placeholder="Ex.: como está o atendimento? · pausa o acompanhamento"></textarea><button class="btn" data-a2="cmd" style="width:100%;margin-top:8px">Enviar ao assistente ➤</button><p class="hint2">A resposta chega no Telegram. O que mexe na loja pede o seu "sim" lá.</p></div>`;
    // saúde técnica
    const sd = d.sd || { it: [] };
    h += sec('SAÚDE TÉCNICA') + `<div class="card">${(sd.it || []).length ? sd.it.map((x) => `<p>${x.n === 2 ? '🔴' : '🟡'} ${esc(x.t)}</p>`).join('') : '<p>🟢 Nada parado.</p>'}<div class="kv"><span>Extensão</span><b>${esc(ct.ver || d.ver || '—')}</b></div><div class="kv"><span>Último resumo enviado</span><b>${ha(ct.at)}</b></div></div>`
      + it(reg(() => lista('med'), CX), 'Médico do sistema', '', 'consertos e paradas', '') + it(reg(() => resumoDia(), CX), 'Resumo diário da operação', '', 'vendas, atendimento, Ads e robôs', '');
    // últimas ações
    if ((d.res || []).length) h += sec('ÚLTIMAS AÇÕES PELA CENTRAL') + d.res.slice(0, 8).map((x) => `<div class="card"><p>${x.ok ? '✅' : '⚠️'} <b>${esc(x.t || 'Ação')}</b> · ${esc(quando(x.at))}</p><p style="color:#a7bdce">${esc(x.msg)}</p></div>`).join('');
    $('vControle').innerHTML = h;
  }

  function badge() { const n = fila().filter((x) => x.u <= 1).length; const b = $('resN'); b.textContent = n; b.hidden = !n; }
  function render() {
    REG = [];
    badge();
    if (ABA === 'vInicio') inicio(); else if (ABA === 'vResolver') resolver(); else if (ABA === 'vLojas') lojas(); else controle();
  }
  const ctl = (op, key, s, texto, rot) => sendRaw({ action: 'ctl', op, key: String(key || ''), s: String(s || ''), texto: texto || '' }, rot);

  // ---------- eventos ----------
  let DLINK = null;
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button, [data-command]'); if (!el) return;
    if (el.dataset.tab) { haptic(); mostra(el.dataset.tab); return render(); }
    if (el.dataset.r != null) { const x = REG[+el.dataset.r]; if (!x) return; haptic(); usarConta(x.ci); return x.fn(); }
    if (el.dataset.cx != null) { usarConta(+el.dataset.cx); return render(); }
    if (el.dataset.top) { const k = el.dataset.top, on = !!el.closest('.topico.on'); ABERTO.delete(k); ABERTO.delete('-' + k); ABERTO.add(on ? '-' + k : k); return render(); }
    if (el.dataset.fu != null) { SO_URG = el.dataset.fu === '1'; return render(); }
    if (el.dataset.qa) {
      const k = el.dataset.qa, nome = { nfe: 'Gerar as NF-e pendentes pela Shopee', desp: 'Organizar o envio e gerar as etiquetas dos pedidos com nota', etq: 'Mandar no Telegram as etiquetas novas', olist: 'Rodar o Olist (corrigir NCM das notas pendentes)', med: 'Rodar o médico do sistema' }[k] || k;
      return confirma(`${nome} em ${(contas()[CX] || {}).nome || 'este computador'}?`, () => ctl('qa', k, '', '', nome));
    }
    if (el.dataset.emg) { const [op, s] = el.dataset.emg.split(':'); const t = { 'mlk:parar': 'PARAR todo o Mercado Livre (rotinas e cópias)', 'mlk:religar': 'Religar o Mercado Livre', 'spk:1': 'PARAR a Shopee (botão de emergência)', 'spk:0': 'Retomar a Shopee' }[el.dataset.emg]; return confirma(t + '?', () => ctl(op, '', s, '', t)); }
    if (el.dataset.ag) { const i = el.dataset.ag.lastIndexOf(':'); const id = el.dataset.ag.slice(0, i), a = el.dataset.ag.slice(i + 1); const t = (((contas()[CX] || {}).D || {}).ag || []).find((x) => x.i === id) || {}; const rot = { rodar: 'Rodar agora', pausar: 'Pausar', retomar: 'Retomar', apagar: 'Apagar' }[a] + ': ' + (t.t || '') + ' ' + (t.h || ''); return a === 'pausar' || a === 'retomar' ? ctl('ag', id, a, '', rot) : confirma(rot + '?', () => ctl('ag', id, a, '', rot)); }
    if (el.dataset.au) { const on = el.dataset.on === '1'; const a = ((((contas()[CX] || {}).D || {}).rb || {}).it || []).find((x) => x.i === el.dataset.au) || {}; const rot = `${on ? 'Desligar' : 'Ligar'}: ${a.n || el.dataset.au}`; return on && !a.r ? ctl('au', el.dataset.au, '0', '', rot) : confirma(rot + '?', () => ctl('au', el.dataset.au, on ? '0' : '1', '', rot)); }
    if (el.dataset.a2 === 'refresh') { haptic(); if (MODO === 'fb') { contas().forEach((ct, i) => { if (online(ct)) filaEnviar({ v: 1, action: 'refresh' }, 'Atualizar dados', i); }); return atualizar(); } return sendRaw({ action: 'refresh' }); }
    if (el.dataset.a2 === 'agc') { const t = ($('fAg').value || '').trim(); if (!t) return alert('Escreva o que agendar e o horário. Ex.: rode o olist todo dia às 07:00 e às 14:00'); return confirma(`Agendar em ${(contas()[CX] || {}).nome}:\n"${t}"?`, () => ctl('agc', '', '', t, 'Agendar: ' + t.slice(0, 50))); }
    if (el.dataset.a2 === 'cmd') { const t = ($('fCmd').value || '').trim(); if (t) { send(t); $('fCmd').value = ''; } return; }
    if (el.dataset.command) { haptic(); return send(el.dataset.command); }
    if (el.dataset.go) { haptic(); return lista(el.dataset.go); }
    if (el.dataset.back != null) return voltar();
    if (el.dataset.caso != null) return caso(D.casos[+el.dataset.caso]);
    if (el.dataset.dev != null) return dev(D.dev[+el.dataset.dev]);
    if (el.dataset.vid != null) return video(D.vid[+el.dataset.vid]);
    if (el.dataset.cop != null) return abrirCopia(D.cop[+el.dataset.cop]);
    if (el.dataset.duv != null) return duvida(D.atd.duv[+el.dataset.duv]);
    if (el.dataset.rev != null) return avaliacao(D.atd.rev[+el.dataset.rev]);
    if (el.dataset.cmd != null) { const [t, i] = el.dataset.cmd.split(':'); return comando(t, D[t].cmd[+i]); }
    if (el.dataset.mlp != null) return precoMl(D.pre.mlp);
    if (el.dataset.lot != null) return lote(D.cam.lot[+el.dataset.lot]);
    if (el.dataset.tit != null) return titulo(D.cam.tit[+el.dataset.tit]);
    if (el.dataset.est != null) { const [ci, ti] = el.dataset.est.split(':').map(Number); const c = D.pl.est[ci]; return tarefa(c, c.t[ti]); }
    if (el.dataset.spt != null) return tarefaSp(D.pl.sp[+el.dataset.spt]);
    if (el.dataset.info != null) return;
    if (el.dataset.hst != null) return respostaHist(D.apr.h[+el.dataset.hst]);
    if (el.dataset.apr != null) return aprendido(D.apr.a[+el.dataset.apr]);
    if (el.dataset.a === 'hc' && atual && atual.tipo === 'hst') { const t = ($('fCor').value || '').trim(); if (t.length < 5) return alert('Escreva como ele devia ter respondido.'); haptic(); return sendRaw({ action: 'x', op: 'hc', key: atual.item.k, s: '', texto: t }, 'Corrigir resposta: ' + atual.item.cl); }
    if (el.dataset.a === 'ad' && atual && atual.tipo === 'apr') { haptic(); return confirma('Desfazer este aprendizado? Ele sai do banco do Atendente.', () => sendRaw({ action: 'x', op: 'ad', key: atual.item.k, s: '' }, 'Desfazer aprendizado')); }
    if (el.dataset.df != null) return dataForte(D.cam.df);
    if (['dfa', 'dfc', 'dfe'].includes(el.dataset.a) && atual && atual.tipo === 'df') { haptic(); const x = atual.item; const msg = { dfa: `Ligar o modo data forte? Orçamento +${x.pct}% em ${x.n} campanha(s), até ${money(x.ex)} a mais por dia, até ${quando(x.fim)}.`, dfc: 'Cancelar o plano de data forte?', dfe: 'Encerrar o modo data forte agora e voltar os orçamentos ao normal?' }[el.dataset.a]; return confirma(msg, () => sendRaw({ action: 'x', op: el.dataset.a, key: x.id, s: '' }, { dfa: 'Ligar data forte', dfc: 'Cancelar data forte', dfe: 'Encerrar data forte' }[el.dataset.a])); }
    if (el.dataset.a === 'mlon' || el.dataset.a === 'mloff') { haptic(); return confirma(el.dataset.a === 'mlon' ? 'Ligar as respostas automáticas do Mercado Livre (perguntas, pós-venda e reclamações)? Ele responde sozinho com o banco e as regras do Duoke; nas reclamações nunca devolve dinheiro nem autoriza devolução sozinho.' : 'Desligar as respostas automáticas do Mercado Livre?', () => sendRaw({ action: 'x', op: el.dataset.a, key: '-', s: '' }, el.dataset.a === 'mlon' ? 'Ligar respostas do ML' : 'Desligar respostas do ML')); }
    if ((el.dataset.a === 'mdr' || el.dataset.a === 'mdv') && atual && atual.tipo === 'med') { haptic(); return el.dataset.a === 'mdr' ? confirma('Rodar o médico agora? Ele confere tudo e conserta o que der.', () => sendRaw({ action: 'x', op: 'mdr', key: '-', s: '' }, 'Rodar o médico')) : sendRaw({ action: 'x', op: 'mdv', key: '-', s: '' }, 'Marcar médico como visto'); }
    if (el.dataset.ped != null) return pedido(D.ped.l[+el.dataset.ped]);
    if (el.dataset.a === 'pedet' && atual && atual.tipo === 'ped') { haptic(); return sendRaw({ action: 'x', op: 'et', key: atual.item.sn, s: '' }, 'Etiqueta ' + atual.item.sn); }
    if (el.dataset.a === 'pedtodas' && atual && atual.tipo === 'pedl') { haptic(); const sns = atual.item.map((x) => x.sn); return confirma(`Receber num PDF as etiquetas de ${sns.length} pedido(s) processado(s)?`, () => sendRaw({ action: 'x', op: 'et', key: sns.join(','), s: '' }, `Etiquetas de ${sns.length} pedido(s)`)); }
    if (el.dataset.fb === 'entrar') {
      const box = el.closest('.card') || document; const em = ((box.querySelector('input[type=email]') || {}).value || '').trim(), se = (box.querySelector('input[type=password]') || {}).value || ''; if (!em || !se) return alert('Informe o e-mail e a senha do MLF Sistema.');
      el.disabled = true; el.textContent = 'Entrando…';
      const naCentral = TABS.includes(pilha[pilha.length - 1]);
      return fbLogin(em, se).then(async () => { loginMsg = ''; if (!naCentral) return anuncios(); await carregarFb().catch((er) => { loginMsg = er.message; }); if (!CONTAS.length && DLINK) { MODO = 'link'; D = DLINK; } render(); }, (er) => { if (naCentral) { loginMsg = er.message; render(); } else telaLogin(er.message, em); });
    }
    if (el.dataset.fb === 'sair') return confirma('Sair do MLF Sistema neste celular?', () => { lsS(null); AN.tok = null; CONTAS = []; MODO = 'link'; D = DLINK; CX = 0; if (TABS.includes(pilha[pilha.length - 1])) render(); else telaLogin(); });
    if (el.dataset.anl != null) return abrirLoja(AN.lojas[+el.dataset.anl]);
    if (el.dataset.ani != null) return anuncio(AN.itens[+el.dataset.ani]);
    if (el.dataset.a === 'abrir' && atual && atual.tipo === 'anc') { const u = atual.item.link; return tg && typeof tg.openLink === 'function' ? tg.openLink(u) : window.open(u, '_blank'); }
    if (el.dataset.a && atual) { haptic(); return atual.tipo === 'caso' ? acaoCaso(el.dataset.a) : atual.tipo === 'vid' ? acaoVid(el.dataset.a) : atual.tipo === 'dev' ? acaoDev(el.dataset.a) : acaoX(el.dataset.a); }
  });

  if (tg) {
    tg.ready(); tg.expand();
    try { tg.setHeaderColor('#0b1c2d'); tg.setBackgroundColor('#071522'); } catch (e) { /* opcional */ }
    if (tg.MainButton) tg.MainButton.hide();
    if (tg.BackButton) tg.BackButton.onClick(voltar);
  }
  (async () => {
    await carregarLogin();
    try { DLINK = await lerDados(); } catch (e) { toast('⚠️ ' + e.message, 6000); }
    D = DLINK;
    // contas já vistas neste celular aparecem na hora; o índice confere em seguida
    render();
    if (lsG()) { try { await carregarFb(); if (!CONTAS.length && DLINK) { MODO = 'link'; D = DLINK; } } catch (e) { if (e.message !== 'login') loginMsg = e.message; } render(); }
  })();
  window.__mlfC4 = { estado: () => ({ MODO, CONTAS: CONTAS.map((c) => c.id), CX, LEITURAS, lidoEm, ABA }), atualizar, carregarFb };
})();
