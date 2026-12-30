'use strict';
// Mono signed PCM, 16 kHz, 20 ms per frame. Use the actual hardware clock
// (including 44.1 kHz). Average each interval before reducing the sample rate.
class VoiceFrames extends AudioWorkletProcessor {
 constructor(){
  super();
  this.phase=this.sum=this.count=this.offset=this.seq=0;
  this.frame=new Int16Array(322);
  this.port.onmessage=({data})=>{if(data==='stop')this.done=true;};
 }
 process(inputs){
  if(this.done)return false;
  // The output remains zero. Never play the local microphone.
  const input=inputs[0]?.[0];
  if(!input)return true;
  for(let i=0;i<input.length;i++){
   this.sum+=input[i];this.count++;
   this.phase+=16000;
   if(this.phase<sampleRate)continue;
   this.phase-=sampleRate;
   this.frame[2+this.offset++]=Math.round(32767*Math.max(-1,Math.min(1,this.sum/this.count)));
   this.sum=this.count=0;
   if(this.offset===320){
    this.frame[0]=this.seq&65535;this.frame[1]=this.seq>>>16;this.seq++;
    this.port.postMessage(this.frame.buffer);
    this.offset=0;
   }
  }
  return true;
 }
}
registerProcessor('bisca-voice-frames',VoiceFrames);
