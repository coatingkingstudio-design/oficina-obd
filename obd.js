"use strict";

const PID_DEFINITIONS = {
  rpm: { pid: "0C", name: "Rotação", unit: "rpm", length: 2, decode: (a, b) => (256 * a + b) / 4 },
  speed: { pid: "0D", name: "Velocidade", unit: "km/h", length: 1, decode: a => a },
  pedal: { pids: ["49", "4A", "4B", "5A"], name: "Pedal do acelerador", unit: "%", length: 1, decode: a => a * 100 / 255 },
  throttle: { pid: "11", name: "Posição da borboleta", unit: "%", length: 1, decode: a => a * 100 / 255 },
  coolant: { pid: "05", name: "Temperatura do líquido", unit: "°C", length: 1, decode: a => a - 40 },
  intake: { pid: "0F", name: "Temperatura da admissão", unit: "°C", length: 1, decode: a => a - 40 },
  load: { pid: "04", name: "Carga calculada", unit: "%", length: 1, decode: a => a * 100 / 255 },
  map: { pid: "0B", name: "Pressão absoluta da admissão", unit: "kPa", length: 1, decode: a => a },
  fuel: { pid: "5E", name: "Taxa de combustível", unit: "L/h", length: 2, decode: (a, b) => (a * 256 + b) / 20 },
  timing: { pid: "0E", name: "Avanço de ignição", unit: "°", length: 1, decode: a => a / 2 - 64 },
  maf: { pid: "10", name: "Fluxo de ar", unit: "g/s", length: 2, decode: (a, b) => (a * 256 + b) / 100 },
  voltage: { pid: "42", name: "Tensão informada pelo módulo", unit: "V", length: 2, decode: (a, b) => (a * 256 + b) / 1000 },
  stft1: { pid: "06", name: "Correção curta · Banco 1", unit: "%", length: 1, decode: a => (a - 128) * 100 / 128 },
  ltft1: { pid: "07", name: "Correção longa · Banco 1", unit: "%", length: 1, decode: a => (a - 128) * 100 / 128 },
  stft2: { pid: "08", name: "Correção curta · Banco 2", unit: "%", length: 1, decode: a => (a - 128) * 100 / 128 },
  ltft2: { pid: "09", name: "Correção longa · Banco 2", unit: "%", length: 1, decode: a => (a - 128) * 100 / 128 },
  lambda1: { pids: ["24", "34"], name: "Lambda · Sonda 1", unit: "λ", length: 4, decode: (a, b) => (a * 256 + b) / 32768 },
  lambda5: { pids: ["28", "38"], name: "Lambda · Sonda 5", unit: "λ", length: 4, decode: (a, b) => (a * 256 + b) / 32768 },
  oxygen1: { pid: "14", name: "Tensão O₂ · Sonda 1", unit: "V", length: 2, decode: a => a / 200 },
  baro: { pid: "33", name: "Pressão atmosférica", unit: "kPa", length: 1, decode: a => a },
  boost: { name: "Pressão relativa estimada", unit: "kPa" }
};

function messages(raw) {
  const frames = [];
  let indexed = "";
  for (const line of raw.toUpperCase().split(/[\r\n]+/)) {
    const continuation = line.trim().match(/^([0-9A-F]):([0-9A-F ]+)$/);
    if (continuation) {
      if (continuation[1] === "0") {
        if (indexed) frames.push(indexed);
        indexed = "";
      }
      indexed += continuation[2].replaceAll(" ", "");
      continue;
    }
    if (indexed) {
      frames.push(indexed);
      indexed = "";
    }
    const flat = line.trim().replaceAll(" ", "");
    if (/^(?:[0-9A-F]{2})+$/.test(flat)) frames.push(flat);
  }
  if (indexed) frames.push(indexed);
  return frames.filter(frame => frame.length % 2 === 0)
    .map(frame => frame.match(/../g).map(byte => parseInt(byte, 16)));
}

function findPayload(raw, service, pid, length) {
  const packet = messages(raw).find(bytes => bytes[0] === service && bytes[1] === pid && bytes.length >= length + 2);
  return packet?.slice(2);
}

function vinFrom(raw) {
  const packet = messages(raw).find(bytes => bytes[0] === 0x49 && bytes[1] === 2 && bytes.length >= 20);
  const vin = packet && String.fromCharCode(...packet.slice(3, 20));
  return vin && /^[A-HJ-NPR-Z0-9]{17}$/.test(vin) ? vin : null;
}

