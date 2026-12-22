"use strict";

const profiles = {
  bmw: {
    name: "BMW 335i E90",
    detail: "BMW · Câmbio automático",
    note: "Antes de escolher um mapa, confirme o ano, o motor N54 ou N55 e a identificação da DME.",
    recovery: "BMW · Confirme a revisão da DME e a aplicação no portal de serviço BMW. O módulo do câmbio automático (EGS) tem programação própria.",
    portal: ["BMW TechInfo", "https://bmwtechinfo.bmwgroup.com/"],
    model: "335i E90 · automático"
  },
  z: {
    name: "Nissan 370Z 2017",
    detail: "Nissan · VQ37VHR · Manual 6 marchas",
    note: "Registre a identificação da ECU, o combustível e as modificações antes de comparar calibrações.",
    recovery: "Nissan · Confirme a identificação da ECM, a versão de software e a aplicação do procedimento Nissan para o 370Z manual.",
    portal: ["Nissan TechInfo", "https://www.nissan-techinfo.com/?tab=diagnostic"],
    model: "370Z 2017 · VQ37VHR · manual"
  }
};
for (const [id, name, portal] of [
  ["bmw-geral", "BMW", profiles.bmw.portal],
  ["nissan", "Nissan", profiles.z.portal],
  ["audi", "Audi", ["Audi erWin", "https://erwin.audiusa.com/"]],
  ["ford", "Ford", ["Motorcraft Service", "https://www.motorcraftservice.com/"]],
  ["toyota", "Toyota", ["Toyota TIS", "https://techinfo.toyota.com/"]],
  ["mercedes", "Mercedes-Benz", ["Mercedes-Benz B2B Connect", "https://b2bconnect.mercedes-benz.com/"]]
]) {
  profiles[id] = {
    name, portal, detail: "Diagnóstico OBD-II genérico",
    note: "Para preparar uma calibração, anote o modelo, o ano, o motor, o câmbio e a identificação da ECU.",
    recovery: "Consulte o portal técnico aplicável ao país e a ferramenta licenciada para a ECU deste veículo."
  };
}

const $ = id => document.getElementById(id);
const vehicle = $("vehicle");
const formatNumber = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const formatDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium" });
const vinPattern = /^[A-HJ-NPR-Z0-9]{17}$/;
const protocolNames = {
  1: "SAE J1850 PWM", 2: "SAE J1850 VPW", 3: "ISO 9141-2", 4: "ISO 14230-4",
  5: "ISO 14230-4 (fast init)", 6: "CAN 11 bits · 500 kbps", 7: "CAN 29 bits · 500 kbps",
  8: "CAN 11 bits · 250 kbps", 9: "CAN 29 bits · 250 kbps"
};
let current;
let session;
let busy = false;
let log;
let polling;
let liveMetrics;
const metricCards = new Map();
// Faixa de cada medidor e limites de atenção/alto. band = centrado (correções em 0, lambda em 1).
const GAUGE = {
  rpm: { min: 0, max: 7000, warn: 6200, crit: 6600 },
  speed: { min: 0, max: 260 },
  pedal: { min: 0, max: 100 },
  throttle: { min: 0, max: 100 },
  load: { min: 0, max: 100, warn: 85, crit: 95 },
  map: { min: 0, max: 255 },
  boost: { min: -100, max: 160 },
  maf: { min: 0, max: 400 },
  timing: { min: -20, max: 50 },
  coolant: { min: 40, max: 130, warn: 105, crit: 115, low: 72 },
  intake: { min: -10, max: 90, warn: 55, crit: 70 },
  fuel: { min: 0, max: 60 },
  voltage: { min: 9, max: 16, warn: 15, crit: 15.4, low: 12.2, lowCrit: 11.5 },
  stft1: { min: -25, max: 25, band: true, center: 0, warn: 10, crit: 18 },
  ltft1: { min: -25, max: 25, band: true, center: 0, warn: 10, crit: 18 },
  stft2: { min: -25, max: 25, band: true, center: 0, warn: 10, crit: 18 },
  ltft2: { min: -25, max: 25, band: true, center: 0, warn: 10, crit: 18 },
  lambda1: { min: 0.6, max: 1.4, band: true, center: 1, warn: 0.08, crit: 0.16 },
  lambda5: { min: 0.6, max: 1.4, band: true, center: 1, warn: 0.08, crit: 0.16 },
  oxygen1: { min: 0, max: 1.1 },
  baro: { min: 50, max: 110 }
};
const AMBIENT = { rpm: 14, pedal: 0.7, throttle: 0.7, load: 0.8, map: 0.9, maf: 0.16, timing: 0.5,
  voltage: 0.05, fuel: 0.05, stft1: 0.9, ltft1: 0.5, stft2: 0.9, ltft2: 0.5, lambda1: 0.012 };

