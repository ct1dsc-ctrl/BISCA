"""Bisca de Nove — servidor autónomo Python 3 (sem dependências)."""
import base64, hashlib, hmac, json, os, re, secrets, threading, time
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
import bot
import recovery
import copy

SUITS = ['copas','ouros','espadas','paus']
RANKS = ['2','3','4','5','6','D','V','R','7','A']
POINTS = dict(zip(RANKS,[0,0,0,0,0,2,3,4,10,11]))
TRICK_DELAY = 4.0
ROOMS = {}
LOCK = threading.RLock()
ROOT = Path(__file__).resolve().parent
LANGUAGES={'pt-PT','en','es','fr','de','ja','zh-CN','ar','it','pl'}
PHOTO_LIMIT=40000
def profile(data):
    if data is None: data={}
    if not isinstance(data,dict): raise ValueError('Perfil inválido.')
    name=data.get('name','')
    photo=data.get('photo','')
    lang=data.get('lang','pt-PT')
    if not isinstance(name,str) or len(name)>40 or lang not in LANGUAGES: raise ValueError('Perfil inválido.')
    if not isinstance(photo,str) or len(photo)>PHOTO_LIMIT: raise ValueError('Fotografia inválida ou demasiado grande.')
    if photo:
        try:
            if not photo.startswith('data:image/jpeg;base64,'): raise ValueError()
            raw=base64.b64decode(photo.split(',',1)[1],validate=True)
            if not raw.startswith(b'\xff\xd8') or not raw.endswith(b'\xff\xd9'): raise ValueError()
        except (ValueError,TypeError): raise ValueError('Fotografia inválida.')
    return {'name':''.join(c for c in name.strip() if c.isprintable()),'photo':photo,'lang':lang}

def auto_allowed(call):
    modes=call['mode']
    return bool(all(modes) and modes[0]==modes[1] and call.get('attempt',0)<=1
                and all(call.get('relay_consent',[False,False])))

def relay_offer(call,seat,data,now):
    # A poll can withdraw the initial choice, never grant it. Manual offers
    # still work with clients that did not opt in at call_join.
    # Only public keys are exchanged, never audio, video or private keys.
    capable=call.setdefault('relay_capable',[False,False])
    capable[seat]=data.get('relay_capable') is True
    relay=call.get('relay')
    if data.get('cancel_auto') is True and call.pop('switch_relay',False):
        call['relay_consent'][seat]=False
        call.pop('relay',None)
        return
    if relay and (data.get('cancel_relay')==relay['id'] or (not all(relay['keys']) and now-relay['created']>60)):
        call.pop('relay')
        relay=None
    # Older pages expect a new signaling generation before switching. Both
    # pages must support switching on the initial attempt and both must opt in.
    if (data.get('request_auto') is True and
        (call.get('attempt')==1 or all(call.get('first_relay',[False,False]))) and
        not relay and all(capable) and auto_allowed(call)):
        call['switch_relay']=True
    key=data.get('relay_key')
    if not key or not all(capable): return
    if (data.get('auto_key') is True)!=bool(call.get('switch_relay')): return
    if not isinstance(key,str) or len(key)!=88:
        raise ValueError('Chave da chamada inválida.')
    raw=base64.b64decode(key,validate=True)
    if len(raw)!=65 or raw[0]!=4: raise ValueError('Chave da chamada inválida.')
    if not relay:
        relay=call['relay']=dict(id=secrets.token_urlsafe(16),created=now,keys=[None,None],
                                 seq=[0,0],sent=[0,0],queue=[[],[]])
    if relay['keys'][seat] not in (None,key) or key==relay['keys'][1-seat]:
        raise ValueError('A ligação da chamada mudou.')
    relay['keys'][seat]=key

def relay_exchange(call,seat,data,now):
    # Only the two authenticated seats of a live call can exchange ciphertext.
    # No disk, game snapshots, logs, or queue of past conversations.
    relay=call.get('relay')
    if (not relay or not all(call['mode']) or not all(relay['keys']) or
        data.get('epoch')!=call['epoch'] or data.get('link')!=relay['id'] or
        now-min(call['last'])>10):
        raise ValueError('Ligação da chamada indisponível.')
    seq=data.get('seq')
    packet=data.get('packet')
    if (type(seq) is not int or not 1<=seq<=0xffffffff or not isinstance(packet,str) or
        not 32<=len(packet)<=32768 or not 24<=len(base64.b64decode(packet,validate=True))<=24576):
        raise ValueError('Bloco da chamada inválido.')
    # At most three current blocks per seat. If the network stalls, favor
    # fresh media over a growing delay. Never echo a sender's own packets.
    if seq>relay['seq'][seat] and now-relay['sent'][seat]>=.055:
        relay['seq'][seat]=seq
        relay['sent'][seat]=now
        q=relay['queue'][1-seat]
        q.append((now,seq,packet))
        del q[:-3]
    inbound=relay['queue'][seat]
    relay['queue'][seat]=[]
    return {'call':{'packets':[[s,p] for t,s,p in inbound if now-t<.8]}}

def expire_relay(call,now):
    relay=call.get('relay')
    if not relay: return
    if now-min(call['last'])>10 or (not all(relay['keys']) and now-relay['created']>60):
        call.pop('relay')
        return
    for queue in relay['queue']:
        while queue and now-queue[0][0]>=.8: queue.pop(0)

