// Guia de reset do aviso de manutenção/óleo pelo painel do próprio carro. O app não envia comando nenhum:
// esses resets são proprietários de cada marca, então aqui fica só o passo a passo manual.
(() => {
  const GUIAS = {
    z: {
      titulo: "Nissan 370Z (Z34): aviso de manutenção",
      nota: "Procedimento resumido do manual do proprietário. Os nomes do menu podem variar um pouco conforme o ano; se não bater, confira a seção do computador de bordo no manual.",
      passos: [
        "Ignição ligada, carro parado.",
        "Use os botões ao lado do painel de instrumentos (setas e o botão de confirmar) para abrir o menu do visor à esquerda do conta-giros.",
        "Entre em SETTING (ajustes) e depois em MAINTENANCE (manutenção).",
        "Escolha o item do aviso: óleo/serviço, pneus ou outro.",
        "Selecione RESET para zerar a contagem, ou ajuste a distância do próximo aviso.",
        "Volte ao visor normal e confira se o aviso sumiu."
      ]
    },
    bmw: {
      titulo: "BMW Série 3 E90: reset do serviço de óleo (CBS)",
      nota: "As fontes concordam na sequência, mas os tempos mudam um pouco conforme o ano. Se o menu avançar rápido demais, recomece com toques mais curtos.",
      passos: [
        "Portas fechadas. Insira a chave e aperte START sem pisar no freio nem na embreagem (ignição ligada, motor desligado).",
        "Espere o lembrete de serviço sumir do painel.",
        "Segure o botão do hodômetro parcial (canto inferior esquerdo do painel) por uns 10 segundos, até aparecer o primeiro item de serviço.",
        "Dê toques curtos no mesmo botão (ou use o botão BC na alavanca de seta) até aparecer o ícone da almotolia de óleo.",
        "Segure o botão até aparecer RESET?. Solte e segure de novo até o reset concluir.",
        "Desligue a ignição e ligue de novo para conferir a nova contagem."
      ]
    }
  };
  const $ = (id) => document.getElementById(id);
  function desenhar() {
    const g = GUIAS[document.getElementById("vehicle").value];
    $("manutTitle").textContent = g ? g.titulo : "Perfil genérico";
    $("manutNote").textContent = g ? g.nota : "O reset de manutenção muda de marca para marca. Escolha o 370Z ou o BMW no topo para ver o passo a passo, ou consulte o manual do veículo.";
    $("manutSteps").replaceChildren(...(g ? g.passos : []).map((p) => { const li = document.createElement("li"); li.textContent = p; return li; }));
  }
  document.getElementById("vehicle").addEventListener("change", desenhar);
  desenhar();
})();
