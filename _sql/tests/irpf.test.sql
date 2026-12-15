-- =====================================================================
-- Testes do módulo IRPF (RLS por papel, isolamento de clientes, gates,
-- auditoria). Rodar com _sql/tests/local/run_irpf.sh. Tudo em BEGIN/ROLLBACK.
-- Qualquer falha = exceção "FALHA <nome>" (SQLSTATE XX999).
-- =====================================================================
BEGIN;

-- Helpers de teste ------------------------------------------------------
CREATE TABLE public.t_u (k TEXT PRIMARY KEY, id UUID NOT NULL DEFAULT gen_random_uuid());
CREATE FUNCTION public.t_id(p_k TEXT) RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT id FROM public.t_u WHERE k = p_k $$;
CREATE FUNCTION public.t_login(p_k TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claims',
        json_build_object('sub', public.t_id(p_k), 'email', p_k || '@scont.test')::TEXT, TRUE);
    EXECUTE 'SET LOCAL ROLE authenticated';
END $$;
CREATE FUNCTION public.t_super() RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; PERFORM set_config('request.jwt.claims', '', TRUE); END $$;
CREATE FUNCTION public.t_cnt(p_sql TEXT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE n INT; BEGIN EXECUTE 'SELECT count(*) FROM (' || p_sql || ') q' INTO n; RETURN n; END $$;
CREATE FUNCTION public.t_rows(p_sql TEXT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE n INT; BEGIN EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$;
CREATE FUNCTION public.t_ok(p_cond BOOLEAN, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'FALHA %', p_label USING ERRCODE = 'XX999'; END IF; END $$;
CREATE FUNCTION public.t_erro(p_sql TEXT, p_state TEXT, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE p_sql;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = p_state THEN RETURN; END IF;
        RAISE EXCEPTION 'FALHA %: esperava SQLSTATE % e veio % (%)', p_label, p_state, SQLSTATE, SQLERRM USING ERRCODE = 'XX999';
    END;
    RAISE EXCEPTION 'FALHA %: esperava erro % mas a operação passou', p_label, p_state USING ERRCODE = 'XX999';
END $$;
-- coloca processo numa etapa sem passar pelos gates (fixture; sessão privilegiada)
CREATE FUNCTION public.t_forcar_etapa(p_proc UUID, p_etapa INT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    EXECUTE 'RESET ROLE';
    PERFORM set_config('irpf.via_rpc', '1', TRUE);
    UPDATE public.irpf_processos SET etapa_atual = p_etapa WHERE id = p_proc;
    PERFORM set_config('irpf.via_rpc', '', TRUE);
END $$;

-- Fixtures --------------------------------------------------------------
-- a0 admin | c0 coordenador | p1,p2 preparadores | r1 revisor | t0 atendimento | f0 financeiro
-- m0 = membro preparador SEM a ferramenta | s0 = autenticado sem nada | ca/cb = clientes
DO $$
DECLARE k TEXT; v_fid UUID; v_sol UUID;
BEGIN
    FOREACH k IN ARRAY ARRAY['a0','c0','p1','p2','r1','t0','f0','m0','s0','ca','cb'] LOOP
        INSERT INTO public.t_u (k) VALUES (k);
        INSERT INTO auth.users (id, email) VALUES (public.t_id(k), k || '@scont.test');
    END LOOP;
    UPDATE public.usuarios SET is_admin = TRUE WHERE id = public.t_id('a0');

    INSERT INTO public.irpf_membros (user_id, papel) VALUES
        (public.t_id('c0'),'coordenador'), (public.t_id('p1'),'preparador'), (public.t_id('p2'),'preparador'),
        (public.t_id('r1'),'revisor'), (public.t_id('t0'),'atendimento'), (public.t_id('f0'),'financeiro'),
        (public.t_id('m0'),'preparador');

    -- ferramenta liberada (solicitação aprovada + usuario_ferramentas) para todos, exceto m0, s0 e clientes
    SELECT id INTO v_fid FROM public.ferramentas WHERE url_base = './Projeto IR/index.html';
    PERFORM public.t_ok(v_fid IS NOT NULL, 'seed_ferramenta_irpf');
    FOREACH k IN ARRAY ARRAY['c0','p1','p2','r1','t0','f0','m0'] LOOP
        INSERT INTO public.solicitacoes_acesso (nome, email, status) VALUES (k, k || '@scont.test', 'aprovado')
            RETURNING id INTO v_sol;
        IF k <> 'm0' THEN INSERT INTO public.usuario_ferramentas (usuario_id, ferramenta_id) VALUES (v_sol, v_fid); END IF;
    END LOOP;

    -- contribuintes (CPFs válidos) e vínculo de login dos clientes
    INSERT INTO public.irpf_contribuintes (nome, cpf, user_id) VALUES
        ('Cliente A', '52998224725', public.t_id('ca')),
        ('Cliente B', '11144477735', public.t_id('cb'));
END $$;

-- 1. CPF e seed ---------------------------------------------------------
DO $$
BEGIN
    PERFORM public.t_ok(public.irpf_cpf_valido('52998224725'), 'cpf_valido');
    PERFORM public.t_ok(NOT public.irpf_cpf_valido('52998224726'), 'cpf_digito_errado');
    PERFORM public.t_ok(NOT public.irpf_cpf_valido('11111111111'), 'cpf_repetido');
    PERFORM public.t_erro($q$INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('X','12345678900')$q$, '23514', 'cpf_invalido_rejeitado');
    PERFORM public.t_ok(public.irpf_mascarar_cpf('52998224725') = '***.982.247-**', 'cpf_mascara');
    -- exercício 2027: vazio e aguardando IN RFB
    PERFORM public.t_ok((SELECT aguardando_in_rfb AND entrega_inicio IS NULL AND entrega_fim IS NULL
                                AND limites_obrigatoriedade = '{}'::jsonb AND status = 'planejado'
                         FROM public.irpf_exercicios WHERE exercicio = 2027), 'exercicio_2027_vazio');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_etapas) = 10, 'seed_etapas');
    PERFORM public.t_ok((SELECT valor IS NULL FROM public.irpf_honorarios_tabela WHERE codigo = 'base_media'), 'honorarios_sem_valor_inventado');
END $$;

-- 2. Acesso ao módulo: sem ferramenta / sem papel = nada ---------------
DO $$
DECLARE k TEXT; t TEXT;
BEGIN
    FOREACH k IN ARRAY ARRAY['s0','m0','ca'] LOOP
        PERFORM public.t_login(k);
        PERFORM public.t_ok(public.irpf_papel() IS NULL, 'sem_papel_' || k);
        FOREACH t IN ARRAY ARRAY['irpf_config','irpf_etapas','irpf_checklist_modelo','irpf_honorarios_tabela',
                                 'irpf_membros_outros','irpf_audit_log','irpf_perfis'] LOOP
            IF t = 'irpf_membros_outros' THEN
                PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_membros WHERE user_id <> auth.uid()') = 0, 'membros_ocultos_' || k);
            ELSE
                PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.' || t) = 0, 'tabela_oculta_' || t || '_' || k);
            END IF;
        END LOOP;
    END LOOP;
    -- m0 é membro mas SEM a ferramenta: não escreve
    PERFORM public.t_login('m0');
    PERFORM public.t_erro($q$INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Z','98765432100')$q$, '42501', 'membro_sem_ferramenta_nao_escreve');
    PERFORM public.t_login('s0');
    PERFORM public.t_erro($q$INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Z','98765432100')$q$, '42501', 'sem_papel_nao_cria_contribuinte');
    PERFORM public.t_erro($q$SELECT public.irpf_mudar_etapa(gen_random_uuid(), 2::smallint)$q$, '42501', 'rpc_sem_papel');
    -- anon não tem nada
    PERFORM public.t_super();
    SET LOCAL ROLE anon;
    PERFORM public.t_erro('SELECT * FROM public.irpf_contribuintes', '42501', 'anon_sem_acesso');
    RESET ROLE;
END $$;

-- 3. Cadastro, atribuição e visibilidade por papel ---------------------
DO $$
DECLARE
    v_ex UUID; v_ca UUID; v_cb UUID; v_pa UUID; v_pb UUID; v_pc UUID;
BEGIN
    SELECT id INTO v_ex FROM public.irpf_exercicios WHERE exercicio = 2027;
    SELECT id INTO v_ca FROM public.irpf_contribuintes WHERE nome = 'Cliente A';
    SELECT id INTO v_cb FROM public.irpf_contribuintes WHERE nome = 'Cliente B';

    -- atendimento abre processos
    PERFORM public.t_login('t0');
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) VALUES (v_ca, v_ex) RETURNING id INTO v_pa;
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) VALUES (v_cb, v_ex) RETURNING id INTO v_pb;
    PERFORM public.t_ok((SELECT etapa_atual FROM public.irpf_processos WHERE id = v_pa) = 1, 'processo_nasce_na_etapa_1');
    -- não pode abrir já adiantado
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id, etapa_atual) VALUES (%L, %L, 5)$q$, v_cb, v_ex),
                          'IR002', 'processo_novo_nao_pula_etapa');
    -- duplicidade de processo principal
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) VALUES (%L, %L)$q$, v_ca, v_ex),
                          '23505', 'processo_principal_unico');
    -- atendimento NÃO atribui preparador
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processos SET preparador_id = %L WHERE id = %L$q$, public.t_id('p1'), v_pa),
                          '42501', 'atendimento_nao_atribui');

    -- coordenador atribui; p1 prepara A, p2 prepara B; r1 revisa A
    PERFORM public.t_login('c0');
    UPDATE public.irpf_processos SET preparador_id = public.t_id('p1'), revisor_id = public.t_id('r1') WHERE id = v_pa;
    UPDATE public.irpf_processos SET preparador_id = public.t_id('p2') WHERE id = v_pb;
    -- segregação: revisor não pode ser o preparador (constraint no banco)
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processos SET revisor_id = preparador_id WHERE id = %L$q$, v_pa),
                          '23514', 'segregacao_preparador_revisor');
    PERFORM public.t_super();
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processos SET revisor_id = %L WHERE id = %L$q$, public.t_id('p1'), v_pa),
                          '23514', 'segregacao_vale_ate_para_superusuario');

    -- visibilidade
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_processos') = 1, 'preparador_ve_so_atribuido');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_contribuintes') = 1, 'preparador_ve_so_contribuinte_atribuido');
    PERFORM public.t_login('p2');
    PERFORM public.t_ok((SELECT id FROM public.irpf_processos) = v_pb, 'outro_preparador_ve_o_seu');
    PERFORM public.t_login('r1');
    PERFORM public.t_ok((SELECT id FROM public.irpf_processos) = v_pa, 'revisor_ve_so_atribuido');
    PERFORM public.t_login('t0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_processos') = 2, 'atendimento_ve_todos');
    PERFORM public.t_login('f0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_processos') = 2, 'financeiro_ve_todos_leitura');
    PERFORM public.t_ok(public.t_rows(format($q$UPDATE public.irpf_processos SET prioridade = 'alta' WHERE id = %L$q$, v_pa)) = 0, 'financeiro_nao_edita_processo');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_processos') = 2, 'admin_ve_todos');

    -- CLIENTES: isolamento
    PERFORM public.t_login('ca');
    PERFORM public.t_ok((SELECT id FROM public.irpf_processos) = v_pa, 'clienteA_ve_so_o_proprio');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_contribuintes') = 1, 'clienteA_ve_so_o_proprio_contribuinte');
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_processos WHERE id = %L', v_pb)) = 0, 'clienteA_nao_ve_B');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_audit_log') = 0, 'cliente_nao_le_auditoria');
    PERFORM public.t_ok(public.t_rows(format($q$UPDATE public.irpf_processos SET prioridade = 'urgente' WHERE id = %L$q$, v_pa)) = 0, 'cliente_nao_edita_processo');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id, tipo_declaracao) VALUES (%L, %L, 'saida_definitiva')$q$, v_ca, v_ex),
                          '42501', 'cliente_nao_cria_processo');
    PERFORM public.t_erro($q$INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Z','98765432100')$q$, '42501', 'cliente_nao_cria_contribuinte');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_etapa(%L, 2::smallint)$q$, v_pa), '42501', 'cliente_nao_muda_etapa');
    PERFORM public.t_login('cb');
    PERFORM public.t_ok((SELECT id FROM public.irpf_processos) = v_pb, 'clienteB_ve_so_o_proprio');

    -- vínculo de empresa: FK restrita
    PERFORM public.t_super();
    PERFORM public.t_erro($q$UPDATE public.irpf_contribuintes SET codigo_empresa = 'NAO-EXISTE'$q$, '23503', 'empresa_inexistente_rejeitada');
END $$;

-- 4. Triagem, complexidade, alertas, checklist -------------------------
DO $$
DECLARE v_pa UUID; v_ca UUID; v_ex UUID;
BEGIN
    SELECT p.id, p.contribuinte_id INTO v_pa, v_ca FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente A';
    PERFORM public.t_login('t0');
    -- sem triagem concluída o processo não sai da etapa 01
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 2::smallint)', v_pa), 'IR001', 'gate_triagem_obrigatoria');
    INSERT INTO public.irpf_triagem (processo_id, respostas, rendimentos_total_ano, dividendos_mensal_max_pj, concluida)
    VALUES (v_pa, '{"assalariado":true,"socio_empresa":true,"dependentes":true,"despesas_medicas":true,"criptoativos":true}'::jsonb, 700000, 60000, FALSE);
    PERFORM public.t_ok((SELECT complexidade FROM public.irpf_processos WHERE id = v_pa) = 'alta', 'complexidade_calculada_pela_triagem');
    PERFORM public.t_ok((SELECT (alertas ->> 'irpfm_total_anual')::BOOLEAN FROM public.irpf_processos WHERE id = v_pa), 'alerta_irpfm');
    PERFORM public.t_ok((SELECT (alertas ->> 'dividendos_pj_mensal')::BOOLEAN FROM public.irpf_processos WHERE id = v_pa), 'alerta_dividendos');
    UPDATE public.irpf_triagem SET rendimentos_total_ano = 100000, dividendos_mensal_max_pj = 1000 WHERE processo_id = v_pa;
    PERFORM public.t_ok(NOT (SELECT (alertas ->> 'irpfm_total_anual')::BOOLEAN FROM public.irpf_processos WHERE id = v_pa), 'alerta_irpfm_some_ao_corrigir');
    PERFORM public.t_super();
    -- limiar sem valor => alerta "aguardando" (null), nunca inventado
    UPDATE public.irpf_exercicios SET limiares_alerta = '{}'::jsonb;
    UPDATE public.irpf_triagem SET rendimentos_total_ano = 999999999 WHERE processo_id = v_pa;
    PERFORM public.t_ok((SELECT alertas -> 'irpfm_total_anual' = 'null'::jsonb FROM public.irpf_processos WHERE id = v_pa), 'alerta_sem_limiar_fica_nulo');

    PERFORM public.t_login('t0');
    UPDATE public.irpf_triagem SET concluida = TRUE WHERE processo_id = v_pa;
    PERFORM public.irpf_mudar_etapa(v_pa, 2::smallint);
    PERFORM public.t_ok((SELECT etapa_atual FROM public.irpf_processos WHERE id = v_pa) = 2, 'avanca_1_para_2');
    -- checklist gerado: base + perfis marcados (assalariado, socio, dependentes, medicas, cripto)
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_processo_documentos WHERE processo_id = %L', v_pa)) = 5 + 5, 'checklist_dinamico_pela_triagem');
END $$;

