// Tolerância diária de atraso/hora extra por empresa (Controle de Frequência).
// Até a tolerância (inclusive) a diferença do dia vale zero; acima dela conta o valor total.
(function (raiz) {
    function lerToleranciaMinutos(cfg) {
        const n = parseInt(cfg?.['tolerancia_minutos']?.cod, 10);
        return n > 0 ? n : 0;
    }

    // Compara o trabalhado no dia com a jornada. Sem jornada (ex.: sábado "sempre extra"),
    // não há tolerância: todo o tempo é extra.
    function apurarDiferencaDia(minTrabalhados, minJornada, tolerancia) {
        const dif = minTrabalhados - minJornada;
        if (minJornada > 0 && Math.abs(dif) <= (tolerancia || 0)) return { extra: 0, falta: 0 };
        return { extra: Math.max(0, dif), falta: Math.max(0, -dif) };
    }

    const api = { lerToleranciaMinutos, apurarDiferencaDia };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else Object.assign(raiz, api);
})(typeof window !== 'undefined' ? window : globalThis);
