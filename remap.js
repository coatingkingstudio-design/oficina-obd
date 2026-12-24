// Pacote para o remap: junta em um arquivo .zip tudo o que o tuner pede antes de mexer no carro
// (identificação da ECU, saúde do motor, gravação de marcha lenta e a ficha do carro). Só leitura.
(() => {
  const $ = (id) => document.getElementById(id);
  const CANAIS = ["rpm", "speed", "pedal", "throttle", "load", "map", "maf", "timing", "stft1", "ltft1", "stft2", "ltft2", "lambda1", "coolant", "intake", "voltage"];
  const SEGUNDOS = 30, FAIXA = [2200, 2800], ALVO_S = 10, LIMITE_S = 60;

  // ---- ZIP sem compressão (arquivos de texto pequenos) ----
  const TABELA = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (bytes) => { let c = 0xFFFFFFFF; for (const b of bytes) c = TABELA[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(arquivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    const agora = new Date();
    const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
    const dia = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
    let pos = 0;
    for (const [nome, texto] of arquivos) {
      const n = enc.encode(nome), d = enc.encode(texto), crc = crc32(d);
      const cab = new DataView(new ArrayBuffer(30));
      cab.setUint32(0, 0x04034B50, true); cab.setUint16(4, 20, true); cab.setUint16(6, 0x0800, true); cab.setUint16(8, 0, true);
      cab.setUint16(10, hora, true); cab.setUint16(12, dia, true); cab.setUint32(14, crc, true);
      cab.setUint32(18, d.length, true); cab.setUint32(22, d.length, true); cab.setUint16(26, n.length, true); cab.setUint16(28, 0, true);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014B50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true);
      cen.setUint16(12, hora, true); cen.setUint16(14, dia, true); cen.setUint32(16, crc, true);
      cen.setUint32(20, d.length, true); cen.setUint32(24, d.length, true); cen.setUint16(28, n.length, true); cen.setUint32(42, pos, true);
      partes.push(new Uint8Array(cab.buffer), n, d);
      central.push(new Uint8Array(cen.buffer), n);
      pos += 30 + n.length + d.length;
    }
    const tamCentral = central.reduce((s, p) => s + p.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054B50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamCentral, true); fim.setUint32(16, pos, true);
    return new Blob([...partes, ...central, new Uint8Array(fim.buffer)], { type: "application/zip" });
  }

  const passo = (i, estado) => { const li = $("remapSteps").children[i]; if (li) li.dataset.state = estado; };
  const num = (v, casas = 1) => v == null ? "—" : Number(v).toFixed(casas);

  function avaliar(d) {
    const avisos = [], m = d.metrics || {};
    if ((d.stored || []).length) avisos.push("Há códigos de falha armazenados (" + d.stored.join(", ") + "). Resolva antes do remap.");
    if ((d.pending || []).length) avisos.push("Há códigos pendentes (" + d.pending.join(", ") + ").");
    if ((d.permanent || []).length) avisos.push("Há códigos permanentes (" + d.permanent.join(", ") + ").");
    if (d.readiness?.[0]?.mil) avisos.push("A luz de injeção está acesa.");
    for (const k of ["ltft1", "ltft2"]) if (m[k] && Math.abs(m[k].value) > 10) avisos.push("Correção longa de combustível alta no banco " + k.slice(-1) + " (" + num(m[k].value) + " %). Referência usual: até ±10 %. Pode indicar entrada falsa de ar, MAF sujo ou combustível.");
    if (m.coolant && m.coolant.value < 70) avisos.push("Motor frio na hora da leitura (" + num(m.coolant.value, 0) + " °C). Repita com o motor quente para o tuner ter a referência certa.");
    if (m.voltage && m.voltage.value < 12.5) avisos.push("Tensão baixa (" + num(m.voltage.value) + " V). Gravação de ECU exige bateria firme ou carregador.");
    return avisos;
  }

  function resumo(d, ficha, log, avisos) {
    const m = d.metrics || {}, L = [];
    const linha = (k, v) => L.push(k.padEnd(34, " ") + v);
    L.push("PACOTE PARA O REMAP · Oficina OBD", "Gerado em " + new Date(d.time).toLocaleString("pt-BR"), "");
    L.push("== VEÍCULO ==");
    linha("Perfil", d.vehicle === "z" ? "Nissan 370Z 2017 (VQ37VHR)" : d.vehicle === "bmw" ? "BMW 335i E90 2007" : "Genérico");
    linha("VIN", d.vin || "não informado");
    linha("ID de calibração (software)", (d.calibrations || []).join(", ") || "não informado");
    linha("Número de verificação (CVN)", (d.cvn || []).join(", ") || "não informado");
    linha("Protocolo", "OBD-II protocolo " + d.protocol);
    L.push("", "== FICHA DO CARRO (informada pelo dono) ==");
    linha("Câmbio", ficha.cambio || "—"); linha("Combustível usado", ficha.combustivel || "—"); linha("Quilometragem/milhas", ficha.odometro || "—");
    linha("Modificações", ficha.mods || "nenhuma informada"); linha("Objetivo", ficha.objetivo || "—"); linha("Uso", ficha.uso || "—");
    L.push("", "== RECURSOS PEDIDOS AO TUNER ==", ...(ficha.recursos.length ? ficha.recursos.map((r) => "- " + r) : ["Nenhum recurso extra pedido."]));
    L.push("", "== SAÚDE DO MOTOR ==");
    linha("Luz de injeção", d.readiness?.[0]?.mil ? "ACESA" : "apagada");
    linha("Códigos armazenados", (d.stored || []).join(", ") || "nenhum");
    linha("Códigos pendentes", (d.pending || []).join(", ") || "nenhum");
    linha("Códigos permanentes", d.permanent ? d.permanent.join(", ") || "nenhum" : "não informado");
    const mon = d.readiness?.[0]?.monitors || [];
    linha("Monitores incompletos", mon.filter((x) => !x.complete).map((x) => x.name).join(", ") || "nenhum");
    linha("Desde o apagamento de códigos", d.sinceClear?.km != null ? d.sinceClear.km + " km, " + (d.sinceClear.warmups ?? "?") + " aquecimentos" : "não informado");
    L.push("", "== LEITURA NO MOMENTO ==");
    for (const k of Object.keys(m)) if (PID_DEFINITIONS[k]) linha(PID_DEFINITIONS[k].name, num(m[k].value, PID_DEFINITIONS[k].unit === "rpm" ? 0 : 2) + " " + PID_DEFINITIONS[k].unit);
    L.push("", "== GRAVAÇÃO DE MARCHA LENTA (" + SEGUNDOS + " s, " + log.linhas + " amostras) ==");
    for (const k of log.canais) { const e = log.estat[k]; if (e.min == null) continue; linha(PID_DEFINITIONS[k].name, "mín " + num(e.min, 2) + " · média " + num(e.media, 2) + " · máx " + num(e.max, 2) + " " + PID_DEFINITIONS[k].unit); }
    L.push("", "== ETAPA DE 2.500 RPM ==", log.giro.feito ? "Concluída: " + log.giro.segundos + " s na faixa, " + log.giro.amostras + " amostras (fase 2500rpm no CSV)."
      : "Não concluída: " + log.giro.motivo + ".");
    L.push("", "== PONTOS DE ATENÇÃO ==", ...(avisos.length ? avisos.map((a) => "- " + a) : ["Nenhum ponto de atenção na leitura."]));
    L.push("", "Arquivos: dados.json (leitura completa), gravacao.csv (marcha lenta e 2.500 rpm), resumo.txt (este arquivo).",
      "Este pacote é de diagnóstico e identificação. Não contém o mapa da ECU; a leitura do mapa é feita pela ferramenta de gravação.");
    return L.join("\r\n") + "\r\n";
  }

  async function montar() {
    const aviso = $("remapStatus");
    if (typeof session === "undefined" || !session) { aviso.textContent = "Conecte o adaptador primeiro (aba Painel do carro)."; return; }
    if (busy) { aviso.textContent = "Aguarde a operação em andamento."; return; }
    if (polling) {
      polling.stop = true;
      for (let i = 0; i < 60 && polling; i++) await new Promise((r) => setTimeout(r, 50));
      if (polling) { aviso.textContent = "Pare a leitura ao vivo e tente de novo."; return; }
    }
    busy = true;
    $("remapBuild").disabled = true;
    [...$("remapSteps").children].forEach((li) => delete li.dataset.state);
    $("remapWarnings").replaceChildren();
    $("remapReady").dataset.state = "wait"; $("remapReady").textContent = "EM ANDAMENTO · ainda não está pronto";
    try { controls(); } catch { /* controles */ }
    let etapa = 0;
    try {
      passo(0, "run"); aviso.textContent = "Lendo identificação e saúde do motor…";
      const leitura = await session.snapshot();
      const quadro = await session.freezeFrame().catch(() => null);
      const cvnBruto = messages(await session.command("0906").catch(() => "")).find((b) => b[0] === 0x49 && b[1] === 6);
      const cvn = [];
      if (cvnBruto) for (let i = 3; i + 4 <= cvnBruto.length; i += 4) cvn.push(cvnBruto.slice(i, i + 4).map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join(""));
      const byte = async (cmd, pid, n) => findPayload(await session.command(cmd).catch(() => ""), 0x41, pid, n);
      const dist = await byte("0131", 0x31, 2), aq = await byte("0130", 0x30, 1);
      const perm = faultCodes(await session.command("0A").catch(() => ""), 0x4A, session.protocol);
      current = report("obd", { ...leitura, freezeFrame: quadro });
      const dados = { ...current, type: "oficina-obd-pacote-remap", cvn, permanent: perm,
        sinceClear: { km: dist ? dist[0] * 256 + dist[1] : null, warmups: aq ? aq[0] : null } };
      passo(0, "ok"); etapa = 1; passo(1, "run");

      const canais = CANAIS.filter((k) => session.pidFor(k));
      const linhasCsv = ["tempo_s,fase," + canais.join(",")], estat = Object.fromEntries(canais.map((k) => [k, { min: Infinity, max: -Infinity, soma: 0, n: 0 }]));
      const t0 = performance.now();
      let linhas = 0;
      while (performance.now() - t0 < SEGUNDOS * 1000) {
        const valores = [];
        for (const k of canais) {
          const r = await session.read(k);
          valores.push(r ? r.value : "");
          if (r) { const e = estat[k]; e.min = Math.min(e.min, r.value); e.max = Math.max(e.max, r.value); e.soma += r.value; e.n++; }
        }
        linhasCsv.push(((performance.now() - t0) / 1000).toFixed(2) + ",lenta," + valores.join(","));
        linhas++;
        aviso.textContent = "Gravando marcha lenta: " + Math.min(SEGUNDOS, Math.round((performance.now() - t0) / 1000)) + " de " + SEGUNDOS + " s. Não acelere.";
      }
      for (const k of canais) { const e = estat[k]; e.media = e.n ? e.soma / e.n : null; if (!e.n) { e.min = e.max = null; } delete e.soma; }
      passo(1, "ok"); etapa = 2; passo(2, "run");

      // Etapa guiada: segurar 2.500 rpm por 10 s, parado. Só conta o tempo dentro da faixa.
      const giro = { feito: false, motivo: "", segundos: 0, amostras: 0 };
      const quente = leitura.metrics.coolant ? leitura.metrics.coolant.value >= 70 : true;
      if (!quente) { giro.motivo = "motor frio (" + Math.round(leitura.metrics.coolant.value) + " °C); refaça com o motor quente"; }
      else if (!canais.includes("rpm")) { giro.motivo = "a ECU não informa a rotação"; }
      else {
        const inicio = performance.now();
        let dentro = 0, ultimo = inicio;
        while (dentro < ALVO_S * 1000 && performance.now() - inicio < LIMITE_S * 1000) {
          const valores = [];
          let rpm = null, andando = false;
          for (const k of canais) {
            const r = await session.read(k);
            valores.push(r ? r.value : "");
            if (k === "rpm" && r) rpm = r.value;
            if (k === "speed" && r && r.value > 3) andando = true;
          }
          if (andando) { giro.motivo = "o carro estava em movimento; essa etapa é só com o carro parado"; break; }
          const agora = performance.now(), naFaixa = rpm != null && rpm >= FAIXA[0] && rpm <= FAIXA[1];
          if (naFaixa) dentro += agora - ultimo;
          ultimo = agora;
          linhasCsv.push(((agora - t0) / 1000).toFixed(2) + "," + (naFaixa ? "2500rpm" : "ajuste") + "," + valores.join(","));
          giro.amostras++;
          aviso.textContent = "Em ponto morto, acelere e segure perto de 2.500 rpm. Agora: " + (rpm == null ? "—" : Math.round(rpm)) + " rpm · " +
            (naFaixa ? "na faixa" : rpm != null && rpm < FAIXA[0] ? "acelere mais" : "alivie") + " · " + (dentro / 1000).toFixed(0) + " de " + ALVO_S + " s";
        }
        giro.segundos = Math.round(dentro / 100) / 10;
        giro.feito = dentro >= ALVO_S * 1000;
        if (!giro.feito && !giro.motivo) giro.motivo = "não ficou " + ALVO_S + " s na faixa de " + FAIXA[0] + " a " + FAIXA[1] + " rpm";
      }
      passo(2, giro.feito ? "ok" : "skip"); etapa = 3; passo(3, "run");

      const ficha = { cambio: $("remapGear").value, combustivel: $("remapFuel").value, odometro: $("remapOdo").value.trim(),
        mods: $("remapMods").value.trim(), objetivo: $("remapGoal").value.trim(), uso: $("remapUse").value,
        recursos: [...document.querySelectorAll("#remapFeatures input:checked")].map((c) => c.parentElement.textContent.trim()) };
      const avisos = avaliar(dados);
      dados.ficha = ficha; dados.idle = { seconds: SEGUNDOS, samples: linhas, stats: estat }; dados.attention = avisos; dados.revHold = giro;
      const nome = "pacote-remap-" + dados.vehicle + "-" + dados.time.slice(0, 19).replaceAll(":", "-") + ".zip";
      const arquivo = zip([["resumo.txt", resumo(dados, ficha, { canais, estat, linhas, giro }, avisos)],
        ["dados.json", JSON.stringify(dados, null, 2) + "\n"], ["gravacao.csv", linhasCsv.join("\r\n") + "\r\n"]]);
      download(nome, arquivo, "application/zip");
      passo(3, "ok");
      $("remapReady").dataset.state = giro.feito ? "ok" : "partial";
      $("remapReady").textContent = giro.feito ? "PRONTO · coleta completa" : "INCOMPLETO · faltou a etapa de 2.500 rpm (" + giro.motivo + ")";
      $("remapWarnings").replaceChildren(...(avisos.length ? avisos : ["Nenhum ponto de atenção: o carro está em condição de ir para o tuner."]).map((a) => { const li = document.createElement("li"); li.textContent = a; return li; }));
      $("remapWarnings").dataset.state = avisos.length ? "warn" : "ok";
      aviso.textContent = "Pacote pronto: " + nome + " (pasta Downloads). Envie esse arquivo ao tuner.";
    } catch (e) {
      passo(etapa, "fail");
      $("remapReady").dataset.state = "wait"; $("remapReady").textContent = "NÃO PRONTO · a coleta falhou";
      aviso.textContent = "Não deu para montar o pacote: " + (e.message || "falha de comunicação") + " Nada foi baixado.";
    } finally {
      busy = false;
      $("remapBuild").disabled = false;
      try { render(); } catch { /* tela principal */ }
    }
  }

  function perfil() {
    const z = document.getElementById("vehicle").value !== "bmw";
    $("remapGear").value = z ? "Manual 6 marchas" : "Automático 6 marchas";
  }
  document.getElementById("vehicle").addEventListener("change", perfil);
  perfil();
  $("remapBuild").addEventListener("click", montar);
  window.__remap = { zip, avaliar };
})();
