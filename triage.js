"use strict";

const triageChecks = {
  health: ["Estado mecânico e elétrico", "Verifique falhas de combustão, alimentação elétrica, arrefecimento, vazamentos e comportamento do câmbio ou embreagem."],
  configuration: ["Combustível e configuração", "Confirme combustível, modificações, calibração atual e compatibilidade com o conjunto."],
  baseline: ["Ensaio de referência", "Revise o log do carro antes de alterar. Use referências de fábrica sob as mesmas condições de teste."],
  equipment: ["Gravador, alimentação e recuperação", "Confirme suporte à ECU e ROM, alimentação conforme o gravador e um procedimento de recuperação para esse módulo."],
  backup: ["Backup e identificação", "Confira se existe uma cópia íntegra e identificada para este módulo e veículo."]
};

const triageCourses = [
  ["HPA · EFI Tuning Fundamentals — combustível, ignição e tabelas",
    "https://www.hpacademy.com/courses/efi-tuning-fundamentals/"],
  ["HPA · Practical Reflash Tuning — linha de base, logs e reflash",
    "https://www.hpacademy.com/courses/practical-reflash-tuning/"]
];
const triageSources = {
  bmw: {
    signals: "BMW 335i · Compare pressão de turbo pedida e real, pressão de combustível pedida e real, lambda, correções de ignição por cilindro, temperatura e comportamento do EGS. Use a ferramenta BMW/MHD para os canais específicos.",
    queries: engine => [
      "BMW 335i E90 " + engine + " MHD supported DME software stock flash recovery",
      "BMW 335i E90 " + engine + " MHD datalog HPFP actual target boost ignition timing corrections",
      "BMW 335i E90 automatic EGS fault codes gear ratio converter slip ISTA"
    ],
    links: engine => [
      ...(engine === "N55" ? [] : [["MHD · BMW N54", "https://mhdtuning.com/products/mhd-super-license-for-n54"]]),
      ...(engine === "N54" ? [] : [["MHD · BMW N55 E-Series", "https://mhdtuning.com/products/mhd-super-license-for-n55e"]]),
      ["Manual MHD · monitoramento e retorno OEM", "https://mhd-tuning.atlassian.net/wiki/spaces/MFS2/pages/5996546/MHD+User+Guide"]
    ]
  },
  z: {
    signals: "370Z manual · Compare correções e lambda por banco quando disponíveis, temperaturas, pedal e borboleta. Procure os dados específicos de VVEL e registre embreagem, marcha e eventuais sintomas de transmissão.",
    queries: () => [
      "2017 Nissan 370Z VQ37VHR 6MT ECU part number ROM ID EcuTek ProECU UpRev support",
      "Nissan 370Z VQ37VHR EcuTek datalog lambda fuel trims bank 1 bank 2 VVEL",
      "2017 Nissan 370Z VQ37VHR Nissan service manual ECM reference values CONSULT"
    ],
    links: () => [
      ["EcuTek · suporte ao 370Z", "https://www.ecutek.com/nissan-370z-and-infiniti-g37-support/"],
      ["UpRev · guias de identificação, flash e datalog", "https://www.uprev.com/support/"]
    ]
  }
};

const triageCodeHints = {
  P0562: "Tensão do sistema baixa. Confira bateria, carga, alimentação e queda de tensão nos aterramentos conforme o diagrama do carro.",
  P0563: "Tensão do sistema alta. Compare a leitura do módulo com uma medição externa nas condições do manual e verifique o sistema de carga.",
  P0300: "Falhas de combustão múltiplas ou aleatórias. Consulte freeze frame e contadores por cilindro. Separe verificações de ignição, combustível e condição mecânica.",
  P0087: "Pressão de combustível baixa no circuito monitorado. Compare pressão pedida e real com a ferramenta específica e verifique a alimentação.",
  P0171: "Correção indicando mistura pobre no banco 1. Compare correções, ar admitido e pressão de combustível nas condições do freeze frame.",
  P0174: "Correção indicando mistura pobre no banco 2. Compare os bancos e verifique admissão e combustível em condições equivalentes."
};