-- 5. Pipeline completo (processo A) -------------------------------------
DO $$
DECLARE
    pa UUID; pb UUID; v_ca UUID; v_ex UUID; n INT;
BEGIN
    PERFORM public.t_super();
    SELECT p.id, p.contribuinte_id, p.exercicio_id INTO pa, v_ca, v_ex FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente A';
    SELECT p.id INTO pb FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente B';

    -- atualização direta de etapa é proibida (só RPC)
    PERFORM public.t_login('c0');
    PERFORM public.t_erro(format('UPDATE public.irpf_processos SET etapa_atual = 6 WHERE id = %L', pa), 'IR002', 'update_direto_de_etapa_bloqueado');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 4::smallint)', pa), 'IR001', 'nao_pula_etapas');

    -- Etapa 02: honorário + aceite
    PERFORM public.t_login('t0');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 3::smallint)', pa), 'IR001', 'gate_honorario_definido');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_cobrancas (processo_id, valor) VALUES (%L, 1000)$q$, pa), '42501', 'atendimento_sem_acesso_financeiro');
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_cobrancas') = 0, 'preparador_nao_ve_financeiro');
    PERFORM public.t_login('f0');
    INSERT INTO public.irpf_cobrancas (processo_id, descricao, valor, vencimento) VALUES (pa, 'Honorário IRPF', 1000, current_date + 30);
    PERFORM public.t_login('t0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_cobrancas') = 0, 'atendimento_nao_ve_financeiro');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 3::smallint)', pa), 'IR001', 'gate_aceite_contratacao');
    UPDATE public.irpf_processos SET aceite_contratacao_em = now(), aceite_contratacao_canal = 'whatsapp' WHERE id = pa;
    PERFORM public.irpf_mudar_etapa(pa, 3::smallint);

    -- Etapa 03: coleta (cliente envia)
    PERFORM public.t_login('p1');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 4::smallint)', pa), 'IR001', 'gate_documentos_recebidos');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processo_documentos SET status = 'aceito', arquivo_path = '2027/x/%s/documentos/a.pdf' WHERE processo_id = %L$q$, pa, pa),
                          '42501', 'cliente_nao_aceita_o_proprio_documento');
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processo_documentos SET status = 'recebido', arquivo_path = '2027/x/%s/documentos/a.pdf' WHERE processo_id = %L$q$, pb, pa),
                          'IR002', 'cliente_nao_aponta_arquivo_de_outro_processo');
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_processo_documentos WHERE processo_id = %L', pb)) = 0, 'clienteA_nao_ve_docs_de_B');
    UPDATE public.irpf_processo_documentos SET status = 'recebido',
        arquivo_path = '2027/' || v_ca || '/' || pa || '/documentos/' || substr(md5(id::TEXT), 1, 8) || '.pdf'
    WHERE processo_id = pa;
    PERFORM public.t_login('p1');
    PERFORM public.irpf_mudar_etapa(pa, 4::smallint);

    -- Etapa 04: conferência
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 5::smallint)', pa), 'IR001', 'gate_conferencia');
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processo_documentos SET status = 'rejeitado' WHERE processo_id = %L$q$, pa), '23514', 'rejeicao_exige_motivo');
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processo_documentos SET status = 'nao_se_aplica' WHERE processo_id = %L$q$, pa), '23514', 'na_exige_justificativa');
    UPDATE public.irpf_processo_documentos SET status = 'rejeitado', motivo_rejeicao = 'Foto ilegível'
        WHERE id = (SELECT id FROM public.irpf_processo_documentos WHERE processo_id = pa ORDER BY descricao LIMIT 1);
    PERFORM public.t_login('ca');
    n := public.t_rows(format($q$UPDATE public.irpf_processo_documentos SET status = 'recebido' WHERE processo_id = %L AND status = 'rejeitado'$q$, pa));
    PERFORM public.t_ok(n = 1, 'cliente_reenvia_documento_rejeitado');
    PERFORM public.t_login('p1');
    UPDATE public.irpf_processo_documentos SET status = 'aceito', revisado_por = NULL WHERE processo_id = pa;
    UPDATE public.irpf_processo_documentos SET status = 'nao_se_aplica', justificativa_na = 'Cliente não possui'
        WHERE id = (SELECT id FROM public.irpf_processo_documentos WHERE processo_id = pa ORDER BY descricao DESC LIMIT 1);
    PERFORM public.irpf_mudar_etapa(pa, 5::smallint);

    -- Etapa 05: elaboração
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 6::smallint)', pa), 'IR001', 'gate_resumo_elaboracao');
    UPDATE public.irpf_processos SET modelo = 'completa', resultado = 'pagar', valor_resultado = 1500.00, numero_cotas = 3, debito_automatico = FALSE WHERE id = pa;
    PERFORM public.irpf_mudar_etapa(pa, 6::smallint);
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_revisao_itens WHERE processo_id = %L', pa)) = 10, 'checklist_revisao_gerado');

    -- Etapa 06: revisão (revisor ≠ preparador)
    PERFORM public.t_ok(public.t_rows(format($q$UPDATE public.irpf_revisao_itens SET resultado = 'conforme' WHERE processo_id = %L$q$, pa)) = 0, 'preparador_nao_revisa_o_proprio');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 7::smallint)', pa), '42501', 'preparador_nao_avanca_etapa_de_revisao');
    PERFORM public.t_login('r1');
    PERFORM public.t_erro(format($q$UPDATE public.irpf_revisao_itens SET resultado = 'nao_conforme' WHERE id = (SELECT id FROM public.irpf_revisao_itens WHERE processo_id = %L LIMIT 1)$q$, pa), '23514', 'nao_conforme_exige_comentario');
    UPDATE public.irpf_revisao_itens SET resultado = 'nao_conforme', observacao = 'Saldo inicial divergente'
        WHERE id = (SELECT id FROM public.irpf_revisao_itens WHERE processo_id = pa ORDER BY descricao LIMIT 1);
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 7::smallint)', pa), 'IR001', 'gate_revisao_nao_conforme_bloqueia');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 5::smallint)', pa), 'IR002', 'retorno_exige_motivo');
    PERFORM public.irpf_mudar_etapa(pa, 5::smallint, 'Corrigir saldo inicial dos bens');
    PERFORM public.t_login('p1');
    PERFORM public.irpf_mudar_etapa(pa, 6::smallint);
    PERFORM public.t_login('r1');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 7::smallint)', pa), 'IR001', 'gate_item_ainda_nao_conforme_ou_pendente');
    UPDATE public.irpf_revisao_itens SET resultado = 'conforme' WHERE processo_id = pa;
    PERFORM public.irpf_mudar_etapa(pa, 7::smallint);

    -- Etapa 07: aprovação do cliente (sem ela não transmite)
    PERFORM public.t_login('p1');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 8::smallint)', pa), 'IR001', 'gate_sem_aprovacao_nao_transmite');
    PERFORM public.t_erro(format('UPDATE public.irpf_processos SET aprovacao_cliente_em = now() WHERE id = %L', pa), 'IR002', 'aprovacao_nao_forjada_por_update');
    PERFORM public.t_login('cb');
    PERFORM public.t_erro(format($q$SELECT public.irpf_aprovar_previa(%L)$q$, pa), '42501', 'cliente_B_nao_aprova_processo_de_A');
    PERFORM public.t_login('ca');
    PERFORM public.irpf_aprovar_previa(pa, 'canal-forjado');
    PERFORM public.t_ok((SELECT aprovacao_cliente_canal = 'portal' AND aprovacao_cliente_por = public.t_id('ca') AND aprovacao_cliente_em IS NOT NULL
                         FROM public.irpf_processos WHERE id = pa), 'aceite_registrado_com_data_usuario_canal');
    PERFORM public.t_login('p1');
    PERFORM public.irpf_mudar_etapa(pa, 8::smallint);

    -- Etapa 08: transmissão — NUNCA bloqueada por financeiro (cobrança segue a_faturar)
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 9::smallint)', pa), 'IR001', 'gate_recibo_e_data');
    UPDATE public.irpf_processos SET numero_recibo = '12.34.56.78.90', transmitido_em = now() WHERE id = pa;
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 9::smallint)', pa), 'IR001', 'gate_pdfs_declaracao_recibo');
    INSERT INTO public.irpf_entregaveis (processo_id, tipo, arquivo_path) VALUES
        (pa, 'declaracao', '2027/' || v_ca || '/' || pa || '/entregaveis/declaracao.pdf'),
        (pa, 'recibo',     '2027/' || v_ca || '/' || pa || '/entregaveis/recibo.pdf');
    PERFORM public.irpf_mudar_etapa(pa, 9::smallint);
    PERFORM public.t_ok((SELECT etapa_atual FROM public.irpf_processos WHERE id = pa) = 9, 'transmissao_nao_depende_de_pagamento');

    -- Etapa 09: entrega
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_entregaveis WHERE processo_id = %L', pa)) = 0, 'cliente_nao_ve_entregavel_nao_publicado');
    PERFORM public.t_login('p1');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 10::smallint)', pa), 'IR001', 'gate_publicar_entregaveis');
    UPDATE public.irpf_entregaveis SET publicado_em = now(), publicado_por = auth.uid() WHERE processo_id = pa;
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 10::smallint)', pa), 'IR001', 'gate_darf_ou_debito_automatico');
    INSERT INTO public.irpf_entregaveis (processo_id, tipo, arquivo_path, publicado_em) VALUES
        (pa, 'darf', '2027/' || v_ca || '/' || pa || '/entregaveis/darf.pdf', now());
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 10::smallint)', pa), 'IR001', 'gate_cliente_notificado');
    UPDATE public.irpf_processos SET cliente_notificado_em = now() WHERE id = pa;
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 10::smallint)', pa), 'IR001', 'gate_financeiro_nao_quitado');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_etapa(%L, 10::smallint, 'pode', TRUE)$q$, pa), '42501', 'preparador_nao_autoriza_excecao');
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_entregaveis WHERE processo_id = %L', pa)) = 3, 'cliente_ve_entregaveis_publicados');
    PERFORM public.t_login('c0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_etapa(%L, 10::smallint, NULL, TRUE)$q$, pa), 'IR002', 'excecao_exige_justificativa');
    PERFORM public.irpf_mudar_etapa(pa, 10::smallint, 'Cliente combinou pagamento em 15 dias', TRUE);
    PERFORM public.t_ok((SELECT etapa_atual = 10 AND concluido_em IS NOT NULL FROM public.irpf_processos WHERE id = pa), 'concluido');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 9::smallint, ''reabrir'')', pa), 'IR002', 'concluido_nao_volta');

    -- Histórico e auditoria
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_historico_etapas WHERE processo_id = %L', pa)) = 11, 'historico_registra_toda_transicao');
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_historico_etapas WHERE processo_id = %L AND override AND override_gate = ''financeiro_nao_quitado''', pa)) = 1, 'historico_marca_override');
    PERFORM public.t_login('a0');   -- a auditoria só é lida pelo administrador
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_audit_log WHERE processo_id = %L AND acao = 'override_gate' AND usuario_id = %L$q$, pa, public.t_id('c0'))) = 1, 'auditoria_registra_override');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_audit_log WHERE processo_id = %L AND acao = 'aprovacao_cliente' AND usuario_id = %L$q$, pa, public.t_id('ca'))) = 1, 'auditoria_registra_aprovacao_do_cliente');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_audit_log WHERE processo_id = %L AND tabela = 'irpf_processos' AND acao = 'UPDATE' AND antes ? 'etapa_atual'$q$, pa)) >= 11, 'auditoria_registra_antes_e_depois_da_etapa');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_audit_log WHERE processo_id = %L AND tabela = 'irpf_processo_documentos' AND acao = 'UPDATE'$q$, pa)) > 0, 'auditoria_de_documentos');
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM public.irpf_audit_log WHERE tabela = 'irpf_contribuintes' AND acao = 'INSERT' AND (depois ->> 'cpf') <> '***'$q$) = 0, 'auditoria_mascara_cpf');
END $$;

-- 6. Auditoria imutável --------------------------------------------------
DO $$
DECLARE v_uid UUID;
BEGIN
    PERFORM public.t_super();
    PERFORM public.t_erro('UPDATE public.irpf_audit_log SET acao = ''x''', 'IR002', 'audit_update_bloqueado_ate_p_superusuario');
    PERFORM public.t_erro('DELETE FROM public.irpf_audit_log', 'IR002', 'audit_delete_bloqueado');
    PERFORM public.t_erro('TRUNCATE public.irpf_audit_log', 'IR002', 'audit_truncate_bloqueado');
    PERFORM public.t_erro('UPDATE public.irpf_historico_etapas SET motivo = ''x''', 'IR002', 'historico_imutavel');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_audit_log') > 0, 'admin_le_auditoria');
    PERFORM public.t_erro($q$INSERT INTO public.irpf_audit_log (acao) VALUES ('forjado')$q$, '42501', 'ninguem_escreve_auditoria_direto');
    PERFORM public.t_erro($q$SELECT public.irpf_registrar_evento('forjado')$q$, '42501', 'authenticated_nao_forja_evento');
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_audit_log') = 0, 'preparador_nao_le_auditoria');
    -- service_role (Edge Function de download) registra evento
    PERFORM public.t_super();
    v_uid := public.t_id('ca');
    SET LOCAL ROLE service_role;
    PERFORM public.irpf_registrar_evento('download_documento', NULL, '{"arquivo":"x"}'::jsonb, v_uid);
    RESET ROLE;
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM public.irpf_audit_log WHERE acao = 'download_documento' AND usuario_id IS NOT NULL$q$) = 1, 'download_auditado');
END $$;

