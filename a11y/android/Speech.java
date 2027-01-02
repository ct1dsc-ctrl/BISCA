package pt.bisca.trial;

import android.media.AudioFormat;
import android.speech.tts.SynthesisCallback;
import android.speech.tts.SynthesisRequest;
import android.speech.tts.TextToSpeech;
import android.speech.tts.TextToSpeechService;
import android.util.Log;

// A test sink on the temporary emulator. Only inspect the speech requests
// from Android, independently of the page, the DOM and accessibility events.
public final class Speech extends TextToSpeechService {
 @Override protected String[] onGetLanguage(){return new String[]{"por","PRT",""};}
 @Override protected int onIsLanguageAvailable(String lang,String country,String variant){
  return TextToSpeech.LANG_COUNTRY_AVAILABLE;
 }
 @Override protected int onLoadLanguage(String lang,String country,String variant){
  return onIsLanguageAvailable(lang,country,variant);
 }
 @Override protected void onStop(){}
 @Override protected void onSynthesizeText(SynthesisRequest r,SynthesisCallback sink){
  Log.i("BiscaSpoken",r.getCharSequenceText().toString().replace('\n',' '));
  if(sink.start(16000,AudioFormat.ENCODING_PCM_16BIT,1)==TextToSpeech.SUCCESS){
   byte[] buffer=new byte[Math.min(2048,sink.getMaxBufferSize())];
   sink.audioAvailable(buffer,0,buffer.length);
   sink.done();
  }
 }
}
