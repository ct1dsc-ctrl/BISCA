$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted') {throw 'Temporary Windows host only'}
if (!(Get-Process jfw -ErrorAction SilentlyContinue)) {throw 'JAWS is no longer running'}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System.Runtime.InteropServices;
public class TrialKeys {
 [DllImport("user32.dll")] public static extern void keybd_event(byte k,byte scan,uint flags,System.UIntPtr extra);
 [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
}
'@
function Current-Window {
 [System.Windows.Automation.AutomationElement]::FromHandle([TrialKeys]::GetForegroundWindow())
}
function Press-TrialKey([byte]$k,[int]$flags) {
 [TrialKeys]::keybd_event($k,0,$flags,[UIntPtr]::Zero)
 Start-Sleep -Milliseconds 85
}
$a=Current-Window
if ($a.Current.Name -notmatch 'Bisca de Nove') {throw 'Local test game is not in front'}
# JAWS layered command: Insert+Space, then H.
Press-TrialKey 45 1
Press-TrialKey 32 0
Press-TrialKey 32 2
Press-TrialKey 45 3
Start-Sleep -Milliseconds 120
Press-TrialKey 72 0
Press-TrialKey 72 2
Start-Sleep -Milliseconds 1400
$w=Current-Window
$p=Get-Process -Id $w.Current.ProcessId
Write-Host "Foreground: $($p.ProcessName) / $($w.Current.Name)"
if($p.ProcessName -ne 'jfw') {Get-Process jfw | ForEach-Object { Write-Host "JAWS window: $($_.MainWindowTitle)" }}
if ($p.ProcessName -ne 'jfw' -and $w.Current.Name -notmatch 'Speech History') {throw 'JAWS speech history did not open'}
$all=[System.Windows.Automation.Condition]::TrueCondition
$items=$w.FindAll([System.Windows.Automation.TreeScope]::Descendants,$all)
$spoken=''
foreach($i in $items){
  try {
   $t=$null
   if($i.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern,[ref]$t)) {
    $str=$t.DocumentRange.GetText(-1)
    if($str.Length -gt $spoken.Length){$spoken=$str}
   }
  } catch {}
}
if ($spoken -notmatch 'ouros|copas' -and ($w.Current.Name -match 'Speech History|Virtual Viewer' -or $p.ProcessName -eq 'jfw')) {
 [System.Windows.Forms.Clipboard]::Clear()
 [System.Windows.Forms.SendKeys]::SendWait('^a')
 Start-Sleep -Milliseconds 200
 [System.Windows.Forms.SendKeys]::SendWait('^c')
 Start-Sleep -Milliseconds 400
 $spoken=[System.Windows.Forms.Clipboard]::GetText()
 [System.Windows.Forms.Clipboard]::Clear()
}
if ((Current-Window).Current.ProcessId -eq $w.Current.ProcessId) {[System.Windows.Forms.SendKeys]::SendWait('{ESC}')}
$lines=@($spoken -split '[\r\n]+'|Where-Object {$_ -match 'ouros|copas|Confirma|Corrigir jogada|As tuas cartas|tua vez|advers.rio|Ganhaste|novo jogo|Jogaste|na tua m.o|espadas|de paus'})
foreach($line in $lines){Write-Host "JAWS> $($line.Substring(0,[Math]::Min(300,$line.Length)))"}
if(!$lines.Count){throw 'No game utterance in JAWS viewer'}
