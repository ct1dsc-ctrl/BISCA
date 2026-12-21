"""Adversário virtual: recebe apenas cartas próprias e informação pública."""
from math import comb

LEVELS = ('easy', 'medium', 'hard', 'expert')
LEVEL_NAMES = {'easy': 'Fácil', 'medium': 'Médio', 'hard': 'Difícil', 'expert': 'Especialista'}

def choose(legal, table, trump, hand, seen, exposed, stock_count, opponent_count, level, rng, suits, ranks, points):
    """Não recebe o estado da mesa, a mão rival ou as cartas do monte.
    seen é memória não ordenada de cartas observadas durante as jogadas.
    """
    if not legal:
        raise ValueError('Sem jogada legal.')
    if level == 'easy':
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
        return expert(legal, table, trump, hand, seen, exposed, stock_count,
                      opponent_count, rng, suits, ranks, points)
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


def expert(legal, table, trump, hand, seen, exposed, stock_count, opponent_count,
           rng, suits, ranks, points):
    """Sample possible deals using only observations; solve short public endgames."""
    from functools import lru_cache
    if len(legal) == 1:
        return legal[0]
    deck = tuple(f'{s}:{r}' for s in suits for r in ranks)
    rank = {c: ranks.index(c.split(':')[1]) for c in deck}
    suit = {c: c.split(':')[0] for c in deck}
    value = {c: points[c.split(':')[1]] for c in deck}
    cost = {c: value[c] + .23*rank[c] + (6 if suit[c] == trump else 0) for c in deck}
    unknown = sorted(set(deck) - set(hand) - set(seen))
    if stock_count and exposed in unknown:
        unknown.remove(exposed)
    lead = table[0]['card'] if table else None
    if lead in unknown:
        unknown.remove(lead)
    if len(unknown) != opponent_count + stock_count - bool(stock_count and exposed):
        # A missing observation should not prevent a legal move.
        return choose(legal, table, trump, hand, seen, exposed, stock_count,
                      opponent_count, 'hard', rng, suits, ranks, points)

    def beats(c, a):
        return rank[c] > rank[a] if suit[c] == suit[a] else suit[c] == trump

    def options(h, a, remaining):
        if a and not remaining:
            return tuple(c for c in h if suit[c] == suit[a]) or h
        return h

    def remove(h, c):
        return tuple(x for x in h if x != c)

    @lru_cache(maxsize=24000)
    def solve(h0, h1, turn, a):
        if not h0 and not h1:
            return 0
        scores = []
        for c in options((h0,h1)[turn], a, 0):
            x,y = (remove(h0,c),h1) if turn == 0 else (h0,remove(h1,c))
            if a is None:
                scores.append(solve(x,y,1-turn,c))
            else:
                w = turn if beats(c,a) else 1-turn
                scores.append((1 if w==0 else -1)*(value[c]+value[a])+solve(x,y,w,None))
        return (max if turn == 0 else min)(scores)

    def policy(h, a, remaining, other, observed):
        choices = options(h,a,remaining)
        if a:
            wins = [c for c in choices if beats(c,a)]
            if wins:
                best = min(wins,key=cost.get)
                if value[a] >= 2 or cost[best] <= 3 or not remaining:
                    return best
            return min(choices,key=cost.get)
        # When dealing is complete, the unseen opponent cards are inferable.
        if not remaining:
            def lead_value(c):
                replies=options(other,c,0)
                risk=any(beats(x,c) for x in replies)
                return (value[c]+3 if not risk else -value[c])-0.3*cost[c]
            return max(choices,key=lead_value)
        # Prefer valuable cards when no higher known card of that suit remains.
        def lead_value(c):
            threats=sum(1 for x in deck if x not in observed and x not in h
                        and suit[x]==suit[c] and rank[x]>rank[c])
            return (value[c]+3)/(1+threats) - .45*cost[c]
        return max(choices,key=lead_value)

    def rollout(c, rival, stock):
        hs=[tuple(hand),tuple(rival)]
        remaining=list(stock)
        observed=set(seen)
        a=lead; turn=0; score=0
        while hs[0] or hs[1]:
            if c is None:
                if not remaining and max(map(len,hs))<=4:
                    return score+solve(*[tuple(sorted(h)) for h in hs],turn,a)
                c=policy(hs[turn],a,len(remaining),hs[1-turn],observed)
            hs[turn]=remove(hs[turn],c)
            observed.add(c)
            if a is None:
                a=c;turn=1-turn
            else:
                w=turn if beats(c,a) else 1-turn
                score+=(1 if w==0 else -1)*(value[c]+value[a])
                if remaining:
                    for p in (w,1-w):
                        hs[p]+= (remaining.pop(),)
                a=None;turn=w
            c=None
        return score

    # Common sampled deals reduce noise across moves; nobody's real cards enter the bot.
    totals={c:0 for c in legal}
    samples=21 if stock_count else 1
    for _ in range(samples):
        draw=list(unknown);rng.shuffle(draw)
        rival=draw[:opponent_count]
        stock=([exposed] if stock_count and exposed else [])+draw[opponent_count:]
        for c in legal:
            totals[c]+=rollout(c,rival,stock)
    return max(legal,key=lambda c:(totals[c],-cost[c]))
