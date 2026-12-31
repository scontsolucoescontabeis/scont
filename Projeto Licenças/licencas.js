// Controle de Licenças
// Os dados são lidos uma vez para a memória (S) e todas as telas são desenhadas a partir dela.
// Mesmo Supabase do portal; a sessão vem do portal-auth-guard.

let supabaseClient = null;

const S = {
  licencas: [], processos: [], historico: [], empresas: [], tipos: [],
  cfg: { dias: 30, emails: '', ativo: true },
  carregado: false, erro: false,
  secao: 'painel', modo: 'mapa', busca: '', tipo: '', situacao: '', limite: 60,
  ordem: { campo: 'estabelecimento', dir: 1 }, diasRelatorio: 60,
};

const SITUACOES = {
  vencida:     ['Vencida', 'Vencidas'],
  proxima:     ['Vence em breve', 'Vencem em breve'],
  semvalidade: ['Sem validade', 'Sem validade'],
  emissao:     ['Em emissão', 'Em emissão'],
  emdia:       ['Em dia', 'Em dia'],
  dispensada:  ['Dispensada', 'Dispensadas'],
  inativa:     ['Inativa', 'Inativas'],
};
const GRAVIDADE = Object.keys(SITUACOES);
const REGULARES = ['emdia', 'proxima', 'dispensada'];
const STATUS_PROC = {
  aberto: ['Aberto', 'emissao'], em_analise: ['Em análise', 'proxima'], aprovado: ['Aprovado', 'emdia'],
  rejeitado: ['Rejeitado', 'vencida'], concluido: ['Concluído', 'dispensada'], cancelado: ['Cancelado', 'dispensada'],
};
const OPERACOES = { renovacao: 'Renovação', emissao: 'Emissão', dispensada: 'Dispensada' };

// ============================================
// AUXILIARES
// ============================================

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normalizar = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const icone = nome => `<svg class="ico" aria-hidden="true"><use href="#i-${nome}"/></svg>`;
const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const contem = (texto, busca) => normalizar(busca).split(/\s+/).every(t => texto.includes(t));

// 'AAAA-MM-DD' é data local: new Date(texto) leria como UTC e mostraria o dia anterior no Brasil.
function lerData(v) {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(v);
}
function formatDate(v) { const d = lerData(v); return d ? d.toLocaleDateString('pt-BR') : '—'; }
function diasAte(v) {
  const d = lerData(v), h = new Date();
  return Math.round((d - new Date(h.getFullYear(), h.getMonth(), h.getDate())) / 864e5);
}
function prazo(dias) {
  if (dias === 0) return 'Vence hoje';
  if (dias === 1) return 'Amanhã';
  return dias < 0 ? `Há ${plural(-dias, 'dia', 'dias')}` : `Em ${dias} dias`;
}

function situacao(l) {
  if (l.inativa) return 'inativa';
  if (l.tipo_operacao === 'dispensada') return 'dispensada';
  if (l.tipo_operacao === 'emissao') return 'emissao';
  if (!l.data_validade) return 'semvalidade';
  const dias = diasAte(l.data_validade);
  return dias < 0 ? 'vencida' : dias <= S.cfg.dias ? 'proxima' : 'emdia';
}
const selo = l => `<span class="sit s-${l.sit}">${SITUACOES[l.sit][0]}</span>`;
const seloProc = s => { const [nome, cor] = STATUS_PROC[s] || [s, 'dispensada']; return `<span class="sit s-${cor}">${esc(nome)}</span>`; };

// "(IBRAM) INSTITUTO BRASÍLIA AMBIENTAL" → "IBRAM"
const sigla = tipo => (/^\(([^)]+)\)/.exec(String(tipo).trim()) || [])[1] || tipo;

function avisar(mensagem, tipo = '') {
  const caixa = $('toasts'), t = document.createElement('div');
  t.className = `toast ${tipo}`;
  t.textContent = mensagem;
  caixa.append(t);
  // reabrir põe o aviso acima de um diálogo aberto
  if (caixa.matches(':popover-open')) caixa.hidePopover();
  caixa.showPopover();
  setTimeout(() => { t.remove(); if (!caixa.children.length && caixa.matches(':popover-open')) caixa.hidePopover(); }, tipo === 'erro' ? 8000 : 4500);
}

function confirmar(titulo, texto, botao) {
  $('confirmaTitulo').textContent = titulo;
  $('confirmaTexto').textContent = texto;
  $('confirmaSim').textContent = botao;
  const d = $('confirma');
  d.returnValue = 'nao';
  d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'sim'), { once: true }));
}

function abrirGaveta(titulo, html, larga = false) {
  $('gavetaTitulo').textContent = titulo;
  $('gavetaCorpo').innerHTML = html;
  $('gavetaCorpo').scrollTop = 0;
  $('gaveta').classList.toggle('larga', larga);
  if (!$('gaveta').open) $('gaveta').showModal();
}
function closeModal() { $('gaveta').close(); }

// ============================================
// DADOS
// ============================================

// O Supabase devolve no máximo 1000 linhas por consulta, sem avisar. Busca em
// páginas até esgotar; a ordem final por id evita repetir/pular linhas entre páginas.
async function buscarTodos(montarConsulta) {
  const TAM = 1000;
  const todos = [];
  for (let de = 0; ; de += TAM) {
    const { data, error } = await montarConsulta().order('id').range(de, de + TAM - 1);
    if (error) {
      console.error('Erro ao buscar registros:', error);
      return { data: null, error };
    }
    todos.push(...(data || []));
    if (!data || data.length < TAM) return { data: todos, error: null };
  }
}

function prepararLicenca(l, tabela) {
  l.tabela = tabela;
  l.sit = situacao(l);
  l.texto = normalizar([l.estabelecimento, l.tipo, l.numero, l.responsavel, l.orgao_emissor, l.observacoes].join(' '));
  return l;
}

let _leitura = 0;
async function recarregar() {
  const minha = ++_leitura;
  const ler = (tabela, filtro = q => q) => buscarTodos(() => filtro(supabaseClient.from(tabela).select('*')));
  const ativos = q => q.eq('ativo', true);
  const [lic, alv, proc, hist, emp, tip] = await Promise.all([
    ler('licencas', ativos), ler('alvaras', ativos), ler('processos', ativos), ler('licencas_historico'),
    buscarTodos(() => supabaseClient.from('rh_empresas').select('id, codigo_empresa, nome_empresa, cnpj, status_situacao')),
    ler('tipos_licenca', ativos),
  ]);
  if (minha !== _leitura) return; // chegou depois de uma leitura mais nova

  // Uma leitura que falhou mantém o que já estava na tela em vez de mostrar "vazio"
  if (lic.data) S.licencas = [...lic.data.map(l => prepararLicenca(l, 'licencas')),
    ...(alv.data ? alv.data.map(l => prepararLicenca(l, 'alvaras')) : S.licencas.filter(l => l.tabela === 'alvaras'))];
  if (proc.data) S.processos = proc.data.sort((a, b) => String(b.data_abertura).localeCompare(String(a.data_abertura)));
  if (hist.data) S.historico = hist.data.sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
  if (emp.data) S.empresas = emp.data.sort((a, b) => String(a.nome_empresa).localeCompare(String(b.nome_empresa), 'pt-BR'));
  if (tip.data) S.tipos = tip.data.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const falhou = [lic, alv, proc, hist, emp, tip].some(r => r.error);
  S.erro = !!lic.error && !S.carregado;
  if (lic.data) S.carregado = true;
  if (falhou) avisar('Parte dos dados não carregou. Verifique a conexão e recarregue a página.', 'erro');
  desenhar();
}

let _syncTimer = null;
function sincronizarTudo() {
  clearTimeout(_syncTimer);
  _syncTimer = setTimeout(recarregar, 400);
}

function ouvirMudancas() {
  ['licencas', 'alvaras', 'processos', 'licencas_historico', 'rh_empresas'].forEach(tabela =>
    supabaseClient.channel('public:' + tabela)
      .on('postgres_changes', { event: '*', schema: 'public', table: tabela }, sincronizarTudo)
      .subscribe());
}

const licencaPorId = id => S.licencas.find(l => l.id === id);
const empresaPorId = id => S.empresas.find(e => e.id === id);
const empresaAtiva = e => !e.status_situacao || normalizar(e.status_situacao).startsWith('ativ');

