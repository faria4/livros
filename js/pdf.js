// O PDF fica só no aparelho (IndexedDB). O leitor é o pdf.js, que vai junto com o site.
const BASE = new URL('../vendor/pdfjs/', import.meta.url).href;
let lib, aberto = null; // { id, doc }

function banco() {
  return new Promise((ok, erro) => {
    const r = indexedDB.open('livros-pdf', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pdf');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
}
async function usar(modo, fn) {
  const db = await banco();
  try {
    return await new Promise((ok, erro) => {
      const t = db.transaction('pdf', modo);
      const r = fn(t.objectStore('pdf'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => erro(t.error);
    });
  } finally { db.close(); }
}
export async function infoPdf(id) {
  const r = await usar('readonly', s => s.get(id));
  return r ? { nome: r.nome, paginas: r.paginas } : null;
}

async function carregar(dados) {
  if (!lib) {
    lib = await import(BASE + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs';
  }
  return lib.getDocument({ data: dados, isEvalSupported: false, standardFontDataUrl: BASE + 'standard_fonts/' }).promise;
}
function soltar() { aberto?.doc.destroy(); aberto = null; }

export async function guardarPdf(id, arquivo) {
  const dados = await arquivo.arrayBuffer();
  let doc;
  try { doc = await carregar(dados.slice(0)); } catch { throw new Error('Não foi possível ler este arquivo como PDF.'); }
  const paginas = doc.numPages;
  doc.destroy();
  await usar('readwrite', s => s.put({ nome: arquivo.name, paginas, dados }, id));
  navigator.storage?.persist?.().catch(() => {});
  soltar();
  return { nome: arquivo.name, paginas };
}
export async function removerPdf(id) { await usar('readwrite', s => s.delete(id)); soltar(); }

export async function abrirLeitor(id, titulo, pagina) {
  const el = document.createElement('div');
  el.className = 'leitor';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', titulo);
  el.innerHTML = `<header><button data-l="fechar">Fechar</button><strong></strong><span class="zoom"><button data-l="menos" aria-label="Diminuir">−</button><button data-l="mais" aria-label="Aumentar">+</button></span></header>
    <div class="folha" tabindex="0"><p class="aviso">Abrindo o livro…</p></div>
    <footer><button data-l="antes" aria-label="Página anterior">‹</button><label>Página <input type="number" inputmode="numeric" min="1"> <span></span></label><button data-l="depois" aria-label="Próxima página">›</button></footer>`;
  el.querySelector('strong').textContent = titulo;
  const quem = document.activeElement;
  const app = document.getElementById('app');
  document.body.append(el);
  document.body.classList.add('com-leitor');
  app.inert = true;
  const folha = el.querySelector('.folha'), campo = el.querySelector('input');
  let doc, n = pagina, zoom = 1, vez = 0, tarefa;

  const fechar = () => {
    vez++; tarefa?.cancel(); el.remove(); app.inert = false;
    document.body.classList.remove('com-leitor');
    removeEventListener('resize', desenhar); removeEventListener('popstate', fechar); removeEventListener('keydown', tecla);
    quem?.focus?.({ preventScroll: true });
  };
  async function desenhar() {
    if (!doc) return;
    const minha = ++vez;
    tarefa?.cancel();
    const pg = await doc.getPage(n);
    if (minha !== vez) return;
    const base = pg.getViewport({ scale: 1 });
    const largura = Math.min(folha.clientWidth, 900) * zoom;
    // Limite de pixels: o Safari do iPhone não desenha telas de desenho muito grandes.
    const dpr = Math.min(devicePixelRatio || 1, Math.sqrt(12e6 / (largura * largura * base.height / base.width)));
    const vp = pg.getViewport({ scale: largura / base.width * dpr });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    c.style.width = largura + 'px';
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Página ${n}`);
    tarefa = pg.render({ canvasContext: c.getContext('2d'), viewport: vp });
    try { await tarefa.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') return; throw e; }
    if (minha !== vez) return;
    folha.replaceChildren(c);
    campo.value = n; el.dataset.pagina = n;
  }
  const falhou = () => { folha.innerHTML = '<p class="aviso">Não foi possível mostrar esta página. Em Ajustes, escolha o PDF de novo.</p>'; };
  const ir = p => {
    if (!doc || !Number.isFinite(p)) { campo.value = n; return; }
    n = Math.min(doc.numPages, Math.max(1, Math.round(p)));
    folha.scrollTo(0, 0); desenhar().catch(falhou);
  };
  const tecla = e => {
    if (e.key === 'Escape') history.back();
    else if (e.target !== campo && e.key === 'ArrowRight') ir(n + 1);
    else if (e.target !== campo && e.key === 'ArrowLeft') ir(n - 1);
  };
  el.addEventListener('click', e => {
    const a = e.target.closest('[data-l]')?.dataset.l;
    if (a === 'fechar') history.back();
    if (a === 'antes') ir(n - 1);
    if (a === 'depois') ir(n + 1);
    if (a === 'mais' || a === 'menos') { zoom = Math.min(3, Math.max(1, zoom + (a === 'mais' ? .5 : -.5))); desenhar().catch(falhou); }
  });
  campo.addEventListener('change', () => ir(campo.valueAsNumber));
  history.pushState({ leitor: true }, ''); // o gesto de voltar fecha o leitor
  addEventListener('popstate', fechar); addEventListener('resize', desenhar); addEventListener('keydown', tecla);
  el.querySelector('[data-l=fechar]').focus();

  try {
    if (aberto?.id !== id) {
      soltar();
      const r = await usar('readonly', s => s.get(id));
      if (!r) throw new Error('sem pdf');
      aberto = { id, doc: await carregar(r.dados) };
    }
    if (!el.isConnected) return;
    doc = aberto.doc;
    campo.max = doc.numPages;
    el.querySelector('label span').textContent = 'de ' + doc.numPages;
    n = Math.min(n, doc.numPages);
    await desenhar();
  } catch { falhou(); }
}
