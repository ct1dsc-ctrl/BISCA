$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {throw 'Temporary Windows host only'}
$exe=Join-Path $env:RUNNER_TEMP 'jaws2027.exe'
Invoke-WebRequest -UseBasicParsing -Uri 'https://software.vfo.digital/JAWS/2027/2027.2610.428.400/69A563A5-77C2-47CE-A500-3388CFF30F91/J2027.2610.428.400-any.exe' -OutFile $exe -TimeoutSec 90
$sig=Get-AuthenticodeSignature $exe
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN=Freedom Scientific Inc\.?,') {throw 'Invalid publisher'}
Write-Host 'Official installer verified'
$setup=Start-Process $exe -ArgumentList '/type silent /DisableExternalServices /Language enu' -PassThru
if (!$setup.WaitForExit(300000)) {throw 'Installation time limit exceeded'}
Write-Host "Installer exit code: $($setup.ExitCode)"
$jfw=Join-Path $env:ProgramFiles 'Freedom Scientific\JAWS\2027\jfw.exe'
if (!(Test-Path $jfw)) {throw 'JAWS 2027 not installed'}
Write-Host "Installed JAWS $((Get-Item $jfw).VersionInfo.ProductVersion)"
if ((Get-Service AudioSrv).Status -ne 'Running') {Start-Service AudioSrv -ErrorAction Continue}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::RootElement
$all=[System.Windows.Automation.Condition]::TrueCondition
$scope=[System.Windows.Automation.TreeScope]
if (!(Get-Process jfw -ErrorAction SilentlyContinue)) {
  $speechPath=Join-Path $env:RUNNER_TEMP 'bisca-speech.log'
  Start-Process $jfw -ArgumentList ('/nobraille /z"'+$speechPath+'"')
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public class TrialControls {
 public delegate bool Each(IntPtr handle,IntPtr data);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr w, Each each, IntPtr data);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr w,StringBuilder b,int sz);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr w,int msg,IntPtr n,StringBuilder b,int flags,int ms,out IntPtr count);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr w);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr w);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w,int msg,IntPtr a,IntPtr b);
 public static Dictionary<IntPtr,string> Buttons(IntPtr window){
  var labels=new Dictionary<IntPtr,string>();
  EnumChildWindows(window,(w,d)=>{
   var b=new StringBuilder(160);
   GetClassName(w,b,b.Capacity);
   if(b.ToString().Equals("Button",StringComparison.OrdinalIgnoreCase)&&IsWindowVisible(w)&&IsWindowEnabled(w)){
    b.Clear(); IntPtr n;
    SendMessageTimeout(w,13,(IntPtr)b.Capacity,b,2,500,out n);
    labels[w]=b.ToString().Replace("&","").Trim();
   }
   return true;
  },IntPtr.Zero);
  return labels;
 }
}
'@
$demo='^((Continue (to )?)?(Run )?(in |as )?(Demo(nstration)?|40[ -]Minute)( Mode)?|Continue without (signing in|an account)|Later|Skip|Remind me later|No thanks|Not now)\.?$'
$seen=@{}
for($i=0;$i -lt 9;$i++){
  Start-Sleep 2
  $windows=$root.FindAll($scope::Children,$all)
  foreach ($w in $windows) {
    try {
      $p=Get-Process -Id $w.Current.ProcessId -ErrorAction SilentlyContinue
      if (!$p -or $p.ProcessName -notmatch '^(jfw|fsactivate|fsactwiz|fslogin|FSAuth|fsauthentication|fsactivation|FSStartUpWizard|FsWelcome|FSAuthManager|ILMAuth|fslicense|JStartupWizard)$') {continue}
      $title=$w.Current.Name
      $hwnd=[IntPtr]$w.Current.NativeWindowHandle
      if(![TrialControls]::IsWindowVisible($hwnd)){continue}
      $native=[TrialControls]::Buttons($hwnd)
      $buttons=@($w.FindAll($scope::Descendants,$all)|Where-Object { $_.Current.Name -and $_.Current.ControlType.Id -eq 50000 })
      $labels=($buttons|ForEach-Object {$_.Current.Name}) -join ' | '
      if(!$seen.ContainsKey($title+$labels)){
        $seen[$title+$labels]=$true
        Write-Host "Startup: $title controls: $labels win32: $($native.Values -join ' | ')"
      }
      $handled=$false
      foreach($control in $native.GetEnumerator()){
        $label=$control.Value
        if($label -match $demo -or ($title -match 'Startup Wizard|Getting Started' -and $label -eq 'Cancel')){
          Write-Host "Local trial choice: $label"
          [void][TrialControls]::SetForegroundWindow($hwnd)
          [void][TrialControls]::PostMessage($control.Key,245,[IntPtr]::Zero,[IntPtr]::Zero)
          $handled=$true
          break
        }
      }
      if($handled){continue}
      foreach($b in $buttons) {
        $label=$b.Current.Name.Replace('&','').Trim()
        if ($label -match $demo -or
          ($title -match 'Startup Wizard|Getting Started' -and $label -eq 'Cancel')) {
          Write-Host "Local trial choice: $label"
          $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
          $handled=$true
          break
        }
      }
      # The installer can expose only the title of the trial prompt.
      if(!$handled -and $title -eq 'JAWS Activation' -and !$labels -and !$native.Count -and !$seen.ContainsKey('trialShortcut')){
        [void][TrialControls]::SetForegroundWindow($hwnd)
        Start-Sleep -Milliseconds 250
        if([TrialControls]::GetForegroundWindow() -eq $hwnd){
          Write-Host 'Local trial shortcut in JAWS Activation'
          [System.Windows.Forms.SendKeys]::SendWait('%c')
          $seen.trialShortcut=$true
        }
      }
    } catch {Write-Host "Startup window changed: $($_.Exception.Message)"}
  }
}
if (!(Get-Process jfw -ErrorAction SilentlyContinue)) {throw 'JAWS exited before the game'}
Write-Host 'JAWS process is running. Speech verification still required.'
