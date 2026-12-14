-- Fixtures extras para os testes do IRPF (NAO e o schema real).
-- ferramentas / usuario_ferramentas (schema.sql), role service_role e storage.buckets.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN;
    END IF;
END $$;
GRANT USAGE ON SCHEMA public TO service_role;

CREATE TABLE public.ferramentas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome TEXT NOT NULL, descricao TEXT, icone TEXT, url_base TEXT,
    ativa BOOLEAN NOT NULL DEFAULT TRUE, ordem INTEGER NOT NULL DEFAULT 0,
    nova_aba BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.ferramentas ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.usuario_ferramentas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES public.solicitacoes_acesso(id) ON DELETE CASCADE,
    ferramenta_id UUID NOT NULL REFERENCES public.ferramentas(id) ON DELETE CASCADE,
    CONSTRAINT usuario_ferramenta_unique UNIQUE (usuario_id, ferramenta_id)
);
ALTER TABLE public.usuario_ferramentas ENABLE ROW LEVEL SECURITY;

CREATE TABLE storage.buckets (
    id text PRIMARY KEY, name text, public boolean DEFAULT false,
    file_size_limit bigint, allowed_mime_types text[]
);

-- Tabela do Portal do Cliente (já existe em produção); só o necessário para irpf_usuario_por_email
CREATE TABLE IF NOT EXISTS public.cliente_usuarios (id uuid PRIMARY KEY, nome text);
