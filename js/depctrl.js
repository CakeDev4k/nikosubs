/* NikoSubs — o lado de rede do DependencyControl: lê os feeds, baixa e instala scripts e módulos.

   No Aegisub isso é do próprio DependencyControl (Lua + uma DLL de download). Aqui o Lua roda isolado,
   sem rede nem disco; quem baixa é esta página, e o que chega vai para a mesma pasta automacao/ dos
   outros scripts. O Toolbox do NikoSubs (o menu "DependencyControl" que aparece ao instalar o
   l0.DependencyControl.Toolbox) pede as operações daqui.

   Formato dos feeds: https://github.com/TypesettingTools/DependencyControl (README, "Update feed").
   Só entra o que roda no navegador: arquivos .lua e .moon. Script que traz DLL (SubInspector,
   ffi-experiments) é recusado, a não ser que o NikoSubs já tenha um substituto para ele.

   O registro do que foi instalado por aqui fica no localStorage: nome do script → versão, feed e
   arquivos. É ele que diz quais arquivos da pasta são módulos (bibliotecas carregadas por require, que
   não devem aparecer como script no menu) e o que o "Desinstalar" apaga. */
(function (root) {
  'use strict';

  const MAIN_FEED = 'https://raw.githubusercontent.com/TypesettingTools/DependencyControl/master/DependencyControl.json';
  const REG_KEY = 'nikosubs.depctrl';
  const MAX_FEEDS = 60;
  const FEED_TTL = 30 * 60 * 1000;

  // módulos que o NikoSubs mesmo fornece (ver js/lua-bridge.js): não se baixa nada para eles. Os que
  // no Aegisub trazem DLL ficam aqui com o substituto local, ou nenhum script que os peça instalaria.
  const PROVIDED = new Set(['l0.DependencyControl', 'BM.BadMutex', 'PT.PreciseTimer', 'SubInspector.Inspector',
    'aegisub.re', 'aegisub.util', 'aegisub.unicode', 'aegisub.clipboard', 'json', 'ffi', 'lfs',
  ]);

  /* ---------------------------------------------------------------- versões */
  function parseVersion(v) {
    if (typeof v === 'number') {
      // o DependencyControl aceita a versão já empacotada em número (0xMMmmpp)
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }
    const m = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(v == null ? '' : v));
    return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : [0, 0, 0];
  }
  function cmpVersion(a, b) {
    const x = parseVersion(a), y = parseVersion(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
  }
  const versionStr = v => parseVersion(v).join('.');

  /* ---------------------------------------------------------------- JSON tolerante */
  // feeds escritos à mão às vezes têm vírgula sobrando ({"a": 1,}); o json do DependencyControl aceita
  function parseLenient(text) {
    try { return JSON.parse(text); } catch (e) { /* tenta de novo, limpando */ }
    let out = '', inStr = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        out += c;
        if (c === '\\') { out += text[++i] || ''; continue; }
        if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; out += c; continue; }
      if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
      if (c === ',') {
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j])) j++;
        if (text[j] === '}' || text[j] === ']') continue;
      }
      out += c;
    }
    return JSON.parse(out);
  }

  /* ---------------------------------------------------------------- modelos @{...} */
  // O feed escreve URLs com variáveis (@{fileBaseUrl}@{namespace}@{fileName}) que dependem de onde a
  // string está: no feed, no script, no canal ou no arquivo. fileBaseUrl "rola": vale o mais próximo.
  function expandWith(str, vars, feeds) {
    if (typeof str !== 'string') return str;
    let s = str;
    for (let n = 0; n < 6 && s.includes('@{'); n++) {
      const before = s;
      s = s.replace(/@\{([^}:]+):([^}]+)\}/g, (all, name, key) => (name === 'feed' && feeds && feeds[key] != null ? feeds[key] : all))
        .replace(/@\{([^}:]+)\}/g, (all, name) => (vars[name] != null ? vars[name] : all));
      if (s === before) break;
    }
    return s;
  }

  /** feed bruto → { name, url, knownFeeds, scripts: [{ namespace, type, name, ..., channels }] } com URLs prontas */
  function expandFeed(raw, feedUrl) {
    const known = raw.knownFeeds && typeof raw.knownFeeds === 'object' ? raw.knownFeeds : {};
    const feedVars = { feedName: raw.name, baseUrl: raw.baseUrl };
    const v0 = Object.assign({}, feedVars);
    const knownOut = {};
    for (const [k, u] of Object.entries(known)) knownOut[k] = expandWith(String(u), v0, known);
    const scripts = [];
    for (const [section, type] of [['macros', 'macro'], ['modules', 'module']]) {
      for (const [ns, s] of Object.entries(raw[section] || {})) {
        if (!s || typeof s !== 'object') continue;
        const sv = Object.assign({}, feedVars, { namespace: ns, namespacePath: ns.replace(/\./g, '/'), scriptName: s.name });
        // fileBaseUrl de cada nível pode citar o do nível de cima (@{fileBaseUrl}/v0.5.0/): resolve em
        // cadeia; o que ainda não se sabe (@{channel} no nível do feed) fica para o nível seguinte
        const roll = (own, parent, vars) => (own == null ? parent : expandWith(String(own), Object.assign({}, vars, { fileBaseUrl: parent }), known));
        sv.fileBaseUrl = roll(s.fileBaseUrl, roll(raw.fileBaseUrl, '', feedVars), sv);
        const channels = {};
        for (const [ch, c] of Object.entries(s.channels || {})) {
          if (!c || typeof c !== 'object') continue;
          const cv = Object.assign({}, sv, { channel: ch, version: c.version });
          cv.fileBaseUrl = roll(c.fileBaseUrl, expandWith(sv.fileBaseUrl, cv, known), cv);
          const files = (c.files || []).map(f => {
            const fv = Object.assign({}, cv, { platform: f.platform, fileName: f.name });
            fv.fileBaseUrl = roll(f.fileBaseUrl, expandWith(cv.fileBaseUrl, fv, known), fv);
            return { name: String(f.name || ''), url: expandWith(f.url, fv, known), sha1: f.sha1 ? String(f.sha1).toUpperCase() : null, delete: !!f.delete, platform: f.platform || null };
          });
          const req = (c.requiredModules || []).map(m => ({
            moduleName: m.moduleName, name: m.name, version: m.version, optional: !!m.optional,
            feed: m.feed ? expandWith(String(m.feed), cv, known).replace(/^https:\s+\/\//i, 'https://') : null,
          }));
          channels[ch] = { version: c.version, released: c.released, default: !!c.default, platforms: c.platforms || null, files, requiredModules: req };
        }
        scripts.push({
          namespace: ns, type, name: s.name || ns, description: s.description || '', author: s.author || '',
          url: expandWith(s.url, sv, known), channels, changelog: s.changelog || null, feed: feedUrl,
        });
      }
    }
    return { name: raw.name || feedUrl, url: feedUrl, knownFeeds: knownOut, scripts };
  }

  /* ---------------------------------------------------------------- rede */
  // github.com/<dono>/<repo>/raw/<ref>/<caminho> redireciona para raw.githubusercontent.com, mas o
  // redirecionamento não traz CORS e o navegador recusa; indo direto, funciona
  function directUrl(u) {
    const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:raw|blob)\/(.+)$/.exec(u);
    return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` : u;
  }
  async function fetchBytes(url) {
    if (!/^https:\/\//i.test(url)) throw new Error('endereço não é https: ' + url);
    const u = directUrl(url);
    let r;
    // todos os .lua/.moon dos feeds conhecidos estão no raw.githubusercontent.com, que libera CORS; o que
    // fica em github.com/releases é DLL, que não se instala de qualquer jeito
    try { r = await fetch(u, { cache: 'no-store', credentials: 'omit' }); }
    catch (e) { throw new Error('não deu para baixar ' + url + ' (sem internet, ou o site não permite acesso pelo navegador)'); }
    if (!r.ok) throw new Error(`não deu para baixar ${url} (erro ${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  }
  async function sha1Hex(bytes) {
    const d = await crypto.subtle.digest('SHA-1', bytes);
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  const utf8 = bytes => new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');

  /* ---------------------------------------------------------------- feeds */
  const feedCache = new Map(); // url → { t, feed } | { t, error }
  async function getFeed(url, fresh) {
    const c = feedCache.get(url);
    if (c && !fresh && Date.now() - c.t < FEED_TTL) { if (c.error) throw new Error(c.error); return c.feed; }
    try {
      const feed = expandFeed(parseLenient(utf8(await fetchBytes(url))), url);
      feedCache.set(url, { t: Date.now(), feed });
      return feed;
    } catch (e) {
      const msg = 'feed ' + url + ': ' + (e.message || e);
      feedCache.set(url, { t: Date.now(), error: msg });
      throw new Error(msg);
    }
  }

  /** todos os feeds alcançáveis a partir do principal (cada um lista outros em knownFeeds) */
  async function allFeeds(opts = {}) {
    const seen = new Set(), feeds = [], errors = [];
    let wave = [opts.mainFeed || MAIN_FEED].concat(registryFeeds());
    while (wave.length && seen.size < MAX_FEEDS) {
      wave = wave.filter(u => u && !seen.has(u)).slice(0, MAX_FEEDS - seen.size);
      wave.forEach(u => seen.add(u));
      const got = await Promise.all(wave.map(u => getFeed(u, opts.fresh).then(f => f, e => { errors.push(e.message); return null; })));
      const next = [];
      for (const f of got) if (f) { feeds.push(f); next.push(...Object.values(f.knownFeeds)); }
      wave = next;
    }
    return { feeds, errors };
  }

  /** nome do script → a melhor oferta entre os feeds (a de versão mais alta no canal padrão) */
  function catalogOf(feeds) {
    const cat = new Map();
    for (const f of feeds) for (const s of f.scripts) {
      const ch = pickChannel(s);
      if (!ch) continue;
      const prev = cat.get(s.namespace);
      if (!prev || cmpVersion(pickChannel(prev).version, ch.version) < 0) cat.set(s.namespace, s);
    }
    return cat;
  }
  function pickChannel(s, name) {
    const chs = s.channels || {};
    if (name && chs[name]) return Object.assign({ name }, chs[name]);
    const keys = Object.keys(chs);
    const k = keys.find(n => chs[n].default) || keys[0];
    return k ? Object.assign({ name: k }, chs[k]) : null;
  }

  /* ---------------------------------------------------------------- registro local */
  const regRead = () => { try { return JSON.parse(localStorage.getItem(REG_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const regWrite = o => localStorage.setItem(REG_KEY, JSON.stringify(o));
  function registryFeeds() { return [...new Set(Object.values(regRead()).map(r => r.feed).filter(Boolean))]; }
  /** arquivos da pasta que são módulos instalados (não viram script no menu) */
  function moduleFiles() {
    const s = new Set();
    for (const r of Object.values(regRead())) if (r.type === 'module') for (const f of r.files || []) s.add(f);
    return s;
  }

  // onde o arquivo vai parar: a pasta é plana, então "l0.ASSFoundation" + "/Draw.moon" vira
  // l0.ASSFoundation.Draw.moon — e o require("l0.ASSFoundation.Draw") procura exatamente esse nome
  const fileNameFor = (ns, name) => (ns + name).replace(/[\\/]/g, '.');

  /** o que roda no navegador: .lua e .moon. Biblioteca nativa (.dll/.so/.dylib) não serve, e sem ela o
      módulo não funciona; um programa auxiliar de uma plataforma só (o tee.exe do petzku.util) fica de
      fora como o próprio DependencyControl faria em outro sistema. */
  function usableFiles(ch) {
    const files = [], native = [];
    for (const f of ch.files) {
      if (f.delete) continue;
      if (/\.(dll|so|dylib)$/i.test(f.name)) { native.push(f.name.replace(/^.*\//, '')); continue; }
      if (f.platform || !/\.(lua|moon)$/i.test(f.name)) continue;
      files.push(f);
    }
    return { files, native: [...new Set(native)] };
  }

  /* ---------------------------------------------------------------- instalar */
  // ctx: { put(nome, código), del(nome), has(nome), libs(nome) → bool, libVersion(nome), progress(msg) }

  /** Resolve a árvore inteira antes de baixar qualquer coisa: se uma dependência funda precisa de DLL,
      nada é gravado — sem isso, os módulos resolvidos antes ficariam na pasta sem ninguém que os use.
      feeds: lista já carregada (os feeds citados em requiredModules estão entre os conhecidos). */
  function plan(namespace, feeds, ctx, opts = {}) {
    const cat = catalogOf(feeds);
    const byUrl = new Map(feeds.map(f => [f.url, f]));
    const reg = regRead();
    const steps = [], seen = new Set();
    function one(ns, wantVersion, feedUrl, isTop, via) {
      if (seen.has(ns) || PROVIDED.has(ns)) return;
      seen.add(ns); // antes das dependências: módulos que se pedem em círculo não entram em laço
      // já instalado e novo o bastante: nada a fazer (o de cima sempre reinstala: é o que foi pedido)
      if (!isTop && reg[ns] && cmpVersion(reg[ns].version, wantVersion || 0) >= 0) return;
      // o que vem junto com o NikoSubs serve se tiver a versão pedida
      if (!isTop && ctx.libs(ns) && cmpVersion(ctx.libVersion(ns) || wantVersion || 0, wantVersion || 0) >= 0) return;
      const f = feedUrl && byUrl.get(feedUrl);
      const s = (f && f.scripts.find(x => x.namespace === ns)) || cat.get(ns) || null;
      const who = via ? ` (pedido por ${via})` : '';
      if (!s) throw new Error(`'${ns}'${who} não está em nenhum feed conhecido`);
      const ch = pickChannel(s, isTop ? opts.channel : null);
      if (!ch) throw new Error(`'${s.name}'${who} não tem nenhuma versão publicada no feed`);
      const { files, native } = usableFiles(ch);
      if (native.length) throw new Error(`'${s.name}'${who} usa uma biblioteca nativa do sistema (${native.join(', ')}), que não roda no navegador`);
      if (!files.length) throw new Error(`'${s.name}'${who} não tem arquivos para instalar`);
      for (const m of ch.requiredModules) {
        if (m.optional || !m.moduleName) continue;
        one(m.moduleName, m.version, m.feed, false, s.name);
      }
      steps.push({ s, ch, files });
    }
    one(namespace, 0, opts.feed || null, true, null);
    return steps; // dependências antes de quem as pede
  }

  async function install(namespace, ctx, opts = {}) {
    let { feeds } = opts.feeds ? { feeds: opts.feeds } : await allFeeds();
    // o feed que o próprio script declara pode não estar entre os conhecidos (e às vezes vem com um
    // espaço perdido, "https: //", que o DependencyControl original também tolera)
    if (opts.feed) {
      opts = Object.assign({}, opts, { feed: String(opts.feed).replace(/^https:\s+\/\//i, 'https://') });
      if (!feeds.some(f => f.url === opts.feed)) {
        try { feeds = feeds.concat([await getFeed(opts.feed)]); } catch (e) { /* fica com os conhecidos */ }
      }
    }
    const steps = plan(namespace, feeds, ctx, opts);
    // baixa e confere tudo antes de gravar o primeiro arquivo
    const got = [];
    for (const { s, ch, files } of steps) {
      ctx.progress(`Baixando ${s.name} ${versionStr(ch.version)}…`);
      const out = [];
      for (const f of files) {
        const bytes = await fetchBytes(f.url);
        if (f.sha1 && await sha1Hex(bytes) !== f.sha1) {
          throw new Error(`o arquivo ${f.name} de '${s.name}' chegou diferente do que o feed descreve (SHA-1 não confere): nada foi instalado`);
        }
        out.push({ nome: fileNameFor(s.namespace, f.name), codigo: utf8(bytes) });
      }
      got.push({ s, ch, out });
    }
    const log = [];
    for (const { s, ch, out } of got) {
      const ns = s.namespace;
      const reg = regRead();
      // os arquivos que a versão nova não tem mais (ou que o feed manda apagar) saem
      const old = reg[ns] ? reg[ns].files || [] : [];
      const keep = new Set(out.map(g => g.nome));
      for (const g of out) await ctx.put(g.nome, g.codigo);
      for (const n of old) if (!keep.has(n)) await ctx.del(n).catch(() => { });
      for (const f of ch.files) if (f.delete) { const n = fileNameFor(ns, f.name); if (!keep.has(n) && ctx.has(n)) await ctx.del(n).catch(() => { }); }
      const r2 = regRead();
      r2[ns] = { type: s.type, name: s.name, version: versionStr(ch.version), channel: ch.name, feed: s.feed, files: [...keep], author: s.author, at: Date.now() };
      regWrite(r2);
      log.push(`${s.type === 'module' ? 'módulo' : 'script'} ${s.name} ${versionStr(ch.version)} instalado`);
    }
    return log;
  }

  async function uninstall(namespace, ctx) {
    const reg = regRead();
    const r = reg[namespace];
    if (!r) throw new Error(`'${namespace}' não foi instalado pelo DependencyControl`);
    for (const n of r.files || []) await ctx.del(n).catch(() => { });
    delete reg[namespace];
    regWrite(reg);
    // módulos que só ele usava continuam: o DependencyControl original também não os remove sozinho
    return [`${r.name} removido`];
  }

  /** instalados com versão mais nova nos feeds */
  async function updates(opts = {}) {
    const reg = regRead();
    const { feeds, errors } = await allFeeds({ fresh: opts.fresh });
    const cat = catalogOf(feeds);
    const out = [];
    for (const [ns, r] of Object.entries(reg)) {
      let s = null;
      const f = feeds.find(x => x.url === r.feed);
      if (f) s = f.scripts.find(x => x.namespace === ns);
      if (!s) s = cat.get(ns);
      if (!s) continue;
      const ch = pickChannel(s, r.channel);
      if (ch && cmpVersion(ch.version, r.version) > 0) out.push({ namespace: ns, name: r.name, type: r.type, from: r.version, to: versionStr(ch.version), feed: s.feed });
    }
    return { updates: out, errors, feeds };
  }

  /* ---------------------------------------------------------------- o Toolbox do NikoSubs
     Entra no lugar do l0.DependencyControl.Toolbox quando ele é instalado. O original (0.9) é feito sobre
     o atualizador inteiro do DependencyControl — cache de arquivos, downloader nativo, gerenciador de
     feeds — que não existe fora do Aegisub. Este faz o mesmo trabalho pelas janelas do Aegisub, e pede
     a rede e a pasta à página com __ns_async (ver automation.js, depctrlOp). */
  const TOOLBOX_LUA = String.raw`
script_name = "DependencyControl Toolbox"
script_description = "Instala, atualiza e remove scripts dos feeds do DependencyControl"
script_version = "0.1.0"
script_author = "NikoSubs (a partir do Toolbox de line0)"
script_namespace = "l0.DependencyControl.Toolbox"

local json = require("json")
local MENU = "DependencyControl/"

local function op(name, args)
  local r = __ns_async(name, args)
  if type(r) ~= "table" then return nil, "a página não respondeu" end
  if r.erro then return nil, tostring(r.erro) end
  return r
end

local function show(title, lines, wide)
  local text = table.concat(lines, "\n")
  local dlg = { { class = "label", x = 0, y = 0, width = 8, height = 1, label = title } }
  if #lines > 0 then
    dlg[2] = { class = "textbox", x = 0, y = 1, width = 8, height = math.min(14, math.max(3, #lines + 1)), text = text, name = "t" }
  end
  aegisub.dialog.display(dlg, { "OK" }, { ok = "OK", cancel = "OK" })
end

local function install()
  local r, err = op("catalogo", {})
  if not r then return show("Não deu para ler os feeds do DependencyControl:", { err }) end
  if #r.itens == 0 then return show("Nenhum script encontrado nos feeds.", r.avisos or {}) end
  local items, by = {}, {}
  for _, s in ipairs(r.itens) do
    local lab = s.nome .. " " .. s.versao .. " (" .. s.namespace .. ")"
    if s.instalado then lab = lab .. " · instalado " .. s.instalado end
    if s.problema then lab = lab .. " · não roda no NikoSubs" end
    items[#items + 1] = lab
    by[lab] = s
  end
  local btn, res = aegisub.dialog.display({
    { class = "label", x = 0, y = 0, width = 8, height = 1,
      label = ("%d scripts em %d feeds. Escolha o que instalar (digite para procurar na lista):"):format(#items, r.feeds) },
    { class = "dropdown", name = "s", x = 0, y = 1, width = 8, height = 1, items = items, value = items[1] },
    { class = "label", x = 0, y = 2, width = 8, height = 1,
      label = "Os módulos de que ele precisa vêm junto; os que o NikoSubs já traz não são baixados de novo." },
  }, { "Instalar", "Cancelar" }, { ok = "Instalar", cancel = "Cancelar" })
  if btn ~= "Instalar" then return end
  local s = by[res.s]
  if not s then return end
  if s.problema then return show(s.nome .. " não pode ser instalado aqui:", { s.problema }) end
  local r2, err2 = op("instalar", { namespace = s.namespace })
  if not r2 then return show("Não deu para instalar " .. s.nome .. ":", { err2 }) end
  show(s.nome .. " " .. s.versao .. " instalado. Ele já aparece no menu Automação.", r2.log or {})
end

local function update()
  local r, err = op("atualizacoes", {})
  if not r then return show("Não deu para ler os feeds do DependencyControl:", { err }) end
  if #r.itens == 0 then
    return show(r.instalados > 0 and "Tudo em dia: nenhum script instalado por aqui tem versão nova."
      or "Nenhum script foi instalado pelo DependencyControl ainda (os importados à mão não têm feed para atualizar).", {})
  end
  local dlg = { { class = "label", x = 0, y = 0, width = 8, height = 1, label = "Versões novas encontradas:" } }
  for i, u in ipairs(r.itens) do
    dlg[#dlg + 1] = { class = "checkbox", name = "u" .. i, x = 0, y = i, width = 8, height = 1, value = true,
      label = ("%s%s: %s → %s"):format(u.nome, u.tipo == "module" and " (módulo)" or "", u.de, u.para) }
  end
  local btn, res = aegisub.dialog.display(dlg, { "Atualizar", "Cancelar" }, { ok = "Atualizar", cancel = "Cancelar" })
  if btn ~= "Atualizar" then return end
  local log = {}
  for i, u in ipairs(r.itens) do
    if res["u" .. i] then
      local r2, err2 = op("instalar", { namespace = u.namespace })
      if r2 then for _, l in ipairs(r2.log or {}) do log[#log + 1] = l end
      else log[#log + 1] = u.nome .. ": " .. tostring(err2) end
    end
  end
  show("Atualização concluída.", log)
end

local function uninstall()
  local r, err = op("instalados", {})
  if not r then return show("Erro:", { err }) end
  if #r.itens == 0 then
    return show("Nada para remover: nenhum script foi instalado pelo DependencyControl. Os importados à mão saem em Automação → Gerenciar scripts.", {})
  end
  local items, by = {}, {}
  for _, s in ipairs(r.itens) do
    local lab = ("%s %s (%s%s)"):format(s.nome, s.versao, s.namespace, s.tipo == "module" and ", módulo" or "")
    items[#items + 1] = lab
    by[lab] = s
  end
  local btn, res = aegisub.dialog.display({
    { class = "label", x = 0, y = 0, width = 8, height = 1, label = "Remover qual?" },
    { class = "dropdown", name = "s", x = 0, y = 1, width = 8, height = 1, items = items, value = items[1] },
    { class = "label", x = 0, y = 2, width = 8, height = 1, label = "Os arquivos dele saem da pasta automacao. Módulos usados por outros scripts continuam." },
  }, { "Remover", "Cancelar" }, { ok = "Remover", cancel = "Cancelar" })
  if btn ~= "Remover" then return end
  local s = by[res.s]
  local r2, err2 = op("remover", { namespace = s.namespace })
  if not r2 then return show("Não deu para remover " .. s.nome .. ":", { err2 }) end
  show(s.nome .. " removido.", {})
end

-- submenu de cada script, como o "Macro Configuration" do original
local function macroConfig()
  local file = aegisub.decode_path("?user/config/l0.DependencyControl.json")
  local data = {}
  local h = io.open(file, "r")
  if h then local ok, d = pcall(json.decode, h:read("*a")) h:close() if ok and type(d) == "table" then data = d end end
  data.macros = type(data.macros) == "table" and data.macros or {}
  local list = {}
  for ns, rec in pairs(data.macros) do
    if type(rec) == "table" and ns ~= "l0.DependencyControl.Toolbox" then list[#list + 1] = { ns = ns, rec = rec } end
  end
  if #list == 0 then return show("Nenhum script com DependencyControl carregado ainda.", {}) end
  table.sort(list, function(a, b) return tostring(a.rec.name):lower() < tostring(b.rec.name):lower() end)
  local dlg = {
    { class = "label", x = 0, y = 0, width = 4, height = 1, label = "Script" },
    { class = "label", x = 4, y = 0, width = 4, height = 1, label = "Submenu (use / para níveis; vazio = o padrão do script)" },
  }
  for i, e in ipairs(list) do
    dlg[#dlg + 1] = { class = "label", x = 0, y = i, width = 4, height = 1, label = tostring(e.rec.name) .. " " .. tostring(e.rec.version or "") }
    dlg[#dlg + 1] = { class = "edit", name = "m" .. i, x = 4, y = i, width = 4, height = 1, text = e.rec.customMenu or "" }
  end
  local btn, res = aegisub.dialog.display(dlg, { "Salvar", "Cancelar" }, { ok = "Salvar", cancel = "Cancelar" })
  if btn ~= "Salvar" then return end
  for i, e in ipairs(list) do
    local v = tostring(res["m" .. i] or ""):gsub("^%s+", ""):gsub("%s+$", "")
    e.rec.customMenu = v ~= "" and v or nil
  end
  h = io.open(file, "w")
  if not h then return show("Não deu para salvar a configuração.", {}) end
  h:write(json.encode(data)) h:close()
  op("recarregar", {})
  show("Menus salvos. Os scripts foram recarregados.", {})
end

aegisub.register_macro(MENU .. "Instalar script", "Baixa um script dos feeds do DependencyControl, com os módulos de que ele precisa", install)
aegisub.register_macro(MENU .. "Atualizar scripts", "Procura versões novas dos scripts instalados pelo DependencyControl", update)
aegisub.register_macro(MENU .. "Desinstalar script", "Remove um script instalado pelo DependencyControl", uninstall)
aegisub.register_macro(MENU .. "Configurar menus", "Escolhe em que submenu aparece cada script", macroConfig)
`;
  const isToolbox = code => /\bscript_namespace\s*=\s*["']l0\.DependencyControl\.Toolbox["']/.test(String(code));

  root.DepCtrlNet = {
    TOOLBOX_LUA, isToolbox, isToolboxNs: ns => ns === 'l0.DependencyControl.Toolbox',
    MAIN_FEED, PROVIDED, parseVersion, cmpVersion, versionStr, parseLenient, expandFeed, directUrl,
    allFeeds, getFeed, catalogOf, pickChannel, usableFiles, plan, install, uninstall, updates,
    registry: regRead, moduleFiles, fileNameFor,
  };
})(typeof window !== 'undefined' ? window : globalThis);