function gaugeState(key, value) {
  const g = GAUGE[key];
  if (!g || !Number.isFinite(value)) return null;
  const pct = Math.max(3, Math.min(100, Math.round((value - g.min) / (g.max - g.min) * 100)));
  let state = "ok";
  if (g.band) {
    const dev = Math.abs(value - (g.center ?? 0));
    state = dev >= g.crit ? "crit" : dev >= g.warn ? "warn" : "ok";
  } else if (g.crit != null && value >= g.crit) state = "crit";
  else if (g.lowCrit != null && value <= g.lowCrit) state = "crit";
  else if (g.warn != null && value >= g.warn) state = "warn";
  else if (g.low != null && value <= g.low) state = "warn";
  return { pct, state };
}
let verifiedBackup;
let candidateReport;
const jobs = new Map();
const jobFields = {
  reference: "jobId", model: "jobModel", use: "jobUse", setup: "jobSetup", conditions: "jobConditions"
};
const serviceModes = {
  definitiva: "A ferramenta externa grava a imagem de calibração na ECU. O plano abaixo descreve as alterações declaradas.",
  fabrica: "O gravador aplica a calibração OEM correspondente ao módulo. Um backup de uma ECU já alterada pode conter o mapa anterior.",
  mapa: "A ferramenta seleciona um mapa já instalado. Registre a posição atual e a posição de destino."
};
const tuneOptions = {
  pops: "Pop and bangs",
  economy: "Fuel savings",
  track: "Track day",
  launch: "2-step / launch control",
  rev: "Rev limit control",
  pedal: "Resposta ao pedal",
  torque: "Torque por marcha",
  flex: "Flex fuel",
  valet: "Modo valet",
  idle: "Ajuste de marcha lenta",
  throttleLift: "Freio-motor"
};
const tuneDetails = {
  pops: ["Comportamento ao tirar o pé", "Estratégia de desaceleração com foco no som do escape", "Registre as condições de ativação e a temperatura acompanhada no teste."],
  economy: ["Consumo em carga parcial", "Regiões de baixa carga e continuidade da entrega de torque", "Compare L/100 km ou km/L no mesmo percurso e combustível."],
  track: ["Estratégia de pista", "Entrega de torque sob carga repetida e comportamento térmico", "Compare tempo de volta, temperaturas e perda de desempenho entre voltas."],
  launch: ["Condição de largada", "Limite ou controle de rotação quando a função de largada está ativa", "Confira condição de engate e RPM estabilizado em pista."],
  rev: ["Limite de rotação (rpm)", "Teto de rotação do motor quando a condição de limite é atingida", "Cruze o limite declarado com o log RPM e o mapa revisado."],
  pedal: ["Relação pedal/torque", "Demanda de torque solicitada para uma posição de pedal", "Registre pedal, borboleta e RPM em retomadas equivalentes."],
  torque: ["Limite por marcha (Nm)", "Demanda de torque por marcha e interação com o câmbio", "Confira torque solicitado e marcha no log específico do veículo."],
  flex: ["Faixa de etanol (%)", "Ajustes associados à concentração estimada ou medida de etanol", "Confira a leitura do sensor, lambda e correções de combustível."],
  valet: ["Limitação do modo valet", "Teto de torque, rotação ou velocidade enquanto o perfil está ativo", "Confirme como o perfil ativa e quais limites o gravador oferece."],
  idle: ["Marcha lenta (rpm)", "Alvo de rotação em marcha lenta conforme condição térmica e carga", "Compare RPM com motor aquecido e cargas auxiliares registradas."],
  throttleLift: ["Retenção ao desacelerar", "Demanda de torque ao soltar o pedal", "Compare desaceleração em marcha fixa sem atuação do freio."]
};
const planRows = {};

for (const [id, label] of Object.entries(tuneOptions)) {
  const option = create("input");
  option.type = "checkbox";
  option.name = "tune";
  option.value = id;
  const item = create("label");
  item.append(option, document.createTextNode(label));
  $("tuneOptions").append(item);
  const [parameter, target, check] = tuneDetails[id];
  const reference = create("p", label + " · " + target + ". " + check);
  $("tuneReference").append(reference);
  const row = create("fieldset", undefined, "plan-row");
  row.hidden = true;
  row.append(create("legend", label), create("p", parameter + " · " + target, "muted"));
  const inputs = create("div", undefined, "form-grid");
  for (const [field, text] of [["before", "Valor de referência"], ["after", "Valor solicitado"]]) {
    if (field === "after" && id === "rev") continue;
    const input = create("input");
    input.maxLength = 150;
    input.dataset.plan = field;
    const title = create("label", text);
    title.append(input);
    inputs.append(title);
  }
  row.append(inputs, create("p", check, "muted"));
  $("tunePlan").append(row);
  planRows[id] = row;
}

function jobDetails() {
  return Object.fromEntries(Object.entries(jobFields).map(([key, id]) => [key, $(id).value.trim()]));
}

function restoreJob(profile) {
  const job = jobs.get(profile);
  for (const [key, id] of Object.entries(jobFields)) {
    $(id).value = job?.[key] || (key === "model" ? profiles[profile].model || "" : "");
  }
}

function tell(message, error = false) {
  const notice = $("notice");
  notice.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = !message;
}

function create(tag, value, className) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function report(source, data) {
  return { type: "oficina-obd-diagnostico", version: 1, vehicle: vehicle.value, source, time: new Date().toISOString(), ...data };
}

function simulate() {
  const isBmw = vehicle.value === "bmw";
  const values = { rpm: isBmw ? 680 : 740, speed: 0, pedal: 15.7, throttle: 12.2, coolant: 91,
    intake: 32, load: 23.1, map: 40, fuel: 1.1, timing: 8, maf: 4.7, voltage: 13.9,
    stft1: 1.6, ltft1: -0.8, stft2: 0, ltft2: 2.3, lambda1: 1.01, baro: 100 };
  const metrics = Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, { pid: PID_DEFINITIONS[key].pid || PID_DEFINITIONS[key].pids[0], value }]));
  addRelativePressure(metrics);
  return report("simulacao", { metrics, vin: null, protocol: "6", stored: [], pending: [],
    readiness: [{ mil: false, count: 0, diesel: false, monitors: [
      { name: "Catalisador", complete: true }, { name: "EVAP", complete: false }
    ] }] });
}

function displayValue(entry) {
  return entry ? formatNumber.format(entry.value) : "—";
}

