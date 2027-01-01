# Bisca de Nove — adversário virtual

Jogo privado para duas pessoas ou contra o computador, em português de Portugal. Interface visual e controlos semânticos para leitores de ecrã, anúncios de jogadas e comandos de voz opcionais.

## Experimentar

1. Num computador com Python 3.10 ou superior, extrair o ZIP e entrar na pasta `bisca_project`.
2. Executar `python server.py` (ou `python3 server.py`).
3. Abrir `http://localhost:8000` num navegador. Criar uma mesa e abrir o convite num segundo navegador ou perfil privado. Cada jogador deve utilizar um perfil distinto para manter as sessões separadas.
4. Para jogar à distância, publicar esta aplicação num alojamento que execute Python ou Docker, com HTTPS e uma única instância persistente. O ficheiro Dockerfile está incluído. O serviço deve encaminhar a variável PORT ou a porta 8000. Não basta publicar o HTML num alojamento estático.

A aplicação mantém as mesas em memória: reiniciar o servidor perde as mesas e as partidas. Uma mesa sem atividade durante 24 horas é eliminada. O convite permite que uma segunda pessoa entre na mesa; não divulgar publicamente o convite. O navegador conserva o identificador privado da sessão para recuperar uma ligação temporariamente interrompida. Sair da mesa remove esse identificador.

## Jogar contra o computador

Escolhe Fácil, Médio, Difícil ou Especialista e ativa «Jogar contra o computador». Não é preciso convite. O nível fácil escolhe cartas legais ao acaso; o médio usa uma estratégia de pontos e conservação de trunfos; o difícil estima probabilidades a partir das cartas observadas, mantendo apenas memória não ordenada durante a mão. O Especialista usa simulações Monte Carlo de distribuições hipotéticas, limitadas em tempo, e procura resolver os finais sem monte por minimax a partir das cartas já observadas. Nenhum nível recebe a mão adversária nem as cartas ocultas do monte. O adversário joga automaticamente. Tu decides quando começar a mão seguinte. O motor virtual é local ao servidor e não depende de serviços de IA externos. Os comandos de voz continuam sujeitos ao suporte do navegador.

## Regras definidas

- 40 cartas, nove por jogador, 22 no monte inicial. O trunfo é a carta exposta no fundo do monte e não pode ser trocado.
- Ordem crescente: dois, três, quatro, cinco, seis, dama, valete, rei, sete, ás. Naipes: copas, ouros, espadas, paus. As cartas novas são também inseridas por esta ordem.
- Valores: ás 11, sete 10, rei 4, valete 3, dama 2, restantes zero. Total: 120.
- Enquanto houver monte, escolha livre; depois de esgotado, obrigatório assistir ao naipe se possível, sem obrigação de superar ou cortar. Se não houver carta do naipe, escolha livre.
- O vencedor da vaza recolhe as cartas, tira primeiro do monte e começa a próxima vaza. O primeiro jogador da mão inicial é sorteado; alterna a cada mão seguinte.
- As duas cartas ficam na mesa durante quatro segundos após a segunda jogada; depois, o servidor recolhe-as automaticamente ao processar a próxima atualização, sem confirmação de qualquer jogador e sem histórico consultável das cartas. O navegador atualiza o estado a cada meio segundo. Com o monte esgotado, a mão termina automaticamente se os 120 pontos já tiverem sido recolhidos; as cartas restantes valem zero e não são reveladas. A pontuação das cartas da mão só é revelada no fim; durante a mão está disponível o marcador da partida. Não é possível impedir que alguém memorize, grave ou consulte o histórico do seu próprio leitor de ecrã, caso este o disponibilize.
- Empate 60–60: nenhum ponto de jogo. 61–90: 1; 91–119: 2; 120: 4. Ganha quem atingir pelo menos 5 pontos.

## Acessibilidade e voz

Quando a segunda carta ganha a vaza, a mesa dá um pequeno toque de 150 milissegundos ao aterrar a carta. Cada jogador controla o movimento, o som e a vibração nas suas preferências. Reduzir animações elimina o movimento. O perfil sonoro Essencial mantém o som habitual da carta. Nos dispositivos com vibração, o vencedor continua a distinguir as três pulsações.

