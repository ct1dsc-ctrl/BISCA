"""Observação pública + Monte Carlo para a Bisca. Nenhuma distribuição real entra aqui."""
from functools import lru_cache
from math import comb
from random import Random
from time import monotonic

WORLDS = 48
SEARCH_SECONDS = .22
EXACT_SECONDS = .075
EXACT_NODES = 22000

def bits(mask):
    while mask:
        low = mask & -mask
        yield low.bit_length()-1
        mask ^= low

@lru_cache(maxsize=8)
def model(suits, ranks, values, trump):
    n=len(ranks)
    names=tuple(f'{s}:{r}' for s in suits for r in ranks)
    ids={c:i for i,c in enumerate(names)}
    suit=tuple(i//n for i in range(len(names)))
    value=values*len(suits)
    t=suits.index(trump)
    masks=tuple(sum(1<<i for i in range(len(names)) if suit[i]==s) for s in range(len(suits)))
    costs=tuple(value[i]+.18*(i%n)+(5 if suit[i]==t else 0) for i in range(len(names)))
    beat=tuple(sum(1<<b for b in range(len(names)) if
        (suit[b]==suit[a] and b%n>a%n) or (suit[b]!=suit[a] and suit[b]==t))
        for a in range(len(names)))
    return names,ids,suit,value,costs,masks,beat

@lru_cache(maxsize=20000)
def chance(n,threats,k):
    return comb(n-threats,k)/comb(n,k) if 0<=k<=n-threats else 0.0

def mask_of(cards):
    return sum(1<<c for c in cards)

def choices(mask, lead, stock, m):
    if lead is not None and not stock:
        matching=mask&m[5][m[2][lead]]
        if matching:return matching
    return mask

def policy(own, other_count, remaining, lead, stock, exposed, m, jitter=None):
    _,_,suit,value,cost,masks,beat=m
    allowed=choices(own,lead,stock,m)
    if allowed.bit_count()==1:return allowed.bit_length()-1
    if lead is not None:
        def score(c):
            win=bool(beat[lead]&(1<<c))
            return (value[lead]+value[c]-.65*cost[c]+2 if win else -value[c]-.65*cost[c])+(jitter.random()*.6 if jitter else 0)
    else:
        unknown=remaining&~own
        if stock and exposed is not None: unknown &= ~(1<<exposed)
        n=unknown.bit_count()
        k=min(n,other_count)
        def score(c):
            if stock:
                threats=(unknown&beat[c]).bit_count()
                safe=chance(n,threats,k)
            else:
                matching=unknown&masks[suit[c]]
                safe=float(not (beat[c]&(matching or unknown)))
            return safe*(value[c]+5)-(1-safe)*value[c]-.45*cost[c]+(jitter.random()*.9 if jitter else 0)
    return max(bits(allowed),key=score)

def rollout(action, own, other, stock, lead, exposed, m, seed=None):
    # The hidden world below is hypothetical, sampled exclusively from unseen cards.
    # Both rollout players choose from their own hand and observable information.
    hands=[own,other]; stack=list(stock); turn=0
    rem=own|other|mask_of(stack)
    value=m[3]; beat=m[6]
    points=0
    jitter=Random(seed) if seed is not None else None
    c=action
    while True:
        hands[turn]^=1<<c
        rem^=1<<c
        if lead is None:
            lead=c; turn=1-turn
        else:
            winner=turn if beat[lead]&(1<<c) else 1-turn
            points+=(value[lead]+value[c])*(1 if winner==0 else -1)
            if stack:
                hands[winner]|=1<<stack.pop()
                hands[1-winner]|=1<<stack.pop()
            if not (hands[0]|hands[1]):return points
            lead=None;turn=winner
        c=policy(hands[turn],hands[1-turn].bit_count(),rem,lead,len(stack),exposed,m,jitter)

class SearchLimit(Exception):pass

def exact_endgame(allowed,own,other,lead,m,deadline):
    # After the stock is exhausted, a player who remembers all played cards
    # can infer the opponent's remaining hand. This is inference, not access.
    value=m[3];beat=m[6];nodes=0
    @lru_cache(maxsize=EXACT_NODES)
    def solve(a,b,turn,pending):
        nonlocal nodes
        nodes+=1
        if nodes>EXACT_NODES or (nodes%128==0 and monotonic()>deadline):raise SearchLimit
        hand=a if turn==0 else b
        if not hand:return 0
        scores=[]
        for c in bits(choices(hand,pending,0,m)):
            na,nb=(a^(1<<c),b) if turn==0 else (a,b^(1<<c))
            if pending is None:
                score=solve(na,nb,1-turn,c)
            else:
                w=turn if beat[pending]&(1<<c) else 1-turn
                score=(value[pending]+value[c])*(1 if w==0 else -1)+solve(na,nb,w,None)
            scores.append(score)
        return (max if turn==0 else min)(scores)
    def root(c):
        a=own^(1<<c)
        if lead is None:return solve(a,other,1,c)
        w=0 if beat[lead]&(1<<c) else 1
        return (value[lead]+value[c])*(1 if w==0 else -1)+solve(a,other,w,None)
    return max(allowed,key=root)

def choose(legal,table,trump,hand,seen,exposed,stock_count,opponent_count,rng,suits,ranks,points):
    """Return a legal move, or None if observations are inconsistent."""
    if len(legal)==1:return legal[0]
    start=monotonic()
    m=model(tuple(suits),tuple(ranks),tuple(points[r] for r in ranks),trump)
    names,ids,*_=m
    allowed=tuple(ids[c] for c in legal)
    own=mask_of(ids[c] for c in hand)
    lead=ids[table[0]['card']] if table else None
    exposed_id=ids[exposed] if stock_count and exposed else None
    unknown=set(range(len(names)))-{ids[c] for c in seen}-set(bits(own))
    if lead is not None:unknown.discard(lead)
    if exposed_id is not None:unknown.discard(exposed_id)
    if len(unknown)!=opponent_count+stock_count-int(exposed_id is not None) or stock_count%2:
        return None
    if not stock_count:
        try:return names[exact_endgame(allowed,own,mask_of(unknown),lead,m,start+EXACT_SECONDS)]
        except SearchLimit:pass
    totals=[0]*len(allowed)
    # A separate seeded PRNG generates hypothetical worlds, not the actual deck.
    sample_rng=Random(rng.getrandbits(64)); pool=sorted(unknown)
    deadline=start+SEARCH_SECONDS
    for i in range(WORLDS):
        cards=pool[:];sample_rng.shuffle(cards)
        other=mask_of(cards[:opponent_count])
        stack=cards[opponent_count:]
        if exposed_id is not None:stack.insert(0,exposed_id)
        # Shared sampled worlds for every candidate (common random numbers).
        # In a known endgame where exact search hit its cap, vary rollout policies.
        seed=sample_rng.getrandbits(32) if not stock_count else None
        for j,c in enumerate(allowed):
            totals[j]+=rollout(c,own,other,stack,lead,exposed_id,m,seed)
        if i>=1 and monotonic()>=deadline:break
    return names[allowed[max(range(len(allowed)),key=totals.__getitem__)]]