def call_signal(room,seat,data,now):
    if room.get('difficulty') or not room['tokens'][1]: raise ValueError('Chamada indisponível.')
    call=room['call']
    ack=data.get('ack',0)
    if type(ack) is not int or ack<0: raise ValueError('Sinal inválido.')
    def reset_exchange(attempt=0):
        # A retry changes only the signaling generation, never permissions,
        # the two seats, their chosen modes or the game state.
        call.pop('relay',None)
        call.pop('switch_relay',None)
        call.update(messages=[[],[]], epoch=call['epoch']+1, sent=[0,0], attempt=attempt)
    def disconnect(by):
        reset_exchange()
        call.update(mode=[None,None], accepted=[None,None], ended_by=by, declined=False,
                    relay_capable=[False,False],relay_consent=[False,False],first_relay=[False,False])
    # The media packets themselves never extend either seat's consent.
    for i in range(2):
        if call['mode'][i] and now-call['last'][i]>20:
            disconnect(None)
    action=data['action']
    if action=='call_join':
        if data.get('accept_epoch') is not None and (data['accept_epoch']!=call['epoch'] or not call['mode'][1-seat]):
            raise ValueError('O pedido de chamada terminou.')
        mode=data.get('mode')
        if mode not in ('audio','video'): raise ValueError('Modo de chamada inválido.')
        if call['mode'][seat]!=mode:
            reset_exchange()
            call.setdefault('relay_consent',[False,False])[seat]=data.get('auto_relay') is True
            call.setdefault('first_relay',[False,False])[seat]=data.get('first_relay') is True
            call.setdefault('relay_capable',[False,False])[seat]=False
            call.setdefault('accepted',[None,None])[seat]=data.get('accept_epoch')
            call['declined']=False;call['ended_by']=None;call['mode'][seat]=mode
        call['last'][seat]=now
    elif action=='call_decline':
        if data.get('epoch')==call['epoch'] and not call['mode'][seat] and call['mode'][1-seat]:
            disconnect(seat)
            call['declined']=True
    elif action=='call_leave':
        # If capture failed while accepting, cancel only that invitation.
        invitation=data.get('accept_epoch')
        active=call['mode'][seat] is not None
        if (active and (invitation is None or invitation==call.get('accepted',[None,None])[seat])) or (
                not active and invitation==call['epoch'] and call['mode'][1-seat]):
            disconnect(seat)
    elif action=='call_signal':
        if not all(call['mode']) or data.get('epoch')!=call['epoch']: return {'call':{'epoch':call['epoch'],'ended_by':call.get('ended_by'),'declined':call.get('declined',False),'modes':call['mode'],'messages':[]}}
        msg=data.get('message')
        if not isinstance(msg,dict) or msg.get('type') not in ('offer','answer','candidate'): raise ValueError('Sinal inválido.')
        # Allow long codec lists, but keep both request and per-seat queue bounded.
        size=len(json.dumps(msg))
        if size>(8192 if msg['type']=='candidate' else 49152): raise ValueError('Sinal inválido.')
        if msg['type'] in ('offer','answer'):
            if not isinstance(msg.get('sdp'),str) or (msg['type']=='offer' and seat!=0) or (msg['type']=='answer' and seat!=1): raise ValueError('Sinal inválido.')
        elif not isinstance(msg.get('candidate'),dict): raise ValueError('Sinal inválido.')
        q=call['messages'][1-seat]
        number=data.get('signal_no')
        sent=call.setdefault('sent',[0,0])
        if number is not None and (type(number) is not int or not 1<=number<=2147483647):
            raise ValueError('Sinal inválido.')
        # One ordered queue per sender. The reply to a successful POST may
        # have been lost even after the recipient consumed the message.
        if number is None or number>sent[seat]:
            if len(q)>=128 or size+len(json.dumps(q))>131072: raise ValueError('Demasiados sinais.')
            call['seq']+=1;q.append({'id':call['seq'],'message':msg})
            if number is not None: sent[seat]=number
        call['last'][seat]=now
    elif action=='call_poll':
        if call['mode'][seat]: call['last'][seat]=now
        # If both clients time out, only the first poll can restart this
        # generation. A delayed poll cannot reopen a declined or ended call.
        if data.get('epoch')==call['epoch'] and all(call['mode']):
            attempt=call.get('attempt',0)
            if data.get('retry')=='manual' or (data.get('retry')=='auto' and not attempt and not call.get('relay') and not call.get('switch_relay')):
                if data.get('retry')=='manual':
                    call.setdefault('relay_consent',[False,False])[seat]=False
                reset_exchange(attempt+1)
            else:
                relay_offer(call,seat,data,now)
    if data.get('epoch')==call['epoch']:
        call['messages'][seat]=[m for m in call['messages'][seat] if m['id']>ack]
    result={'epoch':call['epoch'],'attempt':call.get('attempt',0),'ended_by':call.get('ended_by'),'declined':call.get('declined',False),'modes':call['mode'],'messages':call['messages'][seat] if call['mode'][seat] else []}
    if auto_allowed(call):
        result['auto_relay']=True
        if all(call.get('first_relay',[False,False])): result['first_relay']=True
    if action=='call_poll' and all(call['mode']) and all(call.get('relay_capable',[False,False])):
        result['relay_capable']=True
        if call.get('switch_relay') and auto_allowed(call): result['switch_relay']=True
        relay=call.get('relay')
        if relay:
            result['relay']={'id':relay['id'],'mine':bool(relay['keys'][seat]),'key':relay['keys'][1-seat]}
    return {'call':result}

