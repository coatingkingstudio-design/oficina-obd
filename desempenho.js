// Desempenho: velocidade por GPS, tempos de aceleração e velocidade máxima.
// Só mede e registra; não comanda nada no carro.
(() => {
  const $ = (id) => document.getElementById(id);
  const MARCAS = [
    { id: "t60", rotulo: "0–60 mph", kmh: 96.56 },
    { id: "t100", rotulo: "0–100 km/h", kmh: 100 },
    { id: "t160", rotulo: "0–160 km/h", kmh: 160 }
  ];
  const PARADO = 1.5;        // km/h: abaixo disso o carro conta como parado
  const PRECISAO_MAX = 25;   // m: leituras de GPS piores que isso são ignoradas
  const chave = () => "oficina-obd/desempenho-v1/" + ($("vehicle")?.value || "geral");

  let fonte = null;          // "gps" | "simulacao"
  let vigia = null;          // id do watchPosition
  let anterior = null;       // última amostra {t, v}
  let largada = null;        // instante (ms) em que saiu da imobilidade
  let corrida = {};          // tempos da arrancada em curso
  let maxSessao = 0;
  let timerSim = null;

  // Estimativa de potência pela física do movimento:
  // potência na roda = variação de energia cinética + arrasto do ar + resistência de rolagem.
  const CARRO = {                       // peso em ordem de marcha + ~90 kg de motorista; CdA em m²
    z: { massa: 1590, cda: 0.60 },      // 370Z: valores de referência, ajuste o peso na tela
    bmw: { massa: 1700, cda: 0.65 }     // 335i E90
  };
  const PADRAO = { massa: 1600, cda: 0.65 };
  const AR = 1.2, CRR = 0.012, G = 9.81, WATT_HP = 745.7, JANELA = 400;
  const JANELA_OBD = 1000;   // o OBD informa km/h inteiro; janela maior reduz o erro de arredondamento
  let lacoObd = null;
  let ref = null;            // amostra de referência para o cálculo de potência
  let whp = 0, picoWhp = 0, picoKmh = 0, picoG = 0;
  const carro = () => CARRO[$("vehicle")?.value] || PADRAO;
  const massa = () => { const v = Number($("perfMass").value); return v >= 500 && v <= 4000 ? v : carro().massa; };
  const perda = () => { const v = Number($("perfLoss").value); return v >= 0 && v <= 40 ? v : 15; };

  function potencia(a, b) {             // watts na roda entre duas amostras
    const v1 = a.v / 3.6, v2 = b.v / 3.6, dt = (b.t - a.t) / 1000, vm = (v1 + v2) / 2, m = massa();
    const cinetica = m * (v2 * v2 - v1 * v1) / (2 * dt);
    const arrasto = 0.5 * AR * carro().cda * vm ** 3 + CRR * m * G * vm;
    return { w: cinetica + arrasto, g: (v2 - v1) / dt / G, kmh: vm * 3.6 };
  }

  const ler = () => { try { return JSON.parse(localStorage.getItem(chave())) || {}; } catch { return {}; } };
  const gravar = (d) => { try { localStorage.setItem(chave(), JSON.stringify(d)); } catch { /* sem armazenamento */ } };
  const seg = (ms) => (ms / 1000).toFixed(2).replace(".", ",") + " s";
  const mph = (kmh) => kmh / 1.609344;

  // Instante em que a velocidade cruzou "alvo", interpolando entre duas amostras.
  function cruzamento(a, b, alvo) {
    if (b.v === a.v) return b.t;
    return a.t + (alvo - a.v) / (b.v - a.v) * (b.t - a.t);
  }

  function amostra(t, v) {
    v = Math.max(0, v);
    const atual = { t, v };
    if (anterior) {
      if (anterior.v <= PARADO && v > PARADO) {            // largada
        largada = cruzamento(anterior, atual, PARADO);
        corrida = {}; picoWhp = 0; picoKmh = 0; picoG = 0;
      }
      if (largada !== null) {
        for (const m of MARCAS) {
          if (!(m.id in corrida) && anterior.v < m.kmh && v >= m.kmh) {
            corrida[m.id] = cruzamento(anterior, atual, m.kmh) - largada;
            registrar(m.id, corrida[m.id]);
          }
        }
        if (v < anterior.v - 3 || v <= PARADO) {             // aliviou ou parou: encerra a arrancada
          if (v <= PARADO) largada = null;
        }
      }
    }
    if (!ref || v <= PARADO) { ref = atual; if (v <= PARADO) whp = 0; }
    else if (t - ref.t >= (fonte === "obd" ? JANELA_OBD : JANELA)) {
      const p = potencia(ref, atual);
      whp = Math.max(0, p.w / WATT_HP);
      if (whp > picoWhp) { picoWhp = whp; picoKmh = p.kmh; registrar("whp", whp, true); }
      if (p.g > picoG) picoG = p.g;
      ref = atual;
    }
    if (v > maxSessao) { maxSessao = v; registrar("max", v, true); }
    anterior = atual;
    desenhar(v);
  }

  function registrar(id, valor, maiorMelhor) {
    if (fonte !== "gps" && fonte !== "obd") return;         // simulação não vira recorde
    const d = ler();
    const melhor = d[id];
    if (melhor === undefined || (maiorMelhor ? valor > melhor : valor < melhor)) {
      d[id] = valor; d[id + "Em"] = new Date().toISOString(); gravar(d);
    }
  }

  function desenhar(v) {
    $("perfSpeed").textContent = Math.round(v);
    $("perfSpeedMph").textContent = Math.round(mph(v)) + " mph";
    $("perfTop").textContent = Math.round(maxSessao) + " km/h · " + Math.round(mph(maxSessao)) + " mph";
    $("perfState").textContent = largada !== null && Object.keys(corrida).length < MARCAS.length && v > PARADO
      ? "Medindo arrancada…" : v <= PARADO ? "Parado · pronto para medir" : "Em movimento · pare para medir de novo";
    const d = ler();
    const motor = (x) => Math.round(x / (1 - perda() / 100));
    $("perfWhp").textContent = Math.round(whp);
    $("perfPeakWhp").textContent = picoWhp ? Math.round(picoWhp) + " whp a " + Math.round(picoKmh) + " km/h" : "—";
    $("perfPeakHp").textContent = picoWhp ? motor(picoWhp) + " hp" : "—";
    $("perfPeakG").textContent = picoG ? picoG.toFixed(2).replace(".", ",") + " g" : "—";
    $("perfWhpBest").textContent = d.whp !== undefined ? Math.round(d.whp) + " whp" : "—";
    for (const m of MARCAS) {
      $("perf-" + m.id).textContent = m.id in corrida ? seg(corrida[m.id]) : "—";
      $("perf-" + m.id + "-best").textContent = d[m.id] !== undefined ? seg(d[m.id]) : "—";
    }
    $("perfTopBest").textContent = d.max !== undefined
      ? Math.round(d.max) + " km/h · " + Math.round(mph(d.max)) + " mph" : "—";
  }

  function parar() {
    if (vigia !== null) { navigator.geolocation.clearWatch(vigia); vigia = null; }
    if (timerSim) { clearInterval(timerSim); timerSim = null; }
    if (lacoObd) { lacoObd.stop = true; lacoObd = null; }
    $("perfObd").textContent = "Usar velocidade do OBD";
    fonte = null; anterior = null; largada = null; ref = null; whp = 0;
    $("perfGps").textContent = "Iniciar GPS";
    $("perfSource").textContent = "Fonte: nenhuma";
  }

  function iniciarGps() {
    if (fonte === "gps") { parar(); $("perfInfo").textContent = "GPS parado."; return; }
    parar();
    if (!("geolocation" in navigator)) { $("perfInfo").textContent = "Este navegador não oferece GPS."; return; }
    fonte = "gps"; corrida = {}; maxSessao = 0;
    $("perfGps").textContent = "Parar GPS";
    $("perfSource").textContent = "Fonte: GPS";
    $("perfInfo").textContent = "Aguardando sinal do GPS…";
    vigia = navigator.geolocation.watchPosition((p) => {
      const { speed, accuracy } = p.coords;
      if (accuracy > PRECISAO_MAX) { $("perfInfo").textContent = "Sinal fraco (±" + Math.round(accuracy) + " m). Leitura ignorada."; return; }
      if (speed === null || Number.isNaN(speed)) { $("perfInfo").textContent = "O GPS não informou velocidade nesta leitura."; return; }
      $("perfInfo").textContent = "GPS ativo · precisão ±" + Math.round(accuracy) + " m";
      amostra(p.timestamp, speed * 3.6);
    }, (e) => {
      parar();
      $("perfInfo").textContent = e.code === 1 ? "Permissão de localização negada." : "Não foi possível obter o GPS.";
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }

  // Leitura rápida só da velocidade (PID 0D) pelo adaptador já conectado na aba Diagnóstico.
  async function iniciarObd() {
    if (fonte === "obd") { parar(); $("perfInfo").textContent = "Leitura do OBD parada."; return; }
    if (typeof session === "undefined" || !session) { $("perfInfo").textContent = "Conecte o adaptador na aba Diagnóstico antes de usar o OBD."; return; }
    if (busy || polling) { $("perfInfo").textContent = "Pare o painel ao vivo ou a leitura em andamento antes de medir."; return; }
    parar();
    const laco = { stop: false, running: true };
    lacoObd = laco; polling = laco;            // reserva o adaptador: o painel ao vivo fica bloqueado
    fonte = "obd"; corrida = {}; maxSessao = 0;
    $("perfObd").textContent = "Parar OBD";
    $("perfSource").textContent = "Fonte: OBD (velocidade da ECU)";
    try { controls(); } catch { /* controles do painel */ }
    let n = 0, t0 = performance.now(), erro = "";
    try {
      while (!laco.stop) {
        const leitura = await session.read("speed");
        if (laco.stop) break;
        if (!leitura || !Number.isFinite(Number(leitura.value))) throw new Error("O veículo não respondeu à leitura de velocidade.");
        const agora = performance.now();
        amostra(agora, Number(leitura.value));
        if (++n % 10 === 0) {
          $("perfInfo").textContent = "OBD ativo · " + (10000 / (agora - t0)).toFixed(1).replace(".", ",") + " leituras por segundo";
          t0 = agora;
        }
      }
    } catch (e) { erro = e.message || "Falha na leitura do OBD."; }
    if (polling === laco) polling = undefined;
    try { controls(); } catch { /* controles do painel */ }
    if (lacoObd === laco) parar();
    if (erro) $("perfInfo").textContent = erro;
  }

  // Arrancada fictícia para demonstrar a tela; não é medição e não grava recorde.
  function simular() {
    parar();
    fonte = "simulacao"; corrida = {}; maxSessao = 0;
    $("perfSource").textContent = "Fonte: simulação (não é medição)";
    $("perfInfo").textContent = "Arrancada fictícia em andamento.";
    const inicio = performance.now();
    amostra(0, 0);
    timerSim = setInterval(() => {
      const t = performance.now() - inicio;
      const s = Math.max(0, t - 300) / 1000;
      amostra(t, 250 * (1 - Math.exp(-s / 9.5)));
      if (t > 9000) { clearInterval(timerSim); timerSim = null; largada = null; desenhar(anterior.v); $("perfInfo").textContent = "Simulação concluída."; }
    }, 50);
  }

  $("perfGps").addEventListener("click", iniciarGps);
  $("perfSim").addEventListener("click", simular);
  $("perfObd").addEventListener("click", iniciarObd);
  $("perfReset").addEventListener("click", () => {
    try { localStorage.removeItem(chave()); } catch { /* sem armazenamento */ }
    corrida = {}; maxSessao = 0; picoWhp = 0; picoKmh = 0; picoG = 0; desenhar(anterior ? anterior.v : 0);
  });
  const padroes = () => { $("perfMass").value = carro().massa; };
  $("perfMass").addEventListener("change", () => desenhar(anterior ? anterior.v : 0));
  $("perfLoss").addEventListener("change", () => desenhar(anterior ? anterior.v : 0));
  padroes();
  $("vehicle")?.addEventListener("change", () => { padroes(); corrida = {}; maxSessao = 0; picoWhp = 0; picoKmh = 0; picoG = 0; desenhar(anterior ? anterior.v : 0); });
  window.__desempenho = { amostra, usar: (f) => { fonte = f; corrida = {}; maxSessao = 0; anterior = null; largada = null; ref = null; whp = 0; picoWhp = 0; picoG = 0; } };
  desenhar(0);
})();
