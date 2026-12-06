# AURA — Assistente Executiva, Secretária & Copiloto de Reuniões

**AURA** é uma assistente pessoal e profissional inteligente construída como **PWA (PC & Celular)**, com cofre local criptografado, proteção ativa de dados sensíveis, organização autônoma de agenda/tarefas e copiloto de reuniões ao vivo por voz — sem depender de aplicativos de terceiros como WhatsApp ou Telegram.

---

## Principais Recursos

### 1. Segurança, Criptografia & Confidencialidade
- **Cofre Criptografado (`AES-256-GCM`)**: banco SQLite em WASM (`sql.js`) salvo de forma atômica em `data/aura.vault.enc`, com chave derivada via `scrypt` da sua Senha Mestra e subchaves (`hkdfSync`) para banco, gravações de áudio (`data/audio/<id>.enc`) e segredos (chaves de API / OAuth).
- **Escudo de Privacidade (`PrivacyShield`)**: redação reversível automática de **CPF, CNPJ, e-mails, telefones, cartões, chaves de API** e **termos confidenciais personalizados** antes do envio de contexto à IA, restaurando os valores originais localmente na resposta.
- **Isolamento `local_only`**: notas, tarefas, compromissos, memórias e reuniões marcados como `100% Local` nunca são enviados para a nuvem nem expostos às ferramentas da IA.
- **Bloqueio Automático & Auditoria**: trava automaticamente após inatividade (`HTTP 423`) e registra todas as chamadas externas no Log de Auditoria.

### 2. Inteligência Executiva (`@google/genai`)
- **Dois Contextos Isolados**: alterne instantaneamente entre **Trabalho** (`work`, sigilo padrão `restricted`) e **Pessoal** (`personal`, sigilo padrão `normal`).
- **Execução Autônoma de Ferramentas**: cria e atualiza compromissos verificando conflitos de horário, encontra janelas livres (`findFreeSlots`), organiza o dia com blocos de foco (`Organizar meu dia com IA`), gerencia tarefas, anotações e memória de longo prazo.
- **Modelos Configuráveis**: `gemini-2.5-flash` para agilidade no dia a dia ou `gemini-2.5-pro` para raciocínio estratégico.

### 3. Voz ao Vivo ("Chamar AURA") & Cockpit de Reuniões
- **Orbe de Voz Global (`Alt+A`)**: conversa bidirecional em tempo real via **Gemini Live API** (`16 kHz` entrada / `24 kHz` saída com interrupção natural) e execução de ferramentas por comando de voz.
- **3 Modos de Captação em Reuniões**:
  - **Celular / Mic**: captação focada com supressão de ruído.
  - **Mic da Sala**: captação otimizada para múltiplas vozes presenciais ao redor da mesa.
  - **PC + Mic**: mistura áudio do sistema/chamada (`getDisplayMedia`) com o microfone selecionado.
- **Seletor de Hardware + Teste ao Vivo**: lista microfones conectados (celular, headset Bluetooth, speakerphone USB de sala), com detecção automática e medidor de nível em tempo real.
- **Copiloto Silencioso + Voz sob Demanda**: transcreve trechos periodicamente, gera sugestões estratégicas (*Pergunta*, *Insight*, *Alerta*, *Resposta Sugerida*), extrai ações aplicáveis com 1 clique e permite ligar **"Participar com Voz (AURA Live)"** ou gerar a **Ata Executiva** ao encerrar.

### 4. Conector Google Opcional (Desativado por Padrão)
- Permissões granulares por perfil para leitura/escrita no **Google Calendar** e leitura/rascunho no **Gmail** (nunca envia e-mails automaticamente).

---

## Como Executar

### Pré-requisitos
- Node.js 20+
- Chave da **Gemini API** ([Google AI Studio](https://aistudio.google.com/apikey)) — configurada de forma criptografada dentro do próprio app.

### Instalação & Desenvolvimento (PC)
```powershell
npm install
npm run dev
```
Acesse `http://localhost:5173`.

### Build de Produção
```powershell
npm run build
npm start
```

### Usar no Celular (PWA via HTTPS na rede local)
Navegadores exigem HTTPS para liberar o microfone fora de `localhost`:
```powershell
npm run gen-cert
$env:USE_HTTPS="true"; npm run build; npm start
```
Abra o endereço `https://<IP-DO-SEU-PC>:3443` no celular e toque em **Adicionar à Tela Inicial**.

### Testes Automatizados
```powershell
npm test
```

---

## Estrutura do Projeto
- `server/` — Backend Express, WebSocket Relay (`/ws/live`), cofre `sql.js` criptografado, `PrivacyShield`, orquestrador de agente, copiloto de reuniões e conector Google.
- `src/` — Frontend React 19 + Vite + Tailwind CSS v4 (PWA) e motor Web Audio (`src/lib/audio.ts`).
- `scripts/generate-cert.mjs` — Gerador de certificado HTTPS local para uso em rede Wi-Fi/Tailscale no celular.
