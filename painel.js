// Painel do carro: conta-giros, velocímetro e marcha estimada, com gravação em um toque.
// Só mostra o que o OBD (ou a simulação) informa; não comanda nada.
(() => {
  const $ = (id) => document.getElementById(id);
  const NS = "http://www.w3.org/2000/svg";
  // Relações de marcha × diferencial e circunferência do pneu traseiro (m), para estimar a marcha.
  const CAMBIO = {
    z: { marchas: [3.794, 2.324, 1.624, 1.271, 1.0, 0.794], final: 3.692, pneu: 2.132, corte: 7500 },
    bmw: { marchas: [4.171, 2.34, 1.521, 1.143, 0.867, 0.691], final: 3.46, pneu: 1.997, corte: 7000 }
  };
  const carro = () => CAMBIO[$("vehicle")?.value];
  const A0 = -120, A1 = 120;                       // varredura do ponteiro, em graus

  function el(tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    return n;
  }
  const polar = (r, graus) => { const a = (graus - 90) * Math.PI / 180; return [100 + r * Math.cos(a), 100 + r * Math.sin(a)]; };
  function arco(r, g0, g1) {
    const [x0, y0] = polar(r, g0), [x1, y1] = polar(r, g1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${g1 - g0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  function mostrador(svg, max, passo, divisor, zonaVermelha) {
    svg.replaceChildren();
    svg.append(el("path", { d: arco(86, A0, A1), class: "gauge-track" }));
    if (zonaVermelha) svg.append(el("path", { d: arco(86, A0 + (A1 - A0) * zonaVermelha / max, A1), class: "gauge-red" }));
    for (let v = 0; v <= max; v += passo / 2) {
      const g = A0 + (A1 - A0) * v / max, grande = v % passo === 0;
      const [x0, y0] = polar(grande ? 72 : 78, g), [x1, y1] = polar(84, g);
      svg.append(el("line", { x1: x0, y1: y0, x2: x1, y2: y1, class: grande ? "gauge-tick big" : "gauge-tick" }));
      if (grande) { const [tx, ty] = polar(60, g); svg.append(el("text", { x: tx, y: ty + 4, class: "gauge-num" }, String(v / divisor))); }
    }
    const ponteiro = el("line", { x1: 100, y1: 108, x2: 100, y2: 24, class: "gauge-needle" });
    svg.append(ponteiro, el("circle", { cx: 100, cy: 100, r: 7, class: "gauge-hub" }));
    return { max, set(v) { ponteiro.setAttribute("transform", `rotate(${A0 + (A1 - A0) * Math.min(max, Math.max(0, v)) / max} 100 100)`); } };
  }

  let giros, veloc;
  function montar() {
    const corte = carro()?.corte || 7000;
    giros = mostrador($("dashRpmSvg"), 8000, 1000, 1000, corte);
    veloc = mostrador($("dashSpeedSvg"), 280, 40, 1, 0);
  }

  function marcha(rpm, kmh) {
    const c = carro();
    if (!c) return "–";
    if (kmh < 3 || rpm < 400) return "N";
    const medido = rpm * c.pneu * 0.06 / kmh;         // relação total = rpm × circunferência × 0,06 / km/h
    let melhor = 0, erro = Infinity;
    c.marchas.forEach((m, i) => { const e = Math.abs(Math.log(medido / (m * c.final))); if (e < erro) { erro = e; melhor = i + 1; } });
    return erro < 0.12 ? String(melhor) : "N";       // fora das relações: embreagem acionada ou ponto morto
  }

  const mostra = { rpm: 0, speed: 0 };
  const fmt = (v, casas = 0) => v === undefined ? "—" : v.toFixed(casas).replace(".", ",");
  let inicioGravacao = 0;

  function quadro() {
    requestAnimationFrame(quadro);
    if ($("painel").hidden) return;
    conexao();
    const ativo = typeof polling !== "undefined" && Boolean(polling);
    const dados = (typeof liveMetrics !== "undefined" && liveMetrics) || (typeof current !== "undefined" && current?.metrics) || {};
    const val = (k) => dados[k]?.value;
    const rpm = val("rpm") ?? 0, kmh = val("speed") ?? 0;
    mostra.rpm += (rpm - mostra.rpm) * 0.25;           // ponteiro suave
    mostra.speed += (kmh - mostra.speed) * 0.25;
    giros.set(mostra.rpm); veloc.set(mostra.speed);
    $("dashRpm").textContent = Math.round(rpm);
    $("dashSpeed").textContent = Math.round(kmh);
    $("dashMph").textContent = Math.round(kmh / 1.609344) + " mph";
    $("dashGear").textContent = marcha(rpm, kmh);
    $("dashCoolant").textContent = fmt(val("coolant"));
    $("dashIntake").textContent = fmt(val("intake"));
    $("dashPedal").textContent = fmt(val("pedal") ?? val("throttle"));
    $("dashLoad").textContent = fmt(val("load"));
    $("dashVolt").textContent = fmt(val("voltage"), 1);

    const real = typeof session !== "undefined" && Boolean(session);
    const gravando = typeof log !== "undefined" && Boolean(log?.running);
    const estado = $("dashLive");
    estado.dataset.state = ativo ? (real ? "obd" : "sim") : "off";
    estado.textContent = ativo ? (real ? "AO VIVO · lendo o carro" + (taxa ? " · " + taxa.toFixed(0) + " atualizações/s" : "") : "AO VIVO · simulação (não é o carro)") : "PARADO · toque em Ligar painel";
    const rec = $("dashRec");
    rec.hidden = !gravando;
    if (gravando) {
      if (!inicioGravacao) inicioGravacao = performance.now();
      const s = Math.floor((performance.now() - inicioGravacao) / 1000);
      rec.textContent = "● GRAVANDO " + String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0") + " · " + log.rows.length + " leituras";
    } else inicioGravacao = 0;

    $("dashToggle").textContent = ativo && !gravando ? "Desligar painel" : "Ligar painel";
    $("dashToggle").disabled = $("live").disabled || gravando;
    $("dashRecord").textContent = gravando ? "Parar gravação" : "Gravar";
    $("dashRecord").disabled = gravando ? false : ($("logStart").disabled && !ativo);
    $("dashExport").disabled = $("logExport").disabled;
    const temGravacao = !gravando && typeof log !== "undefined" && log?.rows?.length;
    $("dashHelp").textContent = gravando ? "Gravando tudo o que aparece no painel. Toque em Parar gravação quando terminar."
      : temGravacao ? "Gravação pronta com " + log.rows.length + " leituras. Toque em Baixar gravação para salvar o arquivo."
      : ativo ? "O painel está ao vivo, mas nada está sendo salvo. Toque em Gravar para guardar a sessão."
      : "Ligar painel mostra os dados ao vivo. Gravar salva a sessão em um arquivo para comparar depois.";
  }

  // Conexão direto pelo painel: espelha os controles da aba Diagnóstico.
  const tipo = $("dashTransport"), tipoBase = $("transport");
  tipo.addEventListener("change", () => { tipoBase.value = tipo.value; tipoBase.dispatchEvent(new Event("change", { bubbles: true })); });
  $("dashConnect").addEventListener("click", () => $("connect").click());
  function conexao() {
    const ligado = typeof session !== "undefined" && Boolean(session);
    if (tipo.value !== tipoBase.value) tipo.value = tipoBase.value;
    tipo.disabled = tipoBase.disabled;
    $("dashConnect").disabled = $("connect").disabled;
    $("dashConnect").textContent = ligado ? "Desconectar" : "Conectar adaptador";
    $("dashConnState").textContent = ligado ? "Adaptador conectado · lendo o carro" : "Adaptador desconectado";
    const aviso = $("notice");
    $("dashConnHint").textContent = aviso && !aviso.hidden && aviso.textContent ? aviso.textContent
      : ligado ? "Toque em Ligar painel para ver os dados ao vivo."
      : tipo.value === "serial" ? "Bluetooth: pareie o adaptador nas configurações do telefone. Cabo USB: ligue no computador. Com a ignição ligada, toque em Conectar e escolha o adaptador na lista do Chrome."
      : "Não pareie nas configurações. Ligue a ignição, toque em Conectar e escolha o adaptador na lista do Chrome.";
    $("dashConnectBox").dataset.on = String(ligado);
  }

  // Leitura rápida do painel: rotação e velocidade em todo ciclo, e um dado secundário por vez.
  const RAPIDOS = ["rpm", "speed"], LENTOS = ["pedal", "coolant", "load", "intake", "voltage", "throttle"];
  async function painelRapido() {
    const laco = { stop: false, running: true };
    polling = laco;
    const dados = { ...(current?.metrics || {}) };
    liveMetrics = dados;
    try { controls(); } catch { /* controles da aba Diagnóstico */ }
    const lentos = LENTOS.filter((k) => session.pidFor(k));
    let i = 0, n = 0, t0 = performance.now(), erro = "";
    try {
      while (!laco.stop) {
        for (const k of RAPIDOS) {
          const r = await session.read(k);
          if (laco.stop) break;
          if (!r) throw new Error("O veículo parou de responder à leitura.");
          dados[k] = r;
        }
        if (!laco.stop && lentos.length) {
          const k = lentos[i++ % lentos.length], r = await session.read(k);
          if (r) dados[k] = r;
        }
        if (++n % 10 === 0) { const agora = performance.now(); taxa = 10000 / (agora - t0); t0 = agora; }
      }
    } catch (e) { erro = e.message || "Falha na leitura do painel."; }
    taxa = 0;
    if (polling === laco) polling = undefined;
    liveMetrics = undefined;
    try { render(); } catch { /* tela principal */ }
    if (erro) try { tell(erro, true); } catch { /* aviso */ }
  }
  let taxa = 0;

  $("dashToggle").addEventListener("click", () => {
    const real = typeof session !== "undefined" && Boolean(session);
    if (real && !polling && !busy) painelRapido();
    else $("live").click();
  });
  $("dashRecord").addEventListener("click", async () => {
    if (typeof log !== "undefined" && log?.running) { $("logStop").click(); return; }
    if (typeof polling !== "undefined" && polling) {      // painel ligado sem gravar: reinicia já gravando
      $("live").click();
      for (let i = 0; i < 40 && polling; i++) await new Promise((r) => setTimeout(r, 50));
    }
    $("logStart").click();
  });
  $("dashExport").addEventListener("click", () => $("logExport").click());
  $("vehicle")?.addEventListener("change", montar);
  montar();
  requestAnimationFrame(quadro);
})();
