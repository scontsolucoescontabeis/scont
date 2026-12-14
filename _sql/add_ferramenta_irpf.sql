-- ============================================================
-- Registra a ferramenta "IRPF" no portal.
-- Execute no SQL Editor do Supabase (projeto principal — mesmo de
-- `ferramentas`/`usuario_ferramentas`).
-- Idempotente: só insere se ainda não existir.
--
-- IMPORTANTE: o "slug" irpf é identificado por url_base
-- ('./Projeto IR/index.html'); as funções SQL do módulo
-- (irpf_tem_ferramenta) usam exatamente esse valor.
--
-- Depois de rodar, libere o acesso aos usuários em Painel
-- Administrativo → Gerenciar Acessos e defina o papel de cada um
-- em irpf_membros (Configurações do módulo).
-- ============================================================
INSERT INTO public.ferramentas (nome, descricao, icone, url_base, ativa, ordem)
SELECT 'IRPF — Declaração de Imposto de Renda',
       'Gestão do processo de elaboração da declaração de IRPF dos clientes: captação, contratação, documentos, elaboração, revisão, aprovação, transmissão, entrega, honorários e pós-entrega',
       '🧾', './Projeto IR/index.html', TRUE, 200
WHERE NOT EXISTS (SELECT 1 FROM public.ferramentas WHERE url_base = './Projeto IR/index.html');
