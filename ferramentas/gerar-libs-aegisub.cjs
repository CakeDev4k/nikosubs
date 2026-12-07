// Gera js/vendor/moonscript.js (compilador MoonScript) e js/vendor/aegisub-libs.js (bibliotecas do
// ecossistema do Aegisub, pré-compiladas de MoonScript para Lua). Os dois arquivos gerados não se editam
// à mão: mude aqui e rode de novo.
//
// Uso:  node ferramentas/gerar-libs-aegisub.cjs <pasta-com-as-fontes>
//
// A pasta precisa ter (baixe e extraia; os nomes são os das pastas dentro dos .tar.gz do GitHub):
//   moonscript-0.5.0/                     github.com/leafo/moonscript/archive/refs/tags/v0.5.0.tar.gz
//   moonscript-master/                    github.com/leafo/moonscript/archive/refs/heads/master.tar.gz
//                                         (só para tirar dele a correção do "update", ver abaixo)
//   lulpeg.lua                            raw.githubusercontent.com/pygy/LuLPeg/master/lulpeg.lua
//   ASSFoundation-master/                 github.com/TypesettingTools/ASSFoundation (master)
//   Functional-master/                    github.com/TypesettingTools/Functional (master)
//   Aegisub-Motion-DepCtrl/               github.com/TypesettingTools/Aegisub-Motion (ramo DepCtrl)
//   Yutils-master/                        github.com/TypesettingTools/Yutils (master)
//   arch1t3cht-Aegisub-Scripts-main/      github.com/TypesettingTools/arch1t3cht-Aegisub-Scripts (main)
//   DependencyControl-master/             github.com/TypesettingTools/DependencyControl (master)
//   aeg/util.moon, aeg/argcheck.moon      github.com/Aegisub/Aegisub, automation/include/aegisub/
//   json.lua                              raw.githubusercontent.com/rxi/json.lua/master/json.lua
//
// Licenças: js/vendor/aegisub-libs-LICENSES.txt. Leva ~1 minuto (o compilador roda dentro do fengari).
globalThis.window = globalThis;
const fs = require('fs'), path = require('path');
const SRC = process.argv[2];
if (!SRC) { console.error('uso: node ferramentas/gerar-libs-aegisub.cjs <pasta-com-as-fontes>'); process.exit(1); }
const PROJ = path.join(__dirname, '..');
const F = require(path.join(PROJ, 'js/vendor/fengari-web.js'));
const { lua, lauxlib, lualib, to_luastring } = F;

// ---------- fontes do compilador
const MSDIR = path.join(SRC, 'moonscript-0.5.0/moonscript');
const compilerMods = {};
const walk = (d, pre, out, ext) => {
  for (const f of fs.readdirSync(d).sort()) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) { walk(p, pre + f + '.', out, ext); continue; }
    if (!f.endsWith(ext)) continue;
    let name = pre + f.slice(0, -ext.length);
    if (name.endsWith('.init')) name = name.slice(0, -5);
    out[name] = p;
  }
};
const msFiles = {};
walk(MSDIR, 'moonscript.', msFiles, '.lua');
for (const [k, p] of Object.entries(msFiles)) if (!k.startsWith('moonscript.cmd')) compilerMods[k] = fs.readFileSync(p, 'utf8');
// A única mudança no MoonScript 0.5.0: o "update" (x[k] *= 2) do master. O do 0.5.0 usa o mesmo nó da
// chave dos dois lados da conta, e com chave interpolada (x["#{a}"].b *= 2, que o PerspectiveMotion usa)
// o segundo lado sai sem compilar. O Aegisub compila isso certo porque traz um MoonScript mais novo.
{
  const grab = s => { const i = s.indexOf('  update = function(self, node)'), j = s.indexOf('\n  import = function(self, node)', i); if (i < 0 || j < 0) throw new Error('update não encontrado'); return s.slice(i, j); };
  const k = 'moonscript.transform.statement';
  const master = fs.readFileSync(path.join(SRC, 'moonscript-master/moonscript/transform/statement.lua'), 'utf8');
  compilerMods[k] = compilerMods[k].replace(grab(compilerMods[k]), grab(master));
}
compilerMods.lpeg = fs.readFileSync(path.join(SRC, 'lulpeg.lua'), 'utf8');

