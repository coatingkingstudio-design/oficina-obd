// Scanner completo: todos os sensores que a ECU oferece, gráfico ao vivo, resultados dos autotestes
// (modo 06) e identificadores da ECU. Tudo só leitura, pelo OBD-II padrão (vale para qualquer marca).
(() => {
  const $ = (id) => document.getElementById(id);
  const w = (a, b) => a * 256 + b;
  const pct = (a) => a * 100 / 255, temp = (a) => a - 40, lam = (a, b) => w(a, b) / 32768;
  const sonda = (n) => "Sonda O₂ · banco " + (n < 4 ? 1 : 2) + " sensor " + (n % 4 + 1);
  // [pid, nome, unidade, bytes, conversão]
  const SENSORES = [
    ["0C", "Rotação", "rpm", 2, (a, b) => w(a, b) / 4], ["0D", "Velocidade", "km/h", 1, (a) => a],
    ["04", "Carga calculada", "%", 1, pct], ["43", "Carga absoluta", "%", 2, (a, b) => w(a, b) * 100 / 255],
    ["11", "Posição da borboleta", "%", 1, pct], ["45", "Borboleta relativa", "%", 1, pct], ["47", "Borboleta B", "%", 1, pct],
    ["4C", "Borboleta comandada", "%", 1, pct], ["49", "Pedal do acelerador D", "%", 1, pct], ["4A", "Pedal do acelerador E", "%", 1, pct],
    ["5A", "Pedal relativo", "%", 1, pct],
    ["05", "Temperatura do líquido", "°C", 1, temp], ["0F", "Temperatura da admissão", "°C", 1, temp],
    ["46", "Temperatura ambiente", "°C", 1, temp], ["5C", "Temperatura do óleo", "°C", 1, temp],
    ["3C", "Temperatura do catalisador · banco 1", "°C", 2, (a, b) => w(a, b) / 10 - 40],
    ["3D", "Temperatura do catalisador · banco 2", "°C", 2, (a, b) => w(a, b) / 10 - 40],
    ["0B", "Pressão do coletor (MAP)", "kPa", 1, (a) => a], ["33", "Pressão atmosférica", "kPa", 1, (a) => a],
    ["10", "Fluxo de ar (MAF)", "g/s", 2, (a, b) => w(a, b) / 100], ["0E", "Avanço de ignição", "°", 1, (a) => a / 2 - 64],
    ["06", "Correção curta · banco 1", "%", 1, (a) => (a - 128) * 100 / 128], ["07", "Correção longa · banco 1", "%", 1, (a) => (a - 128) * 100 / 128],
    ["08", "Correção curta · banco 2", "%", 1, (a) => (a - 128) * 100 / 128], ["09", "Correção longa · banco 2", "%", 1, (a) => (a - 128) * 100 / 128],
    ["44", "Lambda comandado", "λ", 2, lam],
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => [(0x14 + n).toString(16).toUpperCase(), sonda(n) + " (tensão)", "V", 2, (a) => a / 200]),
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => [(0x24 + n).toString(16).toUpperCase(), sonda(n) + " (lambda)", "λ", 4, lam]),
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => [(0x34 + n).toString(16).toUpperCase(), sonda(n) + " (lambda, corrente)", "λ", 4, lam]),
    ["0A", "Pressão de combustível", "kPa", 1, (a) => a * 3], ["22", "Pressão da rampa (relativa)", "kPa", 2, (a, b) => w(a, b) * 0.079],
    ["23", "Pressão da rampa", "kPa", 2, (a, b) => w(a, b) * 10], ["5E", "Consumo de combustível", "L/h", 2, (a, b) => w(a, b) / 20],
    ["2F", "Nível de combustível", "%", 1, pct], ["2E", "Purga do EVAP comandada", "%", 1, pct], ["2C", "EGR comandada", "%", 1, pct],
    ["42", "Tensão do módulo", "V", 2, (a, b) => w(a, b) / 1000], ["1F", "Tempo de motor ligado", "s", 2, w],
    ["21", "Distância com a luz acesa", "km", 2, w], ["31", "Distância desde o apagamento", "km", 2, w],
    ["30", "Aquecimentos desde o apagamento", "ciclos", 1, (a) => a], ["4D", "Tempo com a luz acesa", "min", 2, w],
    ["4E", "Tempo desde o apagamento", "min", 2, w]
  ].map(([pid, nome, unidade, bytes, conv]) => ({ pid, nome, unidade, bytes, conv }));

  const temSessao = () => typeof session !== "undefined" && Boolean(session);
  const disponiveis = () => temSessao() ? SENSORES.filter((s) => session.supported.has(parseInt(s.pid, 16))) : [];
  const fmt = (v, u) => (u === "rpm" || u === "km" || u === "s" || u === "min" || u === "ciclos" ? Math.round(v) : Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(1));

  async function ler(s) {
    let dados = null;
    if (session.quick) dados = findPayload(await session.command("01" + s.pid + "1"), 0x41, parseInt(s.pid, 16), s.bytes);
    if (!dados) dados = findPayload(await session.command("01" + s.pid), 0x41, parseInt(s.pid, 16), s.bytes);
    return dados ? s.conv(...dados) : null;
  }

  // Reserva o adaptador: para o painel ao vivo, se estiver ligado, e roda a tarefa sozinha.
  async function exclusivo(aviso, tarefa) {
    if (!temSessao()) { aviso.textContent = "Conecte o adaptador primeiro (aba Painel do carro)."; return; }
    if (busy) { aviso.textContent = "Aguarde a operação em andamento."; return; }
    if (polling) {
      polling.stop = true;
      for (let i = 0; i < 60 && polling; i++) await new Promise((r) => setTimeout(r, 50));
      if (polling) { aviso.textContent = "Pare a leitura ao vivo e tente de novo."; return; }
    }
    busy = true;
    try { controls(); } catch { /* controles */ }
    try { await tarefa(); }
    catch (e) { aviso.textContent = "Falha na leitura: " + (e.message || "sem resposta") + ""; }
    finally { busy = false; try { render(); } catch { /* tela principal */ } }
  }

  // ---------- Todos os sensores ----------
  async function lerTodos() {
    const aviso = $("scanAllStatus");
    await exclusivo(aviso, async () => {
      const lista = disponiveis(), corpo = $("scanAllBody");
      corpo.replaceChildren();
      let n = 0;
      for (const s of lista) {
        aviso.textContent = "Lendo " + (++n) + " de " + lista.length + "…";
        const v = await ler(s);
        if (v == null) continue;
        const tr = corpo.insertRow();
        tr.insertCell().textContent = s.nome;
        tr.insertCell().textContent = fmt(v, s.unidade) + " " + s.unidade;
        tr.insertCell().textContent = "PID " + s.pid;
      }
      aviso.textContent = corpo.rows.length + " sensores informados pela ECU · " + new Date().toLocaleTimeString("pt-BR");
    });
  }

  // ---------- Gráfico ao vivo ----------
  const JANELA = 60000;
  let series = [[], []], laco = null;
  function opcoes() {
    const lista = disponiveis(), chave = lista.map((s) => s.pid).join();
    if ($("scanA").dataset.lista === chave) return;
    for (const [id, padrao] of [["scanA", "0C"], ["scanB", "11"]]) {
      const sel = $(id), antes = sel.value || padrao;
      sel.replaceChildren(...lista.map((s) => { const o = document.createElement("option"); o.value = s.pid; o.textContent = s.nome + " (" + s.unidade + ")"; return o; }));
      sel.value = lista.some((s) => s.pid === antes) ? antes : (lista[0]?.pid || "");
      sel.dataset.lista = chave;
    }
  }
  function tracar(canvas, pontos, s, cor) {
    const dpr = window.devicePixelRatio || 1, L = canvas.clientWidth, A = canvas.clientHeight;
    if (canvas.width !== L * dpr) { canvas.width = L * dpr; canvas.height = A * dpr; }
    const c = canvas.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, L, A);
    const escuro = document.body.classList.contains("central");
    c.strokeStyle = escuro ? "#2c3a36" : "#dfe6e3"; c.lineWidth = 1;
    for (let i = 0; i <= 2; i++) { const y = 8 + i * (A - 16) / 2; c.beginPath(); c.moveTo(0, y); c.lineTo(L, y); c.stroke(); }
    if (!pontos.length || !s) return;
    let min = Math.min(...pontos.map((p) => p.v)), max = Math.max(...pontos.map((p) => p.v));
    if (max - min < 1e-6) { max += 1; min -= 1; }
    const fim = pontos[pontos.length - 1].t;
    c.strokeStyle = cor; c.lineWidth = 2; c.lineJoin = "round"; c.beginPath();
    pontos.forEach((p, i) => {
      const x = L - (fim - p.t) / JANELA * L, y = 8 + (1 - (p.v - min) / (max - min)) * (A - 16);
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    });
    c.stroke();
    c.fillStyle = escuro ? "#c8d3cf" : "#4a5a55"; c.font = "12px system-ui, sans-serif";
    c.fillText(fmt(max, s.unidade), 4, 14); c.fillText(fmt(min, s.unidade), 4, A - 4);
  }
  function desenharGrafico() {
    const escolhidos = ["scanA", "scanB"].map((id) => SENSORES.find((s) => s.pid === $(id).value));
    [["scanChartA", "scanNowA", "#1f8f6a"], ["scanChartB", "scanNowB", "#c2571a"]].forEach(([cv, agora, cor], i) => {
      tracar($(cv), series[i], escolhidos[i], cor);
      const ult = series[i][series[i].length - 1];
      $(agora).textContent = escolhidos[i] ? escolhidos[i].nome + ": " + (ult ? fmt(ult.v, escolhidos[i].unidade) + " " + escolhidos[i].unidade : "—") : "—";
    });
  }
  async function grafico() {
    const aviso = $("scanChartStatus");
    if (laco) { laco.stop = true; return; }
    if (!temSessao()) { aviso.textContent = "Conecte o adaptador primeiro (aba Painel do carro)."; return; }
    if (busy) { aviso.textContent = "Aguarde a operação em andamento."; return; }
    if (polling) {
      polling.stop = true;
      for (let i = 0; i < 60 && polling; i++) await new Promise((r) => setTimeout(r, 50));
      if (polling) return;
    }
    const meu = { stop: false, running: true };
    laco = meu; polling = meu; series = [[], []];
    try { controls(); } catch { /* controles */ }
    $("scanChartToggle").textContent = "Parar gráfico";
    let erro = "", n = 0, t0 = performance.now();
    try {
      while (!meu.stop) {
        for (let i = 0; i < 2 && !meu.stop; i++) {
          const s = SENSORES.find((x) => x.pid === $(i ? "scanB" : "scanA").value);
          if (!s) continue;
          if (series[i].pid !== s.pid) { series[i] = []; series[i].pid = s.pid; }
          const v = await ler(s);
          if (v == null) throw new Error("O veículo parou de responder.");
          const t = performance.now();
          series[i].push({ t, v });
          while (series[i].length && t - series[i][0].t > JANELA) series[i].shift();
        }
        desenharGrafico();
        if (++n % 10 === 0) { const t = performance.now(); aviso.textContent = "AO VIVO · " + (10000 / (t - t0)).toFixed(0) + " atualizações/s · últimos 60 s"; t0 = t; }
      }
    } catch (e) { erro = e.message || "Falha na leitura."; }
    if (polling === meu) polling = undefined;
    laco = null;
    $("scanChartToggle").textContent = "Iniciar gráfico";
    aviso.textContent = erro || "Gráfico parado.";
    try { render(); } catch { /* tela principal */ }
  }

  // ---------- Modo 06: resultados dos autotestes ----------
  const MONITOR = (id) => {
    const banco = (base) => " · banco " + (Math.floor((id - base) / 4) + 1) + " sensor " + ((id - base) % 4 + 1);
    if (id >= 0x01 && id <= 0x10) return "Sonda O₂" + banco(0x01);
    if (id >= 0x21 && id <= 0x24) return "Catalisador · banco " + (id - 0x20);
    if (id >= 0x31 && id <= 0x34) return "EGR · banco " + (id - 0x30);
    if (id >= 0x35 && id <= 0x38) return "Comando variável (VVT) · banco " + (id - 0x34);
    if (id === 0x39) return "EVAP · tampa do tanque";
    if (id === 0x3A) return "EVAP · vazamento 0,090 pol"; if (id === 0x3B) return "EVAP · vazamento 0,040 pol";
    if (id === 0x3C) return "EVAP · vazamento 0,020 pol"; if (id === 0x3D) return "EVAP · fluxo de purga";
    if (id >= 0x41 && id <= 0x50) return "Aquecedor da sonda O₂" + banco(0x41);
    if (id >= 0x61 && id <= 0x64) return "Catalisador aquecido · banco " + (id - 0x60);
    if (id >= 0x71 && id <= 0x74) return "Ar secundário " + (id - 0x70);
    if (id >= 0x81 && id <= 0x84) return "Sistema de combustível · banco " + (id - 0x80);
    if (id === 0xA1) return "Falhas de combustão · geral";
    if (id >= 0xA2 && id <= 0xAD) return "Falhas de combustão · cilindro " + (id - 0xA1);
    return "Monitor 0x" + id.toString(16).toUpperCase();
  };
  async function modo06() {
    const aviso = $("scanM6Status"), corpo = $("scanM6Body");
    await exclusivo(aviso, async () => {
      corpo.replaceChildren();
      if (Number(session.protocol) < 6) { aviso.textContent = "Este carro não usa rede CAN; o app só lê os autotestes em carros CAN (2008 em diante)."; return; }
      const ids = [];
      for (let bloco = 0; bloco <= 0xA0; bloco += 0x20) {
        if (bloco && !ids.includes(bloco)) break;
        const mapa = findPayload(await session.command("06" + bloco.toString(16).padStart(2, "0").toUpperCase()), 0x46, bloco, 4);
        if (!mapa) break;
        for (let bit = 0; bit < 32; bit++) if (mapa[bit >> 3] & (128 >> (bit % 8))) ids.push(bloco + bit + 1);
      }
      const monitores = ids.filter((id) => id % 0x20);
      if (!monitores.length) { aviso.textContent = "A ECU não informou resultados de autotestes."; return; }
      let total = 0, fora = 0, n = 0;
      for (const id of monitores) {
        aviso.textContent = "Lendo monitor " + (++n) + " de " + monitores.length + "…";
        const resposta = messages(await session.command("06" + id.toString(16).padStart(2, "0").toUpperCase())).find((b) => b[0] === 0x46 && b[1] === id);
        if (!resposta) continue;
        for (let i = 1; i + 9 <= resposta.length; i += 9) {
          const [mid, tid, uas, v1, v2, a1, a2, b1, b2] = resposta.slice(i, i + 9);
          if (mid !== id) break;
          const sinal = (x) => uas >= 0x80 && x > 32767 ? x - 65536 : x;
          const valor = sinal(w(v1, v2)), min = sinal(w(a1, a2)), max = sinal(w(b1, b2));
          if (!valor && !min && !max) continue;                 // teste ainda não executado
          const ok = valor >= min && valor <= max;
          total++; if (!ok) fora++;
          const tr = corpo.insertRow();
          tr.dataset.state = ok ? "ok" : "fail";
          tr.insertCell().textContent = MONITOR(id) + " · teste " + tid.toString(16).toUpperCase().padStart(2, "0");
          tr.insertCell().textContent = valor;
          tr.insertCell().textContent = min + " a " + max;
          tr.insertCell().textContent = ok ? "Dentro" : "FORA";
        }
      }
      aviso.textContent = total ? total + " testes lidos · " + (fora ? fora + " fora do limite" : "todos dentro do limite") + ". Valores brutos da ECU, na escala do fabricante."
        : "A ECU ainda não tem resultados gravados (autotestes não rodaram).";
    });
  }

  // ---------- Identificadores da ECU ----------
  async function identificadores() {
    const aviso = $("scanIdStatus"), lista = $("scanIdList");
    await exclusivo(aviso, async () => {
      const linhas = [["VIN", session.vin || "não informado"], ["ID de calibração", (session.calibrations || []).join(", ") || "não informado"]];
      const cvn = messages(await session.command("0906").catch(() => "")).find((b) => b[0] === 0x49 && b[1] === 6);
      const grupos = [];
      if (cvn) for (let i = 3; i + 4 <= cvn.length; i += 4) grupos.push(cvn.slice(i, i + 4).map((x) => x.toString(16).toUpperCase().padStart(2, "0")).join(""));
      linhas.push(["Número de verificação (CVN)", grupos.join(", ") || "não informado"]);
      const nome = messages(await session.command("090A").catch(() => "")).find((b) => b[0] === 0x49 && b[1] === 0x0A);
      const texto = nome ? String.fromCharCode(...nome.slice(3).filter((x) => x >= 32 && x < 127)).trim() : "";
      linhas.push(["Nome da ECU", texto || "não informado"]);
      const padrao = findPayload(await session.command("011C").catch(() => ""), 0x41, 0x1C, 1);
      const normas = { 1: "OBD-II (CARB)", 2: "OBD (EPA)", 3: "OBD e OBD-II", 6: "EOBD (Europa)", 7: "EOBD e OBD-II", 9: "EOBD, OBD e OBD-II", 10: "JOBD (Japão)", 11: "JOBD e OBD-II" };
      linhas.push(["Norma OBD atendida", padrao ? normas[padrao[0]] || "código " + padrao[0] : "não informado"]);
      lista.replaceChildren(...linhas.map(([k, v]) => { const li = document.createElement("li"); const b = document.createElement("strong"); b.textContent = k; li.append(b, document.createTextNode(v)); return li; }));
      aviso.textContent = "O CVN é a assinatura do software: se ele mudar, o software da ECU foi alterado. A inspeção de smog também lê esse número.";
    });
  }

  $("scanAll").addEventListener("click", lerTodos);
  $("scanChartToggle").addEventListener("click", grafico);
  $("scanM6").addEventListener("click", modo06);
  $("scanId").addEventListener("click", identificadores);
  setInterval(() => {
    if ($("scanner").hidden) return;
    opcoes();
    $("scanHint").textContent = temSessao() ? "" : "Conecte o adaptador na aba Painel do carro para usar o scanner.";
  }, 700);
})();
