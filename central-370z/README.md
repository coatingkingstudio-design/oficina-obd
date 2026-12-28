# Central do 370Z — CarPlay e launcher

Projeto para a central Android **TL-QF8581 (4 GB + 64 GB, etiqueta `CP/Rotation`)** instalada no Nissan 370Z Sport 2017 manual, com amplificador Pioneer GM-A6704 e subwoofer Kicker.

Objetivo: CarPlay confiável para uso diário e um launcher próprio com a cara do 370Z.

**Estado: Fase 1 (descoberta).** Nada foi instalado nem alterado na central.

---

## O que já se sabe da central

Lido na tela *About vehicle* (fotos de 28/12/2026):

| Item | Valor | Observação |
|---|---|---|
| Modelo informado | K706 | A etiqueta física diz TL-QF8581 |
| Processador | Unisoc SC9863A | Deduzido da versão de baseband (`sc9863A_modem`) |
| Wi-Fi e Bluetooth | Chip Unisoc UWE5623 | Deduzido da baseband (`uwe5623_marlin3E`); bandas a confirmar no relatório |
| RAM | 4 GB | |
| Android informado | 15 | A confirmar pelo nível de API no relatório; a baseband é de 2022 |
| Firmware | QF005.20260514.161851 | |
| Wi-Fi | Funciona | Estava conectada a uma rede |
| Modem celular | Presente, sem chip | Dois slots de SIM |
| Tensão da bateria | A central mede | Aparece na barra de status de fábrica |

Ainda falta: existência e ativação do app de CarPlay, nível de API real, resolução, portas USB.

---

## Regras de segurança do projeto

- Sem root, sem burlar ativação, sem mexer no firmware, sem instalar pacote de sistema.
- O launcher de fábrica nunca é substituído sem aprovação explícita. O nosso app entra como app comum e pode ser removido como qualquer outro.
- Nenhuma tela simulada será chamada de Apple CarPlay.
- Nenhum dado do carro é inventado: só aparece o que a central ou o OBD informarem de verdade.
- Nada toca em ar-condicionado, câmera de ré, MCU ou CAN.

---

## Fase 1 — Diagnóstico da central

Os scripts em [`diagnostico/`](diagnostico/) leem a central pelo ADB e geram um relatório em texto. São **somente leitura**.

| Arquivo | Para quê |
|---|---|
| `diagnostico.bat` | Rodar no Windows |
| `diagnostico.sh` | Rodar no Mac ou Linux |
| `coleta.sh` | A coleta em si (roda dentro da central; os dois acima cuidam disso) |

### O que o relatório traz

1. Versão do Android e nível de API
2. Processador, arquitetura, memória e armazenamento
3. Resolução e DPI da tela
4. USB: modo host, dispositivos conectados
5. Bluetooth: perfis e stack
6. Wi-Fi: bandas (5 GHz) e Wi-Fi Direct
7. Apps e serviços de CarPlay já presentes (ZLink, TLink, AutoKit, SpeedPlay, CarLetter e parecidos), bibliotecas de sistema e indícios do chip de autenticação da Apple
8. Áudio: saídas, fluxos e mixagem
9. Launcher atual, apps que iniciam com a central, lista de apps
10. Identificação de MCU, CAN e câmera de ré (só leitura de nomes)

Endereços MAC e números de série saem mascarados. O estado da licença do CarPlay fica na área privada do app e **não pode ser lido sem root**; isso se confere na tela (passo 5 abaixo).

### Como rodar

1. **Computador:** baixe o *Android SDK Platform-Tools* (site oficial do Android) e extraia. Copie os três arquivos de `diagnostico/` para dentro da pasta extraída.
2. **Central:** em Configurações, ative as *Opções do desenvolvedor* e a *Depuração USB*. Em centrais deste tipo o caminho varia e às vezes pede uma senha de fábrica; a senha desta unidade não é conhecida aqui.
3. **Conexão**, uma das duas:
   - **Cabo USB** entre o computador e a porta USB da central (cabo USB-A macho/macho, ou a porta que o manual indicar).
   - **Wi-Fi:** central e computador na mesma rede, com a depuração por rede ativa. Anote o IP da central (Configurações › Wi-Fi).
4. **Rode:**
   - Windows: dois cliques em `diagnostico.bat` (por Wi-Fi: `diagnostico.bat 192.168.0.50`, com o IP da central).
   - Mac/Linux: `./diagnostico.sh` ou `./diagnostico.sh 192.168.0.50`.
   - Aceite o aviso de depuração que aparece na tela da central.