// LuLPeg guarda estado entre parses (o segundo arquivo herda a pilha de indentação do primeiro):
// um estado Lua novo por compilação
let L;
function fresh() {
L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
lua.lua_getglobal(L, to_luastring('package')); lua.lua_getfield(L, -1, to_luastring('preload'));
for (const [k, v] of Object.entries(compilerMods)) {
  if (lauxlib.luaL_loadbuffer(L, to_luastring(v), null, to_luastring('@' + k)) !== 0) throw new Error(k + ': ' + lua.lua_tojsstring(L, -1));
  lua.lua_setfield(L, -2, to_luastring(k));
}
lua.lua_settop(L, 0);
}
const COMPILE = `local src, name = ... local code, err = require("moonscript.base").to_lua(src) if not code then error(name .. ": " .. tostring(err), 0) end return code`;
function compile(src, name) {
  fresh();
  if (lauxlib.luaL_loadbuffer(L, to_luastring(COMPILE), null, to_luastring('=compile')) !== 0) throw new Error('load');
  lua.lua_pushstring(L, to_luastring(src)); lua.lua_pushstring(L, to_luastring(name));
  const st = lua.lua_pcall(L, 2, 1, 0);
  const out = lua.lua_tojsstring(L, -1); lua.lua_settop(L, 0);
  if (st !== 0) throw new Error(out);
  return out;
}

// ---------- bibliotecas
const LIBS = SRC;
const libs = {}; // nome do módulo -> { file, kind }
const add = (name, file) => { libs[name] = file; };
// ASSFoundation
add('l0.ASSFoundation', path.join(LIBS, 'ASSFoundation-master/l0/ASSFoundation.moon'));
{ const o = {}; walk(path.join(LIBS, 'ASSFoundation-master/l0/ASSFoundation'), 'l0.ASSFoundation.', o, '.moon'); Object.assign(libs, o);
  const o2 = {}; walk(path.join(LIBS, 'ASSFoundation-master/l0/ASSFoundation'), 'l0.ASSFoundation.', o2, '.lua'); Object.assign(libs, o2); }
add('l0.Functional', path.join(LIBS, 'Functional-master/Functional.moon'));
for (const f of fs.readdirSync(path.join(LIBS, 'Aegisub-Motion-DepCtrl/src'))) add('a-mo.' + f.replace(/\.moon$/, ''), path.join(LIBS, 'Aegisub-Motion-DepCtrl/src', f));
add('Yutils', path.join(LIBS, 'Yutils-master/src/Yutils.lua'));
for (const f of fs.readdirSync(path.join(LIBS, 'arch1t3cht-Aegisub-Scripts-main/modules/arch'))) add('arch.' + f.replace(/\.moon$/, ''), path.join(LIBS, 'arch1t3cht-Aegisub-Scripts-main/modules/arch', f));
add('aegisub.util', path.join(LIBS, 'aeg/util.moon'));
add('aegisub.argcheck', path.join(LIBS, 'aeg/argcheck.moon'));
add('json', path.join(LIBS, 'json.lua'));
add('l0.DependencyControl.Logger', path.join(LIBS, 'DependencyControl-master/modules/DependencyControl/Logger.moon'));
add('l0.DependencyControl.UnitTestSuite', path.join(LIBS, 'DependencyControl-master/modules/DependencyControl/UnitTestSuite.moon'));