-- 7. Exceções de gate, recibo inegociável, desconto, cobrança precoce ----
DO $$
DECLARE
    pb UUID; cb UUID; pa2 UUID; v_ca UUID; v_ex UUID; v_cob UUID;
BEGIN
    PERFORM public.t_super();
    SELECT p.id, p.contribuinte_id, p.exercicio_id INTO pb, cb, v_ex FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente B';

    -- B na etapa 3 com documento obrigatório pendente
    PERFORM public.t_login('t0');
    INSERT INTO public.irpf_processo_documentos (processo_id, descricao, obrigatorio) VALUES (pb, 'Informe do banco', TRUE);
    PERFORM public.t_forcar_etapa(pb, 4);
    PERFORM public.t_login('p2');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 5::smallint)', pb), 'IR001', 'documento_pendente_bloqueia_etapa_5');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_etapa(%L, 5::smallint, 'urgente', TRUE)$q$, pb), '42501', 'so_coordenador_autoriza_excecao_de_documento');
    PERFORM public.t_login('c0');
    PERFORM public.irpf_mudar_etapa(pb, 5::smallint, 'Cliente enviará depois; prazo final próximo', TRUE);
    PERFORM public.t_ok((SELECT override_gate FROM public.irpf_historico_etapas WHERE processo_id = pb ORDER BY id DESC LIMIT 1) = 'documentos_obrigatorios_pendentes', 'override_documento_no_historico');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_audit_log WHERE processo_id = %L AND acao = 'override_gate'$q$, pb)) = 1, 'override_documento_na_auditoria');
    PERFORM public.t_login('c0');

    -- recibo é inegociável: nem coordenador conclui sem recibo
    PERFORM public.t_forcar_etapa(pb, 9);
    PERFORM public.t_login('c0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_etapa(%L, 10::smallint, 'forçar', TRUE)$q$, pb), 'IR001', 'nao_conclui_sem_recibo_nem_com_excecao');
    PERFORM public.t_login('a0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_etapa(%L, 10::smallint, 'forçar', TRUE)$q$, pb), 'IR001', 'nem_admin_conclui_sem_recibo');
    PERFORM public.t_forcar_etapa(pb, 4);

    -- desconto por papel (limite nulo = sem desconto; só admin)
    PERFORM public.t_login('c0');
    INSERT INTO public.irpf_cobrancas (processo_id, valor) VALUES (pb, 1000) RETURNING id INTO v_cob;
    PERFORM public.t_erro(format('UPDATE public.irpf_cobrancas SET desconto = 50 WHERE id = %L', v_cob), 'IR002', 'desconto_sem_limite_definido_bloqueia');
    PERFORM public.t_login('a0');   -- só o administrador define limites (o coordenador não define o próprio)
    UPDATE public.irpf_config SET valor = '{"coordenador":10,"financeiro":null,"atendimento":null}'::jsonb WHERE chave = 'limites_desconto';
    PERFORM public.t_login('c0');
    UPDATE public.irpf_cobrancas SET desconto = 50 WHERE id = v_cob;
    PERFORM public.t_ok((SELECT desconto_autorizado_por = public.t_id('c0') FROM public.irpf_cobrancas WHERE id = v_cob), 'desconto_registra_quem_autorizou');
    PERFORM public.t_erro(format('UPDATE public.irpf_cobrancas SET desconto = 200 WHERE id = %L', v_cob), 'IR002', 'desconto_acima_do_limite_do_papel');
    PERFORM public.t_login('f0');
    PERFORM public.t_erro(format('UPDATE public.irpf_cobrancas SET desconto = 10 WHERE id = %L', v_cob), 'IR002', 'financeiro_sem_limite_nao_da_desconto');
    UPDATE public.irpf_cobrancas SET status = 'pago_parcial', valor_pago = 400 WHERE id = v_cob;
    PERFORM public.t_ok((SELECT baixa_por = public.t_id('f0') AND pago_em IS NOT NULL FROM public.irpf_cobrancas WHERE id = v_cob), 'baixa_registra_responsavel');
    PERFORM public.t_login('a0');
    UPDATE public.irpf_cobrancas SET desconto = 900 WHERE id = v_cob;
    PERFORM public.t_ok((SELECT desconto = 900 FROM public.irpf_cobrancas WHERE id = v_cob), 'admin_sem_limite');

    -- cobrança só a partir da etapa 02 (SLA da etapa 01 configurado antes de abrir o processo)
    PERFORM public.t_login('c0');
    UPDATE public.irpf_etapas SET sla_horas = 24 WHERE codigo = 1;
    PERFORM public.t_login('t0');
    INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Cliente C', '24681357928');
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) SELECT id, v_ex FROM public.irpf_contribuintes WHERE nome = 'Cliente C' RETURNING id INTO pa2;
    PERFORM public.t_login('f0');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_cobrancas (processo_id, valor) VALUES (%L, 100)$q$, pa2), 'IR002', 'cobranca_so_a_partir_da_etapa_2');

    -- retificadora: novo processo vinculado ao original
    PERFORM public.t_login('t0');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id, tipo_declaracao) SELECT contribuinte_id, exercicio_id, 'ajuste_retificadora' FROM public.irpf_processos WHERE id = %L$q$, pa2), '23514', 'retificadora_exige_processo_origem');
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id, tipo_declaracao, processo_origem_id)
        SELECT contribuinte_id, exercicio_id, 'ajuste_retificadora', id FROM public.irpf_processos WHERE id = pa2;
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_processos WHERE processo_origem_id = %L', pa2)) = 1, 'retificadora_vinculada');
END $$;

