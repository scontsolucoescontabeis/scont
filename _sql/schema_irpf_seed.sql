-- =====================================================================
-- IRPF — Parte 3: seeds. Idempotente (ON CONFLICT DO NOTHING: nunca
-- sobrescreve o que o administrador já editou).
--
-- NENHUM valor legal está no código. O exercício 2027 nasce com prazos,
-- limites e lotes vazios, marcado "aguardando IN RFB". Os dois limiares de
-- alerta abaixo vêm do briefing do módulo (Lei nº 15.270/2025) e estão
-- sinalizados "confirmar_na_norma": o administrador os revisa/edita.
-- Preços, SLAs, política de cobrança, limites de desconto e retenção ficam
-- NULL = "aguardando definição da SCONT".
-- =====================================================================

-- Etapas do pipeline ---------------------------------------------------
INSERT INTO public.irpf_etapas (codigo, nome, responsavel_padrao, papeis_avanco) VALUES
    (1,  'Captação / Renovação',        'Atendimento',            ARRAY['atendimento']),
    (2,  'Proposta e contratação',      'Coordenador/Atendimento', ARRAY['atendimento']),
    (3,  'Coleta de documentos',        'Atendimento/Preparador', ARRAY['atendimento','preparador']),
    (4,  'Conferência de documentos',   'Preparador',             ARRAY['preparador']),
    (5,  'Elaboração',                  'Preparador',             ARRAY['preparador']),
    (6,  'Revisão técnica',             'Revisor',                ARRAY['revisor']),
    (7,  'Aprovação do cliente',        'Preparador',             ARRAY['preparador']),
    (8,  'Transmissão',                 'Preparador',             ARRAY['preparador']),
    (9,  'Entrega ao cliente',          'Preparador/Atendimento', ARRAY['preparador','atendimento']),
    (10, 'Concluído',                   'Sistema',                ARRAY[]::TEXT[])
ON CONFLICT (codigo) DO NOTHING;

-- Configuração ---------------------------------------------------------
INSERT INTO public.irpf_config (chave, valor, descricao, aguardando_definicao) VALUES
    ('complexidade_limites', '{"media":3,"alta":6}'::jsonb,
        'Pontuação mínima (soma dos pesos dos perfis marcados na triagem) para complexidade média/alta. Critério operacional interno, editável.', FALSE),
    ('politica_cobranca', NULL,
        'Política padrão de cobrança: antecipado, parcial (ex.: 50%+50%) ou na entrega. Decisão da SCONT.', TRUE),
    ('limites_desconto', '{"coordenador":null,"financeiro":null,"atendimento":null}'::jsonb,
        'Desconto máximo em % por papel. Papel com limite nulo NÃO concede desconto (só administrador). Decisão da SCONT.', TRUE),
    ('cadencia_lembretes', NULL,
        'Cadência dos lembretes de pendência ao cliente (dias entre lembretes / máximo). Decisão da SCONT.', TRUE),
    ('retencao_meses', NULL,
        'Prazo de retenção e expurgo de documentos e dados. Validar com o jurídico da SCONT.', TRUE),
    ('termo_lgpd_versao', '"2026-1"'::jsonb,
        'Versão vigente do termo de ciência LGPD exibido no primeiro acesso do cliente.', FALSE)
ON CONFLICT (chave) DO NOTHING;

-- Exercício 2027 (ano-calendário 2026): vazio, aguardando IN RFB -------
INSERT INTO public.irpf_exercicios
    (exercicio, ano_calendario, status, aguardando_in_rfb, referencia_normativa, limites_obrigatoriedade, limiares_alerta)
VALUES (2027, 2026, 'planejado', TRUE, NULL, '{}'::jsonb,
    jsonb_build_object(
        'irpfm_total_anual', jsonb_build_object(
            'descricao', 'Soma de todos os rendimentos do ano acima do limiar da tributação mínima (IRPFM)',
            'valor', 600000.00, 'fonte', 'Lei nº 15.270/2025', 'confirmar_na_norma', TRUE),
        'dividendos_pj_mensal', jsonb_build_object(
            'descricao', 'Lucros/dividendos de uma mesma PJ acima do limiar mensal sujeito a retenção na fonte',
            'valor', 50000.00, 'fonte', 'Lei nº 15.270/2025', 'confirmar_na_norma', TRUE),
        'faixa_reducao', jsonb_build_object(
            'descricao', 'Contribuinte enquadrado na faixa de redução do imposto (informado na triagem)',
            'valor', NULL, 'fonte', 'Lei nº 15.270/2025', 'aguardando_definicao', TRUE)))