5. **Na própria central**, confira à mão e anote:
   - Existe um ícone de CarPlay, ZLink, TLink, "Phone Link" ou parecido? Ao abrir, pede código de ativação ou já espera o iPhone?
   - Quantas portas USB há e alguma é marcada como CarPlay/"phone link"?
6. Envie o arquivo `relatorio-central-AAAAMMDD-HHMM.txt` e as respostas do passo 5.

O script copia um arquivo temporário para `/data/local/tmp`, roda e apaga em seguida. Não fica nada instalado.

---

## O que é possível — análise antes do relatório

### CarPlay de verdade não se cria com um app

O CarPlay genuíno depende de um receptor autenticado pela Apple: um chip de autenticação na placa e um software licenciado que conversa com ele. Nas centrais Android de reposição isso vem de fábrica em apps como ZLink ou TLink, com ativação atrelada ao hardware da unidade. Instalar um APK desses numa central sem o suporte não habilita o CarPlay.

Consequência direta: **o nosso app não implementa o CarPlay**. Ele integra com o que a central já tem.

### Os caminhos, na ordem de prioridade

| # | Caminho | Depende de | O que nós desenvolvemos |
|---|---|---|---|
| 1 | CarPlay licenciado que já vem na central | O relatório achar o app e ele estar ativado | Botão dedicado no launcher, abertura automática ao ligar, indicadores de conexão |
| 2 | Receptor licenciado compatível | A central ter o chip de autenticação mas faltar o app | Mesma integração do caminho 1, depois de instalar o app do fabricante |
| 3 | Adaptador USB externo de CarPlay | A central não ter suporte nativo. É compra de hardware: só com aprovação | Integração com o app do adaptador |
| 4 | Launcher próprio, sem CarPlay | Nenhum dos anteriores | Launcher identificado claramente como alternativa, não como CarPlay |

O `CP` na etiqueta `TL-QF8581/4+64G/CP/Rotation` **pode** indicar CarPlay de fábrica, mas isso não está confirmado. Não há documentação pública deste modelo exato; o relatório decide.

### Requisito por requisito

| Requisito | Quem entrega | Situação |
|---|---|---|
| CarPlay sem fio | App licenciado da central | Precisa de Bluetooth e Wi-Fi na central; a confirmar no relatório |
| CarPlay com fio | App licenciado da central | Precisa da porta USB de dados correta; a confirmar |
| Reconexão automática do iPhone | App licenciado + iPhone | Costuma ser nativo; o launcher pode reabrir o app se cair |
| Abrir sozinho ao ligar o carro | Nosso launcher | Viável; o método depende da versão do Android |
| Apple Maps, Google Maps, Waze, Spotify, Apple Music, Siri, chamadas | CarPlay (rodam no iPhone) | Automático quando o CarPlay funciona |
| Som pelas saídas RCA | Central | O áudio do CarPlay sai pela mesma saída de mídia que alimenta o Pioneer; nada a desenvolver |
| Mixagem da voz de navegação | App licenciado + áudio da central | A confirmar no relatório e em teste |
| Gerenciar Bluetooth e Wi-Fi | Nosso launcher | Status e atalhos para as telas do sistema; ligar/desligar direto é limitado pelo Android para apps comuns |
| Modo dia e noite | Nosso launcher | Viável |
| Recuperar a conexão sem reiniciar | Nosso launcher | Viável reabrir o app; reiniciar serviços de sistema não é possível sem root |
| Tensão da bateria | Central (MCU) ou OBD | O launcher de fábrica mostra a tensão, então a central mede. Ler esse valor de outro app depende de uma interface do fabricante que ainda não conhecemos. Sem leitura verificada, não aparece |
| Painel OBD2 | App Oficina OBD (este repositório) | Já existe como app web; integração fica para depois |

### Limites que valem para qualquer caminho

- Um app comum não lê a licença nem o estado interno do app de CarPlay.
- O app de CarPlay controla a própria tela: o launcher abre e monitora, não desenha por cima.
- Tudo o que estiver marcado "a confirmar" só vira promessa depois do relatório.

---

## Próximas fases (depois do relatório)

- **Fase 2:** escolher o caminho de CarPlay com base no relatório e testar com o iPhone.
- **Fase 3 e 4:** launcher em Kotlin, escuro (preto e grafite com vermelho), alvos de toque grandes, paisagem, botão de CarPlay, atalhos de navegação, música, telefone, Bluetooth e ajustes. A escolha entre Jetpack Compose e views nativas sai da versão do Android e do WebView informados no relatório.
- **Fase 5:** APK, instruções de instalação por USB/ADB, guia de problemas de conexão, desinstalação e recuperação.