function controls() {
  const recording = Boolean(log?.running);
  const streaming = Boolean(polling);
  vehicle.disabled = Boolean(session || busy || streaming);
  $("baud").disabled = Boolean(session || busy);
  $("transport").disabled = Boolean(session || busy || streaming);
  $("baudField").hidden = $("transport").value === "ble";
  $("connect").disabled = busy || streaming;
  $("connect").textContent = session ? "Desconectar adaptador" : "Conectar adaptador";
  $("sample").disabled = !session || busy || streaming;
  $("demo").disabled = Boolean(session || busy || streaming);
  $("save").disabled = !current || busy;
  $("savePdf").disabled = !current || busy;
  $("freeze").disabled = !session || busy || streaming;
  $("clearDtc").disabled = !session || busy || streaming;
  $("live").disabled = !current || busy || (!session && current.source === "obd");
  $("live").textContent = streaming ? "Parar painel ao vivo" : "Iniciar painel ao vivo";
  $("live").setAttribute("aria-pressed", String(streaming));
  $("logStart").disabled = !current || busy || streaming || (!session && current.source === "obd");
  $("logStop").disabled = !recording;
  $("logExport").disabled = recording || !log?.rows.length;
  const badge = $("status");
  const demo = current?.source === "simulacao";
  badge.textContent = busy ? "Aguarde…" : session ? "Adaptador conectado" : demo ? "Simulação" : "Desconectado";
  badge.className = "badge " + (session ? "connected" : demo ? "" : "offline");
  if (typeof refreshRoad === "function") refreshRoad();
}

function render() {
  const profile = profiles[vehicle.value];
  $("vehicleName").textContent = profile.name;
  $("vehicleDetail").textContent = profile.detail;
  $("vehicleNote").textContent = profile.note;
  $("recoveryNote").textContent = profile.recovery;
  renderMetrics();
  const details = [
    ["VIN", current?.vin || "Indisponível"],
    ["Protocolo", protocolNames[current?.protocol] || "Indisponível"],
    ["ID de calibração", current?.calibrations?.join(", ") || "Indisponível"],
    ["Fonte", current?.source === "simulacao" ? "Simulação" : current ? "Adaptador OBD-II" : "—"]
  ];
  renderDetails("identity", details);
  $("faults").replaceChildren(...faultSummary(current).map(line => create("p", line)));
  $("readiness").replaceChildren(...readinessSummary(current).map(line => create("p", line)));
  $("freezeData").replaceChildren(...freezeSummary(current).map(line => create("p", line)));
  for (const block of document.querySelectorAll("#research [data-profile]")) {
    block.hidden = block.dataset.profile !== vehicle.value;
  }
  $("genericResearch").hidden = ["bmw", "z"].includes(vehicle.value);
  setPortal("flashLink");
  setPortal("genericPortal");
  renderFlashState();
  controls();
  if (typeof refreshTriage === "function") refreshTriage();
}

function renderMetrics() {
  $("sampleInfo").textContent = polling ? "Ao vivo · " + (session ? "OBD-II" : "Simulação") +
    " · salve uma leitura completa em Atualizar leitura" : current ? (current.source === "simulacao" ?
      "Dados simulados" : session ? "Leitura OBD-II" : "Última leitura OBD-II · adaptador desconectado") +
    " · " + formatDate.format(new Date(current.time)) : "Conecte um adaptador ou carregue a simulação.";
  metricCards.clear();
  const cards = Object.entries(PID_DEFINITIONS).map(([key, definition]) => {
    const reading = (liveMetrics || current?.metrics)?.[key];
    const item = create("article", undefined, "card metric");
    const value = create("div");
    const strong = create("strong", displayValue(reading));
    value.append(strong, create("span", definition.unit));
    const meter = create("div", undefined, "meter");
    const fill = create("span");
    meter.append(fill);
    const small = create("small", reading ? "PID " + reading.pid : "Sem leitura");
    item.append(create("h3", definition.name), value, meter, small);
    const gs = reading ? gaugeState(key, reading.value) : null;
    if (gs) {
      item.dataset.state = gs.state;
      fill.style.width = gs.pct + "%";
    } else {
      meter.hidden = true;
    }
    metricCards.set(key, { strong, fill, meter, item });
    return item;
  });
  $("metrics").replaceChildren(...cards);
}

// Movimento sutil só na simulação, para o painel não ficar parado.
function ambientTick() {
  if (!current || current.source !== "simulacao" || polling || document.hidden || $("diagnostico").hidden) return;
  const t = performance.now();
  for (const [key, refs] of metricCards) {
    const base = current.metrics[key];
    const amp = AMBIENT[key];
    if (!base || amp == null) continue;
    const casas = PID_DEFINITIONS[key].unit === "rpm" ? 0 : 2;
    const value = Number((base.value + amp * Math.sin(t / 900 + key.length * 1.3) +
      amp * 0.4 * Math.sin(t / 330 + key.length)).toFixed(casas));
    refs.strong.textContent = formatNumber.format(value);
    const gs = gaugeState(key, value);
    if (gs) {
      refs.item.dataset.state = gs.state;
      refs.fill.style.width = gs.pct + "%";
    }
  }
}

function faultSummary(data) {
  if (!data) return ["Sem leitura."];
  const linhas = [["Armazenados", data.stored], ["Pendentes", data.pending]].map(([key, values]) =>
    key + " · " + (values ? values.join(", ") || "Nenhum informado" : "Sem resposta válida"));
  const codigos = [...new Set([...(data.stored || []), ...(data.pending || [])])];
  return [...linhas, ...codigos.map(code => code + " · " + descreverDtc(code))];
}

function readinessSummary(data) {
  if (!data?.readiness?.length) return ["Sem resposta de prontidão."];
  return data.readiness.flatMap((entry, index) => [
    "Resposta " + (index + 1) + " · " + (entry.diesel ? "Diesel" : "Ignição por centelha") +
      " · MIL " + (entry.mil ? "acesa" : "apagada") + " · " + entry.count + " DTCs indicados",
    ...entry.monitors.map(monitor => monitor.name + " · " + (monitor.complete ? "Completo" : "Incompleto"))
  ]);
}

function freezeSummary(data) {
  if (!data || !Object.hasOwn(data, "freezeFrame")) return ["Leitura pendente."];
  if (!data.freezeFrame) return ["Quadro 00 indisponível."];
  return ["Quadro 00 · " + data.freezeFrame.code, ...metricSummary(data.freezeFrame.metrics)];
}

