"""Bisca de Nove — servidor autónomo Python 3 (sem dependências)."""
import base64, json, os, re, secrets, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
import bot

SUITS = ['copas','ouros','espadas','paus']
RANKS = ['2','3','4','5','6','D','V','R','7','A']
POINTS = dict(zip(RANKS,[0,0,0,0,0,2,3,4,10,11]))
TRICK_DELAY = 4.0
NEXT_HAND_DELAY = 10.0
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

def call_signal(room,seat,data,now):
    if room.get('difficulty') or not room['tokens'][1]: raise ValueError('Chamada indisponível.')
    call=room['call']
    # Ephemeral per-room signaling, never store the audio or video.
    for i in range(2):
        if call['mode'][i] and now-call['last'][i]>20:
            call['mode'][i]=None;call['epoch']+=1;call['messages']=[[],[]]
    action=data['action']
    if action=='call_join':
        mode=data.get('mode')
        if mode not in ('audio','video'): raise ValueError('Modo de chamada inválido.')
        if call['mode'][seat]!=mode:
            call['mode'][seat]=mode;call['epoch']+=1;call['messages']=[[],[]]
        call['last'][seat]=now
    elif action=='call_leave':
        if call['mode'][seat] is not None:
            call['mode'][seat]=None;call['epoch']+=1;call['messages']=[[],[]]
    elif action=='call_signal':
        if not all(call['mode']) or data.get('epoch')!=call['epoch']: return {'call':{'epoch':call['epoch'],'modes':call['mode'],'messages':[]}}
        msg=data.get('message')
        if not isinstance(msg,dict) or msg.get('type') not in ('offer','answer','candidate') or len(json.dumps(msg))>16000: raise ValueError('Sinal inválido.')
        if msg['type'] in ('offer','answer'):
            if not isinstance(msg.get('sdp'),str) or (msg['type']=='offer' and seat!=0) or (msg['type']=='answer' and seat!=1): raise ValueError('Sinal inválido.')
        elif not isinstance(msg.get('candidate'),dict): raise ValueError('Sinal inválido.')
        q=call['messages'][1-seat]
        if len(q)>=128: raise ValueError('Demasiados sinais.')
        call['seq']+=1;q.append({'id':call['seq'],'message':msg})
        call['last'][seat]=now
    elif action=='call_poll':
        if call['mode'][seat]: call['last'][seat]=now
    ack=data.get('ack',0)
    if type(ack) is not int or ack<0: raise ValueError('Sinal inválido.')
    if data.get('epoch')==call['epoch']:
        call['messages'][seat]=[m for m in call['messages'][seat] if m['id']>ack]
    return {'call':{'epoch':call['epoch'],'modes':call['mode'],'messages':call['messages'][seat] if call['mode'][seat] else []}}

RNG = secrets.SystemRandom()

def sort_cards(cards):
    return sorted(cards,key=lambda c:(SUITS.index(c.split(':')[0]),RANKS.index(c.split(':')[1])))
def points(c): return POINTS[c.split(':')[1]]
def winner(cards, trump):
    a,b=cards[0]['card'].split(':'),cards[1]['card'].split(':')
    if a[0]==b[0]: return cards[int(RANKS.index(b[1])>RANKS.index(a[1]))]['seat']
    return cards[int(b[0]==trump)]['seat']
def award(n): return 4 if n==120 else 2 if n>=91 else 1 if n>=61 else 0