No fim de cada jogo, o resultado e a pontuação da partida ficam disponíveis, sem contagem decrescente. O foco passa para **Iniciar novo jogo** e o botão tem o resultado como descrição acessível. Para reler os pontos, volta ao texto anterior ao botão ou escolhe **Ouvir pontuação**.

Basta um dos jogadores ativar **Iniciar novo jogo** para ambos continuarem. Contra o computador, decides quando avançar. Podes também dizer «Iniciar novo jogo» se o reconhecimento de voz estiver disponível e ativo. Durante uma chamada, usa o botão. No fim da partida mantém-se a desforra por acordo dos dois jogadores.

Os botões e cartas têm nomes acessíveis; a região de estado anuncia as jogadas e mudanças de turno. A voz adicional é opcional e independente em cada navegador. O botão «Dar comando de voz» usa o reconhecimento disponibilizado pelo navegador. Exemplos: «jogar o ás de copas», «as minhas cartas», «trunfo», «pontuação», «monte», «vez». Uma jogada por voz precisa de confirmação. O reconhecimento depende do suporte do navegador, das permissões de microfone e pode usar um serviço do próprio navegador. Recomenda-se Chrome com HTTPS; quando indisponível, os botões e o TalkBack permanecem utilizáveis.

## Verificação

`python -m unittest -v test_bisca.py` testa as regras, 100 partidas completas simuladas, alternância de início, distribuição e recolha, privacidade e uma comunicação HTTP entre dois clientes. `node --check app.js` valida a sintaxe do JavaScript.

Ainda faltam testes reais de navegação em TalkBack, reconhecimento de voz no Android e experiência visual em diferentes telemóveis. Esta versão é um protótipo, não um serviço em produção.

## Versão 5.4

Mesa verde com lugares do jogador e adversário, cartas do adversário viradas para baixo (apenas o número público de cartas), movimentos visuais das jogadas e recolha, e efeitos de início, fim de mão e carta cerca de 30% mais fortes. Mantêm-se os controlos de acessibilidade e a opção de reduzir animações. As animações não interferem com o tempo de jogo.

Ao criar uma mesa, entrar por convite ou jogar contra o computador, cada jogador começa com música, perfil sonoro Completo, vibração e animações ligados. O jogo conserva um volume de efeitos superior a zero. Se estava a zero, regressa aos 80%. A redução de movimento do dispositivo continua a aplicar-se. O navegador e o equipamento determinam se o som e a vibração estão disponíveis.

No Menu, cada jogador pode alterar estas opções. As escolhas mantêm-se nos jogos seguintes, na desforra e ao retomar a mesma mesa no mesmo navegador. O idioma, o foco das cartas, os anúncios de voz, a escuta automática e o nível do adversário continuam a ser preferências pessoais entre mesas. O microfone é desligado ao sair e a escuta automática, se escolhida, só pode retomar no jogo ativo, em primeiro plano e no momento elegível, sujeita à permissão do navegador. Apagar os dados do site ou usar um navegador/perfil diferente pode impedir a recuperação das preferências.

## Versão 5.5

Novo nível Especialista com Monte Carlo e procura minimax limitada no fim da mão, sem alterar os três níveis anteriores. A dificuldade fica memorizada como qualquer outra preferência.

### Melhorias adicionais da versão 5.5 (em validação)