function calibrationsFrom(raw) {
  const ids = new Set();
  for (const [service, pid, count, ...content] of messages(raw)) {
    if (service !== 0x49 || pid !== 4 || !count || content.length < count * 16) continue;
    for (let i = 0; i < count; i += 1) {
      const id = String.fromCharCode(...content.slice(i * 16, (i + 1) * 16)).replaceAll("\0", "").trim();
      if (/^[ -~]{1,16}$/.test(id)) ids.add(id);
    }
  }
  return [...ids];
}

function faultCodes(raw, service, protocol) {
  const packets = messages(raw).filter(bytes => bytes[0] === service);
  if (!packets.length) return null;
  const isCan = /^[6-9]$/.test(protocol);
  const codes = new Set();
  let valid = false;
  for (const packet of packets) {
    const count = isCan ? packet[1] : (packet.length - 1) / 2;
    const offset = isCan ? 2 : 1;
    if (!Number.isInteger(count) || packet.length < offset + count * 2) continue;
    valid = true;
    for (let i = offset; i < offset + count * 2; i += 2) {
      const [a, b] = packet.slice(i, i + 2);
      if (a === 0 && b === 0) continue;
      codes.add(decodeDtc(a, b));
    }
  }
  return valid ? [...codes] : null;
}

function decodeDtc(a, b) {
  return ("PCBU"[a >> 6] + ((a >> 4) & 3) + (a & 15).toString(16) + b.toString(16).padStart(2, "0")).toUpperCase();
}

function readinessFrom(raw) {
  return messages(raw).filter(bytes => bytes[0] === 0x41 && bytes[1] === 1 && bytes.length >= 6)
    .map(([, , a, b, c, d]) => {
      const diesel = Boolean(b & 8);
      const monitors = [];
      const groups = [
        [["Falhas de combustão", "Sistema de combustível", "Componentes abrangentes"], b, b >> 4],
        [diesel ? ["Catalisador NMHC", "NOx/SCR", null, "Pressão de sobrealimentação", null,
          "Sensor de gases de escape", "Filtro de partículas", "EGR/VVT"] :
          ["Catalisador", "Catalisador aquecido", "EVAP", "Ar secundário", "Refrigerante do A/C",
            "Sensor de oxigênio", "Aquecedor do sensor de oxigênio", "EGR/VVT"], c, d]
      ];
      for (const [names, supported, incomplete] of groups) {
        names.forEach((name, bit) => {
          if (name && (supported & (1 << bit))) monitors.push({ name, complete: !(incomplete & (1 << bit)) });
        });
      }
      return { mil: Boolean(a & 128), count: a & 127, diesel, monitors };
    });
}

function addRelativePressure(metrics) {
  if (metrics.map && metrics.baro && metrics.map.value < 255) {
    metrics.boost = { pid: "0B-33", value: metrics.map.value - metrics.baro.value };
  }
}

class Elm327 {
  constructor(port) {
    this.port = port;
    this.decoder = new TextDecoder();
    this.encoder = new TextEncoder();
    this.supported = new Set();
  }

  async open(baudRate) {
    await this.port.open({ baudRate });
    this.opened = true;
    this.reader = this.port.readable.getReader();
    this.writer = this.port.writable.getWriter();
    await this.command("ATZ");
    for (const command of ["ATE0", "ATL0", "ATS1", "ATH0", "ATSP0"]) {
      const response = await this.command(command);
      if (!/\bOK\b/i.test(response)) throw new Error("Adaptador incompatível com " + command + ".");
    }
    const root = await this.command("0100", 20000);
    if (!findPayload(root, 0x41, 0, 4)) {
      throw new Error("O veículo não respondeu ao OBD-II. Confira a ignição e o conector.");
    }
    const protocol = (await this.command("ATDPN")).trim().match(/^(?:A)?([1-9])$/i);
    if (!protocol) throw new Error("O adaptador não identificou um protocolo OBD-II suportado.");
    this.protocol = protocol[1];
    // Leituras mais rápidas: tempo de espera adaptativo e, em redes CAN, resposta única por pedido.
    await this.command("ATAT2").catch(() => {});
    this.quick = Number(this.protocol) >= 6;
    for (const block of [0, 32, 64]) {
      if (block && !this.supported.has(block)) break;
      const response = block ? await this.command("01" + block.toString(16).padStart(2, "0").toUpperCase()) : root;
      const payload = findPayload(response, 0x41, block, 4);
      if (!payload) break;
      for (let bit = 0; bit < 32; bit += 1) {
        if (payload[bit >> 3] & (128 >> (bit % 8))) this.supported.add(block + bit + 1);
      }
    }
    this.vin = vinFrom(await this.command("0902"));
    this.calibrations = this.protocol >= 6 ? calibrationsFrom(await this.command("0904")) : [];
  }

