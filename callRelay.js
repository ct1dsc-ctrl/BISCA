'use strict';
// Fallback for an accepted call when the direct transport is unavailable.
// No new capture. Both people opt in. The existing authenticated call server
// exchanges public keys, then briefly forwards encrypted, time-bounded blocks.
(()=>{
 const Audio=window.AudioContext||window.webkitAudioContext;
 const subtle=window.crypto?.subtle;
 if(!Audio||!subtle||!window.AudioWorkletNode||!window.TextEncoder)return;
 const ecdh={name:'ECDH',namedCurve:'P-256'};
 const encode=buf=>btoa(String.fromCharCode(...new Uint8Array(buf)));
 const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const text=s=>new TextEncoder().encode(s);
 // Fresh keys per connection. Use a separate AES key per direction.
 async function keys(pair,other,link,seat){
  const pub=await subtle.importKey('raw',decode(other),ecdh,false,[]);
  const shared=await subtle.deriveBits({name:'ECDH',public:pub},pair.privateKey,256);
  const base=await subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
  const key=(from,usage)=>subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:text(link),
   info:text('bisca-call-v1/'+from)},base,{name:'AES-GCM',length:256},false,[usage]);
  return Promise.all([key(seat,'encrypt'),key(1-seat,'decrypt')]);
 }
 function params(seq){
  const iv=new Uint8Array(12);
  new DataView(iv.buffer).setUint32(8,seq);
  return {name:'AES-GCM',iv};
 }
 window.biscaCallRelay=function({seat,video,local,remote,microphone,muted,exchange,onReady,onConnected,onBlocked,onError,output,auto}){
  let closed=false,pair,ctx,node,source,silent,track,canvas,drawing,image,url;
  let next=0,seq=0,received=0,timer,deadline,stale,outKey,inKey,connecting=false,connected=false;
  let frames=[],micChange=0,failures=0;
  let videoInput=null;
  const playing=new Set();
  const live=t=>!!t?.enabled&&!t.muted&&t.readyState==='live';
  const camera=()=>video&&local.srcObject?.getVideoTracks().find(live);
  const fail=()=>{if(!closed)onError();};
  function endPlayback(){
   for(const s of playing){s.onended=null;s.stop();s.disconnect();}
   playing.clear();next=0;
  }
  function clearImage(){
   clearTimeout(stale);
   if(image){image.hidden=true;image.removeAttribute('src');}
   if(url){URL.revokeObjectURL(url);url=null;}
  }
  function stop(){
   if(closed)return;
   closed=true;clearTimeout(timer);clearTimeout(deadline);
   stopVideoInput();endPlayback();clearImage();image?.remove();remote.hidden=false;
   if(node){
    node.port.onmessage=null;node.port.postMessage('stop');node.port.close();
    node.onprocessorerror=null;node.disconnect();
   }
   source?.disconnect();silent?.disconnect();
   if(ctx){ctx.onstatechange=null;ctx.close().catch(()=>{});}
   frames=[];pair=inKey=outKey=null;
  }
  function micChanged(){
   frames=[];micChange++;
   if(!node||closed)return;
   source?.disconnect();source=null;track=microphone();
   if(!live(track))return;
   try{
    source=ctx.createMediaStreamSource(new MediaStream([track]));
    source.connect(node);
   }catch{fail();}
  }
  function encodePicture(frame){
   const width=frame.displayWidth||frame.videoWidth||frame.width;
   const height=frame.displayHeight||frame.videoHeight||frame.height;
   if(!width||!height)return;
   try{
    if(!canvas){canvas=document.createElement('canvas');drawing=canvas.getContext('2d',{alpha:false});}
    const scale=Math.min(1,320/Math.max(width,height));
    const w=Math.round(width*scale),h=Math.round(height*scale);
    if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h;}
    drawing.drawImage(frame,0,0,w,h);
    for(const quality of [.50,.25]){
     const jpeg=canvas.toDataURL('image/jpeg',quality);
     if(jpeg.startsWith('data:image/jpeg;base64,')&&jpeg.length<=21870)return decode(jpeg.slice(23));
    }
   }catch{}
  }
  // The visible preview may stop rendering on a phone while its camera track
  // is still live. Read that same track without reopening or cloning the camera.
  function stopVideoInput(){
   const old=videoInput;videoInput=null;
   if(old?.reader)old.reader.cancel().catch(()=>{});
  }
  function openVideoInput(cam,skipReader=false,previewOnly=false){
   stopVideoInput();
   const input=videoInput={cam,nextPlay:0};
   if(!skipReader&&window.MediaStreamTrackProcessor){
    try{
     const processor=new MediaStreamTrackProcessor({track:cam,maxBufferSize:1});
     input.reader=processor.readable.getReader();
    }catch{}
   }
   if(!input.reader&&!previewOnly&&window.ImageCapture){
    try{input.capture=new ImageCapture(cam);}catch{}
   }
   return input;
  }
  function fallbackInput(input){
   if(closed||input!==videoInput)return;
   if(input.cam!==camera()){stopVideoInput();return;}
   openVideoInput(input.cam,true,!input.reader);
  }
  async function sample(input){
   input.pending=true;input.since=performance.now();
   let frame;
   try{
    frame=input.reader?(await input.reader.read()).value:await input.capture.grabFrame();
    if(closed||videoInput!==input||input.cam!==camera())return;
    const jpeg=frame&&encodePicture(frame);
    if(!jpeg){fallbackInput(input);return;}
    input.jpeg=jpeg;input.at=performance.now();
   }catch{fallbackInput(input);}
   finally{frame?.close();input.pending=false;}
  }
  function picture(cam){
   if(!cam){if(videoInput)stopVideoInput();return;}
   const input=videoInput?.cam===cam?videoInput:openVideoInput(cam);
   const now=performance.now();
   if(input.reader||input.capture){
    // At most one read in flight and one fresh frame. Never wait for video
    // in the audio pump, even when the device stops answering.
    if(input.pending){
     if(now-input.since>900)fallbackInput(input);
     return;
    }
    const jpeg=input.jpeg;input.jpeg=null;
    sample(input);
    if(jpeg&&now-input.at<800)return jpeg;
    return;
   }
   // Older browsers only expose the preview. Resume a paused preview without
   // enabling a camera that the player switched off or resending a stale frame.
   if(local.paused){
    if(!document.hidden&&now>=input.nextPlay){
     input.nextPlay=now+1000;local.play().catch(()=>{});
    }
    return;
   }
   if(local.readyState<2||local.currentTime===input.lastTime)return;
   input.lastTime=local.currentTime;
   return encodePicture(local);
  }
  function show(bytes){
   if(!image||!bytes.length||bytes[0]!==255||bytes[1]!==216)return;
   const old=url;
   url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
   image.src=url;image.hidden=false;
   if(old)URL.revokeObjectURL(old);
   clearTimeout(stale);stale=setTimeout(clearImage,1800);
  }
  function play(bytes){
   if(muted()||!bytes.length||ctx.state!=='running')return;
   const now=ctx.currentTime;
   if(next>now+.48)endPlayback();
   if(next<=now)next=now+.16;
   const samples=new Int16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2);
   const sound=ctx.createBuffer(1,samples.length,16000),out=sound.getChannelData(0);
   for(let i=0;i<samples.length;i++)out[i]=samples[i]/32768;
   const s=ctx.createBufferSource();
   s.buffer=sound;s.connect(ctx.destination);
   playing.add(s);s.onended=()=>{playing.delete(s);s.disconnect();};
   s.start(next);next+=sound.duration;
  }
  async function send(){
   if(closed||seq>=0xffffffff)return fail();
   const id=++seq,change=micChange,cam=camera();
   const audio=live(track)&&track===microphone()?frames:[];
   frames=[];
   const jpg=picture(cam);
   // 8-byte authenticated header, then 20 ms PCM frames, then optional JPEG.
   const size=audio.length*640,block=new Uint8Array(8+size+(jpg?.length||0));
   block[0]=1;block[1]=audio.length;block[2]=cam?1:0;
   new DataView(block.buffer).setUint32(4,received);
   audio.forEach((frame,i)=>block.set(frame,8+i*640));
   if(jpg)block.set(jpg,8+size);
   const encrypted=await subtle.encrypt(params(id),outKey,block);
   if(closed||change!==micChange||audio.length&&!live(track)||cam&&cam!==camera())return;
   const result=await exchange(id,encode(encrypted));
   if(closed)return;
   for(const [number,payload] of result.packets){
    if(!Number.isInteger(number)||number<=received||number>0xffffffff)continue;
    const raw=await subtle.decrypt(params(number),inKey,decode(payload));
    if(closed)return;
    const data=new Uint8Array(raw),offset=8+640*data[1];
    if(data[0]!==1||data[1]>12||offset>data.length||data.length-offset>16384)continue;
    received=number;
    play(data.subarray(8,offset));
    if(!data[2])clearImage();else show(data.subarray(offset));
    // A successful POST alone does not establish a two-way call.
    if(!connected&&new DataView(raw).getUint32(4)>0){connected=true;onConnected();}
    if(connected){clearTimeout(deadline);deadline=setTimeout(fail,8000);}
   }
  }
  async function pump(){
   if(closed)return;
   const start=performance.now();
   try{await send();failures=0;}catch{if(++failures>=4)return fail();}
   if(!closed)timer=setTimeout(pump,Math.max(0,140-(performance.now()-start)));
  }
  async function connect(link,other){
   if(closed||connecting)return;
   connecting=true;clearTimeout(deadline);deadline=setTimeout(fail,12000);
   try{
    const derived=await keys(pair,other,link,seat);
    if(closed)return;
    [outKey,inKey]=derived;pair=null;
    if(video){
     image=document.createElement('img');image.id='relayVideo';image.hidden=true;
     image.alt=tr('Vídeo do adversário');remote.hidden=true;remote.after(image);
    }
    node=new AudioWorkletNode(ctx,'bisca-voice-frames',{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]});
    node.onprocessorerror=fail;
    node.port.onmessage=({data})=>{
     if(closed||data.byteLength!==644||!live(track)||track!==microphone())return;
     frames.push(new Uint8Array(data,4));
     if(frames.length>12)frames.shift();
    };
    silent=ctx.createGain();silent.gain.value=0;
    node.connect(silent);silent.connect(ctx.destination);
    micChanged();pump();
   }catch{fail();}
  }
  async function open(){
   deadline=setTimeout(fail,8000);
   try{
    // The automatic route reuses the context unlocked by Start or Accept.
    // Manual recovery always gets a fresh context during its own tap.
    ctx=output||new Audio();
    output=null;
    ctx.onstatechange=()=>{if(!closed)onBlocked(ctx.state!=='running');};
    const [, ,created]=await Promise.all([ctx.resume(),ctx.audioWorklet.addModule('/voiceFrames.js?v=2'),
      subtle.generateKey(ecdh,false,['deriveBits'])]);
    if(closed)return;
    pair=created;
    const key=encode(await subtle.exportKey('raw',pair.publicKey));
    if(closed)return;
    clearTimeout(deadline);deadline=setTimeout(fail,auto?15000:60000);
    onReady(key);
   }catch{fail();}
  }
  function resume(){
   if(closed||!ctx)return;
   ctx.resume().then(()=>{if(!closed)onBlocked(ctx.state!=='running');},()=>{if(!closed)onBlocked(true);});
  }
  return {open,connect,stop,resume,micChanged,endPlayback};
 };
})();
