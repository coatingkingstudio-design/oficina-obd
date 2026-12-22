// Pré-checagem de inspeção de emissões (smog): só lê dados OBD-II padrão e compara com a regra.
// Regra de referência: Califórnia, veículos a gasolina de 2000 em diante. Não substitui a inspeção oficial.
(() => {
  const $ = (id) => document.getElementById(id);
  const KM_MILHA = 1.609344;
  let extra = null;      // dados lidos só por esta aba: códigos permanentes e contadores desde o apagamento

  function linha(estado, titulo, detalhe) {
    const li = document.createElement("li");
    li.dataset.state = estado;
    const selo = document.createElement("span"); selo.className = "smog-mark";
    selo.textContent = estado === "ok" ? "OK" : estado === "fail" ? "REPROVA" : estado === "wait" ? "FALTA" : "ATENÇÃO";
    const txt = document.createElement("div");
    const t = document.createElement("strong"); t.textContent = titulo;
    const d = document.createElement("span"); d.textContent = detalhe;
    txt.append(t, d); li.append(selo, txt);
    return li;
  }

  function avaliar(dados, ex) {
    const itens = [];
    const ecu = dados?.readiness?.[0];
    if (!ecu) return { veredito: "sem", itens: [linha("warn", "Sem leitura de prontidão", "O carro não informou os monitores. Conecte o adaptador com a ignição ligada e toque em Verificar agora.")] };
    const milhas = ex?.kmDesdeApagar != null ? ex.kmDesdeApagar / KM_MILHA : null;

    itens.push(ecu.mil
      ? linha("fail", "Luz de injeção acesa", "Com a luz de avaria (check engine) comandada pela ECU, o carro reprova.")
      : linha("ok", "Luz de injeção apagada", "A ECU não está pedindo a luz de avaria."));

    const arm = dados.stored || [];
    itens.push(arm.length
      ? linha("fail", "Códigos de falha armazenados: " + arm.join(", "), "Conserte a causa antes da inspeção. Só apagar o código não resolve: os monitores zeram junto.")
      : linha("ok", "Nenhum código armazenado", "A ECU não tem falha confirmada gravada."));

    const pend = dados.pending || [];
    if (pend.length) itens.push(linha("warn", "Códigos pendentes: " + pend.join(", "), "Ainda não reprovam, mas podem virar falha confirmada e acender a luz nos próximos dias."));

    if (ex?.permanentes) {
      const liberado = ex.aquecimentos != null && milhas != null && ex.aquecimentos >= 15 && milhas >= 200;
      itens.push(!ex.permanentes.length
        ? linha("ok", "Nenhum código permanente", "Códigos permanentes só saem depois que o próprio carro confirma o conserto.")
        : liberado
          ? linha("warn", "Códigos permanentes: " + ex.permanentes.join(", "), "Já passaram 15 ciclos de aquecimento e 200 milhas desde o apagamento, então a regra deixa de contá-los.")
          : linha("fail", "Códigos permanentes: " + ex.permanentes.join(", "), "Reprovam até o carro confirmar o conserto, ou até completar 15 ciclos de aquecimento e 200 milhas desde o apagamento."));
    } else if (ex) {
      itens.push(linha("warn", "Códigos permanentes não informados", "O carro não respondeu a essa consulta. A inspeção oficial também verifica esse item."));
    }

    const incompletos = ecu.monitors.filter((m) => !m.complete).map((m) => m.name);
    const bloqueiam = incompletos.filter((n) => n !== "EVAP");
    if (!incompletos.length) itens.push(linha("ok", "Todos os monitores concluídos", ecu.monitors.length + " monitores verificados pelo carro."));
    else if (!bloqueiam.length) itens.push(linha("ok", "Só o monitor EVAP está incompleto", "A regra aceita o EVAP incompleto em carros a gasolina de 2000 em diante."));
    else itens.push(linha("wait", "Monitores incompletos: " + bloqueiam.join(", "), "O carro ainda não terminou os autotestes. Rode alguns dias em uso misto (cidade e estrada, partida a frio) e verifique de novo."));

    if (ex && (ex.kmDesdeApagar != null || ex.aquecimentos != null)) {
      const partes = [];
      if (milhas != null) partes.push(Math.round(milhas) + " milhas (" + Math.round(ex.kmDesdeApagar) + " km)");
      if (ex.aquecimentos != null) partes.push(ex.aquecimentos + " ciclos de aquecimento");
      const recente = milhas != null && milhas < 50;
      itens.push(linha(recente ? "warn" : "ok", "Desde o último apagamento de códigos: " + partes.join(" e "),
        recente ? "Códigos apagados ou bateria desligada há pouco tempo: é normal os monitores ainda estarem incompletos." : "Tempo suficiente para os monitores terem rodado."));
    }

    const estados = itens.map((li) => li.dataset.state);
    return { veredito: estados.includes("fail") ? "fail" : estados.includes("wait") ? "wait" : "ok", itens };
  }

  function desenhar() {
    if ($("smog").hidden) return;
    const dados = typeof current !== "undefined" ? current : null;
    const real = dados?.source === "obd";
    const { veredito, itens } = avaliar(dados, real ? extra : null);
    const v = $("smogVerdict");
    v.dataset.state = real ? veredito : "sim";
    v.textContent = !real ? "EXEMPLO · dados simulados, não são do carro"
      : veredito === "ok" ? "PRONTO · nada na leitura impede a aprovação"
      : veredito === "wait" ? "AINDA NÃO · faltam autotestes do carro"
      : veredito === "fail" ? "REPROVARIA HOJE · há item que reprova"
      : "SEM LEITURA";
    $("smogList").replaceChildren(...itens);
    const ligado = typeof session !== "undefined" && Boolean(session);
    $("smogCheck").disabled = !ligado || busy || Boolean(polling);
    $("smogHint").textContent = ligado ? (polling ? "Pare o painel ao vivo para verificar." : "Toque em Verificar agora para ler o estado atual do carro.")
      : "Conecte o adaptador (aba Painel do carro) para ler o carro de verdade.";
    $("smogTime").textContent = real && dados.time ? "Leitura de " + new Date(dados.time).toLocaleString("pt-BR") : "";
  }

  async function verificar() {
    if (typeof session === "undefined" || !session || busy || polling) return;
    busy = true;
    try { controls(); } catch { /* controles */ }
    $("smogHint").textContent = "Lendo o carro…";
    try {
      const leitura = await session.snapshot();
      current = report("obd", leitura);
      const byte = async (cmd, pid, n) => findPayload(await session.command(cmd).catch(() => ""), 0x41, pid, n);
      const dist = await byte("0131", 0x31, 2), aq = await byte("0130", 0x30, 1);
      const perm = faultCodes(await session.command("0A").catch(() => ""), 0x4A, session.protocol);
      extra = { permanentes: perm, kmDesdeApagar: dist ? dist[0] * 256 + dist[1] : null, aquecimentos: aq ? aq[0] : null };
    } catch (e) {
      try { tell(e.message || "Falha ao ler o carro.", true); } catch { /* aviso */ }
    } finally {
      busy = false;
      try { render(); } catch { /* tela principal */ }
      desenhar();
    }
  }

  $("smogCheck").addEventListener("click", verificar);
  window.__smog = { avaliar };
  setInterval(desenhar, 500);
})();