  command(command, timeoutMs = 5500) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Tempo de resposta do adaptador excedido.")), timeoutMs);
    });
    return Promise.race([this.exchange(command), timeout]).finally(() => clearTimeout(timer));
  }

  async exchange(command) {
    await this.writer.write(this.encoder.encode(command + "\r"));
    let reply = "";
    while (!reply.includes(">")) {
      const { value, done } = await this.reader.read();
      if (done) throw new Error("O adaptador foi desconectado.");
      reply += this.decoder.decode(value, { stream: true });
      if (reply.length > 16384) throw new Error("Resposta serial fora do formato esperado.");
    }
    return reply.split(">")[0].split(/[\r\n]+/)
      .filter(line => line.trim().toUpperCase() !== command).join("\n");
  }

  pidFor(key) {
    const definition = PID_DEFINITIONS[key];
    return (definition.pids || [definition.pid]).find(pid => pid && this.supported.has(parseInt(pid, 16)));
  }

  async read(key) {
    const definition = PID_DEFINITIONS[key];
    const pid = this.pidFor(key);
    if (!pid) return null;
    let bytes = null;
    if (this.quick) {
      // O "1" no fim manda o adaptador devolver a primeira resposta sem esperar o tempo limite.
      const reply = await this.command("01" + pid + "1");
      bytes = findPayload(reply, 0x41, parseInt(pid, 16), definition.length);
      if (!bytes) this.quick = false;       // adaptador não aceita o atalho: volta ao modo normal
    }
    if (!bytes) {
      const reply = await this.command("01" + pid);
      bytes = findPayload(reply, 0x41, parseInt(pid, 16), definition.length);
    }
    if (!bytes) return null;
    return { pid, value: Number(definition.decode(...bytes).toFixed(3)) };
  }

  async snapshot() {
    const metrics = {};
    for (const key of Object.keys(PID_DEFINITIONS)) {
      const result = await this.read(key);
      if (result) metrics[key] = result;
    }
    if (!Object.keys(metrics).length) throw new Error("Sem parâmetros disponíveis. Confira se a ignição permanece ligada.");
    addRelativePressure(metrics);
    return {
      metrics,
      vin: this.vin,
      calibrations: this.calibrations,
      protocol: this.protocol,
      stored: faultCodes(await this.command("03"), 0x43, this.protocol),
      pending: faultCodes(await this.command("07"), 0x47, this.protocol),
      readiness: readinessFrom(await this.command("0101"))
    };
  }

  async freezeFrame() {
    const raw = await this.command("020200");
    const trigger = messages(raw).find(bytes => bytes[0] === 0x42 && bytes[1] === 2 && bytes[2] === 0 && bytes.length >= 5);
    if (!trigger || !(trigger[3] || trigger[4])) return null;
    const metrics = {};
    for (const key of ["rpm", "speed", "coolant", "intake", "load", "map", "stft1", "ltft1", "stft2", "ltft2"]) {
      const definition = PID_DEFINITIONS[key];
      const pid = definition.pid;
      const reply = await this.command("02" + pid + "00");
      const bytes = messages(reply).find(packet => packet[0] === 0x42 && packet[1] === parseInt(pid, 16) &&
        packet[2] === 0 && packet.length >= definition.length + 3);
      if (bytes) metrics[key] = { pid, value: Number(definition.decode(...bytes.slice(3)).toFixed(3)) };
    }
    return { frame: 0, code: decodeDtc(trigger[3], trigger[4]), metrics };
  }

  async clearDtc() {
    const reply = await this.command("04");
    if (!messages(reply).some(bytes => bytes[0] === 0x44 && bytes.slice(1).every(byte => byte === 0))) {
      throw new Error("O veículo não confirmou o apagamento.");
    }
  }

  async close() {
    this.port.interrupt?.();
    if (this.reader) {
      await this.reader.cancel().catch(() => {});
      this.reader.releaseLock();
    }
    if (this.writer) {
      await this.writer.abort().catch(() => {});
      this.writer.releaseLock();
    }
    if (this.opened) await this.port.close();
  }
}