function metricSummary(metrics) {
  return Object.entries(metrics).map(([key, reading]) =>
    PID_DEFINITIONS[key].name + " · " + displayValue(reading) + " " + PID_DEFINITIONS[key].unit);
}

function renderDetails(id, details) {
  $(id).replaceChildren(...details.map(([key, value]) => {
    const row = create("div");
    row.append(create("dt", key), create("dd", value));
    return row;
  }));
}

function setPortal(id) {
  const [name, address] = profiles[vehicle.value].portal;
  const anchor = create("a", name);
  anchor.href = address;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  $(id).replaceChildren(anchor);
}

async function closeSession() {
  const connected = session;
  session = undefined;
  if (connected) await connected.close();
}

function limite(promessa, ms, mensagem) {
  let timer;
  const estouro = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(mensagem)), ms); });
  return Promise.race([promessa, estouro]).finally(() => clearTimeout(timer));
}

async function connect(portaSalva) {
  if (portaSalva instanceof Event) portaSalva = undefined;   // chamado pelo clique do botão
  const ble = $("transport").value === "ble";
  const emQuadro = window.self !== window.top;
  if (!session && (emQuadro || !(ble ? navigator.bluetooth : navigator.serial))) {
    tell(emQuadro ? "Aqui dentro do Claude o Bluetooth é bloqueado. Abra o app pelo endereço próprio (https) no Chrome." :
      !window.isSecureContext ? "O Bluetooth só funciona com o app aberto por um endereço https." :
      ble ? "Este navegador não tem Bluetooth BLE para sites. Use o Chrome no Android ou no computador." :
      "Este navegador não acessa adaptadores pareados. Use o Chrome atualizado no Android ou no computador, ou tente Bluetooth BLE.", true);
    return;
  }
  busy = true;
  controls();
  tell("");
  try {
    if (session) {
      await closeSession();
    } else {
      // Limite de tempo: se a lista do navegador não abrir ou travar, o app não fica preso.
      const port = portaSalva || await limite(ble ? BleSerialPort.request() : navigator.serial.requestPort(), 60000,
        "A lista de adaptadores não respondeu. Confira se o Bluetooth está ligado e tente de novo.");
      session = new Elm327(port);
      if (ble) port.onDisconnect = async () => {
        if (busy || polling || session?.port !== port) return;
        await closeSession().catch(() => {});
        tell("O adaptador Bluetooth foi desconectado.", true);
        render();
      };
      await limite(session.open(Number($("baud").value)), portaSalva ? 15000 : 45000,
        "O adaptador não respondeu. Confira a ignição ligada e se outro aplicativo não está usando o adaptador.");
      current = report("obd", await session.snapshot());
      $("backupVin").value = current.vin || "";
      $("flashVin").value = current.vin || "";
      $("verification").textContent = "";
      verifiedBackup = undefined;
      resetLog();
      try { localStorage.setItem("oficina-obd/conexao", JSON.stringify({ tipo: ble ? "ble" : "serial", id: ble ? port.device?.id : null })); } catch { /* sem memória */ }
    }
  } catch (error) {
    await closeSession().catch(() => {});
    if (portaSalva) tell("Não reconectei sozinho. Confira a ignição e toque em Conectar adaptador.", true);
    else if (error.name !== "NotFoundError") tell(error.message, true);
  } finally {
    busy = false;
    render();
  }
}

async function takeSnapshot() {
  busy = true;
  controls();
  tell("");
  try {
    current = report("obd", await session.snapshot());
  } catch (error) {
    await closeSession().catch(() => {});
    tell(error.message, true);
  } finally {
    busy = false;
    render();
  }
}

async function readFreezeFrame() {
  busy = true;
  controls();
  tell("");
  try {
    current = { ...current, freezeFrame: await session.freezeFrame() };
  } catch (error) {
    await closeSession().catch(() => {});
    tell(error.message, true);
  } finally {
    busy = false;
    render();
  }
}

async function clearFaults() {
  if (!session || busy || polling) return;
  busy = true;
  controls();
  let acknowledged = false;
  try {
    await session.clearDtc();
    acknowledged = true;
    current = { ...current, stored: null, pending: null, readiness: [], freezeFrame: null };
    current = report("obd", await session.snapshot());
    tell("O veículo confirmou o apagamento. A tela mostra os códigos e monitores da nova leitura.");
  } catch (error) {
    await closeSession().catch(() => {});
    tell(acknowledged ? "O veículo confirmou o apagamento. Reconecte para conferir o estado atualizado." :
      "Apagamento sem confirmação. Reconecte e confira os códigos. " + error.message, true);
  } finally {
    busy = false;
    render();
  }
}

function download(filename, contents, type) {
  const blobURL = URL.createObjectURL(new Blob([contents], { type }));
  const link = create("a");
  link.href = blobURL;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobURL), 30000);
}

function downloadJson(name, data) {
  download(name, JSON.stringify(data, null, 2) + "\n", "application/json");
}

function exportCustomerPdf() {
  const data = current;
  const job = jobDetails();
  const metadata = [
    "VIN: " + (data.vin || "Indisponível"),
    "Protocolo: " + (protocolNames[data.protocol] || "Indisponível"),
    "ID de calibração: " + (data.calibrations?.join(", ") || "Indisponível")
  ];
  for (const [key, label] of [["reference", "Ordem"], ["model", "Veículo"], ["use", "Uso"],
    ["setup", "Combustível e modificações"], ["conditions", "Condições"]]) {
    if (job[key]) metadata.push(label + ": " + job[key]);
  }
  const source = data.source === "simulacao" ? "SIMULAÇÃO · Dados de exemplo" : "Leitura OBD-II";
  const pdf = makeReportPdf({
    title: "Relatório de diagnóstico OBD-II",
    subtitle: profiles[data.vehicle].name + " · " + source + " · " + formatDate.format(new Date(data.time)),
    sections: [
      ["Identificação", metadata], ["Parâmetros da leitura", metricSummary(data.metrics)],
      ["Códigos de falha", faultSummary(data)], ["Monitores de prontidão", readinessSummary(data)],
      ["Freeze frame", freezeSummary(data)]
    ]
  });
  download("relatorio-" + data.vehicle + "-" + data.time.replaceAll(":", "-") + ".pdf", pdf, "application/pdf");
}

