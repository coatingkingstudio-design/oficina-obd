"use strict";

// Ficha do carro e simulação didática de carga por modo.
// Nada aqui mede o carro real nem define limite seguro: é um modelo de estudo,
// alimentado pelo que o motorista declara e pelos indícios do OBD-II.
(() => {
  const MAX_FILE = 64 * 1024 * 1024;
  const KINDS = {
    photo: { input: "carPhotos", label: "Foto", tag: "img" },
    under: { input: "carUnder", label: "Foto de baixo", tag: "img" },
    video: { input: "carVideos", label: "Vídeo", tag: "video" }
  };

  // Suporte declarado (quanto mais, mais margem no modelo). Pesos didáticos.
  const fuels = {
    comum: ["Gasolina comum", 0],
    aditivada: ["Gasolina aditivada", 8],
    premium: ["Gasolina premium / alta octanagem", 18],
    e85: ["Etanol / E85", 30]
  };
  const health = {
    revisado: ["Original revisado", 20, false],
    leve: ["Desgaste leve", 8, false],
    alto: ["Desgaste alto", -18, true],
    desconhecido: ["Desconhecido", 0, true]
  };
  const mods = {
    intake: ["Admissão / filtro", 4],
    exhaust: ["Downpipe / escape", 6],
    intercooler: ["Intercooler / radiador extra", 15],
    fueling: ["Bomba / injetores maiores", 15],
    clutch: ["Embreagem reforçada", 4],
    meth: ["Metanol / water-meth", 14]
  };
  // Demanda de carga por modo que o motorista pode pedir.
  const demand = {
    economy: ["Fuel savings", 35],
    pedal: ["Resposta ao pedal", 48],
    street: ["Pancada na rua", 70],
    track: ["Track day / pista", 90]
  };

  const media = { photo: [], under: [], video: [] };

  function fill(select, source, keep) {
    for (const [value, [label]] of Object.entries(source)) {
      const option = create("option", label);
      option.value = value;
      select.append(option);
    }
    if (keep) select.value = keep;
  }
  fill($("carFuel"), fuels);
  fill($("carHealth"), health);
  fill($("loadMode"), demand);
  for (const [id, [label]] of Object.entries(mods)) {
    const box = create("input");
    box.type = "checkbox";
    box.value = id;
    const item = create("label");
    item.append(box, document.createTextNode(label));
    $("carMods").append(item);
  }

  function selectedMods() {
    return Array.from($("carMods").querySelectorAll("input:checked"), box => box.value);
  }

  function support() {
    let score = fuels[$("carFuel").value][1] + health[$("carHealth").value][1];
    for (const id of selectedMods()) score += mods[id][1];
    return score;
  }

  function mediaItems() {
    return [...media.photo, ...media.under, ...media.video];
  }

  function renderGallery() {
    const total = mediaItems().length;
    $("carMediaCount").textContent = total ? total + " mídia(s) anexada(s) nesta sessão · " +
      media.photo.length + " foto(s), " + media.under.length + " de baixo, " + media.video.length + " vídeo(s)" :
      "Nenhuma mídia anexada.";
    const figures = [];
    for (const [kind, { label, tag }] of Object.entries(KINDS)) {
      media[kind].forEach((item, index) => {
        const figure = create("figure");
        const view = document.createElement(tag);
        view.src = item.url;
        if (tag === "video") {
          view.controls = true;
          view.preload = "metadata";
        } else {
          view.alt = label + " · " + item.name;
          view.loading = "lazy";
        }
        const caption = create("figcaption");
        const name = create("span", item.name);
        name.title = item.name;
        const remove = create("button", "Remover");
        remove.type = "button";
        remove.addEventListener("click", () => {
          URL.revokeObjectURL(item.url);
          media[kind].splice(index, 1);
          renderGallery();
        });
        caption.append(create("span", label, "kind"), name, remove);
        figure.append(view, caption);
        figures.push(figure);
      });
    }
    $("carGallery").replaceChildren(...figures);
    $("carClear").disabled = !total;
  }

  function addFiles(kind) {
    const input = $(KINDS[kind].input);
    const skipped = [];
    for (const file of input.files) {
      if (file.size > MAX_FILE) {
        skipped.push(file.name);
        continue;
      }
      media[kind].push({ name: file.name, size: file.size, type: file.type || "", file, url: URL.createObjectURL(file) });
    }
    input.value = "";
    renderGallery();
    if (skipped.length) {
      $("carMediaCount").textContent = "Ignorado(s) por passar de 64 MB: " + skipped.join(", ") +
        ". Guarde o arquivo grande à parte e anexe um trecho menor.";
    }
  }

  function clamp(value) {
    return Math.max(0, Math.min(100, Math.round(value)));
  }

  // Modelo didático: margem sobe com suporte declarado e cai com a demanda do modo.
  function computeLoad() {
    const [modeLabel, load] = demand[$("loadMode").value];
    const score = support();
    const margin = clamp(55 + score * 0.6 - (load - 35) * 1.15);
    const band = margin >= 66 ? "alta" : margin >= 40 ? "media" : "baixa";
    return { modeLabel, load, score, margin, band, uncertain: health[$("carHealth").value][2] };
  }

  function obdHints() {
    const hints = [];
    if (!current || current.source !== "obd") {
      hints.push(["Sem leitura real vinculada. Faça um diagnóstico OBD-II do carro para cruzar com a ficha.", false]);
      return hints;
    }
    const value = key => current.metrics?.[key]?.value;
    for (const [key, label] of [["ltft1", "Correção longa · Banco 1"], ["ltft2", "Correção longa · Banco 2"]]) {
      const trim = value(key);
      if (typeof trim === "number" && Math.abs(trim) >= 10) {
        hints.push([label + " em " + formatNumber.format(trim) + "% · mistura fora do esperado, investigar antes de puxar.", true]);
      }
    }
    const intake = value("intake");
    if (typeof intake === "number" && intake >= 55) {
      hints.push(["Temperatura da admissão em " + formatNumber.format(intake) + " °C · ar quente reduz a margem de detonação.", true]);
    }
    const coolant = value("coolant");
    if (typeof coolant === "number" && coolant >= 105) {
      hints.push(["Temperatura do líquido em " + formatNumber.format(coolant) + " °C · motor quente, não é hora de carga alta.", true]);
    }
    const codes = [...(current.stored || []), ...(current.pending || [])];
    if (codes.length) hints.push(["Códigos presentes: " + [...new Set(codes)].join(", ") + " · resolva antes de aumentar a carga.", true]);
    if (!hints.length) hints.push(["Nenhum indício de alerta nos PIDs lidos. Mesmo assim, confirme com log sob carga.", false]);
    return hints;
  }

  function renderLoad() {
    const { modeLabel, load, score, margin, band, uncertain } = computeLoad();
    const bandLabel = { alta: "margem alta (simulado)", media: "margem média (simulado)",
      baixa: "margem baixa — risco de detonação no modelo (simulado)" }[band];
    renderDetails("loadResult", [
      ["Modo pedido", modeLabel],
      ["Demanda de carga (modelo)", formatNumber.format(load) + " / 100"],
      ["Suporte declarado (modelo)", formatNumber.format(score) + " pts"],
      ["Margem simulada", formatNumber.format(margin) + "%"]
    ]);
    const bar = $("loadBar");
    bar.dataset.band = band;
    bar.firstElementChild.style.width = margin + "%";
    const items = [create("li")];
    const strong = create("strong", bandLabel, "load-band");
    strong.dataset.band = band;
    items[0].append(strong);
    if (uncertain) items.push(create("li", "Estado mecânico incerto: o modelo não substitui uma inspeção.", "warn"));
    $("loadResult").append(...items);
    $("loadHints").replaceChildren(...obdHints().map(([text, warn]) => create("li", text, warn ? "warn" : "")));
  }

  async function digestFile(file) {
    try {
      return await hashFile(file);
    } catch {
      return null;
    }
  }

  async function exportProfile() {
    $("carExport").disabled = true;
    try {
      const items = [];
      for (const [kind, { label }] of Object.entries(KINDS)) {
        for (const item of media[kind]) {
          items.push({ kind, label, name: item.name, size: item.size, type: item.type, sha256: await digestFile(item.file) });
        }
      }
      const { modeLabel, load, score, margin, band } = computeLoad();
      downloadJson("ficha-carro-" + vehicle.value + ".json", {
        type: "oficina-obd-ficha-carro", version: 1, simulated: true, time: new Date().toISOString(),
        vehicle: vehicle.value, vehicleName: profiles[vehicle.value]?.name || null,
        setup: {
          fuel: fuels[$("carFuel").value][0], health: health[$("carHealth").value][0],
          mods: selectedMods().map(id => mods[id][0]), notes: $("carNotes").value.trim()
        },
        loadModel: { disclaimer: "Modelo didático, não é medição nem limite seguro.",
          mode: modeLabel, demand: load, support: score, margin, band },
        media: items,
        obd: current?.source === "obd" ? {
          vin: current.vin || null, time: current.time, calibrations: current.calibrations || [],
          stored: current.stored || [], pending: current.pending || []
        } : null
      });
    } finally {
      $("carExport").disabled = false;
    }
  }

  function clearMedia() {
    for (const item of mediaItems()) URL.revokeObjectURL(item.url);
    media.photo = [];
    media.under = [];
    media.video = [];
    renderGallery();
  }

  for (const kind of Object.keys(KINDS)) $(KINDS[kind].input).addEventListener("change", () => addFiles(kind));
  for (const id of ["carFuel", "carHealth", "loadMode"]) $(id).addEventListener("change", renderLoad);
  $("carMods").addEventListener("change", renderLoad);
  $("carExport").addEventListener("click", exportProfile);
  $("carClear").addEventListener("click", clearMedia);
  // Recalcula os indícios ao abrir a aba, já com a leitura OBD atual.
  for (const button of document.querySelectorAll('[data-page="bancada"]')) {
    button.addEventListener("click", renderLoad);
  }

  renderGallery();
  renderLoad();
})();
