"""Desktop Safari and Chrome with generated audio and video. Uses a local game server only."""
import os
import json
import shutil
import subprocess
import time
import platform
import tempfile
from contextlib import ExitStack


def boot_iphone():
    """Wait for a specific iOS Simulator before SafariDriver's own short timeout."""
    devices = json.loads(subprocess.check_output(
        ['xcrun', 'simctl', 'list', 'devices', 'available', '-j'], timeout=30
    ))['devices']
    available = []
    for runtime, entries in devices.items():
        if '.iOS-' not in runtime:
            continue
        version = tuple(map(int, runtime.split('.iOS-')[1].split('-')))
        for dev in entries:
            if dev['name'].startswith('iPhone') and dev.get('isAvailable', True):
                available.append((dev['state'] == 'Booted', version, dev['name'], dev['udid']))
    if not available:
        raise RuntimeError('No iPhone simulator installed on this runner')
    booted, version, name, udid = max(available)
    print('Preparing', name, 'iOS', '.'.join(map(str, version)), flush=True)
    if not booted:
        subprocess.run(['xcrun', 'simctl', 'boot', udid], check=True, timeout=90)
    subprocess.run(['open', '-a', 'Simulator', '--args', '-CurrentDeviceUDID', udid],
                   check=True, timeout=30)
    # First-boot migrations on the Intel runner can take several minutes.
    # Wait for the OS, independently of SafariDriver's session timeout.
    subprocess.run(['xcrun', 'simctl', 'bootstatus', udid, '-b'], check=True, timeout=480)
    for attempt in range(3):
        try:
            subprocess.run(['xcrun', 'simctl', 'openurl', udid, 'http://127.0.0.1:8000/health'],
                           check=True, timeout=180)
            break
        except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as exc:
            print('Safari launch attempt', attempt + 1, 'failed:', exc, flush=True)
            if attempt == 2:
                raise
            time.sleep(15)
    print('Simulator booted, Safari launch requested', flush=True)
    return udid