-- 8. Situações laterais e SLA ---------------------------------------------
DO $$
DECLARE pc UUID;
BEGIN
    PERFORM public.t_login('t0');
    SELECT id INTO pc FROM public.irpf_processos p WHERE tipo_declaracao = 'ajuste_original' AND contribuinte_id = (SELECT id FROM public.irpf_contribuintes WHERE nome = 'Cliente C');
    PERFORM public.t_ok((SELECT sla_vence_em IS NOT NULL FROM public.irpf_processos WHERE id = pc), 'sla_configuravel_por_etapa');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_situacao(%L, 'pendente_cliente')$q$, pc), 'IR002', 'situacao_exige_motivo');
    PERFORM public.irpf_mudar_situacao(pc, 'pendente_cliente', 'Aguardando informes do banco');
    PERFORM public.t_ok((SELECT sla_pausado_em IS NOT NULL AND situacao = 'pendente_cliente' FROM public.irpf_processos WHERE id = pc), 'pendente_cliente_pausa_sla');
    PERFORM public.t_erro(format('SELECT public.irpf_mudar_etapa(%L, 2::smallint)', pc), 'IR001', 'pendente_nao_muda_de_etapa');
    PERFORM public.t_erro(format($q$UPDATE public.irpf_processos SET situacao = 'ativo' WHERE id = %L$q$, pc), 'IR002', 'situacao_so_por_rpc');
    PERFORM public.irpf_mudar_situacao(pc, 'ativo');
    PERFORM public.t_ok((SELECT sla_pausado_em IS NULL AND situacao = 'ativo' AND situacao_motivo IS NULL FROM public.irpf_processos WHERE id = pc), 'retomada_limpa_pausa');
    PERFORM public.irpf_mudar_situacao(pc, 'dispensado', 'Abaixo do limite de obrigatoriedade');
    PERFORM public.t_erro(format($q$SELECT public.irpf_mudar_situacao(%L, 'ativo')$q$, pc), '42501', 'atendimento_nao_reabre_dispensado');
    PERFORM public.t_login('c0');
    PERFORM public.irpf_mudar_situacao(pc, 'ativo');
    PERFORM public.t_ok((SELECT situacao = 'ativo' FROM public.irpf_processos WHERE id = pc), 'coordenador_reabre');
END $$;

-- 9. Dados bancários, comentários, LGPD, visão mascarada, configuração -----
DO $$
DECLARE pa UUID; v_ca UUID; v_cb UUID;
BEGIN
    SELECT p.id, p.contribuinte_id INTO pa, v_ca FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente A' AND p.tipo_declaracao = 'ajuste_original';
    SELECT id INTO v_cb FROM public.irpf_contribuintes WHERE nome = 'Cliente B';

    -- dados bancários restritos
    PERFORM public.t_login('c0');
    INSERT INTO public.irpf_dados_bancarios (contribuinte_id, banco, agencia, conta) VALUES (v_ca, '001', '1234', '99999-9');
    PERFORM public.t_login('t0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_dados_bancarios') = 0, 'atendimento_nao_ve_dados_bancarios');
    PERFORM public.t_login('f0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_dados_bancarios') = 0, 'financeiro_nao_ve_dados_bancarios');
    PERFORM public.t_login('p2');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_dados_bancarios') = 0, 'preparador_nao_atribuido_nao_ve_dados_bancarios');
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_dados_bancarios') = 1, 'preparador_atribuido_ve_dados_bancarios');
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_dados_bancarios') = 1, 'cliente_ve_os_proprios_dados_bancarios');
    PERFORM public.t_login('cb');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_dados_bancarios') = 0, 'cliente_B_nao_ve_dados_bancarios_de_A');
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM public.irpf_audit_log$q$) = 0, 'cliente_B_nao_ve_auditoria');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM public.irpf_audit_log WHERE tabela = 'irpf_dados_bancarios' AND (depois ->> 'conta') = '***'$q$) = 1, 'auditoria_mascara_dados_bancarios');

    -- comentários internos × visíveis
    PERFORM public.t_login('p1');
    INSERT INTO public.irpf_comentarios (processo_id, autor_id, autor_tipo, texto, visivel_cliente) VALUES
        (pa, public.t_id('p1'), 'equipe', 'Nota interna', FALSE), (pa, public.t_id('p1'), 'equipe', 'Recebemos seus documentos', TRUE);
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt(format('SELECT 1 FROM public.irpf_comentarios WHERE processo_id = %L', pa)) = 1, 'cliente_so_ve_comentario_visivel');
    INSERT INTO public.irpf_comentarios (processo_id, autor_id, autor_tipo, texto, visivel_cliente) VALUES (pa, public.t_id('ca'), 'cliente', 'Obrigado!', TRUE);
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_comentarios (processo_id, autor_id, autor_tipo, texto, visivel_cliente) VALUES (%L, %L, 'cliente', 'oculto', FALSE)$q$, pa, public.t_id('ca')), '42501', 'cliente_nao_cria_comentario_interno');
    PERFORM public.t_login('cb');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_comentarios (processo_id, autor_id, autor_tipo, texto, visivel_cliente) VALUES (%L, %L, 'cliente', 'intruso', TRUE)$q$, pa, public.t_id('cb')), '42501', 'cliente_B_nao_comenta_em_A');

    -- LGPD: aceite próprio
    PERFORM public.t_login('ca');
    INSERT INTO public.irpf_consentimentos_lgpd (user_id, versao) VALUES (public.t_id('ca'), '2026-1');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_consentimentos_lgpd (user_id, versao) VALUES (%L, '2026-1')$q$, public.t_id('cb')), '42501', 'aceite_lgpd_so_em_nome_proprio');

    -- visão com CPF mascarado
    PERFORM public.t_login('t0');
    PERFORM public.t_ok((SELECT cpf_mascarado FROM public.irpf_contribuintes_lista WHERE id = v_ca) = '***.982.247-**', 'lista_com_cpf_mascarado');
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_contribuintes_lista') = 1, 'visao_respeita_rls');

    -- configuração: preparador não escreve; coordenador não mexe em exercícios; admin sim
    PERFORM public.t_login('p1');
    PERFORM public.t_erro($q$INSERT INTO public.irpf_config (chave, valor) VALUES ('x', '1')$q$, '42501', 'preparador_nao_escreve_config');
    PERFORM public.t_login('c0');
    PERFORM public.t_ok(public.t_rows($q$UPDATE public.irpf_exercicios SET status = 'aberto'$q$) = 0, 'coordenador_nao_altera_exercicio');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_rows($q$UPDATE public.irpf_exercicios SET status = 'aberto', referencia_normativa = 'IN RFB teste'$q$) = 1, 'admin_altera_exercicio');
    PERFORM public.t_erro($q$DELETE FROM public.irpf_contribuintes$q$, '42501', 'exclusao_fisica_negada_ate_para_admin');
