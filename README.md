# NikoSubs

Editor de legendas inspirado no Aegisub, com visual escuro, temas, geração de legendas com IA
(Whisper rodando no seu PC) e scripts de automação Lua, MoonScript e JavaScript.

## Instalar

Baixe o `NikoSubs-Setup-<versão>.exe` na página de [Releases](../../releases) e execute.
O instalador não é assinado, então o Windows pode mostrar o aviso do SmartScreen
(“Mais informações” → “Executar assim mesmo”).

Os projetos e scripts ficam em `%APPDATA%\NikoSubs` e continuam lá se você desinstalar.

## Rodar a partir do código

Com o [Node.js](https://nodejs.org) instalado:

```
node servidor.js
```

e abra http://localhost:5317 — ou dê dois cliques em `Abrir NikoSubs.bat`.

Para a janela de app e o instalador:

```
cd janela
npm install
npm start        # janela de testes
npm run dist     # gera janela/dist/NikoSubs-Setup-<versão>.exe
```

O manual completo está em [LEIA-ME.md](LEIA-ME.md).

## Scripts do Aegisub

Os scripts de automação não vêm junto: importe os seus em **Automação → Gerenciar scripts…**
ou copie os arquivos `.lua`/`.moon` para a pasta `automacao/`. As bibliotecas que eles
costumam pedir (ASSFoundation, Yutils, DependencyControl…) já vêm no app; as licenças estão
em `js/vendor/`.