def main():
    from selenium import webdriver
    from selenium.webdriver.chrome.service import Service
    from selenium.webdriver.common.by import By
    from selenium.webdriver.support.ui import WebDriverWait
    from selenium.webdriver.support import expected_conditions as EC

    print("System", platform.system(), platform.mac_ver()[0],platform.machine(), flush=True)
    origin = 'http://127.0.0.1:8000'
    def click(driver, button):
        print('Click',driver.name,button,flush=True)
        locator = (By.ID, button) if not button.startswith('Aceitar') else (
            By.XPATH, f'//button[normalize-space(.)="{button}"]')
        element = WebDriverWait(driver, 18).until(EC.element_to_be_clickable(locator))
        driver.execute_script('arguments[0].scrollIntoView({block:"center"})', element)
        element.click()

    def wait(driver, expr):
        WebDriverWait(driver, 20, poll_frequency=.25).until(
            lambda d: d.execute_script('return !!(' + expr + ')'))

    def load(driver, url, hz):
        driver.set_page_load_timeout(30)
        driver.get(url)
        driver.execute_script("""
        const frequency=arguments[0];
        window.RTCPeerConnection=class extends RTCPeerConnection {
          constructor(config){super({...config,iceServers:[]});window.rtc=this;}
        };
        // Feed two distinct tones and a moving canvas through the real peer
        // connections. Never request a physical microphone or camera.
        const testInput=window.testInput=async constraints=>{
          const sampleRate=constraints.audio?.sampleRate?.ideal??48000;
          const ctx=window.captureCtx=new AudioContext({sampleRate}),tone=ctx.createOscillator();
          const stream=ctx.createMediaStreamDestination(),gain=ctx.createGain();
          stream.channelCount=constraints.audio?.channelCount?.ideal??1;
          tone.frequency.value=frequency;gain.gain.value=.18;
          tone.connect(gain);gain.connect(stream);tone.start();await ctx.resume();
          window.toneSource=tone;
          if(constraints.video){
            const canvas=window.testCanvas=document.createElement('canvas'),g=canvas.getContext('2d');
            canvas.width=320;canvas.height=240;
            const paint=()=>{g.fillStyle='hsl('+(Date.now()%360)+' 80% 50%)';g.fillRect(0,0,320,240);};
            paint();window.videoTick=setInterval(paint,70);
            stream.stream.addTrack(canvas.captureStream(12).getVideoTracks()[0]);
          }
          window.testMedia=stream.stream;
          return stream.stream;
        };
        Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:testInput}});
        const connect=AudioNode.prototype.connect;
        AudioNode.prototype.connect=function(target,...rest){
          if(this instanceof AudioBufferSourceNode&&this.buffer?.sampleRate===16000&&this.buffer.length===320){
            if(window.meter?.context!==this.context){
              window.meter=this.context.createAnalyser();
              connect.call(meter,target);
            }
            return connect.call(this,meter);
          }
          return connect.call(this,target,...rest);
        };
        window.hears=expected=>{
          if(window.meter?.context.state!=='running')return false;
          const s=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(s);
          let power=0,crossings=0;
          for(let i=1;i<s.length;i++){
            power+=s[i]**2;if(s[i]>0&&s[i-1]<=0)crossings++;
          }
          return power/s.length>.001&&Math.abs(crossings*meter.context.sampleRate/s.length-expected)<65;
        };
        """, hz)
        print(driver.execute_script('return navigator.userAgent'), flush=True)

    def verify_voice(driver):
        # Check actual decoded audio where the browser has receiver energy
        # counters. Also measure the decoded stream independent of the UI.
        driver.execute_script("""
          const ctx=window.captureCtx,el=document.getElementById('remoteAudio');
          window.remoteTap=ctx.createMediaStreamSource(el.srcObject);
          window.wave=ctx.createAnalyser();remoteTap.connect(wave);
          window.gotAudio=false;
          window.measure=setInterval(async()=>{
            const data=new Float32Array(wave.fftSize);wave.getFloatTimeDomainData(data);
            if(data.some(x=>Math.abs(x)>.01))window.gotAudio=true;
            const r=[...(await rtc.getStats()).values()].find(x=>x.type==='inbound-rtp'&&(x.kind||x.mediaType)==='audio');
            if(r?.packetsReceived>10&&r.totalAudioEnergy>.0001)window.gotAudio=true;
          },150);
        """)
        wait(driver, 'window.gotAudio')
        driver.execute_script('clearInterval(window.measure);window.remoteTap.disconnect();')

    def check_call(caller, callee, video):
        for driver in (caller, callee):
            assert driver.execute_script('return !!window.testInput && navigator.mediaDevices.getUserMedia === window.testInput')
        click(caller, 'callVideo' if video else 'callAudio')
        click(callee, 'Aceitar videochamada' if video else 'Aceitar chamada de voz')
        for d in (caller, callee):
            wait(d, """window.rtc?.connectionState==='connected'&&
                 !document.getElementById('remoteAudio').paused&&
                 document.getElementById('remoteAudio').currentTime>0""")
            verify_voice(d)
            if video:
                wait(d, """document.getElementById('remoteVideo').videoWidth>0&&
                       document.getElementById('remoteVideo').currentTime>0""")
        print(caller.name, 'to', callee.name, 'video' if video else 'voice',
              'decoded audio in both directions OK', flush=True)
        for listener, sender in [(caller, callee), (callee, caller)]:
            click(listener,'callBackupListen')
            click(sender,'callBackupSend')
            wait(listener, 'hears(730)' if listener is chrome else 'hears(440)')
        print('Manual Web Audio output, 440 and 730 Hz on opposite sides OK', flush=True)
        click(caller, 'callEnd')
        for d in (caller, callee):
            wait(d, """!window.biscaCallActive&&!document.getElementById('remoteAudio').srcObject&&
                   testMedia.getTracks().every(t=>t.readyState==='ended')""")
            d.execute_script('clearInterval(window.videoTick);captureCtx.close();')
    device = boot_iphone() if os.environ.get('SAFARI_IOS') else None
    with ExitStack() as stack:
        options=webdriver.ChromeOptions()
        options.add_argument('--headless=new')
        options.add_argument('--remote-debugging-pipe')
        options.add_argument('--disable-gpu')
        options.add_argument('--no-first-run')
        options.add_argument('--no-default-browser-check')
        profile=stack.enter_context(tempfile.TemporaryDirectory(prefix='bisca-chrome-'))
        options.add_argument('--user-data-dir='+profile)
        options.add_argument('--allow-loopback-in-peer-connection')
        options.add_argument('--use-fake-device-for-media-stream')
        options.add_argument('--use-fake-ui-for-media-stream')
        options.add_argument('--window-size=1280,950')
        driver_path=shutil.which('chromedriver') or os.path.join(os.environ['CHROMEWEBDRIVER'], 'chromedriver')
        chrome=stack.enter_context(webdriver.Chrome(options=options,service=Service(driver_path)))
        print('Chrome',chrome.capabilities.get('browserVersion'),flush=True)
        safari_options=webdriver.SafariOptions()
        if device:
            safari_options.set_capability('platformName','iOS')
            safari_options.set_capability('safari:useSimulator',True)
            safari_options.set_capability('safari:deviceType','iPhone')
            safari_options.set_capability('safari:deviceUDID',device)
        safari=stack.enter_context(webdriver.Safari(options=safari_options))
        print('Safari',safari.capabilities.get('browserVersion'),flush=True)
        try:
            load(chrome, origin, 440)
            click(chrome,'startGame')
            click(chrome,'create')
            wait(chrome, """!document.getElementById('waiting').hidden""")
            room=chrome.execute_script('return session.room')
            load(safari, origin+'/?mesa='+room, 730)
            click(safari,'joinButton')
            for _ in range(25):
                if all(d.execute_script("return !document.getElementById('board').hidden") for d in (chrome,safari)):
                    break
                for d in (chrome,safari):
                    if d.execute_script("const el=document.getElementById('rollDice');return !!el?.offsetWidth&&!el.disabled;"):
                        click(d, 'rollDice')
                time.sleep(.8)
            for video in (False,True):
                for pair in [(safari,chrome),(chrome,safari)]:
                    check_call(*pair,video)
        except Exception:
            for d in (chrome,safari):
                print(d.name,d.execute_script("""return [window.rtc?.connectionState,window.rtc?.iceConnectionState,
                 document.getElementById('callStatus')?.innerText,window.captureCtx?.state,
                 document.getElementById('callBackupNotice')?.innerText,document.getElementById('callBackupRequest')?.innerText];"""),flush=True)
            raise


if __name__=='__main__':
    main()
