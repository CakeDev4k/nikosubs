/* =========================================================
   lua-bridge.js — roda scripts de automação do Aegisub (Lua) no NikoSubs

   O interpretador é o fengari (Lua 5.3 em JavaScript, js/vendor). O Aegisub usa LuaJIT
   (Lua 5.1), então o prelúdio abaixo recria o que mudou de uma versão para a outra
   (unpack, loadstring, setfenv, module, string.format aceitando decimal em %d, bit.*)
   e imita a API aegisub.* que os scripts usam.

   Decisões que importam:
   - Cada script ganha o próprio estado Lua, como no Aegisub: dois scripts que definem
     uma função global com o mesmo nome não se atropelam.
   - Os scripts Lua NÃO têm acesso à página (não abrimos a biblioteca "js" do fengari,
     io/os são de mentira e require só acha as bibliotecas daqui e a pasta automacao).
     Um script do Aegisub nunca precisou da página; deixar fechado faz um script baixado
     da internet valer menos como porta de entrada do que um .js.
   - aegisub.dialog.display no Aegisub trava o script até o usuário responder. Aqui a
     janela é assíncrona, então a macro roda dentro de uma corrotina que pausa na janela
     e é retomada com a resposta.
   - O arquivo de legendas que o script vê (subs) é montado do projeto a cada execução e
     lido de volta no fim; o automation.js cuida do desfazer e de reverter se der erro.
   ========================================================= */
