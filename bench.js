"use strict";

(() => {
  const modules = {
    bmw: { id: "VIRTUAL-BMW-E90", idle: 700, limit: 6400, response: 100, load: 100 },
    z: { id: "VIRTUAL-NISSAN-Z34", idle: 750, limit: 6800, response: 100, load: 100 }
  };
  const presets = {
    pedal: { response: 115 },
    track: { response: 120, load: 105 },
    economy: { response: 90, load: 85 },
    rev: { limit: 6000 }
  };
  const modes = { referencia: "Referência", pedal: "Resposta ao pedal", track: "Track day",
    economy: "Fuel savings", rev: "Limite de giro virtual" };
  const parameters = { idle: ["Marcha lenta simulada", "rpm"], limit: ["Limite de giro simulado", "rpm"],
    response: ["Índice de resposta ao pedal", ""], load: ["Índice de carga virtual", ""] };
  const states = new Map();
  const stateKey = id => "oficina-obd/ecu-virtual-v1/" + id;
  const logKey = "oficina-obd/ecu-virtual-registro-v1";
  // Janela de alimentação didática: fora dela a bancada recusa gravar ou restaurar.
  const supply = { min: 12.5, max: 15 };
  let attempts = [];
  try {
    const saved = JSON.parse(localStorage.getItem(logKey) || "[]");
    if (Array.isArray(saved)) attempts = saved.filter(entry => entry && typeof entry.time === "string").slice(-200);
  } catch {
    // Sem armazenamento local, o registro vale só para esta sessão.
  }
  let online = true;
  let operation = false;
  let backup;

  function factory(id) {
    const { id: module, ...calibration } = modules[id];
    return { module, version: 1, revision: 0, mode: "referencia", calibration };
  }

  function load(id) {
    if (states.has(id)) return states.get(id);
    try {
      const stored = localStorage.getItem(stateKey(id));
      if (stored) {
        const entry = JSON.parse(stored);
        if (entry.interrupted === true || (validImage(entry.image, id) && validPending(entry.pending))) return entry;
      }
    } catch {
      // Allow a session-only simulator if browser storage is unavailable.
    }
    return { image: factory(id), interrupted: false };
  }

  function store(id, state) {
    try {
      localStorage.setItem(stateKey(id), JSON.stringify(state));
      states.delete(id);
      return true;
    } catch {
      states.set(id, state);
      return false;
    }
  }

  function validImage(image, id) {
    return image?.module === modules[id].id && image.version === 1 &&
      Number.isSafeInteger(image.revision) && image.revision >= 0 &&
      (image.mode === "referencia" || Object.hasOwn(presets, image.mode)) &&
      Object.keys(parameters).every(key => Number.isInteger(image.calibration?.[key]) &&
        image.calibration[key] >= 1 && image.calibration[key] <= 10000);
  }

  function validPending(pending) {
    return pending === undefined || (/^[a-f0-9]{64}$/.test(pending?.expectedSha) && /^[a-f0-9]{64}$/.test(pending.previousSha));
  }

  function voltage() {
    const value = $("benchVoltage").value === "" ? NaN : Number($("benchVoltage").value);
    return { value, valid: Number.isFinite(value) && value >= supply.min && value <= supply.max };
  }

  function requireSupply() {
    const { value, valid } = voltage();
    if (!valid) {
      throw new Error("Alimentação inválida (" + (Number.isFinite(value) ? formatNumber.format(value) + " V" : "sem leitura") +
        "). A bancada só grava entre " + formatNumber.format(supply.min) + " e " + formatNumber.format(supply.max) + " V.");
    }
  }

  function record(id, operation, result, details = {}) {
    const { value } = voltage();
    attempts.push({ time: new Date().toISOString(), module: modules[id].id, operation, result,
      voltage: Number.isFinite(value) ? value : null, ...details });
    attempts = attempts.slice(-200);
    try {
      localStorage.setItem(logKey, JSON.stringify(attempts));
    } catch {
      // Idem.
    }
  }

  function drawLog(id) {
    const body = $("benchLog").tBodies[0];
    const rows = attempts.filter(entry => entry.module === modules[id].id).slice(-12).reverse();
    body.replaceChildren();
    for (const entry of rows) {
      const row = body.insertRow();
      for (const value of [formatDate.format(new Date(entry.time)), entry.operation,
        entry.voltage === null ? "—" : formatNumber.format(entry.voltage) + " V", entry.result]) {
        row.insertCell().textContent = value;
      }
    }
    if (!rows.length) {
      const cell = body.insertRow().insertCell();
      cell.colSpan = 4;
      cell.textContent = "Nenhuma operação registrada para este módulo.";
    }
    $("benchLogExport").disabled = !attempts.length;
    $("benchLogClear").disabled = operation || !attempts.length;
  }

  function nextImage(image, mode) {
    return { ...image, revision: image.revision + 1, mode, calibration: { ...image.calibration, ...presets[mode] } };
  }

  function describe(image) {
    const { idle, limit, response, load } = image.calibration;
    return [
      ["Saída do pedal", formatNumber.format(Math.min(100, 40 * response / 100)) + "%"],
      ["Giro após limite", formatNumber.format(Math.min(8000, limit)) + " rpm"],
      ["Marcha lenta", formatNumber.format(idle) + " rpm"],
      ["Índice de carga", formatNumber.format(load)]
    ];
  }

  async function digest(image) {
    return hashFile(new Blob([JSON.stringify(image)], { type: "application/json" }));
  }

  function benchNotice(message, error = false) {
    $("benchMessage").textContent = message;
    $("benchMessage").classList.toggle("error", error);
    $("benchMessage").hidden = !message;
  }

  function draw() {
    const id = $("benchTarget").value;
    const { image, interrupted, pending } = load(id);
    const unknown = Boolean(pending) && !interrupted;
    const readable = online && !interrupted && !unknown;
    const power = voltage();
    const matchingBackup = Boolean(backup && image && JSON.stringify(backup.image) === JSON.stringify(image));
    $("benchTarget").disabled = operation;
    $("benchMode").disabled = operation;
    $("benchPower").disabled = operation;
    $("benchPower").textContent = online ? "Desconectar módulo virtual" : "Reconectar módulo virtual";
    $("benchBackup").disabled = operation || !readable;
    const block = !online ? "Reconecte o módulo virtual." :
      interrupted ? "Gravação interrompida. Restaure um backup antes de gravar de novo." :
      unknown ? "Estado desconhecido. Confira por leitura antes de qualquer nova gravação." :
      !matchingBackup ? "Salve o backup da revisão atual para liberar a gravação." :
      !power.valid ? "Alimentação fora da faixa de " + formatNumber.format(supply.min) + " a " + formatNumber.format(supply.max) + " V." : "";
    $("benchBlock").textContent = block;
    $("benchFlash").disabled = operation || Boolean(block);
    $("benchFault").disabled = $("benchFlash").disabled;
    $("benchVoltage").disabled = operation;
    $("benchVerify").disabled = operation || !online || !unknown;
    $("benchRestore").disabled = operation || !online || !power.valid;
    $("benchBackupFile").disabled = operation || !online;
    renderDetails("benchState", [
      ["Identificação", modules[id].id],
      ["Conexão", online ? "Conectado" : "Desconectado"],
      ["Calibração", interrupted ? "Gravação interrompida · requer restauração" :
        unknown ? "Estado desconhecido · requer conferência por leitura" :
        readable ? "Revisão " + image.revision + " · " + modes[image.mode] : "Leitura suspensa"],
      ["Alimentação", (Number.isFinite(power.value) ? formatNumber.format(power.value) + " V" : "Sem leitura") +
        (power.valid ? " · dentro da faixa" : " · fora da faixa de gravação")],
      ["Backup", matchingBackup ? "Backup da revisão atual salvo" : "Backup da revisão atual pendente"]
    ]);
    const proposed = readable ? nextImage(image, $("benchMode").value) : null;
    renderDetails("benchPlan", Object.entries(parameters).map(([key, [label, unit]]) =>
      [label, proposed ? image.calibration[key] + " → " + proposed.calibration[key] + (unit ? " " + unit : "") : "—"]));
    renderDetails("benchOutput", readable ? describe(image) : [["Estado", "Leitura indisponível."]]);
    drawLog(id);
  }

  async function run(action) {
    if (operation) return;
    operation = true;
    benchNotice("");
    draw();
    try {
      await action($("benchTarget").value);
    } catch (error) {
      benchNotice(error.message, true);
    } finally {
      operation = false;
      draw();
    }
  }

  $("benchTarget").addEventListener("change", () => {
    online = true;
    backup = undefined;
    $("benchRestoreForm").reset();
    $("benchFlashForm").reset();
    benchNotice("");
    draw();
  });
  $("benchMode").addEventListener("change", draw);
  $("benchVoltage").addEventListener("input", draw);
  $("benchPower").addEventListener("click", () => {
    online = !online;
    benchNotice(online ? "ECU virtual reconectada. A leitura veio da imagem gravada." : "ECU virtual desconectada.");
    draw();
  });
  $("benchBackup").addEventListener("click", () => run(async id => {
    const state = load(id);
    if (!online || state.interrupted || state.pending) throw new Error("O módulo virtual precisa responder e estar em estado conhecido para salvar o backup.");
    const sha256 = await digest(state.image);
    backup = { type: "oficina-obd-backup-virtual", image: state.image, sha256 };
    downloadJson("backup-virtual-" + id + "-r" + state.image.revision + ".json", backup);
    record(id, "Backup", "Backup da revisão " + state.image.revision + " salvo", { sha256 });
    benchNotice("Backup da revisão " + state.image.revision + " salvo e pronto para a gravação virtual.");
  }));
  $("benchFlashForm").addEventListener("submit", event => {
    event.preventDefault();
    run(async id => {
      const state = load(id);
      const mode = $("benchMode").value;
      const fault = $("benchFault").value;
      const operationName = "Gravação · " + modes[mode];
      if (state.pending && !state.interrupted) throw new Error("Estado desconhecido. Confira por leitura antes de gravar.");
      if (!online || state.interrupted || !backup || backup.sha256 !== await digest(state.image)) {
        throw new Error("Salve o backup da revisão atual antes de gravar.");
      }
      try {
        requireSupply();
      } catch (error) {
        record(id, operationName, "Bloqueada · alimentação inválida", { backupSha: backup.sha256 });
        throw error;
      }
      const newImage = nextImage(state.image, mode);
      const pending = { expectedSha: await digest(newImage), previousSha: backup.sha256 };
      if (JSON.stringify(load(id)) !== JSON.stringify(state)) throw new Error("A revisão mudou. Salve um novo backup.");
      const details = { backupSha: pending.previousSha, expectedSha: pending.expectedSha };
      store(id, { image: null, interrupted: true });
      $("benchFault").value = "";
      if (fault === "interrupt") {
        record(id, operationName, "Interrompida · requer restauração", details);
        throw new Error("Interrupção simulada. A ECU virtual só volta a responder após restaurar um backup.");
      }
      if (fault === "lost-written" || fault === "lost-unwritten") {
        // A resposta final se perdeu: a bancada não sabe se a imagem nova entrou.
        store(id, { image: fault === "lost-written" ? newImage : state.image, interrupted: false, pending });
        record(id, operationName, "Estado desconhecido · resposta perdida", details);
        throw new Error("A ECU virtual não confirmou a gravação. Estado desconhecido: confira por leitura antes de qualquer nova gravação.");
      }
      const persistent = store(id, { image: newImage, interrupted: false });
      const readback = load(id).image;
      const readbackSha = readback ? await digest(readback) : null;
      if (readbackSha !== pending.expectedSha) {
        record(id, operationName, "Leitura pós-gravação divergente", { ...details, readbackSha });
        throw new Error("A leitura pós-gravação divergiu.");
      }
      record(id, operationName, "Gravação confirmada · revisão " + readback.revision, { ...details, readbackSha });
      benchNotice("Revisão " + readback.revision + " gravada e verificada por leitura." +
        (persistent ? "" : " O navegador permite persistência somente nesta sessão."));
    });
  });
  $("benchVerify").addEventListener("click", () => run(async id => {
    const state = load(id);
    if (!online || state.interrupted || !state.pending) throw new Error("Não há gravação pendente de conferência.");
    const readbackSha = await digest(state.image);
    const details = { expectedSha: state.pending.expectedSha, backupSha: state.pending.previousSha, readbackSha };
    if (readbackSha === state.pending.expectedSha) {
      store(id, { image: state.image, interrupted: false });
      record(id, "Conferência por leitura", "Gravação confirmada · revisão " + state.image.revision, details);
      benchNotice("A leitura confere com a imagem esperada. Revisão " + state.image.revision + " confirmada.");
    } else if (readbackSha === state.pending.previousSha) {
      store(id, { image: state.image, interrupted: false });
      record(id, "Conferência por leitura", "Gravação não ocorreu · módulo inalterado na revisão " + state.image.revision, details);
      benchNotice("A leitura confere com o backup anterior. A gravação não ocorreu e o módulo segue na revisão " + state.image.revision + ".");
    } else {
      store(id, { image: null, interrupted: true });
      record(id, "Conferência por leitura", "Imagem divergente · requer restauração", details);
      throw new Error("A leitura não confere com o backup nem com a imagem esperada. Restaure um backup.");
    }
  }));
  $("benchRestoreForm").addEventListener("submit", event => {
    event.preventDefault();
    run(async id => {
      if (!online) throw new Error("Reconecte a ECU virtual antes de restaurar.");
      try {
        requireSupply();
      } catch (error) {
        record(id, "Restauração", "Bloqueada · alimentação inválida");
        throw error;
      }
      const saved = await readJson($("benchBackupFile"));
      if (saved?.type !== "oficina-obd-backup-virtual" || !validImage(saved.image, id) ||
          !/^[a-f0-9]{64}$/.test(saved.sha256) || saved.sha256 !== await digest(saved.image)) {
        record(id, "Restauração", "Recusada · backup alterado ou de outro módulo");
        throw new Error("Backup alterado ou de outro módulo virtual.");
      }
      store(id, { image: saved.image, interrupted: false });
      const restored = load(id).image;
      if (!restored || await digest(restored) !== saved.sha256) throw new Error("A imagem restaurada divergiu do backup.");
      backup = saved;
      record(id, "Restauração", "Restauração confirmada · revisão " + restored.revision, { backupSha: saved.sha256, readbackSha: saved.sha256 });
      benchNotice("Backup restaurado. SHA-256 e leitura conferem com a revisão " + restored.revision + ".");
    });
  });
  $("benchLogExport").addEventListener("click", () => {
    downloadJson("registro-bancada-virtual.json", { type: "oficina-obd-registro-bancada", version: 1, simulated: true,
      time: new Date().toISOString(), supply, attempts });
  });
  $("benchLogClear").addEventListener("click", () => {
    attempts = [];
    try {
      localStorage.removeItem(logKey);
    } catch {
      // Idem.
    }
    draw();
  });
  window.addEventListener("storage", event => {
    if (event.key === stateKey($("benchTarget").value)) draw();
  });
  draw();
})();
