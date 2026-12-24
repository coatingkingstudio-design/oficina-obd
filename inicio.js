// Tela inicial: estado da conexão em linguagem simples, um botão para conectar e atalhos grandes.
(() => {
  const $ = (id) => document.getElementById(id);
  const ir = (pagina) => document.querySelector('nav [data-page="' + pagina + '"]').click();
  document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => ir(b.dataset.go)));
  const tipo = $("homeTransport"), original = $("transport");
  tipo.addEventListener("change", () => { original.value = tipo.value; original.dispatchEvent(new Event("change")); });
  $("homeConnect").addEventListener("click", () => $("connect").click());
  // Ano-modelo pelo 10º caractere do VIN (regra norte-americana: 7º caractere letra = 2010 em diante).
  function anoDoVin(vin) {
    if (!vin || vin.length !== 17) return null;
    const i = "ABCDEFGHJKLMNPRSTVWXY123456789".indexOf(vin[9]);
    if (i < 0) return null;
    return (/[A-Z]/.test(vin[6]) ? 2010 : 1980) + i;
  }
  const MARCAS = { JN: "Nissan", "1N": "Nissan", "3N": "Nissan", "5N": "Nissan", WB: "BMW", "5U": "BMW", "4U": "BMW", WA: "Audi", WD: "Mercedes-Benz", "4J": "Mercedes-Benz",
    JT: "Toyota", "4T": "Toyota", "5T": "Toyota", "1F": "Ford", "3F": "Ford", "1G": "GM", JH: "Honda", "1H": "Honda", WV: "Volkswagen", "3V": "Volkswagen", WP: "Porsche" };
  let tentouAuto = "", lendoAuto = false, ligadoDesde = 0;
  function par(lista, k, v) { const d = document.createElement("div"); const t = document.createElement("dt"); t.textContent = k; const x = document.createElement("dd"); x.textContent = v; d.append(t, x); lista.append(d); }
  function cartao(ligado) {
    const real = ligado && typeof current !== "undefined" && current?.source === "obd";
    $("homeId").hidden = !real;
    if (!real) { ligadoDesde = 0; return; }
    if (!ligadoDesde) ligadoDesde = Date.now();
    const vin = current.vin, ano = anoDoVin(vin), marca = vin ? MARCAS[vin.slice(0, 2)] : null;
    const lista = $("homeIdList"); lista.replaceChildren();
    par(lista, "VIN", vin || "a ECU não informou");
    par(lista, "Ano-modelo (pelo VIN)", ano ? String(ano) : "—");
    par(lista, "Fabricante (pelo VIN)", marca || "—");
    par(lista, "Perfil no app", document.getElementById("vehicle").selectedOptions[0].textContent);
    par(lista, "Software da ECU (ID de calibração)", (current.calibrations || []).join(", ") || "a ECU não informou");
    par(lista, "Rede do carro", "OBD-II protocolo " + current.protocol + (Number(current.protocol) >= 6 ? " (CAN)" : ""));
    const cods = (current.stored || []).length;
    par(lista, "Códigos de falha", cods ? cods + " armazenado(s): " + current.stored.join(", ") : "nenhum");

    const feito = window.__backup.ler().find((b) => b.original && b.vehicle === current.vehicle && (b.vin || "") === (vin || ""));
    const chave = current.vehicle + "/" + (vin || "");
    const reg = $("homeReg");
    if (feito) {
      reg.dataset.state = "ok";
      $("homeRegText").textContent = "Registro original salvo em " + new Date(feito.time).toLocaleString("pt-BR") + ".";
      $("homeRegGet").hidden = false; $("homeRegGet").onclick = () => downloadJson(window.__backup.nome(feito), feito);
    } else {
      $("homeRegGet").hidden = true;
      reg.dataset.state = "wait";
      $("homeRegText").textContent = lendoAuto ? "Lendo o carro para salvar o registro original… não desligue a ignição."
        : tentouAuto === chave ? "Não consegui salvar sozinho. Use Salvar backup agora, no Painel do carro." : "Registro original pendente: começa sozinho em instantes.";
      if (!lendoAuto && tentouAuto !== chave && !busy && !polling && Date.now() - ligadoDesde > 2000) {
        tentouAuto = chave; lendoAuto = true;
        window.__backup.salvar("auto").finally(() => { lendoAuto = false; });
      }
    }
  }
  function atualizar() {
    if ($("inicio").hidden) return;
    const ligado = typeof session !== "undefined" && Boolean(session);
    const ocupado = typeof busy !== "undefined" && busy;
    if (document.activeElement !== tipo) tipo.value = original.value;
    tipo.disabled = ligado || ocupado;
    $("homeBox").dataset.on = String(ligado);
    $("homeState").textContent = ocupado && !ligado ? "Conectando ao carro…" : ligado ? "Conectado ao carro" : "Carro não conectado";
    const aviso = $("notice");
    $("homeHint").textContent = aviso && !aviso.hidden && aviso.textContent ? aviso.textContent
      : ligado ? "Tudo pronto. Escolha abaixo o que você quer fazer."
      : "Ligue a ignição, deixe o adaptador na tomada OBD e toque em Conectar ao carro.";
    $("homeConnect").textContent = ligado ? "Desconectar" : "Conectar ao carro";
    $("homeConnect").disabled = ocupado;
    cartao(ligado);
    $("homeCar").textContent = document.getElementById("vehicle").selectedOptions[0].textContent;
  }
  setInterval(atualizar, 400);
  atualizar();
})();