(function () {
  'use strict';
  const F = window.fengari;
  if (!F) { console.warn('fengari não carregado: scripts Lua desligados'); return; }
  const { lua, lauxlib, lualib, to_luastring } = F;
  const dec = new TextDecoder('utf-8');
  const ls = s => to_luastring(String(s));

  /* =================== PRELÚDIO LUA =================== */
  const PRELUDE = String.raw`
local JS = __ns_js
__ns_js = nil

---------------------------------------------------------------- Lua 5.1 / LuaJIT
unpack = unpack or table.unpack
loadstring = loadstring or function(s, chunkname) return load(s, chunkname) end
table.getn = table.getn or function(t) return #t end
table.maxn = table.maxn or function(t)
  local m = 0
  for k in pairs(t) do if type(k) == "number" and k > m then m = k end end
  return m
end
math.pow = math.pow or function(a, b) return a ^ b end
math.mod = math.mod or math.fmod
math.ldexp = math.ldexp or function(m, e) return m * 2.0 ^ e end
math.log10 = math.log10 or function(x) return math.log(x, 10) end
math.atan2 = math.atan2 or function(y, x) return math.atan(y, x) end
math.cosh = math.cosh or function(x) return (math.exp(x) + math.exp(-x)) / 2 end
math.sinh = math.sinh or function(x) return (math.exp(x) - math.exp(-x)) / 2 end
math.tanh = math.tanh or function(x) local a, b = math.exp(x), math.exp(-x) return (a - b) / (a + b) end
string.gfind = string.gfind or string.gmatch

-- setfenv/getfenv: no 5.2+ o ambiente é a upvalue _ENV da função
function setfenv(fn, env)
  if type(fn) == "number" then fn = debug.getinfo(fn + 1, "f").func end
  local i = 1
  while true do
    local name = debug.getupvalue(fn, i)
    if name == "_ENV" then
      debug.upvaluejoin(fn, i, function() return env end, 1)
      break
    elseif not name then
      break
    end
    i = i + 1
  end
  return fn
end
function getfenv(fn)
  if fn == nil or fn == 0 then return _G end
  if type(fn) == "number" then
    local info = debug.getinfo(fn + 1, "f")
    if not info then return _G end
    fn = info.func
  end
  local i = 1
  while true do
    local name, val = debug.getupvalue(fn, i)
    if name == "_ENV" then return val elseif not name then break end
    i = i + 1
  end
  return _G
end

-- module() do 5.1 (unicode.lua do Aegisub usa)
function module(name, ...)
  local M = package.loaded[name]
  if type(M) ~= "table" then
    M = _G[name]
    if type(M) ~= "table" then M = {} end
    package.loaded[name] = M
  end
  if not name:find(".", 1, true) then _G[name] = M end
  M._NAME = name
  M._M = M
  M._PACKAGE = name:match("^(.*)%.") or ""
  setfenv(2, M)
  for _, f in ipairs({...}) do f(M) end
  return M
end
package.seeall = package.seeall or function(M)
  local mt = getmetatable(M) or {}
  mt.__index = _G
  setmetatable(M, mt)
end

-- LuaJIT aceita número decimal em %d/%x/%c (trunca); o Lua 5.3 dá erro
do
  local fmt, floor, ceil, mtype, huge = string.format, math.floor, math.ceil, math.type, math.huge
  local INT = { d = true, i = true, x = true, X = true, o = true, c = true }
  string.format = function(f, ...)
    local n = select("#", ...)
    if n == 0 then return fmt(f) end
    local args = { ... }
    local i = 0
    for conv in tostring(f):gmatch("%%[-+ #0]*%d*%.?%d*(.)") do
      if conv ~= "%" then
        i = i + 1
        local v = args[i]
        if INT[conv] then
          if type(v) == "string" then v = tonumber(v) or v end
          if mtype(v) == "float" then
            if v ~= v or v == huge or v == -huge then v = 0
            elseif v >= 0 then v = floor(v) else v = ceil(v) end
            args[i] = math.tointeger(v) or v
          end
        end
      end
    end
    return fmt(f, table.unpack(args, 1, n))
  end
end

-- ipairs que respeita __ipairs (o Lua 5.3 deixou de consultar; o LuaJIT do Aegisub consulta)
do
  local raw_ipairs = ipairs
  ipairs = function(t)
    local mt = getmetatable(t)
    if type(mt) == "table" and mt.__ipairs then return mt.__ipairs(t) end
    return raw_ipairs(t)
  end
end

-- No Lua 5.1/LuaJIT, "%x" (x que não é dígito nem %) no texto de troca do gsub vira só "x"; o 5.3
-- dá erro. Bibliotecas do Aegisub contam com o jeito antigo (o Logger do DependencyControl, por exemplo)
do
  local gsub, find = string.gsub, string.find
  local function fix(c) if c == "%" or c:match("^%d$") then return "%" .. c end return c end
  string.gsub = function(s, p, r, n)
    if type(r) == "string" and find(r, "%", 1, true) then r = gsub(r, "%%(.?)", fix) end
    return gsub(s, p, r, n)
  end
end

-- biblioteca bit do LuaJIT (inteiros de 32 bits)
do
  local function tobit(x)
    x = math.floor(tonumber(x) or 0) % 4294967296
    if x >= 2147483648 then x = x - 4294967296 end
    return math.tointeger(x) or 0
  end
  local function fold(op)
    return function(a, ...)
      local r = tobit(a)
      for _, b in ipairs({...}) do r = tobit(op(r, tobit(b))) end
      return r
    end
  end
  bit = {
    tobit = tobit,
    band = fold(function(a, b) return a & b end),
    bor = fold(function(a, b) return a | b end),
    bxor = fold(function(a, b) return a ~ b end),
    bnot = function(a) return tobit(~tobit(a)) end,
    lshift = function(a, n) return tobit(tobit(a) << (tobit(n) & 31)) end,
    rshift = function(a, n) return tobit((tobit(a) & 0xFFFFFFFF) >> (tobit(n) & 31)) end,
    arshift = function(a, n) return tobit(tobit(a) >> (tobit(n) & 31)) end,
    tohex = function(a, n) n = n or 8 return string.format("%0" .. math.abs(n) .. (n < 0 and "X" or "x"), tobit(a) & ((1 << (4 * math.abs(n))) - 1)) end,
  }
  package.loaded.bit = bit
end

---------------------------------------------------------------- saída (log)
local out = {}
local function emit(level, msg) out[#out + 1] = { level = level, msg = msg } end
local function debug_out(...)
  local n = select("#", ...)
  local a = { ... }
  local level = 0
  if type(a[1]) == "number" and n >= 2 then
    level = a[1]
    a = { select(2, ...) }
    n = n - 1
  end
  local msg
  if n > 1 then msg = string.format(table.unpack(a, 1, n))
  elseif a[1] == nil then msg = ""
  else msg = tostring(a[1]) end
  emit(level, msg)
end
print = function(...)
  local t = {}
  for i = 1, select("#", ...) do t[i] = tostring((select(i, ...))) end
  emit(0, table.concat(t, "\t") .. "\n")
end

---------------------------------------------------------------- arquivos (de mentira)
-- os scripts podem guardar configuração; vai para o armazenamento do navegador
do
  local function newfile(path, content, mode)
    local f = { path = path, buf = content, pos = 1, mode = mode, closed = false }
    local function readone(fmtv)
      local b = f.buf
      if type(fmtv) == "number" then
        if f.pos > #b then return nil end
        local s = b:sub(f.pos, f.pos + fmtv - 1)
        f.pos = f.pos + #s
        return s
      end
      fmtv = tostring(fmtv or "l"):gsub("^%*", "")
      local c = fmtv:sub(1, 1)
      if c == "a" then local s = b:sub(f.pos) f.pos = #b + 1 return s end
      if c == "n" then
        local s, e = b:find("^%s*[-+]?%d*%.?%d+[eE]?[-+]?%d*", f.pos)
        if not s then return nil end
        f.pos = e + 1
        return tonumber(b:sub(s, e))
      end
      if f.pos > #b then return nil end
      local e = b:find("\n", f.pos, true)
      local line
      if e then line = b:sub(f.pos, c == "L" and e or e - 1) f.pos = e + 1
      else line = b:sub(f.pos) f.pos = #b + 1 end
      if c ~= "L" then line = line:gsub("\r$", "") end
      return line
    end
    function f:read(...)
      local n = select("#", ...)
      if n == 0 then return readone("l") end
      local r = {}
      for i = 1, n do r[i] = readone((select(i, ...))) end
      return table.unpack(r, 1, n)
    end
    function f:lines(fmtv) return function() return readone(fmtv or "l") end end
    function f:write(...)
      for i = 1, select("#", ...) do f.buf = f.buf .. tostring((select(i, ...))) end
      return f
    end
    function f:flush() if f.mode ~= "r" then JS.fs_write(f.path, f.buf) end return true end
    function f:close() if not f.closed then f.closed = true f:flush() end return true end
    function f:seek(whence, off)
      whence, off = whence or "cur", off or 0
      if whence == "set" then f.pos = off + 1 elseif whence == "end" then f.pos = #f.buf + off + 1 else f.pos = f.pos + off end
      return f.pos - 1
    end
    function f:setvbuf() return true end
    return f
  end
  io = io or {}
  io.open = function(path, mode)
    path, mode = tostring(path), tostring(mode or "r")
    local m = mode:sub(1, 1)
    if m == "r" then
      local c = JS.fs_read(path)
      if not c then return nil, path .. ": No such file or directory", 2 end
      return newfile(path, c, "r")
    elseif m == "w" then return newfile(path, "", "w")
    elseif m == "a" then return newfile(path, JS.fs_read(path) or "", "a")
    end
    return nil, "modo inválido: " .. mode
  end
  io.lines = function(path, fmtv)
    if path == nil then return function() return nil end end
    local f, err = io.open(path, "r")
    if not f then error(err, 2) end
    return f:lines(fmtv)
  end
  io.close = function(f) if f then return f:close() end return true end
  io.write = function(...) for i = 1, select("#", ...) do emit(0, tostring((select(i, ...)))) end return io end
  io.read = function() return nil end
  io.popen = function() return nil, "io.popen não é permitido no NikoSubs" end
  io.output = function() return io end
  io.input = function() return io end
  io.stdout = { write = function(self, ...) io.write(...) return self end, close = function() end, flush = function() end }
  io.stderr = io.stdout
  os.execute = function() return nil, "os.execute não é permitido no NikoSubs" end
  os.exit = function() error("os.exit não é permitido no NikoSubs", 2) end
  os.getenv = function() return nil end
  os.remove = function(path) if JS.fs_remove(tostring(path)) then return true end return nil, tostring(path) .. ": No such file or directory" end
  os.rename = function(a, b)
    local c = JS.fs_read(tostring(a))
    if not c then return nil, tostring(a) .. ": No such file or directory" end
    JS.fs_write(tostring(b), c) JS.fs_remove(tostring(a))
    return true
  end
  local tmpn = 0
  os.tmpname = function() tmpn = tmpn + 1 return "nikosubs:/temp/tmp" .. tmpn end
end

---------------------------------------------------------------- include / require
function include(name)
  local code, real = JS.include(tostring(name))
  if not code then error("include: arquivo não encontrado: " .. tostring(name), 2) end
  local f, err = load(code, "@" .. real, "t", _G)
  if not f then error(err, 2) end
  return f()
end
dofile = function(name)
  local code, real = JS.include(tostring(name))
  if not code then
    code = JS.fs_read(tostring(name))
    real = tostring(name)
  end
  if not code then error("dofile: arquivo não encontrado: " .. tostring(name), 2) end
  local f, err = load(code, "@" .. real, "t", _G)
  if not f then error(err, 2) end
  return f()
end
loadfile = function(name, mode, env)
  local code, real = JS.include(tostring(name))
  if not code then code = JS.fs_read(tostring(name)) real = tostring(name) end
  if not code then return nil, tostring(name) .. ": No such file or directory" end
  return load(code, "@" .. real, mode or "t", env or _G)
end
package.path = ""
package.cpath = ""
package.loadlib = function() return nil, "bibliotecas nativas não são suportadas", "absent" end
do
  local preload = package.searchers[1]
  package.searchers = {
    preload,
    function(name)
      -- .moon da pasta chegam aqui já compilados para Lua (o automation.js compila antes de carregar).
      -- A pasta é plana: require("a.b") é o arquivo a.b.lua. Nada de a/b.lua — o include() procura pelo
      -- nome final, e require("pl.utils") acabaria no utils.lua do Aegisub em vez do utils do Penlight
      local tries = { name .. ".lua", name .. ".init.lua", name .. ".moon", name .. ".init.moon" }
      for _, c in ipairs(tries) do
        local code, real = JS.include(c)
        if code then
          local f, err = load(code, "@" .. real, "t", _G)
          if not f then error(err, 0) end
          return f, real
        end
      end
      -- caminhos que o próprio script pôs em package.path apontando para a pasta de includes do Aegisub
      -- (o Penlight do myaa acrescenta include/myaa/?.lua): a pasta aqui é plana, então
      -- include/myaa/pl/path.lua é o arquivo myaa.pl.path.lua
      for tmpl in tostring(package.path):gmatch("[^;]+") do
        local rel = tmpl:match("automation/include/(.*)$") or tmpl:match("automation/autoload/(.*)$")
        if rel then
          local flat = (rel:gsub("%?", (name:gsub("%.", "/")))):gsub("/", ".")
          local code, real = JS.include(flat)
          if code then
            local f, err = load(code, "@" .. real, "t", _G)
            if not f then error(err, 0) end
            return f, real
          end
        end
      end
      -- depois da pasta, as bibliotecas que acompanham o NikoSubs (ASSFoundation, Aegisub-Motion…)
      local code = JS.lib(name)
      if code then
        local f, err = load(code, "@" .. name, "t", _G)
        if not f then error(err, 0) end
        return f, name
      end
      if name:match("^moonscript") then
        return "\n\t'" .. name .. "' é o compilador MoonScript; scripts que compilam e rodam outros scripts enquanto funcionam (como o AegisubChain) não são suportados no NikoSubs"
      end
      if name:match("^l0%.DependencyControl%.") then
        return "\n\t'" .. name .. "' é uma parte interna do DependencyControl (atualizador e gerenciador), que o NikoSubs não tem"
      end
      return "\n\tmódulo '" .. name .. "' não está entre as bibliotecas do NikoSubs nem na pasta automacao"
    end,
  }
end

---------------------------------------------------------------- karaokê
local function split_tags(block)
  local list, cur, depth = {}, nil, 0
  for i = 1, #block do
    local c = block:sub(i, i)
    if c == "\\" and depth == 0 then
      if cur then list[#list + 1] = cur end
      cur = "\\"
    else
      if c == "(" then depth = depth + 1 elseif c == ")" and depth > 0 then depth = depth - 1 end
      cur = (cur or "") .. c
    end
  end
  if cur then list[#list + 1] = cur end
  return list
end

-- mesma regra do AssKaraoke do Aegisub 3.0: kara[0] vazio, \K vira \kf,
-- tags que não são de karaokê ficam no texto da sílaba em que aparecem
local function parse_karaoke_data(line)
  local text = tostring(line.text or "")
  local res = { [0] = { duration = 0, start_time = 0, end_time = 0, tag = "", text = "", text_stripped = "" } }
  local syl = { start = 0, duration = 0, tag = "\\k", text = "", stripped = "" }
  local function push()
    res[#res + 1] = { duration = syl.duration, start_time = syl.start, end_time = syl.start + syl.duration,
      tag = syl.tag, text = syl.text, text_stripped = syl.stripped }
  end
  local pos = 1
  while pos <= #text do
    local a, b = text:find("{[^}]*}", pos)
    local plain = text:sub(pos, (a or #text + 1) - 1)
    if #plain > 0 then syl.text = syl.text .. plain syl.stripped = syl.stripped .. plain end
    if not a then break end
    local block = text:sub(a + 1, b - 1)
    if not block:find("\\", 1, true) then
      syl.text = syl.text .. "{" .. block .. "}"
    else
      local open = false
      for _, tag in ipairs(split_tags(block)) do
        local kname, kval = tag:match("^\\([kK][fo]?)%s*(%d+%.?%d*)%s*$")
        if kname then
          if open then syl.text = syl.text .. "}" open = false end
          if kname == "K" then kname = "kf" end
          if syl.duration > 0 or syl.stripped ~= "" then
            push()
            syl.text, syl.stripped = "", ""
          end
          syl.tag = "\\" .. kname
          syl.start = syl.start + syl.duration
          syl.duration = math.floor(tonumber(kval) * 10 + 0.5)
        else
          syl.text = syl.text .. (open and "" or "{") .. tag
          open = true
        end
      end
      if open then syl.text = syl.text .. "}" end
    end
    pos = b + 1
  end
  push()
  return res
end

---------------------------------------------------------------- quadros ↔ tempo
-- A conta do libaegisub (vfr.cpp) para vídeo de taxa constante, no modo START que a API Lua usa:
-- frame_from_ms(ms_from_frame(f)) == f, e o arredondamento bate com o do Aegisub quadro a quadro.
-- Em decimais (exatos até 2^53) porque os inteiros do fengari têm 32 bits e ms * 24000 estoura.
local VFR_NUM, VFR_DEN = 24000, 1001 -- 23,976 fps (o NikoSubs não lê o fps do vídeo)
local function trunc(x) if x < 0 then return math.ceil(x) end return math.floor(x) end
local function vfr_time_exact(f)
  if f < 0 then return trunc(f * VFR_DEN * 1000 / VFR_NUM) end
  if f == 0 then return 0 end
  return math.floor((f * 1000 * VFR_DEN + VFR_NUM // 2) / VFR_NUM)
end
local function vfr_frame_exact(ms)
  if ms < 0 then return trunc((trunc(ms * VFR_NUM / VFR_DEN) - 999) / 1000) end
  if ms == 0 then return 0 end
  return trunc(trunc((ms * VFR_NUM + VFR_DEN - 1) / VFR_DEN) / 1000)
end
local function vfr_frame_start(ms) local v = vfr_frame_exact(ms - 1) + 1 return math.tointeger(v) or v end
local function vfr_time_start(f)
  local prev, cur = vfr_time_exact(f - 1), vfr_time_exact(f)
  local v = prev + trunc((cur - prev + 1) / 2)
  return math.tointeger(v) or v
end

---------------------------------------------------------------- aegisub.*
local MARK, CANCEL = {}, setmetatable({}, { __tostring = function() return "cancelado pelo script" end })
local ASYNC = {}
__ns_missing = {}
local nop = function() end
__ns = { macros = {}, filters = {} }
-- pede à página uma operação que leva tempo (baixar um feed, instalar arquivos) e espera a resposta,
-- do mesmo jeito que aegisub.dialog.display espera a janela. Só dentro de uma macro.
function __ns_async(op, args)
  if not coroutine.isyieldable() then error("esta operação só funciona dentro de uma macro", 2) end
  return (coroutine.yield(ASYNC, op, args or {}))
end

aegisub = {
  lua_automation_version = 4,
  register_macro = function(name, desc, fn, validate, is_active)
    if type(fn) ~= "function" then error("register_macro: o terceiro argumento precisa ser uma função", 2) end
    __ns.macros[#__ns.macros + 1] = { name = tostring(name), desc = desc and tostring(desc) or "", fn = fn,
      validate = type(validate) == "function" and validate or nil }
  end,
  register_filter = function(name) __ns.filters[#__ns.filters + 1] = tostring(name) end,
  set_undo_point = nop,
  cancel = function() error(CANCEL, 0) end,
  gettext = function(s) return s end,
  debug = { out = debug_out },
  log = debug_out,
  progress = { set = nop, task = nop, title = nop, is_cancelled = function() return false end },
  dialog = {
    display = function(dialog, buttons, ids)
      if not coroutine.isyieldable() then error("aegisub.dialog.display só funciona dentro de uma macro", 2) end
      return coroutine.yield(MARK, dialog, buttons, ids)
    end,
    open = function() emit(1, "aegisub.dialog.open (escolher arquivo) não é suportado no NikoSubs\n") return nil end,
    save = function() emit(1, "aegisub.dialog.save (salvar arquivo) não é suportado no NikoSubs\n") return nil end,
  },
  video_size = function() return JS.video_size() end,
  frame_from_ms = function(ms) if ms == nil then return nil end return vfr_frame_start(tonumber(ms)) end,
  ms_from_frame = function(f) if f == nil then return nil end return vfr_time_start(tonumber(f)) end,
  keyframes = function() return {} end,
  decode_path = function(p) return (tostring(p):gsub("^%?(%a+)", function(k) return "nikosubs:/" .. k end)) end,
  text_extents = function(style, text) return JS.text_extents(style, tostring(text or "")) end,
  parse_karaoke_data = parse_karaoke_data,
  project_properties = function() return JS.project() end,
  file_name = function() return JS.file_name() end,
  get_audio_selection = function() return nil end,
  set_status_text = nop,
  gui = { get_cursor = function() return nil end, set_cursor = nop },
}
package.loaded.aegisub = aegisub

package.preload["aegisub.clipboard"] = function()
  return { get = function() return nil end, set = function(s) JS.clip_set(tostring(s)) return true end }
end
package.preload["aegisub.unicode"] = function()
  include("unicode.lua")
  local u = _G.unicode
  u.to_upper_case = u.to_upper_case or function(s) return JS.upper(tostring(s)) end
  u.to_lower_case = u.to_lower_case or function(s) return JS.lower(tostring(s)) end
  u.to_fold_case = u.to_fold_case or function(s) return JS.lower(tostring(s)) end
  return u
end
package.preload["aegisub.util"] = function()
  -- o util.moon do Aegisub 3.2 (vem nas bibliotecas); sem elas, o equivalente montado sobre o 3.0
  local code = JS.lib("aegisub.util")
  if code then return assert(load(code, "@aegisub.util", "t", _G))() end
  include("utils-auto4.lua")
  return {
    copy = table.copy, deep_copy = table.copy_deep, ass_color = ass_color, ass_alpha = ass_alpha,
    ass_style_color = ass_style_color, extract_color = extract_color, alpha_from_style = alpha_from_style,
    color_from_style = color_from_style, HSV_to_RGB = HSV_to_RGB, HSL_to_RGB = HSL_to_RGB,
    trim = string.trim, headtail = string.headtail, words = string.words, clamp = clamp,
    interpolate = interpolate, interpolate_color = interpolate_color, interpolate_alpha = interpolate_alpha,
  }
end

-- aegisub.re: a mesma API do re.moon do Aegisub 3.2, com o boost::regex trocado pelo RegExp do JS.
-- O que muda de verdade é a sintaxe aceita: a do JS, que cobre o que scripts de legenda usam.
package.preload["aegisub.re"] = function()
  local FLAG = {}
  local re = {}
  for name, value in pairs({ ICASE = 1, NOSUB = 2, COLLATE = 4, NEWLINE_ALT = 8, NO_MOD_M = 16, NO_MOD_S = 32,
                             MOD_S = 64, MOD_X = 128, NO_EMPTY_SUBEXPRESSIONS = 256 }) do
    re[name] = setmetatable({ name = name, value = value }, FLAG)
  end
  local function isflag(v) return type(v) == "table" and getmetatable(v) == FLAG end
  local function process_flags(...)
    local f = 0
    for i = 1, select("#", ...) do
      local v = select(i, ...)
      if not isflag(v) then error("Flags must follow all non-flag arguments", 3) end
      f = f | v.value
    end
    return f
  end
  local function unpack_args(...)
    local n, at = select("#", ...), nil
    for i = 1, n do if isflag((select(i, ...))) then at = i break end end
    if not at then return 0, ... end
    local args = table.pack(...)
    return process_flags(select(at, ...)), table.unpack(args, 1, at - 1)
  end
  local function search(r, str, start)
    if start > #str then return end
    return JS.re_search(r, str, start)
  end
  local function match(r, str, start) return JS.re_match(r, str, start) end
  local function get_match(m, idx)
    local a, b = m[idx * 2 + 1], m[idx * 2 + 2]
    if not a then return end
    return a, b
  end

  local RegEx = {}
  RegEx.__index = RegEx
  RegEx.__class = RegEx

  local function replace_match(m, func, str, last, acc)
    if last < m.last then acc[#acc + 1] = str:sub(last, m.first - 1) end
    local repl = func(m.str, m.first, m.last)
    acc[#acc + 1] = type(repl) == "string" and repl or m.str
    return m.first, m.last + 1
  end
  local function do_single_replace_fun(r, func, str, acc, pos)
    local matches = r:match(str, pos)
    if not matches then return pos end
    local start = #matches == 1 and 1 or 2
    local last, first = pos, nil
    for i = start, #matches do first, last = replace_match(matches[i], func, str, last, acc) end
    if first == last then
      acc[#acc + 1] = str:sub(last, last)
      last = last + 1
    end
    return last, matches[1].first <= #str
  end
  local function do_replace_fun(r, func, str, max)
    local acc, pos = {}, 1
    for i = 1, max do
      local more
      pos, more = do_single_replace_fun(r, func, str, acc, pos)
      if not more then break end
    end
    return table.concat(acc, "") .. str:sub(pos)
  end

  function RegEx:gsplit(str, skip_empty, max_split)
    if not max_split or max_split <= 0 then max_split = #str end
    local start, prev = 0, 1
    local function do_split()
      if not str or #str == 0 then return end
      local first, last
      if max_split > 0 then first, last = search(self._regex, str, start) end
      if not first or first > #str then
        local ret = str:sub(prev, #str)
        str = nil
        if skip_empty and #ret == 0 then return nil end
        return ret
      end
      local ret = str:sub(prev, first - 1)
      prev = last + 1
      start = start >= last and start + 1 or last
      if skip_empty and #ret == 0 then return do_split() end
      max_split = max_split - 1
      return ret
    end
    return do_split
  end
  function RegEx:split(str, skip_empty, max_split)
    local out = {}
    for v in self:gsplit(str, skip_empty, max_split) do out[#out + 1] = v end
    return out
  end
  function RegEx:gfind(str)
    local start = 0
    return function()
      local first, last = search(self._regex, str, start)
      if not first then return end
      start = last > start and last or start + 1
      return str:sub(first, last), first, last
    end
  end
  function RegEx:find(str)
    local ret = {}
    for s, f, l in self:gfind(str) do ret[#ret + 1] = { str = s, first = f, last = l } end
    return next(ret) and ret
  end
  function RegEx:sub(str, repl, max_count)
    if not max_count or max_count == 0 then max_count = #str + 1 end
    if type(repl) == "function" then return do_replace_fun(self, repl, str, max_count) end
    if type(repl) == "string" then return JS.re_replace(self._regex, repl, str, max_count) end
    error("re.sub: a troca precisa ser texto ou função", 2)
  end
  function RegEx:gmatch(str, start)
    start = start and start - 1 or 0
    local m = match(self._regex, str, start)
    local i = 0
    return function()
      if not m then return end
      local first, last = get_match(m, i)
      if not first then return end
      i = i + 1
      return { str = str:sub(first + start, last + start), first = first + start, last = last + start }
    end
  end
  function RegEx:match(str, start)
    local ret = {}
    for v in self:gmatch(str, start) do ret[#ret + 1] = v end
    if next(ret) == nil then return nil end
    return ret
  end

  local function real_compile(pattern, level, flags)
    if pattern == "" then error("Regular expression must not be empty", level + 1) end
    local id, err = JS.re_compile(pattern, flags)
    if not id then error(err, level + 1) end
    return setmetatable({ _regex = id, _level = level }, RegEx)
  end
  local function gen_wrapper(impl)
    return function(str, pattern, ...)
      if type(str) ~= "string" then error("re." .. impl .. ": o primeiro argumento precisa ser texto", 2) end
      if type(pattern) ~= "string" then error("re." .. impl .. ": o padrão precisa ser texto", 2) end
      local args = table.pack(unpack_args(...))
      local r = real_compile(pattern, 3, args[1])
      return r[impl](r, str, table.unpack(args, 2, args.n))
    end
  end
  re.compile = function(pattern, ...) return real_compile(pattern, 2, process_flags(...)) end
  for _, k in ipairs({ "split", "gsplit", "find", "gfind", "match", "gmatch", "sub" }) do re[k] = gen_wrapper(k) end
  return re
end

-- Bibliotecas nativas (DLL via LuaJIT ffi) não existem no navegador. Os stubs deixam os módulos que
-- só as usam em algumas funções carregarem; a função que precisar delas dá um erro que diz o porquê.
-- o Aegisub roda LuaJIT, e scripts leem jit.os ao carregar para montar caminhos e comandos
-- ("Windows" faria alguns tentarem DLLs do sistema; "Other" é um valor que o próprio LuaJIT usa)
jit = { os = "Other", arch = "x64", version = "LuaJIT 2.1.0 (NikoSubs: Lua 5.3)", version_num = 20100,
  on = function() end, off = function() end, flush = function() end, status = function() return false end }
package.preload["ffi"] = function()
  local function nope(what) return function() error("ffi." .. what .. ": bibliotecas nativas (ffi do LuaJIT) não existem no NikoSubs", 2) end end
  return { os = "NikoSubs", arch = "js", cdef = function() end, load = nope("load"), new = nope("new"),
           typeof = nope("typeof"), cast = nope("cast"), string = nope("string"), metatype = nope("metatype"),
           istype = function() return false end, gc = function(x) return x end,
           C = setmetatable({}, { __index = function(_, k) error("ffi.C." .. tostring(k) .. ": bibliotecas nativas não existem no NikoSubs", 2) end }) }
end
-- Yutils.decode.create_font/list_fonts chegam aqui (ver FONTES no JS): o objeto que o original devolve
function __ns_font(family, bold, italic, underline, strikeout, size, xscale, yscale, hspace)
  xscale, yscale, hspace = xscale or 1, yscale or 1, hspace or 0
  local id, err = JS.font_open(family, bold, italic)
  if not id then error(err, 3) end
  return {
    metrics = function()
      local h, a, d, il, el = JS.font_metrics(id, size)
      return { height = h * yscale, ascent = a * yscale, descent = d * yscale, internal_leading = il * yscale, external_leading = el * yscale }
    end,
    text_extents = function(text)
      if type(text) ~= "string" then error("text expected", 2) end
      local w, n = JS.font_extents(id, size, text)
      return { width = (w + hspace * n) * xscale, height = size * yscale }
    end,
    text_to_shape = function(text)
      if type(text) ~= "string" then error("text expected", 2) end
      return JS.font_shape(id, size, hspace, xscale, yscale, text)
    end,
  }
end
function __ns_list_fonts()
  local fonts = { n = 0 }
  for i, name in ipairs(JS.font_list()) do
    fonts[i] = { name = name, longname = name, style = "Regular", type = "TrueType" }
    fonts.n = i
  end
  return fonts
end
package.preload["lfs"] = function()
  return { attributes = function() return nil, "sem acesso ao disco" end, currentdir = function() return "nikosubs:/" end,
           mkdir = function() return true end, rmdir = function() return true end, chdir = function() return nil, "sem acesso ao disco" end,
           dir = function() return function() return nil end end, touch = function() return true end }
end
package.preload["SubInspector.Inspector"] = function()
  -- medidor de contornos do texto renderizado (DLL do libass): sem ele, o ASSFoundation avisa ao pedir os limites da linha
  return setmetatable({ version = "0.7.2" }, { __call = function()
    return nil, "o SubInspector (medidor dos contornos do texto, uma biblioteca nativa) não existe no NikoSubs"
  end })
end
package.preload["BM.BadMutex"] = function()
  return { lock = function() return true end, tryLock = function() return true end, unlock = function() return true end, version = "0.1.3" }
end
package.preload["PT.PreciseTimer"] = function()
  local T = {}
  T.__index = T
  local function new() return setmetatable({ t0 = os.clock() }, T) end
  function T:timeElapsed() return os.clock() - self.t0 end
  T.sleep = function() end
  return setmetatable({ sleep = T.sleep, version = "0.1.5" }, { __call = new })
end

-- DependencyControl local. O original baixa, atualiza e confere versões de bibliotecas pela internet;
-- aqui as bibliotecas já vêm com o NikoSubs, então ele só carrega, registra macros e guarda configurações.
package.preload["l0.DependencyControl"] = function()
  local json = require("json")
  local Logger = require("l0.DependencyControl.Logger")
  local DepCtrl = {}
  DepCtrl.__index = DepCtrl
  local configDir = "?user/config"
  -- Módulos que se pedem em círculo (a-mo.Tags ↔ a-mo.Transform): quem chega primeiro recebe um
  -- marcador que passa a apontar para o módulo de verdade quando ele chama register — como no original
  local LOADED = {}

  -- configuração geral (a mesma do original: l0.DependencyControl.json): guarda os scripts que já se
  -- apresentaram e o submenu que o usuário escolheu para cada um no Toolbox ("Configurar menus")
  local globalFile = configDir .. "/l0.DependencyControl.json"
  local function globalRead()
    local h = io.open(aegisub.decode_path(globalFile), "r")
    if not h then return {} end
    local txt = h:read("*a") h:close()
    local ok, data = pcall(json.decode, txt)
    return ok and type(data) == "table" and data or {}
  end
  local function remember(self)
    if self.moduleName or type(self.namespace) ~= "string" then return end
    local data = globalRead()
    data.macros = type(data.macros) == "table" and data.macros or {}
    local rec = type(data.macros[self.namespace]) == "table" and data.macros[self.namespace] or {}
    local name, version = tostring(self.name or self.namespace), tostring(self.version or "")
    if rec.name == name and rec.version == version then return end
    rec.name, rec.version, rec.author = name, version, self.author and tostring(self.author) or nil
    data.macros[self.namespace] = rec
    local h = io.open(aegisub.decode_path(globalFile), "w")
    if h then h:write(json.encode(data)) h:close() end
  end

  local function new(_, args)
    args = args or {}
    local self = setmetatable({}, DepCtrl)
    for k, v in pairs(args) do if type(k) ~= "number" then self[k] = v end end
    self.requiredModules = args[1] or {}
    self.moduleName = args.moduleName
    self.namespace = args.moduleName or args.namespace or script_namespace
    self.name = args.name or script_name or self.namespace
    self.description = args.description or script_description
    self.author = args.author or script_author
    self.version = args.version or script_version
    self.configFile = args.configFile or ((self.namespace or "script") .. ".json")
    self.configDir = configDir
    self.ref = {}
    if self.moduleName and not LOADED[self.moduleName] then
      LOADED[self.moduleName] = setmetatable({ __depCtrlDummy = true, version = self }, self.ref)
    end
    if not args.__noRecord then pcall(remember, self) end
    return self
  end

  local function modName(m) if type(m) == "table" then return m[1] or m.moduleName end return m end

  function DepCtrl:requireModules(modules)
    modules = modules or self.requiredModules
    local out = {}
    for i, m in ipairs(modules) do
      local name = modName(m)
      local ok, res
      if LOADED[name] then ok, res = true, LOADED[name] else ok, res = pcall(require, name) end
      if not ok and LOADED[name] and rawget(LOADED[name], "__depCtrlDummy") then LOADED[name] = nil end
      -- não existe em lugar nenhum (e não só deu erro ao carregar): a página pode baixar do feed e tentar de novo
      if not ok and tostring(res):find("module '" .. name .. "' not found", 1, true) then
        __ns_missing[#__ns_missing + 1] = { moduleName = name, version = type(m) == "table" and m.version and tostring(m.version) or nil,
          feed = type(m) == "table" and m.feed or nil, optional = type(m) == "table" and m.optional or nil, script = tostring(self.name) }
      end
      if not ok then
        if not (type(m) == "table" and m.optional) then
          error(string.format("%s precisa do módulo '%s', que não carregou:\n%s", tostring(self.name), tostring(name), tostring(res)), 2)
        end
        res = nil
      end
      out[i] = res
    end
    return table.unpack(out, 1, #modules)
  end

  function DepCtrl:checkOptionalModules(...)
    local names = select("#", ...) == 1 and type((...)) == "table" and (...) or { ... }
    local missing = {}
    for _, m in ipairs(names) do
      local name = modName(m)
      if not package.loaded[name] and not pcall(require, name) then missing[#missing + 1] = name end
    end
    if #missing == 0 then return true end
    return false, "módulos opcionais ausentes: " .. table.concat(missing, ", ")
  end

  function DepCtrl:getLogger(args)
    args = args or {}
    args.fileBaseName = args.fileBaseName or self.namespace
    if args.toFile == nil then args.toFile = false end
    args.defaultLevel = args.defaultLevel or 3
    args.prefix = args.prefix or (self.moduleName and ("[" .. tostring(self.name) .. "]"))
    return Logger(args)
  end

  function DepCtrl:register(selfRef)
    self.ref.__index = selfRef
    if self.moduleName then LOADED[self.moduleName] = selfRef end
    self.ref = selfRef
    return selfRef
  end
  DepCtrl.registerTests = function() end

  function DepCtrl:registerMacro(name, description, process, validate, isActive, submenu)
    if type(name) == "function" then
      process, validate, isActive, submenu = name, description, process, validate
      name, description = self.name, self.description
    end
    name, description = name or self.name, description or self.description
    if submenu == true then submenu = self.name end
    local rec = (globalRead().macros or {})[self.namespace]
    if type(rec) == "table" and type(rec.customMenu) == "string" and rec.customMenu:match("%S") then submenu = rec.customMenu end
    local menu = submenu and (tostring(submenu) .. "/" .. tostring(name)) or tostring(name)
    aegisub.register_macro(menu, description, process, validate, isActive)
  end
  function DepCtrl:registerMacros(macros, submenuDefault)
    if submenuDefault == nil then submenuDefault = true end
    for _, m in ipairs(macros or {}) do
      local idx = type(m[1]) == "function" and 4 or 6
      if m[idx] == nil then m[idx] = submenuDefault end
      self:registerMacro(table.unpack(m, 1, 6))
    end
  end

  function DepCtrl:getConfigFileName() return aegisub.decode_path(configDir .. "/" .. self.configFile) end

  -- configuração em JSON no disco virtual; c é a tabela que o script lê e altera
  local Config = {}
  Config.__index = Config
  local function deepcopy(t)
    if type(t) ~= "table" then return t end
    local o = {}
    for k, v in pairs(t) do o[k] = deepcopy(v) end
    return o
  end
  local function readAll(file)
    local h = io.open(file, "r")
    if not h then return {} end
    local txt = h:read("*a") h:close()
    local ok, data = pcall(json.decode, txt)
    return ok and type(data) == "table" and data or {}
  end
  function Config:load()
    local data = readAll(self.file)
    local sec = data
    for _, k in ipairs(self.section) do sec = type(sec) == "table" and sec[k] or nil end
    self.c = deepcopy(self.defaults)
    if type(sec) == "table" then for k, v in pairs(sec) do self.c[k] = v end end
    return true
  end
  function Config:write()
    local data = readAll(self.file)
    local node = data
    for _, k in ipairs(self.section) do
      if type(node[k]) ~= "table" then node[k] = {} end
      node = node[k]
    end
    for k in pairs(node) do node[k] = nil end
    for k, v in pairs(self.c) do node[k] = v end
    local h = io.open(self.file, "w")
    if not h then return false end
    h:write(json.encode(data)) h:close()
    return true
  end
  function Config:delete() self.c = deepcopy(self.defaults) return self:write() end
  function Config:import(tbl, keys, updateOnly)
    for k, v in pairs(tbl or {}) do
      local wanted = true
      if keys then wanted = false for _, kk in ipairs(keys) do if kk == k then wanted = true end end end
      if wanted and (not updateOnly or self.c[k] ~= nil) then self.c[k] = v end
    end
  end
  function Config:getSectionHandler(section, defaults, noLoad)
    local s = {}
    for _, k in ipairs(self.section) do s[#s + 1] = k end
    for _, k in ipairs(type(section) == "table" and section or { section }) do s[#s + 1] = k end
    return Config.new(self.file, defaults, s, noLoad)
  end
  function Config.new(file, defaults, section, noLoad)
    local self = setmetatable({ file = file, defaults = defaults or {},
      section = type(section) == "table" and section or (section and { section } or {}), c = {} }, Config)
    if noLoad then self.c = deepcopy(self.defaults) else self:load() end
    return self
  end
  function DepCtrl:getConfigHandler(defaults, section, noLoad)
    return Config.new(self:getConfigFileName(), defaults, section, noLoad)
  end

  DepCtrl.version = new(nil, { name = "DependencyControl (NikoSubs)", version = "0.6.3", moduleName = "l0.DependencyControl", __noRecord = true })
  DepCtrl.Logger = Logger
  DepCtrl.ConfigHandler = Config
  -- o Functional usa as comparações (equals, itemsEqual) que moram aqui
  DepCtrl.UnitTestSuite = require("l0.DependencyControl.UnitTestSuite")
  -- partes do atualizador/gerenciador que só as ferramentas do próprio DependencyControl usam
  local INTERNAL = { Domain = 1, SemanticVersion = 1, FeedManager = 1, FeedTrust = 1, FeedInventory = 1, UpdateTask = 1,
    updater = 1, config = 1, Environment = 1, ScriptUpdateRecord = 1, FileCache = 1, Updater = 1, UpdateFeed = 1,
    Record = 1, ModuleLoader = 1, getAllRegisteredRecords = 1 }
  return setmetatable(DepCtrl, { __call = new, __index = function(_, k)
    if INTERNAL[k] then
      error("DependencyControl." .. tostring(k) .. " é parte do atualizador e gerenciador do DependencyControl, que o NikoSubs não tem: as bibliotecas já vêm com o app", 2)
    end
  end })
end

---------------------------------------------------------------- o arquivo de legendas (subs)
local function copyline(l)
  local c = {}
  for k, v in pairs(l) do
    if type(v) == "table" then
      local t = {}
      for k2, v2 in pairs(v) do t[k2] = v2 end
      c[k] = t
    else
      c[k] = v
    end
  end
  return c
end

local function newsubs(lines)
  local S, M = {}, {}
  local function strip(first, ...) if first == S then return ... end return first, ... end
  local function at(i, allow_end, lvl)
    local n = #lines
    if type(i) ~= "number" then error("índice de linha inválido: " .. tostring(i), lvl or 3) end
    i = math.floor(i)
    if i < 1 or i > n + (allow_end and 1 or 0) then
      error("linha " .. i .. " não existe (o arquivo tem " .. n .. ")", lvl or 3)
    end
    return i
  end
  local function checkline(l, lvl)
    if type(l) ~= "table" then error("linha precisa ser uma tabela, veio " .. type(l), lvl or 3) end
    return copyline(l)
  end
  function M.insert(...)
    local args = table.pack(strip(...))
    local i = at(args[1], true)
    for k = 2, args.n do table.insert(lines, i + k - 2, checkline(args[k])) end
  end
  function M.append(...)
    local args = table.pack(strip(...))
    for k = 1, args.n do lines[#lines + 1] = checkline(args[k]) end
  end
  function M.delete(...)
    local args = table.pack(strip(...))
    local list = {}
    if type(args[1]) == "table" then list = args[1] else for k = 1, args.n do list[#list + 1] = args[k] end end
    local seen, idx = {}, {}
    for _, i in ipairs(list) do
      i = at(i)
      if not seen[i] then seen[i] = true idx[#idx + 1] = i end
    end
    table.sort(idx, function(a, b) return a > b end)
    for _, i in ipairs(idx) do table.remove(lines, i) end
  end
  function M.deleterange(...)
    local a, b = strip(...)
    a, b = at(a), at(b)
    for i = b, a, -1 do table.remove(lines, i) end
  end
  setmetatable(S, {
    __index = function(_, k)
      if type(k) == "number" then return copyline(lines[at(k, false, 2)]) end
      if k == "n" then return #lines end
      return M[k]
    end,
    __newindex = function(_, k, v)
      if type(k) ~= "number" then error("não dá para mudar o campo '" .. tostring(k) .. "' do arquivo", 2) end
      if k == 0 then lines[#lines + 1] = checkline(v, 3)
      elseif k < 0 then table.insert(lines, at(-k, true, 2), checkline(v, 3))
      else lines[at(k, false, 2)] = checkline(v, 3) end
    end,
    __len = function() return #lines end,
    -- for i, l in ipairs(subs): o Aegisub (LuaJIT) atende por __ipairs, que o Lua 5.3 não consulta
    __ipairs = function(t)
      return function(_, i)
        i = i + 1
        if i <= #lines then return i, t[i] end
      end, t, 0
    end,
  })
  return S
end

---------------------------------------------------------------- execução (chamada pelo JavaScript)
local cur = nil

function __ns_list()
  local r = {}
  for i, m in ipairs(__ns.macros) do r[i] = { name = m.name, desc = m.desc, validate = m.validate ~= nil } end
  return r
end
function __ns_take_log()
  local r = out
  out = {}
  return r
end

local function step(...)
  local c = cur
  local res = table.pack(coroutine.resume(c.co, ...))
  if not res[1] then
    cur = nil
    local err = res[2]
    if err == CANCEL then return { state = "cancel", log = c.log } end
    local msg = type(err) == "string" and err or tostring(err)
    return { state = "error", msg = msg, trace = debug.traceback(c.co, msg), log = c.log }
  end
  if coroutine.status(c.co) == "dead" then
    cur = nil
    return { state = "done", lines = c.lines, sel = res[2], active = res[3], log = c.log }
  end
  if res[2] == MARK then return { state = "dialog", dialog = res[3], buttons = res[4], ids = res[5] } end
  if res[2] == ASYNC then return { state = "async", op = res[3], args = res[4] } end
  cur = nil
  return { state = "error", msg = "o script pausou (coroutine.yield) fora de uma janela; isso não é suportado", log = c.log }
end

function __ns_start(i, data)
  local m = __ns.macros[i]
  out = {}
  local lines = data.lines or {}
  local subs = newsubs(lines)
  local co = coroutine.create(function() return m.fn(subs, data.sel or {}, data.active) end)
  -- script em laço infinito travaria a página: a cada milhão de instruções o JS confere o relógio
  debug.sethook(co, function() if JS.tick() then error("interrompido: o script demorou demais", 0) end end, "", 1000000)
  cur = { co = co, lines = lines, log = out }
  return step()
end
function __ns_resume(button, values)
  if not cur then return { state = "error", msg = "nenhuma macro em andamento" } end
  return step(button, values or {})
end
function __ns_abort() cur = nil end
function __ns_validate(i, data)
  local m = __ns.macros[i]
  if not m or not m.validate then return true end
  local saved = out
  out = {}
  local ok, r = pcall(m.validate, newsubs(data.lines or {}), data.sel or {}, data.active)
  out = saved
  return ok and r and true or false
end
`;

  /* =================== CONVERSÃO JS <-> LUA =================== */
  function strAt(L, i) { const b = lua.lua_tolstring(L, i); return b ? dec.decode(b) : ''; }
  /** mensagem de um erro Lua, seja texto ou outro valor (tabela, nil...) */
  function errAt(L, i) {
    if (lua.lua_type(L, i) === lua.LUA_TSTRING) return strAt(L, i);
    const b = lauxlib.luaL_tolstring(L, i);
    const m = b ? dec.decode(b) : '';
    lua.lua_pop(L, 1);
    return 'erro no interpretador Lua: ' + m;
  }

  function scalarAt(L, i) {
    switch (lua.lua_type(L, i)) {
      case lua.LUA_TBOOLEAN: return lua.lua_toboolean(L, i);
      case lua.LUA_TNUMBER: return lua.lua_tonumber(L, i);
      case lua.LUA_TSTRING: return strAt(L, i);
      default: return undefined;
    }
  }

  /** valor Lua -> JS. Tabelas 1..n viram array; a profundidade é limitada porque as
   *  tabelas do karaskel apontam umas para as outras (syl.line = line) */
  function toJs(L, idx, depth = 0) {
    idx = lua.lua_absindex(L, idx);
    const t = lua.lua_type(L, idx);
    if (t !== lua.LUA_TTABLE) return t === lua.LUA_TNIL || t === lua.LUA_TNONE ? null : scalarAt(L, idx);
    if (depth > 6) return null;
    const obj = {};
    let n = 0, isArr = true;
    lua.lua_pushnil(L);
    while (lua.lua_next(L, idx) !== 0) {
      const kt = lua.lua_type(L, -2);
      let k;
      if (kt === lua.LUA_TNUMBER) k = lua.lua_tonumber(L, -2);
      else if (kt === lua.LUA_TSTRING) k = strAt(L, -2);
      if (k !== undefined) {
        if (typeof k !== 'number' || !Number.isInteger(k) || k < 1) isArr = false;
        const v = toJs(L, -1, depth + 1);
        if (v !== undefined) { obj[k] = v; n++; }
      }
      lua.lua_pop(L, 1);
    }
    if (isArr && n > 0) {
      const arr = [];
      for (let i = 1; i <= n; i++) { if (!(i in obj)) return obj; arr.push(obj[i]); }
      return arr;
    }
    return obj;
  }
  const asArray = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).sort((a, b) => a - b).map(k => v[k]) : []);

  function pushJs(L, v) {
    if (v === null || v === undefined) lua.lua_pushnil(L);
    else if (typeof v === 'boolean') lua.lua_pushboolean(L, v);
    else if (typeof v === 'number') {
      // o fengari usa inteiros de 32 bits; fora disso vai como decimal
      if (Number.isInteger(v) && v >= -2147483648 && v <= 2147483647) lua.lua_pushinteger(L, v);
      else lua.lua_pushnumber(L, v);
    } else if (typeof v === 'string') lua.lua_pushstring(L, ls(v));
    else if (Array.isArray(v)) {
      lua.lua_createtable(L, v.length, 0);
      v.forEach((x, i) => { pushJs(L, x); lua.lua_rawseti(L, -2, i + 1); });
    } else if (typeof v === 'object') {
      const keys = Object.keys(v).filter(k => v[k] !== undefined);
      lua.lua_createtable(L, 0, keys.length);
      for (const k of keys) { pushJs(L, v[k]); lua.lua_setfield(L, -2, ls(k)); }
    } else lua.lua_pushnil(L);
  }

  /* campos que voltam de cada tipo de linha. Lidos um a um (e não a tabela inteira)
     porque o script pode ter pendurado na linha estruturas enormes ou circulares */
  const FIELDS = {
    info: ['key', 'value'],
    style: ['name', 'fontname', 'fontsize', 'color1', 'color2', 'color3', 'color4', 'bold', 'italic', 'underline', 'strikeout',
      'scale_x', 'scale_y', 'spacing', 'angle', 'borderstyle', 'outline', 'shadow', 'align', 'margin_l', 'margin_r', 'margin_t', 'margin_b', 'margin_v', 'encoding'],
    dialogue: ['comment', 'layer', 'start_time', 'end_time', 'style', 'actor', 'margin_l', 'margin_r', 'margin_t', 'margin_b', 'margin_v', 'effect', 'text', '__nsid'],
  };
  function getField(L, idx, k) { lua.lua_getfield(L, idx, ls(k)); const v = scalarAt(L, -1); lua.lua_pop(L, 1); return v; }
  function readLines(L, idx) {
    idx = lua.lua_absindex(L, idx);
    if (lua.lua_type(L, idx) !== lua.LUA_TTABLE) return [];
    const n = lua.lua_rawlen(L, idx), out = [];
    for (let i = 1; i <= n; i++) {
      lua.lua_rawgeti(L, idx, i);
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const top = lua.lua_gettop(L);
        const o = { class: getField(L, top, 'class') };
        for (const f of FIELDS[o.class] || []) o[f] = getField(L, top, f);
        out.push(o);
      } else out.push({ class: 'unknown' });
      lua.lua_pop(L, 1);
    }
    return out;
  }

  /** chama uma função global do prelúdio e devolve o resultado convertido */
  function call(ctx, name, args, reader) {
    const L = ctx.L;
    lua.lua_settop(L, 0);
    lua.lua_getglobal(L, ls(name));
    for (const a of args) pushJs(L, a);
    const st = lua.lua_pcall(L, args.length, 1, 0);
    if (st !== lua.LUA_OK) {
      const msg = errAt(L, -1);
      lua.lua_settop(L, 0);
      throw new Error(msg);
    }
    try { return reader ? reader(L, -1) : toJs(L, -1); } finally { lua.lua_settop(L, 0); }
  }
  function readStatus(L, idx) {
    idx = lua.lua_absindex(L, idx);
    const st = { state: getField(L, idx, 'state'), msg: getField(L, idx, 'msg'), trace: getField(L, idx, 'trace') };
    const sub = (k, fn) => { lua.lua_getfield(L, idx, ls(k)); const v = fn(L, -1); lua.lua_pop(L, 1); return v; };
    st.log = asArray(sub('log', (L2, i) => toJs(L2, i, 4)));
    if (st.state === 'dialog') {
      st.dialog = asArray(sub('dialog', (L2, i) => toJs(L2, i, 3)));
      st.buttons = sub('buttons', (L2, i) => toJs(L2, i, 5));
      st.ids = sub('ids', (L2, i) => toJs(L2, i, 5)) || {};
    } else if (st.state === 'async') {
      st.op = getField(L, idx, 'op');
      st.args = sub('args', (L2, i) => toJs(L2, i, 6)) || {};
    } else if (st.state === 'done') {
      st.lines = sub('lines', readLines);
      st.sel = sub('sel', (L2, i) => toJs(L2, i, 5));
      st.active = getField(L, idx, 'active');
    }
    return st;
  }

  /* =================== FUNÇÕES JS VISTAS PELO PRELÚDIO =================== */
  const FS_KEY = 'nikosubs.luafs';
  const fsAll = () => { try { return JSON.parse(localStorage.getItem(FS_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const fsSave = o => { try { localStorage.setItem(FS_KEY, JSON.stringify(o)); return true; } catch (e) { return false; } };
  const canvas = document.createElement('canvas').getContext('2d');
  const FPS = 24000 / 1001; // o NikoSubs não lê o fps do vídeo; 23,976 é o mais comum em legendas

  /* ---------- aegisub.re ----------
     Strings do Lua são bytes UTF-8 e as posições que o Aegisub devolve contam bytes; o RegExp do JS
     conta unidades UTF-16. utf8Of decodifica à mão (byte inválido vira U+FFFD de 1 byte) para que
     as duas contagens fiquem amarradas uma à outra. */
  const utf8Cache = new WeakMap();
  function utf8Of(L, i) {
    const bytes = lua.lua_tostring(L, i);
    if (!bytes) return utf8Decode(new Uint8Array(0));
    let u = utf8Cache.get(bytes);
    if (!u) { u = utf8Decode(bytes); utf8Cache.set(bytes, u); }
    return u;
  }
  function utf8Decode(b) {
    const parts = [], b16 = [], byteToU16 = new Int32Array(b.length + 1);
    let u16 = 0, i = 0;
    while (i < b.length) {
      const c = b[i];
      let cp = 0xFFFD, len = 1;
      if (c < 0x80) cp = c;
      else if (c >= 0xC2 && c < 0xE0 && (b[i + 1] & 0xC0) === 0x80) { cp = ((c & 0x1F) << 6) | (b[i + 1] & 0x3F); len = 2; }
      else if (c >= 0xE0 && c < 0xF0 && (b[i + 1] & 0xC0) === 0x80 && (b[i + 2] & 0xC0) === 0x80) { cp = ((c & 0xF) << 12) | ((b[i + 1] & 0x3F) << 6) | (b[i + 2] & 0x3F); len = 3; }
      else if (c >= 0xF0 && c < 0xF5 && (b[i + 1] & 0xC0) === 0x80 && (b[i + 2] & 0xC0) === 0x80 && (b[i + 3] & 0xC0) === 0x80) {
        cp = ((c & 0x7) << 18) | ((b[i + 1] & 0x3F) << 12) | ((b[i + 2] & 0x3F) << 6) | (b[i + 3] & 0x3F); len = 4;
      }
      const ch = String.fromCodePoint(cp);
      for (let k = 0; k < len; k++) byteToU16[i + k] = u16;
      for (let k = 0; k < ch.length; k++) b16.push(i);
      parts.push(ch);
      u16 += ch.length; i += len;
    }
    byteToU16[b.length] = u16;
    b16.push(b.length);
    return {
      s: parts.join(''),
      toU16: byte => byteToU16[Math.max(0, Math.min(b.length, byte))],
      toByte: idx => b16[Math.max(0, Math.min(b16.length - 1, idx))],
    };
  }
  const RE_FLAGS = { ICASE: 1, NOSUB: 2, COLLATE: 4, NEWLINE_ALT: 8, NO_MOD_M: 16, NO_MOD_S: 32, MOD_S: 64, MOD_X: 128, NO_EMPTY_SUBEXPRESSIONS: 256 };
  const reList = [], reIds = new Map();
  function reCompile(pattern, flags) {
    // re.sub(str, padrão, …) compila a cada chamada, e scripts chamam isso em laço: um id por (padrão, flags)
    const key = flags + '' + pattern;
    if (reIds.has(key)) return reIds.get(key);
    let p = pattern;
    // âncoras do boost que o JS não tem
    p = p.replace(/\\A/g, '(?<![\\s\\S])').replace(/\\z/g, '(?![\\s\\S])').replace(/\\Z/g, '(?=\\n?(?![\\s\\S]))');
    if (flags & RE_FLAGS.MOD_X) p = p.replace(/\\#/g, '\u0000').replace(/#[^\n]*/g, '').replace(/\\\s/g, m => '\\x' + m.charCodeAt(1).toString(16).padStart(2, '0')).replace(/\s+/g, '').replace(/\u0000/g, '\\#');
    // no boost (sintaxe Perl, padrão do Aegisub) ^ e $ valem por linha e . pega quebra de linha
    let f = 'gd';
    if (!(flags & RE_FLAGS.NO_MOD_M)) f += 'm';
    if (!(flags & RE_FLAGS.NO_MOD_S) || (flags & RE_FLAGS.MOD_S)) f += 's';
    if (flags & RE_FLAGS.ICASE) f += 'i';
    let rx;
    try { rx = new RegExp(p, f + 'u'); } catch (e) { rx = new RegExp(p, f); } // o modo u recusa escapes que o boost aceita
    reList.push(rx);
    reIds.set(key, reList.length);
    return reList.length;
  }
  function reGet(L, i) {
    const rx = reList[lua.lua_tointeger(L, i) - 1];
    if (!rx) throw new Error('regex inválida');
    return rx;
  }
  /* troca do re.sub: formato Perl do boost ($1, ${1}, $&, $$) e também \1, que os scripts usam muito */
  function expandRepl(repl, g) {
    return repl.replace(/\$\$|\$&|\$\{(\d+)\}|\$(\d)|\\(\d)|\\\\/g, (m, a, b, c) => {
      if (m === '$$') return '$';
      if (m === '\\\\') return '\\';
      if (m === '$&') return g[0] || '';
      const n = Number(a != null ? a : b != null ? b : c);
      return g[n] != null ? g[n] : '';
    });
  }

  /* =================== FONTES (Yutils: texto → desenho) ===================
     No Aegisub a Yutils pede ao GDI do Windows o contorno das letras. Aqui o servidor local entrega o
     arquivo da fonte instalada e a opentype.js lê os contornos, imitando o GDI: a altura pedida é a da
     célula (usWinAscent + usWinDescent), a origem é o topo da célula, sem kerning (ExtTextOut não aplica)
     e as curvas quadráticas do TrueType viram Bézier cúbicas, como no GetPath.
     O Lua é síncrono, então o arquivo vem por XHR síncrono — uma vez por fonte, depois fica em memória. */
  const fontCache = new Map(), fontById = [];
  // um .ttc é um pacote de fontes: monta um .ttf só com as tabelas da escolhida (a opentype.js não lê .ttc)
  function ttcPick(bytes, index) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = dv.getUint32(8);
    const off = dv.getUint32(12 + 4 * Math.min(index, n - 1));
    const nt = dv.getUint16(off + 4);
    const recs = [];
    for (let i = 0; i < nt; i++) { const p = off + 12 + i * 16; recs.push({ p, o: dv.getUint32(p + 8), len: dv.getUint32(p + 12) }); }
    let size = 12 + nt * 16;
    for (const r of recs) { r.n = size; size += (r.len + 3) & ~3; }
    const out = new Uint8Array(size), ov = new DataView(out.buffer);
    out.set(bytes.subarray(off, off + 12 + nt * 16), 0);
    recs.forEach((r, i) => { ov.setUint32(12 + i * 16 + 8, r.n); out.set(bytes.subarray(r.o, r.o + r.len), r.n); });
    return out;
  }
  function fontOpen(family, bold, italic) {
    const key = family.toLowerCase() + '|' + (bold ? 1 : 0) + (italic ? 1 : 0);
    let f = fontCache.get(key);
    if (f) return f;
    f = (() => {
      if (!window.opentype) return { err: 'o leitor de fontes não carregou' };
      if (!location.protocol.startsWith('http')) return { err: 'converter texto em desenho precisa ler as fontes do PC, e isso só funciona com o NikoSubs aberto pelo app ou pelo Abrir NikoSubs.bat. Funciona em linhas que já são desenho (\\p1)' };
      const x = new XMLHttpRequest();
      x.open('GET', '/api/fontfile?f=' + encodeURIComponent(family) + '&b=' + (bold ? 1 : 0) + '&i=' + (italic ? 1 : 0), false);
      x.setRequestHeader('x-lumina', '1');
      // XHR síncrono não aceita responseType: os bytes vêm como texto de 8 bits
      x.overrideMimeType('text/plain; charset=x-user-defined');
      try { x.send(); } catch (e) { return { err: 'não deu para ler a fonte "' + family + '": ' + e.message }; }
      // 404 sem a marca é o servidor de antes desta versão (não conhece a rota): ele segue rodando depois que
      // a janela fecha, então é preciso pará-lo para o app subir o novo
      if (x.status === 404 && x.getResponseHeader('X-Font-Missing')) return { err: 'a fonte "' + family + '" não está instalada neste PC' };
      if (x.status === 404) return { err: 'o servidor do NikoSubs que está rodando é de uma versão antiga e não lê fontes: feche o app, encerre o processo "node" do NikoSubs (ou reinicie o PC) e abra de novo' };
      if (x.status !== 200) return { err: 'não deu para ler a fonte "' + family + '" (o servidor do NikoSubs respondeu ' + x.status + '; se ele é de antes desta versão, reinicie o app)' };
      const t = x.responseText;
      let bytes = new Uint8Array(t.length);
      for (let i = 0; i < t.length; i++) bytes[i] = t.charCodeAt(i) & 0xff;
      if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'ttcf') bytes = ttcPick(bytes, Number(x.getResponseHeader('X-Font-Index')) || 0);
      try {
        const font = window.opentype.parse(bytes.buffer);
        const os2 = font.tables.os2 || {}, hh = font.tables.hhea || {};
        const asc = os2.usWinAscent || hh.ascender || font.ascender, desc = os2.usWinDescent || -(hh.descender || font.descender);
        return { font, asc, desc, lineGap: hh.lineGap || 0, hAsc: hh.ascender || asc, hDesc: -(hh.descender || -desc) };
      } catch (e) { return { err: 'a fonte "' + family + '" não pôde ser lida: ' + e.message }; }
    })();
    if (!f.err) { f.id = fontById.length; fontById.push(f); }
    // erro de conexão ou servidor velho não fica guardado: depois de reiniciar o servidor, tenta de novo
    if (!f.err || /não está instalada/.test(f.err)) fontCache.set(key, f);
    return f;
  }
  const fontScale = (f, size) => size / (f.asc + f.desc);
  // letra por letra pela cmap, sem as substituições do GSUB (ligaduras etc.): o ExtTextOut do GDI também
  // não as aplica, e a opentype.js quebra em tipos de substituição que ainda não lê (Cambria, por exemplo)
  const glyphsOf = (f, text) => Array.from(text, ch => f.font.charToGlyph(ch));
  function fontMetrics(f, size) {
    const s = fontScale(f, size), cell = f.asc + f.desc;
    return { height: size, ascent: f.asc * s, descent: f.desc * s, internal_leading: (cell - f.font.unitsPerEm) * s,
      external_leading: Math.max(0, f.lineGap - (cell - (f.hAsc + f.hDesc))) * s };
  }
  function fontAdvance(f, size, text) {
    const s = fontScale(f, size);
    let w = 0;
    for (const g of glyphsOf(f, text)) w += (g.advanceWidth || 0) * s;
    return { width: w, units: text.length }; // units: caracteres UTF-16, como o wcslen do original
  }
  function fontShape(f, size, hspace, xs, ys, text) {
    const s = fontScale(f, size), base = f.asc * s, r = v => String(Math.round(v * 1000) / 1000);
    const out = [];
    let last = '', pen = 0, cx = 0, cy = 0;
    const cmd = c => { if (last !== c) { out.push(c); last = c; } };
    const pt = (x, y) => { out.push(r(x * xs), r(y * ys)); };
    for (const g of glyphsOf(f, text)) {
      const p = g.getPath(pen, base, s * f.font.unitsPerEm);
      for (const c of p.commands) {
        if (c.type === 'M') { cmd('m'); pt(c.x, c.y); cx = c.x; cy = c.y; }
        else if (c.type === 'L') { if (c.x === cx && c.y === cy) continue; cmd('l'); pt(c.x, c.y); cx = c.x; cy = c.y; }
        else if (c.type === 'C') { cmd('b'); pt(c.x1, c.y1); pt(c.x2, c.y2); pt(c.x, c.y); cx = c.x; cy = c.y; }
        else if (c.type === 'Q') {
          cmd('b');
          pt(cx + 2 / 3 * (c.x1 - cx), cy + 2 / 3 * (c.y1 - cy));
          pt(c.x + 2 / 3 * (c.x1 - c.x), c.y + 2 / 3 * (c.y1 - c.y));
          pt(c.x, c.y); cx = c.x; cy = c.y;
        } else if (c.type === 'Z') { out.push('c'); last = 'c'; }
      }
      pen += (g.advanceWidth || 0) * s + (hspace || 0);
    }
    return out.join(' ');
  }
  function fontCall(L, fn) {
    let n, msg;
    try { n = fn(); } catch (e) { msg = 'erro ao ler a fonte: ' + (e && e.message || e); }
    return msg == null ? n : lauxlib.luaL_error(L, ls(msg));
  }
  let fontNames = null;
  function fontListSync() {
    if (fontNames) return fontNames;
    if (!location.protocol.startsWith('http')) return (fontNames = []);
    try {
      const x = new XMLHttpRequest();
      x.open('GET', '/api/fonts', false);
      x.setRequestHeader('x-lumina', '1');
      x.send();
      fontNames = x.status === 200 ? JSON.parse(x.responseText) : [];
    } catch (e) { fontNames = []; }
    return fontNames;
  }

  function registerJs(ctx) {
    const L = ctx.L;
    const fns = {
      tick: (L) => {
        const now = Date.now();
        if (now - ctx.startedAt < 15000) { lua.lua_pushboolean(L, false); return 1; }
        // confirm() trava a página, mas a página já está travada pelo script; é o único jeito de perguntar
        const stop = window.confirm(`O script "${ctx.nome}" está rodando há ${Math.round((now - ctx.startedAt) / 1000)} segundos. Parar?`);
        ctx.startedAt = Date.now();
        lua.lua_pushboolean(L, stop);
        return 1;
      },
      include: (L) => {
        const want = strAt(L, 1).replace(/\\/g, '/');
        const base = want.split('/').pop();
        let code = null, real = base;
        // como no Aegisub, a pasta dos scripts vem antes das bibliotecas que acompanham o programa
        for (const k of [want, base]) if (ctx.files && ctx.files.has(k)) { code = ctx.files.get(k); real = k; break; }
        if (code == null && window.AegisubIncludes && Object.prototype.hasOwnProperty.call(window.AegisubIncludes, base)) code = window.AegisubIncludes[base];
        if (code == null) { lua.lua_pushnil(L); return 1; }
        lua.lua_pushstring(L, ls(code.replace(/^\uFEFF/, '')));
        lua.lua_pushstring(L, ls(real));
        return 2;
      },
      // fontes do PC para a Yutils (texto → desenho): ver FONTES mais abaixo
      font_open: (L) => {
        const r = fontOpen(strAt(L, 1), lua.lua_toboolean(L, 2), lua.lua_toboolean(L, 3));
        if (r.err) { lua.lua_pushnil(L); lua.lua_pushstring(L, ls(r.err)); return 2; }
        lua.lua_pushinteger(L, r.id); return 1;
      },
      font_metrics: (L) => fontCall(L, () => {
        const m = fontMetrics(fontById[lua.lua_tointeger(L, 1)], lua.lua_tonumber(L, 2));
        for (const k of ['height', 'ascent', 'descent', 'internal_leading', 'external_leading']) lua.lua_pushnumber(L, m[k]);
        return 5;
      }),
      font_extents: (L) => fontCall(L, () => {
        const r = fontAdvance(fontById[lua.lua_tointeger(L, 1)], lua.lua_tonumber(L, 2), strAt(L, 3));
        lua.lua_pushnumber(L, r.width); lua.lua_pushinteger(L, r.units); return 2;
      }),
      font_shape: (L) => fontCall(L, () => {
        lua.lua_pushstring(L, ls(fontShape(fontById[lua.lua_tointeger(L, 1)], lua.lua_tonumber(L, 2), lua.lua_tonumber(L, 3),
          lua.lua_tonumber(L, 4), lua.lua_tonumber(L, 5), strAt(L, 6))));
        return 1;
      }),
      font_list: (L) => {
        const names = fontListSync();
        lua.lua_createtable(L, names.length, 0);
        names.forEach((n, i) => { lua.lua_pushstring(L, ls(n)); lua.lua_rawseti(L, -2, i + 1); });
        return 1;
      },
      fs_read: (L) => { const c = fsAll()[strAt(L, 1)]; if (c == null) lua.lua_pushnil(L); else lua.lua_pushstring(L, ls(c)); return 1; },
      fs_write: (L) => {
        const all = fsAll(), p = strAt(L, 1), c = strAt(L, 2);
        if (c.length > 512 * 1024) { ctx.log('warn', `arquivo ${p} grande demais para guardar (${c.length} caracteres)`); lua.lua_pushboolean(L, false); return 1; }
        all[p] = c;
        lua.lua_pushboolean(L, fsSave(all));
        return 1;
      },
      fs_remove: (L) => { const all = fsAll(), p = strAt(L, 1); const had = p in all; delete all[p]; fsSave(all); lua.lua_pushboolean(L, had); return 1; },
      clip_set: (L) => { const s = strAt(L, 1); if (navigator.clipboard) navigator.clipboard.writeText(s).catch(() => { }); return 0; },
      upper: (L) => { lua.lua_pushstring(L, ls(strAt(L, 1).toUpperCase())); return 1; },
      lower: (L) => { lua.lua_pushstring(L, ls(strAt(L, 1).toLowerCase())); return 1; },
      // sempre responde, mesmo sem vídeo: no Aegisub isso devolveria nil, e scripts que trabalham em
      // quadros (Bounce, Wobble…) quebram com "arithmetic on a nil value" em vez de dizer o que falta
      fps: (L) => { lua.lua_pushnumber(L, FPS); return 1; },
      video_size: (L) => {
        const v = App.video;
        let w = v && v.videoWidth, h = v && v.videoHeight;
        // sem vídeo o Aegisub devolve nil e scripts que só querem a proporção quebram com "arithmetic on a
        // nil value"; aqui vale a resolução da legenda, como se o vídeo tivesse o tamanho dela
        if (!App.hasMedia() || !w) { w = Number(App.A.proj.info.PlayResX) || 1920; h = Number(App.A.proj.info.PlayResY) || 1080; }
        lua.lua_pushinteger(L, w); lua.lua_pushinteger(L, h);
        lua.lua_pushnumber(L, w / h); lua.lua_pushinteger(L, 0);
        return 4;
      },
      text_extents: (L) => {
        const st = lua.lua_type(L, 1) === lua.LUA_TTABLE ? {
          fontname: getField(L, 1, 'fontname'), fontsize: getField(L, 1, 'fontsize'), bold: getField(L, 1, 'bold'),
          italic: getField(L, 1, 'italic'), scale_x: getField(L, 1, 'scale_x'), scale_y: getField(L, 1, 'scale_y'), spacing: getField(L, 1, 'spacing'),
        } : {};
        const text = strAt(L, 2);
        const size = Number(st.fontsize) || 20;
        canvas.font = `${st.italic ? 'italic ' : ''}${st.bold ? 'bold ' : ''}${size}px "${String(st.fontname || 'Arial').replace(/["\\]/g, '')}", sans-serif`;
        const m = canvas.measureText(text);
        const sx = (Number(st.scale_x) || 100) / 100, sy = (Number(st.scale_y) || 100) / 100;
        const descent = (m.fontBoundingBoxDescent != null ? m.fontBoundingBoxDescent : size * 0.2) * sy;
        lua.lua_pushnumber(L, m.width * sx + (Number(st.spacing) || 0) * [...text].length);
        lua.lua_pushnumber(L, size * sy);
        lua.lua_pushnumber(L, descent);
        lua.lua_pushnumber(L, 0);
        return 4;
      },
      project: (L) => {
        pushJs(L, { video_file: App.A.media ? App.A.media.name : '', audio_file: App.A.media ? App.A.media.name : '', video_position: Math.round(App.getTime()) });
        return 1;
      },
      file_name: (L) => { lua.lua_pushstring(L, ls((App.A.proj.info.Title || 'legenda') + '.ass')); return 1; },
      // bibliotecas pré-compiladas (ASSFoundation, Aegisub-Motion…) que o require encontra pelo nome
      lib: (L) => {
        const libs = window.AegisubLibs, name = strAt(L, 1);
        if (!libs || !Object.prototype.hasOwnProperty.call(libs, name)) { lua.lua_pushnil(L); return 1; }
        lua.lua_pushstring(L, ls(libs[name]));
        return 1;
      },
      // aegisub.re: o Aegisub usa boost::regex; aqui é o RegExp do JS com posições em bytes UTF-8
      re_compile: (L) => {
        try { const id = reCompile(strAt(L, 1), Number(lua.lua_tonumber(L, 2)) || 0); lua.lua_pushinteger(L, id); return 1; }
        catch (e) { lua.lua_pushnil(L); lua.lua_pushstring(L, ls(String(e.message || e))); return 2; }
      },
      re_search: (L) => {
        const rx = reGet(L, 1), u = utf8Of(L, 2), start = lua.lua_tointeger(L, 3);
        rx.lastIndex = u.toU16(start);
        const m = rx.exec(u.s);
        if (!m) { lua.lua_pushnil(L); return 1; }
        lua.lua_pushinteger(L, u.toByte(m.index) + 1);
        lua.lua_pushinteger(L, u.toByte(m.index + m[0].length));
        return 2;
      },
      re_match: (L) => {
        // como o match do Aegisub: procura a partir de start, com ^ valendo ali; posições relativas a start
        const rx = reGet(L, 1), u = utf8Of(L, 2), start = lua.lua_tointeger(L, 3);
        const from = u.toU16(start), sub = u.s.slice(from);
        rx.lastIndex = 0;
        const m = rx.exec(sub);
        if (!m) { lua.lua_pushnil(L); return 1; }
        const base = u.toByte(from);
        const out = [];
        for (let g = 0; g < m.length; g++) {
          if (m[g] == null || !m.indices || !m.indices[g]) { out.push(false, false); continue; }
          const [a, b] = m.indices[g];
          out.push(u.toByte(from + a) - base + 1, u.toByte(from + b) - base);
        }
        pushJs(L, out);
        return 1;
      },
      re_replace: (L) => {
        const rx = reGet(L, 1), repl = strAt(L, 2), u = utf8Of(L, 3);
        let max = lua.lua_tointeger(L, 4);
        if (!(max > 0)) max = Infinity;
        let n = 0;
        rx.lastIndex = 0;
        const res = u.s.replace(rx, (...a) => {
          const whole = a[0];
          if (n++ >= max) return whole;
          const groups = a.slice(0, a.findIndex(x => typeof x === 'number'));
          return expandRepl(repl, groups);
        });
        lua.lua_pushstring(L, ls(res));
        return 1;
      },
    };
    lua.lua_createtable(L, 0, Object.keys(fns).length);
    for (const [k, fn] of Object.entries(fns)) {
      // L de cada chamada é o da corrotina que chamou (a macro roda numa), não o estado principal:
      // ler argumentos do estado principal pega a pilha errada
      lua.lua_pushjsfunction(L, Lc => {
        try { return fn(Lc); } catch (e) { console.error(e); lua.lua_settop(Lc, 0); lua.lua_pushnil(Lc); return 1; }
      });
      lua.lua_setfield(L, -2, ls(k));
    }
    lua.lua_setglobal(L, ls('__ns_js'));
  }

  function runChunk(ctx, code, chunkname) {
    const L = ctx.L;
    lua.lua_settop(L, 0);
    const st = lauxlib.luaL_loadbuffer(L, ls(code), null, ls(chunkname));
    if (st !== lua.LUA_OK) { const msg = strAt(L, -1); lua.lua_settop(L, 0); throw new Error(msg); }
    if (lua.lua_pcall(L, 0, 0, 0) !== lua.LUA_OK) {
      const msg = errAt(L, -1);
      lua.lua_settop(L, 0);
      throw new Error(msg);
    }
  }

  /* =================== PROJETO <-> LINHAS DO AEGISUB =================== */
  const withAmp = c => { c = String(c || '&H00FFFFFF'); return c.endsWith('&') ? c : c + '&'; };
  const noAmp = c => String(c == null ? '' : c).replace(/&+$/, '');

  function styleToLua(s) {
    return {
      class: 'style', section: '[V4+ Styles]', name: s.name, fontname: s.fontname, fontsize: s.fontsize,
      color1: withAmp(s.primary), color2: withAmp(s.secondary), color3: withAmp(s.outline), color4: withAmp(s.back),
      bold: !!s.bold, italic: !!s.italic, underline: !!s.underline, strikeout: !!s.strike,
      scale_x: s.scaleX, scale_y: s.scaleY, spacing: s.spacing, angle: s.angle, borderstyle: s.borderStyle,
      outline: s.outlineW, shadow: s.shadow, align: s.alignment, margin_l: s.marginL, margin_r: s.marginR,
      margin_t: s.marginV, margin_b: s.marginV, margin_v: s.marginV, encoding: s.encoding, relative_to: 2, raw: '',
    };
  }
  function styleFromLua(l, orig) {
    const n = (v, d) => (v == null || !isFinite(Number(v)) ? d : Number(v));
    const base = orig ? Object.assign({}, orig) : App.S.defaultStyle(String(l.name || 'Default'));
    return Object.assign(base, {
      name: String(l.name == null ? base.name : l.name), fontname: String(l.fontname == null ? base.fontname : l.fontname),
      fontsize: n(l.fontsize, base.fontsize),
      primary: l.color1 != null ? noAmp(l.color1) : base.primary, secondary: l.color2 != null ? noAmp(l.color2) : base.secondary,
      outline: l.color3 != null ? noAmp(l.color3) : base.outline, back: l.color4 != null ? noAmp(l.color4) : base.back,
      bold: l.bold != null ? !!l.bold : base.bold, italic: l.italic != null ? !!l.italic : base.italic,
      underline: l.underline != null ? !!l.underline : base.underline, strike: l.strikeout != null ? !!l.strikeout : base.strike,
      scaleX: n(l.scale_x, base.scaleX), scaleY: n(l.scale_y, base.scaleY), spacing: n(l.spacing, base.spacing), angle: n(l.angle, base.angle),
      borderStyle: n(l.borderstyle, base.borderStyle), outlineW: n(l.outline, base.outlineW), shadow: n(l.shadow, base.shadow),
      alignment: n(l.align, base.alignment), marginL: n(l.margin_l, base.marginL), marginR: n(l.margin_r, base.marginR),
      marginV: n(l.margin_t != null ? l.margin_t : l.margin_v, base.marginV), encoding: n(l.encoding, base.encoding),
    });
  }
  function eventToLua(e) {
    const S = App.S, mv = e.marginV || 0;
    return {
      class: 'dialogue', section: '[Events]', comment: !!e.comment, layer: e.layer || 0, start_time: e.start, end_time: e.end,
      style: e.style || 'Default', actor: e.actor || '', margin_l: e.marginL || 0, margin_r: e.marginR || 0, margin_t: mv, margin_b: mv,
      effect: e.effect || '', text: e.text || '', extra: {}, __nsid: e.id,
      raw: `${e.comment ? 'Comment' : 'Dialogue'}: ${e.layer || 0},${S.msToAss(e.start)},${S.msToAss(e.end)},${e.style || 'Default'},${e.actor || ''},${e.marginL || 0},${e.marginR || 0},${mv},${e.effect || ''},${e.text || ''}`,
    };
  }

  /** o "arquivo" que o script vê: Script Info, estilos e eventos, e a seleção em índices dele */
  function buildData() {
    const A = App.A, lines = [], sel = [];
    for (const [k, v] of Object.entries(A.proj.info)) lines.push({ class: 'info', section: '[Script Info]', key: k, value: String(v), raw: `${k}: ${v}` });
    for (const s of A.proj.styles) lines.push(styleToLua(s));
    let active = null;
    A.proj.events.forEach(e => {
      lines.push(eventToLua(e));
      if (A.sel.has(e.id)) sel.push(lines.length);
      if (e.id === A.curId) active = lines.length;
    });
    if (!sel.length && active != null) sel.push(active);
    return { lines, sel, active };
  }

  function applyResult(st, before) {
    const A = App.A, S = App.S;
    const byId = new Map(before.events.map(e => [e.id, e]));
    const stylesByName = new Map(before.styles.map(s => [s.name, s]));
    const info = {}, styles = [], events = [], seen = new Set(), idxMap = [];
    let sawInfo = false;
    const n = (v, d) => (v == null || !isFinite(Number(v)) ? d : Number(v));
    st.lines.forEach((l, k) => {
      if (l.class === 'info') {
        if (l.key == null) return;
        sawInfo = true;
        const key = String(l.key), old = before.info[key];
        // o NikoSubs guarda PlayResX e afins como número; o Aegisub entrega texto
        info[key] = typeof old === 'number' && isFinite(Number(l.value)) ? Number(l.value) : (l.value == null ? '' : l.value);
      } else if (l.class === 'style') {
        styles.push(styleFromLua(l, stylesByName.get(l.name)));
      } else if (l.class === 'dialogue') {
        const orig = l.__nsid != null && !seen.has(l.__nsid) ? byId.get(l.__nsid) : null;
        const fields = {
          // como o AssTime do Aegisub: tempo negativo vira 0 (e nada passa de 9:59:59.999)
          layer: n(l.layer, 0), start: clampTime(n(l.start_time, 0)), end: clampTime(n(l.end_time, 0)), style: l.style == null ? 'Default' : String(l.style),
          actor: l.actor == null ? '' : String(l.actor), marginL: n(l.margin_l, 0), marginR: n(l.margin_r, 0),
          marginV: n(l.margin_t != null ? l.margin_t : l.margin_v, 0), effect: l.effect == null ? '' : String(l.effect),
          text: l.text == null ? '' : String(l.text), comment: !!l.comment,
        };
        // a mesma linha copiada várias vezes: a primeira mantém o id (e o que mais o NikoSubs guardar nela)
        const e = orig ? Object.assign(Object.assign({}, orig), fields) : S.newEvent(fields);
        seen.add(e.id);
        events.push(e);
        idxMap[k + 1] = e;
      }
    });
    A.proj.info = sawInfo ? info : before.info;
    A.proj.styles = styles.length ? styles : before.styles;
    A.proj.events = events;
    if (st.sel != null) {
      const list = typeof st.sel === 'number' ? [st.sel] : asArray(st.sel);
      const chosen = list.map(i => idxMap[i]).filter(Boolean);
      if (chosen.length) {
        A.sel = new Set(chosen.map(e => e.id));
        A.curId = (idxMap[st.active] || chosen[0]).id;
      }
    }
  }

  /* =================== JANELAS (aegisub.dialog.display) =================== */
  const clampTime = t => Math.max(0, Math.min(36000000 - 1, Math.round(t)));

  function parseColor(v) {
    const s = String(v == null ? '' : v).trim();
    let m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
    if (m) return { hex: '#' + m[1].toUpperCase(), a: m[2] ? m[2].toUpperCase() : '00' };
    m = /^&H([0-9a-f]{2})?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})&?$/i.exec(s);
    if (m) return { hex: ('#' + m[4] + m[3] + m[2]).toUpperCase(), a: (m[1] || '00').toUpperCase() };
    return { hex: '#FFFFFF', a: '00' };
  }

  function showDialog(st, title) {
    const esc = App.esc;
    return new Promise(resolve => {
      const ctrls = st.dialog.filter(c => c && typeof c === 'object');
      const grid = document.createElement('div');
      grid.className = 'lua-dlg';
      const readers = [];
      let cols = 0;
      for (const c of ctrls) {
        const cls = String(c.class || '').toLowerCase();
        const x = Math.max(0, Number(c.x) || 0), y = Math.max(0, Number(c.y) || 0);
        const w = Math.max(1, Number(c.width) || 1), h = Math.max(1, Number(c.height) || 1);
        let el, read = null;
        const val = c.value != null ? c.value : c.text;
        if (cls === 'label') {
          el = document.createElement('div');
          el.className = 'lua-lbl';
          el.textContent = c.label == null ? '' : String(c.label);
        } else if (cls === 'edit' || cls === 'alpha') {
          el = document.createElement('input');
          el.value = c.text != null ? String(c.text) : val != null ? String(val) : '';
          read = () => el.value;
        } else if (cls === 'textbox') {
          el = document.createElement('textarea');
          el.rows = Math.max(2, h * 2);
          el.value = c.text != null ? String(c.text) : val != null ? String(val) : '';
          read = () => el.value;
        } else if (cls === 'intedit' || cls === 'floatedit') {
          el = document.createElement('input');
          el.type = 'number';
          const isInt = cls === 'intedit';
          if (c.min != null) el.min = c.min;
          if (c.max != null) el.max = c.max;
          el.step = isInt ? '1' : (c.step ? String(c.step) : 'any');
          el.value = val != null && isFinite(Number(val)) ? String(Number(val)) : '0';
          read = () => {
            let v = Number(el.value);
            if (!isFinite(v)) v = Number(val) || 0;
            if (isInt) v = Math.round(v);
            if (c.min != null && v < Number(c.min)) v = Number(c.min);
            if (c.max != null && v > Number(c.max)) v = Number(c.max);
            return v;
          };
        } else if (cls === 'dropdown') {
          el = document.createElement('select');
          const items = asArray(c.items).map(String);
          const cur = val == null ? null : String(val);
          if (cur != null && !items.includes(cur)) items.unshift(cur);
          // value explícito: sem ele o navegador devolve o texto com os espaços juntados e aparados, e o
          // script compara com o item original ("A  b" ≠ "A b") — o Aegisub devolve o item exato
          el.innerHTML = items.map(it => `<option value="${esc(it)}"${it === cur ? ' selected' : ''}>${esc(it)}</option>`).join('');
          read = () => el.value;
        } else if (cls === 'checkbox') {
          el = document.createElement('label');
          el.className = 'check';
          el.innerHTML = `<input type="checkbox" ${val ? 'checked' : ''}> ${esc(c.label == null ? '' : String(c.label))}`;
          const box = el.querySelector('input');
          read = () => box.checked;
        } else if (cls === 'color' || cls === 'coloralpha') {
          const p = parseColor(val);
          el = document.createElement('div');
          el.className = 'lua-color';
          el.innerHTML = `<input type="color" value="${p.hex.toLowerCase()}">` + (cls === 'coloralpha' ? `<input class="lua-alpha" value="${p.a}" maxlength="2" title="Transparência (00 = opaco, FF = invisível)">` : '');
          const col = el.querySelector('[type=color]'), al = el.querySelector('.lua-alpha');
          read = () => {
            const hex = col.value.toUpperCase();
            if (!al) return hex;
            const a = /^[0-9a-f]{2}$/i.test(al.value) ? al.value.toUpperCase() : '00';
            return hex + a;
          };
        } else {
          el = document.createElement('div');
          el.className = 'note';
          el.textContent = `[controle "${cls}" não suportado]`;
        }
        if (c.hint != null) el.title = String(c.hint);
        cols = Math.max(cols, x + w);
        el.style.gridColumn = `${x + 1} / span ${w}`;
        el.style.gridRow = `${y + 1} / span ${h}`;
        grid.appendChild(el);
        if (read && c.name != null) readers.push([String(c.name), read]);
      }
      const values = () => Object.fromEntries(readers.map(([k, r]) => [k, r()]));
      let result = null;
      const names = st.buttons == null ? null : asArray(st.buttons).map(String);
      const ids = st.ids || {};
      const okName = ids.ok != null ? String(ids.ok) : names && names.length ? names[0] : null;
      const buttons = names && names.length
        ? names.map(b => ({ label: b, cls: b === okName ? 'primary' : '', run: () => { result = [b, values()]; } }))
        : [{ label: 'Cancelar' }, { label: 'OK', cls: 'primary', run: () => { result = [true, values()]; } }];
      App.modal({
        // janelas de muitas colunas (comuns em scripts de efeito) não cabem na largura padrão
        title, ic: 'wand', body: grid, buttons, cls: 'lua' + (cols > 6 ? ' xwide' : cols > 2 ? ' wide' : ''),
        // fechar ou Esc é "cancelado" no Aegisub: o botão volta como false
        onClose: () => resolve(result || [false, values()]),
      });
    });
  }

  function showLog(label, log, extra, ctx) {
    const lines = (log || []).filter(l => l && (l.level == null || l.level <= 3)).map(l => String(l.msg));
    let text = lines.join('');
    if (extra) text += (text && !text.endsWith('\n') ? '\n' : '') + extra;
    if (!text.trim()) return;
    // Sem erro, o que o script escreve é aviso ("o alinhamento não é 7", "pronto"):
    // uma janela que trava a tela a cada execução cansa mais do que informa.
    // O texto inteiro vai para o Registro, e o aviso discreto leva até ele.
    if (!extra) {
      if (ctx) ctx.log('info', `"${label}": ${text.trim()}`);
      const parts = text.split('\n').map(s => s.trim()).filter(Boolean);
      let first = parts[0];
      if (first.length > 140) first = first.slice(0, 137) + '…';
      const more = parts.length > 1 ? ` (+${parts.length - 1})` : '';
      App.toast(`${label}: ${first}${more}`, 'warn', 7000, { label: 'Ver registro', run: () => App.automationDialog('log') });
      return;
    }
    App.modal({
      title: label, ic: 'info', cls: 'wide',
      body: `<pre class="lua-log">${App.esc(text)}</pre>`,
      buttons: [{ label: 'Fechar', cls: 'primary' }],
    });
  }

  /* =================== CARREGAR UM SCRIPT =================== */
  /**
   * Carrega um .lua e devolve as macros no formato do automation.js.
   * opts.files: Map nome -> código dos outros scripts (para include/require)
   * opts.log(tipo, msg): registro do gerenciador
   */
  function load(nome, codigo, opts = {}) {
    const ctx = { nome, L: lauxlib.luaL_newstate(), files: opts.files || new Map(), log: opts.log || (() => { }), startedAt: Date.now() };
    lualib.luaL_openlibs(ctx.L);
    registerJs(ctx);
    runChunk(ctx, PRELUDE, '=nikosubs');
    ctx.startedAt = Date.now();
    try { runChunk(ctx, String(codigo).replace(/^\uFEFF/, ''), '@' + nome); }
    catch (e) {
      // m\u00F3dulos que o DependencyControl do script n\u00E3o achou: quem chamou pode baix\u00E1-los e tentar de novo
      try { lua.lua_getglobal(ctx.L, ls('__ns_missing')); e.missing = asArray(toJs(ctx.L, -1, 3)); lua.lua_settop(ctx.L, 0); } catch (e2) { /* sem lista */ }
      throw e;
    }
    const loadLog = asArray(call(ctx, '__ns_take_log', []));
    for (const l of loadLog) if (l && (l.level == null || l.level <= 3) && String(l.msg).trim()) ctx.log('info', String(l.msg).trim());
    const list = asArray(call(ctx, '__ns_list', []));
    lua.lua_getglobal(ctx.L, ls('__ns'));
    lua.lua_getfield(ctx.L, -1, ls('filters'));
    const nFilters = lua.lua_rawlen(ctx.L, -1);
    lua.lua_settop(ctx.L, 0);
    if (nFilters) ctx.log('info', `${nFilters} filtro(s) de exportação ignorado(s): o NikoSubs ainda não roda filtros na exportação`);

    let cache = null;
    const data = () => {
      // o menu chama validar de várias macros seguidas: monta o arquivo uma vez só
      const A = App.A, key = A.proj.events.length + ':' + A.undo.length + ':' + A.redo.length + ':' + [...A.sel].join(',') + ':' + A.curId;
      if (!cache || cache.key !== key || Date.now() - cache.t > 400 || cache.events !== A.proj.events) cache = { key, t: Date.now(), events: A.proj.events, data: buildData() };
      return cache.data;
    };

    const macros = list.map((m, k) => {
      const i = k + 1;
      const def = {
        nome: String(m.name).trim() || nome, descricao: m.desc || '', lua: true,
        async rodar() {
          const A = App.A;
          const before = { info: A.proj.info, styles: A.proj.styles, events: A.proj.events };
          ctx.startedAt = Date.now();
          let st;
          try {
            st = call(ctx, '__ns_start', [i, buildData()], readStatus);
            while (st.state === 'dialog' || st.state === 'async') {
              if (st.state === 'async') {
                let r;
                try { r = opts.async ? await opts.async(String(st.op), st.args) : { erro: 'operação indisponível: ' + st.op }; }
                catch (e) { r = { erro: String(e && e.message || e) }; }
                ctx.startedAt = Date.now();
                st = call(ctx, '__ns_resume', [r], readStatus);
                continue;
              }
              const [btn, vals] = await showDialog(st, def.nome);
              ctx.startedAt = Date.now();
              st = call(ctx, '__ns_resume', [btn, vals], readStatus);
            }
          } catch (e) {
            try { call(ctx, '__ns_abort', []); } catch (e2) { /* estado já limpo */ }
            throw e;
          }
          if (st.state === 'error') {
            showLog(def.nome, st.log, 'Erro: ' + st.msg);
            const e = new Error(st.msg);
            e.luaTrace = st.trace;
            throw e;
          }
          showLog(def.nome, st.log, null, ctx);
          if (st.state === 'cancel') { const e = new Error('cancelado'); e.cancelado = true; throw e; }
          applyResult(st, before);
        },
      };
      if (m.validate) {
        def.validar = () => {
          try { return !!call(ctx, '__ns_validate', [i, data()], (L, idx) => lua.lua_toboolean(L, idx)); }
          catch (e) { return false; }
        };
      }
      return def;
    });
    return { macros, nFilters };
  }

  /* =================== BIBLIOTECAS E MOONSCRIPT =================== */
  // carrega um <script> uma vez só (os arquivos grandes só entram quando há script Lua ou MoonScript)
  const scriptOnce = {};
  function loadScript(src) {
    return scriptOnce[src] || (scriptOnce[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => { delete scriptOnce[src]; reject(new Error('não foi possível carregar ' + src)); };
      document.head.appendChild(s);
    }));
  }
  /** ASSFoundation, Aegisub-Motion, Functional, Yutils, arch.*, util do Aegisub 3.2 (≈600 KB) */
  function ensureLibs() {
    // o leitor de fontes vai junto: a Yutils o chama de dentro do Lua, sem como esperar carregar
    if (window.AegisubLibs && window.opentype) return Promise.resolve(true);
    return Promise.all([loadScript('js/vendor/aegisub-libs.js'), loadScript('js/vendor/opentype.min.js').catch(e => console.warn(e))])
      .then(() => true, e => { console.warn(e); return false; });
  }

  // cache do Lua compilado, pela impressão do código-fonte: compilar um script grande leva segundos
  const MOON_KEY = 'nikosubs.mooncache';
  const MOON_VER = 'ms0.5.0+update1|'; // mude se o compilador mudar, para não reaproveitar saída velha
  const moonMem = new Map();
  function hashOf(str) {
    // cyrb53: rápido e com colisão desprezível para isto (não é segurança, é cache)
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + str.length;
  }
  const moonStore = () => { try { return JSON.parse(localStorage.getItem(MOON_KEY) || '{}') || {}; } catch (e) { return {}; } };
  function moonSave(key, code) {
    const all = moonStore();
    all[key] = { lua: code, t: Date.now() };
    // até ~2 MB: os mais antigos saem primeiro (o pior caso é compilar de novo)
    const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t);
    let size = 0;
    for (const k of keys) { size += all[k].lua.length; if (size > 2e6 && k !== key) delete all[k]; }
    try { localStorage.setItem(MOON_KEY, JSON.stringify(all)); } catch (e) { /* cheio: fica só na memória */ }
  }
  /** o Lua já compilado deste fonte, se houver (sem esperar) */
  function compiledMoon(src) {
    const key = hashOf(MOON_VER + src);
    if (moonMem.has(key)) return moonMem.get(key);
    const hit = moonStore()[key];
    if (hit) { moonMem.set(key, hit.lua); return hit.lua; }
    return null;
  }
  let worker = null, workerBroken = false, seq = 0;
  const pending = new Map();
  function getWorker() {
    if (worker || workerBroken) return worker;
    try {
      worker = new Worker('js/moon-compiler.js');
      worker.onmessage = e => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.error != null ? p.reject(new Error(e.data.error)) : p.resolve(e.data.lua); };
      worker.onerror = e => {
        // o Worker não subiu (file://, por exemplo): o que estava na fila compila na página
        e.preventDefault();
        workerBroken = true; worker = null;
        const list = [...pending.values()]; pending.clear();
        list.forEach(p => compileHere(p.src).then(p.resolve, p.reject));
      };
    } catch (e) { workerBroken = true; worker = null; }
    return worker;
  }
  async function compileHere(src) {
    await loadScript('js/vendor/moonscript.js');
    await loadScript('js/moon-compiler.js');
    await new Promise(r => setTimeout(r, 0)); // deixa a tela mostrar o aviso antes de travar
    return window.MoonCompile(src);
  }
  /** MoonScript → Lua (com cache). Erro de sintaxe vem como Error com a linha do .moon */
  async function compileMoon(src) {
    const cached = compiledMoon(src);
    if (cached != null) return cached;
    const w = getWorker();
    const out = w
      ? await new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject, src }); w.postMessage({ id, code: src }); })
      : await compileHere(src);
    const key = hashOf(MOON_VER + src);
    moonMem.set(key, out);
    moonSave(key, out);
    return out;
  }

  window.LuaBridge = { load, ensureLibs, compileMoon, compiledMoon };
})();
