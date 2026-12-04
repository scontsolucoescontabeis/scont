# Tolerância diária de atraso/hora extra por empresa

**Intenção:** empresas que toleram alguns minutos por dia não devem ter esse tempo
descontado nem pago no Controle de Frequência.

**Regra (definida pelo usuário):** com tolerância T, diferença diária de até T minutos
(inclusive) vale zero; acima de T, conta o valor total. Igual para atraso e extra.

**Onde configura:** Departamento Pessoal → Configurações → por empresa, campo
"Tolerância diária (minutos)". Vazio/0 = sem tolerância. Chave `tolerancia_minutos` em
`rh_config_rubricas_txt` (sem migração SQL).

**Onde reflete:** tela de resultados, totais, relatórios, TXT (tela e exportação em lote).

**Decisões**
- Compara o total trabalhado no dia com a jornada (não é por batida).
- Domingo/feriado/DSR e jornada zero (sábado "sempre extra"): sem tolerância.
- Atestado de comparecimento / liberação de meio expediente: vale para o que faltar.
- Horas trabalhadas continuam reais.
- Meses salvos, ao recalcular/exportar, usam a tolerância atual da empresa.

**Abordagem:** um único módulo puro (`Projeto RH/tolerancia-calculo.js`) usado pelos dois
motores. A alternativa de gravar a tolerância em cada `rh_saves` exigiria coluna nova e
foi descartada. Há só um desenho razoável para o restante.

**Fora de escopo:** tolerância por marcação, valores diferentes para atraso e extra.