RNG = secrets.SystemRandom()

def sort_cards(cards):
    return sorted(cards,key=lambda c:(SUITS.index(c.split(':')[0]),RANKS.index(c.split(':')[1])))
def points(c): return POINTS[c.split(':')[1]]
def winner(cards, trump):
    a,b=cards[0]['card'].split(':'),cards[1]['card'].split(':')
    if a[0]==b[0]: return cards[int(RANKS.index(b[1])>RANKS.index(a[1]))]['seat']
    return cards[int(b[0]==trump)]['seat']
def award(n): return 4 if n==120 else 2 if n>=91 else 1 if n>=61 else 0

# Presence is per authenticated seat, never inferred from the call or saved.
PRESENCE_GRACE = 15

def touch_seat(room, seat):
    if room.get('difficulty'): return
    now = time.monotonic()
    room.setdefault('_seen', [now, now])[seat] = now

def results_for(room):
    if 'scoresheet' in room:
        return room['scoresheet']
    # A snapshot from an earlier version only contains the last finished hand.
    last = room.get('previous_hand')
    if not last: return []
    a, b = last['points']
    return [dict(number=last['number'], points=[a,b], gained=[award(a),award(b)])]

def begin_dice(room):
    room.update(scoresheet=[],rematch_note=None,ack=[False,False],wins=[0,0],match_id=secrets.token_hex(8),previous_hand=None,paused=False,proposal=None,phase='dice', dice=[None,None], dice_round=1, dice_previous=None,
                event=room['event']+1)
    if room.get('difficulty'): room['dice'][1]=RNG.randrange(1,7)

def roll_dice(room,seat):
    if room['phase']!='dice' or room['dice'][seat] is not None:
        raise ValueError('Não podes lançar o dado agora.')
    room['dice'][seat]=RNG.randrange(1,7)
    room['event']+=1
    if None in room['dice']: return
    a,b=room['dice']
    room['dice_previous']=[a,b]
    if a==b:
        room['dice_round']+=1
        room['dice']=[None,None]
        if room.get('difficulty'): room['dice'][1]=RNG.randrange(1,7)
    else:
        room['first']=int(b>a)
        start(room)

def start(room):
    deck=[f'{s}:{r}' for s in SUITS for r in RANKS]; RNG.shuffle(deck)
    room['hand_no']+=1
    room['bot_seen']=set()
    lead=room['first'] if room['hand_no']%2 else 1-room['first']
    hands=[[],[]]
    for _ in range(9):
        for p in (1-lead,lead): hands[p].append(deck.pop())
    # O fundo do monte é a carta de trunfo, que sai em último lugar.
    room.update(history=[],practice=[],last_draw=[None,None],hands=[sort_cards(h) for h in hands], stock=deck, trump=deck[0].split(':')[0],
        exposed=deck[0], table=[], captured=[0,0], tricks=[0,0], phase='play', turn=lead,
        ack=[False,False], trick_winner=None, trick_deadline=None, last_trick=None, result=None, event=room['event']+1)

def new_room(difficulty=None,player=None,match_mode="points"):
    if match_mode not in ("points","five","best3","best5","best7"): raise ValueError("Formato de partida inválido.")
    if difficulty is not None and difficulty not in bot.LEVELS: raise ValueError('Nível inválido.')
    rid=secrets.token_urlsafe(12); token=secrets.token_urlsafe(24)
    room=dict(match_mode=match_mode,id=rid,tokens=[token,None],score=[0,0],first=RNG.randrange(2),hand_no=0,phase='waiting',event=0,updated=time.time(),difficulty=difficulty,bot_seen=set(),profiles=[profile(player),profile(None)],call={'mode':[None,None],'last':[0,0],'epoch':0,'seq':0,'messages':[[],[]]})
    ROOMS[rid]=room; return room,token

def legal(room,seat):
    if room.get('paused') or room['phase']!='play' or room['turn']!=seat: return []
    hand=room['hands'][seat]
    if not room['stock'] and room['table']:
        suit=room['table'][0]['card'].split(':')[0]
        matching=[c for c in hand if c.split(':')[0]==suit]
        if matching: return matching
    return list(hand)

def alternatives(room, actual):
    """Compare one trick in a completed training hand. Never advance the real game."""
    human, computer = room['hands']
    human_card = next(t['card'] for t in actual if t['seat'] == 0)
    bot_card = next(t['card'] for t in actual if t['seat'] == 1)
    human_led = actual[0]['seat'] == 0
    trial = dict(room, phase='play', turn=0, hands=[sort_cards(human+[human_card]),sort_cards(computer+[bot_card])],
                 table=[] if human_led else actual[:1])
    options = []
    for card in legal(trial,0):
        if card == human_card: continue
        lead = {'seat':0,'card':card}
        reply = bot_card
        if human_led:
            possible = legal(dict(trial, turn=1, table=[lead]),1)
            # Keep the original reply for comparison unless following suit prevents it.
            if reply not in possible: reply = RNG.choice(possible)
        other = {'seat':1,'card':reply}
        cards = [lead,other] if human_led else [other,lead]
        options.append(dict(card=card, reply=reply, winner=winner(cards,room['trump']),
                            points=points(card)+points(reply)))
    return options

