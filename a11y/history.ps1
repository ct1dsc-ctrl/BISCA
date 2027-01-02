param([switch]$ActivateCard)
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
function Read-TrialHistory {
 $content=[System.Windows.Forms.Clipboard]::GetText()
 $w=Current-Window
 $p=Get-Process -Id $w.Current.ProcessId
 Write-Host "Foreground: $($p.ProcessName) / $($w.Current.Name)"
 if($w.Current.Name -match 'Speech History|Virtual Viewer'){
  for($try=0;$try -lt 3;$try++){
   if((Current-Window).Current.NativeWindowHandle -ne $w.Current.NativeWindowHandle){break}
   Start-Sleep -Milliseconds 400
   [System.Windows.Forms.SendKeys]::SendWait('^a')
   Start-Sleep -Milliseconds 300
   [System.Windows.Forms.SendKeys]::SendWait('^c')
   Start-Sleep -Milliseconds 600
   $content=[System.Windows.Forms.Clipboard]::GetText()
   if(Matches-Game $content){break}
  }
  if((Current-Window).Current.NativeWindowHandle -eq $w.Current.NativeWindowHandle){
   [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
   Start-Sleep -Milliseconds 800
  }
 }
 [System.Windows.Forms.Clipboard]::Clear()
 return $content
}
function Matches-Game([string]$content) {
 return $content -match 'ouros|copas|Corrigir jogada|novo jogo'
}
$a=Current-Window
if ($a.Current.Name -notmatch 'Bisca de Nove') {throw 'Local test game is not in front'}
if ($ActivateCard) {
 if ((Get-Process -Id $a.Current.ProcessId).ProcessName -ne 'chrome' -or
     $a.Current.Name -notmatch 'Bisca de Nove 5\.8 Experimental' -or
     (Current-Window).Current.NativeWindowHandle -ne $a.Current.NativeWindowHandle){
  throw 'Expected temporary Chrome table'
 }
 # Send Enter at the Windows keyboard level so JAWS can process the key.
 [TrialKeys]::keybd_event(13,28,0,[UIntPtr]::Zero)
 Start-Sleep -Milliseconds 80
 [TrialKeys]::keybd_event(13,28,2,[UIntPtr]::Zero)
 exit 0
}
$folder=Join-Path $env:ProgramData 'Freedom Scientific\JAWS\2027'
$mapped=@()
foreach ($file in (Get-ChildItem -Path $folder -Recurse -File -Include 'default.jkm','default.jsd' -ErrorAction SilentlyContinue)) {
 foreach ($row in (Select-String -Path $file.FullName -Pattern 'SpeechHistory|HistoryOfSpeech|SpeechLog' -ErrorAction SilentlyContinue)){
  if($row.Line -match '(?i)([a-z]*(?:SpeechHistory|HistoryOfSpeech|SpeechLog)[a-z]*)'){
   $mapped+=$Matches[1]
  }
 }
}
Write-Host "JAWS history commands: $(($mapped|Select-Object -Unique) -join ', ')"
$commands=@('CopySpeechHistoryToClipboard','ShowSpeechHistory','ShowSpeechHistoryInResultsViewer')
$spoken=''
[System.Windows.Forms.Clipboard]::Clear()
try {
 $api=New-Object -ComObject 'FreedomSci.JawsApi'
 foreach($name in ($commands|Select-Object -Unique)){
  if((Current-Window).Current.Name -notmatch 'Bisca de Nove'){break}
  $ok=$api.RunScript($name)
  Write-Host "JAWS command: $name returned $ok"
  Start-Sleep -Milliseconds 1050
  $spoken=Read-TrialHistory
  if(Matches-Game $spoken){break}
 }
} catch {Write-Host "JAWS API: $($_.Exception.Message)"}
if(!(Matches-Game $spoken) -and (Current-Window).Current.Name -match 'Bisca de Nove'){
 # Only after finishing the game sequence. Use Insert+Space, Ctrl+H.
 foreach($k in @(@(45,82,1),@(32,57,0),@(32,57,2),@(45,82,3),@(17,29,0),@(72,35,0),@(72,35,2),@(17,29,2))){
  [TrialKeys]::keybd_event($k[0],$k[1],$k[2],[UIntPtr]::Zero)
  Start-Sleep -Milliseconds 130
 }
 Start-Sleep -Milliseconds 1300
 $spoken=Read-TrialHistory
}
$log=Join-Path $env:RUNNER_TEMP 'bisca-speech.log'
if(!(Matches-Game $spoken) -and (Test-Path $log)){
 Write-Host "Local speech file bytes: $((Get-Item $log).Length)"
 try{
  $stream=[IO.File]::Open($log,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
  try{
   $buffer=New-Object IO.MemoryStream
   $stream.CopyTo($buffer)
   $bytes=$buffer.ToArray()
  }finally{$stream.Dispose();if($buffer){$buffer.Dispose()}}
  foreach($enc in @([Text.Encoding]::Unicode,[Text.Encoding]::UTF8,[Text.Encoding]::Default)){
   $s=$enc.GetString($bytes)
   if(Matches-Game $s){$spoken=$s;break}
  }
 }catch{Write-Host 'Speech file in use'}
}
$lines=@($spoken -split '[\r\n]+'|Where-Object {$_ -match 'ouros|copas|Confirma|Corrigir jogada|As tuas cartas|tua vez|advers.rio|Ganhaste|novo jogo|Jogaste|na tua m.o|espadas|de paus|jogada cancelada|organizar|naipe|adiantar|atrasar|ordem livre|aplicar|cancelar'})
foreach($line in $lines){Write-Host "JAWS> $($line.Substring(0,[Math]::Min(300,$line.Length)))"}
if(!$lines.Count){throw 'No game utterance in JAWS viewer'}
