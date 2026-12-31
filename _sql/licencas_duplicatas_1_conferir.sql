-- Controle de Licenças — PASSO 1: só consulta, não altera nada.
-- Duplicata = todos os campos iguais (ignora maiúsculas, espaços nas pontas e vazio x nulo).
WITH base AS (
    SELECT l.*, EXISTS (SELECT 1 FROM public.processos p WHERE p.documento_id = l.id) AS tem_processo
    FROM public.licencas l
    WHERE l.ativo AND l.deletado_em IS NULL
), r AS (
    SELECT b.*, ROW_NUMBER() OVER (
        PARTITION BY empresa_id, lower(trim(estabelecimento)), lower(trim(tipo)),
            lower(trim(coalesce(tipo_operacao,''))), lower(trim(coalesce(numero,''))),
            data_emissao, data_validade, lower(trim(coalesce(orgao_emissor,''))),
            lower(trim(coalesce(responsavel,''))), lower(trim(coalesce(observacoes,''))), coalesce(to_jsonb(b)->>'inativa','false')
        ORDER BY tem_processo DESC, criado_em, id) AS n
    FROM base b
)
SELECT CASE WHEN GROUPING(tipo) = 1 THEN 'TOTAL' ELSE tipo END AS tipo,
       COUNT(*)                                       AS ativas_hoje,
       COUNT(*) FILTER (WHERE n > 1 AND NOT tem_processo) AS duplicatas_a_retirar,
       COUNT(*) FILTER (WHERE n = 1 OR tem_processo)      AS ficam
FROM r GROUP BY ROLLUP (tipo) ORDER BY GROUPING(tipo) DESC, 3 DESC;
