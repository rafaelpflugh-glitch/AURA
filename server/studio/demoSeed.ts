import crypto from 'node:crypto';
import type { VaultDatabase } from '../db/vaultDb.js';
import type {
  BrainstormIdea,
  DashboardWidget,
  MeetingRecord,
  ProfileId,
} from '../types.js';

export const DEMO_PREFIX = '[DEMO]';

export interface DemoLoadResult {
  alreadyLoaded: boolean;
  meetingId: string;
  dashboardId: string;
  brainstormId: string;
}

export function loadDigitalProductsDemo(
  vault: VaultDatabase,
  profileId: ProfileId
): DemoLoadResult {
  const existingMeeting = vault
    .listMeetings({ profileId })
    .find((m) => m.title.startsWith(DEMO_PREFIX));
  const existingDashboard = vault
    .listDashboards({ profileId })
    .find((d) => d.title.startsWith(DEMO_PREFIX));
  const existingBrainstorm = vault
    .listBrainstorms({ profileId })
    .find((b) => b.title.startsWith(DEMO_PREFIX));

  if (existingMeeting && existingDashboard && existingBrainstorm) {
    return {
      alreadyLoaded: true,
      meetingId: existingMeeting.id,
      dashboardId: existingDashboard.id,
      brainstormId: existingBrainstorm.id,
    };
  }

  const now = Date.now();
  const mtg =
    existingMeeting ??
    vault.createMeeting({
      profileId,
      title: `${DEMO_PREFIX} Brainstorming — Novos Produtos & Negócios Digitais`,
      audioSource: 'room_mic',
      confidentiality: 'normal',
      meetingLens: 'brainstorm_products',
    });

  if (!existingMeeting) {
    const transcript = [
      {
        id: `seg_${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date(now - 35 * 60_000).toISOString(),
        speaker: 'Diretoria',
        text: 'Nosso objetivo hoje é mapear 2 ou 3 frentes de produtos digitais para monetizar nossa base atual já no próximo trimestre, sem inflar a operação.',
      },
      {
        id: `seg_${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date(now - 30 * 60_000).toISOString(),
        speaker: 'Produto',
        text: 'Os clientes perdem muito tempo consolidando planilhas e prazos manualmente. Um Portal Self-Service B2B ou um Copiloto de Diagnóstico Automático resolve uma dor semanal clara.',
      },
      {
        id: `seg_${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date(now - 24 * 60_000).toISOString(),
        speaker: 'Comercial',
        text: 'Concordo. Se tivermos um Diagnóstico Digital Pago como porta de entrada e depois assinatura recorrente (SaaS) por equipe, conseguimos vender piloto em 15 dias para 10 clientes da carteira.',
      },
      {
        id: `seg_${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date(now - 18 * 60_000).toISOString(),
        speaker: 'Tecnologia',
        text: 'Também dá para expor nossa engine via API para parceiros integradores e empacotar uma versão White-Label para consultorias, mas para validar em 30 dias o melhor MVP é o Diagnóstico + Painel Recorrente.',
      },
      {
        id: `seg_${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date(now - 10 * 60_000).toISOString(),
        speaker: 'Diretoria',
        text: 'Fechado: aprovamos validar o MVP do Portal/Diagnóstico B2B em 30 dias com teto inicial de R$ 25 mil e meta de 5 clientes pagantes no piloto.',
      },
    ];

    const resolutions = [
      {
        id: `res_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Priorizar MVP de Diagnóstico Digital + Assinatura Recorrente B2B',
        rationale:
          'Menor tempo até receita (time-to-revenue em 30 dias) reaproveitando dados e carteira ativa da empresa.',
        owner: 'Produto',
        deadline: '30 dias',
        status: 'approved' as const,
      },
      {
        id: `res_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Meta de 5 clientes pagantes no programa piloto antes da escala',
        rationale: 'Validar disposição a pagar (ticket mensal B2B) antes de investir em automações pesadas.',
        owner: 'Comercial',
        deadline: '45 dias',
        status: 'approved' as const,
      },
      {
        id: `res_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Definir política de sigilo e arquitetura multi-tenant desde o dia 1',
        rationale: 'Clientes corporativos exigem isolamento de dados e trilha de auditoria para aprovar contratação.',
        owner: 'Tecnologia',
        deadline: '15 dias',
        status: 'pending' as const,
      },
      {
        id: `res_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Avaliar modelo API/White-Label para parceiros na Fase 2',
        rationale: 'Canal de escala B2B2B após comprovação de retenção do produto principal.',
        owner: 'Diretoria',
        deadline: '90 dias',
        status: 'revisit' as const,
      },
    ];

    const ideas = [
      {
        id: `idea_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Diagnóstico Digital Automatizado (Porta de Entrada)',
        description:
          'Produto enxuto onde o cliente envia arquivos/métricas e recebe em minutos um raio-x executivo com plano de ação e ROI estimado.',
        author: 'Comercial',
        impact: 'high' as const,
      },
      {
        id: `idea_${crypto.randomUUID().slice(0, 8)}`,
        title: 'SaaS Recorrente de Painéis & Acompanhamento',
        description:
          'Assinatura mensal por empresa com indicadores ao vivo, alertas de gargalo e geração automática de relatórios para diretoria.',
        author: 'Produto',
        impact: 'high' as const,
      },
      {
        id: `idea_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Portal Self-Service B2B para Clientes Ativos',
        description:
          'Central digital para onboarding, solicitações e acompanhamento de entregas sem depender de trocas manuais de e-mail.',
        author: 'Produto',
        impact: 'high' as const,
      },
      {
        id: `idea_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Copiloto Especializado White-Label para Consultorias',
        description:
          'Licenciamento da plataforma com marca própria para escritórios e consultorias parceiras revenderem aos seus clientes.',
        author: 'Tecnologia',
        impact: 'medium' as const,
      },
      {
        id: `idea_${crypto.randomUUID().slice(0, 8)}`,
        title: 'API de Integração & Webhooks para Parceiros (B2B2B)',
        description:
          'Cobrança por volume de uso/requisições conectando ERPs e CRMs diretamente à camada de inteligência digital.',
        author: 'Tecnologia',
        impact: 'medium' as const,
      },
      {
        id: `idea_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Plano Freemium com Benchmarks Setoriais Trimestrais',
        description:
          'Captura orgânica de leads oferecendo comparativo anônimo de mercado e conversão para o plano Pro.',
        author: 'Diretoria',
        impact: 'low' as const,
      },
    ];

    const topics = [
      {
        id: `top_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Dores do Cliente & Oportunidades Digitais',
        summary: 'Mapeamento dos gargalos recorrentes que clientes enfrentam entre reuniões, planilhas e tomada de decisão.',
        keyPoints: ['Perda de horas consolidando dados', 'Falta de visibilidade em tempo real', 'Demanda por relatórios prontos'],
      },
      {
        id: `top_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Modelos de Monetização & Recorrência',
        summary: 'Comparação entre diagnóstico pago de entrada, assinatura SaaS B2B e licenciamento para parceiros.',
        keyPoints: ['Diagnóstico reduz fricção de entrada', 'Assinatura gera receita previsível (MRR)', 'White-label amplia distribuição'],
      },
      {
        id: `top_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Escopo de MVP em 30 Dias',
        summary: 'Recorte mínimo viável aproveitando arquitetura existente para validar com 5 empresas piloto.',
        keyPoints: ['Orçamento teto inicial de R$ 25 mil', 'Lançamento enxuto sem integrações complexas na V1'],
      },
      {
        id: `top_${crypto.randomUUID().slice(0, 8)}`,
        title: 'Segurança, Sigilo & Governança',
        summary: 'Requisitos corporativos necessários para aprovação em áreas de TI e Compliance dos clientes.',
        keyPoints: ['Isolamento por workspace', 'Redação de dados sensíveis', 'Auditoria de uso de IA'],
      },
    ];

    const risks = [
      {
        id: `risk_${crypto.randomUUID().slice(0, 8)}`,
        description: 'Escopo do MVP crescer demais antes da primeira venda piloto',
        severity: 'high' as const,
        mitigation: 'Travar V1 no Diagnóstico + Painel Essencial com entrega fechada em 30 dias.',
      },
      {
        id: `risk_${crypto.randomUUID().slice(0, 8)}`,
        description: 'Resistência de clientes corporativos quanto à privacidade dos dados em nuvem',
        severity: 'medium' as const,
        mitigation: 'Demonstrar criptografia AES-256, modo Local-Only e mascaramento automático de PII.',
      },
      {
        id: `risk_${crypto.randomUUID().slice(0, 8)}`,
        description: 'Precificação abaixo do valor entregue dificultando margem de suporte',
        severity: 'low' as const,
        mitigation: 'Testar duas faixas de ticket com os 10 primeiros leads convidados.',
      },
    ];

    const detectedActions = [
      {
        id: `act_${crypto.randomUUID().slice(0, 8)}`,
        type: 'task' as const,
        title: 'Listar 10 clientes potenciais para entrevista de validação e piloto pago',
        details: 'Selecionar contas da base com maior aderência ao Diagnóstico Digital B2B.',
        dueAt: new Date(now + 4 * 86_400_000).toISOString(),
        applied: false,
        owner: 'Comercial',
        priority: 'high' as const,
      },
      {
        id: `act_${crypto.randomUUID().slice(0, 8)}`,
        type: 'task' as const,
        title: 'Fechar protótipo navegável e matriz de escopo do MVP (30 dias)',
        details: 'Detalhar telas principais, fluxo de onboarding e métricas de sucesso do piloto.',
        dueAt: new Date(now + 7 * 86_400_000).toISOString(),
        applied: false,
        owner: 'Produto',
        priority: 'high' as const,
      },
      {
        id: `act_${crypto.randomUUID().slice(0, 8)}`,
        type: 'event' as const,
        title: 'Review de Arquitetura & Segurança Multi-Tenant do Novo Produto',
        details: 'Alinhar critérios de criptografia, controle de acesso e custo unitário de IA por cliente.',
        dueAt: new Date(now + 5 * 86_400_000).toISOString(),
        applied: false,
        owner: 'Tecnologia',
        priority: 'medium' as const,
      },
      {
        id: `act_${crypto.randomUUID().slice(0, 8)}`,
        type: 'note' as const,
        title: 'Tese de Precificação Inicial — Diagnóstico + SaaS Recorrente',
        details: 'Modelo em 2 degraus: Diagnóstico de entrada (setup/validação) + mensalidade recorrente por equipe.',
        dueAt: null,
        applied: false,
        owner: 'Diretoria',
        priority: 'medium' as const,
      },
    ];

    const executiveSummary = [
      '## Resumo Executivo',
      'Sessão de alinhamento estratégico dedicada a identificar novos produtos digitais e modelos de negócio recorrentes alavancando os ativos atuais da empresa. Houve consenso pela adoção de uma estratégia em ondas: entrar rápido com um **Diagnóstico Digital Automatizado** como porta de entrada comercial e converter clientes para uma **Assinatura SaaS B2B de Painéis & Acompanhamento**.',
      '',
      '## Pautas Discutidas',
      '- **Dores mapeadas:** excesso de trabalho manual em consolidação de dados, falta de visibilidade executiva e lentidão na entrega de análises.',
      '- **Monetização:** combinação de produto de entrada de baixo atrito + receita mensal previsível (MRR), deixando White-Label/API para a Fase 2.',
      '- **MVP em 30 dias:** escopo enxuto com teto inicial de R$ 25 mil e validação com 5 clientes pagantes.',
      '',
      '## Resoluções e Decisões',
      '1. Priorizar o MVP **Diagnóstico Digital + Painel Recorrente B2B** (Resp.: Produto · 30 dias).',
      '2. Validar adesão comercial com meta de **5 clientes pagantes** no piloto (Resp.: Comercial · 45 dias).',
      '3. Garantir requisitos corporativos de **sigilo, redação de dados e auditoria** desde a V1 (Resp.: Tecnologia · 15 dias).',
      '',
      '## Próximos Passos',
      '- Selecionar 10 clientes para entrevista e convite ao piloto (Comercial).',
      '- Fechar escopo fechado do MVP de 30 dias (Produto).',
      '- Realizar revisão de arquitetura segura e custos unitários (Tecnologia).',
    ].join('\n');

    vault.updateMeeting(mtg.id, {
      status: 'completed',
      endedAt: new Date(now).toISOString(),
      transcript,
      suggestions: [
        {
          id: `sug_${crypto.randomUUID().slice(0, 8)}`,
          createdAt: new Date(now - 22 * 60_000).toISOString(),
          category: 'insight',
          text: 'Combinar um Diagnóstico pago de rápida entrega com conversão para assinatura mensal reduz o ciclo de venda B2B.',
        },
        {
          id: `sug_${crypto.randomUUID().slice(0, 8)}`,
          createdAt: new Date(now - 14 * 60_000).toISOString(),
          category: 'question',
          text: 'Qual métrica define sucesso do piloto de 30 dias: horas economizadas pelo cliente ou taxa de conversão para o plano recorrente?',
        },
        {
          id: `sug_${crypto.randomUUID().slice(0, 8)}`,
          createdAt: new Date(now - 11 * 60_000).toISOString(),
          category: 'alert',
          text: 'Evitar incluir API pública e White-Label no MVP de 30 dias para não atrasar a primeira validação paga.',
        },
      ],
      detectedActions,
      executiveSummary,
      decisions: resolutions.map((r) => `${r.title} (Resp.: ${r.owner})`),
      postData: {
        meetingLens: 'brainstorm_products',
        participants: ['Diretoria', 'Produto', 'Comercial', 'Tecnologia'],
        topics,
        resolutions,
        ideas,
        risks,
        cleanedTranscriptCount: transcript.length,
        lastProcessedAt: new Date(now).toISOString(),
        processingMode: 'manual_treated',
      },
    });
  }

  const dashWidgets: DashboardWidget[] = [
    {
      id: `w_${crypto.randomUUID().slice(0, 8)}`,
      type: 'kpi',
      title: 'Ideias Mapeadas no Funil',
      value: '6 Oportunidades',
      delta: '3 de alto impacto imediato',
      tone: 'cyan',
    },
    {
      id: `w_${crypto.randomUUID().slice(0, 8)}`,
      type: 'kpi',
      title: 'Prazo Alvo do 1º MVP',
      value: '30 Dias',
      delta: 'Meta: 5 clientes piloto pagantes',
      tone: 'emerald',
    },
    {
      id: `w_${crypto.randomUUID().slice(0, 8)}`,
      type: 'kpi',
      title: 'Teto Inicial de Validação',
      value: 'R$ 25 mil',
      delta: 'Baixo risco antes da escala',
      tone: 'amber',
    },
    {
      id: `w_${crypto.randomUUID().slice(0, 8)}`,
      type: 'bar',
      title: 'Score de Atratividade por Produto Digital (0-100)',
      items: [
        { label: 'Diagnóstico Digital Pago', value: 92, unit: 'pts' },
        { label: 'SaaS Painéis B2B', value: 88, unit: 'pts' },
        { label: 'Portal Self-Service', value: 81, unit: 'pts' },
        { label: 'White-Label Consultorias', value: 74, unit: 'pts' },
        { label: 'API Parceiros (B2B2B)', value: 66, unit: 'pts' },
      ],
    },
    {
      id: `w_${crypto.randomUUID().slice(0, 8)}`,
      type: 'donut',
      title: 'Mix de Potencial de Receita Projetado (%)',
      items: [
        { label: 'Assinatura SaaS (MRR)', value: 45 },
        { label: 'Diagnóstico / Setup', value: 25 },
        { label: 'Licença White-Label', value: 20 },
        { label: 'Consumo API', value: 10 },
      ],
    },
    {
      id: `w_${crypto.randomUUID().slice(0, 8)}`,
      type: 'table',
      title: 'Comparativo Executivo de Novos Produtos Digitais',
      columns: ['Iniciativa Digital', 'Modelo de Receita', 'Prazo MVP', 'Esforço', 'Prioridade'],
      rows: [
        ['Diagnóstico Digital Automatizado', 'Setup / Pacote por Análise', '15–30 dias', 'Baixo', 'Onda 1 (Agora)'],
        ['SaaS de Painéis & Alertas B2B', 'Assinatura Mensal (MRR)', '30–45 dias', 'Médio', 'Onda 1 (Agora)'],
        ['Portal Self-Service Clientes', 'Incluso / Retenção + Upsell', '45 dias', 'Médio', 'Onda 2'],
        ['Copiloto White-Label Parceiros', 'Licença B2B2B + RevShare', '75 dias', 'Alto', 'Onda 2'],
        ['API de Integração Corporativa', 'Uso / Tier Mensal', '90 dias', 'Alto', 'Onda 3'],
      ],
    },
    {
      id: `w_${crypto.randomUUID().slice(0, 8)}`,
      type: 'timeline',
      title: 'Roadmap de Validação em 90 Dias',
      items: [
        { date: 'Semana 1', title: 'Entrevistas com 10 clientes da base & protótipo', status: 'active' },
        { date: 'Dia 30', title: 'Entrega da V1 do Diagnóstico + Painel B2B', status: 'planned' },
        { date: 'Dia 45', title: 'Fechamento de 5 empresas no piloto pago', status: 'planned' },
        { date: 'Dia 90', title: 'Decisão Go/No-Go para White-Label e API', status: 'planned' },
      ],
    },
  ];

  const dash =
    existingDashboard ??
    vault.createDashboard({
      profileId,
      title: `${DEMO_PREFIX} Radar de Novos Produtos Digitais 2026`,
      subtitle: 'Comparativo de atratividade, modelos de monetização e roadmap de validação em 90 dias',
      summary:
        'Síntese executiva gerada para apoiar a decisão sobre onde investir primeiro: rápida entrada com Diagnóstico Digital Pago convertendo para assinatura SaaS B2B.',
      widgets: dashWidgets,
      confidentiality: 'normal',
    });

  const brainstormIdeas: BrainstormIdea[] = [
    {
      id: `bi_${crypto.randomUUID().slice(0, 8)}`,
      title: 'Diagnóstico Digital Pago em 1 Clique',
      description:
        'Cliente envia seus dados/arquivos e recebe análise automatizada com gargalos, benchmarks e plano de ação.',
      category: 'Aquisição & Caixa Rápido',
      impact: 'high',
      effort: 'low',
      pros: ['Venda fácil em 1 reunião', 'Payback rápido', 'Gera urgência para o SaaS'],
      cons: ['Receita pontual se não houver gancho de recorrência'],
      status: 'approved',
      votes: 5,
    },
    {
      id: `bi_${crypto.randomUUID().slice(0, 8)}`,
      title: 'SaaS Executivo de Painéis & Acompanhamento',
      description:
        'Assinatura mensal com painéis vivos, metas, alertas semanais e histórico criptografado para equipes.',
      category: 'Receita Recorrente (MRR)',
      impact: 'high',
      effort: 'medium',
      pros: ['Receita previsível e escalável', 'Alto custo de troca após adoção'],
      cons: ['Exige onboarding bem guiado nas primeiras 2 semanas'],
      status: 'approved',
      votes: 4,
    },
    {
      id: `bi_${crypto.randomUUID().slice(0, 8)}`,
      title: 'Portal Self-Service para Carteira Atual',
      description:
        'Ambiente único para clientes acompanharem entregas, atas e indicadores sem depender de e-mail.',
      category: 'Retenção & Upsell',
      impact: 'high',
      effort: 'low',
      pros: ['Reduz custo operacional da equipe', 'Eleva percepção de valor da marca'],
      cons: ['Impacto indireto em receita nova'],
      status: 'shortlisted',
      votes: 3,
    },
    {
      id: `bi_${crypto.randomUUID().slice(0, 8)}`,
      title: 'Plataforma White-Label para Consultorias',
      description:
        'Licenciar nossa tecnologia com a marca de consultorias parceiras para multiplicar canais de venda.',
      category: 'Parcerias B2B2B',
      impact: 'high',
      effort: 'high',
      pros: ['Escala comercial alavancada por parceiros', 'Contratos anuais maiores'],
      cons: ['Maior complexidade de suporte, SLA e personalização'],
      status: 'idea',
      votes: 2,
    },
    {
      id: `bi_${crypto.randomUUID().slice(0, 8)}`,
      title: 'API de Inteligência & Automação Corporativa',
      description:
        'Conectar sistemas legados (ERP/CRM) via API cobrando por volume processado.',
      category: 'Infraestrutura / Plataforma',
      impact: 'medium',
      effort: 'high',
      pros: ['Aderência forte em médias e grandes empresas'],
      cons: ['Ciclo de venda técnico mais longo (TI/Segurança)'],
      status: 'idea',
      votes: 1,
    },
    {
      id: `bi_${crypto.randomUUID().slice(0, 8)}`,
      title: 'Micro-Assinatura de Relatórios Setoriais com IA',
      description:
        'Boletim mensal automatizado com tendências e comparativos do setor usando pesquisa assistida.',
      category: 'Conteúdo & Dados',
      impact: 'medium',
      effort: 'low',
      pros: ['Baixo esforço técnico para lançar', 'Excelente canal de autoridade'],
      cons: ['Ticket médio menor'],
      status: 'shortlisted',
      votes: 2,
    },
  ];

  const board =
    existingBrainstorm ??
    vault.createBrainstorm({
      profileId,
      title: `${DEMO_PREFIX} Portfólio de Negócios Digitais`,
      goal: 'Priorizar iniciativas na matriz Impacto x Esforço para lançar o primeiro produto digital em 30 dias.',
      summary:
        'As apostas vencedoras para a Onda 1 combinam baixo esforço técnico (Diagnóstico Digital + Portal) com construção de receita recorrente (SaaS B2B).',
      ideas: brainstormIdeas,
      confidentiality: 'normal',
    });

  return {
    alreadyLoaded: false,
    meetingId: mtg.id,
    dashboardId: dash.id,
    brainstormId: board.id,
  };
}

export function clearDigitalProductsDemo(
  vault: VaultDatabase,
  profileId: ProfileId
): { deletedMeetings: number; deletedDashboards: number; deletedBrainstorms: number } {
  let deletedMeetings = 0;
  let deletedDashboards = 0;
  let deletedBrainstorms = 0;

  for (const m of vault.listMeetings({ profileId })) {
    if (m.title.startsWith(DEMO_PREFIX) && vault.deleteMeeting(m.id)) {
      deletedMeetings++;
    }
  }
  for (const d of vault.listDashboards({ profileId })) {
    if (d.title.startsWith(DEMO_PREFIX) && vault.deleteDashboard(d.id)) {
      deletedDashboards++;
    }
  }
  for (const b of vault.listBrainstorms({ profileId })) {
    if (b.title.startsWith(DEMO_PREFIX) && vault.deleteBrainstorm(b.id)) {
      deletedBrainstorms++;
    }
  }

  return { deletedMeetings, deletedDashboards, deletedBrainstorms };
}
