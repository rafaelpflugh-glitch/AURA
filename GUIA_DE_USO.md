# Guia Completo de Uso — AURA (PC & Celular)

Este manual explica, passo a passo, como instalar, abrir, conectar no celular e usar cada recurso da **AURA** no dia a dia e em reuniões corporativas.

---

## 1. Como Instalar e Abrir

### No seu PC (onde já está instalado)
1. Dê duplo clique em **`AURA.bat`** na Área de Trabalho.
2. Uma janela preta será aberta iniciando o servidor local e abrindo automaticamente `http://localhost:3001` no navegador.
3. **Mantenha a janela preta aberta** enquanto estiver usando a AURA no PC ou no celular.
   - *Dica:* se já houver uma instância antiga aberta, o `AURA.bat` encerra a anterior automaticamente antes de subir a nova.

### Em um computador novo (ex.: no trabalho)
Pré-requisito: **Node.js 20+** instalado.
```powershell
git clone https://github.com/rafaelpflugh-glitch/AURA.git
cd AURA
npm install
npm run gen-cert
npm run build
npm start
```
Depois acesse `http://localhost:3001` no navegador.

---

## 2. Primeiro Acesso & Chave da Gemini API

1. Na tela **"Criar seu cofre executivo privado"**:
   - Crie sua **Senha Mestra** (mínimo 6 caracteres) e confirme.
   - Cole sua **Chave Gemini API** (que começa com `AIza...`, obtida em https://aistudio.google.com/apikey).
2. Se pular a chave na criação, configure depois em **`Ajustes & Sigilo → IA & Voz`**:
   - Cole a chave no campo **Chave Gemini API**, clique em **Salvar** e depois em **Testar**.
   - Quando aparecer **`Conexão Gemini OK`**, todos os recursos de IA estão prontos.
3. **Modelos recomendados:**
   - **Modelo Principal (Chat & Reuniões):** `gemini-3.5-flash-lite` (ou clique em **Buscar modelos da conta** para listar todos os modelos ativos na sua chave).
   - **Modelo de Voz ao Vivo (Live API):** `gemini-3.1-flash-live-preview`.

> **Cofre 100% local:** cada computador tem seu próprio cofre criptografado em `data/aura.vault.enc` (AES-256-GCM) com backup automático `data/aura.vault.enc.bak`. Nada de seus dados pessoais ou chaves sobe para o GitHub.

---

## 3. Como Conectar o Celular (QR Code)

Você pode usar **PC e Celular logados ao mesmo tempo**.

1. **Só na 1ª vez no PC (Firewall do Windows):**
   - Dê duplo clique em **`Liberar Celular AURA.bat`** na Área de Trabalho (ou `scripts/allow-mobile-firewall.bat`) e clique em **Sim** na janela de Administrador (UAC). Isso libera as portas `3443` (HTTPS) e `3001` (HTTP) na rede local.
2. **No PC (com a AURA aberta):**
   - Clique no botão **`Celular`** (ícone de QR Code) na barra superior — ou vá em **`Ajustes & Sigilo → Conexões`**.
3. **No Celular (no mesmo Wi-Fi do PC):**
   - Aponte a câmera para o **QR Code** (`https://<IP-DO-PC>:3443`).
   - Na 1ª vez, o navegador pode mostrar aviso de certificado privado local: toque em **Avançado → Continuar / Ir para o site**.
   - Faça login com a **mesma Senha Mestra** do PC.
4. **Salvar o ícone na Tela Inicial (estilo app):**
   - **Android (Chrome):** menu `⋮` → **Adicionar à tela inicial**.
   - **iPhone (Safari):** botão **Compartilhar** → **Adicionar à Tela de Início**.

---

## 4. Barra Superior, Perfis e Atalhos Rápidos

- **Perfis isolados (menu lateral):** alterne entre **`Trabalho`** (sigilo padrão *Restrito*) e **`Pessoal`** (sigilo padrão *Normal*). Cada perfil tem sua própria agenda, tarefas, notas, reuniões e painéis.
- **Tamanho das fontes e ícones (`A-` / `A` / `A+`):** no topo da tela, ajuste instantaneamente o tamanho de toda a interface (`16px`, `18px` padrão confortável, ou `20px` ideal para projeção em TV/sala de reunião).
- **Lembretes Discretos com Sigilo (ícone de Sino):**
  - Monitora compromissos e prazos das próximas 24 horas nos dois perfis.
  - **Modo Discreto (padrão ativo):** o alerta na tela e a notificação do sistema exibem apenas *"Você tem um compromisso agendado em X min"* — **sem revelar o assunto ou participantes** caso sua tela esteja sendo compartilhada/projetada.
  - Clique em **Revelar** (ou no olhinho) apenas quando quiser ver o título real.
  - Clique em **Ativar Notificação no Sistema** para receber alertas do Windows/Celular e use **Testar Lembrete** para testar ou demonstrar na hora.
- **Atalhos de teclado:**
  - **`Ctrl + K`**: abre o **Comando Rápido** (navegar entre telas, criar tarefas, alternar perfil, trancar cofre).
  - **`Alt + A`**: chama a **AURA por Voz ao Vivo** (conversa falada bidirecional).
  - **Cadeado (topo do menu lateral):** tranca o cofre imediatamente em todos os aparelhos conectados.

---

## 5. Usando Cada Módulo da AURA

### Painel Executivo (`Painel`)
- **Barra de comando rápido:** digite em português natural, ex.:
  - *"Marca reunião amanhã às 15h com o João"*
  - *"Cria uma tarefa de 45 min para revisar a proposta até sexta 18h"*
- **Organizar meu dia com IA:** analisa seus compromissos e tarefas abertas de hoje (sem invadir o restante do chat), encontra horários livres e sugere blocos de foco.

### Assistente Inteligente (`Assistente`)
- Chat com memória de longo prazo, leitura de arquivos anexados (**PDF, CSV, TXT, imagens** via botão de clipe) e **Pesquisa na Web (Google Search)** com fontes clicáveis (ative o botão **Web** antes de enviar).
- **AURA por Voz (`Chamar AURA` / `Alt+A`):** converse por voz em tempo real e peça para agendar compromissos ou anotar tarefas falando normalmente.

### Reuniões, Copiloto ao Vivo & Central Pós-Reunião (`Reuniões`)
#### A) Antes e durante a reunião ao vivo
1. Digite o **Título da reunião**.
2. Escolha a **Lente da IA** conforme o tipo da reunião:
   - **`Brainstorming Produtos Digitais`**: foca em proposta de valor, monetização (SaaS, assinatura, diagnóstico pago, white-label, API), MVP de 30 dias e riscos comerciais.
   - **`Executiva`**: metas, KPIs, aprovações, orçamento e prazos.
   - **`Comercial`**: dores do cliente, objeções, precificação e fechamento.
   - **`Geral`**: resumo e decisões padrão.
3. Escolha a **fonte de áudio**:
   - **`Mic`**: microfone do celular ou headset pessoal.
   - **`Sala`**: microfone de mesa/sala presencial captando várias vozes ao redor.
   - **`PC`**: mistura o áudio de uma chamada no PC (Meet/Teams/Zoom) + seu microfone.
   - *(Opcional)* Clique em **Opções de microfone & sigilo** para trocar o microfone específico, clicar em **Testar** (barra de volume ao vivo) ou alterar o sigilo (`Normal`, `Restrito`, `100% Local`).
4. Clique em **Iniciar**:
   - A AURA grava o áudio criptografado em **32 kbps** (suporta até ~60 minutos dentro do limite de transcrição integral em alta precisão), transcreve trechos ao vivo, sugere **Perguntas, Insights, Alertas e Respostas** e detecta ações.
   - Use o campo de texto **"Sussurre contexto..."** para passar informações privadas à IA sem falar em voz alta.
   - Se quiser que a AURA fale na reunião, clique em **Participar com Voz (AURA Live)**.
5. Ao terminar, clique em **Encerrar & Gerar Ata**.

#### B) Importar gravação pronta
- Já tem um áudio gravado (`.mp3`, `.wav`, `.m4a`, `.webm`, `.ogg` até 19 MB)? Selecione a Lente da IA, clique em **`Importar Áudio`** e a AURA criptografa, transcreve integralmente e gera toda a estrutura pós-reunião automaticamente.

#### C) Central Pós-Reunião (5 Abas)
Ao abrir qualquer reunião concluída no histórico, você tem:
1. **Ata Executiva:** texto completo em Markdown com botão **Editar Ata** (inline), **Pautas & Blocos Temáticos**, **Riscos & Bloqueios**, exportação **`.md`**, **PDF**, **Copiar** e atalhos **Gerar Painel** / **Brainstorming**.
2. **Resoluções:** filtre por *Aprovadas*, *Pendentes* ou *Revisitar*, altere o status em 1 clique ou clique em **+ Nova Resolução**.
3. **Ideias:** filtre por impacto (*Alto*, *Médio*, *Baixo*) e converta qualquer ideia em **+ Virar Tarefa** ou **+ Salvar Nota**.
4. **Ações:** filtre por tipo (*Tarefas*, *Agenda*, *Notas*) e status, ou clique em **Aplicar Todas** para enviar todas as pendências ao cofre de uma vez.
5. **Transcrição & Tratamento:** busque por palavra-chave, filtre por falante, **renomeie falantes** (*"Participante 1" → "Carlos"*, atualizando transcrição, resoluções, ideias e ações juntos) e remova falas irrelevantes/ruído clicando na lixeira.
- **Reprocessar Alta Precisão:** no cabeçalho da reunião, clique em **Foco** (opcional, ex.: *"Destacar prazos e orçamento"*) + **Reprocessar Alta Precisão** para refazer a análise completa sobre o áudio integral.

### Estúdio & Painéis (`Estúdio & Painéis`)
- **Painéis Executivos:** descreva o painel desejado (ou anexe CSV/PDF, ou clique num preset) para gerar **KPIs, gráficos de barras, linhas, donut, tabelas e timelines** exportáveis em **PDF**.
- **Brainstorming:** gere quadros de ideias (com presets prontos para **Produtos Digitais & Receita Recorrente**), visualize em **Cards** ou na **Matriz Impacto × Esforço**, vote nas melhores ideias, peça para a IA expandir com novos ângulos e transforme ideias aprovadas em Tarefas.

### Agenda & Tarefas/Notas (`Agenda` e `Tarefas & Notas`)
- Crie, edite, filtre e conclua compromissos, tarefas (com prioridade e estimativa de tempo) e anotações.
- Marque qualquer item sensível como **`100% Local (local_only)`** para que ele nunca saia do seu PC nem seja enviado à nuvem da IA.

---

## 6. Roteiro Rápido de Demonstração (para Apresentar na Empresa)

No topo da aba **Reuniões**, existe o botão **`Carregar Demo`** (e **`Limpar Demo`**):
1. Clique em **`Carregar Demo`** — em 1 segundo, a AURA cria um cenário completo marcado com `[DEMO]`:
   - 1 reunião concluída: *`[DEMO] Brainstorming — Novos Produtos & Negócios Digitais`*
   - 1 painel visual: *`[DEMO] Radar de Novos Produtos Digitais 2026`*
   - 1 quadro de brainstorming: *`[DEMO] Portfólio de Negócios Digitais`*
2. **Apresente em 4 passos:**
   - **Sino de Lembretes → Testar Lembrete:** mostre o alerta discreto com sigilo na tela projetada.
   - **Reuniões:** percorra *Ata Executiva*, *Resoluções*, *Ideias* e *Ações* da reunião `[DEMO]`.
   - **Estúdio & Painéis:** mostre o Painel Radar (gráficos + tabela + timeline) e o Brainstorming em modo **Matriz Impacto × Esforço**.
   - **Uso Real:** clique em **`Limpar Demo`** (apaga somente os itens `[DEMO]`, sem tocar nos seus dados reais), deixe a lente em **`Brainstorming Produtos Digitais`** e clique em **Iniciar** para gravar a reunião real!

---

## 7. Solução Rápida de Problemas

| Situação | Como resolver |
|---|---|
| Celular não abre o QR Code (fica carregando) | Execute 1 vez **`Liberar Celular AURA.bat`** na Área de Trabalho (libera portas `3443`/`3001` no Firewall) e confirme que PC e celular estão no mesmo Wi-Fi. |
| Aviso de "Conexão não particular" no celular | Normal na 1ª vez (certificado local gerado no seu PC). Toque em **Avançado → Continuar para o site**. |
| Erro de cota/modelo na Gemini API | Vá em **`Ajustes & Sigilo → IA & Voz`**, clique em **Buscar modelos da conta**, selecione `gemini-3.5-flash-lite` (ou outro disponível), salve e clique em **Testar**. |
| Microfone não aparece no navegador | Em **Reuniões → Opções de microfone & sigilo**, clique em **Detectar mics** e aceite a permissão do navegador. No celular, use sempre o link **HTTPS (`:3443`)**. |
| Preciso levar meus dados para outro PC | Copie a pasta `data/` inteira (já criptografada) ou exporte o backup em **Ajustes & Sigilo**. |