def play(room,seat,card):
    if card not in legal(room,seat): raise ValueError('Essa carta não pode ser jogada agora.')
    if 'last_draw' in room: room['last_draw'][seat]=None
    room['hands'][seat].remove(card); room['table'].append({'seat':seat,'card':card}); room['event']+=1
    if room.get('difficulty') in ('hard','expert'): room['bot_seen'].add(card)
    if len(room['table'])==1: room['turn']=1-seat; return
    w=winner(room['table'],room['trump']); room['trick_winner']=w
    room['captured'][w]+=sum(points(x['card']) for x in room['table']); room['tricks'][w]+=1
    room['ack']=[False,False]; room['phase']='trick'; room['turn']=None
    room['trick_deadline']=time.monotonic()+TRICK_DELAY
    room['last_trick']={'winner':w,'event':room['event'],'cards':[dict(t) for t in room['table']]}

    room['history'].append(room['last_trick'])
    if room.get('difficulty')=='learning' and 'practice' in room:
        room['practice'].append(alternatives(room,room['table']))

def pause_action(room,seat,choice):
    if room['phase'] not in ('play','trick','hand_end'): raise ValueError('Pausa indisponível.')
    proposal=room['proposal']
    if choice=='request' and proposal is None:
        if not room.get('difficulty'):
            room['proposal']=seat
            return
    elif choice=='decline' and proposal is not None:
        room['proposal']=None
        return
    elif choice!='accept' or proposal!=1-seat:
        raise ValueError('O pedido já não está ativo.')
    now=time.monotonic()
    if room['paused']:
        if room.get('trick_deadline') is not None:
            room['trick_deadline']+=now-room['pause_start']
    else: room['pause_start']=now
    room.update(paused=not room['paused'],proposal=None,event=room['event']+1)

def collect_due(room,now=None):
    if room.get('paused'): return False
    if room['phase']!='trick': return False
    if now is None: now=time.monotonic()
    if now<room['trick_deadline']: return False
    room['event']+=1
    w=room['trick_winner']; room['table']=[]; room['trick_winner']=None; room['trick_deadline']=None
    room['last_draw']=[None,None]
    if room['stock']:
        for p in (w,1-w):
            drawn=room['stock'].pop()
            room['last_draw'][p]=drawn
            room['hands'][p]=sort_cards(room['hands'][p]+[drawn])
    # All positive-value cards have been captured; the remaining cards
    # are necessarily zero-point cards. Never finish while the stock remains.
    early = not room['stock'] and bool(room['hands'][0] or room['hands'][1]) and sum(room['captured']) == 120
    if early or (not room['hands'][0] and not room['hands'][1]):
        a,b=room['captured']; assert a+b==120
        if early:
            room['hands']=[[],[]]  # discard unplayed cards without revealing them
        gained=[award(a),award(b)]; room['score']=[x+y for x,y in zip(room['score'],gained)]
        room['result']={'points':[a,b],'gained':gained,'early':early}
        ended=room['hand_no']>=5 if room.get('match_mode')=='five' else max(room['score'])>=5
        if a!=b: room['wins'][int(b>a)]+=1
        if room['match_mode'].startswith('best'):
            ended=max(room['wins'])>int(room['match_mode'][-1])//2
        room['scoresheet'] = results_for(room) + [
            dict(number=room['hand_no'], points=[a,b], gained=gained[:])]
        room['previous_hand']=dict(number=room['hand_no'],tricks=room['history'],points=[a,b],trump=room['trump'])
        if room.get('difficulty')=='learning' and len(room.get('practice',[]))==len(room['history']):
            room['previous_hand']['practice']=room.pop('practice')
        if ended: room['proposal']=None
        room['phase']='match_end' if ended else 'hand_end'; room['ack']=[False,False]
    else: room['phase']='play'; room['turn']=w; room['ack']=[False,False]
    return True

def next_hand(room,seat,request=None):
    # A second tap or a delayed command must never start another hand or
    # accept a rematch. The caller receives the current snapshot instead.
    if request is not None and 'hand_no' in request:
        if (room['phase']!='hand_end' or request['hand_no']!=room['hand_no']
                or request.get('match_id')!=room.get('match_id')):
            return
    if room['phase']=='hand_end':
        if room.get('paused'): return
        room['proposal']=None
        start(room)
        return
    if room['phase']!='match_end': raise ValueError('A mão ainda não terminou.')
    if room['ack'][seat]: return
    room['rematch_note']=None
    room['ack'][seat]=True; room['event']+=1
    if room.get('difficulty'): room['ack'][1]=True
    if all(room['ack']):
        room.update(score=[0,0],hand_no=0)
        begin_dice(room)

def rematch(room,seat,data):
    if (room['phase']!='match_end' or data.get('match_id')!=room['match_id']
            or data.get('event')!=room['event']):
        raise ValueError('Este pedido de desforra já não está ativo.')
    choice=data.get('choice')
    mine,other=room['ack'][seat],room['ack'][1-seat]
    if (choice=='offer' and not any(room['ack'])) or (choice=='accept' and other and not mine):
        next_hand(room,seat)
    elif (choice=='cancel' and mine) or (choice=='decline' and other):
        room.update(ack=[False,False],rematch_note=choice,event=room['event']+1)
    else:
        raise ValueError('Este pedido de desforra já não está ativo.')

