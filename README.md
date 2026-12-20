# Bisca de Nove — adversário virtual

Jogo privado para duas pessoas ou contra o computador, em português de Portugal. Interface visual e controlos semânticos para leitores de ecrã, anúncios de jogadas e comandos de voz opcionais.

## Experimentar

1. Num computador com Python 3.10 ou superior, extrair o ZIP e entrar na pasta `bisca_project`.
2. Executar `python server.py` (ou `python3 server.py`).
3. Abrir `http://localhost:8000` num navegador. Criar uma mesa e abrir o convite num segundo navegador ou perfil privado. Cada jogador deve utilizar um perfil distinto para manter as sessões separadas.
4. Para jogar à distância, publicar esta aplicação num alojamento que execute Python ou Docker, com HTTPS e uma única instância persistente. O ficheiro Dockerfile está incluído. O serviço deve encaminhar a variável PORT ou a porta 8000. Não basta publicar o HTML num alojamento estático.

A aplicação mantém as mesas em memória: reiniciar o servidor perde as mesas e as partidas. Uma mesa sem atividade durante 24 horas é eliminada. O convite permite que uma segunda pessoa entre na mesa; não divulgar publicamente o convite. O navegador conserva o identificador privado da sessão para recuperar uma ligação temporariamente interrompida. Sair da mesa remove esse identificador.

## Jogar contra o computador

Escolhe Fácil, Médio, Difícil ou Especialista e ativa «Jogar contra o computador». Não é preciso convite. O nível fácil escolhe cartas legais ao acaso; o médio usa uma estratégia de pontos e conservação de trunfos; o difícil estima probabilidades a partir das cartas observadas, mantendo apenas memória não ordenada durante a mão. O Especialista usa simulações Monte Carlo de distribuições hipotéticas, limitadas em tempo, e procura resolver os finais sem monte por minimax a partir das cartas já observadas. Nenhum nível recebe a mão adversária nem as cartas ocultas do monte. O adversário joga e aceita a próxima mão automaticamente. O motor virtual é local ao servidor e não depende de serviços de IA externos. Os comandos de voz continuam sujeitos ao suporte do navegador.

## Regras definidas

- 40 cartas, nove por jogador, 22 no monte inicial. O trunfo é a carta exposta no fundo do monte e não pode ser trocado.
- Ordem crescente: dois, três, quatro, cinco, seis, dama, valete, rei, sete, ás. Naipes: copas, ouros, espadas, paus. As cartas novas são também inseridas por esta ordem.
- Valores: ás 11, sete 10, rei 4, valete 3, dama 2, restantes zero. Total: 120.
- Enquanto houver monte, escolha livre; depois de esgotado, obrigatório assistir ao naipe se possível, sem obrigação de superar ou cortar. Se não houver carta do naipe, escolha livre.
- O vencedor da vaza recolhe as cartas, tira primeiro do monte e começa a próxima vaza. O primeiro jogador da mão inicial é sorteado; alterna a cada mão seguinte.
- As duas cartas ficam na mesa durante dois segundos após a segunda jogada; depois, o servidor recolhe-as automaticamente ao processar a próxima atualização, sem confirmação de qualquer jogador e sem histórico consultável das cartas. O navegador atualiza o estado a cada meio segundo. A pontuação das cartas da mão só é revelada no fim; durante a mão está disponível o marcador da partida. Não é possível impedir que alguém memorize, grave ou consulte o histórico do seu próprio leitor de ecrã, caso este o disponibilize.
- Empate 60–60: nenhum ponto de jogo. 61–90: 1; 91–119: 2; 120: 4. Ganha quem atingir pelo menos 5 pontos.

## Acessibilidade e voz

Os botões e cartas têm nomes acessíveis; a região de estado anuncia as jogadas e mudanças de turno. A voz adicional é opcional e independente em cada navegador. O botão «Dar comando de voz» usa o reconhecimento disponibilizado pelo navegador. Exemplos: «jogar o ás de copas», «as minhas cartas», «trunfo», «pontuação», «monte», «vez». Uma jogada por voz precisa de confirmação. O reconhecimento depende do suporte do navegador, das permissões de microfone e pode usar um serviço do próprio navegador. Recomenda-se Chrome com HTTPS; quando indisponível, os botões e o TalkBack permanecem utilizáveis.

## Verificação

`python -m unittest -v test_bisca.py` testa as regras, 100 partidas completas simuladas, alternância de início, distribuição e recolha, privacidade e uma comunicação HTTP entre dois clientes. `node --check app.js` valida a sintaxe do JavaScript.

Ainda faltam testes reais de navegação em TalkBack, reconhecimento de voz no Android e experiência visual em diferentes telemóveis. Esta versão é um protótipo, não um serviço em produção.

## Versão 5.4

Mesa verde com lugares do jogador e adversário, cartas do adversário viradas para baixo (apenas o número público de cartas), movimentos visuais das jogadas e recolha, e efeitos de início, fim de mão e carta cerca de 30% mais fortes. Mantêm-se os controlos de acessibilidade e a opção de reduzir animações. As animações não interferem com o tempo de jogo.

As preferências de idioma, efeitos, vibração, animações, foco automático das cartas, anúncios adicionais, escuta automática optativa e dificuldade do adversário são guardadas localmente no mesmo navegador, independentemente do identificador da mesa. Sair encerra a mesa e elimina o identificador da sessão, sem apagar as preferências. O microfone é desligado ao sair e a escuta automática, se escolhida, só pode retomar no jogo ativo, em primeiro plano e no momento elegível, sujeita à permissão do navegador. Apagar os dados do site ou usar um navegador/perfil diferente pode impedir a recuperação das preferências.

## Versão 5.5

Novo nível Especialista com Monte Carlo e procura minimax limitada no fim da mão, sem alterar os três níveis anteriores. A dificuldade fica memorizada como qualquer outra preferência.