END $$;

-- 10. Storage privado -------------------------------------------------------
DO $$
DECLARE pa UUID; pb UUID; v_ca UUID; v_cb UUID; base_a TEXT; base_b TEXT;
BEGIN
    SELECT p.id, p.contribuinte_id INTO pa, v_ca FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente A' AND p.tipo_declaracao = 'ajuste_original';
    SELECT p.id, p.contribuinte_id INTO pb, v_cb FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente B';
    base_a := '2027/' || v_ca || '/' || pa; base_b := '2027/' || v_cb || '/' || pb;

    PERFORM public.t_super();
    PERFORM public.t_ok((SELECT NOT public FROM storage.buckets WHERE id = 'irpf-documentos'), 'bucket_privado');
    PERFORM public.t_login('ca');
    INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', base_a || '/documentos/rg.pdf');
    PERFORM public.t_erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', %L)$q$, base_b || '/documentos/rg.pdf'), '42501', 'cliente_nao_envia_para_processo_de_outro');
    PERFORM public.t_erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', %L)$q$, base_a || '/entregaveis/falso.pdf'), '42501', 'cliente_nao_grava_em_entregaveis');
    PERFORM public.t_erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', %L)$q$, base_a || '/documentos/virus.exe'), '42501', 'extensao_nao_permitida');
    PERFORM public.t_erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', %L)$q$, '2026/' || v_ca || '/' || pa || '/documentos/rg.pdf'), '42501', 'caminho_com_exercicio_errado');
    PERFORM public.t_login('p1');
    INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', base_a || '/entregaveis/declaracao.pdf');
    PERFORM public.t_login('p2');
    PERFORM public.t_erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', %L)$q$, base_a || '/entregaveis/x.pdf'), '42501', 'preparador_nao_atribuido_nao_grava');
    PERFORM public.t_login('s0');
    PERFORM public.t_erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', %L)$q$, base_a || '/documentos/x.pdf'), '42501', 'sem_papel_nao_grava');
    -- ninguém lê direto: download só via Edge Function (auditada) com URL assinada
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM storage.objects WHERE bucket_id = 'irpf-documentos'$q$) = 0, 'sem_leitura_direta_nem_para_admin');
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM storage.objects WHERE bucket_id = 'irpf-documentos'$q$) = 0, 'cliente_sem_leitura_direta');
    PERFORM public.t_ok(public.t_rows($q$DELETE FROM storage.objects WHERE bucket_id = 'irpf-documentos'$q$) = 0, 'cliente_nao_apaga_objeto');
END $$;

-- 11. RPCs de apoio ao front ---------------------------------------------------
DO $$
BEGIN
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_listar_equipe()') >= 1, 'equipe_lista_para_membro');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_listar_candidatos()') = 0, 'candidatos_so_admin');
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_listar_equipe()') = 0, 'cliente_nao_lista_equipe');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_listar_candidatos()') = 0, 'cliente_nao_lista_candidatos');
    PERFORM public.t_login('s0');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_listar_equipe()') = 0, 'sem_papel_nao_lista_equipe');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_listar_candidatos()') >= 0, 'admin_chama_candidatos');
END $$;

-- 12. Área do cliente (Fase 3) ----------------------------------------------------
DO $$
BEGIN
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_processos()') >= 1, 'cliente_ve_seus_processos');
    PERFORM public.t_ok(public.t_cnt($q$SELECT * FROM public.irpf_cliente_processos() WHERE contribuinte_nome <> 'Cliente A'$q$) = 0, 'cliente_nao_ve_processo_alheio');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_etapas()') = 10, 'cliente_ve_nomes_das_etapas');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_termo()') = 1, 'termo_vigente_visivel');
    PERFORM public.t_login('cb');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_termo() WHERE NOT aceito') = 1, 'termo_pendente');
    PERFORM public.irpf_aceitar_lgpd();
    PERFORM public.irpf_aceitar_lgpd();   -- idempotente
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_termo() WHERE aceito') = 1, 'termo_aceito');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro('SELECT * FROM public.irpf_usuario_por_email(''ca@scont.test'')', '42501', 'cliente_nao_consulta_usuario_por_email');

    -- quem não é cliente não vê nada nem aceita termo
    PERFORM public.t_login('s0');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_processos()') = 0, 'sem_vinculo_sem_processos');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_etapas()') = 0, 'sem_vinculo_sem_etapas');
    PERFORM public.t_erro('SELECT public.irpf_aceitar_lgpd()', '42501', 'sem_vinculo_nao_aceita_termo');
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_cnt('SELECT * FROM public.irpf_cliente_processos()') = 0, 'equipe_nao_usa_area_cliente');
    PERFORM public.t_erro('SELECT * FROM public.irpf_usuario_por_email(''ca@scont.test'')', '42501', 'equipe_nao_consulta_usuario_por_email');
END $$;

-- 13. Financeiro (Fase 5) ---------------------------------------------------------
DO $$
DECLARE pa UUID; v_ca UUID; v_cob UUID; v_ex INT;
BEGIN
    PERFORM public.t_super();
    SELECT p.id, p.contribuinte_id, x.exercicio INTO pa, v_ca, v_ex FROM public.irpf_processos p
        JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id JOIN public.irpf_exercicios x ON x.id = p.exercicio_id WHERE c.nome = 'Cliente A';
    SELECT id INTO v_cob FROM public.irpf_cobrancas WHERE processo_id = pa LIMIT 1;

    -- limite de desconto: só administrador altera; demais configs seguem com coordenador
    PERFORM public.t_login('c0');
    PERFORM public.t_erro($q$UPDATE public.irpf_config SET valor = '{"coordenador":100}'::jsonb WHERE chave = 'limites_desconto'$q$, '42501', 'coordenador_nao_define_proprio_limite');
    PERFORM public.t_ok(public.t_rows($q$UPDATE public.irpf_config SET valor = '30'::jsonb WHERE chave = 'retencao_meses'$q$) = 1, 'coordenador_edita_outras_configs');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_rows($q$UPDATE public.irpf_config SET valor = '{"coordenador":5}'::jsonb WHERE chave = 'limites_desconto'$q$) = 1, 'admin_define_limites');

    -- comprovante: só o cliente do processo, só em cobrança em aberto, só no caminho do próprio processo
    PERFORM public.t_login('f0');
    PERFORM public.t_ok(public.t_rows(format($q$UPDATE public.irpf_cobrancas SET status = 'faturado' WHERE id = %L$q$, v_cob)) = 1, 'financeiro_fatura');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro(format($q$SELECT public.irpf_cliente_enviar_comprovante(%L, %L)$q$, v_cob, v_ex || '/' || v_ca || '/' || gen_random_uuid() || '/comprovantes/x.pdf'), 'IR002', 'comprovante_de_outro_processo');
    PERFORM public.t_erro(format($q$SELECT public.irpf_cliente_enviar_comprovante(%L, %L)$q$, v_cob, v_ex || '/' || v_ca || '/' || pa || '/documentos/x.pdf'), 'IR002', 'comprovante_so_na_pasta_certa');
    PERFORM public.irpf_cliente_enviar_comprovante(v_cob, v_ex || '/' || v_ca || '/' || pa || '/comprovantes/x.pdf');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_cobrancas WHERE id = %L AND comprovante_path IS NOT NULL$q$, v_cob)) = 1, 'cliente_ve_comprovante_enviado');
    PERFORM public.t_ok(public.t_rows(format($q$UPDATE public.irpf_cobrancas SET status = 'pago' WHERE id = %L$q$, v_cob)) = 0, 'cliente_nao_baixa_cobranca');
    PERFORM public.t_login('cb');
    PERFORM public.t_erro(format($q$SELECT public.irpf_cliente_enviar_comprovante(%L, 'x')$q$, v_cob), '42501', 'outro_cliente_nao_envia_comprovante');
    PERFORM public.t_login('f0');
    PERFORM public.t_ok(public.t_rows(format($q$UPDATE public.irpf_cobrancas SET status = 'pago', valor_pago = 1000 WHERE id = %L$q$, v_cob)) = 1, 'financeiro_baixa');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro(format($q$SELECT public.irpf_cliente_enviar_comprovante(%L, %L)$q$, v_cob, v_ex || '/' || v_ca || '/' || pa || '/comprovantes/y.pdf'), 'IR002', 'cobranca_paga_nao_aceita_comprovante');

    -- storage: cliente grava em comprovantes do próprio processo; não grava no de outro
    PERFORM public.t_login('ca');
    INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', v_ex || '/' || v_ca || '/' || pa || '/comprovantes/z.pdf');
    PERFORM public.t_login('cb');
    PERFORM public.t_erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('irpf-documentos', %L)$q$, v_ex || '/' || v_ca || '/' || pa || '/comprovantes/w.pdf'), '42501', 'outro_cliente_nao_grava_comprovante');