const triageValues = ["triageVin", "triageYear", "triageModel", "triageEngine", "triageBmw", "triageRom", "triageCodeNote", "triageNotes"];
const triageInputs = {};
let triageEvidence;
let triageMessage;
let triageRequest = 0;

for (const [id, [label, hint]] of Object.entries(triageChecks)) {
  const field = create("label", label, "triage-check");
  const select = create("select");
  select.id = "check-" + id;
  for (const [value, title] of [["open", "Pendente"], ["pass", "Verificado"], ["fail", "Problema confirmado"]]) {
    const option = create("option", title);
    option.value = value;
    select.append(option);
  }
  field.append(select, create("small", hint, "muted"));
  $("triageChecks").append(field);
  triageInputs[id] = select;
}

function triageIdentity() {
  return {
    vin: $("triageVin").value.trim().toUpperCase(),
    year: $("triageYear").value.trim(),
    model: profiles[vehicle.value].model || $("triageModel").value.trim(),
    engine: vehicle.value === "bmw" ? $("triageBmw").value : vehicle.value === "z" ? "VQ37VHR" : $("triageEngine").value.trim(),
    rom: $("triageRom").value.trim()
  };
}

function triageDecision() {
  const identity = triageIdentity();
  const checks = Object.fromEntries(Object.entries(triageInputs).map(([id, input]) => [id, input.value]));
  const problems = Object.entries(checks).filter(([, state]) => state === "fail")
    .map(([id]) => triageChecks[id][0] + " · problema confirmado.");
  const findings = [];
  if (!vinPattern.test(identity.vin)) findings.push("Confirme o VIN completo.");
  if (!/^\d{4}$/.test(identity.year) || !identity.model || !identity.engine || !identity.rom) {
    findings.push("Confirme ano, modelo, motor e identificação de ECU/ROM na ferramenta.");
  }
  let evidence = null;
  if (!triageEvidence) {
    findings.push("Vincule um diagnóstico OBD-II real do carro.");
  } else if (triageEvidence.vin && identity.vin && triageEvidence.vin !== identity.vin) {
    findings.push("O VIN da ficha difere do VIN do diagnóstico.");
  } else {
    evidence = triageEvidence;
    if (!evidence.vin) findings.push("Confirme a identificação do veículo no diagnóstico. O VIN está indisponível.");
    if (!Array.isArray(evidence.stored) || !Array.isArray(evidence.pending)) {
      findings.push("Obtenha uma leitura válida dos códigos armazenados e pendentes.");
    } else if ((evidence.stored.length || evidence.pending.length) && !$("triageCodeNote").value.trim()) {
      findings.push("Registre a análise e o reteste dos códigos encontrados.");
    }
  }
  for (const [id, state] of Object.entries(checks)) {
    if (state === "open") findings.push(triageChecks[id][0] + " · verificação pendente.");
  }
  return {
    vehicle: vehicle.value, identity, checks, evidence, notes: $("triageNotes").value.trim(),
    codeReview: $("triageCodeNote").value.trim(), verdict: problems.length ? "adiar" : findings.length ? "investigar" : "planejar",
    reasons: [...problems, ...findings]
  };
}

function triageSnapshotForOrder(vin) {
  const decision = triageDecision();
  return decision.identity.vin === vin &&
    (decision.evidence || Object.values(decision.checks).some(state => state !== "open")) ?
    { verdict: decision.verdict, reasons: decision.reasons, evidenceTime: decision.evidence?.time || null } : null;
}

function triageLink(name, url) {
  const link = create("a", name);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  const item = create("li");
  item.append(link);
  return item;
}

function triageReferences() {
  const id = vehicle.value;
  const engine = $("triageBmw").value;
  const source = triageSources[id];
  const model = profiles[id].name;
  const queries = source ? source.queries(engine || "N54 N55") : [
    model + " OEM ECU programming diagnosis calibration ID service manual",
    model + " datalog baseline fuel trims requested actual data ECU transmission"
  ];
  $("triageQueries").replaceChildren(...queries.map(query =>
    triageLink(query, "https://www.google.com/search?q=" + encodeURIComponent(query))));
  $("triageSignals").textContent = source?.signals ||
    "Confirme ano, motor, câmbio e ROM. Consulte o manual de serviço para a unidade, a faixa e as condições de cada medição.";
  $("triageReferences").replaceChildren(...[...(source?.links(engine) || [profiles[id].portal]), ...triageCourses]
    .map(([name, url]) => triageLink(name, url)));
}