function resetLog() {
  log = undefined;
  $("logCount").textContent = "0 leituras";
  $("chart").hidden = true;
}

function appendLog(recording, key, reading, marking = null) {
  if (!reading) return;
  recording.rows.push({
    timestamp: new Date().toISOString(),
    elapsed: (performance.now() - recording.start).toFixed(1),
    key, pid: reading.pid, value: reading.value,
    ...(recording.road ? { gear: marking?.gear ?? recording.road.gear, phase: marking?.phase ?? recording.road.phase } : {})
  });
}

async function streamTelemetry(record, road = null) {
  tell("");
  const keys = Object.keys(PID_DEFINITIONS).filter(key => key !== "boost" &&
    (session ? session.pidFor(key) : current.metrics[key]));
  if (!keys.length) {
    tell("Nenhum parâmetro disponível para o painel.", true);
    return;
  }
  const stream = {
    start: performance.now(), running: true, stop: false, rows: [],
    vehicle: current.vehicle, source: current.source, vin: current.vin, road
  };
  polling = stream;
  liveMetrics = {};
  if (record) {
    log = stream;
    $("chart").hidden = true;
  }
  controls();
  renderMetrics();
  try {
    while (!stream.stop && stream.rows.length < 20000) {
      const sweep = {};
      const sweepMark = road ? road.mark : 0;
      for (const key of keys) {
        if (stream.stop) break;
        const marking = road ? { gear: road.gear, phase: road.phase } : null;
        const demoReading = current.metrics[key];
        const reading = session ? await session.read(key) : demoReading && {
          ...demoReading,
          value: key === "speed" && road && marking.gear && marking.phase !== "marcha-lenta" ?
            Number(marking.gear) * 16 :
            Number((demoReading.value + (["pedal", "throttle"].includes(key) ?
              4 * Math.sin((performance.now() - stream.start) / 1500) : 0)).toFixed(2))
        };
        if (reading) sweep[key] = reading;
        if (record) appendLog(stream, key, reading, marking);
      }
      if (!stream.stop) {
        if (!Object.keys(sweep).length) throw new Error("O veículo parou de responder à leitura de parâmetros.");
        addRelativePressure(sweep);
        liveMetrics = sweep;
        renderMetrics();
        if (record && (!road || sweepMark === road.mark)) appendLog(stream, "boost", sweep.boost);
      }
      if (record) $("logCount").textContent = stream.rows.length + " leituras · " + (session ? "OBD-II" : "Simulação");
      if (road) refreshRoad();
      if (!stream.stop) await new Promise(resolve => setTimeout(resolve, session ? 20 : 350));
    }
    if (record && !stream.rows.length) tell("Nenhuma leitura válida entrou no registro.");
    else if (record && !stream.stop) tell("O registro atingiu o limite de 20.000 leituras. Baixe o CSV.");
  } catch (error) {
    await closeSession().catch(() => {});
    tell(error.message + (record && stream.rows.length ? " O CSV parcial está disponível." : ""), true);
  } finally {
    stream.running = false;
    polling = undefined;
    liveMetrics = undefined;
    render();
    plotLog();
  }
}

function plotLog() {
  if (!log || log.running) return;
  const rows = log.rows.filter(row => ["pedal", "throttle", "rpm"].includes(row.key));
  $("chart").hidden = !rows.length;
  const canvas = $("logPlot");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!rows.length || !width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  context.scale(ratio, ratio);
  context.font = "11px system-ui";
  const left = 44;
  const bottom = height - 23;
  const rpm = rows.filter(row => row.key === "rpm");
  $("rpmLegend").hidden = !rpm.length;
  const rpmMax = rpm.length ? Math.max(1000, Math.ceil(Math.max(...rpm.map(row => row.value)) / 1000) * 1000) : 0;
  const plotWidth = width - left - (rpmMax ? 51 : 10);
  const plotHeight = bottom - 12;
  const duration = Math.max(1000, Number(rows.at(-1).elapsed));
  for (const tick of [0, 25, 50, 75, 100]) {
    const y = bottom - tick / 100 * plotHeight;
    context.fillStyle = "#52635d";
    context.fillText(tick + "%", 3, y + 3);
    if (rpmMax) context.fillText(formatNumber.format(rpmMax * tick / 100), left + plotWidth + 5, y + 3);
    context.strokeStyle = "#dce4de";
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(left + plotWidth, y);
    context.stroke();
  }
  for (const [key, color] of [["pedal", "#116247"], ["throttle", "#235ca4"], ["rpm", "#954014"]]) {
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 2;
    context.beginPath();
    let first = true;
    for (const row of rows) {
      if (row.key !== key) continue;
      const x = left + Number(row.elapsed) / duration * plotWidth;
      const y = bottom - row.value / (key === "rpm" ? rpmMax : 100) * plotHeight;
      if (first) {
        context.fillRect(x - 1, y - 1, 3, 3);
        context.moveTo(x, y);
        first = false;
      } else {
        context.lineTo(x, y);
      }
    }
    context.stroke();
  }
  context.fillStyle = "#52635d";
  context.fillText("0 s", left, height - 6);
  const end = formatNumber.format(duration / 1000) + " s";
  context.fillText(end, left + plotWidth - context.measureText(end).width, height - 6);
}

