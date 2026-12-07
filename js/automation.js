/* =========================================================
   automation.js — scripts de automação (como o Automation do Aegisub, em JS)

   Um script é um arquivo .js que registra uma ou mais macros:

     macro({
       nome: 'Limpar tags',
       descricao: 'Remove as tags {\…} das linhas selecionadas',
       atalho: 'Alt+Shift+L',                 // opcional
       validar: ns => ns.selecionadas().length > 0,   // opcional
       rodar(ns) { for (const l of ns.selecionadas()) l.text = ns.semTags(l.text); },
     });

   Onde ficam:
   - com o servidor local: na pasta automacao/ (dá para soltar arquivos lá, como o
     autoload do Aegisub) — o servidor é a única fonte, o navegador não guarda cópia;
   - sem servidor (index.html aberto direto): no localStorage deste navegador.
   O que estava só no navegador sobe para a pasta na primeira vez que o servidor aparece,
   para não existirem duas listas diferentes de scripts.

   Cada macro roda inteira dentro de UM ponto de desfazer. Se ela lançar erro, tudo que ela
   já tinha mudado é revertido: script com defeito não pode deixar o projeto pela metade.
   Os scripts rodam com acesso total à página (o Lua do Aegisub também tem acesso total ao
   PC); por isso o gerenciador avisa para só rodar scripts confiáveis.
   ========================================================= */
