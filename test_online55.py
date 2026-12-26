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
    def test_no_call_to_computer(self):
        a=self.call(action='create',difficulty='medium');self.rooms=[a['state']['id']]
        with self.assertRaises(urllib.error.HTTPError):self.call(action='call_join',room=a['state']['id'],token=a['token'],mode='video')
if __name__=='__main__':unittest.main()