def advance_bot(room):
    level=room.get('difficulty')
    if level and not room.get('paused') and room['phase']=='play' and room['turn']==1:
        # A estratégia só recebe a mesma informação que o jogador virtual observaria.
        public=view(room,1)
        card=bot.choose(tuple(public['legal']),tuple(dict(t) for t in public['table']),public['trump'],
            tuple(public['hand']),frozenset(room['bot_seen']),public['exposed'],public['stock_count'],
            public['opponent_count'],level,RNG,SUITS,RANKS,POINTS)
        play(room,1,card)

def view(room,seat):
    data={k:room[k] for k in ('id','phase','score','hand_no','event')}; data['seat']=seat; data['match_mode']=room.get('match_mode','points'); data['difficulty']=room.get('difficulty'); data['profiles']=room['profiles']
    if room['phase']=='waiting': return data
    data.update(paused=room['paused'],proposal=room['proposal'],wins=room['wins'],match_id=room['match_id'])
    data['scoresheet'] = results_for(room)
    if not room.get('difficulty') and '_seen' in room:
        data['opponent_away'] = time.monotonic() - room['_seen'][1-seat] >= PRESENCE_GRACE
    if room.get('previous_hand'): data['previous_hand']=room['previous_hand']
    if room.get('dice_previous') is not None: data['dice_previous']=room['dice_previous']
    if room['phase']=='dice':
        data.update(dice_round=room['dice_round'], dice=room['dice'], can_roll=room['dice'][seat] is None)
        return data
    data.update(hand=room['hands'][seat],opponent_count=len(room['hands'][1-seat]),stock_count=len(room['stock']),
        trump=room['trump'],exposed=room['exposed'] if room['stock'] else None,turn=None if room['paused'] else room['turn'],legal=legal(room,seat),
        acknowledged=room['ack'][seat],result=room['result'])
    if room['phase']=='match_end':
        data.update(rematch_pending=room['ack'][1-seat],rematch_note=room.get('rematch_note'))
    if room['phase']=='play':
        data['drawn_card']=room.get('last_draw',[None,None])[seat]
    # Só a última vaza pública (cartas já jogadas e vencedor), para recuperar anúncios perdidos.
    data['table']=room['table']
    # Both seats can see how many tricks each player won. No hand identities.
    data['trick_counts']=room['tricks'][:]
    data['trick_winner']=room['trick_winner'] if room['phase']=='trick' else None
    data['last_trick']=room['last_trick']
    return data


# Private, read-only Tally integration. No credentials or response data in static files.
ADMIN_LOCK = threading.Lock()
ADMIN_FAILURES = {}
ADMIN_REVOKED = {}
ADMIN_ENROLL_ATTEMPTS = []
ADMIN_SESSION_TTL = 15*86400
ADMIN_DEVICE_TTL = 180*86400
ADMIN_DEVICE_COOKIE = '__Host-biscaAdminDevice'
ADMIN_SESSION_COOKIE = '__Host-biscaAdminSession'

def tally_form_id():
    match=re.fullmatch(r'https://tally\.so/r/([A-Za-z0-9]+)',os.environ.get('BISCA_FEEDBACK_FORM_URL','').strip())
    return match.group(1) if match else None

def admin_ready():
    return (len(os.environ.get('BISCA_ADMIN_ENROLLMENT',''))>=24 and
        len(os.environ.get('BISCA_ADMIN_COOKIE_SECRET',''))>=32)

def tally_api_key():
    return os.environ.get('BISCA_TALLY_API_KEY') or os.environ.get('TALLY_API_KEY','')

def tally_admin_ready():
    return bool(admin_ready() and tally_form_id() and tally_api_key())

def signing_key():
    # Rotation of either secret revokes every existing credential.
    return hmac.digest(os.environ['BISCA_ADMIN_COOKIE_SECRET'].encode(),
        ('bisca-admin-v2:'+os.environ['BISCA_ADMIN_ENROLLMENT']).encode(),'sha256')

def pin_verifier(device_id,pin):
    # The verifier is keyed by a secret held only by the server, and bound
    # to the random device ID. A stolen device cookie alone cannot reveal PINs
    # through offline enumeration. The signature authenticates the verifier.
    return hmac.new(signing_key(),('pin-v2:'+device_id+':'+pin).encode(),hashlib.sha256).hexdigest()

def make_admin_token(kind,device_id,ttl,verifier=''):
    payload='.'.join((kind,device_id,str(int(time.time())+ttl),secrets.token_urlsafe(24),verifier))
    return payload+'.'+hmac.new(signing_key(),payload.encode(),hashlib.sha256).hexdigest()

