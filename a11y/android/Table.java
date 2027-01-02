package pt.bisca.trial;
import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.widget.FrameLayout;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.util.Log;

// Ephemeral local game on a stock, offline test device. No account or media permissions.
public final class Table extends Activity {
 public void onCreate(Bundle b) {
  super.onCreate(b);
  FrameLayout frame=new FrameLayout(this) {
   public boolean requestSendAccessibilityEvent(View v,AccessibilityEvent e) {
    if(e.getEventType()==AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED ||
       e.getEventType()==AccessibilityEvent.TYPE_VIEW_FOCUSED ||
       e.getEventType()==AccessibilityEvent.TYPE_ANNOUNCEMENT)
     Log.i("BiscaFocus",AccessibilityEvent.eventTypeToString(e.getEventType())+" "+e.getText()+" "+e.getContentDescription());
    return super.requestSendAccessibilityEvent(v,e);
   }
  };
  WebView.setWebContentsDebuggingEnabled(true);
  WebView view=new WebView(this);
  view.getSettings().setJavaScriptEnabled(true);
  view.getSettings().setDomStorageEnabled(true);
  view.getSettings().setAllowFileAccess(false);
  view.getSettings().setUseWideViewPort(true);
  view.setWebViewClient(new WebViewClient(){
   public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
    return !"127.0.0.1".equals(r.getUrl().getHost());
   }
  });
  frame.addView(view);setContentView(frame);
  view.loadUrl("http://127.0.0.1:8765/");
 }
}
