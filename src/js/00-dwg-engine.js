    // ============================================================================
    // MOTORI DI IMPORTAZIONE CARICATI SU RICHIESTA (LibreDWG WASM e pdf.js)
    // ============================================================================
    // pdf.js 6.5.438 (Mozilla, Apache-2.0, testo in src/vendor/pdfjs/LICENSE) è incorporato nella pagina: leggere
    // un PDF non usa la rete. Versione successiva alla correzione di CVE-2024-4367; in più i PDF si aprono con
    // isEvalSupported: false (nessun codice generato dai font del PDF). Anche LibreDWG-web 0.9.3 (GPL-3.0, contiene GNU
    // LibreDWG 0.14.8608; testo in src/vendor/libredwg-web/COPYING) è incorporato: modulo unico e WebAssembly compresso
    // (~2 MB), preparati da tools/vendor-libredwg-web.mjs. Nessun file si scarica dalla rete, nemmeno per i DWG.
    // Le versioni 0.1.x (LibreDWG del 2025) avevano vulnerabilità note dal 2026.
    const LIBREDWG_URL = "@embed:vendor/libredwg-web/libredwg-web.mjs";
    const LIBREDWG_WASM_GZ = "@embed:vendor/libredwg-web/libredwg-web.wasm.gz";
    const PDFJS_URL = "@embed:vendor/pdfjs/pdf.min.mjs";
    const PDFJS_WORKER_URL = "@embed:vendor/pdfjs/pdf.worker.min.mjs";

    // data URI -> byte.
    function dataUriToBytes(uri) {
      const bin = atob(uri.slice(uri.indexOf(",") + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }


    function setEngineBadge(text, tone) {
      const badge = document.getElementById("wasmStatusBadge");
      if (!badge) return;
      const tones = {
        idle: "bg-slate-800 text-slate-300 border-slate-700",
        busy: "bg-amber-500/15 text-amber-200 border-amber-500/40",
        ok: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
        error: "bg-red-500/15 text-red-200 border-red-500/40"
      };
      badge.textContent = text;
      badge.className = `text-xs mono px-2 py-0.5 rounded border font-semibold ${tones[tone] || tones.idle}`;
    }

    // WebAssembly incorporato: data URI gzip -> byte.
    async function libreDwgWasmBinary() {
      const stream = new Blob([dataUriToBytes(LIBREDWG_WASM_GZ)]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    // Codice del worker. È un worker classico: aperta da file:// (CartesioCAD, pagina salvata sul PC) la pagina non può
    // avviare worker di tipo modulo da un Blob, né un worker può importare un Blob creato dalla pagina. Il modulo di
    // LibreDWG-web arriva quindi nel messaggio e il worker lo importa da un Blob suo. Restituisce solo ciò che serve
    // alla pagina: le entità e i blocchi.
    const DWG_WORKER_CODE = `
self.onmessage = async (ev) => {
  try {
    const url = URL.createObjectURL(new Blob([ev.data.module], { type: "text/javascript" }));
    const { createModule, LibreDwg, Dwg_File_Type } = await import(url);
    const wasm = await createModule({ wasmBinary: ev.data.wasm, locateFile: name => name });
    const lib = LibreDwg.createByWasmInstance(wasm);
    const ptr = lib.dwg_read_data(ev.data.file, Dwg_File_Type.DWG);
    if (!ptr) throw new Error("il file non è stato decodificato");
    const db = lib.convert(ptr) || {};
    const blocks = (db.tables && db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || [];
    self.postMessage({ result: { entities: db.entities || [], tables: { BLOCK_RECORD: { entries: blocks } } } });
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) });
  }
};
`;
    // Lo stesso per i PDF, con pdf.js tutto dentro questo worker. Il suo motore (pdf.worker) si carica per primo: così
    // pdf.js lo usa qui e non prova ad avviare un altro worker (da file:// non partirebbe).
    const PDF_WORKER_CODE = `
self.onmessage = async (ev) => {
  const { file, module, engine } = ev.data;
  self.onmessage = null;
  try {
    const load = bytes => import(URL.createObjectURL(new Blob([bytes], { type: "text/javascript" })));
    await load(engine);
    const lib = await load(module);
    const pdf = await lib.getDocument({ data: file, isEvalSupported: false, enableXfa: false }).promise;
    const pages = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const content = await (await pdf.getPage(p)).getTextContent();
      pages.push(content.items.filter(it => typeof it.str === "string")
        .map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 })));
    }
    self.postMessage({ result: pages });
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) });
  }
};
`;
    const READ_TIMEOUT_MS = 180000;   // oltre, la lettura si interrompe
    const READ_DIALOG_DELAY_MS = 400; // sotto, la finestra di avanzamento non compare

    // Finestra di avanzamento con Annulla (blocca il resto della pagina); restituisce la funzione che la chiude.
    function showReadProgress(fileName, onCancel) {
      const dialog = document.createElement("dialog");
      dialog.id = "readProgressDialog";
      dialog.setAttribute("aria-labelledby", "readProgressText");
      dialog.className = "bg-slate-900 text-slate-100 border border-slate-600 rounded-lg shadow-2xl p-5 text-sm max-w-md";
      const text = document.createElement("p");
      text.id = "readProgressText";
      text.className = "mb-4";
      const started = Date.now();
      const update = () => { text.textContent = `Lettura di "${fileName}"… ${Math.round((Date.now() - started) / 1000)} s`; };
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Annulla";
      button.className = "px-3 py-1.5 rounded border border-slate-500 font-semibold hover:bg-slate-800";
      button.onclick = onCancel;
      // Esc annulla la lettura e non arriva alle scorciatoie della pagina.
      dialog.addEventListener("keydown", ev => ev.stopPropagation());
      dialog.addEventListener("cancel", ev => { ev.preventDefault(); onCancel(); });
      dialog.append(text, button);
      update();
      const timer = setInterval(update, 1000);
      const opener = setTimeout(() => { document.body.appendChild(dialog); dialog.showModal(); button.focus(); }, READ_DIALOG_DELAY_MS);
      return () => { clearTimeout(opener); clearInterval(timer); if (dialog.open) dialog.close(); dialog.remove(); };
    }

    // Legge un file in un worker usato una volta sola, con tempo massimo e Annulla: un file rovinato o costruito apposta
    // non blocca la pagina e non lascia niente in memoria per i file dopo. `prepare` dà il messaggio per il worker; la
    // risposta è { result } o { error } (il resto si ignora: il motore di pdf.js manda anche messaggi suoi).
    // L'errore di una lettura annullata dall'utente ha cancelled = true.
    async function readInWorker(kind, code, prepare, fileName) {
      setEngineBadge(`Lettura ${kind}…`, "busy");
      let worker = null, url = null, timer = null, closeProgress = () => {};
      try {
        const result = await new Promise((resolve, reject) => {
          const cancel = () => reject(Object.assign(new Error("lettura annullata"), { cancelled: true }));
          closeProgress = showReadProgress(fileName, cancel);
          timer = setTimeout(() => reject(new Error(`lettura interrotta dopo ${READ_TIMEOUT_MS / 1000} secondi`)), READ_TIMEOUT_MS);
          prepare().then(message => {
            if (!closeProgress) return;   // annullata mentre si preparava il motore
            url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
            worker = new Worker(url);
            worker.onerror = ev => { ev.preventDefault(); reject(new Error(`motore ${kind} non disponibile${ev.message ? ": " + ev.message : ""}`)); };
            worker.onmessageerror = () => reject(new Error("risultato della lettura non valido"));
            worker.onmessage = ev => {
              const m = ev.data || {};
              if (m.result) resolve(m.result);
              else if (m.error) reject(new Error(m.error));
            };
            worker.postMessage(message);
          }).catch(reject);
        });
        setEngineBadge(`Motore ${kind} pronto`, "ok");
        return result;
      } catch (err) {
        const cancelled = err && err.cancelled;
        setEngineBadge(cancelled ? `Lettura ${kind} annullata` : `Lettura ${kind} non riuscita`, cancelled ? "idle" : "error");
        throw err;
      } finally {
        clearTimeout(timer);
        closeProgress();
        closeProgress = null;
        if (worker) worker.terminate();
        if (url) URL.revokeObjectURL(url);
      }
    }

    // DWG (ArrayBuffer) letto con LibreDWG: { entities, tables: { BLOCK_RECORD } }.
    function readDwgInWorker(buf, fileName) {
      return readInWorker("DWG", DWG_WORKER_CODE, async () => ({
        file: buf, wasm: await libreDwgWasmBinary(), module: dataUriToBytes(LIBREDWG_URL)
      }), fileName);
    }

    // Testi di un PDF (ArrayBuffer) letti con pdf.js: per ogni pagina, l'elenco di { str, x, y, w }.
    function readPdfTextInWorker(buf, fileName) {
      return readInWorker("PDF", PDF_WORKER_CODE, async () => ({
        file: buf, module: dataUriToBytes(PDFJS_URL), engine: dataUriToBytes(PDFJS_WORKER_URL)
      }), fileName);
    }

    function toggleDwgInspector() {
      document.getElementById("dwgInspectorModal").classList.toggle("hidden");
    }

