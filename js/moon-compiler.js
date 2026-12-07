/* NikoSubs — compilador MoonScript → Lua.
   Roda o compilador oficial do MoonScript (Lua puro, em js/vendor/moonscript.js) dentro do fengari.
   Num Web Worker, para um script grande (segundos de compilação) não travar a tela; aberto por
   file:// o navegador não cria Worker, e então o mesmo código roda na página.

   Um estado Lua novo a cada compilação: o LuLPeg (o LPeg em Lua puro que o MoonScript usa) guarda
   estado entre parses, e o segundo arquivo compilado no mesmo estado herdava a indentação do primeiro. */
(function (root) {
  'use strict';
  const COMPILE = 'local src = ... local code, err = require("moonscript.base").to_lua(src) if not code then error(err, 0) end return code';

  function compile(src) {
    const F = root.fengari, S = root.MoonSources;
    if (!F || !S) throw new Error('o compilador MoonScript não carregou');
    const { lua, lauxlib, lualib, to_luastring } = F;
    const L = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(L);
    lua.lua_getglobal(L, to_luastring('package'));
    lua.lua_getfield(L, -1, to_luastring('preload'));
    for (const k of Object.keys(S)) {
      if (lauxlib.luaL_loadbuffer(L, to_luastring(S[k]), null, to_luastring('@' + k)) !== lua.LUA_OK) throw new Error(lua.lua_tojsstring(L, -1));
      lua.lua_setfield(L, -2, to_luastring(k));
    }
    lua.lua_settop(L, 0);
    lauxlib.luaL_loadbuffer(L, to_luastring(COMPILE), null, to_luastring('=moonc'));
    lua.lua_pushstring(L, to_luastring(src));
    const st = lua.lua_pcall(L, 1, 1, 0);
    const out = lua.lua_tojsstring(L, -1);
    if (st !== lua.LUA_OK) throw new Error(out);
    return out;
  }
  root.MoonCompile = compile;

  // dentro do Worker: carrega o fengari e o compilador e atende pedidos { id, code }
  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope) {
    importScripts('vendor/fengari-web.js', 'vendor/moonscript.js');
    root.onmessage = e => {
      const { id, code } = e.data;
      try { root.postMessage({ id, lua: compile(code) }); }
      catch (err) { root.postMessage({ id, error: String(err && err.message || err) }); }
    };
  }
})(self);
