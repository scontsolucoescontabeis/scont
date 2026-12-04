// node --test "Projeto RH/test-tolerancia-calculo.js"
const test = require('node:test');
const assert = require('node:assert');
const { lerToleranciaMinutos, apurarDiferencaDia } = require('./tolerancia-calculo');

const JORNADA = 480;
const apurar = (dif, tol, jornada = JORNADA) => apurarDiferencaDia(jornada + dif, jornada, tol);

test('com 10 min de tolerância, até 10 (inclusive) vale zero, para atraso e extra', () => {
    for (const dif of [-10, -9, -1, 0, 1, 9, 10]) {
        assert.deepStrictEqual(apurar(dif, 10), { extra: 0, falta: 0 }, `diferença ${dif}`);
    }
});

test('acima da tolerância conta o valor total, não só o excedente', () => {
    assert.deepStrictEqual(apurar(11, 10), { extra: 11, falta: 0 });
    assert.deepStrictEqual(apurar(-11, 10), { extra: 0, falta: 11 });
    assert.deepStrictEqual(apurar(-25, 10), { extra: 0, falta: 25 });
});

test('sem tolerância o cálculo é o de sempre', () => {
    assert.deepStrictEqual(apurar(1, 0), { extra: 1, falta: 0 });
    assert.deepStrictEqual(apurar(-1, 0), { extra: 0, falta: 1 });
    assert.deepStrictEqual(apurar(1, undefined), { extra: 1, falta: 0 });
});

test('dia sem jornada (sábado "sempre extra") não tem tolerância', () => {
    assert.deepStrictEqual(apurarDiferencaDia(8, 0, 10), { extra: 8, falta: 0 });
});

test('lê a tolerância da configuração da empresa; inválido ou ausente vira 0', () => {
    const cfg = cod => ({ tolerancia_minutos: { cod } });
    assert.strictEqual(lerToleranciaMinutos(cfg('10')), 10);
    for (const cfgRuim of [null, {}, cfg(''), cfg(null), cfg('-5'), cfg('abc')]) {
        assert.strictEqual(lerToleranciaMinutos(cfgRuim), 0);
    }
});