def verify_admin_token(value,kind):
    if not admin_ready() or not isinstance(value,str) or len(value)>400: return None
    parts=value.split('.')
    if len(parts)!=6: return None
    token_kind,device,expiry,nonce,verifier,signature=parts
    if token_kind!=kind or not re.fullmatch(r'[A-Za-z0-9_-]{20,50}',device) or not re.fullmatch(r'[A-Za-z0-9_-]{20,50}',nonce) or not re.fullmatch(r'[0-9]{1,12}',expiry): return None
    if kind=='device' and not re.fullmatch(r'[0-9a-f]{64}',verifier): return None
    if kind=='session' and verifier: return None
    if not re.fullmatch(r'[0-9a-f]{64}',signature) or int(expiry)<=time.time(): return None
    expected=hmac.new(signing_key(),'.'.join(parts[:5]).encode(),hashlib.sha256).hexdigest()
    if not secrets.compare_digest(expected,signature): return None
    with ADMIN_LOCK:
        for key,until in list(ADMIN_REVOKED.items()):
            if until<=time.time(): del ADMIN_REVOKED[key]
        if nonce in ADMIN_REVOKED: return None
    return (device,int(expiry),nonce,verifier)

def admin_cookie(name,value,ttl):
    return f'{name}={value}; Path=/; Max-Age={ttl}; Secure; HttpOnly; SameSite=Strict'

def reserve_enroll_attempt():
    now=time.monotonic()
    with ADMIN_LOCK:
        ADMIN_ENROLL_ATTEMPTS[:]=[t for t in ADMIN_ENROLL_ATTEMPTS if now-t<300]
        if len(ADMIN_ENROLL_ATTEMPTS)>=10: return False
        ADMIN_ENROLL_ATTEMPTS.append(now)
        return True

def check_admin_pin(device,supplied,verifier):
    now=time.monotonic()
    with ADMIN_LOCK:
        for key,record in list(ADMIN_FAILURES.items()):
            if now-record[2]>3600: del ADMIN_FAILURES[key]
        count,until,_=ADMIN_FAILURES.get(device,(0,0,now))
        if now<until: return 429,'Aguarda '+str(max(1,int(until-now+0.999)))+' segundos antes de tentar novamente.'
        if count>=20: count=0
        if isinstance(supplied,str) and re.fullmatch(r'[0-9]{4}',supplied) and secrets.compare_digest(verifier,pin_verifier(device,supplied)):
            ADMIN_FAILURES.pop(device,None)
            return 200,''
        count+=1
        delay={5:15,10:60,15:300,20:1800}.get(count,0)
        ADMIN_FAILURES[device]=(count,now+delay,now)
        if delay: return 429,'PIN incorreto. Aguarda '+str(delay)+' segundos antes de voltar a tentar.'
        return 403,'PIN incorreto. Restam '+str(20-count)+' tentativas.'