END $$;

-- 14. Comunicações e pós-entrega (Fases 6 e 8) -------------------------------------
DO $$
DECLARE pa UUID; pb UUID;
BEGIN
    PERFORM public.t_super();
    SELECT p.id INTO pa FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente A';
    SELECT p.id INTO pb FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente B';

    -- pós-entrega e cotas: cliente só lê o próprio processo e nunca grava; equipe com acesso grava
    PERFORM public.t_login('ca');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_pos_entrega (processo_id, malha_situacao) VALUES (%L, 'retida')$q$, pa), '42501', 'cliente_nao_grava_pos_entrega');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_cotas (processo_id, numero, valor) VALUES (%L, 1, 10)$q$, pa), '42501', 'cliente_nao_grava_cotas');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_rows(format($q$INSERT INTO public.irpf_pos_entrega (processo_id, malha_situacao) VALUES (%L, 'em_analise')$q$, pa)) = 1, 'admin_grava_pos_entrega');
    PERFORM public.t_ok(public.t_rows(format($q$INSERT INTO public.irpf_cotas (processo_id, numero, valor) VALUES (%L, 1, 10)$q$, pa)) = 1, 'admin_grava_cota');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_cotas (processo_id, numero, valor) VALUES (%L, 13, 10)$q$, pa), '23514', 'cota_numero_limitado');
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_pos_entrega') = 1, 'cliente_le_o_proprio_pos_entrega');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_cotas') = 1, 'cliente_le_as_proprias_cotas');
    PERFORM public.t_login('cb');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_pos_entrega') = 0, 'outro_cliente_nao_le_pos_entrega');
    PERFORM public.t_login('s0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_pos_entrega') = 0, 'sem_papel_nao_le_pos_entrega');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_comunicacoes') = 0, 'sem_papel_nao_le_comunicacoes');
    PERFORM public.t_login('f0');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_cotas (processo_id, numero, valor) VALUES (%L, 2, 10)$q$, pa), '42501', 'financeiro_nao_edita_pos_entrega');

    -- comunicações: cliente não vê o log nem registra; equipe com acesso registra só em seu nome
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_comunicacoes') = 0, 'cliente_nao_le_comunicacoes');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_comunicacoes (processo_id, canal, tipo, enviado_por) VALUES (%L, 'email', 'aviso', auth.uid())$q$, pa), '42501', 'cliente_nao_registra_comunicacao');
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_rows(format($q$INSERT INTO public.irpf_comunicacoes (processo_id, canal, tipo, enviado_por) VALUES (%L, 'email', 'aviso', auth.uid())$q$, pa)) = 1, 'admin_registra_comunicacao');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_comunicacoes (processo_id, canal, tipo, enviado_por) VALUES (%L, 'sms', 'aviso', auth.uid())$q$, pa), '23514', 'canal_invalido_recusado');
END $$;

-- 15. Captação por campanha (Fase 9) ---------------------------------------------
DO $$
DECLARE v_ex UUID; v_camp UUID; v_d1 UUID; v_d2 UUID; v_t1 TEXT; v_t2 TEXT; v_r JSONB; v_proc UUID; v_n INT;
BEGIN
    PERFORM public.t_super();
    SELECT id INTO v_ex FROM public.irpf_exercicios ORDER BY exercicio DESC LIMIT 1;

    -- equipe de captação cria campanha e destinatários; preparador, revisor, financeiro e sem papel não
    PERFORM public.t_login('t0');
    INSERT INTO public.irpf_campanhas (exercicio_id, nome, assunto, mensagem, status, criado_por)
    VALUES (v_ex, 'Campanha teste', 'IRPF na SCONT', 'Olá {{nome}}', 'ativa', public.t_id('t0')) RETURNING id INTO v_camp;
    INSERT INTO public.irpf_campanha_destinatarios (campanha_id, nome, email) VALUES (v_camp, 'Lead Um', 'um@teste.com') RETURNING id, token INTO v_d1, v_t1;
    INSERT INTO public.irpf_campanha_destinatarios (campanha_id, nome, email) VALUES (v_camp, 'Lead Dois', 'dois@teste.com') RETURNING id, token INTO v_d2, v_t2;
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_campanha_destinatarios (campanha_id, nome, email) VALUES (%L, 'Dup', 'UM@teste.com')$q$, v_camp), '23505', 'email_duplicado_na_campanha');
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_campanhas') = 0, 'preparador_nao_le_campanhas');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_campanha_destinatarios') = 0, 'preparador_nao_le_destinatarios');
    PERFORM public.t_erro(format($q$INSERT INTO public.irpf_campanhas (exercicio_id, nome, assunto, mensagem) VALUES (%L,'x','x','x')$q$, v_ex), '42501', 'preparador_nao_cria_campanha');
    PERFORM public.t_login('f0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_campanha_destinatarios') = 0, 'financeiro_nao_le_destinatarios');
    PERFORM public.t_login('ca');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_campanha_destinatarios') = 0, 'cliente_nao_le_destinatarios');

    -- público (anon): nenhuma tabela, só as funções com token
    PERFORM public.t_super();
    EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_erro('SELECT 1 FROM public.irpf_campanha_destinatarios', '42501', 'anon_nao_le_destinatarios');
    PERFORM public.t_erro('SELECT 1 FROM public.irpf_campanhas', '42501', 'anon_nao_le_campanhas');
    PERFORM public.t_erro('SELECT 1 FROM public.irpf_perfis', '42501', 'anon_nao_le_perfis');
    PERFORM public.t_erro($q$INSERT INTO public.irpf_campanha_destinatarios (campanha_id, nome, email) VALUES (gen_random_uuid(),'x','x@x.com')$q$, '42501', 'anon_nao_grava_destinatario');
    PERFORM public.t_ok(public.irpf_captacao_obter(v_t1) IS NULL, 'envio_pendente_nao_abre_pagina');
    PERFORM public.t_erro(format($q$SELECT public.irpf_captacao_confirmar(%L, '{}'::jsonb)$q$, v_t1), 'IR002', 'sem_envio_nao_confirma');
    PERFORM public.t_super();
    UPDATE public.irpf_campanha_destinatarios SET status_envio = 'enviado', enviado_em = now() WHERE campanha_id = v_camp;

    EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_ok(public.irpf_captacao_obter('token-inexistente') IS NULL, 'token_invalido_retorna_nulo');
    v_r := public.irpf_captacao_obter(v_t1);
    PERFORM public.t_ok(v_r ->> 'nome' = 'Lead Um' AND jsonb_array_length(v_r -> 'perfis') > 0, 'token_valido_mostra_dados_minimos');
    PERFORM public.t_ok(NOT (v_r ? 'token') AND NOT (v_r ? 'processo_id'), 'pagina_nao_vaza_token_nem_processo');
    PERFORM public.t_erro(format($q$SELECT public.irpf_captacao_confirmar(%L, '{"nome":"Lead Um","cpf":"39053344705","email":"um@teste.com","data_nascimento":"1980-05-10"}'::jsonb)$q$, v_t1), 'IR002', 'sem_consentimento_nao_confirma');
    PERFORM public.t_erro(format($q$SELECT public.irpf_captacao_confirmar(%L, '{"nome":"Lead Um","cpf":"11111111111","email":"um@teste.com","data_nascimento":"1980-05-10","consentimento":true}'::jsonb)$q$, v_t1), 'IR002', 'cpf_invalido_recusado');
    PERFORM public.t_erro(format($q$SELECT public.irpf_captacao_confirmar(%L, '{"nome":"Lead Um","cpf":"39053344705","email":"semarroba","data_nascimento":"1980-05-10","consentimento":true}'::jsonb)$q$, v_t1), 'IR002', 'email_invalido_recusado');
    PERFORM public.t_erro(format($q$SELECT public.irpf_captacao_confirmar(%L, '{"nome":"Lead Um","cpf":"39053344705","email":"um@teste.com","data_nascimento":"2999-01-01","consentimento":true}'::jsonb)$q$, v_t1), 'IR002', 'nascimento_futuro_recusado');

    -- confirmação: cria contribuinte e processo já na etapa 02 com triagem e checklist
    v_r := public.irpf_captacao_confirmar(v_t1, '{"nome":"Lead Um","cpf":"390.533.447-05","email":"um@teste.com","whatsapp":"(61) 99999-8888","data_nascimento":"1980-05-10","perfis":["assalariado","inexistente"],"consentimento":true}'::jsonb);
    PERFORM public.t_ok((v_r ->> 'ok')::BOOLEAN AND NOT (v_r ->> 'ja_cadastrado')::BOOLEAN, 'confirmacao_ok');
    PERFORM public.t_super();
    SELECT p.id INTO v_proc FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.cpf = '39053344705';
    PERFORM public.t_ok(v_proc IS NOT NULL, 'processo_criado');
    PERFORM public.t_ok((SELECT etapa_atual FROM public.irpf_processos WHERE id = v_proc) = 2, 'processo_na_etapa_proposta');
    PERFORM public.t_ok((SELECT concluida AND (respostas ->> 'assalariado') = 'true' AND NOT (respostas ? 'inexistente') FROM public.irpf_triagem WHERE processo_id = v_proc), 'triagem_gravada_so_com_perfis_validos');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_processo_documentos WHERE processo_id = v_proc) > 0, 'checklist_gerado');
    PERFORM public.t_ok((SELECT whatsapp FROM public.irpf_contribuintes WHERE cpf = '39053344705') = '61999998888', 'whatsapp_so_digitos');
    PERFORM public.t_ok((SELECT resposta = 'interessado' AND processo_id = v_proc AND consentimento_em IS NOT NULL FROM public.irpf_campanha_destinatarios WHERE id = v_d1), 'destinatario_vinculado_e_consentimento');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_audit_log WHERE acao = 'captacao_confirmada' AND processo_id = v_proc) = 1, 'captacao_auditada');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_historico_etapas WHERE processo_id = v_proc AND etapa_para = 2) = 1, 'historico_01_para_02');
    -- repetir o envio é idempotente (não duplica processo)
    EXECUTE 'SET LOCAL ROLE anon';
    v_r := public.irpf_captacao_confirmar(v_t1, '{"nome":"x"}'::jsonb);
    PERFORM public.t_ok((v_r ->> 'ja_cadastrado')::BOOLEAN, 'reenvio_nao_duplica');
    PERFORM public.t_super();
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.cpf = '39053344705') = 1, 'um_unico_processo');

    -- recusa: só funciona uma vez e depois impede confirmar
    EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_ok(public.irpf_captacao_recusar(v_t2), 'recusa_registrada');
    PERFORM public.t_ok(NOT public.irpf_captacao_recusar(v_t2), 'recusa_so_uma_vez');
    PERFORM public.t_erro(format($q$SELECT public.irpf_captacao_confirmar(%L, '{"nome":"Lead Dois","cpf":"39053344705","email":"dois@teste.com","data_nascimento":"1980-05-10","consentimento":true}'::jsonb)$q$, v_t2), 'IR002', 'recusado_nao_confirma');

    -- campanha encerrada derruba o link
    PERFORM public.t_super();
    UPDATE public.irpf_campanhas SET status = 'encerrada' WHERE id = v_camp;
    EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_ok(public.irpf_captacao_obter(v_t1) IS NULL, 'campanha_encerrada_fecha_link');