const out = {};
let total = 0;
for (const [name, file] of Object.entries(libs).sort()) {
  const src = fs.readFileSync(file, 'utf8');
  const t = Date.now();
  out[name] = file.endsWith('.moon') ? compile(src, name) : src;
  if (name === 'Yutils') {
    // sem ffi não há fontes do sistema: a mensagem original ("pangocairo library couldn't be loaded")
    // não diz nada a quem usa; esta diz o que dá e o que não dá para fazer
    const msg = '"converter texto em desenho precisa ler as fontes do sistema, e o NikoSubs (no navegador) não tem esse acesso. Funciona em linhas que já são desenho (\\\\p1)"';
    const A1 = `error("pangocairo library couldn't be loaded", 2)`, A2 = `error("fontconfig library couldn't be loaded", 2)`;
    if (!out[name].includes(A1) || !out[name].includes(A2)) throw new Error('Yutils: mensagens de fonte não encontradas');
    out[name] = out[name].replace(A1, 'error(' + msg + ', 2)')
      .replace(A2, 'error("a lista de fontes do sistema não está disponível no NikoSubs", 2)');
    // com o servidor local, as fontes do PC chegam pelo app (js/lua-bridge.js, __ns_font/__ns_list_fonts):
    // create_font e list_fonts passam para lá antes do código de ffi, que aqui não roda
    const B1 = 'local upscale = FONT_PRECISION', B2 = 'local fonts = {n = 0}';
    if (out[name].split(B1).length !== 2 || out[name].split(B2).length !== 2) throw new Error('Yutils: pontos de fonte não encontrados');
    out[name] = out[name]
      .replace(B1, 'if __ns_font then return __ns_font(family, bold, italic, underline, strikeout, size, xscale, yscale, hspace) end ' + B1)
      .replace(B2, 'if __ns_list_fonts then return __ns_list_fonts(with_filenames) end ' + B2);
  }
  total += Date.now() - t;
  process.stderr.write(`${name} ${Date.now() - t}ms\n`);
}
process.stderr.write(`total ${total}ms, ${Object.keys(out).length} módulos\n`);

const head = (lines) => lines.map(l => '// ' + l).join('\n') + '\n';
const libsJs = head([
  'GERADO — não edite à mão. Bibliotecas usadas por scripts de automação do Aegisub, já compiladas',
  'de MoonScript para Lua (MoonScript 0.5.0 + correção do "update" de master). Licenças completas em',
  'js/vendor/aegisub-libs-LICENSES.txt.',
  '  l0.ASSFoundation.*  — TypesettingTools/ASSFoundation (MIT, line0)',
  '  l0.Functional       — TypesettingTools/Functional (MIT, line0)',
  '  a-mo.*              — TypesettingTools/Aegisub-Motion, ramo DepCtrl (licença própria, permissiva)',
  '  Yutils              — TypesettingTools/Yutils (MIT, Christoph "Youka" Spanknebel); fontes vêm do app (servidor',
  '                        local) e as mensagens de erro de fonte viram uma explicação em português',
  '  arch.*              — TypesettingTools/arch1t3cht-Aegisub-Scripts (MIT, arch1t3cht)',
  '  aegisub.util, aegisub.argcheck — Aegisub (ISC, Thomas Goyne)',
  '  json                — rxi/json.lua (MIT, rxi)',
  '  l0.DependencyControl.Logger, .UnitTestSuite — TypesettingTools/DependencyControl (MIT, line0); o resto do',
  '                        DependencyControl é substituído por uma versão local em js/lua-bridge.js',
]) + 'window.AegisubLibs = ' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(PROJ, 'js/vendor/aegisub-libs.js'), libsJs);

const msJs = head([
  'GERADO — não edite à mão. Compilador MoonScript para rodar dentro do fengari (num Web Worker).',
  '  moonscript.*  — leafo/moonscript 0.5.0 (MIT, Leaf Corcoran). Um único trecho alterado:',
  '                  transform/statement.lua "update" trazido do master (o 0.5.0 quebra em',
  '                  x["#{a}"].b *= 2, que o Aegisub compila normalmente).',
  '  lpeg          — pygy/LuLPeg, LPeg reescrito em Lua puro (MIT; o módulo re é do LPeg, PUC-Rio).',
  'Licenças completas em js/vendor/aegisub-libs-LICENSES.txt.',
]) + 'self.MoonSources = ' + JSON.stringify(compilerMods) + ';\n';
fs.writeFileSync(path.join(PROJ, 'js/vendor/moonscript.js'), msJs);
console.log('ok', (libsJs.length / 1024).toFixed(0) + 'KB', (msJs.length / 1024).toFixed(0) + 'KB');