ON CONFLICT (exercicio) DO NOTHING;

-- Perfis da triagem ----------------------------------------------------
INSERT INTO public.irpf_perfis (codigo, nome, peso) VALUES
    ('assalariado',          'Assalariado (CLT / servidor)', 1),
    ('autonomo_carne_leao',  'Autônomo / carnê-leão', 1),
    ('alugueis',             'Aluguéis recebidos ou pagos', 1),
    ('aplicacoes_financeiras','Aplicações financeiras', 1),
    ('renda_variavel',       'Renda variável / bolsa', 2),
    ('criptoativos',         'Criptoativos', 2),
    ('ganho_capital',        'Compra/venda de imóveis ou veículos (ganho de capital)', 2),
    ('previdencia_privada',  'Previdência privada', 1),
    ('despesas_medicas',     'Despesas médicas', 1),
    ('educacao',             'Educação', 1),
    ('dependentes',          'Dependentes', 1),
    ('pensao_alimenticia',   'Pensão alimentícia judicial', 1),
    ('atividade_rural',      'Atividade rural', 2),
    ('exterior',             'Bens/rendimentos no exterior', 2),
    ('doacoes_heranca',      'Doações e heranças', 1),
    ('emprestimos_dividas',  'Empréstimos e dívidas', 1),
    ('socio_empresa',        'Sócio de empresa (pró-labore, lucros e dividendos)', 1)
ON CONFLICT (codigo) DO NOTHING;

-- Checklist-modelo de documentos ----------------------------------------
INSERT INTO public.irpf_checklist_modelo (codigo, descricao, obrigatorio, perfil_codigo, orientacao_cliente, ordem) VALUES
    ('base_decl_anterior',  'Declaração do ano anterior (arquivo .DEC ou PDF)', TRUE, NULL,
        'Envie o arquivo da declaração que você entregou no ano passado. Se foi a SCONT que fez, não precisa enviar.', 10),
    ('base_recibo_anterior','Recibo de entrega da declaração do ano anterior', TRUE, NULL,
        'É o comprovante que a Receita emitiu quando a declaração foi enviada.', 11),
    ('base_informes',       'Informes de rendimentos (empresas, bancos, INSS)', TRUE, NULL,
        'Todos os informes que você recebeu de quem pagou você ou onde você tem dinheiro. Fotos nítidas ou PDF.', 12),
    ('base_dados_bancarios','Dados bancários para restituição ou débito automático', TRUE, NULL,
        'Banco, agência e conta (ou chave Pix) de onde sai ou para onde vai o valor.', 13),
    ('base_documento_id',   'Documento de identificação (RG ou CNH) e comprovante de endereço', TRUE, NULL,
        'Foto ou PDF legível, frente e verso.', 14),
    ('assalariado_holerite','Informe de rendimentos do empregador / último holerite do ano', TRUE, 'assalariado',
        'Pedimos ao RH se precisar; se você tiver o informe, envie.', 20),
    ('autonomo_livro',      'Livro-caixa / recibos (RPA) e comprovantes de carnê-leão', TRUE, 'autonomo_carne_leao',
        'Recibos emitidos e recebidos no ano e os pagamentos do carnê-leão (DARF).', 30),
    ('alugueis_contratos',  'Contratos de aluguel e comprovantes de recebimento/pagamento', TRUE, 'alugueis',
        'Contrato e os recibos ou extratos que mostram os valores mês a mês.', 40),
    ('aplicacoes_informes', 'Informes de rendimentos das corretoras e bancos (aplicações)', TRUE, 'aplicacoes_financeiras',
        'Disponíveis no app ou site do banco/corretora, geralmente em "Informe de rendimentos".', 50),
    ('bolsa_notas',         'Relatório anual e notas de corretagem (bolsa de valores)', TRUE, 'renda_variavel',
        'A corretora fornece o relatório anual de operações.', 60),
    ('cripto_extratos',     'Extratos de corretoras de criptoativos (todo o ano)', TRUE, 'criptoativos',
        'Extrato completo de cada plataforma, incluindo compras, vendas e transferências.', 70),
    ('capital_escrituras',  'Escrituras/contratos e comprovantes de compra ou venda de bens', TRUE, 'ganho_capital',
        'Documento de compra e de venda, com datas e valores, e comprovantes de pagamento.', 80),
    ('previdencia_informe', 'Informe de contribuições de previdência privada', TRUE, 'previdencia_privada',
        'A seguradora/entidade envia por e-mail ou disponibiliza no site.', 90),
    ('medicas_recibos',     'Recibos e notas de despesas médicas (com CPF/CNPJ do prestador)', TRUE, 'despesas_medicas',
        'Consultas, exames, planos de saúde, dentista, psicólogo. O documento precisa mostrar quem prestou o serviço.', 100),
    ('educacao_comprovantes','Comprovantes de mensalidades escolares (com CNPJ da instituição)', TRUE, 'educacao',
        'Informe da escola/faculdade ou boletos pagos.', 110),
    ('dependentes_docs',    'CPF e data de nascimento dos dependentes', TRUE, 'dependentes',
        'De cada dependente: CPF, nome completo e data de nascimento.', 120),
    ('pensao_sentenca',     'Sentença/acordo judicial e comprovantes de pensão alimentícia', TRUE, 'pensao_alimenticia',
        'Decisão judicial ou escritura e os comprovantes de pagamento.', 130),
    ('rural_livro',         'Livro-caixa, notas e documentos da atividade rural', TRUE, 'atividade_rural',
        'Notas fiscais de venda e de compra de insumos, e documentos da propriedade.', 140),
    ('exterior_extratos',   'Extratos e comprovantes de bens/rendimentos no exterior', TRUE, 'exterior',
        'Extratos bancários e de investimentos, com saldo em 31/12 e rendimentos do ano.', 150),
    ('doacao_docs',         'Termos de doação/herança, formal de partilha ou comprovantes', TRUE, 'doacoes_heranca',
        'Documentos que mostrem o valor e a data do bem recebido ou doado.', 160),
    ('dividas_contratos',   'Contratos e saldos de empréstimos e financiamentos em 31/12', TRUE, 'emprestimos_dividas',
        'Extrato de saldo devedor do banco ou do credor.', 170),
    ('socio_pro_labore',    'Informe de pró-labore e de lucros/dividendos recebidos', TRUE, 'socio_empresa',
        'A contabilidade da empresa emite. Se for cliente SCONT, nós providenciamos.', 180)
