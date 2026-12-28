import { Progresso, exportar, importar, hoje } from './estado.js';
import { infoPdf, guardarPdf, removerPdf, abrirLeitor } from './pdf.js';

const app = document.getElementById('app');
const livros = new Map(); // id -> { dados, prog, folha, pdf }
const ULTIMA = 'livros:ultima-tela';
const NIVEL = { central: 'Central', importante: 'Importante', detalhe: 'Detalhe' };
const RES = { novo: 'Falta responder', certo: 'Certa', parcial: 'Em parte', errado: 'Errada', feita: 'Feita' };

/* ---------- utilidades ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const semAcento = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const dataCurta = d => new Date(d + 'T12:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
const embaralhar = n => {
  const v = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; }
  return v;
};
let tempoRecado;
function recado(t) {
  const el = document.getElementById('recado');
  el.textContent = t; el.classList.add('ver');
  clearTimeout(tempoRecado); tempoRecado = setTimeout(() => el.classList.remove('ver'), 3200);
}
async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); return true; } catch { /* tenta o modo antigo */ }
  const t = document.createElement('textarea');
  t.value = texto; t.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(t); t.select();
  const ok = document.execCommand('copy'); t.remove(); return ok;
}
const ir = h => { if (location.hash === h) desenhar(); else location.hash = h; };
const rota = (L, ...p) => '#/' + [L.dados.livro.id, ...p].join('/');
const capitulo = (L, n) => L.dados.capitulos.find(c => c.numero === n);
const numero = (L, i) => L.prog.doCapitulo(i.capitulo).indexOf(i) + 1;

