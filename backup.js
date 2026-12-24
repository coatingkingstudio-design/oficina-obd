// Backup do carro em um toque: leitura completa (parâmetros, códigos, prontidão, quadro congelado,
// VIN e calibração informados pela ECU), baixada como arquivo e guardada neste aparelho.
// É um registro de diagnóstico. Não é cópia do mapa/firmware da ECU.
(() => {
  const $ = (id) => document.getElementById(id);
  const CHAVE = "oficina-obd/backups-v1";
  const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) || []; } catch { return []; } };
  const nome = (b) => "backup-" + (b.original ? "ORIGINAL-" : "") + b.vehicle + "-" + b.time.slice(0, 19).replaceAll(":", "-") + ".json";

  function lista() {
    const itens = ler();
    $("backupCount").textContent = itens.length ? itens.length + " backup(s) guardado(s) neste aparelho" : "Nenhum backup guardado ainda.";
    $("backupList").replaceChildren(...itens.map((b, i) => {
      const li = document.createElement("li");
      const txt = document.createElement("span");
      const cods = (b.stored || []).length;
      txt.textContent = (b.original ? "ORIGINAL · " : "") + new Date(b.time).toLocaleString("pt-BR") + " · " + (b.vehicle === "z" ? "370Z" : b.vehicle === "bmw" ? "BMW" : b.vehicle) +
        " · " + (cods ? cods + " código(s)" : "sem códigos");
      const baixar = document.createElement("button"); baixar.textContent = "Baixar";
      baixar.addEventListener("click", () => downloadJson(nome(b), b));
      const apagar = document.createElement("button"); apagar.textContent = "Apagar";
      apagar.addEventListener("click", () => {
        if (!confirm(b.original ? "Este é o registro ORIGINAL do carro. Apagar mesmo assim? Confira antes se o arquivo está salvo em outro lugar."
          : "Apagar este backup do aparelho? O arquivo já baixado continua na pasta Downloads.")) return;
        const novo = ler(); novo.splice(i, 1); localStorage.setItem(CHAVE, JSON.stringify(novo)); lista();
      });
      li.append(txt, baixar, apagar);
      return li;
    }));
  }

  async function salvar(opcao) {
    const automatico = opcao === "auto";   // sem download: só guarda no aparelho
    const aviso = $("backupStatus");
    if (typeof session === "undefined" || !session) { aviso.textContent = "Conecte o adaptador primeiro."; return; }
    if (busy) { aviso.textContent = "Aguarde a operação em andamento."; return; }
    if (polling) {                       // para o painel ao vivo e espera o adaptador ficar livre
      polling.stop = true;
      for (let i = 0; i < 60 && polling; i++) await new Promise((r) => setTimeout(r, 50));
      if (polling) { aviso.textContent = "Pare o painel ao vivo e tente de novo."; return; }
    }
    busy = true;
    $("backupSave").disabled = true;
    aviso.textContent = "Lendo o carro… leva alguns segundos. Mantenha a ignição ligada.";
    try {
      const leitura = await session.snapshot();
      const quadro = await session.freezeFrame().catch(() => null);
      const byte = async (cmd, pid, n) => findPayload(await session.command(cmd).catch(() => ""), 0x41, pid, n);
      const dist = await byte("0131", 0x31, 2), aq = await byte("0130", 0x30, 1);
      const perm = faultCodes(await session.command("0A").catch(() => ""), 0x4A, session.protocol);
      current = report("obd", { ...leitura, freezeFrame: quadro });
      const b = { ...current, type: "oficina-obd-backup", permanent: perm,
        sinceClear: { km: dist ? dist[0] * 256 + dist[1] : null, warmups: aq ? aq[0] : null } };
      const antes = ler();
      // O primeiro backup de cada carro vira o registro ORIGINAL e nunca é descartado pela fila.
      b.original = !antes.some((x) => x.original && x.vehicle === b.vehicle && (x.vin || "") === (b.vin || ""));
      const todos = [b, ...antes];
      const manter = [...todos.filter((x) => x.original), ...todos.filter((x) => !x.original).slice(0, 20)]
        .sort((x, y) => y.time.localeCompare(x.time));
      let guardado = true;
      try { localStorage.setItem(CHAVE, JSON.stringify(manter)); } catch { guardado = false; }
      if (!automatico) downloadJson(nome(b), b);
      else if (!guardado) throw new Error("sem espaço na memória do aparelho.");
      aviso.textContent = "Backup salvo: " + nome(b) + " (pasta Downloads)" + (guardado ? " e guardado neste aparelho." : ". Não coube na memória do aparelho; o arquivo baixado é a cópia.");
    } catch (e) {
      aviso.textContent = "Não deu para ler o carro: " + (e.message || "falha de comunicação") + " Nada foi salvo.";
    } finally {
      busy = false;
      $("backupSave").disabled = false;
      try { render(); } catch { /* tela principal */ }
      lista();
    }
  }

  $("backupSave").addEventListener("click", () => salvar());
  window.__backup = { salvar, ler, nome };
  lista();
})();