- Aviso visual suave quando é a vez do próprio jogador; bips discretos, com reforço a partir dos dez segundos. Os sons param ao deixar de ser a vez, sair ou ocultar a página. Respeita a redução de animações e a preferência de efeitos sonoros.
- Ajustes independentes do volume dos anúncios de voz da aplicação e dos efeitos, guardados no navegador. Não altera o volume do TalkBack nem do sistema.
- Nome e fotografia opcionais na preparação da mesa; a fotografia é reduzida a JPEG de 160×160 no navegador, sem metadados originais, e partilhada com o outro jogador autenticado. Não é necessário perfil público, nem acesso obrigatório à câmara.
- Recuperação da mesa após falha temporária de Internet: pedidos têm timeout, reconexão automática com espera progressiva e confirmação de ligação recuperada. Não repete automaticamente uma jogada cuja resposta se perdeu. A recuperação depende de a mesa continuar no servidor; reiniciar o servidor apaga as mesas em memória.
- Japonês, chinês simplificado, árabe (direita para esquerda), italiano e polaco: interface, cartas e manual. A cobertura dos comandos de voz é parcial e depende da língua disponível no navegador; os botões e TalkBack são a alternativa.
- Chamada de voz ou vídeo opcional numa mesa privada. Cada participante autoriza microfone/câmara e escolhe o modo; o servidor autentica a sinalização temporária de WebRTC, não grava o áudio ou vídeo. O jogador pode desligar a câmara, silenciar o microfone e terminar a chamada sem acabar a partida. Durante a chamada, os comandos de voz do jogo são suspensos para evitar reconhecimento da conversa como jogada.
- Sem serviço TURN pago: a ligação direta WebRTC usa STUN público e poderá falhar em certas redes. Quando ambos aceitam, a versão experimental pode transmitir som e imagem cifrados através do servidor da Bisca. A partida continua mesmo que a chamada falhe.
- Tradução de voz experimental apenas quando o navegador oferece reconhecimento de voz **no dispositivo**, tradução local e síntese de voz para o idioma escolhido. Não existe chave de API, subscrição ou serviço de tradução pago obrigatório. Se um recurso ou idioma não estiver disponível, mantém-se a voz original; não se recorre automaticamente a serviços externos. Esta opção exige validação em equipamento real.

O novo teste HTTP `python -m unittest -v test_online55.py` verifica os perfis e sinais privados, validação, opt-in, retomada e fim da chamada. `node test_browser55.js` é o ensaio opcional com dois navegadores e câmara/microfone simulados, mediante Playwright e Chromium instalados. Não equivale a uma validação Android/TalkBack em duas redes reais.



### Como recuperar som e imagem na experimental (31/12/2026)

Antes do teste, ambos os jogadores devem atualizar a página da experimental. Um escolhe **Iniciar chamada de voz** ou **Iniciar videochamada** e o outro aceita. Pode ser necessário autorizar o microfone e, para vídeo, a câmara. Falem à vez durante alguns segundos.

**Recuperação automática.** Junto aos botões de chamada e na janela de atendimento há uma caixa de autorização, inicialmente marcada nos navegadores compatíveis. Cada jogador pode desmarcá-la antes de ligar ou atender. O jogo recolhe a escolha de cada um ao iniciar ou aceitar essa chamada. As autorizações terminam com a chamada.

Com as duas páginas atualizadas e a autorização de ambos, o jogo anuncia **A ligar a chamada** uma vez. Se a ligação direta não se estabelecer, o jogo pede a mudança de via ao fim de cerca de 3,5 segundos em primeiro plano, ou mais cedo se detetar a falha. A troca de dados com o servidor leva algum tempo adicional. Se a mensagem inicial se perder, o jogo pode recuperá-la sem repetir o anúncio. Com uma página antiga, pode ainda haver uma segunda tentativa direta.

O aviso **A ligação direta falhou. A mudar de via automaticamente…** anuncia a transição. O servidor da Bisca transmite a chamada cifrada sem pedir um segundo toque. **Chamada ligada por outra via** indica que os navegadores já trocaram dados em ambos os sentidos. O jogo mantém o microfone silenciado e a câmara desligada se assim os deixaram.

Para testar o vídeo, falem à vez e movam uma mão de um lado para o outro. Confirmem que cada pessoa vê as mudanças de posição da outra. Nos navegadores compatíveis, o jogo lê as imagens diretamente da câmara já autorizada, mesmo que a pequena pré-visualização local pare. Nos outros, tenta retomar a pré-visualização se ficar em pausa.

O silêncio durante uma conversa não desencadeia esta mudança. Se o navegador bloquear o som, pode ser necessário selecionar **Ativar som da chamada**.

**Recuperação manual.** Se um jogador desmarcar a opção ou se a mudança automática falhar, podem usar os botões após o aviso de falha.

