-- Controle de Licenças — PASSO 2: retira as duplicatas (mesmo critério do passo 1).
-- Mantém a mais antiga de cada grupo e nunca retira licença com processo vinculado.
-- Exclusão lógica: nada é apagado fisicamente.
-- Para desfazer:
--   UPDATE public.licencas SET ativo = TRUE, deletado_em = NULL, deletado_por = NULL
--   WHERE deletado_por = 'limpeza-duplicatas';
WITH base AS (
    SELECT l.*, EXISTS (SELECT 1 FROM public.processos p WHERE p.documento_id = l.id) AS tem_processo
    FROM public.licencas l
    WHERE l.ativo AND l.deletado_em IS NULL
), r AS (
    SELECT b.id, b.tem_processo, ROW_NUMBER() OVER (
        PARTITION BY empresa_id, lower(trim(estabelecimento)), lower(trim(tipo)),
            lower(trim(coalesce(tipo_operacao,''))), lower(trim(coalesce(numero,''))),
            data_emissao, data_validade, lower(trim(coalesce(orgao_emissor,''))),
            lower(trim(coalesce(responsavel,''))), lower(trim(coalesce(observacoes,''))), coalesce(to_jsonb(b)->>'inativa','false')
        ORDER BY tem_processo DESC, criado_em, id) AS n
    FROM base b
), retiradas AS (
    UPDATE public.licencas l
       SET ativo = FALSE, deletado_em = NOW(), deletado_por = 'limpeza-duplicatas'
      FROM r
     WHERE r.id = l.id AND r.n > 1 AND NOT r.tem_processo
    RETURNING l.id
)
SELECT COUNT(*) AS duplicatas_retiradas FROM retiradas;