function refreshTriage() {
  const decision = triageDecision();
  const result = $("triageResult");
  const titles = { adiar: "Adiar a programação", investigar: "Investigar antes de programar", planejar: "Seguir para o planejamento" };
  $("triageVerdict").textContent = titles[decision.verdict];
  result.dataset.verdict = decision.verdict;
  $("triageReasons").replaceChildren(...(decision.reasons.length ? decision.reasons :
    ["Identificação, diagnóstico e verificações registrados. Confirme o mapa na ferramenta de programação."])
    .map(reason => create("li", reason)));
  $("triageCurrent").disabled = current?.source !== "obd";
  $("triageBmwField").hidden = vehicle.value !== "bmw";
  $("triageEngineField").hidden = ["bmw", "z"].includes(vehicle.value);
  $("triageModelField").hidden = Boolean(profiles[vehicle.value].model);
  const codes = [...(triageEvidence?.stored || []), ...(triageEvidence?.pending || [])];
  $("triageCodeField").hidden = !codes.length;
  $("triageHints").replaceChildren(...[...new Set(codes)].filter(code => Object.hasOwn(triageCodeHints, code))
    .map(code => create("li", code + " · " + triageCodeHints[code])));
  $("triageEvidence").textContent = triageMessage || (triageEvidence ?
    "Leitura de " + formatDate.format(new Date(triageEvidence.time)) + " · " + (triageEvidence.vin || "VIN indisponível") +
    (codes.length ? " · Códigos: " + [...new Set(codes)].join(", ") : "") : "Aguardando uma leitura real.");
}

function registerTriageEvidence(report) {
  if (!supportedReport(report) || report.source !== "obd" || report.vehicle !== vehicle.value ||
    typeof report.time !== "string" || !Number.isFinite(Date.parse(report.time))) {
    throw new Error("Use um diagnóstico OBD-II real do mesmo perfil gerado pelo Oficina OBD.");
  }
  const priorVin = triageEvidence?.vin;
  if (priorVin && priorVin !== report.vin) {
    for (const input of Object.values(triageInputs)) input.value = "open";
    $("triageNotes").value = "";
  }
  triageMessage = "";
  triageEvidence = report;
  $("triageCodeNote").value = "";
  if (!$("triageVin").value && report.vin) $("triageVin").value = report.vin;
  refreshTriage();
}

for (const id of triageValues) $(id).addEventListener("input", refreshTriage);
$("triageBmw").addEventListener("change", triageReferences);
for (const select of Object.values(triageInputs)) select.addEventListener("change", refreshTriage);
$("triageCurrent").addEventListener("click", () => {
  triageRequest += 1;
  $("triageFile").value = "";
  registerTriageEvidence(current);
});
$("triageFile").addEventListener("change", async () => {
  const request = ++triageRequest;
  triageMessage = "";
  if (!$("triageFile").files.length) {
    triageEvidence = undefined;
    refreshTriage();
    return;
  }
  try {
    const report = await readJson($("triageFile"));
    if (request === triageRequest) registerTriageEvidence(report);
  } catch (error) {
    if (request !== triageRequest) return;
    triageEvidence = undefined;
    triageMessage = error.message;
    refreshTriage();
  }
});
vehicle.addEventListener("change", () => {
  triageRequest += 1;
  triageEvidence = undefined;
  triageMessage = "";
  for (const id of triageValues) $(id).value = "";
  $("triageFile").value = "";
  if (vehicle.value === "z") $("triageYear").value = "2017";
  for (const select of Object.values(triageInputs)) select.value = "open";
  triageReferences();
  refreshTriage();
});
$("triageExport").addEventListener("click", () => {
  downloadJson("triagem-" + vehicle.value + ".json", {
    type: "oficina-obd-triagem", version: 1, time: new Date().toISOString(), ...triageDecision()
  });
});
triageReferences();
refreshTriage();
