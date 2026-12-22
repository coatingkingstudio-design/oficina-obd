"use strict";

const kphPerMph = 1.609344;

function roadLog() {
  return log?.road ? log : null;
}

function roadOptions() {
  const count = Math.max(1, Math.min(16, Number($("roadGearCount").value) || 6));
  for (const [id, first] of [["roadGear", "Sem marcação"], ["factoryGear", "Qualquer marcha"]]) {
    const select = $(id);
    const previous = select.value;
    const none = create("option", first);
    none.value = "";
    select.replaceChildren(none);
    for (let gear = 1; gear <= count; gear += 1) {
      const option = create("option", gear + "ª marcha");
      option.value = gear;
      select.append(option);
    }
    select.value = Number(previous) <= count ? previous : "";
  }
}

function roadScope(drive) {
  const speeds = drive.rows.filter(row => row.key === "speed");
  const observed = new Set(speeds.filter(row => row.value > 0 && row.gear).map(row => row.gear));
  const gears = Array.from({ length: drive.road.gears }, (_, i) => String(i + 1));
  return {
    peakKph: speeds.length ? Math.max(...speeds.map(row => row.value)) : null,
    lastKph: speeds.at(-1)?.value ?? null,
    observedGears: gears.filter(gear => observed.has(gear)),
    missingGears: gears.filter(gear => !observed.has(gear)),
    samples: drive.rows.length
  };
}

function refreshRoad() {
  const drive = roadLog();
  const active = Boolean(drive?.running);
  $("roadStart").disabled = busy || Boolean(polling) || !current || (!session && current.source !== "simulacao");
  $("roadStop").disabled = !active;
  $("roadCsv").disabled = active || !drive?.rows.length;
  $("roadSummary").disabled = active || !drive?.rows.length;
  $("factoryForm").querySelector("button").disabled = active || !drive?.rows.length;
  for (const id of ["roadStage", "roadLimit", "roadGearCount"]) $(id).disabled = active;
  if (!drive) {
    $("roadLive").textContent = "Nenhum ensaio nesta sessão.";
    $("roadCoverage").replaceChildren();
    $("factoryHistory").replaceChildren();
    $("factoryResult").textContent = "";
    return;
  }
  const scope = roadScope(drive);
  const peak = scope.peakKph === null ? null : scope.peakKph / kphPerMph;
  $("roadLive").textContent = (active ? "Gravando" : "Ensaio encerrado") + " · " +
    (drive.source === "simulacao" ? "Simulação" : "OBD-II") + " · " + scope.samples + " leituras" +
    (peak !== null && peak > drive.road.limitMph ? " · Teto ultrapassado na leitura registrada" : "");
  renderDetails("roadCoverage", [
    ["Velocidade", scope.lastKph === null ? "Indisponível" : formatNumber.format(scope.lastKph) + " km/h"],
    ["Pico", peak === null ? "Indisponível" : formatNumber.format(peak) + " mph"],
    ["Teto", formatNumber.format(drive.road.limitMph) + " mph"],
    ["Marcadas", scope.observedGears.join(", ") || "Nenhuma"],
    ["Pendentes", scope.missingGears.join(", ") || "Nenhuma"]
  ]);
}

function startRoad() {
  if (busy || polling || !current) return;
  const limit = $("roadLimit");
  const gears = $("roadGearCount");
  if (!limit.value || !limit.reportValidity()) return;
  if (!gears.value || !gears.reportValidity()) return;
  $("factoryHistory").replaceChildren();
  $("factoryResult").textContent = "";
  const road = {
    stage: $("roadStage").value, limitMph: Number(limit.value), gears: Number(gears.value),
    gear: $("roadGear").value, phase: $("roadPhase").value, mark: 0, comparisons: [],
    setup: jobDetails(), preDrive: {
      time: current.time, protocol: current.protocol, calibrations: current.calibrations || [],
      stored: current.stored, pending: current.pending, readiness: current.readiness || [],
      freezeFrame: current.freezeFrame || null
    }
  };
  streamTelemetry(true, road);
}