def begin_dice(room):
    room.update(phase='dice', dice=[None,None], dice_round=1, dice_previous=None,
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
    room.update(hands=[sort_cards(h) for h in hands], stock=deck, trump=deck[0].split(':')[0],
        exposed=deck[0], table=[], captured=[0,0], tricks=[0,0], phase='play', turn=lead,
        ack=[False,False], trick_winner=None, trick_deadline=None, last_trick=None, result=None, next_deadline=None, event=room['event']+1)

def new_room(difficulty=None,player=None,match_mode="points"):
    if match_mode not in ("points","five"): raise ValueError("Formato de partida inválido.")
    if difficulty is not None and difficulty not in bot.LEVELS: raise ValueError('Nível inválido.')
    rid=secrets.token_urlsafe(12); token=secrets.token_urlsafe(24)
    room=dict(match_mode=match_mode,id=rid,tokens=[token,None],score=[0,0],first=RNG.randrange(2),hand_no=0,phase='waiting',event=0,updated=time.time(),difficulty=difficulty,bot_seen=set(),profiles=[profile(player),profile(None)],call={'mode':[None,None],'last':[0,0],'epoch':0,'seq':0,'messages':[[],[]]})
    ROOMS[rid]=room; return room,token

def legal(room,seat):
    if room['phase']!='play' or room['turn']!=seat: return []
    hand=room['hands'][seat]
    if not room['stock'] and room['table']:
        suit=room['table'][0]['card'].split(':')[0]
        matching=[c for c in hand if c.split(':')[0]==suit]
        if matching: return matching
    return list(hand)

def play(room,seat,card):
    if card not in legal(room,seat): raise ValueError('Essa carta não pode ser jogada agora.')
    room['hands'][seat].remove(card); room['table'].append({'seat':seat,'card':card}); room['event']+=1
    if room.get('difficulty') in ('hard','expert'): room['bot_seen'].add(card)
    if len(room['table'])==1: room['turn']=1-seat; return
    w=winner(room['table'],room['trump']); room['trick_winner']=w
    room['captured'][w]+=sum(points(x['card']) for x in room['table']); room['tricks'][w]+=1
    room['ack']=[False,False]; room['phase']='trick'; room['turn']=None
    room['trick_deadline']=time.monotonic()+TRICK_DELAY
    room['last_trick']={'winner':w,'event':room['event'],'cards':[dict(t) for t in room['table']]}

def collect_due(room,now=None):
    if room['phase']!='trick': return False
    if now is None: now=time.monotonic()
    if now<room['trick_deadline']: return False
    room['event']+=1
    w=room['trick_winner']; room['table']=[]; room['trick_winner']=None; room['trick_deadline']=None
    if room['stock']:
        for p in (w,1-w): room['hands'][p]=sort_cards(room['hands'][p]+[room['stock'].pop()])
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
        room['phase']='match_end' if ended else 'hand_end'; room['ack']=[False,False]
        room['next_deadline']=None if ended else now+NEXT_HAND_DELAY
    else: room['phase']='play'; room['turn']=w; room['ack']=[False,False]
    return True

def advance_next_hand(room,now=None):
    if now is None: now=time.monotonic()
    if room['phase']=='hand_end' and room.get('next_deadline') is not None and now>=room['next_deadline']:
        start(room)

def next_hand(room,seat):
    if room['phase']=='hand_end': return
    if room['phase'] not in ('hand_end','match_end'): raise ValueError('A mão ainda não terminou.')
    if room['ack'][seat]: return
    room['ack'][seat]=True; room['event']+=1
    if room.get('difficulty'): room['ack'][1]=True
    if all(room['ack']):
        if room['phase']=='match_end':
            room.update(score=[0,0],hand_no=0)
            begin_dice(room)
        else: start(room)

def advance_bot(room):
    level=room.get('difficulty')
    if level and room['phase']=='play' and room['turn']==1:
        # A estratégia só recebe a mesma informação que o jogador virtual observaria.
        public=view(room,1)
        card=bot.choose(tuple(public['legal']),tuple(dict(t) for t in public['table']),public['trump'],
            tuple(public['hand']),frozenset(room['bot_seen']),public['exposed'],public['stock_count'],
            public['opponent_count'],level,RNG,SUITS,RANKS,POINTS)
        play(room,1,card)

def view(room,seat):
    data={k:room[k] for k in ('id','phase','score','hand_no','event')}; data['seat']=seat; data['match_mode']=room.get('match_mode','points'); data['difficulty']=room.get('difficulty'); data['profiles']=room['profiles']
    if room['phase']=='waiting': return data
    if room.get('dice_previous') is not None: data['dice_previous']=room['dice_previous']
    if room['phase']=='dice':
        data.update(dice_round=room['dice_round'], dice=room['dice'], can_roll=room['dice'][seat] is None)
        return data
    data.update(hand=room['hands'][seat],opponent_count=len(room['hands'][1-seat]),stock_count=len(room['stock']),
        trump=room['trump'],exposed=room['exposed'] if room['stock'] else None,turn=room['turn'],legal=legal(room,seat),
        acknowledged=room['ack'][seat],result=room['result'])
    # Só a última vaza pública (cartas já jogadas e vencedor), para recuperar anúncios perdidos.
    data['table']=room['table']
    data['trick_winner']=room['trick_winner'] if room['phase']=='trick' else None
    data['last_trick']=room['last_trick']
    return data

class Handler(BaseHTTPRequestHandler):
    def log_message(self,fmt,*args): pass # não registar tokens nem endereços de convite
    def send(self,status,data,typ='application/json; charset=utf-8'):
        if isinstance(data,dict): data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status); self.send_header('Content-Type',typ); self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store'); self.send_header('X-Content-Type-Options','nosniff'); self.send_header('Referrer-Policy','no-referrer'); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        path=urlparse(self.path).path
        files={'/':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript; charset=utf-8'),'/ui53.js':('ui53.js','text/javascript; charset=utf-8'),'/effects53.js':('effects53.js','text/javascript; charset=utf-8'),'/style.css':('style.css','text/css; charset=utf-8'),'/locales55.js':('locales55.js','text/javascript; charset=utf-8'),'/enhancements55.js':('enhancements55.js','text/javascript; charset=utf-8'),'/call55.js':('call55.js','text/javascript; charset=utf-8')}
        if path in files:
            name,typ=files[path]; self.send(200,(ROOT/name).read_bytes(),typ)
        elif path=='/admin-feedback': self.send(200,"<!doctype html><html lang=\"pt-PT\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Administração privada</title><h1>Sugestões e críticas</h1><form id=\"login\"><label for=\"key\">Credencial de administrador</label><input id=\"key\" type=\"password\" required autocomplete=\"current-password\"><button>Consultar sugestões</button></form><p id=\"status\" role=\"status\"></p><ol id=\"items\"></ol><script>document.getElementById('login').onsubmit=async e=>{e.preventDefault();const key=document.getElementById('key'),list=document.getElementById('items'),status=document.getElementById('status');list.replaceChildren();try{const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'feedback_list',admin:key.value})});const d=await r.json();if(!r.ok)throw Error(d.error);for(const item of d.items){const li=document.createElement('li');li.textContent=new Date(item.created*1000).toLocaleString('pt-PT')+' — '+item.message;list.append(li);}status.textContent=d.items.length+' mensagens.';}catch(e){status.textContent=e.message;}finally{key.value='';}};</script></html>".encode('utf-8'),'text/html; charset=utf-8')
        elif path=='/feedback-config':
            url=os.environ.get('BISCA_FEEDBACK_FORM_URL','').strip()
            self.send(200,{'url':url if re.fullmatch(r'https://tally\.so/r/[A-Za-z0-9]+',url) else None})
        elif path=='/health': self.send(200,{'ok':True})
        else: self.send(404,{'error':'Página não encontrada.'})
    def do_POST(self):
        if urlparse(self.path).path!='/api': self.send(404,{'error':'Não encontrado.'}); return
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=65536: raise ValueError('Pedido inválido.')
            data=json.loads(self.rfile.read(length)); action=data.get('action')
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
                if action=='create':
                    if len(ROOMS)>=1000: raise ValueError('Servidor cheio. Tenta mais tarde.')
                    difficulty=data.get('difficulty')
                    room,token=new_room(difficulty,data.get('profile'),data.get('match_mode','points'))
                    if difficulty: begin_dice(room)
                    result={'token':token,'state':view(room,0)}
                else:
                    room=ROOMS.get(data.get('room'))
                    if not room: raise ValueError('Mesa inexistente ou expirada.')
                    if action=='join':
                        if room.get('difficulty') or room['tokens'][1] is not None: raise ValueError('Esta mesa já tem dois jogadores.')
                        token=secrets.token_urlsafe(24); room['profiles'][1]=profile(data.get('profile')); room['tokens'][1]=token; begin_dice(room)
                        result={'token':token,'state':view(room,1)}
                    else:
                        token=data.get('token'); seat=next((i for i,t in enumerate(room['tokens']) if t and isinstance(token,str) and secrets.compare_digest(t,token)),None)
                        if seat is None: self.send(403,{'error':'Acesso não autorizado.'}); return
                        if action=='leave':
                            del ROOMS[room['id']]
                            self.send(200,{'left':True}); return
                        if action in ('call_join','call_leave','call_signal','call_poll'):
                            result=call_signal(room,seat,data,now)
                            room['updated']=now
                            self.send(200,result); return
                        collect_due(room)
                        advance_next_hand(room)
                        advance_bot(room)
                        if action=='play': play(room,seat,data.get('card'))
                        elif action=='ack': pass # compatibilidade com clientes antigos; nunca antecipa a recolha
                        elif action=='next': next_hand(room,seat)
                        elif action=='roll': roll_dice(room,seat)
                        elif action=='profile': room['profiles'][seat]=profile(data.get('profile'))
                        elif action!='state': raise ValueError('Ação desconhecida.')
                        advance_bot(room)
                        result={'state':view(room,seat)}
                    room['updated']=now
            self.send(200,result)
        except (ValueError,TypeError,KeyError,AttributeError) as e: self.send(400,{'error':str(e)})
        except Exception: self.send(500,{'error':'Erro interno do servidor.'})

if __name__=='__main__':
    port=int(os.environ.get('PORT','8000')); print(f'Bisca disponível na porta {port}',flush=True)
    ThreadingHTTPServer(('0.0.0.0',port),Handler).serve_forever()


