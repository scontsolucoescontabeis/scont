// UF a partir do Município (lista oficial do IBGE). O CEP é só reserva:
// município vazio/desconhecido, ou para desempatar nomes repetidos entre estados.
// Cópia em "Projeto Importação/lib/uf-municipio.js" (app desktop) — manter paridade.
(function (raiz) {
    const URL_IBGE = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios';
    const TAMANHO_LOTE = 5;

    const normalizarNome = nome => String(nome || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

    // Lista do IBGE → { 'NOME NORMALIZADO': ['SP', 'SC'] }
    function montarMapaMunicipios(lista) {
        const mapa = {};
        for (const m of lista) {
            const uf = m.microrregiao?.mesorregiao?.UF?.sigla
                || m['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla;
            const nome = normalizarNome(m.nome);
            if (!uf || !nome) continue;
            const ufs = mapa[nome] || (mapa[nome] = []);
            if (!ufs.includes(uf)) ufs.push(uf);
        }
        return mapa;
    }

    // Sem a lista (IBGE fora do ar), devolve {} e a resolução cai toda no CEP.
    async function carregarMapaMunicipios(buscar = url => fetch(url)) {
        try {
            const resp = await buscar(URL_IBGE);
            if (resp.ok) return montarMapaMunicipios(await resp.json());
        } catch (_) { /* indisponível */ }
        return {};
    }

    async function resolverUF(municipio, cep, mapa, buscarUFPorCep) {
        const ufs = mapa[normalizarNome(municipio)] || [];
        if (ufs.length === 1) return ufs[0];
        if (!cep) return null;
        const ufCep = await buscarUFPorCep(cep);
        if (ufs.length > 1) return ufs.includes(ufCep) ? ufCep : null;
        return ufCep || null;
    }

    // itens: [{ municipio, cep }]. Pausa entre lotes só quando o lote consultou o CEP (ViaCEP).
    async function resolverUFsEmLotes(itens, mapa, buscarUFPorCep, aoResolver, onProgresso) {
        for (let i = 0; i < itens.length; i += TAMANHO_LOTE) {
            let consultouCep = false;
            const porCep = cep => { consultouCep = true; return buscarUFPorCep(cep); };
            await Promise.all(itens.slice(i, i + TAMANHO_LOTE).map(async item => {
                await aoResolver(item, await resolverUF(item.municipio, item.cep, mapa, porCep));
            }));
            if (onProgresso) onProgresso(Math.min(i + TAMANHO_LOTE, itens.length), itens.length);
            if (consultouCep && i + TAMANHO_LOTE < itens.length) await new Promise(r => setTimeout(r, 200));
        }
    }

    const api = { montarMapaMunicipios, carregarMapaMunicipios, resolverUF, resolverUFsEmLotes };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.UfMunicipio = api;
})(typeof window !== 'undefined' ? window : globalThis);
