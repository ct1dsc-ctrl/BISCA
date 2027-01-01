import unittest, threading, json, urllib.request, urllib.error
import server as g

class TestBisca(unittest.TestCase):
    def test_rules(self):
        self.assertEqual([g.award(x) for x in [0,60,61,90,91,119,120]],[0,0,1,1,2,2,4])
        self.assertEqual(g.sort_cards(['paus:2','copas:A','copas:2','espadas:7','ouros:R']),['copas:2','copas:A','ouros:R','espadas:7','paus:2'])
        def win(a,b,trump): return g.winner([{'seat':0,'card':a},{'seat':1,'card':b}],trump)
        self.assertEqual(win('copas:A','copas:7','paus'),0)
        self.assertEqual(win('copas:2','paus:2','paus'),1)
        self.assertEqual(win('copas:2','ouros:A','paus'),0)
        r={'phase':'play','turn':1,'hands':[[],['copas:2','copas:A','paus:A']], 'stock':[], 'table':[{'seat':0,'card':'copas:R'}]}
        self.assertEqual(g.legal(r,1),['copas:2','copas:A'])
        r['table'][0]['card']='ouros:A'; self.assertEqual(g.legal(r,1),r['hands'][1]);r['stock']=['espadas:A'];r['table'][0]['card']='copas:R';self.assertEqual(g.legal(r,1),r['hands'][1])
    def test_matches(self):
        for _ in range(100):
            r,t=g.new_room();g.begin_dice(r);g.start(r);lead=r['turn'];hand_count=0
            while r['phase']!='match_end':
                self.assertLess(hand_count,30);self.assertEqual(r['turn'],lead if hand_count%2==0 else 1-lead)
                self.assertEqual(len(r['stock']),22);self.assertEqual([len(h) for h in r['hands']],[9,9]);played=set();hand_count+=1
                for i in range(20):
                    for _ in range(2):
                        seat=r['turn'];c=g.RNG.choice(g.legal(r,seat));self.assertNotIn(c,played);played.add(c);g.play(r,seat,c)
                    w=r['trick_winner'];deadline=r['trick_deadline'];self.assertEqual(len(g.view(r,0)['table']),2);self.assertFalse(g.collect_due(r,deadline-0.01));self.assertEqual(len(g.view(r,1)['table']),2);self.assertTrue(g.collect_due(r,deadline));self.assertFalse(g.collect_due(r,deadline));self.assertEqual(g.view(r,0)['last_trick']['winner'],w)
                    self.assertEqual(g.view(r,0)['table'],[]);self.assertEqual(g.view(r,1)['table'],[])
                    if r['phase'] in ('hand_end','match_end'):break
                    self.assertEqual(r['turn'],w)
                self.assertEqual(sum(map(g.points,played)),120);self.assertEqual(sum(r['result']['points']),120)
                self.assertEqual(r['result']['early'],len(played)<40)
                if r['phase']=='hand_end':g.next_hand(r,hand_count%2)
            self.assertGreaterEqual(max(r['score']),5)
    def test_bot_matches(self):
        for level in g.bot.LEVELS:
            for _ in range(3 if level=='expert' else 10):
                r,_=g.new_room(level); g.begin_dice(r);g.start(r); g.advance_bot(r)
                for hand in range(40):
                    for i in range(20):
                        if r['phase']=='play':
                            self.assertEqual(r['turn'],0)
                            g.play(r,0,g.RNG.choice(g.legal(r,0)));g.advance_bot(r)
                        self.assertEqual(r['phase'],'trick')
                        self.assertEqual(len(r['table']),2)
                        g.collect_due(r,r['trick_deadline']);g.advance_bot(r)
                        if r['phase'] in ('hand_end','match_end'):break
                    self.assertEqual(sum(r['result']['points']),120)
                    self.assertNotIn('bot_seen',g.view(r,0))
                    self.assertNotIn('hands',g.view(r,0))
                    if r['phase']=='match_end': break
                    g.next_hand(r,0);g.advance_bot(r)
                    self.assertEqual(r['phase'],'play')
                self.assertEqual(r['phase'],'match_end')
                g.next_hand(r,0);g.advance_bot(r)
                self.assertEqual(r['score'],[0,0])
                self.assertEqual(r['phase'],'dice')
                while r['phase']=='dice':g.roll_dice(r,0)
                g.advance_bot(r)
                self.assertEqual(r['phase'],'play')
                g.ROOMS.pop(r['id'],None)
    def test_fixed_five_games(self):
        for trial in range(3):
            r,_=g.new_room(match_mode='five');g.begin_dice(r)
            while r['phase']=='dice':
                g.roll_dice(r,0);g.roll_dice(r,1)
            first=r['turn']
            for hand in range(5):
                self.assertEqual(r['turn'],first if hand%2==0 else 1-first)
                for _ in range(20):
                    for _ in range(2):
                        seat=r['turn'];g.play(r,seat,g.legal(r,seat)[0])
                    g.collect_due(r,r['trick_deadline'])
                    if r['phase'] in ('hand_end','match_end'):break
                self.assertEqual(r['phase'],'match_end' if hand==4 else 'hand_end')
                self.assertEqual(sum(r['result']['points']),120)
                self.assertEqual(g.view(r,0)['match_mode'],'five')
                if hand<4:g.next_hand(r,0)
    def test_early_hand_end_and_delay(self):
        from unittest.mock import patch
        self.assertEqual(g.TRICK_DELAY,4.0)
        def scenario(points_before,stock,remaining):
            r,_=g.new_room()
            g.begin_dice(r);g.start(r)
            r.update(stock=list(stock), hands=[['copas:7',remaining[0]],['copas:A',remaining[1]]],
                     captured=list(points_before),table=[],trump='copas',turn=0)
            with patch.object(g.time,'monotonic',return_value=100):
                g.play(r,0,'copas:7');g.play(r,1,'copas:A')
            self.assertEqual(r['trick_deadline'],104)
            self.assertFalse(g.collect_due(r,103.999))
            self.assertEqual(len(r['table']),2)
            self.assertTrue(g.collect_due(r,104))
            return r
        for before,expected in [([99,0],[99,21]),([0,99],[0,120]),([60,39],[60,60])]:
            r=scenario(before,[],['ouros:2','paus:3'])
            self.assertEqual(r['phase'],'hand_end')
            self.assertEqual(r['result'],{'points':expected,'gained':list(map(g.award,expected)),'early':True})
            self.assertEqual(r['hands'],[[],[]])
            for seat in (0,1):
                public=g.view(r,seat)
                self.assertEqual(public['hand'],[])
                self.assertEqual(public['opponent_count'],0)
                self.assertNotIn('hands',public)
            self.assertFalse(g.collect_due(r,105))
        # A positive-value remaining card must still be contested.
        r=scenario([97,0],[],['ouros:D','paus:3'])
        self.assertEqual(r['phase'],'play');self.assertIsNone(r['result'])
        # Even if the remaining stock has only zero-point cards, play continues until empty.
        r=scenario([99,0],['espadas:2','paus:4','espadas:3','paus:5'],['ouros:2','paus:3'])
        self.assertEqual(r['phase'],'play');self.assertEqual(len(r['stock']),2)
 
    def test_bot_observation_boundary(self):
        from unittest.mock import patch
        for level in ('hard','expert'):
            r,_=g.new_room(level);g.begin_dice(r);g.start(r)
            r['turn']=1
            with patch.object(g.bot,'choose',return_value=g.legal(r,1)[0]) as choose:
                g.advance_bot(r)
                args=choose.call_args.args
                self.assertEqual(set(args[0]),set(args[3]))
                self.assertEqual(args[4],frozenset())
                self.assertEqual(args[5],r['exposed'])
                self.assertFalse(set(args[3]) & set(r['hands'][0]))
                self.assertEqual(len(args),13)
                self.assertEqual(r['bot_seen'],{args[0][0]})
            g.ROOMS.pop(r['id'],None)
    def test_expert_exact_endgame(self):
        # Independent brute-force reference using the real game's winner rule.
        import random
        rng=random.Random(541)
        deck=[f'{s}:{r}' for s in g.SUITS for r in g.RANKS]
        def legal_cards(hand,lead):
            matching=[c for c in hand if lead and c.split(':')[0]==lead.split(':')[0]]
            return matching or hand
        def search(hands,turn,lead,trump):
            if not hands[turn]:return 0
            values=[evaluate(c,hands,turn,lead,trump) for c in legal_cards(hands[turn],lead)]
            return (max if turn==0 else min)(values)
        def evaluate(c,hands,turn,lead,trump):
            h=[list(a) for a in hands];h[turn].remove(c)
            if lead is None:return search(h,1-turn,c,trump)
            w=g.winner([{'seat':1-turn,'card':lead},{'seat':turn,'card':c}],trump)
            return (g.points(lead)+g.points(c))*(1 if w==0 else -1)+search(h,w,None,trump)
        for responding in (False,True):
            for _ in range(20):
                sample=rng.sample(deck,6);a=sample[:3];b=sample[3:]
                lead=b.pop() if responding else None
                table=[{'seat':1,'card':lead}] if lead else []
                seen=set(deck)-set(a)-set(b)
                trump=rng.choice(g.SUITS);legal=legal_cards(a,lead)
                actual=g.bot.choose(tuple(legal),tuple(table),trump,tuple(a),frozenset(seen),None,0,len(b),'expert',rng,g.SUITS,g.RANKS,g.POINTS)
                optimum=max(evaluate(c,[a,b],0,lead,trump) for c in legal)
                self.assertEqual(evaluate(actual,[a,b],0,lead,trump),optimum)
    def test_expert_sampled_world_and_privacy(self):
        import random
        r,_=g.new_room('expert');g.begin_dice(r);g.start(r);r['turn']=1
        public=g.view(r,1)
        from unittest.mock import patch
        def choose():
            observed=g.view(r,1)
            with patch.object(g.bot.expert,'SEARCH_SECONDS',5):
                return g.bot.choose(tuple(observed['legal']),tuple(observed['table']),observed['trump'],tuple(observed['hand']),
                    frozenset(r['bot_seen']),observed['exposed'],observed['stock_count'],observed['opponent_count'],'expert',random.Random(55),g.SUITS,g.RANKS,g.POINTS)
        first=choose()
        self.assertIn(first,public['legal'])
        # Swap two hidden cards without changing public information: the decision must not change.
        r['hands'][0][0],r['stock'][1]=r['stock'][1],r['hands'][0][0]
        self.assertEqual(g.view(r,1),public)
        self.assertEqual(choose(),first)
        self.assertNotIn('bot_seen',g.view(r,0))
        g.ROOMS.pop(r['id'],None)
    def test_bot_http(self):
        http=g.ThreadingHTTPServer(('127.0.0.1',0),g.Handler)
        threading.Thread(target=http.serve_forever,daemon=True).start()
        def call(**args):
            req=urllib.request.Request(f'http://127.0.0.1:{http.server_port}/api',data=json.dumps(args).encode(),headers={'Content-Type':'application/json'})
            with urllib.request.urlopen(req) as res:return json.load(res)
        try:
            with self.assertRaises(urllib.error.HTTPError):call(action='create',difficulty='invalid')
            a=call(action='create',difficulty='hard');rid=a['state']['id'];token=a['token']
            self.assertEqual(a['state']['difficulty'],'hard')
            while a['state']['phase']=='dice':a=call(action='roll',room=rid,token=token)
            self.assertEqual(a['state']['turn'],0)
            with self.assertRaises(urllib.error.HTTPError):call(action='join',room=rid)
            for _ in range(20):
                s=call(action='state',room=rid,token=token)['state']
                if s['phase'] in ('hand_end','match_end'):break
                self.assertEqual(s['turn'],0)
                s=call(action='play',room=rid,token=token,card=s['legal'][0])['state']
                self.assertEqual(s['phase'],'trick')
                with g.LOCK:g.ROOMS[rid]['trick_deadline']=0
            s=call(action='state',room=rid,token=token)['state']
            self.assertEqual(sum(s['result']['points']),120)
            self.assertEqual(s['phase'],'hand_end')
            self.assertEqual(call(action='state',room=rid,token=token)['state'],s)
            s=call(action='next',room=rid,token=token,match_id=s['match_id'],hand_no=s['hand_no'])['state']
            self.assertEqual(s['phase'],'play')
            self.assertEqual(s['turn'],0)
        finally:http.shutdown();http.server_close()
    def test_leave_http(self):
        http=g.ThreadingHTTPServer(('127.0.0.1',0),g.Handler)
        threading.Thread(target=http.serve_forever,daemon=True).start()
        def call(**args):
            req=urllib.request.Request(f'http://127.0.0.1:{http.server_port}/api',data=json.dumps(args).encode(),headers={'Content-Type':'application/json'})
            with urllib.request.urlopen(req) as res:return json.load(res)
        try:
            for difficulty in ('easy','medium','hard','expert',None):
                a=call(action='create',difficulty=difficulty)
                rid=a['state']['id']; token=a['token']
                b=call(action='join',room=rid) if difficulty is None else None
                with self.assertRaises(urllib.error.HTTPError) as err:call(action='leave',room=rid,token='wrong')
                self.assertEqual(err.exception.code,403)
                self.assertIn(rid,g.ROOMS)
                self.assertEqual(call(action='leave',room=rid,token=token),{'left':True})
                self.assertNotIn(rid,g.ROOMS)
                for t in [token]+([b['token']] if b else []):
                    with self.assertRaises(urllib.error.HTTPError):call(action='state',room=rid,token=t)
            a=call(action='create')
            self.assertEqual(call(action='leave',room=a['state']['id'],token=a['token']),{'left':True})
            self.assertEqual(call(action='create',difficulty='easy')['state']['difficulty'],'easy')
        finally:http.shutdown();http.server_close()
    def test_http(self):
        http=g.ThreadingHTTPServer(('127.0.0.1',0),g.Handler);thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
        url=f'http://127.0.0.1:{http.server_port}'
        def call(**args):
            req=urllib.request.Request(url+'/api',data=json.dumps(args).encode(),headers={'Content-Type':'application/json'});
            with urllib.request.urlopen(req) as res:return json.load(res)
        try:
            self.assertIn(b'Bisca de Nove',urllib.request.urlopen(url).read())
            a=call(action='create');rid=a['state']['id'];b=call(action='join',room=rid);ta,tb=a['token'],b['token']
            while b['state']['phase']=='dice':
                call(action='roll',room=rid,token=ta)
                b=call(action='roll',room=rid,token=tb)
            a=call(action='state',room=rid,token=ta)|{'token':ta};b=b|{'token':tb}
            self.assertEqual(len(a['state']['hand']),9);self.assertEqual(len(b['state']['hand']),9);self.assertFalse(set(a['state']['hand'])&set(b['state']['hand']))
            self.assertNotIn('captured',a['state']);self.assertNotIn('hands',b['state']);self.assertNotIn('tokens',b['state']);self.assertNotIn('stock',a['state'])
            with self.assertRaises(urllib.error.HTTPError):call(action='join',room=rid)
            with self.assertRaises(urllib.error.HTTPError):call(action='state',room=rid,token='wrong')
            current=a if a['state']['turn']==0 else b; other=b if current is a else a
            card=current['state']['legal'][0];call(action='play',room=rid,token=current['token'],card=card)
            next_state=call(action='state',room=rid,token=other['token'])['state'];self.assertEqual(next_state['table'][0]['card'],card)
            call(action='play',room=rid,token=other['token'],card=next_state['legal'][0]);call(action='ack',room=rid,token=current['token']);self.assertEqual(len(call(action='state',room=rid,token=current['token'])['state']['table']),2)
            with g.LOCK: g.ROOMS[rid]['trick_deadline']=0
            self.assertEqual(call(action='state',room=rid,token=other['token'])['state']['stock_count'],20)
            self.assertEqual(call(action='state',room=rid,token=current['token'])['state']['table'],[])
            self.assertEqual(call(action='state',room=rid,token=other['token'])['state']['table'],[])
        finally:http.shutdown();http.server_close()

if __name__=='__main__':unittest.main()


