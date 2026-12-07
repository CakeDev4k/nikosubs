# NikoSubs

Editor de legendas moderno inspirado nos recursos do Aegisub, com visual escuro estilo streaming e temas.

## Como abrir
- Dê dois cliques em **Abrir NikoSubs.bat** (abre no navegador em http://localhost:5317).
- Sem Node.js instalado, o .bat abre o `index.html` direto.

## Tela inicial
- Lista todos os projetos (com miniatura, duração e quantidade de legendas), com busca.
- Menu ⋯ de cada projeto: abrir, renomear, duplicar, exportar e excluir.
- Tudo é salvo sozinho no navegador; ao reabrir um projeto o vídeo volta junto (o navegador pode pedir permissão).

## Painéis

- O layout fica travado até você ligar o **modo edição** (botão de layout na barra de cima ou Ver → Modo edição dos painéis). Com ele ligado dá para mover e fechar painéis e o app continua funcionando normalmente. Ajustar o espaço entre os painéis (arrastando o divisor) funciona sempre, com ou sem o modo edição.
- Arraste o cabeçalho de um painel (Vídeo, Linha atual, Linha do tempo, Legendas) e solte na borda de outro
  para encaixar ao lado, no meio para trocar os dois de lugar, ou na beira da janela para ocupar o lado inteiro.
- Os divisores entre painéis redimensionam (duplo clique deixa meio a meio); levar um divisor até o fim fecha o painel.
- Painéis fechados ficam numa barrinha embaixo: clique para reabrir ou arraste para o lugar desejado.
- O menu ⋯ de cada painel troca o que ele mostra; "Restaurar layout padrão" volta ao início. O layout fica salvo.

## O que dá para fazer
- **Obter legendas:** gerar com IA (Whisper rodando no seu PC), importar .ass/.ssa/.srt/.vtt/.txt,
  colar um roteiro e sincronizar segurando **J**, ou arrastar na linha do tempo para criar cada legenda.
- **IA:** escolha o modelo (Tiny, Base, Small, Medium, Large v3 Turbo ou qualquer modelo Whisper do
  Hugging Face), o trecho (vídeo inteiro, do cursor até o fim, parte visível ou de/até) e se as legendas
  existentes ficam, são trocadas só no trecho ou todas. Se o áudio ainda estiver carregando, ela espera e começa sozinha.
- **Tempo das trocas (como no Prime Legendas):** a IA usa tempo por palavra, acerta o início e o fim de cada
  palavra pelo som, corta nas pausas e fins de frase sem terminar em "de"/"que", garante tempo mínimo na tela e
  segura a legenda um pouco depois da fala. Tamanhos: tradicional (2 linhas), 5 a 9, 3 a 6, até 4, até 2 ou 1 palavra.
  Para legendas que já existem: **Tempo → Ajustar tempos das trocas** (Alt+A).
- **Vídeos grandes:** o áudio é lido em partes, sem limite de tamanho, com barra de progresso.
  Se o navegador não conseguir ler algum formato e o FFmpeg estiver instalado, o servidor local usa o FFmpeg.
- **Visualizações:** linha do tempo em forma de onda, espectro de frequências ou só blocos;
  cores por estilo, ator ou velocidade de leitura; linhas de corte. Lista em tabela, roteiro, cartões ou **palavras** (como no Prime Legendas: clique entre duas palavras para dividir, na borda de baixo para juntar, dois cliques corrige a palavra; estilo/negrito/itálico para as selecionadas).
- **Editar:** arrastar bordas, mover, ímã, grade com CPS e alertas, editor com negrito/itálico/cor/posição/fade,
  estilos ASS com prévia, localizar e substituir, deslocar tempos, dividir, juntar, desfazer/refazer.
- **Exportar:** .ass, .srt, .vtt e .txt.
- **Temas:** Prime, Meia-noite, Threshold, Sakura, Floresta, Drácula, Claro e Alto contraste,
  cor de destaque personalizada, cantos, densidade e tamanho do texto.
- **Campos de número e de tempo:** clique e arraste para a esquerda ou direita para mudar o valor (Shift = mais rápido, Alt = mais fino); clique sem arrastar para digitar.
- **Zoom no vídeo:** roda do mouse sobre a prévia amplia ou reduz (20% a 800%) no ponto do cursor; arraste (botão esquerdo ou do meio) para levar o vídeo para qualquer lado; **0** ou o selo de % no canto volta ao normal. As legendas acompanham o zoom.
- **Ver o texto:** o botão **Aa** da Linha atual escolhe como o texto aparece, ali e na lista: *Estilizado* (negrito, itálico, sublinhado, riscado e cor aplicados; dá para editar assim mesmo), *Com símbolos* (as tags `{\b1}` à vista) ou *Sem símbolos*. Só muda a exibição: o arquivo salvo é o mesmo.
- **Várias linhas de uma vez:** selecione várias (Shift ou Ctrl+clique) e use a barra de formatação da Linha atual: negrito, itálico, sublinhado, riscado, cor, fade, posição e limpar tags valem para todas, na legenda inteira (estilo, ator, camada e comentário também). Se houver um trecho marcado dentro do texto, só aquele trecho é formatado.
- **Automação (como no Aegisub):** scripts em JavaScript que criam comandos novos no menu **Automação**
  (e na busca `Ctrl+K`). **Automação → Gerenciar scripts…** (Alt+M) abre o editor: criar, importar, ligar/desligar,
  ver erros (aba Registro) e a referência da API (aba Como escrever). Com o servidor local os scripts ficam na pasta
  `automacao/` — dá para copiar arquivos `.js` para lá e clicar em recarregar. Cada execução é um passo de desfazer e,
  se o script der erro, nada é alterado. Vêm de exemplo: limpar tags, maiúsculas/minúsculas, fade, ajustar duração
  pela leitura (CPS) e quebrar linhas longas. Os scripts `.js` têm acesso total ao app: só instale os de quem você confia.
- **Scripts Lua do Aegisub (`.lua`):** importe ou copie para `automacao/` e eles aparecem no mesmo menu, com as
  janelas, o registro e o desfazer funcionando como no Aegisub. Já vêm junto os includes clássicos (`karaskel.lua`,
  `utils.lua`, `unicode.lua`, `cleantags.lua`), então o kara-templater roda. Dá para importar vários arquivos de uma vez.
- **Scripts MoonScript (`.moon`):** funcionam do mesmo jeito. Na primeira vez o app compila o script (de meio segundo
  a alguns segundos, sem travar a tela) e guarda o resultado; depois abre na hora. Já vêm junto, prontas, as
  bibliotecas que esses scripts costumam pedir: ASSFoundation, Functional, Aegisub-Motion (`a-mo.*`), Yutils,
  os módulos `arch.*`, `aegisub.util`/`aegisub.re` e json. Converter texto em desenho (Yutils — usado pelo Wobble, por exemplo) funciona
  com as fontes instaladas no PC, lidas pelo servidor local (com o `index.html` aberto direto, só em linhas que já são
  desenho, `\p1`); o contorno sai como no Aegisub no Windows, sem negrito/itálico sintético quando a fonte não tem
  essa variação. O SubInspector (medidor dos contornos do texto renderizado) continua sem suporte.
- **DependencyControl e Toolbox:** importe o `l0.DependencyControl.Toolbox.moon` e aparece o menu
  **Automação → DependencyControl**, com *Instalar script* (lista os ~120 scripts dos feeds oficiais do DependencyControl
  e baixa o escolhido junto com os módulos de que ele precisa, conferindo o SHA-1 de cada arquivo), *Atualizar scripts*,
  *Desinstalar script* e *Configurar menus* (o submenu de cada script, para os que registram comandos pelo
  DependencyControl). É uma versão do NikoSubs: o Toolbox original depende do atualizador nativo do Aegisub. Tudo vai para
  a pasta `automacao/`; os módulos baixados aparecem no gerenciador como "módulo" e só carregam quando um script pede.
  Script que pede um módulo que não está na pasta faz o app baixá-lo do feed sozinho, como o DependencyControl faz no Aegisub.
  Ficam de fora os que dependem de biblioteca nativa (.dll) — Clipper2 (ILL e vários do PhosCity), polyclipping (Zeref) e
  os de imagem —, marcados na lista com "não roda no NikoSubs" e o motivo, e o AegisubChain (lê e roda outros scripts do disco).
- **Limites do Lua/MoonScript:** filtros de exportação são ignorados; o vídeo é tratado como 23,976 fps e, sem vídeo
  aberto, o tamanho usado é o PlayResX/PlayResY do arquivo. O Lua roda isolado: não acessa o app,
  a internet nem o disco de verdade — o `io`/`os` gravam num disco virtual do navegador (serve para scripts que
  salvam configurações), e scripts que baixam código da internet (como o TenshoScripts) não conseguem.
  Créditos: interpretador Lua fengari (MIT) e includes do Aegisub (BSD/MIT), com as licenças em `js/vendor/` e
  `js/aegisub-includes.js`; compilador MoonScript (MIT), LuLPeg (MIT), opentype.js (MIT, leitor de fontes) e as bibliotecas acima, com as licenças em
  `js/vendor/aegisub-libs-LICENSES.txt`. Os arquivos gerados (`js/vendor/moonscript.js` e `aegisub-libs.js`) saem de
  `ferramentas/gerar-libs-aegisub.cjs`, que diz no topo de onde baixar cada fonte.
- **Atalhos:** `Ctrl+K` busca qualquer comando; lista completa (com busca, clique para executar) em Configurações → Comandos.
