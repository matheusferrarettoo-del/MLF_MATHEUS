// MLF BRASIL · Central Remota (Mini App do Telegram) — Central 5.28: vendas ao vivo (a cada 2 min, com a hora da leitura e aviso quando param) e resultado dos planos de recuperação · 5.27: lista "Para você resolver" no Plano do Gerente (não conta como aprovação) · 5.26: cartão "Resultado dos Ads" em Crescer · 5.25: "Diagnóstico de funcionamento" no Controle (o que falta ensinar e o que isso trava) · 5.24: cartão "Recuperação de vendas" no Início (queda, descontos ativos, encerrar e piso) · 5.18.6: capas das cópias mostram quando o andamento foi atualizado · 5.18.5: subaba própria "Capas reprovadas" nas Aprovações, com "excluir todas as reprovadas sem venda" · 5.18.4: capas das cópias mostram por que ficaram sem conferência · 5.18.3: análise das capas dos anúncios duplicados (Configurações → Ações rápidas) e aprovação da exclusão das reprovadas em Resolver · 5.18.2: devoluções abertas na Shopee que não precisam de você aparecem embaixo da lista (aceitas esperando produto/reembolso, Shopee decidindo, adiadas) · 5.18.1: "O que falta saber dos SKUs" sai da lista assim que você responde (o que ficou em branco continua) · 5.10: status da logística reversa nas devoluções · 5.9: aba Crescer (meta do mês, orçamento de Ads, datas de campanha, concorrência) · 5.8: caixa de Mensagens (o robô não escreve mais no chat) · 5.7: visual novo (cores por subaba, ícones ilustrados, busca) · 5.6: subabas · 5.2: aba Agenda · 5.1: "Faça isso" na devolução (o robô negocia pelo Duoke) · 5.0: visual novo (Início, Resolver com filtros, Lojas) · 4.4: resposta no Telegram de quem tocou (convidado) · 4.3: manual de montagem no caso do ML · 4.2: Resolver por tópicos · 4.1: login do MLF Sistema separado por bot (4.0: extensão 5.96.0+)
// Central 4.0: 4 abas (Início, Resolver, Lojas, Controle) e dados AO VIVO de todas as contas, lidos do Firebase do
// próprio usuário (login do MLF Sistema). Cada extensão grava 1 resumo em usuarios/{uid}/central/{conta} e um índice
// em usuarios/{uid}/central/_idx. A Central lê o índice (1 leitura) e só baixa a conta que mudou; com a tela aberta,
// confere o índice a cada 30 s (e nunca em segundo plano); as vendas de hoje vêm no próprio índice (campo vv). As ações vão para usuarios/{uid}/centralCmd
// (um documento por ação) e a extensão daquela conta executa em até 1 min.
// Sem login: funciona como antes (dados no link do botão, ações pelo Telegram.WebApp.sendData).
// Histórico: 3.8 histórico de respostas · 3.7 data forte · 3.6 casos do ML · 3.5 médico · 3.4 pedidos · 3.3 anúncios.
(function () {
  const tg = window.Telegram && window.Telegram.WebApp;
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => 'R$ ' + (+v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
    const fim = ehFinal(payload) && atual && atual.item ? { tipo: atual.tipo, item: atual.item } : null; // Central 5.10
    if (MODO === 'fb' && CONTAS[CX]) return filaEnviar(payload, rotulo || (payload.command ? '"' + String(payload.command).slice(0, 40) + '"' : (ROT[payload.action] || 'Ação') + (payload.op ? ' · ' + payload.op : '')), CX, fim);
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
  const diaBr = (t = Date.now()) => new Date(t - 3 * 3600e3).toISOString().slice(0, 10);
  // Central 5.28: põe as vendas ao vivo por cima do resumo da conta (o resumo é refeito a cada 10 min)
  function comVivo(d, vv) {
    if (!d || !vv || (d.at || 0) > (vv.at || 0) + 60e3) return d;
    const r = { ...(d.rs || {}) }, mesmo = diaBr(d.at || 0) === vv.d, h = { d: vv.d };
    if (vv.ml && vv.ml.v != null) { r.ml = { v: vv.ml.v, t: vv.ml.t, va: vv.ml.va, ta: vv.ml.ta }; h.mv = vv.ml.v; h.mt = vv.ml.t; } else if (!mesmo) r.ml = null;
    if (vv.sp && vv.sp.o != null) { r.sp = { o: vv.sp.o, r: vv.sp.r, d: vv.d, oa: vv.sp.oa, ra: vv.sp.ra, tr: 1 }; h.so = vv.sp.o; h.sr = vv.sp.r; } else if (!mesmo) r.sp = null;
    if (vv.ads) r.ads = { ...vv.ads, h: 1 }; else if (!mesmo) r.ads = null;
    const l = d.h14 || [], tem = l.some((x) => x.d === vv.d);
    return { ...d, rs: r, h14: tem ? l.map((x) => (x.d === vv.d ? { ...x, ...h } : x)) : Object.keys(h).length > 1 ? [...l, h].slice(-15) : l };
  }
  // números de HOJE de uma conta: de um dia que já passou (computador desligado) não aparecem como se fossem de hoje
  function rsHoje(ct) {
    const r = (ct.D && ct.D.rs) || {}, dia = ct.vv && ct.vv.d ? ct.vv.d : ct.D && ct.D.at ? diaBr(ct.D.at) : '';
    return !dia || dia === diaBr() ? r : { ...r, ml: null, sp: null, ads: null };
  }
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
        nov.push({ id, nome: m.nome || ca.nome, at: m.at || ca.at, rev: m.rev, ver: m.ver || ca.ver, D: comVivo(ca.D, m.vv), vv: m.vv || null, sn: Math.max(m.at || ca.at || 0, (m.vv && m.vv.at) || 0) });
      }
      nov.sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
      const antes = CONTAS[CX] && CONTAS[CX].id;
      CONTAS = nov; MODO = 'fb';
      CX = Math.max(0, CONTAS.findIndex((x) => x.id === antes));
      D = CONTAS[CX] ? CONTAS[CX].D : null;
      conferirResultados();
      aplicarFeitos(); lerFeitosFb().then((mudou) => { if (mudou && TABS.includes(pilha[pilha.length - 1])) render(); }).catch(() => null);
      return true;
    })().finally(() => { lendo = null; });
    return lendo;
  }
  // com a tela aberta e visível: confere o índice a cada 30 s (e logo depois de mandar uma ação)
  let extras = [];
  function agendarLeituras(segs) { extras.forEach(clearTimeout); extras = segs.map((t) => setTimeout(() => { if (document.visibilityState === 'visible') atualizar(); }, t * 1000)); }
  setInterval(() => { document.querySelectorAll('[data-ha]').forEach((e) => { e.textContent = ha(+e.dataset.ha); }); if (MODO === 'fb' && document.visibilityState === 'visible' && Date.now() - lidoEm > 28e3) atualizar(true); }, 10e3);
  document.addEventListener('visibilitychange', () => { if (MODO === 'fb' && document.visibilityState === 'visible' && Date.now() - lidoEm > 10e3) atualizar(true); });
  // Central 5.28: na leitura automática só redesenha quando algo mudou (ou a cada 2 min) e nunca enquanto você digita
  let ASS = '', DESENHO = 0;
  const assinatura = () => JSON.stringify([CONTAS.map((c) => { const v = c.vv, s = (x) => (x ? [x.v, x.t, x.o, x.r, x.er] : 0); return [c.id, c.rev, online(c), v ? [v.d, s(v.ml), s(v.sp)] : 0]; }), pendG().length]);
  const digitando = () => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value); };
  async function atualizar(auto) { try { await carregarFb(); const s = assinatura(); if (auto === true && ((s === ASS && Date.now() - DESENHO < 120e3) || digitando())) { badge(); return; } ASS = s; DESENHO = Date.now(); if (TABS.includes(pilha[pilha.length - 1])) render(); else badge(); } catch (e) { if (e.message !== 'login') toast('⚠️ ' + e.message); } }

  // ---------- fila de ações (Firebase) ----------
  const PK = 'mlfC4pend';
  const pendG = () => { try { return JSON.parse(localStorage.getItem(PK) || '[]'); } catch (e) { return []; } };
  const pendS = (l) => { try { localStorage.setItem(PK, JSON.stringify(l.slice(0, 30))); } catch (e) { /* ok */ } };
  // v4.4: quem está usando o Mini App (responsável ou convidado do robô). A extensão manda a continuação no Telegram
  // (etiquetas, rascunhos, confirmações) para o chat dessa pessoa — só se ela for um chat autorizado do robô.
  const quemTg = () => { try { const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user; return u && u.id ? String(u.id) : ''; } catch (e) { return ''; } };
  async function filaEnviar(payload, rotulo, ci, fim) {
    const ct = CONTAS[ci]; const s = lsG();
    if (!ct || !s) return;
    try {
      const fk = fim ? ct.id + '|' + chaveItem(fim.item) : '';
      const id = await fbAdd(`usuarios/${s.uid}/centralCmd`, { conta: ct.id, p: JSON.stringify(payload).slice(0, 6000), at: Date.now(), t: String(rotulo || '').slice(0, 80), tc: quemTg(), qn: quemNome(), fk });
      pendS([{ id, t: rotulo, at: Date.now(), c: ct.id, n: ct.nome, fk }, ...pendG()]);
      haptic();
      if (fim) { marcarFeito(ci, fim, payload, rotulo, id); toast(`✅ Resolvido · ${ct.nome} faz na loja em até 1 minuto.`); }
      else toast(`📨 Enviado para ${ct.nome}. O computador faz em até 1 minuto.`);
      agendarLeituras([35, 70, 110]);
      render();
    } catch (e) { toast('⚠️ ' + e.message, 6000); }
  }
  // ---------- Central 5.10: pendência resolvida pelo Mini App ----------
  // 1) grava no Firebase (usuarios/{uid}/centralFeito + o próprio comando) · 2) tira da lista na hora · 3) contador e
  // 4) indicadores do painel se recalculam (tudo sai da mesma lista) · 5) guarda quem resolveu e quando.
  // Se o computador avisar que a ação falhou, a pendência volta para a lista.
  const FK = 'mlfC5feitos', FEITO_MAX = 48 * 36e5;
  const feitosG = () => { try { return JSON.parse(localStorage.getItem(FK) || '{}'); } catch (e) { return {}; } };
  const feitosS = (o) => { try { const v = Object.entries(o).filter(([, x]) => Date.now() - (x.at || 0) < FEITO_MAX).sort((a, b) => b[1].at - a[1].at).slice(0, 200); localStorage.setItem(FK, JSON.stringify(Object.fromEntries(v))); } catch (e) { /* ok */ } };
  function ehFinal(p) {
    if (!p || !p.action) return false;
    if (p.action === 'dev') return /^(ac|pa|di|ag|ap|dd|de)$/.test(p.op || '');
    if (p.action === 'caso') return /^(ok|enviar|texto|cancelar)$/.test(p.op || ''); // Central 5.18: "Enviar exatamente" (texto) também tira da lista (volta se o computador avisar que falhou)
    if (p.action === 'vid') return true;
    if (p.action === 'x') return !!p.key && p.key !== '-' && !/^(hc|meta|calp|conc|orca|orcr|mdr|mdv|et)$/.test(p.op || '');
    return false;
  }
  function hashTxt(t) { let h = 2166136261; t = String(t); for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  const chaveItem = (x) => String((x && (x.sn || x.id || x.k || x.c || x.code)) || hashTxt(JSON.stringify(x || {}).slice(0, 400)));
  const tituloItem = (x) => String((x && (x.co ? 'Devolução – ' + x.co : x.cl || x.tx || x.t || x.n || x.q || x.sn || x.id)) || 'Pendência').slice(0, 80);
  function quemNome() {
    try { const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user; if (u && (u.first_name || u.username)) return [u.first_name, u.last_name].filter(Boolean).join(' ') + (u.username ? ' (@' + u.username + ')' : ''); } catch (e) { /* fora do Telegram */ }
    const s = lsG(); return (s && s.email) || 'Central';
  }
  const ACAO_TXT = { ac: 'aceitou o reembolso', pa: 'ofereceu reembolso parcial', di: 'disputou', ag: 'aguardar a devolução', ap: 'aceitou a proposta', dd: 'desistiu da disputa', de: 'deixou para depois', ok: 'marcou como resolvido', enviar: 'enviou a resposta', texto: 'enviou a resposta', cancelar: 'cancelou', vr: 'tentou de novo', vi: 'ignorou' };
  // listas de pendências de uma conta: [objeto, campo] (o item sai do array)
  function listasDe(D) {
    if (!D) return [];
    const L = [[D, 'casos'], [D, 'dev'], [D, 'vid'], [D.atd, 'duv'], [D.atd, 'rev'], [D.pre, 'cmd'], [D.cam, 'cmd'], [D.cam, 'lot'], [D.cam, 'tit'], [D.pl, 'sp'], [D.pl, 'fz'], [D.cc, 'l']];
    for (const c of (D.pl && D.pl.est) || []) L.push([c, 't']);
    return L.filter(([o, k]) => o && Array.isArray(o[k]));
  }
  function aplicarFeitos() {
    const F = feitosG(); if (!Object.keys(F).length) return;
    for (const ct of contas()) {
      for (const [o, k] of listasDe(ct.D)) o[k] = o[k].filter((x) => !F[ct.id + '|' + chaveItem(x)]);
      aplicarFeitosIff(ct, F);
    }
    if (CONTAS[CX]) D = CONTAS[CX].D;
  }
  // 5.18.1: "O que falta saber dos SKUs" — tira na hora o que você respondeu. Respondeu tudo do SKU: ele sai da lista;
  // respondeu só uma parte: ficam só os campos/perguntas que faltam. O contador "N info" acompanha.
  function iffRespondido(reg) {
    let r = reg && reg.iff;
    if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { r = null; } }
    return r && typeof r === 'object' ? { f: Array.isArray(r.f) ? r.f.map(String) : [], q: Array.isArray(r.q) ? r.q.map(String) : [] } : null;
  }
  function aplicarFeitosIff(ct, F) {
    const g = ct && ct.D && ct.D.gr, I = g && g.if;
    if (!I || !Array.isArray(I.l)) return;
    let tirados = 0;
    I.l = I.l.filter((x) => {
      const reg = F[ct.id + '|iff:' + x.s]; if (!reg) return true;
      const r = iffRespondido(reg);
      if (!r) { tirados++; return false; } // registro antigo sem o detalhe: some inteiro
      x.f = (x.f || []).filter(([id]) => !r.f.includes(String(id)));
      x.q = (x.q || []).filter(([id]) => !r.q.includes(String(id)));
      if (x.f.length || x.q.length) return true;
      tirados++; return false;
    });
    I.n = I.l.reduce((n, x) => n + (x.f || []).length + (x.q || []).length, 0);
    if (tirados) I.t = Math.max(I.l.length, (+I.t || 0) - tirados);
  }
  function marcarFeito(ci, fim, payload, rotulo, cmd) {
    const ct = CONTAS[ci] || contas()[ci]; if (!ct) return;
    const k = chaveItem(fim.item);
    const reg = { c: ct.id, n: ct.nome, k, tp: fim.tipo || payload.action, a: ACAO_TXT[payload.op] || String(rotulo || payload.op || ''), t: tituloItem(fim.item), q: quemNome(), qid: quemTg(), at: Date.now(), cmd: cmd || '' };
    if (payload.op === 'iff') { // 5.18.1: guarda o que foi respondido (o resto do SKU continua na lista)
      try { const j = JSON.parse(payload.texto || '{}'); reg.iff = { f: Object.keys(j.c || {}), q: Object.keys(j.q || {}) }; } catch (e) { /* some inteiro */ }
      reg.a = 'respondeu ' + ((reg.iff ? reg.iff.f.length + reg.iff.q.length : 0) || '') + ' informação(ões)';
      reg.t = 'O que falta · ' + String(fim.item.s || '').slice(0, 60);
    }
    const F = feitosG(); F[ct.id + '|' + k] = reg; feitosS(F);
    aplicarFeitos();
    if (pilha[pilha.length - 1] === 'vDet' || pilha[pilha.length - 1] === 'vList') { pilha = [ABA]; mostra(ABA, false); }
    const s = lsG();
    if (s && s.uid && !FEITO_FB_OFF) fbAdd(`usuarios/${s.uid}/centralFeito`, { c: reg.c, n: reg.n, k: reg.k, tp: reg.tp, a: reg.a, t: reg.t, q: reg.q, qid: reg.qid, at: reg.at, cmd: reg.cmd, st: 'resolvido', ...(reg.iff ? { iff: JSON.stringify(reg.iff) } : {}) }).catch((e) => { if (/regras|403/.test(e.message)) FEITO_FB_OFF = true; });
  }
  let FEITO_FB_OFF = false, feitoLidoEm = 0;
  // as resolvidas em outro celular também somem daqui (lê no máximo a cada 5 min)
  async function lerFeitosFb() {
    const s = lsG(); if (!s || !s.uid || FEITO_FB_OFF || Date.now() - feitoLidoEm < 5 * 60e3) return;
    feitoLidoEm = Date.now();
    try {
      const j = await fbGet(`usuarios/${s.uid}/centralFeito`, 'pageSize=40&orderBy=at%20desc'); LEITURAS++;
      const F = feitosG(); let mud = false;
      for (const d of (j && j.documents) || []) { const f = campos(d.fields); if (!f.c || !f.k || Date.now() - (+f.at || 0) > FEITO_MAX) continue; const key = f.c + '|' + f.k; if (!F[key]) { F[key] = f; mud = true; } }
      if (mud) { feitosS(F); aplicarFeitos(); } return mud;
    } catch (e) { if (/regras|403/.test(e.message)) FEITO_FB_OFF = true; }
  }
  function desfazFeito(fk) { const F = feitosG(); if (F[fk]) { delete F[fk]; feitosS(F); return true; } return false; }
  function conferirResultados() {
    const l = pendG(); if (!l.length) return;
    const fica = [];
    for (const p of l) {
      const ct = CONTAS.find((c) => c.id === p.c);
      const r = ct && ct.D && (ct.D.res || []).find((x) => x.id === p.id);
      if (r) { toast(`${r.ok ? '✅' : '⚠️'} ${p.t}: ${r.msg}`, 7000); if (!r.ok && p.fk && desfazFeito(p.fk)) toast(`⚠️ ${p.t} não deu certo (${r.msg}): voltou para a lista.`, 8000); }
      else if (Date.now() - p.at < 30 * 60e3) fica.push(p);
    }
    pendS(fica);
  }

  // ---------- navegação: 4 abas + listas e detalhes ----------
  const TABS = ['vInicio', 'vResolver', 'vRobos', 'vAtend', 'vLojas', 'vCresc', 'vAgenda', 'vErros', 'vControle', 'vMsgs'];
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
      if ((pl.fz || []).length) h += sec(`PARA VOCÊ RESOLVER · SHOPEE${pl.fzN > pl.fz.length ? ` (${pl.fz.length} de ${pl.fzN})` : ''}`) + pl.fz.map((x, i) => it(`data-fz="${i}"`, x.t, x.sc ? x.sc + ' pts' : '', `<span class="tag">VOCÊ FAZ</span>${esc(x.p)}${x.lj ? ' · ' + esc(x.lj) : ''}`, x.r)).join('');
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
      $('lBody').innerHTML = (dev.length ? dev.map((d, i) => { const h = d.pz ? Math.round((d.pz - Date.now()) / 36e5) : null; return `<button class="item" data-dev="${i}"><div class="t"><span>${esc(d.co || d.pe)}</span><span>${money(d.rv)}</span></div><div class="s">${h != null ? `<span class="tag ${h < 48 ? 'r' : ''}">${h <= 0 ? 'VENCIDO' : h < 48 ? 'VENCE EM ' + h + ' H' : 'PRAZO ' + Math.round(h / 24) + ' DIAS'}</span>` : ''}${lgTag(d)}${d.sr ? '<span class="tag w">SEM DEVOLVER</span>' : ''}${d.pp ? '<span class="tag g">PROPOSTA</span>' : ''}pedido ${esc(d.pe)}</div><div class="m">❓ ${esc(d.mo)}${d.tx ? ' — "' + esc(d.tx) + '"' : ''}</div></button>`; }).join('') : `<div class="empty">${D && D.devErr ? '⚠️ ' + esc(D.devErr) : '✅ Nenhuma devolução esperando a sua ação.'}</div>`) + devAndamento();
    }
    mostra('vList');
  }

  // Central 5.18.2: devoluções ABERTAS na Shopee que não precisam de você agora (aceitas esperando produto/reembolso,
  // Shopee decidindo, adiadas por você, em andamento). Só para ver: quando alguma precisar de você, sobe para a lista de cima.
  function devAndamento() {
    const ab = (D && D.devAb) || [], tot = (D && D.devAbT) || ab.length;
    const at = D && D.devAt ? `<div class="m" style="margin:6px 2px">Devoluções lidas na Shopee ${esc(quando(D.devAt))}. Toque em Atualizar para ler de novo.</div>` : '';
    if (!ab.length) return at;
    return at + `<h4 style="margin:14px 2px 6px">⏳ Abertas na Shopee, sem ação sua agora <small style="color:var(--muted)">${tot}${tot > ab.length ? ` (mostrando ${ab.length})` : ''}</small></h4>` + ab.map((d) => `<div class="item" style="cursor:default"><div class="t"><span>${esc(d.co || d.pe)}</span><span>${money(d.rv)}</span></div><div class="s"><span class="tag ${d.ad ? 'w' : ''}">${esc((d.stt || d.st || '').toUpperCase())}</span>${d.sr ? '<span class="tag w">SEM DEVOLVER</span>' : ''}${d.lg ? esc(d.lg[0] + ' ' + d.lg[1]) + ' · ' : ''}pedido ${esc(d.pe)}</div><div class="m">${d.ad ? '🕒' : 'ℹ️'} ${esc(d.pq)}${(d.it || []).length ? ' · ' + esc(d.it.map((x) => x[0] + (x[1] > 1 ? ' ×' + x[1] : '')).join(', ')) : ''}${d.cr ? ' · aberta ' + esc(quando(d.cr)) : ''}</div></div>`).join('');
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
    // Central 5.10: visual novo do caso (cabeçalho com situação, pedido recolhível, conversa em balões, resposta do atendente)
    const mk = mkDe(c);
    const iniciais2 = (t) => String(t || '?').replace(/[^A-Za-zÀ-ú0-9 ]/g, ' ').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';
    const prods = (c.pr || []).map((p) => `<div class="cs-prod"><span class="cs-pi">📦</span><div><b>${esc(p[0] || '(produto)')}</b><small>${[p[1], p[2] ? 'SKU ' + p[2] : '', p[3] ? 'x' + p[3] : '', p[4] ? 'pedido ' + p[4] : ''].filter(Boolean).map(esc).join(' · ')}</small></div></div>`).join('');
    const cv = c.cv || [];
    const balao = (m) => {
      const q = m[0];
      const quem = q === 'c' ? `Cliente · ${esc(c.cl)}` : q === 'l' ? 'Loja' : 'Atendente · Duoke';
      return `<div class="cs-m ${q}">${q !== 'l' ? `<span class="cs-av ${q}">${q === 'c' ? esc(iniciais2(c.cl)) : '🎧'}</span>` : ''}<div class="cs-bb"><div class="cs-mh"><b>${quem}</b><small>${esc(m[1] || '')}${q === 'l' ? ' ✓✓' : ''}</small></div>${esc(m[2])}</div></div>`;
    };
    const conv = cv.length ? cv.map(balao).join('') : c.um ? balao(['c', '', c.um]) : '<p class="hint2">Sem mensagens.</p>';
    const enviada = c.at && c.at[0];
    const at = c.at ? `<div class="cs-resp"><p>${esc(c.at[1])}</p><button class="cs-cp" data-copiar="${esc(c.at[1])}" aria-label="Copiar">⧉</button></div>` : '<p class="hint2">O Atendente ainda não respondeu este cliente.</p>';
    const rasc = c.ra ? `<div class="card cs-card cs-ra"><div class="cs-ch"><span class="cs-ic g">📝</span><h4>Rascunho pronto</h4><span class="tag g">Pronto para enviar</span></div><div class="cs-resp"><p>${esc(c.ra)}</p></div>
      <button class="btn ok" data-a="enviar" style="width:100%;margin-top:8px">✅ Enviar este rascunho ao cliente ${destino(c)}</button>
      <textarea class="f" id="fAjuste" placeholder="O que mudar? Ex.: mais curta, sem prometer prazo" style="margin-top:8px"></textarea>
      <div class="row2"><button class="btn s" data-a="ajuste">✍️ Ajustar com a IA</button><button class="btn s" data-a="cancelar">✖️ Descartar</button></div></div>` : '';
    const lim = mk === 'pergunta' ? 2000 : mk ? 350 : 600;
    $('dBody').innerHTML = `
      <div class="card cs-head">
        <div class="cs-hr"><span class="cs-kind">${mk ? esc(MK[mk] || 'MERCADO LIVRE') : 'CASO · ATENDENTE DUOKE'}</span><span class="cs-sts">${c.ra ? '✍️ Rascunho pronto' : '🕒 Em atendimento'}</span></div>
        <div class="cs-who"><span class="cs-av big">${esc(iniciais2(c.cl))}</span><div><h2>${esc(c.cl)}</h2><small>${esc(c.lj || '')}${c.dt ? ' · Última atividade: ' + esc(c.dt) : ''}</small></div></div>
        ${c.mo ? `<div class="cs-why">⚠️ <span><b>Por que veio para você:</b> ${esc(c.mo)}</span></div>` : ''}
        ${mk && extAntigaMl() ? '<p class="hint2">⚠️ Atualize a extensão MLF BRASIL para a 5.90.1 ou mais nova e toque em "Atualizar dados": a versão que montou esta lista ainda manda a resposta pelo Duoke, não pelo Mercado Livre.</p>' : ''}
      </div>
      <details class="card cs-card" ${prods ? '' : ''}><summary class="cs-ch"><span class="cs-ic b">🛍️</span><h4>Pedido</h4><i class="cs-chev">›</i></summary>${prods || '<p class="hint2" style="margin-top:8px">Nenhum pedido específico no painel do Duoke.</p>'}</details>
      <details class="card cs-card" open><summary class="cs-ch"><span class="cs-ic b">💬</span><h4>Conversa</h4>${cv.length ? `<span class="tag">${cv.length} mensage${cv.length === 1 ? 'm' : 'ns'}</span>` : ''}<i class="cs-chev">›</i></summary><div class="cs-conv">${conv}</div></details>
      <div class="card cs-card"><div class="cs-ch"><span class="cs-ic g">✨</span><h4>Resposta do atendente</h4>${c.at ? `<span class="tag ${enviada ? '' : 'g'}">${enviada ? '✓ Enviada' : '✓ Pronta para enviar'}</span>` : ''}</div>${at}${c.at && !enviada ? '<p class="hint2">O Atendente sugeriu, mas não enviou.</p>' : ''}</div>
      ${rasc}
      <div class="card cs-card"><div class="cs-ch"><h4>Como resolver?</h4></div>
        <div class="cs-in"><textarea class="f" id="fComo" maxlength="1200" rows="2" placeholder="Escreva uma resposta para o cliente ou diga como resolver…"></textarea><button class="cs-send" data-a="texto" aria-label="Enviar exatamente">➤</button></div>
        <p class="hint2">➤ manda o texto exatamente como está ${mk ? 'no Mercado Livre (sem links; até ' + lim.toLocaleString('pt-BR') + ' caracteres)' : 'pelo Duoke (até 600 caracteres)'} · "IA escreve" monta a mensagem com a sua orientação e manda o rascunho no chat para conferir.</p>
        <div class="cs-acts">
          <button class="btn" data-a="como">🤖 IA escreve com isso</button>
          <button class="btn w" data-a="texto">📨 Enviar exatamente</button>
          <button class="btn cs-sug" data-a="sug">💡 Sugerir outra resposta<small>(sem orientação)</small></button>
          <button class="btn cs-ok" data-a="ok">✔️ Já resolvi<small>(tirar da lista)</small></button>
          ${!mk && /^Peças faltando/.test(c.mo || '') ? `<div class="cs-full" style="margin-top:4px"><label class="hint2" style="display:block;margin-bottom:4px">📦 Peça(s) para enviar — vai na observação do Melhor Envio:</label><input class="f" id="fPeca" style="width:100%" value="${esc(String(c.mo || '').replace(/^Peças faltando:\s*/, '').slice(0, 200))}" placeholder="ex.: 2x lateral de 30 cm, 1 parafuso da nuvem"></div><button class="btn s cs-full" data-a="mep">📦 Enviar a peça (Melhor Envio · vai para o carrinho)</button>` : ''}
          ${podeManual(c) ? `<button class="btn ${c.mn ? 'ok' : 's'} cs-full" data-a="manual">📘 Enviar manual de montagem${c.mn ? '' : ' (se houver)'}</button>` : ''}
        </div></div>`;
    mostra('vDet');
  }
  function acaoCaso(a) {
    const c = atual.item, code = c.c;
    if (a === 'sug') return confirma(`Pedir uma sugestão de resposta para ${c.cl}? O rascunho chega no chat.`, () => sendRaw({ action: 'caso', op: 'sug', code }));
    if (a === 'como') { const t = ($('fComo').value || '').trim(); if (!t) return alert('Escreva como devo resolver.'); return confirma(`A IA vai escrever a mensagem com a sua orientação e mandar o RASCUNHO aqui no chat. Lá você toca em "${mkDe(c) ? 'Enviar no Mercado Livre' : 'Enviar ao cliente'}" e o caso sai da lista. Continuar?`, () => sendRaw({ action: 'caso', op: 'como', code, texto: t })); }
    if (a === 'texto') { const t = ($('fComo').value || '').trim(); if (!t) return alert('Escreva a mensagem para o cliente.'); const mk = mkDe(c); const lim = mk === 'pergunta' ? 2000 : mk ? 350 : 600; if (t.length > lim) return alert(`A mensagem tem ${t.length} caracteres. O limite é ${lim}.`); if (mk && /https?:\/\/|www\./i.test(t)) return alert('O Mercado Livre não aceita links nas mensagens (a mensagem seria recusada). Tire o link: explique em poucas palavras ou diga que o vídeo está na página do anúncio.'); if (mk && extAntigaMl()) return alert('Atualize a extensão MLF BRASIL (5.90.1 ou mais nova) e toque em "Atualizar dados": a versão atual ainda mandaria pelo Duoke.'); return confirma(`Enviar EXATAMENTE este texto para ${c.cl} ${destino(c)}?\n\n"${t.slice(0, 300)}${t.length > 300 ? '…' : ''}"`, () => sendRaw({ action: 'caso', op: 'texto', code, texto: t })); }
    if (a === 'ok') { const t = (($('fComo') || {}).value || '').trim(); return confirma(`Marcar o caso de ${c.cl} como resolvido e tirar da lista?${t ? '\n\nO texto escrito em "Como resolver" é guardado como aprendizado do Atendente (sem enviar ao cliente).' : ''}`, () => sendRaw(Object.assign({ action: 'caso', op: 'ok', code }, t ? { texto: t } : {}))); }
    if (a === 'enviar') return confirma(`Enviar o rascunho para ${c.cl} ${destino(c)}?`, () => sendRaw({ action: 'caso', op: 'enviar', code }));
    if (a === 'ajuste') { const t = ($('fAjuste').value || '').trim(); if (!t) return alert('Escreva o que mudar.'); return sendRaw({ action: 'caso', op: 'ajuste', code, texto: t }); }
    if (a === 'cancelar') return confirma('Descartar o rascunho?', () => sendRaw({ action: 'caso', op: 'cancelar', code }));
    if (a === 'mep') { const pc = (($('fPeca') || {}).value || '').trim(); if (!pc) return alert('Escreva qual peça enviar.'); return confirma(`Preparar o envio de "${pc}" para ${c.cl} pelo Melhor Envio?\n\nO sistema lê o endereço e a nota fiscal do pedido, cota o frete e manda as opções no Telegram. O envio escolhido vai para o CARRINHO do Melhor Envio: você paga e imprime lá.`, () => sendRaw({ action: 'caso', op: 'mep', code, texto: pc })); }
    if (a === 'manual') { const t = ($('fComo').value || '').trim(); if (t.length > 350) return alert(`O texto tem ${t.length} caracteres. O limite é 350.`); if (/https?:\/\/|www\./i.test(t)) return alert('O Mercado Livre não aceita links.'); return confirma(`Enviar para ${c.cl} no pós-venda do Mercado Livre o manual de montagem cadastrado para o SKU do pedido?${t ? '\nTexto: "' + t + '"' : '\n(o texto da caixa acima vai junto; vazia = mensagem padrão)'}`, () => sendRaw({ action: 'caso', op: 'manual', code, texto: t })); }
  }

  // ---------- devolução ----------
  // Central 5.10: status da logística reversa da devolução (Shopee)
  function lgTag(x) { const l = x && x.lg; if (!l) return ''; const c = { ok: 'g', ida: '', esp: 'w', ruim: 'r' }[l.n] || ''; const curto = { ok: 'CHEGOU', ida: 'DESPACHADO', ruim: 'PROBLEMA NO ENVIO' }[l.n] || 'AGUARDANDO ENVIO'; return `<span class="tag ${c}" title="${esc(l.s)}">${l.e} ${curto}</span>`; }
  function lgCard(x) {
    const l = x && x.lg; if (!l) return '';
    const quando = (t) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
    return `<div class="card"><h3>🚚 LOGÍSTICA DA DEVOLUÇÃO</h3><p>${l.e} <b>${esc(l.s)}</b>${l.t ? ` <span style="color:#8ea6b8">· ${esc(quando(l.t))}</span>` : ''}</p>${l.tr || l.r ? `<p class="hint2">${l.tr ? esc(l.tr) : ''}${l.tr && l.r ? ' · ' : ''}${l.r ? 'rastreio ' + esc(l.r) : ''}</p>` : ''}${(l.ev || []).map((e) => `<p class="hint2">• ${e[0] ? esc(quando(e[0])) + ' — ' : ''}${esc(e[1])}</p>`).join('')}</div>`;
  }
  const NOME = { ac: '✅ Aceitar o reembolso', pa: '💸 Reembolso parcial', di: '⚖️ Disputar (contestar)', ag: '📦 Aguardar a devolução', ap: '🤝 Aceitar a proposta do comprador', dd: '↩️ Desistir da disputa', de: '⏭️ Deixar para depois' };
  function dev(d) {
    atual = { tipo: 'dev', item: d };
    const h = d.pz ? Math.round((d.pz - Date.now()) / 36e5) : null;
    const prazo = d.pz ? `${new Date(d.pz).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (${h <= 0 ? 'VENCIDO' : h < 48 ? 'em ' + h + ' h' : 'em ' + Math.round(h / 24) + ' dias'})` : '';
    const itens = (d.it || []).map((x) => `<p>• ${esc(x[0])} × ${esc(x[1])}${x[2] ? ' — SKU ' + esc(x[2]) : ''}</p>`).join('') || '<p>—</p>';
    const dk = d.dk ? `<p style="color:#8ea6b8">${esc(d.dk.f)}${d.dk.ca ? ' · há caso aberto no Duoke' : ''}</p>${d.dk.m.map((m) => `<div class="bub c"><small>👤 ${esc(m[0])}</small>${esc(m[1])}</div>`).join('')}${d.dk.rl ? `<div class="bub l"><small>🏪 Última resposta da loja</small>${esc(d.dk.rl)}</div>` : ''}` : '<p>Nenhuma mensagem deste cliente no Atendente Duoke.</p>';
    const btns = (d.ac || []).map((a) => a === 'pa' ? '' : `<button class="btn ${a === 'ac' || a === 'ap' ? 'ok' : a === 'di' || a === 'dd' ? 'w' : 's'}" data-a="${a}">${NOME[a]}</button>`).join('');
    const parcial = (d.ac || []).includes('pa') ? `<div class="card"><h3>REEMBOLSO PARCIAL DIRETO</h3><input class="f" id="fValor" inputmode="decimal" placeholder="Valor em R$ (menor que ${money(d.rv)})"><p class="hint2">Manda a proposta direto pela Shopee, sem conversar com o cliente no Duoke. Ele fica com o produto e pode aceitar ou recusar.</p><button class="btn s" data-a="pa" style="width:100%">💸 Mandar a proposta agora</button></div>` : '';
    // Central 5.1: "Faça isso" — instrução em texto; o robô negocia pelo Duoke e segue conforme a resposta do cliente
    const fx = d.fx;
    const robo = fx ? `<div class="card" style="border-color:rgba(59,130,246,.45)"><h3>🤖 O ROBÔ ESTÁ CUIDANDO</h3><p><b>${esc(fx.e)}</b>${fx.v ? ' · oferta de ' + money(fx.v) : ''}</p>${fx.i ? `<p class="hint2">Sua instrução: "${esc(fx.i)}"</p>` : ''}${fx.r ? `<div class="bub c"><small>👤 Resposta do cliente</small>${esc(fx.r)}</div>` : ''}${(fx.l || []).map((x) => `<p class="hint2">• ${esc(x)}</p>`).join('')}</div>` : '';
    const faca = (d.ac || []).includes('pa') || (d.ac || []).includes('ag') ? `<div class="card"><h3>🤖 FAÇA ISSO</h3><p class="hint2" style="margin-top:0">Escreva o que o robô deve fazer. Ele fala com o cliente pelo <b>Duoke</b> (acha pelo número do pedido), espera a resposta e continua sozinho: aceitou → manda o reembolso parcial pela Shopee; não aceitou → faz o que você disse.</p>
        <textarea class="f" id="fFaca" rows="3" maxlength="600" placeholder='Ex.: Ofereça ao cliente R$ 4,00 de reembolso parcial para compra dos parafusos e, caso não aceite, aguarde a devolução.'></textarea>
        <div class="chips" style="margin:8px 0">${['Ofereça R$ 4,00 para comprar os parafusos; se não aceitar, aguarde a devolução.', 'Ofereça R$ 10,00 para ficar com o produto; se não aceitar, aguarde a devolução.', 'Aguarde a devolução do produto.'].map((x) => `<button class="chip" type="button" data-fx="${esc(x)}">${esc(x.length > 38 ? x.slice(0, 36) + '…' : x)}</button>`).join('')}</div>
        <label class="hint2" style="display:flex;gap:8px;align-items:center;margin:0 0 10px"><input type="checkbox" id="fSempre"> Fazer assim nas próximas devoluções com o mesmo problema</label>
        <button class="btn" data-a="fa" style="width:100%">🤖 Fazer isso</button></div>` : '';
    // Central 5.10: tela nova da devolução (pedido, andamento, o que fazer, motivo, conversa, financeiro, sugestão)
    const dt = (t) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
    const fim = /^(ACCEPTED|REFUND_PAID|CLOSED|CANCELLED|JUDGING_FINISHED)$/.test(d.st || '');
    const passo = fim ? 4 : 2;
    const etapas = [['Solicitação', dt(d.cr)], ['Análise', d.up && d.up > d.cr ? dt(d.up) : ''], ['Aguardando ação', passo === 2 ? (d.up || d.cr ? ha(d.up || d.cr).replace(/^há/, 'Há') : '') : ''], ['Finalização', fim ? dt(d.up) : '']];
    const linha = `<div class="dv-tl">${etapas.map((e, i) => `<div class="dv-st ${i < passo ? 'ok' : i === passo ? 'agora' : ''}"><i>${i < passo ? '✓' : i === passo ? '⏳' : ''}</i><b>${esc(e[0])}</b><small>${esc(e[1] || '')}</small></div>`).join('')}</div>`;
    const it0 = (d.it || [])[0] || [];
    const prod = it0[0] ? `<div class="dv-prod">${it0[3] ? `<img src="${esc(it0[3])}" alt="" loading="lazy">` : '<span class="dv-noimg">📦</span>'}<div><b>${esc(it0[0])}</b>${it0[2] ? `<small>SKU: ${esc(it0[2])}</small>` : ''}<small>Qtd: ${esc(it0[1] || 1)}${(d.it || []).length > 1 ? ` · +${d.it.length - 1} item(ns)` : ''}</small></div></div>` : '';
    const oque = (d.pd || []).length ? d.pd.map((p) => esc(p)).join('<br>') : fim ? 'A devolução já foi concluída na Shopee.' : d.pp ? 'O comprador fez uma proposta e está esperando a sua resposta.' : 'O comprador solicitou a devolução do produto. Analise o motivo, converse se necessário e defina como proceder.';
    const msgs = d.dk && d.dk.m ? d.dk.m : [];
    const bolhas = (l, comLoja) => l.map((m) => `<div class="dv-b c"><span>${esc(m[1])}</span><small>${esc(m[0])}</small></div>`).join('') + (comLoja && d.dk && d.dk.rl ? `<div class="dv-b l"><span>${esc(d.dk.rl)}</span><small>Loja ✓✓</small></div>` : '');
    const conversa = d.dk ? `${msgs.length > 2 ? `<div id="dvConvTudo" hidden>${bolhas(msgs.slice(0, -2), false)}</div>` : ''}${bolhas(msgs.slice(-2), true)}${msgs.length > 2 ? '<button class="dv-link" data-a="conv">💬 Ver conversa completa ›</button>' : ''}<p class="hint2">${esc(d.dk.f)}${d.dk.ca ? ' · há caso aberto no Duoke' : ''}</p>` : '<p class="hint2">Nenhuma mensagem deste cliente no Atendente Duoke.</p>';
    const vp = +d.vp || +d.rv || 0;
    const risco = d.sr ? (+d.rv || 0) + 0 : +d.rv || 0;
    const fin = `<div class="dv-fin"><div><span>Valor do pedido</span><b>${money(vp)}</b></div><div><span>Valor em disputa</span><b class="lar">${money(d.rv)}</b></div><div><span>Risco de prejuízo</span><b class="ver">${money(risco)}</b></div>${d.sr ? `<p class="hint2">O comprador quer o reembolso sem devolver o produto${d.cu != null ? ` · custo do produto perdido: ${money(d.cu)}` : ''}.</p>` : '<p class="hint2">Se aceitar, o produto volta para você.</p>'}</div>`;
    const mo = String(d.mo || '').toLowerCase();
    const parc = Math.max(5, Math.round((+d.rv || 0) * 0.25));
    let sug = /defeito|danific|quebr|falt|peça|peca|incomplet|funcion/.test(mo) ? `O motivo é plausível. Recomendo oferecer um reembolso parcial (ex.: ${money(parc)}) ou aceitar a devolução.`
      : /desist|expectativa|tamanho|cor errada|mudou/.test(mo) ? 'Recomendo aceitar a devolução com o produto voltando: o prejuízo fica só no frete.'
      : /não recebeu|nao recebeu/.test(mo) ? 'Confira o rastreio do envio: se consta entregue, dispute com a prova de entrega.'
      : /errado|diferente/.test(mo) ? 'Compare o anúncio com o que foi enviado. Se o anúncio está certo, ofereça um parcial ou aceite com o produto voltando.'
      : 'Leia a mensagem do comprador e, na dúvida, ofereça um reembolso parcial antes de aceitar.';
    if (d.sr) sug += ` Atenção: ele quer o reembolso sem devolver${d.cu != null ? ` (você perde ${money(d.cu)} de custo)` : ''}.`;
    const tem = (a) => (d.ac || []).includes(a);
    const outros = (d.ac || []).filter((a) => !['ac', 'pa', 'di'].includes(a)).map((a) => `<button class="btn s" data-a="${a}">${NOME[a]}</button>`).join('');
    $('dBody').innerHTML = `
      <div class="dv-top"><div><h2>Devolução</h2><p>Gerencie a solicitação e defina a melhor ação.</p></div><span class="dv-shp">🛍️ Shopee</span></div>
      <div class="card dv-ped"><div class="dv-pl"><small>Pedido</small><b>#${esc(d.pe)} <button class="dv-copy" data-copiar="${esc(d.pe)}" aria-label="Copiar">⧉</button></b><div class="dv-val">${money(d.rv)}</div>${d.co ? `<small>👤 ${esc(d.co)}</small>` : ''}</div>${prod}</div>
      <div class="card"><h3>ANDAMENTO DA DEVOLUÇÃO</h3>${linha}</div>
      ${fim ? '' : `<div class="card dv-alerta"><b>⚠️ O que precisa ser feito?</b><p>${oque}</p>${prazo ? `<p class="hint2">⏰ Prazo para responder: <b>${esc(prazo)}</b></p>` : ''}</div>`}
      ${d.lg ? lgCard(d) : '<div class="card"><h3>🚚 LOGÍSTICA DA DEVOLUÇÃO</h3><p class="hint2">Sem informação de envio. Atualize a extensão MLF BRASIL (6.9.24 ou mais nova) no computador desta loja: ela passa a ler o rastreio da devolução na Shopee.</p></div>'}
      <div class="card"><h3>💬 MOTIVO DA DEVOLUÇÃO</h3><span class="tag">${esc(d.mo || 'Sem motivo')}</span>${d.tx ? `<blockquote class="dv-q">“${esc(d.tx)}”</blockquote>` : ''}${d.sr ? '<p><span class="tag w">SEM DEVOLVER O PRODUTO</span></p>' : ''}${d.pc ? '<p><span class="tag">DEVOLUÇÃO PARCIAL</span></p>' : ''}</div>
      <div class="card"><h3>💬 CONVERSA COM O COMPRADOR</h3>${conversa}</div>
      <div class="card"><h3>🧾 RESUMO FINANCEIRO</h3>${fin}</div>
      <div class="card dv-ia"><h3>✨ ANÁLISE DO GERENTE <span class="tag g">Sugestão</span></h3><p>${esc(sug)}</p></div>
      ${robo}
      <div class="dv-acts">
        ${tem('ac') ? '<button class="btn ok" data-a="ac">✅ Aceitar devolução e reembolso</button>' : ''}
        ${tem('pa') ? `<button class="btn dv-out" data-a="pa-abrir">% Oferecer reembolso parcial</button><div class="card" id="dvParcial" hidden><input class="f" id="fValor" inputmode="decimal" placeholder="Valor em R$ (menor que ${money(d.rv)})"><p class="hint2">Vai direto pela Shopee. O comprador fica com o produto e pode aceitar ou recusar.</p><button class="btn" data-a="pa" style="width:100%">💸 Mandar a proposta</button></div>` : ''}
        ${tem('di') ? '<button class="btn w" data-a="di">⚖️ Disputar / contestar</button>' : ''}
        ${faca ? '<button class="btn dv-out2" data-a="resp">💬 Responder comprador</button>' : ''}
        <div id="dvFaca" ${faca ? 'hidden' : ''}>${faca}</div>
        ${outros ? `<div class="dv-outros">${outros}</div>` : ''}
      </div>`;
    mostra('vDet');
  }
  function acaoDev(a) {
    const d = atual.item, code = d.c;
    if (a === 'pa-abrir') { const el = $('dvParcial'); if (el) { el.hidden = !el.hidden; if (!el.hidden) $('fValor').focus(); } return; }
    if (a === 'resp') { const el = $('dvFaca'); if (el) { el.hidden = false; const t = $('fFaca'); if (t) { t.placeholder = 'Escreva o que o robô deve dizer ou fazer. Ex.: Peça uma foto do problema e ofereça R$ 5,00 de reembolso parcial.'; t.focus(); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } } return; }
    if (a === 'conv') { const el = $('dvConvTudo'); if (el) el.hidden = !el.hidden; return; }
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
    if (a === 'fa') {
      const t = (($('fFaca') || {}).value || '').trim();
      if (t.length < 6) return alert('Escreva o que o robô deve fazer. Ex.: Ofereça R$ 4,00 para comprar os parafusos; se não aceitar, aguarde a devolução.');
      const sempre = !!(($('fSempre') || {}).checked);
      return confirma(`O robô vai seguir esta instrução na devolução ${d.sn} (${d.co || 'cliente'}):\n\n"${t}"${sempre ? '\n\nE vai fazer igual nas próximas com o mesmo problema.' : ''}\n\nO que ele entendeu chega aqui e no Telegram.`, () => sendRaw({ action: 'dev', op: 'fa', code, texto: (sempre ? '[sempre] ' : '') + t }, 'Faça isso: ' + t.slice(0, 40)));
    }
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
  // Central 5.10: proposta completa de título/descrição (o que, como está, como fica, por quê, impacto, ações)
  const TIT_NOME = { titulo: 'Alterar título do anúncio', descricao: 'Alterar descrição do anúncio', ambos: 'Alterar título e descrição' };
  function titulo(x) {
    const o = x.o || (x.para ? (x.ds ? 'ambos' : 'titulo') : 'descricao');
    const im = x.imp || {};
    const u = (im.vd || 0) >= 20 ? ['Urgente', 'r'] : (im.vd || 0) >= 10 ? ['Para ação', 'w'] : ['Pode esperar', ''];
    const chips = [(o === 'titulo' || o === 'ambos') && '🏷️ Título', (o === 'descricao' || o === 'ambos') && '📝 Descrição', (x.kw || []).length && '🔎 Palavras-chave'].filter(Boolean).map((c) => `<span class="pp-chip">${c}</span>`).join('');
    const nt = x.nt || x.para || '';
    const desc = (t, id) => t ? `<details class="pp-desc"${id ? ` id="${id}"` : ''}><summary>Ver descrição completa</summary><p>${esc(t)}</p></details>` : '';
    det('tit', x, `
      <div class="card pp-head"><div class="pp-ht"><span class="pp-ic">✏️</span><div><h2>${esc(TIT_NOME[o])}</h2><small>Shopee${x.lj ? ' · ' + esc(x.lj) : ''}${x.pid ? ' · ID ' + esc(x.pid) : ''}${x.sku ? ' · SKU ' + esc(x.sku) : ''}</small></div><span class="tag ${u[1]}">${u[0]}</span></div>
        <div class="pp-prod">${x.img ? `<img src="${esc(x.img)}" alt="" loading="lazy">` : '<span class="dv-noimg">🛍️</span>'}<div><b>${esc(x.de)}</b>${x.preco ? `<small>${money(x.preco)}</small>` : ''}</div></div></div>
      <div class="card"><h3>1 · O QUE ALTERAR</h3><div class="pp-chips">${chips}</div></div>
      <div class="card"><h3>2 · COMO ESTÁ ATUALMENTE</h3>${o !== 'descricao' ? `<p class="pp-lb">Título atual</p><div class="pp-box old">${esc(x.de)}</div>` : ''}${o !== 'titulo' ? `<p class="pp-lb">Descrição atual</p>${x.dd ? desc(x.dd) : '<div class="pp-box old">(sem descrição lida)</div>'}` : ''}</div>
      <div class="card pp-novo"><h3>3 · COMO FICARÁ</h3>
        ${o !== 'descricao' ? `<p class="pp-lb">✅ Título proposto</p><div class="pp-box new" id="ppT">${esc(nt)}</div><textarea class="f" id="ppTe" maxlength="120" rows="3" hidden>${esc(nt)}</textarea>` : ''}
        ${o !== 'titulo' ? `<p class="pp-lb">✅ Descrição proposta</p>${x.nd ? desc(x.nd, 'ppD') : '<p class="hint2">A descrição nova inteira está no computador (aba Títulos).</p>'}<textarea class="f" id="ppDe" rows="8" hidden>${esc(x.nd || '')}</textarea>` : ''}
        ${(x.kw || []).length ? `<p class="pp-lb">🔎 Palavras de busca novas</p><div class="pp-chips">${x.kw.map((k) => `<span class="pp-kw">${esc(k)}</span>`).join('')}</div>` : ''}
        ${x.ok ? '' : `<p class="hint2">⚠️ O texto proposto tem problema${(x.prob || []).length ? ': ' + esc(x.prob.join('; ')) : ''}. Edite antes de aplicar.</p>`}</div>
      <div class="card"><h3>4 · POR QUE ALTERAR</h3>${(x.mot || []).length ? `<ul class="pp-ok">${x.mot.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : '<p class="hint2">Proposta gerada pela rodada de títulos com IA (SEO do título e da descrição).</p>'}</div>
      <div class="card pp-imp"><h3>5 · IMPACTO ESTIMADO</h3><div class="pp-kpis"><div><b>+${im.cl || 0}%</b><small>cliques</small></div><div><b>+${im.cv || 0}%</b><small>conversão</small></div><div class="g"><b>+${im.vd || 0}%</b><small>vendas</small></div>${im.rs ? `<div class="g"><b>${money0(im.rs)}</b><small>receita a mais/mês</small></div>` : ''}</div>
        <p class="hint2">Estimativa pela regra do sistema (palavras de busca novas, tamanho do título, descrição e desempenho), sobre ${im.uv || 0} visita(s) e ${im.ped || 0} venda(s) nos últimos 30 dias. Confira o resultado real em 7 a 14 dias.</p></div>
      <div class="card"><h3>6 · AÇÕES</h3><div class="pp-acts">
        <button class="btn ok" data-a="ta" ${x.ok ? '' : 'disabled'}>✅ Aplicar alteração</button>
        <button class="btn dv-out" data-a="te">✏️ Editar proposta</button>
        <button class="btn dv-out2" data-a="tv">↗️ Ver anúncio</button>
        <button class="btn dv-out2" data-a="tr">🙈 Ignorar</button>
        <button class="btn ok pp-full" data-a="tx" id="ppSalvar" hidden>💾 Aplicar com as minhas edições</button>
      </div><p class="hint2">A alteração aprovada é aplicada na próxima rodada de títulos (respeita a proteção de anúncio que já vendeu).</p></div>`);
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
      <div class="acts">${x.fz ? `<p class="hint2">🖥️ Só você resolve. No computador: <b>${esc(x.tl)}</b>.</p><button class="btn ok" data-a="pf">✅ Já resolvi</button>` : x.b ? '' : '<button class="btn ok" data-a="pa">✅ Aprovar estratégia</button>'}<button class="btn s" data-a="pr">✖️ ${x.fz ? 'Dispensar' : 'Rejeitar'}</button></div>`);
  }
  // Central 5.11: resumo do impacto mostrado ANTES de confirmar uma aprovação
  const imp = (l) => { const x = l.filter(Boolean); return x.length ? '\n\n📊 RESUMO DO IMPACTO\n' + x.map((t) => '• ' + t).join('\n') : ''; };
  function impMlp(x) {
    const it = x.it || []; const dif = it.reduce((t, y) => t + ((+y.para || 0) - (+y.de || 0)), 0);
    const pcs = it.filter((y) => +y.de > 0).map((y) => (y.para - y.de) / y.de * 100); const md = pcs.length ? pcs.reduce((a, b) => a + b, 0) / pcs.length : null;
    return imp([`${x.n} anúncio(s) do Mercado Livre com preço novo`, md != null ? `variação média ${md >= 0 ? '+' : ''}${md.toFixed(1).replace('.', ',')}% (${it.length} conferidos)` : '', it.length ? `soma das diferenças por unidade: ${dif >= 0 ? '+' : ''}${money(dif)}` : '', 'líquido sempre igual ou maior que a Entrada do SKU; o frete não muda']);
  }
  function adnDet(x, ci) {
    det('adn', { ...x, ci }, `<div class="card"><h3>NOVO ANÚNCIO · SHOPEE ADS</h3><div class="big" style="font-size:16px">${esc(x.n)}</div><p>${ADN_V[x.v] || esc(x.v)} · ${x.q} venda(s) em 30 dias · preço ${brl2(x.p)} · lucro ${brl2(x.l)}/un</p></div>
      <div class="card"><h3>IMPACTO</h3><div class="kv"><span>Orçamento</span><b>${brl2(x.o)}/dia</b></div><div class="kv"><span>Gasto máximo em 30 dias</span><b>${brl2(x.o * 30)}</b></div><div class="kv"><span>Meta de ROAS</span><b>${nf1(x.r)} (equilíbrio ${nf1(x.e)})</b></div>${x.m ? `<p class="hint2">${esc(x.m)}</p>` : ''}</div>
      <div class="acts"><button class="btn ok" data-ci="${ci}" data-adn="ok:${esc(x.i)}">✅ Criar anúncio</button><button class="btn s" data-ci="${ci}" data-adn="nao:${esc(x.i)}">✖️ Recusar</button></div>`);
  }
  function orcDet(o, ci) {
    det('orc', { ...o, ci }, `<div class="card"><h3>ORÇAMENTO DE ADS · SHOPEE</h3><div class="big">${o.mud} campanha(s) a mudar</div><p>Calculado ${ha(o.at)}.</p></div>
      <div class="card"><h3>IMPACTO</h3><div class="kv"><span>Distribuído entre as campanhas</span><b>${money0(o.aloc)}/dia</b></div><div class="kv"><span>Limite de hoje</span><b>${money0(o.lim)}/dia</b></div><div class="kv"><span>Gasto no período</span><b>${money0(o.gasto)} de ${money0(o.max)}</b></div><div class="kv"><span>Saldo</span><b>${money0(o.saldo)}</b></div>
      ${o.grp ? [['v', '🏆 Vencedores'], ['c', '🌱 Crescimento'], ['t', '🧪 Testes'], ['f', '⚠️ Sem retorno (sugestão: pausar)'], ['z', '🧟 SKU Zumbi (pausar ao aplicar)']].filter(([k]) => o.grp[k]).map(([k, n]) => `<div class="kv"><span>${n}</span><b>${o.grp[k][0]}${k === 'f' || k === 'z' ? '' : ' · ' + money0(o.grp[k][1]) + '/dia'}</b></div>`).join('') : ''}</div>
      <div class="acts"><button class="btn ok" data-a="oa">📊 Aplicar orçamentos</button><button class="btn s" data-a="or">↻ Recalcular</button></div>`);
  }
  function nfeDet(d, ci, n) {
    const l = ((d.ped || {}).l || []).filter((x) => x.st === 'p' && !x.nf);
    det('nfe', { ci, n }, `<div class="card"><h3>OPERAÇÃO FISCAL · SHOPEE</h3><div class="big">${n} NF-e a gerar</div><p>A Shopee emite as notas dos pedidos esperando envio${d.nfe.dp ? ' e depois o sistema organiza o envio e as etiquetas' : ''}.</p>${d.nfe.u ? `<p class="hint2">Última vez: ${esc(quando(d.nfe.u.at))} · ${d.nfe.u.ok ? '✅' : '⚠️'} ${esc(d.nfe.u.m || '')}</p>` : ''}</div>
      <div class="card"><h3>PEDIDOS</h3>${l.slice(0, 15).map((x) => `<div class="kv"><span>${esc(x.sn)}<br><small style="color:var(--muted)">${esc(x.nm || '')}</small></span><b>${money(x.v)}</b></div>`).join('')}${l.length > 15 ? `<p class="hint2">… e mais ${l.length - 15}.</p>` : ''}</div>
      <div class="acts"><button class="btn ok" data-a="nfa">🧾 Gerar as NF-e</button></div>`);
  }
  // Central 5.14: violações com correção esperando aprovação e produto padronizado (SSP) para aprovar
  const VIO_NOME = { categoria: 'Categoria', titulo: 'Título', descricao: 'Descrição', ficha: 'Ficha técnica', imagem: 'Fotos', preco: 'Preço', duplicado: 'Anúncio duplicado', proibido: 'Produto proibido', outro: 'Outro' };
  function violDet(x, ci) {
    const pz = x.pz ? (x.pz - Date.now()) / 864e5 : null;
    const nAuto = x.f.filter((f) => f[4]).length;
    det('vio', { ...x, ci }, `<div class="card"><h3>VIOLAÇÃO · SHOPEE</h3><div class="big" style="font-size:16px">${esc(x.n)}</div><p>${x.f.length} correção(ões) esperando você${pz != null ? ` · ${pz <= 0 ? '<b style="color:var(--red)">prazo vencido</b>' : 'prazo em ' + Math.ceil(pz) + ' dia(s)'}` : ''}${x.lj ? ' · ' + esc(x.lj) : ''}</p></div>
      <div class="card"><h3>O QUE A SHOPEE APONTOU E O QUE O ROBÔ FAZ</h3>${x.f.map(([, k, ac, rs, au]) => `<div class="kv" style="align-items:flex-start"><span><b>${esc(VIO_NOME[k] || k)}</b>${au ? ' <span class="tag g">automático</span>' : ' <span class="tag w">manual</span>'}<br><small style="color:var(--muted)">${esc(rs || '—')}</small>${ac ? `<br><small>→ ${esc(ac)}</small>` : ''}</span></div>`).join('')}
      ${nAuto < x.f.length ? '<p class="hint2">As marcadas como "manual" o robô não consegue corrigir sozinho: ao aprovar, elas ficam na lista do computador para você resolver.</p>' : ''}</div>
      <div class="acts"><button class="btn ok" data-a="vla">✅ Aprovar correção</button><button class="btn s" data-a="vlr">✖️ Recusar</button></div>
      <div class="acts"><button class="btn s" data-a="vlt">✅ Aprovar todas as automáticas da conta</button></div>`);
  }
  // Central 5.18.3: capa da cópia × capa do original
  function ccDet(x, ci) {
    const img = (u, t) => u ? `<div style="flex:1;min-width:0;text-align:center"><img src="${esc(u)}" alt="${esc(t)}" style="width:100%;aspect-ratio:1;object-fit:contain;background:#fff;border-radius:10px"><small>${esc(t)}</small></div>` : '';
    det('cc', { ...x, ci }, `<div class="card"><h3>${x.d === 'reprovado' ? 'CAPA REPROVADA' : 'CAPA EM DÚVIDA'} · ${x.lj === 'ml' ? 'MERCADO LIVRE' : 'SHOPEE'}</h3><div class="big" style="font-size:16px">${esc(x.t)}</div><p>Anúncio ${esc(x.id)}${x.lk ? ` · <a href="${esc(x.lk)}" target="_blank" rel="noopener">abrir</a>` : ''}</p></div>
      <div class="card"><div style="display:flex;gap:10px">${img(x.co, 'Capa da cópia')}${img(x.or, 'Capa do original')}</div></div>
      <div class="card"><h3>POR QUE</h3><p>${esc(x.m)}${x.cf != null ? ` <small>(certeza ${x.cf}%)</small>` : ''}</p>${x.v ? `<p><b style="color:var(--bad,#d33)">⚠️ Este anúncio já tem ${x.v} venda(s).</b> Excluir apaga o anúncio com o histórico e as avaliações dele.</p>` : ''}<p class="hint2">Excluir não dá para desfazer. "Manter" tira da lista sem mexer no anúncio.</p></div>
      <div class="acts"><button class="btn r" data-a="ccx">🗑️ Excluir anúncio</button><button class="btn s" data-a="ccm">Manter</button></div>`);
  }
  function sspDet(x, ci) {
    det('ssp', { ...x, ci }, `<div class="card"><h3>PRODUTO PADRONIZADO · SHOPEE</h3><div class="big" style="font-size:16px">${esc(x.t)}</div><p>Ligar o anúncio ao produto padronizado do catálogo da Shopee ajuda o algoritmo a identificar o item (busca e recomendações).${x.lj ? ' · ' + esc(x.lj) : ''}</p></div>
      <div class="card"><h3>SUGESTÃO</h3>${x.m.map(([, vn, cn, mo]) => `<div class="kv" style="align-items:flex-start"><span>${vn ? `<b>${esc(vn)}</b> → ` : ''}${esc(cn)}<br><small style="color:var(--muted)">Por que não vinculou sozinho: ${esc(mo || '—')}</small></span></div>`).join('')}<p class="hint2">Confira se é exatamente o mesmo produto (quantidade, tamanho, cor). Dá para desfazer depois no computador.</p></div>
      <div class="acts"><button class="btn ok" data-a="sspa">🧩 Vincular</button><button class="btn s" data-a="sspr">✖️ Não é o mesmo produto</button></div>`);
  }
  // Central 5.17: ciclo parte 2 — preço, cupom e frete com aprovação
  const PP_NOME = { preco: '💲 Baixar preço', cupom: '🎟️ Cupom do produto', frete: '🚚 Cupom para o frete' };
  function ppDet(x, ci) {
    const h = Math.max(0, Math.round((x.ex - Date.now()) / 36e5));
    det('pp', { ...x, ci }, `<div class="card"><h3>${esc(PP_NOME[x.tp] || x.tp)} · SHOPEE</h3><div class="big" style="font-size:16px">${esc(x.n)}</div><p><b>${esc(x.r)}</b>${x.lj ? ' · ' + esc(x.lj) : ''}</p><p class="hint2">Vence em ${h} h sem resposta.</p></div>
      <div class="card"><h3>POR QUE</h3><p>${esc(x.q)}</p>${x.dg ? `<p class="hint2">${esc(x.dg)}</p>` : ''}</div>
      ${x.l && x.l.length ? `<div class="card"><h3>PREÇO POR VARIAÇÃO</h3>${x.l.map(([n, de, para, liq]) => `<div class="kv"><span>${esc(n || 'anúncio')}${liq != null ? `<br><small style="color:var(--muted)">líquido com o preço novo: ${money(liq)}</small>` : ''}</span><b>${money(de)} → ${money(para)}</b></div>`).join('')}</div>` : ''}
      ${x.tr ? `<div class="card"><h3>🎯 PREÇO DE TRAÇÃO (FOCO NO SKU)</h3>${x.ab ? '<p><b style="color:var(--bad,#d33)">⚠️ Abaixo da regra de entrada.</b> Você aceita ganhar menos (ou perder) por venda para ganhar posição.</p>' : ''}${(x.nv || []).map(([r, p, l, ab]) => `<div class="kv"><span>${esc(r)}${ab ? ' ⚠️' : ''}</span><b>${money(p)}${l != null ? ` · ${l >= 0 ? 'sobra ' + money(l) : 'prejuízo ' + money(-l)}/venda` : ''}</b></div>`).join('')}<p class="hint2">A proposta é o nível do meio. Volta sozinho ao preço anterior quando o foco terminar.</p></div>` : ''}
      <div class="card"><h3>REGRAS</h3><p class="hint2">${x.tr ? 'Preço de tração: liberado abaixo da regra de entrada só com a sua aprovação (nunca menos de 60% do preço atual). Volta ao preço anterior no fim do foco.' : x.tp === 'preco' ? 'Passou pela trava de margem (confere de novo na hora de aplicar). Em 14 dias o sistema mede: se as vendas não melhorarem de forma clara, o preço volta sozinho ao anterior.' : 'Cupom só deste produto, aparece na página dele, termina sozinho em 7 dias. Passou pela trava de margem com o desconto cheio.'}</p></div>
      <div class="acts"><button class="btn ok" data-a="ppa">✅ Aprovar</button><button class="btn s" data-a="ppr">✖️ Recusar</button></div>`);
  }
  function iffDet(x, ci) {
    det('iff', { ...x, ci, k: 'iff:' + x.s }, `<div class="card"><h3>O QUE FALTA SABER · ${esc(x.s)}</h3>${x.a ? `<p>${esc(x.a)}</p>` : ''}<p class="hint2">Preencha o que souber (pode deixar em branco). Medidas com a unidade: 20 cm, 450 g. Vai para a ficha técnica do SKU e os robôs usam na próxima rodada.</p></div>
      ${x.f.length ? `<div class="card"><h3>FICHA TÉCNICA</h3>${x.f.map(([id, lb, pq]) => `<label style="display:block;margin:8px 0"><b>${esc(lb)}</b><br><small style="color:var(--muted)">${esc(pq)}</small><input class="f" data-ifc="${esc(id)}" ${id === 'montagem' ? 'placeholder="Sim ou Não"' : ''} style="width:100%;margin-top:4px"></label>`).join('')}</div>` : ''}
      ${x.q.length ? `<div class="card"><h3>PERGUNTAS DOS CLIENTES</h3>${x.q.map(([id, t]) => `<label style="display:block;margin:8px 0"><b>${esc(t)}</b><textarea class="f" rows="2" data-ifq="${esc(id)}" style="width:100%;margin-top:4px" placeholder="Resposta (vai para as fichas do Atendente)"></textarea></label>`).join('')}</div>` : ''}
      <div class="acts"><button class="btn ok" data-a="iffs">💾 Gravar</button></div>`);
  }
  function acaoX(a) {
    const { tipo, item: x } = atual;
    const txt = () => (($('fResp') || {}).value || '').trim();
    if (tipo === 'duv' && a === 'dr') { const t = txt(); if (t.length < 2) return alert('Escreva a resposta.'); return x2('dr', x.id, '', t); }
    if (tipo === 'rev') { if (a === 'ra') { const t = txt(); if (!t) return alert('A resposta está vazia.'); return confirma('Aprovar esta resposta da avaliação? Ela é publicada na próxima rodada.', () => x2('ra', x.k, x.s, t)); } return confirma('Descartar esta resposta?', () => x2('rd', x.k, x.s)); }
    if (tipo === 'adn') return; // botões data-adn
    if (tipo === 'vio') { usarConta(x.ci); const ks = x.f.map((f) => f[0]).join(','); if (a === 'vlt') return confirma('Aprovar TODAS as correções automáticas de violação (categoria, título, descrição) pendentes nesta conta?', () => sendRaw({ action: 'x', op: 'vlt', key: '-', s: x.s }, 'Aprovar todas as violações')); return a === 'vla' ? confirma('Aprovar a correção desta violação?' + imp([`${x.f.length} correção(ões) em "${x.n}"`, 'o robô aplica nas próximas rodadas e avisa os erros no Telegram']), () => x2('vla', ks, x.s)) : confirma('Recusar a correção desta violação? Ela sai da lista.', () => x2('vlr', ks, x.s)); }
    if (tipo === 'iff') { usarConta(x.ci); const c = {}, q = {}; document.querySelectorAll('[data-ifc]').forEach((i) => { const v = i.value.trim(); if (v) c[i.dataset.ifc] = v; }); document.querySelectorAll('[data-ifq]').forEach((i) => { const v = i.value.trim(); if (v) q[i.dataset.ifq] = v; }); if (!Object.keys(c).length && !Object.keys(q).length) return alert('Preencha pelo menos uma informação.'); const t = JSON.stringify({ c, q }); if (t.length > 1450) return alert('Respostas grandes demais: encurte as respostas das perguntas.'); return x2('iff', x.s, '', t); }
    if (tipo === 'pp') { usarConta(x.ci); return a === 'ppa' ? confirma(`Aplicar agora: ${PP_NOME[x.tp] || x.tp} em "${x.n}"?` + imp([x.r, x.tr ? (x.ab ? 'ABAIXO da regra de entrada · ' : '') + 'volta ao preço anterior no fim do foco' : x.tp === 'preco' ? 'se não melhorar as vendas em 14 dias, o preço volta sozinho' : 'cupom só deste produto, termina em 7 dias']), () => x2('ppa', x.id, x.s)) : confirma('Recusar? Esse anúncio fica 14 dias sem proposta desse tipo.', () => x2('ppr', x.id, x.s)); }
    if (tipo === 'cc') { usarConta(x.ci); return a === 'ccx' ? confirma(`Excluir o anúncio "${x.t}" (${x.lj === 'ml' ? 'Mercado Livre' : 'Shopee'})?` + imp([x.m, x.v ? `ATENÇÃO: já tem ${x.v} venda(s)` : 'sem vendas', 'não dá para desfazer']), () => x2('ccx', x.k, x.s)) : x2('ccm', x.k, x.s); }
    if (tipo === 'ssp') { usarConta(x.ci); return a === 'sspa' ? confirma(`Vincular "${x.t}" ao produto padronizado sugerido?`, () => x2('sspa', x.id, x.s)) : confirma('Recusar a sugestão? Ela volta a ser analisada só daqui a 30 dias.', () => x2('sspr', x.id, x.s)); }
    if (tipo === 'orc') { usarConta(x.ci); return a === 'oa' ? confirma(`Aplicar os orçamentos propostos na Shopee Ads?` + imp([`${x.mud} campanha(s) com orçamento novo`, `total distribuído: ${money0(x.aloc)}/dia (limite de hoje ${money0(x.lim)}/dia)`, x.grp && x.grp.f[0] ? `${x.grp.f[0]} campanha(s) sem retorno com sugestão de pausa` : '', `saldo de Ads: ${money0(x.saldo)}`]), () => sendRaw({ action: 'x', op: 'orca', key: '-', s: '' }, 'Aplicar orçamentos de Ads')) : sendRaw({ action: 'x', op: 'orcr', key: '-', s: '' }, 'Recalcular orçamento de Ads'); }
    if (tipo === 'nfe') { usarConta(x.ci); return confirma(`Gerar as NF-e pela Shopee?` + imp([`${x.n} pedido(s) recebem nota fiscal emitida pela Shopee`, 'não dá para desfazer uma nota emitida (cancelamento é pela Shopee)']), () => ctl('qa', 'nfe', '', '', 'Gerar as NF-e pendentes pela Shopee')); }
    if (tipo === 'cmd') return a === 'ca' ? confirma(`Aprovar e executar o comando "${x.tx}"? Isso mexe na loja agora (dá para desfazer em Gerente → Comandos).` + imp([x.it ? `${x.it} anúncio(s) mudam` : '', x.ob ? 'objetivo: ' + x.ob : '', ...String(x.d || '').split('\n').filter(Boolean).slice(0, 4)]), () => x2('ca', x.id)) : confirma('Cancelar este comando?', () => x2('cc', x.id));
    if (tipo === 'mlp') return confirma(`Aplicar ${x.n} ajuste(s) de preço no Mercado Livre agora?` + impMlp(x), () => x2('mp', 'ml'));
    if (tipo === 'lot') return a === 'la' ? confirma(`Aprovar o lote de ${x.n} anúncio(s) novo(s)? Ele entra na fila de duplicação.` + imp([`${x.n} anúncio(s) novo(s) no ${x.lj === 'ml' ? 'Mercado Livre' : 'Shopee'}`, x.j ? `criados na janela das ${x.j}h` : '', 'os originais continuam no ar']), () => x2('la', x.id, x.c)) : confirma('Recusar este lote?', () => x2('lr', x.id, x.c));
    if (tipo === 'tit') {
      if (a === 'te') { for (const [v, e] of [['ppT', 'ppTe'], ['ppD', 'ppDe']]) { if ($(e)) $(e).hidden = false; if ($(v)) $(v).hidden = true; } const b = $('ppSalvar'); if (b) b.hidden = false; ($('ppTe') || $('ppDe')).focus(); return; }
      if (a === 'tv') { const u = x.link || ''; if (!u) return alert('Link do anúncio indisponível.'); return tg && typeof tg.openLink === 'function' ? tg.openLink(u) : window.open(u, '_blank'); }
      if (a === 'tx') {
        const t = (($('ppTe') || {}).value || '').trim(), d = (($('ppDe') || {}).value || '').trim();
        if ($('ppTe') && t.length < 20) return alert('O título ficou curto demais.');
        const ed = {}; if ($('ppTe') && t !== (x.nt || x.para || '')) ed.t = t; if ($('ppDe') && d && d !== (x.nd || '')) ed.d = d;
        return confirma('Aplicar a proposta com as suas edições?', () => x2('ta', x.k, x.s, Object.keys(ed).length ? JSON.stringify(ed) : ''));
      }
      return a === 'ta' ? confirma('Aplicar a alteração proposta neste anúncio?' + imp([x.imp && x.imp.vd ? `vendas estimadas +${x.imp.vd}% (cliques +${x.imp.cl || 0}%, conversão +${x.imp.cv || 0}%)` : '', x.imp && x.imp.rs ? `receita a mais ≈ ${money0(x.imp.rs)}/mês` : '', (x.kw || []).length ? `${x.kw.length} palavra(s) de busca nova(s)` : '', 'estimativa: confira o resultado real em 7 a 14 dias']), () => x2('ta', x.k, x.s)) : confirma('Ignorar esta proposta? Ela sai da lista.', () => x2('tr', x.k, x.s));
    }
    if (tipo === 'est') return a === 'ee' ? confirma(`Executar "${x.t.t}" agora?` + imp([x.t.q ? `${x.t.q} anúncio(s) envolvidos` : '', x.t.er ? 'quem faz: ' + x.t.er : '', x.t.r ? 'por quê: ' + String(x.t.r).slice(0, 160) : '']), () => x2('ee', x.t.k, x.c.id)) : confirma('Deixar esta tarefa de lado por 7 dias?', () => x2('ei', x.t.k, x.c.id));
    if (tipo === 'spt') return a === 'pa' ? confirma(`Aprovar a estratégia "${x.t}"?` + imp([x.sc ? `pontuação ${x.sc}` : '', x.r ? String(x.r).slice(0, 200) : '']), () => x2('pa', x.k, x.s)) : a === 'pf' ? confirma('Marcar como resolvida? Ela só volta se o problema piorar.', () => x2('pf', x.k, x.s)) : confirma(x.fz ? 'Dispensar esta tarefa?' : 'Rejeitar esta estratégia?', () => x2('pr', x.k, x.s));
  }
  // ---------- 9. resumo diário ----------
  function resumoDia() {
    const r = D && D.rs;
    const pct = (a, b) => (b > 0 ? `<span class="${a >= b ? 'up' : 'dn'}">${a >= b ? '+' : ''}${Math.round((a / b - 1) * 100)}%</span>` : '');
    const sem = (p, nome) => (p ? `<div class="kv"><span>${nome} · 7 dias</span><b>${money(p.r)} ${pct(p.r, p.ra)}</b></div><div class="kv"><span>pedidos 7 dias</span><b>${p.o} ${pct(p.o, p.oa)}</b></div>` : '');
    atual = null;
    if (!r) { $('dBody').innerHTML = D && !(D.v >= 2) ? velha() : vazio('Sem leitura do resumo agora. Toque em Atualizar dados.'); return mostra('vDet'); }
    const pend = { atd: ((D.casos || []).length + ((D.atd || {}).duv || []).length + ((D.atd || {}).revN || 0)), pre: ((D.pre || {}).cmd || []).length + ((D.pre || {}).mlp ? 1 : 0), cam: ((D.cam || {}).cmd || []).length + ((D.cam || {}).lot || []).length + ((D.cam || {}).titN || 0) + ((D.cam || {}).vio || []).length + ((D.cam || {}).ssp || []).length + ((D.cam || {}).pp || []).length, pl: pendPlano() };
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
  // com vendas ao vivo o computador dá sinal a cada 6 min; de madrugada, a cada 30
  const online = (ct) => { const v = ct.vv && ct.vv.at, h = new Date(Date.now() - 3 * 3600e3).getUTCHours(); return Date.now() - (ct.sn || ct.at || 0) < (h < 7 ? 75 : v ? 20 : ONLINE_MIN) * 60e3; };
  const verNum2 = (v) => String(v || '0').split('.').map(Number).reduce((t, x, i) => t + (x || 0) * [1e6, 1e3, 1][i], 0);
  const novaExt = (ct) => verNum2(ct.ver || (ct.D && ct.D.ver)) >= verNum2('5.96.0') && !!(ct.D && ct.D.rb);

  // ---------- Central 5.0: ícones (traço, mesma família) ----------
  const SV = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
  const IC = {
    cart: SV('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/>'),
    box: SV('<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
    target: SV('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
    alert: SV('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
    clip: SV('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h4"/>'),
    undo: SV('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    chart: SV('<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>'),
    tagi: SV('<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/>'),
    mega: SV('<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>'),
    print: SV('<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'),
    doc: SV('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>'),
    gear: SV('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>'),
    cal: SV('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    spark: SV('<path d="M12 3 9.5 9.5 3 12l6.5 2.5L12 21l2.5-6.5L21 12l-6.5-2.5z"/>'),
    check: SV('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
    filter: SV('<path d="M3 5h18M6 12h12M10 19h4"/>'),
    chat: SV('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    scale: SV('<path d="M12 3v18M5 21h14M3 7h18M6 7l-3 7a3 3 0 0 0 6 0zM18 7l-3 7a3 3 0 0 0 6 0z"/>'),
    star: SV('<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>'),
    dollar: SV('<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>'),
    compass: SV('<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6z"/>'),
    pulse: SV('<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>'),
    bell: SV('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
    chev: '›',
  };

  // ---------- fila única por urgência ----------
  // u: 0 urgente · 1 para ação · 2 pode esperar · mk: 'sp' Shopee, 'ml' Mercado Livre, '' sistema/geral
  function fila() {
    const out = [];
    contas().forEach((ct, ci) => {
      const d = ct.D || {};
      let tp = 'atd';
      const add = (u, tit, dir, sub, msg, fn, prazo, x) => out.push({ u, tit, dir, sub, msg, fn, ci, prazo: prazo || 0, nome: ct.nome, tp, mk: (x && x.mk) || '', venc: !!(x && x.venc) });
      for (const c of d.casos || []) { const m = mkDe(c); tp = m === 'reclamacao' ? 'rec' : 'atd'; add(m === 'reclamacao' ? 0 : 1, c.cl, c.dt, `${tagMk(c)}${c.ra ? '<span class="tag g">Rascunho pronto</span>' : ''}${c.hj ? '<span class="tag w">Hoje</span>' : ''}${esc(c.lj)}`, c.mo, () => caso(c), 0, { mk: m ? 'ml' : '' }); }
      tp = 'dev';
      for (const x of d.dev || []) { const h = x.pz ? (x.pz - Date.now()) / 36e5 : 999; add(h < 48 ? 0 : 1, 'Devolução – ' + (x.co || x.pe), money(x.rv), `${x.pz ? `<span class="tag ${h < 48 ? 'r' : ''}">${h <= 0 ? 'Vencida' : h < 48 ? 'Vence em ' + Math.round(h) + ' h' : 'Prazo ' + Math.round(h / 24) + ' dias'}</span>` : ''}${lgTag(x)}`, x.mo, () => dev(x), x.pz, { mk: 'sp', venc: h <= 0 }); }
      const a = d.atd || {};
      tp = 'atd';
      for (const x of a.duv || []) add(1, 'Dúvida do atendente', x.n > 1 ? x.n + ' conversas' : '', `${x.lj ? esc(x.lj) : ''}`, x.q, () => duvida(x));
      tp = 'ava';
      for (const x of a.rev || []) add(2, 'Resposta de avaliação ' + '★'.repeat(x.e || 0), '', `${x.st === 'revisar' ? '<span class="tag w">Revisar</span>' : '<span class="tag g">Pronta</span>'}${esc(x.lj || '')}`, x.c ? '"' + x.c + '"' : x.p, () => avaliacao(x));
      for (const t of ['pre', 'cam']) for (const x of (d[t] || {}).cmd || []) { tp = t; add(1, 'Comando: "' + x.tx + '"', quando(x.at), `<span class="tag w">Aprovar</span>${x.it ? x.it + ' anúncio(s)' : ''}`, x.d, () => comando(t, x)); }
      tp = 'pre';
      if (d.pre && d.pre.mlp) add(1, `${d.pre.mlp.n} ajuste(s) de preço no ML`, quando(d.pre.mlp.at), '<span class="tag w">Aprovar</span>', '', () => precoMl(d.pre.mlp), 0, { mk: 'ml' });
      const cm = d.cam || {};
      tp = 'cam';
      if (cm.df && cm.df.st === 'p') add(1, `Modo data forte: Ads +${cm.df.pct}%`, '', '<span class="tag w">Aprovar</span>Shopee Ads', '', () => dataForte(cm.df), 0, { mk: 'sp' });
      tp = 'pub';
      for (const x of cm.lot || []) add(1, `Lote de ${x.n} anúncio(s) novo(s)`, '', '<span class="tag w">Aprovar</span>', (x.it || []).slice(0, 3).join(' · '), () => lote(x), 0, { mk: x.lj === 'ml' ? 'ml' : 'sp' });
      for (const x of cm.tit || []) { const im = x.imp || {}; add(im.vd >= 20 ? 0 : im.vd >= 10 ? 1 : 2, TIT_NOME[x.o] || 'Título/descrição novos', im.vd ? '📈 +' + im.vd + '% vendas' : quando(x.at), `${(x.kw || []).length ? '<span class="tag g">+' + x.kw.length + ' palavra(s)</span>' : ''}${x.ok ? '' : '<span class="tag w">Revisar</span>'}`, x.de, () => titulo(x), 0, { mk: 'sp' }); }
      // Central 5.14: violações e produto padronizado esperando aprovação
      for (const x of cm.vio || []) { const h = x.pz ? (x.pz - Date.now()) / 36e5 : 999; add(h < 72 ? 0 : 1, 'Violação: ' + x.n, x.f.length + ' correção(ões)', `<span class="tag ${h < 72 ? 'r' : 'w'}">${h <= 0 ? 'Prazo vencido' : h < 999 ? 'Prazo ' + Math.max(1, Math.ceil(h / 24)) + ' dia(s)' : 'Aprovar'}</span>${[...new Set(x.f.map((f) => VIO_NOME[f[1]] || f[1]))].join(', ')}`, x.f[0] ? x.f[0][3] : '', () => violDet(x, ci), 0, { mk: 'sp', venc: h <= 0 }); }
      for (const x of cm.pp || []) add(1, (PP_NOME[x.tp] || x.tp) + ': ' + x.n, x.r, '<span class="tag w">Aprovar</span>Shopee', x.q, () => ppDet(x, ci), 0, { mk: 'sp' });
      // Central 5.18.3: capas reprovadas das cópias → aprovar a exclusão (5.18.5: subaba própria "Capas reprovadas")
      tp = 'cap';
      for (const x of ((d.cc || {}).l || [])) add(x.d === 'reprovado' ? 1 : 2, (x.d === 'reprovado' ? 'Capa errada: ' : 'Capa em dúvida: ') + x.t, x.v ? x.v + ' venda(s)' : '', `<span class="tag ${x.d === 'reprovado' ? 'r' : 'w'}">${x.d === 'reprovado' ? 'Excluir?' : 'Conferir'}</span>`, x.m, () => ccDet(x, ci), 0, { mk: x.lj === 'ml' ? 'ml' : 'sp' });
      tp = 'cam';
      for (const x of cm.ssp || []) add(2, 'Produto padronizado: ' + x.t, '', '<span class="tag w">Aprovar</span>Shopee', x.m[0] ? '→ ' + x.m[0][2] : '', () => sspDet(x, ci), 0, { mk: 'sp' });
      // Central 5.11: Ads novos, orçamento de Ads e NF-e também entram na Central de aprovações
      tp = 'cam';
      for (const x of (d.adn || []).filter((y) => y.s === 'pendente' || y.s === 'erro')) add(1, 'Novo anúncio no Shopee Ads: ' + x.n, brl2(x.o) + '/dia', `<span class="tag w">Aprovar</span>${ADN_V[x.v] || ''}`, x.m || '', () => adnDet(x, ci), 0, { mk: 'sp' });
      const go = (d.gr || {}).orc;
      tp = 'orc';
      if (go && go.modo === 'p' && go.mud) add(1, `Orçamento de Ads: ${go.mud} campanha(s) a mudar`, money0(go.aloc) + '/dia', '<span class="tag w">Aprovar</span>Shopee Ads', `Limite de hoje ${money0(go.lim)}/dia · gasto ${money0(go.gasto)} de ${money0(go.max)}`, () => orcDet(go, ci), 0, { mk: 'sp' });
      tp = 'fis';
      if (d.nfe && d.nfe.on && d.ped && (d.ped.l || []).some((x) => x.st === 'p' && !x.nf)) { const n = (d.ped.l || []).filter((x) => x.st === 'p' && !x.nf).length; add(1, `Gerar NF-e de ${n} pedido(s)`, '', '<span class="tag w">Fiscal</span>Shopee', 'Emissão das notas pela Shopee', () => nfeDet(d, ci, n), 0, { mk: 'sp' }); }
      const pl = d.pl || {};
      tp = 'pl';
      for (const c of pl.est || []) for (const t of (c.t || []).filter((y) => y.m === 'aprovar' && !(y.u && Date.now() - y.u.at < RECENTE))) add(1, `${t.o}. ${t.t}`, t.p, `<span class="tag w">Plano do gerente</span>${esc(c.nm)}`, t.r, () => tarefa(c, t));
      for (const x of pl.sp || []) if (!x.b) add(2, 'Estratégia: ' + x.t, x.sc ? x.sc + ' pts' : '', '<span class="tag">Plano Shopee</span>', x.r, () => tarefaSp(x), 0, { mk: 'sp' });
      const md = d.med;
      tp = 'sis';
      if (md && (md.pr || []).length) add(md.pr.some((p) => p.n) ? 0 : 1, `${md.pr.length} parada(s) no sistema`, '', '<span class="tag r">Médico</span>', md.pr.map((p) => p.t).join(' · '), () => lista('med'));
      const pd = d.ped; const nEt = pd ? (pd.l || []).filter((x) => x.st === 'p' && !x.et).length : 0;
      tp = 'ped';
      if (nEt) add(1, `${nEt} etiqueta(s) por imprimir`, '', '', `${pd.total} pedido(s) esperando envio`, () => lista('ped'), 0, { mk: 'sp' });
      tp = 'sis';
      if ((d.vid || []).length) add(2, `${d.vid.length} vídeo(s) com erro`, '', '', '', () => lista('vid'), 0, { mk: 'sp' });
      tp = 'av';
      for (const t of (d.nt || []).filter((x) => x.l <= 1)) add(t.l, t.lj, '', '<span class="tag">Aviso</span>', t.t, null);
    });
    return out.sort((a, b) => a.u - b.u || (a.prazo && b.prazo ? a.prazo - b.prazo : a.prazo ? -1 : b.prazo ? 1 : 0));
  }

  // ---------- Início ----------
  function loginCard(msg, compacto) {
    const s = lsG();
    if (compacto && !msg) return `<details class="card login"><summary><span><b>Ver todas as contas ao vivo</b><small>Entre com o login do MLF Sistema</small></span><i>›</i></summary><div class="lgbody">${loginCard('', false).replace(/^<div class="card">|<\/div>$/g, '')}</div></details>`;
    return `<div class="card"><h3>VER TODAS AS CONTAS AO VIVO</h3><p>Entre com o login do <b>MLF Sistema</b>: a Central passa a mostrar todas as suas contas (todos os computadores), sempre atualizada, e as ações vão direto para o computador certo, sem fechar esta tela.</p>
      <input class="f" id="fbEmail" type="email" autocomplete="username" placeholder="e-mail" value="${esc((s || {}).email || '')}" style="margin:8px 0 6px">
      <input class="f" id="fbSenha" type="password" autocomplete="current-password" placeholder="senha" style="margin:0 0 8px">
      ${msg ? `<p>⚠️ ${esc(msg)}</p>` : ''}<button class="btn" data-fb="entrar" style="width:100%">Entrar</button><p class="hint2">A senha não fica guardada: só a chave de acesso, neste celular.</p></div>`;
  }
  let loginMsg = '';
  // histórico por dia somando as contas: { 'AAAA-MM-DD': { ml, sp, mv, so } }
  function porDia(cs) {
    const dias = {};
    for (const ct of cs) for (const h of (ct.D && ct.D.h14) || []) { const x = dias[h.d] || (dias[h.d] = { ml: 0, sp: 0, mv: 0, so: 0 }); x.ml += +h.mt || 0; x.sp += +h.sr || 0; x.mv += +h.mv || 0; x.so += +h.so || 0; }
    return dias;
  }
  const varPct = (a, b) => (b > 0 ? Math.round((a / b - 1) * 1000) / 10 : null);
  const varTxt = (p, rot) => (p == null ? '' : `<span class="${p >= 0 ? 'up' : 'dn'}">${p >= 0 ? '▲ +' : '▼ '}${String(p).replace('.', ',')}%</span>${rot ? ` <span>${rot}</span>` : ''}`);
  function grafico(cs) {
    const dias = porDia(cs);
    const ks = Object.keys(dias).sort();
    const ult = ks.slice(-7);
    if (ult.length < 2) return `<p class="hint2">O gráfico dos 7 dias vai enchendo conforme os dias passam (a extensão guarda 1 ponto por dia).</p>`;
    const tot = (l) => l.reduce((t, k) => t + dias[k].ml + dias[k].sp, 0);
    const t7 = tot(ult), ant = ks.slice(-14, -7), tA = ant.length >= 3 ? tot(ant) : 0;
    const mx = Math.max(1, ...ult.map((k) => dias[k].ml + dias[k].sp));
    const W = 320, H = 150, base = H - 20, bw = W / ult.length, hoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
    const grid = [0.25, 0.5, 0.75, 1].map((f) => `<line x1="0" x2="${W}" y1="${base - f * (base - 8)}" y2="${base - f * (base - 8)}" stroke="rgba(148,178,214,.10)"/>`).join('');
    const bars = ult.map((k, i) => {
      const x = dias[k]; const hs = (x.sp / mx) * (base - 8), hm = (x.ml / mx) * (base - 8); const X = i * bw + bw * 0.22, w = bw * 0.56;
      const parcial = k === hoje;
      return `<rect x="${X}" y="${base - hs}" width="${w}" height="${Math.max(0, hs)}" rx="3" fill="#ee4d2d" ${parcial ? 'opacity=".55"' : ''}/><rect x="${X}" y="${base - hs - hm}" width="${w}" height="${Math.max(0, hm)}" rx="3" fill="#facc15" ${parcial ? 'opacity=".55"' : ''}/><text x="${X + w / 2}" y="${H - 4}" text-anchor="middle" font-size="9.5" fill="#94a8bf">${k.slice(8)}/${k.slice(5, 7)}</text>`;
    }).join('');
    return `<div class="fat"><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Faturamento dos últimos 7 dias">${grid}${bars}</svg>
      <div class="tot"><div><small>Total (7 dias)</small><b>${money0(t7)}</b>${varTxt(tA ? varPct(t7, tA) : null, 'vs 7 dias antes')}</div><div><small>Média por dia</small><b>${money0(t7 / ult.length)}</b></div></div></div>`;
  }
  const nomeUsuario = () => { try { const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user; return u ? String(u.first_name || '').trim() : ''; } catch (e) { return ''; } };
  function iniciais() {
    try { const u = tg && tg.initDataUnsafe && tg.initDataUnsafe.user; if (u && u.first_name) return ((u.first_name || '')[0] + ((u.last_name || '')[0] || (u.first_name || '')[1] || '')).toUpperCase(); } catch (e) { /* sem Telegram */ }
    const s = lsG(); const e = s && s.email ? s.email.replace(/@.*/, '') : '';
    return e ? e.slice(0, 2).toUpperCase() : 'MLF';
  }
  function inicio() {
    const cs = contas();
    const nm = nomeUsuario();
    const agora = new Date();
    let h = `<div class="pg pgrow"><div><h1>Olá${nm ? ', ' + esc(nm) : ''} 👋</h1><p>Aqui está o resumo da sua operação hoje.</p></div><span class="datechip">${IC.cal} ${esc(agora.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ de /g, ' ').replace('.', ''))}, ${esc(agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</span></div>`;
    if (MODO !== 'fb' && !cs.length) h += loginCard(loginMsg);
    const quem = () => { const s0 = lsG(); return MODO === 'fb' && s0 ? `<p class="hint2">Conectado como ${esc(s0.email || '')} · <button class="textbtn" data-fb="sair">sair</button></p>` : ''; };
    if (!cs.length) { $('vInicio').innerHTML = h + vazio(MODO === 'fb' ? 'Nenhuma conta mandou dados ainda. Atualize a extensão MLF BRASIL para a 5.96.0 em cada computador: em até 10 minutos as contas aparecem aqui.' : 'Sem dados: entre com o login acima ou abra pelo botão "🖥️ Abrir Central MLF" do robô.') + quem(); return; }
    // números de hoje (todas as contas)
    let mv = 0, mt = 0, so = 0, sr = 0, ac = 0, ag = 0, spd = '', vA = 0, pA = 0, temA = false, adsH = false;
    const hojeK = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    for (const ct of cs) {
      const r = rsHoje(ct);
      if (r.ml) { mv += +r.ml.v || 0; mt += +r.ml.t || 0; if (r.ml.ta != null) { vA += +r.ml.ta || 0; pA += +r.ml.va || 0; } }
      // Central 5.12: só soma a Shopee se o número for de HOJE (extensão antiga mandava o último dia fechado = ontem)
      if (r.sp && (r.sp.d ? r.sp.d === hojeK : r.sp.tr)) { so += +r.sp.o || 0; sr += +r.sp.r || 0; spd = spd || r.sp.d; if (r.sp.ra != null) { vA += +r.sp.ra || 0; pA += +r.sp.oa || 0; temA = true; } }
      if (r.ads && r.ads.h) { ac += +r.ads.c || 0; ag += +r.ads.g || 0; adsH = true; }
    }
    const dias = porDia(cs), ks = Object.keys(dias).sort(), dOnt = ks.length >= 2 ? dias[ks[ks.length - 2]] : null;
    const vendas = mt + sr, pedidos = mv + so;
    // Central 5.11: PAINEL EXECUTIVO
    const tudo = fila(), apr = tudo.filter((x) => daTela(x.tp, GRUPOS_AP)), atd = tudo.filter((x) => daTela(x.tp, GRUPOS_AT));
    let fatM = 0, lucM = 0, temLuc = false, parcialLuc = false, metaM = 0, pend = 0, etq = 0, mesNm = '';
    for (const ct of cs) { const m = ((ct.D || {}).gr || {}).meta; if (m && m.fat != null) { fatM += +m.fat || 0; metaM += +m.mf || 0; mesNm = mesNm || m.nm || ''; if (m.luc != null && m.fat > 0) { lucM += m.mg != null ? m.mg * m.fat : +m.luc || 0; temLuc = true; if (m.lc === false) parcialLuc = true; } } const pd = (ct.D || {}).ped; if (pd) { pend += +pd.total || 0; etq += (pd.l || []).filter((x) => x.st === 'p' && !x.et).length; } }
    const marg = temLuc && fatM > 0 ? lucM / fatM : null; // margem depois dos Ads, do mês (Shopee)
    const lucro = marg != null ? vendas * marg - 0 : null;
    const alertas = [];
    for (const x of tudo.filter((y) => y.u === 0)) alertas.push([x.venc ? '⏰' : '🔴', x.tit + (x.nome && cs.length > 1 ? ' · ' + x.nome : ''), x.fn ? reg(x.fn, x.ci) : '']);
    cs.forEach((ct, ci) => { const sd = (ct.D || {}).sd || {}; for (const y of (sd.it || []).filter((z) => z.n >= 2)) alertas.push(['🛑', y.t, reg(() => { usarConta(ci); mostra('vRobos'); render(); }, ci)]); if (MODO === 'fb' && !online(ct)) alertas.push(['📴', `${ct.nome}: sem sinal ${ha(ct.sn || ct.at)}`, '']); });
    const ern = errosDe().filter((e) => !e.l).length; if (ern) alertas.push(['⚠️', `${ern} erro(s) não lido(s) dos robôs`, 'data-tab="vErros"']);
    cs.forEach((ct, ci) => { const k = (ct.D || {}).ck, f = k && k.p != null ? k.c.falha : 0; if (f) alertas.push(['🩺', `${f} parte(s) do sistema sem funcionar${cs.length > 1 ? ' · ' + ct.nome : ''}`, reg(() => { usarConta(ci); mostra('vControle'); render(); }, ci)]); }); // Central 5.25
    h += cs.map((ct) => vivoLinha(ct, cs.length > 1)).join('') + `<div class="kpis ex">
      <div class="kpi g"><div class="ic">${IC.cart}</div><small>Vendas do dia</small><b>${money0(vendas)}</b>${temA ? varTxt(varPct(vendas, vA), 'vs ontem até agora') : dOnt ? varTxt(varPct(vendas, dOnt.ml + dOnt.sp), 'vs ontem') : `<span>🟡 ML ${money0(mt)} · 🟠 Shopee ${money0(sr)}</span>`}</div>
      <div class="kpi b"><div class="ic">${IC.box}</div><small>Pedidos recebidos</small><b>${pedidos}</b>${temA ? varTxt(varPct(pedidos, pA), 'vs ontem até agora') : dOnt ? varTxt(varPct(pedidos, dOnt.mv + dOnt.so), 'vs ontem') : `<span>ML ${mv} · Shopee ${so}${spd ? ' (' + spd.slice(8) + '/' + spd.slice(5, 7) + ')' : ''}</span>`}</div>
      <button class="kpi t" data-tab="vCresc"><div class="ic">${IC.chart}</div><small>Faturamento${mesNm ? ' de ' + esc(mesNm) : ' do mês'}</small><b>${fatM ? money0(fatM) : '—'}</b><span>${metaM ? Math.round(fatM / metaM * 100) + '% da meta de ' + money0(metaM) : 'Shopee · defina a meta em Crescer'}</span><i class="go">${IC.chev}</i></button>
      <div class="kpi g"><div class="ic">${IC.dollar}</div><small>Lucro estimado (hoje)</small><b>${lucro != null ? money0(lucro) : '—'}</b><span>${marg != null ? `margem do mês depois dos Ads: ${Math.round(marg * 100)}%${parcialLuc ? ' (estimada)' : ''}` : 'sem lucro do mês ainda (Crescer → meta)'}</span></div>
      <div class="kpi r"><div class="ic">${IC.target}</div><small>Investimento em Ads (hoje)</small><b>${ac ? money0(ac) : '—'}</b><span>${ac ? `ROAS ${(ag / ac).toFixed(1).replace('.', ',')} · ${money0(ag)} em vendas` : adsH ? 'nenhum gasto hoje ainda' : 'atualize a extensão (6.9.24) para ver o Ads de hoje'}</span></div>
      <button class="kpi b" ${pend ? reg(() => lista('ped'), CX) : 'data-info="1"'}><div class="ic">${IC.print}</div><small>Pedidos pendentes</small><b>${pend}</b><span>${pend ? `Shopee esperando envio · ${etq} etiqueta(s) por imprimir` : 'nenhum pedido esperando envio'}</span>${pend ? `<i class="go">${IC.chev}</i>` : ''}</button></div>`;
    h += `<div class="card alertas"><div class="cardhead"><h4>🚨 Alertas importantes${alertas.length ? ` (${alertas.length})` : ''}</h4></div>${alertas.length ? alertas.slice(0, 8).map(([e, t, at]) => `<button class="alrow" ${at || 'data-info="1"'}><span>${e}</span><b>${esc(t)}</b>${at ? `<i>${IC.chev}</i>` : ''}</button>`).join('') + (alertas.length > 8 ? `<small>… e mais ${alertas.length - 8}</small>` : '') : '<p>🟢 Nada urgente agora.</p>'}</div>`;
    h += recCard(cs); // Central 5.24
    h += `<div class="ex2"><button class="need" data-tab="vResolver"><span class="n">✅</span><span><b>${apr.length} aprovação(ões)</b><small>preços, campanhas, orçamentos, publicações, fiscal</small></span><b>${IC.chev}</b></button><button class="need" data-tab="vAtend"><span class="n">🎧</span><span><b>${atd.length} atendimento(s)</b><small>${atd.filter((x) => x.tp === 'dev' || x.tp === 'rec').length} devolução(ões)/reclamação(ões)</small></span><b>${IC.chev}</b></button></div>`;
    h += `<div class="card"><div class="cardhead wrap"><h4>Faturamento (últimos 7 dias)</h4><div class="lg"><span><i style="background:#ee4d2d"></i>Shopee</span><span><i style="background:#facc15"></i>Mercado Livre</span></div></div>${grafico(cs)}</div>`;
    const atalhos = [['vResolver', IC.clip, 'Aprovações', 'data-tab="vResolver"'], ['dev', IC.undo, 'Ver devoluções', 'data-atalho="dev"'], ['rob', IC.pulse, 'Robôs', 'data-tab="vRobos"'], ['loj', IC.chart, 'Por loja', 'data-tab="vLojas"'],
      MODO === 'fb' ? ['etq', IC.print, 'Etiquetas no chat', 'data-qa="etq"'] : ['painel', IC.mega, 'Painel no chat', 'data-command="painel"']];
    h += `<h3 class="tt2">Ações rápidas</h3><div class="atalhos">${atalhos.map(([, ic, t, at]) => `<button class="atalho" ${at}><i>${ic}</i>${esc(t)}</button>`).join('')}</div>`;
    // v6.6.0 (Central 5.4): novos anúncios sugeridos no Shopee Ads
    h += msgsCard(); // Central 5.8: caixa de mensagens (o que antes ia para o chat)
    h += cs.map((ct) => metaResumo(((ct.D || {}).gr || {}).meta)).join(''); // Central 5.9: meta do mês
    h += metaCard(cs); // Central 5.5: meta de anúncios
    h += adnCard(cs);
    // computadores (semáforo)
    const niv = cs.map((ct) => (MODO === 'fb' && !online(ct) ? 2 : ((ct.D && ct.D.sd) || { n: 0 }).n));
    const g = Math.max(0, ...niv);
    const COR = ['#22c55e', '#f59e0b', '#ef4444'], TIT = ['Sistema funcionando', 'Sistema pede atenção', 'Sistema parado em algum computador'];
    h += `<div class="card sem"><div class="semtop"><i style="background:${COR[g]}"></i><div><b>${TIT[g]}</b><small>${cs.length} computador(es) · toque para ver robôs e saúde</small></div></div>`
      + cs.map((ct, ci) => { const sd = (ct.D && ct.D.sd) || { n: 0, it: [] }; const off = MODO === 'fb' && !online(ct); const n = off ? 2 : sd.n; return `<button class="semrow" ${reg(() => { usarConta(ci); mostra('vControle'); render(); }, ci)}><i style="background:${COR[n]}"></i><span><b>${esc(ct.nome)}</b><small>${off ? 'sem sinal ' + ha(ct.sn || ct.at) + ': computador desligado ou Chrome fechado' : (sd.it || []).slice(0, 2).map((x) => x.t).join(' · ') || 'tudo certo'} · ${ha(ct.at)}</small></span><b>${IC.chev}</b></button>`; }).join('') + '</div>';
    h += `<div class="upd"><span>${MODO === 'fb' ? `Ao vivo · conferido ${ha(lidoEm)}` : D ? `Dados do link · ${quando(D.at)}${D.cut ? ' · resumido' : ''}` : ''}</span><button data-a2="refresh" type="button">↻ Atualizar dados</button></div>`;
    if (MODO !== 'fb') h += loginCard(loginMsg, true);
    h += quem();
    $('vInicio').innerHTML = h;
  }

  // ---------- Central 5.28: quando as vendas foram lidas, e o que está parado ----------
  function vivoLinha(ct, comNome) {
    const v = ct.vv, ag = Date.now(), quem = comNome ? `<b>${esc(ct.nome)}</b> · ` : '', velho = (t) => ag - (t || 0) > 15 * 60e3;
    if (!v) return MODO === 'fb' ? `<div class="vivo w">${quem}Vendas de <span data-ha="${ct.at || 0}">${ha(ct.at)}</span>. Atualize a extensão para a 6.9.61 para ver as vendas quase na hora.</div>` : '';
    if (!online(ct)) return `<div class="vivo r">${quem}🔴 Vendas paradas <span data-ha="${ct.sn}">${ha(ct.sn)}</span>: o computador está desligado ou o Chrome está fechado.${v.d !== diaBr() ? ' Ainda não há número de hoje.' : ` O que aparece é até ${hm(ct.sn)}.`}</div>`;
    const ruim = [['Shopee', v.sp], ['Mercado Livre', v.ml]].filter(([, x]) => x && (x.er || velho(x.at))).map(([n, x]) => `⚠️ ${n}: ${esc(x.er || 'leitura atrasada')}${x.at ? `. Número das ${hm(x.at)}` : '. Sem número de hoje'}`);
    const l = [v.sp && v.sp.o != null ? `🟠 ${v.sp.o} pedido(s) · ${money0(v.sp.r)}` : '', v.ml && v.ml.v != null ? `🟡 ${v.ml.v} venda(s) · ${money0(v.ml.t)}` : ''].filter(Boolean).join(' &nbsp; ');
    return `<div class="vivo ${ruim.length ? 'w' : 'g'}">${quem}<i></i>Vendas ao vivo · lidas <span data-ha="${v.at}">${ha(v.at)}</span>${l ? `<br>${l}` : ''}${ruim.length ? '<br>' + ruim.join('<br>') : ''}</div>`;
  }

  // ---------- Central 5.24: recuperação de vendas ----------
  const VDN = { ok: ['g', '✅ Deu certo'], parte: ['w', '🟡 Ajudou em parte'], nao: ['r', '❌ Não deu certo'], pouco: ['', '⚪ Poucas vendas para dizer'], sem: ['', '⚪ Sem medição'] };
  const PLS = { voltou: ['g', '✅ Voltou ao normal'], melhorando: ['g', '📈 Melhorando'], parado: ['w', '⏳ Sem reação ainda'], piorando: ['r', '📉 Piorando'], medindo: ['', '⏳ Medindo'], fechando: ['', '⏳ Fechando o dia'] };
  const TPN = { desconto: 'desconto', visitas: 'reforço de visitas', cupom: 'cupom', loja: 'loja inteira', ads: 'Ads' };
  const RECP = {}; // pedidos já enviados, até o computador responder
  const REC_N = { ok: ['g', 'No normal'], atencao: ['w', 'Atenção'], leve: ['w', 'Abaixo do normal'], forte: ['r', 'Recuperação necessária'], critica: ['r', 'Recuperação crítica'], pouco_dado: ['', 'Poucas vendas para comparar'] };
  function recCard(cs) {
    const pc = (v) => Math.round(v * 100) + '%', LJ = { sp: '🟠 Shopee', ml: '🟡 Mercado Livre' };
    return cs.map((ct, ci) => {
      const R = (ct.D || {}).rec; if (!R) return '';
      const fb = MODO === 'fb', esp = (k) => RECP[ct.id + k] && (ct.at || 0) <= RECP[ct.id + k] && Date.now() - RECP[ct.id + k] < 5 * 60e3;
      const envia = (k, key, s, rot) => () => { RECP[ct.id + k] = Date.now(); usarConta(ci); ctl('rec', key, s, '', rot); };
      const vc = R.a.filter((a) => a.s !== 'trafego').length;
      let h = `<div class="card rec"><div class="cardhead"><h4>🚑 Recuperação de vendas${cs.length > 1 ? ' · ' + esc(ct.nome) : ''}</h4><span class="tag ${R.on ? (vc ? 'w' : 'g') : 'r'}">${R.on ? (vc ? vc + (vc > 1 ? ' descontos ativos' : ' desconto ativo') : 'ligada') : 'desligada'}</span></div>`;
      for (const k of ['sp', 'ml']) { const x = R.l[k]; if (!x) continue;
        if (x.e) { h += `<div class="kv"><span>${LJ[k]}<br><small>não consegui ler: ${esc(x.e)}</small></span></div>`; continue; }
        const [cor, nm] = REC_N[x.n] || ['', x.n], tit = x.mt ? 'Abaixo da meta do mês' : x.f ? 'Perdendo ritmo' : nm;
        const tem = x.n !== 'pouco_dado', q = Math.round((x.q || 0) * 100);
        h += `<div class="kv"><span>${LJ[k]} <span class="tag ${cor}">${esc(tit)}</span><br><small>${x.h} pedido(s) até ${esc(x.a)}${tem ? ` · o normal é ~${String(x.m).replace('.', ',')}` : ''}${x.cf ? ' · confirmando na próxima leitura' : ''}${x.es ? ' · esperando os dados da loja' : ''}</small>${tem ? `<br><small>Projeção do dia ${money0(x.p)} · normal ${money0(x.d)}</small>` : ''}</span>${tem ? `<b class="${q >= 10 ? 'tr' : q < 0 ? 'tg' : ''}">${q > 0 ? '−' + q + '%' : q < 0 ? '+' + -q + '%' : '0%'}</b>` : ''}</div>`; }
      const hBr = new Date(Date.now() - 3 * 3600e3).getUTCHours();
      if (R.on && R.at && hBr >= 9 && hBr < 22 && Date.now() - R.at > 75 * 60e3) h += `<div class="vivo r">🔴 O plano está sem ser conferido ${ha(R.at)}. Ele só anda com o computador ligado e o Chrome aberto.</div>`;
      for (const p of R.pl || []) { const [cor, nm] = PLS[p.s] || ['', p.s];
        h += `<div class="recit"><b>📋 Plano ${p.d === diaBr() ? 'de hoje' : 'de ' + p.d.slice(8) + '/' + p.d.slice(5, 7)} · ${LJ[p.l]}</b><small><span class="tag ${cor}">${esc(nm)}</span> começou às ${hm(p.at)}</small>`
          + (p.p != null ? `<small>Vendeu ${money0(p.v)} até agora · projeção <b>${money0(p.p)}</b> (era ${money0(p.p0)})</small>` : `<small>Projeção quando começou: ${money0(p.p0)}</small>`)
          + `<small>${p.mt ? 'Meta do dia ' : 'O plano mira ' + money0(p.e) + ' · normal '}${money0(p.n)}</small>${(p.ac || []).length ? `<small>Fazendo: ${esc(p.ac.join('; '))}</small>` : ''}${p.u ? `<small>Conferido ${ha(p.u)}</small>` : ''}</div>`; }
      if (!Object.keys(R.l).length) h += `<p class="hint2">${R.on ? 'Ainda não há leitura de hoje: ela roda a cada 30 min, das 8h às 22h.' : 'Está desligada: o sistema não dá desconto quando as vendas caem.'}</p>`;
      for (const a of R.a) {
        const sub = a.s === 'trafego' ? 'recuperando as visitas, sem desconto por enquanto' : a.s === 'voltando' ? `⚠️ o preço ainda não voltou${a.er ? ': ' + a.er : ''}` : a.ds > Date.now() ? 'começa ' + quando(a.ds) : 'volta ' + quando(a.f);
        h += `<div class="recit"><b>${esc(a.n)}</b><small>${LJ[a.l] || ''} · ${esc(a.t)}</small>`
          + (a.de ? `<div class="recp"><s>${money(a.de)}</s><b>${money(a.pa)}</b><span class="tag w">−${pc(1 - a.pa / a.de)}</span>${a.nv > 1 ? `<small>${a.nv} variações</small>` : ''}</div><small>Sobra ${money(a.nt)} por venda (${pc(a.nt / a.en)} da Entrada)</small>` : '')
          + `<small>${esc(sub)}${a.g != null ? ` · vendeu ${a.g}, o normal seria ${String(a.x).replace('.', ',')}${a.r ? ' ✅ reagiu' : a.x < 2 ? ' · ainda poucas vendas para dizer' : a.g >= a.x * 0.7 ? ' ✅ no ritmo' : ' ⏳ ainda sem reação'}` : ''}</small>`
          + (fb && a.s !== 'voltando' ? (esp(a.i) ? '<small>⏳ Pedido enviado ao computador…</small>' : `<button class="btn s" ${reg(() => confirma(a.de ? `Encerrar o desconto de "${a.n}"? O preço volta para ${money(a.de)}.` : `Parar a recuperação de "${a.n}"?`, envia(a.i, a.i, 'fim', 'Encerrar recuperação: ' + a.n)), ci)}>${a.de ? '↩️ Encerrar e voltar o preço' : '⏹ Parar'}</button>`) : '') + '</div>';
      }
      if (R.on && Object.keys(R.l).length && !R.a.length) h += '<p class="hint2">Nenhum produto com desconto de recuperação agora.</p>';
      for (const k of R.cp || []) h += `<div class="recit"><b>🎟️ Cupom de ${k.p}% · ${esc(k.n)}</b><small>até ${esc(quando(k.f))}${k.g != null ? ` · vendeu ${k.g}, o normal seria ${String(k.x).replace('.', ',')}` : ' · ainda medindo'}</small></div>`;
      if ((R.rs || []).length) h += `<details open><summary>Resultados: deu certo ou não (${R.rs.length})</summary>${R.rs.map((x) => { const [cor, nm] = VDN[x.v] || ['', x.v]; return `<div class="recit"><b>${esc(x.n)}</b><small><span class="tag ${cor}">${nm}</span> ${LJ[x.l] || ''} · ${TPN[x.tp] || ''} · ${esc(quando(x.at))}</small>${x.t ? `<small>${esc(x.t)}</small>` : ''}</div>`; }).join('')}</details>`;
      else if (R.rs) h += '<p class="hint2">Nenhum plano terminou nos últimos 7 dias. Quando terminar, o resultado aparece aqui e chega no Telegram.</p>';
      if ((R.h || []).length) h += `<details><summary>O que fez hoje (${R.h.length})</summary>${R.h.map((x) => `<p class="hint2"><b>${horaRot(x.at)}</b> ${esc(x.t)}</p>`).join('')}</details>`;
      if (fb) h += `<details><summary>Ajustes · piso de ${R.ps}% da Entrada</summary><p class="hint2">O desconto nunca deixa o líquido abaixo deste piso.</p>${esp('piso') || esp('on') ? '<p class="hint2">⏳ Pedido enviado ao computador…</p>' : `<div class="recf">${[80, 85, 90, 95].map((n) => `<button class="chip ${n === R.ps ? 'on' : ''}" ${n === R.ps ? 'data-info="1"' : reg(() => confirma(`Mudar o piso para ${n}% da Entrada? Vale para os próximos descontos.`, envia('piso', n, 'piso', 'Piso da recuperação: ' + n + '%')), ci)}>${n}%</button>`).join('')}</div><button class="btn ${R.on ? 'w' : 'ok'}" ${reg(() => confirma(R.on ? 'Desligar a recuperação de vendas? Os descontos que já existem continuam até o prazo e depois o preço volta.' : 'Ligar a recuperação de vendas? Ela baixa preços sozinha quando as vendas caem.', () => { RECP[ct.id + 'on'] = Date.now(); usarConta(ci); ctl('au', 'recuperacao', R.on ? '0' : '1', '', (R.on ? 'Desligar' : 'Ligar') + ': Recuperação de vendas'); }), ci)}>${R.on ? '⏸ Desligar a recuperação' : '▶ Ligar a recuperação'}</button>`}</details>`;
      return h + (R.at ? `<small class="recat">Última leitura ${ha(R.at)}</small>` : '') + '</div>';
    }).join('');
  }

  // ---------- Resolver ----------
  // Central 5.0: urgência (chips) + tópico e marketplace (filtros) + cartões compactos; dentro de cada tópico, o mais urgente primeiro
  const TOPICOS = {
    cap: [IC.mega, 'Capas reprovadas', 'cópias com capa errada ou em dúvida'],
    rec: [IC.scale, 'Reclamações e mediações', 'Mercado Livre'], dev: [IC.undo, 'Devoluções e reembolsos', 'Shopee'],
    atd: [IC.chat, 'Atendimento', 'casos do Duoke e do ML, dúvidas do atendente'], ava: [IC.star, 'Avaliações', 'respostas para aprovar'],
    pre: [IC.dollar, 'Preços', 'comandos e ajustes para aprovar'], cam: [IC.mega, 'Campanhas e anúncios', 'Ads, data forte, lotes, títulos'],
    pl: [IC.compass, 'Plano do gerente', 'tarefas e estratégias'], ped: [IC.box, 'Pedidos e etiquetas', 'Shopee'],
    sis: [IC.pulse, 'Sistema', 'paradas e vídeos com erro'], av: [IC.bell, 'Avisos', 'o que o sistema notou'],
    pub: [IC.mega, 'Publicações', 'lotes de anúncios novos, títulos e descrições'], orc: [IC.dollar, 'Orçamentos', 'orçamento de Ads'], fis: [IC.doc, 'Operações fiscais', 'NF-e'], neg: [IC.scale, 'Negociações', 'ofertas e contrapropostas'],
  };
  const MKN = { sp: 'Shopee', ml: 'Mercado Livre' };
  const ABERTO = new Set();
  let SO_URG = false, FU = 0, FT = '', FM = '';
  const cardPc = (x, multi) => `<button class="item pc u${x.u}${x.venc ? ' venc' : ''}" ${x.fn ? reg(x.fn, x.ci) : 'data-info="1"'}><i class="d dotu${x.u}"></i><span class="tit">${esc(x.tit)}</span><span class="val">${esc(x.dir || '')}</span><span class="ch">${x.fn ? IC.chev : ''}</span>
    <span class="sub">${x.mk ? esc(MKN[x.mk]) + (x.sub ? ' · ' : '') : ''}${x.sub || ''}${multi ? `<span class="tag">${esc(x.nome)}</span>` : ''}</span>${x.msg ? `<span class="mot">${IC.doc}<span>${esc(x.msg)}</span></span>` : ''}</button>`;
  // Central 5.7: subabas coloridas + tipos (2ª fileira) + cartão-resumo + linhas com "Analisar" + busca
  const EMO = { cap: '🖼️', rec: '⚖️', dev: '↩️', atd: '💬', ava: '⭐', pre: '💰', cam: '📣', pl: '🧭', ped: '📦', sis: '🩺', av: '🔔', pub: '🆕', orc: '📊', fis: '🧾', neg: '🤝' };
  // Central 5.11: duas abas usam esta tela — Aprovações (o que mexe na loja) e Atendimentos (clientes)
  const GRUPOS_AP = [
    { k: 'pre', nome: 'Preços', emo: '💰', cor: 'pessego', desc: 'Alterações de preço para autorizar ou rejeitar.', tps: ['pre'] },
    { k: 'cam', nome: 'Campanhas', emo: '📣', cor: 'azul', desc: 'Shopee Ads, data forte e comandos de campanha.', tps: ['cam'] },
    { k: 'orc', nome: 'Orçamentos', emo: '📊', cor: 'menta', desc: 'Orçamentos de Ads propostos pelo sistema.', tps: ['orc'] },
    { k: 'pub', nome: 'Publicações', emo: '🆕', cor: 'lilas', desc: 'Anúncios novos, títulos e descrições.', tps: ['pub'] },
    { k: 'cap', nome: 'Capas reprovadas', emo: '🖼️', cor: 'rosa', desc: 'Cópias com a capa errada ou em dúvida: veja a capa da cópia ao lado da do original e aprove a exclusão do anúncio ou mande manter.', tps: ['cap'] },
    { k: 'neg', nome: 'Negociações', emo: '🤝', cor: 'rosa', desc: 'Ofertas e contrapropostas de compradores.', tps: ['neg'] },
    { k: 'fis', nome: 'Fiscal', emo: '🧾', cor: 'menta', desc: 'Notas fiscais e operações fiscais.', tps: ['fis'] },
    { k: 'pl', nome: 'Plano do Gerente', emo: '📋', cor: 'lilas', desc: 'Tarefas e estratégias que o Gerente sugeriu.', tps: ['pl'] },
  ];
  const GRUPOS_AT = [
    { k: 'dev', nome: 'Devoluções e reembolsos', emo: '↩️', cor: 'rosa', desc: 'Devoluções, reembolsos e reclamações a resolver.', tps: ['dev', 'rec'] },
    { k: 'atd', nome: 'Atendimentos', emo: '💬', cor: 'azul', desc: 'Casos do Duoke e do Mercado Livre e dúvidas do atendente.', tps: ['atd'] },
    { k: 'ava', nome: 'Avaliações', emo: '⭐', cor: 'pessego', desc: 'Respostas de avaliações para aprovar.', tps: ['ava'] },
  ];
  const TELAS = { vResolver: { g: GRUPOS_AP, ic: '✅', t: 'Central de aprovações', d: 'Autorize ou rejeite pelo celular. Antes de confirmar, cada aprovação mostra o resumo do impacto.' }, vAtend: { g: GRUPOS_AT, ic: '🎧', t: 'Atendimentos', d: 'Devoluções e reembolsos, atendimentos e avaliações para resolver.' } };
  let GRUPOS = GRUPOS_AP;
  const grupoDe = (tp) => (GRUPOS.find((g) => g.tps.includes(tp)) || GRUPOS[0]).k;
  const daTela = (tp, g) => (g || GRUPOS).some((x) => x.tps.includes(tp));
  const URGN = ['Urgente', 'Para ação', 'Pode esperar'];
  const semTag = (t) => String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  let SUB = '', TOP = '', BUSCA = '';
  const linhaPc = (x, multi) => `<button class="pitem u${x.u}${x.venc ? ' venc' : ''}" ${x.fn ? reg(x.fn, x.ci) : 'data-info="1"'}>
    <span class="pic t-${x.tp}">${EMO[x.tp] || '📌'}</span>
    <span class="pbody"><b>${esc(x.tit)}</b><small>${x.mk ? esc(MKN[x.mk]) + (x.sub ? ' · ' : '') : ''}${x.sub || ''}${multi ? `<span class="tag">${esc(x.nome)}</span>` : ''}</small>${x.msg ? `<span class="pmot">${esc(x.msg)}</span>` : ''}</span>
    <span class="pside"><span class="pill u${x.venc ? 0 : x.u}">${x.venc ? 'Vencido' : URGN[x.u] || ''}</span>${x.dir ? (/R\$|^\d+[.,]?\d*\s*pts$/.test(String(x.dir)) ? `<span class="pval">${esc(x.dir)}</span>` : `<span class="pwhen">${esc(x.dir)}</span>`) : ''}</span>
    ${x.fn ? '<span class="pgo">Analisar <i>›</i></span>' : ''}</button>`;
  function resolver(view = 'vResolver') {
    const T = TELAS[view] || TELAS.vResolver; GRUPOS = T.g;
    const tudo = fila(), todos = tudo.filter((x) => daTela(x.tp));
    if (SO_URG && !FU) FU = 1;
    const filtra = (l) => l.filter((x) => (!FU || x.u === FU - 1) && (!FM || x.mk === FM));
    const pend = pendG().filter((p) => contas().some((c) => c.id === p.c)); // só as desta conta do MLF Sistema
    const multi = contas().length > 1;
    const doGrupo = (g) => todos.filter((x) => grupoDe(x.tp) === g.k);
    if (FT) { SUB = grupoDe(FT); TOP = FT; }
    if (!SUB || !GRUPOS.some((g) => g.k === SUB)) SUB = (GRUPOS.find((g) => doGrupo(g).some((x) => x.u === 0)) || GRUPOS.find((g) => doGrupo(g).length) || GRUPOS[0]).k;
    const G = GRUPOS.find((g) => g.k === SUB);
    // cabeçalho da página
    let h = `<div class="hero"><span class="heroic">${T.ic}</span><div><h1>${esc(T.t)}</h1><p>${esc(T.d)}</p></div><span class="heroart" aria-hidden="true"><i>${T.ic}</i><b>✨</b></span></div>`;
    h += `<label class="busca m"><span>🔍</span><input id="buscaM" type="search" placeholder="Buscar pendências, pedidos, clientes…" value="${esc(BUSCA)}" autocomplete="off"></label>`;
    { const fe = Object.values(feitosG()).filter((x) => contas().some((c) => c.id === x.c)).sort((a, b) => b.at - a.at).slice(0, 6);
      if (fe.length) h += `<details class="card feitos"><summary><span>✅ <b>Resolvidas recentemente</b> <small>${fe.length}</small></span><i>›</i></summary>${fe.map((x) => `<div class="fe"><b>${esc(x.t)}</b><small>${esc(x.a)} · por ${esc(x.q || '—')} · ${esc(quando(x.at))}${multi ? ' · ' + esc(x.n || '') : ''}</small></div>`).join('')}</details>`; }
    if (pend.length) h += `<div class="card info"><h3>ENVIADO, ESPERANDO O COMPUTADOR</h3>${pend.slice(0, 5).map((p) => `<p>⏳ ${esc(p.t)} · ${esc(p.n)} · ${ha(p.at)}</p>`).join('')}</div>`;
    // busca: resultados de todas as subabas
    if (BUSCA.trim()) {
      const q = BUSCA.trim().toLowerCase();
      const r = tudo.filter((x) => [x.tit, semTag(x.sub), x.msg, x.dir, x.nome].join(' ').toLowerCase().includes(q));
      h += `<section class="painel"><div class="painelhead"><h2>🔍 Resultados para “${esc(BUSCA.trim())}”</h2><button class="limpar" data-busca-limpa="1">Limpar busca ✕</button></div>${r.length ? r.map((x) => linhaPc(x, multi)).join('') : `<div class="ok-vazio"><span>🤔</span><b>Nada encontrado.</b><small>Tente outra palavra (nome do cliente, número do pedido…).</small></div>`}</section>`;
      $(view).innerHTML = h; return;
    }
    // subabas coloridas
    h += `<div class="subtabs" role="tablist">${GRUPOS.map((g) => { const l = doGrupo(g); return `<button role="tab" aria-selected="${g.k === SUB}" class="subtab c-${g.cor} ${g.k === SUB ? 'on' : ''}" data-sub="${g.k}"><span class="semo">${g.emo}${l.length ? `<b>${l.length > 99 ? '99+' : l.length}</b>` : ''}</span><span class="snome">${esc(g.nome)}</span></button>`; }).join('')}</div>`;
    // Central 5.10: resumo das propostas de anúncios (Campanhas e Anúncios)
    if (SUB === 'pub') {
      const props = contas().flatMap((ct) => (((ct.D || {}).cam || {}).tit || [])).filter((x) => x.imp);
      if (props.length) { const vd = Math.round(props.reduce((t, x) => t + (x.imp.vd || 0), 0) / props.length), rs = props.reduce((t, x) => t + (x.imp.rs || 0), 0), kw = props.reduce((t, x) => t + (x.kw || []).length, 0);
        h += `<div class="pp-sum"><div><b>${props.length}</b><small>propostas de anúncios</small></div><div class="g"><b>+${vd}%</b><small>vendas (média estimada)</small></div><div><b>${kw}</b><small>palavras de busca novas</small></div>${rs ? `<div class="v"><b>${money0(rs)}</b><small>receita a mais/mês</small></div>` : ''}</div>`; }
    }
    // Central 5.18.5: subaba "Capas reprovadas" — resumo da análise e excluir de uma vez as reprovadas SEM venda
    if (SUB === 'cap') contas().forEach((ct, ci) => {
      const cc = (ct.D || {}).cc; if (!cc || cc.st === 'nunca') return;
      const c = cc.c || {};
      h += `<div class="card"><h3>${multi ? esc(ct.nome) + ' · ' : ''}ANÁLISE DAS CAPAS DAS CÓPIAS</h3><p>${cc.st === 'rodando' ? `Analisando: ${cc.f} de ${cc.n}` : `${cc.n} cópia(s) analisada(s)`} · <b style="color:var(--bad,#d33)">${c.reprovado || 0} reprovada(s)</b> · ${c.duvida || 0} em dúvida · ${c.excluido || 0} excluída(s) · ${c.mantido || 0} mantida(s)</p>`
        + (cc.rx ? `<button class="btn r" style="width:100%;margin-top:6px" ${reg(() => confirma(`Excluir de uma vez ${cc.rx} anúncio(s) com a capa REPROVADA e SEM VENDA${multi ? ' (' + ct.nome + ')' : ''}? Não dá para desfazer. Os que já venderam e os em dúvida continuam aqui para você decidir um por um.`, () => x2('ccxa', '-', '')), ci)}>🗑️ Excluir todas as reprovadas sem venda (${cc.rx})</button>` : '')
        + `<p class="hint2">Toque numa capa para ver a da cópia ao lado da do original. As que já venderam nunca saem no “excluir todas”.${(cc.ln || 0) > (cc.l || []).length ? ` Mostrando ${(cc.l || []).length} de ${cc.ln}: as próximas aparecem conforme você resolve.` : ''}</p></div>`;
    });
    // tipos da subaba (2ª fileira)
    const base = doGrupo(G);
    const tps = G.tps.concat(G.k === 'sis' ? [...new Set(base.map((x) => x.tp).filter((t) => !TOPICOS[t]))] : []).filter((k) => base.some((x) => x.tp === k));
    if (TOP && TOP !== '*' && !tps.includes(TOP)) TOP = '';
    if (!TOP) TOP = tps.length > 1 ? (tps.slice().sort((a, b) => base.filter((x) => x.tp === b && x.u === 0).length - base.filter((x) => x.tp === a && x.u === 0).length)[0]) : '*';
    if (tps.length > 1) h += `<div class="tipos">${tps.map((k) => `<button class="tipo ${TOP === k ? 'on' : ''}" data-tipo="${k}"><span>${EMO[k] || '📌'}</span>${esc((TOPICOS[k] || [, 'Outros'])[1])}<b>${base.filter((x) => x.tp === k).length}</b></button>`).join('')}<button class="tipo ${TOP === '*' ? 'on' : ''}" data-tipo="*"><span>🗂️</span>Tudo<b>${base.length}</b></button></div>`;
    // cartão-resumo da subaba
    const urg = base.filter((x) => x.u === 0).length;
    h += `<section class="resumoSub c-${G.cor}"><div class="rsTop"><span class="rsav">${G.emo}</span><div><h2>${esc(G.nome)}</h2><p>${esc(G.desc)}</p></div></div><div class="rsStats">${tps.slice(0, 3).map((k) => `<button class="stat t-${k} ${TOP === k ? 'on' : ''}" data-tipo="${k}"><span>${EMO[k] || '📌'}</span><b>${base.filter((x) => x.tp === k).length}</b><small>${esc((TOPICOS[k] || [, 'Outros'])[1])}</small></button>`).join('')}<button class="stat tot ${TOP === '*' ? 'on' : ''}" data-tipo="*"><span>✅</span><b>${base.length}</b><small>Total na aba${urg ? ` · <em>${urg} urgente${urg > 1 ? 's' : ''}</em>` : ''}</small></button></div></section>`;
    // filtros compactos
    const lista0 = TOP === '*' ? base : base.filter((x) => x.tp === TOP), porU = (u) => lista0.filter((x) => x.u === u).length;
    h += `<div class="chips mini2"><button class="chip ${FU === 0 ? 'on' : ''}" data-fu="0">Todas (${lista0.length})</button><button class="chip ${FU === 1 ? 'on' : ''}" data-fu="1"><i class="d dotu0"></i>Urgentes (${porU(0)})</button><button class="chip ${FU === 2 ? 'on' : ''}" data-fu="2"><i class="d dotu1"></i>Para ação (${porU(1)})</button><button class="chip ${FU === 3 ? 'on' : ''}" data-fu="3"><i class="d dotu2"></i>Pode esperar (${porU(2)})</button><span class="chipsep"></span><button class="chip ${FM === '' ? 'on' : ''}" data-fm="">Todos os canais</button><button class="chip ${FM === 'sp' ? 'on' : ''}" data-fm="sp">🟠 Shopee</button><button class="chip ${FM === 'ml' ? 'on' : ''}" data-fm="ml">🟡 Mercado Livre</button></div>`;
    // itens
    const f = filtra(lista0);
    h += `<section class="painel">${f.length ? f.map((x) => linhaPc(x, multi)).join('') : `<div class="ok-vazio"><span>🎉</span><b>${lista0.length ? 'Nada com esses filtros.' : 'Tudo em dia aqui!'}</b><small>${lista0.length ? 'Mude o filtro de urgência ou de canal.' : G.k === 'neg' ? 'Nenhuma negociação esperando você. (O sistema ainda não recebe ofertas de compradores pela API; quando receber, elas aparecem aqui.)' : 'Nenhuma pendência de ' + esc(G.nome.toLowerCase()) + '.'}</small></div>`}</section>`;
    if (G.k === 'atd' || G.k === 'ava') h += `<div class="menu" style="margin-top:12px"><button class="mrow" ${reg(() => lista('hist'), CX)}><span class="mi">📝</span><span><b>Histórico de respostas do atendente</b><small>corrigir e ensinar o robô</small></span><i>${IC.chev}</i></button></div>`;
    // Central 5.27: o que só você resolve fica à parte (não é aprovação)
    if (G.k === 'pl') h += contas().map((ct, ci) => { const n = (((ct.D || {}).pl || {}).fzN) || 0; return n ? `<div class="menu" style="margin-top:12px"><button class="mrow" ${reg(() => { usarConta(ci); lista('pl'); }, ci)}><span class="mi">🧰</span><span><b>Para você resolver (${n})</b><small>${multi ? esc(ct.nome) + ' · ' : ''}tarefas que o sistema não faz sozinho</small></span><i>${IC.chev}</i></button></div>` : ''; }).join('');
    FT = '';
    $(view).innerHTML = h;
    const bar = $(view).querySelector('.subtabs'), on = bar && bar.querySelector('.subtab.on');
    if (bar && on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = Math.max(0, on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2);
  }

  // ---------- Central 5.8: Mensagens (o robô não escreve mais no chat; tudo chega aqui) ----------
  const MSGK = { gerente: ['🧠', 'Gerente Geral'], resumo: ['📋', 'Resumo'], devolucao: ['↩️', 'Devoluções'], pedidos: ['📦', 'Pedidos e etiquetas'], atendimento: ['💬', 'Atendimento'], anuncios: ['📣', 'Anúncios e Ads'], alerta: ['⚠️', 'Alerta'], aviso: ['🔔', 'Aviso'] };
  let MSGF = '', MSGOPEN = new Set();
  const lsMsg = () => { try { return +localStorage.getItem('mlfMsgVisto') || 0; } catch (e) { return 0; } };
  const semEmo = (t) => String(t || '').replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '').replace(/^GERENTE · /, '') || String(t || '');
  const msgsTodas = () => { const out = []; contas().forEach((ct, ci) => { for (const m of (ct.D && ct.D.cx) || []) out.push({ ...m, t: semEmo(m.t), ci, nome: ct.nome }); }); return out.sort((a, b) => b.at - a.at); };
  const msgsNaoLidas = () => { const v = lsMsg(); return msgsTodas().filter((m) => m.at > v).length; };
  const diaRot = (t) => { const d = new Date(t - 3 * 3600e3).toISOString().slice(0, 10), h = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), o = new Date(Date.now() - 27 * 3600e3).toISOString().slice(0, 10); return d === h ? 'Hoje' : d === o ? 'Ontem' : d.slice(8) + '/' + d.slice(5, 7); };
  const horaRot = (t) => new Date(t).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  function msgsCard() {
    const l = msgsTodas(); if (!l.length) return '';
    const nv = msgsNaoLidas();
    return `<div class="card msgcard"><div class="cardhead"><h4>📬 Mensagens ${nv ? `<span class="tag r">${nv} nova${nv > 1 ? 's' : ''}</span>` : ''}</h4><button class="textbtn" data-tab="vMsgs">Ver todas ›</button></div>${l.slice(0, 3).map((m) => { const [e] = MSGK[m.k] || MSGK.aviso; return `<button class="msgmini" data-tab="vMsgs"><span>${e}</span><span><b>${esc(m.t)}</b><small>${esc(String(m.x || '').split('\n')[0] || '')}</small></span><em>${horaRot(m.at)}</em></button>`; }).join('')}</div>`;
  }
  function mensagens() {
    const todas = msgsTodas(), visto = lsMsg(), multi = contas().length > 1;
    const tipos = Object.keys(MSGK).filter((k) => todas.some((m) => m.k === k));
    const l = todas.filter((m) => !MSGF || m.k === MSGF);
    let h = `<div class="hero"><span class="heroic">📬</span><div><h1>Mensagens</h1><p>Avisos, Gerente Geral, rotinas e resumos. O robô não escreve mais no chat do Telegram: só responde quando você pede, e manda o Bom dia e o resumo do fim do dia.</p></div></div>`;
    if (tipos.length > 1) h += `<div class="tipos"><button class="tipo ${!MSGF ? 'on' : ''}" data-msgf=""><span>🗂️</span>Todas<b>${todas.length}</b></button>${tipos.map((k) => `<button class="tipo ${MSGF === k ? 'on' : ''}" data-msgf="${k}"><span>${MSGK[k][0]}</span>${MSGK[k][1]}<b>${todas.filter((m) => m.k === k).length}</b></button>`).join('')}</div>`;
    if (!l.length) h += `<div class="ok-vazio"><span>📭</span><b>Nenhuma mensagem.</b><small>Quando o sistema ou o Gerente tiverem algo para contar, aparece aqui.</small></div>`;
    let dia = '';
    for (const m of l) {
      const d = diaRot(m.at); if (d !== dia) { dia = d; h += `<div class="sec">${d}</div>`; }
      const [e, nomeK] = MSGK[m.k] || MSGK.aviso, id = m.ci + ':' + m.i, aberto = MSGOPEN.has(id);
      h += `<button class="msg ${m.at > visto ? 'nova' : ''} ${aberto ? 'aberta' : ''}" data-msg="${esc(id)}"><span class="pic">${e}</span><span class="pbody"><b>${esc(m.t)}</b><small>${esc(nomeK)} · ${horaRot(m.at)}${m.n > 1 ? ` · ${m.n}×` : ''}${multi ? `<span class="tag">${esc(m.nome)}</span>` : ''}</small>${m.x ? `<span class="msgx">${esc(m.x)}</span>` : ''}</span>${m.at > visto ? '<i class="novo"></i>' : ''}</button>`;
    }
    $('vMsgs').innerHTML = h;
    // abriu a caixa: marca como lidas (o destaque some na próxima vez)
    const ult = todas.length ? todas[0].at : 0;
    if (ult > visto) { try { localStorage.setItem('mlfMsgVisto', String(ult)); } catch (e) { /* sem armazenamento */ } setTimeout(badge, 0); }
  }

  // ---------- Lojas ----------
  function lojasDe(ct) {
    const d = ct.D || {}, r = d.rs || {};
    const l = d.ct && d.ct.lj && d.ct.lj.length ? d.ct.lj : [r.mlOn ? { lj: 'ml', nm: 'Mercado Livre' } : null, r.sp || r.bot ? { lj: 'sp', nm: 'Shopee' } : null].filter(Boolean);
    return l;
  }
  function lojas() {
    const cs = contas();
    let h = `<div class="pg"><h1>Lojas</h1><p>Gerencie suas contas e desempenho.</p></div>`;
    let tv = 0, tp = 0, ac = 0, ag = 0;
    cs.forEach((ct, ci) => {
      const d = ct.D || {}, r = rsHoje(ct), on = !(MODO === 'fb' && !online(ct));
      if (cs.length > 1) h += `<div class="pc-host">${IC.gear} ${esc(ct.nome)}${on ? '' : ' · sem sinal ' + ha(ct.sn || ct.at)}</div>`;
      const st = on ? '<span class="st on"><i></i>Ativa</span>' : '<span class="st off"><i></i>Sem sinal</span>';
      if (r.ml) { tv += +r.ml.t || 0; tp += +r.ml.v || 0; }
      if (r.sp) { tv += +r.sp.r || 0; tp += +r.sp.o || 0; }
      if (r.ads) { ac += +r.ads.c || 0; ag += +r.ads.g || 0; }
      for (const l of lojasDe(ct)) {
        if (l.lj === 'ml') h += `<button class="loja" ${reg(() => lojaDet(ci, l), ci)}><span class="mark ml">ML</span><span><strong><em>${esc(l.nm)}</em>${st}</strong><small>${r.ml ? `${r.ml.v} venda(s) hoje · ${money(r.ml.t)}` : 'sem leitura'} · ${r.q == null ? '—' : r.q} pergunta(s) · ${r.cl || 0} reclamação(ões)${r.cld ? ' (' + r.cld + ' em mediação)' : ''}${r.mod ? ' · ' + r.mod + ' moderado(s)' : ''}</small></span><b>${IC.chev}</b></button>`;
        else h += `<button class="loja" ${reg(() => lojaDet(ci, l), ci)}><span class="mark sp">S</span><span><strong><em>${esc(l.nm)}</em>${st}</strong><small>${r.sp ? `${r.sp.o} pedido(s) · ${money(r.sp.r)} (${r.sp.d.slice(8)}/${r.sp.d.slice(5, 7)})` : 'sem coleta'} · ${d.ped ? d.ped.total + ' a enviar' : '—'}${r.ads ? ' · ROAS ' + String(r.ads.roas).replace('.', ',') : ''}${d.nfe && d.nfe.on ? ' · NF-e ligada' : ''}${r.viol ? ' · ' + r.viol + ' violação(ões)' : ''}</small></span><b>${IC.chev}</b></button>`;
      }
      if (!lojasDe(ct).length) h += vazio('Nenhuma loja conectada neste computador.');
    });
    if (cs.length) h += `<div class="card"><div class="cardhead"><h4>Resumo das lojas (hoje)</h4></div><div class="resumo3"><div class="mini"><i>${IC.cart}</i><span><small>Vendas</small><b>${money0(tv)}</b></span></div><div class="mini"><i>${IC.box}</i><span><small>Pedidos</small><b>${tp}</b></span></div><div class="mini g"><i>${IC.target}</i><span><small>ROAS</small><b>${ac ? (ag / ac).toFixed(1).replace('.', ',') : '—'}</b></span></div></div></div>`;
    h += `<h3 class="tt2">Ações da loja</h3><div class="menu">
      <button class="mrow" data-go="anc"><span class="mi">${IC.tagi}</span><span><b>Meus anúncios</b><small>Shopee e Mercado Livre · copiar · analisar</small></span><i>${IC.chev}</i></button>
      <button class="mrow" ${reg(() => resumoDia(), CX)}><span class="mi">${IC.chart}</span><span><b>Desempenho por loja</b><small>Vendas, gastos, ROAS e evolução</small></span><i>${IC.chev}</i></button>
      <button class="mrow" data-tab="vControle"><span class="mi">${IC.gear}</span><span><b>Configurações das contas</b><small>Robôs, agenda, emergência e saúde do sistema</small></span><i>${IC.chev}</i></button></div>`;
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
      h += it(reg(() => lista('dev'), ci), 'Devoluções e reembolsos', String((d.dev || []).length), (d.devAbT ? `+ ${d.devAbT} aberta(s) sem ação sua` : ''), '');
      h += it(reg(() => lista('vid'), ci), 'Vídeos com erro', String((d.vid || []).length), '', '');
      h += it(reg(() => lista('cop'), ci), 'Cópias criadas hoje', String((d.cop || []).filter((x) => x.o === 'sp' && x.ok).length), '', '');
    }
    h += it('data-go="anc"', 'Anúncios desta loja', '', 'pela cópia diária no Firebase', '');
    $('lBody').innerHTML = h;
    mostra('vList');
  }

  // ---------- Controle ----------
  // Central 5.10: modelos de comando (tocar = coloca na caixa do Assistente para você ajustar e enviar)
  const MODELOS = [
    ['📈 Vendas e resultados', [
      ['Por que as vendas estão baixas hoje?', 'Compara hoje com outros dias no mesmo horário: tráfego, conversão, Ads, preço e concorrência'],
      ['Quanto vendi hoje?', 'Vendas de hoje no Mercado Livre'],
      ['Meta de vendas do mês: como estamos?', 'Faturamento e lucro contra a meta'],
      ['Definir a meta de vendas do mês em 80 mil', 'Troque o valor pelo seu'],
      ['Resumo do mês', 'O que os robôs fizeram e o efeito'],
      ['Qual o estágio das contas?', 'Implantação, expansão, consolidação ou manutenção'],
    ]],
    ['📣 Shopee Ads', [
      ['Analise quais anúncios da Shopee devem ganhar campanha de Ads', 'Lista os produtos que merecem Ads (com lucro pela Entrada) e ainda não têm campanha'],
      ['Crie as campanhas de Ads que você sugeriu', 'Cria as campanhas da última análise (pede "sim" antes)'],
      ['Orçamento de Ads do mês: quanto já gastei e quanto sobra?', 'Teto do mês, gasto, saldo e limite de hoje'],
      ['Ative o modo data forte', 'Aumenta o orçamento dos Ads que dão lucro numa data de campanha'],
    ]],
    ['🏷️ Cupons, preços e promoções', [
      ['Crie um cupom de 10% para pedidos acima de R$ 50 válido por 7 dias', 'Cupom de desconto da loja na Shopee (pede "sim" antes)'],
      ['Quais cupons estão ativos?', 'Lista os cupons da Shopee'],
      ['Encerre o cupom de 10%', 'Encerra um cupom ativo'],
      ['Dar 10% de desconto nos anúncios parados da Shopee', 'Valida anúncio por anúncio (margem, promoções) e mostra o impacto antes'],
      ['Aumentar o preço em 5% dos 10 anúncios mais vendidos no Mercado Livre', 'Mesmo comando de loja, para preço'],
      ['Otimizar os preços do Mercado Livre', 'Ajustes de preço e promoção do ML para aprovar'],
      ['Calendário de campanhas: próximas datas', 'Datas fortes, preparação e resultado'],
    ]],
    ['🛍️ Anúncios', [
      ['Duplicar 5 anúncios da Shopee', 'Usa as opções salvas na aba Duplicar (pede "sim" antes)'],
      ['Duplicar os 3 anúncios mais vendidos do Mercado Livre', 'Cópias com título, capa e GTIN novos'],
      ['Copiar o anúncio MLB1234567 do Mercado Livre para a Shopee', 'Troque pelo número do anúncio'],
      ['Quero chegar a 500 anúncios na Shopee', 'Cria a meta de anúncios e o plano para chegar lá'],
      ['Trocar a variação Preto por Cru nos anúncios de MDF', 'Busca e monta a lista para você aprovar'],
      ['O CACHEPÔ BORB saiu de linha', 'Zera o estoque das variações desse produto (pede "sim" antes)'],
      ['Quais produtos estão fora de linha?', ''],
      ['Como está o buybox?', 'Anúncios ganhando e perdendo o buybox na Shopee'],
      ['Produto padronizado da Shopee', 'Recomendações de vínculo (SSP)'],
    ]],
    ['📦 Pedidos e atendimento', [
      ['Mande as etiquetas da Shopee', 'Etiquetas dos pedidos prontos para envio'],
      ['Gere as notas fiscais da Shopee', 'NF-e pela Shopee'],
      ['Pedidos do Mercado Livre', 'Resumo dos pedidos do ML'],
      ['Emita a DC-e do pedido 2000012345678', 'Troque pelo número do pedido'],
      ['Devoluções da Shopee', 'Devoluções esperando você'],
      ['Status do atendente Duoke', ''],
    ]],
    ['🖥️ Sistema', [
      ['Como está tudo agora?', 'Lojas, rotinas, filas, IA e problemas'],
      ['Por que o sistema parou?', 'Procura paradas sem consertar'],
      ['Consertar as paradas do sistema', 'Conserta as seguras (sessão, filas, agendas)'],
      ['Reenviar os vídeos da Shopee que deram erro', ''],
      ['Rode a auditoria da Shopee', 'Roda agora a auditoria de anúncios'],
      ['Mostre os erros recentes', ''],
      ['Quais comandos existem?', 'Lista completa no chat'],
    ]],
  ];
  function modelosHtml() {
    return sec('MODELOS DE COMANDOS') + `<p class="hint2" style="margin:-2px 2px 8px">Toque num modelo: ele vai para a caixa do Assistente, você ajusta (valores, números) e envia. Os que mexem na loja pedem "sim" antes.</p>`
      + MODELOS.map(([g, l], i) => `<details class="card mdl"${i === 0 ? ' open' : ''}><summary><b>${esc(g)}</b><small>${l.length}</small></summary>${l.map(([t, d]) => `<button class="mdl-i" data-modelo="${esc(t)}"><span>“${esc(t)}”</span>${d ? `<small>${esc(d)}</small>` : ''}</button>`).join('')}</details>`).join('');
  }
  function controle() {
    const cs = contas();
    let h = `<div class="head"><div><div class="eyebrow">ROBÔS, AGENDA E AÇÕES</div><h2>Controle</h2></div></div>`;
    if (!cs.length) { $('vControle').innerHTML = h + vazio('Sem dados ainda.'); return; }
    if (cs.length > 1) h += `<div class="chips">${cs.map((ct, i) => `<button class="chip ${i === CX ? 'on' : ''}" data-cx="${i}">${esc(ct.nome)}</button>`).join('')}</div>`;
    const ct = cs[CX] || cs[0]; const d = ct.D || {};
    if (MODO !== 'fb' || !novaExt(ct)) {
      h += `<div class="card"><h3>CONTROLE COMPLETO</h3><p>${MODO !== 'fb' ? 'Entre com o login do MLF Sistema (aba Início) para ligar e desligar robôs, ver a agenda e mandar ações sem fechar a Central.' : 'Atualize a extensão deste computador para a 5.96.0 ou mais nova.'}</p></div>`;
      h += `<div class="qa">${[['painel', '▦ Painel no chat'], ['robos', '🤖 Robôs'], ['rotina', '◷ Rotina'], ['resultados', '📈 Resultados']].map(([c, t]) => `<button class="btn s" data-command="${c}">${t}</button>`).join('')}</div>`;
      h += modelosHtml();
      $('vControle').innerHTML = h; return;
    }
    const rb = d.rb || { it: [] };
    h += `<button class="need" data-tab="vRobos"><span class="n">🤖</span><span><b>Robôs e emergência</b><small>${(rb.it || []).filter((a) => a.o).length} de ${(rb.it || []).length} ligados${rb.spk || rb.mlk ? ' · ⛔ emergência ativa' : ''}</small></span><b>${IC.chev}</b></button>`;
    // Central 5.12: checagem de autonomia (o que falta para o sistema rodar sozinho) · 5.25: virou o diagnóstico de funcionamento
    const ck = d.ck;
    if (ck) {
      const IC = { 1: '✅', 2: '⚠️', 3: '❌' }, GR = ['Falta ensinar', 'Contas', 'Computador e Chrome', 'Robôs', 'Dados', 'Autonomia'], NG = { Dados: 'Dados que faltam', Autonomia: 'Espera a sua autorização' };
      const ruins = (ck.i || []).filter((x) => x.s > 1), item = (x, ic) => `<div class="ckl s${x.s}"><b>${ic} ${esc(x.n)}</b><small>${esc(x.m)}</small>${x.t ? `<small><i>Trava:</i> ${esc(x.t)}</small>` : ''}${x.c ? `<em>→ ${esc(x.c)}</em>` : ''}</div>`;
      const gs = GR.map((g) => [g, ruins.filter((x) => x.g === g).sort((a, b) => b.s - a.s)]).filter(([, l]) => l.length).sort((a, b) => b[1][0].s - a[1][0].s);
      h += sec(`DIAGNÓSTICO DE FUNCIONAMENTO · ${esc(ha(ck.at))}`) + `<div class="card ck">${ck.p != null ? `<div class="ckp"><b>${ck.p}%</b><span>pronto para agir sozinho</span></div><div class="ckb"><i style="width:${+ck.p}%"></i></div>` : ''}<div class="ckk"><span class="r"><b>${ck.c.falha}</b><small>parados</small></span><span class="a"><b>${ck.c.aviso}</b><small>incompletos</small></span><span class="g"><b>${ck.c.ok}</b><small>funcionando</small></span></div>
        ${gs.length ? gs.map(([g, l]) => `<details ${l[0].s === 3 || g === GR[0] ? 'open' : ''}><summary>${esc(NG[g] || g)} (${l.length})</summary>${l.map((x) => item(x, IC[x.s])).join('')}</details>`).join('') : '<p>Nada faltando: o sistema tem o que precisa para agir sozinho.</p>'}
        ${(ck.o || []).length ? `<details><summary>Opcional (${ck.o.length})</summary>${ck.o.map((x) => item(x, '')).join('')}</details>` : ''}
        <details><summary>Funcionando (${ck.c.ok})</summary><p class="hint2">${(ck.i || []).filter((x) => x.s === 1).map((x) => esc(x.n)).join(' · ')}</p></details>
        <button class="btn s" data-command="diagnóstico de funcionamento">🩺 Diagnosticar agora</button></div>`;
    }
    // Central 5.18.3: análise das capas dos anúncios duplicados pelo sistema
    const cc = d.cc;
    if (cc && cc.st && cc.st !== 'nunca') {
      const c = cc.c || {};
      h += sec(`CAPAS DAS CÓPIAS · ${cc.st === 'rodando' ? 'ANALISANDO' : cc.st === 'pronta' ? 'CONCLUÍDA ' + esc(ha(cc.fim)) : '⛔ PARADA'}`) + `<div class="card"><p>${cc.st === 'rodando' ? `${cc.f} de ${cc.n} cópia(s) conferida(s)${cc.at ? ' · atualizado ' + esc(ha(cc.at)) : ''}${cc.pz ? ' · pausada até ' + esc(quando(cc.pz)) + ' (cota da IA)' : ''}` : `${cc.n} cópia(s) analisada(s)`}</p>
        <div class="kv"><span>✅ Capa ok</span><b>${c.ok || 0}</b></div><div class="kv"><span>❌ Reprovadas</span><b>${c.reprovado || 0}</b></div><div class="kv"><span>❔ Em dúvida</span><b>${c.duvida || 0}</b></div>
        <div class="kv"><span>🗑️ Excluídas / mantidas</span><b>${c.excluido || 0} / ${c.mantido || 0}</b></div>${(c.fora || c.semorig || c.erro) ? `<small>Fora do ar ${c.fora || 0} · sem o original ${c.semorig || 0} · sem conferência ${c.erro || 0}</small>` : ''}
        ${(cc.em || []).length ? `<p class="hint2"><b>Por que ficaram sem conferência:</b> ${cc.em.map(([m, n]) => esc(m) + ' <b>(' + n + ')</b>').join(' · ')}</p>` : ''}${c.erro ? '<p class="hint2">Corrija o motivo e toque em "Analisar capas das cópias" de novo: só as que faltaram são conferidas (as já conferidas ficam guardadas por 7 dias).</p>' : ''}
        ${cc.ln ? `<p class="hint2">${cc.ln} esperando a sua aprovação: estão em Aprovações → 🖼️ Capas reprovadas.</p>` : ''}${cc.nota ? `<p class="hint2">${esc(cc.nota)}</p>` : ''}</div>`;
    }
    // ações rápidas
    const qa = [d.nfe && d.nfe.on ? ['nfe', '🧾 Gerar NF-e'] : null, d.nfe && d.nfe.on ? ['desp', '🚚 Despachar e etiquetar'] : null, ['etq', '🏷 Etiquetas no chat'], ['olist', '🧾 Rodar o Olist'], ['med', '🩺 Rodar o médico'], ['cc', '🖼️ Analisar capas das cópias']].filter(Boolean);
    h += sec('AÇÕES RÁPIDAS') + `<div class="qa">${qa.map(([k, t]) => `<button class="btn s" data-qa="${k}">${t}</button>`).join('')}<button class="btn s" data-command="painel">▦ Painel no chat</button></div>`;
    // agenda: aba própria (Central 5.2)
    const ag = d.ag || [];
    h += sec(`AGENDA DO GERENTE (${ag.length})`) + `<button class="item" data-tab="vAgenda"><div class="t"><span>${ag.filter((t) => t.a).length} ativa(s) · ${ag.filter((t) => !t.a).length} pausada(s)</span><span>›</span></div><div class="s">Ver, pausar, rodar agora e criar tarefas na aba Agenda</div></button>`;
    // assistente
    h += sec('ASSISTENTE') + `<div class="card"><textarea class="f" id="fCmd" rows="2" maxlength="1000" placeholder="Ex.: como está o atendimento? · pausa o acompanhamento"></textarea><button class="btn" data-a2="cmd" style="width:100%;margin-top:8px">Enviar ao assistente ➤</button><p class="hint2">A resposta chega no Telegram. O que mexe na loja pede o seu "sim" lá.</p></div>`;
    h += modelosHtml();
    // saúde técnica
    const sd = d.sd || { it: [] };
    h += sec('SAÚDE TÉCNICA') + `<div class="card">${(sd.it || []).length ? sd.it.map((x) => `<p>${x.n === 2 ? '🔴' : '🟡'} ${esc(x.t)}</p>`).join('') : '<p>🟢 Nada parado.</p>'}<div class="kv"><span>Extensão</span><b>${esc(ct.ver || d.ver || '—')}</b></div><div class="kv"><span>Último resumo enviado</span><b>${ha(ct.at)}</b></div></div>`
      + it(reg(() => lista('med'), CX), 'Médico do sistema', '', 'consertos e paradas', '') + it(reg(() => resumoDia(), CX), 'Resumo diário da operação', '', 'vendas, atendimento, Ads e robôs', '');
    // últimas ações
    if ((d.res || []).length) h += sec('ÚLTIMAS AÇÕES PELA CENTRAL') + d.res.slice(0, 8).map((x) => `<div class="card"><p>${x.ok ? '✅' : '⚠️'} <b>${esc(x.t || 'Ação')}</b> · ${esc(quando(x.at))}</p><p style="color:var(--muted)">${esc(x.msg)}</p></div>`).join('');
    $('vControle').innerHTML = h;
  }

  // ---------- Central 5.11: Controle de robôs ----------
  let RB_F = '';
  function robos() {
    const cs = contas();
    let h = `<div class="pg"><h1>Robôs</h1><p>O que está ligado, quando rodou, quando roda de novo e o que deu erro. Pausa individual e botão de emergência.</p></div>`;
    if (!cs.length) { $('vRobos').innerHTML = h + vazio('Sem dados ainda.'); return; }
    if (cs.length > 1) h += `<div class="chips">${cs.map((ct, i) => `<button class="chip ${i === CX ? 'on' : ''}" data-cx="${i}">${esc(ct.nome)}</button>`).join('')}</div>`;
    const ct = cs[CX] || cs[0], d = ct.D || {}, rb = d.rb || { it: [] }, l = rb.it || [];
    if (MODO !== 'fb' || !novaExt(ct)) { $('vRobos').innerHTML = h + `<div class="card"><p>${MODO !== 'fb' ? 'Entre com o login do MLF Sistema (aba Início) para controlar os robôs pelo celular.' : 'Atualize a extensão deste computador.'}</p></div>`; return; }
    const ativos = l.filter((a) => a.o), pausados = l.filter((a) => !a.o), comErro = l.filter((a) => a.e), aguard = fila().filter((x) => x.ci === CX && daTela(x.tp, GRUPOS_AP)).length;
    const novo = l.some((a) => a.u != null || a.p != null);
    h += `<div class="resumo3 rb4">
      <button class="mini g ${RB_F === 'on' ? 'sel' : ''}" data-rbf="on"><i>${IC.check}</i><span><small>Ativos</small><b>${ativos.length}</b></span></button>
      <button class="mini ${RB_F === 'off' ? 'sel' : ''}" data-rbf="off"><i>⏸</i><span><small>Pausados</small><b>${pausados.length}</b></span></button>
      <button class="mini ${comErro.length ? 'r' : ''} ${RB_F === 'er' ? 'sel' : ''}" data-rbf="er"><i>${IC.alert}</i><span><small>Com erro</small><b>${comErro.length}</b></span></button>
      <button class="mini" data-tab="vResolver"><i>${IC.clip}</i><span><small>Aguardando autorização</small><b>${aguard}</b></span></button></div>`;
    // emergência
    h += `<div class="card emg"><h3>🚨 EMERGÊNCIA</h3><div class="row2"><button class="btn ${rb.mlk ? 'ok' : 'r'}" data-emg="mlk:${rb.mlk ? 'religar' : 'parar'}">${rb.mlk ? '▶ Religar Mercado Livre' : '⏹ Parar Mercado Livre'}</button><button class="btn ${rb.spk ? 'ok' : 'r'}" data-emg="spk:${rb.spk ? '0' : '1'}">${rb.spk ? '▶ Retomar Shopee' : '⛔ Parar Shopee'}</button></div><p class="hint2">Parar ML desliga todas as rotinas do Mercado Livre e pausa as cópias. Parar Shopee trava todas as alterações na Shopee até você retomar.</p></div>`;
    // v5.12: Gerente orquestrador (fila central com prioridade)
    if (rb.oq) { const o = rb.oq, AC = { rodar: '▶', repetir: '🔁', duplicar: '📑' };
      h += `<div class="card orq"><div class="rbh"><span class="rbd ${o.o ? 'g' : ''}"></span><b>🧠 Gerente orquestrador</b><button class="sw ${o.o ? 'on' : ''}" data-au="orquestrador" data-on="${o.o}" aria-label="${o.o ? 'Pausar' : 'Ligar'}"><i></i></button></div>
        <small class="rbdesc">Um robô por vez em cada loja, por prioridade. Repete quem falhou. Tempo livre ${o.d ? 'vira duplicação de anúncios' : 'fica parado (duplicar no tempo livre está desligado)'}.</small>
        <div class="rbk"><span><small>Shopee agora</small><b>${o.ag ? esc(o.ag.n) : o.o ? 'livre' : '—'}</b></span><span><small>Mercado Livre agora</small><b>${o.ml ? esc(o.ml) : 'livre'}</b></span><span><small>IA agora</small><b>${o.ia ? esc(o.ia) : 'livre'}</b></span><span><small>Próximo</small><b>${o.px && o.px[0] ? esc(o.px[0].n) : '—'}</b></span><span><small>Tempo livre hoje</small><b>${o.oc} min</b></span></div>
        ${(o.fq || []).length ? `<p class="hint2">⏳ Na fila: ${o.fq.map((x) => esc(x.n)).join(' · ')}</p>` : ''}
        ${(o.lg || []).length ? `<div class="orql">${o.lg.map((x) => `<p>${AC[x.a] || '•'} <b>${esc(ha(x.at))}</b> ${esc(x.j)} — ${esc(x.m)}</p>`).join('')}</div>` : ''}</div>`; }
    if (!novo) h += `<p class="hint2">Última e próxima execução e os erros por robô aparecem depois que a extensão deste computador for atualizada (6.9.24).</p>`;
    // lista
    const filt = l.filter((a) => (!RB_F || (RB_F === 'on' ? a.o : RB_F === 'off' ? !a.o : a.e)));
    const grupos = {}; for (const a of filt) (grupos[a.g] = grupos[a.g] || []).push(a);
    const quandoP = (t) => (!t ? '—' : t - Date.now() < 60e3 ? 'agora' : diaHora(t));
    h += Object.entries(grupos).map(([g, ls]) => `<div class="sec">${esc(g)} (${ls.filter((a) => a.o).length}/${ls.length})</div>` + ls.map((a) => `<div class="card rbc${a.e ? ' err' : ''}${a.o ? '' : ' off'}">
      <div class="rbh"><span class="rbd ${a.e ? 'r' : a.o ? 'g' : ''}"></span><b>${esc(a.n)}</b>${a.r ? '<span class="tag w">mexe na loja</span>' : ''}<button class="sw ${a.o ? 'on' : ''}" data-au="${esc(a.i)}" data-on="${a.o}" aria-label="${a.o ? 'Pausar' : 'Ligar'}"><span></span><i></i></button></div>
      ${a.d ? `<small class="rbdesc">${esc(a.d)}</small>` : ''}
      <div class="rbk"><span><small>Última execução</small><b>${a.u ? esc(ha(a.u)) : a.ag ? '—' : 'sob demanda'}</b></span><span><small>Próxima</small><b>${a.o ? (a.p ? esc(quandoP(a.p)) : a.ag ? '—' : 'quando acontece') : 'pausado'}</b></span><span><small>Situação</small><b class="${a.e ? 'tr' : a.o ? 'tg' : ''}">${a.e ? 'erro' : a.o ? 'ativo' : 'pausado'}</b></span></div>
      ${a.e ? `<p class="rberr">⚠️ ${esc(quando(a.e.at))}: ${esc(a.e.m)}</p>` : ''}</div>`).join('')).join('') || vazio('Nenhum robô neste filtro.');
    h += `<div class="row2" style="margin-top:10px"><button class="btn s" data-tab="vErros">⚠️ Ver todos os erros</button><button class="btn s" data-tab="vAgenda">📅 Agenda do gerente</button></div>`;
    $('vRobos').innerHTML = h;
  }

  // ---------- Agenda (Central 5.2) ----------
  const hm = (t) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
  const diaHora = (t) => { if (!t) return '—'; const d = new Date(t), hoje = new Date(), am = new Date(); am.setDate(hoje.getDate() + 1); return d.toDateString() === hoje.toDateString() ? 'hoje ' + hm(t) : d.toDateString() === am.toDateString() ? 'amanhã ' + hm(t) : d.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  const VIA = { a: 'no horário', m: 'rodada agora', p: 'pulada (computador desligado)' };
  function agenda() {
    const cs = contas();
    let h = `<div class="pg"><h1>Agenda</h1><p>Tarefas que o gerente repete no mesmo horário.</p></div>`;
    if (!cs.length) { $('vAgenda').innerHTML = h + vazio('Sem dados ainda.'); return; }
    if (MODO !== 'fb' || !cs.some(novaExt)) { $('vAgenda').innerHTML = h + `<div class="card"><h3>AGENDA AO VIVO</h3><p>${MODO !== 'fb' ? 'Entre com o login do MLF Sistema (aba Início) para ver e pausar a agenda de cada computador sem fechar a Central.' : 'Atualize a extensão MLF BRASIL para a 6.3.0 ou mais nova.'}</p></div>`; return; }
    const multi = cs.length > 1;
    // resumo de todas as contas
    const todas = cs.flatMap((ct, ci) => ((ct.D || {}).ag || []).map((t) => ({ ...t, ci, nome: ct.nome })));
    const ativas = todas.filter((t) => t.a), prox = ativas.filter((t) => t.p).sort((x, y) => x.p - y.p)[0];
    const erros = cs.flatMap((ct) => ((ct.D || {}).agh || []).filter((e) => !e.ok && Date.now() - e.at < 24 * 36e5));
    h += `<div class="resumo3" style="margin-bottom:12px"><div class="mini g"><i>${IC.check}</i><span><small>Ativas</small><b>${ativas.length}</b></span></div><div class="mini"><i>${IC.cal}</i><span><small>Pausadas</small><b>${todas.length - ativas.length}</b></span></div><div class="mini" style="${erros.length ? 'border-color:rgba(239,68,68,.45)' : ''}"><i style="${erros.length ? 'color:#f87171' : ''}">${IC.alert}</i><span><small>Erros (24 h)</small><b>${erros.length}</b></span></div></div>`;
    if (prox) h += `<div class="card" style="border-color:rgba(59,130,246,.45)"><h3>PRÓXIMA</h3><p><b>${esc(diaHora(prox.p))}</b> · ${esc(prox.t)}${multi ? ' · ' + esc(prox.nome) : ''}</p></div>`;
    cs.forEach((ct, ci) => {
      const d = ct.D || {}, ag = d.ag || [];
      if (multi) h += `<div class="pc-host">${IC.gear} ${esc(ct.nome)}${online(ct) ? '' : ' · sem sinal ' + ha(ct.at) + ' (as ações chegam quando o computador ligar)'}</div>`;
      if (!ag.length) { h += vazio('Nenhuma tarefa agendada neste computador.'); return; }
      // agrupa o mesmo pedido em vários horários
      const grupos = new Map();
      for (const t of ag) { const k = t.t + '|' + String(t.q || '').replace(/ às .*$/, ''); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(t); }
      for (const g of grupos.values()) {
        const t0 = g[0], todasPausadas = g.every((t) => !t.a);
        h += `<div class="card agrow"${todasPausadas ? ' style="opacity:.72"' : ''}><div class="cardhead"><h4>${esc(t0.t)}</h4>${todasPausadas ? '<span class="tag w">Pausada</span>' : '<span class="tag g">Ativa</span>'}</div>
          <small>${esc(String(t0.q || '').replace(/ às .*$/, ''))}${t0.f ? ' · faz: ' + esc(t0.f) : ''}</small>`
          + g.sort((x, y) => String(x.h).localeCompare(String(y.h))).map((t) => `<div class="kv" style="align-items:center"><span><b style="color:var(--text)">${esc(t.h)}</b><br><small>${t.a ? 'próxima ' + esc(diaHora(t.p)) : 'pausada'}${t.u ? ` · última ${t.u.ok ? '✅' : '⚠️'} ${esc(quando(t.u.at))}` : ''}</small>${t.u && t.u.r ? `<small style="color:${t.u.ok ? 'var(--muted)' : '#fca5a5'}">${esc(String(t.u.r).slice(0, 140))}</small>` : ''}</span>
            <span class="row3" style="margin:0;min-width:180px"><button class="btn s" data-ci="${ci}" data-ag="${esc(t.i)}:rodar">▶ Agora</button><button class="btn ${t.a ? 'w' : 'ok'}" data-ci="${ci}" data-ag="${esc(t.i)}:${t.a ? 'pausar' : 'retomar'}">${t.a ? '⏸ Pausar' : '⏵ Retomar'}</button><button class="btn s" data-ci="${ci}" data-ag="${esc(t.i)}:apagar">🗑</button></span></div>`).join('')
          + (g.length > 1 ? `<div class="row2" style="margin-top:8px"><button class="btn s" data-ci="${ci}" data-agg="${esc(g.map((t) => t.i).join(','))}:pausar">⏸ Pausar todos os horários</button><button class="btn s" data-ci="${ci}" data-agg="${esc(g.map((t) => t.i).join(','))}:retomar">⏵ Retomar todos</button></div>` : '') + '</div>';
      }
    });
    // histórico curto
    const hist = cs.flatMap((ct) => ((ct.D || {}).agh || []).map((e) => ({ ...e, nome: ct.nome }))).sort((x, y) => y.at - x.at).slice(0, 10);
    if (hist.length) h += sec('Últimas execuções') + hist.map((e) => `<div class="card"><p>${e.ok ? '✅' : '❌'} <b>${esc(e.t)}</b> · ${esc(e.h)} · ${esc(quando(e.at))}${multi ? ' · ' + esc(e.nome) : ''}</p><p class="hint2" style="margin:2px 0 0">${esc(VIA[e.v] || '')}</p>${!e.ok && e.e ? `<p style="color:#fca5a5">${esc(e.e)}</p>` : ''}${!e.ok && e.o ? `<p class="hint2">📍 Onde: ${esc(e.o)}</p>` : ''}</div>`).join('');
    // nova tarefa
    h += sec('Nova tarefa') + `<div class="card">${multi ? `<div class="chips">${cs.map((ct, i) => `<button class="chip ${i === CX ? 'on' : ''}" data-cx="${i}">${esc(ct.nome)}</button>`).join('')}</div>` : ''}<textarea class="f" id="fAg" rows="2" placeholder='Ex.: rode o olist todo dia às 07:00 e às 14:00 · dias úteis às 8h gera as notas da Shopee'></textarea><button class="btn" data-a2="agc" style="width:100%;margin-top:8px">⏰ Agendar${multi ? ' em ' + esc((cs[CX] || cs[0]).nome) : ''}</button><p class="hint2">O gerente confirma o que entendeu no Telegram.</p></div>`;
    $('vAgenda').innerHTML = h;
  }

  // ---------- Central 5.5: meta de anúncios (ex.: chegar a 2.000 anúncios em 7 dias) ----------
  const MTA_ST = { ativa: ['em andamento', 'g'], pausada: ['pausada', 'w'], concluida: ['✅ meta batida', 'g'], encerrada: ['prazo acabou', 'w'], cancelada: ['cancelada', 'w'] };
  // ---------- Central 5.9: aba Crescer (meta do mês, orçamento de Ads, calendário, concorrência, aprendizado) ----------
  const SIT = { batida: ['Meta batida', 'g'], adiantado: ['Adiantado', 'g'], no_ritmo: ['No ritmo', 'g'], atrasado: ['Atrasado', 'w'], muito_atrasado: ['Bem atrasado', 'r'] };
  const PORTE = { grande: ['Grande', 'r'], media: ['Média', 'w'], pequena: ['Pequena', ''] };
  const ddmm = (s) => `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}`;
  const emQuando = (n) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n > 0 ? `em ${n} dias` : n === -1 ? 'ontem' : `há ${-n} dias`);
  const barra = (pct, marca, cor) => `<div class="gbar"><i style="width:${Math.max(0, Math.min(100, pct || 0))}%;${cor ? 'background:' + cor : ''}"></i>${marca != null ? `<s style="left:${Math.max(0, Math.min(100, marca))}%"></s>` : ''}</div>`;
  let CR_ABERTA = '';
  function metaResumo(m) { // cartão pequeno para o Início
    if (!m || !m.mf) return '';
    const s = SIT[m.sit] || ['—', ''];
    return `<button class="card gmeta" data-tab="vCresc"><div class="cardhead"><h4>🎯 Meta de ${esc(m.nm || 'do mês')}</h4><span class="tag ${s[1]}">${s[0]}</span></div>
      <p><b>${money0(m.fat)}</b> de ${money0(m.mf)} · ${Math.round((m.fat || 0) / m.mf * 100)}% com ${m.tp}% do mês</p>${barra((m.fat || 0) / m.mf * 100, m.tp)}
      <small>${m.sit === 'batida' ? 'Meta batida!' : `Precisa de ${money0(m.pd)}/dia · no ritmo atual fecha em ${money0(m.proj)}`}</small></button>`;
  }
  const CSK_AB = {};
  // Central 5.13: mapa de nicho por categoria principal — junta as contas e sugere a divisão
  function nichoSugere(contas) {
    const cand = contas.map((c) => c.cats.filter((x) => x.fat > 0 || x.ped > 0).slice(0, 4));
    let best = null;
    const rec = (i, usados, soma, esc0) => {
      if (i === contas.length) { if (!best || soma > best.soma) best = { soma, esc: esc0.slice() }; return; }
      const ops = cand[i].filter((x) => !usados.has(x.id));
      if (!ops.length) { esc0.push(null); rec(i + 1, usados, soma, esc0); esc0.pop(); return; }
      for (const x of ops) { esc0.push(x); usados.add(x.id); rec(i + 1, usados, soma + x.fat, esc0); esc0.pop(); usados.delete(x.id); }
    };
    rec(0, new Set(), 0, []);
    return best ? best.esc : [];
  }
  function nichoCard(com) {
    const contas = com.filter((x) => x.g.ni && (x.g.ni.c || []).length).map(({ ct, g }) => {
      const n = g.ni, tot = n.t[0] || 0;
      return { nome: n.nm || ct.nome, dias: n.d, tot, ped: n.t[1], uv: n.t[2], cats: n.c.map(([id, nome, an, cv, uv, ped, fat, lu, fc, sub]) => ({ id, nome, an, cv, uv, ped, fat: +fat || 0, lu, fc, sub: sub || [], pct: tot > 0 ? (+fat || 0) / tot : 0, conv: uv > 0 ? ped / uv : null })) };
    });
    if (!contas.length) return '';
    const pc = (v) => Math.round(v * 100) + '%', cv = (v) => (v == null ? '—' : (v * 100).toFixed(1).replace('.', ',') + '%');
    let h = `<div class="card"><div class="cardhead"><h4>🧭 Nicho por categoria (últimos 30 dias)</h4></div>`;
    for (const c of contas) {
      h += `<div style="margin:8px 0 4px"><b>${esc(c.nome)}</b> <small style="color:var(--muted)">${money0(c.tot)} · ${c.ped} pedido(s) · conversão ${cv(c.uv > 0 ? c.ped / c.uv : null)}</small></div>`;
      h += c.cats.slice(0, 5).map((x) => `<div class="kv"><span>${esc(x.nome)}<br><small style="color:var(--muted)">${x.an} anúncio(s), ${x.cv} com venda · conversão ${cv(x.conv)}${x.fc > 0 ? ` · lucro antes do Ads ${money0(x.lu)}${x.fc < x.fat * 0.7 ? ' (custo em parte)' : ''}` : ''}</small></span><b>${pc(x.pct)}<small style="display:block;font-weight:600">${money0(x.fat)}</small></b></div>`).join('');
    }
    if (contas.length < 2) return h + `<small>Conecte as outras contas à Central (extensão atualizada em cada navegador) para o sistema sugerir a divisão de nicho entre elas.</small></div>`;
    const esc0 = nichoSugere(contas);
    const linhas = contas.map((c, i) => ({ c, x: esc0[i] })).filter((l) => l.x).sort((a, b) => b.x.pct - a.x.pct);
    h += `<div style="margin-top:12px"><b style="font-size:14px">Sugestão de divisão</b><small style="display:block;color:var(--muted)">Cada conta fica com a categoria em que já fatura mais, sem repetir categoria entre contas. Nichar uma conta por vez, nesta ordem (a primeira é a de menor risco):</small></div>`;
    linhas.forEach(({ c, x }, k) => {
      const fora = c.tot - x.fat, resto = c.cats.filter((y) => y.id !== x.id), uvR = resto.reduce((s, y) => s + (+y.uv || 0), 0), pedR = resto.reduce((s, y) => s + (+y.ped || 0), 0);
      const outras = contas.filter((o) => o !== c).map((o) => ({ o, y: o.cats.find((y) => y.id === x.id) })).filter((z) => z.y && z.y.uv > 0);
      h += `<div class="kv" style="align-items:flex-start"><span><b>${k + 1}º · ${esc(c.nome)} → ${esc(x.nome)}</b><br><small style="color:var(--muted)">Já é ${pc(x.pct)} do faturamento da conta${x.pct < 0.3 ? ' (vocação fraca: confira se vale)' : ''}. Conversão nela ${cv(x.conv)} × ${cv(uvR > 0 ? pedR / uvR : null)} no resto da conta.`
        + (x.sub.length ? ` Mundos de compra: ${x.sub.slice(0, 3).map((s) => esc(s[0])).join(', ')}.` : '')
        + (fora > 0 ? ` Fora do nicho: ${money0(fora)} (${pc(c.tot > 0 ? fora / c.tot : 0)}) — novos anúncios dessas categorias passariam para a conta certa.` : '')
        + (outras.length ? ` Mesma categoria nas outras contas: ${outras.map(({ o, y }) => `${esc(o.nome)} ${cv(y.conv)}`).join(' · ')}.` : '')
        + `</small></span></div>`;
    });
    const sem = contas.filter((c, i) => !esc0[i]);
    if (sem.length) h += `<small style="display:block">Sem categoria livre para: ${sem.map((c) => esc(c.nome)).join(', ')} (as categorias delas já ficaram com outra conta).</small>`;
    return h + `<small style="display:block;margin-top:8px">Faturamento e lucro: pedidos da API oficial (lucro só onde há custo cadastrado, antes do Ads). Visitas e pedidos: coleta diária. Para medir o efeito, compare a conversão dos produtos da categoria na conta nichada com as outras contas, semana a semana.</small></div>`;
  }
  function crescer() {
    const cs = contas();
    let h = `<div class="pg"><h1>Crescer</h1><p>Meta do mês, orçamento de Ads, datas de campanha e concorrência.</p></div>`;
    const com = cs.map((ct, ci) => ({ ct, ci, g: (ct.D || {}).gr })).filter((x) => x.g);
    if (!com.length) { $('vCresc').innerHTML = h + vazio(cs.length ? 'Atualize a extensão MLF BRASIL para a 6.9.23 ou mais nova neste computador: a aba Crescer aparece na próxima atualização da Central.' : 'Sem dados ainda.'); return; }
    const multi = com.length > 1;
    h += nichoCard(com);
    for (const { ct, ci, g } of com) {
      if (multi) h += `<div class="sec">${esc(ct.nome)}</div>`;
      // Central 5.23: boletim do dia (dia fechado × média de 7 dias)
      if (g.bd) { const b = g.bd; const pc = (a, m) => (m > 0 ? ` <small style="color:${a >= m ? 'var(--ok,#1a7f37)' : 'var(--bad,#d33)'}">${a >= m ? '▲' : '▼'}${Math.abs(Math.round((a / m - 1) * 100))}%</small>` : '');
        h += `<div class="card"><div class="cardhead"><h4>📊 Boletim do dia</h4><span class="tag">${esc(String(b.d).slice(8, 10) + '/' + String(b.d).slice(5, 7))}</span></div>
        <div class="kv"><span>Pedidos</span><b>${b.p[0]}${pc(b.p[0], b.p[1])}</b></div><div class="kv"><span>Faturamento</span><b>${money(b.f[0])}${pc(b.f[0], b.f[1])}</b></div><div class="kv"><span>Visitas</span><b>${b.v[0]}${pc(b.v[0], b.v[1])}</b></div>
        ${(b.up || []).length ? `<p class="hint2">📈 ${b.up.map(esc).join(' · ')}</p>` : ''}${(b.dn || []).length ? `<p class="hint2">📉 ${b.dn.map(esc).join(' · ')}</p>` : ''}<p class="hint2">× média dos 7 dias antes · ${b.m || 0} mudança(s) no dia. Completo no Telegram: "boletim do dia".</p></div>`; }
      // Central 5.18.7: Mesa de decisão (o que resolver primeiro, em R$ de lucro por mês)
      { const ms = (ct.D || {}).mesa; if (ms && (ms.l || []).length) {
        const TP = { ruptura: '📦', ruptura_risco: '⏳', ads_prejuizo: '🔥', prejuizo: '🩸', escalar_ads: '🚀', criar_ads: '📣', duplicar: '🌱', conversao: '🛒', preco_alto: '🏷️', margem_baixa: '📉' };
        h += `<div class="card"><div class="cardhead"><h4>🎯 Mesa de decisão: o que fazer primeiro</h4><span class="tag ok">+${money0(ms.tot)}/mês</span></div>
        <p class="hint2">Todos os problemas e oportunidades da loja numa fila só, pelo <b>lucro</b> que cada ação deve trazer por mês × a confiança na conta. Etapa 1: só mostra, nenhum robô segue esta fila ainda. Conversão da loja ${String(ms.cv).replace('.', ',')}% · ROAS mediano ${String(ms.ro).replace('.', ',')}.</p>
        ${ms.l.map(([tp, , nm, g, c, cf, ac, pq, qm], i) => `<details class="mesa" style="border-top:1px solid var(--line,#e6e8ef);padding:8px 0"><summary style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;cursor:pointer;list-style:none"><span><b>${i + 1}. ${TP[tp] || '•'} ${esc(nm)}</b><br><small style="color:var(--muted)">${esc(ac)}</small></span><b style="white-space:nowrap;color:var(--ok,#1a7f37)">+${money0(g)}</b></summary>
          <div class="kv"><span>Por quê</span><b style="font-weight:500;text-align:right">${esc(pq)}</b></div>${c ? `<div class="kv"><span>Investe</span><b>${money0(c)}/mês</b></div>` : ''}<div class="kv"><span>Confiança</span><b>${cf}%</b></div><div class="kv"><span>Quem faz</span><b>${esc(qm)}</b></div></details>`).join('')}
        ${(ms.nv || []).length ? `<details class="mesa" style="border-top:1px solid var(--line,#e6e8ef);padding:8px 0"><summary style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;cursor:pointer;list-style:none"><span><b>🚫 Não compensa (${ms.nv.length})</b><br><small style="color:var(--muted)">a conta mostra que perde lucro</small></span></summary>${ms.nv.map(([nm, pd, pq]) => `<div class="kv"><span><b>${esc(nm)}</b><br><small style="color:var(--muted)">${esc(pq)}</small></span><b style="color:var(--bad,#d33);white-space:nowrap">−${money0(pd)}</b></div>`).join('')}</details>` : ''}
        ${ms.sc ? `<p class="hint2">⚠️ ${ms.sc} produto(s) que vendem estão sem Entrada no Catálogo de SKUs: o lucro deles é estimado (15%) e a confiança cai.</p>` : ''}<p class="hint2">Atualizado ${esc(ha(ms.at))} · estimativa: valores de lucro por mês, não de faturamento.</p></div>`;
      } }
      // Central 5.22: foco no SKU (intensificar vendas)
      if (g.fs && g.fs.length) h += `<div class="card"><div class="cardhead"><h4>🎯 Foco no SKU</h4><span class="tag">${g.fs.length} ligado(s)</span></div>${g.fs.map((f) => `<div class="kv"><span><b>${esc(f.s)}</b> · dia ${f.d} de ${f.n}${f.m === 'conteudo' ? ' · só conteúdo (sem tração)' : f.m === 'seguro' ? ' · modo seguro (vaca leiteira)' : ''}<br><small style="color:var(--muted)">${esc(f.v)}<br>${esc(f.p)}</small></span></div>`).join('')}<p class="hint2">Peça no assistente: "como está o foco do SKU" ou "encerra o foco do SKU". Preços de tração aparecem em Aprovações.</p></div>`;
      // Central 5.21: análise das fotos (IA de visão)
      if (g.ft && (g.ft.l || []).length) {
        const cor = (n) => n >= 7.5 ? 'tg' : n >= 6 ? '' : 'tr';
        h += `<div class="card"><div class="cardhead"><h4>📸 Fotos dos anúncios</h4><span class="tag ${g.ft.m >= 7 ? 'ok' : 'w'}">média ${String(g.ft.m).replace('.', ',')}/10</span></div><p class="hint2">${g.ft.n} anúncio(s) analisado(s) pela IA de visão · ${g.ft.ruins} com nota abaixo de 6${g.ft.err ? ` · ❌ ${g.ft.err} não mostram o produto certo/claro` : ''}${g.ft.reg ? ` · ⚠️ ${g.ft.reg} fora das regras` : ''}. Os piores:</p>${g.ft.l.map((x) => `<div class="kv" style="align-items:flex-start"><span>${esc(x.n)}${x.pc ? '' : ' <span class="tag tr">produto?</span>'}${x.rg ? ' <span class="tag w">regra</span>' : ''}<br><small style="color:var(--muted)">${esc(x.p)}</small></span><b class="${cor(x.nt)}">${String(x.nt).replace('.', ',')}</b></div>`).join('')}<small style="display:block;margin-top:6px">Pergunte no assistente: "como estão as fotos do SKU …" para ver tudo de um anúncio. Capas com nota baixa vão primeiro no teste de capa.</small></div>`;
      }
      // Central 5.19: pedidos não pagos recuperados pelo chat
      if (g.rp) h += `<div class="card"><div class="cardhead"><h4>💬 Pedidos não pagos: recuperação pelo chat</h4></div><div class="kv"><span>Últimos 7 dias<br><small style="color:var(--muted)">${g.rp.e} mensagem(ns) · ${g.rp.p} pagaram depois${g.rp.e ? ' (' + Math.round(g.rp.p / g.rp.e * 100) + '%)' : ''}</small></span><b class="tg">${money(g.rp.v)}</b></div>${g.rp.u ? `<small style="display:block">Última rodada ${esc(ha(g.rp.u.at))}: ${g.rp.u.m ? '⚠️ ' + esc(g.rp.u.m) : `${g.rp.u.a} não pago(s), ${g.rp.u.n} mensagem(ns)${g.rp.u.sc ? `, ${g.rp.u.sc} sem conversa no Duoke` : ''}${g.rp.u.er ? ' · ' + esc(g.rp.u.er) : ''}`}</small>` : ''}<small style="display:block;margin-top:6px">Uma mensagem gentil por pedido (1 h a 24 h depois de criado, 9h–21h), sem cupom. Desliga em Configurações → Automações.</small></div>`;
      // Central 5.18: o que falta saber dos SKUs (o sistema pede, você responde aqui ou na planilha do Catálogo)
      if (g.if && (g.if.l || []).length) {
        h += `<div class="card"><div class="cardhead"><h4>📋 O que falta saber dos seus SKUs</h4><span class="tag w">${g.if.n} info</span></div><p class="hint2">Informações que o sistema considera importantes para melhorar o anúncio e ainda não tem. Responda aqui ou baixe a planilha em Catálogo de SKUs → "Baixar planilha do que falta". ${g.if.t > g.if.l.length ? `Mostrando ${g.if.l.length} de ${g.if.t} SKUs (os de mais potencial).` : ''}</p>${g.if.l.map((x, i) => `<div class="kv" style="align-items:flex-start"><span><b>${esc(x.s)}</b>${x.a ? `<br><small style="color:var(--muted)">${esc(x.a)}</small>` : ''}<br><small>Falta: ${esc(x.f.map((f) => f[1]).slice(0, 5).join(', '))}${x.f.length > 5 ? '…' : ''}${x.q.length ? ` · ${x.q.length} pergunta(s) de cliente` : ''}</small></span><button class="btn s" data-iff="${ci}:${i}" style="flex:0 0 auto">Responder</button></div>`).join('')}</div>`;
      }
      // Central 5.16: ciclo de crescimento — potencial, falha e melhor ação (pelo que funcionou na loja)
      if (g.cl && (g.cl.t || []).length) {
        const FI = { vendas_caindo: '↘️', ctr_baixo: '👀', pouca_impressao: '🔎', clique_sem_venda: '🏷️', carrinho_sem_compra: '🛒', vendeu_parou: '📉', sem_exposicao: '🚫', saudavel: '✅' };
        const FN = { vendas_caindo: 'Vendas caindo', ctr_baixo: 'Muitas impressões, poucos cliques', pouca_impressao: 'Poucas impressões', clique_sem_venda: 'Muitos cliques, poucas vendas', carrinho_sem_compra: 'Muitos carrinhos, poucas compras', vendeu_parou: 'Vendeu e parou', sem_exposicao: 'Sem impressões nem cliques' };
        const ST = { ok: '<span class="tag g">funciona aqui</span>', testar: '<span class="tag">a testar</span>', manual: '<span class="tag w">decisão sua</span>', nao: '<span class="tag r">piorou aqui</span>' };
        h += `<div class="card"><div class="cardhead"><h4>🎯 Ciclo de crescimento: maior potencial</h4><span class="tag">${esc(ha(g.cl.at))}</span></div>${g.cl.t.map(([id, nm, sc, fa, ftx, ac, pt]) => `<div class="kv" style="align-items:flex-start"><span><b>${esc(nm)}</b><br><small style="color:var(--muted)">${fa ? (FI[fa] || '') + ' ' + esc(ftx || '') : 'sem diagnóstico ainda'}</small>${(ac || []).length ? `<br><small>→ ${esc(ac[0][0])} ${ST[ac[0][1]] || ''}</small>` : fa === 'saudavel' ? '<br><small>→ não mexer (vende na média)</small>' : ''}<br><small style="color:var(--muted)">procura ${pt.procura} · margem ${pt.margem} · estágio ${pt.estagio} · abaixo do potencial ${pt.gap}</small></span><b>${sc}</b></div>`).join('')}
          <details style="margin-top:8px"><summary style="cursor:pointer"><b style="font-size:13px">O que funciona para cada falha nesta loja</b></summary>${(g.cl.tb || []).map(([fa, l]) => `<div style="margin:6px 0"><b style="font-size:13px">${FI[fa] || ''} ${esc(FN[fa] || fa)}</b>${l.map(([t, st, ev]) => `<div class="kv" style="padding-left:12px"><span>${esc(t)}<br><small style="color:var(--muted)">${esc(ev)}</small></span>${ST[st] || ''}</div>`).join('')}</div>`).join('')}</details>
          <small>Nota de 0 a 100: procura (buscas, carrinho, impressões subindo) + margem + estágio do SKU + quanto está abaixo do que poderia. Os robôs pegam primeiro os de maior nota, usam primeiro a ação que já funcionou para a mesma falha e não repetem a que piorou.</small></div>`;
      }
      // Central 5.15: onde os anúncios estão falhando (diagnóstico antes de mexer)
      if (g.fa && (g.fa.g || []).length) {
        const FA = { ctr_baixo: ['👀', 'Muitas impressões, poucos cliques', 'foto ou título → trocar capa e título'], pouca_impressao: ['🔎', 'Poucas impressões', 'SEO ou relevância → revisar título, categoria e ficha'], clique_sem_venda: ['🏷️', 'Muitos cliques, poucas vendas', 'preço ou oferta → comparar concorrência e oferta'], carrinho_sem_compra: ['🛒', 'Muitos carrinhos, poucas compras', 'frete, preço ou confiança → revisar competitividade'], vendeu_parou: ['📉', 'Vendeu e parou', 'competitividade ou demanda → investigar histórico e concorrentes'], vendas_caindo: ['↘️', 'Vendas caindo', 'a causa vem junto → agir nela (exposição, clique, conversão, estoque ou avaliação)'], sem_exposicao: ['🚫', 'Sem impressões nem cliques', 'baixa exposição → investigar indexação e relevância'], saudavel: ['✅', 'Vendendo dentro da média', 'não mexer'] };
        h += `<div class="card"><div class="cardhead"><h4>🩺 Onde os anúncios estão falhando</h4><span class="tag">${esc(ha(g.fa.at))}</span></div>${g.fa.g.map(([t, n, l]) => { const x = FA[t] || ['•', t, '']; return `<details style="margin:6px 0"><summary class="kv" style="cursor:pointer"><span>${x[0]} <b>${esc(x[1])}</b><br><small style="color:var(--muted)">${esc(x[2])}</small></span><b>${n}</b></summary>${t === 'saudavel' ? '' : l.map(([id, nm, tx]) => `<div class="kv" style="padding-left:14px"><span>${esc(nm)}<br><small style="color:var(--muted)">${esc(tx)}</small></span></div>`).join('')}</details>`; }).join('')}<small>Últimos ${g.fa.d} dias, comparado com a mediana da sua loja. Os robôs de título, descrição, ficha e capa só mexem quando a falha é a deles; preço e oferta passam pela comparação com os concorrentes.</small></div>`;
      }
      // Central 5.13: palavras buscadas que faltam no título + teste de capa
      if (g.pw && (g.pw.it || []).length) {
        h += `<div class="card"><div class="cardhead"><h4>🔎 Palavras buscadas que faltam no título</h4></div>${g.pw.it.map(([nm, ks, pr]) => `<div class="kv"><span>${esc(nm)}<br><small style="color:var(--muted)">${ks.map(([k, v]) => `${esc(k)} (${Number(v).toLocaleString('pt-BR')} buscas)`).join(' · ')}${pr ? ` · posição medida em “${esc(pr)}”` : ''}</small></span></div>`).join('')}<small>${g.pw.n} anúncio(s) lidos pela API (Shopee Ads), ${g.pw.nf} com palavras faltando. O robô de títulos recebe essas palavras e usa as que descrevem o produto.${g.pw.e ? ' Último erro: ' + esc(g.pw.e) : ''}</small></div>`;
      } else if (g.pw && g.pw.e) h += `<div class="card"><small>🔎 Palavras buscadas: ${esc(g.pw.e)}</small></div>`;
      if (g.tc) h += `<div class="card"><small>🖼️ Teste de capa: ${g.tc.feitos} capa(s) nova(s) no ar · ${g.tc.fila} na fila da IA${g.tc.erros ? ` · ${g.tc.erros} com erro` : ''}. O resultado aparece em “O que funciona na sua loja” → Testes com sorteio.</small></div>`;
      // Central 5.12: estágio de vida dos SKUs + faixa da conta (só classificação)
      const csk = (ct.D || {}).cs;
      if (csk) {
        const EST = { vac: ['🐄', 'Vaca leiteira', 'curva A · proteger margem'], tra: ['🚀', 'Tração', 'curva B/C · escalar'], inc: ['🥚', 'Incubação', 'até 10 vendas · validar'], zum: ['🧟', 'Zumbi', 'parado 30+ dias'] };
        const ab = CSK_AB[ci] || '';
        h += `<div class="card csk"><div class="cardhead"><h4>🧬 Estágio dos SKUs</h4><span class="tag">${esc(ha(csk.at))}</span></div>
          <div class="kv"><span>Faixa da conta</span><b>${esc(csk.f.n)} · ${money0(csk.f.fat)} em 30 dias</b></div>
          <p class="hint2">Foco desta faixa: ${esc(csk.f.foco)}${csk.f.ant ? ` (mudou de ${esc(csk.f.ant)})` : ''}</p>
          <div class="csk-g">${Object.entries(EST).map(([k, e]) => `<button class="csk-b ${k}${ab === k ? ' on' : ''}" data-csk="${ci}:${k}"><span>${e[0]}</span><b>${(csk.c || {})[k] || 0}</b><small>${e[1]}</small></button>`).join('')}</div>
          ${ab ? `<div class="csk-l"><p class="hint2">${EST[ab][0]} ${EST[ab][1]}: ${EST[ab][2]}${((csk.c || {})[ab] || 0) > 10 ? ' · mostrando os 10 primeiros' : ''}</p>${((csk.l || {})[ab] || []).map((x) => `<div class="kv"><span><b>${esc(x.s)}</b><small>${esc(x.n)}</small></span><small>${esc(x.m || '')}</small></div>`).join('') || '<p class="hint2">Nenhum SKU aqui.</p>'}</div>` : ''}
          ${(csk.md || []).length ? `<p class="hint2">Mudaram de estágio: ${csk.md.map((x) => `${esc(x.s)} ${EST[x.de] ? EST[x.de][0] : ''}→${EST[x.pa] ? EST[x.pa][0] : ''}`).join(' · ')}</p>` : ''}
          ${csk.h ? (() => { const m = csk.h, se = m.serie || [], p0 = se[0], p1 = se[se.length - 1], dv = (i) => (p0 && p1 ? (p1[i] - p0[i] >= 0 ? '+' : '') + (p1[i] - p0[i]) : '');
            return `<div style="margin-top:8px"><b style="font-size:13px">📈 Evolução${se.length > 1 ? ` (${se.length} dia(s) de histórico)` : ''}</b>
              ${se.length > 1 ? `<div class="kv"><span>De ${esc(p0[0].slice(8, 10) + '/' + p0[0].slice(5, 7))} a ${esc(p1[0].slice(8, 10) + '/' + p1[0].slice(5, 7))}</span><b>🐄 ${dv(1)} · 🚀 ${dv(2)} · 🥚 ${dv(3)} · 🧟 ${dv(4)}</b></div>` : '<p class="hint2">O histórico começou agora: a evolução aparece a partir de amanhã.</p>'}
              <div class="kv"><span>Últimos 30 dias</span><b>${m.subiram30} subiram · ${m.viraramZumbi30} viraram zumbi · ${m.zumbiVoltou30} zumbi(s) voltaram</b></div>
              ${m.graduacao ? `<div class="kv"><span>Incubação que vira Tração em até 45 dias</span><b>${m.graduacao.pct}% (${m.graduacao.grad} de ${m.graduacao.de})</b></div>` : '<p class="hint2">A taxa de graduação da incubação aparece depois de 45 dias de histórico.</p>'}</div>`; })() : ''}
          <p class="hint2">${csk.ac ? `Robôs pelo estágio: ${[csk.ac.d ? 'pulverização só duplica Tração e Vaca leiteira' : '', csk.ac.z ? 'Zumbi fora do Shopee Ads' : '', csk.ac.v ? 'Vaca leiteira só muda com a sua aprovação' : ''].filter(Boolean).join(' · ')}.` : 'Os robôs ainda tratam todos os SKUs igual (regras pelo estágio desligadas).'}</p></div>`;
      }
      // meta
      const m = g.meta;
      if (m) {
        if (m.mf) {
          const s = SIT[m.sit] || ['—', ''];
          h += `<div class="card"><div class="cardhead"><h4>🎯 Meta de ${esc(m.nm)}</h4><span class="tag ${s[1]}">${s[0]}</span></div>
            <div class="gnum"><b>${money0(m.fat)}</b><span>de ${money0(m.mf)}</span><em>${Math.round((m.fat || 0) / m.mf * 100)}%</em></div>${barra((m.fat || 0) / m.mf * 100, m.tp)}
            <small>${m.ped || 0} pedidos · a marca mostra onde deveria estar hoje (${m.tp}% do mês)</small>
            ${m.ml ? `<div class="gnum s"><b>${money0(m.luc)}</b><span>de ${money0(m.ml)} de lucro depois dos Ads${m.lc ? '' : ' (parcial)'}</span><em>${Math.round((m.luc || 0) / m.ml * 100)}%</em></div>${barra((m.luc || 0) / m.ml * 100, m.tp, '#14b8a6')}` : ''}
            <div class="g4"><div><small>Ritmo atual</small><b>${money0(m.rd)}/dia</b></div><div><small>Precisa por dia</small><b class="${m.pd > m.rd * 1.05 ? 'tr' : 'tg'}">${money0(m.pd)}</b></div><div><small>Projeção</small><b>${money0(m.proj)}</b></div><div><small>Faltam</small><b>${money0(m.falta)}</b><small>${m.rest} dia(s)</small></div></div>
            ${(m.alv || []).length ? `<h3>O QUE COBRE A DIFERENÇA</h3>${m.alv.map(([t, p, v]) => `<div class="kv"><span>${esc(t)}<br><small style="color:var(--muted)">${esc(p)}</small></span><b class="tg">≈ +${money0(v)}</b></div>`).join('')}<small>Juntas: ≈ ${money0(m.cob)} de ${money0(m.gap)} que faltam pela projeção (efeito medido na sua loja, não é garantia).</small>` : ''}
            <div class="row2" style="margin-top:10px"><button class="btn s" ${reg(() => metaForm(m), ci)}>✏️ Mudar a meta</button></div></div>`;
        } else if (m.fat != null) {
          h += `<div class="card"><div class="cardhead"><h4>🎯 Meta de ${esc(m.nm)}</h4><span class="tag">sem meta</span></div><p>Até agora: <b>${money0(m.fat)}</b> em ${m.ped || 0} pedidos. No ritmo atual o mês fecha em <b>${money0(m.proj)}</b>.</p><div class="row2"><button class="btn ok" ${reg(() => metaForm(m), ci)}>🎯 Definir a meta do mês</button></div></div>`;
        } else if (m.err) h += `<div class="card"><h3>META DO MÊS</h3><p>${esc(m.err)}</p></div>`;
        // Central 5.12: raio-x do lucro do mês (de onde vem o número)
        const x = m.rx;
        if (x && x.fat) {
          const ln = (rot, v, cls, dica) => `<div class="kv"><span>${rot}${dica ? `<small>${esc(dica)}</small>` : ''}</span><b class="${cls || ''}">${v == null ? '—' : money0(v)}</b></div>`;
          const pct = (v) => (x.fat ? ` (${Math.round(v / x.fat * 100)}%)` : '');
          h += `<div class="card rx"><div class="cardhead"><h4>🔍 Raio-x do lucro · ${esc(m.nm)}</h4>${m.mg != null ? `<span class="tag ${m.mg >= 0 ? 'g' : 'r'}">margem ${String(Math.round(m.mg * 1000) / 10).replace('.', ',')}%</span>` : ''}</div>
            ${ln('Faturamento (Shopee)', x.fat, '', `${m.ped || 0} pedidos`)}
            ${ln('− Taxas da Shopee' + pct(x.tx), x.tx != null ? -x.tx : null, 'tr', x.txd ? `comissão ${money0(x.txd[0])} · serviço ${money0(x.txd[1])} · transação ${money0(x.txd[2])}${x.txd[3] ? ` · campanha ${money0(x.txd[3])}` : ''}${x.un ? ` · ${money(x.tx / x.un)} por unidade` : ''}` : 'comissão, serviço, transação e campanha')}
            ${x.af ? ln('− Afiliados' + pct(x.af), -x.af, 'tr') : ''}
            ${ln('− Frete que ficou com você' + pct(x.fr || 0), x.fr != null ? -x.fr : null, 'tr')}
            ${ln('− Custo dos produtos (Entrada)' + pct(x.cu || 0), x.cu != null ? -x.cu : null, 'tr', m.cv != null && m.cv < 100 ? `só das vendas com custo cadastrado (${m.cv}% das unidades)` : 'Entrada do Catálogo de SKUs × unidades')}
            ${ln('= Contribuição antes do Ads', x.ct, x.ct >= 0 ? 'tg' : 'tr')}
            ${ln('− Ads do mês' + pct(x.ad || 0), x.ad != null ? -x.ad : null, 'tr', x.af2 || '')}
            ${ln('= Lucro depois dos Ads', m.luc, (m.luc || 0) >= 0 ? 'tg' : 'tr', m.lc ? '' : 'estimado pela margem das vendas com custo cadastrado')}
            ${m.cv != null && m.cv < 100 ? `<p class="hint2">⚠️ ${100 - m.cv}% das unidades vendidas não têm Entrada no Catálogo de SKUs: o lucro é estimado.${(x.sc || []).length ? ' Maiores sem custo: ' + x.sc.map((y) => `${esc(y.s || y.n)} (${money0(y.r)})`).join(' · ') : ''}</p>` : ''}
            ${(x.ng || []).length ? `<h3>SKUs COM CONTRIBUIÇÃO NEGATIVA (antes do Ads)</h3>${x.ng.map((y) => `<div class="kv"><span><b>${esc(y.s || '—')}</b><small>${esc(y.n)} · ${y.u} un · vendeu ${money0(y.r)}</small></span><b class="tr">${money0(y.c)}</b></div>`).join('')}<p class="hint2">Vendem abaixo do custo + taxas: confira a Entrada e o preço desses SKUs.</p>` : ''}
            <p class="hint2">Pedido a pedido: Desempenho (no computador) → 📥 Extrato por pedido (Excel).</p>
          </div>`;
        }
      }
      // orçamento de Ads
      const o = g.orc;
      if (o) {
        h += `<div class="card"><div class="cardhead"><h4>📊 Orçamento de Ads · Shopee</h4><span class="tag ${o.teto ? 'r' : o.modo === 'a' ? 'g' : ''}">${o.teto ? 'Teto atingido' : o.modo === 'a' ? 'Automático' : 'Proposta'}</span></div>
          <div class="gnum"><b>${money0(o.gasto)}</b><span>gastos de ${money0(o.max)}${o.pct != null ? ` (${o.pct}% do ${esc(o.rot)})` : ' (valor fixo)'}</span><em>${o.cons != null ? o.cons + '%' : '—'}</em></div>${barra(o.cons, o.tp, '#f59e0b')}
          <div class="g4"><div><small>Saldo</small><b class="${o.teto ? 'tr' : 'tg'}">${money0(o.saldo)}</b></div><div><small>Limite de hoje</small><b>${money0(o.lim)}/dia</b></div><div><small>Reserva</small><b>${money0(o.res)}</b>${o.rl ? `<small>liberada: ${esc(o.rl)}</small>` : ''}</div><div><small>Distribuído</small><b>${money0(o.aloc)}/dia</b>${o.na > 1 ? `<small>${money0(o.na)} guardados</small>` : ''}</div></div>
          <div class="ggrp">${[['v', '🏆', 'Vencedores'], ['c', '🌱', 'Crescimento'], ['t', '🧪', 'Testes'], ['f', '⚠️', 'Sem retorno']].map(([k, e, n]) => `<span><i>${e}</i>${n}<b>${o.grp[k][0]}</b><small>${k === 'f' ? 'sugestão: pausar' : money0(o.grp[k][1]) + '/dia'}</small></span>`).join('')}</div>
          <small>Calculado ${ha(o.at)}. ${o.mud ? `${o.mud} campanha(s) com orçamento a mudar.` : 'Nenhuma mudança grande a fazer agora.'}</small>
          <div class="row2" style="margin-top:10px">${o.modo === 'p' && o.mud ? `<button class="btn ok" ${reg(() => confirma(`Aplicar os orçamentos propostos em ${o.mud} campanha(s) da Shopee Ads?` + imp([`total distribuído: ${money0(o.aloc)}/dia (limite de hoje ${money0(o.lim)}/dia)`, `saldo de Ads: ${money0(o.saldo)}`]), () => sendRaw({ action: 'x', op: 'orca', key: '-', s: '' }, 'Aplicar orçamentos de Ads')), ci)}>📊 Aplicar orçamentos</button>` : ''}<button class="btn s" ${reg(() => sendRaw({ action: 'x', op: 'orcr', key: '-', s: '' }, 'Recalcular orçamento de Ads'), ci)}>🔄 Recalcular</button></div></div>`;
      }
      // Central 5.26: resultado de cada mudança nos Ads + venda a mais
      if (g.am) {
        const a = g.am, IV = { traz: ['Paga', 'g'], nao_traz: ['Não paga', 'r'], duvida: ['Em dúvida', 'w'], sem_prova: ['Sem prova', ''], sem_custo: ['Falta Entrada', 'w'] };
        h += `<div class="card"><div class="cardhead"><h4>📐 Resultado dos Ads · Shopee</h4><span class="tag">${esc(ha(a.at))}</span></div>
          <div class="g4"><div><small>Melhoraram</small><b class="tg">${a.c[1]}</b></div><div><small>Pioraram</small><b class="tr">${a.c[2]}</b><small>${a.c[4]} desfeita(s)</small></div><div><small>Sem diferença</small><b>${a.c[3]}</b></div><div><small>Medindo</small><b>${a.c[0]}</b></div></div>
          ${a.l.map(([t, d, dia, ok, dif, desf, k]) => `<div class="kv" style="align-items:flex-start"><span><b>${esc(t)}</b><br><small style="color:var(--muted)">${esc(d)} · ${ddmm(dia)}${desf ? ' · voltou como era' : ''}</small>${!ok && !desf ? `<br><button class="btn s" style="margin-top:6px" ${reg(() => confirma('Voltar esta campanha como era antes da mudança?', () => sendRaw({ action: 'x', op: 'amd', key: k, s: '' }, 'Voltar campanha como era')), ci)}>↩️ Voltar como era</button>` : ''}</span><b class="${ok ? 'tg' : 'tr'}">${dif >= 0 ? '+' : '−'}${money(Math.abs(dif))}/dia</b></div>`).join('') || '<p class="hint2">Nenhuma mudança com resultado claro ainda. Cada uma leva de 7 a 10 dias para medir.</p>'}
          ${a.t && a.t[0] != null ? `<h3>O ANÚNCIO TROUXE VENDA A MAIS?</h3><p class="hint2">Ads = ${String(a.t[0]).replace('.', ',')}% de toda a venda da loja${a.t[1] != null ? ` (antes ${String(a.t[1]).replace('.', ',')}%)` : ''}</p>${a.i.map(([n, v, nv, tc, cu, ve]) => `<div class="kv" style="align-items:flex-start"><span>${esc(n)}<br><small style="color:var(--muted)">gasto ${money0(cu)} · venda total ${money0(ve)}${nv ? (nv === 'medido' ? ' · teste' : ' · indício') : ''}</small></span><span class="tag ${(IV[v] || ['', ''])[1]}">${(IV[v] || [v])[0]}</span></div>`).join('')}` : ''}</div>`;
      }
      // calendário
      const cal = g.cal || [];
      if (cal.length) {
        h += `<h3 class="tt2">🗓️ Datas de campanha</h3>`;
        for (const d of cal) {
          const pend = d.st.filter((x) => !x[4] && x[3] !== 'feito' && (x[3] === 'atrasado' || x[3] === 'hoje')).length;
          const pr = PORTE[d.p] || ['', ''], k = ci + ':' + d.u, aberta = CR_ABERTA === k || (!CR_ABERTA && d === cal.find((x) => x.f >= 0 && x.p !== 'pequena'));
          h += `<div class="card gcal${aberta ? ' on' : ''}"><button class="gcalh" ${reg(() => { CR_ABERTA = aberta ? '-' : k; render(); }, ci)}><span class="gd"><b>${ddmm(d.dia)}</b><small>${emQuando(d.f)}</small></span><span class="gn"><b>${esc(d.n)}</b><small>${esc(d.dc)}</small></span><span>${d.res ? `<span class="tag ${d.res[0] >= 0 ? 'g' : 'r'}">${d.res[0] >= 0 ? '+' : ''}${d.res[0]}%</span>` : d.f < 0 ? '<span class="tag">medindo</span>' : pend ? `<span class="tag w">${pend} pendente(s)</span>` : `<span class="tag ${pr[1]}">${pr[0]}</span>`}</span></button>`;
          if (aberta) {
            h += d.st.map(([id, t, q, est, auto]) => `<div class="gpasso ${est}">${auto ? '<span class="tag">auto</span>' : `<button class="gchk${est === 'feito' ? ' ok' : ''}" ${reg(() => sendRaw({ action: 'x', op: 'calp', key: `${d.u}|${id}|${est === 'feito' ? '0' : '1'}`, s: '' }, est === 'feito' ? 'Desmarcar passo' : 'Marcar passo como feito'), ci)} aria-label="Marcar">${est === 'feito' ? '✓' : ''}</button>`}<span>${esc(t)}</span><small class="${est === 'atrasado' ? 'tr' : ''}">${ddmm(q)}${est === 'atrasado' ? ' · atrasado' : est === 'hoje' ? ' · hoje' : ''}</small></div>`).join('');
            if ((d.pr || []).length) h += `<h3>PRODUTOS E DESCONTO MÁXIMO SEGURO</h3>${d.pr.map(([n, p, pct]) => `<div class="kv"><span>${esc(n)}<br><small style="color:var(--muted)">${money(p)}</small></span><b class="${pct ? 'tg' : 'tr'}">${pct == null ? '—' : pct ? 'até ' + pct + '%' : 'sem espaço'}</b></div>`).join('')}<small>Maior desconto em que o líquido na Shopee ainda cobre a Entrada.</small>`;
            if (d.rf != null) h += `<p style="margin-top:8px">${d.rf ? '🚀 Reforço de Ads preparado: aprove em Resolver → Campanhas.' : '⚠️ O reforço de Ads não pôde ser preparado.'}</p>`;
            if (d.res) h += `<p style="margin-top:8px">📊 ${money0(d.res[1])}/dia contra ${money0(d.res[2])}/dia nas 4 semanas antes · ${d.res[3]} pedidos.</p>`;
          }
          h += '</div>';
        }
      }
      // concorrência
      const c = g.cc;
      if (c) {
        h += `<div class="card"><div class="cardhead"><h4>🔎 Concorrência · Shopee</h4><span class="tag ${c.on ? 'g' : ''}">${c.on ? 'coleta ligada' : 'coleta desligada'}</span></div>
          <p>${c.n} de ${c.fila} anúncio(s) comparados · <b>${c.tf}</b> com algo a melhorar · hoje ${c.hoje}/${c.pd} buscas${c.mot ? ` · próxima: ${esc(c.mot)}` : ''}</p>
          ${(c.it || []).map((x) => `<div class="gcc"><div class="t"><b>${esc(x.n)}</b><small>busca “${esc(x.pal)}” · ${ha(x.at)}</small></div><div class="m"><span>${x.pos == null ? `<i class="tag w">fora dos ${x.lido}</i>` : `<i class="tag ${x.pos <= 10 ? 'g' : ''}">${x.pos}º</i>`}</span><span>${money(x.pm)} · rivais ${money(x.pr)}${x.gap != null ? ` <b class="${x.gap >= 15 ? 'tr' : x.gap <= -15 ? 'tg' : ''}">${x.gap > 0 ? '+' : ''}${x.gap}%</b>` : ''}</span><span>🚚 ${x.fg}/${x.rv}</span></div>${x.tf.length ? `<ul>${x.tf.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<small>Parecido com os concorrentes.</small>'}</div>`).join('')}
          <div class="row2" style="margin-top:10px"><button class="btn s" ${reg(() => sendRaw({ action: 'x', op: 'conc', key: '-', s: '' }, 'Pesquisar concorrência agora'), ci)}>🔎 Pesquisar o próximo agora</button></div></div>`;
      }
      // aprendizado
      if ((g.ap || []).length || (g.apP || []).length || (g.apT || []).length) {
        g.ap = g.ap || [];
        h += `<div class="card"><div class="cardhead"><h4>🧠 O que funciona na sua loja</h4></div>${g.ap.map(([n, q, mel, pio, lift, peso, pouco]) => `<div class="kv"><span>${esc(n)}<br><small style="color:var(--muted)">${mel} de ${q} melhoraram · ${pio} pioraram${pouco ? ` · ${pouco} com pouco movimento (fora da conta)` : ''}</small></span><b class="${lift >= 0.05 ? 'tg' : lift <= -0.05 ? 'tr' : ''}">${lift >= 0 ? '+' : ''}${Math.round(lift * 100)}%${peso && (mel || pio) ? `<small style="display:block;font-weight:600">${peso > 1.02 ? '↑ sobe no plano' : peso < 0.98 ? '↓ desce no plano' : '= igual'}</small>` : `<small style="display:block;font-weight:600">${peso ? 'sem resultado claro' : 'aguardando'}</small>`}</b></div>`).join('')}${(g.apT || []).length ? `<div style="margin-top:10px"><b style="font-size:13px">🧪 Testes com sorteio</b>${g.apT.map((t) => `<div style="font-size:13px;margin:4px 0">${esc(t)}</div>`).join('')}</div>` : ''}${(g.apP || []).length ? `<div style="margin-top:10px"><b style="font-size:13px">Anúncios parados (sem pedido antes da mudança)</b>${g.apP.map(([n, q, v]) => `<div class="kv"><span>${esc(n)}</span><b>${v} de ${q} voltaram a vender</b></div>`).join('')}</div>` : ''}<small>Medido por produto (mesmo SKU + cópias somados), contra os que não foram mexidos no mesmo período, com mais peso para os que vendem mais. "Melhoraram" e "pioraram" só contam quando a diferença é grande demais para ser acaso; anúncios com pouco movimento e os parados ficam fora do percentual.</small></div>`;
      }
    }
    $('vCresc').innerHTML = h;
  }
  function metaForm(m) {
    atual = { tipo: 'meta', item: m };
    $('dBody').innerHTML = `<div class="card"><h3>META DE ${esc(String(m.nm || '').toUpperCase())}</h3><p>Quanto você quer faturar (e lucrar, depois dos Ads) na Shopee este mês. Pode escrever 80000, 80.000 ou 80 mil.</p>
      <label class="fl">Faturamento do mês<input id="mFat" inputmode="numeric" value="${m.mf || ''}" placeholder="ex.: 80 mil"></label>
      <label class="fl">Lucro depois dos Ads (opcional)<input id="mLuc" inputmode="numeric" value="${m.ml || ''}" placeholder="ex.: 15 mil"></label></div>
      <div class="acts"><button class="btn ok" data-a="msave">🎯 Salvar a meta</button></div>`;
    mostra('vDet');
  }
  function metaCard(cs) {
    const l = cs.flatMap((ct, ci) => ((ct.D || {}).mta || []).map((x) => ({ ...x, ci })));
    if (!l.length) return '';
    return '<h3 class="tt2">🎯 Meta de anúncios</h3>' + l.map((x) => {
      const pct = Math.max(0, Math.min(100, Math.round(((x.at - x.i) / Math.max(1, x.a - x.i)) * 100)));
      const st = MTA_ST[x.s] || [x.s, 'w'];
      const dias = Math.max(0, Math.ceil((x.f - Date.now()) / 864e5));
      return `<div class="card"><div class="cardhead"><h4>${esc(x.n)} · ${x.l === 'ml' ? 'Mercado Livre' : 'Shopee'}</h4><span class="tag ${st[1]}">${st[0]}</span></div>
        <p style="margin-top:4px"><b>${x.at}</b> de <b>${x.a}</b> anúncios ativos · ${pct}% do caminho</p>
        <div style="height:8px;border-radius:6px;background:rgba(255,255,255,.08);margin:8px 0"><div style="height:8px;border-radius:6px;width:${pct}%;background:#22C55E"></div></div>
        <small>Cópias criadas: ${x.cr}${x.er ? ` · erros: ${x.er}` : ''} · hoje: ${x.h}${x.mh ? ` de ~${x.mh}` : ''}${x.s === 'ativa' ? ` · faltam ${dias} dia(s)` : ''}</small>
        ${x.mo ? `<p style="color:#fbbf24;margin-top:6px">${esc(x.mo)}</p>` : ''}${x.no ? `<small>${esc(x.no)}</small>` : ''}
        ${x.s === 'ativa' ? `<div class="row2" style="margin-top:8px"><button class="btn s" data-ci="${x.ci}" data-mta="pausar:${esc(x.c)}">⏸ Pausar</button></div>` : x.s === 'pausada' ? `<div class="row2" style="margin-top:8px"><button class="btn ok" data-ci="${x.ci}" data-mta="retomar:${esc(x.c)}">▶️ Retomar</button><button class="btn s" data-ci="${x.ci}" data-mta="cancelar:${esc(x.c)}">✖️ Cancelar</button></div>` : ''}</div>`;
    }).join('');
  }

  // ---------- Central 5.4: novos anúncios sugeridos no Shopee Ads (o Gerente sugere; você aprova) ----------
  const ADN_V = { escalar: 'Escalar', testar: 'Testar', novo: 'Produto novo' };
  const brl2 = (v) => 'R$ ' + (Math.round((+v || 0) * 100) / 100).toFixed(2).replace('.', ',');
  const nf1 = (v) => String(Math.round((+v || 0) * 10) / 10).replace('.', ',');
  function adnCard(cs) {
    const l = cs.flatMap((ct, ci) => ((ct.D || {}).adn || []).map((x) => ({ ...x, ci, nome: ct.nome })));
    if (!cs.some((ct) => Array.isArray((ct.D || {}).adn))) return '';
    const pend = l.filter((x) => x.s === 'pendente' || x.s === 'erro' || x.s === 'criando');
    const multi = cs.length > 1;
    let h = `<h3 class="tt2">📣 Novos anúncios sugeridos · Shopee Ads${pend.length ? ` (${pend.length})` : ''}</h3>`;
    if (!pend.length) return h + `<div class="card"><p>Nenhuma sugestão esperando você. O Gerente procura todo dia produtos sem campanha que valem anúncio.</p><div class="row2" style="margin-top:8px">${cs.map((ct, ci) => Array.isArray((ct.D || {}).adn) ? `<button class="btn s" data-ci="${ci}" data-adn="buscar:">🔎 Procurar agora${multi ? ' · ' + esc(ct.nome) : ''}</button>` : '').join('')}</div></div>`;
    return h + pend.slice(0, 8).map((x) => `<div class="card"><div class="cardhead"><h4>${esc(x.n)}</h4><span class="tag ${x.v === 'escalar' ? 'g' : 'w'}">${ADN_V[x.v] || esc(x.v)}</span></div>
      <small>${x.q} venda(s)/30 dias · preço ${brl2(x.p)} · lucro ${brl2(x.l)}/un${multi ? ' · ' + esc(x.nome) : ''}</small>
      <p style="margin-top:6px">Lance automático · meta de ROAS <b>${nf1(x.r)}</b> (equilíbrio ${nf1(x.e)}) · <b>${brl2(x.o)}/dia</b></p>${x.m ? `<small>${esc(x.m)}</small>` : ''}${x.er ? `<p style="color:#fca5a5;margin-top:6px">${esc(x.er)}</p>` : ''}
      ${x.s === 'criando' ? '<p style="margin-top:8px">⏳ criando…</p>' : `<div class="row2" style="margin-top:8px"><button class="btn ok" data-ci="${x.ci}" data-adn="ok:${esc(x.i)}">✅ ${x.s === 'erro' ? 'Tentar de novo' : 'Criar anúncio'}</button><button class="btn s" data-ci="${x.ci}" data-adn="nao:${esc(x.i)}">✖️ Recusar</button></div>`}</div>`).join('');
  }

  // ---------- Erros (Central 5.3): os erros não vão mais para o chat do Telegram ----------
  let SO_NL = true;
  function marcaErro(ci, op, id) {
    const ct = contas()[ci]; if (!ct || !ct.D || !Array.isArray(ct.D.er)) return;
    if (op === 'lido') ct.D.er.forEach((e) => { if (e.i === id) e.l = 1; });
    else if (op === 'tudo-lido') ct.D.er.forEach((e) => { e.l = 1; });
    else if (op === 'apagar') ct.D.er = ct.D.er.filter((e) => e.i !== id);
    else if (op === 'limpar') ct.D.er = [];
    setTimeout(render, 0);
  }
  const errosDe = () => contas().flatMap((ct, ci) => ((ct.D || {}).er || []).map((e) => ({ ...e, ci, nome: ct.nome })));
  function erros() {
    const cs = contas(), multi = cs.length > 1;
    let h = `<div class="pg"><h1>Erros</h1><p>Falhas dos robôs (vídeos, envios, pausas). Eles ficam aqui e não vão mais para o chat. No Telegram chega só o resumo do dia.</p></div>`;
    if (!cs.length) { $('vErros').innerHTML = h + vazio('Sem dados ainda.'); return; }
    if (!cs.some((ct) => Array.isArray((ct.D || {}).er))) { $('vErros').innerHTML = h + `<div class="card"><h3>ERROS</h3><p>Atualize a extensão MLF BRASIL para a 6.5.0 ou mais nova.</p></div>`; return; }
    const todos = errosDe().sort((x, y) => (y.ua || y.at) - (x.ua || x.at));
    const nl = todos.filter((e) => !e.l), hoje = todos.filter((e) => Date.now() - (e.ua || e.at) < 24 * 36e5);
    h += `<div class="resumo3" style="margin-bottom:12px"><div class="mini" style="${nl.length ? 'border-color:rgba(239,68,68,.45)' : ''}"><i style="${nl.length ? 'color:#f87171' : ''}">${IC.alert}</i><span><small>Não lidos</small><b>${nl.length}</b></span></div><div class="mini"><i>${IC.cal}</i><span><small>Últimas 24 h</small><b>${hoje.length}</b></span></div><div class="mini g"><i>${IC.check}</i><span><small>Total</small><b>${todos.length}</b></span></div></div>`;
    h += `<div class="chips"><button class="chip ${SO_NL ? 'on' : ''}" data-ern="1">Não lidos (${nl.length})</button><button class="chip ${SO_NL ? '' : 'on'}" data-ern="0">Todos (${todos.length})</button></div>`;
    const lista = (SO_NL ? nl : todos).slice(0, 60);
    if (!lista.length) h += vazio(SO_NL ? '✅ Nenhum erro novo.' : '✅ Nenhum erro registrado.');
    h += lista.map((e) => `<div class="card"${e.l ? ' style="opacity:.7"' : ' style="border-color:rgba(239,68,68,.35)"'}><div class="cardhead"><h4>${esc(e.t)}</h4>${e.n > 1 ? `<span class="tag w">${e.n}×</span>` : ''}</div>
      <small>${esc(quando(e.ua || e.at))}${e.n > 1 ? ' · primeira vez ' + esc(quando(e.at)) : ''}${multi ? ' · ' + esc(e.nome) : ''}</small>${e.m ? `<p style="color:#fca5a5;margin-top:6px;white-space:pre-wrap">${esc(e.m)}</p>` : ''}
      <div class="row2" style="margin-top:8px">${e.l ? '' : `<button class="btn s" data-ci="${e.ci}" data-er="lido:${esc(e.i)}">✔ Lido</button>`}<button class="btn s" data-ci="${e.ci}" data-er="apagar:${esc(e.i)}">🗑 Apagar</button></div></div>`).join('');
    if (todos.length) h += `<div class="row2" style="margin-top:6px">${nl.length ? '<button class="btn" data-erg="tudo-lido">✔ Marcar tudo como lido</button>' : ''}<button class="btn w" data-erg="limpar">🗑 Limpar a lista</button></div>`;
    $('vErros').innerHTML = h;
  }

  function badge() {
    const en = errosDe().filter((e) => !e.l).length, eb = $('erN'); if (eb) { eb.textContent = en > 99 ? '99+' : en; eb.hidden = !en; }
    const fl = fila().filter((x) => x.u <= 1); const n = fl.filter((x) => daTela(x.tp, GRUPOS_AP)).length, na = fl.filter((x) => daTela(x.tp, GRUPOS_AT)).length; const b = $('resN'); if (b) { b.textContent = n; b.hidden = !n; } const ba = $('atN'); if (ba) { ba.textContent = na; ba.hidden = !na; }
    const rbe = contas().reduce((t, ct) => t + (((ct.D || {}).rb || {}).it || []).filter((a) => a.e).length, 0); const br = $('rbN'); if (br) { br.textContent = rbe; br.hidden = !rbe; }
    const nm = msgsNaoLidas(); const s = $('sinoN'); if (s) { s.textContent = nm > 99 ? '99+' : nm; s.hidden = !nm; }
    const av = $('avatar'); if (av) av.textContent = iniciais();
    const st = $('statusText'); if (st) { const off = MODO === 'fb' && contas().length && !contas().some(online); st.classList.toggle('off', !!off); st.innerHTML = `<i></i>${off ? 'Sem sinal' : 'Central 5.11 Online'}`; }
  }
  // Central 5.28: o que estava aberto continua aberto depois de atualizar
  const chaveSum = (s) => s.textContent.replace(/\d+/g, '').trim();
  function render() {
    const v0 = $(ABA), ab = new Map(v0 ? [...v0.querySelectorAll('details')].map((e) => [e.querySelector('summary') ? chaveSum(e.querySelector('summary')) : '', e.open]) : []);
    desenhar();
    const v1 = $(ABA); if (v1 && ab.size) v1.querySelectorAll('details').forEach((e) => { const s = e.querySelector('summary'), k = s && chaveSum(s); if (k && ab.has(k)) e.open = ab.get(k); });
  }
  function desenhar() {
    REG = [];
    badge();
    if (ABA === 'vInicio') inicio(); else if (ABA === 'vResolver') resolver('vResolver'); else if (ABA === 'vAtend') resolver('vAtend'); else if (ABA === 'vRobos') robos(); else if (ABA === 'vLojas') lojas(); else if (ABA === 'vCresc') crescer(); else if (ABA === 'vAgenda') agenda(); else if (ABA === 'vErros') erros(); else if (ABA === 'vMsgs') mensagens(); else controle();
  }
  const ctl = (op, key, s, texto, rot) => sendRaw({ action: 'ctl', op, key: String(key || ''), s: String(s || ''), texto: texto || '' }, rot);

  // ---------- eventos ----------
  let DLINK = null;
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button, [data-command]'); if (!el) return;
    if (el.dataset.copiar) { try { navigator.clipboard.writeText(el.dataset.copiar); toast('📋 Copiado: ' + el.dataset.copiar); } catch (x) { /* sem permissão */ } return; }
    if (el.dataset.tab) { haptic(); if (el.dataset.tab !== ABA && (el.dataset.tab === 'vResolver' || el.dataset.tab === 'vAtend')) { SUB = ''; TOP = ''; FU = 0; SO_URG = false; } mostra(el.dataset.tab); return render(); }
    if (el.dataset.r != null) { const x = REG[+el.dataset.r]; if (!x) return; haptic(); usarConta(x.ci); return x.fn(); }
    if (el.dataset.cx != null) { usarConta(+el.dataset.cx); return render(); }
    if (el.dataset.iff) { const [ci, i] = el.dataset.iff.split(':').map(Number); const g = ((contas()[ci] || {}).D || {}).gr || {}; const x = ((g.if || {}).l || [])[i]; if (!x) return; haptic(); usarConta(ci); return iffDet(x, ci); }
    if (el.dataset.top) { const k = el.dataset.top, on = !!el.closest('.topico.on'); ABERTO.delete(k); ABERTO.delete('-' + k); ABERTO.add(on ? '-' + k : k); return render(); }
    if (el.dataset.fu != null) { FU = +el.dataset.fu || 0; SO_URG = FU === 1; return render(); }
    if (el.dataset.msgf != null) { MSGF = el.dataset.msgf; return render(); }
    if (el.dataset.msg) { const k = el.dataset.msg; if (MSGOPEN.has(k)) MSGOPEN.delete(k); else MSGOPEN.add(k); el.classList.toggle('aberta'); return; }
    if (el.dataset.sub) { haptic(); SUB = el.dataset.sub; TOP = ''; FU = 0; SO_URG = false; return render(); }
    if (el.dataset.tipo) { haptic(); TOP = el.dataset.tipo; FU = 0; SO_URG = false; return render(); }
    if (el.dataset.buscaLimpa) { BUSCA = ''; ['busca', 'buscaM'].forEach((i) => { const x = document.getElementById(i); if (x) x.value = ''; }); return render(); }
    if (el.dataset.fm != null) { FM = el.dataset.fm; return render(); }
    if (el.dataset.tema != null) { haptic(); return trocaTema(); }
    if (el.dataset.fx != null) { const ta = $('fFaca'); if (ta) { ta.value = el.dataset.fx; ta.focus(); } return; }
    if (el.dataset.rbf != null) { RB_F = RB_F === el.dataset.rbf ? '' : el.dataset.rbf; return render(); }
    if (el.dataset.atalho) { haptic(); FU = 0; SO_URG = false; FT = el.dataset.atalho; FM = ''; ABERTO.delete('-' + FT); ABERTO.add(FT); mostra(daTela(FT, GRUPOS_AT) ? 'vAtend' : 'vResolver'); return render(); }
    if (el.dataset.qa) {
      const k = el.dataset.qa, nome = { nfe: 'Gerar as NF-e pendentes pela Shopee', desp: 'Organizar o envio e gerar as etiquetas dos pedidos com nota', etq: 'Mandar no Telegram as etiquetas novas', olist: 'Rodar o Olist (corrigir NCM das notas pendentes)', med: 'Rodar o médico do sistema', cc: 'Analisar a capa de TODOS os anúncios duplicados pelo sistema (as reprovadas aparecem para você aprovar a exclusão)' }[k] || k;
      return confirma(`${nome} em ${(contas()[CX] || {}).nome || 'este computador'}?`, () => ctl('qa', k, '', '', nome));
    }
    if (el.dataset.emg) { const [op, s] = el.dataset.emg.split(':'); const t = { 'mlk:parar': 'PARAR todo o Mercado Livre (rotinas e cópias)', 'mlk:religar': 'Religar o Mercado Livre', 'spk:1': 'PARAR a Shopee (botão de emergência)', 'spk:0': 'Retomar a Shopee' }[el.dataset.emg]; return confirma(t + '?', () => ctl(op, '', s, '', t)); }
    if (el.dataset.mta) { const ci = +el.dataset.ci || 0; usarConta(ci); const i = el.dataset.mta.indexOf(':'); const op = el.dataset.mta.slice(0, i), conta = el.dataset.mta.slice(i + 1);
      const ct = contas()[ci], x = ct && ct.D && (ct.D.mta || []).find((y) => y.c === conta);
      const rot = { pausar: 'Pausar a meta de anúncios', retomar: 'Retomar a meta de anúncios', cancelar: 'Cancelar a meta de anúncios' }[op];
      const faz = () => { if (x) x.s = op === 'pausar' ? 'pausada' : op === 'retomar' ? 'ativa' : 'cancelada'; render(); ctl('mta', conta, op, '', rot); };
      return op === 'cancelar' ? confirma(rot + '? Os anúncios já criados continuam no ar.', faz) : faz(); }
    if (el.dataset.adn) { const ci = +el.dataset.ci || 0; usarConta(ci); const i = el.dataset.adn.indexOf(':'); const op = el.dataset.adn.slice(0, i), id = el.dataset.adn.slice(i + 1);
      if (op === 'buscar') return ctl('adn', '', 'buscar', '', 'Procurar novos anúncios');
      const ct = contas()[ci], x = ct && ct.D && (ct.D.adn || []).find((y) => y.i === id);
      if (op === 'ok') return confirma(`Criar no Shopee Ads o anúncio de "${x ? x.n : id}"? Começa a gastar hoje.` + (x ? imp([`orçamento ${brl2(x.o)}/dia (até ${brl2(x.o * 30)} em 30 dias)`, `meta de ROAS ${nf1(x.r)} (equilíbrio ${nf1(x.e)})`, `lucro ${brl2(x.l)} por unidade · ${x.q} venda(s) em 30 dias`]) : ''), () => { if (x) x.s = 'criando'; render(); ctl('adn', id, 'ok', '', 'Criar anúncio'); });
      if (x) x.s = 'recusada'; render(); return ctl('adn', id, 'nao', '', 'Recusar sugestão'); }
    if (el.dataset.ern != null) { SO_NL = el.dataset.ern === '1'; return render(); }
    if (el.dataset.er) { usarConta(+el.dataset.ci || 0); const i = el.dataset.er.indexOf(':'); const op = el.dataset.er.slice(0, i), id = el.dataset.er.slice(i + 1); marcaErro(+el.dataset.ci || 0, op, id); return ctl('er', id, op, '', op === 'lido' ? 'Erro lido' : 'Apagar erro'); }
    if (el.dataset.erg) { const op = el.dataset.erg; const rot = op === 'limpar' ? 'Limpar a lista de erros' : 'Marcar todos os erros como lidos'; return confirma(rot + '?', () => contas().forEach((ct, ci) => { if (((ct.D || {}).er || []).length) { usarConta(ci); marcaErro(ci, op); ctl('er', '', op, '', rot); } })); }
    if (el.dataset.ci != null && (el.dataset.ag || el.dataset.agg)) usarConta(+el.dataset.ci);
    if (el.dataset.agg) { const i = el.dataset.agg.lastIndexOf(':'); const ids = el.dataset.agg.slice(0, i).split(','), a = el.dataset.agg.slice(i + 1); const rot = (a === 'pausar' ? 'Pausar' : 'Retomar') + ` ${ids.length} horário(s)`; return confirma(rot + '?', () => ids.forEach((id) => ctl('ag', id, a, '', rot))); }
    if (el.dataset.ag) { const i = el.dataset.ag.lastIndexOf(':'); const id = el.dataset.ag.slice(0, i), a = el.dataset.ag.slice(i + 1); const t = (((contas()[CX] || {}).D || {}).ag || []).find((x) => x.i === id) || {}; const rot = { rodar: 'Rodar agora', pausar: 'Pausar', retomar: 'Retomar', apagar: 'Apagar' }[a] + ': ' + (t.t || '') + ' ' + (t.h || ''); return a === 'pausar' || a === 'retomar' ? ctl('ag', id, a, '', rot) : confirma(rot + '?', () => ctl('ag', id, a, '', rot)); }
    if (el.dataset.csk) { const [ci, k] = el.dataset.csk.split(':'); CSK_AB[ci] = CSK_AB[ci] === k ? '' : k; render(); return; }
    if (el.dataset.au) { const on = el.dataset.on === '1'; const a = ((((contas()[CX] || {}).D || {}).rb || {}).it || []).find((x) => x.i === el.dataset.au) || {}; const rot = `${on ? 'Desligar' : 'Ligar'}: ${a.n || el.dataset.au}`; return on && !a.r ? ctl('au', el.dataset.au, '0', '', rot) : confirma(rot + '?', () => ctl('au', el.dataset.au, on ? '0' : '1', '', rot)); }
    if (el.dataset.a2 === 'refresh') { haptic(); if (MODO === 'fb') { contas().forEach((ct, i) => { if (online(ct)) filaEnviar({ v: 1, action: 'refresh' }, 'Atualizar dados', i); }); return atualizar(); } return sendRaw({ action: 'refresh' }); }
    if (el.dataset.a2 === 'agc') { const t = ($('fAg').value || '').trim(); if (!t) return alert('Escreva o que agendar e o horário. Ex.: rode o olist todo dia às 07:00 e às 14:00'); return confirma(`Agendar em ${(contas()[CX] || {}).nome}:\n"${t}"?`, () => ctl('agc', '', '', t, 'Agendar: ' + t.slice(0, 50))); }
    if (el.dataset.modelo) { haptic(); const t = el.dataset.modelo, cx = $('fCmd'); if (cx) { cx.value = t; cx.focus(); cx.scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('Ajuste o texto se precisar e toque em Enviar.'); return; } return confirma(`Enviar este comando?\n\n"${t}"`, () => send(t)); }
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
    if (el.dataset.fz != null) return tarefaSp(D.pl.fz[+el.dataset.fz]);
    if (el.dataset.info != null) return;
    if (el.dataset.hst != null) return respostaHist(D.apr.h[+el.dataset.hst]);
    if (el.dataset.apr != null) return aprendido(D.apr.a[+el.dataset.apr]);
    if (el.dataset.a === 'hc' && atual && atual.tipo === 'hst') { const t = ($('fCor').value || '').trim(); if (t.length < 5) return alert('Escreva como ele devia ter respondido.'); haptic(); return sendRaw({ action: 'x', op: 'hc', key: atual.item.k, s: '', texto: t }, 'Corrigir resposta: ' + atual.item.cl); }
    if (el.dataset.a === 'ad' && atual && atual.tipo === 'apr') { haptic(); return confirma('Desfazer este aprendizado? Ele sai do banco do Atendente.', () => sendRaw({ action: 'x', op: 'ad', key: atual.item.k, s: '' }, 'Desfazer aprendizado')); }
    if (el.dataset.df != null) return dataForte(D.cam.df);
    if (el.dataset.a === 'msave' && atual && atual.tipo === 'meta') { haptic(); const f = ($('mFat') || {}).value || '', l = ($('mLuc') || {}).value || ''; if (!String(f).trim()) return toast('Escreva o faturamento do mês.'); return sendRaw({ action: 'x', op: 'meta', key: '-', s: '', texto: `${f}|${l}` }, 'Salvar meta do mês'); }
    if (['dfa', 'dfc', 'dfe'].includes(el.dataset.a) && atual && atual.tipo === 'df') { haptic(); const x = atual.item; const msg = { dfa: `Ligar o modo data forte?` + imp([`orçamento +${x.pct}% em ${x.n} campanha(s)`, `até ${money(x.ex)} a mais por dia (teto ${money(x.teto)})`, `vale até ${quando(x.fim)}; depois tudo volta ao normal`, x.roas ? 'muda a meta de ROAS (a Shopee pode tirar a Proteção ROAS)' : '']), dfc: 'Cancelar o plano de data forte?', dfe: 'Encerrar o modo data forte agora e voltar os orçamentos ao normal?' }[el.dataset.a]; return confirma(msg, () => sendRaw({ action: 'x', op: el.dataset.a, key: x.id, s: '' }, { dfa: 'Ligar data forte', dfc: 'Cancelar data forte', dfe: 'Encerrar data forte' }[el.dataset.a])); }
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

  // busca (topo e no Resolver): mostra o resultado de todas as subabas
  let buscaT = null;
  document.addEventListener('input', (e) => {
    const id = e.target && e.target.id; if (id !== 'busca' && id !== 'buscaM') return;
    BUSCA = e.target.value; const outro = document.getElementById(id === 'busca' ? 'buscaM' : 'busca'); if (outro) outro.value = BUSCA;
    clearTimeout(buscaT); buscaT = setTimeout(() => { if (ABA !== 'vResolver' && ABA !== 'vAtend') mostra('vResolver'); render(); const x = document.getElementById(id); if (x && document.activeElement !== x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }, 220);
  });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { const x = document.getElementById('busca'); if (x && x.offsetParent) { e.preventDefault(); x.focus(); } } });
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'fTop') { FT = e.target.value; return render(); }
    if (e.target && e.target.id === 'fMk') { FM = e.target.value; return render(); }
  });

  // Central 5.6: tema claro (padrão, como no modelo) ou escuro — escolha guardada neste celular
  function aplicaTema() {
    let t = 'claro'; try { t = localStorage.getItem('mlfTema') || 'claro'; } catch (e) { /* sem armazenamento */ }
    const claro = t !== 'escuro';
    document.documentElement.classList.toggle('light', claro);
    const bt = document.getElementById('temaBt'); if (bt) { bt.innerHTML = claro ? '☾' : '☀'; bt.setAttribute('aria-label', claro ? 'Usar tema escuro' : 'Usar tema claro'); }
    try { if (tg) { tg.setHeaderColor(claro ? '#ffffff' : '#0b1c2d'); tg.setBackgroundColor(claro ? '#f3f6fb' : '#071522'); } } catch (e) { /* opcional */ }
  }
  function trocaTema() { let t = 'claro'; try { t = localStorage.getItem('mlfTema') || 'claro'; localStorage.setItem('mlfTema', t === 'escuro' ? 'claro' : 'escuro'); } catch (e) { /* idem */ } aplicaTema(); }
  aplicaTema();
  if (tg) {
    tg.ready(); tg.expand();
    aplicaTema();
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
