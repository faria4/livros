// Progresso, ordem e revisão. Nada aqui toca na tela.
const CHAVE = 'livros:';

export function hoje(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function amanha() {
  const d = new Date();
  return hoje(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
}

const vazio = () => ({ itens: {}, rascunhos: {}, adiadas: {}, andamento: null, capitulo: null, soCentrais: false });

export class Progresso {
  constructor(livro, armazem = localStorage) {
    this.livro = livro;
    this.armazem = armazem;
    this.recarregar();
  }
  recarregar() {
    let salvo = null;
    try { salvo = JSON.parse(this.armazem.getItem(CHAVE + this.livro.livro.id)); } catch { /* registro ilegível: começa vazio */ }
    this.p = { ...vazio(), ...salvo };
  }
  salvar() { this.armazem.setItem(CHAVE + this.livro.livro.id, JSON.stringify(this.p)); }
  apagar() { this.p = vazio(); this.salvar(); }
  temAlgo() { return Object.keys(this.p.itens).length + Object.keys(this.p.rascunhos).length > 0; }

  item(id) { return this.p.itens[id]; }
  resultado(id) { return this.p.itens[id]?.resultado ?? 'novo'; }
  doCapitulo(n) { return this.livro.itens.filter(i => i.capitulo === n); }

  // resultado: certo | parcial | errado | feita (missão)
  // contexto: cap (na sequência) | fim (revisão do fim do capítulo) | revisao
  responder(id, resultado, dados, contexto) {
    const antes = this.p.itens[id];
    const dia = hoje();
    let r = antes?.revisao ?? null;
    if (resultado === 'errado') {
      // Recomeça a contagem. Só volta no fim do capítulo se o erro foi na sequência normal.
      r = { tipo: 'errado', acertos: [], noFim: contexto === 'cap', proxima: amanha() };
    } else if (resultado === 'parcial') {
      if (r?.tipo === 'errado') r = { ...r, noFim: false, proxima: amanha() };
      else if (r?.tipo === 'parcial' && dia >= r.proxima) r = null; // já voltou uma vez
      else r = { tipo: 'parcial', proxima: amanha() };
    } else if (resultado === 'certo' && r) {
      if (r.tipo === 'parcial') { if (dia >= r.proxima) r = null; }
      else {
        const acertos = [...new Set([...r.acertos, dia])];
        r = acertos.length >= 2 ? null : { ...r, acertos, noFim: false, proxima: amanha() };
      }
    }
    this.p.itens[id] = { ...antes, ...dados, resultado, dia, tentativas: (antes?.tentativas ?? 0) + 1, revisao: r };
    delete this.p.rascunhos[id];
    delete this.p.adiadas[id];
    this.salvar();
  }

  noModo(i) { return !this.p.soCentrais || i.nivel === 'central'; }
  faltam(n) { return this.doCapitulo(n).filter(i => !this.item(i.id)); }
  completo(n) { return this.faltam(n).length === 0; }

  // Próxima da sequência do capítulo, dando a volta para pegar as que ficaram para trás.
  proximaNova(n, depoisDe) {
    const l = this.doCapitulo(n);
    const k = l.findIndex(i => i.id === depoisDe) + 1;
    return [...l.slice(k), ...l.slice(0, k)]
      .find(i => !this.item(i.id) && this.noModo(i) && !this.p.adiadas[i.id] && i.id !== depoisDe);
  }
  doFim(n) { return this.doCapitulo(n).filter(i => this.item(i.id)?.revisao?.noFim); }
  paraHoje() { const d = hoje(); return this.livro.itens.filter(i => this.item(i.id)?.revisao?.proxima <= d); }
  emRevisao() { return this.livro.itens.filter(i => this.item(i.id)?.revisao); }

  contagem(itens = this.livro.itens) {
    const c = { total: itens.length, novo: 0, certo: 0, parcial: 0, errado: 0, feita: 0 };
    for (const i of itens) c[this.resultado(i.id)]++;
    c.respondidas = c.total - c.novo;
    return c;
  }

  // Para onde vai o botão "Continuar".
  continuar() {
    const a = this.p.andamento;
    if (a && a.fase !== 'final' && this.livro.itens.some(i => i.id === a.id)) return { id: a.id, contexto: a.contexto };
    const ns = this.livro.capitulos.map(c => c.numero);
    const k = Math.max(0, ns.indexOf(this.p.capitulo));
    for (const n of [...ns.slice(k), ...ns.slice(0, k)]) {
      const i = this.proximaNova(n, n === this.p.capitulo && a?.contexto === 'cap' ? a.id : null);
      if (i) return { id: i.id, contexto: 'cap' };
      if (this.doFim(n).length) return { fim: n };
    }
    const adiada = this.livro.itens.find(i => this.p.adiadas[i.id] && !this.item(i.id));
    return adiada ? { id: adiada.id, contexto: 'cap' } : null;
  }
}

export function exportar(progressos) {
  return JSON.stringify({
    formato: 'progresso-livros', versao: 1, exportadoEm: new Date().toISOString(),
    livros: Object.fromEntries(progressos.map(p => [p.livro.livro.id, p.p])),
  }, null, 1);
}

// Confere tudo antes de trocar qualquer coisa. Devolve quantos livros entraram.
export function importar(texto, progressos) {
  let d;
  try { d = JSON.parse(texto); } catch { throw new Error('Este arquivo não é um progresso exportado.'); }
  const obj = x => x && typeof x === 'object' && !Array.isArray(x);
  if (d?.formato !== 'progresso-livros' || !obj(d.livros)) throw new Error('Este arquivo não é um progresso exportado.');
  const alvos = progressos.filter(p => d.livros[p.livro.livro.id]);
  if (!alvos.length) throw new Error('O arquivo não tem progresso de nenhum livro desta biblioteca.');
  const validos = ['certo', 'parcial', 'errado', 'feita'];
  for (const a of alvos) {
    const n = d.livros[a.livro.livro.id];
    if (!obj(n) || !obj(n.itens) || Object.values(n.itens).some(i => !validos.includes(i?.resultado))) throw new Error('O arquivo está danificado. Nada foi alterado.');
  }
  for (const a of alvos) { a.p = { ...vazio(), ...d.livros[a.livro.livro.id] }; a.salvar(); }
  return alvos.length;
}