/* ---------- pedaços de tela ---------- */
const barra = (c, rotulo) => {
  const w = n => (100 * n / c.total).toFixed(2) + '%';
  return `<div class="barra" role="img" aria-label="${esc(rotulo ?? `${c.respondidas} de ${c.total} respondidas`)}"><i class="certo" style="width:${w(c.certo + c.feita)}"></i><i class="parcial" style="width:${w(c.parcial)}"></i><i class="errado" style="width:${w(c.errado)}"></i></div>`;
};
const topo = (volta, titulo, extra = '') => `<header class="topo"><a class="volta" href="${volta}" aria-label="Voltar">‹</a><span>${esc(titulo)}</span>${extra}</header>`;
const abas = (L, atual) => `<nav class="abas" aria-label="Telas do livro">${[
  ['inicio', 'Início', rota(L)], ['revisao', 'Revisão', rota(L, 'revisao')], ['mapa', 'Mapa', rota(L, 'mapa')],
  ...(L.folha.length ? [['folha', 'Minha folha', rota(L, 'folha')]] : []), ['ajustes', 'Ajustes', rota(L, 'ajustes')],
].map(([k, t, h]) => `<a href="${h}"${k === atual ? ' aria-current="page"' : ''}>${ICO[k]}<span>${t}</span></a>`).join('')}</nav>`;
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICO = {
  inicio: svg('<path d="M12 6v14M12 6 4 4v14l8 2 8-2V4z"/>'),
  revisao: svg('<path d="M5 12a7 7 0 1 1 2 5M5 12l-2-3M5 12l3-2"/>'),
  mapa: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  folha: svg('<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7"/>'),
  ajustes: svg('<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>'),
};
// A seta: botão quando há PDF; só o endereço quando não há.
function setas(L, i) {
  const cap = capitulo(L, i.capitulo).rotulo;
  return i.paginas.map(p => {
    const t = `${cap}, ${p.length > 1 ? `páginas ${p[0]} a ${p[1]}` : `página ${p[0]}`}`;
    return L.pdf ? `<button class="seta" data-a="livro" data-p="${p[0]}"><b aria-hidden="true">↗</b> ${esc(t)}</button>`
      : `<span class="seta sem"><b aria-hidden="true">↗</b> ${esc(t)}</span>`;
  }).join('');
}
const licao = (L, i) => `<section class="licao"><h2>Ensinamento</h2><p>${esc(i.ensinamento)}</p>${i.dicas.length ? `<h3>${i.dicas.length > 1 ? 'Dicas' : 'Dica'}</h3><ul>${i.dicas.map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}</section>
  <section class="fonte"><h2>No livro</h2><div class="setas">${setas(L, i)}</div></section>`;

/* ---------- telas ---------- */
function telaBiblioteca() {
  return `<main class="solto"><h1>Livros</h1><p class="sub">Decida primeiro. A explicação vem depois.</p>
    ${[...livros.values()].map(L => {
      const c = L.prog.contagem(), l = L.dados.livro;
      return `<a class="livro" href="${rota(L)}"><strong>${esc(l.titulo)}</strong><span>${esc(l.autor)}</span>${barra(c)}<small>${c.respondidas ? `${c.respondidas} de ${c.total} respondidas` : `${c.total} perguntas`}</small></a>`;
    }).join('')}</main>`;
}

function telaInicio(L) {
  const { prog, dados } = L, c = prog.contagem(), prox = prog.continuar(), n = prog.paraHoje().length;
  let botao;
  if (prox?.id) {
    const i = dados.itens.find(x => x.id === prox.id);
    botao = `<button class="principal" data-a="continuar"><span>${c.respondidas ? 'Continuar' : 'Começar'}</span><small>${esc(capitulo(L, i.capitulo).rotulo)}, pergunta ${numero(L, i)}</small></button>`;
  } else if (prox?.fim) botao = `<button class="principal" data-a="continuar"><span>Rever os erros</span><small>${esc(capitulo(L, prox.fim).rotulo)}, fim do capítulo</small></button>`;
  else if (prog.p.soCentrais && c.novo) botao = `<p class="nota">Você respondeu a todas as centrais. Escolha “Todas” para seguir com as importantes e os detalhes.</p>`;
  else botao = '<p class="nota">Você respondeu a todas as perguntas do livro.</p>';
  return `${topo('#/', 'Livros')}<main><h1>${esc(dados.livro.titulo)}</h1><p class="sub">${esc(dados.livro.autor)}</p>
    ${botao}
    ${n ? `<a class="aviso-revisao" href="${rota(L, 'revisao')}"><strong>${plural(n, 'pergunta', 'perguntas')} para rever hoje</strong><span>Abrir a revisão</span></a>` : ''}
    <div class="resumo">${barra(c)}<small>${c.respondidas} de ${c.total} respondidas</small></div>
    <fieldset class="modo"><legend>O que praticar</legend>
      ${[[false, 'Todas'], [true, 'Só as centrais']].map(([v, t]) => `<label><input type="radio" name="modo" data-c="modo" value="${v}"${prog.p.soCentrais === v ? ' checked' : ''}><span>${t}</span></label>`).join('')}</fieldset>
    ${prog.p.soCentrais ? '<p class="nota">As importantes e os detalhes continuam pendentes.</p>' : ''}
    <h2>Capítulos</h2><ol class="capitulos">${dados.capitulos.map(k => {
      const cc = prog.contagem(prog.doCapitulo(k.numero));
      return `<li><a href="${rota(L, 'cap', k.numero)}"><small>${esc(k.rotulo)}</small><strong>${esc(k.titulo)}</strong>${barra(cc)}<small class="conta">${prog.completo(k.numero) ? '✓ Completo' : `${cc.respondidas} de ${cc.total}`}</small></a></li>`;
    }).join('')}</ol></main>${abas(L, 'inicio')}`;
}

let filtroCap = 'todas';
function telaCapitulo(L, n) {
  const k = capitulo(L, n); if (!k) return null;
  const { prog } = L, itens = prog.doCapitulo(n), c = prog.contagem(itens), fim = prog.doFim(n).length;
  const prox = prog.proximaNova(n, null);
  const op = [['todas', 'Todas', c.total], ['novo', 'Faltam', c.novo], ['certo', 'Certas', c.certo], ['parcial', 'Em parte', c.parcial], ['errado', 'Erradas', c.errado]];
  const lista = itens.filter(i => filtroCap === 'todas' || prog.resultado(i.id) === filtroCap);
  return `${topo(rota(L), L.dados.livro.titulo)}<main><p class="olho">${esc(k.rotulo)}</p><h1>${esc(k.titulo)}</h1><p class="sub" lang="en">${esc(k.tituloOriginal)}</p>
    <div class="resumo">${barra(c)}<small>${prog.completo(n) ? '✓ Completo' : `${c.respondidas} de ${c.total} respondidas`}</small></div>
    ${prox ? `<a class="principal" href="${rota(L, 'q', prox.id, 'cap')}"><span>${c.respondidas ? 'Continuar' : 'Começar'} o capítulo</span><small>Pergunta ${numero(L, prox)}</small></a>` : fim ? `<a class="principal" href="${rota(L, 'fim', n)}"><span>Rever os erros</span><small>${plural(fim, 'pergunta', 'perguntas')}</small></a>` : ''}
    <div class="chips" role="group" aria-label="Mostrar">${op.map(([v, t, q]) => `<button data-a="filtro-cap" data-v="${v}" aria-pressed="${filtroCap === v}">${t} <b>${q}</b></button>`).join('')}</div>
    ${lista.length ? `<ul class="perguntas">${lista.map(i => {
      const r = prog.resultado(i.id);
      // Antes da resposta, o conceito não aparece: ele entregaria a solução.
      return `<li><a href="${rota(L, 'q', i.id, 'cap')}"><i class="marca ${r}" aria-hidden="true"></i><span><strong>${numero(L, i)}. ${r === 'novo' ? esc(i.situacao) : esc(i.conceito)}</strong><small>${RES[r]} · ${NIVEL[i.nivel]}${i.tipo === 'missao' ? ' · Missão' : i.tipo === 'escrita' ? ' · Escrita' : ''}${prog.item(i.id)?.revisao ? ' · Em revisão' : ''}</small></span></a></li>`;
    }).join('')}</ul>` : '<p class="nota">Nenhuma pergunta aqui.</p>'}</main>`;
}

function telaFim(L, n) {
  const k = capitulo(L, n); if (!k) return null;
  const { prog } = L, c = prog.contagem(prog.doCapitulo(n)), fim = prog.doFim(n), ks = L.dados.capitulos;
  const seg = ks[ks.indexOf(k) + 1], completo = prog.completo(n);
  const falta = prog.faltam(n), ad = falta.filter(i => prog.p.adiadas[i.id]), foraDoModo = falta.filter(i => !prog.noModo(i));
  return `${topo(rota(L, 'cap', n), k.rotulo)}<main><p class="olho">${esc(k.rotulo)}</p><h1>${completo ? 'Capítulo completo' : 'Fim da sequência'}</h1>
    <div class="resumo">${barra(c)}<small>${c.respondidas} de ${c.total} respondidas</small></div>
    <dl class="placar"><div><dt>Certas</dt><dd>${c.certo}</dd></div><div><dt>Em parte</dt><dd>${c.parcial}</dd></div><div><dt>Erradas</dt><dd>${c.errado}</dd></div></dl>
    ${fim.length ? `<a class="principal" href="${rota(L, 'q', fim[0].id, 'fim')}"><span>Rever os erros agora</span><small>${plural(fim.length, 'pergunta', 'perguntas')}</small></a>` : ''}
    ${ad.length ? `<p class="nota">${plural(ad.length, 'missão ficou', 'missões ficaram')} para depois: ${ad.map(i => `<a href="${rota(L, 'q', i.id, 'cap')}">pergunta ${numero(L, i)}</a>`).join(', ')}.</p>` : ''}
    ${foraDoModo.length ? `<p class="nota">${plural(foraDoModo.length, 'pergunta importante ou de detalhe está pendente', 'perguntas importantes e de detalhe estão pendentes')}.</p>` : ''}
    ${prog.proximaNova(n, null) ? `<a class="secundario" href="${rota(L, 'q', prog.proximaNova(n, null).id, 'cap')}">Responder as que faltam</a>` : ''}
    ${seg ? `<a class="${fim.length ? 'secundario' : 'principal'}" href="${rota(L, 'cap', seg.numero)}"><span>Ir para ${esc(seg.rotulo)}</span><small>${esc(seg.titulo)}</small></a>` : `<a class="secundario" href="${rota(L)}">Voltar ao início do livro</a>`}</main>`;
}

/* ---------- pergunta ---------- */
function tentativa(L, i, ctx) {
  const { prog } = L, a = prog.p.andamento, feito = prog.item(i.id);
  if (a?.id === i.id && a.contexto === ctx && !(a.fase === 'final' && ctx !== 'cap' && a.dia !== hoje())) return a;
  if (feito && ctx === 'cap') return { ...feito, id: i.id, contexto: ctx, fase: 'final' }; // consulta
  return novaTentativa(L, i, ctx);
}
function novaTentativa(L, i, ctx) {
  const a = { id: i.id, contexto: ctx, fase: 'responder', dia: hoje() };
  if (i.tipo === 'multipla') a.ordem = embaralhar(i.alternativas.length);
  L.prog.p.andamento = a; L.prog.p.capitulo = i.capitulo; L.prog.salvar();
  return a;
}
function seguinte(L, i, ctx) {
  if (ctx === 'cap') { const p = L.prog.proximaNova(i.capitulo, i.id); return p ? rota(L, 'q', p.id, 'cap') : rota(L, 'fim', i.capitulo); }
  if (ctx === 'fim') { const p = L.prog.doFim(i.capitulo).find(x => x.id !== i.id); return p ? rota(L, 'q', p.id, 'fim') : rota(L, 'fim', i.capitulo); }
  const p = L.prog.paraHoje().find(x => x.id !== i.id);
  return p ? rota(L, 'q', p.id, 'revisao') : rota(L, 'revisao');
}

function telaPergunta(L, id, ctx) {
  const i = L.dados.itens.find(x => x.id === id);
  if (!i || !['cap', 'fim', 'revisao'].includes(ctx)) return null;
  const a = tentativa(L, i, ctx), k = capitulo(L, i.capitulo), total = L.prog.doCapitulo(i.capitulo).length;
  const volta = ctx === 'revisao' ? rota(L, 'revisao') : rota(L, 'cap', i.capitulo);
  const nome = ctx === 'cap' ? k.rotulo : ctx === 'fim' ? `${k.rotulo}, erros` : 'Revisão';
  const final = a.fase === 'final';
  let corpo = { multipla, escrita, missao }[i.tipo](L, i, a);
  if (final) corpo += licao(L, i);
  const pe = final ? `<footer class="pe"><a class="principal" data-a="seguir" href="${seguinte(L, i, ctx)}">Próxima</a>${ctx === 'cap' ? '<button class="secundario" data-a="refazer">Refazer</button>' : ''}</footer>` : '';
  return `${topo(volta, nome, `<small>${numero(L, i)} de ${total} · ${NIVEL[i.nivel]}</small>`)}
    <main class="pergunta" data-id="${i.id}" data-fase="${a.fase}"><p class="olho">${i.tipo === 'missao' ? 'Missão' : 'Situação'}</p>
    ${final ? `<h1 class="conceito">${esc(i.conceito)}</h1>` : ''}
    <p class="situacao">${esc(i.situacao)}</p><p class="enunciado" id="enunciado">${esc(i.pergunta)}</p>${corpo}</main>${pe}`;
}

function multipla(L, i, a) {
  if (a.fase !== 'final') return `<div class="alternativas">${a.ordem.map(n => `<button data-a="escolher" data-n="${n}">${esc(i.alternativas[n].texto)}</button>`).join('')}</div>`;
  const carta = n => {
    const x = i.alternativas[n];
    return `<div class="alt ${x.correta ? 'certo' : 'errado'}"><b class="selo">${x.correta ? '✓ Certa' : '✕ Errada'}</b><p class="dito">${esc(x.texto)}</p><p>${esc(x.explicacao)}</p></div>`;
  };
  return `<section id="retorno"><h2>Sua escolha e a consequência</h2>${carta(a.escolha)}</section>
    <section><h2>As outras alternativas</h2>${a.ordem.filter(n => n !== a.escolha).map(carta).join('')}</section>`;
}

const campo = (L, i, rotulo) => `<label class="campo"><span>${rotulo}</span><textarea data-c="rascunho" rows="5" aria-describedby="enunciado">${esc(L.prog.p.rascunhos[i.id] ?? '')}</textarea></label>`;
const temTexto = (L, i) => !!L.prog.p.rascunhos[i.id]?.trim();

function escrita(L, i, a) {
  if (a.fase === 'responder') return `${campo(L, i, 'Sua resposta')}<button class="principal" data-a="enviar"${temTexto(L, i) ? '' : ' disabled'}>Continuar</button>`;
  const fim = a.fase === 'final', par = a.parecidas ?? [], cr = a.criterios ?? [];
  const pronto = i.criterios.every((_, n) => typeof cr[n] === 'boolean');
  return `<section id="retorno" class="lado"><div class="alt minha"><h2>Sua resposta</h2><p class="texto">${esc(a.texto)}</p></div>
      <div class="alt certo"><h2>O que seria o certo</h2><p>${esc(i.respostaModelo)}</p></div></section>
    <section><h2>Respostas que muita gente daria</h2>${i.errosComuns.map((e, n) => `<div class="alt errado"><p class="dito">${esc(e.resposta)}</p><p>${esc(e.porque)}</p>
      <label class="marcar"><input type="checkbox" data-c="parecida" data-n="${n}"${par.includes(n) ? ' checked' : ''}${fim ? ' disabled' : ''}> A minha se parece com esta</label></div>`).join('')}</section>
    <section><h2>Confira os critérios</h2>${i.criterios.map((t, n) => `<fieldset class="criterio"><legend>${esc(t)}</legend>${[[true, 'Sim'], [false, 'Não']].map(([v, r]) => `<label><input type="radio" name="cr${n}" data-c="criterio" data-n="${n}" value="${v}"${cr[n] === v ? ' checked' : ''}${fim ? ' disabled' : ''}><span>${r}</span></label>`).join('')}</fieldset>`).join('')}</section>
    <section><h2>${fim ? 'Sua avaliação' : 'Como você foi?'}</h2>${fim ? `<p class="selo ${a.resultado}">${{ certo: '✓ Acertei', parcial: '◐ Acertei em parte', errado: '✕ Errei' }[a.resultado]}</p>`
      : `<div class="avaliar">${[['certo', 'Acertei'], ['parcial', 'Acertei em parte'], ['errado', 'Errei']].map(([v, t]) => `<button class="${v}" data-a="avaliar" data-v="${v}"${pronto ? '' : ' disabled'}>${t}</button>`).join('')}</div><p class="nota" id="falta-criterio"${pronto ? ' hidden' : ''}>Marque cada critério para escolher.</p>`}
      <button class="secundario" data-a="claude">Analisar no Claude</button><p class="nota">Copia a situação, a sua resposta, a do livro e os critérios. Depois, cole no aplicativo do Claude.</p></section>`;
}

function missao(L, i, a) {
  if (a.fase !== 'final') return `${campo(L, i, 'O que aconteceu')}<button class="principal" data-a="missao"${temTexto(L, i) ? '' : ' disabled'}>Registrar</button><button class="secundario" data-a="adiar">Fazer depois</button>`;
  return `<section id="retorno"><div class="alt minha"><h2>Sua anotação</h2><p class="texto">${esc(a.texto)}</p></div></section>`;
}

function textoClaude(i, a) {
  return `Analise a minha resposta a este exercício. Diga o que ficou bom, o que falta e como melhorar, usando só a resposta do livro e os critérios abaixo.

