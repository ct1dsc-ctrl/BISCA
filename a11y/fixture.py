"""One local, disposable two-player table for testing the last trick."""
import json
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server as game

if game.recovery.enabled():
    raise RuntimeError("Run these tests with persistence disabled")
# This test seat has no second browser to send heartbeats.
game.PRESENCE_GRACE = 3600
room,token=game.new_room(match_mode='five')
room['tokens'][1]='local-opponent'
game.begin_dice(room)
room['first']=1
game.start(room)
room.update(hands=[['copas:2','ouros:A'],['ouros:2','espadas:3']],
            turn=1,stock=[],trump='paus',captured=[55,54],tricks=[10,8])
game.play(room,1,'ouros:2')
http=game.BiscaServer(('127.0.0.1',0),game.Handler)
print(json.dumps(dict(port=http.server_port,session=dict(room=room['id'],token=token))),flush=True)
http.serve_forever()
