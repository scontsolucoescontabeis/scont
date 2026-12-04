// node --test "Projeto RH/test-uf-municipio.js"
const test = require('node:test');
const assert = require('node:assert');
const { montarMapaMunicipios, resolverUF, resolverUFsEmLotes, carregarMapaMunicipios } = require('./uf-municipio');

// Formato da API de localidades do IBGE (só os campos usados).
const mun = (nome, uf) => ({ nome, microrregiao: { mesorregiao: { UF: { sigla: uf } } } });
const LISTA = [
    mun('Brasília', 'DF'),
    mun('Praia Grande', 'SP'),
    mun('Praia Grande', 'SC'),
    mun("Santa Bárbara d'Oeste", 'SP'),
    // municípios novos vêm sem microrregião
    { nome: 'Boa Esperança do Norte', microrregiao: null, 'regiao-imediata': { 'regiao-intermediaria': { UF: { sigla: 'MT' } } } },
];
const MAPA = montarMapaMunicipios(LISTA);

// Consulta de CEP falsa (a real vai à rede) que registra o que foi pedido.
function cepFalso(uf) {
    const chamadas = [];
    const fn = async cep => { chamadas.push(cep); return uf; };
    fn.chamadas = chamadas;
    return fn;
}

test('município em uma só UF decide, sem consultar o CEP (mesmo que o CEP diga outra)', async () => {
    const porCep = cepFalso('GO');
    assert.strictEqual(await resolverUF('BRASILIA', '72800-000', MAPA, porCep), 'DF');
    assert.deepStrictEqual(porCep.chamadas, []);
});

test('ignora acentos, caixa, apóstrofo e espaços nas pontas', async () => {
    assert.strictEqual(await resolverUF('  santa barbara d oeste ', null, MAPA, cepFalso(null)), 'SP');
});

test('lê a UF de município sem microrregião', async () => {
    assert.strictEqual(await resolverUF('Boa Esperança do Norte', null, MAPA, cepFalso(null)), 'MT');
});

test('nome repetido: o CEP desempata', async () => {
    assert.strictEqual(await resolverUF('PRAIA GRANDE', '11700-000', MAPA, cepFalso('SP')), 'SP');
});

test('nome repetido: sem CEP, ou CEP de UF que não tem a cidade, fica em branco', async () => {
    assert.strictEqual(await resolverUF('PRAIA GRANDE', null, MAPA, cepFalso('SP')), null);
    assert.strictEqual(await resolverUF('PRAIA GRANDE', '30130-000', MAPA, cepFalso('MG')), null);
});

test('município vazio ou desconhecido usa o CEP de reserva', async () => {
    assert.strictEqual(await resolverUF('', '30130-000', MAPA, cepFalso('MG')), 'MG');
    assert.strictEqual(await resolverUF('Cidade Inexistente', '30130-000', MAPA, cepFalso('MG')), 'MG');
    assert.strictEqual(await resolverUF(null, null, MAPA, cepFalso('MG')), null);
});

test('em lotes: preenche todos e espera a gravação de cada um terminar', async () => {
    const itens = [{ municipio: 'Brasília' }, { municipio: '', cep: '1' }, { municipio: null, cep: null }];
    const gravados = [];
    const progresso = [];
    await resolverUFsEmLotes(itens, MAPA, cepFalso('MG'),
        async (item, uf) => { await new Promise(r => setTimeout(r, 5)); gravados.push(uf); },
        (feitos, total) => progresso.push([feitos, total]));
    assert.deepStrictEqual(gravados.sort(), ['DF', 'MG', null]);
    assert.deepStrictEqual(progresso, [[3, 3]]);
});

test('lista do IBGE indisponível devolve mapa vazio (tudo cai no CEP)', async () => {
    const semRede = async () => { throw new Error('offline'); };
    const erro500 = async () => ({ ok: false });
    assert.deepStrictEqual(await carregarMapaMunicipios(semRede), {});
    assert.deepStrictEqual(await carregarMapaMunicipios(erro500), {});
    const ok = async () => ({ ok: true, json: async () => LISTA });
    assert.deepStrictEqual(await carregarMapaMunicipios(ok), MAPA);
});
