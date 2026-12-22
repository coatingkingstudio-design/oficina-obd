// Modo central: layout para tela de multimídia do carro, instalação e tela sempre ligada.
(() => {
  const CHAVE = "oficina-obd/modo-central";
  const botao = document.getElementById("centralToggle");
  let trava = null;

  async function manterTela(ligar) {
    if (!("wakeLock" in navigator)) return;
    try {
      if (ligar && !trava) {
        trava = await navigator.wakeLock.request("screen");
        trava.addEventListener("release", () => { trava = null; });
      } else if (!ligar && trava) {
        await trava.release();
      }
    } catch { /* o navegador pode negar; o app segue funcionando */ }
  }

  function aplicar(ligado) {
    document.body.classList.toggle("central", ligado);
    botao.setAttribute("aria-pressed", String(ligado));
    botao.textContent = ligado ? "Sair do modo central" : "Modo central";
    manterTela(ligado);
  }

  botao.addEventListener("click", () => {
    const ligado = !document.body.classList.contains("central");
    try { localStorage.setItem(CHAVE, ligado ? "1" : "0"); } catch { /* sem armazenamento */ }
    aplicar(ligado);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && document.body.classList.contains("central")) manterTela(true);
  });

  let salvo = null;
  try { salvo = localStorage.getItem(CHAVE); } catch { /* sem armazenamento */ }
  const instalado = matchMedia("(display-mode: standalone)").matches;
  aplicar(salvo === "1" || (salvo === null && instalado));

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