1. Um jogador escolhe **Tentar por outra via**, logo a seguir ao aviso. O jogo confirma o envio do pedido.
2. O outro escolhe **Aceitar por outra via** no prazo de um minuto. Ambos podem terminar a chamada a qualquer momento. Antes da escolha de ambos, o servidor não recebe blocos de som ou imagem.
3. A mensagem **Chamada ligada por outra via** indica que os dois navegadores já trocaram dados pela nova ligação. Confirmem a voz nos dois sentidos e, na videochamada, a imagem. Cada pessoa pode silenciar o microfone e desligar a câmara. Uma chamada só de voz não ativa a câmara.

O botão só aparece se os dois navegadores atualizados indicarem suporte para a alternativa. **Tentar ligar novamente** repete a ligação direta. **Terminar chamada** mantém a mesa aberta.

A alternativa usa o mesmo servidor da mesa por HTTPS. O vídeo tem até 320 píxeis no lado maior e cerca de sete imagens por segundo, podendo apresentar algum atraso e consumir mais dados móveis. A rede pode reduzir a fluidez do som e da imagem. A tradução e as frases no canal de dados requerem ligação direta.

Os navegadores geram chaves temporárias com Web Crypto (ECDH P-256, HKDF e AES-GCM com chaves distintas por sentido). A troca das chaves públicas depende da sinalização autenticada do próprio servidor, sem verificação independente da identidade. O servidor guarda em memória uma fila de até três blocos cifrados por sentido, descarta blocos com 800 milissegundos ou mais e elimina a fila quando a chamada termina. Os blocos ficam fora das cópias da partida e dos registos da aplicação.

**Se a chamada ligar mas faltar a voz**, o botão **Ouvir por outra via** fica junto ao estado da chamada. Só pode transmitir som depois de estabelecida a ligação. A escolha manual mantém-se durante as pausas da conversa enquanto continuam a chegar dados e a reprodução avança. A opção **Testar microfone** verifica apenas o som captado nesse aparelho.

A conversa começa pela via normal. Nos telemóveis compatíveis, se a receção ficar bloqueada ou se no início só houver silêncio, o jogo tenta recuperar o sentido afetado. A segunda via só assume a reprodução quando recebe vários blocos de som seguidos e o relógio de áudio avança. Um ruído isolado não chega. Se a segunda via ficar silenciosa, a reprodução normal volta a ficar disponível. As medições no navegador não permitem confirmar que se ouve o altifalante do telemóvel.

Ao atender, o jogo espera por duas medições consecutivas com som antes de considerar que a via normal funciona. Um breve ruído seguido de silêncio ainda permite a recuperação automática. Uma pausa depois de a conversa estar estabelecida não desencadeia essa recuperação. Se o sistema interromper e retomar a captação do mesmo microfone, o jogo volta a verificar a receção. A opção de silenciar continua sob controlo de cada jogador.

Quando o iPhone inicia a chamada, o jogo pede ao navegador que dê preferência a um canal de áudio a 48 kHz. O dispositivo pode escolher outro formato. Quando o Android atende, o jogo verifica durante cerca de três segundos se há som na faixa recebida, quando o navegador o permite. Se os contadores indicarem atividade e as amostras recebidas só tiverem silêncio, o jogo tenta a via alternativa nos dispositivos compatíveis. A medição é local e não guarda a conversa.

Para recuperar manualmente, mesmo durante uma tentativa automática, quem não ouve escolhe **Ouvir por outra via**. No outro telemóvel, o jogador que já partilha o microfone escolhe **Enviar voz por outra via** dentro de 45 segundos. Se também faltar o som no sentido inverso, invertam esses dois passos. Para terminar só esta alternativa, escolhe **Voltar ao som normal** ou **Parar envio alternativo**. **Silenciar microfone** interrompe os dois envios. **Reiniciar microfone** permite substituir um microfone que deixou de captar.

As opções **Ouvir por outra via** e **Enviar voz por outra via** usam a ligação direta já estabelecida. Quando transmite, a via adicional usa cerca de 1,9 MB por minuto em cada sentido, além dos cabeçalhos e do tráfego normal da chamada. Neste modo direto o som não passa pelo servidor da Bisca.