def read_tally_messages(page):
    from urllib.request import Request, build_opener, HTTPRedirectHandler
    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs): return None
    form=tally_form_id()
    req=Request('https://api.tally.so/forms/'+form+'/submissions?page='+str(page)+'&limit=50',
        headers={'Authorization':'Bearer '+tally_api_key(),'Accept':'application/json'})
    with build_opener(NoRedirect()).open(req,timeout=12) as res:
        data=json.loads(res.read(2_000_000))
    if data.get('page')!=page or not isinstance(data.get('submissions'),list):
        raise ValueError('Unexpected Tally response')
    labels={'Nome (facultativo)':'name','Endereço de e-mail (facultativo)':'email','A tua sugestão ou crítica':'message'}
    fields={q['id']:labels[q.get('title',q.get('label'))] for q in data.get('questions',[]) if q.get('title',q.get('label')) in labels}
    if 'message' not in fields.values(): raise ValueError('Unexpected Tally form')
    items=[]
    for row in data['submissions']:
        if row.get('isCompleted') is not True: continue
        item={'name':'','email':'','message':'','date':str(row.get('submittedAt',''))[:40]}
        for answer in row.get('responses',[]):
            field=fields.get(answer.get('questionId'))
            value=answer.get('answer')
            if field and isinstance(value,str):
                item[field]=value[:3000 if field=='message' else 500]
        if item['message']: items.append(item)
    return {'items':items,'page':page,'hasMore':data.get('hasMore') is True}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,fmt,*args): pass # não registar tokens nem endereços de convite
    def send(self,status,data,typ='application/json; charset=utf-8',cookies=()):
        if isinstance(data,dict): data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status); self.send_header('Content-Type',typ); self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff'); self.send_header('Referrer-Policy','no-referrer')
        for cookie in cookies: self.send_header('Set-Cookie',cookie)
        self.end_headers(); self.wfile.write(data)
    def credentials(self):
        try:
            cookies=SimpleCookie(self.headers.get('Cookie',''))
            device=verify_admin_token(cookies[ADMIN_DEVICE_COOKIE].value,'device') if ADMIN_DEVICE_COOKIE in cookies else None
            session=verify_admin_token(cookies[ADMIN_SESSION_COOKIE].value,'session') if ADMIN_SESSION_COOKIE in cookies else None
            if not device or not session or device[0]!=session[0]: session=None
            return device,session
        except (CookieError,ValueError,TypeError): return None,None
    def do_GET(self):
        path=urlparse(self.path).path
        files={'/review58.js':('review58.js','text/javascript; charset=utf-8'),'/extras58.js':('extras58.js','text/javascript; charset=utf-8'),'/':('index.html','text/html; charset=utf-8'),'/admin-feedback':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript; charset=utf-8'),'/ui53.js':('ui53.js','text/javascript; charset=utf-8'),'/effects53.js':('effects53.js','text/javascript; charset=utf-8'),'/style.css':('style.css','text/css; charset=utf-8'),'/locales55.js':('locales55.js','text/javascript; charset=utf-8'),'/enhancements55.js':('enhancements55.js','text/javascript; charset=utf-8'),'/call55.js':('call55.js','text/javascript; charset=utf-8')}
        for clip in ('riffle.mp3','gather.mp3','applause.mp3','boo.mp3'):
            files['/'+clip]=(clip,'audio/mpeg')
        for script in ('callBackup.js','voiceFrames.js','callRelay.js','table58.js'):
            files['/'+script]=(script,'text/javascript; charset=utf-8')
        if path in files:
            name,typ=files[path]; self.send(200,(ROOT/name).read_bytes(),typ)
        elif path=='/feedback-config':
            url=os.environ.get('BISCA_FEEDBACK_FORM_URL','').strip()
            self.send(200,{'url':url if re.fullmatch(r'https://tally\.so/r/[A-Za-z0-9]+',url) else None})
        elif path=='/private-feedback-config':
            device,session=self.credentials()
            self.send(200,{'ready':admin_ready(),'messagesReady':tally_admin_ready(),'enrolled':bool(device),'authorized':bool(session),'dashboard':'https://tally.so/forms/'+tally_form_id() if tally_form_id() else None})
        elif path=='/health': self.send(200,{'ok':True})
        else: self.send(404,{'error':'Página não encontrada.'})
    def do_POST(self):
        if urlparse(self.path).path!='/api': self.send(404,{'error':'Não encontrado.'}); return
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=65536: raise ValueError('Pedido inválido.')
            data=json.loads(self.rfile.read(length)); action=data.get('action')
            if action=='call_relay':
                # Hot path: no room copying, storage, or network I/O under the game lock.
                with LOCK:
                    room=ROOMS.get(data.get('room'))
                    token=data.get('token')
                    seat=next((i for i,t in enumerate(room['tokens']) if t and isinstance(token,str) and secrets.compare_digest(t,token)),None) if room else None
                    result=relay_exchange(room['call'],seat,data,time.time()) if seat is not None else None
                if result is None: self.send(403,{'error':'Acesso não autorizado.'})
                else: self.send(200,result)
                return
            if action in ('admin_enroll','admin_login','admin_logout','admin_forget','tally_feedback_list'):
                if self.headers.get('Content-Type','').split(';')[0].strip().lower()!='application/json':
                    self.send(415,{'error':'Pedido inválido.'}); return
                if not admin_ready():
                    self.send(503,{'error':'A autorização privada aguarda configuração.'}); return
                device,session=self.credentials()
                if action=='admin_enroll':
                    if not reserve_enroll_attempt():
                        self.send(429,{'error':'Demasiadas tentativas. Aguarda cinco minutos.'}); return
                    supplied=data.get('enrollment')
                    if not isinstance(supplied,str) or len(supplied)>512 or not secrets.compare_digest(supplied.encode(),os.environ['BISCA_ADMIN_ENROLLMENT'].encode()):
                        self.send(403,{'error':'Código de autorização incorreto.'}); return
                    if device:
                        self.send(409,{'error':'Este navegador já está autorizado. Retira primeiro a autorização para definir outro PIN.'}); return
                    pin=data.get('pin')
                    if not isinstance(pin,str) or not re.fullmatch(r'[0-9]{4}',pin) or pin!=data.get('confirmation'):
                        self.send(400,{'error':'Escolhe um PIN de quatro algarismos e confirma-o.'}); return
                    device_id=secrets.token_urlsafe(24)
                    token=make_admin_token('device',device_id,ADMIN_DEVICE_TTL,pin_verifier(device_id,pin))
                    self.send(200,{'ok':True},cookies=(admin_cookie(ADMIN_DEVICE_COOKIE,token,ADMIN_DEVICE_TTL),admin_cookie(ADMIN_SESSION_COOKIE,'',0))); return
                if not device:
                    self.send(403,{'error':'Este navegador não está autorizado.'}); return
                if action=='admin_login':
                    code,error=check_admin_pin(device[0],data.get('pin'),device[3])
                    if code!=200: self.send(code,{'error':error}); return
                    token=make_admin_token('session',device[0],ADMIN_SESSION_TTL)
                    self.send(200,{'ok':True},cookies=(admin_cookie(ADMIN_SESSION_COOKIE,token,ADMIN_SESSION_TTL),)); return
                if action in ('admin_logout','admin_forget'):
                    cookies=[admin_cookie(ADMIN_SESSION_COOKIE,'',0)]
                    with ADMIN_LOCK:
                        if session: ADMIN_REVOKED[session[2]]=session[1]
                        if action=='admin_forget':
                            ADMIN_REVOKED[device[2]]=device[1]
                            cookies.append(admin_cookie(ADMIN_DEVICE_COOKIE,'',0))
                    self.send(200,{'ok':True},cookies=cookies); return
                if not session:
                    self.send(403,{'error':'A sessão privada terminou. Introduz o PIN.'}); return
                if not tally_admin_ready():
                    self.send(503,{'error':'A conta Tally ainda não está ligada à Bisca.'}); return
                page=data.get('page',1)
                if type(page) is not int or not 1<=page<=10000:
                    self.send(400,{'error':'Página inválida.'}); return
                try: result=read_tally_messages(page)
                except Exception:
                    self.send(502,{'error':'Não foi possível consultar o Tally. Tenta novamente mais tarde.'}); return
                self.send(200,result); return
            if action in ('feedback_submit','feedback_list'):
                directory=os.environ.get('BISCA_FEEDBACK_DIR')
                admin=os.environ.get('BISCA_FEEDBACK_ADMIN')
                if action=='feedback_list':
                    supplied=data.get('admin')
                    if not admin or not isinstance(supplied,str) or not secrets.compare_digest(admin.encode(),supplied.encode()):
                        self.send(403,{'error':'Acesso não autorizado.'}); return
                if not directory or not admin:
                    self.send(503,{'error':'Sugestões temporariamente indisponíveis.'}); return
                import sqlite3
                with LOCK:
                    with sqlite3.connect(str(Path(directory)/'feedback.sqlite3')) as db:
                        db.execute('CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY, created INTEGER, message TEXT)')
                        if action=='feedback_submit':
                            message=data.get('message')
                            if not isinstance(message,str) or not 1<=len(message.strip())<=3000:
                                raise ValueError('Escreve uma sugestão até 3000 caracteres.')
                            db.execute('INSERT INTO feedback(created,message) VALUES (?,?)',(int(time.time()),message.strip()))
                            result={'ok':True}
                        else:
                            result={'items':[{'id':i,'created':t,'message':m} for i,t,m in db.execute('SELECT id,created,message FROM feedback ORDER BY id DESC LIMIT 500')]}
                self.send(200,result); return
            with LOCK:
                now=time.time()
                for rid,r in list(ROOMS.items()):
                    if now-r['updated']>86400: del ROOMS[rid]
                before=None
                if action=='create':
                    if len(ROOMS)>=1000: raise ValueError('Servidor cheio. Tenta mais tarde.')
                    difficulty=data.get('difficulty')
                    room,token=new_room(difficulty,data.get('profile'),data.get('match_mode','points'))
                    if difficulty: begin_dice(room)
                    touch_seat(room,0)
                    result={'token':token,'state':view(room,0)}
                else:
                    room=ROOMS.get(data.get('room'))
                    if room is None and recovery.enabled() and isinstance(data.get('room'),str) and re.fullmatch(r'[A-Za-z0-9_-]{16}',data['room']):
                        room=recovery.load(data['room'])
                        if room is not None: ROOMS[room['id']]=room
                    if not room: raise ValueError('Mesa inexistente ou expirada.')
                    before=copy.deepcopy(room)
                    if action=='join':
                        if room.get('difficulty') or room['tokens'][1] is not None: raise ValueError('Esta mesa já tem dois jogadores.')
                        token=secrets.token_urlsafe(24); room['profiles'][1]=profile(data.get('profile')); room['tokens'][1]=token; begin_dice(room)
                        touch_seat(room,1)
                        result={'token':token,'state':view(room,1)}
                    else:
                        token=data.get('token'); seat=next((i for i,t in enumerate(room['tokens']) if t and isinstance(token,str) and secrets.compare_digest(t,token)),None)
                        if seat is None: self.send(403,{'error':'Acesso não autorizado.'}); return
                        touch_seat(room,seat)
                        if action=='leave':
                            if recovery.enabled(): recovery.delete(room['id'])
                            del ROOMS[room['id']]
                            self.send(200,{'left':True}); return
                        if action in ('call_join','call_leave','call_decline','call_signal','call_poll'):
                            result=call_signal(room,seat,data,now)
                            room['updated']=now
                            self.send(200,result); return
                        try:
                            collect_due(room)
                            advance_bot(room)
                            if action=='pause': pause_action(room,seat,data.get('choice'))
                            elif action=='play': play(room,seat,data.get('card'))
                            elif action=='ack': pass # compatibilidade com clientes antigos; nunca antecipa a recolha
                            elif action=='next': next_hand(room,seat,data)
                            elif action=='rematch': rematch(room,seat,data)
                            elif action=='roll': roll_dice(room,seat)
                            elif action=='profile': room['profiles'][seat]=profile(data.get('profile'))
                            elif action!='state': raise ValueError('Ação desconhecida.')
                            advance_bot(room)
                        except (ValueError,TypeError,KeyError,AttributeError):
                            ROOMS[room['id']]=before
                            raise
                        result={'state':view(room,seat)}
                    room['updated']=now
                if recovery.enabled() and (before is None or recovery.encode(before) != recovery.encode(room) and (before['event'] != room['event'] or action != 'state')):
                    try: recovery.save(room)
                    except recovery.StorageError:
                        if before is None: ROOMS.pop(room['id'],None)
                        else: ROOMS[room['id']]=before
                        raise
            self.send(200,result)
        except recovery.StorageError: self.send(503,{'error':'Armazenamento temporariamente indisponível. Tenta novamente.'})
        except (ValueError,TypeError,KeyError,AttributeError) as e: self.send(400,{'error':str(e)})
        except Exception: self.send(500,{'error':'Erro interno do servidor.'})

class BiscaServer(ThreadingHTTPServer):
    # Drop undelivered packets even when both browsers close without notice.
    def service_actions(self):
        with LOCK:
            now=time.time()
            for room in ROOMS.values(): expire_relay(room['call'],now)

if __name__=='__main__':
    port=int(os.environ.get('PORT','8000')); print(f'Bisca disponível na porta {port}',flush=True)
    BiscaServer(('0.0.0.0',port),Handler).serve_forever()