(function () {
  'use strict';
  const App = window.App;
  const { A, S, $, esc, icon, toast } = App;

  /* =================== ARMAZENAMENTO =================== */
  const H = { 'x-lumina': '1' };
  const LS_KEY = 'nikosubs.scripts';
  const SEEDED_KEY = 'nikosubs.scripts.seeded';
  const NAME_RE = /^[\p{L}\p{N}_\-. ()]{1,80}\.(js|lua|moon)$/u;
  const NAME_MSG = 'Nome inválido: use letras, números, espaço, ( ) _ - . e termine em .js, .lua ou .moon';
  const kindOf = name => (/\.lua$/i.test(name) ? 'lua' : /\.moon$/i.test(name) ? 'moon' : 'js');

  let srvp = null;
  // o servidor pode ser de uma versão sem /api/scripts: aí vale o localStorage
  const hasServer = () => srvp || (srvp = location.protocol.startsWith('http')
    ? fetch('/api/scripts', { headers: H, cache: 'no-store' }).then(r => r.ok).catch(() => false)
    : Promise.resolve(false));

  const lsRead = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const lsWrite = o => localStorage.setItem(LS_KEY, JSON.stringify(o));

  const disk = {
    list: async () => { const r = await fetch('/api/scripts', { headers: H, cache: 'no-store' }); if (!r.ok) throw new Error('Falha ao ler a pasta automacao (' + r.status + ')'); return r.json(); },
    put: async (name, code) => {
      const r = await fetch('/api/scripts/' + encodeURIComponent(name), { method: 'PUT', headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, H), body: code });
      if (r.ok) return;
      const e = new Error('Falha ao salvar o script (' + r.status + ')');
      // servidor ligado antes do suporte a Lua: recusa a extensão. Ele continua rodando depois que a
      // janela fecha, então "reabra o app" não resolve — quem chama guarda o script no navegador
      e.oldServer = r.status === 400 && kindOf(name) !== 'js';
      throw e;
    },
    del: async name => { const r = await fetch('/api/scripts/' + encodeURIComponent(name), { method: 'DELETE', headers: H }); if (!r.ok) throw new Error('Falha ao excluir o script (' + r.status + ')'); },
  };

  // Com servidor, o localStorage guarda só o que a pasta recusou (ou o que sobrou de antes da pasta existir).
  // A cada abertura tenta levar para a pasta: quando o servidor for atualizado, os scripts vão sozinhos.
  let migrated = false;
  async function migrate() {
    if (migrated) return;
    migrated = true;
    const mine = lsRead();
    const names = Object.keys(mine);
    if (!names.length) return;
    const theirs = new Set((await disk.list()).map(s => s.nome));
    for (const n of names) {
      // o que já existe na pasta ganha: o arquivo é o que o usuário vê e edita fora do app
      if (!theirs.has(n)) {
        try { await disk.put(n, mine[n]); } catch (e) { if (e.oldServer) continue; throw e; }
      }
      const o = lsRead(); delete o[n]; lsWrite(o);
    }
  }

  const Scripts = {
    /** [{ nome, codigo }] em ordem alfabética */
    async list() {
      let out = [];
      if (await hasServer()) {
        await migrate().catch(e => console.warn('migração de scripts', e));
        out = await disk.list();
      }
      const have = new Set(out.map(s => s.nome));
      for (const [nome, codigo] of Object.entries(lsRead())) if (!have.has(nome)) out.push({ nome, codigo });
      return out.sort((a, b) => a.nome.localeCompare(b.nome));
    },
    async put(name, code) {
      if (!NAME_RE.test(name)) throw new Error(NAME_MSG);
      if (await hasServer()) {
        try {
          await disk.put(name, code);
          // a cópia no navegador ficaria velha e voltaria se o arquivo fosse apagado da pasta
          const o = lsRead(); if (name in o) { delete o[name]; lsWrite(o); }
          return;
        } catch (e) { if (!e.oldServer) throw e; }
      }
      const o = lsRead(); o[name] = code; lsWrite(o);
    },
    async del(name) {
      const o = lsRead();
      const local = name in o;
      if (local) { delete o[name]; lsWrite(o); }
      if (await hasServer()) {
        // o servidor antigo também recusa DELETE de .lua: se a cópia era só do navegador, já está apagada
        try { await disk.del(name); } catch (e) { if (!local) throw e; }
      }
    },
  };

  /* =================== CARREGAR E REGISTRAR =================== */
  // estado do último carregamento: por script, o que registrou ou o erro que deu
  const loaded = []; // { nome, codigo, macros: [def], erro, ligado }
  const logLines = [];
  function log(kind, who, msg) {
    logLines.push({ t: new Date(), kind, who, msg: String(msg) });
    if (logLines.length > 300) logLines.shift();
    if (logView) logView();
  }
  let logView = null;

  const isOff = name => (App.settings.autoOff || []).includes(name);
  function setOff(name, off) {
    const s = new Set(App.settings.autoOff || []);
    off ? s.add(name) : s.delete(name);
    App.settings.autoOff = [...s];
    App.saveSettings();
  }

  /** roda o corpo do script para colher as macros que ele registra (não mexe no projeto) */
  function evaluate(nome, codigo, files) {
    const kind = kindOf(nome);
    if (kind === 'lua' || kind === 'moon') {
      if (!window.LuaBridge) throw new Error('o interpretador Lua não carregou');
      let src = codigo;
      // o Toolbox do DependencyControl roda a versão do NikoSubs (ver js/depctrl.js)
      if (window.DepCtrlNet && window.DepCtrlNet.isToolbox(codigo)) {
        return window.LuaBridge.load(nome, window.DepCtrlNet.TOOLBOX_LUA, { files: files || luaFiles(), log: (k, m) => log(k, nome, m), async: depctrlOp }).macros;
      }
      if (kind === 'moon') {
        // compilado antes, por prepare(): avaliar continua síncrono
        src = window.LuaBridge.compiledMoon(codigo);
        if (src == null) throw new Error('o MoonScript ainda não foi compilado');
      }
      return window.LuaBridge.load(nome, src, { files: files || luaFiles(), log: (k, m) => log(k, nome, m) }).macros;
    }
    const macros = [];
    const macro = def => {
      if (!def || typeof def !== 'object') throw new Error('macro() precisa de um objeto { nome, rodar }');
      if (typeof def.nome !== 'string' || !def.nome.trim()) throw new Error('macro sem "nome"');
      if (typeof def.rodar !== 'function') throw new Error(`macro "${def.nome}" sem a função "rodar"`);
      macros.push(def);
    };
    // sourceURL faz o erro no console apontar para o arquivo do script, não para este módulo
    const fn = new Function('macro', 'nikosubs', '"use strict";\n' + codigo + '\n//# sourceURL=automacao/' + nome.replace(/[^\w.\-]/g, '_'));
    fn(macro, apiFor(nome));
    return macros;
  }

  /** os .lua e .moon (já em Lua) da pasta, para include()/require() de um script achar os outros */
  function fileMap(list) {
    const m = new Map();
    for (const s of list) {
      const k = kindOf(s.nome);
      if (k === 'lua') m.set(s.nome, s.codigo);
      else if (k === 'moon' && window.LuaBridge) { const c = window.LuaBridge.compiledMoon(s.codigo); if (c != null) m.set(s.nome, c); }
    }
    return m;
  }
  function luaFiles(extra) {
    const m = fileMap(loaded);
    if (extra) for (const [k, v] of fileMap([{ nome: extra[0], codigo: extra[1] }])) m.set(k, v);
    return m;
  }

  /** antes de avaliar scripts Lua/MoonScript: carrega as bibliotecas e compila os .moon que faltam.
      Devolve nome → erro de compilação (o script com erro não carrega; os outros seguem) */
  async function prepare(items) {
    const errs = new Map();
    if (!window.LuaBridge || !items.some(x => kindOf(x.nome) !== 'js')) return errs;
    await window.LuaBridge.ensureLibs();
    const todo = items.filter(x => kindOf(x.nome) === 'moon' && window.LuaBridge.compiledMoon(x.codigo) == null
      && !(window.DepCtrlNet && window.DepCtrlNet.isToolbox(x.codigo)));
    // compilar MoonScript leva de meio segundo a vários por arquivo; só na primeira vez (fica em cache)
    // um aviso fixo com contagem, nome e barra: sem isso a tela parece parada por vários segundos
    let bar = null;
    if (todo.length) {
      bar = document.createElement('div');
      bar.className = 'toast compile-toast';
      bar.innerHTML = '<span class="ct-spin"></span><div class="ct-body"><div class="ct-txt"></div><div class="ct-bar"><i></i></div></div>';
      $('#toastRoot').appendChild(bar);
    }
    try {
      for (let i = 0; i < todo.length; i++) {
        const x = todo[i];
        bar.querySelector('.ct-txt').textContent = `Compilando MoonScript ${i + 1} de ${todo.length}: ${x.nome}`;
        bar.querySelector('.ct-bar i').style.width = (i / todo.length * 100) + '%';
        try { await window.LuaBridge.compileMoon(x.codigo); }
        catch (e) { errs.set(x.nome, 'erro de sintaxe no MoonScript: ' + (e.message || e)); }
      }
    } finally { if (bar) bar.remove(); }
    if (todo.length) toast(`${todo.length - errs.size} de ${todo.length} script${todo.length === 1 ? '' : 's'} MoonScript compilado${todo.length === 1 ? '' : 's'}`, errs.size ? 'warn' : 'ok');
    return errs;
  }

  // atalhos que os scripts podem usar: os que o app não usa para nada
  function keyTaken(k) { return App.KEYMAP[k.toUpperCase()] && !App.KEYMAP[k.toUpperCase()].auto; }

  function unregister() {
    for (let i = App.COMMANDS.length - 1; i >= 0; i--) if (App.COMMANDS[i].auto) App.COMMANDS.splice(i, 1);
    for (const k of Object.keys(App.CMD)) if (App.CMD[k].auto) delete App.CMD[k];
    for (const k of Object.keys(App.KEYMAP)) if (App.KEYMAP[k].auto) delete App.KEYMAP[k];
  }

  function register() {
    unregister();
    let n = 0;
    for (const s of loaded) {
      if (!s.ligado || s.erro) continue;
      s.macros.forEach((def, i) => {
        const id = 'auto:' + s.nome + ':' + i;
        const keys = [];
        if (typeof def.atalho === 'string' && def.atalho.trim()) {
          const k = def.atalho.trim();
          if (keyTaken(k)) log('warn', s.nome, `atalho ${k} de "${def.nome}" ignorado: o app já usa essa tecla`);
          else if (App.KEYMAP[k.toUpperCase()]) log('warn', s.nome, `atalho ${k} de "${def.nome}" ignorado: outra macro já usa essa tecla`);
          else keys.push(k);
        }
        const c = {
          id, auto: true, menu: 'automacao', icon: 'wand', label: def.nome, keys: keys.length ? keys : undefined,
          global: true, script: s.nome, descricao: def.descricao || '',
          enabled: () => canRun(def, s.nome),
          run: () => runMacro(def, s.nome),
        };
        App.COMMANDS.push(c);
        App.CMD[id] = c;
        for (const k of keys) App.KEYMAP[k.toUpperCase()] = c;
        n++;
      });
    }
    return n;
  }

  async function reload(quiet) {
    let list;
    try { list = await Scripts.list(); } catch (e) { log('error', 'automação', e.message); if (!quiet) toast(e.message, 'err', 5000); return; }
    // primeira vez: deixa os exemplos à mão (uma vez só — quem apagou não ganha de volta)
    if (!list.length && !localStorage.getItem(SEEDED_KEY)) {
      localStorage.setItem(SEEDED_KEY, '1');
      try {
        for (const ex of EXEMPLOS) await Scripts.put(ex.nome, ex.codigo);
        list = await Scripts.list();
      } catch (e) { log('error', 'automação', 'não deu para criar os exemplos: ' + e.message); }
    } else if (list.length) localStorage.setItem(SEEDED_KEY, '1');
    const compileErr = await prepare(list.filter(x => !isOff(x.nome)));
    loaded.length = 0;
    const files = fileMap(list);
    const modules = window.DepCtrlNet ? window.DepCtrlNet.moduleFiles() : new Set();
    for (const { nome, codigo } of list) {
      const s = { nome, codigo, macros: [], erro: null, ligado: !isOff(nome) };
      // módulo instalado pelo DependencyControl: só é carregado quando um script pede (require)
      if (modules.has(nome)) s.modulo = true;
      if (s.ligado && compileErr.has(nome)) { s.erro = compileErr.get(nome); log('error', nome, s.erro); }
      else if (s.modulo) { /* nada a avaliar */ }
      else if (s.ligado) {
        try { s.macros = evaluate(nome, codigo, files); }
        catch (e) { s.erro = e.message || String(e); s.missing = e.missing; log('error', nome, 'erro ao carregar: ' + s.erro); console.error(e); }
      }
      loaded.push(s);
    }
    // módulos que algum script pediu e não existem: baixa dos feeds (uma tentativa por módulo a cada
    // abertura do app, para não insistir sem internet) e carrega tudo de novo
    const missing = loaded.flatMap(s => s.missing || []);
    if (missing.length) {
      const got = await fetchMissing(missing);
      if (got.length) {
        toast(`DependencyControl: ${got.length} módulo(s) baixado(s) para os scripts que precisavam`, 'ok', 5000);
        return reload(quiet);
      }
    }
    // o erro do script diz que o módulo não existe; o motivo de verdade é por que o download não deu
    for (const s of loaded) for (const m of s.missing || []) {
      const why = m && triedMissing.get(m.moduleName);
      if (why && !s.erro.includes(why)) s.erro += `\n(DependencyControl tentou baixar '${m.moduleName}': ${why})`;
    }
    const n = register();
    if (!quiet) toast(`${n} macro${n === 1 ? '' : 's'} carregada${n === 1 ? '' : 's'}`, 'ok');
    if (managerRefresh) managerRefresh();
  }

  /* =================== API PARA OS SCRIPTS =================== */
  function apiFor(scriptName) {
    const ns = {
      /** todas as linhas, em ordem (os próprios objetos: mudar um campo muda a legenda) */
      get linhas() { return A.proj.events; },
      set linhas(v) { if (!Array.isArray(v)) throw new Error('linhas precisa ser uma lista'); A.proj.events = v; },
      /** linhas selecionadas (ou a atual, se nada estiver selecionado) */
      selecionadas: () => App.selectedEvents(),
      atual: () => App.cur(),
      /** seleciona linhas (objetos ou ids); a primeira vira a atual, ou a indicada */
      selecionar(lista, atual) {
        const ids = (Array.isArray(lista) ? lista : [lista]).filter(x => x != null).map(x => (typeof x === 'object' ? x.id : x));
        A.sel = new Set(ids);
        const a = atual != null ? (typeof atual === 'object' ? atual.id : atual) : ids[0];
        A.curId = a ?? null;
      },
      /** cria uma linha nova (ainda fora da lista) */
      nova: (campos = {}) => S.newEvent(Object.assign({ style: (A.proj.styles[0] || {}).name || 'Default' }, campos)),
      /** põe a linha na lista: na posição indicada ou na ordem do tempo */
      inserir(linha, posicao) {
        const e = linha && linha.id != null && !A.proj.events.includes(linha) ? linha : S.newEvent(linha || {});
        let at = posicao;
        if (at == null) { at = A.proj.events.findIndex(x => x.start > e.start); if (at < 0) at = A.proj.events.length; }
        A.proj.events.splice(Math.max(0, Math.min(A.proj.events.length, at)), 0, e);
        return e;
      },
      remover(lista) {
        const set = new Set((Array.isArray(lista) ? lista : [lista]).map(x => (typeof x === 'object' ? x.id : x)));
        A.proj.events = A.proj.events.filter(e => !set.has(e.id));
      },
      indice: linha => A.proj.events.indexOf(linha),
      ordenar: () => { A.proj.events.sort((a, b) => a.start - b.start || a.end - b.end); },
      get estilos() { return A.proj.styles; },
      estilo: nome => A.proj.styles.find(s => s.name === nome) || null,
      get info() { return A.proj.info; },
      /** cópia das configurações de edição (CPS, caracteres por linha, durações) */
      get config() {
        const s = App.settings;
        return { cpsAlerta: s.cpsWarn, cpsMax: s.cpsMax, caracteresPorLinha: s.maxLine, duracaoPadrao: s.defaultDur, duracaoMinima: s.minDur };
      },
      cps: linha => App.cpsOf(linha),
      semTags: t => S.stripTags(t),
      tempo: ms => S.msToDisplay(ms),
      lerTempo: str => S.parseTime(str),
      tempoVideo: () => Math.round(App.getTime()),
      duracaoVideo: () => Math.round(App.duration() || 0),
      irPara: ms => App.seek(ms, true),
      aviso: (msg, tipo) => toast(String(msg), tipo === 'erro' ? 'err' : tipo === 'ok' ? 'ok' : tipo === 'alerta' ? 'warn' : '', 3500),
      log: (...a) => log('info', scriptName, a.map(x => (typeof x === 'string' ? x : safeJSON(x))).join(' ')),
      confirmar: texto => new Promise(res => {
        let ok = false;
        App.modal({
          title: scriptName.replace(/\.js$/, ''), ic: 'wand', body: `<p class="note" style="font-size:.95em">${esc(texto)}</p>`,
          onClose: () => res(ok),
          buttons: [{ label: 'Cancelar' }, { label: 'OK', cls: 'primary', run: () => { ok = true; } }],
        });
      }),
      perguntar: opts => askDialog(scriptName, opts),
    };
    return ns;
  }
  const safeJSON = x => { try { return JSON.stringify(x); } catch (e) { return String(x); } };

  /**
   * janela de perguntas, como o aegisub.dialog.display:
   * perguntar({ titulo, texto, campos: [{ nome, rotulo, tipo, valor, opcoes, min, max, passo }], ok })
   * tipo: texto | numero | tempo | opcoes | marcar | textoLongo. Resolve com { nome: valor } ou null.
   */
  function askDialog(scriptName, opts = {}) {
    const campos = Array.isArray(opts.campos) ? opts.campos : [];
    return new Promise(res => {
      let result = null;
      const fieldHTML = (c, i) => {
        const id = 'aq' + i, lab = esc(c.rotulo || c.nome);
        const v = c.valor;
        switch (c.tipo) {
          case 'marcar': return `<label class="check"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${lab}</label>`;
          case 'opcoes': return `<div class="field"><label>${lab}</label><select id="${id}">${(c.opcoes || []).map(o => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`; }).join('')}</select></div>`;
          case 'numero': return `<div class="field"><label>${lab}</label><input type="number" id="${id}" value="${esc(v ?? 0)}" ${c.min != null ? `min="${esc(c.min)}"` : ''} ${c.max != null ? `max="${esc(c.max)}"` : ''} step="${esc(c.passo ?? 'any')}"></div>`;
          case 'tempo': return `<div class="field"><label>${lab}</label><input class="time-input" id="${id}" value="${esc(S.msToDisplay(v || 0))}" spellcheck="false"></div>`;
          case 'textoLongo': return `<div class="field"><label>${lab}</label><textarea id="${id}" rows="5" spellcheck="false">${esc(v ?? '')}</textarea></div>`;
          default: return `<div class="field"><label>${lab}</label><input id="${id}" value="${esc(v ?? '')}" spellcheck="false"></div>`;
        }
      };
      const m = App.modal({
        title: opts.titulo || scriptName.replace(/\.js$/, ''), ic: 'wand',
        body: (opts.texto ? `<p class="note">${esc(opts.texto)}</p>` : '') + campos.map(fieldHTML).join(''),
        onClose: () => res(result),
        buttons: [{ label: 'Cancelar' }, {
          label: opts.ok || 'OK', cls: 'primary', run: () => {
            const out = {};
            for (let i = 0; i < campos.length; i++) {
              const c = campos[i], el = m.q('#aq' + i);
              if (c.tipo === 'marcar') out[c.nome] = el.checked;
              else if (c.tipo === 'numero') out[c.nome] = el.value === '' ? null : Number(el.value);
              else if (c.tipo === 'tempo') {
                const t = S.parseTime(el.value);
                if (isNaN(t)) { el.focus(); toast(`Tempo inválido em "${c.rotulo || c.nome}"`, 'warn'); return false; }
                out[c.nome] = t;
              } else out[c.nome] = el.value;
            }
            result = out;
          },
        }],
      });
    });
  }

  /* =================== EXECUÇÃO =================== */
  let running = null;

  function canRun(def, scriptName) {
    if (running) return false;
    if (typeof def.validar !== 'function') return true;
    try { return !!def.validar(apiFor(scriptName)); }
    catch (e) { log('error', scriptName, `validar de "${def.nome}": ${e.message}`); return false; }
  }

  const docJSON = () => JSON.stringify({ info: A.proj.info, styles: A.proj.styles, events: A.proj.events });

  /** deixa o projeto num estado que o resto do app aceita, mesmo se o script foi descuidado */
  function normalize() {
    const seen = new Set();
    A.proj.events = A.proj.events.filter(e => e && typeof e === 'object').map(e => {
      // objeto comum empurrado direto na lista, ou id repetido (mesma linha inserida duas vezes)
      if (e.id == null || seen.has(e.id)) { const { id, ...rest } = e; e = S.newEvent(rest); }
      seen.add(e.id);
      const num = (v, d) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d);
      e.start = Math.max(0, num(e.start, 0));
      e.end = Math.max(e.start, num(e.end, e.start));
      e.layer = Math.max(0, num(e.layer, 0));
      e.text = e.text == null ? '' : String(e.text);
      e.style = e.style == null ? 'Default' : String(e.style);
      e.actor = e.actor == null ? '' : String(e.actor);
      e.effect = e.effect == null ? '' : String(e.effect);
      e.comment = !!e.comment;
      return e;
    });
    const ids = new Set(A.proj.events.map(e => e.id));
    A.sel = new Set([...A.sel].filter(id => ids.has(id)));
    if (A.curId == null || !ids.has(A.curId)) A.curId = A.sel.size ? [...A.sel][0] : (A.proj.events[0] || {}).id ?? null;
    if (A.curId != null && !A.sel.size) A.sel.add(A.curId);
  }

  async function runMacro(def, scriptName) {
    if (running) return toast(`Espere "${running}" terminar`, 'warn');
    const ns = apiFor(scriptName);
    if (typeof def.validar === 'function') {
      let ok = false;
      try { ok = !!def.validar(ns); } catch (e) { log('error', scriptName, `validar de "${def.nome}": ${e.message}`); }
      if (!ok) return toast(`"${def.nome}" não se aplica agora`, 'warn');
    }
    const before = docJSON();
    const selBefore = { curId: A.curId, sel: [...A.sel] };
    App.pushUndo(def.nome);
    const undoEntry = A.undo[A.undo.length - 1];
    running = def.nome;
    try {
      await def.rodar(ns);
      normalize();
      if (docJSON() === before) {
        // não mudou nada: um ponto de desfazer vazio só confundiria
        if (A.undo[A.undo.length - 1] === undoEntry) A.undo.pop();
      }
      App.changed();
    } catch (e) {
      const d = JSON.parse(before);
      A.proj.info = d.info; A.proj.styles = d.styles; A.proj.events = d.events;
      A.curId = selBefore.curId; A.sel = new Set(selBefore.sel);
      if (A.undo[A.undo.length - 1] === undoEntry) A.undo.pop();
      App.changed();
      // aegisub.cancel(): o script desistiu de propósito; no Aegisub isso desfaz tudo e não é erro
      if (e && e.cancelado) { toast(`"${def.nome}" cancelado — nada foi alterado`); return; }
      log('error', scriptName, `"${def.nome}": ${e && e.message ? e.message : e}` + (e && e.luaTrace ? '\n' + e.luaTrace : ''));
      console.error(e);
      toast(`Erro em "${def.nome}" — nada foi alterado`, 'err', 6000, { label: 'Ver detalhes', run: () => App.automationDialog('log') });
    } finally {
      running = null;
      // o Toolbox instalou ou removeu scripts: o menu passa a refletir a pasta, como um "recarregar"
      if (depctrlDirty) { depctrlDirty = false; reload(false); }
    }
  }

  /* =================== DEPENDENCYCONTROL (o que o Toolbox pede) =================== */
  let depctrlDirty = false;
  // bibliotecas que o NikoSubs traz: pré-compiladas, includes clássicos e os módulos feitos aqui
  const hasLib = n => !!((window.AegisubLibs && Object.prototype.hasOwnProperty.call(window.AegisubLibs, n))
    || (window.AegisubIncludes && Object.prototype.hasOwnProperty.call(window.AegisubIncludes, n + '.lua'))
    || window.DepCtrlNet.PROVIDED.has(n));
  // versão declarada no próprio módulo (version: "0.5.0" no registro do DependencyControl)
  const libVersion = n => {
    const src = window.AegisubLibs && window.AegisubLibs[n];
    const m = src && /\bversion\s*=\s*["'](\d+\.\d+\.\d+)["']/.exec(src);
    return m ? m[1] : null;
  };
  const depctrlCtx = {
    put: (n, c) => Scripts.put(n, c),
    del: n => Scripts.del(n),
    has: n => loaded.some(s => s.nome === n),
    libs: hasLib,
    libVersion,
    progress: msg => toast(msg, '', 4000),
  };
  // um pedido por módulo enquanto o app estiver aberto: sem internet, não fica tentando a cada recarga
  const triedMissing = new Map(); // módulo → por que não deu para baixar (null se baixou)
  async function fetchMissing(missing) {
    const D = window.DepCtrlNet;
    const done = [];
    if (!D) return done;
    for (const m of missing) {
      if (!m || !m.moduleName || m.optional || triedMissing.has(m.moduleName)) continue;
      triedMissing.set(m.moduleName, null);
      try {
        await window.LuaBridge.ensureLibs();
        const r = await D.install(String(m.moduleName), depctrlCtx, { feed: m.feed || null });
        done.push(...r);
        log('info', m.script || 'DependencyControl', 'DependencyControl: ' + r.join('; '));
      } catch (e) {
        triedMissing.set(m.moduleName, e.message);
        log('warn', m.script || 'DependencyControl', `DependencyControl: não deu para baixar '${m.moduleName}': ${e.message}`);
      }
    }
    return done;
  }

  async function depctrlOp(op, a) {
    const D = window.DepCtrlNet;
    await window.LuaBridge.ensureLibs();
    if (op === 'catalogo') {
      toast('Lendo os feeds do DependencyControl…', '', 3000);
      const { feeds, errors } = await D.allFeeds();
      const reg = D.registry();
      const itens = [...D.catalogOf(feeds).values()].filter(s => s.type === 'macro' && !D.isToolboxNs(s.namespace)).map(s => {
        const ch = D.pickChannel(s);
        // resolve as dependências já aqui (sem baixar nada): o que precisa de DLL é marcado na lista
        let problema = null;
        try { D.plan(s.namespace, feeds, depctrlCtx); } catch (e) { problema = e.message; }
        return { namespace: s.namespace, nome: s.name, versao: D.versionStr(ch.version), autor: s.author,
          instalado: reg[s.namespace] ? reg[s.namespace].version : null, problema };
      }).sort((x, y) => x.nome.localeCompare(y.nome));
      return { itens, feeds: feeds.length, avisos: errors };
    }
    if (op === 'instalar') {
      const r = await D.install(String(a.namespace), depctrlCtx);
      depctrlDirty = true;
      return { log: r };
    }
    if (op === 'atualizacoes') {
      const { updates } = await D.updates({ fresh: true });
      return { itens: updates.map(u => ({ namespace: u.namespace, nome: u.name, tipo: u.type, de: u.from, para: u.to })), instalados: Object.keys(D.registry()).length };
    }
    if (op === 'instalados') {
      const itens = Object.entries(D.registry()).map(([ns, r]) => ({ namespace: ns, nome: r.name, versao: r.version, tipo: r.type }))
        .sort((x, y) => (x.tipo === y.tipo ? x.nome.localeCompare(y.nome) : x.tipo === 'macro' ? -1 : 1));
      return { itens };
    }
    if (op === 'remover') {
      const r = await D.uninstall(String(a.namespace), depctrlCtx);
      depctrlDirty = true;
      return { log: r };
    }
    if (op === 'recarregar') { depctrlDirty = true; return {}; }
    return { erro: 'operação desconhecida: ' + op };
  }

  /* =================== GERENCIADOR =================== */
  let managerRefresh = null;

  App.automationDialog = (tab = 'scripts') => {
    const tabs = `<div class="tabs">${[['scripts', 'Scripts'], ['log', 'Registro'], ['api', 'Como escrever']].map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>`;
    const m = App.modal({
      title: 'Automação', ic: 'wand', cls: 'xwide auto-modal', tabs, body: '',
      onClose: () => { managerRefresh = null; logView = null; },
      buttons: [{ label: 'Fechar', cls: 'primary' }],
    });
    let curName = null;   // script aberto no editor (nome salvo), ou null para um novo
    let dirty = false;

    const pages = {
      scripts: () => `
        <div class="auto-wrap">
          <div class="auto-side">
            <div class="auto-side-btns">
              <button class="btn sm" id="auNew">${icon('plus')} Novo</button>
              <button class="btn sm" id="auImport" title="Importar arquivo .js">${icon('upload')} Importar</button>
              <button class="icon-btn sm" id="auReload" title="Recarregar todos">${icon('redo')}</button>
            </div>
            <div class="auto-list" id="auList"></div>
            <div class="note auto-where" id="auWhere"></div>
          </div>
          <div class="auto-main">
            <div class="row">
              <div class="field" style="flex:1"><label>Arquivo</label><input id="auName" spellcheck="false" placeholder="meu-script.js"></div>
              <label class="switch" style="padding-bottom:8px" title="Desligado: o script não é carregado"><input type="checkbox" id="auOn"><span></span>Ligado</label>
            </div>
            <textarea id="auCode" class="auto-code" spellcheck="false" wrap="off"></textarea>
            <div class="auto-status" id="auStatus"></div>
            <div class="row auto-actions">
              <button class="btn sm danger" id="auDel">${icon('trash')} Excluir</button>
              <button class="btn sm" id="auExport">${icon('download')} Baixar .js</button>
              <span class="grow"></span>
              <button class="btn sm primary" id="auSave">${icon('save')} Salvar e recarregar <kbd>Ctrl+S</kbd></button>
            </div>
          </div>
        </div>`,
      log: () => `<div class="row"><span class="grow"></span><button class="btn sm" id="auClearLog">Limpar</button></div><div class="auto-log" id="auLog"></div>`,
      api: () => API_DOC,
    };

    function show(t) {
      tab = t;
      m.qa('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
      m.body.innerHTML = pages[t]();
      App.hydrateIcons(m.body);
      managerRefresh = null; logView = null;
      if (t === 'scripts') bindScripts();
      if (t === 'log') bindLog();
    }

    function bindLog() {
      const el = m.q('#auLog');
      logView = () => {
        el.innerHTML = logLines.length ? logLines.map(l => `<div class="al ${l.kind}"><time>${l.t.toLocaleTimeString()}</time><b>${esc(l.who)}</b><span>${esc(l.msg)}</span></div>`).join('') : '<div class="note">Nada registrado ainda. Erros dos scripts e o que eles escrevem com <code>nikosubs.log()</code> aparecem aqui.</div>';
        el.scrollTop = el.scrollHeight;
      };
      m.q('#auClearLog').onclick = () => { logLines.length = 0; logView(); };
      logView();
    }

    function bindScripts() {
      const q = s => m.q(s);
      const code = q('#auCode'), name = q('#auName'), on = q('#auOn');

      hasServer().then(srv => {
        const w = q('#auWhere');
        if (w) w.innerHTML = srv
          ? 'Os scripts ficam na pasta <b>automacao</b> do NikoSubs. Pode copiar arquivos .js para lá e clicar em recarregar.'
          : 'Sem o servidor local os scripts ficam só neste navegador. Abra pelo <b>Abrir NikoSubs.bat</b> para usar a pasta <b>automacao</b>.';
      });

      function status() {
        const s = loaded.find(x => x.nome === curName);
        const el = q('#auStatus');
        if (!s) { el.innerHTML = curName == null ? '<span class="note">Script novo — salve para carregar.</span>' : ''; return; }
        if (!s.ligado) el.innerHTML = '<span class="note">Desligado.</span>';
        else if (s.erro) el.innerHTML = `<span class="au-err">${icon('info')} ${esc(s.erro)}</span>`;
        else if (s.modulo) el.innerHTML = `<span class="note">${icon('check')} Módulo instalado pelo DependencyControl — carregado pelos scripts que o pedem</span>`;
        else if (!s.macros.length && kindOf(s.nome) !== 'js') el.innerHTML = `<span class="note">${icon('check')} ${kindOf(s.nome) === 'lua' ? 'Lua' : 'MoonScript'} carregado sem macros — normal para bibliotecas usadas com include() ou require()</span>`;
        else el.innerHTML = `<span class="au-ok">${icon('check')} ${{ lua: 'Lua · ', moon: 'MoonScript · ' }[kindOf(s.nome)] || ''}${s.macros.length} macro${s.macros.length === 1 ? '' : 's'}: ${s.macros.map(d => esc(d.nome)).join(', ') || '—'}</span>`;
        App.hydrateIcons(el);
      }

      function drawList() {
        const el = q('#auList');
        el.innerHTML = loaded.map(s => {
          const st = !s.ligado ? '<span class="au-tag off">desligado</span>' : s.erro ? '<span class="au-tag err">erro</span>' : `<span class="au-tag">${s.macros.length}</span>`;
          return `<button class="auto-item ${s.nome === curName ? 'on' : ''}" data-n="${esc(s.nome)}">${icon('file')}<span class="an">${esc(s.nome)}</span>${st}</button>`;
        }).join('') || '<div class="note" style="padding:10px">Nenhum script ainda.</div>';
        App.hydrateIcons(el);
        el.querySelectorAll('[data-n]').forEach(b => b.onclick = () => guard(() => open(b.dataset.n)));
      }

      function open(n) {
        const s = loaded.find(x => x.nome === n);
        curName = s ? s.nome : null;
        name.value = s ? s.nome : 'novo-script.js';
        code.value = s ? s.codigo : MODELO;
        on.checked = s ? s.ligado : true;
        on.disabled = !s;
        dirty = false;
        drawList(); status();
      }

      function guard(fn) {
        if (!dirty) return fn();
        App.confirm('Descartar alterações?', 'O script aberto tem mudanças que não foram salvas.', 'Descartar', fn, true);
      }

      async function save() {
        let n = name.value.trim();
        if (n && !/\.(js|lua|moon)$/i.test(n)) n += '.js';
        if (!NAME_RE.test(n)) { toast(NAME_MSG, 'warn', 5000); name.focus(); return; }
        if (n !== curName && loaded.some(s => s.nome === n)) { toast(`Já existe um script chamado ${n}`, 'warn'); name.focus(); return; }
        // testa antes de gravar: um erro de sintaxe fica no editor, não vira arquivo quebrado
        try {
          const perr = await prepare([{ nome: n, codigo: code.value }]);
          if (perr.has(n)) throw new Error(perr.get(n));
          evaluate(n, code.value, luaFiles([n, code.value]));
        }
        catch (e) {
          App.confirm('O script tem um erro', `<b>${esc(e.message)}</b><br><br>Salvar mesmo assim? Ele fica salvo mas não carrega até ser corrigido.`, 'Salvar mesmo assim', () => commit(n), true);
          return;
        }
        commit(n);
      }
      async function commit(n) {
        try {
          await Scripts.put(n, code.value);
          if (curName && curName !== n) { await Scripts.del(curName); if (isOff(curName)) { setOff(curName, false); setOff(n, true); } }
          curName = n; dirty = false;
          await reload(true);
          open(n);
          toast(`${n} salvo`, 'ok');
        } catch (e) { toast(e.message, 'err', 5000); }
      }

      code.addEventListener('input', () => { dirty = true; });
      name.addEventListener('input', () => { dirty = true; });
      code.addEventListener('keydown', e => {
        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          const s = code.selectionStart, en = code.selectionEnd;
          code.setRangeText('  ', s, en, 'end');
          dirty = true;
        }
      });
      m.el.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && tab === 'scripts') { e.preventDefault(); e.stopPropagation(); save(); }
      });
      on.addEventListener('change', async () => {
        if (!curName) return;
        setOff(curName, !on.checked);
        await reload(true);
        drawList(); status();
      });
      q('#auSave').onclick = save;
      q('#auNew').onclick = () => guard(() => open(null));
      q('#auReload').onclick = () => guard(async () => { await reload(false); open(curName && loaded.some(s => s.nome === curName) ? curName : (loaded[0] || {}).nome || null); });
      q('#auDel').onclick = () => {
        if (!curName) return open(loaded[0] ? loaded[0].nome : null);
        const n = curName;
        App.confirm('Excluir script', `Excluir <b>${esc(n)}</b>? Isso apaga o arquivo e não dá para desfazer.`, 'Excluir', async () => {
          try { await Scripts.del(n); setOff(n, false); await reload(true); open(loaded[0] ? loaded[0].nome : null); toast(`${n} excluído`); }
          catch (e) { toast(e.message, 'err', 5000); }
        }, true);
      };
      q('#auExport').onclick = () => {
        const blob = new Blob([code.value], { type: 'text/javascript' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name.value.trim() || 'script.js';
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      q('#auImport').onclick = () => guard(() => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.js,.lua,.moon'; inp.multiple = true;
        inp.onchange = async () => {
          const fs = [...inp.files];
          if (!fs.length) return;
          if (fs.length === 1) {
            // um arquivo: abre no editor para conferir antes de instalar
            const f = fs[0];
            curName = null;
            name.value = f.name; code.value = await f.text(); on.checked = true; on.disabled = true;
            dirty = true; drawList(); status();
            toast('Confira o código e clique em Salvar para instalar', '', 4000);
            return;
          }
          // vários (uma pasta de automação inteira do Aegisub): instala os que funcionam e lista
          // os que ficaram de fora com o motivo — um arquivo sem suporte não pode barrar o lote
          const bad = fs.filter(f => !NAME_RE.test(f.name)).map(f => f.name);
          const ok = fs.filter(f => NAME_RE.test(f.name));
          const clash = ok.filter(f => loaded.some(s => s.nome === f.name)).map(f => f.name);
          // o erro de require do Lua começa por "module not found" e só nas linhas de baixo diz o porquê
          const brief = m => {
            const l = String(m || 'erro').split('\n').map(x => x.trim()).filter(Boolean);
            const why = l.find(x => /suporta|suportado/.test(x));
            return (why ? why.replace(/^'([^']+)' faz parte do ecossistema ([^,]+),/, 'usa $1 ($2),') : l[0] || 'erro').slice(0, 220);
          };
          const go = async () => {
            const items = [];
            for (const f of ok) items.push({ nome: f.name, codigo: await f.text() });
            // os .lua/.moon do lote entram no mapa para um include()/require() achar o outro antes de instalados
            const compileErr = await prepare(items);
            const filesNow = () => { const f = luaFiles(); for (const [k, v] of fileMap(items)) f.set(k, v); return f; };
            let files = filesNow();
            const skip = bad.map(n => [n, 'nome de arquivo não aceito']);
            const good = [];
            const tryLoad = it => {
              const kind = kindOf(it.nome);
              if (compileErr.has(it.nome)) throw new Error(compileErr.get(it.nome));
              if (kind === 'lua' || kind === 'moon') {
                if (!window.LuaBridge) throw new Error('o interpretador Lua não carregou');
                const src = window.DepCtrlNet && window.DepCtrlNet.isToolbox(it.codigo) ? window.DepCtrlNet.TOOLBOX_LUA
                  : kind === 'moon' ? window.LuaBridge.compiledMoon(it.codigo) : it.codigo;
                window.LuaBridge.load(it.nome, src, { files, log: () => {} });
              } else {
                // JS só é compilado aqui, não executado: roda ao recarregar, como qualquer script instalado
                new Function('macro', 'nikosubs', '"use strict";\n' + it.codigo);
              }
            };
            const retry = [];
            for (const it of items) {
              try { tryLoad(it); good.push(it); }
              catch (e) { if (e.missing && e.missing.length) retry.push([it, e]); else skip.push([it.nome, brief(e.message)]); }
            }
            // faltou módulo: o DependencyControl do Aegisub baixaria do feed; aqui também, e tenta de novo
            if (retry.length) {
              const got = await fetchMissing(retry.flatMap(([, e]) => e.missing));
              if (got.length) { await reload(true); files = filesNow(); }
              for (const [it, e0] of retry) {
                try { if (!got.length) throw e0; tryLoad(it); good.push(it); }
                catch (e) { skip.push([it.nome, brief(e.message)]); }
              }
            }
            const done = [];
            for (const it of good) {
              try { await Scripts.put(it.nome, it.codigo); done.push(it.nome); }
              catch (e) { skip.push([it.nome, brief(e.message)]); }
            }
            if (done.length) { await reload(true); open(done[0]); }
            if (!skip.length) return toast(`${done.length} script(s) instalado(s)`, 'ok', 5000);
            const li = arr => '<ul class="au-import">' + arr.join('') + '</ul>';
            App.modal({
              title: 'Importação de scripts', ic: 'wand',
              body: (done.length ? `<p><b>${done.length}</b> instalado(s): ${done.map(esc).join(', ')}</p>` : '<p>Nenhum script foi instalado.</p>') +
                `<p><b>${skip.length}</b> sem suporte ou com erro (não instalados):</p>` +
                li(skip.map(([n, why]) => `<li><b>${esc(n)}</b> — ${esc(why)}</li>`)),
              buttons: [{ label: 'OK', cls: 'primary' }],
            });
          };
          if (!ok.length) return toast('Nenhum arquivo .js ou .lua com nome válido', 'warn', 5000);
          App.confirm('Instalar scripts', `Instalar <b>${ok.length}</b> script(s)? Os que não carregarem aqui ficam de fora e são listados no fim, com o motivo.` +
            (clash.length ? `<br><br>Vão substituir os que já existem: ${clash.map(esc).join(', ')}` : '') +
            '<br><br>Só instale scripts de quem você confia.', 'Instalar', go);
        };
        inp.click();
      });

      managerRefresh = () => { drawList(); status(); };
      open(curName && loaded.some(s => s.nome === curName) ? curName : (loaded[0] || {}).nome || null);
    }

    m.qa('.tab').forEach(b => b.onclick = () => {
      if (b.dataset.tab === tab) return;
      const go = () => { dirty = false; show(b.dataset.tab); };
      if (tab === 'scripts' && dirty) App.confirm('Descartar alterações?', 'O script aberto tem mudanças que não foram salvas.', 'Descartar', go, true);
      else go();
    });
    show(tab);
  };

  /* =================== TEXTOS =================== */
  const MODELO = `// Um script registra uma ou mais macros com macro({...}).
// Elas aparecem no menu Automação e na busca de comandos (Ctrl+K).
// Tudo que a macro muda vira um único passo de desfazer (Ctrl+Z).

macro({
  nome: 'Minha macro',
  descricao: 'O que ela faz',
  // atalho: 'Alt+Shift+M',
  validar: ns => ns.selecionadas().length > 0,
  rodar(ns) {
    for (const linha of ns.selecionadas()) {
      linha.text = linha.text.trim();
    }
  },
});
`;

  const API_DOC = `
    <div class="auto-doc">
      <p>Scripts são arquivos <code>.js</code>. Cada um chama <code>macro({...})</code> uma ou mais vezes:</p>
<pre>macro({
  nome: 'Texto do menu',            // obrigatório
  descricao: 'Ajuda curta',
  atalho: 'Alt+Shift+M',            // opcional (só teclas que o app não usa)
  validar: ns =&gt; true,              // opcional: false deixa a macro apagada no menu
  async rodar(ns) { … },            // obrigatório; pode ser async
});</pre>
      <p>Tudo que <code>rodar</code> muda vira <b>um</b> passo de desfazer. Se der erro, nada é alterado e o erro vai para a aba Registro.</p>

      <h3>Linhas</h3>
      <p>Cada linha é um objeto com <code>start</code>, <code>end</code> (em ms), <code>text</code> (com tags ASS e <code>\\N</code> para quebra), <code>style</code>, <code>actor</code>, <code>layer</code>, <code>comment</code>, <code>effect</code>, <code>marginL</code>, <code>marginR</code>, <code>marginV</code>. Mudar o objeto muda a legenda.</p>
      <table class="kbd-table">
        <tr><td><code>ns.linhas</code></td><td>todas as linhas, em ordem (pode trocar a lista inteira)</td></tr>
        <tr><td><code>ns.selecionadas()</code></td><td>as selecionadas (ou a atual)</td></tr>
        <tr><td><code>ns.atual()</code></td><td>a linha atual</td></tr>
        <tr><td><code>ns.selecionar(lista, atual?)</code></td><td>muda a seleção depois da macro</td></tr>
        <tr><td><code>ns.nova({start, end, text…})</code></td><td>cria uma linha (ainda fora da lista)</td></tr>
        <tr><td><code>ns.inserir(linha, posicao?)</code></td><td>põe na lista (sem posição: pela ordem do tempo)</td></tr>
        <tr><td><code>ns.remover(lista)</code></td><td>tira linhas da lista</td></tr>
        <tr><td><code>ns.indice(linha)</code> · <code>ns.ordenar()</code></td><td>posição na lista · ordenar por tempo</td></tr>
      </table>

      <h3>Projeto e vídeo</h3>
      <table class="kbd-table">
        <tr><td><code>ns.estilos</code> · <code>ns.estilo(nome)</code></td><td>estilos ASS do projeto</td></tr>
        <tr><td><code>ns.info</code></td><td>Script Info (Title, PlayResX, PlayResY…)</td></tr>
        <tr><td><code>ns.config</code></td><td>cpsAlerta, cpsMax, caracteresPorLinha, duracaoPadrao, duracaoMinima</td></tr>
        <tr><td><code>ns.tempoVideo()</code> · <code>ns.duracaoVideo()</code> · <code>ns.irPara(ms)</code></td><td>posição e duração do vídeo</td></tr>
      </table>

      <h3>Utilidades</h3>
      <table class="kbd-table">
        <tr><td><code>ns.semTags(texto)</code></td><td>texto sem <code>{\\…}</code></td></tr>
        <tr><td><code>ns.cps(linha)</code></td><td>caracteres por segundo</td></tr>
        <tr><td><code>ns.tempo(ms)</code> · <code>ns.lerTempo('0:01:02.50')</code></td><td>ms ↔ texto</td></tr>
        <tr><td><code>ns.aviso(msg, 'ok' | 'alerta' | 'erro')</code></td><td>mensagem rápida</td></tr>
        <tr><td><code>ns.log(...)</code></td><td>escreve na aba Registro</td></tr>
        <tr><td><code>await ns.confirmar(texto)</code></td><td>true/false</td></tr>
        <tr><td><code>await ns.perguntar({titulo, texto, campos})</code></td><td>janela com campos; devolve <code>{nome: valor}</code> ou <code>null</code> se cancelar</td></tr>
      </table>
      <p>Tipos de campo do <code>perguntar</code>: <code>texto</code>, <code>textoLongo</code>, <code>numero</code> (min, max, passo), <code>tempo</code> (em ms), <code>opcoes</code> (lista de valores ou pares <code>[valor, rótulo]</code>), <code>marcar</code>.</p>
<pre>const r = await ns.perguntar({
  titulo: 'Fade',
  campos: [
    { nome: 'entra', rotulo: 'Entrada (ms)', tipo: 'numero', valor: 200 },
    { nome: 'sai', rotulo: 'Saída (ms)', tipo: 'numero', valor: 200 },
  ],
});
if (!r) return; // cancelou</pre>
      <div class="callout">Os scripts rodam com acesso total ao app, como os do Aegisub. Só instale scripts de quem você confia.</div>
    </div>`;

  /* =================== EXEMPLOS (criados na primeira vez) =================== */
  const EXEMPLOS = [
    {
      nome: 'limpar-tags.js', codigo: `// Remove as tags de formatação ({\\b1}, {\\pos(…)}, {\\fad(…)}…) das linhas selecionadas.
// Mantém as quebras de linha (\\N).

macro({
  nome: 'Limpar tags',
  descricao: 'Remove {\\\\…} das linhas selecionadas',
  validar: ns => ns.selecionadas().some(l => /\\{[^}]*\\}/.test(l.text)),
  rodar(ns) {
    for (const l of ns.selecionadas()) l.text = l.text.replace(/\\{[^}]*\\}/g, '');
  },
});
`,
    },
    {
      nome: 'maiusculas-minusculas.js', codigo: `// Muda maiúsculas e minúsculas sem estragar as tags ({\\i1} continua {\\i1}).

const partes = t => t.split(/(\\{[^}]*\\}|\\\\N|\\\\n|\\\\h)/);   // tags e quebras ficam separadas
const mexer = (t, f) => partes(t).map(p => (/^(\\{|\\\\[Nnh]$)/.test(p) ? p : f(p))).join('');

function frase(t) {
  // primeira letra de cada frase em maiúscula, o resto em minúscula
  let inicio = true;
  return partes(t).map(p => {
    if (/^(\\{|\\\\[Nnh]$)/.test(p)) return p;
    return p.toLowerCase().replace(/[\\p{L}]|[.!?…]/gu, c => {
      if (/[.!?…]/.test(c)) { inicio = true; return c; }
      if (inicio) { inicio = false; return c.toUpperCase(); }
      return c;
    });
  }).join('');
}

macro({
  nome: 'Maiúsculas e minúsculas…',
  descricao: 'MAIÚSCULAS, minúsculas ou Como frase',
  validar: ns => ns.selecionadas().length > 0,
  async rodar(ns) {
    const r = await ns.perguntar({
      titulo: 'Maiúsculas e minúsculas',
      campos: [{ nome: 'modo', rotulo: 'Converter para', tipo: 'opcoes', valor: 'frase',
        opcoes: [['maius', 'MAIÚSCULAS'], ['minus', 'minúsculas'], ['frase', 'Como frase']] }],
    });
    if (!r) return;
    for (const l of ns.selecionadas()) {
      if (r.modo === 'maius') l.text = mexer(l.text, s => s.toUpperCase());
      else if (r.modo === 'minus') l.text = mexer(l.text, s => s.toLowerCase());
      else l.text = frase(l.text);
    }
  },
});
`,
    },
    {
      nome: 'fade.js', codigo: `// Põe (ou troca) um {\\fad(entrada,saída)} nas linhas selecionadas.

macro({
  nome: 'Aplicar fade…',
  descricao: 'Fade de entrada e saída nas selecionadas',
  validar: ns => ns.selecionadas().length > 0,
  async rodar(ns) {
    const r = await ns.perguntar({
      titulo: 'Aplicar fade',
      campos: [
        { nome: 'entra', rotulo: 'Entrada (ms)', tipo: 'numero', valor: 200, min: 0, passo: 10 },
        { nome: 'sai', rotulo: 'Saída (ms)', tipo: 'numero', valor: 200, min: 0, passo: 10 },
      ],
    });
    if (!r) return;
    const tag = \`\\\\fad(\${Math.round(r.entra || 0)},\${Math.round(r.sai || 0)})\`;
    for (const l of ns.selecionadas()) {
      let t = l.text.replace(/\\\\fade?\\([^)]*\\)/g, '').replace(/\\{\\}/g, '');
      // junta com o bloco de tags do começo, se houver
      l.text = t.startsWith('{') ? '{' + tag + t.slice(1) : '{' + tag + '}' + t;
    }
  },
});
`,
    },
    {
      nome: 'tempo-de-leitura.js', codigo: `// Estica as legendas rápidas demais até caberem no CPS máximo e na duração mínima,
// sem passar por cima da próxima legenda.

macro({
  nome: 'Ajustar duração pela leitura…',
  descricao: 'Estende o fim das linhas com CPS alto ou curtas demais',
  validar: ns => ns.linhas.length > 0,
  async rodar(ns) {
    const cfg = ns.config;
    const r = await ns.perguntar({
      titulo: 'Ajustar duração pela leitura',
      campos: [
        { nome: 'cps', rotulo: 'CPS máximo', tipo: 'numero', valor: cfg.cpsMax, min: 5, passo: 1 },
        { nome: 'min', rotulo: 'Duração mínima (ms)', tipo: 'numero', valor: cfg.duracaoMinima || 1000, min: 0, passo: 100 },
        { nome: 'folga', rotulo: 'Distância mínima da próxima (ms)', tipo: 'numero', valor: 80, min: 0, passo: 10 },
        { nome: 'onde', rotulo: 'Aplicar em', tipo: 'opcoes', valor: 'sel', opcoes: [['sel', 'Linhas selecionadas'], ['todas', 'Todas as linhas']] },
      ],
    });
    if (!r) return;
    const alvo = new Set(r.onde === 'todas' ? ns.linhas : ns.selecionadas());
    const ordem = ns.linhas.filter(l => !l.comment).sort((a, b) => a.start - b.start);
    let mudou = 0;
    ordem.forEach((l, i) => {
      if (!alvo.has(l)) return;
      const chars = ns.semTags(l.text).replace(/\\s+/g, '').length;
      const precisa = Math.max(r.min, Math.ceil(chars / r.cps * 1000));
      if (l.end - l.start >= precisa) return;
      const prox = ordem.slice(i + 1).find(o => o.start >= l.start && o !== l);
      const limite = prox ? prox.start - r.folga : Infinity;
      const novoFim = Math.min(l.start + precisa, Math.max(l.end, limite));
      if (novoFim > l.end) { l.end = novoFim; mudou++; }
    });
    ns.aviso(mudou ? \`\${mudou} linha(s) ajustada(s)\` : 'Nenhuma linha precisou de ajuste', mudou ? 'ok' : '');
  },
});
`,
    },
    {
      nome: 'quebrar-linhas.js', codigo: `// Quebra em duas linhas equilibradas as legendas maiores que o limite de caracteres.
// Prefere quebrar depois de pontuação e evita deixar "de", "que", "e"… no fim da linha de cima.

const FRACAS = new Set(['a', 'o', 'as', 'os', 'e', 'é', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'que', 'um', 'uma', 'se', 'por', 'pra', 'para', 'com', 'ao', 'the', 'of', 'and', 'to']);

function quebrar(texto) {
  const palavras = texto.split(/\\s+/).filter(Boolean);
  if (palavras.length < 2) return null;
  const total = palavras.join(' ').length;
  let melhor = null;
  for (let i = 1; i < palavras.length; i++) {
    const cima = palavras.slice(0, i).join(' '), baixo = palavras.slice(i).join(' ');
    let custo = Math.abs(cima.length - baixo.length);
    const ult = palavras[i - 1].toLowerCase().replace(/[^\\p{L}]/gu, '');
    if (/[,.;:!?…]$/.test(palavras[i - 1])) custo -= total * 0.15;
    if (FRACAS.has(ult)) custo += total * 0.3;
    if (!melhor || custo < melhor.custo) melhor = { custo, cima, baixo };
  }
  return melhor.cima + '\\\\N' + melhor.baixo;
}

macro({
  nome: 'Quebrar linhas longas…',
  descricao: 'Divide em duas linhas equilibradas o que passa do limite',
  validar: ns => ns.linhas.length > 0,
  async rodar(ns) {
    const r = await ns.perguntar({
      titulo: 'Quebrar linhas longas',
      campos: [
        { nome: 'max', rotulo: 'Caracteres por linha', tipo: 'numero', valor: ns.config.caracteresPorLinha || 42, min: 10 },
        { nome: 'onde', rotulo: 'Aplicar em', tipo: 'opcoes', valor: 'sel', opcoes: [['sel', 'Linhas selecionadas'], ['todas', 'Todas as linhas']] },
        { nome: 'refazer', rotulo: 'Refazer também as que já têm quebra', tipo: 'marcar', valor: false },
      ],
    });
    if (!r) return;
    let n = 0;
    for (const l of (r.onde === 'todas' ? ns.linhas : ns.selecionadas())) {
      if (/\\{[^}]*\\}/.test(l.text)) continue; // com tags, melhor ajustar à mão
      const temQuebra = /\\\\N/.test(l.text);
      if (temQuebra && !r.refazer) continue;
      const plano = l.text.replace(/\\\\N/g, ' ').replace(/\\s+/g, ' ').trim();
      if (plano.length <= r.max) continue;
      const q = quebrar(plano);
      if (q && q !== l.text) { l.text = q; n++; }
    }
    ns.aviso(n ? \`\${n} linha(s) quebrada(s)\` : 'Nenhuma linha passou do limite', n ? 'ok' : '');
  },
});
`,
    },
  ];

  /* =================== MENU E INÍCIO =================== */
  App.COMMANDS.push(
    { id: 'autoManage', menu: 'automacao', label: 'Gerenciar scripts…', icon: 'wand', keys: ['Alt+M'], global: true, run: () => App.automationDialog() },
    { id: 'autoReload', menu: 'automacao', label: 'Recarregar scripts', icon: 'redo', run: () => reload(false) },
    { sep: 'automacao' },
  );
  App.CMD.autoManage = App.COMMANDS.find(c => c.id === 'autoManage');
  App.CMD.autoReload = App.COMMANDS.find(c => c.id === 'autoReload');
  App.KEYMAP['ALT+M'] = App.CMD.autoManage;

  App.Automation = { reload, list: () => loaded.slice(), log: () => logLines.slice(), Scripts };
  reload(true);
})();
