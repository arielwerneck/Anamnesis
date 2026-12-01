# Anamnesis — Harness Autônomo Open Source para Windows baseado no Pi

O **Anamnesis** é um harness autônomo de IA com **interface gráfica estruturada** e **executável nativo para Windows (`Anamnesis.exe`)**, construído diretamente sobre o SDK e o sistema modular de extensões do [`@earendil-works/pi-coding-agent`](https://github.com/earendil-works/pi) (`v1.7.0`).

Ele reúne em um único programa local as principais capacidades do fluxo do Claude Code — leitura/edição de código, shell, **Plan Mode**, controle granular de permissões, checklist de tarefas, memória persistente, skills reutilizáveis e **MCP** — somadas a **Multi-Agent paralelo** e **Computer Use nativo no Windows** (captura de tela + Windows UI Automation com **Set-of-Marks**).

---

## Instalação no Windows

1. Baixe `Anamnesis-Setup-1.3.0-x64.exe` na página [Releases](https://github.com/arielwerneck/anamnesis/releases). Se o repositório for privado, entre no GitHub com uma conta autorizada.
2. Execute o instalador e siga as instruções. O aplicativo é instalado para o usuário atual, sem administrador. Windows x64, .NET Framework 4.x e Microsoft Edge WebView2 Runtime são necessários. O Node.js já está incluído; não é preciso instalá-lo separadamente. Se o WebView2 estiver ausente, instale-o pela [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/).
3. Abra **Anamnesis** pelo menu Iniciar. Para OAuth, abra **Conectar conta OAuth** no menu Iniciar, digite `/login`, escolha o provedor e conclua o login no navegador. Reinicie o Anamnesis depois do login e escolha o provedor/modelo. A disponibilidade depende da conta e do provedor. Também é possível configurar chaves de API nas configurações do aplicativo.

O pacote não contém credenciais nem histórico da máquina de desenvolvimento. Configurações, credenciais e sessões são criadas na pasta `data` dentro da pasta de instalação. Ela é mantida ao atualizar ou desinstalar; exclua-a manualmente se quiser apagar esses dados. Ao atualizar a instalação anterior pelo instalador, a pasta de instalação e seus dados são mantidos. Uma instalação feita a partir do código-fonte mantém sua própria pasta `data` e não é migrada automaticamente.

### A partir do código-fonte

Instale Node.js 22.19+ e WebView2 Runtime; clone o repositório, execute `npm ci` e `npm run build:desktop` e abra `desktop-app/Anamnesis.exe` ou `start-anamnesis.bat`. O executável compilado dessa forma usa os arquivos do repositório e o Node.js instalado no sistema. Para compilar o instalador, instale Inno Setup e execute `desktop/build-installer.ps1` informando `-StageDir` (pasta temporária inexistente com caminho curto, próxima à raiz do disco), `-OutputDir` e `-InnoCompiler` (caminho de `ISCC.exe`). O script copia explicitamente apenas os arquivos necessários e não inclui `data/`.

---

## Arquitetura Geral

```mermaid
flowchart TB
    subgraph WIN["Aplicativo Nativo Windows (desktop-app/Anamnesis.exe)"]
        WV2["WinForms + Microsoft Edge WebView2<br/>Dark Titlebar (DWM) · PerMonitorV2 DPI · Tray Icon · Single-Instance Mutex"]
        JOB["Win32 Job Object (KILL_ON_JOB_CLOSE)"]
    end

    subgraph WEB["Frontend GUI Estruturada (React 19 + TypeScript + Tailwind v4)"]
        UI["TopBar · LeftSidebar · ChatWorkspace · RightInspector<br/>(Controle do PC / Multi-Agentes / Arquivos & Diffs)"]
        MODALS["SettingsModal (Multi-Provedor + MCP) · MemorySkillModal"]
    end

    subgraph SRV["Backend Local (Express + WebSocket ws://127.0.0.1:3847/ws)"]
        HS["HarnessService + ConfigStore + Web ExtensionUIContext Bridge"]
        PI["Pi SDK (@earendil-works/pi-coding-agent 1.7.0)<br/>AgentSession · ModelRuntime · DefaultResourceLoader · SessionManager"]
        EXT["5 Extensões Modulares do Pi + MCP Built-in + Tool Search"]
    end

    subgraph OS["Driver Nativo Windows (server/computer-use/)"]
        PS["Worker PowerShell STA Persistente (UTF-8 sem BOM)<br/>C# Add-Type · UIAutomationClient · GDI+ CopyFromScreen · Win32 SendInput"]
    end

    WV2 <-->|HTTP + WebSocket| SRV
    WV2 --- UI
    UI --- MODALS
    JOB -->|Gerencia ciclo de vida| SRV
    HS --> PI --> EXT
    EXT -->|JSONL IPC| PS
```

---

## Tudo o que Foi Construído

### 1. Aplicativo Desktop Nativo para Windows (`desktop/`)
Para funcionar como um programa real do Windows sem depender de terminal ou navegador aberto manualmente:

- **[desktop/AnamnesisApp.cs](desktop/AnamnesisApp.cs)**: executável WinForms x64 (`/target:winexe`, sem janela preta de console) compilado diretamente com o `csc.exe` (.NET Framework 4.x nativo do Windows), contendo:
  - **Microsoft Edge WebView2 embutido** (perfil isolado em `data/webview2`) com tela de carregamento escura enquanto o backend sobe.
  - **Barra de título escura nativa** via `DwmSetWindowAttribute` (`DWMWA_USE_IMMERSIVE_DARK_MODE`).
  - **DPI Awareness (`PerMonitorV2`)** declarado em [desktop/app.manifest](desktop/app.manifest).
  - **Win32 Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`)**: garante que, ao fechar o `Anamnesis.exe`, o processo Node.js e o worker PowerShell sejam encerrados automaticamente sem deixar processos órfãos.
  - **Instância única (`Mutex`)**: abrir o atalho novamente restaura e foca a janela já aberta.
  - **System Tray (`NotifyIcon`)**: menu de contexto com *Abrir Anamnesis*, *Recarregar Interface*, *Abrir Pasta de Logs* e *Sair*.
  - **Detecção automática de Node.js e porta livre**: usa a porta `3847` por padrão ou escolhe uma porta livre automaticamente caso esteja ocupada, gravando logs em `data/desktop-backend.log`.
- **[desktop/generate-icon.ps1](desktop/generate-icon.ps1)**: gera o ícone multi-resolução [desktop/anamnesis.ico](desktop/anamnesis.ico) (`16x16`, `32x32`, `48x48` e `256x256` PNG-in-ICO).
- **[desktop/build-desktop.ps1](desktop/build-desktop.ps1)**: pipeline completo (`npm.cmd run build:desktop`) que faz o build web, gera o ícone, baixa os assemblies oficiais `Microsoft.Web.WebView2` se necessário, compila `desktop-app/Anamnesis.exe` e cria automaticamente os atalhos na **Área de Trabalho** e no **Menu Iniciar**.
- **[start-anamnesis.bat](start-anamnesis.bat)**: atalho rápido na raiz que abre `desktop-app\Anamnesis.exe` (e compila automaticamente se ainda não existir).

---

### 2. Driver Nativo de Computer Use para Windows (`server/computer-use/`)
Projetado para zero compilação C++/node-gyp e alta velocidade de resposta:

- **[server/computer-use/worker.ps1](server/computer-use/worker.ps1)**: processo PowerShell STA persistente que compila uma única vez a classe C# `AnamnesisCua.NativeHost` via `Add-Type` e conversa por JSONL (UTF-8 sem BOM forçado em `stdin`/`stdout` para preservar acentos pt-BR):
  - **Captura de tela + Set-of-Marks (SoM):** captura a tela inteira (com `SetProcessDpiAwarenessContext(-4)` / `SetProcessDPIAware()`), percorre a árvore **Windows UI Automation (`UIAutomationClient`)** com BFS limitado por profundidade, contagem e tempo (evitando travamentos em janelas grandes), coleta elementos interativos (`Button`, `Edit`, `Hyperlink`, `MenuItem`, `TabItem`, `CheckBox`, `RadioButton`, `ComboBox`, `ListItem`, `TreeItem`, `Document`, `Slider`, `Spinner`, `SplitButton`, `DataItem`), gera uma imagem limpa e outra anotada com etiquetas `#1..#N`.
  - **Interação nativa via Win32 `SendInput`:** cliques (`left`, `right`, `double`, `middle`), digitação Unicode (`KEYEVENTF_UNICODE` — funciona perfeitamente com `ç`, `ã`, `é`, símbolos e quebras de linha), atalhos de teclado (`ctrl`, `alt`, `shift`, `win`, `f1..f12`, setas etc.), rolagem de mouse, arraste suavizado (`drag`), listagem e foco/maximização de janelas (`EnumWindows`, `SetForegroundWindow`, `ShowWindow`) e inicialização de aplicativos/URLs (`Start-Process`).
  - **Resiliência em sessões bloqueadas/isoladas:** quando `CopyFromScreen` encontra tela bloqueada, UAC ou desktop isolado, retorna um snapshot diagnóstico estruturado (`desktopUnavailable: true`, `desktopName`, `warning`) sem derrubar o worker.
- **[server/computer-use/windows-driver.ts](server/computer-use/windows-driver.ts)**: gerencia a fila serializada de comandos IPC, auto-restart do worker, cache do último `ComputerSnapshot` para resolver `elementId` (`#N`) em coordenadas físicas `(center.x, center.y)` e trava de segurança **Kill Switch** (`setEnabled(false)` bloqueia imediatamente qualquer ação mutante).
- **[server/computer-use/smoke-test.ts](server/computer-use/smoke-test.ts)**: teste automatizado (`npm.cmd run test:cua`) validando `ping`, `desktop_info`, `listWindows()`, `screenshot()` e bloqueio do Kill Switch.

---

### 3. Extensões Modulares do Pi (`server/extensions/`)
Todas as extensões seguem o contrato nativo `ExtensionFactory` do Pi `1.7.0` (`typebox` v1.3, `promptSnippet` em cada tool, hooks `before_agent_start`, `tool_call`, `tool_result`, `session_start` e `session_shutdown`):

1. **[server/extensions/shared-state.ts](server/extensions/shared-state.ts)**: `HarnessBridge` (EventEmitter + estado compartilhado de permissões, Plan Mode, Kill Switch, tarefas, subagentes, snapshots/histórico CUA e arquivos modificados).
2. **[server/extensions/computer-use.ts](server/extensions/computer-use.ts)**: registra as 10 ferramentas `pc_*` e envia eventos `cua:snapshot`, `cua:windows` e `cua:action` em tempo real para a GUI. O `pc_screenshot` retorna conteúdo multimodal (tabela textual SoM + imagem JPEG anotada).
3. **[server/extensions/multi-agent.ts](server/extensions/multi-agent.ts)**: registra `spawn_subagent` e `run_subagents_parallel` (até 5 tarefas em paralelo com escalonamento automático de prefixo `runTasksWithPrefixWarmup`: trabalhadores com o mesmo modelo e papel aguardam o primeiro streaming do líder ou timeout de 4,5 s para compartilhar o cache já aquecido, mantendo `anamnesis_subagent_role` estável por papel). Cada subagente roda em uma `AgentSession` isolada (`SessionManager.inMemory`), compartilha o `ModelRuntime` (permitindo escolher provedor/modelo por papel), possui conjunto de ferramentas restrito por perfil (`researcher`, `coder`, `reviewer`, `computer_operator`, `general`), impede recursão infinita, emite progresso ao vivo (`queued`/`running`) e suporta cancelamento individual.
4. **[server/extensions/plan-and-permissions.ts](server/extensions/plan-and-permissions.ts)**:
   - **Plan Mode** (`enter_plan_mode`, `exit_plan_mode`, `/plan` e toggle na GUI): mantém estáveis as definições de ferramentas e o prompt de sistema para preservar o cache, bloqueando ações não permitidas no hook `tool_call` e injetando lembretes de estado via `<system-reminder>` append-only no fim do contexto. A ferramenta `exit_plan_mode` pede aprovação na GUI; o toggle manual reflete uma ação direta do usuário.
   - **Políticas de Permissão (`pi.on("tool_call")`)**: `ask` (*Perguntar em Mutações*), `workspace_auto` (*Auto no Workspace*), `strict` (*Rigoroso*) e `autonomous` (*Autônomo Total*), com aprovação interativa na GUI (*Permitir uma vez*, *Permitir esta ferramenta nesta sessão* ou *Bloquear*) + proteção fixa contra comandos catastróficos (`rm -rf /`, `Remove-Item -Recurse` na raiz, `format`, `diskpart`, `bcdedit`, `shutdown`, `reg delete HKLM`, `cipher /w:`).
   - **Lista de Tarefas (`todo_write`)**: persistida via `pi.appendEntry("todo_state", ...)` e sincronizada ao vivo na barra lateral.
5. **[server/extensions/claude-tools.ts](server/extensions/claude-tools.ts)**: registra `web_fetch`, `web_search` (DuckDuckGo HTML sem API key), `memory_read`, `memory_write`, `memory_delete` (`data/memory/MEMORY.md` global e `.pi/MEMORY.md` do projeto), `list_skills` e `save_skill` (`data/skills/<slug>/SKILL.md`), injetando automaticamente memórias relevantes no system prompt via `before_agent_start`.
6. **[server/extensions/file-tracker.ts](server/extensions/file-tracker.ts)**: intercepta `tool_result` de `write` e `edit` para registrar arquivos modificados e diffs unificados na aba **Arquivos** da GUI.

---

### 4. Núcleo do Harness, Multi-Provedor e API (`server/core/` e `server/index.ts`)
- **[server/core/config-store.ts](server/core/config-store.ts)**: gerencia `data/config.json` e gera `data/agent/mcp.json` (com exposição de servidores MCP em modo `"deferred"` por padrão para descoberta via `tool_search` sem inflar o prefixo fixo de ferramentas, com opção por servidor para `"direct"`), mascarando chaves na exposição para o frontend e resolvendo fallback automático de variáveis de ambiente (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `OPENROUTER_API_KEY`).
- **[server/core/ui-bridge.ts](server/core/ui-bridge.ts)**: implementa todos os métodos da interface `ExtensionUIContext` do Pi 1.7.0, correlacionando diálogos assíncronos por UUID via WebSocket.
- **[server/core/harness-service.ts](server/core/harness-service.ts)**: inicializa o Pi SDK com modificadores `tools: ["+grep", "+find", "+ls", "+powershell", "-bash"]` (mantendo todas as ferramentas das extensões ativas), conecta `createMcpExtension()` e `createToolSearchExtension()`, registra dinamicamente provedores locais (`ollama`, `lmstudio`, `custom`) via `modelRuntime.registerProvider(...)`, implementa autodescoberta via `/api/tags` (Ollama) e `/v1/models` (LM Studio), expõe Kill Switch global (`abortAll()`), troca de workspace, gestão de sessões persistidas, compactação de contexto e leitura de arquivos.
- **[server/index.ts](server/index.ts)**: expõe endpoints REST (`/api/health`, `/api/state`, `/api/workspace`, `/api/workspace/browse` com `FolderBrowserDialog` nativo do Windows, `/api/settings/providers`, `/api/settings/discover`, `/api/memory`, `/api/skills`, `/api/files`, `/api/file`, `/api/cua/capture`, `/api/cua/windows`), WebSocket `/ws` e serve a interface compilada em `dist/web`.
- **[server/smoke-test.ts](server/smoke-test.ts)**: teste automatizado (`npm.cmd run test:harness`) que valida o registro e ativação das 29 ferramentas (7 built-in + 22 custom), alternância de Plan Mode, round-trip de memória/skills e Kill Switch.

---

### 5. Interface GUI Estruturada (`src/`)
Construída em **React 19 + TypeScript + Vite + Tailwind CSS v4**, com tema grafite, barra compacta, conversa central e painéis laterais recolhíveis:

- **[src/components/TopBar.tsx](src/components/TopBar.tsx)**: status WebSocket, seletor de workspace com botão **Procurar Pasta...** nativo do Windows, seletor agrupado de Provedor/Modelo, nível de `Thinking` (com guarda de confirmação quando uma troca no meio de uma sessão aquecida invalidaria o cache de prefixo), toggle **Plan Mode**, política de permissões, toggle **CUA**, botão vermelho **Parar Tudo** (Kill Switch) e **Configurações**.
- **[src/components/LeftSidebar.tsx](src/components/LeftSidebar.tsx)**: painel recolhível (auto-recolhe abaixo de `1024px`) com 4 abas — **Sessões** (histórico + medidor da janela de contexto + *Compactar*), **Tarefas** (checklist viva + aviso de Plan Mode), **Memória** (`MEMORY.md` e `SKILL.md`) e **Tools** (catálogo filtrável agrupado por categoria).
- **[src/components/ChatWorkspace.tsx](src/components/ChatWorkspace.tsx)**: stream de conversa com Markdown (`react-markdown` + `remark-gfm`), blocos recolhíveis de raciocínio (`thinking`), cards estruturados de `ToolCall` com parâmetros JSON, saída, duração e miniaturas ampliáveis de screenshots, card interativo de **Aprovação / Diálogo do Agente** e composer com anexo de imagens, chips rápidos e `Steer`/`Follow-up` durante streaming.
- **[src/components/RightInspector.tsx](src/components/RightInspector.tsx)**: painel lateral com três abas, recolhido ao abrir em janelas com menos de 1280 px:
  - **[ComputerUsePanel.tsx](src/components/ComputerUsePanel.tsx)**: viewport ao vivo do desktop Windows com sobreposição interativa de **Set-of-Marks (`#1..#N`)**, clique direto em elementos, lista pesquisável de controles UIA, gerenciador de janelas abertas com botão *Focar* e linha do tempo de ações.
  - **[SubagentsPanel.tsx](src/components/SubagentsPanel.tsx)**: cards ao vivo de cada subagente (papel, modelo, tempo, tools executadas, stream de saída e cancelamento individual).
  - **[FilesDiffPanel.tsx](src/components/FilesDiffPanel.tsx)**: lista de arquivos alterados na sessão com visualizador de diff colorido + explorador de arquivos do workspace.
- **[src/components/SettingsModal.tsx](src/components/SettingsModal.tsx)** e **[src/components/MemorySkillModal.tsx](src/components/MemorySkillModal.tsx)**: configuração de API keys, descoberta automática de modelos Ollama/LM Studio, cadastro manual de modelos custom, servidores MCP, memória e skills.

---

## Catálogo de Ferramentas Ativas (29 Tools)

| Categoria | Ferramentas |
| :--- | :--- |
| **Código & Shell (Pi Built-in)** | `read`, `write`, `edit`, `grep`, `find`, `ls`, `powershell` |
| **Computer Use (Windows)** | `pc_screenshot`, `pc_list_windows`, `pc_focus_window`, `pc_click`, `pc_type`, `pc_hotkey`, `pc_scroll`, `pc_drag`, `pc_launch_app`, `pc_wait` |
| **Multi-Agent** | `spawn_subagent`, `run_subagents_parallel` |
| **Planejamento & Tarefas** | `todo_write`, `enter_plan_mode`, `exit_plan_mode` |
| **Web, Memória & Skills** | `web_fetch`, `web_search`, `memory_read`, `memory_write`, `memory_delete`, `list_skills`, `save_skill` |
| **Extensível via MCP** | Servidores configurados em *Configurações → Servidores MCP* + `tool_search` |

---

## Estrutura de Arquivos

```text
anamnesis/
├── desktop/
│   ├── AnamnesisApp.cs              # App desktop nativo Windows (WinForms + WebView2 + Job Object)
│   ├── app.manifest                # Manifesto DPI PerMonitorV2 e compatibilidade Windows 10/11
│   ├── generate-icon.ps1           # Gerador multi-resolução de anamnesis.ico
│   ├── anamnesis.ico               # Ícone nativo do aplicativo
│   └── build-desktop.ps1           # Build completo do .exe + criação dos atalhos no Windows
├── server/
│   ├── computer-use/
│   │   ├── worker.ps1              # Worker PowerShell/C# (UIA, GDI+, SendInput Unicode)
│   │   ├── windows-driver.ts       # Driver IPC + cache Set-of-Marks + Kill Switch
│   │   └── smoke-test.ts           # Teste automatizado de Computer Use
│   ├── extensions/
│   │   ├── shared-state.ts         # Estado e barramento de eventos (HarnessBridge)
│   │   ├── computer-use.ts         # Extensão Pi: ferramentas pc_*
│   │   ├── multi-agent.ts          # Extensão Pi: spawn_subagent e run_subagents_parallel
│   │   ├── plan-and-permissions.ts # Extensão Pi: Plan Mode, permissões e todo_write
│   │   ├── claude-tools.ts         # Extensão Pi: web_fetch, web_search, memória e skills (prefixo congelado)
│   │   ├── planned-executor.ts     # Extensão Pi: delegação mecânica validada com gate de verificação
│   │   ├── token-economy.ts        # Extensão Pi: detector anti-loop deslizante e corte de saídas longas
│   │   ├── observation-masking.ts  # Extensão Pi: mascaramento em lote com histerese (context_edit)
│   │   └── file-tracker.ts         # Extensão Pi: rastreador de diffs de write/edit
│   ├── core/
│   │   ├── config-store.ts         # Persistência DPAPI de configurações, chaves e mcp.json (deferred)
│   │   ├── token-usage.ts          # Telemetria por requisição e diagnóstico de quebras de cache
│   │   ├── ui-bridge.ts            # Implementação Web de ExtensionUIContext
│   │   └── harness-service.ts      # Orquestrador central sobre o Pi SDK
│   ├── index.ts                    # Servidor Express + WebSocket + folder picker nativo
│   └── smoke-test.ts               # Teste automatizado completo do harness
├── shared/
│   └── protocol.ts                 # Tipos compartilhados entre servidor e frontend
├── src/
│   ├── hooks/useHarness.ts         # Cliente WebSocket + ações REST
│   ├── components/                 # TopBar, LeftSidebar, ChatWorkspace, RightInspector,
│   │                               # ComputerUsePanel, SubagentsPanel, FilesDiffPanel,
│   │                               # SettingsModal, MemorySkillModal
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css
├── start-anamnesis.bat             # Launcher rápido no Windows
├── package.json
├── vite.config.ts
├── tsconfig.json
└── tsconfig.server.json
```

---

## Pré-requisitos e Uso

### Pré-requisitos
- **Windows 10/11 (x64)** com **Microsoft Edge WebView2 Runtime** (pré-instalado no Windows 11 e Windows 10 atualizado) e **.NET Framework 4.x** (`csc.exe` nativo do Windows).
- **Node.js `>= 22.19`** (testado com Node `v24.19.0`).

### Instalação e Build do Programa Windows
```powershell
npm.cmd install
npm.cmd run build:desktop
```

O comando `build:desktop`:
1. Compila o frontend React (`dist/web`) e valida os tipos do servidor (`tsc`).
2. Gera `desktop/anamnesis.ico` e baixa os assemblies do WebView2 se necessário.
3. Compila `desktop-app/Anamnesis.exe`.
4. Cria os atalhos na **Área de Trabalho** e no **Menu Iniciar**.

### Outros Comandos Úteis
| Comando | Descrição |
| :--- | :--- |
| `npm.cmd run dev` | Roda backend (`tsx watch`) + frontend Vite (`:5173`) em modo desenvolvimento |
| `npm.cmd run build` | Compila a interface web (`dist/web`) e verifica tipos do servidor |
| `npm.cmd run start` | Inicia o servidor local em `http://127.0.0.1:3847` |
| `npm.cmd run build:desktop` | Compila `desktop-app/Anamnesis.exe` e instala os atalhos do Windows |
| `npm.cmd run test:cua` | Smoke test do driver nativo de Computer Use (ping, desktop info, captura e Kill Switch) |
| `npm.cmd run test:harness` | Smoke test do Pi SDK (extensões, 29 tools ativas, Plan Mode, memória e skills) |
| `npm.cmd run test:security` | Testa migração de chaves, sessão local, origens e WebSocket |
| `npm.cmd run test:subagent-security` | Testa as restrições de ferramentas e permissões dos subagentes |
| `npm.cmd run test:tokens` | Testa métricas, consultas repetidas, saídas longas e Plan Mode |
| `npm.cmd run test:planned-executor` | Testa escopo, propostas, aprovações e verificações do executor |

---

## Decisões Técnicas e Segurança
- **Segredos fora do repositório:** a pasta `data/` inteira (contendo `config.json`, `agent/auth.json`, sessões, logs e cache do WebView2) está listada no `.gitignore`.
- **Proteção contra ações destrutivas:** além do Kill Switch global (*Parar Tudo*) e das políticas de aprovação interativa, comandos destrutivos críticos no shell são bloqueados independentemente do modo de permissão.
- **Compatibilidade com Pi 1.7.0:** utiliza `typebox` (`^1.3.27`), assinatura `execute(toolCallId, params, signal, onUpdate, ctx)` e modificadores `+/-` em `tools` para manter todas as ferramentas das extensões ativas sem criar allowlist fechada.

### Proteção local e credenciais

As chaves de provedores salvas na interface são protegidas pelo Windows DPAPI, vinculadas à conta Windows que as salvou. Chaves antigas em `data/config.json` são migradas ao iniciar; mantenha backups protegidos e use variáveis de ambiente para evitar gravá-las no aplicativo. Dados protegidos não podem ser restaurados em outra conta sem a proteção de chaves do Windows correspondente. Se a descriptografia falhar, a inicialização falha sem substituir o arquivo.

A API e o WebSocket exigem uma sessão local, e o servidor valida host e origem para bloquear acesso de sites externos. A porta de desenvolvimento do Vite é aceita apenas com `ANAMNESIS_DEV=1`, configurado pelo comando `npm.cmd run dev`. Essa proteção não isola processos maliciosos executados na mesma conta Windows.

**Limitação:** variáveis de ambiente dos servidores MCP são gravadas em texto em `data/config.json` e `data/agent/mcp.json`, pois o Pi as lê nesse formato; outros arquivos criados pelo SDK também podem conter dados sensíveis. Restrinja o acesso à pasta `data/` e evite colocar credenciais MCP diretamente na configuração quando possível.

Subagentes não possuem interface para pedir aprovações individuais. Nos modos de permissão restritivos, suas ações de escrita, comandos e outras mutações são bloqueadas; realize essas ações na sessão principal. No modo Autônomo Total, continuam valendo as restrições de papel, o Plan Mode, as proteções fixas e o Kill Switch.

### Uso e economia de tokens

Na aba **Sessões**, abra **Uso de tokens da sessão** para ver os totais e o histórico das últimas requisições retornadas pelo SDK: entrada sem cache, leitura e gravação em cache, saída, percentual de acerto por requisição e diagnóstico automático da causa de reconstruções de cache (`Cache inicial`, `Compactação`, `Poda em lote`, `Troca de modelo`, `Troca de Thinking` ou alerta âmbar para `Miss inesperado`). Os totais seguem o ramo ativo da sessão principal, inclusive compactações com uso informado; subagentes não estão incluídos. Zero pode significar ausência de cache ou ausência de dados do provedor. Esses números não são fatura nem garantem economia.

Para preservar o prefixo (`tools -> system -> messages`), nem o Plan Mode nem alterações de `MEMORY.md` ou do executor modificam o prompt de sistema ou as definições de ferramentas no meio da sessão: o bloqueio acontece no servidor e as mudanças dinâmicas entram ao final da conversa como `<system-reminder>` append-only (`display: false`). Novos servidores MCP usam exposição `"deferred"` por padrão em `data/agent/mcp.json` (carregamento sob demanda via `tool_search`, com alternância por servidor para `"direct"` em **Configurações → MCP**). Trocas de modelo, nível de Thinking, ferramentas MCP diretas e compactação ainda provocam reconstrução do prefixo; por isso, a barra superior exibe confirmação quando você troca modelo ou Thinking em uma sessão já aquecida (>= 2 mil tokens), oferecendo continuar ou iniciar uma nova sessão. Não se força um TTL nem se presume cache para todos os modelos. Consulte também [docs/prefix-cache-architecture.md](docs/prefix-cache-architecture.md).

Para evitar loops, uma janela deslizante das últimas 12 consultas determinísticas de leitura interrompe tanto repetições consecutivas (4x) quanto ciclos alternados (`A↔B` ou `A→B→C` repetidos 3x) e re-leituras excessivas (5x na janela); ações de escrita, espera e controle do PC limpam a janela e não participam dessa trava. Resultados antigos grandes ou screenshots (`>= 80 mil` caracteres ou `>= 3` imagens fora dos últimos 6 resultados) são mascarados em lote com histerese via entradas append-only `context_edit` (com contadores e botão **Podar antigas** em **Sessões**), evitando invalidação contínua do prefixo a cada turno. Saídas textuais de shell, busca e web acima de 24 mil caracteres são reduzidas preservando começo e fim; o conteúdo completo fica em `data/tool-output/`, indicado na resposta da ferramenta. Se a gravação falhar, a saída original é mantida. Os arquivos podem conter dados sensíveis e permanecem na pasta local `data/` até serem removidos pelo usuário.

### Planejador e executor

Na barra superior, selecione um **Modelo executor** entre os modelos configurados. O modelo principal continua como planejador e revisor; o executor fica desativado até a seleção explícita. Ao delegar uma tarefa mecânica, o planejador fornece objetivo, invariantes, passos por arquivo e verificações. O executor recebe o plano e o conteúdo dos arquivos declarados, inclusive quando pertence a outro provedor. Escolha o provedor de acordo com a sensibilidade dos dados.

A ferramenta `execute_mechanical_plan` aceita até seis arquivos existentes de texto UTF-8, sem links simbólicos ou hard links, e até quatro verificações. O executor retorna substituições exatas; antes de aplicar, o harness valida os caminhos, o conteúdo e as âncoras. As edições passam pela ferramenta `edit` da sessão principal e as verificações pela ferramenta `powershell`, respeitando Plan Mode, permissões e cancelamento. O resultado inclui diff, verificações e uso de tokens do executor quando disponível; o planejador precisa revisar o resultado. Se uma edição ou verificação falhar, o fluxo para e retorna o problema para a sessão principal. Alterações anteriores não são revertidas automaticamente.

Este fluxo não é um sandbox de sistema: comandos de verificação aprovados podem ter efeitos além dos arquivos listados. Na versão atual, ele não cria arquivos, não executa um loop autônomo de ferramentas no executor e não implementa reparo ou escalonamento automático, múltiplos ciclos de revisão, isolamento por contêiner ou orçamento em dólares. Não há garantia de que o modelo escolhido custe menos; compare os dados e preços aplicáveis antes de usá-lo em produção.