END $$;

-- 16. Exclusão de contribuinte e de campanha --------------------------------------
DO $$
DECLARE v_c UUID; v_p UUID; v_ex UUID; v_camp UUID; v_alvo UUID; v_r JSONB;
BEGIN
    PERFORM public.t_super();
    SELECT id INTO v_ex FROM public.irpf_exercicios ORDER BY exercicio DESC LIMIT 1;
    INSERT INTO public.irpf_contribuintes (nome, cpf, email) VALUES ('Excluir Teste', '44550010002', 'ex@teste.com') RETURNING id INTO v_c;
    INSERT INTO public.irpf_dependentes (contribuinte_id, nome) VALUES (v_c, 'Dep');
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) VALUES (v_c, v_ex) RETURNING id INTO v_p;
    PERFORM set_config('irpf.via_rpc', '1', TRUE);
    UPDATE public.irpf_processos SET etapa_atual = 2 WHERE id = v_p;
    PERFORM set_config('irpf.via_rpc', '', TRUE);
    INSERT INTO public.irpf_cobrancas (processo_id, valor, status) VALUES (v_p, 100, 'a_faturar');

    -- quem não é administrador/coordenador não exclui
    PERFORM public.t_login('t0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_contribuinte(%L)$q$, v_c), '42501', 'atendimento_nao_exclui_contribuinte');
    PERFORM public.t_login('p1');
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_contribuinte(%L)$q$, v_c), '42501', 'preparador_nao_exclui_contribuinte');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_contribuinte(%L)$q$, v_c), '42501', 'cliente_nao_exclui_contribuinte');
    PERFORM public.t_super(); EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_contribuinte(%L)$q$, v_c), '42501', 'anon_nao_exclui_contribuinte');

    -- processo com movimento bloqueia (Cliente A tem processo avançado)
    PERFORM public.t_login('a0');
    SELECT p.contribuinte_id INTO v_alvo FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente A' LIMIT 1;
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_contribuinte(%L)$q$, v_alvo), 'IR002', 'processo_com_movimento_bloqueia_exclusao');

    -- processo ainda na etapa 02 sem movimento: exclui contribuinte, processo, cobrança e dependente
    v_r := public.irpf_excluir_contribuinte(v_c);
    PERFORM public.t_ok((v_r ->> 'processos_excluidos')::INT = 1, 'exclusao_remove_processo_parado');
    PERFORM public.t_super();
    PERFORM public.t_ok(NOT EXISTS (SELECT 1 FROM public.irpf_contribuintes WHERE id = v_c), 'contribuinte_removido');
    PERFORM public.t_ok(NOT EXISTS (SELECT 1 FROM public.irpf_processos WHERE contribuinte_id = v_c) AND NOT EXISTS (SELECT 1 FROM public.irpf_dependentes WHERE contribuinte_id = v_c), 'processo_e_dependentes_removidos');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_audit_log WHERE acao = 'contribuinte_excluido' AND detalhes ->> 'contribuinte_id' = v_c::TEXT) = 1, 'exclusao_auditada');

    -- campanha: equipe de captação exclui mesmo com e-mail enviado; destinatários saem junto
    PERFORM public.t_login('t0');
    INSERT INTO public.irpf_campanhas (exercicio_id, nome, assunto, mensagem, status) VALUES (v_ex, 'Excluir camp', 'a', 'b', 'ativa') RETURNING id INTO v_camp;
    INSERT INTO public.irpf_campanha_destinatarios (campanha_id, nome, email, status_envio, enviado_em) VALUES (v_camp, 'Enviado', 'env@teste.com', 'enviado', now());
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_rows(format($q$DELETE FROM public.irpf_campanhas WHERE id = %L$q$, v_camp)) = 0, 'preparador_nao_exclui_campanha');
    PERFORM public.t_login('t0');
    PERFORM public.t_ok(public.t_rows(format($q$DELETE FROM public.irpf_campanhas WHERE id = %L$q$, v_camp)) = 1, 'atendimento_exclui_campanha_com_envio');
    PERFORM public.t_super();
    PERFORM public.t_ok(NOT EXISTS (SELECT 1 FROM public.irpf_campanha_destinatarios WHERE campanha_id = v_camp), 'destinatarios_removidos_com_a_campanha');
END $$;

-- 17. Exclusão de processo (somente administrador, em qualquer etapa) ----------------
DO $$
DECLARE v_p UUID; v_n INT; v_r JSONB;
BEGIN
    PERFORM public.t_super();
    SELECT p.id INTO v_p FROM public.irpf_processos p JOIN public.irpf_contribuintes c ON c.id = p.contribuinte_id WHERE c.nome = 'Cliente A' ORDER BY p.created_at LIMIT 1;
    PERFORM public.t_login('c0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_processo(%L, 'teste de exclusao')$q$, v_p), '42501', 'coordenador_nao_exclui_processo');
    PERFORM public.t_login('p1');
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_processo(%L, 'teste de exclusao')$q$, v_p), '42501', 'preparador_nao_exclui_processo');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_processo(%L, 'teste de exclusao')$q$, v_p), '42501', 'cliente_nao_exclui_processo');
    PERFORM public.t_super(); EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_processo(%L, 'teste de exclusao')$q$, v_p), '42501', 'anon_nao_exclui_processo');
    PERFORM public.t_login('a0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_excluir_processo(%L, 'x')$q$, v_p), 'IR002', 'exclusao_exige_motivo');
    v_r := public.irpf_excluir_processo(v_p, 'Criado por engano no teste');
    PERFORM public.t_super();
    PERFORM public.t_ok(NOT EXISTS (SELECT 1 FROM public.irpf_processos WHERE id = v_p), 'processo_avancado_excluido_pelo_admin');
    PERFORM public.t_ok(NOT EXISTS (SELECT 1 FROM public.irpf_historico_etapas WHERE processo_id = v_p), 'historico_do_processo_removido');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_audit_log WHERE acao = 'processo_excluido' AND processo_id IS NOT DISTINCT FROM v_p) <= 1, 'exclusao_de_processo_auditada');
    -- o histórico continua imutável fora da exclusão
    PERFORM public.t_erro($q$DELETE FROM public.irpf_historico_etapas$q$, 'IR002', 'historico_continua_imutavel');
END $$;

