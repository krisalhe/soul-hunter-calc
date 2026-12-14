# Soul Hunter Calc (English Port)

Port não-invasivo para inglês da calculadora/simulador [dkssydgktpdy/soul-hunter-calc](https://github.com/dkssydgktpdy/soul-hunter-calc) para **Soul Hunter Idle: AFK RPG**.

## Como funciona (e por que não dá conflito nas atualizações)

- Os arquivos originais (`index.html`, `guild.html`, `member.html`, `images/`) ficam praticamente intactos — apenas 2 tags `<script>` são injetadas automaticamente no final do `<body>`.
- Toda a tradução fica separada em `i18n/glossary/*.json` e é aplicada em tempo de execução por `i18n/translator.js`, preservando 100% os cálculos, variáveis e saves (`localStorage`) originais.
- Há um botão flutuante **🌐 EN / KO** no canto inferior esquerdo para alternar entre inglês e coreano instantaneamente, e um botão **📋** para copiar qualquer texto em coreano ainda não traduzido na tela atual.

## Como usar localmente

```powershell
node scripts/serve.mjs
```

Depois abra `http://127.0.0.1:8080` no navegador.
*(Também funciona abrindo `index.html` diretamente no navegador graças ao fallback `i18n/glossary-bundle.js`.)*

## Como puxar atualizações do repositório original

Sempre que o autor original lançar novidades:

```powershell
node scripts/sync.mjs
```

Esse comando:
1. Baixa as novidades do repositório original (`upstream/main`) sem conflitos de merge.
2. Re-injeta o script de tradução nos HTMLs e atualiza o bundle.
3. Gera `i18n/missing.json` listando apenas textos em coreano novos ou ainda não traduzidos.

## Como corrigir termos oficiais do jogo

Edite o arquivo correspondente em `i18n/glossary/`:
- `stats.json` — classes, elementos, raridades, status, recursos e sistemas do jogo.
- `entities.json` — skills, heróis, espíritos, guardiões, monster cards, runas, passivas antigas e traits.
- `ui.json` — menus, abas, botões, modais e textos da interface.
- `phrases.json` — padrões numéricos (nível, 돌파/BT, 각성/Awk, multiplicadores) e frases recorrentes.

Depois de editar um JSON, rode `node scripts/inject.mjs` se quiser atualizar também o bundle offline (`glossary-bundle.js`).