function markRoad() {
  const drive = roadLog();
  if (!drive?.running) return;
  Object.assign(drive.road, { gear: $("roadGear").value, phase: $("roadPhase").value, mark: drive.road.mark + 1 });
}

function checkFactory(event) {
  event.preventDefault();
  const drive = roadLog();
  if (!drive || drive.running) return;
  const key = $("factoryPid").value;
  const min = Number($("factoryMin").value);
  const max = Number($("factoryMax").value);
  const phase = $("factoryPhase").value;
  const gear = $("factoryGear").value;
  const manual = $("factoryRef").value.trim();
  const status = $("factoryResult");
  if (!$("factoryMatch").checked || !manual || !$("factoryMin").value || !$("factoryMax").value ||
    !Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    status.textContent = "Confirme o manual, a condição e uma faixa válida.";
    return;
  }
  const matches = drive.rows.filter(row => row.key === key && row.phase === phase && (!gear || row.gear === gear));
  if (!matches.length) {
    status.textContent = "Sem amostras para esse parâmetro, trecho e marcha.";
    return;
  }
  if (new Set(matches.map(row => row.pid)).size > 1) {
    status.textContent = "As amostras usam PIDs diferentes. Separe as medições por origem.";
    return;
  }
  const values = matches.map(row => row.value);
  const outside = matches.filter(row => row.value < min || row.value > max);
  const record = {
    key, pid: matches[0].pid, unit: PID_DEFINITIONS[key].unit, phase, gear, manual,
    reference: { min, max }, observed: { min: Math.min(...values), max: Math.max(...values) },
    samples: values.length, outside: outside.length, firstOutsideAt: outside[0]?.timestamp || null
  };
  drive.road.comparisons.push(record);
  const pair = range => formatNumber.format(range.min) + " a " + formatNumber.format(range.max);
  status.textContent = PID_DEFINITIONS[key].name + " · " + outside.length + " de " + values.length +
    " leituras fora da faixa. Medido: " + pair(record.observed) + " " + record.unit +
    ". Referência manual: " + pair(record.reference) + " " + record.unit +
    (outside.length ? ". Primeira ocorrência: " + formatDate.format(new Date(outside[0].timestamp)) : ".");
  $("factoryHistory").append(create("li", status.textContent + " · " + manual));
}

for (const [key, parameter] of Object.entries(PID_DEFINITIONS)) {
  const option = create("option", parameter.name + " (" + parameter.unit + ")");
  option.value = key;
  $("factoryPid").append(option);
}
$("roadGearCount").addEventListener("input", roadOptions);
$("roadGear").addEventListener("change", markRoad);
$("roadPhase").addEventListener("change", markRoad);
$("roadStart").addEventListener("click", startRoad);
$("roadStop").addEventListener("click", () => { if (roadLog()?.running) log.stop = true; });
$("roadCsv").addEventListener("click", exportLog);
$("roadSummary").addEventListener("click", () => {
  const drive = roadLog();
  if (!drive?.rows.length || drive.running) return;
  const { stage, gears, limitMph, comparisons, preDrive, setup } = drive.road;
  downloadJson("rodagem-" + drive.vehicle + "-" + stage + ".json", {
    type: "oficina-obd-rodagem", version: 1, stage, gears, limitMph, comparisons, preDrive, setup,
    vehicle: drive.vehicle, source: drive.source, vin: drive.vin, scope: roadScope(drive)
  });
});
$("factoryForm").addEventListener("submit", checkFactory);
vehicle.addEventListener("change", () => {
  $("roadGearCount").value = ["bmw", "z"].includes(vehicle.value) ? "6" : "";
  roadOptions();
  $("factoryHistory").replaceChildren();
  $("factoryResult").textContent = "";
  refreshRoad();
});
roadOptions();
refreshRoad();