function exportLog() {
  const fields = log.road ? ",etapa,trecho,marcha_marcada" : "";
  const lines = ["veiculo,origem,vin,instante_utc,ms_desde_inicio,parametro,pid,valor,unidade" + fields];
  for (const row of log.rows) {
    lines.push([log.vehicle, log.source, log.vin, row.timestamp, row.elapsed, row.key, row.pid, row.value,
      PID_DEFINITIONS[row.key].unit, ...(log.road ? [log.road.stage, row.phase, row.gear] : [])].join(","));
  }
  download("log-" + log.vehicle + "-" + log.rows[0].timestamp.replaceAll(":", "-") + ".csv",
    lines.join("\r\n") + "\r\n", "text/csv;charset=utf-8");
}

async function readJson(input) {
  const file = input.files[0];
  if (!file || file.size > 1024 * 1024) throw new Error("Escolha um arquivo JSON de até 1 MB.");
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error("O arquivo escolhido não contém JSON válido.");
  }
}

function supportedReport(data) {
  return data?.type === "oficina-obd-diagnostico" && data.version === 1 &&
    Object.hasOwn(profiles, data.vehicle) && ["obd", "simulacao"].includes(data.source) &&
    (data.vin === null || (typeof data.vin === "string" && vinPattern.test(data.vin))) &&
    (data.calibrations == null || (Array.isArray(data.calibrations) &&
      data.calibrations.every(id => typeof id === "string" && /^[ -~]{1,16}$/.test(id)))) &&
    [data.stored, data.pending].every(codes => codes == null || (Array.isArray(codes) &&
      codes.every(code => typeof code === "string" && /^[PCBU][0-3][0-9A-F]{3}$/.test(code)))) &&
    data.metrics && typeof data.metrics === "object" && !Array.isArray(data.metrics) &&
    Object.entries(data.metrics).every(([key, reading]) => Object.hasOwn(PID_DEFINITIONS, key) &&
      reading && (key === "boost" ? reading.pid === "0B-33" : /^[A-F0-9]{2}$/.test(reading.pid)) &&
      Number.isFinite(reading.value));
}

function compareList(row, label, before, after, emptyLabel) {
  const display = values => values ? values.join(", ") || emptyLabel : "Sem leitura";
  let result = "Sem comparação";
  if (before && after) {
    const a = [...new Set(before)].sort();
    const b = [...new Set(after)].sort();
    result = a.length === b.length && a.every((value, index) => value === b[index]) ? "Coincidem" : "Mudaram";
  }
  for (const value of [label, display(before), display(after), result]) row.insertCell().textContent = value;
}

async function compare(event) {
  event.preventDefault();
  const output = $("comparison");
  output.replaceChildren();
  try {
    const [before, after] = await Promise.all([readJson($("before")), readJson($("after"))]);
    if (![before, after].every(supportedReport)) throw new Error("Use dois arquivos de diagnóstico gerados pelo Oficina OBD.");
    if (before.vehicle !== after.vehicle || before.source !== after.source ||
      (before.vin && after.vin && before.vin !== after.vin)) {
      throw new Error("Os registros devem pertencer ao mesmo veículo, com a mesma origem de leitura.");
    }
    const table = create("table");
    const header = table.createTHead().insertRow();
    for (const label of ["Parâmetro", "Referência", "Depois", "Diferença"]) {
      const cell = create("th", label);
      cell.scope = "col";
      header.append(cell);
    }
    const body = table.createTBody();
    compareList(body.insertRow(), "ID de calibração", before.calibrations?.length ? before.calibrations : null,
      after.calibrations?.length ? after.calibrations : null, "Indisponível");
    compareList(body.insertRow(), "Falhas armazenadas", before.stored, after.stored, "Nenhuma informada");
    compareList(body.insertRow(), "Falhas pendentes", before.pending, after.pending, "Nenhuma informada");
    for (const [key, definition] of Object.entries(PID_DEFINITIONS)) {
      const a = before.metrics[key];
      const b = after.metrics[key];
      if (!a && !b) continue;
      const delta = a && b && a.pid === b.pid ? formatNumber.format(b.value - a.value) : "—";
      const row = body.insertRow();
      for (const value of [definition.name + " (" + definition.unit + ")", displayValue(a), displayValue(b), delta]) {
        row.insertCell().textContent = value;
      }
    }
    const identity = before.source === "simulacao" ? "Comparação simulada." : before.vin && after.vin ?
      "VIN coincidente nos dois registros." : "VIN indisponível em pelo menos um registro. Confirme o veículo pelos seus apontamentos.";
    const conditions = [before.job?.conditions, after.job?.conditions];
    output.append(create("p", identity, "muted"));
    for (const [index, label] of ["Referência", "Depois"].entries()) {
      if (typeof conditions[index] === "string" && conditions[index]) {
        output.append(create("p", label + " · " + conditions[index], "muted"));
      }
    }
    output.append(table);
  } catch (error) {
    output.append(create("p", error.message, "muted"));
  }
}