SITUAÇÃO
${i.situacao}

PERGUNTA
${i.pergunta}

MINHA RESPOSTA
${a.texto}

RESPOSTA DO LIVRO
${i.respostaModelo}

CRITÉRIOS
${i.criterios.map(c => '- ' + c).join('\n')}`;
}

/* ---------- revisão ---------- */
function telaRevisao(L) {
  const { prog } = L, agora = prog.paraHoje(), todas = prog.emRevisao();
  const fins = L.dados.capitulos.filter(k => prog.doFim(k.numero).length);
  const depois = todas.filter(i => !agora.includes(i));
  const linha = i => { const r = prog.item(i.id).revisao; return `<li><div><i class="marca ${r.tipo}" aria-hidden="true"></i><span><strong>${esc(i.situacao)}</strong><small>${esc(capitulo(L, i.capitulo).rotulo)} · ${r.tipo === 'parcial' ? 'Volta uma vez' : `${r.acertos.length} de 2 acertos`}${agora.includes(i) ? '' : ` · ${dataCurta(r.proxima)}`}</small></span></div></li>`; };
  return `${topo(rota(L), L.dados.livro.titulo)}<main><h1>Revisão</h1><p class="sub">O que você errou ou acertou em parte. Um erro sai daqui depois de dois acertos em dias diferentes.</p>
    ${agora.length ? `<a class="principal" href="${rota(L, 'q', agora[0].id, 'revisao')}"><span>Começar a revisão</span><small>${plural(agora.length, 'pergunta', 'perguntas')} para hoje</small></a><h2>Para hoje</h2><ul class="perguntas">${agora.map(linha).join('')}</ul>` : `<p class="nota">${todas.length ? 'Nada para hoje.' : 'Nada para rever. O que você errar aparece aqui.'}</p>`}
    ${fins.length ? `<h2>No fim do capítulo</h2><ul class="perguntas">${fins.map(k => `<li><a href="${rota(L, 'fim', k.numero)}"><i class="marca errado" aria-hidden="true"></i><span><strong>${esc(k.titulo)}</strong><small>${esc(k.rotulo)} · ${plural(prog.doFim(k.numero).length, 'erro', 'erros')}</small></span></a></li>`).join('')}</ul>` : ''}
    ${depois.length ? `<h2>Em outro dia</h2><ul class="perguntas">${depois.map(linha).join('')}</ul>` : ''}</main>${abas(L, 'revisao')}`;
}

/* ---------- mapa ---------- */
const mapa = { busca: '', ver: 'tudo', cap: '', nivel: '', res: '' };
const revelados = new Set();
function partes(i) {
  const certa = i.alternativas?.find(a => a.correta);
  return {
    ensinamentos: [i.conceito, i.ensinamento],
    exemplos: [i.situacao, i.pergunta, ...(certa ? [certa.texto, certa.explicacao] : [i.respostaModelo ?? ''])],
    dicas: i.dicas,
  };
}
function listaMapa(L) {
  const { prog } = L, q = semAcento(mapa.busca.trim());
  const achados = L.dados.itens.filter(i => {
    if (mapa.cap && i.capitulo !== +mapa.cap || mapa.nivel && i.nivel !== mapa.nivel || mapa.res && prog.resultado(i.id) !== mapa.res) return false;
    if (mapa.ver === 'dicas' && !i.dicas.length) return false;
    const p = partes(i);
    return !q || semAcento((mapa.ver === 'tudo' ? [...p.ensinamentos, ...p.exemplos, ...p.dicas] : p[mapa.ver]).join(' ')).includes(q);
  });
  const mostra = v => mapa.ver === 'tudo' || mapa.ver === v;
  return `<p class="nota" role="status">${plural(achados.length, 'item', 'itens')}</p>${achados.map(i => {
    const r = prog.resultado(i.id), chave = L.dados.livro.id + i.id, onde = `${esc(capitulo(L, i.capitulo).rotulo)} · Pergunta ${numero(L, i)} · ${NIVEL[i.nivel]} · ${r === 'novo' ? 'Nova' : RES[r]}`;
    if (r === 'novo' && !revelados.has(chave)) return `<article class="ficha coberta" data-id="${i.id}"><small>${onde}</small><p>Você ainda não respondeu a esta pergunta.</p><div class="acoes"><a class="secundario" href="${rota(L, 'q', i.id, 'cap')}">Responder</a><button class="secundario" data-a="revelar" data-id="${i.id}">Revelar</button></div></article>`;
    const certa = i.alternativas?.find(a => a.correta);
    return `<article class="ficha" data-id="${i.id}"><small><i class="marca ${r}" aria-hidden="true"></i> ${onde}</small>
      ${mostra('ensinamentos') ? `<h2>${esc(i.conceito)}</h2><p class="f-ensinamento">${esc(i.ensinamento)}</p>` : ''}
      ${mostra('exemplos') ? `<div class="f-exemplo"><h3>Exemplo</h3><p>${esc(i.situacao)}</p><p class="dito">${esc(i.pergunta)}</p>${certa ? `<p class="era"><b>O certo:</b> ${esc(certa.texto)}</p><p>${esc(certa.explicacao)}</p>` : i.respostaModelo ? `<p class="era"><b>O certo:</b> ${esc(i.respostaModelo)}</p>` : ''}</div>` : ''}
      ${mostra('dicas') && i.dicas.length ? `<div class="f-dicas"><h3>${i.dicas.length > 1 ? 'Dicas' : 'Dica'}</h3><ul>${i.dicas.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}
      <div class="setas">${setas(L, i)}</div></article>`;
  }).join('')}`;
}
function telaMapa(L) {
  const sel = (k, rotulo, ops) => `<label><span>${rotulo}</span><select data-c="mapa" data-k="${k}">${ops.map(([v, t]) => `<option value="${v}"${String(mapa[k]) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  return `${topo(rota(L), L.dados.livro.titulo)}<main><h1>Mapa do livro</h1>
    <input class="busca" type="search" data-c="mapa" data-k="busca" placeholder="Buscar no livro" aria-label="Buscar no livro" value="${esc(mapa.busca)}">
    <div class="chips" role="group" aria-label="Mostrar">${[['tudo', 'Tudo'], ['ensinamentos', 'Ensinamentos'], ['exemplos', 'Exemplos'], ['dicas', 'Dicas']].map(([v, t]) => `<button data-a="mapa-ver" data-v="${v}" aria-pressed="${mapa.ver === v}">${t}</button>`).join('')}</div>
    <div class="filtros">${sel('cap', 'Capítulo', [['', 'Todos'], ...L.dados.capitulos.map(k => [k.numero, `${k.rotulo}${k.titulo.startsWith(k.rotulo) ? '' : `: ${k.titulo}`}`])])}
      ${sel('nivel', 'Importância', [['', 'Todas'], ...Object.entries(NIVEL)])}
      ${sel('res', 'Resultado', [['', 'Todos'], ['novo', 'Novo'], ['certo', 'Certo'], ['parcial', 'Em parte'], ['errado', 'Errado'], ['feita', 'Missão feita']])}</div>
    <div id="lista">${listaMapa(L)}</div></main>${abas(L, 'mapa')}`;
}

/* ---------- minha folha ---------- */
const itensFolha = L => L.folha.map(id => L.dados.itens.find(i => i.id === id)).filter(Boolean);
function telaFolha(L) {
  if (!L.folha.length) return null;
  const its = itensFolha(L), tem = its.some(i => L.prog.item(i.id)?.texto?.trim());
  return `${topo(rota(L), L.dados.livro.titulo)}<main><h1>Minha folha</h1><p class="sub">As suas respostas do apêndice, juntas para levar à negociação. Você pode ajustar o texto aqui.</p>
    ${its.map(i => {
      const r = L.prog.item(i.id);
      return `<section class="parte"><h2>${esc(i.conceito)}</h2>${r ? `<textarea data-c="folha" data-id="${i.id}" rows="4" aria-label="${esc(i.conceito)}">${esc(r.texto)}</textarea>` : `<p>${esc(i.pergunta)}</p><a class="secundario" href="${rota(L, 'q', i.id, 'cap')}">Responder</a>`}</section>`;
    }).join('')}
    <button class="principal" data-a="copiar-folha"${tem ? '' : ' disabled'}>Copiar a folha</button></main>${abas(L, 'folha')}`;
}

/* ---------- ajustes ---------- */
function telaAjustes(L) {
  const { pdf } = L, esperado = L.dados.livro.paginasPdf;
  return `${topo(rota(L), L.dados.livro.titulo)}<main><h1>Ajustes</h1>
    <section><h2>PDF do livro</h2>${pdf ? `<p><strong class="quebra">${esc(pdf.nome)}</strong><br>${plural(pdf.paginas, 'página', 'páginas')}</p>${esperado && pdf.paginas !== esperado ? `<p class="alerta">As perguntas foram feitas com um PDF de ${esperado} páginas. Neste, a seta pode abrir na página errada.</p>` : ''}` : '<p>Escolha o PDF uma vez. Ele fica guardado só neste aparelho, e as setas passam a abrir na página indicada.</p>'}
      <label class="${pdf ? 'secundario' : 'principal'} arquivo"><input type="file" accept="application/pdf,.pdf" data-c="pdf">${pdf ? 'Trocar o PDF' : 'Escolher o PDF'}</label>
      ${pdf ? '<button class="secundario" data-a="tirar-pdf">Remover do aparelho</button>' : ''}</section>
    <section><h2>Progresso</h2><p>O progresso fica só neste aparelho. O arquivo exportado é a sua cópia de segurança. Ele não inclui o PDF.</p>
      <button class="secundario" data-a="exportar">Exportar o progresso</button>
      <label class="secundario arquivo"><input type="file" accept="application/json,.json" data-c="importar">Importar o progresso</label>
      <button class="secundario perigo" data-a="apagar">Apagar o progresso deste livro</button></section></main>${abas(L, 'ajustes')}`;
}

/* ---------- navegação ---------- */
let L = null; // livro da tela atual
function desenhar({ manter = false } = {}) {
  const p = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  L = livros.get(p[0]) ?? null;
  const telas = { undefined: () => telaInicio(L), cap: () => telaCapitulo(L, +p[2]), fim: () => telaFim(L, +p[2]), q: () => telaPergunta(L, p[2], p[3] ?? 'cap'), revisao: () => telaRevisao(L), mapa: () => telaMapa(L), folha: () => telaFolha(L), ajustes: () => telaAjustes(L) };
  let html = !p[0] ? telaBiblioteca() : L && telas[p[1]]?.();
  if (!html) { location.replace(L ? rota(L) : '#/'); return; }
  const y = scrollY;
  app.innerHTML = html;
  document.title = app.querySelector('h1')?.textContent ?? 'Livros';
  try { localStorage.setItem(ULTIMA, location.hash); } catch { /* sem espaço: só não lembra a tela */ }
  scrollTo(0, manter ? y : 0);
}
const mostrarRetorno = () => {
  const r = document.getElementById('retorno'); if (!r) return;
  r.tabIndex = -1; r.focus({ preventScroll: true });
  r.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};
const atual = () => {
  const m = app.querySelector('main.pergunta');
  const i = L.dados.itens.find(x => x.id === m.dataset.id);
  return { i, a: L.prog.p.andamento };
};
function concluir(i, a, resultado, dados) {
  L.prog.p.andamento = { ...a, ...dados, resultado, fase: 'final', dia: hoje() };
  L.prog.responder(i.id, resultado, dados, a.contexto);
  desenhar(); mostrarRetorno();
}

const acoes = {
  continuar() { const c = L.prog.continuar(); ir(c.fim ? rota(L, 'fim', c.fim) : rota(L, 'q', c.id, c.contexto)); },
  'filtro-cap'(b) { filtroCap = b.dataset.v; desenhar({ manter: true }); },
  escolher(b) {
    const { i, a } = atual(), n = +b.dataset.n;
    concluir(i, a, i.alternativas[n].correta ? 'certo' : 'errado', { escolha: n, ordem: a.ordem });
  },
  enviar() {
    const { i, a } = atual(); if (!temTexto(L, i)) return;
    Object.assign(a, { fase: 'avaliar', texto: L.prog.p.rascunhos[i.id].trim(), parecidas: [], criterios: [] });
    L.prog.salvar(); desenhar(); mostrarRetorno();
  },
  avaliar(b) { const { i, a } = atual(); concluir(i, a, b.dataset.v, { texto: a.texto, parecidas: a.parecidas, criterios: a.criterios }); app.querySelector('.licao').scrollIntoView({ block: 'start' }); },
  missao() { const { i, a } = atual(); if (temTexto(L, i)) concluir(i, a, 'feita', { texto: L.prog.p.rascunhos[i.id].trim() }); },
  adiar() {
    const { i, a } = atual();
    L.prog.p.adiadas[i.id] = true; const h = seguinte(L, i, a.contexto);
    L.prog.p.andamento = null; L.prog.salvar(); ir(h);
  },
  refazer() { const { i } = atual(); novaTentativa(L, i, 'cap'); desenhar(); },
  async claude() {
    const { i } = atual(), a = L.prog.p.andamento?.id === i.id ? L.prog.p.andamento : L.prog.item(i.id);
    recado(await copiar(textoClaude(i, a)) ? 'Copiado. Cole no aplicativo do Claude.' : 'Não foi possível copiar.');
  },
  async 'copiar-folha'() {
    const t = itensFolha(L).filter(i => L.prog.item(i.id)?.texto?.trim()).map(i => `${i.conceito}\n${L.prog.item(i.id).texto}`).join('\n\n');
    recado(await copiar(t) ? 'Folha copiada.' : 'Não foi possível copiar.');
  },
  livro(b) { abrirLeitor(L.dados.livro.id, L.dados.livro.titulo, +b.dataset.p); },
  revelar(b) { revelados.add(L.dados.livro.id + b.dataset.id); document.getElementById('lista').innerHTML = listaMapa(L); },
  'mapa-ver'(b) {
    mapa.ver = b.dataset.v;
    for (const x of b.parentElement.children) x.setAttribute('aria-pressed', x === b);
    document.getElementById('lista').innerHTML = listaMapa(L);
  },
  async exportar() {
    const f = new File([exportar([...livros.values()].map(x => x.prog))], `progresso-livros-${hoje()}.json`, { type: 'application/json' });
    // No iPhone, a folha de compartilhar permite salvar em Arquivos; no computador, baixa direto.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const u = URL.createObjectURL(f), a = document.createElement('a');
    a.href = u; a.download = f.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  },
  apagar() {
    if (!confirm('Apagar todo o progresso deste livro? Sem um arquivo exportado, não dá para recuperar.')) return;
    L.prog.apagar(); revelados.clear(); recado('Progresso apagado.');
  },
  async 'tirar-pdf'() {
    if (!confirm('Remover o PDF deste aparelho? O seu progresso continua.')) return;
    await removerPdf(L.dados.livro.id); L.pdf = null; desenhar({ manter: true });
  },
};

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b && acoes[b.dataset.a]) executar(() => acoes[b.dataset.a](b));
});
async function executar(f) {
  try { await f(); } catch (e) { console.error(e); recado(e?.name === 'QuotaExceededError' ? 'Falta espaço no aparelho. A última resposta não foi salva.' : e.message || 'Algo deu errado.'); }
}
app.addEventListener('input', e => {
  const c = e.target.dataset.c;
  if (c === 'rascunho') executar(() => {
    const { i } = atual(); L.prog.p.rascunhos[i.id] = e.target.value; L.prog.salvar();
    app.querySelector('[data-a=enviar],[data-a=missao]').disabled = !temTexto(L, i);
  });
  if (c === 'folha') executar(() => {
    L.prog.item(e.target.dataset.id).texto = e.target.value; L.prog.salvar();
    app.querySelector('[data-a=copiar-folha]').disabled = !itensFolha(L).some(i => L.prog.item(i.id)?.texto?.trim());
  });
  if (c === 'mapa') { mapa[e.target.dataset.k] = e.target.value; document.getElementById('lista').innerHTML = listaMapa(L); }
});
app.addEventListener('change', e => {
  const t = e.target, c = t.dataset.c;
  if (c === 'modo') { L.prog.p.soCentrais = t.value === 'true'; L.prog.salvar(); desenhar({ manter: true }); }
  if (c === 'parecida' || c === 'criterio') executar(() => {
    const { i, a } = atual(), n = +t.dataset.n;
    if (c === 'parecida') a.parecidas = t.checked ? [...a.parecidas, n] : a.parecidas.filter(x => x !== n);
    else a.criterios[n] = t.value === 'true';
    L.prog.salvar();
    const pronto = i.criterios.every((_, k) => typeof a.criterios[k] === 'boolean');
    app.querySelectorAll('[data-a=avaliar]').forEach(b => { b.disabled = !pronto; });
    document.getElementById('falta-criterio').hidden = pronto;
  });
  const f = t.type === 'file' && t.files[0];
  if (c === 'pdf' && f) executar(async () => {
    const alvo = L; recado('Guardando o PDF…');
    try { alvo.pdf = await guardarPdf(alvo.dados.livro.id, f); } finally { t.value = ''; }
    desenhar({ manter: true }); recado('PDF guardado neste aparelho.');
  });
  if (c === 'importar' && f) executar(async () => {
    const texto = await f.text(); t.value = '';
    const ps = [...livros.values()].map(x => x.prog);
    if (ps.some(p => p.temAlgo()) && !confirm('Importar troca o progresso atual pelo do arquivo. Continuar?')) return;
    importar(texto, ps); desenhar({ manter: true }); recado('Progresso importado.');
  });
});
addEventListener('hashchange', () => desenhar());
// Outra aba aberta gravou: usa o que ela salvou, sem interromper quem está escrevendo.
addEventListener('storage', () => { for (const x of livros.values()) x.prog.recarregar(); if (document.activeElement?.tagName !== 'TEXTAREA') desenhar({ manter: true }); });
// O app ficou aberto de um dia para o outro: a revisão de hoje mudou.
let dia = hoje();
document.addEventListener('visibilitychange', () => { if (!document.hidden && dia !== hoje()) { dia = hoje(); if (L && !app.querySelector('main.pergunta')) desenhar({ manter: true }); } });

async function iniciar() {
  const ler = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
  const { livros: lista } = await ler('livros/index.json');
  for (const x of await Promise.all(lista.map(async x => ({ ...x, dados: await ler('livros/' + x.arquivo) })))) {
    const id = x.dados.livro.id;
    livros.set(id, { dados: x.dados, folha: x.folha ?? [], prog: new Progresso(x.dados), pdf: await infoPdf(id).catch(() => null) });
  }
  const ultima = localStorage.getItem(ULTIMA);
  if (!location.hash && ultima && ultima !== '#/') history.replaceState(null, '', ultima); // reabre no mesmo ponto
  desenhar();
}
iniciar().catch(e => { console.error(e); app.innerHTML = '<p class="aviso">Não foi possível abrir os livros. Verifique a internet e abra de novo.</p>'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