ON CONFLICT (codigo) DO NOTHING;

-- Checklist técnico de revisão -----------------------------------------
INSERT INTO public.irpf_revisao_modelo (codigo, descricao, ordem) VALUES
    ('rev_prepreenchida',  'Declaração pré-preenchida conferida contra os informes de rendimentos', 10),
    ('rev_dependentes',    'Rendimentos dos dependentes incluídos', 20),
    ('rev_bens_saldo',     'Bens e direitos conciliados com o ano anterior (saldo inicial = saldo final anterior)', 30),
    ('rev_patrimonio',     'Variação patrimonial compatível com os rendimentos', 40),
    ('rev_medicas',        'Despesas médicas com CPF/CNPJ do prestador', 50),
    ('rev_carne_ganho',    'Carnê-leão e ganho de capital importados', 60),
    ('rev_pensao',         'Pensão alimentícia conferida', 70),
    ('rev_modelo',         'Modelo mais vantajoso (completa × simplificada) definido', 80),
    ('rev_bancarios',      'Dados bancários conferidos', 90),
    ('rev_lei_15270',      'Alertas da Lei nº 15.270/2025 tratados', 100)
ON CONFLICT (codigo) DO NOTHING;

-- Tabela de honorários (valores aguardando definição da SCONT) ---------
INSERT INTO public.irpf_honorarios_tabela (exercicio_id, codigo, descricao, tipo, complexidade, valor) VALUES
    (NULL, 'base_baixa',  'Declaração — complexidade baixa',  'base', 'baixa', NULL),
    (NULL, 'base_media',  'Declaração — complexidade média',  'base', 'media', NULL),
    (NULL, 'base_alta',   'Declaração — complexidade alta',   'base', 'alta',  NULL),
    (NULL, 'add_ganho_capital',   'Adicional: ganho de capital',            'adicional', NULL, NULL),
    (NULL, 'add_carne_leao',      'Adicional: carnê-leão',                  'adicional', NULL, NULL),
    (NULL, 'add_renda_variavel',  'Adicional: renda variável',              'adicional', NULL, NULL),
    (NULL, 'add_atividade_rural', 'Adicional: atividade rural',             'adicional', NULL, NULL),
    (NULL, 'add_exterior',        'Adicional: bens no exterior',            'adicional', NULL, NULL),
    (NULL, 'add_dependente',      'Adicional: dependente adicional',        'adicional', NULL, NULL),
    (NULL, 'add_espolio',         'Adicional: espólio',                     'adicional', NULL, NULL),
    (NULL, 'add_retificadora',    'Adicional: retificadora',                'adicional', NULL, NULL),
    (NULL, 'add_urgencia',        'Adicional: urgência',                    'adicional', NULL, NULL)
ON CONFLICT DO NOTHING;
