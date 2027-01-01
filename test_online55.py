"""Tests for authenticated profiles and peer signaling, without camera hardware."""
import json, threading, time, unittest, urllib.request, urllib.error
import server as g

class Online55(unittest.TestCase):
    def setUp(self):
        self.http=g.ThreadingHTTPServer(('127.0.0.1',0),g.Handler)
        threading.Thread(target=self.http.serve_forever,daemon=True).start()
    def tearDown(self):
        self.http.shutdown();self.http.server_close()
        with g.LOCK:
            for room in getattr(self,'rooms',[]):g.ROOMS.pop(room,None)
    def call(self,**args):
        req=urllib.request.Request(f'http://127.0.0.1:{self.http.server_port}/api',data=json.dumps(args).encode(),headers={'Content-Type':'application/json'})
        with urllib.request.urlopen(req,timeout=5) as res:return json.load(res)
    def two(self):
        a=self.call(action='create',profile={'name':'Manuel','photo':'data:image/jpeg;base64,/9j/2Q==','lang':'pt-PT'})
        rid=a['state']['id'];self.rooms=[rid]
        b=self.call(action='join',room=rid,profile={'name':'Filho','lang':'ja'})
        return ({'room':rid,'token':a['token']},{'room':rid,'token':b['token']})
    def test_profile_privacy_and_resume(self):
        a,b=self.two()
        original=self.call(action='state',**a)['state']
        self.assertEqual(original['profiles'][0]['name'],'Manuel')
        self.assertEqual(original['profiles'][1]['lang'],'ja')
        self.assertEqual(self.call(action='state',**b)['state']['profiles'],original['profiles'])
        with self.assertRaises(urllib.error.HTTPError) as err:self.call(action='state',room=a['room'],token='invalid')
        self.assertEqual(err.exception.code,403)
        self.assertNotIn('tokens',original);self.assertNotIn('hands',original)
        time.sleep(.1)
        self.assertEqual(self.call(action='state',**a)['state'],original)
        # HTML-like names are data, never server-generated markup.
        self.call(action='profile',**b,profile={'name':'<b>Olá</b>','lang':'ar'})
        self.assertEqual(self.call(action='state',**a)['state']['profiles'][1]['name'],'<b>Olá</b>')
    def test_authenticated_presence(self):
        a,b=self.two()
        original=self.call(action='state',**a)['state']
        self.assertFalse(original['opponent_away'])
        with g.LOCK:
            room=g.ROOMS[a['room']]
            room['_seen'][1]-=g.PRESENCE_GRACE+1
            self.assertNotIn('_seen',g.recovery.encode(room))
        away=self.call(action='state',**a)['state']
        self.assertTrue(away['opponent_away'])
        self.assertNotIn('_seen',away)
        self.assertEqual(away['event'],original['event'])
        self.assertFalse(self.call(action='state',**b)['state']['opponent_away'])
        self.assertFalse(self.call(action='state',**a)['state']['opponent_away'])

    def test_scoresheet_and_recovery(self):
        a,b=self.two()
        with g.LOCK:
            r=g.ROOMS[a['room']]
            r['match_mode']='five'
            for n,pair in enumerate(([60,60],[90,30],[21,99],[120,0],[0,120]),1):
                g.start(r)
                r.update(phase='trick',trick_deadline=0,trick_winner=int(pair[1]>pair[0]),
                         stock=[],hands=[[],[]],captured=pair)
                self.assertTrue(g.collect_due(r))
                self.assertFalse(g.collect_due(r))
                self.assertEqual(len(r['scoresheet']),n)
                self.assertEqual(r['scoresheet'][-1],dict(number=n,points=pair,gained=list(map(g.award,pair))))
            self.assertEqual(r['phase'],'match_end')
            self.assertEqual(r['score'],[5,6])
            snap=g.recovery.decode(json.loads(json.dumps(g.recovery.encode(r))))
            self.assertEqual(g.view(snap,1)['scoresheet'],r['scoresheet'])
            del snap['scoresheet']
            self.assertEqual(g.view(snap,0)['scoresheet'],r['scoresheet'][-1:])
        self.assertEqual(self.call(action='state',**a)['state']['scoresheet'],
                         self.call(action='state',**b)['state']['scoresheet'])
        self.call(action='next',**a)
        self.assertEqual(self.call(action='next',**b)['state']['scoresheet'],[])

    def test_one_player_starts_the_next_hand(self):
        a,b=self.two()
        with g.LOCK:
            r=g.ROOMS[a['room']]
            r['match_mode']='five'
            g.start(r)
        for n,player in enumerate([b,a,b,a],1):
            with g.LOCK:
                lead=r['turn']
                r.update(phase='trick',trick_deadline=0,trick_winner=0,
                         stock=[],hands=[[],[]],captured=[90,30])
            ended=self.call(action='state',**a)['state']
            self.assertEqual(ended['phase'],'hand_end')
            self.assertEqual(ended['score'],[n,0])
            with g.LOCK:
                snap=dict(g.recovery.encode(r),next_deadline=0)
                r=g.ROOMS[a['room']]=g.recovery.decode(snap)
            for peer in (a,b):
                held=self.call(action='state',**peer)['state']
                self.assertEqual(held['phase'],'hand_end')
                self.assertEqual(held['result'],ended['result'])
            cmd=dict(action='next',hand_no=n,match_id=ended['match_id'])
            if n==1:
                self.call(action='pause',choice='request',**a)
                self.call(action='pause',choice='accept',**b)
                self.assertEqual(self.call(**cmd,**a)['state']['phase'],'hand_end')
                self.call(action='pause',choice='request',**b)
                self.call(action='pause',choice='accept',**a)
            else:
                self.assertEqual(self.call(**old,**a)['state']['phase'],'hand_end')
            old=cmd
            started=self.call(**cmd,**player)['state']
            self.assertEqual((started['phase'],started['hand_no'],started['turn']),('play',n+1,1-lead))
            self.assertIsNone(started['result'])
            self.assertEqual(started['scoresheet'],ended['scoresheet'])
            for peer in (a,b):
                replay=self.call(**cmd,**peer)['state']
                self.assertEqual(replay['event'],started['event'])
                self.assertEqual(replay['score'],[n,0])
        with g.LOCK:
            r.update(phase='trick',trick_deadline=0,trick_winner=1,
                     stock=[],hands=[[],[]],captured=[0,120])
        final=self.call(**old,**b)['state']
        self.assertEqual(final['phase'],'match_end')
        self.assertFalse(final['acknowledged'] or final['rematch_pending'])

    def test_invalid_profiles(self):
        for bad in [{'name':'x'*41},{'photo':'https://example.com/image.jpg'},{'photo':'data:image/svg+xml;base64,abc'},{'lang':'broken'}]:
            with self.assertRaises(urllib.error.HTTPError):self.call(action='create',profile=bad)
    def test_signals_opt_in_ack_and_termination(self):
        a,b=self.two()
        initial=self.call(action='state',**a)['state']['event']
        r=self.call(action='call_join',mode='video',**a)['call']
        self.assertEqual(r['modes'],['video',None])
        self.assertEqual(self.call(action='call_poll',**b)['call']['modes'],['video',None])
        r=self.call(action='call_join',mode='audio',**b)['call'];ep=r['epoch']
        self.assertEqual(r['modes'],['video','audio'])
        msg={'type':'offer','sdp':'v=0'}
        self.call(action='call_signal',epoch=ep,message=msg,**a)
        self.assertEqual(self.call(action='call_poll',epoch=ep,**a)['call']['messages'],[])
        received=self.call(action='call_poll',epoch=ep,**b)['call']['messages']
        self.assertEqual(received[0]['message'],msg)
        self.assertEqual(self.call(action='call_poll',epoch=ep,**b)['call']['messages'],received)
        self.assertEqual(self.call(action='call_poll',epoch=ep,ack=received[0]['id'],**b)['call']['messages'],[])
        self.call(action='call_signal',epoch=ep,message={'type':'answer','sdp':'v=0'},**b)
        with self.assertRaises(urllib.error.HTTPError):self.call(action='call_signal',epoch=ep,message={'type':'offer','sdp':'v=0'},**b)
        self.assertEqual(self.call(action='state',**a)['state']['event'],initial)
        r=self.call(action='call_leave',**a)['call'];self.assertEqual(r['modes'],[None,None])
        self.assertEqual(self.call(action='call_poll',**b)['call']['modes'],[None,None])
        self.assertEqual(self.call(action='call_poll',**b)['call']['messages'],[])
    def test_reliable_signaling_and_restart(self):
        a,b=self.two()
        def poll(auth,ep,**kw):
            return self.call(action='call_poll',epoch=ep,**auth,**kw)['call']
        def signal(ep,**kw):
            return self.call(action='call_signal',epoch=ep,signal_no=1,**a,**kw)
        first=self.call(action='call_join',mode='video',**b)['call']['epoch']
        self.assertEqual(poll(a,first,retry='manual')['modes'],[None,'video'])
        ep=self.call(action='call_join',mode='video',accept_epoch=first,**a)['call']['epoch']
        msg={'type':'offer','sdp':'v=0'+'x'*18000}
        signal(ep,message=msg)
        signal(ep,message=msg)
        pending=poll(b,ep)['messages']
        self.assertEqual([m['message'] for m in pending],[msg])
        poll(b,ep,ack=pending[0]['id'])
        signal(ep,message=msg)
        self.assertFalse(poll(b,ep)['messages'])
        retried=poll(a,ep,retry='auto')
        self.assertEqual((retried['epoch'],retried['attempt'],retried['modes']),(ep+1,1,['video','video']))
        self.assertEqual(poll(b,ep,retry='auto'),retried)
        self.assertEqual(poll(b,ep+1,retry='auto'),retried)
        signal(ep,message=msg)
        self.assertFalse(poll(b,ep+1)['messages'])
        signal(ep+1,message=msg)
        self.assertEqual(len(poll(b,ep+1)['messages']),1)
        manual=poll(b,ep+1,retry='manual')
        self.assertEqual((manual['epoch'],manual['messages']),(ep+2,[]))
        self.call(action='call_leave',**a)
        self.assertEqual(poll(b,ep+2,retry='manual')['modes'],[None,None])

    def test_stale_cancel_and_late_accept(self):
        a,b=self.two()
        e=self.call(action='call_join',mode='video',**b)['call']['epoch']
        cancelled=self.call(action='call_leave',accept_epoch=e,**a)['call']
        self.assertEqual(cancelled['modes'],[None,None])
        current=self.call(action='call_join',mode='audio',**b)['call']
        with self.assertRaises(urllib.error.HTTPError):
            self.call(action='call_join',mode='video',accept_epoch=e,**a)
        self.assertEqual(self.call(action='call_leave',accept_epoch=e,**a)['call'],current)
        self.assertEqual(self.call(action='call_join',mode='audio',accept_epoch=current['epoch'],**a)['call']['modes'],['audio','audio'])
        self.assertEqual(self.call(action='call_leave',accept_epoch=e,**a)['call']['modes'],['audio','audio'])

    def test_signaling_bounds_and_timeout(self):
        a,b=self.two()
        self.call(action='call_join',mode='audio',**a)
        ep=self.call(action='call_join',mode='audio',**b)['call']['epoch']
        for msg,num in [({'type':'offer','sdp':'x'*51000},1),
                        ({'type':'candidate','candidate':{'candidate':'x'*9300}},2),
                        ({'type':'offer','sdp':'v=0'},False)]:
            with self.assertRaises(urllib.error.HTTPError) as err:
                self.call(action='call_signal',epoch=ep,signal_no=num,message=msg,**a)
            self.assertEqual(err.exception.code,400)
        self.assertFalse(self.call(action='call_poll',epoch=ep,**b)['call']['messages'])
        with g.LOCK:g.ROOMS[a['room']]['call']['last'][1]-=21
        self.assertEqual(self.call(action='call_poll',epoch=ep,retry='auto',**a)['call']['modes'],[None,None])

    def test_relay_after_first_direct_attempt(self):
        a,b=self.two()
        def poll(auth,ep,**kw):
            return self.call(action='call_poll',epoch=ep,relay_capable=True,**auth,**kw)['call']
        for mode,compatible,consent in [('video',True,True),('audio',True,True),
                                        ('video',False,True),('audio',True,False)]:
            offer=self.call(action='call_join',mode=mode,auto_relay=True,first_relay=True,**a)['call']
            joined=self.call(action='call_join',mode=mode,accept_epoch=offer['epoch'],
                             auto_relay=consent,first_relay=compatible,**b)['call']
            ep=joined['epoch']
            self.assertEqual(bool(joined.get('first_relay')),compatible and consent)
            self.assertNotIn('switch_relay',poll(a,ep,request_auto=True))
            result=poll(b,ep,first_relay=True,auto_relay=True,request_auto=True)
            self.assertEqual(bool(result.get('switch_relay')),compatible and consent)
            if compatible and consent:
                # A late retry must not undo the switch already decided for both.
                late=poll(a,ep,retry='auto')
                self.assertEqual((late['epoch'],late['attempt'],late['switch_relay']),(ep,0,True))
                manual=poll(a,ep,retry='manual')
                self.assertNotIn('auto_relay',manual)
                self.assertNotIn('switch_relay',poll(b,manual['epoch'],request_auto=True))
            else:
                next_ep=poll(a,ep,retry='auto')['epoch']
                self.assertEqual(next_ep,ep+1)
                self.assertEqual(bool(poll(b,next_ep,request_auto=True).get('switch_relay')),consent)
            self.call(action='call_leave',**a)
            self.assertNotIn('switch_relay',poll(b,ep,request_auto=True))

    def test_auto_relay_consent_and_retry(self):
        a,b=self.two()
        def join():
            invite=self.call(action='call_join',mode='video',auto_relay=True,**a)['call']
            self.assertNotIn('auto_relay',invite)
            return self.call(action='call_join',mode='video',accept_epoch=invite['epoch'],auto_relay=True,**b)['call']['epoch']
        def poll(auth,ep,**kw):
            return self.call(action='call_poll',epoch=ep,relay_capable=True,**auth,**kw)['call']
        first=join()
        poll(a,first)
        self.assertNotIn('switch_relay',poll(b,first,request_auto=True))
        second=poll(a,first,retry='auto')['epoch']
        self.assertNotIn('switch_relay',poll(b,first,request_auto=True))
        self.assertTrue(poll(b,second,request_auto=True)['switch_relay'])
        self.assertTrue(poll(a,second)['switch_relay'])
        key=g.base64.b64encode(b'\x04'+b'a'*64).decode()
        self.assertNotIn('relay',poll(b,second,relay_key=key))
        self.assertIn('relay',poll(b,second,relay_key=key,auto_key=True))
        self.assertNotIn('switch_relay',poll(a,second,cancel_auto=True))
        self.assertNotIn('relay',poll(b,second,relay_key=key,auto_key=True,request_auto=True))
        self.assertIn('relay',poll(a,second,relay_key=key))
        self.call(action='call_leave',**b)
        self.assertNotIn('relay',poll(a,second,request_auto=True))
        # A previous call cannot authorise the next, even with a late poll.
        invite=self.call(action='call_join',mode='video',auto_relay=True,**b)['call']
        ep=self.call(action='call_join',mode='video',accept_epoch=invite['epoch'],**a)['call']['epoch']
        poll(a,ep)
        ep=poll(b,ep,retry='auto')['epoch']
        self.assertNotIn('switch_relay',poll(a,ep,auto_relay=True,request_auto=True))
        self.assertNotIn('switch_relay',poll(b,second,request_auto=True))
        self.assertNotIn('relay',poll(b,ep,auto_key=True,relay_key=key))

    def test_auto_relay_requires_two_matching_modes_and_capabilities(self):
        a,b=self.two()
        for audio,capable in [(True,True),(False,False)]:
            self.call(action='call_join',mode='video',auto_relay=True,**a)
            ep=self.call(action='call_join',mode='audio' if audio else 'video',auto_relay=True,**b)['call']['epoch']
            self.call(action='call_poll',epoch=ep,relay_capable=capable,**b)
            ep=self.call(action='call_poll',epoch=ep,retry='auto',**a)['call']['epoch']
            result=self.call(action='call_poll',epoch=ep,request_auto=True,relay_capable=True,**a)['call']
            self.assertNotIn('switch_relay',result)
            self.call(action='call_leave',**a)

    def relay_pair(self):
        a,b=self.two()
        self.call(action='call_join',mode='video',**b)
        ep=self.call(action='call_join',mode='video',**a)['call']['epoch']
        def poll(auth,**kw):
            return self.call(action='call_poll',epoch=ep,relay_capable=True,**auth,**kw)['call']
        self.assertNotIn('relay_capable',poll(a))
        self.assertTrue(poll(b)['relay_capable'])
        keys=[g.base64.b64encode(bytes([4])+bytes([n])*64).decode() for n in (1,2)]
        relay=poll(a,relay_key=keys[0])['relay']
        self.assertTrue(relay['mine'])
        self.assertIsNone(relay['key'])
        link=relay['id']
        def exchange(auth,n,**kw):
            data=dict(action='call_relay',epoch=ep,link=link,seq=n,packet='Q'*64)
            data.update(kw)
            return self.call(**auth,**data)['call']['packets']
        with self.assertRaises(urllib.error.HTTPError): exchange(a,1)
        self.assertFalse(poll(b)['relay']['mine'])
        self.assertEqual(poll(b,relay_key=keys[1])['relay']['key'],keys[0])
        self.assertEqual(poll(a)['relay']['key'],keys[1])
        return a,b,poll,exchange,link

    def test_relay_private_bounded_and_ephemeral(self):
        a,b,poll,exchange,link=self.relay_pair()
        self.assertEqual(exchange(a,1),[])
        self.assertEqual(exchange(a,1),[])
        self.assertNotIn('relay',json.dumps(self.call(action='state',**a)))
        with g.LOCK:
            r=g.ROOMS[a['room']]
            self.assertNotIn('call',g.recovery.encode(r))
            self.assertNotIn(link,json.dumps(g.recovery.encode(r)))
            self.assertEqual(len(r['call']['relay']['queue'][1]),1)
        self.assertEqual(exchange(b,1),[[1,'Q'*64]])
        self.assertEqual(exchange(b,1),[])
        self.assertEqual(exchange(a,1),[[1,'Q'*64]])
        for i in range(2,7):
            with g.LOCK:g.ROOMS[a['room']]['call']['relay']['sent'][0]=0
            exchange(a,i)
        with g.LOCK:
            call=g.ROOMS[a['room']]['call']
            self.assertEqual([x[1] for x in call['relay']['queue'][1]],[4,5,6])
            g.expire_relay(call,time.time()+1)
            self.assertEqual(call['relay']['queue'],[[],[]])
        self.call(action='call_leave',**b)
        self.assertNotIn('relay',poll(a))
        with self.assertRaises(urllib.error.HTTPError): exchange(a,8)

    def test_relay_rejects_bad_auth_stale_traffic_and_invalid_blocks(self):
        a,b,poll,exchange,link=self.relay_pair()
        with self.assertRaises(urllib.error.HTTPError) as err:
            exchange(dict(a,token='wrong'),1)
        self.assertEqual(err.exception.code,403)
        for kw in [dict(epoch=-1),dict(link='old'),dict(seq=True),dict(seq=0),
                   dict(packet='?'),dict(packet='a'*32772),dict(packet='!'*32)]:
            with self.assertRaises(urllib.error.HTTPError) as err:
                exchange(a,1,**kw)
            self.assertEqual(err.exception.code,400)
        self.assertNotIn('relay',poll(b,retry='manual'))
        with self.assertRaises(urllib.error.HTTPError): exchange(a,1)

    def test_relay_revocation_and_disappearance(self):
        a,b,poll,exchange,link=self.relay_pair()
        self.assertNotIn('relay',poll(a,cancel_relay=link))
        with self.assertRaises(urllib.error.HTTPError): exchange(b,1)
        self.assertNotIn('relay',poll(b))
        key=g.base64.b64encode(bytes([4])+bytes(64)).decode()
        ident=poll(b,relay_key=key)['relay']['id']
        self.assertNotEqual(ident,link)
        with g.LOCK:
            call=g.ROOMS[a['room']]['call']
            call['relay']['created']-=61
            g.expire_relay(call,time.time())
            self.assertNotIn('relay',call)
        self.assertNotIn('relay',poll(a))

    def test_no_call_to_computer(self):
        a=self.call(action='create',difficulty='medium');self.rooms=[a['state']['id']]
        with self.assertRaises(urllib.error.HTTPError):self.call(action='call_join',room=a['state']['id'],token=a['token'],mode='video')
if __name__=='__main__':unittest.main()