-- 18. Clonar processos para um novo exercício ----------------------------------------
DO $$
DECLARE v_org UUID; v_dst UUID; v_c1 UUID; v_c2 UUID; v_c3 UUID; v_p1 UUID; v_p2 UUID; v_p3 UUID; v_r JSONB; v_n INT; v_prep UUID;
BEGIN
    PERFORM public.t_super();
    SELECT id INTO v_org FROM public.irpf_exercicios ORDER BY exercicio DESC LIMIT 1;
    INSERT INTO public.irpf_exercicios (exercicio, ano_calendario, status) VALUES (2098, 2097, 'planejado') RETURNING id INTO v_dst;
    SELECT user_id INTO v_prep FROM public.irpf_membros WHERE papel = 'preparador' AND ativo LIMIT 1;
    INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Clone Um', '55660030017') RETURNING id INTO v_c1;
    INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Clone Dois', '55660030106') RETURNING id INTO v_c2;
    INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Clone Tres', '55660030289') RETURNING id INTO v_c3;
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id, preparador_id, prioridade) VALUES (v_c1, v_org, v_prep, 'alta') RETURNING id INTO v_p1;
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) VALUES (v_c2, v_org) RETURNING id INTO v_p2;
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) VALUES (v_c3, v_org) RETURNING id INTO v_p3;
    INSERT INTO public.irpf_triagem (processo_id, respostas, concluida) VALUES (v_p1, '{"assalariado": true}'::jsonb, TRUE);
    PERFORM set_config('irpf.via_rpc', '1', TRUE);
    UPDATE public.irpf_processos SET situacao = 'cancelado', situacao_motivo = 'teste' WHERE id = v_p3;
    PERFORM set_config('irpf.via_rpc', '', TRUE);

    PERFORM public.t_login('p1');
    PERFORM public.t_erro(format($q$SELECT public.irpf_clonar_exercicio(%L, %L)$q$, v_org, v_dst), '42501', 'preparador_nao_clona');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro(format($q$SELECT public.irpf_clonar_exercicio(%L, %L)$q$, v_org, v_dst), '42501', 'cliente_nao_clona');
    PERFORM public.t_super(); EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_erro(format($q$SELECT public.irpf_clonar_exercicio(%L, %L)$q$, v_org, v_dst), '42501', 'anon_nao_clona');

    PERFORM public.t_login('t0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_clonar_exercicio(%L, %L)$q$, v_org, v_org), 'IR002', 'clonar_exige_exercicios_diferentes');
    v_r := public.irpf_clonar_exercicio(v_org, v_dst, ARRAY[v_p1, v_p2, v_p3]);
    PERFORM public.t_ok((v_r ->> 'criados')::INT = 2, 'clona_dois_processos');
    PERFORM public.t_ok(jsonb_array_length(v_r -> 'ignorados') = 1 AND v_r -> 'ignorados' -> 0 ->> 'motivo' LIKE 'Processo cancelado%', 'cancelado_na_origem_e_ignorado');
    PERFORM public.t_super();
    PERFORM public.t_ok((SELECT etapa_atual = 1 AND situacao = 'ativo' AND prioridade = 'alta' AND preparador_id IS NOT DISTINCT FROM v_prep AND clonado_de_id = v_p1
        FROM public.irpf_processos WHERE contribuinte_id = v_c1 AND exercicio_id = v_dst), 'clone_nasce_na_etapa_01_com_equipe_e_prioridade');
    PERFORM public.t_ok((SELECT NOT concluida AND (respostas ->> 'assalariado') = 'true' FROM public.irpf_triagem t JOIN public.irpf_processos p ON p.id = t.processo_id
        WHERE p.contribuinte_id = v_c1 AND p.exercicio_id = v_dst), 'triagem_copiada_nao_concluida');
    PERFORM public.t_ok(NOT EXISTS (SELECT 1 FROM public.irpf_processo_documentos d JOIN public.irpf_processos p ON p.id = d.processo_id WHERE p.exercicio_id = v_dst)
        AND NOT EXISTS (SELECT 1 FROM public.irpf_cobrancas c JOIN public.irpf_processos p ON p.id = c.processo_id WHERE p.exercicio_id = v_dst), 'clone_nao_copia_documentos_nem_cobranca');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_audit_log WHERE acao = 'exercicio_clonado') >= 1, 'clonagem_auditada');

    -- repetir não duplica
    PERFORM public.t_login('t0');
    v_r := public.irpf_clonar_exercicio(v_org, v_dst, ARRAY[v_p1, v_p2]);
    PERFORM public.t_ok((v_r ->> 'criados')::INT = 0 AND jsonb_array_length(v_r -> 'ignorados') = 2, 'repetir_nao_duplica');

    -- destino encerrado
    PERFORM public.t_super();
    UPDATE public.irpf_exercicios SET status = 'encerrado' WHERE id = v_dst;
    PERFORM public.t_login('t0');
    PERFORM public.t_erro(format($q$SELECT public.irpf_clonar_exercicio(%L, %L)$q$, v_org, v_dst), 'IR002', 'destino_encerrado_nao_recebe');
END $$;

-- 19. Captação: dados do outorgado da procuração e-CAC na página pública ---------------
DO $$
DECLARE v_ex UUID; v_camp UUID; v_tok TEXT; v_r JSONB;
BEGIN
    PERFORM public.t_super();
    SELECT id INTO v_ex FROM public.irpf_exercicios ORDER BY exercicio DESC LIMIT 1;
    INSERT INTO public.irpf_campanhas (exercicio_id, nome, assunto, mensagem, status) VALUES (v_ex, 'Outorgado', 'a', 'b', 'ativa') RETURNING id INTO v_camp;
    INSERT INTO public.irpf_campanha_destinatarios (campanha_id, nome, email, status_envio, enviado_em) VALUES (v_camp, 'Fulano', 'out@teste.com', 'enviado', now()) RETURNING token INTO v_tok;
    UPDATE public.irpf_config SET valor = '{"nome":"SCONT Teste","documento":"11.222.333/0001-81"}'::jsonb WHERE chave = 'procuracao_outorgado';
    EXECUTE 'SET LOCAL ROLE anon';
    v_r := public.irpf_captacao_obter(v_tok);
    PERFORM public.t_ok(v_r -> 'outorgado' ->> 'documento' = '11.222.333/0001-81', 'pagina_publica_recebe_outorgado');
    PERFORM public.t_ok(public.irpf_captacao_obter(repeat('0', 32)) IS NULL, 'token_invalido_nao_revela_outorgado');
    PERFORM public.t_super();
    PERFORM public.t_login('p1');
    PERFORM public.t_ok(public.t_rows($q$UPDATE public.irpf_config SET valor = '{}'::jsonb WHERE chave = 'procuracao_outorgado'$q$) = 0, 'preparador_nao_altera_outorgado');
END $$;

-- 20. Auditoria: somente administrador, com filtros por cliente e usuário ---------------
DO $$
DECLARE v_ex UUID; v_c UUID; v_p UUID; v_a0 UUID; n INT;
BEGIN
    PERFORM public.t_super();
    SELECT id INTO v_ex FROM public.irpf_exercicios ORDER BY exercicio DESC LIMIT 1;
    PERFORM public.t_login('a0'); v_a0 := auth.uid();
    INSERT INTO public.irpf_contribuintes (nome, cpf) VALUES ('Auditado Silva', '77880010076') RETURNING id INTO v_c;
    INSERT INTO public.irpf_processos (contribuinte_id, exercicio_id) VALUES (v_c, v_ex) RETURNING id INTO v_p;
    UPDATE public.irpf_contribuintes SET observacoes = 'alterado' WHERE id = v_c;

    -- quem não é administrador não lê nem busca
    PERFORM public.t_login('c0');
    PERFORM public.t_erro($q$SELECT * FROM public.irpf_auditoria_buscar()$q$, '42501', 'coordenador_nao_busca_auditoria');
    PERFORM public.t_erro($q$SELECT * FROM public.irpf_auditoria_usuarios()$q$, '42501', 'coordenador_nao_lista_usuarios_da_auditoria');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_audit_log') = 0, 'coordenador_nao_le_tabela_de_auditoria');
    PERFORM public.t_login('t0');
    PERFORM public.t_erro($q$SELECT * FROM public.irpf_auditoria_buscar()$q$, '42501', 'atendimento_nao_busca_auditoria');
    PERFORM public.t_login('p1');
    PERFORM public.t_erro($q$SELECT * FROM public.irpf_auditoria_buscar()$q$, '42501', 'preparador_nao_busca_auditoria');
    PERFORM public.t_login('ca');
    PERFORM public.t_erro($q$SELECT * FROM public.irpf_auditoria_buscar()$q$, '42501', 'cliente_nao_busca_auditoria');
    PERFORM public.t_super(); EXECUTE 'SET LOCAL ROLE anon';
    PERFORM public.t_erro($q$SELECT * FROM public.irpf_auditoria_buscar()$q$, '42501', 'anon_nao_busca_auditoria');

    -- administrador: filtros
    PERFORM public.t_login('a0');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_auditoria_buscar()') > 0, 'admin_busca_auditoria');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_contribuinte => %L)$q$, v_c)) >= 3, 'filtro_por_cliente_traz_cadastro_e_processo');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_contribuinte => %L) WHERE contribuinte_nome <> 'Auditado Silva'$q$, v_c)) = 0, 'filtro_por_cliente_so_traz_o_cliente');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_usuario => %L) WHERE usuario_id IS DISTINCT FROM %L$q$, v_a0, v_a0)) = 0
        AND public.t_cnt(format($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_usuario => %L)$q$, v_a0)) > 0, 'filtro_por_usuario');
    PERFORM public.t_ok(public.t_cnt(format($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_contribuinte => %L, p_acoes => ARRAY['UPDATE']) WHERE acao <> 'UPDATE'$q$, v_c)) = 0
        AND public.t_cnt(format($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_contribuinte => %L, p_acoes => ARRAY['UPDATE'])$q$, v_c)) >= 1, 'filtro_por_acao');
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_busca => 'Auditado Silva')$q$) >= 3, 'busca_livre_por_nome_do_cliente');
    PERFORM public.t_ok(public.t_cnt($q$SELECT 1 FROM public.irpf_auditoria_buscar(p_de => now() + interval '1 day')$q$) = 0, 'filtro_por_periodo');
    PERFORM public.t_ok((SELECT count(*) FROM public.irpf_auditoria_buscar(p_limite => 2)) = 2, 'paginacao_respeita_limite');
    PERFORM public.t_ok(public.t_cnt('SELECT 1 FROM public.irpf_auditoria_usuarios()') >= 1, 'admin_lista_usuarios_da_auditoria');
    -- a auditoria segue imutável
    PERFORM public.t_erro($q$DELETE FROM public.irpf_audit_log$q$, '42501', 'auditoria_continua_sem_delete');
END $$;

ROLLBACK;
SELECT 'IRPF: todos os testes passaram' AS resultado;