async function hashFile(file) {
  if (!file || !file.size || file.size > 64 * 1024 * 1024) {
    throw new Error("Escolha um arquivo original de até 64 MB com conteúdo.");
  }
  if (!crypto.subtle) throw new Error("Abra o programa em um navegador compatível com Web Crypto.");
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function generateManifest(event) {
  event.preventDefault();
  const vehicleId = vehicle.value;
  const vin = $("backupVin").value.trim().toUpperCase();
  const ecuId = $("ecuId").value.trim();
  const tool = $("backupTool").value.trim();
  const file = $("firmware").files[0];
  try {
    if (!vinPattern.test(vin) || !ecuId || !tool) throw new Error("Preencha VIN, identificação da ECU e ferramenta.");
    if (current?.vin && current.vin !== vin) throw new Error("O VIN informado diverge da leitura OBD-II.");
    const hash = await hashFile(file);
    downloadJson("backup-" + vehicleId + "-" + vin + ".json", {
      type: "oficina-obd-manifesto", version: 1, time: new Date().toISOString(), vehicle: vehicleId,
      vin, ecuId, tool, filename: file.name, size: file.size, sha256: hash
    });
    tell("Manifesto gerado. Guarde o JSON junto do arquivo original.");
  } catch (error) {
    tell(error.message, true);
  }
}

async function verifyManifest(event) {
  event.preventDefault();
  const output = $("verification");
  const manifestFile = $("manifest").files[0];
  output.textContent = "Calculando SHA-256…";
  verifiedBackup = undefined;
  renderFlashState();
  try {
    const selectedVehicle = vehicle.value;
    const selectedVin = current?.vin;
    const manifest = await readJson($("manifest"));
    if (manifest?.type !== "oficina-obd-manifesto" || manifest.version !== 1 ||
        !Object.hasOwn(profiles, manifest.vehicle) || !vinPattern.test(manifest.vin) ||
        typeof manifest.ecuId !== "string" || !manifest.ecuId ||
        !Number.isSafeInteger(manifest.size) || !/^[a-f0-9]{64}$/.test(manifest.sha256)) {
      throw new Error("Manifesto de backup inválido.");
    }
    if (manifest.vehicle !== selectedVehicle) throw new Error("O manifesto pertence ao outro perfil de veículo.");
    if (selectedVin && selectedVin !== manifest.vin) throw new Error("O VIN do manifesto difere da leitura OBD-II.");
    const file = $("savedFirmware").files[0];
    const hash = await hashFile(file);
    if (file.size !== manifest.size || hash !== manifest.sha256) throw new Error("A cópia difere do arquivo registrado no manifesto.");
    if (selectedVehicle !== vehicle.value || $("manifest").files[0] !== manifestFile || $("savedFirmware").files[0] !== file) return;
    verifiedBackup = manifest;
    $("flashVin").value = manifest.vin;
    $("flashEcu").value = manifest.ecuId;
    renderFlashState();
    output.textContent = "Integridade confirmada · VIN " + manifest.vin + " · ECU " + manifest.ecuId +
      ". Confirme a compatibilidade da ECU na ferramenta de programação.";
  } catch (error) {
    output.textContent = error.message;
  }
}

function renderFlashState() {
  const mode = $("flashMode").value;
  const editing = mode === "definitiva";
  const backupReady = Boolean(verifiedBackup);
  $("flashMode").disabled = !backupReady;
  $("flashForm").querySelector('button[type="submit"]').disabled = !backupReady;
  $("modeHelp").textContent = backupReady ? serviceModes[$("flashMode").value] :
    "Confira o manifesto e a cópia original para liberar o modo.";
  for (const option of $("tuneOptions").querySelectorAll("input")) {
    option.disabled = !backupReady || !editing;
    planRows[option.value].hidden = option.disabled || !option.checked;
    planRows[option.value].disabled = planRows[option.value].hidden;
  }
  $("revField").hidden = !editing || !$("tuneOptions").querySelector('[value="rev"]').checked || !backupReady;
  $("revTarget").disabled = !backupReady || $("revField").hidden;
  $("mapField").hidden = !backupReady || mode !== "mapa";
  $("oemField").hidden = !backupReady || mode !== "fabrica";
  $("candidate").disabled = !backupReady || mode === "mapa";
  renderCandidate();
  renderDetails("flashState", [
    ["Diagnóstico", current?.source === "obd" ? "Última leitura · " + formatDate.format(new Date(current.time)) : "Leitura real pendente"],
    ["Backup", verifiedBackup ? "Cópia verificada nesta sessão" : "Cópia ainda não verificada"],
    ["Calibração", current?.calibrations?.join(", ") || "ID OBD-II indisponível"]
  ]);
}

function renderCandidate() {
  const file = $("candidate").files[0];
  const data = candidateReport?.file === file && candidateReport?.backupSha === verifiedBackup?.sha256 ? candidateReport : null;
  $("candidateStatus").textContent = $("candidate").disabled ? "Disponível após verificar o backup para um serviço de flash." :
    !file ? "Aguardando arquivo." : !data ? "Selecione o arquivo para calcular o SHA-256." :
    data.error ? data.error : data.filename + " · " + formatNumber.format(data.size) + " bytes · " +
      (data.sameAsBackup ? "Mesmo conteúdo do backup" : "Conteúdo diferente do backup") + " · SHA-256 " + data.sha256;
}

async function inspectCandidate() {
  const file = $("candidate").files[0];
  const backupSha = verifiedBackup?.sha256;
  candidateReport = undefined;
  renderCandidate();
  if (!file || !backupSha) return;
  let data;
  try {
    const sha256 = await hashFile(file);
    data = { filename: file.name, size: file.size, sha256, sameAsBackup: sha256 === backupSha };
  } catch (error) {
    data = { error: error.message };
  }
  if (file !== $("candidate").files[0] || backupSha !== verifiedBackup?.sha256) return;
  candidateReport = { ...data, file, backupSha };
  renderCandidate();
}

function exportFlashOrder(event) {
  event.preventDefault();
  if (!verifiedBackup) {
    tell("Confira a cópia do backup original antes de preparar a ordem.", true);
    return;
  }
  const vin = $("flashVin").value.trim().toUpperCase();
  const ecuId = $("flashEcu").value.trim();
  const tool = $("flashTool").value.trim();
  const goal = $("flashGoal").value.trim();
  const service = $("flashMode").value;
  const selected = service === "definitiva" ?
    Array.from($("tuneOptions").querySelectorAll("input:checked"), option => option.value) : [];
  const options = selected.map(id => tuneOptions[id]);
  const revLimitRpm = $("revField").hidden || !$("revTarget").value ? null : Number($("revTarget").value);
  const changes = selected.map(id => {
    const [parameter, component, verification] = tuneDetails[id];
    const row = planRows[id];
    return { id, label: tuneOptions[id], parameter, component, verification,
      before: row.querySelector('[data-plan="before"]').value.trim() || null,
      after: id === "rev" ? revLimitRpm : row.querySelector('[data-plan="after"]').value.trim() || null };
  });
  const selectedFile = service === "mapa" ? null : $("candidate").files[0];
  let candidate = null;
  if (selectedFile) {
    if (candidateReport?.file !== selectedFile || candidateReport.backupSha !== verifiedBackup.sha256 || candidateReport.error) {
      tell("Conclua a conferência do arquivo preparado antes de exportar.", true);
      return;
    }
    const { filename, size, sha256, sameAsBackup } = candidateReport;
    candidate = { filename, size, sha256, sameAsBackup };
  }
  if (!vinPattern.test(vin) || !ecuId || !tool || !goal) {
    tell("Preencha o VIN, a identificação da ECU, a ferramenta e o objetivo.", true);
    return;
  }
  if ((current?.vin && current.vin !== vin) || verifiedBackup.vin !== vin || verifiedBackup.ecuId !== ecuId) {
    tell("Identificação divergente da leitura OBD-II ou do manifesto verificado.", true);
    return;
  }
  downloadJson("ordem-" + service + "-" + vin + ".json", {
    type: "oficina-obd-ordem", version: 1, time: new Date().toISOString(), vehicle: vehicle.value,
    service, status: "planejada", vin, ecuId, tool, goal, options, revLimitRpm, changes,
    candidate, triage: typeof triageSnapshotForOrder === "function" ? triageSnapshotForOrder(vin) : null,
    mapSlots: service === "mapa" ? $("mapSlots").value.trim() || null : null,
    oemReference: service === "fabrica" ? $("oemReference").value.trim() || null : null, job: jobDetails(),
    diagnosticTime: current?.source === "obd" ? current.time : null,
    calibrations: current?.calibrations || [],
    backup: { filename: verifiedBackup.filename, sha256: verifiedBackup.sha256 }
  });
  tell("Ordem exportada para execução na ferramenta escolhida.");
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-page]").forEach(item => item.removeAttribute("aria-current"));
    document.querySelectorAll("main section").forEach(section => { section.hidden = section.id !== button.dataset.page; });
    button.setAttribute("aria-current", "page");
    tell("");
    if (button.dataset.page === "registros") plotLog();
  });
});
vehicle.addEventListener("change", () => {
  jobs.set(previousVehicle, jobDetails());
  previousVehicle = vehicle.value;
  const demo = current?.source === "simulacao";
  current = demo ? simulate() : undefined;
  resetLog();
  $("backupForm").reset();
  $("verifyForm").reset();
  $("verification").textContent = "";
  $("flashForm").reset();
  verifiedBackup = undefined;
  restoreJob(vehicle.value);
  tell("");
  render();
});
$("connect").addEventListener("click", connect);
$("transport").addEventListener("change", controls);
$("sample").addEventListener("click", takeSnapshot);
$("freeze").addEventListener("click", readFreezeFrame);
$("clearDtc").addEventListener("click", () => {
  $("clearDialog").returnValue = "cancel";
  $("clearDialog").showModal();
});
$("clearDialog").addEventListener("close", () => {
  if ($("clearDialog").returnValue === "clear") clearFaults();
});
$("live").addEventListener("click", () => {
  if (polling) polling.stop = true;
  else streamTelemetry(false);
});
$("demo").addEventListener("click", () => {
  current = simulate();
  resetLog();
  $("backupVin").value = "";
  tell("");
  render();
});
$("save").addEventListener("click", () => {
  downloadJson("diagnostico-" + current.vehicle + "-" + current.time.replaceAll(":", "-") + ".json",
    { ...current, job: jobDetails() });
});
$("savePdf").addEventListener("click", exportCustomerPdf);
$("logStart").addEventListener("click", () => streamTelemetry(true));
$("logStop").addEventListener("click", () => { log.stop = true; });
$("logExport").addEventListener("click", exportLog);
$("compareForm").addEventListener("submit", compare);
$("backupForm").addEventListener("submit", generateManifest);
$("verifyForm").addEventListener("submit", verifyManifest);
$("verifyForm").addEventListener("change", () => {
  verifiedBackup = undefined;
  $("verification").textContent = "";
  renderFlashState();
});
$("flashMode").addEventListener("change", renderFlashState);
$("candidate").addEventListener("change", inspectCandidate);
$("goToBackup").addEventListener("click", () => document.querySelector('[data-page="recovery"]').click());
$("tuneOptions").addEventListener("change", renderFlashState);
$("flashForm").addEventListener("submit", exportFlashOrder);
window.addEventListener("resize", plotLog);
let previousVehicle = vehicle.value;
restoreJob(vehicle.value);
current = simulate();
if (!navigator.serial && navigator.bluetooth) $("transport").value = "ble";
render();

// Reconexão automática: se o navegador ainda guarda a permissão do adaptador usado da última vez, conecta sem perguntar.
(async () => {
  let ultima;
  try { ultima = JSON.parse(localStorage.getItem("oficina-obd/conexao")); } catch { return; }
  if (!ultima || window.self !== window.top) return;
  $("transport").value = ultima.tipo;
  $("transport").dispatchEvent(new Event("change"));
  try {
    let porta;
    if (ultima.tipo === "serial" && navigator.serial) [porta] = await navigator.serial.getPorts();
    else if (ultima.tipo === "ble" && navigator.bluetooth?.getDevices) {
      const aparelho = (await navigator.bluetooth.getDevices()).find(d => d.id === ultima.id);
      if (aparelho) porta = new BleSerialPort(aparelho);
    }
    if (porta && !session && !busy) { tell("Reconectando ao adaptador da última vez…"); await connect(porta); }
  } catch { /* fica no modo manual */ }
})();
setInterval(ambientTick, 120);