Para testar a escolha da via com áudio e relógios simulados, executa `node test_audio_routes.js` e `node test_samsung_audio.js`. Com Playwright e o servidor local na porta 8000, executa `node test_auto_audio.js`, `ANDROID_CHROME=1 node test_auto_audio.js` e `node test_backup_audio.js`. Define `CHROME=1` para usar o Google Chrome instalado.

Para testar perdas de mensagens e da ligação direta em dois processos Chromium, executa `node test_call_connection.js`. Para testar a escolha manual nos dois sentidos em dois perfis de Chrome para Android, executa `ANDROID_CHROME=1 TWO_ANDROID=1 MANUAL_ONLY=1 node test_auto_audio.js`. A variável `CHROMIUM` pode indicar o caminho do executável local.

Para bloquear a ligação direta, executa `node test_call_relay.js`. O teste conta os avisos e as tentativas, mede o som, verifica o movimento de um marcador nos dois sentidos e testa a recuperação manual após uma interrupção. Usa `TWO_ANDROID=1 FREEZE_PREVIEW=1 VIDEO_ONLY=1 node test_call_relay.js` para manter a pré-visualização do primeiro aparelho em pausa enquanto a câmara continua ativa. Repete com `MANUAL_ONLY=1` para verificar a recusa de um jogador, com `TWO_ANDROID=1 REVERSE=1 PAUSE_CAMERA=1` para testar a câmara desligada e com `WEBKIT=1 CHROME=1 ANDROID_CHROME=1` se tiveres os dois motores instalados. Os perfis de Android e iPhone usam sinais de teste e não validam o equipamento físico.

Para cruzar dois motores, instala o WebKit do Playwright e usa o Google Chrome instalado. Executa `node test_webkit_chrome.js`, depois repete com `ANDROID_PROFILE=AndroidChrome` e `ANDROID_PROFILE=Samsung`. Os perfis móveis simulam a identificação do navegador. Quando o WebKit inicia a chamada, o teste móvel interrompe a receção normal num sentido, mede a frequência do som recuperado e verifica o regresso à via normal.

No macOS, `python test_safari_chrome.py` usa Selenium, Safari com WebDriver e Chrome, com sinais de áudio e vídeo gerados localmente. Com Xcode e um simulador de iPhone instalados, `SAFARI_IOS=1 python test_safari_chrome.py` aguarda o arranque do simulador antes de iniciar o Safari. A validação em telemóveis com TalkBack, Safari para iPhone e Samsung Internet continua a ser necessária.

### Experimental — revisão da mesa e do som (22/12/2026)

- Mesa em relevo, sombras, mão própria dentro da mesa e cartas adversárias viradas para baixo. Monte e carta exposta de trunfo visíveis até se esgotarem.
- Cartas deslocam-se da mão até à mesa; opção de redução de movimento preservada.
- Sorteio com dados animados, incluindo o lançamento decisivo, e efeito sonoro próprio. Sons originais sintetizados: música inicial mais longa, impacto das cartas, aplausos e vaia no fim de cada mão, macaco e leão em cada vaza.
- Opção de jogar exatamente cinco mãos ou manter a partida até cinco pontos. A primeira mão começa pelo sorteio e o início alterna nas seguintes. No formato fixo vence quem tiver mais pontos de jogo após cinco mãos, ou há empate.
- O TalkBack mantém as cartas focáveis e os anúncios textuais; os efeitos decorativos não adicionam conteúdo à árvore de acessibilidade.
- Tradução local, áudio e vídeo continuam sujeitos à compatibilidade do navegador. Os sons são gerados no navegador, não são gravações acústicas.


### Revisão experimental de fim de mão (22/12/2026)

- Aplausos e apupo prolongados cerca de um segundo; deslocação visual das cartas de 900 ms (respeitando a redução de movimento).
- Vazas recolhidas após quatro segundos; fecho antecipado apenas com monte vazio e os 120 pontos já recolhidos. A pontuação e a privacidade mantêm-se.