// Tipos do catálogo mais os que existem só em licenças importadas
function todosOsTipos() {
  const mapa = new Map();
  [...S.tipos.map(t => t.nome), ...S.licencas.map(l => l.tipo)].forEach(t => {
    if (t && !mapa.has(normalizar(t))) mapa.set(normalizar(t), t);
  });
  return [...mapa.values()].sort((a, b) => sigla(a).localeCompare(sigla(b), 'pt-BR'));
}
const tiposEmUso = () => todosOsTipos().filter(t => S.licencas.some(l => normalizar(l.tipo) === normalizar(t)));

// ============================================
// NAVEGAÇÃO E DESENHO
// ============================================

const TELAS = { painel: desenharPainel, licencas: desenharLicencas, processos: desenharProcessos,
  historico: desenharHistorico, relatorios: desenharRelatorios, config: desenharConfig };

function ir(secao) {
  if (!TELAS[secao]) secao = 'painel';
  S.secao = secao;
  if (location.hash !== '#' + secao) history.replaceState(null, '', '#' + secao);
  Object.keys(TELAS).forEach(s => { $('sec-' + s).hidden = s !== secao; });
  document.querySelectorAll('.lateral nav button').forEach(b =>
    b.dataset.secao === secao ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (secao === 'config') preencherConfig();
  desenhar();
}

function desenhar() {
  if (S.erro) {
    $('painelTitulo').textContent = 'Não foi possível carregar as licenças';
    $('painelResumo').textContent = 'Verifique a conexão e recarregue a página.';
  }
  if (S.carregado) TELAS[S.secao]();
}

const vazio = (titulo, texto, botao = '') => `<div class="vazio"><strong>${titulo}</strong>${texto}${botao ? `<br>${botao}` : ''}</div>`;

// ---------- vencimentos ----------

function desenharPainel() {
  const vivas = S.licencas.filter(l => !l.inativa);
  const porData = (a, b) => a.data_validade.localeCompare(b.data_validade);
  const vencidas = vivas.filter(l => l.sit === 'vencida').sort(porData);
  const proximas = vivas.filter(l => l.sit === 'proxima').sort(porData);
  const total = vencidas.length + proximas.length;

  $('painelTitulo').textContent = total ? `${plural(total, 'licença precisa', 'licenças precisam')} de atenção` : 'Nenhuma licença vencida ou perto de vencer';
  const estabs = new Set(vivas.map(l => normalizar(l.estabelecimento))).size;
  $('painelResumo').textContent = `${plural(vivas.length, 'licença', 'licenças')} de ${plural(estabs, 'estabelecimento', 'estabelecimentos')}. `
    + `${plural(S.empresas.filter(empresaAtiva).length, 'empresa ativa', 'empresas ativas')} no cadastro do RH.`;

  const bloco = (titulo, texto, lista, sit) => `
    <div class="folha"><header><h2>${titulo}</h2><p>${texto}</p></header>
      ${lista.length ? `<ul class="prazos">${lista.slice(0, 15).map(l => `
        <li><button data-acao="ver" data-id="${esc(l.id)}">
          <span class="quando s-${l.sit}">${prazo(diasAte(l.data_validade))}</span>
          <span><strong>${esc(l.estabelecimento)}</strong><span class="mudo">${esc(l.tipo)}</span></span>
          <span class="data">${l.sit === 'vencida' ? 'Venceu' : 'Vence'} em ${formatDate(l.data_validade)}</span>
        </button></li>`).join('')}</ul>
        ${lista.length > 15 ? `<div class="mais-linhas"><button class="btn" data-acao="filtrar" data-sit="${sit}">Ver todas as ${lista.length}</button></div>` : ''}`
      : `<div class="vazio">Nenhuma no momento.</div>`}
    </div>`;
  $('painelPrazos').innerHTML = bloco('Vencidas', plural(vencidas.length, 'licença', 'licenças'), vencidas, 'vencida')
    + bloco(`Vencem em até ${S.cfg.dias} dias`, plural(proximas.length, 'licença', 'licenças'), proximas, 'proxima');

  const abertos = S.processos.filter(p => ['aberto', 'em_analise'].includes(p.status));
  $('painelLado').innerHTML = `
    <div class="folha"><header><h2>Por tipo de licença</h2></header><ul class="linhas">${tiposEmUso().map(t => {
      const doTipo = vivas.filter(l => normalizar(l.tipo) === normalizar(t));
      const ruins = doTipo.filter(l => l.sit === 'vencida' || l.sit === 'proxima').length;
      return `<li><button data-acao="filtrar" data-tipo="${esc(t)}" title="${esc(t)}"><b>${esc(sigla(t))}</b>
        <span class="n">${ruins ? `<em>${ruins} a resolver</em>, ` : ''}${plural(doTipo.length, 'licença', 'licenças')}</span></button></li>`;
    }).join('') || '<li class="vazio">Nenhuma licença cadastrada.</li>'}</ul></div>
    <div class="folha"><header><h2>Processos em andamento</h2></header>${abertos.length ? `<ul class="linhas">${abertos.slice(0, 6).map(p => `
      <li><button data-acao="ver-processo" data-id="${esc(p.id)}"><span><b>${esc(p.numero_processo)}</b><br><span class="mudo">${esc(p.estabelecimento || 'Sem estabelecimento')}</span></span>${seloProc(p.status)}</button></li>`).join('')}</ul>`
      : '<div class="vazio">Nenhum processo aberto ou em análise.</div>'}</div>`;
}

// ---------- licenças ----------

function filtradas(ignorarSituacao = false) {
  const tipo = normalizar(S.tipo);
  return S.licencas.filter(l => (!tipo || normalizar(l.tipo) === tipo)
    && (ignorarSituacao || !S.situacao || l.sit === S.situacao) && (!S.busca || contem(l.texto, S.busca)));
}

function desenharLicencas() {
  const sel = $('filtroTipo');
  sel.innerHTML = '<option value="">Todos os tipos</option>' + tiposEmUso().map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
  sel.value = S.tipo;
  $('busca').value = S.busca;
  document.querySelectorAll('[data-acao=modo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.modo === S.modo));

  const base = filtradas(true);
  const conta = {};
  base.forEach(l => { conta[l.sit] = (conta[l.sit] || 0) + 1; });
  $('chips').innerHTML = `<button data-acao="situacao" data-sit="" aria-pressed="${!S.situacao}">Todas <span>${base.length.toLocaleString('pt-BR')}</span></button>`
    + GRAVIDADE.filter(s => conta[s] || s === S.situacao).map(s =>
      `<button data-acao="situacao" data-sit="${s}" aria-pressed="${s === S.situacao}"><i class="${s}"></i>${SITUACOES[s][1]} <span>${(conta[s] || 0).toLocaleString('pt-BR')}</span></button>`).join('');

  const lista = filtradas();
  const temFiltro = S.busca || S.tipo || S.situacao;
  if (!lista.length) {
    $('resumoLic').innerHTML = '';
    $('tabelaLic').className = 'folha';
    $('tabelaLic').innerHTML = temFiltro
      ? vazio('Nenhuma licença com esses filtros', 'Confira a busca ou mostre todas.', '<button class="btn" data-acao="limpar">Limpar filtros</button>')
      : vazio('Nenhuma licença cadastrada', 'Cadastre a primeira ou importe uma planilha.', '<button class="btn pri" data-acao="nova">Nova licença</button>');
    return;
  }
  const total = S.modo === 'mapa' ? desenharMapa(lista) : desenharLista(lista);
  $('resumoLic').innerHTML = `<span>${S.modo === 'mapa' ? plural(total, 'estabelecimento', 'estabelecimentos') + ', ' : ''}${plural(lista.length, 'licença', 'licenças')}</span>
    ${temFiltro ? '<button class="link" data-acao="limpar">Limpar filtros</button>' : ''}`;
}

const botaoMais = (total, cols) => total > S.limite
  ? `<div class="mais-linhas"><button class="btn" data-acao="mais">Mostrar mais ${Math.min(60, total - S.limite)} de ${total - S.limite}</button></div>` : '';

const porGravidade = (a, b) => GRAVIDADE.indexOf(a.sit) - GRAVIDADE.indexOf(b.sit)
  || String(b.data_validade || '').localeCompare(String(a.data_validade || ''));

function celula(itens, estab, tipo, visiveis) {
  if (!itens) return `<button class="cel sem" data-acao="nova" data-estab="${esc(estab)}" data-tipo="${esc(tipo)}" aria-label="Cadastrar ${esc(tipo)} para ${esc(estab)}" title="Cadastrar ${esc(sigla(tipo))}"><span class="traco">—</span>${icone('mais')}</button>`;
  itens.sort(porGravidade);
  const l = itens.find(i => visiveis.has(i)) || itens[0];
  const curta = l.data_validade ? lerData(l.data_validade).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';
  const texto = { vencida: `Venceu ${curta}`, proxima: `Vence ${curta}`, emdia: `Até ${curta}` }[l.sit] || SITUACOES[l.sit][0];
  const acao = itens.length > 1 ? `data-acao="estabelecimento" data-estab="${esc(estab)}"` : `data-acao="ver" data-id="${esc(l.id)}"`;
  return `<button class="cel s-${l.sit}${itens.some(i => visiveis.has(i)) ? '' : ' apagada'}" ${acao} title="${esc(tipo)}: ${SITUACOES[l.sit][0]}">${texto}${itens.length > 1 ? `<span class="mais">+${itens.length - 1}</span>` : ''}</button>`;
}

function desenharMapa(lista) {
  const visiveis = new Set(lista);
  const tipos = S.tipo ? [S.tipo] : tiposEmUso();
  const linhas = new Map();
  lista.forEach(l => { const k = normalizar(l.estabelecimento); if (!linhas.has(k)) linhas.set(k, { nome: l.estabelecimento, tipos: {} }); });
  S.licencas.forEach(l => { const r = linhas.get(normalizar(l.estabelecimento)); if (r) (r.tipos[normalizar(l.tipo)] ||= []).push(l); });
  const ordenadas = [...linhas.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  $('tabelaLic').className = 'folha rolagem mapa';
  $('tabelaLic').innerHTML = `<table><thead><tr><th scope="col">Estabelecimento</th>${tipos.map(t => `<th scope="col" title="${esc(t)}">${esc(sigla(t))}</th>`).join('')}</tr></thead>
    <tbody>${ordenadas.slice(0, S.limite).map(r => `<tr><th scope="row"><button class="nome-btn" data-acao="estabelecimento" data-estab="${esc(r.nome)}">${esc(r.nome)}</button></th>
      ${tipos.map(t => `<td data-tipo="${esc(sigla(t))}">${celula(r.tipos[normalizar(t)], r.nome, t, visiveis)}</td>`).join('')}</tr>`).join('')}</tbody></table>${botaoMais(ordenadas.length)}`;
  return ordenadas.length;
}

const COLUNAS = [['estabelecimento', 'Estabelecimento'], ['tipo', 'Tipo'], ['sit', 'Situação'], ['data_validade', 'Validade'],
  ['numero', 'Número'], ['orgao_emissor', 'Órgão emissor'], ['responsavel', 'Responsável']];

function desenharLista(lista) {
  const { campo, dir } = S.ordem;
  const ordenada = [...lista].sort((a, b) => {
    if (campo === 'sit') return dir * porGravidade(a, b);
    const x = a[campo], y = b[campo];
    if (!x || !y) return !x && !y ? 0 : x ? -1 : 1; // vazios sempre no fim
    return dir * String(x).localeCompare(String(y), 'pt-BR', { numeric: true });
  });
  $('tabelaLic').className = 'folha rolagem lista';
  $('tabelaLic').innerHTML = `<table><thead><tr>${COLUNAS.map(([c, n]) =>
    `<th scope="col"${c === campo ? ` aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button data-acao="ordenar" data-campo="${c}">${n}</button></th>`).join('')}</tr></thead>
    <tbody>${ordenada.slice(0, S.limite).map(l => `<tr data-acao="ver" data-id="${esc(l.id)}">
      <td><button class="nome-btn" data-acao="ver" data-id="${esc(l.id)}">${esc(l.estabelecimento)}</button></td>
      <td title="${esc(l.tipo)}">${esc(sigla(l.tipo))}</td><td>${selo(l)}</td><td>${formatDate(l.data_validade)}</td>
      <td>${esc(numeroVisivel(l))}</td><td>${esc(l.orgao_emissor || '—')}</td><td>${esc(l.responsavel || '—')}</td></tr>`).join('')}</tbody></table>${botaoMais(ordenada.length)}`;
  return ordenada.length;
}

const numeroVisivel = l => !l.numero || ['PENDENTE', 'DISPENSADA'].includes(l.numero) ? '—' : l.numero;

// ---------- processos e histórico ----------

function desenharProcessos() {
  const sel = $('filtroProc'), atual = sel.value;
  sel.innerHTML = '<option value="">Todas as situações</option>' + Object.entries(STATUS_PROC).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
  sel.value = atual;
  const lista = S.processos.filter(p => (!atual || p.status === atual)
    && contem(normalizar([p.numero_processo, p.estabelecimento, p.responsavel, p.descricao].join(' ')), $('buscaProc').value));
  $('tabelaProc').innerHTML = lista.length ? `<div class="lista"><table><thead><tr><th>Processo</th><th>Estabelecimento</th><th>Licença</th><th>Situação</th><th>Abertura</th><th>Previsão</th><th>Responsável</th></tr></thead>
    <tbody>${lista.map(p => `<tr data-acao="ver-processo" data-id="${esc(p.id)}"><td><button class="nome-btn" data-acao="ver-processo" data-id="${esc(p.id)}">${esc(p.numero_processo)}</button></td>
      <td>${esc(p.estabelecimento || '—')}</td><td>${esc(sigla(licencaPorId(p.documento_id)?.tipo || '—'))}</td><td>${seloProc(p.status)}</td>
      <td>${formatDate(p.data_abertura)}</td><td>${formatDate(p.data_prevista_conclusao)}</td><td>${esc(p.responsavel || '—')}</td></tr>`).join('')}</tbody></table></div>`
    : S.processos.length ? vazio('Nenhum processo com esses filtros', 'Mude a busca ou a situação.')
      : vazio('Nenhum processo cadastrado', 'Abra um processo para acompanhar um pedido no órgão.', '<button class="btn pri" data-acao="novo-processo">Novo processo</button>');
}

function desenharHistorico() {
  const lista = S.historico.filter(h => contem(normalizar([h.estabelecimento, h.tipo, h.numero, h.usuario, h.justificativa].join(' ')), $('buscaHist').value));
  $('tabelaHist').innerHTML = lista.length ? `<table><thead><tr><th>Data</th><th>Ação</th><th>Estabelecimento</th><th>Tipo</th><th>Número</th><th>Justificativa</th><th>Usuário</th></tr></thead>
    <tbody>${lista.map(h => `<tr><td>${new Date(h.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${h.acao === 'inativacao' ? 'Inativação' : esc(h.acao)}</td>
      <td><b>${esc(h.estabelecimento)}</b></td><td title="${esc(h.tipo)}">${esc(sigla(h.tipo || '—'))}</td><td>${esc(numeroVisivel(h))}</td>
      <td style="white-space:pre-line;min-width:260px">${esc(h.justificativa)}</td><td>${esc(h.usuario || '—')}</td></tr>`).join('')}</tbody></table>`
    : S.historico.length ? vazio('Nada encontrado no histórico', 'Mude os termos da busca.') : vazio('Nenhuma inativação registrada', 'Quando uma licença for inativada, a justificativa aparece aqui.');
}

// ============================================
// RELATÓRIOS (tela e exportação usam os mesmos dados)
// ============================================

const porcento = (n, total) => total ? (n / total * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '0%';

function dadosRelatorios() {
  const vivas = S.licencas.filter(l => !l.inativa);
  const agrupar = chave => {
    const m = new Map();
    vivas.forEach(l => { const k = chave(l); if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
    return [...m].sort((a, b) => b[1].length - a[1].length);
  };
  const conta = (ls, s) => ls.filter(l => l.sit === s).length;
  const regulares = ls => ls.filter(l => REGULARES.includes(l.sit)).length;
  const sits = GRAVIDADE.filter(s => s !== 'inativa');
  const vencendo = vivas.filter(l => l.data_validade && !['dispensada', 'emissao'].includes(l.sit))
    .map(l => ({ l, dias: diasAte(l.data_validade) })).filter(x => x.dias >= 0 && x.dias <= S.diasRelatorio).sort((a, b) => a.dias - b.dias);
  const hoje = new Date();
  const meses = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - 11 + i, 1);
    const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { nome: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '/' + String(d.getFullYear()).slice(2), n: vivas.filter(l => String(l.data_emissao || '').startsWith(chave)).length };
  });
  return {
    situacao: { title: 'Situação das licenças', headers: ['Situação', 'Quantidade', 'Percentual'],
      rows: sits.map(s => [SITUACOES[s][1], conta(vivas, s), porcento(conta(vivas, s), vivas.length)]) },
    tipo: { title: 'Licenças por tipo', headers: ['Tipo', 'Total', ...sits.map(s => SITUACOES[s][1])],
      rows: agrupar(l => l.tipo).map(([t, ls]) => [t, ls.length, ...sits.map(s => conta(ls, s))]) },
    vencendo: { title: `Vencem nos próximos ${S.diasRelatorio} dias`, headers: ['Estabelecimento', 'Tipo', 'Número', 'Validade', 'Dias'],
      rows: vencendo.map(({ l, dias }) => [l.estabelecimento, l.tipo, numeroVisivel(l), formatDate(l.data_validade), dias]), ids: vencendo.map(x => x.l.id) },
    vencidos: { title: 'Estabelecimentos com licenças vencidas', headers: ['Estabelecimento', 'Vencidas', 'Tipos'],
      rows: agrupar(l => l.sit === 'vencida' ? l.estabelecimento : null).filter(([k]) => k !== null).map(([k, ls]) => [k, ls.length, ls.map(l => sigla(l.tipo)).join(', ')]) },
    orgao: { title: 'Regularidade por órgão emissor', headers: ['Órgão emissor', 'Total', 'Regulares', 'Taxa'],
      rows: agrupar(l => l.orgao_emissor || 'Não informado').map(([o, ls]) => [o, ls.length, regulares(ls), porcento(regulares(ls), ls.length)]) },
    meses: { title: 'Licenças emitidas nos últimos 12 meses', headers: ['Mês', 'Emitidas'], rows: meses.map(m => [m.nome, m.n]) },
    processos: { title: 'Processos por situação', headers: ['Situação', 'Quantidade', 'Percentual'],
      rows: Object.entries(STATUS_PROC).map(([k, [n]]) => { const q = S.processos.filter(p => p.status === k).length; return [n, q, porcento(q, S.processos.length)]; }).filter(r => r[1]) },
  };
}

function desenharRelatorios() {
  const r = dadosRelatorios();
  const sits = GRAVIDADE.filter(s => s !== 'inativa');
  const numero = v => typeof v === 'number' || /^[\d.,]+%$/.test(v);
  const tabela = (s, vaziaTexto) => s.rows.length ? `<div class="rolagem"><table><thead><tr>${s.headers.map((h, i) => `<th${numero(s.rows[0][i]) ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead>
    <tbody>${s.rows.map(l => `<tr>${l.map((v, i) => `<td class="${numero(s.rows[0][i]) ? 'num ' : ''}${String(v).length < 16 ? 'curto' : ''}">${typeof v === 'number' ? v.toLocaleString('pt-BR') : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<div class="vazio">${vaziaTexto}</div>`;
  const folha = (s, corpo, classe = '', extra = '') => `<div class="folha ${classe}"><header><h2>${s.title}</h2>${extra}</header>${corpo}</div>`;
  const maior = Math.max(1, ...r.meses.rows.map(m => m[1]));

  $('relatorios').innerHTML =
    folha(r.tipo, `<div class="legenda">${sits.map(s => `<span><i class="b-${s}"></i>${SITUACOES[s][1]}</span>`).join('')}</div>
      <div class="rolagem"><table><thead><tr><th>Tipo</th><th class="num">Total</th><th style="width:45%">Distribuição</th><th class="num">A resolver</th></tr></thead><tbody>${r.tipo.rows.map(([t, total, ...ns]) => `
        <tr><td title="${esc(t)}">${esc(sigla(t))}</td><td class="num">${total}</td>
        <td><div class="barra" role="img" aria-label="${ns.map((n, i) => n ? `${SITUACOES[sits[i]][1]}: ${n}` : '').filter(Boolean).join(', ')}">${ns.map((n, i) => n ? `<i class="b-${sits[i]}" style="width:${n / total * 100}%;min-width:3px" title="${SITUACOES[sits[i]][1]}: ${n}"></i>` : '').join('')}</div></td>
        <td class="num">${ns[0] + ns[1]}</td></tr>`).join('')}</tbody></table></div>`, 'inteiro')
    + folha(r.vencendo, tabela(r.vencendo, 'Nenhuma licença vence nesse período.'), 'inteiro',
      `<label class="dias">Próximos <input type="number" id="diasRelatorio" min="1" max="365" value="${S.diasRelatorio}"> dias</label>`)
    + folha(r.situacao, tabela(r.situacao, 'Sem dados.'))
    + folha(r.meses, `<div class="corpo"><div class="meses">${r.meses.rows.map(([m, n]) => `<div><b>${n || ''}</b><i style="height:${n / maior * 72}%"></i>${m}</div>`).join('')}</div></div>`)
    + folha(r.vencidos, tabela(r.vencidos, 'Nenhum estabelecimento com licença vencida.'))
    + folha(r.orgao, tabela(r.orgao, 'Sem dados.'))
    + folha(r.processos, tabela(r.processos, 'Nenhum processo cadastrado.'), 'inteiro');
}

function csvEscapeField(value) {
  const str = String(value ?? '');
  return /[",\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
}

function exportar(formato) {
  const secoes = Object.values(dadosRelatorios());
  const nome = `relatorios-licencas-${new Date().toLocaleDateString('sv')}`;
  if (formato === 'csv') {
    const linhas = secoes.flatMap(s => [`## ${s.title}`, s.headers.map(csvEscapeField).join(','),
      ...(s.rows.length ? s.rows.map(r => r.map(csvEscapeField).join(',')) : ['(sem dados)']), '']);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
    a.download = nome + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    return;
  }
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const M = 10, largura = doc.internal.pageSize.getWidth(), altura = doc.internal.pageSize.getHeight();
  const faixa = () => {
    doc.setFillColor(139, 58, 58);
    doc.roundedRect(M, M, largura - M * 2, 16, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13); doc.setFont('helvetica', 'bold');
    doc.text('Controle de Licenças: relatórios', M + 4, M + 10);
    doc.setFontSize(8); doc.setFont('helvetica', 'normal');
    doc.text('Gerado em ' + new Date().toLocaleDateString('pt-BR'), largura - M - 4, M + 10, { align: 'right' });
  };
  faixa();
  let y = M + 24;
  secoes.forEach(s => {
    if (y > altura - 40) { doc.addPage(); faixa(); y = M + 24; }
    doc.setTextColor(44, 62, 80);
    doc.setFontSize(11); doc.setFont('helvetica', 'bold');
    doc.text(s.title, M, y);
    if (!s.rows.length) {
      doc.setFontSize(9); doc.setFont('helvetica', 'normal');
      doc.text('Sem dados.', M, y + 6);
      y += 16;
      return;
    }
    doc.autoTable({ head: [s.headers], body: s.rows, startY: y + 3, margin: { left: M, right: M },
      styles: { fontSize: 8, cellPadding: 1.6, textColor: [44, 62, 80] }, headStyles: { fillColor: [139, 58, 58], textColor: 255 }, theme: 'striped' });
    y = doc.lastAutoTable.finalY + 10;
  });
  doc.save(nome + '.pdf');
}

// ============================================
// LICENÇAS: ver, cadastrar, editar, inativar, excluir
// ============================================

const ficha = pares => `<dl class="ficha">${pares.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v || '—')}</dd>`).join('')}</dl>`;

function verLicenca(id) {
  const l = licencaPorId(id);
  if (!l) return avisar('Essa licença não está mais disponível.', 'erro');
  const procs = S.processos.filter(p => p.documento_id === l.id);
  const comDatas = !['dispensada', 'emissao'].includes(l.tipo_operacao);
  abrirGaveta(l.estabelecimento, `
    <div>${selo(l)}${comDatas && l.data_validade && !l.inativa ? ` <span class="mudo">${prazo(diasAte(l.data_validade))}</span>` : ''}</div>
    ${ficha([['Tipo', l.tipo], ['Operação', OPERACOES[l.tipo_operacao] || 'Renovação'],
      ...(comDatas ? [['Número', numeroVisivel(l)], ['Emissão', formatDate(l.data_emissao)], ['Validade', formatDate(l.data_validade)]] : []),
      ['Empresa', empresaPorId(l.empresa_id)?.nome_empresa || 'Não vinculada'], ['Órgão emissor', l.orgao_emissor], ['Responsável', l.responsavel], ['Observações', l.observacoes],
      ...(l.inativa ? [['Motivo da inativação', l.motivo_inativacao]] : [])])}
    <h3 class="sub">Processos</h3>
    ${procs.length ? `<ul class="do-estab">${procs.map(p => `<li><button class="link" data-acao="ver-processo" data-id="${esc(p.id)}">${esc(p.numero_processo)}</button>${seloProc(p.status)}</li>`).join('')}</ul>`
      : '<p class="mudo">Nenhum processo para esta licença.</p>'}
    <div class="rodape baixo">
      ${l.inativa ? '' : `<button class="btn pri" data-acao="editar" data-id="${esc(l.id)}">Editar</button>
        <button class="btn" data-acao="novo-processo" data-id="${esc(l.id)}">Abrir processo</button>
        <button class="btn" data-acao="inativar" data-id="${esc(l.id)}">Inativar</button>`}
      <button class="btn perigo fim" data-acao="excluir" data-id="${esc(l.id)}">Excluir</button>
    </div>`);
}

function verEstabelecimento(nome) {
  const dele = S.licencas.filter(l => normalizar(l.estabelecimento) === normalizar(nome)).sort(porGravidade);
  const faltam = tiposEmUso().filter(t => !dele.some(l => normalizar(l.tipo) === normalizar(t)));
  abrirGaveta(nome, `<ul class="do-estab">${dele.map(l => `<li><span><button class="link" data-acao="ver" data-id="${esc(l.id)}">${esc(l.tipo)}</button>
      ${l.data_validade ? `<br><span class="mudo">Validade ${formatDate(l.data_validade)}</span>` : ''}</span>${selo(l)}</li>`).join('')}</ul>
    ${faltam.length ? `<h3 class="sub">Sem licença cadastrada</h3><ul class="do-estab">${faltam.map(t => `<li><span>${esc(t)}</span>
      <button class="btn" data-acao="nova" data-estab="${esc(nome)}" data-tipo="${esc(t)}">Cadastrar</button></li>`).join('')}</ul>` : ''}
    <div class="rodape baixo"><button class="btn pri" data-acao="nova" data-estab="${esc(nome)}">Nova licença</button></div>`);
}

function formLicenca(l, inicial = {}) {
  const d = l || inicial;
  const op = l ? (l.tipo_operacao || 'renovacao') : '';
  const tipos = todosOsTipos();
  const num = l && numeroVisivel(l) !== '—' ? l.numero : '';
  const escolha = (v, nome, dica) => `<label><input type="radio" name="operacao" value="${v}" required${op === v ? ' checked' : ''}><b>${nome}</b><small>${dica}</small></label>`;
  abrirGaveta(l ? 'Editar licença' : 'Nova licença', `
    <form class="form" data-form="licenca" data-id="${esc(l?.id)}">
      <div class="campo"><label class="rotulo" for="fEmpresa">Empresa <span class="opc">(opcional)</span></label>
        <div class="junto"><input id="fEmpresa" name="empresaNome" readonly placeholder="Nenhuma empresa vinculada" value="${esc(empresaPorId(d.empresa_id)?.nome_empresa)}">
          <input type="hidden" name="empresa_id" value="${esc(d.empresa_id)}"><button type="button" class="btn" data-acao="buscar-empresa">Buscar</button></div></div>
      <label class="campo"><span>Estabelecimento</span><input name="estabelecimento" required value="${esc(d.estabelecimento)}"></label>
      <label class="campo"><span>Tipo de licença</span><select name="tipo" required><option value="">Selecione</option>${tipos.map(t =>
        `<option value="${esc(t)}"${normalizar(t) === normalizar(d.tipo) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <fieldset class="campo"><legend class="rotulo">Operação</legend><div class="escolhas">
        ${escolha('renovacao', 'Renovação', 'Já tem número e validade')}${escolha('emissao', 'Emissão', 'Pedido feito, aguardando o órgão')}${escolha('dispensada', 'Dispensada', 'O órgão não exige licença')}</div></fieldset>
      <label class="campo c2 com-datas"><span>Número</span><input name="numero" value="${esc(num)}"></label>
      <label class="campo c2 com-datas"><span>Emissão</span><input type="date" name="data_emissao" value="${esc(l?.data_emissao)}"></label>
      <label class="campo c2 com-datas"><span>Validade</span><input type="date" name="data_validade" value="${esc(l?.data_validade)}"></label>
      <label class="campo c3"><span>Órgão emissor <span class="opc">(opcional)</span></span><input name="orgao_emissor" value="${esc(l?.orgao_emissor)}"></label>
      <label class="campo c3"><span>Responsável <span class="opc">(opcional)</span></span><input name="responsavel" value="${esc(l?.responsavel)}"></label>
      <label class="campo"><span>Observações <span class="opc">(opcional)</span></span><textarea name="observacoes">${esc(l?.observacoes)}</textarea></label>
      <p class="erro-form" role="alert"></p>
      <div class="rodape"><button class="btn pri">${l ? 'Salvar alterações' : 'Salvar licença'}</button><button type="button" class="btn" data-acao="fechar">Cancelar</button></div>
    </form>`);
  ajustarCamposLicenca();
  if (!l && inicial.estabelecimento) $('gavetaCorpo').querySelector('[name=operacao]').focus();
}

function ajustarCamposLicenca() {
  const f = $('gavetaCorpo').querySelector('[data-form=licenca]');
  const l = licencaPorId(f.dataset.id);
  const mostra = f.elements.operacao.value === 'renovacao';
  f.querySelectorAll('.com-datas').forEach(c => { c.hidden = !mostra; });
  // Licenças importadas podem não ter número ou emissão: não travar a edição por isso
  ['numero', 'data_emissao', 'data_validade'].forEach(n => { f.elements[n].required = mostra && (!l || !!l[n]); });
}

async function salvarLicenca(f) {
  const v = Object.fromEntries(new FormData(f));
  const original = licencaPorId(f.dataset.id);
  const comDatas = v.operacao === 'renovacao';
  if (comDatas && v.data_emissao && v.data_validade && v.data_validade < v.data_emissao) {
    throw new Error('A validade não pode ser anterior à emissão.');
  }
  const texto = n => String(v[n] || '').trim() || null;
  const dados = {
    empresa_id: v.empresa_id || null,
    estabelecimento: v.estabelecimento.trim(),
    tipo: v.tipo,
    numero: comDatas ? texto('numero') : (v.operacao === 'emissao' ? 'PENDENTE' : 'DISPENSADA'),
    data_emissao: comDatas ? v.data_emissao || null : null,
    data_validade: comDatas ? v.data_validade || null : null,
    orgao_emissor: texto('orgao_emissor'),
    responsavel: texto('responsavel'),
    observacoes: texto('observacoes'),
  };
  // Operação em branco (importação) continua em branco se nada mudou; alvarás não têm essa coluna
  if (original?.tabela !== 'alvaras') dados.tipo_operacao = original && !original.tipo_operacao && comDatas ? null : v.operacao;

  const { error } = original
    ? await supabaseClient.from(original.tabela).update(dados).eq('id', original.id)
    : await supabaseClient.from('licencas').insert([dados]);
  if (error) throw error;
  avisar(original ? 'Alterações salvas.' : 'Licença salva.', 'sucesso');
  closeModal();
  sincronizarTudo();
}

function formInativar(id) {
  const l = licencaPorId(id);
  abrirGaveta('Inativar licença', `<form class="form" data-form="inativar" data-id="${esc(id)}">
    <p class="campo"><b>${esc(l.estabelecimento)}</b><br>${esc(l.tipo)}</p>
    <p class="campo mudo">Ela continua na lista como inativa, deixa de gerar alertas e a justificativa fica no Histórico.</p>
    <label class="campo"><span>Justificativa</span><textarea name="justificativa" required minlength="10" rows="5" autofocus></textarea><small>Mínimo de 10 caracteres.</small></label>
    <p class="erro-form" role="alert"></p>
    <div class="rodape"><button class="btn pri">Inativar licença</button><button type="button" class="btn" data-acao="ver" data-id="${esc(id)}">Cancelar</button></div></form>`);
}

async function inativar(f) {
  const l = licencaPorId(f.dataset.id);
  const justificativa = f.elements.justificativa.value.trim();
  if (justificativa.length < 10) throw new Error('Escreva uma justificativa com pelo menos 10 caracteres.');
  const { error } = await supabaseClient.rpc('fn_inativar_licenca', { p_tabela: l.tabela, p_id: l.id, p_justificativa: justificativa });
  if (error) throw error;
  avisar('Licença inativada.', 'sucesso');
  closeModal();
  sincronizarTudo();
}

async function excluir(tabela, id, nome) {
  if (!await confirmar('Excluir este registro?', `${nome} deixará de aparecer na ferramenta.`, 'Excluir')) return;
  try {
    const { error } = await supabaseClient.from(tabela).delete().eq('id', id);
    if (error) throw error;
    // O DELETE do Supabase não falha quando a RLS bloqueia (0 linhas afetadas): confirma que saiu.
    const { data, error: erroConferir } = await supabaseClient.from(tabela).select('id').eq('id', id).eq('ativo', true).maybeSingle();
    if (erroConferir) throw erroConferir;
    if (data) throw new Error('Você não tem permissão para excluir. Peça ao administrador em Editar Acesso, Controle de Licenças, Excluir.');
    avisar('Registro excluído.', 'sucesso');
    closeModal();
    sincronizarTudo();
  } catch (error) {
    console.error('Erro ao excluir:', error);
    avisar('Não foi possível excluir. ' + (error.message || error), 'erro');
  }
}

// ---------- seletor com busca (empresas e licenças) ----------

let _seletor = { itens: [], escolher: null };
function abrirSeletor(titulo, dica, itens, escolher) {
  _seletor = { itens: itens.map(i => ({ ...i, texto: normalizar(i.titulo + ' ' + i.sub) })), escolher };
  $('seletorTitulo').textContent = titulo;
  $('seletorBusca').placeholder = dica;
  $('seletorBusca').value = '';
  filtrarSeletor();
  $('seletor').showModal();
  $('seletorBusca').focus();
}
function filtrarSeletor() {
  const achados = _seletor.itens.filter(i => contem(i.texto, $('seletorBusca').value));
  $('seletorLista').innerHTML = achados.slice(0, 40).map(i => `<li><button data-acao="escolher" data-id="${esc(i.id)}">${esc(i.titulo)}<small>${esc(i.sub)}</small></button></li>`).join('')
    + (achados.length > 40 ? `<li class="vazio">Mais ${achados.length - 40}. Continue digitando para filtrar.</li>` : achados.length ? '' : '<li class="vazio">Nada encontrado.</li>');
}

function buscarEmpresa() {
  abrirSeletor('Vincular empresa', 'Nome, código ou CNPJ', S.empresas.filter(empresaAtiva).map(e =>
    ({ id: e.id, titulo: e.nome_empresa || '', sub: [e.codigo_empresa && `Código ${e.codigo_empresa}`, e.cnpj && `CNPJ ${e.cnpj}`].filter(Boolean).join(', ') })), id => {
    const f = $('gavetaCorpo').querySelector('form'), e = empresaPorId(id);
    f.elements.empresa_id.value = id;
    f.elements.empresaNome.value = e.nome_empresa;
    if (!f.elements.estabelecimento.value) f.elements.estabelecimento.value = e.nome_empresa;
  });
}

function buscarLicenca() {
  abrirSeletor('Escolher licença', 'Estabelecimento ou tipo', S.licencas.filter(l => !l.inativa)
    .sort((a, b) => a.estabelecimento.localeCompare(b.estabelecimento, 'pt-BR'))
    .map(l => ({ id: l.id, titulo: l.estabelecimento, sub: `${l.tipo}, ${SITUACOES[l.sit][0].toLowerCase()}` })), id => {
    const f = $('gavetaCorpo').querySelector('form'), l = licencaPorId(id);
    f.elements.documento_id.value = id;
    f.elements.documentoNome.value = `${l.estabelecimento}, ${sigla(l.tipo)}`;
  });
}

// ============================================
// PROCESSOS
// ============================================

async function verProcesso(id) {
  const p = S.processos.find(x => x.id === id);
  if (!p) return avisar('Esse processo não está mais disponível.', 'erro');
  const l = licencaPorId(p.documento_id);
  abrirGaveta(`Processo ${p.numero_processo}`, `<div>${seloProc(p.status)}</div>
    ${ficha([['Estabelecimento', p.estabelecimento], ['Licença', l?.tipo], ['Abertura', formatDate(p.data_abertura)], ['Previsão', formatDate(p.data_prevista_conclusao)],
      ['Responsável', p.responsavel], ['Descrição', p.descricao], ['Observações', p.observacoes]])}
    <h3 class="sub">Andamento</h3><ul class="tempo" id="andamento"><li class="mudo">Carregando…</li></ul>
    <div class="rodape baixo"><button class="btn pri" data-acao="editar-processo" data-id="${esc(id)}">Atualizar processo</button>
      ${l ? `<button class="btn" data-acao="ver" data-id="${esc(l.id)}">Ver licença</button>` : ''}
      <button class="btn perigo fim" data-acao="excluir-processo" data-id="${esc(id)}">Excluir</button></div>`);
  const lista = $('andamento');
  const { data, error } = await supabaseClient.from('andamento_processos').select('*').eq('processo_id', id).order('data_mudanca', { ascending: false });
  if (error) console.error('Erro ao carregar andamento:', error);
  const nome = s => STATUS_PROC[s]?.[0] || s;
  lista.innerHTML = error ? '<li>Não foi possível carregar o andamento.</li>' : (data || []).map(a => `<li><b>${a.status_anterior ? `${esc(nome(a.status_anterior))} para ${esc(nome(a.status_novo))}` : esc(nome(a.status_novo))}</b>
    <br><span class="mudo">${formatDate(a.data_mudanca)}${a.responsavel ? `, ${esc(a.responsavel)}` : ''}</span>${a.observacao ? `<br>${esc(a.observacao)}` : ''}</li>`).join('') || '<li class="mudo">Nenhuma movimentação registrada.</li>';
}

function formProcesso(p, licencaId) {
  const l = licencaPorId(licencaId);
  abrirGaveta(p ? `Atualizar processo ${p.numero_processo}` : 'Novo processo', `<form class="form" data-form="processo" data-id="${esc(p?.id)}">
    ${p ? '' : `<div class="campo"><label class="rotulo" for="fDoc">Licença</label><div class="junto"><input id="fDoc" name="documentoNome" readonly placeholder="Escolha a licença deste processo" value="${esc(l ? `${l.estabelecimento}, ${sigla(l.tipo)}` : '')}">
      <input type="hidden" name="documento_id" value="${esc(l?.id)}"><button type="button" class="btn" data-acao="buscar-licenca">Buscar</button></div></div>`}
    <label class="campo c3"><span>Número do processo</span><input name="numero_processo" required value="${esc(p?.numero_processo)}"></label>
    <label class="campo c3"><span>Situação</span><select name="status" required>${Object.entries(STATUS_PROC).map(([k, [n]]) => `<option value="${k}"${k === (p?.status || 'aberto') ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="campo c3"><span>Abertura</span><input type="date" name="data_abertura" required value="${esc(p ? p.data_abertura : new Date().toLocaleDateString('sv'))}"></label>
    <label class="campo c3"><span>Previsão de conclusão <span class="opc">(opcional)</span></span><input type="date" name="data_prevista_conclusao" value="${esc(p?.data_prevista_conclusao)}"></label>
    <label class="campo"><span>Responsável</span><input name="responsavel" required value="${esc(p?.responsavel)}"></label>
    <label class="campo"><span>Descrição <span class="opc">(opcional)</span></span><textarea name="descricao">${esc(p?.descricao)}</textarea></label>
    <label class="campo"><span>Observações <span class="opc">(opcional)</span></span><textarea name="observacoes">${esc(p?.observacoes)}</textarea>${p ? '<small>Se a situação mudar, este texto também entra no andamento.</small>' : ''}</label>
    <p class="erro-form" role="alert"></p>
    <div class="rodape"><button class="btn pri">${p ? 'Salvar alterações' : 'Salvar processo'}</button><button type="button" class="btn" data-acao="fechar">Cancelar</button></div></form>`);
}

async function salvarProcesso(f) {
  const v = Object.fromEntries(new FormData(f));
  const original = S.processos.find(p => p.id === f.dataset.id);
  const dados = {
    numero_processo: v.numero_processo.trim(), status: v.status, data_abertura: v.data_abertura,
    data_prevista_conclusao: v.data_prevista_conclusao || null, responsavel: v.responsavel.trim(),
    descricao: v.descricao.trim() || null, observacoes: v.observacoes.trim() || null,
  };
  if (!dados.numero_processo || !dados.responsavel) throw new Error('Preencha o número do processo e o responsável.');
  let id = original?.id, anterior = null;
  if (original) {
    const { data: atual, error: erroAtual } = await supabaseClient.from('processos').select('status').eq('id', id).single();
    if (erroAtual) throw erroAtual;
    anterior = atual.status;
    const { error } = await supabaseClient.from('processos').update(dados).eq('id', id);
    if (error) throw error;
  } else {
    const l = licencaPorId(v.documento_id);
    if (!l) throw new Error('Escolha a licença deste processo.');
    const { data, error } = await supabaseClient.from('processos')
      .insert([{ ...dados, documento_id: l.id, tipo_documento: l.tabela, estabelecimento: l.estabelecimento }]).select();
    if (error) throw error;
    id = data?.[0]?.id;
  }
  if (id && anterior !== dados.status) {
    const { error } = await supabaseClient.from('andamento_processos').insert([{ processo_id: id, status_anterior: anterior,
      status_novo: dados.status, responsavel: dados.responsavel, observacao: original ? dados.observacoes : 'Processo criado' }]);
    if (error) { console.error('Erro ao registrar andamento:', error); avisar('Processo salvo, mas o andamento não foi registrado.', 'erro'); }
  }
  avisar(original ? 'Alterações salvas.' : 'Processo salvo.', 'sucesso');
  closeModal();
  sincronizarTudo();
}

// ============================================
// CONFIGURAÇÕES
// ============================================

// Ficam em configuracoes_licencas (chave/valor) porque a Edge Function diária
// alerta-licencas-vencimento lê os mesmos valores.
async function carregarConfig() {
  const { data, error } = await supabaseClient.from('configuracoes_licencas').select('chave, valor');
  if (error) { console.error('Erro ao carregar configurações:', error); return; }
  const c = Object.fromEntries((data || []).map(r => [r.chave, r.valor]));
  S.cfg = { dias: parseInt(c.dias_alerta, 10) || 30, emails: c.emails_alerta || '', ativo: c.alertas_ativado === undefined || c.alertas_ativado === 'true' };
  S.diasRelatorio = S.cfg.dias;
}

function preencherConfig() {
  const f = document.querySelector('[data-form=config]');
  f.elements.ativo.checked = S.cfg.ativo;
  f.elements.dias.value = S.cfg.dias;
  f.elements.emails.value = S.cfg.emails;
}

async function salvarConfig(f) {
  const dias = parseInt(f.elements.dias.value, 10), emails = f.elements.emails.value.trim(), ativo = f.elements.ativo.checked;
  if (!(dias >= 1 && dias <= 365)) throw new Error('Informe de 1 a 365 dias.');
  if (ativo && !emails) throw new Error('Informe ao menos um e-mail ou desmarque o envio de alertas.');
  const { error } = await supabaseClient.from('configuracoes_licencas').upsert([
    { chave: 'alertas_ativado', valor: String(ativo) }, { chave: 'dias_alerta', valor: String(dias) }, { chave: 'emails_alerta', valor: emails },
  ], { onConflict: 'chave' });
  if (error) throw error;
  S.cfg = { dias, emails, ativo };
  S.licencas.forEach(l => { l.sit = situacao(l); });
  avisar('Configurações salvas.', 'sucesso');
}

function desenharConfig() {
  $('tipos').innerHTML = S.tipos.map(t => `<li>${esc(t.nome)}<button class="quadrado" data-acao="remover-tipo" data-id="${esc(t.id)}" aria-label="Remover ${esc(t.nome)}" title="Remover">${icone('fechar')}</button></li>`).join('')
    || '<li class="mudo">Nenhum tipo cadastrado.</li>';
}

async function salvarTipo(f) {
  const nome = f.elements.nome.value.trim();
  if (!nome) return;
  const { error } = await supabaseClient.from('tipos_licenca').insert([{ nome }]);
  if (error) return avisar(String(error.message).includes('duplicate') ? 'Esse tipo já existe ou foi removido antes.' : 'Não foi possível adicionar. ' + error.message, 'erro');
  f.reset();
  avisar('Tipo adicionado.', 'sucesso');
  recarregar();
}

async function removerTipo(id) {
  const t = S.tipos.find(x => x.id === id);
  if (!await confirmar('Remover este tipo?', `"${t.nome}" sai das opções do cadastro. As licenças que já usam esse tipo continuam iguais.`, 'Remover')) return;
  const { error } = await supabaseClient.from('tipos_licenca').update({ ativo: false }).eq('id', id);
  if (error) return avisar('Não foi possível remover. ' + error.message, 'erro');
  avisar('Tipo removido.', 'sucesso');
  recarregar();
}

// ============================================
// IMPORTAÇÃO EXCEL
// ============================================

function baixarModeloLicencas() {
  const ws = XLSX.utils.aoa_to_sheet([
    ['tipo_operacao', 'estabelecimento', 'tipo', 'numero', 'data_emissao', 'data_validade', 'orgao_emissor', 'responsavel', 'observacoes', 'empresa'],
    ['renovacao', 'Unidade Centro', 'Licença Sanitária', 'LS-001', '01/01/2024', '01/01/2025', 'Vigilância Sanitária', 'João Silva', 'Renovação anual', 'Nome da Empresa (rh_empresas)'],
    ['emissao', 'Unidade Norte', 'Licença Ambiental', '', '', '', 'IBAMA', 'Maria Souza', 'Em processo de emissão', ''],
    ['dispensada', 'Unidade Sul', 'Polícia Civil', '', '', '', '', '', '', ''],
  ]);
  ws['!cols'] = [12, 20, 22, 14, 14, 14, 22, 18, 28, 26].map(w => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Licenças');
  XLSX.writeFile(wb, 'modelo_importacao_licencas.xlsx');
}

function parseDateExcel(val) {
  if (!val) return null;
  if (typeof val === 'number') { // número serial do Excel
    return new Date(Math.round((val - 25569) * 86400 * 1000)).toISOString().split('T')[0];
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

// Identifica uma licença pelo conteúdo: duas com todos os campos iguais são a mesma
// (ignora maiúsculas, espaços nas pontas e vazio x nulo x "Não informado").
function chaveLicenca(l) {
  const n = v => {
    const t = String(v ?? '').trim().toLowerCase();
    return t === 'não informado' ? '' : t;
  };
  return JSON.stringify([l.empresa_id, l.estabelecimento, l.tipo, l.tipo_operacao, l.numero,
    l.data_emissao, l.data_validade, l.orgao_emissor, l.responsavel, l.observacoes].map(n));
}

// Separa o que é novo do que já está cadastrado (inclusive inativas) ou repetido na planilha.
async function separarRepetidas(licencas) {
  const { data, error } = await buscarTodos(() => supabaseClient.from('licencas').select('*').eq('ativo', true));
  if (error) throw new Error('não foi possível conferir as licenças já cadastradas');
  const cadastradas = new Set(data.map(chaveLicenca));
  const vistas = new Set();
  const novas = [];
  let jaCadastradas = 0, repetidasNaPlanilha = 0;
  for (const l of licencas) {
    const chave = chaveLicenca(l);
    if (vistas.has(chave)) { repetidasNaPlanilha++; continue; }
    vistas.add(chave);
    if (cadastradas.has(chave)) { jaCadastradas++; continue; }
    novas.push(l);
  }
  return { novas, jaCadastradas, repetidasNaPlanilha };
}

let _importacao = null;
async function importarExcelLicencas(file) {
  try {
    if (!window.XLSX) throw new Error('o leitor de Excel não carregou; recarregue a página');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
    if (!rows.length) throw new Error('a planilha está vazia');

    const empresas = new Map(S.empresas.filter(empresaAtiva).map(e => [String(e.nome_empresa || '').trim().toLowerCase(), e.id]));
    if (!empresas.size && rows.some(r => String(r.empresa || '').trim())) throw new Error('não foi possível carregar o cadastro de empresas');

    const licencas = [];
    let invalidas = 0;
    for (const r of rows) {
      const campo = n => String(r[n] || '').trim();
      if (!campo('estabelecimento') || !campo('tipo')) { invalidas++; continue; }
      const op = campo('tipo_operacao').toLowerCase();
      const semDatas = op === 'emissao' || op === 'dispensada';
      licencas.push({
        empresa_id: empresas.get(campo('empresa').toLowerCase()) || null,
        estabelecimento: campo('estabelecimento'),
        tipo: campo('tipo'),
        tipo_operacao: OPERACOES[op] ? op : null,
        numero: op === 'emissao' ? 'PENDENTE' : op === 'dispensada' ? 'DISPENSADA' : campo('numero') || null,
        data_emissao: semDatas ? null : parseDateExcel(r.data_emissao),
        data_validade: semDatas ? null : parseDateExcel(r.data_validade),
        orgao_emissor: campo('orgao_emissor') || null,
        responsavel: campo('responsavel') || null,
        observacoes: campo('observacoes') || null,
      });
    }

    const previa = await separarRepetidas(licencas);
    _importacao = { licencas, linhas: rows.length };
    const avisos = [];
    if (previa.jaCadastradas) avisos.push(`${plural(previa.jaCadastradas, 'licença já cadastrada será ignorada', 'licenças já cadastradas serão ignoradas')}.`);
    if (previa.repetidasNaPlanilha) avisos.push(`${plural(previa.repetidasNaPlanilha, 'linha repetida na própria planilha será ignorada', 'linhas repetidas na própria planilha serão ignoradas')}.`);
    if (invalidas) avisos.push(`${plural(invalidas, 'linha sem estabelecimento ou tipo será ignorada', 'linhas sem estabelecimento ou tipo serão ignoradas')}.`);
    const n = previa.novas.length;
    abrirGaveta(n ? `Importar ${plural(n, 'licença nova', 'licenças novas')}` : 'Nenhuma licença nova para importar', `
      ${avisos.length ? `<div class="avisos">${avisos.join('<br>')}</div>` : ''}
      ${n ? `${n > 20 ? '<p class="mudo" style="margin-bottom:10px">Mostrando as 20 primeiras.</p>' : ''}<div class="folha rolagem"><table><thead><tr><th>Estabelecimento</th><th>Tipo</th><th>Operação</th><th>Número</th><th>Emissão</th><th>Validade</th><th>Empresa</th></tr></thead>
        <tbody>${previa.novas.slice(0, 20).map(l => `<tr><td>${esc(l.estabelecimento)}</td><td>${esc(l.tipo)}</td><td>${OPERACOES[l.tipo_operacao] || '—'}</td><td>${esc(numeroVisivel(l))}</td>
          <td>${formatDate(l.data_emissao)}</td><td>${formatDate(l.data_validade)}</td><td>${esc(empresaPorId(l.empresa_id)?.nome_empresa || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<p>Tudo o que está nesta planilha já foi cadastrado ou está incompleto.</p>'}
      <div class="rodape baixo">${n ? `<button class="btn pri" data-acao="confirmar-importacao">Importar ${plural(n, 'licença', 'licenças')}</button><button class="btn" data-acao="fechar">Cancelar</button>` : '<button class="btn" data-acao="fechar">Fechar</button>'}</div>`, true);
  } catch (err) {
    console.error('Erro ao importar Excel:', err);
    avisar(`Importação não concluída: ${err.message}.`, 'erro');
  }
}

async function confirmarImportacao(botao) {
  const { licencas, linhas } = _importacao;
  let ok = 0, falhas = 0;
  botao.disabled = true;
  try {
    // Confere de novo: a mesma planilha pode ter sido enviada enquanto a prévia estava aberta
    const { novas } = await separarRepetidas(licencas);
    for (const l of novas) {
      botao.textContent = `Importando ${ok + falhas + 1} de ${novas.length}`;
      const { error } = await supabaseClient.from('licencas').insert([l]);
      if (error) { console.error('Erro ao importar licença:', l, error); falhas++; } else ok++;
    }
    const ignoradas = linhas - ok - falhas;
    avisar(`${plural(ok, 'licença importada', 'licenças importadas')}.${ignoradas ? ` ${plural(ignoradas, 'ignorada', 'ignoradas')}.` : ''}${falhas ? ` ${plural(falhas, 'falhou', 'falharam')}; envie a planilha de novo para completar.` : ''}`, falhas ? 'erro' : 'sucesso');
  } catch (err) {
    console.error('Erro ao importar licenças:', err);
    avisar(`Importação interrompida após ${plural(ok, 'licença', 'licenças')}: ${err.message}.`, 'erro');
  }
  closeModal();
  sincronizarTudo();
}

// ============================================
// EVENTOS
// ============================================

function filtrar(novo) { Object.assign(S, novo, { limite: 60 }); desenharLicencas(); }

const ACOES = {
  ir: d => ir(d.secao),
  fechar: (d, el) => el.closest('dialog').close(),
  modo: d => { try { localStorage.setItem('licencas_modo', d.modo); } catch (_) {} filtrar({ modo: d.modo }); },
  situacao: d => filtrar({ situacao: d.sit }),
  limpar: () => filtrar({ busca: '', tipo: '', situacao: '' }),
  mais: () => { const topo = $('tabelaLic').scrollTop; S.limite += 60; desenharLicencas(); $('tabelaLic').scrollTop = topo; },
  ordenar: d => filtrar({ ordem: { campo: d.campo, dir: S.ordem.campo === d.campo ? -S.ordem.dir : 1 } }),
  filtrar: d => { Object.assign(S, { busca: '', tipo: d.tipo || '', situacao: d.sit || '', limite: 60 }); ir('licencas'); },
  ver: d => verLicenca(d.id),
  estabelecimento: d => verEstabelecimento(d.estab),
  nova: d => formLicenca(null, { estabelecimento: d.estab, tipo: d.tipo, empresa_id: d.estab && S.licencas.find(l => l.empresa_id && normalizar(l.estabelecimento) === normalizar(d.estab))?.empresa_id }),
  editar: d => formLicenca(licencaPorId(d.id)),
  inativar: d => formInativar(d.id),
  excluir: d => { const l = licencaPorId(d.id); return excluir(l.tabela, l.id, `${sigla(l.tipo)} de ${l.estabelecimento}`); },
  'buscar-empresa': buscarEmpresa,
  'buscar-licenca': buscarLicenca,
  escolher: d => { $('seletor').close(); _seletor.escolher(d.id); },
  'ver-processo': d => verProcesso(d.id),
  'novo-processo': d => formProcesso(null, d.id),
  'editar-processo': d => formProcesso(S.processos.find(p => p.id === d.id)),
  'excluir-processo': d => excluir('processos', d.id, `O processo ${S.processos.find(p => p.id === d.id).numero_processo}`),
  'remover-tipo': d => removerTipo(d.id),
  importar: () => $('arquivo').click(),
  modelo: baixarModeloLicencas,
  'confirmar-importacao': (d, el) => confirmarImportacao(el),
  exportar: d => exportar(d.formato),
};
const FORMULARIOS = { licenca: salvarLicenca, inativar, processo: salvarProcesso, config: salvarConfig, tipo: salvarTipo };

function setupEventListeners() {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-acao]');
    if (el) return ACOES[el.dataset.acao]?.(el.dataset, el);
    // clicar fora fecha, menos quando há formulário (não perder o que foi digitado)
    if (e.target === $('seletor') || (e.target === $('gaveta') && !$('gavetaCorpo').querySelector('form'))) e.target.close();
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    const erro = f.querySelector('.erro-form'), botao = f.querySelector('button:not([type=button])');
    if (botao.disabled) return;
    if (erro) erro.textContent = '';
    botao.disabled = true;
    try {
      await FORMULARIOS[f.dataset.form](f);
    } catch (err) {
      console.error('Erro ao salvar:', err);
      if (erro) { erro.textContent = 'Não foi possível salvar. ' + (err.message || err); erro.scrollIntoView({ block: 'nearest' }); }
    } finally { botao.disabled = false; }
  });
  document.addEventListener('change', e => {
    if (e.target.name === 'operacao') ajustarCamposLicenca();
    if (e.target.id === 'filtroTipo') filtrar({ tipo: e.target.value });
    if (e.target.id === 'filtroProc') desenharProcessos();
    if (e.target.id === 'diasRelatorio') { S.diasRelatorio = Math.min(365, Math.max(1, parseInt(e.target.value, 10) || 30)); desenharRelatorios(); }
    if (e.target.id === 'arquivo' && e.target.files[0]) { importarExcelLicencas(e.target.files[0]); e.target.value = ''; }
  });
  let espera;
  $('busca').addEventListener('input', e => { clearTimeout(espera); espera = setTimeout(() => filtrar({ busca: e.target.value }), 150); });
  $('buscaProc').addEventListener('input', () => desenharProcessos());
  $('buscaHist').addEventListener('input', () => desenharHistorico());
  $('seletorBusca').addEventListener('input', filtrarSeletor);
  window.addEventListener('hashchange', () => ir(location.hash.slice(1)));
}

document.addEventListener('DOMContentLoaded', async () => {
  const auth = await window.PortalAuthGuard.init(1);
  if (!auth) return; // redireciona para o login
  $('authOverlay').remove();
  try {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    try { S.modo = localStorage.getItem('licencas_modo') === 'lista' ? 'lista' : 'mapa'; } catch (_) {}
    setupEventListeners();
    await carregarConfig();
    ir(location.hash.slice(1));
    await recarregar();
    ouvirMudancas();
  } catch (error) {
    console.error('Erro durante inicialização:', error);
    avisar('Não foi possível iniciar a ferramenta. Recarregue a página.', 'erro');
  }
});
