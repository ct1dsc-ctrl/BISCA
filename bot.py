"""Adversário virtual: recebe apenas cartas próprias e informação pública."""
from math import comb
import expert

LEVELS = ('learning', 'easy', 'medium', 'hard', 'expert')
LEVEL_NAMES = {'learning': 'Aprendizagem', 'easy': 'Fácil', 'medium': 'Médio', 'hard': 'Difícil', 'expert': 'Especialista'}

def choose(legal, table, trump, hand, seen, exposed, stock_count, opponent_count, level, rng, suits, ranks, points):
    """Não recebe o estado da mesa, a mão rival ou as cartas do monte.
    seen é memória não ordenada de cartas observadas durante as jogadas.
    """
    if not legal:
        raise ValueError('Sem jogada legal.')
    if level in ('easy', 'learning'):
        return rng.choice(legal)
    def split(c):
        s, r = c.split(':')
        return s, ranks.index(r)
    def beats(a, b):
        # a é a segunda carta, b a primeira
        sa, ra = split(a)
        sb, rb = split(b)
        return ra > rb if sa == sb else sa == trump
    def value(c):
        return points[c.split(':')[1]]
    def cost(c):
        s, r = split(c)
        return value(c) + 0.18*r + (5 if s == trump else 0)
    if level == 'medium':
        if table:
            lead = table[0]['card']
            wins = [c for c in legal if beats(c, lead)]
            if wins and (value(lead) >= 2 or min(cost(c) for c in wins) <= 2 or len(legal) == 1):
                return min(wins, key=cost)
        return min(legal, key=cost)
    if level == 'expert':
        choice=expert.choose(legal,table,trump,hand,seen,exposed,stock_count,opponent_count,rng,suits,ranks,points)
        if choice is not None:return choice
        # Observação incompleta: mantém uma jogada legal sem consultar as cartas ocultas.
        level='hard'
    if level != 'hard':
        raise ValueError('Nível inválido.')
    # Inferência probabilística com as cartas ainda desconhecidas, nunca a sua localização real.
    unknown = {f'{s}:{r}' for s in suits for r in ranks} - set(hand) - set(seen)
    if exposed:
        unknown.discard(exposed)  # carta pública ainda no fundo do monte
    if table:
        lead = table[0]['card']
        def response(c):
            if beats(c, lead):
                return value(lead) + value(c) - 0.65*cost(c) + 2
            return -value(c) - 0.65*cost(c)
        return max(legal, key=response)
    def lead_score(c):
        n = len(unknown)
        k = min(n, opponent_count)
        threats = sum(beats(u, c) for u in unknown)
        if not stock_count:
            # Sem monte, o adversário conhece todas as cartas que faltam e tem de assistir.
            matching = [u for u in unknown if split(u)[0] == split(c)[0]]
            candidates = matching or unknown
            safe = float(not any(beats(u, c) for u in candidates))
        else:
            safe = comb(n-threats, k)/comb(n, k) if k <= n-threats else 0.0
        return safe*(value(c)+5) - (1-safe)*value(c) - 0.45*cost(c)
    return max(legal, key=lead_score)
